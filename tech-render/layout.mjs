// tech-render auto-layout — the spec writer names the boxes and what connects them; this module
// decides where they go. The LLM used to guess every x/y/w/h and SVG edge path blind, so AI
// specs came out sparse, lopsided and full of arrows that start in mid-air (research report,
// "Auto-layout at spec-compile time"). Now:
//   panels / compares without x,y  → placed per scene by a layered graph layout (dagre: rank
//                                     direction LR by default, a chapter may set
//                                     "layout": {"dir": "TB"}), sized to fit their text
//   edges {"from": id, "to": id}    → an SVG path from border to border, plus lx/ly for the label
//   counters without x,y            → free space, right side first
// then each scene is spread over the canvas (the coverage / balance / headline-band / caption /
// collision rules of check-spec.mjs layout v2). Anything with explicit coordinates is left alone
// (the escape hatch for hand-made specs such as specs/2026-12-24-why-is-my-query-slow.json).
// "keep" (spine) panels are placed in their first scene and pinned there for the scenes after.
//
// Every field layout fills is listed in the item's "auto" array (e.g. "auto": ["x","y","w","h"]),
// so running layoutSpec again — after a repair changed a title, say — strips exactly those and
// lays out afresh: layoutSpec is idempotent and deterministic. spec "layout": "auto" re-lays
// everything (explicit x/y ignored, w/h kept; edges without from/to get them from their path).
//
// Pure: no files, no network, no randomness. dagre (@dagrejs/dagre, tech-render dependency) does
// the ranking / ordering; where it is not installed (the root test job only installs the root
// package) a small built-in layered layout takes over — same contract, slightly plainer result.
//   CLI: node layout.mjs specs/x.json [--out laid.json | --write]   (LAYOUT_DEBUG=1: how each scene was arranged)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { CARD, CHIP, STATUS, sansBoldWidth, monoWidth, statusSize, chipWidth } from './src/textFit.ts';
import { codeNeeds } from './src/codeLayout.ts';
import { isDataKind, dataPanelSize } from './src/elements/dataLayout.ts';

