# Kokoro (open-source, Apache 2.0, runs on the CPU) voice samples + a word-timing check.
#   python tts/kokoro-voices.py am_michael,bm_george,... out/kokoro-voices
# Writes <out>/<voice>.wav (24 kHz) and prints, per voice: seconds of audio, seconds to make it,
# and whether per-word start/end times came back (the captions need them).
import os, sys, time
import numpy as np
import soundfile as sf
from kokoro import KPipeline

TEXT = ("Your app sends every query to one database. Then traffic grows, and you get a thousand reads every second. "
        "Most of them never change anything, but they still wait in line behind every write. "
        "So you keep copies of the database on other machines. One place to write, many places to read.")

voices = [v.strip() for v in sys.argv[1].split(',') if v.strip()]
out = sys.argv[2] if len(sys.argv) > 2 else 'out/kokoro-voices'
os.makedirs(out, exist_ok=True)
pipes = {}
print('%-14s %7s %7s %s' % ('voice', 'audio s', 'make s', 'word timings'), flush=True)
for v in voices:
    lang = v[0]  # a = American, b = British (the voice prefix decides the pipeline)
    if lang not in pipes:
        pipes[lang] = KPipeline(lang_code=lang)
    t0 = time.time()
    chunks, words, timed = [], 0, 0
    for r in pipes[lang](TEXT, voice=v, speed=1.0):
        chunks.append(np.asarray(r.audio))
        for tok in (r.tokens or []):
            words += 1
            if getattr(tok, 'start_ts', None) is not None and getattr(tok, 'end_ts', None) is not None:
                timed += 1
    audio = np.concatenate(chunks)
    sf.write(os.path.join(out, v + '.wav'), audio, 24000)
    print('%-14s %7.1f %7.1f %d/%d tokens timed' % (v, len(audio) / 24000, time.time() - t0, timed, words), flush=True)
