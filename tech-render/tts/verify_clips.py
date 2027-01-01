# Check the voice clips of the last narration (public/tts) against the script:
#   python tts/verify_clips.py public/tts
# Each clip is transcribed (faster-whisper) and compared with its sentence (word match), and its
# last 200 ms must be quiet (a clip that ends on sound was cut mid-word or carries a pop).
# Exit 1 when a clip fails. Needs the voice tools (faster-whisper, ffmpeg).
import difflib, json, math, os, subprocess, sys
from array import array

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
from gemini_tts import norm, NUMBERISH
import re
keep = lambda ws: [w for w in ws if w and w not in NUMBERISH and not re.match(r'^\d', w)]  # '100,000' vs 'one hundred thousand'

work = sys.argv[1] if len(sys.argv) > 1 else 'public/tts'
beats = json.load(open(os.path.join(here, 'tts-input.json'), encoding='utf-8'))
from faster_whisper import WhisperModel
import numpy as np
model = WhisperModel(os.environ.get('WHISPER_MODEL', 'base.en'), device='cpu', compute_type='int8')
bad = 0
for b in beats:
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', os.path.join(work, 'beat-%02d.mp3' % b['i']),
                          '-f', 's16le', '-ac', '1', '-ar', '16000', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768
    segs, _ = model.transcribe(x, language="en", beam_size=5)
    segs = list(segs)
    heard = keep([norm(w) for s in segs for w in s.text.split()])
    said = keep([norm(w) for w in b['text'].split()])
    match = difflib.SequenceMatcher(None, said, heard, autojunk=False).ratio()
    a = array('h'); a.frombytes(raw[:len(raw) // 2 * 2])
    rms = lambda p, q: math.sqrt(sum(v * v for v in a[p:q]) / max(1, q - p))
    peak = max([rms(i, i + 320) for i in range(0, max(1, len(a) - 320), 1600)] or [1.0])
    tail = max(rms(len(a) - 3200, len(a) - 1600), rms(len(a) - 1600, len(a))) / max(peak, 1.0)
    problems = []
    if match < 0.7: problems.append('words %.0f%% match' % (match * 100))
    if tail > 0.12: problems.append('ends on sound (%.0f%% of peak)' % (tail * 100))
    if problems:
        bad += 1
        print('beat %02d: %s\n   said : %s\n   heard: %s' % (b['i'], ', '.join(problems), b['text'], ' '.join(s.text.strip() for s in segs)))
print('verify: %d/%d clips OK' % (len(beats) - bad, len(beats)))
sys.exit(1 if bad else 0)
