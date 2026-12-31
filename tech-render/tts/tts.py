# TTS driver. make.mjs writes tts-input.json here, then runs: python tts.py <outdir>
# Output: <outdir>/beat-NN.mp3 + <outdir>/tts-durations.json = [{i, ms, words:[{w,s,d}]}]
# Engines, by TTS_VOICE:
#   gemini:<Name>   Google Gemini TTS (GEMINI_API_KEY; free tier ~10 requests/day) — the narration
#                   goes in ~3-minute chunks, word times come from faster-whisper (gemini_tts.py)
#   kokoro:<voice>  Kokoro-82M — open-source (Apache 2.0) model on the local CPU: no key, no quota,
#                   no throttling. Needs `pip install kokoro soundfile` (+ CPU torch) and ffmpeg.
#   anything else   edge-tts (Microsoft's free online voices).
# A voice that fails falls back to the next one in the chain (gemini → TTS_FREE_BACKUP (kokoro) →
# TTS_EDGE_BACKUP → TTS_FALLBACK_VOICE), always redoing the WHOLE narration: one voice per video.
import json, os, re, subprocess, sys, asyncio, tempfile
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
voice = (os.environ.get('TTS_VOICE') or '').strip() or 'gemini:Charon'
fallback = os.environ.get('TTS_FALLBACK_VOICE', 'en-US-GuyNeural').strip()
edge_backup = os.environ.get('TTS_EDGE_BACKUP', 'en-US-BrianNeural').strip()  # first backup after a kokoro voice
free_backup = os.environ.get('TTS_FREE_BACKUP', 'kokoro:am_michael').strip()  # first backup after a gemini voice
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

def speed_of(rate):
    m = re.match(r'^([+-]?\d+)%$', rate or '')
    return 1.0 + (int(m.group(1)) / 100.0 if m else 0.0)

def kokoro_words(tokens, offset_s):
    # misaki splits "don't" into "do" + "n't" and punctuation into its own tokens; join tokens up
    # to the next space so words match the script's whitespace-split words (captions align on them)
    words, cur = [], None
    for t in tokens or []:
        if cur is None:
            cur = {'w': '', 's': None, 'e': None}
        cur['w'] += t.text or ''
        if getattr(t, 'start_ts', None) is not None and cur['s'] is None:
            cur['s'] = t.start_ts
        if getattr(t, 'end_ts', None) is not None:
            cur['e'] = t.end_ts
        if getattr(t, 'whitespace', ''):
            words.append(cur); cur = None
    if cur:
        words.append(cur)
    out, last = [], 0.0
    for w in words:
        if not re.search(r'\w', w['w']):
            continue  # a lone punctuation mark
        s_ = w['s'] if w['s'] is not None else last
        e_ = w['e'] if w['e'] is not None else s_ + 0.2
        last = e_
        out.append({'w': w['w'], 's': int(round((offset_s + s_) * 1000)), 'd': max(1, int(round((e_ - s_) * 1000)))})
    return out

def narrate_kokoro(name):
    try:
        import numpy as np
        import soundfile as sf
        from kokoro import KPipeline
    except Exception as e:
        raise VoiceThrottled('kokoro is not installed here (%s)' % str(e)[:80])
    try:
        pipe = KPipeline(lang_code=name[0])  # a = American, b = British: must match the voice prefix
        rs = []
        for b in beats:
            chunks, words, t = [], [], 0.0
            for r in pipe(b['text'], voice=name, speed=speed_of(rate)):
                a = np.asarray(r.audio, dtype=np.float32)
                words += kokoro_words(r.tokens, t)
                chunks.append(a)
                t += len(a) / 24000.0
            if not chunks or not words:
                raise VoiceThrottled('beat %d: no audio or no word timings' % b['i'])
            out = os.path.join(work, 'beat-%02d.mp3' % b['i'])
            with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
                sf.write(tmp.name, np.concatenate(chunks), 24000)
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp.name, '-ar', '24000', '-ac', '1',
                            '-c:a', 'libmp3lame', '-q:a', '2', out], check=True)
            os.unlink(tmp.name)
            end = words[-1]['s'] + words[-1]['d']
            print('tts ok beat %d (%d ms, %d words, kokoro)' % (b['i'], end, len(words)), flush=True)
            rs.append({'i': b['i'], 'ms': end, 'words': words})
        return rs
    except VoiceThrottled:
        raise
    except Exception as e:
        raise VoiceThrottled('kokoro failed: %s' % str(e)[:120])

def narrate_gemini(name):
    sys.path.insert(0, here)
    try:
        import gemini_tts
    except Exception as e:
        raise VoiceThrottled('gemini engine unavailable (%s)' % str(e)[:80])
    try:
        return gemini_tts.narrate(beats, name, work, log=lambda m: print(m, flush=True))
    except gemini_tts.GeminiError as e:
        raise VoiceThrottled(str(e)[:200])
    except Exception as e:
        raise VoiceThrottled('gemini failed: %s' % str(e)[:160])

async def narrate(voice, limit):
    if voice.startswith('gemini:'):
        return narrate_gemini(voice.split(':', 1)[1])
    if voice.startswith('kokoro:'):
        return narrate_kokoro(voice.split(':', 1)[1])
    rs, budget = [], {'used': 0, 'limit': limit}
    for b in beats:            # sequential — edge-tts rate-limits parallel streams
        rs.append(await one(b, voice, budget))
        await asyncio.sleep(GAP_S)   # a small gap between beats keeps us under the throttle
    return rs

async def main():
    chain = [voice]
    extra = ([free_backup, edge_backup] if voice.startswith('gemini:') else
             [edge_backup] if voice.startswith('kokoro:') else [])
    for v in extra + [fallback]:
        if v and v not in chain:
            chain.append(v)
    for k, v in enumerate(chain):
        last_voice = k == len(chain) - 1
        try:
            rs = await narrate(v, None if last_voice else RETRY_BUDGET)
        except VoiceThrottled as e:
            if last_voice:
                raise RuntimeError('TTS failed: ' + str(e))
            print('tts: %s failed here (%s) — redoing the whole narration with %s' % (v, e, chain[k + 1]), flush=True)
            continue
        json.dump(rs, open(os.path.join(work, 'tts-durations.json'), 'w', encoding='utf-8'), ensure_ascii=False)
        print('tts voice: %s' % v, flush=True)
        print('tts-durations.json written (%d beats)' % len(rs), flush=True)
        return

asyncio.run(main())
