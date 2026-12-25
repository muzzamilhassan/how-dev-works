// tech-render/layout.mjs — auto-layout: the spec writer names panels and from/to edges, layout
// places, sizes and draws them. A hand-made coordinate-free spec must come out passing
// check-spec's layout v2 rules (coverage, balance, headline band, title fit, collisions, edges
// touching their panels) with BOTH engines — dagre (tech-render dependency) and the built-in
// layered fallback the root test job uses when tech-render/node_modules is not installed.
// Explicit coordinates are never touched; the committed AI specs, stripped of every coordinate,
// lay out cleanly; chapter mode prefixes from/to; autoRepair fixes what the layout owns.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone } from './helpers.mjs';
import { layoutSpec, inferEdgeEnds, layoutEngine, REGION } from '../tech-render/layout.mjs';
import { mergeChapters } from '../tech-render/chapter-spec.mjs';
import { autoRepair, parseCheckErrors, buildRepairPrompt, stripAuto } from '../tech-render/repair-spec.mjs';

const RENDER = path.join(ROOT, 'tech-render');
const CHECK = path.join(RENDER, 'check-spec.mjs');
const dir = tmpDir('hdw-layout-');
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
const check = (spec, args = []) => {
  const file = path.join(dir, `s-${++n}.json`);
  writeJson(file, spec);
  return runNode(CHECK, [file, ...args], { cwd: RENDER });
};
const ENGINES = layoutEngine() === 'dagre' ? ['auto', 'simple'] : ['simple'];

// a short scene-mode episode written the new way: no x/y/w/h, edges by panel id, a keep spine
const BASE = {
  id: 'fixture-auto', title: 'How a Query Finds Its Row', longform: false, scenes: true, layoutVersion: 2,
  voice: 'en-US-GuyNeural', rate: '+6%',
  accentPerBeat: ['cyan', 'cyan', 'cyan', 'violet', 'violet', 'violet', 'violet', 'amber', 'amber', 'green', 'green'],
  hook: { beat: 0, text: 'SELECT * FROM orders WHERE id = 42;' },
  chapters: [{ beat: 0, label: 'THE ASK' }, { beat: 3, label: 'THE PATH' }, { beat: 7, label: 'THE COST' }, { beat: 9, label: 'RECAP' }],
  headlines: [{ beat: 0, parts: [{ t: 'One query, ' }, { t: 'one row.', tint: true }] }, { beat: 3, parts: [{ t: 'Follow the ' }, { t: 'index.', tint: true }] }],
  panels: [
    { id: 'app', title: 'ORDER APP', sub: 'sends the query', icon: 'phone', beat: 0, color: 'cyan' },
    { id: 'db', title: 'DATABASE', sub: 'orders table', icon: 'database', beat: 1, color: 'amber', keep: true },
    { id: 'planner', title: 'QUERY PLANNER', sub: 'picks the cheapest plan', icon: 'cpu', beat: 3, color: 'violet' },
    { id: 'index', title: 'B-TREE INDEX', sub: 'sorted by order id', icon: 'file', beat: 4, color: 'green' },
    { id: 'psql', kind: 'terminal', title: 'psql — shop', lines: ['$ EXPLAIN SELECT * FROM orders', 'Index Scan using orders_pkey', '  rows=1 cost=0.43..8.45'], beat: 5, color: 'green' },
    { id: 'done', title: 'ROW FOUND', sub: 'in under one millisecond', icon: 'key', beat: 9, color: 'green' },
  ],
  edges: [
    { id: 'e-ask', from: 'app', to: 'db', beat: 1, label: 'query', color: 'cyan', flow: {} },
    { id: 'e-plan', from: 'db', to: 'planner', beat: 3, label: 'parse', color: 'violet' },
    { id: 'e-idx', from: 'planner', to: 'index', beat: 4, label: 'index scan', color: 'green', pulse: true },
    { id: 'e-row', from: 'index', to: 'db', beat: 6, label: 'row', color: 'green', dash: true },
    { id: 'e-done', from: 'db', to: 'done', beat: 9, label: 'answer', color: 'green' },
  ],
  statuses: [{ panel: 'db', beat: 2, t: 'QUERY IN', tone: 'info' }, { panel: 'index', beat: 5, t: '1 ROW', tone: 'ok' }],
  counters: [{ id: 'ms', beat: 8, from: 850, to: 2, suffix: ' ms', label: 'query time', color: 'amber' }],
  compares: [{ id: 'scan-vs-index', beat: 7, left: { title: 'FULL SCAN', rows: ['reads every page', 'minutes at peak'], color: 'red' }, right: { title: 'INDEX SCAN', rows: ['reads four pages', 'two milliseconds'], color: 'green' } }],
  takeaways: [{ t: 'an index turns a scan into a lookup', color: 'green' }, { t: 'the planner picks the cheapest path', color: 'violet' }, { t: 'four pages instead of millions', color: 'amber' }],
  takeawaysBeat: 10,
  outro: 'one query, four pages, one row',
  beats: [
    'Your app asks the database for a single order out of millions.',
    'The question travels to the database over one open connection.',
    'The database now has to find that one row as fast as it can.',
    'First the planner reads the question and weighs every way to answer it.',
    'It notices an index on the order id and picks it straight away.',
    'Explain shows the choice in plain terms, one row and a tiny cost.',
    'The index hands back the exact page where the row lives.',
    'Compare that with a full scan, which reads every page on disk.',
    'The time drops from almost a second to two milliseconds.',
    'So the row comes back to the app almost instantly.',
    'An index, a planner and four page reads: that is the whole trick.',
  ].map((text, i) => ({ i, text })),
};

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const ends = (p) => { const v = p.match(/-?\d+(\.\d+)?/g).map(Number); return [[v[0], v[1]], [v[v.length - 2], v[v.length - 1]]]; };
const dist = ([x, y], r) => Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));

