// Panel icons as data + Lottie animations built from that data.
// One geometry source feeds both the static SVG (PanelIcon: thumbnails, anything not animated)
// and the Lottie draw-on played by @remotion/lottie, so the two can never drift apart.
// Our own shapes, so there is no per-asset licence to check. A designer-made Lottie (LottieFiles,
// After Effects + Bodymovin) can replace one later: it only has to be a Lottie JSON object at 30 fps.
// Pure TypeScript (erasable types only): node --test imports it directly (test/lottie-icons.test.mjs).

// 24-unit grid, stroked — same set as check-spec.mjs ICONS
export type IconName =
  | "server" | "database" | "user" | "phone" | "cache" | "queue" | "lock"
  | "cloud" | "globe" | "cpu" | "file" | "key" | "bell" | "card";

export type IconPrim =
  | { rect: { x: number; y: number; width: number; height: number; rx?: number } }
  | { ellipse: { cx: number; cy: number; rx: number; ry: number } }
  | { circle: { cx: number; cy: number; r: number } }
  | { path: string };

export const ICON_GEOMETRY: Record<IconName, IconPrim[]> = {
  server: [
    { rect: { x: 3, y: 3, width: 18, height: 7.5, rx: 2 } },
    { rect: { x: 3, y: 13.5, width: 18, height: 7.5, rx: 2 } },
    { path: "M7 6.75 H7.01 M7 17.25 H7.01 M11 6.75 H17 M11 17.25 H17" },
  ],
  database: [
    { ellipse: { cx: 12, cy: 5.5, rx: 7.5, ry: 3 } },
    { path: "M4.5 5.5 V18.5 A7.5 3 0 0 0 19.5 18.5 V5.5 M4.5 12 A7.5 3 0 0 0 19.5 12" },
  ],
  user: [
    { circle: { cx: 12, cy: 8, r: 4 } },
    { path: "M4 21 C4 16.5 7.5 14 12 14 C16.5 14 20 16.5 20 21" },
  ],
  phone: [
    { rect: { x: 6, y: 2, width: 12, height: 20, rx: 2.5 } },
    { path: "M10.5 18.5 H13.5" },
  ],
  cache: [{ path: "M13 2 L5 13.5 H11 L10 22 L19 10 H13 Z" }],
  queue: [
    { rect: { x: 1.5, y: 8, width: 4.5, height: 8, rx: 1 } },
    { rect: { x: 7.5, y: 8, width: 4.5, height: 8, rx: 1 } },
    { rect: { x: 13.5, y: 8, width: 4.5, height: 8, rx: 1 } },
    { path: "M19.5 12 H23 M21 9.5 L23 12 L21 14.5" },
  ],
  lock: [
    { rect: { x: 5, y: 11, width: 14, height: 10, rx: 2 } },
    { path: "M8 11 V7.5 A4 4 0 0 1 16 7.5 V11 M12 15 V17" },
  ],
  cloud: [{ path: "M7 18.5 A4 4 0 0 1 6.5 10.5 A5.5 5.5 0 0 1 17.2 10 A4.3 4.3 0 0 1 17 18.5 Z" }],
  globe: [
    { circle: { cx: 12, cy: 12, r: 9 } },
    { ellipse: { cx: 12, cy: 12, rx: 4, ry: 9 } },
    { path: "M3 12 H21" },
  ],
  cpu: [
    { rect: { x: 6, y: 6, width: 12, height: 12, rx: 1.5 } },
    { rect: { x: 9.5, y: 9.5, width: 5, height: 5 } },
    { path: "M9.5 2 V6 M14.5 2 V6 M9.5 18 V22 M14.5 18 V22 M2 9.5 H6 M2 14.5 H6 M18 9.5 H22 M18 14.5 H22" },
  ],
  file: [{ path: "M6 2 H14 L19 7 V22 H6 Z M14 2 V7 H19 M9 13 H16 M9 17 H16" }],
  key: [
    { circle: { cx: 7.5, cy: 16, r: 4.5 } },
    { path: "M10.7 12.8 L20.5 3 M16.5 7 L19.5 10 M14 9.5 L16.5 12" },
  ],
  bell: [{ path: "M6 17 V11 A6 6 0 0 1 18 11 V17 L20 19 H4 Z M10 21.5 A2.2 2.2 0 0 0 14 21.5" }],
  card: [
    { rect: { x: 2, y: 5, width: 20, height: 14, rx: 2 } },
    { path: "M2 10 H22 M6 15 H10" },
  ],
};

export const ICON_STROKE = 1.7; // in the 24-unit grid, as the static SVG
export const LOTTIE_FPS = 30; // the compositions' fps: @remotion/lottie maps frame n → Lottie frame n
export const ICON_DRAW_FRAMES = 30; // draw-on length (1 s)
export const RING_FRAMES = 36; // status landing ring (1.2 s)
export const RING_PAD = 40; // the ring's Lottie canvas reaches this far around the pill