const W = 1920;
const H = 1080;
const CAPTION_TOP = H - 140;
const CANVAS_AREA = W * CAPTION_TOP;
// where auto-placed boxes go: status pills rise STATUS.rise (20) px above a box → y ≥ 160 on
// screen, clear of the headline band (check-spec: boxes start at y ≥ 140); captions start at 940
export const REGION = { x0: 100, y0: 180, x1: 1820, y1: 900 };
// a graph node is its box plus room around it for the status pill (over the top-right corner,
// 10 px past the right edge) and for edge label chips that sit beside an arrow
const PAD = { x: 36, y: 56 };
const SEP = { LR: { node: 60, rank: 120 }, TB: { node: 90, rank: 90 } };
// growth target at a scene's busiest beat (check-spec floors: 12% middle scenes, 6% hook/recap)
const COVER = { mid: 0.16, edge: 0.09 };
const CAP = { cardW: 560, cardH: 180, winGrowW: 1.45, winGrowH: 1.3, cmpW: 1500 };
const DIRS = ['LR', 'TB', 'RL', 'BT'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ceilTo = (v, s = 10) => Math.ceil(v / s) * s;
const clone = (o) => JSON.parse(JSON.stringify(o));
const r0 = (v) => Math.round(v);

// ---------- sizes (mirror check-spec.mjs: cardTitleNeed/cardSubNeed, windowNeeds, compareNeeds,
// counterSize — keep in step; check-spec validates whatever layout writes, so a drift shows up as
// a check error, never as a broken render)
const MONO_ADV = 0.6;
const SANS_ADV = 0.72;
export function cardNeeds(p) {
  const badgeW = p.badge ? monoWidth(String(p.badge), CARD.badgeFont) + 2 * CARD.badgePadX + 2 * CARD.badgeBorder + CARD.badgeGap : 0;
  const title = (badgeW + sansBoldWidth(String(p.title || ''), CARD.titleFont, CARD.titleTrack)) * CARD.safety;
  const lines = p.sub ? String(p.sub).split('\n') : [];
  const longest = lines.reduce((m, l) => Math.max(m, monoWidth(l, CARD.subFont)), 0);
  const sub = lines.length ? ((p.icon || p.db ? CARD.icon + CARD.iconGap : 0) + longest) * CARD.safety : 0;
  return {
    w: Math.max(title, sub) + 2 * CARD.padX + 2 * CARD.border,
    h: 2 * CARD.border + 2 * CARD.padY + CARD.titleFont * CARD.titleLineH + (lines.length ? CARD.gap + lines.length * CARD.subFont * CARD.subLineH : 0),
  };
}
export function windowNeeds(p) {
  const lines = p.lines || [];
  const n = lines.length;
  const longest = lines.reduce((m, l) => Math.max(m, String(l).length), 0);
  const title = String(p.title || '').length;
  const B = 3;
  if (p.kind === 'browser') {
    const url = String(p.url ?? p.sub ?? '').length;
    return {
      h: B + 44 + 10 + 34 + 12 + 25 * n,
      w: Math.max(B + 2 * 18 + longest * 16 * MONO_ADV, B + 2 * 18 + title * 19 * SANS_ADV, B + 2 * 14 + 52 + 16 + 2 * 12 + 7 + 8 + url * 13 * MONO_ADV),
    };
  }
  if (p.kind === 'phone') return {
    h: B + 2 * 8 + 28 + 44 + 2 * 4 + 16 + 36 * n,
    w: Math.max(B + 2 * 8 + 2 * 16 + 7 + 10 + longest * 15 * MONO_ADV, B + 2 * 8 + 2 * 16 + 4 + 10 + title * 18 * SANS_ADV),
  };
  // terminal — and the estimate for any other kind that types `lines`
  return {
    h: B + 34 + 2 * 12 + 25 * n,
    w: Math.max(B + 2 * 16 + (longest + 1) * 16 * MONO_ADV, B + 2 * 14 + 52 + 14 + title * 13 * MONO_ADV),
  };
}
const CMP = { gap: 56, padY: 10, head: 46, rowH: 40, padX: 16, font: 15, titleFont: 18 };
export function compareNeeds(cm) {
  const n = Math.max(cm.left?.rows?.length || 0, cm.right?.rows?.length || 0);
  const sides = [cm.left, cm.right];
  const longest = Math.max(0, ...sides.flatMap((s) => (s?.rows || []).map((r) => String(r).length)));
  const title = Math.max(0, ...sides.map((s) => String(s?.title || '').length));
  const B = 3;
  const colW = Math.max(B + 2 * CMP.padX + 7 + 10 + longest * CMP.font * MONO_ADV, B + 2 * CMP.padX + 4 + 10 + title * CMP.titleFont * SANS_ADV);
  return { h: B + 2 * CMP.padY + CMP.head + n * CMP.rowH, w: 2 * colW + CMP.gap };
}
const decimalsOf = (n) => (/\.(\d+)$/.exec(String(n))?.[1].length ?? 0);
export function counterSize(c) {
  const from = Number(c.from) || 0, to = Number(c.to) || 0;
  const dec = Math.max(decimalsOf(from), decimalsOf(to));
  const top = Math.round(Math.max(Math.abs(from), Math.abs(to)) * 10 ** dec);
  const slots = Math.max(dec + 1, String(top).length);
  const seps = Math.floor((slots - dec - 1) / 3) + (dec > 0 ? 1 : 0);
  const chars = String(c.prefix ?? '').length + slots + seps + String(c.suffix ?? '').length;
  const label = String(c.label ?? '');
  return { w: Math.ceil(3 + 40 + Math.max(chars * 44 * MONO_ADV, label.length * (14 * MONO_ADV + 2))), h: Math.ceil(3 + 20 + 52 + (label ? 22 : 0)) };
}

const WINDOW_KINDS = ['terminal', 'browser', 'phone'];
// size of an auto-placed panel: the author's w/h when given (fixed-size node — also every new
// kind other tracks add), else fitted to its text; maxW/maxH = how far coverage growth may go
function panelSize(p) {
  const hasW = isNum(p.w), hasH = isNum(p.h);
  const kind = p.kind === undefined ? 'card' : p.kind;
  if (kind === 'card') {
    const need = cardNeeds(p);
    const w = hasW ? p.w : clamp(ceilTo(need.w + 12), 320, 1000);
    const h = hasH ? p.h : Math.max(120, ceilTo(need.h + 30));
    return { w, h, maxW: hasW ? w : Math.max(w, CAP.cardW), maxH: hasH ? h : Math.max(h, CAP.cardH), fill: [!hasW && 'w', !hasH && 'h'].filter(Boolean) };
  }
  // code panels: the size codeLayout (shared by renderer + checker) needs for every step's lines/notes
  if (kind === 'code') {
    const need = codeNeeds(p);
    const w = hasW ? p.w : ceilTo(need.w + 12), h = hasH ? p.h : ceilTo(need.h + 4);
    return { w, h, maxW: w, maxH: h, fill: [!hasW && 'w', !hasH && 'h'].filter(Boolean) };
  }
  // data panels (table/array/tree/bars): the size dataLayout (shared by renderer + checker) needs
  if (isDataKind(kind)) {
    const need = dataPanelSize(p);
    const w = hasW ? p.w : ceilTo(need.w + 8), h = hasH ? p.h : ceilTo(need.h + 4);
    return { w, h, maxW: w, maxH: h, fill: [!hasW && 'w', !hasH && 'h'].filter(Boolean) };
  }
  if (WINDOW_KINDS.includes(kind) || Array.isArray(p.lines)) {
    const need = windowNeeds(p);
    const phone = kind === 'phone';
    const w = hasW ? p.w : Math.max(ceilTo(need.w + 14), phone ? 270 : 400);
    let h = hasH ? p.h : ceilTo(need.h + 8);
    if (phone && !hasH) h = Math.max(h, ceilTo(w * 1.4));
    const known = WINDOW_KINDS.includes(kind);
    return {
      w, h, maxW: hasW || !known ? w : ceilTo(w * CAP.winGrowW), maxH: hasH || !known ? h : ceilTo(h * CAP.winGrowH),
      fill: [!hasW && 'w', !hasH && 'h'].filter(Boolean),
    };
  }
  // a kind this module does not know, without a size: a sensible default box
  const w = hasW ? p.w : 440, h = hasH ? p.h : 220;
  return { w, h, maxW: w, maxH: h, fill: [!hasW && 'w', !hasH && 'h'].filter(Boolean) };
}
function compareSize(cm) {
  const need = compareNeeds(cm);
  const hasW = isNum(cm.w);
  const w = hasW ? cm.w : Math.max(ceilTo(need.w + 12), 640);
  return { w, h: Math.ceil(need.h), maxW: hasW ? w : Math.max(w, CAP.cmpW), maxH: Math.ceil(need.h), fill: hasW ? [] : ['w'] };
}

// ---------- spec time (same rule as check-spec.mjs lifetime() / DiagramExplainer endBeat())
function timeline(spec) {
  const nBeats = (spec.beats || []).length;
  const starts = spec.scenes && Array.isArray(spec.chapters) ? spec.chapters.map((c) => c?.beat).filter(Number.isInteger) : [];
  const lifetime = (el) => {
    let end = nBeats;
    if (typeof el.until === 'number') end = el.until;
    else if (spec.scenes && !el.keep) end = starts.find((cb) => cb > el.beat) ?? nBeats;
    return [el.beat, end];
  };
  const scenes = starts.length
    ? starts.map((b, k) => ({ k, from: k === 0 ? 0 : b, to: starts[k + 1] ?? nBeats, chapter: spec.chapters[k] }))
    : [{ k: 0, from: 0, to: Math.max(1, nBeats), chapter: null }];
  const sceneOf = (beat) => {
    let k = 0;
    scenes.forEach((s, i) => { if (beat >= s.from) k = i; });
    return k;
  };
  return { nBeats, lifetime, scenes, sceneOf };
}
const overlapT = (a, b) => a[0] < b[1] && b[0] < a[1];

// ---------- graph engines: nodes [{id,w,h}] (padded sizes), edges [{from,to,labelW}] → centers
let dagreMod;
function loadDagre() {
  if (dagreMod === undefined) {
    try { dagreMod = createRequire(import.meta.url)('@dagrejs/dagre'); } catch { dagreMod = null; }
  }
  return dagreMod;
}
export const layoutEngine = () => (loadDagre() ? 'dagre' : 'simple');

function dagreLayout(D, nodes, edges, cfg) {
  const g = new D.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: cfg.dir, nodesep: cfg.nodesep, ranksep: cfg.ranksep, edgesep: 24, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(n.id, { width: n.w, height: n.h });
  edges.forEach((e, i) => g.setEdge(e.from, e.to, e.labelW ? { width: e.labelW, height: CHIP.h + 12, labelpos: 'c', minlen: 1, weight: 1 } : { minlen: 1, weight: 1 }, 'e' + i));
  D.layout(g);
  return new Map(nodes.map((n) => [n.id, { x: g.node(n.id).x, y: g.node(n.id).y }]));
}

// longest-path ranks, barycenter ordering, stacked coordinates
function simpleLayout(nodes, edges, cfg) {
  const ids = nodes.map((n) => n.id);
  const size = new Map(nodes.map((n) => [n.id, n]));
  const horiz = cfg.dir === 'LR' || cfg.dir === 'RL';
  const out = new Map(ids.map((id) => [id, []]));
  edges.forEach((e) => { if (e.from !== e.to && out.has(e.from) && out.has(e.to)) out.get(e.from).push(e); });
  const state = new Map();
  const dag = [];
  const visit = (v) => {
    state.set(v, 1);
    for (const e of out.get(v)) {
      const s = state.get(e.to);
      if (s === 1) continue; // back edge: ignored for ranking
      dag.push(e);
      if (!s) visit(e.to);
    }
    state.set(v, 2);
  };
  ids.forEach((v) => { if (!state.get(v)) visit(v); });
  const rank = new Map(ids.map((id) => [id, 0]));
  for (let it = 0; it < ids.length; it++) {
    let changed = false;
    for (const e of dag) {
      const m = rank.get(e.from) + (e.flat ? 0 : 1);
      if (rank.get(e.to) < m) { rank.set(e.to, m); changed = true; }
    }
    if (!changed) break;
  }
  const nR = Math.max(0, ...rank.values()) + 1;
  const layers = Array.from({ length: nR }, () => []);
  ids.forEach((id) => layers[rank.get(id)].push(id));
  const pos = new Map();
  layers.forEach((L) => L.forEach((id, i) => pos.set(id, i)));
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  for (let s = 0; s < 4; s++) {
    const down = s % 2 === 0;
    const order = down ? layers.slice(1) : layers.slice(0, -1).reverse();
    for (const L of order) {
      const bc = new Map(L.map((id) => {
        const ns = dag.filter((e) => rank.get(e.from) !== rank.get(e.to) && (down ? e.to === id : e.from === id)).map((e) => (down ? e.from : e.to));
        return [id, ns.length ? avg(ns.map((n) => pos.get(n))) : pos.get(id)];
      }));
      L.sort((a, b) => bc.get(a) - bc.get(b) || pos.get(a) - pos.get(b));
      L.forEach((id, i) => pos.set(id, i));
    }
  }
  // boxes joined by an arrow drawn across the flow sit next to each other, sender first
  for (const L of layers) {
    const flat = dag.filter((e) => e.flat && rank.get(e.from) === rank.get(e.to) && L.includes(e.from));
    if (!flat.length) continue;
    const indeg = new Map(L.map((id) => [id, 0]));
    flat.forEach((e) => indeg.set(e.to, indeg.get(e.to) + 1));
    const order = [];
    const left = [...L];
    while (left.length) {
      // the earliest box (barycentre order) whose senders are placed; after a box, its receiver
      const last = order[order.length - 1];
      const next = left.find((id) => !indeg.get(id) && flat.some((e) => e.from === last && e.to === id)) ?? left.find((id) => !indeg.get(id)) ?? left[0];
      order.push(next);
      left.splice(left.indexOf(next), 1);
      flat.filter((e) => e.from === next).forEach((e) => indeg.set(e.to, indeg.get(e.to) - 1));
    }
    L.splice(0, L.length, ...order);
    L.forEach((id, i) => pos.set(id, i));
  }
  const along = (n) => (horiz ? n.w : n.h);
  const across = (n) => (horiz ? n.h : n.w);
  const gap = (r) => Math.max(0, ...edges.filter((e) => e.labelW && rank.get(e.from) < r && rank.get(e.to) >= r).map((e) => (horiz ? e.labelW : CHIP.h + 12)));
  const ca = [];
  let a = 0;
  layers.forEach((L, r) => {
    const thick = Math.max(...L.map((id) => along(size.get(id))));
    if (r > 0) a += cfg.ranksep + gap(r);
    ca[r] = a + thick / 2;
    a += thick;
  });
  const res = new Map();
  const flip = cfg.dir === 'RL' || cfg.dir === 'BT' ? -1 : 1;
  layers.forEach((L, r) => {
    const total = L.reduce((s, id) => s + across(size.get(id)), 0) + cfg.nodesep * (L.length - 1);
    let c = -total / 2;
    for (const id of L) {
      const mid = c + across(size.get(id)) / 2;
      c += across(size.get(id)) + cfg.nodesep;
      res.set(id, horiz ? { x: flip * ca[r], y: mid } : { x: mid, y: flip * ca[r] });
    }
  });
  return res;
}

function runEngine(engine, nodes, edges, cfg) {
  const D = engine === 'simple' || edges.some((e) => e.flat) ? null : loadDagre();
  return D ? dagreLayout(D, nodes, edges, cfg) : simpleLayout(nodes, edges, cfg);
}

const horizDir = (d) => d === 'LR' || d === 'RL';
// direction + spacing that fit the region (fitScene spreads the result out again, so tight is
// fine): the asked direction, looser → tighter; then the asked direction with an arrow or two
// drawn ACROSS it ("flat": both boxes stacked in one column — a 4-box chain no longer needs four
// columns); then the other direction. Returns the first that fits, else the least overflowing.
function arrange(engine, nodes, edges, dir, R, relax = true) {
  const padded = nodes.map((n) => ({ id: n.id, w: n.w + PAD.x, h: n.h + PAD.y }));
  const run = (d, f, es, eng, how) => {
    const sep = SEP[horizDir(d) ? 'LR' : 'TB'];
    const centers = runEngine(eng, padded, es, { dir: d, nodesep: sep.node * f, ranksep: sep.rank * f });
    const xs = padded.map((n) => [centers.get(n.id).x - n.w / 2, centers.get(n.id).x + n.w / 2]);
    const ys = padded.map((n) => [centers.get(n.id).y - n.h / 2, centers.get(n.id).y + n.h / 2]);
    const over = Math.max((Math.max(...xs.map((v) => v[1])) - Math.min(...xs.map((v) => v[0]))) / (R.x1 - R.x0 + PAD.x),
      (Math.max(...ys.map((v) => v[1])) - Math.min(...ys.map((v) => v[0]))) / (R.y1 - R.y0 + PAD.y));
    return { centers, over, dir: d, how };
  };
  let best = null;
  const keep = (r) => { if (!best || r.over < best.over - 1e-9) best = r; return r.over <= 1; };
  for (const f of [1, 0.6, 0.35]) if (keep(run(dir, f, edges, engine, `${dir}×${f}`))) return best;
  if (!relax) return best;
  const es = edges.map((e) => ({ ...e }));
  let cur = Infinity;
  for (let k = 0; k < 3; k++) {
    let pick = null;
    for (const e of [...es].reverse()) {
      if (e.flat || e.from === e.to) continue;
      e.flat = true;
      const r = run(dir, 0.35, es, 'simple', `${dir}, ${k + 1} arrow(s) across`);
      e.flat = false;
      if (!pick || r.over < pick.r.over - 1e-9) pick = { e, r };
    }
    if (!pick || pick.r.over >= cur - 1e-9) break;
    pick.e.flat = true;
    cur = pick.r.over;
    if (keep(pick.r)) return best;
  }
  const alt = horizDir(dir) ? 'TB' : 'LR';
  for (const f of [1, 0.35]) if (keep(run(alt, f, edges, engine, `${alt}×${f}`))) return best;
  return best;
}

// ---------- fitting a scene's layout into the region
// spread (never shrink, unless it does not fit) the node centres so the scene uses the width —
// both outer quarters reached — and some of the height, then centre it in the region (or, with
// pinned spine panels, keep those where earlier scenes put them)
function fitScene(nodes, centers, R, obstacles = []) {
  const rel = nodes.map((n) => ({ n, cx: centers.get(n.id).x, cy: centers.get(n.id).y }));
  const mid = (k) => (Math.min(...rel.map((r) => r[k])) + Math.max(...rel.map((r) => r[k]))) / 2;
  const m = { cx: mid('cx'), cy: mid('cy') };
  const extent = (k, axis, dim) => {
    let lo = Infinity, hi = -Infinity;
    for (const r of rel) {
      const c = (r[axis] - m[axis]) * k;
      lo = Math.min(lo, c - r.n[dim] / 2);
      hi = Math.max(hi, c + r.n[dim] / 2);
    }
    return [lo, hi];
  };
  const len = (k, axis, dim) => { const [lo, hi] = extent(k, axis, dim); return hi - lo; };
  const solve = (axis, dim, target, max) => {
    const spread = Math.max(...rel.map((r) => r[axis])) - Math.min(...rel.map((r) => r[axis]));
    if (spread < 1) return 1;
    const bis = (lo, hi, goal) => {
      for (let i = 0; i < 40; i++) { const k = (lo + hi) / 2; if (len(k, axis, dim) < goal) lo = k; else hi = k; }
      return lo;
    };
    if (len(1, axis, dim) > max) return bis(0.05, 1, max);
    if (len(1, axis, dim) < target) return Math.min(bis(1, 8, target), 8);
    return 1;
  };
  const Rw = R.x1 - R.x0, Rh = R.y1 - R.y0;
  // width: three or more columns use ~all of it; two reach both outer quarters (x < 480, x > 1440)
  const cols = new Set(rel.map((r) => Math.round(r.cx / 40))).size;
  const kx = solve('cx', 'w', cols >= 3 ? Rw * 0.94 : Math.max(1300, Math.min(Rw * 0.94, len(1, 'cx', 'w'))), Rw);
  // height: some air between rows, never rows pinned to the top and bottom edges
  const ky = solve('cy', 'h', Math.min(Rh * 0.78, len(1, 'cy', 'h') * 1.3), Rh);
  const pos = new Map(rel.map((r) => [r.n.id, { x: (r.cx - m.cx) * kx, y: (r.cy - m.cy) * ky }]));
  const pins = nodes.filter((n) => n.pin);
  const place = (P, sx, sy) => {
    const boxes = new Map();
    for (const n of nodes) {
      if (n.pin) { boxes.set(n.id, { x: n.pin.x, y: n.pin.y, w: n.w, h: n.h }); continue; }
      const p = P.get(n.id);
      boxes.set(n.id, { x: p.x + sx - n.w / 2, y: p.y + sy - n.h / 2, w: n.w, h: n.h });
    }
    return boxes;
  };
  if (!pins.length) {
    const [xl, xh] = extent(kx, 'cx', 'w'), [yl, yh] = extent(ky, 'cy', 'h');
    return place(pos, (R.x0 + R.x1) / 2 - (xl + xh) / 2, (R.y0 + R.y1) / 2 - (yl + yh) / 2);
  }
  // pinned spine panels stay put and the rest is laid out around them: the arrangement may be
  // mirrored (the flow then runs right → left / bottom → top) or drawn tighter when the pin sits
  // near an edge of the region — whichever leaves least outside the region and least overlap
  let best = null;
  for (const f of [1, 1.35, 0.75, 0.55]) {
    for (const [mx, my] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const P = new Map([...pos].map(([id, p]) => [id, { x: p.x * mx * f, y: p.y * my * f }]));
      const sx = pins.reduce((s, n) => s + n.pin.x + n.w / 2 - P.get(n.id).x, 0) / pins.length;
      const sy = pins.reduce((s, n) => s + n.pin.y + n.h / 2 - P.get(n.id).y, 0) / pins.length;
      const boxes = place(P, sx, sy);
      const fr = nodes.filter((n) => !n.pin).map((n) => boxes.get(n.id));
      const solid = [...pins.map((n) => boxes.get(n.id)), ...obstacles];
      let cost = (mx < 0 ? 2 : 0) + (my < 0 ? 2 : 0) + Math.abs(1 - f) * 40;
      // check-spec balance: reach both outer quarters, or be centred
      const lo = Math.min(...[...fr, ...solid].map((b) => b.x)), hi = Math.max(...[...fr, ...solid].map((b) => b.x + b.w));
      if (!(lo < W / 4 && hi > W - W / 4) && Math.abs((lo + hi) / 2 - W / 2) > 0.05 * W) cost += 400;
      for (const b of fr) {
        cost += Math.max(0, R.x0 - b.x) + Math.max(0, b.x + b.w - R.x1) + Math.max(0, R.y0 - b.y) + Math.max(0, b.y + b.h - R.y1);
        for (const o of [...solid, ...fr]) {
          if (o === b) continue;
          const ox = Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x), oy = Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y);
          if (ox > 0 && oy > 0) cost += Math.sqrt(ox * oy) * (solid.includes(o) ? 3 : 1.5);
        }
      }
      if (!best || cost < best.cost - 1e-9) best = { cost, boxes };
    }
  }
  return best.boxes;
}