for (const engine of ENGINES) {
  test(`[${engine}] coordinate-free spec → every box placed and sized, every edge drawn border to border`, () => {
    const out = layoutSpec(BASE, { engine });
    for (const p of out.panels) {
      for (const k of ['x', 'y', 'w', 'h']) assert.ok(num(p[k]), `${p.id}.${k} = ${p[k]}`);
      assert.ok(p.x >= REGION.x0 - 1 && p.x + p.w <= REGION.x1 + 1, `${p.id} x ${p.x}–${p.x + p.w} outside the region`);
      assert.ok(p.y >= REGION.y0 - 1 && p.y + p.h <= REGION.y1 + 1, `${p.id} y ${p.y}–${p.y + p.h} outside the region`);
      assert.deepEqual(p.auto, ['x', 'y', 'w', 'h']);
    }
    const byId = new Map(out.panels.map((p) => [p.id, p]));
    for (const e of out.edges) {
      assert.match(e.path, /^M -?\d+ -?\d+ [LC] /, e.id);
      const [s, t] = ends(e.path);
      assert.ok(dist(s, byId.get(e.from)) <= 3, `${e.id} starts ${dist(s, byId.get(e.from))}px off ${e.from}`);
      assert.ok(dist(t, byId.get(e.to)) <= 3, `${e.id} ends ${dist(t, byId.get(e.to))}px off ${e.to}`);
      assert.ok(num(e.lx) && num(e.ly), `${e.id} label placed`);
    }
    const c = out.counters[0];
    assert.ok(num(c.x) && num(c.y) && c.x > 960, `counter on the right (x ${c.x})`);
    const cm = out.compares[0];
    assert.ok(num(cm.x) && num(cm.y) && num(cm.w));
    // the whole episode passes check-spec with the layout rules as errors
    const r = check(out, ['--layout-stats']);
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.stdout, /WARN: panels overlap|counter .* overlaps/);
  });

  test(`[${engine}] keep (spine) panel: placed once, later scenes laid out around it`, () => {
    const out = layoutSpec(BASE, { engine });
    const db = out.panels.find((p) => p.id === 'db');
    const life = (el) => { const st = out.chapters.map((ch) => ch.beat); return [el.beat, el.keep ? out.beats.length : (st.find((b) => b > el.beat) ?? out.beats.length)]; };
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const p of out.panels) {
      if (p === db) continue;
      const [a0, a1] = life(p), [b0, b1] = life(db);
      if (a0 < b1 && b0 < a1) assert.ok(!hit(p, db), `${p.id} sits on the spine panel`);
    }
    const cm = out.compares[0];
    assert.ok(!hit({ ...cm, h: 160 }, db), 'the compare is pushed off the spine panel');
  });
}

test('idempotent and deterministic: laying out a laid-out spec changes nothing', () => {
  const once = layoutSpec(BASE);
  assert.deepEqual(layoutSpec(once), once);
  assert.deepEqual(layoutSpec(BASE), once);
  assert.deepEqual(BASE.panels[0].x, undefined, 'the input is never mutated');
});

