// Data-structure panels (kind table | array | tree | bars): the pure layout / size / step
// planning in tech-render/src/elements/dataLayout.ts, and check-spec's validation of them
// (tech-render/checks/data.mjs) on the scene fixture with data panels added.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone } from './helpers.mjs';
import {
  DL, arrayLayout, arrayOrderAt, arrayPointerPlan, barFrac, barsLayout, dataFocusBeats, dataPanelSize,
  fmtValue, scanPos, stepIndexAt, tableLayout, treeLayout, treeProblems,
} from '../tech-render/src/elements/dataLayout.ts';
import { mergeChapters } from '../tech-render/chapter-spec.mjs';

const RENDER = path.join(ROOT, 'tech-render');
const CHECK = path.join(RENDER, 'check-spec.mjs');
const FIXTURE = readJson(path.join(ROOT, 'test', 'fixtures', 'spec-scene.json'));
const DEMO = readJson(path.join(ROOT, 'test', 'fixtures', 'spec-data.json'));
const dir = tmpDir('hdw-data-');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// ---------- pure layout
const BTREE = DEMO.panels.find((p) => p.kind === 'tree');

function assertTidy(t) {
  const L = treeLayout(t);
  const boxes = [...L.boxes.values()];
  assert.equal(boxes.length, t.nodes.length, 'every node placed');
  for (const b of boxes) {
    assert.ok(b.x >= -0.01 && b.x + b.w <= L.cw + 0.01, `${b.id} inside the layout width`);
    assert.equal(b.y, b.depth * (DL.tree.nodeH + DL.tree.levelGap));
  }
  // no two nodes overlap (same level: x intervals apart; different levels: rows apart)
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.depth !== b.depth) continue;
      assert.ok(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01, `${a.id} overlaps ${b.id}`);
    }
  // parents sit above, centred between their first and last child
  for (const n of t.nodes) {
    const kids = (n.children || []).map((c) => L.boxes.get(c));
    if (!kids.length) continue;
    const p = L.boxes.get(n.id);
    const cx = p.x + p.w / 2;
    for (const k of kids) assert.ok(k.y > p.y + p.h, `${k.id} below ${n.id}`);
    assert.ok(cx >= kids[0].x - 0.01 && cx <= kids[kids.length - 1].x + kids[kids.length - 1].w + 0.01, `${n.id} over its children`);
  }
  return L;
}

test('tree layout: tidy, no overlaps, B-tree links leave from between the keys', () => {
  const L = assertTidy(BTREE);
  assert.equal(L.depth, 3);
  assert.equal(L.ch, 3 * DL.tree.nodeH + 2 * DL.tree.levelGap);
  // root [30, 60] with 3 children: links start at the left inset, the 30|60 boundary, the right inset
  const root = L.boxes.get('r');
  const starts = L.edges.filter((e) => e.from === 'r').map((e) => e.x1 - root.x);
  assert.equal(starts.length, 3);
  assert.equal(starts[1], root.keyX[1], 'middle link from the gap between 30 and 60');
  assert.ok(starts[0] < starts[1] && starts[1] < starts[2]);
  // every link ends on its child's top centre
  for (const e of L.edges) {
    const c = L.boxes.get(e.to);
    assert.equal(e.x2, c.x + c.w / 2);
    assert.equal(e.y2, c.y);
  }
});

test('tree layout: lopsided and wide-parent trees still never overlap', () => {
  const shapes = [
    { root: 'a', nodes: [{ id: 'a', keys: ['1'], children: ['b', 'c'] }, { id: 'b', keys: ['2'], children: ['d', 'e', 'f', 'g'] }, { id: 'c', keys: ['3'] }, { id: 'd', keys: ['4'] }, { id: 'e', keys: ['5'] }, { id: 'f', keys: ['6'] }, { id: 'g', keys: ['7'] }] },
    { root: 'a', nodes: [{ id: 'a', keys: ['100000', '200000', '300000', '400000'], children: ['b', 'c'] }, { id: 'b', keys: ['1'] }, { id: 'c', keys: ['2'] }] },
    { root: 'a', nodes: [{ id: 'a', keys: [5], children: ['b'] }, { id: 'b', keys: [3], children: ['c'] }, { id: 'c', keys: [1], children: ['d'] }, { id: 'd', keys: [0] }] },
    { root: 'r', nodes: [{ id: 'r', keys: [50], children: ['x', 'y'] }, { id: 'x', keys: [20, 30, 40], children: ['x1', 'x2', 'x3', 'x4'] }, { id: 'y', keys: [70] }, { id: 'x1', keys: [1, 2, 3, 4] }, { id: 'x2', keys: [21, 22] }, { id: 'x3', keys: [31] }, { id: 'x4', keys: [41, 42, 43] }] },
  ];
  for (const t of shapes) assertTidy(t);
});

