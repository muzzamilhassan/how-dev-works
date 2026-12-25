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

// ---------- layout v2 (visual-quality rules): errors with "layoutVersion": 2, warnings without
// The fixture laid out to pass them: two wide cards across the frame in the first scene
// (8.2% covered, x 160–1760), one big centred terminal in the second (11.5%, centred on 960).
function v2() {
  const s = clone(FIXTURE);
  s.layoutVersion = 2;
  Object.assign(panel(s, 'api'), { x: 160, y: 300, w: 460, h: 160 });
  Object.assign(panel(s, 'db'), { x: 1300, y: 300, w: 460, h: 160 });
  Object.assign(panel(s, 'term'), { x: 560, y: 300, w: 800, h: 260 });
  Object.assign(s.edges[0], { path: 'M 620 380 L 1300 380', lx: 960, ly: 350 });
  return s;
}
const checkV2 = (mutate) => { const s = v2(); mutate(s); return checkSpec(s); };

test('layout v2: the laid-out fixture passes every layout rule', () => {
  const r = checkSpec(v2());
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.stdout, /WARN/);
});

const V2_FAILURES = [
  ['coverage floor: an almost empty scene', (s) => {
    Object.assign(panel(s, 'api'), { w: 240, h: 100 });
    Object.assign(panel(s, 'db'), { x: 1520, w: 240, h: 100 });
    Object.assign(s.edges[0], { path: 'M 400 350 L 1520 350' });
  }, /scene "THE REQUEST" \(beats 0–2\): content covers only 2\.7% of the 1920x940 canvas even at its busiest beat \(beat 1\) — needs ≥ 6%/],
  ['coverage floor: a middle scene needs 12% (the same 11.5% passes as the last scene)', (s) => {
    s.chapters.push({ beat: 5, label: 'RECAP' });
  }, /scene "THE PROOF" \(beats 3–4\): content covers only 11\.5% .* needs ≥ 12%/],
  ['balance: everything in the left 3/4, the right quarter empty', (s) => {
    Object.assign(panel(s, 'db'), { x: 700 });
    Object.assign(s.edges[0], { path: 'M 620 380 L 700 380', lx: 660 });
  }, /scene "THE REQUEST" \(beats 0–2\): content is lopsided at its busiest beat \(beat 1\): it spans x 160–1160, leaving the right quarter of the frame empty/],
  ['headline band: a panel under the headline', (s) => {
    Object.assign(panel(s, 'api'), { y: 100 });
    Object.assign(s.edges[0], { path: 'M 620 180 L 1300 380' });
  }, /panels\[0\]\(api\): y=100 is in the headline band — content boxes start at y ≥ 140/],
  ['headline band: a counter under the headline', (s) => {
    s.counters = [{ id: 'orders', x: 1500, y: 60, beat: 1, from: 0, to: 42 }];
  }, /counters\[0\]\(orders\): y=60 is in the headline band/],
  ['card title wider than its card', (s) => {
    panel(s, 'api').title = 'APPLICATION GATEWAY SERVER';
  }, /panels\[0\]\(api\): title "APPLICATION GATEWAY SERVER" needs ~\d+px at 30px but the card has ~\d+px — widen w to ≥ \d+/],
  ['edge label chip covers a panel the edge does not connect', (s) => {
    s.panels.push({ id: 'cache', title: 'CACHE', x: 800, y: 560, w: 320, h: 140, beat: 1, color: 'violet' });
    Object.assign(s.edges[0], { lx: 960, ly: 590 });
  }, /edges\[0\]\(e-api-db\): label "INSERT" \(chip \d+x40 centred on 960,590\) covers panel cache while both are on screen/],
  ['status pill covers another panel', (s) => {
    s.panels.push({ id: 'queue', title: 'QUEUE', x: 1500, y: 150, w: 300, h: 140, beat: 1, color: 'violet' });
  }, /statuses\[0\]: pill "ROW WRITTEN" .* covers panel queue while both are on screen/],
  ['narration reads a SQL statement aloud', (s) => {
    s.beats[3].text = 'From a terminal you run SELECT * FROM orders WHERE id = 42; and watch the reply.';
  }, /beats\[3\]\.text: reads a SQL statement aloud \("SELECT \* FROM orders WHERE id = 42;/],
  ['layoutVersion must be an integer', (s) => { s.layoutVersion = '2'; }, /layoutVersion: "2" must be an integer ≥ 1/],
];
for (const [name, mutate, rule] of V2_FAILURES) {
  test(`layout v2 fails: ${name}`, () => {
    const r = checkV2(mutate);
    assert.equal(r.code, 1, `expected exit 1\n${r.out}`);
    assert.match(r.stderr, rule);
  });
}

test('layout v2: narration lint catches code, not prose', () => {
  const CODE = [
    ['Then you type $ ssh deploy@prod and press enter.', /a shell command/],
    ['The browser opens https://shop.example/orders for you.', /a URL/],
    ['The client checks known_hosts for the server key.', /a snake_case identifier/],
    ['The cache maps key -> value in memory.', /code symbols/],
    ['The query ends with LIMIT 10;', /a code semicolon/],
    ['The planner reads id = 42 and picks the index.', /an assignment/],
    ['The key lives in ~/.ssh/id_ed25519 on your laptop.', /a snake_case identifier|a file path/],
    // run 51751573533: lower-case SQL read aloud, then a repair spelled its ";" out
    ['SELECT count from orders where status is pending.', /a SQL statement/],
    ['You count the orders where status is pending-semicolon', /a code symbol spelled out/],
  ];
  for (const [text, rule] of CODE) {
    const r = checkV2((s) => { s.beats[3].text = text; });
    assert.equal(r.code, 1, `${text}\n${r.out}`);
    assert.match(r.stderr, new RegExp('beats\\[3\\]\\.text: reads ' + rule.source));
  }
  const PROSE = [
    'A single plan costs $5 a month and handles read/write traffic.',
    'You run select star from orders, and the database scans every row.',
    'The first lock is held; the second transaction waits in line.',
    'Two hundred one means created, and the row is safe on disk.',
    'A SELECT reads rows from the heap, one page at a time.',
  ];
  for (const text of PROSE) {
    const r = checkV2((s) => { s.beats[3].text = text; });
    assert.equal(r.code, 0, `${text}\n${r.out}`);
  }
});

test('voice lint: AI-script tells are warnings (never block), plain technical prose is clean', () => {
  const TELLS = [
    ["Here's the catch: the index is never used.", /a staged setup/],
    ["Let's dive into the buffer pool.", /a staged run-up/],
    ['Let that sink in.', /a moral one-liner/],
    ["It's not a bug, it's the planner doing its job.", /a staged "not X but Y" contrast/],
    ['The cache is a crucial piece of the read path.', /an AI buzzword/],
    ['Disk reads drop dramatically after that.', /a hype intensifier/],
    ['Imagine a table with a billion rows.', /"imagine"/],
    ['The rollout — delayed twice — starts Monday.', /an em-dash/],
  ];
  for (const [text, rule] of TELLS) {
    const r = checkV2((s) => { s.beats[3].text = text; });
    assert.equal(r.code, 0, `voice tells must never fail the check: ${text}\n${r.out}`);
    assert.match(r.stdout, new RegExp('WARN: beats\\[3\\]\\.text: voice: ' + rule.source));
  }
  const takeaway = checkV2((s) => { s.takeaways[0].t = 'A truly fast lookup'; });
  assert.match(takeaway.stdout, /WARN: takeaways\[0\]: voice: a hype intensifier/);
  const CLEAN = [
    'The second transaction waits until the first one releases its lock.',
    'The secret key never leaves the server.',
    'Unlock the row, and the waiting query runs in 2 ms.',
  ];
  for (const text of CLEAN) {
    const r = checkV2((s) => { s.beats[3].text = text; });
    assert.doesNotMatch(r.stdout, /voice:/, text);
  }
});

test('layout rules are only warnings for older specs (no layoutVersion) — approved specs still render', () => {
  const r = checkV2((s) => {
    delete s.layoutVersion;
    Object.assign(panel(s, 'api'), { y: 100 });
    Object.assign(s.edges[0], { path: 'M 620 180 L 1300 380' });
    panel(s, 'db').title = 'THE ORDERS DATABASE OF RECORD';
    s.beats[3].text = 'From a terminal you run SELECT * FROM orders WHERE id = 42; and watch the reply.';
    s.chapters.push({ beat: 5, label: 'RECAP' });
  });
  assert.equal(r.code, 0, r.out);
  for (const rule of [/WARN: panels\[0\]\(api\): y=100 is in the headline band/, /WARN: panels\[1\]\(db\): title "THE ORDERS DATABASE OF RECORD" needs/,
    /WARN: beats\[3\]\.text: reads a SQL statement aloud/, /WARN: scene "THE PROOF" \(beats 3–4\): content covers only 11\.5%/])
    assert.match(r.stdout, rule);
});

test('--layout-stats prints the coverage and extent the rules measure, per scene', () => {
  const s = v2();
  const file = path.join(dir, `spec-${++n}.json`);
  writeJson(file, s);
  const r = runNode(CHECK, [file, '--layout-stats'], { cwd: RENDER });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /LAYOUT scene "THE REQUEST" \(beats 0–2\): busiest beat 1, coverage 8\.2%, x 160–1760 \(mid 960\)/);
  assert.match(r.stdout, /LAYOUT scene "THE PROOF" \(beats 3–5\): busiest beat 3, coverage 11\.5%, x 560–1360 \(mid 960\)/);
});

test('missing spec file fails', () => {
  const r = runNode(CHECK, [path.join(dir, 'nope.json')], { cwd: RENDER });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no spec file given/);
});
