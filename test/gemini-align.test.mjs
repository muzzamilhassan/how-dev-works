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
