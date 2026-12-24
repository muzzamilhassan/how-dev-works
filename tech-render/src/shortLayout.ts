// Pure layout helpers for the vertical Short (DiagramShort.tsx): the crop window that follows
// the action, the short-time → episode-time map, and caption paging. No DOM, no React, no
// Remotion — erasable TypeScript only, so test/short-crop.test.mjs imports it directly
// (Node type stripping), like stage.ts.
//
// The Short shows the 1920x1080 episode scene (DiagramExplainer, bare: no camera) through a
// window: View = the diagram point at the window's centre + the scale. Per Short beat the
// window frames that beat's focus (what pops or acts on it), zoomed so card text is at least
// its size in the landscape video, and shows the rest of the on-screen scene only when it all
// fits at that size. Moves glide with a critically damped spring; a segment cut snaps.

// Self-contained on purpose (no imports): Node's type stripping needs ".ts" import paths and
// the type-check config does not allow them. Box / CropEl are structurally stage.ts's Box /
// StageEl, so DiagramShort passes the same element list it would give planStage.
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type CropEl = { key: string; beat: number; end?: number; box: Box; focus: number[] };
const union = (bs: Box[]): Box | null =>
  bs.length
    ? {
        x0: Math.min(...bs.map((b) => b.x0)),
        y0: Math.min(...bs.map((b) => b.y0)),
        x1: Math.max(...bs.map((b) => b.x1)),
        y1: Math.max(...bs.map((b) => b.y1)),
      }
    : null;
const onScreenAt = (els: CropEl[], b: number): CropEl[] =>
  els.filter((e) => e.beat <= b && (e.end === undefined || e.end > b));

export type View = { cx: number; cy: number; s: number }; // screen = (p − c)·s + window centre

export const CROP = {
  w: 1080, // window size in output px
  h: 1040,
  pad: 34, // diagram px kept around the framed box
  minS: 0.8, // floor: a wide focus (an arrow across the scene) may shrink this far to stay whole
  prefS: 1.25, // the whole on-screen scene is shown only if it fits at ≥ this; else follow the focus
  zoomCap: 1.75, // never zoom a small focus in further than this (keeps neighbours in view)
  ease: 22, // frames per move (spring time constant ≈ ease / 5)
  holdPx: 36, // ignore re-targets smaller than this (diagram px) …
  holdS: 0.06, // … and this relative zoom change — no nervous micro-moves
  scene: { x0: 0, y0: 0, x1: 1920, y1: 1080 } as Box,
};
export type CropOpts = typeof CROP;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const bw = (b: Box) => b.x1 - b.x0;
const bh = (b: Box) => b.y1 - b.y0;
const cxOf = (b: Box) => (b.x0 + b.x1) / 2;
const cyOf = (b: Box) => (b.y0 + b.y1) / 2;

// scale at which box (padded) just fits the window
export const fitScale = (b: Box, o: CropOpts = CROP): number =>
  Math.min(o.w / Math.max(1, bw(b) + 2 * o.pad), o.h / Math.max(1, bh(b) + 2 * o.pad));

// the diagram-space rectangle a view shows
export const viewBox = (v: View, o: CropOpts = CROP): Box => ({
  x0: v.cx - o.w / 2 / v.s,
  y0: v.cy - o.h / 2 / v.s,
  x1: v.cx + o.w / 2 / v.s,
  y1: v.cy + o.h / 2 / v.s,
});

// one axis of the window centre: centred on the target, then slid (as little as possible) so
// the window does not stick out of `room` (the on-screen scene) — if the window is bigger
// than the room on this axis, centred on the room instead. The target stays inside: it is
// inside the room and no bigger than the window.
const place = (t0: number, t1: number, r0: number, r1: number, half: number): number => {
  if (2 * half >= r1 - r0) return (r0 + r1) / 2;
  return clamp((t0 + t1) / 2, r0 + half, r1 - half);
};

export type Extra = { key: string; from: number; to: number; box: Box }; // screen-space items (hook box, badge strip), beats from..to

// target view of episode beat b
export const targetView = (els: CropEl[], b: number, extras: Extra[] = [], o: CropOpts = CROP): View | null => {
  const ex = extras.filter((x) => b >= x.from && b <= x.to);
  const on = onScreenAt(els, b);
  if (!on.length && !ex.length) return null;
  // screen-space extras (the hook typewriter, the badge strip) are what their beat is about:
  // they ARE the focus there (the hook's first seconds must read big)
  let focus = ex.length ? ex.map((x) => x.box) : on.filter((e) => e.focus.includes(b)).map((e) => e.box);
  if (!focus.length) {
    // narration over a finished picture: frame what arrived last
    const last = Math.max(...on.map((e) => e.beat));
    focus = on.filter((e) => e.beat === last).map((e) => e.box);
  }
  const ctx = union([...on.map((e) => e.box), ...ex.map((x) => x.box)]) as Box;
  const fb = union(focus) as Box;
  // context: grow the focus by its nearest on-screen neighbours while the whole still fits at
  // ≥ prefS (a whole scene that fits is shown whole); a focus that alone needs < prefS is
  // framed by itself, down to minS
  let target: Box = fb;
  if (fitScale(fb, o) >= o.prefS) {
    const fc = { x: cxOf(fb), y: cyOf(fb) };
    const dist = (b: Box) =>
      Math.hypot(Math.max(0, b.x0 - fc.x, fc.x - b.x1), Math.max(0, b.y0 - fc.y, fc.y - b.y1));
    const rest = [...on.map((e) => e.box), ...ex.map((x) => x.box)].sort((p, q) => dist(p) - dist(q));
    for (const b of rest) {
      const grown = union([target, b]) as Box;
      if (fitScale(grown, o) >= o.prefS) target = grown;
    }
  }
  const s = clamp(Math.min(fitScale(target, o), o.zoomCap), o.minS, o.zoomCap);
  const room: Box = {
    x0: Math.min(ctx.x0, target.x0) - o.pad,
    y0: Math.min(ctx.y0, target.y0) - o.pad,
    x1: Math.max(ctx.x1, target.x1) + o.pad,
    y1: Math.max(ctx.y1, target.y1) + o.pad,
  };
  return {
    s,
    cx: place(target.x0, target.x1, room.x0, room.x1, o.w / 2 / s),
    cy: place(target.y0, target.y1, room.y0, room.y1, o.h / 2 / s),
  };
};

