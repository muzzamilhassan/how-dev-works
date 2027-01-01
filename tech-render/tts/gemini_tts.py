# Gemini TTS engine for tts.py (voice "gemini:<Name>", e.g. gemini:Charon).
#
# The free tier allows only ~10 requests a day and ~3 a minute, so the narration is sent in a few
# big chunks (CHUNK_CHARS of text, ~3 minutes of speech each), not one request per beat: a Short
# is 1 request, a long episode ~3. Gemini returns plain audio with no word timings, so each
# chunk is transcribed with faster-whisper (open source, CPU) for word times, matched back to the
# script words (difflib), and cut into the per-beat clips tts.py's callers expect.
# Any failure raises GeminiError; tts.py then redoes the whole narration with the next voice.
import base64, difflib, json, math, os, re, subprocess, tempfile, time, urllib.error, urllib.request, wave

RATE = 24000                    # Gemini TTS: 16-bit mono PCM at 24 kHz
CHUNK_CHARS = 2600              # ~3 min of speech per request
MIN_COVERAGE = 0.75             # share of script words whisper must find, or the chunk is rejected
PAUSE_S = 22                    # between requests: the free tier allows ~3 a minute
MODELS = [m for m in os.environ.get('GEMINI_TTS_MODEL', 'gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts').split(',') if m]
# No style instruction is sent: Gemini READ IT ALOUD at the start of every chunk — both a long
# paragraph and the short documented "Say in a ... voice:" form (Jan 1 2027) — and once skipped
# the first words of the script after it. Charon's own delivery is already calm. Set
# GEMINI_TTS_STYLE to try one again; cut_chunk drops any instruction it hears read (leak_end).
STYLE = os.environ.get('GEMINI_TTS_STYLE', '')


def prompt(text):
    return (STYLE + '\n' + text) if STYLE else text


class GeminiError(Exception):
    pass


class DroppedWords(GeminiError):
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


def heard_flags(script_words, heard):
    """Per script word: did whisper hear it (matched in the alignment)?"""
    a = [norm(w) for w in script_words]
    b = [norm(h[0]) for h in heard]
    ok = [False] * len(a)
    for blk in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(blk.size):
            ok[blk.a + k] = bool(a[blk.a + k])
    return ok


NUMBERISH = set('zero one two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion point percent'.split())


def dropped(script_words, heard, pcm):
    """Stretches of >= 5 script words Gemini did not say: whisper heard none of them AND where
    they belong (between the heard words around them) there is >= 1 s of mostly silence. Whisper
    also misses words that WERE said — there the audio is full of speech, so it is not flagged.
    Returns [(first, last)] script word indices."""
    a = [norm(w) for w in script_words]
    b = [norm(h[0]) for h in heard]
    ok = [False] * len(a)
    for blk in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(blk.size):
            ok[blk.a + k] = True
    bpos = {}
    for blk in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(blk.size):
            bpos[blk.a + k] = blk.b + k
    rms = _rms(pcm)
    thr = _quiet(rms)
    out, i = [], 0
    while i < len(a):
        if ok[i] or a[i] in NUMBERISH or re.match(r'^\d', a[i]):
            i += 1; continue
        j = i
        while j < len(a) and not ok[j]:
            j += 1
        words = [w for w in a[i:j] if w and w not in NUMBERISH and not re.match(r'^\d', w)]
        if len(words) >= 5:
            nb = bpos.get(j)
            t1 = heard[nb][1] if nb is not None else len(pcm) / 2 / RATE
            # the heard word just before the gap (a matched one, or e.g. a leaked instruction)
            pb = bpos[i - 1] if i > 0 and (i - 1) in bpos else (nb - 1 if nb else -1)
            t0 = heard[pb][2] if pb is not None and pb >= 0 else 0.0
            frames = rms[int(t0 / HOP_S):int(t1 / HOP_S)]
            speech = sum(1 for v in frames if v >= thr)
            if t1 - t0 >= 1.0 and speech < 0.3 * max(1, len(frames)):
                out.append((i, j - 1))
        i = j
    return out


