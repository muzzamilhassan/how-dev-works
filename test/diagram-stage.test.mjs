// tech-render/src/stage.ts — fit-to-content camera + focus dimming of the diagram renderer.
// Pure TypeScript with erasable syntax only, imported directly (Node type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA, DIM, fitCam, planStage } from '../tech-render/src/stage.ts';

const SAFE = { x0: 80, y0: 150, x1: 1840, y1: 920, minS: 1, maxS: 1.6 };
const box = (x, y, w, h) => ({ x0: x, y0: y, x1: x + w, y1: y + h });
const el = (key, beat, b, extra = {}) => ({ key, beat, box: b, focus: [beat], major: true, ...extra });
const F = 100; // frames per beat
const startF = (b) => b * F;

test('a small box is zoomed (≤ maxS) and centred in the safe area', () => {
  const cam = fitCam(box(100, 400, 300, 100), SAFE);
  assert.equal(cam.s, 1.6);
  const cx = cam.s * 250 + cam.tx;
  const cy = cam.s * 450 + cam.ty;
  assert.ok(Math.abs(cx - 960) < 1e-6);
  assert.ok(Math.abs(cy - 535) < 1e-6);
});

test('a box bigger than the safe area keeps scale 1 and stays on the canvas', () => {
  const cam = fitCam(box(20, 60, 1880, 860), SAFE);
  assert.equal(cam.s, 1);
  assert.ok(cam.tx + 20 - CAMERA.pad >= 0 - 1e-6 || cam.tx === 0);
  assert.ok(Math.abs(cam.ty) <= 200);
});

test('the camera only moves when the on-screen set changes, and eases there', () => {
  const els = [el('a', 0, box(100, 400, 300, 100)), el('b', 2, box(1400, 400, 300, 100))];
  const plan = planStage({ els, nBeats: 4, startF, sceneStarts: [], safe: () => SAFE });
  // beats 0–1: only a → constant
  assert.deepEqual(plan.camAt(10), plan.camAt(190));
  // beat 2 adds b: starts at the old framing, lands on the new one after CAMERA.ease frames
  const before = plan.camAt(199);
  const start = plan.camAt(200);
  const mid = plan.camAt(200 + CAMERA.ease / 2);
  const end = plan.camAt(200 + CAMERA.ease);
  assert.deepEqual(start, before);
  assert.ok(mid.s < start.s && mid.s > end.s);
  assert.deepEqual(plan.camAt(399), end);
  // deterministic: same frame, same answer
  assert.deepEqual(plan.camAt(213), plan.camAt(213));
});

test('a scene change with nothing carried over cuts instead of gliding', () => {
  const els = [el('a', 0, box(100, 400, 300, 100), { end: 2 }), el('b', 2, box(1400, 300, 300, 100))];
  const plan = planStage({ els, nBeats: 3, startF, sceneStarts: [2], safe: () => SAFE });
  assert.deepEqual(plan.camAt(200), plan.camAt(200 + CAMERA.ease));
});

test('out-of-focus elements dim; never with ≤ 2 on screen, never on a scene\'s first beat', () => {
  const els = [
    el('a', 0, box(100, 200, 200, 100)),
    el('b', 1, box(400, 200, 200, 100)),
    el('c', 3, box(700, 200, 200, 100)),
    el('d', 6, box(700, 500, 200, 100)),
  ];
  const plan = planStage({ els, nBeats: 8, startF, sceneStarts: [6], safe: () => SAFE });
  assert.equal(plan.dimAt('a', 150), 0); // 2 on screen
  assert.equal(plan.dimAt('a', 350 + DIM.frames), 1); // c is the focus of beat 3
  assert.equal(plan.dimAt('c', 350), 0);
  assert.equal(plan.dimAt('c', 450), 0); // previous beat still counts as focus
  assert.equal(plan.dimAt('a', 550), 0); // nobody in focus at beat 5 → nothing dims
  assert.equal(plan.dimAt('a', 650), 0); // scene start
  const half = plan.dimAt('a', 300 + DIM.frames / 2);
  assert.ok(half > 0 && half < 1); // fades in, no pop
});

test('the dim of a beat waits for its focus element to act (fadeStart)', () => {
  const els = [
    el('a', 0, box(100, 200, 200, 100)),
    el('b', 0, box(400, 200, 200, 100)),
    el('c', 0, box(700, 200, 200, 100)),
    el('d', 2, box(700, 500, 200, 100)),
  ];
  const plan = planStage({ els, nBeats: 3, startF, sceneStarts: [], safe: () => SAFE, dimAllFrom: undefined });
  assert.deepEqual(plan.focusKeys(2), ['d']);
  assert.equal(plan.dimAt('a', 220, 260), 0); // d pops at 260: nothing dims before
  assert.equal(plan.dimAt('a', 260 + DIM.frames, 260), 1);
});

test('from dimAllFrom on (takeaways) every diagram element dims', () => {
  const els = [el('a', 0, box(100, 200, 200, 100))];
  const plan = planStage({ els, nBeats: 3, startF, sceneStarts: [], safe: () => SAFE, dimAllFrom: 2 });
  assert.equal(plan.dimAt('a', 150), 0);
  assert.equal(plan.dimAt('a', 200 + DIM.frames), 1);
});