test('tree problems: unknown child, two parents, cycle to root, unreachable, too deep', () => {
  assert.deepEqual(treeProblems(BTREE), []);
  const base = { root: 'a', nodes: [{ id: 'a', keys: [1], children: ['b'] }, { id: 'b', keys: [2] }] };
  const m = (f) => { const t = clone(base); f(t); return treeProblems(t).join(' | '); };
  assert.match(m((t) => { t.nodes[0].children.push('zz'); }), /child "zz" that is not a node/);
  assert.match(m((t) => { t.nodes.push({ id: 'c', keys: [3], children: ['b'] }); t.nodes[0].children.push('c'); }), /"b" has two parents/);
  assert.match(m((t) => { t.nodes[1].children = ['a']; }), /points back at the root/);
  assert.match(m((t) => { t.nodes.push({ id: 'lost', keys: [9] }); }), /"lost" is not reachable/);
  assert.match(m((t) => { t.root = 'nope'; }), /root "nope" is not one of the nodes/);
  const deep = { root: 'n0', nodes: [0, 1, 2, 3, 4].map((i) => ({ id: `n${i}`, keys: [i], children: i < 4 ? [`n${i + 1}`] : [] })) };
  assert.match(treeProblems(deep).join(), /5 levels deep — max 4/);
});

test('array layout: pointer x positions, stacked levels, wide-label margins, swaps', () => {
  const a = { cells: [3, 8, 12, 17, 23], steps: [{ beat: 0, pointers: [{ at: 0, label: 'lo' }, { at: 2, label: 'mid' }, { at: 4, label: 'hi' }] }, { beat: 1, pointers: [{ at: 3, label: 'lo' }, { at: 3, label: 'mid' }, { at: 4, label: 'hi' }], swap: [0, 4] }] };
  const L = arrayLayout(a);
  assert.equal(L.cellW, DL.array.minCell, 'short values use the minimum cell');
  for (let i = 0; i < 5; i++) assert.equal(L.center(i), L.side + i * (L.cellW + DL.array.gap) + L.cellW / 2);
  assert.equal(L.cw, 2 * L.side + 5 * L.cellW + 4 * DL.array.gap);
  const plan = arrayPointerPlan(a);
  assert.deepEqual(plan[1].map((q) => q.level), [0, 1, 0], 'second pointer on cell 3 stacks one level up');
  assert.equal(L.levels, 2);
  assert.equal(L.ptrH, 2 * DL.array.chipH + DL.array.levelGap + DL.array.arrowH);
  assert.ok(L.chipY(1) < L.chipY(0) && L.chipY(0) + DL.array.chipH + DL.array.arrowH === L.cellY);
  // no pointers → no pointer band
  assert.equal(arrayLayout({ cells: [1, 2] }).ptrH, 0);
  // a label wider than the cell widens the side margin so the chip stays inside
  const wide = arrayLayout({ cells: [1, 2], steps: [{ beat: 0, pointers: [{ at: 0, label: 'start' }] }] });
  const chipW = 5 * DL.array.chipFont * 0.6 + 2 * DL.array.chipPadX;
  assert.ok(wide.center(0) - chipW / 2 >= 0);
  // swaps accumulate step by step
  assert.deepEqual(arrayOrderAt(a, -1), [0, 1, 2, 3, 4]);
  assert.deepEqual(arrayOrderAt(a, 0), [0, 1, 2, 3, 4]);
  assert.deepEqual(arrayOrderAt(a, 1), [4, 1, 2, 3, 0]);
});