const inside = (b, R) => ({ ...b, x: b.w > R.x1 - R.x0 ? (R.x0 + R.x1 - b.w) / 2 : clamp(b.x, R.x0, R.x1 - b.w), y: b.h > R.y1 - R.y0 ? (R.y0 + R.y1 - b.h) / 2 : clamp(b.y, R.y0, R.y1 - b.h) });
const hit = (a, b, mx = 0, my = mx) => a.x - mx < b.x + b.w && b.x - mx < a.x + a.w && a.y - my < b.y + b.h && b.y - my < a.y + a.h;

// push free boxes off pinned / fixed ones and each other (only needed with pins or obstacles):
// each overlap is solved by the shortest move — left, right, up or down — that stays in the region
function separate(free, fixed, R) {
  const gx = PAD.x / 2, gy = PAD.y / 2;
  for (let it = 0; it < 80; it++) {
    let moved = false;
    for (const a of free) {
      for (const b of [...fixed, ...free]) {
        if (a === b || !hit(a, b, gx, gy)) continue;
        const moves = [
          { x: b.x - gx - a.w, y: a.y }, { x: b.x + b.w + gx, y: a.y },
          { x: a.x, y: b.y - gy - a.h }, { x: a.x, y: b.y + b.h + gy },
        ].map((m) => ({ ...m, d: Math.abs(m.x - a.x) + Math.abs(m.y - a.y), in: m.x >= R.x0 && m.x + a.w <= R.x1 && m.y >= R.y0 && m.y + a.h <= R.y1 }));
        moves.sort((p, q) => (q.in - p.in) || p.d - q.d);
        Object.assign(a, inside({ ...a, x: moves[0].x, y: moves[0].y }, R));
        moved = true;
      }
    }
    if (!moved) break;
  }
}

