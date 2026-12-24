// tech-render/src/shortLayout.ts — the vertical Short's crop window (follows the action),
// short → episode time map and caption paging. Pure TS, imported directly (type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CROP, fitScale, pageWords, planCrop, springProgress, srcMsAt, targetView, viewBox } from '../tech-render/src/shortLayout.ts';

const box = (x, y, w, h) => ({ x0: x, y0: y, x1: x + w, y1: y + h });
const el = (key, beat, b, extra = {}) => ({ key, beat, box: b, focus: [beat], ...extra });
const inside = (inner, outer, eps = 0.5) =>
  inner.x0 >= outer.x0 - eps && inner.y0 >= outer.y0 - eps && inner.x1 <= outer.x1 + eps && inner.y1 <= outer.y1 + eps;

test('a lone card is zoomed (to the cap) and centred', () => {
  const v = targetView([el('a', 0, box(800, 400, 320, 110))], 0);
  assert.equal(v.s, CROP.zoomCap);
  assert.equal(v.cx, 960);
  assert.equal(v.cy, 455);
});

test('a scene that fits at the preferred size is shown whole', () => {
  const els = [el('a', 0, box(100, 400, 300, 100)), el('b', 0, box(500, 400, 300, 100))];
  const v = targetView(els, 0);
  assert.ok(v.s >= CROP.prefS);
  assert.ok(inside(box(100, 400, 700, 100), viewBox(v)));
});

test('a wide scene follows the focus — the active element is never cut', () => {
  const els = [
    el('client', 0, box(120, 440, 280, 105)),
    el('server', 1, box(1100, 440, 300, 105)),
    el('db', 2, box(1500, 440, 300, 105)),
  ];
  for (const b of [0, 1, 2]) {
    const v = targetView(els, b);
    assert.ok(v.s >= CROP.minS);
    const focus = els[b].box;
    assert.ok(inside(focus, viewBox(v)), `beat ${b}: focus cut`);
  }
  // beat 2: db at the right edge — the window slides left to stay on the scene, db still whole
  const v2 = targetView(els, 2);
  assert.ok(viewBox(v2).x1 <= 1800 + CROP.pad + 0.5);
});

test('the focus brings its nearest neighbours along while they fit at the preferred size', () => {
  const els = [
    el('a', 0, box(100, 440, 300, 100)),
    el('b', 0, box(560, 440, 300, 100)), // next to c: fits with it at ≥ prefS
    el('c', 1, box(1000, 440, 300, 100)), // focus on beat 1
    el('far', 0, box(1600, 900, 300, 100)),
  ];
  const v = targetView(els, 1);
  assert.ok(v.s >= CROP.prefS);
  assert.ok(inside(els[2].box, viewBox(v)));
  assert.ok(inside(els[1].box, viewBox(v)), 'neighbour b kept in view');
});

test('a focus wider than the window at the floor shrinks to the floor, centred on it', () => {
  const els = [el('wire', 0, box(0, 500, 1900, 40))];
  const v = targetView(els, 0);
  assert.ok(v.s <= fitScale(box(0, 500, 1900, 40)) + 1e-9 || v.s === CROP.minS);
  assert.ok(v.s >= CROP.minS);
});

test('elements that left (end) are not framed; a beat with no focus frames what arrived last', () => {
  const els = [el('old', 0, box(100, 100, 200, 100), { end: 2 }), el('new', 2, box(1400, 700, 200, 100))];
  const v = targetView(els, 3); // nothing acts on 3: frame "new"
  assert.ok(inside(box(1400, 700, 200, 100), viewBox(v)));
  assert.ok(!inside(box(100, 100, 200, 100), viewBox(v)));
});

test('a screen-space extra (hook typewriter) is the focus on its beat', () => {
  const els = [el('lap', 0, box(120, 440, 280, 105))];
  const hook = { key: 'hook', from: 0, to: 0, box: box(650, 250, 620, 72) };
  const v = targetView(els, 0, [hook]);
  assert.ok(inside(hook.box, viewBox(v)));
  assert.equal(targetView([], 1, [hook]), null); // its beat only
});

test('the camera glides between beats, snaps at a cut, and ignores micro-moves', () => {
  const els = [el('a', 0, box(100, 400, 300, 100)), el('b', 1, box(1400, 400, 300, 100)), el('c', 2, box(1405, 402, 300, 100))];
  const beats = [{ src: 0, f: 0 }, { src: 1, f: 100 }, { src: 2, f: 200 }];
  const glide = planCrop({ els, beats });
  const a = glide.viewAt(99);
  const mid = glide.viewAt(100 + CROP.ease / 2);
  const end = glide.viewAt(100 + CROP.ease * 2);
  assert.ok(mid.cx > a.cx && mid.cx < end.cx, 'glides');
  assert.equal(glide.moves.length, 2); // c is a few px from b: no third move
  const cut = planCrop({ els, beats, cuts: [100] });
  assert.deepEqual(cut.viewAt(100), cut.viewAt(130));
  assert.notDeepEqual(cut.viewAt(99), cut.viewAt(100));
});

test('spring progress runs 0 → 1 without overshoot', () => {
  let prev = 0;
  for (let f = 0; f <= 60; f++) {
    const p = springProgress(f, CROP.ease);
    assert.ok(p >= prev && p <= 1);
    prev = p;
  }
  assert.equal(springProgress(0, 22), 0);
  assert.equal(springProgress(100, 22), 1);
});

test('short time maps to episode time per segment and holds after the end', () => {
  const segs = [{ startMs: 0, endMs: 5000, srcMs: 300 }, { startMs: 5000, endMs: 40000, srcMs: 200000 }];
  assert.equal(srcMsAt(segs, 0), 300);
  assert.equal(srcMsAt(segs, 4999), 5299);
  assert.equal(srcMsAt(segs, 5000), 200000);
  assert.equal(srcMsAt(segs, 39000), 234000);
  assert.equal(srcMsAt(segs, 41000), 235000); // hold: frozen on the last episode instant
});

test('captions page into ≤ 2 balanced lines', () => {
  const widths = Array.from({ length: 14 }, () => 180);
  const pages = pageWords(widths, 960, 10, 2);
  assert.ok(pages.length >= 2);
  pages.forEach((s, k) => {
    const to = k + 1 < pages.length ? pages[k + 1] : widths.length;
    assert.ok(to - s <= 10); // 5 per line × 2 lines
  });
  assert.deepEqual(pageWords([100, 100], 960, 10, 2), [0]);
  assert.deepEqual(pageWords([], 960, 10, 2), [0]);
});