test('bars: linear and log scales, track grows with the panel, value labels', () => {
  assert.equal(barFrac(600, 1200), 0.5);
  assert.equal(barFrac(1200, 1200), 1);
  assert.equal(barFrac(0, 1200), 0);
  assert.equal(barFrac(5, 0), 0);
  const lin = barFrac(2, 1200), lg = barFrac(2, 1200, true);
  assert.ok(lin < 0.002 && lg > 0.1 && lg < 0.2, `log scale keeps 2 vs 1200 readable (${lg})`);
  assert.ok(barFrac(10, 1200, true) > lg, 'log scale is monotonic');
  const b = { bars: [{ label: 'seq scan', value: 1200 }, { label: 'index', value: 2 }], unit: 'ms' };
  const small = barsLayout(b), big = barsLayout(b, 1200);
  assert.equal(small.trackW, DL.bars.trackMin);
  assert.equal(big.trackW - small.trackW, 1200 - 2 * DL.border - 2 * DL.padX - small.minCw);
  assert.equal(fmtValue(1200, 'ms'), '1,200 ms');
  assert.equal(fmtValue(0.4, 'ms'), '0.4 ms');
  assert.equal(fmtValue(45, '%'), '45%');
  assert.equal(fmtValue(1234567.891), '1,234,567.89');
});

test('table layout: columns fit their widest cell; extra width spreads over the columns', () => {
  const t = { columns: ['id', 'user_id'], rows: [['4091', '17'], ['4092', 'Bun Stack 12']] };
  const L = tableLayout(t);
  assert.equal(L.colW[0], Math.ceil(4 * DL.mono * 0.6 + 2 * DL.table.cellPadX));
  assert.equal(L.colW[1], Math.ceil(12 * DL.mono * 0.6 + 2 * DL.table.cellPadX));
  assert.deepEqual(L.colX, [0, L.colW[0]]);
  assert.equal(L.ch, DL.table.headH + 2 * DL.table.rowH);
  const S = tableLayout(t, L.cw + 100);
  assert.equal(S.cw, L.cw + 100);
});

test('panel size: the prompt formulas hold, and notes / titles widen the panel', () => {
  const table = (rows) => ({ kind: 'table', title: 't', columns: ['a'], rows: Array.from({ length: rows }, () => ['x']) });
  for (const r of [1, 4, 8]) assert.equal(dataPanelSize(table(r)).h, 123 + 42 * r);
  assert.equal(dataPanelSize({ kind: 'array', title: 'a', cells: [1, 2] }).h, 179);
  assert.equal(dataPanelSize({ kind: 'array', title: 'a', cells: [1, 2], steps: [{ beat: 0, pointers: [{ at: 0, label: 'i' }] }] }).h, 179 + 58);
  for (const lv of [1, 2, 3]) {
    const nodes = Array.from({ length: lv }, (_, i) => ({ id: `n${i}`, keys: [i], children: i + 1 < lv ? [`n${i + 1}`] : [] }));
    assert.equal(dataPanelSize({ kind: 'tree', title: 't', root: 'n0', nodes }).h, 15 + 118 * lv);
  }
  const bars = { kind: 'bars', title: 'b', bars: [{ label: 'a', value: 1 }, { label: 'b', value: 2 }, { label: 'c', value: 3 }] };
  assert.equal(dataPanelSize(bars).h, 81 + 54 * 3);
  const plain = dataPanelSize(table(2)).w;
  assert.ok(dataPanelSize({ ...table(2), title: 'a much longer table title here' }).w > plain);
  assert.ok(dataPanelSize({ ...table(2), steps: [{ beat: 0, note: 'reads all 8 rows', scan: true }] }).w > plain);
  const titled = { ...bars, title: 'query latency on the orders table' };
  assert.ok(dataPanelSize({ ...titled, log: true }).w > dataPanelSize(titled).w, 'LOG SCALE tag needs room');
  // the demo fixture's sizes are what check-spec accepts
  for (const p of DEMO.panels.filter((x) => x.kind && x.kind !== 'card')) {
    const n = dataPanelSize(p);
    assert.ok(p.w >= n.w && p.h >= n.h, `${p.id} ${p.w}x${p.h} holds ${n.w}x${n.h}`);
  }
});