// ---------- edge paths
// a path is kept as structure (for sampling and collision tests) and written as "M x y L/C ..."
const pathString = (p) => `M ${r0(p.s.x)} ${r0(p.s.y)} ` + (p.c1 ? `C ${r0(p.c1.x)} ${r0(p.c1.y)} ${r0(p.c2.x)} ${r0(p.c2.y)} ${r0(p.e.x)} ${r0(p.e.y)}` : `L ${r0(p.e.x)} ${r0(p.e.y)}`);
const bez = (p, t) => {
  if (!p.c1) return { x: p.s.x + (p.e.x - p.s.x) * t, y: p.s.y + (p.e.y - p.s.y) * t };
  const u = 1 - t;
  return {
    x: u * u * u * p.s.x + 3 * u * u * t * p.c1.x + 3 * u * t * t * p.c2.x + t * t * t * p.e.x,
    y: u * u * u * p.s.y + 3 * u * u * t * p.c1.y + 3 * u * t * t * p.c2.y + t * t * t * p.e.y,
  };
};
// points evenly spaced by arc length, with tangents
function samplePath(p, n = 48) {
  const raw = Array.from({ length: 129 }, (_, i) => bez(p, i / 128));
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
  const total = cum[cum.length - 1] || 1;
  const at = (f) => {
    const L = f * total;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < L) i++;
    const a = raw[i - 1], b = raw[i];
    const seg = cum[i] - cum[i - 1] || 1;
    const t = (L - cum[i - 1]) / seg;
    const dx = b.x - a.x, dy = b.y - a.y, dl = Math.hypot(dx, dy) || 1;
    return { x: a.x + dx * t, y: a.y + dy * t, tx: dx / dl, ty: dy / dl };
  };
  return { at, pts: Array.from({ length: n + 1 }, (_, i) => at(i / n)), len: total };
}
const NORMAL = { L: { x: -1, y: 0 }, R: { x: 1, y: 0 }, T: { x: 0, y: -1 }, B: { x: 0, y: 1 } };
const sidePoint = (b, side, t) => (side === 'L' ? { x: b.x, y: b.y + t * b.h } : side === 'R' ? { x: b.x + b.w, y: b.y + t * b.h } : side === 'T' ? { x: b.x + t * b.w, y: b.y } : { x: b.x + t * b.w, y: b.y + b.h });
const vertSide = (s) => s === 'L' || s === 'R';
// which sides an arrow from A to B leaves and enters by
function sidesFor(A, B, horizPref) {
  const hs = Math.max(B.x - (A.x + A.w), A.x - (B.x + B.w));
  const vs = Math.max(B.y - (A.y + A.h), A.y - (B.y + B.h));
  const ca = { x: A.x + A.w / 2, y: A.y + A.h / 2 }, cb = { x: B.x + B.w / 2, y: B.y + B.h / 2 };
  if (hs >= 24 && (vs < 24 || hs * horizPref >= vs)) return cb.x > ca.x ? ['R', 'L'] : ['L', 'R'];
  if (vs >= 24) return cb.y > ca.y ? ['B', 'T'] : ['T', 'B'];
  if (hs >= vs) return cb.x > ca.x ? ['R', 'L'] : ['L', 'R'];
  return cb.y > ca.y ? ['B', 'T'] : ['T', 'B'];
}
const TIP_GAP = 2; // the arrowhead's tip stops just short of the target's border
function buildPath(A, B, sa, sb, ta, tb) {
  const s = sidePoint(A, sa, ta);
  const e0 = sidePoint(B, sb, tb);
  const nb = NORMAL[sb];
  const e = { x: e0.x + nb.x * TIP_GAP, y: e0.y + nb.y * TIP_GAP };
  const na = NORMAL[sa];
  const straight = (sa === 'R' && sb === 'L') || (sa === 'L' && sb === 'R') ? Math.abs(s.y - e.y) < 1.5 : (sa === 'B' && sb === 'T') || (sa === 'T' && sb === 'B') ? Math.abs(s.x - e.x) < 1.5 : false;
  if (straight) return { s, e };
  let d;
  if (sa === sb) d = Math.max(70, 0.28 * Math.hypot(e.x - s.x, e.y - s.y)); // arc round the outside
  else d = Math.max(40, 0.45 * (vertSide(sa) ? Math.abs(e.x - s.x) : Math.abs(e.y - s.y)));
  return { s, e, c1: { x: s.x + na.x * d, y: s.y + na.y * d }, c2: { x: e.x + nb.x * d, y: e.y + nb.y * d } };
}
function loopPath(A) {
  const s = { x: A.x + 0.72 * A.w, y: A.y };
  const e = { x: A.x + A.w + TIP_GAP, y: A.y + 0.34 * A.h };
  return { s, e, c1: { x: s.x, y: s.y - 95 }, c2: { x: e.x + 95, y: e.y } };
}
function pathHits(p, obstacles) {
  const { pts } = samplePath(p, 40);
  let n = 0;
  for (const o of obstacles) if (pts.some((q, i) => i > 0 && i < pts.length - 1 && q.x > o.x - 6 && q.x < o.x + o.w + 6 && q.y > o.y - 6 && q.y < o.y + o.h + 6)) n++;
  return n;
}
const offCanvas = (p) => samplePath(p, 24).pts.some((q) => q.y < 150 || q.y > CAPTION_TOP - 10 || q.x < 10 || q.x > W - 10);