// critically damped spring progress (0 → 1, no overshoot), τ = ease / 5
export const springProgress = (f: number, ease: number): number => {
  if (f <= 0) return 0;
  const x = f / Math.max(1, ease / 5);
  const p = 1 - (1 + x) * Math.exp(-x);
  return f >= ease * 1.6 ? 1 : p;
};

// interpolate two views: zoom geometric (feels uniform), centre linear
export const lerpView = (a: View, b: View, t: number): View => {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return { s: a.s * Math.pow(b.s / a.s, t), cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t };
};

export type ShortBeatRef = { src: number; f: number }; // episode beat index, Short frame it starts on

// the whole camera: viewAt(frame). cuts = Short frames where the picture jumps (segment joins)
export const planCrop = (p: {
  els: CropEl[];
  beats: ShortBeatRef[];
  extras?: Extra[];
  cuts?: number[];
  opts?: CropOpts;
}) => {
  const o = p.opts ?? CROP;
  const cuts = new Set(p.cuts ?? []);
  type Move = { f: number; to: View; snap: boolean };
  const moves: Move[] = [];
  let last: View | null = null;
  for (const b of p.beats) {
    const t: View | null = targetView(p.els, b.src, p.extras ?? [], o) ?? last;
    if (!t) continue;
    const snap = !last || cuts.has(b.f);
    if (last && !snap) {
      const near = Math.hypot(t.cx - last.cx, t.cy - last.cy) < o.holdPx && Math.abs(t.s / last.s - 1) < o.holdS;
      if (near) continue;
    }
    moves.push({ f: b.f, to: t, snap });
    last = t;
  }
  const fallback: View = { cx: 960, cy: 540, s: o.w / 1920 };
  const viewAt = (frame: number): View => {
    if (!moves.length) return fallback;
    let from = moves[0].to;
    let cur: Move | null = null;
    for (const m of moves) {
      if (m.f > frame) break;
      const at: View = cur ? lerpView(from, cur.to, springProgress(m.f - cur.f, o.ease)) : from;
      from = m.snap ? m.to : at;
      cur = m;
    }
    if (!cur) return moves[0].to;
    return lerpView(from, cur.to, springProgress(frame - cur.f, o.ease));
  };
  return { viewAt, moves };
};

// ---------- time: Short ms → episode ms (segments from short-slice.mjs; past the end = hold)
export type Segment = { startMs: number; endMs: number; srcMs: number };
export const srcMsAt = (segments: Segment[], t: number): number => {
  if (!segments.length) return t;
  let seg = segments[0];
  for (const s of segments) if (t >= s.startMs) seg = s;
  return seg.srcMs + clamp(t - seg.startMs, 0, seg.endMs - seg.startMs);
};

// ---------- captions: split a beat's words into pages of ≤ maxLines lines (word wrap at
// `width`, words `gap` apart). Returns the first word index of each page; pages are balanced
// (a 3-line beat → two pages of ~1.5 lines, not 2 + 1).
export const pageWords = (widths: number[], width: number, gap: number, maxLines: number): number[] => {
  const n = widths.length;
  const linesOf = (from: number, to: number): number => {
    let lines = 1;
    let x = 0;
    for (let i = from; i < to; i++) {
      if (x > 0 && x + gap + widths[i] > width) {
        lines++;
        x = widths[i];
      } else x += (x > 0 ? gap : 0) + widths[i];
    }
    return lines;
  };
  if (n === 0 || linesOf(0, n) <= maxLines) return [0];
  const total = widths.reduce((s, w) => s + w + gap, 0);
  for (let pages = 2; pages <= n; pages++) {
    const starts = [0];
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const target = (total * starts.length) / pages;
      if (i > starts[starts.length - 1] && acc + (widths[i] + gap) / 2 > target && starts.length < pages) starts.push(i);
      acc += widths[i] + gap;
    }
    if (starts.every((s, k) => linesOf(s, k + 1 < starts.length ? starts[k + 1] : n) <= maxLines)) return starts;
  }
  return widths.map((_, i) => i);
};
