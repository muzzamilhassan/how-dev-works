// write-shots.mjs: outline (chapters + cast) → one request per chapter → merged shots spec →
// check-shots → the chapters its errors point at are rewritten. Scripted model replies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeShots, mergeShots, chaptersForErrors, screenAt, validateChapter } from '../tech-render/write-shots.mjs';

const S = (n, w = 'word') => Array.from({ length: n }, (_, i) => `This is ${w} sentence ${i + 1} for the test chapter here.`);
const outline = {
  title: 'Why Scans Get Slow',
  chapters: [
    { label: 'THE PROBLEM', context: '1,000 ORDERS', teaser: 'one query', beats: 4, goal: 'g', screen: 's' },
    { label: 'THE SCAN', beats: 5, goal: 'g', screen: 's' },
    { label: 'RECAP', beats: 4, goal: 'g', screen: 's' },
  ],
  cast: [
    { id: 'orders', type: 'table', columns: ['id', 'customer_id'], rows: [['1', '58'], ['2', '42']] },
    { id: 'sql', type: 'query', text: 'SELECT * FROM orders WHERE customer_id = 42;' },
    { id: 'count', type: 'counter', value: 1000, unit: 'orders' },
  ],
};
const ch1 = { beats: S(4, 'one'), keys: [{ beat: 0, id: 'orders', at: 'full' }, { beat: 1, id: 'count', at: 'corner' }, { beat: 2, id: 'orders', scan: true }, { beat: 3, id: 'orders', focus: 1 }] };
const ch2bad = { beats: S(5, 'two'), keys: [{ beat: 0, id: 'sql', at: 'left' }, { beat: 2, id: 'orders', at: 'top' }] }; // orders still full: overlap
const ch2good = { beats: S(5, 'two'), keys: [{ beat: 0, id: 'orders', at: 'top' }, { beat: 0, id: 'sql', at: 'bottom' }, { beat: 2, id: 'count', value: 100000 }, { beat: 4, id: 'sql', at: 'off' }] };
const ch3 = { beats: S(4, 'three'), keys: [{ beat: 0, id: 'orders', at: 'full', lift: 1 }, { beat: 2, id: 'orders', split: true }] };

test('write-shots: chapters are merged with beat offsets; a broken chapter is rewritten with its errors', async () => {
  const replies = [outline, ch1, ch2bad, ch3, ch2good].map((x) => JSON.stringify(x));
  const asked = [];
  const res = await writeShots({ topic: 'scans', id: 'test-shots', longform: false, callLLM: async (m) => { asked.push(m); return replies.shift(); } });
  assert.equal(res.ok, true, (res.errors || []).join('\n'));
  assert.equal(res.spec.beats.length, 13);
  assert.deepEqual(res.spec.chapters.map((c) => c.beat), [0, 4, 9]);
  assert.equal(res.spec.chapters[0].context, '1,000 ORDERS');
  assert.ok(res.spec.keys.some((k) => k.id === 'orders' && k.lift === 1 && k.beat === 9), 'chapter 3 keys offset by 9');
  const repair = asked[4][1].content;
  assert.match(repair, /Fix these problems/);
  assert.match(repair, /overlap/);
  assert.match(asked[2][1].content, /ON SCREEN WHEN IT STARTS: orders@full, count@corner/);
});

test('write-shots: helpers — screen state, error → chapter mapping, chapter validation', () => {
  const spec = mergeShots(outline, [ch1, ch2good, ch3], { id: 'x', longform: false });
  assert.equal(screenAt(spec.keys.filter((k) => k.beat < 9)), 'orders@top, count@corner');
  assert.deepEqual(chaptersForErrors(spec, ['beats[10]: no code', 'pacing: nothing moves on screen at beats 5-8', `keys[0]: x`]), [0, 1, 2]);
  assert.throws(() => validateChapter({ beats: S(3), keys: [] }, 4), /need exactly 4/);
  assert.equal(validateChapter({ beats: S(4), keys: [{ beat: 9, id: 'a' }, { beat: 1, id: 'b' }] }, 4).keys.length, 1);
});

test('write-shots: autoFix drops table-only actions on other objects, bad rows, unknown states and ids', async () => {
  const { autoFix } = await import('../tech-render/write-shots.mjs');
  const spec = mergeShots(outline, [ch1, ch2good, ch3], { id: 'x', longform: false });
  spec.keys.push({ beat: 5, id: 'sql', focus: 1, at: 'bottom' }, { beat: 6, id: 'sql', scan: true }, { beat: 7, id: 'orders', focus: 9 }, { beat: 7, id: 'ghost', at: 'top' }, { beat: 8, id: 'count', state: 'angry', value: 5 });
  const n = autoFix(spec);
  assert.ok(n >= 5);
  const sqlKeys = spec.keys.filter((k) => k.id === 'sql' && k.beat >= 5 && k.beat <= 7);
  assert.deepEqual(sqlKeys, [{ beat: 5, id: 'sql', at: 'bottom' }], 'focus stripped, scan-only key dropped');
  assert.ok(!spec.keys.some((k) => k.id === 'ghost'));
  assert.ok(!spec.keys.some((k) => k.id === 'orders' && k.focus === 9));
  assert.deepEqual(spec.keys.find((k) => k.id === 'count' && k.beat === 8), { beat: 8, id: 'count', value: 5 });
});

test('write-shots: autoFix places an object whose first key forgot "at" in a free slot', async () => {
  const { autoFix } = await import('../tech-render/write-shots.mjs');
  const { checkShots } = await import('../tech-render/check-shots.mjs');
  const spec = mergeShots(outline, [ch1, ch2good, ch3], { id: 'x', longform: false });
  spec.objects.push({ id: 'db', type: 'server', label: 'PostgreSQL' });
  // beat 8: sql has just left the bottom (word 0), orders still at the top → the bottom is free
  spec.keys.push({ beat: 8, atWord: 3, id: 'db', state: 'busy' }, { beat: 9, id: 'db', at: 'off' });
  autoFix(spec);
  const first = spec.keys.find((k) => k.id === 'db');
  assert.equal(first.at, 'bottom', 'the first free slot clear of orders@top');
  assert.ok(!checkShots(spec).errors.some((e) => /first key of "db"/.test(e)));
});
