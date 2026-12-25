// tech-render/src/elements/icons.ts — the icon geometry and the Lottie animations built from it
// (card icons draw themselves in, status pills get a landing ring; played by @remotion/lottie).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import {
  ICON_GEOMETRY, ICON_DRAW_FRAMES, RING_FRAMES, RING_PAD, LOTTIE_FPS,
  arcToCubics, parsePath, iconLottie, ringLottie, freshIconLottie,
} from '../tech-render/src/elements/icons.ts';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('the icon set matches check-spec\'s ICONS list', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tech-render', 'check-spec.mjs'), 'utf8');
  const list = JSON.parse(src.match(/const ICONS = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
  assert.deepEqual(Object.keys(ICON_GEOMETRY).sort(), [...list].sort());
});

test('arcs become cubic pieces that end on the circle and at the arc end point', () => {
  // the lock shackle: half circle r=4 around (12, 7.5), over the top (sweep 1, y down)
  const segs = arcToCubics([8, 7.5], 4, 4, 0, false, true, [16, 7.5]);
  assert.equal(segs.length, 2, 'a 180° arc = two ≤90° pieces');
  for (const [, , end] of segs) assert.ok(Math.abs(dist(end, [12, 7.5]) - 4) < 1e-9);
  assert.deepEqual(segs.at(-1)[2], [16, 7.5]);
  assert.ok(Math.abs(segs[0][2][1] - 3.5) < 1e-9, 'passes through the top of the circle');
  // database bottom: elliptical half arc, sweep 0 → below the centre line
  const db = arcToCubics([4.5, 18.5], 7.5, 3, 0, false, false, [19.5, 18.5]);
  assert.ok(db.some(([, , e]) => e[1] > 18.5 + 2.9));
});

test('paths: subpaths split on M, H/V/L/C/A/Z all parse, a closing point merges into the first', () => {
  const server = parsePath('M7 6.75 H7.01 M7 17.25 H7.01 M11 6.75 H17 M11 17.25 H17');
  assert.equal(server.length, 4);
  assert.deepEqual(server[2].vtx.map((v) => v.v), [[11, 6.75], [17, 6.75]]);
  const cache = parsePath('M13 2 L5 13.5 H11 L10 22 L19 10 H13 Z');
  assert.equal(cache.length, 1);
  assert.equal(cache[0].closed, true);
  assert.equal(cache[0].vtx.length, 6);
  const user = parsePath('M4 21 C4 16.5 7.5 14 12 14 C16.5 14 20 16.5 20 21');
  assert.deepEqual(user[0].vtx[0].o, [4, 16.5]);
  assert.deepEqual(user[0].vtx[1].i, [7.5, 14]);
  assert.throws(() => parsePath('m1 1 l2 2'), /relative command/);
  assert.throws(() => parsePath('M1 1 Q2 2 3 3'), /not supported/);
});

test('every icon builds a 30 fps Lottie that draws in over ICON_DRAW_FRAMES and holds', () => {
  for (const name of Object.keys(ICON_GEOMETRY)) {
    const a = iconLottie(name, '#8fa1bd');
    assert.equal(a.fr, LOTTIE_FPS);
    assert.equal(a.op, ICON_DRAW_FRAMES + 1);
    assert.deepEqual([a.w, a.h], [24, 24]);
    const it = a.layers[0].shapes[0].it;
    const shapes = it.filter((x) => ['sh', 'rc', 'el'].includes(x.ty));
    assert.ok(shapes.length >= ICON_GEOMETRY[name].length, name);
    const trim = it.find((x) => x.ty === 'tm');
    assert.deepEqual(trim.e.k.map((k) => [k.t, k.s[0]]), [[0, 0], [ICON_DRAW_FRAMES, 100]], name);
    assert.equal(it.at(-1).ty, 'tr', 'transform is the group\'s last item');
    for (const s of shapes.filter((x) => x.ty === 'sh')) {
      const { v, i, o } = s.ks.k;
      assert.ok(v.length >= 2 && v.length === i.length && v.length === o.length, name);
      assert.ok([...v, ...i, ...o].flat().every(Number.isFinite), name);
    }
  }
  assert.deepEqual(iconLottie('database', '#8fa1bd').layers[0].shapes[0].it.find((x) => x.ty === 'st').c.k, [0.561, 0.631, 0.741, 1]);
});

test('status ring: pill-shaped, canvas padded by RING_PAD, grows ~12 px each side and fades out', () => {
  const a = ringLottie(120, 30, '#4ade80');
  assert.deepEqual([a.w, a.h], [120 + 2 * RING_PAD, 30 + 2 * RING_PAD]);
  assert.equal(a.op, RING_FRAMES + 1);
  const rc = a.layers[0].shapes[0].it[0];
  assert.deepEqual([rc.s.k, rc.r.k], [[120, 30], 15]);
  const ks = a.layers[0].ks;
  assert.deepEqual(ks.o.k.map((k) => k.s[0]), [85, 0]);
  const [sx, sy] = ks.s.k.at(-1).s;
  assert.ok(Math.abs((120 * sx) / 100 - 144) < 0.01 && Math.abs((30 * sy) / 100 - 54) < 0.01);
});

test('fresh copies: lottie-web completes the data in place, so each use gets its own object', () => {
  const a = freshIconLottie('lock', '#8fa1bd'), b = freshIconLottie('lock', '#8fa1bd');
  assert.notEqual(a, b);
  assert.deepEqual(a, b);
  a.layers[0].nm = 'mutated';
  assert.notEqual(freshIconLottie('lock', '#8fa1bd').layers[0].nm, 'mutated');
});
