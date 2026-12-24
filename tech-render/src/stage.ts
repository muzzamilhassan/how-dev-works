// Stage direction for the diagram layer: a fit-to-content camera and focus dimming.
// Pure functions of (spec-derived element list, beat timings, frame) — no DOM, no state, so
// every frame renders identically in any order (Remotion renders frames out of order and
// in parallel tabs). DiagramExplainer builds the element list (boxes from panel/edge/counter/
// compare geometry, lifetimes from endBeat) and asks the plan for the camera transform and
// each element's dim amount at the current frame.

export type Box = { x0: number; y0: number; x1: number; y1: number };

export type StageEl = {
  key: string; // stable id (panel id, "edge:<id>", ...)
  beat: number; // first beat on screen
  end?: number; // leaves at the start of this beat (undefined = stays)
  box: Box; // diagram-space bounds while on screen
  focus: number[]; // beats on which it appears or acts (status lands, flow runs, rows reveal)
  major: boolean; // counts as an "element on screen" for the dim rule (panels, counters, compares)
};

// screen rectangle the content is fitted into, plus the allowed zoom range
export type SafeArea = Box & { minS: number; maxS: number };

export type Cam = { tx: number; ty: number; s: number }; // screen = s · p + t

export type StagePlan = {
  camAt: (frame: number) => Cam;
  // 0 = full, 1 = fully dimmed; the change at a beat start fades in from fadeStart (default: the
  // beat start) — pass the frame the beat's focus element actually pops, so the rest of the
  // diagram does not dim while the thing being introduced is not on screen yet
  dimAt: (key: string, frame: number, fadeStart?: number) => number;
  focusKeys: (b: number) => string[]; // elements newly in focus on beat b
  focusedAt: (key: string, frame: number) => boolean;
};

export const CAMERA = {
  pad: 44, // diagram px kept around the content box
  ease: 26, // frames per camera move
};
export const DIM = {
  frames: 8, // fade in/out of the dim at a beat start
  maxOnScreen: 2, // never dim with this few major elements on screen
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const easeInOutCubic = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
};

export const union = (bs: Box[]): Box | null =>
  bs.length
    ? {
        x0: Math.min(...bs.map((b) => b.x0)),
        y0: Math.min(...bs.map((b) => b.y0)),
        x1: Math.max(...bs.map((b) => b.x1)),
        y1: Math.max(...bs.map((b) => b.y1)),
      }
    : null;

export const onScreenAt = (els: StageEl[], b: number): StageEl[] =>
  els.filter((e) => e.beat <= b && (e.end === undefined || e.end > b));

// the transform that fits `box` (padded) into `safe`: centred, zoom clamped to the safe
// area's range; content that does not fit even at minS keeps its authored position as far
// as the safe area allows (identity clamped), never re-centred off the canvas
export const fitCam = (box: Box, safe: SafeArea, pad = CAMERA.pad): Cam => {
  const bx0 = box.x0 - pad;
  const by0 = box.y0 - pad;
  const bw = box.x1 - box.x0 + 2 * pad;
  const bh = box.y1 - box.y0 + 2 * pad;
  const sw = safe.x1 - safe.x0;
  const sh = safe.y1 - safe.y0;
  const s = clamp(Math.min(sw / Math.max(1, bw), sh / Math.max(1, bh)), safe.minS, safe.maxS);
  const axis = (b0: number, bLen: number, lo: number, hi: number): number => {
    const len = bLen * s;
    if (len <= hi - lo) return (lo + hi) / 2 - (b0 + bLen / 2) * s; // centre
    // too big: as close to the authored position (t = (1−s)·centre) as the range allows
    const t0 = (1 - s) * (b0 + bLen / 2);
    const tMin = hi - (b0 + bLen) * s; // right/bottom edge at hi
    const tMax = lo - b0 * s; // left/top edge at lo
    return clamp(t0, tMin, tMax);
  };
  return { s, tx: axis(bx0, bw, safe.x0, safe.x1), ty: axis(by0, bh, safe.y0, safe.y1) };
};