def synth(text, voice, key, log=print):
    body = json.dumps({
        'contents': [{'parts': [{'text': prompt(text)}]}],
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


# ---- cutting a chunk into beats
# Whisper's word END times run early (the falling tail of a sentence is quiet, so it is not
# "heard"), and cutting there clipped the last syllable of every sentence. So each beat is cut
# in the real silence between two sentences: the longest quiet stretch (by loudness) between
# the end of one sentence and the start of the next, searched a little past both estimates.
# The tail of the sentence always stays in its clip; edges get a short fade (no clicks).
HOP_S = 0.01                    # loudness frames every 10 ms, 20 ms long
LEAD_S = 0.05                   # silence kept before the first word of a clip
TAIL_S = 0.22                   # silence kept after the last sound of a clip
POP_X = 1.8                     # a stretch this many times louder than speech (p90) is a pop
GAP_S = 0.10                    # a pause this long ends a sentence (a stop consonant's closure is shorter)


def _rms(pcm):
    from array import array
    x = array('h'); x.frombytes(pcm[:len(pcm) // 2 * 2])
    hop, win = int(RATE * HOP_S), int(RATE * 0.02)
    sq = [v * v for v in x]
    out, n = [], max(1, (len(x) - win) // hop + 1)
    for i in range(n):
        seg = sq[i * hop:i * hop + win]
        out.append(math.sqrt(sum(seg) / max(1, len(seg)) + 1e-9))
    return out


def _quiet(rms):
    loud = sorted(rms)[int(len(rms) * 0.9)] if rms else 1.0
    return max(loud * 0.04, 60.0)          # below this a frame is silence (breath and tails are above)


def beat_cuts(pcm, spans, nwords=None, start=0.0, sure=None, edges=None):
    """spans: per beat (first word start, last word end) in seconds, from whisper; nwords: words
    per beat (for the clip-length check); start: where the narration begins (after a leaked
    instruction); sure: per boundary, True when whisper clearly heard the words on both sides
    (then its estimate is trusted: a pause inside a sentence, e.g. after a colon, is not taken).
    edges: per beat (end of its last word, start of its first word) where whisper heard them, else
    None — a cut never falls before a heard last word ends or after a heard first word starts.
    Returns per beat (clip start, clip end) in seconds."""
    rms = _rms(pcm)
    thr = _quiet(rms)
    total = len(pcm) / 2 / RATE
    f = lambda t: int(max(0, min(len(rms) - 1, round(t / HOP_S))))
    def runs(lo, hi):                                     # quiet stretches in [lo, hi]: (start, length)
        out, st = [], None
        for k in range(lo, hi + 2):
            q = k <= hi and rms[k] < thr
            if q and st is None: st = k
            if not q and st is not None: out.append((st, k - st)); st = None
        return out
    # Each sentence boundary is a real pause (Gemini pauses at every line break), but whisper's
    # times can be off by seconds where it lost its place. So all boundaries of the chunk are
    # chosen together (dynamic programming) from the real pauses near whisper's estimates: a
    # boundary wants a long pause close to its estimate, and each clip a length that fits its
    # word count (a 14-word sentence never becomes a 0.4 s clip).
    n = len(spans)
    ests = [(spans[i][1] + spans[i + 1][0]) / 2 for i in range(n - 1)]
    allruns = [r for r in runs(f(start), len(rms) - 1) if r[1] * HOP_S >= 0.15]
    centre = lambda r: (r[0] + r[1] / 2) * HOP_S
    exp = None
    if nwords and sum(nwords):
        rate = sum(nwords) / max(1.0, total - start)             # words per second, this chunk
        exp = [max(0.4, w / rate) for w in nwords]
    # whisper's estimate only nudges (it can be ~6 s off where it skipped a sentence); the pause
    # length and the clip lengths decide
    def own(i, r):
        w = 0.9 if (sure and sure[i]) else (0.08 if exp else 0.25)
        return -min(r[1] * HOP_S, 0.6) + w * abs(centre(r) - ests[i])
    def fit(j, d):                                                # clip j lasting d seconds
        if d < 0.25: return 99.0
        return 1.5 * abs(math.log(d / exp[j])) if exp else 0.0
    bounds = []
    if n > 1:
        # where whisper clearly heard both sides, the cut MUST fall between them (a preference was
        # not enough: the clip-length fit once pulled a cut into the sentence before — run of Jan 1
        # 2027, sentences 2-9 shifted by one); elsewhere, pauses up to 8 s from the estimate
        def window(i):
            if sure and sure[i]:
                lo_t, hi_t = spans[i][1] - 0.15, spans[i + 1][0] + 0.15
                # inside this window short gaps count too (a breath splits the real pause in two)
                inside = [r for r in runs(f(lo_t), f(hi_t)) if r[1] * HOP_S >= 0.05 and lo_t <= centre(r) <= hi_t]
                # the LAST gap before the next sentence: the previous one keeps its whole ending
                if inside: return [max(inside, key=centre)]
                k0, k1 = f(lo_t), f(hi_t)
                return [(k0 + int(min(range(max(1, k1 - k0 + 1)), key=lambda j: rms[min(len(rms) - 1, k0 + j)])), 1)]
            return [r for r in allruns if abs(centre(r) - ests[i]) <= 8.0] or [(f(ests[i]), 1)]
        cand = [window(i) for i in range(n - 1)]
        cost = [[own(0, r) + fit(0, centre(r) - start) for r in cand[0]]]
        back = [[-1] * len(cand[0])]
        for i in range(1, n - 1):
            row, bk = [], []
            for r in cand[i]:
                best, arg = 1e18, 0
                for k, q in enumerate(cand[i - 1]):
                    c = cost[i - 1][k] + fit(i, centre(r) - centre(q))
                    if c < best: best, arg = c, k
                row.append(best + own(i, r)); bk.append(arg)
            cost.append(row); back.append(bk)
        last = [cost[-1][k] + fit(n - 1, total - centre(q)) for k, q in enumerate(cand[-1])]
        k = min(range(len(last)), key=lambda j: last[j])
        for i in range(n - 2, -1, -1):
            bounds.append(centre(cand[i][k])); k = back[i][k]
        bounds.reverse()
    # safety: never cut a heard word off its sentence — move the cut to the first pause after the last
    # word (or the last pause before the next sentence's first word); runs of Jan 1 2027 lost
    # "forwarding" and "dead" to the next clip
    if edges:
        small = runs(0, len(rms) - 1)
        for i in range(len(bounds)):
            le = edges[i][0] if edges[i] else None
            fs = edges[i + 1][1] if i + 1 < len(edges) and edges[i + 1] else None
            if le is not None and bounds[i] < le - 0.02:
                after = [r for r in small if r[0] * HOP_S >= le - 0.03 and r[1] * HOP_S >= 0.03 and (fs is None or (r[0] + r[1] / 2) * HOP_S <= fs + 0.05)]
                if after: bounds[i] = centre(min(after, key=lambda r: r[0]))
            if fs is not None and bounds[i] > fs + 0.02:
                before = [r for r in small if (r[0] + r[1]) * HOP_S <= fs + 0.03 and r[1] * HOP_S >= 0.03 and (le is None or (r[0] + r[1] / 2) * HOP_S >= le - 0.05)]
                if before: bounds[i] = centre(max(before, key=lambda r: r[0]))
    # the chunk's last sentence ends where its last stretch of speech ends: a short blip after it
    # (a breath, a click) is dropped. Speech = loud stretches, gaps under 60 ms bridged, >= 0.35 s.
    segs, st, quiet = [], None, 0
    for k in range(f(spans[-1][0]), len(rms)):
        if rms[k] >= thr:
            if st is None: st = k
            quiet, last = 0, k
        elif st is not None:
            quiet += 1
            if quiet * HOP_S >= 0.06:
                segs.append((st, last)); st = None
    if st is not None: segs.append((st, last))
    speech = [sg for sg in segs if (sg[1] - sg[0]) * HOP_S >= 0.35]
    total_end = min(total, speech[-1][1] * HOP_S + 0.02 + TAIL_S) if speech else total
    cuts = []
    for i, (a, e) in enumerate(spans):
        s0 = bounds[i - 1] if i else start
        e0 = bounds[i] if i < len(bounds) else total_end
        # trim the silence at the edges: first / last loud frame inside the clip
        ks = [k for k in range(f(s0), f(e0) + 1) if rms[k] >= thr]
        if ks:
            s0 = max(s0, ks[0] * HOP_S - LEAD_S)
            e0 = min(e0, ks[-1] * HOP_S + 0.02 + TAIL_S)
        cuts.append((max(0.0, s0), min(total, max(e0, s0 + 0.1))))
    return cuts


def leak_end(pcm, heard):
    """If the reply starts by reading the instruction aloud (any version of it), the time the
    narration proper starts (the first pause after the instruction), else 0.0."""
    style_words = set(norm(w) for w in (STYLE + ' Say in a calm warm conversational voice like a friendly engineer talking to a colleague with a short pause at each line break Read this like a calm friendly software engineer explaining something to a colleague natural pace warm conversational not like an announcer Pause briefly at each line break').split()) - {''}
    hw = [(norm(w), a, e) for w, a, e in heard]
    last = None
    for k, (w, a, e) in enumerate(hw[:40]):
        if w in style_words and ('break' == w or 'colleague' == w or k < 12):
            last = k
    if last is None or last < 5:
        return 0.0
    hits = sum(1 for w, _, _ in hw[:last + 1] if w in style_words)
    if hits < 0.7 * (last + 1):
        return 0.0
    rms = _rms(pcm)
    thr = _quiet(rms)
    k0 = int(hw[last][2] / HOP_S)
    run = 0
    for k in range(max(0, k0 - 20), len(rms)):
        run = run + 1 if rms[k] < thr else 0
        if run * HOP_S >= 0.15 and k - run >= k0 - 20:
            while k < len(rms) and rms[k] < thr: k += 1
            return max(0.0, k * HOP_S - LEAD_S)
    return 0.0


def mute_pops(pcm, spans, log=print):
    """Gemini sometimes adds a short, very loud pop between two lines (2-4x louder than the
    voice). Between sentences (after one's last word, before the next's first) any stretch far
    louder than speech is muted; quiet tails and breaths are left alone."""
    from array import array
    rms = _rms(pcm)
    loud = sorted(rms)[int(len(rms) * 0.9)] if rms else 1.0
    thr, pop = _quiet(rms), loud * POP_X
    total_f = len(rms)
    f = lambda t: int(max(0, min(total_f - 1, round(t / HOP_S))))
    x = array('h'); x.frombytes(pcm[:len(pcm) // 2 * 2])
    hop, n = int(RATE * HOP_S), 0
    for i in range(len(spans)):
        lo = f(spans[i][1] + 0.05)
        hi = f(spans[i + 1][0] - 0.03) if i + 1 < len(spans) else total_f - 1
        k = lo
        while k <= hi:
            if rms[k] >= pop:
                a, b = k, k
                while a > lo and rms[a - 1] >= thr: a -= 1
                while b < hi and rms[b + 1] >= thr: b += 1
                for j in range(a * hop, min(len(x), (b + 2) * hop)):
                    x[j] = 0
                n += 1; k = b + 1
            else:
                k += 1
    if n:
        log('gemini: muted %d pop(s) between sentences' % n)
    return x.tobytes()


def fade(pcm, fin_s=0.01, fout_s=0.06):
    from array import array
    x = array('h'); x.frombytes(pcm[:len(pcm) // 2 * 2])
    a, b = min(len(x), int(RATE * fin_s)), min(len(x), int(RATE * fout_s))
    for i in range(a):
        x[i] = int(x[i] * i / a)
    for i in range(b):
        x[len(x) - 1 - i] = int(x[len(x) - 1 - i] * i / b)
    return x.tobytes()


def cut_chunk(pcm, chunk, work, log=print, ci=0, model='gemini', strict=False):
    """Time one chunk of Gemini audio (whisper + align) and cut it into beat clips."""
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
    gone = dropped([w for _, w in words], heard, pcm)
    if gone and strict:
        raise DroppedWords('chunk %d: Gemini skipped "%s"' % (ci + 1, ' '.join(w for _, w in words[gone[0][0]:gone[0][1] + 1])))
    for g0, g1 in gone:
        log('gemini chunk %d: WARNING Gemini skipped "%s"' % (ci + 1, ' '.join(w for _, w in words[g0:g1 + 1])))
    spans = []
    for bi in range(len(chunk)):
        idx = [k for k, (x, _) in enumerate(words) if x == bi]
        spans.append((times[idx[0]][0], times[idx[-1]][1], idx))
    ok = heard_flags([w for _, w in words], heard)
    sure = [ok[spans[i][2][-1]] and ok[spans[i + 1][2][0]] and spans[i][1] <= spans[i + 1][0] + 0.05 for i in range(len(spans) - 1)]
    pcm = mute_pops(pcm, [(a, e) for a, e, _ in spans], log)
    start = leak_end(pcm, heard)
    if start:
        log('gemini chunk %d: the style instruction was read aloud — the narration starts at %.1f s' % (ci + 1, start))
    edges = [((times[sp[2][-1]][1] if ok[sp[2][-1]] else None), (times[sp[2][0]][0] if ok[sp[2][0]] else None)) for sp in spans]
    cuts = beat_cuts(pcm, [(a, e) for a, e, _ in spans], [len(b['text'].split()) for b in chunk], start, sure, edges)
    cuts = listen_fix(pcm, chunk, cuts, log, ci)
    rs = []
    for bi, b in enumerate(chunk):
        s0, e0 = cuts[bi]
        idx = spans[bi][2]
        clip = fade(pcm[int(s0 * RATE) * 2:int(e0 * RATE) * 2])
        out = os.path.join(work, 'beat-%02d.mp3' % b['i'])
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
            write_wav(tmp.name, clip)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp.name, '-c:a', 'libmp3lame', '-q:a', '2', out], check=True)
        os.unlink(tmp.name)
        ws = [{'w': words[k][1], 's': max(0, int(round((times[k][0] - s0) * 1000))),
               'd': max(1, int(round((times[k][1] - times[k][0]) * 1000)))} for k in idx]
        # ms = the whole clip, tail included: the timeline starts the next beat after it
        end = max(ws[-1]['s'] + ws[-1]['d'], int(round((e0 - s0) * 1000)))
        log('tts ok beat %d (%d ms, %d words, gemini)' % (b['i'], end, len(ws)))
        rs.append({'i': b['i'], 'ms': end, 'words': ws})
    return rs


def _hear(pcm):
    """Words whisper hears in a short piece of 24 kHz audio (normalised)."""
    import numpy as np
    if not transcribe.__defaults__[0]:                     # the model list transcribe() caches
        from faster_whisper import WhisperModel
        transcribe.__defaults__[0].append(WhisperModel(os.environ.get('WHISPER_MODEL', 'base.en'), device='cpu', compute_type='int8'))
    x = np.frombuffer(pcm[:len(pcm) // 2 * 2], dtype=np.int16).astype(np.float32) / 32768.0
    if len(x) < 2400:
        return []
    y = np.interp(np.arange(0, len(x), 1.5), np.arange(len(x)), x).astype(np.float32)   # 24 kHz -> 16 kHz
    segs, _ = transcribe.__defaults__[0][0].transcribe(y, language='en', beam_size=1, vad_filter=False)
    return [norm(w) for sg in segs for w in sg.text.split() if norm(w)]


def listen_fix(pcm, chunk, cuts, log=print, ci=0, probe=1.3):
    """Listen to every boundary: if the next clip starts with the previous sentence's last word (or
    a clip ends with the next sentence's first word), move the cut to the next (previous) pause.
    Whisper's chunk timings can be ~0.5 s off; this checks the real audio."""
    rms = _rms(pcm)
    thr = _quiet(rms)
    total = len(pcm) / 2 / RATE
    B = lambda t: int(max(0, min(len(pcm) // 2, round(t * RATE)))) * 2
    def gaps(a, b):   # quiet stretches (>= 50 ms) between a and b seconds: their centres
        out, st = [], None
        for k in range(int(a / HOP_S), min(len(rms), int(b / HOP_S) + 1)):
            q = rms[k] < thr
            if q and st is None: st = k
            if not q and st is not None:
                if (k - st) * HOP_S >= 0.05: out.append((st + k) / 2 * HOP_S)
                st = None
        return out
    same = lambda a, b: a == b or (len(a) >= 4 and len(b) >= 4 and (a.startswith(b[:4]) or b.startswith(a[:4])))
    moved = 0
    for i in range(len(cuts) - 1):
        last = norm(chunk[i]['text'].split()[-1]); first = norm(chunk[i + 1]['text'].split()[0])
        if last == first:
            continue
        for _ in range(3):
            t = cuts[i + 1][0]
            head = _hear(pcm[B(t):B(min(total, t + probe))])
            if head and same(head[0], last) and not same(head[0], first):
                nxt = [g for g in gaps(t + 0.08, min(total, t + 2.0))]
                if not nxt: break
                t2 = nxt[0]
                cuts[i] = (cuts[i][0], max(cuts[i][0] + 0.1, t2)); cuts[i + 1] = (t2, max(t2 + 0.1, cuts[i + 1][1])); moved += 1
                continue
            tail = _hear(pcm[B(max(0.0, cuts[i][1] - probe)):B(cuts[i][1])])
            if tail and same(tail[-1], first) and not same(tail[-1], last):
                prv = [g for g in gaps(max(0.0, cuts[i][1] - 2.0), cuts[i][1] - 0.08)]
                if not prv: break
                t2 = prv[-1]
                cuts[i] = (cuts[i][0], max(cuts[i][0] + 0.1, t2)); cuts[i + 1] = (min(t2, cuts[i + 1][0]), cuts[i + 1][1]); moved += 1
                continue
            break
    if moved:
        log('gemini chunk %d: listening moved %d cut(s) to the right pause' % (ci + 1, moved))
    return cuts


def chunk_path(work, ci, text=''):
    # tech-render/out/gemini-chunks/ (git-ignored, not under public/ so renders don't copy it);
    # named by the chunk's text, so episodes never overwrite each other's audio
    d = os.environ.get('GEMINI_CHUNK_DIR') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'out', 'gemini-chunks')
    os.makedirs(d, exist_ok=True)
    import hashlib
    return os.path.join(d, 'chunk-%s.wav' % hashlib.sha1(text.encode('utf-8')).hexdigest()[:12])


def chunk_text(chunk):
    return '\n'.join(b['text'] for b in chunk)


def narrate(beats, voice, work, log=print):
    key = (os.environ.get('GEMINI_API_KEY') or '').strip()
    if not key:
        raise GeminiError('GEMINI_API_KEY is not set')
    rs = []
    chunks = chunk_beats(beats)
    log('gemini: %d beats in %d request(s), voice %s' % (len(beats), len(chunks), voice))
    for ci, chunk in enumerate(chunks):
        if ci and not os.path.exists(chunk_path(work, ci, chunk_text(chunk))):
            time.sleep(PAUSE_S)
        rs += voice_chunk(chunk, voice, key, work, log, ci)
    return rs


def voice_chunk(chunk, voice, key, work, log, ci, reuse=True):
    """One request; if Gemini skipped words, one more (then accept it with a warning).
    Work in parts: audio already saved for this exact text is reused (no request)."""
    saved = chunk_path(work, ci, chunk_text(chunk))
    if reuse and os.environ.get('GEMINI_FRESH') != '1' and os.path.exists(saved) and os.path.getsize(saved) > 1000:
        with wave.open(saved, 'rb') as w:
            pcm = w.readframes(w.getnframes())
        log('gemini chunk %d: reusing saved audio (no request)' % (ci + 1))
        return cut_chunk(pcm, chunk, work, log, ci, 'saved')
    for attempt in (1, 2):
        pcm, model = synth(chunk_text(chunk), voice, key, log)
        write_wav(chunk_path(work, ci, chunk_text(chunk)), pcm)   # kept: recut() re-cuts without new requests
        try:
            return cut_chunk(pcm, chunk, work, log, ci, model, strict=attempt == 1)
        except DroppedWords as e:
            log('%s — asking again in %d s' % (e, PAUSE_S))
            time.sleep(PAUSE_S)


def recut(beats, work, log=print):
    """Cut the saved chunk audio again (after a cutting fix) — no Gemini requests."""
    rs = []
    for ci, chunk in enumerate(chunk_beats(beats)):
        with wave.open(chunk_path(work, ci, chunk_text(chunk)), 'rb') as w:
            pcm = w.readframes(w.getnframes())
        rs += cut_chunk(pcm, chunk, work, log, ci, 'saved')
    return rs


if __name__ == '__main__':
    # python tts/gemini_tts.py recut <outdir>   (reads tts/tts-input.json, writes <outdir>/tts-durations.json)
    import sys
    if len(sys.argv) == 3 and sys.argv[1] == 'recut':
        here = os.path.dirname(os.path.abspath(__file__))
        beats = json.load(open(os.path.join(here, 'tts-input.json'), encoding='utf-8'))
        rs = recut(beats, sys.argv[2])
        json.dump(rs, open(os.path.join(sys.argv[2], 'tts-durations.json'), 'w', encoding='utf-8'), ensure_ascii=False)
        print('recut: tts-durations.json written (%d beats)' % len(rs))
    # python tts/gemini_tts.py redo <outdir> <chunk no> [voice]   (one new request for that chunk, then recut)
    elif len(sys.argv) >= 4 and sys.argv[1] == 'redo':
        here = os.path.dirname(os.path.abspath(__file__))
        beats = json.load(open(os.path.join(here, 'tts-input.json'), encoding='utf-8'))
        ci = int(sys.argv[3]) - 1
        voice_chunk(chunk_beats(beats)[ci], sys.argv[4] if len(sys.argv) > 4 else 'Charon',
                    (os.environ.get('GEMINI_API_KEY') or '').strip(), sys.argv[2], print, ci, reuse=False)
        rs = recut(beats, sys.argv[2])
        json.dump(rs, open(os.path.join(sys.argv[2], 'tts-durations.json'), 'w', encoding='utf-8'), ensure_ascii=False)
        print('redo: chunk %d voiced again; tts-durations.json written (%d beats)' % (ci + 1, len(rs)))
