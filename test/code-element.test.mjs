// Code walkthrough panels ("kind": "code"): the pure planning in tech-render/src/codeLayout.ts
// (focus ranges, states, line diff, transition rows, size, timing), the check-spec rules in
// tech-render/checks/code.mjs (the scene fixture with a code panel added, broken one rule at a
// time), chapter merging, and — when tech-render's node_modules are installed — the Shiki
// highlighter the renderer uses.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone } from './helpers.mjs';
import {
  CODE, CODE_LANGS, CODE_TIMING, codeLang, codeNeeds, codePhase, codeStates, codeFocusBeats, diffLines, isEdit, parseFocus, planTransition,
} from '../tech-render/src/codeLayout.ts';
import { mergeChapters } from '../tech-render/chapter-spec.mjs';

const RENDER = path.join(ROOT, 'tech-render');
const CHECK = path.join(RENDER, 'check-spec.mjs');
const FIXTURE = readJson(path.join(ROOT, 'test', 'fixtures', 'spec-scene.json'));

// ---------- focus
test('parseFocus: numbers, "a-b" ranges and [a, b] pairs → sorted lines + merged ranges', () => {
  const f = parseFocus([5, '1-2', [3, 3], 9], 10);
  assert.deepEqual(f.lines, [1, 2, 3, 5, 9]);
  assert.deepEqual(f.ranges, [[1, 3], [5, 5], [9, 9]]);
  assert.deepEqual(f.errors, []);
  assert.deepEqual(parseFocus([], 4), { lines: [], ranges: [], errors: [] });
});

test('parseFocus: out of range, reversed and malformed entries are errors', () => {
  assert.match(parseFocus([0], 4).errors[0], /outside lines 1–4/);
  assert.match(parseFocus(['3-9'], 4).errors[0], /outside lines 1–4/);
  assert.match(parseFocus(['3-2'], 4).errors[0], /reversed/);
  assert.match(parseFocus(['line 2'], 4).errors[0], /not a line number/);
  assert.match(parseFocus(2, 4).errors[0], /must be an array/);
});

// ---------- states + timing
const V1 = ['SELECT *', 'FROM orders', 'WHERE customer_id = 42', 'LIMIT 20;'];
const V2 = ['CREATE INDEX ON orders (customer_id);', '', 'SELECT *', 'FROM orders', 'WHERE customer_id = 42', 'LIMIT 20;'];
const PANEL = {
  id: 'q', kind: 'code', lang: 'sql', title: 'query.sql', lines: V1, beat: 1,
  steps: [
    { beat: 2, focus: [3], note: 'no index' },
    { beat: 3, lines: V2, focus: ['1'], note: 'add one' },
    { beat: 4, focus: ['5-6'] },
  ],
};

test('codeStates: state 0 is the panel lines with no focus; lines carry over until a step replaces them', () => {
  const st = codeStates(PANEL);
  assert.equal(st.length, 4);
  assert.deepEqual([st[0].focus, st[0].diff], [[], false]);
  assert.deepEqual([st[1].lines, st[1].focus, st[1].note, st[1].diff], [V1, [3], 'no index', false]);
  assert.deepEqual([st[2].lines, st[2].focus, st[2].diff], [V2, [1], true]);
  assert.deepEqual([st[3].lines, st[3].ranges, st[3].diff], [V2, [[5, 6]], false]);
  assert.equal(codeStates({ ...PANEL, steps: [{ beat: 2, lines: [...V1] }] })[1].diff, false, 'same lines = no diff');
});

test('codePhase: before the first step nothing moves; a focus step takes focusFrames, a diff step diffFrames', () => {
  const st = codeStates(PANEL);
  const stepF = [100, 200, 300];
  assert.deepEqual(codePhase(st, stepF, 50), { from: 0, to: 0, t: 1, startF: -Infinity });
  assert.deepEqual(codePhase(st, stepF, 100), { from: 0, to: 1, t: 0, startF: 100 });
  assert.equal(codePhase(st, stepF, 100 + CODE_TIMING.focusFrames / 2).t, 0.5);
  assert.equal(codePhase(st, stepF, 200 + CODE_TIMING.diffFrames / 2).t, 0.5);
  assert.equal(codePhase(st, stepF, 250).t, 1);
  assert.deepEqual(codePhase(st, stepF, 999).to, 3);
});

test('codeFocusBeats: a code panel stays in focus on its step beats; other panels add none', () => {
  assert.deepEqual(codeFocusBeats(PANEL), [2, 3, 4]);
  assert.deepEqual(codeFocusBeats({ kind: 'terminal', steps: [{ beat: 2 }] }), []);
  assert.deepEqual(codeFocusBeats({ kind: 'code' }), []);
});