const IDENTITY: Cam = { tx: 0, ty: 0, s: 1 };
// interpolate through the view centre so the content glides instead of swinging: the safe
// area's centre point is what we keep track of (screen point ← diagram point)
const lerpCam = (a: Cam, b: Cam, t: number): Cam => {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const s = a.s * Math.pow(b.s / a.s, t); // geometric: zoom feels uniform
  // diagram point under the screen centre for each, lerped, then solved back to t
  const SX = 960;
  const SY = 540;
  const ca = { x: (SX - a.tx) / a.s, y: (SY - a.ty) / a.s };
  const cb = { x: (SX - b.tx) / b.s, y: (SY - b.ty) / b.s };
  const cx = ca.x + (cb.x - ca.x) * t;
  const cy = ca.y + (cb.y - ca.y) * t;
  return { s, tx: SX - cx * s, ty: SY - cy * s };
};

export const planStage = (o: {
  els: StageEl[];
  nBeats: number;
  startF: (b: number) => number;
  sceneStarts: number[]; // beats that open a scene (chapter starts); beat 0 always counts
  safe: (b: number) => SafeArea;
  dimAllFrom?: number; // from this beat on (takeaways) every diagram element dims
}): StagePlan => {
  const { els, nBeats, startF } = o;
  const scenes = new Set([0, ...o.sceneStarts]);
  const sets = Array.from({ length: nBeats }, (_, b) => onScreenAt(els, b));

  // ---- camera: one target per beat, a move only where the on-screen set (or safe area) changes
  type Move = { f: number; to: Cam; snap: boolean };
  const moves: Move[] = [];
  let prevSig = "";
  let prevKeys = new Set<string>();
  let last: Cam = IDENTITY;
  for (let b = 0; b < nBeats; b++) {
    const safe = o.safe(b);
    const set = sets[b];
    const sig = set.map((e) => e.key).join("|") + `@${safe.x0},${safe.y0},${safe.x1},${safe.y1},${safe.minS}`;
    if (sig === prevSig) continue;
    const box = union(set.map((e) => e.box));
    const to = box ? fitCam(box, safe) : last;
    // a scene change with nothing carried over cuts (the transition hides it); otherwise glide
    const carried = set.some((e) => prevKeys.has(e.key));
    moves.push({ f: startF(b), to, snap: moves.length === 0 || (scenes.has(b) && !carried) });
    prevSig = sig;
    prevKeys = new Set(set.map((e) => e.key));
    last = to;
  }
  const camAt = (frame: number): Cam => {
    let from: Cam = moves.length ? moves[0].to : IDENTITY;
    let cur: Move | null = null;
    for (const m of moves) {
      if (m.f > frame) break;
      // where the camera is when this move starts (mid-way through the previous one, maybe)
      const at = cur ? lerpCam(from, cur.to, easeInOutCubic((m.f - cur.f) / CAMERA.ease)) : from;
      from = m.snap ? m.to : at;
      cur = m;
    }
    if (!cur) return from;
    return lerpCam(from, cur.to, easeInOutCubic((frame - cur.f) / CAMERA.ease));
  };

  // ---- dimming: per beat, which on-screen elements are out of focus
  const dimT: Set<string>[] = sets.map((set, b) => {
    const out = new Set<string>();
    if (o.dimAllFrom !== undefined && b >= o.dimAllFrom) return new Set(set.map((e) => e.key));
    if (scenes.has(b)) return out;
    if (set.filter((e) => e.major).length <= DIM.maxOnScreen) return out;
    const isFocus = (e: StageEl) => e.focus.some((f) => f === b || f === b - 1);
    if (!set.some(isFocus)) return out; // narration over a finished diagram: nothing to single out
    for (const e of set) if (!isFocus(e)) out.add(e.key);
    return out;
  });
  const beatAt = (frame: number): number => {
    let b = 0;
    for (let i = 0; i < nBeats; i++) if (frame >= startF(i)) b = i;
    return b;
  };
  const dimAt = (key: string, frame: number, fadeStart?: number): number => {
    if (!nBeats) return 0;
    const b = beatAt(frame);
    const now = dimT[b].has(key) ? 1 : 0;
    const before = b > 0 && dimT[b - 1].has(key) ? 1 : 0;
    if (now === before) return now;
    const t = easeInOutCubic((frame - Math.max(startF(b), fadeStart ?? startF(b))) / DIM.frames);
    return before + (now - before) * t;
  };
  const byKey = new Map(els.map((e) => [e.key, e]));
  const focusedAt = (key: string, frame: number): boolean => {
    const e = byKey.get(key);
    return !!e && e.focus.includes(beatAt(frame));
  };
  const focusKeys = (b: number): string[] =>
    b >= 0 && b < nBeats ? sets[b].filter((e) => e.focus.includes(b)).map((e) => e.key) : [];
  return { camAt, dimAt, focusedAt, focusKeys };
};