test('step planning: active step, scan cursor, camera focus beats', () => {
  const sf = [100, 160, 220];
  assert.equal(stepIndexAt(sf, 50), -1);
  assert.equal(stepIndexAt(sf, 100), 0);
  assert.equal(stepIndexAt(sf, 219), 1);
  assert.equal(stepIndexAt(sf, 999), 2);
  assert.equal(scanPos(99, 100, 200, 8), -1);
  assert.equal(scanPos(100, 100, 200, 8), 0);
  assert.ok(scanPos(140, 100, 200, 8) > 3 && scanPos(140, 100, 200, 8) < 4);
  assert.equal(scanPos(190, 100, 200, 8), 7, 'reaches the last row before the step ends and stays');
  assert.equal(scanPos(500, 100, 200, 8), 7);
  assert.deepEqual(dataFocusBeats({ kind: 'table', steps: [{ beat: 4 }, { beat: 6 }] }), [4, 6]);
  assert.deepEqual(dataFocusBeats({ kind: 'terminal', steps: [{ beat: 4 }] }), []);
  assert.deepEqual(dataFocusBeats({}), []);
});

test('chapter merge offsets data-panel step beats', () => {
  const outline = { title: 'T', chapters: [{ label: 'ONE', color: 'cyan', beats: 2 }, { label: 'TWO', color: 'amber', beats: 3 }] };
  const tablePanel = { id: 't', kind: 'table', title: 'orders', columns: ['id'], rows: [['1']], x: 100, y: 200, w: 300, h: 200, beat: 0, steps: [{ beat: 1, scan: true }, { beat: 2, note: 'done' }] };
  const chapters = [
    { beats: ['one a b c d e.', 'one f g h i j.'], panels: [], edges: [] },
    { beats: ['two a b c d e.', 'two f g h i j.', 'two k l m n o.'], panels: [tablePanel], edges: [] },
  ];
  const spec = mergeChapters(outline, chapters, { id: 'm' });
  const p = spec.panels.find((x) => x.id === 'c2-t');
  assert.equal(p.beat, 2);
  assert.deepEqual(p.steps.map((s) => s.beat), [3, 4]);
});

