# edge-tts driver — self-contained replacement for quarry-render's edge_batch.py.
# Input:  <work>/tts-input.json  = [{i, text}, ...]
# Output: <work>/beat-NN.mp3 + <work>/tts-durations.json = [{i, ms, words:[{w,s,d}]}]
# (ms ints; s/d are per-word offsets/durations in ms — same shape edge_batch writes,
#  so DocShort caption timing stays compatible.)
# Env: TTS_VOICE (default ur-PK-AsadNeural), TTS_RATE (default -2%)
# Usage: python tts.py <workdir>
import json, os, sys, asyncio
import edge_tts

BACKOFF_S = [5, 15, 30, 45, 60]   # waits between attempts (6 attempts, ~2.5 min worst case per beat)
GAP_S = 0.4

work = sys.argv[1]
voice = (os.environ.get('TTS_VOICE') or '').strip() or 'ur-PK-AsadNeural'
rate = (os.environ.get('TTS_RATE') or '').strip() or '-2%'
beats = json.load(open(os.path.join(work, 'tts-input.json'), encoding='utf-8'))

async def one(b):
    out = os.path.join(work, 'beat-%02d.mp3' % b['i'])
    last = None
    # edge-tts (unofficial endpoint) throttles bursts: it closes the socket before any audio
    # (close code 1006). Short 2-6 s retries gave up mid-episode; back off much longer.
    for attempt in range(len(BACKOFF_S) + 1):
        words = []
        try:
            com = edge_tts.Communicate(b['text'], voice, rate=rate, boundary='WordBoundary')
            with open(out, 'wb') as f:
                async for ch in com.stream():
                    if ch['type'] == 'audio':
                        f.write(ch['data'])
                    elif ch['type'] == 'WordBoundary':
                        words.append({'w': ch['text'], 's': ch['offset'] // 10**4, 'd': ch['duration'] // 10**4})
            if os.path.getsize(out) > 10000 and words:
                end = words[-1]['s'] + words[-1]['d']
                print('tts ok beat %d (%d ms, %d words)' % (b['i'], end, len(words)), flush=True)
                return {'i': b['i'], 'ms': end, 'words': words}
            last = 'silent beat (%d bytes)' % os.path.getsize(out)
        except Exception as e:
            last = str(e)[:90]
        if attempt < len(BACKOFF_S):
            print('tts retry beat %d in %ds (%s)' % (b['i'], BACKOFF_S[attempt], last), flush=True)
            await asyncio.sleep(BACKOFF_S[attempt])
    raise RuntimeError('TTS failed beat %d after retries: %s' % (b['i'], last))

async def main():
    rs = []
    for b in beats:            # sequential — edge-tts rate-limits parallel streams
        rs.append(await one(b))
        await asyncio.sleep(GAP_S)   # a small gap between beats keeps us under the throttle
    json.dump(rs, open(os.path.join(work, 'tts-durations.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    print('tts-durations.json written (%d beats)' % len(rs), flush=True)

asyncio.run(main())
