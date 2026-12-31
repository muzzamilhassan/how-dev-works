// Shot engine: objects that morph between keyframed states (the "one continuous shot" style).
//
// A shots spec lists each object ONCE (objects[]) and then keyframes (keys[]): "at beat b (word w),
// object X is at slot S / scans / focuses row 3 / shows value 1,086". The engine resolves, for any
// frame, every object's previous and current state and how far it is through the move between
// them; position, size and numbers are tweened, so an object glides from slot to slot and values
// roll instead of cutting. Pure functions only (no React): unit-tested in test/shots-engine.test.mjs.

export type Box = { x: number; y: number; w: number; h: number };
export const SLOTS: Record<string, Box> = {
  // the band y 66-180 belongs to "corner" (the running counter), so nothing big covers it
  full: { x: 150, y: 190, w: 1620, h: 740 },
  top: { x: 150, y: 185, w: 1620, h: 395 },
  bottom: { x: 150, y: 640, w: 1620, h: 300 },
  left: { x: 110, y: 190, w: 820, h: 740 },
  right: { x: 990, y: 190, w: 820, h: 740 },
  center: { x: 460, y: 220, w: 1000, h: 640 },
  "top-left": { x: 110, y: 185, w: 820, h: 380 },
  "top-right": { x: 990, y: 185, w: 820, h: 380 },
  "bottom-left": { x: 110, y: 590, w: 820, h: 350 },
  "bottom-right": { x: 990, y: 590, w: 820, h: 350 },
  corner: { x: 1260, y: 70, w: 620, h: 104 },
};
export const SLOT_NAMES = [...Object.keys(SLOTS), "off"];

export type ShotKey = {
  beat: number;
  atWord?: number;
  id: string;
  at?: string; // a slot name, or "off" to leave
  scan?: boolean; // table: a highlight runs down the rows over this beat
  focus?: number | null; // table: this row (0-based) stays lit, the others dim
  lift?: number | null; // table: this row lifts out of the table…
  split?: boolean; // …and splits into labelled cells
  stream?: boolean; // table: rows pour in (ids climb, scrollbar shrinks) over this beat
  value?: number; // counter / metric: rolls to this value
  state?: "ok" | "bad" | "busy" | "loading" | null; // badge / mood of the object
  label?: string; // metric / note: replace the label text
};
export type ShotObject = { id: string; type: string; [k: string]: unknown };

export type Resolved = {
  obj: ShotObject;
  visible: boolean;
  box: Box; // tweened screen box the object is fitted into
  opacity: number;
  cur: ShotKey & Record<string, unknown>; // merged state up to the current key
  prev: ShotKey & Record<string, unknown>; // merged state before it
  p: number; // 0..1 through the move into `cur`
  since: number; // frames since the current key
  span: number; // frames the current key's beat lasts (for scans / streams / rolls)
};

export const MOVE_FRAMES = 22;
export const TRANSIENT = ["scan", "stream"] as const;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerpBox = (a: Box, b: Box, t: number): Box => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) });
// a counter that climbs over orders of magnitude rolls on a log scale (1,000 → 100,000,000 reads well)
export const rollValue = (a: number, b: number, t: number) =>
  a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) > 100 ? Math.pow(10, lerp(Math.log10(a), Math.log10(b), t)) : lerp(a, b, t);

// keyFrame(k) = the frame the key fires on (beat start, or the narrator saying word atWord)
export function resolve(
  objects: ShotObject[],
  keys: ShotKey[],
  frame: number,
  keyFrame: (k: ShotKey) => number,
  beatFrames: (beat: number) => number
): Resolved[] {
  return objects.map((obj) => {
    const ks = keys.filter((k) => k.id === obj.id).sort((a, b) => keyFrame(a) - keyFrame(b));
    const fired = ks.filter((k) => keyFrame(k) <= frame);
    const empty = { beat: -1, id: obj.id } as ShotKey & Record<string, unknown>;
    if (!fired.length) return { obj, visible: false, box: SLOTS.center, opacity: 0, cur: empty, prev: empty, p: 0, since: 0, span: 1 };
    const merge = (list: ShotKey[]) => {
      const m: Record<string, unknown> = { id: obj.id };
      for (const k of list) for (const [kk, v] of Object.entries(k)) if (v !== undefined) m[kk] = v;
      return m as ShotKey & Record<string, unknown>;
    };
    const cur = merge(fired);
    const prev = merge(fired.slice(0, -1));
    const last = fired[fired.length - 1];
    // a lifted / split row goes back as soon as the table does something else (moves, scans,
    // focuses, streams) without lifting again — it never lingers into later scenes
    const resets = (k: ShotKey) => k.lift === undefined && k.split === undefined && (k.at !== undefined || k.scan || k.stream || k.focus !== undefined);
    const clearAfter = (list: ShotKey[], m: Record<string, unknown>) => {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].lift !== undefined || list[i].split !== undefined) break;
        if (resets(list[i])) { m.lift = null; m.split = false; break; }
      }
    };
    clearAfter(fired, cur);
    clearAfter(fired.slice(0, -1), prev);
    // one-off actions play only on the key that asks for them, never carried to later keys
    for (const t of TRANSIENT) {
      cur[t] = last[t] === true;
      prev[t] = fired.length > 1 && fired[fired.length - 2][t] === true;
    }
    const since = frame - keyFrame(last);
    const p = easeInOut(Math.max(0, Math.min(1, since / MOVE_FRAMES)));
    const curBox = SLOTS[String(cur.at)] ?? SLOTS.center;
    const entering = prev.at === undefined;
    const leaving = cur.at === "off";
    const prevBox = SLOTS[String(prev.at)] ?? curBox;
    let box = lerpBox(prevBox, leaving ? prevBox : curBox, p);
    let opacity = 1;
    if (entering) opacity = p;
    if (leaving) opacity = 1 - p;
    if (entering) box = curBox;
    return { obj, visible: opacity > 0.001, box, opacity, cur, prev, p, since, span: Math.max(1, beatFrames(last.beat)) };
  });
}

// fit content of natural size (nw × nh) into box, centred, never upscaled past maxScale
export function fit(box: Box, nw: number, nh: number, maxScale = 1.25) {
  const s = Math.min(box.w / nw, box.h / nh, maxScale);
  return { s, x: box.x + (box.w - nw * s) / 2, y: box.y + (box.h - nh * s) / 2 };
}