test('a repaired title re-sizes its auto card on the next layout run', () => {
  const once = layoutSpec(BASE);
  const s = clone(once);
  s.panels[2].title = 'QUERY PLANNER AND OPTIMIZER';
  const again = layoutSpec(s);
  assert.ok(again.panels[2].w > once.panels[2].w, `${again.panels[2].w} > ${once.panels[2].w}`);
  assert.equal(check(again).code, 0);
});

test('explicit coordinates are the escape hatch: left exactly as written', () => {
  const s = clone(BASE);
  Object.assign(s.panels[0], { x: 140, y: 400, w: 380, h: 130 });
  s.edges.push({ id: 'e-hand', path: 'M 520 465 L 600 465', beat: 2, color: 'cyan' });
  const out = layoutSpec(s);
  assert.deepEqual(out.panels[0], s.panels[0]);
  assert.deepEqual(out.edges.at(-1), s.edges.at(-1));
  // its from/to edge still starts on it
  const [st] = ends(out.edges[0].path);
  assert.ok(dist(st, s.panels[0]) <= 3);
});

test('the hand-made query-slow episode is unchanged by layout', () => {
  const spec = readJson(path.join(RENDER, 'specs', '2026-12-24-why-is-my-query-slow.json'));
  assert.deepEqual(layoutSpec(spec), spec);
});

// the 24 Dec AI specs placed their coordinates blind; with every coordinate stripped (edge
// endpoints turned into from/to) layout must give scenes that pass the layout v2 rules
for (const name of ['2026-12-24-how-ssh-actually-works', '2026-12-24-how-database-locks-work']) {
  for (const engine of ENGINES) {
    test(`[${engine}] ${name}, coordinates stripped → laid out scenes pass the layout rules`, () => {
      const s = inferEdgeEnds(readJson(path.join(RENDER, 'specs', name + '.json')));
      assert.ok(s.edges.every((e) => e.from && e.to), 'every edge end found its panel');
      for (const p of s.panels) { delete p.x; delete p.y; delete p.w; delete p.h; }
      for (const c of s.counters || []) { delete c.x; delete c.y; }
      for (const c of s.compares || []) { delete c.x; delete c.y; delete c.w; }
      for (const e of s.edges) { delete e.path; delete e.lx; delete e.ly; }
      s.layoutVersion = 2;
      const r = check(layoutSpec(s, { engine }), ['--layout-stats']);
      // the locks narration reads code aloud (beats[i] lint) — not layout's business
      const errs = r.stderr.split(/\r?\n/).filter((l) => l.includes('ERROR:') && !/ERROR: beats\[\d+\]\.text/.test(l));
      assert.deepEqual(errs, [], r.out);
      assert.doesNotMatch(r.stdout, /WARN: panels overlap/);
    });
  }
}

test('spec "layout": "auto" re-lays a hand-placed spec (edges keep their panels via inferEdgeEnds)', () => {
  const s = inferEdgeEnds(readJson(path.join(RENDER, 'specs', '2026-12-24-how-ssh-actually-works.json')));
  s.layout = 'auto';
  s.layoutVersion = 2;
  // its hand-picked sizes predate the v2 title-fit rule: let layout size the boxes too
  for (const p of s.panels) { delete p.w; delete p.h; }
  const out = layoutSpec(s);
  assert.ok(out.edges.every((e) => e.from && e.to && e.auto?.includes('path')));
  assert.notDeepEqual(out.panels.map((p) => p.x), s.panels.map((p) => p.x));
  assert.equal(check(out).code, 0, check(out).out);
});

test('a chapter may lay out top-down: "layout": {"dir": "TB"}', () => {
  // (without the spine panel: a pinned box in the middle of the frame leaves no room for a 3-rank column)
  const s = clone(BASE);
  s.panels[1].keep = false;
  s.edges = s.edges.filter((e) => ['e-ask', 'e-idx'].includes(e.id));
  s.edges.push({ id: 'e-explain', from: 'index', to: 'psql', beat: 5, label: 'plan', color: 'green' });
  s.chapters[1].layout = { dir: 'TB' };
  const out = layoutSpec(s);
  const p = Object.fromEntries(out.panels.map((q) => [q.id, q]));
  assert.ok(p.index.y > p.planner.y + p.planner.h, 'planner above index');
  assert.equal(check(out).code, 0, check(out).out);
  s.chapters[1].layout = { dir: 'SIDEWAYS' };
  assert.match(check(layoutSpec(s)).out, /chapters\[1\]\.layout: must be/);
});

