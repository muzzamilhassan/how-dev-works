// Data-structure panels (kind table | array | tree | bars): shapes, size rules, layout and
// step planning. PURE and import-free on purpose: the renderer (DataPanel.tsx) lays the panels
// out with these functions and check-spec (checks/data.mjs) imports this file straight into
// Node (type stripping) to compute the size each panel needs — one geometry, no drift.
// Text widths: JetBrains Mono = 0.6 em exactly; Inter (titles, bar labels) is estimated with a
// generous per-char advance (caps-safe), so a size that passes the checker never clips.

export const DATA_KINDS = ["table", "array", "tree", "bars"] as const;
export type DataKind = (typeof DATA_KINDS)[number];
export const isDataKind = (k: unknown): k is DataKind => (DATA_KINDS as readonly unknown[]).includes(k);

export type Tone = "ok" | "err" | "warn" | "info";
export type Cell = string | number;
type StepBase = { beat: number; atWord?: number; tone?: Tone; note?: string };
export type TableStep = StepBase & {
  highlight?: { rows?: number[]; cols?: number[]; cells?: [number, number][] };
  scan?: boolean; // a cursor sweeps the rows top to bottom over the step
};
export type ArrayPointer = { at: number; label: string };
export type ArrayStep = StepBase & { pointers?: ArrayPointer[]; highlight?: number[]; swap?: [number, number] };
export type TreeNode = { id: string; keys: Cell[]; children?: string[] };
export type TreeStep = StepBase & { path: string[]; found?: Cell };
export type Bar = { label: string; value: number; color?: string };
export type BarsStep = StepBase & { highlight?: number[] };

type Base = { id: string; title: string; x: number; y: number; w: number; h: number; beat: number; atWord?: number; color?: string };
export type TableSpec = Base & { kind: "table"; columns: Cell[]; rows: Cell[][]; steps?: TableStep[] };
export type ArraySpec = Base & { kind: "array"; cells: Cell[]; steps?: ArrayStep[] };
export type TreeSpec = Base & { kind: "tree"; nodes: TreeNode[]; root: string; steps?: TreeStep[] };
export type BarsSpec = Base & { kind: "bars"; bars: Bar[]; unit?: string; log?: boolean; steps?: BarsStep[] };
export type DataSpec = TableSpec | ArraySpec | TreeSpec | BarsSpec;

// limits (check-spec enforces them; the prompt quotes them)
export const DATA_LIMITS = {
  table: { cols: 5, rows: 8, chars: 14 },
  array: { cells: 16, chars: 6, pointers: 3, label: 5 },
  tree: { nodes: 15, keys: 4, chars: 6, depth: 4 },
  bars: { bars: 8, label: 16, unit: 6 },
  steps: 12,
  note: 22,
  maxW: 1760,
};

// ---------- GEOMETRY CONTRACT (px at 1920x1080)
export const DL = {
  border: 1.5,
  head: 46, // title bar
  titleFont: 20,
  titleAdv: 0.7, // Inter Bold, caps-safe estimate (em)
  dot: 10, // accent dot before the title
  dotGap: 10,
  padX: 22,
  padY: 16,
  noteFont: 20, // step note pill, right side of the title bar (mono)
  notePadX: 12,
  noteH: 30,
  noteGap: 18,
  mono: 22, // data text
  table: { headFont: 20, headH: 42, rowH: 42, cellPadX: 16 },
  array: { minCell: 64, cellPadX: 26, cellH: 64, gap: 10, idxFont: 20, idxH: 34, chipFont: 20, chipH: 32, chipPadX: 10, levelGap: 4, arrowH: 26 },
  tree: { keyMin: 50, keyPadX: 24, nodeH: 52, sibGap: 28, levelGap: 66 },
  bars: { labelFont: 22, labelAdv: 0.66, rowH: 54, barH: 32, labelGap: 18, valueGap: 14, trackMin: 320, valueFont: 22, tagFont: 18 },
};
export const MONO_EM = 0.6;

const mono = (s: unknown, font: number) => Array.from(String(s)).length * font * MONO_EM;
const sans = (s: unknown, font: number, adv = DL.titleAdv) => Array.from(String(s)).length * font * adv;
const ceil = Math.ceil;

