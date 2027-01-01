// Flow stage geometry, shared by the renderer (FlowExplainer.tsx), the checker (check-flow.mjs)
// and the writer's auto-fix (write-flow.mjs): item positions are percent of the stage (x, y =
// the item's centre), sizes are pixels. Pure TypeScript (no React).

export type FlowItemLike = { id?: string; type: string; x?: number; y?: number; w?: number; h?: number; size?: string; [k: string]: any };
export type Box = { cx: number; cy: number; w: number; h: number };

export const STAGE = { x: 70, y: 240, w: 1330, h: 720 };          // long video (1920 x 1080)
export const SHORT_STAGE = { x: 50, y: 350, w: 980, h: 1010 };    // vertical Short (1080 x 1920)
// the stage in use: long videos and Shorts share every item, only the stage differs. One
// composition renders per page, so a module-level "current stage" is safe (set by the
// composition before it draws; by the checker / writer from the spec's kind).
let CUR = STAGE;
export const setStage = (s: { x: number; y: number; w: number; h: number }) => { CUR = s; };
export const stageOf = (kind?: string) => (kind === "flow-short" ? SHORT_STAGE : STAGE);
export const curStage = () => CUR;
export const PANEL = { x: 1440, y: 212, w: 410, h: 748 };
export const SIZES: Record<string, { w: number; h: number; tile: number; title: number; sub: number }> = {
  lg: { w: 310, h: 236, tile: 90, title: 36, sub: 22 },
  md: { w: 276, h: 208, tile: 80, title: 32, sub: 20 },
  sm: { w: 206, h: 152, tile: 60, title: 24, sub: 17 },
  xs: { w: 160, h: 120, tile: 48, title: 20, sub: 15 },
};
export const sx = (x: number) => CUR.x + (x / 100) * CUR.w;
export const sy = (y: number) => CUR.y + (y / 100) * CUR.h;

// the pixel box an item occupies (for edges, tags, overlap checks)
export function nodeBox(it: FlowItemLike): Box {
  const x = it.x ?? 50, y = it.y ?? 50;
  if (it.type === "db") return { cx: sx(x), cy: sy(y), w: 150, h: 170 };
  if (it.type === "chip") return { cx: sx(x), cy: sy(y), w: it.w ?? 300, h: 84 };
  if (it.type === "typer") return { cx: sx(x), cy: sy(y), w: it.w ?? 460, h: 86 };
  if (it.type === "screen") return { cx: sx(x), cy: sy(y), w: 230, h: 420 };
  if (it.type === "tile") return { cx: sx(x), cy: sy(y), w: 160, h: 160 };
  // labels: estimated from their text (Inter 800 ~0.56 em per char, mono ~0.61 em)
  if (it.type === "pill") { const f = Number(it.size) || 28; return { cx: sx(x), cy: sy(y), w: String(it.text ?? "").length * f * 0.58 + 52, h: f * 1.2 + 22 }; }
  if (it.type === "counter") {
    const txt = String(it.fmt ?? "{}").replace("{}", String(Math.round(Math.max(Math.abs(Number(it.value) || 0), 9999))));
    const f = Number(it.size) || 34;
    return { cx: sx(x), cy: sy(y), w: txt.length * f * 0.62 + String(it.label ?? "").length * 13 + 110, h: f * 1.2 + 30 };
  }
  if (it.type === "lookup") { const rows = Array.isArray(it.rows) ? it.rows.length : 3; return { cx: sx(x), cy: sy(y), w: it.w ?? 760, h: 70 + rows * 78 }; }
  if (it.type === "box") return { cx: sx(x), cy: sy(y), w: ((it.w ?? 50) / 100) * CUR.w, h: ((it.h ?? 50) / 100) * CUR.h };
  const s = SIZES[it.size ?? "md"] ?? SIZES.md;
  return { cx: sx(x), cy: sy(y), w: it.w ?? s.w, h: it.h ?? s.h };
}

// solid items that must not overlap each other (containers, lines, labels, text are free)
export const SOLID = ["node", "ghost", "db", "chip", "typer", "screen", "tile", "lookup", "pill", "counter"];
export function overlapArea(a: Box, b: Box): number {
  const ox = Math.min(a.cx + a.w / 2, b.cx + b.w / 2) - Math.max(a.cx - a.w / 2, b.cx - b.w / 2);
  const oy = Math.min(a.cy + a.h / 2, b.cy + b.h / 2) - Math.max(a.cy - a.h / 2, b.cy - b.h / 2);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}
// the box an edge's label sits in (above a mostly-horizontal line, right of a mostly-vertical one)
export function labelBoxes(items: FlowItemLike[]): { id: string; from: string; to: string; box: Box }[] {
  const byId = new Map(items.map((it) => [String(it.id), it] as const));
  const out: { id: string; from: string; to: string; box: Box }[] = [];
  for (const e of items) {
    if (e.type !== "edge" || !e.label) continue;
    const A = byId.get(String(e.from)), B = byId.get(String(e.to));
    if (!A || !B) continue;
    const a = nodeBox(A), b = nodeBox(B);
    const mx = (a.cx + b.cx) / 2, my = (a.cy + b.cy) / 2;
    const w = String(e.label).length * 16 + 24, h = 40;
    const horiz = Math.abs(b.cx - a.cx) > Math.abs(b.cy - a.cy);
    out.push({ id: String(e.id), from: String(e.from), to: String(e.to), box: horiz ? { cx: mx, cy: my - 34, w, h } : { cx: mx + 30 + w / 2, cy: my, w, h } });
  }
  return out;
}

// pairs of solid items in a scene that overlap by more than `share` of the smaller one; an item
// lying on an edge's label is reported as ["<edge id>:label", item id]
export function overlaps(items: FlowItemLike[], share = 0.08): [string, string][] {
  const solid = items.filter((it) => SOLID.includes(it.type));
  const out: [string, string][] = [];
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const a = nodeBox(solid[i]), b = nodeBox(solid[j]);
      const area = overlapArea(a, b);
      if (area > share * Math.min(a.w * a.h, b.w * b.h)) out.push([String(solid[i].id), String(solid[j].id)]);
    }
  for (const l of labelBoxes(items))
    for (const it of solid) {
      if (String(it.id) === l.from || String(it.id) === l.to) continue;
      const b = nodeBox(it);
      if (overlapArea(l.box, b) > 0.15 * l.box.w * l.box.h) out.push([`${l.id}:label`, String(it.id)]);
    }
  return out;
}
// an item sticking out of the stage (more than 12 px)
export function outOfStage(it: FlowItemLike): boolean {
  if (!SOLID.includes(it.type)) return false;
  const b = nodeBox(it);
  return b.cx - b.w / 2 < CUR.x - 12 || b.cx + b.w / 2 > CUR.x + CUR.w + 12 || b.cy - b.h / 2 < CUR.y - 12 || b.cy + b.h / 2 > CUR.y + CUR.h + 12;
}
