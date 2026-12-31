# Gemini TTS engine for tts.py (voice "gemini:<Name>", e.g. gemini:Charon).
#
# The free tier allows only ~10 requests a day and ~3 a minute, so the narration is sent in a few
# big chunks (CHUNK_CHARS of text, ~3 minutes of speech each), not one request per beat: a Short
# is 1 request, a long episode ~3. Gemini returns plain audio with no word timings, so each
# chunk is transcribed with faster-whisper (open source, CPU) for word times, matched back to the
# script words (difflib), and cut into the per-beat clips tts.py's callers expect.
# Any failure raises GeminiError; tts.py then redoes the whole narration with the next voice.
import base64, difflib, json, os, re, subprocess, tempfile, time, urllib.error, urllib.request, wave

RATE = 24000                    # Gemini TTS: 16-bit mono PCM at 24 kHz
CHUNK_CHARS = 2600              # ~3 min of speech per request
MIN_COVERAGE = 0.75             # share of script words whisper must find, or the chunk is rejected
PAUSE_S = 22                    # between requests: the free tier allows ~3 a minute
MODELS = [m for m in os.environ.get('GEMINI_TTS_MODEL', 'gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts').split(',') if m]
STYLE = ('Read this like a calm, friendly software engineer explaining something to a colleague: '
         'natural pace, warm, conversational, not like an announcer. Pause briefly at each line break.')


class GeminiError(Exception):
    pass


def norm(w):
    return re.sub(r'[^a-z0-9]', '', (w or '').lower())


def chunk_beats(beats, max_chars=CHUNK_CHARS):
    out, cur, n = [], [], 0
    for b in beats:
        t = len(b['text']) + 1
        if cur and n + t > max_chars:
            out.append(cur); cur, n = [], 0
        cur.append(b); n += t
    if cur:
        out.append(cur)
    return out


def align(script_words, heard):
    """script_words: [str]; heard: [(word, start_s, end_s)] from whisper.
    Returns ([(start_s, end_s)] per script word, coverage). Unmatched words are spread evenly
    between their matched neighbours."""
    a = [norm(w) for w in script_words]
    b = [norm(h[0]) for h in heard]
    times = [None] * len(a)
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    matched = 0
    for blk in sm.get_matching_blocks():
        for k in range(blk.size):
            if a[blk.a + k]:
                times[blk.a + k] = (heard[blk.b + k][1], heard[blk.b + k][2])
                matched += 1
    total = sum(1 for w in a if w) or 1
    end_all = heard[-1][2] if heard else 0.0
    i = 0
    while i < len(times):
        if times[i] is not None:
            i += 1; continue
        j = i
        while j < len(times) and times[j] is None:
            j += 1
        lo = times[i - 1][1] if i > 0 else 0.0
        hi = times[j][0] if j < len(times) else max(lo, end_all)
        step = max(0.0, hi - lo) / (j - i)
        for k in range(i, j):
            s = lo + (k - i) * step
            times[k] = (s, s + max(0.05, step * 0.9))
        i = j
    return times, matched / total


def synth(text, voice, key, log=print):
    body = json.dumps({
        'contents': [{'parts': [{'text': STYLE + '\n\n' + text}]}],
        'generationConfig': {'responseModalities': ['AUDIO'],
                             'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': voice}}}},
    }).encode()
    last = None
    for model in MODELS:
        for attempt in range(3):
            req = urllib.request.Request(
                'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent' % model, data=body,
                headers={'Content-Type': 'application/json', 'x-goog-api-key': key}, method='POST')
            try:
                with urllib.request.urlopen(req, timeout=600) as r:
                    j = json.loads(r.read().decode())
                parts = (j.get('candidates') or [{}])[0].get('content', {}).get('parts', [])
                data = next((p['inlineData']['data'] for p in parts if p.get('inlineData')), None)
                if not data:
                    raise GeminiError('%s: no audio in the reply' % model)
                return base64.b64decode(data), model
            except urllib.error.HTTPError as e:
                msg = e.read().decode(errors='replace')[:200].replace('\n', ' ')
                last = '%s %d: %s' % (model, e.code, msg)
                if e.code == 429:
                    raise GeminiError('quota: ' + last)          # daily/minute limit: fall back now
                if e.code >= 500 and attempt < 2:
                    log('gemini %s %d — retrying in 20 s' % (model, e.code)); time.sleep(20); continue
                break                                            # 4xx: try the next model
            except (urllib.error.URLError, TimeoutError) as e:
                last = '%s: %s' % (model, e)
                if attempt < 2:
                    time.sleep(10); continue
                break
    raise GeminiError(last or 'no Gemini TTS model answered')


