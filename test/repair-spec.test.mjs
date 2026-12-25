// tech-render/repair-spec.mjs — targeted repair for AI-written specs. The integration tests
// break the real published spec the way the AI did on 2026-12-23 (edge in mid-air, atWord past
// the beat's end, status after its panel left), run the real check-spec, and repair offline.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone, asLayoutV2 } from './helpers.mjs';
import { parseCheckErrors, parseVoiceWarnings, buildRepairPrompt, applyRepair, lifetime, splitGlobal, wordsNeeded, applyExtend } from '../tech-render/repair-spec.mjs';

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

test('layout v2: title-fit and narration errors are item repairs; fixing those items makes the spec pass', () => {
  // the hand-written spec under the v2 rules: cards sized for the old 19px titles, one beat says "pg_trgm"
  const s = clone(SPEC);
  s.layoutVersion = 2;
  const r = check(s);
  assert.equal(r.code, 1, r.out);
  const { targeted, global } = parseCheckErrors(r.out);
  assert.deepEqual(global, [], 'no whole-spec error: its scenes already fill and balance the frame');
  const keys = [...targeted.keys()];
  assert.ok(keys.includes('beats[61]'), keys.join(', '));
  assert.ok(keys.filter((k) => k.startsWith('panels[')).length >= 5, keys.join(', '));
  assert.ok(keys.every((k) => /^(panels|beats)\[/.test(k)), keys.join(', '));
  assert.match(targeted.get('beats[61]')[0], /snake_case identifier aloud \("pg_trgm"\)/);
  const prompt = buildRepairPrompt(s, targeted)[1].content;
  assert.match(prompt, /start at y >= 140/);
  assert.match(prompt, /reads every symbol/);
  const v2 = asLayoutV2(SPEC);
  const fixed = applyRepair(s, keys, Object.fromEntries(keys.map((k) => { const [, c, i] = k.match(/^(\w+)\[(\d+)\]$/); return [k, v2[c][Number(i)]]; })));
  assert.equal(check(fixed.spec).code, 0);
});

test('layout v2: scene coverage and balance errors are whole-spec (rewrite), not item repairs', () => {
  const { targeted, global } = parseCheckErrors([
    '[check] ERROR: scene "THE INDEX" (beats 23–39): content covers only 5.8% of the 1920x940 canvas even at its busiest beat (beat 30) — needs ≥ 12%. Use bigger cards',
    '[check] ERROR: scene "THE INDEX" (beats 23–39): content is lopsided at its busiest beat (beat 30): it spans x 140–1400, leaving the right quarter of the frame empty.',
    '[check] ERROR: edges[2](e-q): label "scan" (chip 73x40 centred on 960,590) covers panel cache while both are on screen — move lx/ly',
    '[check] ERROR: statuses[1]: pill "ROW WRITTEN" (174x38, over the top-right corner of db) covers panel queue while both are on screen',
    '[check] ERROR: counters[0](orders): y=60 is in the headline band — content boxes start at y ≥ 140',
    '[check] ERROR: compares[0](scan-vs-tree): y=90 is in the headline band — content boxes start at y ≥ 140',
  ].join('\n'));
  assert.deepEqual([...targeted.keys()], ['edges[2]', 'statuses[1]', 'counters[0]', 'compares[0]']);
  assert.equal(global.length, 2);
  assert.equal(splitGlobal(global).shortfall, null);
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

test('voice warnings become item repairs for beats/takeaways only; errors and outro are not picked up', () => {
  const out = [
    "[check] WARN: beats[35].text: voice: a hype intensifier (\"dramatically\") — give the number instead; keep the words that elements' atWord point at",
    '[check] WARN: takeaways[1]: voice: an AI buzzword ("crucial") — use the plain word or the number',
    '[check] WARN: outro: voice: a moral one-liner ("simple, right") — cut it',
    '[check] WARN: edges[0](e-api-db): end point (1500,900) touches no panel',
    '[check] ERROR: beats[2].text: reads a code semicolon aloud (";")',
  ].join('\n');
  const v = parseVoiceWarnings(out);
  assert.deepEqual([...v.keys()], ['beats[35]', 'takeaways[1]']);
  assert.match(v.get('beats[35]')[0], /^beats\[35\]\.text: voice: a hype intensifier/);
  assert.deepEqual(parseCheckErrors(out).targeted.has('beats[35]'), false, 'a warning is never an error repair');
});

test('the repair prompt asks for code in plain words and never for spelled-out symbols', () => {
  const s = clone(SPEC);
  const prompt = buildRepairPrompt(s, new Map([['beats[0]', ['beats[0].text: reads a code semicolon aloud (";")']]]))[1].content;
  assert.match(prompt, /never name a symbol \("semicolon"/);
  assert.match(prompt, /say what it does in plain words/);
  assert.doesNotMatch(prompt, /say code, paths, URLs and snake_case names in plain words/);
});
