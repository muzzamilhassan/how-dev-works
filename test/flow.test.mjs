// Flow template (tech-render/src/flow): cues land on the frame their word is said; the checker
// catches cues on words the sentence never says, missing items, unknown actions and still beats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findPhrase, cueFrame } from '../tech-render/src/flow/cues.ts';
import { checkFlow } from '../tech-render/check-flow.mjs';
import { ROOT } from './helpers.mjs';

test('flow cues: a phrase is found in the sentence words (punctuation and case ignored)', () => {
  const w = 'The client asks, and the server answers.'.split(' ');
  assert.equal(findPhrase(w, 'asks'), 2);
  assert.equal(findPhrase(w, 'server answers'), 5);
  assert.equal(findPhrase(w, 'Server'), 5);
  assert.equal(findPhrase(w, 'database'), -1);
  assert.equal(findPhrase('You type github dot com into your browser.'.split(' '), 'dot com'), 3);
});

test('flow cues: the cue frame is the beat start plus the word start, two frames early', () => {
  const beats = [
    { i: 0, startMs: 0, ms: 1000, words: [{ w: 'Hi', s: 0, d: 200 }] },
    { i: 1, startMs: 2000, ms: 2000, words: [{ w: 'The', s: 0, d: 100 }, { w: 'server', s: 500, d: 300 }, { w: 'answers.', s: 1000, d: 400 }] },
  ];
  assert.equal(cueFrame(beats, 1, undefined, 30), 60);
  assert.equal(cueFrame(beats, 1, 'server', 30), 60 + 15 - 2);
  assert.equal(cueFrame(beats, 1, 'answers', 30), 60 + 30 - 2);
  assert.equal(cueFrame(beats, 1, 'nothing', 30), 60, 'a phrase that is not said falls back to the beat start');
});

test('flow checker: the demo spec passes; broken cues, items and actions are caught', () => {
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'tech-render', 'demos', 'flow-demo-client-server-dns.json'), 'utf8'));
  const ok = checkFlow(demo);
  assert.deepEqual(ok.errors, []);
  assert.ok(!ok.warnings.some((w) => w.startsWith('beats with nothing moving')), 'every sentence moves something');
  const bad = structuredClone(demo);
  const sc = bad.concepts[0].scenes[0];
  sc.cues.push({ b: 1, at: 'database', do: 'in', id: 'app' });
  sc.cues.push({ b: 1, at: 'open', do: 'explode', id: 'app' });
  sc.cues.push({ b: 1, at: 'open', do: 'in', id: 'ghost-of-nothing' });
  sc.items.push({ id: 'e9', type: 'edge', from: 'app', to: 'nope' });
  const r = checkFlow(bad);
  assert.ok(r.errors.some((e) => e.includes('"database" is not said in beat 1')));
  assert.ok(r.errors.some((e) => e.includes('unknown action "explode"')));
  assert.ok(r.errors.some((e) => e.includes('"ghost-of-nothing" is not an item')));
  assert.ok(r.errors.some((e) => e.includes('edge "e9" joins a missing item')));
});

test('flow thumbnail: the plan picks a busy middle scene once its cues fired, and frames its items', async () => {
  const { flowThumbPlan } = await import('../tools/episode-thumbnail.mjs');
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'tech-render', 'demos', 'flow-demo-client-server-dns.json'), 'utf8'));
  let t = 300;
  const beats = demo.beats.map((b, i) => { const ws = b.text.split(' '); const ms = ws.length * 330; const r = { i, startMs: t, ms, words: ws.map((w, k) => ({ w, s: k * 330, d: 300 })) }; t += ms + 300; return r; });
  const p = flowThumbPlan(demo, { beats, fps: 30 });
  const n = beats.length;
  assert.ok(p.beat >= n * 0.15 && p.beat <= n * 0.85, `middle beat (${p.beat})`);
  assert.ok(p.box.x >= 0 && p.box.y >= 200 && p.box.x + p.box.w <= 1500 && p.box.y + p.box.h <= 1080, JSON.stringify(p.box));
  assert.ok(p.frame > 0);
});