test('the write-spec prompt carries the data shapes inside the panels array (chapter ELEMENT_SHAPES)', () => {
  const src = fs.readFileSync(path.join(RENDER, 'write-spec.mjs'), 'utf8');
  const ls = src.split(/\r?\n/);
  const from = ls.findIndex((l) => l.trimStart().startsWith('"panels"'));
  const to = ls.findIndex((l) => l.trimStart().startsWith('"takeaways"'));
  const shapes = ls.slice(from, to).join('\n');
  for (const k of ['table', 'array', 'tree', 'bars']) assert.match(shapes, new RegExp(`"kind":"${k}"`));
  assert.match(src, /- data panels \("kind" table\|array\|tree\|bars/);
});

// ---------- check-spec validation
let n = 0;
function checkSpec(spec) {
  const file = path.join(dir, `spec-${++n}.json`);
  writeJson(file, spec);
  return runNode(CHECK, [file], { cwd: RENDER });
}
const sized = (p) => ({ ...p, ...dataPanelSize(p) });
// the scene fixture with one panel of each kind in its second scene (beats 3-5)
function withData() {
  const s = clone(FIXTURE);
  s.panels.push(
    sized({ id: 'tbl', kind: 'table', title: 'orders', x: 1100, y: 160, beat: 3, columns: ['id', 'user_id'], rows: [['4091', '17'], ['4093', '42'], ['4096', '42']], steps: [{ beat: 4, scan: true, highlight: { rows: [1, 2] }, tone: 'warn', note: 'reads 3 rows' }, { beat: 5, highlight: { cols: [1], cells: [[1, 1]] } }] }),
    sized({ id: 'arr', kind: 'array', title: 'ids', x: 60, y: 660, beat: 3, atWord: 2, cells: [3, 8, 42, 57], steps: [{ beat: 3, atWord: 5, pointers: [{ at: 0, label: 'lo' }, { at: 3, label: 'hi' }] }, { beat: 4, pointers: [{ at: 2, label: 'lo' }, { at: 2, label: 'mid' }], highlight: [2], swap: [0, 1] }] }),
    sized({ id: 'tree', kind: 'tree', title: 'index', x: 1100, y: 470, beat: 4, root: 'r', nodes: [{ id: 'r', keys: [30], children: ['a', 'b'] }, { id: 'a', keys: [10, 20] }, { id: 'b', keys: [42, 50] }], steps: [{ beat: 5, path: ['r', 'b'], found: 42 }] }),
    sized({ id: 'lat', kind: 'bars', title: 'latency', x: 60, y: 160, beat: 3, unit: 'ms', bars: [{ label: 'seq scan', value: 1200, color: 'red' }, { label: 'index', value: 2 }], steps: [{ beat: 4, highlight: [1], tone: 'ok' }] }),
  );
  s.edges.push({ id: 'e-tbl-tree', path: `M 1200 ${160 + s.panels.find((p) => p.id === 'tbl').h} L 1200 470`, beat: 4 });
  return s;
}
const dp = (s, id) => s.panels.find((p) => p.id === id);

test('fixture with one panel of each data kind passes; so does the demo fixture', () => {
  const r = checkSpec(withData());
  assert.equal(r.code, 0, r.out);
  const d = checkSpec(DEMO);
  assert.equal(d.code, 0, d.out);
  assert.match(d.stdout, /fixture-data: OK/);
});

const FAILURES = [
  ['unknown kind', (s) => { dp(s, 'tbl').kind = 'graph'; }, /panels\[\d\]\(tbl\): kind "graph" not in card\/terminal\/browser\/phone\/code\/table\/array\/tree\/bars/],
  ['field from another kind', (s) => { dp(s, 'tbl').lines = ['x']; }, /panels\[\d\]\(tbl\): "lines" does not belong on a table panel/],
  ['table row with the wrong cell count', (s) => { dp(s, 'tbl').rows[1].push('x'); }, /panels\[\d\]\(tbl\)\.rows\[1\]: 3 cells but 2 columns/],
  ['table with 9 rows', (s) => { dp(s, 'tbl').rows = Array.from({ length: 9 }, () => ['1', '2']); }, /panels\[\d\]\(tbl\): table needs rows\[\] with 1–8 rows/],
  ['table cell over 14 chars', (s) => { dp(s, 'tbl').rows[0][0] = 'x'.repeat(15); }, /\(tbl\)\.rows\[0\]\[0\]: cell must be a string\/number of 1–14 chars/],
  ['table too narrow', (s) => { dp(s, 'tbl').w = 200; }, /panels\[\d\]\(tbl\): table needs w ≥ \d+ for its content and title \(has 200\) — set w to \d+ or more/],
  ['table too short', (s) => { dp(s, 'tbl').h = 150; }, /panels\[\d\]\(tbl\): table needs h ≥ 249 for its content \(has 150\)/],
  ['step after the panel left', (s) => { dp(s, 'tbl').steps[1].beat = 6; }, /\(tbl\)\.steps\[1\]: beat 6 must be a beat while the panel is on screen \(3–5\)/],
  ['step before the panel', (s) => { dp(s, 'tree').steps[0].beat = 3; }, /\(tree\)\.steps\[0\]: beat 3 must be a beat while the panel is on screen \(4–5\)/],
  ['steps out of order', (s) => { dp(s, 'tbl').steps[1].beat = 4; }, /\(tbl\)\.steps\[1\]: must come after steps\[0\]/],
  ['step before the panel pops on its word', (s) => { dp(s, 'arr').steps[0].atWord = 1; }, /\(arr\)\.steps\[0\]: runs before the panel pops/],
  ['table highlight row out of range', (s) => { dp(s, 'tbl').steps[0].highlight.rows = [3]; }, /\(tbl\)\.steps\[0\]: highlight\.rows must be a list of indexes 0–2/],
  ['table step that does nothing', (s) => { dp(s, 'tbl').steps[1] = { beat: 5 }; }, /\(tbl\)\.steps\[1\]: does nothing/],
  ['array pointer off the end', (s) => { dp(s, 'arr').steps[0].pointers[1].at = 4; }, /\(arr\)\.steps\[0\]\.pointers\[1\]: at must be a cell index 0–3/],
  ['three pointers on one cell', (s) => { dp(s, 'arr').steps[1].pointers.push({ at: 2, label: 'hi' }); }, /\(arr\)\.steps\[1\]: 3 pointers on cell 2 — at most 2/],
  ['array swap with itself', (s) => { dp(s, 'arr').steps[1].swap = [1, 1]; }, /\(arr\)\.steps\[1\]: swap must be \[i, j\], two different cell indexes/],
  ['array with 17 cells', (s) => { dp(s, 'arr').cells = Array.from({ length: 17 }, (_, i) => i); }, /\(arr\): array needs cells\[\] with 2–16 values/],
  ['tree child that does not exist', (s) => { dp(s, 'tree').nodes[0].children.push('ghost'); }, /\(tree\): node "r" has child "ghost" that is not a node/],
  ['tree node with two parents', (s) => { dp(s, 'tree').nodes[1].children = ['b']; }, /\(tree\): node "b" has two parents/],
  ['tree path that skips a level', (s) => { dp(s, 'tree').nodes[2].children = ['c']; dp(s, 'tree').nodes.push({ id: 'c', keys: [44] }); dp(s, 'tree').steps[0].path = ['r', 'c']; dp(s, 'tree').steps[0].found = 44; }, /\(tree\)\.steps\[0\]\.path\[1\]: "c" is not a child of "r"/],
  ['tree found key not in the last node', (s) => { dp(s, 'tree').steps[0].found = 99; }, /\(tree\)\.steps\[0\]: found 99 is not a key of the last node on the path \("b": 42, 50\)/],
  ['bars negative value', (s) => { dp(s, 'lat').bars[1].value = -2; }, /\(lat\)\.bars\[1\]: value must be a number ≥ 0/],
  ['bars unknown step field', (s) => { dp(s, 'lat').steps[0].path = ['x']; }, /\(lat\)\.steps\[0\]: "path" is not a bars step field/],
  ['note too long', (s) => { dp(s, 'lat').steps[0].note = 'x'.repeat(23); }, /\(lat\)\.steps\[0\]: note 1–22 chars/],
];
for (const [name, mutate, re] of FAILURES) {
  test(`check-spec rejects data panels: ${name}`, () => {
    const s = withData();
    mutate(s);
    const r = checkSpec(s);
    assert.equal(r.code, 1, `expected failure for "${name}"\n${r.out}`);
    assert.match(r.stderr, re);
    assert.match(r.stderr, /ERROR: panels\[\d+\]\(/, 'errors name the panel so targeted repair can fix it');
  });
}

test('an edge can attach to a data panel border', () => {
  const s = withData();
  const t = dp(s, 'tbl');
  s.edges.push({ id: 'e-arr-tbl', path: `M ${dp(s, 'lat').x + dp(s, 'lat').w} 200 L ${t.x} 200`, beat: 4 });
  const r = checkSpec(s);
  assert.equal(r.code, 0, r.out);
  assert.ok(!/e-arr-tbl.*touches no panel/.test(r.out));
});

test('layout v2: a status pill on a data panel that shows step notes is a collision (same corner)', async () => {
  const { runNode, tmpDir, writeJson } = await import('./helpers.mjs');
  const pathM = (await import('node:path')).default;
  const s = JSON.parse((await import('node:fs')).default.readFileSync(pathM.join(ROOT, 'test', 'fixtures', 'spec-data.json'), 'utf8'));
  s.layoutVersion = 2;
  const p = s.panels.find((q) => ['table', 'array', 'tree', 'bars'].includes(q.kind) && (q.steps || []).some((st) => st.note));
  const noted = p.steps.find((st) => st.note);
  s.statuses = [...(s.statuses || []), { panel: p.id, beat: noted.beat, t: 'HOT', tone: 'info' }];
  const dir = tmpDir('hdw-pillnote-'); const file = pathM.join(dir, 's.json'); writeJson(file, s);
  const r = runNode(pathM.join(ROOT, 'tech-render', 'check-spec.mjs'), [file], { cwd: pathM.join(ROOT, 'tech-render') });
  assert.match(r.out, new RegExp(`statuses\\[\\d+\\]: pill "HOT" on ${p.kind} panel ${p.id} covers its step note`));
});
