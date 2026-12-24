// tech-render/check-spec.mjs — the shape-check in front of the diagram renderer.
// Committed specs must pass; a small scene-mode fixture (test/fixtures/spec-scene.json)
// is broken one rule at a time and must fail with that rule's message.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone } from './helpers.mjs';

const RENDER = path.join(ROOT, 'tech-render');
const CHECK = path.join(RENDER, 'check-spec.mjs');
const FIXTURE = readJson(path.join(ROOT, 'test', 'fixtures', 'spec-scene.json'));

const dir = tmpDir('hdw-spec-');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let n = 0;
function checkSpec(spec) {
  const file = path.join(dir, `spec-${++n}.json`);
  writeJson(file, spec);
  return runNode(CHECK, [file], { cwd: RENDER });
}
function checkMutated(mutate) {
  const s = clone(FIXTURE);
  mutate(s);
  return checkSpec(s);
}
const panel = (s, id) => s.panels.find((p) => p.id === id);

test('every spec in tech-render/specs/index.json passes', () => {
  const index = readJson(path.join(RENDER, 'specs', 'index.json'));
  // status "rejected" = kept for the record, failed a later rule, never picked for render
  const files = index.specs.filter((e) => e.status !== 'rejected').map((e) => e.file).filter((f) => fs.existsSync(path.join(RENDER, f)));
  assert.ok(files.length > 0, 'no committed specs found');
  for (const f of files) {
    const r = runNode(CHECK, [f], { cwd: RENDER });
    assert.equal(r.code, 0, `${f}\n${r.out}`);
    assert.match(r.stdout, /: OK \(/);
  }
});

test('fixture spec passes (baseline for the failure cases)', () => {
  const r = checkSpec(FIXTURE);
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /fixture-scene: OK/);
});

const FAILURES = [
  ['panel beat out of range', (s) => { panel(s, 'api').beat = 99; }, /panels\[0\]\(api\): beat 99 out of range/],
  ['badge beat out of range', (s) => { s.badges = [{ t: '01', beat: -1 }]; }, /badges\[0\]: beat -1 out of range/],
  ['scenes without chapters', (s) => { delete s.chapters; }, /scenes: true needs chapters/],
  ['chapters out of order', (s) => { s.chapters[1].beat = 0; }, /chapters\[1\]: beat 0 must be after/],
  ['status on a panel that already left', (s) => { s.statuses[0].beat = 4; }, /statuses\[0\]: beat 4 is after panel "db" has left \(beat 3\)/],
  ['status before its panel appears', (s) => { s.statuses[0].beat = 0; }, /statuses\[0\]: beat 0 is before panel "db" appears/],
  ['status on a missing panel', (s) => { s.statuses[0].panel = 'cache'; }, /panel "cache" does not exist/],
  ['longform estimate under 330 s', (s) => { s.longform = true; }, /longform: estimated ~\d+s .* needs ≥ 330s/],
  ['window too short for its lines', (s) => { panel(s, 'term').h = 80; }, /panels\[2\]\(term\): terminal with 2 line\(s\) needs h ≥ \d+ \(has 80\)/],
  ['window too narrow for its longest line', (s) => { panel(s, 'term').lines[0] = '$ ' + 'x'.repeat(56); panel(s, 'term').w = 300; }, /needs w ≥ \d+ .* \(has 300\)/],
  ['window line over 60 chars', (s) => { panel(s, 'term').lines.push('y'.repeat(61)); panel(s, 'term').h = 600; panel(s, 'term').y = 300; }, /lines\[2\]: 61 chars — max 60/],
  ['lines on a plain card', (s) => { panel(s, 'api').lines = ['hello']; }, /lines only works on kind terminal\/browser\/phone/],
  ['unknown panel kind', (s) => { panel(s, 'term').kind = 'tablet'; }, /kind "tablet" not in/],
  ['originality: reference channel store name', (s) => { s.hook.text = 'POST /cxbcart/orders'; }, /originality: "cxbcart"/],
  ['originality: reference channel persona', (s) => { s.beats[0].text = 'Maya presses buy and a request leaves her browser.'; }, /originality: "Maya"/],
  ['edge end touches no panel (scene mode)', (s) => { s.edges[0].path = 'M 440 350 L 1500 900'; }, /edges\[0\]\(e-api-db\): end point \(1500,900\) touches no panel/],
  ['edge outlives the panel it starts on', (s) => { s.edges[0].keep = true; }, /edges\[0\]\(e-api-db\): start point .* touches no panel that is on screen for the whole edge/],
  ['unknown color', (s) => { panel(s, 'db').color = 'teal'; }, /color "teal" not in/],
  ['panel overflows the frame', (s) => { panel(s, 'db').x = 1800; }, /x\+w=2040 overflows width/],
  ['panel covers the captions', (s) => { panel(s, 'term').y = 820; }, /panels\[2\]\(term\): y\+h=980 enters the caption band .* keep y\+h ≤ 940/],
  ['scene opens on an empty canvas', (s) => { s.chapters[1].beat = 2; panel(s, 'term').beat = 5; }, /scene "THE PROOF" \(beats 2–5\): no panel, compare or takeaways card in its first 3 beats/],
  ['nothing new on screen for too long', (s) => {
    for (let k = 0; k < 10; k++) { s.beats.push({ i: s.beats.length, text: 'The order row waits on disk while the lock is held.' }); s.accentPerBeat?.push(s.accentPerBeat.at(-1)); }
  }, /pacing: nothing new appears on screen for more than 8 beats at beats 5–15/],
  ['duplicate panel id', (s) => { panel(s, 'db').id = 'api'; s.statuses = []; s.edges = []; }, /duplicate id/],
];

for (const [name, mutate, rule] of FAILURES) {
  test(`fails: ${name}`, () => {
    const r = checkMutated(mutate);
    assert.equal(r.code, 1, `expected exit 1\n${r.out}`);
    assert.match(r.stderr, rule);
  });
}

test('edge endpoint in mid-air is only a warning for legacy map specs (no scenes)', () => {
  const r = checkMutated((s) => { delete s.scenes; s.edges[0].path = 'M 440 350 L 1500 900'; });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /WARN: edges\[0\]\(e-api-db\): end point \(1500,900\) touches no panel/);
});

test('missing spec file fails', () => {
  const r = runNode(CHECK, [path.join(dir, 'nope.json')], { cwd: RENDER });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no spec file given/);
});
