// tech-render/repair-spec.mjs — targeted repair for AI-written specs. The integration tests
// break the real published spec the way the AI did on 2026-12-23 (edge in mid-air, atWord past
// the beat's end, status after its panel left), run the real check-spec, and repair offline.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone } from './helpers.mjs';
import { parseCheckErrors, buildRepairPrompt, applyRepair, lifetime, splitGlobal, wordsNeeded, applyExtend } from '../tech-render/repair-spec.mjs';

const RENDER = path.join(ROOT, 'tech-render');
const CHECK = path.join(RENDER, 'check-spec.mjs');
const SPEC = readJson(path.join(RENDER, 'specs', '2026-12-24-why-is-my-query-slow.json'));
const dir = tmpDir('hdw-repair-');
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
const check = (s) => { const f = path.join(dir, `s${++n}.json`); writeJson(f, s); return runNode(CHECK, [f], { cwd: RENDER }); };

// the three item errors, made on a copy of the real spec
function broken() {
  const s = clone(SPEC);
  s.edges[0].path = 'M 5 5 C 1540 570 1460 560 1420 500';           // start point in mid-air
  s.statuses[0].atWord = 99;                                          // past the beat's last word
  const p = s.panels.find((x) => x.id === s.statuses[1].panel);
  s.statuses[1].beat = lifetime(s, p)[1];                             // the beat its panel leaves
  return s;
}

test('the real error text from the failed 2026-12-23 run is sorted into item and whole-spec errors', () => {
  const out = [
    '[check] WARN: panels overlap while both on screen: a ↔ b',
    '[check] ERROR: edges[4](e-pool-acquire): start point (930,250) touches no panel that is on screen for the whole edge (beats 19–24)',
    '[check] ERROR: edges[5](e-pool-release): end point (930,250) touches no panel that is on screen for the whole edge (beats 21–24)',
    '[check] ERROR: counters[1](saved): atWord=13 must be an integer 0–10 (beat 50 text has 11 words)',
    '[check] ERROR: statuses[1]: beat 13 is after panel "gateway" has left (beat 10)',
    '[check] ERROR: statuses[1].t: 1–18 chars',
    '[check] ERROR: longform: estimated ~250s (80 beats, 700 words) — needs ≥ 330s',
    '[check] 2026-12-23-db-connections-exp: 6 error(s) — fix the spec',
  ].join('\r\n');
  const { targeted, global } = parseCheckErrors(out);
  assert.deepEqual([...targeted.keys()], ['edges[4]', 'edges[5]', 'counters[1]', 'statuses[1]']);
  assert.equal(targeted.get('statuses[1]').length, 2);
  assert.equal(global.length, 1);
  assert.match(global[0], /^longform:/);
});

test('broken real spec: check-spec reports only item errors, and the repair prompt is small', () => {
  const s = broken();
  const r = check(s);
  assert.notEqual(r.code, 0);
  const { targeted, global } = parseCheckErrors(r.out);
  assert.deepEqual(global, []);
  assert.deepEqual([...targeted.keys()].sort(), ['edges[0]', 'statuses[0]', 'statuses[1]']);
  const msgs = buildRepairPrompt(s, targeted);
  const chars = msgs.reduce((t, m) => t + m.content.length, 0);
  // the old full-spec repair was ~10.7k tokens; Groq free tier refuses > 8000 per request.
  // 62 panels + 103 beats is a big episode; ~3.5 chars/token → this stays well under.
  assert.ok(chars < 14000, `repair prompt is ${chars} chars`);
  assert.match(msgs[1].content, /edges\[0\]/);
  assert.match(msgs[1].content, /on screen beats \d+-\d+/);
});

test('a correct reply patches the items and the spec passes check-spec again', () => {
  const s = broken();
  const { targeted } = parseCheckErrors(check(s).out);
  const keys = [...targeted.keys()];
  // what a good model reply looks like: the original (valid) items back
  const reply = Object.fromEntries(keys.map((k) => { const [, c, i] = k.match(/^(\w+)\[(\d+)\]$/); return [k, SPEC[c][Number(i)]]; }));
  const r = applyRepair(s, keys, reply);
  assert.deepEqual(r.applied.sort(), keys.sort());
  const after = check(r.spec);
  assert.equal(after.code, 0, after.out);
});

test('null drops only droppable items, highest index first; unasked keys are ignored', () => {
  const s = broken();
  const r = applyRepair(s, ['statuses[0]', 'statuses[1]', 'panels[0]'], {
    'statuses[0]': null, 'statuses[1]': null, 'panels[0]': null, 'edges[3]': { id: 'sneaky' },
  });
  assert.deepEqual(r.dropped, ['statuses[0]', 'statuses[1]']);
  assert.deepEqual(r.ignored, ['panels[0]']);
  assert.equal(r.spec.statuses.length, SPEC.statuses.length - 2);
  assert.deepEqual(r.spec.statuses[0], SPEC.statuses[2]);
  assert.equal(r.spec.panels.length, SPEC.panels.length);
  assert.deepEqual(r.spec.edges[3], SPEC.edges[3]);
  assert.notEqual(s.statuses.length, r.spec.statuses.length, 'input spec is not mutated');
});

test('a missing key or a non-object value leaves the item as it was', () => {
  const s = broken();
  const r = applyRepair(s, ['edges[0]', 'statuses[0]'], { 'statuses[0]': 'fixed!' });
  assert.deepEqual(r.ignored, ['edges[0]', 'statuses[0]']);
  assert.deepEqual(r.spec.edges[0], s.edges[0]);
});

test('splitGlobal pulls out the length shortfall; wordsNeeded matches check-spec\'s speech rate', () => {
  const { shortfall, other } = splitGlobal([
    'longform: estimated ~316s (85 beats, 856 words) — needs ≥ 330s (300s publish minimum + margin). Add beats: ~3 more of 12-16 words.',
    'takeawaysBeat: beat 85 out of range (0–82)',
  ]);
  assert.deepEqual(shortfall, { est: 316, min: 330 });
  assert.deepEqual(other, ['takeawaysBeat: beat 85 out of range (0–82)']);
  // +6% → 180.2 wpm; (14s + 5s margin) × 180.2 / 60 = 57.06 → 58
  assert.equal(wordsNeeded({ rate: '+6%' }, shortfall), 58);
  assert.equal(splitGlobal(['scenes: must be true/false']).shortfall, null);
});

test('applyExtend appends after the existing words, adds a full stop if missing, and skips bad entries', () => {
  const s = { beats: [{ text: 'First beat.' }, { text: 'No stop here' }, { text: 'x'.repeat(395) }, { text: 'Last.' }] };
  const r = applyExtend(s, { 0: 'One more  sentence.', 1: 'Added.', 2: 'Too long now.', 9: 'Out of range.', 3: 42, '-1': 'neg' });
  assert.equal(r.spec.beats[0].text, 'First beat. One more sentence.');
  assert.equal(r.spec.beats[1].text, 'No stop here. Added.');
  assert.equal(r.spec.beats[2].text, 'x'.repeat(395), 'would pass 400 chars → skipped');
  assert.equal(r.spec.beats[3].text, 'Last.');
  assert.deepEqual(r.used, [0, 1]);
  assert.equal(r.added, 4);
  assert.equal(s.beats[0].text, 'First beat.', 'input spec is not mutated');
});