// ---------- the whole spec
export function layoutSpec(input, opts = {}) {
  const spec = clone(input);
  const engine = opts.engine || 'auto';
  const report = opts.report || [];
  const forceAll = spec.layout === 'auto';
  // 1. forget what an earlier run filled in
  for (const key of ['panels', 'edges', 'counters', 'compares']) {
    for (const it of Array.isArray(spec[key]) ? spec[key] : []) {
      if (!it || typeof it !== 'object' || !Array.isArray(it.auto)) continue;
      for (const f of it.auto) delete it[f];
      delete it.auto;
    }
  }
  if (forceAll) {
    inferEdgeEnds(spec, { inPlace: true });
    for (const key of ['panels', 'counters', 'compares']) for (const it of spec[key] || []) if (it && typeof it === 'object') { delete it.x; delete it.y; }
  }
  const panels = Array.isArray(spec.panels) ? spec.panels.filter((p) => p && typeof p === 'object') : [];
  const compares = Array.isArray(spec.compares) ? spec.compares.filter((c) => c && typeof c === 'object') : [];
  const counters = Array.isArray(spec.counters) ? spec.counters.filter((c) => c && typeof c === 'object') : [];
  const edges = Array.isArray(spec.edges) ? spec.edges.filter((e) => e && typeof e === 'object') : [];
  const placed = (el) => isNum(el.x) && isNum(el.y);
  const autoPanels = new Set(panels.filter((p) => !placed(p) && Number.isInteger(p.beat)));
  const autoCmps = new Set(compares.filter((c) => !placed(c) && Number.isInteger(c.beat)));
  const autoCounters = new Set(counters.filter((c) => !placed(c) && Number.isInteger(c.beat)));
  const panelById = new Map(panels.map((p) => [p.id, p]));
  const linked = (e) => typeof e.from === 'string' && typeof e.to === 'string' && panelById.has(e.from) && panelById.has(e.to);
  const autoEdges = new Set(edges.filter((e) => linked(e) && Number.isInteger(e.beat)
    && (typeof e.path !== 'string' || autoPanels.has(panelById.get(e.from)) || autoPanels.has(panelById.get(e.to)))));
  if (!autoPanels.size && !autoCmps.size && !autoCounters.size && !autoEdges.size) return spec;

  const T = timeline(spec);
  const life = (el) => T.lifetime(el);
  const sizeOf = new Map();
  for (const p of autoPanels) sizeOf.set(p, panelSize(p));
  for (const c of autoCmps) sizeOf.set(c, compareSize(c));
  for (const z of sizeOf.values()) { z.baseW = z.w; z.baseH = z.h; }
  const mark = (el, fields) => { if (fields.length) el.auto = [...new Set([...(el.auto || []), ...fields])]; };
  const boxOf = (el, what) => {
    if (what === 'compare') return { x: el.x, y: el.y, w: el.w, h: Math.ceil(compareNeeds(el).h) };
    if (what === 'counter') return { x: el.x, y: el.y, ...counterSize(el) };
    return { x: el.x, y: el.y, w: el.w, h: el.h };
  };
  const ready = (el) => isNum(el.x) && isNum(el.y) && isNum(el.w ?? 0);

  for (const sc of T.scenes) {
    const inScene = (el) => Number.isInteger(el.beat) && T.sceneOf(el.beat) === sc.k;
    const aliveHere = (el) => Number.isInteger(el.beat) && overlapT(life(el), [sc.from, sc.to]);
    const first = sc.k === 0, last = sc.k === T.scenes.length - 1 && T.scenes.length > 1;
    const dirRaw = sc.chapter?.layout?.dir ?? (typeof sc.chapter?.layout === 'string' ? sc.chapter.layout : undefined) ?? spec.layout?.dir;
    const dir = DIRS.includes(String(dirRaw).toUpperCase()) ? String(dirRaw).toUpperCase() : 'LR';

    // --- nodes of this scene
    const free = [
      ...panels.filter((p) => autoPanels.has(p) && inScene(p)).map((p) => ({ el: p, what: 'panel' })),
      ...compares.filter((c) => autoCmps.has(c) && inScene(c)).map((c) => ({ el: c, what: 'compare' })),
    ];
    const sceneCounters = counters.filter((c) => autoCounters.has(c) && inScene(c));
    // boxes already placed that share the scene's time: explicit panels/compares, and auto ones
    // from earlier scenes still on screen — the keep (spine) panels: pinned where they were placed
    const freeSet = new Set(free.map((n) => n.el));
    const fixedEls = [
      ...panels.filter((p) => !freeSet.has(p) && aliveHere(p) && ready(p)).map((p) => ({ el: p, what: 'panel', box: boxOf(p, 'panel') })),
      ...compares.filter((c) => !freeSet.has(c) && aliveHere(c) && ready(c)).map((c) => ({ el: c, what: 'compare', box: boxOf(c, 'compare') })),
    ];
    const graphEdges = edges.filter((e) => linked(e) && inScene(e) && e.from !== e.to);

    if (free.length) {
      // coverage growth: at the busiest beat the scene's boxes should cover ~COVER of the canvas
      const target = (first || last ? COVER.edge : COVER.mid) * CANVAS_AREA;
      const counterArea = (b) => counters.filter((c) => { const [f, t] = life(c); return Number.isInteger(c.beat) && b >= f && b < t; })
        .reduce((s, c) => { const z = counterSize(c); return s + z.w * z.h; }, 0);
      // (a scene too sparse to reach check-spec's floor even at the usual caps may grow past them)
      const floor = (first || last ? 0.06 : 0.12) * 1.08 * CANVAS_AREA;
      const busiestArea = () => {
        let busiest = 0;
        for (let b = sc.from; b < sc.to; b++) {
          const on = (el) => { const [f, t] = life(el); return b >= f && b < t; };
          let a = counterArea(b);
          for (const n of free) if (on(n.el)) { const z = sizeOf.get(n.el); a += z.w * z.h; }
          for (const f of fixedEls) if (on(f.el)) a += f.box.w * f.box.h;
          busiest = Math.max(busiest, a);
        }
        return busiest;
      };
      for (let pass = 0; pass < 5; pass++) {
        const busiest = busiestArea();
        if (busiest <= 0 || busiest >= target) break;
        if (pass >= 3) {
          if (busiest >= floor) break;
          for (const n of free) { const z = sizeOf.get(n.el); if (z.fill.includes('w')) z.maxW = Math.max(z.maxW, ceilTo(z.maxW * 1.25)); if (z.fill.includes('h')) z.maxH = Math.max(z.maxH, ceilTo(z.maxH * 1.25)); }
        }
        const g = Math.min(1.5, Math.sqrt(target / busiest));
        for (const n of free) {
          const z = sizeOf.get(n.el);
          if (z.fill.includes('w')) z.w = Math.min(z.maxW, ceilTo(z.w * g));
          if (z.fill.includes('h')) z.h = Math.min(z.maxH, ceilTo(z.h * g));
        }
      }

      // graph: free nodes + the pinned/fixed panels they connect to
      const freeIds = new Set(free.map((n) => n.el.id));
      const fixedById = new Map(fixedEls.filter((f) => f.what === 'panel').map((f) => [f.el.id, f]));
      const touch = graphEdges.filter((e) => freeIds.has(e.from) || freeIds.has(e.to));
      const pinNodes = [...new Set(touch.flatMap((e) => [e.from, e.to]).filter((id) => fixedById.has(id)))];
      const nodes = [
        ...free.map((n) => ({ id: n.el.id, el: n.el, w: sizeOf.get(n.el).w, h: sizeOf.get(n.el).h })),
        ...pinNodes.map((id) => { const f = fixedById.get(id); return { id, el: f.el, w: f.box.w, h: f.box.h, pin: f.box }; }),
      ];
      const nodeIds = new Set(nodes.map((n) => n.id));
      const gEdges = graphEdges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to))
        .map((e) => ({ from: e.from, to: e.to, labelW: e.label ? chipWidth(String(e.label)) + 24 : 0 }));
      // a box with no arrow at all sits next to what came on screen just before it (an invisible
      // edge from that box), so it joins the picture instead of floating in a corner
      const deg = new Map(nodes.map((n) => [n.id, 0]));
      gEdges.forEach((e) => { deg.set(e.from, deg.get(e.from) + 1); deg.set(e.to, deg.get(e.to) + 1); });
      const byBeat = [...nodes].sort((a, b) => a.el.beat - b.el.beat || (a.el.atWord ?? 0) - (b.el.atWord ?? 0));
      for (const n of byBeat) {
        if (deg.get(n.id)) continue;
        const i = byBeat.indexOf(n);
        const prev = i > 0 ? byBeat[i - 1] : byBeat[1];
        if (!prev) continue;
        gEdges.push(i > 0 ? { from: prev.id, to: n.id, labelW: 0, ghost: true } : { from: n.id, to: prev.id, labelW: 0, ghost: true });
        deg.set(n.id, 1);
        deg.set(prev.id, deg.get(prev.id) + 1);
      }

      // a counter column on the right when the scene has counters to place
      const colW = sceneCounters.length ? Math.max(...sceneCounters.map((c) => counterSize(c).w)) + 50 : 0;
      const R = { ...REGION, x1: REGION.x1 - colW };
      // too big for the region: (1) give back growth while the scene stays above check-spec's
      // coverage floor, (2) then draw an arrow or two across the flow / try the other direction,
      // (3) last resort: shrink to the text-fitted sizes
      const shrink = (over, minArea) => {
        const f = 1 / Math.sqrt(over) - 0.02;
        const before = new Map(nodes.filter((n) => !n.pin).map((n) => [n, [n.w, n.h]]));
        let changed = false;
        for (const [n] of before) {
          const z = sizeOf.get(n.el);
          const w = Math.max(z.baseW, Math.floor((n.w * f) / 10) * 10), h = Math.max(z.baseH, Math.floor((n.h * f) / 10) * 10);
          if (w !== n.w || h !== n.h) changed = true;
          n.w = z.w = w;
          n.h = z.h = h;
        }
        if (changed && minArea && busiestArea() < minArea) {
          for (const [n, [w, h]] of before) { const z = sizeOf.get(n.el); n.w = z.w = w; n.h = z.h = h; }
          return false;
        }
        return changed;
      };
      const debug = (stage) => { if (process.env.LAYOUT_DEBUG) console.error(`[layout] scene ${sc.k} ${stage}: ${best.how} over ${best.over.toFixed(2)}`); };
      let best = arrange(engine, nodes, gEdges, dir, R, false);
      debug('first');
      for (let i = 0; i < 6 && best.over > 1 && shrink(best.over, floor); i++) { best = arrange(engine, nodes, gEdges, dir, R, false); debug('shrink'); }
      if (best.over > 1) { best = arrange(engine, nodes, gEdges, dir, R, true); debug('relax'); }
      for (let i = 0; i < 6 && best.over > 1 && shrink(best.over, 0); i++) { best = arrange(engine, nodes, gEdges, dir, R, true); debug('base'); }
      if (best.over > 1) report.push(`scene ${sc.k}: layout is ${Math.round(best.over * 100)}% of the region — boxes squeezed (fewer or smaller boxes would read better)`);
      const loose = fixedEls.filter((f) => !pinNodes.includes(f.el.id)).map((f) => f.box);
      const boxes = fitScene(nodes, best.centers, R, loose);
      const freeBoxes = nodes.filter((n) => !n.pin).map((n) => Object.assign(boxes.get(n.id), inside(boxes.get(n.id), R)));
      const obstacles = [...nodes.filter((n) => n.pin).map((n) => boxes.get(n.id)), ...loose];
      // pins / other boxes in the way, or squeezed to fit: push overlapping boxes apart
      if (obstacles.length || best.over > 1) separate(freeBoxes, obstacles, R);
      for (const n of free) {
        const b = boxes.get(n.el.id);
        const z = sizeOf.get(n.el);
        n.el.x = r0(b.x);
        n.el.y = r0(b.y);
        const fields = ['x', 'y'];
        if (z.fill.includes('w')) { n.el.w = z.w; fields.push('w'); }
        if (n.what === 'panel' && z.fill.includes('h')) { n.el.h = z.h; fields.push('h'); }
        mark(n.el, fields);
      }
    }

    // --- every box on screen during this scene, with its time (for routing / labels / counters)
    const sceneBoxes = [
      ...panels.filter((p) => aliveHere(p) && ready(p)).map((p) => ({ id: p.id, what: 'panel', life: life(p), ...boxOf(p, 'panel') })),
      ...compares.filter((c) => aliveHere(c) && ready(c)).map((c) => ({ id: c.id, what: 'compare', life: life(c), ...boxOf(c, 'compare') })),
      ...counters.filter((c) => aliveHere(c) && placed(c)).map((c) => ({ id: c.id, what: 'counter', life: life(c), ...boxOf(c, 'counter') })),
    ];
    const pills = (spec.statuses || []).filter((s) => s && panelById.has(s.panel) && Number.isInteger(s.beat) && typeof s.t === 'string').flatMap((s) => {
      const p = panelById.get(s.panel);
      if (!ready(p) || !aliveHere(p)) return [];
      const z = statusSize(s.t);
      return [{ id: 'pill:' + s.panel, x: p.x + p.w + STATUS.gapX - z.w, y: p.y - STATUS.rise, w: z.w, h: z.h, life: [Math.max(s.beat, p.beat), life(p)[1]], of: s.panel }];
    });

    // --- edges: sides, ports along each side, path, then the label chip
    const todo = edges.filter((e) => autoEdges.has(e) && inScene(e) && ready(panelById.get(e.from)) && ready(panelById.get(e.to)));
    if (todo.length) {
      const rect = (id) => { const p = panelById.get(id); return { x: p.x, y: p.y, w: p.w, h: p.h }; };
      const horizPref = dir === 'TB' || dir === 'BT' ? 0.6 : 1.6;
      const othersOf = (e) => sceneBoxes.filter((b) => b.id !== e.from && b.id !== e.to && overlapT(b.life, life(e)));
      const score = (c, e) => pathHits(c, othersOf(e)) * 10 + (offCanvas(c) ? 5 : 0);
      // 1. which sides each arrow uses: facing sides, unless that line crosses another box — then
      //    an arc round the outside (over the top / under the bottom, or round the side)
      const plan = todo.map((e) => {
        if (e.from === e.to) return { e, loop: true };
        const A = rect(e.from), B = rect(e.to);
        const [sa, sb] = sidesFor(A, B, horizPref);
        const opts = [[sa, sb], ...(vertSide(sa) ? [['T', 'T'], ['B', 'B']] : [['R', 'R'], ['L', 'L']])];
        let best = null;
        for (const sides of opts) {
          const n = score(buildPath(A, B, sides[0], sides[1], 0.5, 0.5), e);
          if (!best || n < best.n) best = { sides, n };
          if (n === 0) break;
        }
        return { e, sides: best.sides };
      });
      // 2. ports: the ends sharing one side of one box spread along it, ordered by where the other end is
      const groups = new Map();
      plan.forEach((pl, i) => {
        if (pl.loop) return;
        for (const [end, id, side, other] of [['a', pl.e.from, pl.sides[0], pl.e.to], ['b', pl.e.to, pl.sides[1], pl.e.from]]) {
          const key = id + ':' + side;
          if (!groups.has(key)) groups.set(key, []);
          const o = rect(other);
          groups.get(key).push({ i, end, along: vertSide(side) ? o.y + o.h / 2 : o.x + o.w / 2 });
        }
      });
      for (const list of groups.values()) {
        list.sort((p, q) => p.along - q.along || p.i - q.i);
        list.forEach((g, j) => { plan[g.i][g.end === 'a' ? 'ta' : 'tb'] = (j + 1) / (list.length + 1); plan[g.i][g.end + 'n'] = list.length; });
      }
      // 3. the path, then its label chip
      const placedChips = [];
      for (const pl of plan) {
        const e = pl.e;
        const A = rect(e.from), B = rect(e.to);
        const eLife = life(e);
        let path;
        if (pl.loop) path = loopPath(A);
        else {
          const [sa, sb] = pl.sides;
          let ta = pl.ta, tb = pl.tb;
          // one arrow between two boxes that face each other: a straight line through the overlap
          if (sa !== sb && pl.an === 1 && pl.bn === 1) {
            const [lo, hi] = vertSide(sa) ? [Math.max(A.y, B.y), Math.min(A.y + A.h, B.y + B.h)] : [Math.max(A.x, B.x), Math.min(A.x + A.w, B.x + B.w)];
            if (hi - lo >= 36) {
              const m = (lo + hi) / 2;
              ta = vertSide(sa) ? (m - A.y) / A.h : (m - A.x) / A.w;
              tb = vertSide(sb) ? (m - B.y) / B.h : (m - B.x) / B.w;
            }
          }
          path = buildPath(A, B, sa, sb, ta, tb);
          // spread ports made it cross a box the centred line did not: keep the centred one
          const centred = buildPath(A, B, sa, sb, 0.5, 0.5);
          if (score(path, e) > score(centred, e)) path = centred;
        }
        e.path = pathString(path);
        const fields = ['path'];
        if (e.label) {
          const chip = placeChip(path, String(e.label), eLife, sceneBoxes, pills, placedChips, new Set([e.from, e.to]));
          e.lx = chip.x;
          e.ly = chip.y;
          fields.push('lx', 'ly');
          placedChips.push({ x: chip.x - chip.w / 2, y: chip.y - CHIP.h / 2, w: chip.w, h: CHIP.h, life: eLife });
        }
        mark(e, fields);
      }
    }

    // --- counters: a free spot, right side first
    if (sceneCounters.length) {
      const edgeObst = edges.filter((e) => inScene(e) && typeof e.path === 'string').flatMap((e) => {
        const nums = e.path.match(/-?\d+(\.\d+)?/g)?.map(Number) || [];
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
        const out = [];
        for (let i = 1; i < pts.length; i++) {
          for (let k = 0; k <= 8; k++) out.push({ x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k / 8 - 4, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k / 8 - 4, w: 8, h: 8, life: life(e) });
        }
        const chip = e.label && isNum(e.lx) && isNum(e.ly) ? [{ x: e.lx - chipWidth(String(e.label)) / 2, y: e.ly - CHIP.h / 2, w: chipWidth(String(e.label)), h: CHIP.h, life: life(e) }] : [];
        return [...out, ...chip];
      });
      const content = sceneBoxes.filter((b) => b.what !== 'counter');
      const cy = content.length ? (Math.min(...content.map((b) => b.y)) + Math.max(...content.map((b) => b.y + b.h))) / 2 : (REGION.y0 + REGION.y1) / 2;
      const obst = [...sceneBoxes, ...pills, ...edgeObst];
      for (const c of sceneCounters) {
        const z = counterSize(c);
        const cl = life(c);
        const busy = (x, y, m) => obst.reduce((n, o) => n + (overlapT(o.life, cl) && hit({ x, y, w: z.w, h: z.h }, o, m) ? 1 : 0), 0);
        let spot = null;
        const colX = REGION.x1 - z.w;
        // right column, scanning outward from the content's vertical middle
        for (let d = 0; d <= REGION.y1 - REGION.y0 && !spot; d += 10) {
          for (const y of d ? [cy - z.h / 2 - d, cy - z.h / 2 + d] : [cy - z.h / 2]) {
            if (y < REGION.y0 || y + z.h > REGION.y1) continue;
            if (!busy(colX, y, 20)) { spot = { x: colX, y }; break; }
          }
        }
        // anywhere: right first, then near the middle height
        if (!spot) {
          let bestS = Infinity;
          for (let x = REGION.x1 - z.w; x >= REGION.x0; x -= 20)
            for (let y = REGION.y0; y + z.h <= REGION.y1; y += 20) {
              if (busy(x, y, 16)) continue;
              const s = (REGION.x1 - z.w - x) + 0.4 * Math.abs(y + z.h / 2 - cy);
              if (s < bestS) { bestS = s; spot = { x, y }; }
            }
        }
        if (!spot) { spot = { x: colX, y: clamp(cy - z.h / 2, REGION.y0, REGION.y1 - z.h) }; report.push(`counter ${c.id}: no free spot — placed over other content`); }
        c.x = r0(spot.x);
        c.y = r0(spot.y);
        mark(c, ['x', 'y']);
        const b = { id: c.id, what: 'counter', life: cl, x: c.x, y: c.y, ...z };
        sceneBoxes.push(b);
        obst.push(b);
      }
    }
  }
  return spec;
}