def transcribe(wav_path, _model=[]):
    try:
        from faster_whisper import WhisperModel
    except Exception as e:
        raise GeminiError('faster-whisper is not installed (%s)' % str(e)[:80])
    if not _model:
        _model.append(WhisperModel(os.environ.get('WHISPER_MODEL', 'base.en'), device='cpu', compute_type='int8'))
    # hand whisper 16 kHz float samples, not a file path: its file decoder (PyAV) changed its
    # open() arguments under faster-whisper 1.1.1 (run 53000074306: 'metadata_errors')
    import numpy as np
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        pass
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav_path, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', tmp.name], check=True)
    with wave.open(tmp.name, 'rb') as w:
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    os.unlink(tmp.name)
    segs, _ = _model[0].transcribe(samples, language='en', word_timestamps=True, vad_filter=False, beam_size=5)
    return [(w.word, float(w.start), float(w.end)) for s in segs for w in (s.words or [])]


def write_wav(path, pcm):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes(pcm)


def narrate(beats, voice, work, log=print):
    key = (os.environ.get('GEMINI_API_KEY') or '').strip()
    if not key:
        raise GeminiError('GEMINI_API_KEY is not set')
    rs = []
    chunks = chunk_beats(beats)
    log('gemini: %d beats in %d request(s), voice %s' % (len(beats), len(chunks), voice))
    for ci, chunk in enumerate(chunks):
        if ci:
            time.sleep(PAUSE_S)
        pcm, model = synth('\n'.join(b['text'] for b in chunk), voice, key, log)
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
            write_wav(tmp.name, pcm)
        heard = transcribe(tmp.name)
        os.unlink(tmp.name)
        words = [(bi, w) for bi, b in enumerate(chunk) for w in b['text'].split()]
        times, cov = align([w for _, w in words], heard)
        log('gemini chunk %d: %.1f s audio (%s), %d/%d words heard (%.0f%%)' %
            (ci + 1, len(pcm) / 2 / RATE, model, round(cov * len(words)), len(words), cov * 100))
        if cov < MIN_COVERAGE:
            raise GeminiError('chunk %d: only %.0f%% of the words were heard — audio and script disagree' % (ci + 1, cov * 100))
        total_s = len(pcm) / 2 / RATE
        for bi, b in enumerate(chunk):
            idx = [k for k, (x, _) in enumerate(words) if x == bi]
            s0 = max(0.0, times[idx[0]][0] - 0.05)
            e0 = times[idx[-1]][1] + 0.15
            if bi + 1 < len(chunk):
                nxt = times[[k for k, (x, _) in enumerate(words) if x == bi + 1][0]][0]
                e0 = min(e0, max(s0 + 0.1, nxt - 0.02))
            e0 = min(e0, total_s)
            clip = pcm[int(s0 * RATE) * 2:int(e0 * RATE) * 2]
            out = os.path.join(work, 'beat-%02d.mp3' % b['i'])
            with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
                write_wav(tmp.name, clip)
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp.name, '-c:a', 'libmp3lame', '-q:a', '2', out], check=True)
            os.unlink(tmp.name)
            ws = [{'w': words[k][1], 's': int(round((times[k][0] - s0) * 1000)),
                   'd': max(1, int(round((times[k][1] - times[k][0]) * 1000)))} for k in idx]
            end = ws[-1]['s'] + ws[-1]['d']
            log('tts ok beat %d (%d ms, %d words, gemini)' % (b['i'], end, len(ws)))
            rs.append({'i': b['i'], 'ms': end, 'words': ws})
    return rs
