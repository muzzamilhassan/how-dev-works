// Gemini TTS has no word timings: tech-render/tts/gemini_tts.py transcribes each chunk with
// faster-whisper and matches the heard words back to the script (align), then cuts the beats.
// These check the pure parts (no network, no whisper): matching, gap filling, chunking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const PY = ['python3', 'python'].find((p) => spawnSync(p, ['--version']).status === 0);
const run = (code) => {
  const r = spawnSync(PY, ['-c', code], { cwd: path.join(ROOT, 'tech-render', 'tts'), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('gemini align: heard words map onto script words; unheard ones are filled between neighbours', { skip: !PY && 'no python' }, () => {
  const out = run(`
import json, gemini_tts as g
script = 'Then traffic grows, and you get 1,000 reads.'.split()
heard = [(' Then',2.4,2.6),(' traffic',2.6,3.0),(' grows,',3.0,3.4),(' and',3.5,3.6),(' you',3.6,3.7),(' get',3.7,3.9),(' a',3.9,4.0),(' thousand',4.0,4.4),(' reads.',4.4,4.9)]
t, c = g.align(script, heard)
print(json.dumps({'t': t, 'c': c}))`);
  assert.ok(out.c >= 0.85 && out.c < 1, `coverage ${out.c}`);
  const [then, , , , , get, thousand, reads] = out.t;
  assert.deepEqual(then, [2.4, 2.6]);
  assert.deepEqual(reads, [4.4, 4.9]);
  assert.ok(thousand[0] >= get[1] && thousand[1] <= reads[0], '"1,000" (heard as "a thousand") sits between its neighbours');
});

test('gemini align: a transcript that does not match the script has low coverage (the chunk is rejected)', { skip: !PY && 'no python' }, () => {
  const out = run(`
import json, gemini_tts as g
t, c = g.align('Your app sends every query to one database.'.split(), [(' Hello',0,0.3),(' world',0.3,0.6)])
print(json.dumps({'c': c, 'n': len(t), 'min': g.MIN_COVERAGE}))`);
  assert.equal(out.n, 8);
  assert.ok(out.c < out.min);
});

test('gemini chunks: beats are grouped into few big requests, never splitting a beat', { skip: !PY && 'no python' }, () => {
  const out = run(`
import json, gemini_tts as g
print(json.dumps([[b['i'] for b in c] for c in g.chunk_beats([{'i': i, 'text': 'x' * 900} for i in range(7)])]))`);
  assert.deepEqual(out, [[0, 1], [2, 3], [4, 5], [6]]);
});

test('gemini cuts: each beat is cut in the silence between sentences, its quiet tail kept (whisper ends run early)', { skip: !PY && 'no python' }, () => {
  const out = run(`
import json, math, struct, gemini_tts as g
R = g.RATE
def tone(sec, amp):
    return [int(amp * math.sin(2 * math.pi * 180 * i / R)) for i in range(int(sec * R))]
# sentence 1: 0.0-1.0 loud, 1.0-1.3 a quiet falling tail, silence to 1.8; sentence 2: 1.8-3.0
x = tone(1.0, 9000) + tone(0.3, 1200) + [0] * int(0.5 * R) + tone(1.2, 9000) + [0] * int(0.4 * R)
pcm = struct.pack('<%dh' % len(x), *x)
# whisper says sentence 1 ends at 0.9 (early: the tail is not "heard")
print(json.dumps(g.beat_cuts(pcm, [(0.0, 0.9), (1.85, 2.9)])))`);
  const [[s1, e1], [s2, e2]] = out;
  assert.ok(e1 >= 1.3, `sentence 1 keeps its tail (ends ${e1})`);
  assert.ok(e1 < 1.8 && s2 > 1.3 && s2 <= 1.8, `cut inside the silence (${e1} / ${s2})`);
  assert.ok(e2 >= 3.0 && e2 <= 3.4, `last clip ends after the speech, silence trimmed (${e2})`);
  assert.equal(s1, 0);
});

test('gemini cuts: a breath before the next sentence goes with that sentence, not glued to the end of the last one', { skip: !PY && 'no python' }, () => {
  const out = run(`
import json, math, struct, gemini_tts as g
R = g.RATE
def tone(sec, amp, hz=180):
    return [int(amp * math.sin(2 * math.pi * hz * i / R)) for i in range(int(sec * R))]
# s1 0-1.0 | silence 1.0-1.6 | breath 1.6-1.9 | silence 1.9-2.0 | s2 2.0-3.0 | silence | breath at the very end 3.4-3.6
x = tone(1.0, 9000) + [0] * int(0.6 * R) + tone(0.3, 7000, 90) + [0] * int(0.1 * R) + tone(1.0, 9000) + [0] * int(0.4 * R) + tone(0.2, 7000, 90) + [0] * int(0.1 * R)
pcm = struct.pack('<%dh' % len(x), *x)
# whisper puts sentence 2's first word late (2.1) and ends sentence 1 on time
print(json.dumps(g.beat_cuts(pcm, [(0.0, 1.0), (2.1, 3.0)])))`);
  const [[, e1], [s2, e2]] = out;
  assert.ok(e1 >= 1.0 && e1 < 1.6, `clip 1 ends in the pause before the breath (${e1})`);
  assert.ok(s2 < 1.6, `clip 2 starts with the breath (${s2})`);
  assert.ok(e2 >= 3.0 && e2 < 3.4, `the trailing breath after the last sentence is dropped (${e2})`);
});

test('gemini pops: a very loud pop between two sentences is muted; speech and quiet tails are kept', { skip: !PY && 'no python' }, () => {
  const out = run(`
import json, math, struct, gemini_tts as g
R = g.RATE
def tone(sec, amp, hz=180):
    return [int(amp * math.sin(2 * math.pi * hz * i / R)) for i in range(int(sec * R))]
# s1 0-1.0 (amp 5000) | tail 1.0-1.2 (amp 800) | silence | POP 1.5-1.65 (amp 20000) | silence | s2 2.0-3.0
x = tone(1.0, 5000) + tone(0.2, 800) + [0] * int(0.3 * R) + tone(0.15, 20000, 400) + [0] * int(0.35 * R) + tone(1.0, 5000)
pcm = g.mute_pops(struct.pack('<%dh' % len(x), *x), [(0.0, 1.0), (2.0, 3.0)], log=lambda m: None)
y = struct.unpack('<%dh' % (len(pcm) // 2), pcm)
peak = lambda a, b: max(abs(v) for v in y[int(a * R):int(b * R)])
print(json.dumps({'pop': peak(1.5, 1.65), 'tail': peak(1.0, 1.2), 's1': peak(0.2, 0.8), 's2': peak(2.2, 2.8)}))`);
  assert.equal(out.pop, 0);
  assert.ok(out.tail > 700 && out.s1 > 4900 && out.s2 > 4900, JSON.stringify(out));
});

test('gemini dropped words: a silent gap where words belong is flagged; words whisper missed over speech are not', { skip: !PY && 'no python' }, () => {
  const out = run(`
import json, math, struct, gemini_tts as g
R = g.RATE
def tone(sec, amp=5000):
    return [int(amp * math.sin(2 * math.pi * 180 * i / R)) for i in range(int(sec * R))]
script = 'When Noor opens her Byteburger history the first page loads fast and then more words follow here'.split()
# audio: 0-1 speech (leaked), 1-4 SILENCE (Noor ... history never said), 4-6 speech, 6-9 speech whisper misheard
x = tone(1.0) + [0] * int(3.0 * R) + tone(2.0) + tone(3.0)
pcm = struct.pack('<%dh' % len(x), *x)
heard = [('Say', 0.1, 0.9), ('the', 4.0, 4.2), ('first', 4.2, 4.5), ('page', 4.5, 4.9), ('loads', 4.9, 5.3), ('fast', 5.3, 5.8), ('zzz', 6.0, 8.9)]
print(json.dumps(g.dropped(script, heard, pcm)))`);
  assert.deepEqual(out, [[0, 5]], 'only "When Noor opens her Byteburger history" (silence), not the misheard tail (speech)');
});

test('gemini cuts: where whisper clearly heard both sides, a longer pause inside a sentence (after a colon) is not taken as the boundary', { skip: !PY && 'no python' }, () => {
  const out = run(`
import json, math, struct, gemini_tts as g
R = g.RATE
def tone(sec, amp=6000):
    return [int(amp * math.sin(2 * math.pi * 180 * i / R)) for i in range(int(sec * R))]
# "Follow one request:" 0-1.2 | colon pause 0.7 s | "show my balance." 1.9-3.0 | pause 0.35 s | next sentence 3.35-6.0
x = tone(1.2) + [0] * int(0.7 * R) + tone(1.1) + [0] * int(0.35 * R) + tone(2.65) + [0] * int(0.3 * R)
pcm = struct.pack('<%dh' % len(x), *x)
spans = [(0.0, 3.0), (3.35, 6.0)]
print(json.dumps({'sure': g.beat_cuts(pcm, spans, [6, 14], 0.0, [True]), 'unsure': g.beat_cuts(pcm, spans, [6, 14], 0.0, [False])}))`);
  assert.ok(out.sure[0][1] >= 3.0 && out.sure[1][0] <= 3.35, `sure: the cut sits between the sentences (${JSON.stringify(out.sure)})`);
});