// the label chip: beside the arrow's middle, off every box (its own two included, if possible),
// off other chips and status pills, on canvas
function placeChip(path, label, eLife, boxes, pills, chips, attached) {
  const cw = chipWidth(label);
  const ch = CHIP.h;
  const sp = samplePath(path, 48);
  let best = null;
  for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
    const q = sp.at(t);
    const n = { x: -q.ty, y: q.tx };
    const clear = Math.abs(n.x) * (cw / 2) + Math.abs(n.y) * (ch / 2) + 8;
    const up = n.y < 0 || (Math.abs(n.y) < 1e-6 && n.x > 0) ? 1 : -1; // above (or right of) the line first
    for (const off of [up * clear, -up * clear, 0]) {
      const cx = q.x + n.x * off, cy = q.y + n.y * off;
      const r = { x: cx - cw / 2, y: cy - ch / 2, w: cw, h: ch };
      let score = 0;
      if (r.x < 6 || r.x + cw > W - 6 || r.y < 146 || r.y + ch > CAPTION_TOP - 4) score += 1000;
      for (const b of boxes) if (overlapT(b.life, eLife) && hit(r, b, 4)) score += attached.has(b.id) ? 30 : 300;
      for (const c of chips) if (overlapT(c.life, eLife) && hit(r, c, 6)) score += 60;
      for (const p of pills) if (overlapT(p.life, eLife) && hit(r, p, 4)) score += 20;
      if (off === 0) score += 2; // on the line only when nothing beside it is free
      if (!best || score < best.score) best = { x: r0(cx), y: r0(cy), w: cw, score };
      if (score === 0) return best;
    }
  }
  return best;
}