// thousands separators, up to 2 decimals, unit appended ("1,200 ms", "45%")
export const fmtValue = (v: number, unit?: string): string => {
  const neg = v < 0;
  const r = Math.round(Math.abs(v) * 100) / 100;
  const [i, d] = String(r).split(".");
  const s = (neg ? "-" : "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (d ? "." + d : "");
  if (!unit) return s;
  return /^[%x×]/.test(unit) ? s + unit : s + " " + unit;
};

// ---------- title bar: dot + title on the left, the widest step note on the right
const steps = (p: DataSpec): StepBase[] => (Array.isArray(p.steps) ? (p.steps as StepBase[]) : []);
export const noteWidth = (note: string): number => ceil(mono(note, DL.noteFont) + 2 * DL.notePadX);
export const titleBarNeed = (p: DataSpec, extra = 0): number => {
  const notes = steps(p).map((s) => (s && typeof s.note === "string" && s.note ? noteWidth(s.note) + DL.noteGap : 0));
  return ceil(2 * DL.border + 2 * DL.padX + DL.dot + DL.dotGap + sans(p.title, DL.titleFont) + extra + Math.max(0, ...notes));
};

// ---------- table
// width = the content width to fill (a panel wider than needed spreads the extra over the columns)
export const tableLayout = (p: Pick<TableSpec, "columns" | "rows">, width?: number) => {
  const T = DL.table;
  const cols = p.columns ?? [];
  const rows = p.rows ?? [];
  const colW = cols.map((c, j) =>
    ceil(Math.max(mono(c, T.headFont), ...rows.map((r) => mono(r?.[j] ?? "", DL.mono))) + 2 * T.cellPadX)
  );
  const natural = colW.reduce((a, b) => a + b, 0);
  if (width !== undefined && width > natural && cols.length) {
    const extra = Math.floor((width - natural) / cols.length);
    for (let j = 0; j < colW.length; j++) colW[j] += extra;
  }
  const colX: number[] = [];
  colW.reduce((x, w, j) => ((colX[j] = x), x + w), 0);
  return { colW, colX, cw: colW.reduce((a, b) => a + b, 0), ch: T.headH + rows.length * T.rowH };
};

// ---------- array
// pointer levels: per step, the k-th pointer on the same cell sits k chip rows higher
export const arrayPointerPlan = (s: Pick<ArraySpec, "steps">): { label: string; at: number; level: number }[][] =>
  (s.steps ?? []).map((st) => {
    const seen = new Map<number, number>();
    return (st.pointers ?? []).map((ptr) => {
      const level = seen.get(ptr.at) ?? 0;
      seen.set(ptr.at, level + 1);
      return { label: String(ptr.label), at: ptr.at, level };
    });
  });
export const arrayLayout = (p: Pick<ArraySpec, "cells" | "steps">) => {
  const A = DL.array;
  const cells = p.cells ?? [];
  const cellW = ceil(Math.max(A.minCell, ...cells.map((c) => mono(c, DL.mono) + A.cellPadX)));
  const plan = arrayPointerPlan(p);
  const levels = Math.max(0, ...plan.map((ps) => Math.max(0, ...ps.map((q) => q.level + 1))));
  const chipW = Math.max(0, ...plan.flat().map((q) => ceil(mono(q.label, A.chipFont) + 2 * A.chipPadX)));
  // a chip wider than its cell may hang past the first/last cell: widen the side margin
  const side = Math.max(0, ceil((chipW - cellW) / 2));
  const n = cells.length;
  const ptrH = levels ? levels * A.chipH + (levels - 1) * A.levelGap + A.arrowH : 0;
  const cellX = (i: number) => side + i * (cellW + A.gap); // left edge, relative to content
  return {
    cellW,
    side,
    levels,
    ptrH,
    cellX,
    cellY: ptrH,
    center: (i: number) => cellX(i) + cellW / 2,
    // chip top for a pointer level (level 0 sits right above the arrow)
    chipY: (level: number) => ptrH - A.arrowH - (level + 1) * A.chipH - level * A.levelGap,
    cw: 2 * side + n * cellW + Math.max(0, n - 1) * A.gap,
    ch: ptrH + A.cellH + A.idxH,
  };
};
// order of the original cells after the swaps of steps[0..k] (k = -1 → no swaps)
export const arrayOrderAt = (p: Pick<ArraySpec, "cells" | "steps">, k: number): number[] => {
  const order = (p.cells ?? []).map((_, i) => i);
  (p.steps ?? []).slice(0, k + 1).forEach((st) => {
    const sw = st.swap;
    if (!sw) return;
    const [i, j] = sw;
    if (order[i] === undefined || order[j] === undefined) return;
    [order[i], order[j]] = [order[j], order[i]];
  });
  return order;
};

// ---------- tree (tidy layout: every subtree owns its own x interval, parents centred over
// their children, so no two nodes ever overlap)
export const treeKeyW = (k: Cell): number => ceil(Math.max(DL.tree.keyMin, mono(k, DL.mono) + DL.tree.keyPadX));
export const treeNodeW = (n: TreeNode): number => (n.keys ?? []).reduce<number>((a, k) => a + treeKeyW(k), 0) + 2 * DL.border;
export type TreeBox = { id: string; x: number; y: number; w: number; h: number; depth: number; keyX: number[] };
export type TreeEdge = { from: string; to: string; x1: number; y1: number; x2: number; y2: number };
export const treeLayout = (p: Pick<TreeSpec, "nodes" | "root">) => {
  const T = DL.tree;
  const byId = new Map((p.nodes ?? []).map((n) => [n.id, n] as const));
  const kids = (n: TreeNode) => (n.children ?? []).filter((c) => byId.has(c));
  const widths = new Map<string, number>();
  const visiting = new Set<string>();
  const subW = (id: string): number => {
    const n = byId.get(id);
    if (!n || visiting.has(id)) return 0;
    if (widths.has(id)) return widths.get(id)!;
    visiting.add(id);
    const cs = kids(n).map(subW);
    const childrenW = cs.reduce((a, b) => a + b, 0) + Math.max(0, cs.length - 1) * T.sibGap;
    visiting.delete(id);
    const w = Math.max(treeNodeW(n), childrenW);
    widths.set(id, w);
    return w;
  };
  const boxes = new Map<string, TreeBox>();
  const placed = new Set<string>();
  let depth = 0;
  const place = (id: string, left: number, d: number) => {
    const n = byId.get(id);
    if (!n || placed.has(id)) return;
    placed.add(id);
    depth = Math.max(depth, d + 1);
    const sw = subW(id);
    const cs = kids(n).filter((c) => !placed.has(c));
    const childrenW = cs.reduce((a, c) => a + subW(c), 0) + Math.max(0, cs.length - 1) * T.sibGap;
    let x = left + (sw - childrenW) / 2;
    const centres: number[] = [];
    for (const c of cs) {
      place(c, x, d + 1);
      const b = boxes.get(c);
      if (b) centres.push(b.x + b.w / 2);
      x += subW(c) + T.sibGap;
    }
    const nw = treeNodeW(n);
    let cx = centres.length ? (centres[0] + centres[centres.length - 1]) / 2 : left + sw / 2;
    cx = Math.max(left + nw / 2, Math.min(left + sw - nw / 2, cx));
    const keyX: number[] = [];
    (n.keys ?? []).reduce<number>((kx, k) => (keyX.push(kx), kx + treeKeyW(k)), DL.border);
    keyX.push(nw - DL.border);
    boxes.set(id, { id, x: cx - nw / 2, y: d * (T.nodeH + T.levelGap), w: nw, h: T.nodeH, depth: d, keyX });
  };
  place(p.root, 0, 0);
  // edges: a B-tree page with k keys and k+1 children points from the gaps between its keys;
  // anything else spreads its child links evenly along the bottom edge
  const edges: TreeEdge[] = [];
  for (const b of boxes.values()) {
    const n = byId.get(b.id)!;
    const cs = kids(n).filter((c) => boxes.has(c));
    cs.forEach((c, i) => {
      const cb = boxes.get(c)!;
      const k = (n.keys ?? []).length;
      const inset = 10;
      const px =
        cs.length === k + 1
          ? Math.max(inset, Math.min(b.w - inset, b.keyX[i]))
          : (b.w * (i + 1)) / (cs.length + 1);
      edges.push({ from: b.id, to: c, x1: b.x + px, y1: b.y + b.h, x2: cb.x + cb.w / 2, y2: cb.y });
    });
  }
  return {
    boxes,
    edges,
    depth,
    cw: Math.ceil(subW(p.root)),
    ch: depth ? depth * T.nodeH + (depth - 1) * T.levelGap : 0,
  };
};
// structural problems ([] = a well-formed tree rooted at `root`)
export const treeProblems = (p: Pick<TreeSpec, "nodes" | "root">): string[] => {
  const out: string[] = [];
  const nodes = Array.isArray(p.nodes) ? p.nodes : [];
  const byId = new Map<string, TreeNode>();
  for (const n of nodes) {
    if (!n || typeof n.id !== "string" || !n.id) continue;
    if (byId.has(n.id)) out.push(`node id "${n.id}" is used twice`);
    byId.set(n.id, n);
  }
  if (!byId.has(p.root)) {
    out.push(`root "${p.root}" is not one of the nodes`);
    return out;
  }
  const parent = new Map<string, string>();
  for (const n of byId.values())
    for (const c of Array.isArray(n.children) ? n.children : []) {
      if (!byId.has(c)) out.push(`node "${n.id}" has child "${c}" that is not a node`);
      else if (c === p.root) out.push(`node "${n.id}" points back at the root "${c}"`);
      else if (parent.has(c)) out.push(`node "${c}" has two parents ("${parent.get(c)}" and "${n.id}")`);
      else parent.set(c, n.id);
    }
  const seen = new Set<string>();
  let maxDepth = 0;
  const walk = (id: string, d: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    maxDepth = Math.max(maxDepth, d);
    for (const c of byId.get(id)?.children ?? []) if (byId.has(c) && parent.get(c) === id) walk(c, d + 1);
  };
  walk(p.root, 1);
  for (const id of byId.keys()) if (!seen.has(id)) out.push(`node "${id}" is not reachable from the root`);
  if (maxDepth > DATA_LIMITS.tree.depth) out.push(`tree is ${maxDepth} levels deep — max ${DATA_LIMITS.tree.depth}`);
  return out;
};

// ---------- bars (horizontal: label | bar track | value)
export const barFrac = (v: number, max: number, log?: boolean): number => {
  if (!(max > 0) || !(v > 0)) return 0;
  const f = log ? Math.log10(1 + v) / Math.log10(1 + max) : v / max;
  return Math.max(0, Math.min(1, f));
};
export const barsLayout = (p: Pick<BarsSpec, "bars" | "unit" | "log">, w?: number) => {
  const B = DL.bars;
  const bars = p.bars ?? [];
  const labelW = ceil(Math.max(0, ...bars.map((b) => sans(b.label, B.labelFont, B.labelAdv))));
  const valueW = ceil(Math.max(0, ...bars.map((b) => mono(fmtValue(b.value, p.unit), B.valueFont))));
  const fixed = labelW + B.labelGap + B.valueGap + valueW;
  const minCw = fixed + B.trackMin;
  const inner = w === undefined ? minCw : Math.max(minCw, w - 2 * DL.border - 2 * DL.padX);
  const max = Math.max(0, ...bars.map((b) => (Number.isFinite(b.value) ? b.value : 0)));
  return {
    labelW,
    valueW,
    trackX: labelW + B.labelGap,
    trackW: inner - fixed,
    max,
    cw: inner,
    minCw,
    ch: bars.length * B.rowH,
  };
};
const LOG_TAG = "LOG SCALE";
export const logTagWidth = (): number => ceil(mono(LOG_TAG, DL.bars.tagFont) + 2 * 10 + 12);
export const LOG_TAG_TEXT = LOG_TAG;

// ---------- the size a data panel needs (its w/h must be at least this)
export const contentSize = (p: DataSpec): { cw: number; ch: number } => {
  switch (p.kind) {
    case "table": {
      const l = tableLayout(p);
      return { cw: l.cw, ch: l.ch };
    }
    case "array": {
      const l = arrayLayout(p);
      return { cw: l.cw, ch: l.ch };
    }
    case "tree": {
      const l = treeLayout(p);
      return { cw: l.cw, ch: l.ch };
    }
    case "bars": {
      const l = barsLayout(p);
      return { cw: l.minCw, ch: l.ch };
    }
  }
};
export const dataPanelSize = (p: DataSpec): { w: number; h: number } => {
  const { cw, ch } = contentSize(p);
  const tag = p.kind === "bars" && p.log ? logTagWidth() : 0;
  return {
    w: ceil(Math.max(2 * DL.border + 2 * DL.padX + cw, titleBarNeed(p, tag))),
    h: ceil(2 * DL.border + DL.head + 2 * DL.padY + ch),
  };
};

// ---------- step planning
// index of the step on screen at `frame` (-1 = none yet); stepFrames ascending
export const stepIndexAt = (stepFrames: number[], frame: number): number => {
  let k = -1;
  for (let i = 0; i < stepFrames.length; i++) if (frame >= stepFrames[i]) k = i;
  return k;
};
// the row a scan cursor is on (fractional) between `from` and `to` frames, -1 before it starts;
// it reaches the last row a little before `to` and stays there
export const scanPos = (frame: number, from: number, to: number, nRows: number): number => {
  if (frame < from || nRows <= 0) return -1;
  const span = Math.max(1, (to - from) * 0.85);
  return Math.min(nRows - 1, ((frame - from) / span) * nRows);
};
// beats a data panel acts on (its steps) — the camera keeps it in focus on these
export const dataFocusBeats = (p: { kind?: string; steps?: unknown }): number[] =>
  isDataKind(p.kind) && Array.isArray(p.steps)
    ? (p.steps as { beat?: unknown }[]).map((s) => s?.beat).filter((b): b is number => Number.isInteger(b))
    : [];