test('codeLang: aliases resolve to bundled grammar ids, unknown langs to null', () => {
  assert.equal(codeLang('SQL'), 'sql');
  assert.equal(codeLang('postgres'), 'sql');
  assert.equal(codeLang('ts'), 'typescript');
  assert.equal(codeLang('sh'), 'shellscript');
  assert.equal(codeLang('yml'), 'yaml');
  assert.equal(codeLang('cobol'), null);
  assert.equal(codeLang(undefined), null);
});

// ---------- diff
test('diffLines: LCS keeps shared lines in order, marks the rest removed / added', () => {
  const ops = diffLines(V1, V2);
  assert.deepEqual(ops.filter((o) => o.t === 'keep').map((o) => [o.a, o.b]), [[0, 2], [1, 3], [2, 4], [3, 5]]);
  assert.deepEqual(ops.filter((o) => o.t === 'add').map((o) => o.b), [0, 1]);
  assert.equal(ops.filter((o) => o.t === 'del').length, 0);
  assert.deepEqual(diffLines(['a', 'b', 'c'], ['a', 'c']).map((o) => o.t), ['keep', 'del', 'keep']);
});

test('isEdit: same opening text past the indent = an edit; a different line is not', () => {
  assert.ok(isEdit('WHERE email = $1', 'WHERE lower(email) = $1'));
  assert.ok(isEdit("-- one customer's orders", "-- one customer's orders, indexed"));
  assert.ok(!isEdit('  return x;', '  throw err;'));
  assert.ok(!isEdit('SELECT id', 'CREATE INDEX ON t (id);'));
});

test('planTransition: kept lines slide to their new rows, added lines open from the old gap', () => {
  const rows = planTransition(V1, V2);
  const keep = rows.filter((r) => r.kind === 'keep');
  assert.deepEqual(keep.map((r) => [r.from, r.to]), [[0, 2], [1, 3], [2, 4], [3, 5]]);
  const add = rows.filter((r) => r.kind === 'add');
  assert.deepEqual(add.map((r) => r.to), [0, 1]);
  assert.ok(add.every((r) => r.from >= 0 && r.from <= 0.5), 'they open at the top, where they are inserted');
});

test('planTransition: an edited line becomes one "change" row that keeps its shared prefix; a removed line collapses', () => {
  const rows = planTransition(['a', 'WHERE email = $1', 'b', 'x'], ['a', 'WHERE lower(email) = $1', 'b']);
  const ch = rows.find((r) => r.kind === 'change');
  assert.deepEqual([ch.from, ch.to, ch.prefix, ch.old], [1, 1, 6, 'WHERE email = $1']);
  const del = rows.find((r) => r.kind === 'del');
  assert.deepEqual([del.text, del.from, del.to], ['x', 3, 2.5]);
  // pairing looks past unrelated added lines: the comment below the new block is still an edit
  const moved = planTransition(['-- q', 'SELECT 1'], ['CREATE INDEX i ON t (c);', '', '-- q, indexed', 'SELECT 1']);
  assert.deepEqual(moved.filter((r) => r.kind === 'change').map((r) => [r.from, r.to]), [[0, 2]]);
  assert.equal(moved.filter((r) => r.kind === 'add').length, 2);
});

// ---------- size
test('codeNeeds: height from the most rows any step shows, width from the longest line / title / note', () => {
  const n = codeNeeds({ title: 'q.sql', lang: 'sql', lines: ['x'], beat: 0 });
  assert.equal(n.h, Math.ceil(2 * CODE.border + CODE.bar + 2 * CODE.padY + CODE.lineH));
  const p = codeNeeds(PANEL);
  assert.equal(p.rows, V2.length);
  assert.equal(p.h, Math.ceil(2 * CODE.border + CODE.bar + 2 * CODE.padY + V2.length * CODE.lineH));
  const longer = codeNeeds({ ...PANEL, lines: [...V1, 'x'.repeat(60)] });
  assert.ok(longer.w >= 95 + 12.6 * 60 - 2 && longer.w > p.w, `a 60-char line widens the panel (${p.w} → ${longer.w})`);
  // a note on a long focused line needs room beside it
  const noted = codeNeeds({ ...PANEL, steps: [{ beat: 2, focus: [1], note: 'a'.repeat(24) }], lines: ['y'.repeat(40)] });
  const bare = codeNeeds({ ...PANEL, steps: [{ beat: 2, focus: [1] }], lines: ['y'.repeat(40)] });
  assert.ok(noted.w > bare.w + 24 * 16 * 0.6, `${bare.w} → ${noted.w}`);
  // the prompt's rule of thumb (write-spec STYLE_RULES) matches: h = 67 + 31·rows, w ≈ 95 + 12.6·longest
  assert.equal(codeNeeds({ title: 'q', lines: ['a', 'b', 'c'], beat: 0 }).h, 67 + 31 * 3);
  const w40 = codeNeeds({ title: 'q', lines: ['z'.repeat(40)], beat: 0 }).w;
  assert.ok(Math.abs(w40 - (95 + 12.6 * 40)) <= 2, `w ${w40}`);
});