// edges drawn with an explicit path but no from/to: name the panels its two ends sit on (the
// nearest panel on screen at the edge's beat, within 60 px). For spec "layout": "auto" and for
// turning a hand-placed spec into an auto-laid one.
export function inferEdgeEnds(input, { inPlace = false } = {}) {
  const spec = inPlace ? input : clone(input);
  const T = timeline(spec);
  const panels = (spec.panels || []).filter((p) => p && isNum(p.x) && isNum(p.y) && isNum(p.w) && isNum(p.h) && Number.isInteger(p.beat));
  for (const e of spec.edges || []) {
    if (!e || typeof e.path !== 'string' || (typeof e.from === 'string' && typeof e.to === 'string') || !Number.isInteger(e.beat)) continue;
    const nums = e.path.match(/-?\d+(\.\d+)?/g)?.map(Number) || [];
    if (nums.length < 4) continue;
    const el = T.lifetime(e);
    const near = (x, y) => {
      let best = null;
      for (const p of panels) {
        const pl = T.lifetime(p);
        if (!(pl[0] <= e.beat && pl[1] > e.beat) || !overlapT(pl, el)) continue;
        const d = Math.hypot(Math.max(p.x - x, 0, x - (p.x + p.w)), Math.max(p.y - y, 0, y - (p.y + p.h)));
        if (d <= 60 && (!best || d < best.d)) best = { d, id: p.id };
      }
      return best?.id;
    };
    const from = near(nums[0], nums[1]);
    const to = near(nums[nums.length - 2], nums[nums.length - 1]);
    if (from && to) { e.from = from; e.to = to; }
  }
  return spec;
}

// ---------- CLI
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) { console.error('usage: node layout.mjs specs/x.json [--out laid.json | --write]'); process.exit(1); }
  const report = [];
  const out = layoutSpec(JSON.parse(fs.readFileSync(file, 'utf8')), { report });
  for (const r of report) console.error('[layout] ' + r);
  const i = process.argv.indexOf('--out');
  const dest = process.argv.includes('--write') ? file : i > 0 ? process.argv[i + 1] : null;
  if (dest) { fs.writeFileSync(dest, JSON.stringify(out, null, 2)); console.log(`[layout] ${file} → ${dest} (engine ${layoutEngine()})`); }
  else process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}
