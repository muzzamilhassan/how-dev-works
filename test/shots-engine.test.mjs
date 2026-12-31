// Shot engine (tech-render/src/shots/engine.ts): keyframes resolve to a previous and current
// state per object, boxes tween between named slots, one-off actions don't carry over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, SLOTS, MOVE_FRAMES, rollValue, fit } from '../tech-render/src/shots/engine.ts';
import { checkShots } from '../tech-render/check-shots.mjs';

const objects = [{ id: 't', type: 'table', columns: ['a'], rows: [['1'], ['2']] }, { id: 'n', type: 'counter', value: 1000 }];
const keys = [
  { beat: 0, id: 't', at: 'full' },
  { beat: 1, id: 't', scan: true },
  { beat: 2, id: 't', at: 'top', focus: 1 },
  { beat: 2, id: 'n', at: 'corner' },
  { beat: 3, id: 't', at: 'off' },
];
const kf = (k) => k.beat * 100;
const span = () => 100;
const at = (frame) => Object.fromEntries(resolve(objects, keys, frame, kf, span).map((r) => [r.obj.id, r]));

test('shots: nothing shows before its first key; the first key fades it in at its slot', () => {
  assert.equal(at(0).n.visible, false);
  const t = at(5).t;
  assert.ok(t.visible && t.opacity > 0 && t.opacity < 1);
  assert.deepEqual(t.box, SLOTS.full);
});

test('shots: a slot change glides the box from the old slot to the new one', () => {
  const mid = at(200 + MOVE_FRAMES / 2).t.box, end = at(200 + MOVE_FRAMES).t.box;
  assert.ok(mid.y > SLOTS.top.y - 1 && mid.h < SLOTS.full.h && mid.h > SLOTS.top.h);
  assert.deepEqual(end, SLOTS.top);
  assert.equal(at(250).t.cur.focus, 1);
});

test('shots: scan is a one-off action; "off" fades the object out where it was', () => {
  assert.equal(at(150).t.cur.scan, true);
  assert.equal(at(250).t.cur.scan, false, 'scan does not carry over to the next key');
  const leaving = at(300 + MOVE_FRAMES / 2).t;
  assert.ok(leaving.opacity < 1 && leaving.opacity > 0);
  assert.deepEqual(leaving.box, SLOTS.top);
  assert.equal(at(300 + MOVE_FRAMES).t.visible, false);
});

test('shots: values roll on a log scale across orders of magnitude; fit keeps aspect and centres', () => {
  assert.ok(Math.abs(rollValue(1000, 100000000, 0.5) - 316227.77) < 1);
  assert.equal(rollValue(2, 4, 0.5), 3);
  const f = fit({ x: 0, y: 0, w: 1000, h: 500 }, 500, 500);
  assert.equal(f.s, 1);
  assert.equal(f.x, 250);
});

test('check-shots: unknown slots, ids and table-only actions on other objects are errors', () => {
  const bad = { kind: 'shots', id: 'x', beats: [{ text: 'a' }, { text: 'b' }], objects, keys: [{ beat: 0, id: 'n', at: 'middle' }, { beat: 1, id: 'zzz', at: 'full' }, { beat: 1, id: 'n', scan: true }] };
  const e = checkShots(bad).errors.join('\n');
  assert.match(e, /at must be one of/);
  assert.match(e, /id "zzz" is not an object/);
  assert.match(e, /only apply to a table/);
});

test('check-shots: its slot boxes are the engine\'s; overlaps, crowding, stillness and code aloud are caught', async () => {
  const { SLOT_BOXES } = await import('../tech-render/check-shots.mjs');
  assert.deepEqual(SLOT_BOXES, SLOTS);
  const beats = Array.from({ length: 10 }, (_, i) => ({ text: `This is sentence number ${i} of the test.` }));
  const objs = [{ id: 'a', type: 'note', text: 'A' }, { id: 'b', type: 'note', text: 'B' }];
  const spec = { kind: 'shots', id: 'x', beats, objects: objs, keys: [{ beat: 0, id: 'a', at: 'top' }, { beat: 1, id: 'b', at: 'left' }] };
  const e = checkShots(spec).errors.join('\n');
  assert.match(e, /layout: "a" \(top\) and "b" \(left\) overlap from beat 1/);
  assert.match(e, /pacing: nothing moves on screen at beats 2-5/);
  const loud = { ...spec, beats: beats.map((b, i) => (i === 3 ? { text: 'Then it runs SELECT star FROM orders WHERE id equals four.' } : b)), keys: [{ beat: 0, id: 'a', at: 'top' }, { beat: 2, id: 'b', at: 'bottom' }, { beat: 5, id: 'a', at: 'off' }, { beat: 8, id: 'b', at: 'off' }] };
  const e2 = checkShots(loud).errors.join('\n');
  assert.match(e2, /beats\[3\]: no code/);
  assert.doesNotMatch(e2, /overlap/);
});

test('shots: a lifted row goes back when the table later moves, scans or focuses', () => {
  const objs = [{ id: 't', type: 'table', columns: ['a'], rows: [['1'], ['2']] }];
  const ks = [{ beat: 0, id: 't', at: 'full' }, { beat: 1, id: 't', lift: 1 }, { beat: 2, id: 't', split: true }, { beat: 3, id: 't', at: 'top' }];
  const r = (f) => resolve(objs, ks, f, (k) => k.beat * 100, () => 100)[0];
  assert.equal(r(250).cur.lift, 1);
  assert.equal(r(250).cur.split, true);
  assert.equal(r(350).cur.lift, null, 'moving the table puts the row back');
  assert.equal(r(350).cur.split, false);
  assert.equal(r(350).prev.lift, 1, 'the previous state still has it, so it animates back');
});
