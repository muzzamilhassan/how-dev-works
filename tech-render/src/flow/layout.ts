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
  if (it.type === "lookup") { const rows = Array.isArray(it.rows) ? it.rows.length : 3; return { cx: sx(x), cy: sy(y), w: it.w ?? 760, h: 70 + rows * 78 }; }
  if (it.type === "box") return { cx: sx(x), cy: sy(y), w: ((it.w ?? 50) / 100) * CUR.w, h: ((it.h ?? 50) / 100) * CUR.h };
  const s = SIZES[it.size ?? "md"] ?? SIZES.md;
  return { cx: sx(x), cy: sy(y), w: it.w ?? s.w, h: it.h ?? s.h };
}

// solid items that must not overlap each other (containers, lines, labels, text are free)
export const SOLID = ["node", "ghost", "db", "chip", "typer", "screen", "tile", "lookup"];
export function overlapArea(a: Box, b: Box): number {
  const ox = Math.min(a.cx + a.w / 2, b.cx + b.w / 2) - Math.max(a.cx - a.w / 2, b.cx - b.w / 2);
  const oy = Math.min(a.cy + a.h / 2, b.cy + b.h / 2) - Math.max(a.cy - a.h / 2, b.cy - b.h / 2);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}
// pairs of solid items in a scene that overlap by more than `share` of the smaller one
export function overlaps(items: FlowItemLike[], share = 0.08): [string, string][] {
  const solid = items.filter((it) => SOLID.includes(it.type));
  const out: [string, string][] = [];
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const a = nodeBox(solid[i]), b = nodeBox(solid[j]);
      const area = overlapArea(a, b);
      if (area > share * Math.min(a.w * a.h, b.w * b.h)) out.push([String(solid[i].id), String(solid[j].id)]);
    }
  return out;
}
// an item sticking out of the stage (more than 12 px)
export function outOfStage(it: FlowItemLike): boolean {
  if (!SOLID.includes(it.type)) return false;
  const b = nodeBox(it);
  return b.cx - b.w / 2 < CUR.x - 12 || b.cx + b.w / 2 > CUR.x + CUR.w + 12 || b.cy - b.h / 2 < CUR.y - 12 || b.cy + b.h / 2 > CUR.y + CUR.h + 12;
}