// ---------- check-spec rules
const dir = tmpDir('hdw-code-');
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
function checkSpec(spec) {
  const file = path.join(dir, `spec-${++n}.json`);
  writeJson(file, spec);
  return runNode(CHECK, [file], { cwd: RENDER });
}
// the scene fixture with a code panel in its second scene (beats 3–5), sized by codeNeeds
function withCode(mutate = () => {}) {
  const s = clone(FIXTURE);
  const code = {
    id: 'code', kind: 'code', lang: 'sql', title: 'orders.sql',
    lines: ['INSERT INTO orders (user_id, total)', 'VALUES (7, 42.50)', 'RETURNING id;'],
    x: 1100, y: 300, w: 0, h: 0, beat: 3, atWord: 2, color: 'green',
    steps: [
      { beat: 4, focus: [3], note: 'new row id' },
      { beat: 5, lines: ['BEGIN;', 'INSERT INTO orders (user_id, total)', 'VALUES (7, 42.50)', 'RETURNING id;', 'COMMIT;'], focus: [1, 5] },
    ],
  };
  s.panels.push(code);
  mutate(code, s);
  if (!code.w) Object.assign(code, (({ w, h }) => ({ w, h }))(codeNeeds(code)));
  return s;
}

test('check-spec: the fixture with a code panel passes', () => {
  const r = checkSpec(withCode());
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.stdout, /panels\[3\]\(code\)/, 'no warnings about the code panel');
});

const P = 'panels\\[3\\]\\(code\\)';
const FAILURES = [
  ['unknown lang', (c) => { c.lang = 'cobol'; }, new RegExp(`${P}: code needs "lang" \\(got "cobol"\\)`)],
  ['missing lines', (c) => { c.lines = []; c.w = 600; c.h = 200; }, new RegExp(`${P}: needs lines\\[\\] with 1–18 entries`)],
  ['too many lines', (c) => { c.lines = Array.from({ length: 19 }, (_, i) => `line ${i}`); c.steps = []; c.w = 600; c.h = 600; }, new RegExp(`${P}: needs lines\\[\\] with 1–18 entries`)],
  ['line over 64 chars', (c) => { c.lines[0] = 'x'.repeat(65); c.w = 1000; c.h = 300; }, new RegExp(`${P}\\.lines\\[0\\]: 65 chars — max 64`)],
  ['tab indent', (c) => { c.lines[1] = '\tVALUES (7, 42.50)'; }, new RegExp(`${P}\\.lines\\[1\\]: tab character`)],
  ['too short for its lines', (c) => { Object.assign(c, codeNeeds(c)); c.h = 150; }, new RegExp(`${P}: code with 5 line\\(s\\) needs h ≥ 222 \\(has 150\\)`)],
  ['too narrow for its longest line', (c) => { Object.assign(c, codeNeeds(c)); c.w = 300; }, new RegExp(`${P}: code needs w ≥ \\d+ for its longest line/title/notes \\(has 300\\)`)],
  ['typeBeats on a code panel', (c) => { c.typeBeats = 2; }, new RegExp(`${P}: typeBeats does not work on kind code`)],
  ['step before the panel', (c) => { c.steps[0].beat = 2; }, new RegExp(`${P}\\.steps\\[0\\]: beat 2 is outside the panel's time on screen \\(beats 3–5\\)`)],
  ['step after the panel leaves', (c) => { c.until = 5; }, new RegExp(`${P}\\.steps\\[1\\]: beat 5 is outside the panel's time on screen \\(beats 3–4\\)`)],
  ['steps out of order', (c) => { c.steps[1].beat = 4; }, new RegExp(`${P}\\.steps\\[1\\]: beat 4 must come after steps\\[0\\]`)],
  ['step on the pop beat without a later word', (c) => { c.steps[0].beat = 3; }, new RegExp(`${P}\\.steps\\[0\\]: beat 3 must come after the panel pops \\(beat 3 word 2\\)`)],
  ['step atWord past the beat', (c) => { c.steps[0].atWord = 40; }, new RegExp(`${P}\\.steps\\[0\\]: atWord=40 must be an integer 0–\\d+`)],
  ['focus outside the lines', (c) => { c.steps[0].focus = [9]; }, new RegExp(`${P}\\.steps\\[0\\]: focus 9 outside lines 1–3`)],
  ['focus counts in the step\'s own lines', (c) => { c.steps[1].focus = ['4-6']; }, new RegExp(`${P}\\.steps\\[1\\]: focus "4-6" outside lines 1–5`)],
  ['malformed focus', (c) => { c.steps[0].focus = ['third line']; }, new RegExp(`${P}\\.steps\\[0\\]: focus entry "third line" is not a line number`)],
  ['note too long', (c) => { c.steps[0].note = 'this note is far too long to fit'; }, new RegExp(`${P}\\.steps\\[0\\]: note must be 1–24 chars`)],
  ['unknown step field', (c) => { c.steps[0].highlight = [1]; }, new RegExp(`${P}\\.steps\\[0\\]: unknown field "highlight"`)],
  ['diff that shares no line', (c) => { c.steps[1].lines = ['DELETE FROM orders;']; c.steps[1].focus = [1]; }, new RegExp(`${P}\\.steps\\[1\\]: the new lines share no line`)],
  ['diff that adds too much', (c) => { c.steps[1].lines = ['RETURNING id;', ...Array.from({ length: 10 }, (_, i) => `-- step ${i}`)]; c.steps[1].focus = [1]; }, new RegExp(`${P}\\.steps\\[1\\]: diff removes 2 and adds 10 lines — max 8`)],
];