test('chapter mode: mergeChapters prefixes from/to and keeps the chapter layout direction', () => {
  const outline = {
    title: 'T', hook: 'SELECT 1;', badges: [], outro: 'o',
    takeaways: [{ t: 'a', color: 'green' }, { t: 'b', color: 'amber' }, { t: 'c', color: 'cyan' }],
    chapters: [{ label: 'ONE', color: 'cyan', beats: 3, headline: [{ t: 'h' }] }, { label: 'TWO', color: 'amber', beats: 3, headline: [{ t: 'h' }] }],
  };
  const chapter = (dirn) => ({
    beats: ['The client sends a request to the server now.', 'The server asks the database for the row.', 'The answer comes back to the client again.'],
    panels: [{ id: 'client', title: 'CLIENT', sub: 'browser', beat: 0 }, { id: 'server', title: 'SERVER', sub: 'api', beat: 0 }, { id: 'db', title: 'DATABASE', sub: 'orders', beat: 1 }],
    edges: [{ id: 'e1', from: 'client', to: 'server', beat: 0, label: 'GET' }, { id: 'e2', from: 'server', to: 'db', beat: 1, label: 'query' }],
    ...(dirn ? { layout: { dir: dirn } } : {}),
  });
  const spec = mergeChapters(outline, [chapter(), chapter('TB')], { id: 'm', longform: false });
  assert.deepEqual(spec.edges.map((e) => [e.id, e.from, e.to]), [['c1-e1', 'c1-client', 'c1-server'], ['c1-e2', 'c1-server', 'c1-db'], ['c2-e1', 'c2-client', 'c2-server'], ['c2-e2', 'c2-server', 'c2-db']]);
  assert.equal(spec.chapters[0].layout, undefined);
  assert.deepEqual(spec.chapters[1].layout, { dir: 'TB' });
  const out = layoutSpec(spec);
  const byId = new Map(out.panels.map((p) => [p.id, p]));
  for (const e of out.edges) {
    const [s, t] = ends(e.path);
    assert.ok(dist(s, byId.get(e.from)) <= 3 && dist(t, byId.get(e.to)) <= 3, e.id);
  }
  assert.ok(byId.get('c2-db').y > byId.get('c2-client').y, 'chapter 2 reads top-down');
  assert.ok(byId.get('c1-db').x > byId.get('c1-client').x, 'chapter 1 reads left to right');
});

test('check-spec: from/to edges are validated when layout is skipped', () => {
  const laid = layoutSpec(BASE);
  const s = clone(laid);
  delete s.edges[1].path;
  s.edges[2].to = 'nowhere';
  s.edges[3].beat = 2; // index appears at beat 4
  const r = check(s);
  assert.equal(r.code, 1);
  assert.match(r.out, /edges\[1\]\(e-plan\): no path — from\/to edges get theirs from auto-layout/);
  assert.match(r.out, /edges\[2\]\(e-idx\): to "nowhere" is not a panel id/);
  assert.match(r.out, /edges\[3\]\(e-row\): from\/to panels must both be on screen for the whole edge \(beats 2–2\): "index" is on screen beats 4–6/);
  // an end drawn off its own panel
  const t = clone(laid);
  t.edges[1].path = 'M 5 500 L 1900 500';
  assert.match(check(t).out, /edges\[1\]\(e-plan\): start point \(5,500\) is not on its from panel "db"/);
});

