# edge-tts driver — same proven driver as urdu-render + diagram-lab.
# make.mjs writes tts-input.json here, then runs: python tts.py <outdir>
# Output: <outdir>/beat-NN.mp3 + <outdir>/tts-durations.json = [{i, ms, words:[{w,s,d}]}]
import json, os, sys, asyncio
import edge_tts

BACKOFF_S = [5, 15, 30, 45, 60]   # waits between attempts (6 attempts, ~2.5 min worst case per beat)
GAP_S = 0.4
# Some voices are throttled hard from cloud IPs (GitHub runners) while working fine from a home
# connection: on 2026-12-26 en-US-AndrewNeural needed 25 retries in 10 sentences on a runner and
# then failed one outright. So: once the main voice has used RETRY_BUDGET retries, or a sentence
# fails every attempt, the WHOLE narration is redone with the fallback voice (never a mix of two
# voices in one video). TTS_FALLBACK_VOICE='' turns the fallback off.
RETRY_BUDGET = 12

work = sys.argv[1]
voice = (os.environ.get('TTS_VOICE') or '').strip() or 'en-US-AndrewNeural'
fallback = os.environ.get('TTS_FALLBACK_VOICE', 'en-US-GuyNeural').strip()
rate = (os.environ.get('TTS_RATE') or '').strip() or '+0%'
here = os.path.dirname(os.path.abspath(__file__))
beats = json.load(open(os.path.join(here, 'tts-input.json'), encoding='utf-8'))

class VoiceThrottled(Exception):
    pass

async def one(b, voice, budget):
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
        budget['used'] += 1
        if budget['limit'] is not None and budget['used'] > budget['limit']:
            raise VoiceThrottled('%s used %d retries' % (voice, budget['used'] - 1))
        if attempt < len(BACKOFF_S):
            print('tts retry beat %d in %ds (%s)' % (b['i'], BACKOFF_S[attempt], last), flush=True)
            await asyncio.sleep(BACKOFF_S[attempt])
    raise VoiceThrottled('beat %d failed every attempt: %s' % (b['i'], last))

async def narrate(voice, limit):
    rs, budget = [], {'used': 0, 'limit': limit}
    for b in beats:            # sequential — edge-tts rate-limits parallel streams
        rs.append(await one(b, voice, budget))
        await asyncio.sleep(GAP_S)   # a small gap between beats keeps us under the throttle
    return rs

async def main():
    chain = [voice] + ([fallback] if fallback and fallback != voice else [])
    for k, v in enumerate(chain):
        last_voice = k == len(chain) - 1
        try:
            rs = await narrate(v, None if last_voice else RETRY_BUDGET)
        except VoiceThrottled as e:
            if last_voice:
                raise RuntimeError('TTS failed: ' + str(e))
            print('tts: %s is throttled here (%s) — redoing the whole narration with %s' % (v, e, chain[k + 1]), flush=True)
            continue
        json.dump(rs, open(os.path.join(work, 'tts-durations.json'), 'w', encoding='utf-8'), ensure_ascii=False)
        print('tts voice: %s' % v, flush=True)
        print('tts-durations.json written (%d beats)' % len(rs), flush=True)
        return

asyncio.run(main())