for (const [name, mutate, rule] of FAILURES) {
  test(`check-spec fails: code panel ${name}`, () => {
    const r = checkSpec(withCode(mutate));
    assert.equal(r.code, 1, `expected exit 1\n${r.out}`);
    assert.match(r.stderr, rule);
  });
}

test('check-spec warns: oversized code panel, focus-less step, sub on a code panel', () => {
  const r = checkSpec(withCode((c) => { delete c.steps[0].focus; c.sub = 'x'; Object.assign(c, codeNeeds(c)); c.h += 200; }));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, new RegExp(`WARN: ${P}: code is 200px taller than its 5 line\\(s\\) need`));
  assert.match(r.stdout, new RegExp(`WARN: ${P}\\.steps\\[0\\]: no focus`));
  assert.match(r.stdout, new RegExp(`WARN: ${P}: sub is ignored on kind code`));
});

// ---------- chapter mode
test('mergeChapters: code step beats are offset with the chapter like every other beat', () => {
  const outline = { title: 't', chapters: [{ label: 'A', beats: 2, color: 'cyan' }, { label: 'B', beats: 3, color: 'green' }] };
  const chapters = [
    { beats: ['one two three', 'four five six'], panels: [], edges: [], statuses: [], counters: [], compares: [] },
    { beats: ['a b c', 'd e f', 'g h i'], panels: [{ id: 'code', kind: 'code', lang: 'sql', beat: 0, steps: [{ beat: 1, focus: [1] }, { beat: 2, focus: [2] }] }], edges: [], statuses: [], counters: [], compares: [] },
  ];
  const spec = mergeChapters(outline, chapters, { id: 'x' });
  const p = spec.panels.find((x) => x.id === 'c2-code');
  assert.equal(p.beat, 2);
  assert.deepEqual(p.steps.map((s) => s.beat), [3, 4]);
  assert.deepEqual(chapters[1].panels[0].steps.map((s) => s.beat), [1, 2], 'the chapter reply itself is not mutated');
});

// ---------- Shiki (needs tech-render/node_modules; the root CI job only installs the root deps)
const HAVE_SHIKI = fs.existsSync(path.join(RENDER, 'node_modules', 'shiki', 'package.json'));
test('highlight: Shiki tokenizes synchronously with the JS regex engine; every lang alias has a bundled grammar', { skip: !HAVE_SHIKI && 'tech-render/node_modules not installed' }, async () => {
  const { highlightLines, HIGHLIGHT_LANGS, CODE_COLORS } = await import('../tech-render/src/highlight.ts');
  for (const id of new Set(Object.values(CODE_LANGS))) assert.ok(HIGHLIGHT_LANGS.includes(id), `lang ${id} is not bundled in highlight.ts`);
  const toks = highlightLines(['EXPLAIN SELECT id FROM orders -- all rows', "WHERE email = 'a@b.c';"], 'sql');
  assert.equal(toks.length, 2);
  assert.equal(toks.map((l) => l.map((t) => t.t).join('')).join('\n'), "EXPLAIN SELECT id FROM orders -- all rows\nWHERE email = 'a@b.c';");
  const color = (line, text) => toks[line].find((t) => t.t.includes(text))?.c;
  assert.equal(color(0, 'SELECT'), CODE_COLORS.keyword);
  assert.equal(color(0, 'EXPLAIN'), CODE_COLORS.keyword);
  assert.equal(color(0, '-- all'), CODE_COLORS.comment);
  assert.equal(color(1, "'a@b.c'"), CODE_COLORS.string);
  // every bundled grammar loads and tokenizes
  for (const id of HIGHLIGHT_LANGS) assert.ok(highlightLines(['x = 1'], id).length === 1, id);
  // unknown grammar → plain text, never a throw
  assert.deepEqual(highlightLines(['a b'], null), [[{ t: 'a b', c: CODE_COLORS.fg }]]);
});