// ---------- SVG path → Lottie bezier shapes (M L H V C A Z, absolute only: all our icons)
type Pt = [number, number];
type Vtx = { v: Pt; i: Pt; o: Pt }; // absolute in/out control points
export type SubPath = { closed: boolean; vtx: Vtx[] };

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const near = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

// SVG arc (endpoint form) → cubic segments [c1, c2, end], SVG spec F.6.5 + ≤90° bezier pieces
export function arcToCubics(p0: Pt, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean, p1: Pt): [Pt, Pt, Pt][] {
  if (near(p0, p1)) return [];
  if (!rx || !ry) return [[p0, p1, p1]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (rotDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1) / ry, cyp = (-coef * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (p0[0] + p1[0]) / 2;
  const cy = sin * cxp + cos * cyp + (p0[1] + p1[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const d = dt / n, k = (4 / 3) * Math.tan(d / 4);
  const P = (t: number): Pt => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const D = (t: number): Pt => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out: [Pt, Pt, Pt][] = [];
  for (let s = 0; s < n; s++) {
    const a = t1 + s * d, b = a + d;
    const pa = P(a), pb = s === n - 1 ? p1 : P(b), da = D(a), db = D(b);
    out.push([[pa[0] + k * da[0], pa[1] + k * da[1]], [pb[0] - k * db[0], pb[1] - k * db[1]], pb]);
  }
  return out;
}

export function parsePath(d: string): SubPath[] {
  const tok = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  const subs: SubPath[] = [];
  let sub: SubPath | null = null;
  let cur: Pt = [0, 0];
  let i = 0;
  const num = () => {
    const t = tok[i++];
    if (t === undefined || /[A-Za-z]/.test(t)) throw new Error(`path "${d}": number expected`);
    return Number(t);
  };
  const hasNum = () => i < tok.length && !/[A-Za-z]/.test(tok[i]);
  const add = (p: Pt) => { sub!.vtx.push({ v: p, i: p, o: p }); cur = p; };
  const last = () => sub!.vtx[sub!.vtx.length - 1];
  while (i < tok.length) {
    const cmd = tok[i++];
    if (cmd !== cmd.toUpperCase()) throw new Error(`path "${d}": relative command "${cmd}" not supported`);
    if (cmd !== "M" && !sub) throw new Error(`path "${d}": must start with M`);
    switch (cmd) {
      case "M":
        sub = { closed: false, vtx: [] };
        subs.push(sub);
        add([num(), num()]);
        while (hasNum()) add([num(), num()]); // implicit L
        break;
      case "L": do add([num(), num()]); while (hasNum()); break;
      case "H": do add([num(), cur[1]]); while (hasNum()); break;
      case "V": do add([cur[0], num()]); while (hasNum()); break;
      case "C":
        do {
          const c1: Pt = [num(), num()], c2: Pt = [num(), num()], p: Pt = [num(), num()];
          last().o = c1;
          sub!.vtx.push({ v: p, i: c2, o: p }); cur = p;
        } while (hasNum());
        break;
      case "A":
        do {
          const rx = num(), ry = num(), rot = num(), large = num() !== 0, sweep = num() !== 0, p: Pt = [num(), num()];
          for (const [c1, c2, e] of arcToCubics(cur, rx, ry, rot, large, sweep, p)) {
            last().o = c1;
            sub!.vtx.push({ v: e, i: c2, o: e }); cur = e;
          }
        } while (hasNum());
        break;
      case "Z": {
        sub!.closed = true;
        const vs = sub!.vtx;
        if (vs.length > 1 && near(vs[0].v, vs[vs.length - 1].v)) vs[0].i = vs.pop()!.i;
        cur = vs[0].v;
        break;
      }
      default: throw new Error(`path "${d}": command "${cmd}" not supported`);
    }
  }
  return subs;
}

// ---------- Lottie JSON (bodymovin 5.x) — the subset lottie-web's svg renderer needs
const still = (k: unknown) => ({ a: 0, k });
const hex = (c: string): [number, number, number, number] => {
  const m = c.replace("#", "");
  return [0, 2, 4].map((o) => r3(parseInt(m.slice(o, o + 2), 16) / 255)).concat(1) as [number, number, number, number];
};
// keyframes: [frame, value][] with an ease-out between them (every dimension the same curve)
const anim = (keys: [number, number[]][]) => ({
  a: 1,
  k: keys.map(([t, s], n) => n === keys.length - 1 ? { t, s } : {
    t, s,
    o: { x: s.map(() => 0.33), y: s.map(() => 0) },
    i: { x: s.map(() => 0.2), y: s.map(() => 1) },
  }),
});
const transform = () => ({ ty: "tr", p: still([0, 0]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100), sk: still(0), sa: still(0) });
const stroke = (color: string, w: unknown) => ({ ty: "st", c: still(hex(color)), o: still(100), w, lc: 2, lj: 2, ml: 4 });

export function primToShapes(p: IconPrim): object[] {
  if ("rect" in p) {
    const { x, y, width, height, rx = 0 } = p.rect;
    return [{ ty: "rc", d: 1, p: still([r3(x + width / 2), r3(y + height / 2)]), s: still([width, height]), r: still(rx) }];
  }
  if ("ellipse" in p) return [{ ty: "el", d: 1, p: still([p.ellipse.cx, p.ellipse.cy]), s: still([2 * p.ellipse.rx, 2 * p.ellipse.ry]) }];
  if ("circle" in p) return [{ ty: "el", d: 1, p: still([p.circle.cx, p.circle.cy]), s: still([2 * p.circle.r, 2 * p.circle.r]) }];
  return parsePath(p.path).map((sp) => ({
    ty: "sh",
    ks: still({
      c: sp.closed,
      v: sp.vtx.map((x) => [r3(x.v[0]), r3(x.v[1])]),
      i: sp.vtx.map((x) => [r3(x.i[0] - x.v[0]), r3(x.i[1] - x.v[1])]),
      o: sp.vtx.map((x) => [r3(x.o[0] - x.v[0]), r3(x.o[1] - x.v[1])]),
    }),
  }));
}

const layer = (nm: string, op: number, shapes: object[], ks: object) => ({ ddd: 0, ind: 1, ty: 4, nm, sr: 1, ks, ao: 0, shapes, ip: 0, op, st: 0, bm: 0 });
const comp = (nm: string, w: number, h: number, op: number, layers: object[]) => ({ v: "5.7.0", fr: LOTTIE_FPS, ip: 0, op, w, h, nm, ddd: 0, assets: [], layers });

// card icon: every stroke draws itself in at once (trim end 0 → 100 %) while the glyph settles
// from 55 %, overshoots to 112 % and lands at full size; holds the finished icon after ICON_DRAW_FRAMES (loop off)
export function iconLottie(name: IconName, color: string): object {
  const prims = ICON_GEOMETRY[name] ?? ICON_GEOMETRY.database;
  const op = ICON_DRAW_FRAMES + 1;
  const group = {
    ty: "gr", nm: name,
    it: [
      ...prims.flatMap(primToShapes),
      { ty: "tm", s: still(0), e: anim([[0, [0]], [ICON_DRAW_FRAMES, [100]]]), o: still(0), m: 1 },
      stroke(color, still(ICON_STROKE)),
      transform(),
    ],
  };
  return comp(`icon-${name}`, 24, 24, op, [layer(name, op, [group], {
    o: still(100), r: still(0), p: still([12, 12, 0]), a: still([12, 12, 0]),
    s: anim([[0, [55, 55, 100]], [Math.round(ICON_DRAW_FRAMES * 0.7), [112, 112, 100]], [ICON_DRAW_FRAMES, [100, 100, 100]]]),
  })]);
}

// status landing: a pill-shaped ring in the tone colour grows ~24 px out from the pill and fades.
// Canvas = pill + RING_PAD on every side, so the caller places it at (-RING_PAD, -RING_PAD).
export function ringLottie(w: number, h: number, color: string): object {
  const W = w + 2 * RING_PAD, H = h + 2 * RING_PAD;
  const grow = (n: number) => r3((100 * (n + 48)) / n);
  const group = {
    ty: "gr", nm: "ring",
    it: [
      { ty: "rc", d: 1, p: still([W / 2, H / 2]), s: still([w, h]), r: still(h / 2) },
      stroke(color, anim([[0, [4]], [RING_FRAMES, [1.5]]])),
      transform(),
    ],
  };
  return comp("status-ring", W, H, RING_FRAMES + 1, [layer("ring", RING_FRAMES + 1, [group], {
    o: anim([[0, [85]], [RING_FRAMES, [0]]]), r: still(0), p: still([W / 2, H / 2, 0]), a: still([W / 2, H / 2, 0]),
    s: anim([[0, [100, 100, 100]], [RING_FRAMES, [grow(w), grow(h), 100]]]),
  })]);
}

// Built once per icon/colour and per pill size as JSON text. lottie-web completes the data
// object in place when it loads it, so every <Lottie> gets its own fresh parse (useMemo there).
const cache = new Map<string, string>();
const fresh = (k: string, build: () => object) => {
  if (!cache.has(k)) cache.set(k, JSON.stringify(build()));
  return JSON.parse(cache.get(k)!) as Record<string, unknown>;
};
export const freshIconLottie = (name: IconName, color: string) => fresh(`i:${name}:${color}`, () => iconLottie(name, color));
export const freshRingLottie = (w: number, h: number, color: string) => fresh(`r:${w}x${h}:${color}`, () => ringLottie(w, h, color));