test('autoRepair: what the layout owns is fixed without a model call', () => {
  const laid = layoutSpec(BASE);
  const s = clone(laid);
  s.edges[3].beat = 2;          // before its "index" panel appears
  s.edges[3].atWord = 1;
  s.panels[2].y = 60;           // an auto-laid card dragged under the headline
  s.statuses[0].t = 'A STATUS FAR TOO LONG';
  const file = path.join(dir, 'repair.json');
  writeJson(file, s);
  const { targeted } = parseCheckErrors(runNode(CHECK, [file], { cwd: RENDER }).out);
  assert.ok(targeted.has('edges[3]') && targeted.has('panels[2]') && targeted.has('statuses[0]'), [...targeted.keys()].join(','));
  const a = autoRepair(s, targeted);
  // edges[1]/[2] lost their from/to panel when panels[2] moved: re-drawn by the layout too
  assert.deepEqual(a.fixed.sort(), ['edges[1]', 'edges[2]', 'edges[3]', 'panels[2]']);
  assert.deepEqual([...a.targeted.keys()], ['statuses[0]'], 'text problems still go to the model');
  assert.equal(a.spec.edges[3].beat, 4);
  assert.equal(a.spec.edges[3].atWord, undefined);
  assert.equal(a.spec.panels[2].y, undefined, 'coordinates dropped — the layout re-places it');
  const fixedSpec = layoutSpec(a.spec);
  fixedSpec.statuses[0].t = 'QUERY IN';
  assert.equal(check(fixedSpec).code, 0, check(fixedSpec).out);
  // the model only ever sees the item as authored, plus the auto-layout rule
  const prompt = buildRepairPrompt(laid, new Map([['edges[1]', ['edges[1](e-plan): label "parse" covers panel x']]]))[1].content;
  assert.match(prompt, /placed by auto-layout: never add x, y, w, h, path, lx or ly/);
  assert.ok(!/"path":"M |"lx":/.test(prompt), 'auto-filled fields are not shown');
  assert.deepEqual(stripAuto(laid.edges[1]), BASE.edges[1]);
});

// write-spec end to end (fake model, temp copy of the scripts — no dagre there, so the built-in
// engine runs): a coordinate-free reply is laid out and passes; an edge drawn before its panel
// appears is fixed by autoRepair without a second model call
function writeSpec(replies) {
  const work = tmpDir('hdw-wsl-'), mock = tmpDir('hdw-wslm-');
  for (const f of ['write-spec.mjs', 'check-spec.mjs', 'universe.mjs', 'voice-rules.mjs', 'repair-spec.mjs', 'chapter-spec.mjs', 'layout.mjs', 'src/textFit.ts', 'src/codeLayout.ts', 'checks/code.mjs', 'checks/data.mjs', 'src/elements/dataLayout.ts']) { fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true }); fs.copyFileSync(path.join(RENDER, f), path.join(work, f)); }
  writeJson(path.join(work, 'specs', 'index.json'), { specs: [] });
  replies.forEach((r, i) => fs.writeFileSync(path.join(mock, `reply-${i + 1}.txt`), JSON.stringify(r)));
  const MOCK = new URL('./fixtures/mock-groq.mjs', import.meta.url).href;
  const run = runNode('write-spec.mjs', ['--topic', 'How a Query Finds Its Row', '--out', 'specs/a.json'], {
    cwd: work, env: { ...process.env, NODE_OPTIONS: `--import ${MOCK}`, GROQ_API_KEY: 'k', GEMINI_API_KEY: '', CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_ACCOUNT_ID: '', SPEC_LLM: '', SPEC_MODE: '', SPEC_CHAPTER_FALLBACK: '0', MOCK_DIR: mock },
  });
  const requests = fs.readdirSync(mock).filter((f) => f.startsWith('request-')).length;
  const saved = fs.existsSync(path.join(work, 'specs', 'a.json')) ? readJson(path.join(work, 'specs', 'a.json')) : null;
  fs.rmSync(work, { recursive: true, force: true });
  fs.rmSync(mock, { recursive: true, force: true });
  return { run, requests, saved };
}

test('write-spec: a coordinate-free reply is laid out and passes the check — no repair call', () => {
  const { run, requests, saved } = writeSpec([BASE]);
  assert.equal(run.code, 0, run.out);
  assert.equal(requests, 1);
  assert.ok(saved.panels.every((p) => typeof p.x === 'number' && p.auto), 'saved spec carries the layout');
  assert.ok(saved.edges.every((e) => e.path && e.from && e.to));
});

test('write-spec: an auto edge timed before its panel is fixed by autoRepair, not the model', () => {
  const s = clone(BASE);
  s.edges[3].beat = 2; // e-row: "index" only appears at beat 4
  const { run, requests, saved } = writeSpec([s]);
  assert.equal(run.code, 0, run.out);
  assert.match(run.out, /auto-layout repair: edges\[3\] \(no model call\)/);
  assert.equal(requests, 1);
  assert.equal(saved.edges[3].beat, 4);
});

test('auto-laid code and data panels pass check-spec (the "auto" bookkeeping field is allowed on every kind)', () => {
  const s = readJson(path.join(ROOT, 'test', 'fixtures', 'spec-data.json'));
  for (const p of s.panels) if (['table', 'array', 'tree', 'bars'].includes(p.kind)) { delete p.x; delete p.y; delete p.w; delete p.h; }
  const laid = layoutSpec(s);
  const auto = laid.panels.filter((p) => Array.isArray(p.auto) && p.auto.length);
  assert.ok(auto.some((p) => ['table', 'array', 'tree', 'bars'].includes(p.kind)), 'layout placed the data panels');
  const r = check(laid);
  assert.doesNotMatch(r.out, /does not belong/, r.out);
});
