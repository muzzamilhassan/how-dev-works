import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { icons as LUCIDE } from "lucide-react";
import { MONO, SANS } from "../fonts";
import { cueFrame, clamp01, easeInOut, easeOut, phraseStarts, pop, type Beat } from "./cues";
import { captionWords } from "../DiagramExplainer";
import { nodeBox, PANEL, SHORT_STAGE, SIZES, STAGE, setStage, sx, sy, type Box } from "./layout";

// FlowExplainer (spec kind "flow"): the new long-video template (Jan 2027), built from the study
// of a top explainer (research_notes/2027-01-reference-video-analysis.md).
//
// A FIXED FRAME that never cuts: chapter label, numbered concept badge + title (top left), concept
// counter + progress bar (top right), KEY POINTS panel filling row by row (right), channel mark.
// A STAGE where a diagram is built word by word: every item appears / draws / moves on the word
// that names it (cues: { b: beat, at: "phrase", do, id }). Scenes cross-fade at step boundaries;
// there are no hard cuts. White grid paper; colour carries meaning like the reference (devices blue,
// servers purple, caches orange, queues pink, security/success green, failure red), one accent per
// chapter for the frame; subtitles in our own style (a dark phrase chip, not a full-width bar).

export type FlowItem = { id: string; type: string; [k: string]: any };
export type FlowCue = { b: number; at?: string; do: string; id?: string; [k: string]: any };
export type FlowScene = { b: number; items: FlowItem[]; cues: FlowCue[]; focus?: boolean }; // focus: full-screen zoom, panels hidden
export type FlowKey = { t: string; sub?: string; b: number; at?: string; color?: string };
export type FlowConcept = { n: number; title: string; b: number; keys?: FlowKey[]; scenes: FlowScene[] };
export type FlowSpec = {
  id: string; kind: "flow" | "flow-short"; title: string; voice?: string;
  subStyle?: "pop" | "marker" | "karaoke" | "caps"; // Shorts: the subtitle design
  chapter: { n: number; label: string; tag?: string }; // tag (e.g. "DATABASES") replaces "CHAPTER n" in the frame
  total?: number; // concepts in the series (counter "n / total"); default: this video's
  intro?: { b: number };
  subtitles?: boolean; // default on
  beats: { text: string }[];
  concepts: FlowConcept[];
  tailMs?: number;
};
// still: a thumbnail frame — the stage only (no frame, key points, subtitles or audio)
export type FlowProps = { spec: FlowSpec; beats: Beat[]; totalMs: number; fps: number; still?: boolean };

// ---------- design tokens (ours: white grid paper, one accent)
export const C = {
  BG: "#ffffff", GRID: "#eef1f6", INK: "#0f172a", SUB: "#64748b", FAINT: "#94a3b8", LINE: "#e2e8f0",
  A: "#2563eb", A2: "#1d4ed8", TINT: "#2563eb14", TINT2: "#2563eb26", CARD: "#ffffff",
};
export const SHADOW = "0 18px 44px #0f172a12, 0 2px 8px #0f172a0d";
// colour carries meaning (as in the reference): one palette, named in specs ("color": "purple")
export const PAL: Record<string, string> = {
  blue: "#2563eb", purple: "#7c5cfa", teal: "#14b8a6", green: "#22c55e", orange: "#f59e0b", pink: "#ec4899", red: "#ef4444", ink: "#0f172a",
};
export const PAL_NAMES = Object.keys(PAL);
export const CHAPTER_COLORS = ["blue", "purple", "teal", "orange", "green", "pink"];
export const KEY_CYCLE = ["blue", "purple", "teal", "orange", "green"];
export const hexA = (hex: string, a: number) => hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");
const ICON_COLOR: [RegExp, string][] = [
  [/^(smartphone|laptop|monitor|globe|user|users|tablet|app-window|monitor-smartphone|mouse-pointer|chrome|key-round)$/, "blue"],
  [/^(server|cpu|database|cloud|layers|network|hard-drive|container|boxes|box)$/, "purple"],
  [/^(zap|gauge|timer|flame|rocket|hourglass|memory-stick)$/, "orange"],
  [/^(mail|inbox|list|bell|message-square|send|radio|rss|list-ordered)$/, "pink"],
  [/^(shield|shield-check|lock|key|check|badge-check|fingerprint)$/, "green"],
  [/^(triangle-alert|alert-triangle|bug|octagon-x|x-octagon|skull|ban|siren)$/, "red"],
  [/^(git-branch|workflow|split|shuffle|scale|scale-3d|route|map)$/, "teal"],
];
// an item's colour: its own "color", else by its icon / type, else the chapter accent
const colorOf = (it: FlowItem | undefined, ca: string): string => {
  if (!it) return ca;
  if (it.color && PAL[it.color]) return PAL[it.color];
  if (it.type === "db") return PAL.purple;
  const icon = String(it.icon ?? "");
  for (const [re, c] of ICON_COLOR) if (re.test(icon)) return PAL[c];
  return ca;
};
const FADE = 12; // frames a finished scene takes to fade out


export const Icon: React.FC<{ name?: string; size: number; color?: string; stroke?: number }> = ({ name, size, color = "#fff", stroke = 2.2 }) => {
  const key = String(name ?? "circle").split(/[-_\s]/).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  const Cmp = (LUCIDE as Record<string, React.FC<any>>)[key] ?? (LUCIDE as Record<string, React.FC<any>>).Circle;
  return <Cmp size={size} color={color} strokeWidth={stroke} />;
};

// where the line from the centre of a toward p leaves box a (+ gap)
const exitPoint = (a: Box, px: number, py: number, gap = 14) => {
  const dx = px - a.cx, dy = py - a.cy;
  const sx2 = dx === 0 ? Infinity : (a.w / 2 + gap) / Math.abs(dx);
  const sy2 = dy === 0 ? Infinity : (a.h / 2 + gap) / Math.abs(dy);
  const k = Math.min(sx2, sy2);
  return { x: a.cx + dx * k, y: a.cy + dy * k };
};

// one-line text that must fit a width: the font shrinks (never grows) to fit
const fitFont = (text: string, maxW: number, base: number, mono = false) =>
  Math.max(14, Math.min(base, maxW / Math.max(1, String(text ?? "").length * (mono ? 0.61 : 0.56))));

// ---------- per-item timeline, from the scene's cues
type Ev = { f: number; cue: FlowCue };
type Ctx = { f: number; fps: number; evs: (id: string) => Ev[]; items: Map<string, FlowItem>; fade: number; ca: string };
const firstF = (evs: Ev[], kinds?: string[]) => { const e = evs.find((x) => !kinds || kinds.includes(x.cue.do)); return e ? e.f : Infinity; };
const lastOf = (evs: Ev[], kind: string, f: number) => { let r: Ev | undefined; for (const e of evs) if (e.cue.do === kind && e.f <= f) r = e; return r; };
const enterT = (ctx: Ctx, id: string, dur = 11) => {
  const evs = ctx.evs(id);
  const f0 = firstF(evs, ["in", "draw", "morph", "type", "count"]);
  if (ctx.f < f0) return 0;
  const out = lastOf(evs, "out", ctx.f);
  const t = clamp01((ctx.f - f0) / dur);
  return out ? t * (1 - clamp01((ctx.f - out.f) / 10)) : t;
};

// "set" cues change an item's text on a word (version 4 → version 5); returns the text now and a
// 0→1 flip progress for the change
const textNow = (it: FlowItem, ctx: Ctx, base: string) => {
  const e = lastOf(ctx.evs(it.id), "set", ctx.f);
  return e && typeof e.cue.text === "string" ? { text: e.cue.text as string, flip: clamp01((ctx.f - e.f) / 10) } : { text: base, flip: 1 };
};

// ---------- stage items
const Node: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id);
  if (t <= 0) return null;
  const evs = ctx.evs(it.id);
  const b = nodeBox(it);
  const s = SIZES[it.size ?? "md"] ?? SIZES.md;
  const k = pop(t);
  const ghost = it.type === "ghost";
  const morph = lastOf(evs, "morph", ctx.f);
  const mt = morph ? easeOut((ctx.f - morph.f) / 12) : 0;
  const mark = lastOf(evs, "mark", ctx.f);
  const markT = mark ? pop((ctx.f - mark.f) / 10) : 0;
  const bad = mark?.cue.mark === "bad";
  const hl = lastOf(evs, "hl", ctx.f);
  const hlT = hl ? clamp01((ctx.f - hl.f) / 8) : 0;
  const pulses = evs.filter((e) => e.cue.do === "pulse" && ctx.f >= e.f && ctx.f < e.f + 28);
  const realOpacity = ghost ? mt : 1;
  const col = colorOf(it, ctx.ca);
  const tileCol = bad ? PAL.red : col;
  return (
    <div style={{ position: "absolute", left: b.cx - b.w / 2, top: b.cy - b.h / 2, width: b.w, height: b.h, opacity: Math.min(1, t * 1.6),
      transform: `translateY(${(1 - easeOut(t)) * 18}px) scale(${0.86 + 0.14 * k})` }}>
      {/* ghost: dashed outline with a "?", until the narrator names it */}
      {ghost ? (
        <div style={{ position: "absolute", inset: 0, borderRadius: 24, border: `4px dashed ${C.FAINT}`, opacity: 1 - mt,
          display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontWeight: 900, fontSize: 96, color: C.FAINT }}>?</div>
      ) : null}
      <div style={{ position: "absolute", inset: 0, borderRadius: 24, background: bad ? "#fff5f5" : C.CARD, boxShadow: SHADOW, opacity: realOpacity,
        border: `${2 + hlT}px solid ${bad ? hexA(PAL.red, 0.5) : hlT > 0 ? col : C.LINE}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8 }}>
        <div style={{ position: "relative", width: s.tile, height: s.tile, borderRadius: s.tile * 0.27, background: tileCol, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 8px 18px ${hexA(tileCol, 0.3)}` }}>
          <Icon name={it.icon} size={s.tile * 0.52} />
          {pulses.map((p, i) => {
            const pt = (ctx.f - p.f) / 28;
            return <div key={i} style={{ position: "absolute", left: -8 - pt * 40, top: -8 - pt * 40, right: -8 - pt * 40, bottom: -8 - pt * 40, borderRadius: 999, border: `4px solid ${col}`, opacity: 1 - pt }} />;
          })}
        </div>
        <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: fitFont(it.title, b.w - 24, s.title), color: bad ? PAL.red : C.INK, lineHeight: 1.05, textAlign: "center", padding: "0 10px", whiteSpace: "nowrap" }}>{it.title}</div>
        {it.sub ? <div style={{ fontFamily: SANS, fontWeight: 600, fontSize: fitFont(it.sub, b.w - 24, s.sub), color: C.SUB, textAlign: "center", whiteSpace: "nowrap" }}>{it.sub}</div> : null}
      </div>
      {mark ? (
        <div style={{ position: "absolute", right: -18, top: -18, width: 50, height: 50, borderRadius: 25, background: bad ? PAL.red : PAL.green, boxShadow: "0 0 0 6px #fff",
          display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${markT})` }}>
          <Icon name={bad ? "x" : "check"} size={30} stroke={3.2} />
        </div>
      ) : null}
    </div>
  );
};

const Db: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id);
  if (t <= 0) return null;
  const b = nodeBox(it);
  const k = pop(t);
  const mark = lastOf(ctx.evs(it.id), "mark", ctx.f);
  const col = mark?.cue.mark === "bad" ? PAL.red : colorOf(it, ctx.ca);
  const markT = mark ? pop((ctx.f - mark.f) / 10) : 0;
  return (
    <div style={{ position: "absolute", left: b.cx - b.w / 2, top: b.cy - b.h / 2, width: b.w, height: b.h, opacity: Math.min(1, t * 1.6), transform: `translateY(${(1 - easeOut(t)) * 18}px) scale(${0.86 + 0.14 * k})` }}>
      <svg width={b.w} height={b.h - 34} viewBox="0 0 150 136" style={{ filter: `drop-shadow(0 14px 22px ${hexA(col, 0.25)})` }}>
        <path d="M8 22 V110 A67 18 0 0 0 142 110 V22" fill={col} />
        <ellipse cx="75" cy="22" rx="67" ry="18" fill={col} />
        <ellipse cx="75" cy="22" rx="67" ry="18" fill="#ffffff40" />
        <path d="M8 66 A67 18 0 0 0 142 66" stroke="#ffffff55" strokeWidth="3" fill="none" />
      </svg>
      <div style={{ position: "absolute", left: 0, right: 0, top: 58, textAlign: "center", fontFamily: SANS, fontWeight: 900, fontSize: 30, color: "#fff" }}>{it.title ?? "DB"}</div>
      {it.sub ? <div style={{ position: "absolute", left: -40, right: -40, bottom: 0, textAlign: "center", fontFamily: SANS, fontWeight: 700, fontSize: 22, color: C.SUB }}>{it.sub}</div> : null}
      {mark ? (
        <div style={{ position: "absolute", right: -6, top: -4, width: 46, height: 46, borderRadius: 23, background: mark.cue.mark === "bad" ? PAL.red : PAL.green, boxShadow: "0 0 0 6px #fff",
          display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${markT})` }}><Icon name={mark.cue.mark === "bad" ? "x" : "check"} size={28} stroke={3.2} /></div>
      ) : null}
    </div>
  );
};

// edge: draws from → to on "draw"; packets on "send" (optionally carrying a chip); "flow" keeps dots moving
const Edge: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const evs = ctx.evs(it.id);
  const d0 = firstF(evs, ["draw", "in"]);
  if (ctx.f < d0) return null;
  const A = ctx.items.get(it.from), B = ctx.items.get(it.to);
  if (!A || !B) return null;
  const a = nodeBox(A), b = nodeBox(B);
  const off = it.offset ?? 0;
  // perpendicular offset for a parallel return line
  const ang = Math.atan2(b.cy - a.cy, b.cx - a.cx);
  const ox = -Math.sin(ang) * off, oy = Math.cos(ang) * off;
  const p1 = exitPoint({ ...a, cx: a.cx + ox, cy: a.cy + oy }, b.cx + ox, b.cy + oy, it.gap ?? 16);
  const p2 = exitPoint({ ...b, cx: b.cx + ox, cy: b.cy + oy }, a.cx + ox, a.cy + oy, it.gap ?? 16);
  const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const out = lastOf(evs, "out", ctx.f);
  const vis = out ? 1 - clamp01((ctx.f - out.f) / 10) : 1;
  const p = easeInOut((ctx.f - d0) / (it.drawFrames ?? 16));
  const ex = p1.x + (p2.x - p1.x) * p, ey = p1.y + (p2.y - p1.y) * p;
  const at = (t: number) => ({ x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t });
  const dash = it.dashed ? "12 10" : undefined;
  // a named colour; a dashed line is a response (green); else the colour of where it starts
  const col = it.color && PAL[it.color] ? PAL[it.color] : it.dashed ? PAL.green : colorOf(A, ctx.ca);
  const head = p > 0.8 ? clamp01((p - 0.8) / 0.2) : 0;
  const ux = Math.cos(ang), uy = Math.sin(ang);
  // label sits above a horizontal line, right of a vertical one
  const mid = at(0.5);
  const horiz = Math.abs(ux) > 0.5;
  const lx = mid.x + (horiz ? 0 : 30) + (it.labelDx ?? 0), ly = mid.y + (horiz ? -34 : 0) + (it.labelDy ?? 0);
  const sends = evs.filter((e) => e.cue.do === "send" && ctx.f >= e.f);
  const flow = lastOf(evs, "flow", ctx.f);
  const dots: { x: number; y: number; r: number; o: number; chip?: string }[] = [];
  for (const s of sends) {
    const dur = s.cue.dur ?? 24;
    const tt = (ctx.f - s.f) / dur;
    if (tt > 1.25) continue;
    const q = easeInOut(Math.min(1, tt));
    const pos = at(s.cue.back ? 1 - q : q);
    dots.push({ ...pos, r: 11, o: tt > 1 ? 1 - (tt - 1) / 0.25 : 1, chip: s.cue.text });
  }
  if (flow) {
    for (let k = 0; k < 3; k++) {
      const tt = (((ctx.f - flow.f) / 46 + k / 3) % 1 + 1) % 1;
      if (ctx.f - flow.f < k * 15) continue;
      const pos = at(flow.cue.back ? 1 - tt : tt);
      dots.push({ ...pos, r: 7, o: Math.sin(tt * Math.PI) * 0.9 });
    }
  }
  return (
    <div style={{ position: "absolute", inset: 0, opacity: vis }}>
      <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
        <line x1={p1.x} y1={p1.y} x2={ex} y2={ey} stroke={col} strokeWidth={5} strokeLinecap="round" strokeDasharray={dash} />
        {head > 0 && !it.noHead ? (
          <polygon points={`${p2.x},${p2.y} ${p2.x - ux * 22 - uy * 12},${p2.y - uy * 22 + ux * 12} ${p2.x - ux * 22 + uy * 12},${p2.y - uy * 22 - ux * 12}`} fill={col} opacity={head} />
        ) : null}
        {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={col} stroke="#fff" strokeWidth={4} opacity={d.o} />)}
      </svg>
      {it.label ? (
        <div style={{ position: "absolute", left: lx, top: ly, transform: `translate(${horiz ? "-50%" : "0"}, -50%)`, opacity: clamp01((p - 0.5) / 0.4),
          fontFamily: MONO, fontWeight: 700, fontSize: 26, color: col, whiteSpace: "nowrap" }}>{it.label}</div>
      ) : null}
      {dots.filter((d) => d.chip).map((d, i) => (
        <div key={i} style={{ position: "absolute", left: d.x, top: d.y - 44, transform: "translate(-50%, -50%)", opacity: d.o, background: C.INK, color: "#fff",
          fontFamily: MONO, fontWeight: 700, fontSize: 21, padding: "6px 12px", borderRadius: 10, whiteSpace: "nowrap" }}>{d.chip}</div>
      ))}
    </div>
  );
};

// tag: outlined (or solid) caps label under / above a node
const Tag: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id, 9);
  if (t <= 0) return null;
  const on = ctx.items.get(it.on);
  const b = on ? nodeBox(on) : { cx: sx(it.x), cy: sy(it.y), w: 0, h: 0 };
  const pos = it.pos ?? "below";
  const y = pos === "above" ? b.cy - b.h / 2 - 36 : pos === "below" ? b.cy + b.h / 2 + 36 + (it.row ?? 0) * 50 : b.cy;
  const x = pos === "right" ? b.cx + b.w / 2 + 24 : b.cx;
  const solid = !!it.solid;
  const col = it.color && PAL[it.color] ? PAL[it.color] : colorOf(on, ctx.ca);
  return (
    <div style={{ position: "absolute", left: x, top: y, transform: `translate(${pos === "right" ? "0" : "-50%"}, -50%) scale(${pop(t)})`, opacity: Math.min(1, t * 2),
      fontFamily: MONO, fontWeight: 700, fontSize: it.size ?? 22, letterSpacing: it.caps === false ? 0 : 1.5, textTransform: it.caps === false ? "none" : "uppercase",
      padding: "6px 16px", borderRadius: 999, whiteSpace: "nowrap", color: solid ? "#fff" : col, background: solid ? col : "#fff", border: `2.5px solid ${col}` }}>{it.text}</div>
  );
};

// pill: a solid rounded label anywhere on the stage (verbs on arrows, recap phrases)
const Pill: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id, 9);
  if (t <= 0) return null;
  const soft = it.tone === "soft";
  const col = it.color && PAL[it.color] ? PAL[it.color] : ctx.ca;
  return (
    <div style={{ position: "absolute", left: sx(it.x), top: sy(it.y), transform: `translate(-50%, -50%) scale(${pop(t)})`, opacity: Math.min(1, t * 2),
      fontFamily: SANS, fontWeight: 800, fontSize: it.size ?? 28, padding: "10px 24px", borderRadius: 999, whiteSpace: "nowrap",
      color: soft ? col : "#fff", background: soft ? hexA(col, 0.15) : col, boxShadow: soft ? "none" : `0 10px 24px ${hexA(col, 0.3)}` }}>{it.text}</div>
  );
};

// counter: an icon chip whose number rolls to each "count" cue's value
const Counter: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id, 9);
  if (t <= 0) return null;
  const evs = ctx.evs(it.id).filter((e) => e.cue.do === "count");
  let v = it.value ?? 0;
  for (const e of evs) {
    if (ctx.f < e.f) break;
    const dur = e.cue.dur ?? 22;
    v = v + (e.cue.to - v) * easeOut((ctx.f - e.f) / dur);
  }
  const txt = String(it.fmt ?? "{}").replace("{}", Math.round(v).toLocaleString("en-US"));
  const col = it.color && PAL[it.color] ? PAL[it.color] : ctx.ca;
  return (
    <div style={{ position: "absolute", left: sx(it.x), top: sy(it.y), transform: `translate(-50%, -50%) scale(${pop(t)})`, opacity: Math.min(1, t * 2),
      display: "flex", alignItems: "center", gap: 12, padding: "12px 24px", borderRadius: 999, background: "#fff", border: `2.5px solid ${col}`, boxShadow: SHADOW, whiteSpace: "nowrap" }}>
      <Icon name={it.icon ?? "timer"} size={30} color={col} />
      <span style={{ fontFamily: MONO, fontWeight: 800, fontSize: it.size ?? 34, color: col, minWidth: it.minW ?? 0 }}>{txt}</span>
      {it.label ? <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 22, color: C.SUB }}>{it.label}</span> : null}
    </div>
  );
};

// checklist under a node: each "check" cue (n) ticks one line
const Checklist: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const evs = ctx.evs(it.id).filter((e) => e.cue.do === "check" && ctx.f >= e.f);
  if (!evs.length) return null;
  const on = ctx.items.get(it.on);
  const b = on ? nodeBox(on) : { cx: sx(it.x), cy: sy(it.y) - 20, w: 0, h: 0 };
  return (
    <div style={{ position: "absolute", left: b.cx - 150, top: b.cy + b.h / 2 + 26, width: 300 }}>
      {(it.items as string[]).map((txt, n) => {
        const e = evs.find((x) => x.cue.n === n);
        if (!e) return null;
        const tt = clamp01((ctx.f - e.f) / 9);
        return (
          <div key={n} style={{ display: "flex", alignItems: "center", gap: 12, height: 44, opacity: tt, transform: `translateX(${(1 - easeOut(tt)) * -14}px)` }}>
            <div style={{ width: 30, height: 30, borderRadius: 15, background: PAL.green, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${pop(tt)})` }}><Icon name="check" size={19} stroke={3.4} /></div>
            <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: 25, color: C.INK }}>{txt}</span>
          </div>
        );
      })}
    </div>
  );
};

// typer: an address bar that types its text on "type"
const Typer: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id, 9);
  if (t <= 0) return null;
  const ty = lastOf(ctx.evs(it.id), "type", ctx.f);
  const n = ty ? Math.floor((ctx.f - ty.f) / (ty.cue.speed ?? 2.4)) : 0;
  const text = String(it.text).slice(0, n);
  const b = nodeBox(it);
  const caret = Math.floor(ctx.f / 15) % 2 === 0 || n < String(it.text).length;
  return (
    <div style={{ position: "absolute", left: b.cx - b.w / 2, top: b.cy - b.h / 2, width: b.w, height: b.h, opacity: Math.min(1, t * 1.6), transform: `scale(${0.9 + 0.1 * pop(t)})`,
      borderRadius: 999, background: "#fff", border: `2px solid ${C.LINE}`, boxShadow: SHADOW, display: "flex", alignItems: "center", gap: 16, padding: "0 30px", boxSizing: "border-box" }}>
      <Icon name={it.icon ?? "globe"} size={32} color={C.SUB} />
      <span style={{ fontFamily: MONO, fontWeight: 700, fontSize: fitFont(String(it.text), b.w - 120, 38, true), color: C.INK, whiteSpace: "nowrap" }}>{text}</span>
      <span style={{ width: 4, height: 40, background: ctx.ca, opacity: caret ? 1 : 0, marginLeft: -10 }} />
    </div>
  );
};

// chip: a big value card (an IP address, "8,200 ms") with an optional caption tag
const Chip: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id);
  if (t <= 0) return null;
  const b = nodeBox(it);
  const soft = it.tone === "soft";
  const col = it.color && PAL[it.color] ? PAL[it.color] : ctx.ca;
  const { text, flip } = textNow(it, ctx, String(it.text));
  return (
    <div style={{ position: "absolute", left: b.cx - b.w / 2, top: b.cy - b.h / 2, width: b.w, height: b.h, opacity: Math.min(1, t * 1.6), transform: `scale(${(0.86 + 0.14 * pop(t)) * (flip < 1 ? 1 + 0.08 * Math.sin(flip * Math.PI) : 1)})`,
      borderRadius: 20, background: soft ? "#fff" : col, border: soft ? `2px solid ${flip < 1 ? col : C.LINE}` : "none", boxShadow: soft ? SHADOW : `0 16px 36px ${hexA(col, 0.3)}`,
      display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontWeight: 800, fontSize: fitFont(text, b.w - 44, it.size ?? 40, true), whiteSpace: "nowrap", color: soft ? C.INK : "#fff" }}>
      <span style={{ display: "inline-block", transform: `translateY(${(1 - easeOut(flip)) * 14}px)`, opacity: 0.3 + 0.7 * flip }}>{text}</span>
    </div>
  );
};

// ring: small client icons fanned around a centre node; "mark" ripples a ✓ across them
const Ring: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const evs = ctx.evs(it.id);
  const f0 = firstF(evs, ["in"]);
  if (ctx.f < f0) return null;
  const c = ctx.items.get(it.center);
  const cb = c ? nodeBox(c) : { cx: sx(50), cy: sy(50), w: 0, h: 0 };
  const n = it.n ?? 10, rx = it.rx ?? 430, ry = it.ry ?? 270;
  const mark = lastOf(evs, "mark", ctx.f);
  const ico = (it.icons as string[]) ?? ["user", "laptop", "smartphone"];
  const col = it.color && PAL[it.color] ? PAL[it.color] : PAL.blue;
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0 }}>
        {Array.from({ length: n }, (_, i) => {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          const t = clamp01((ctx.f - f0 - i * 2) / 10);
          return <line key={i} x1={cb.cx} y1={cb.cy} x2={cb.cx + Math.cos(a) * rx * t} y2={cb.cy + Math.sin(a) * ry * t} stroke={C.LINE} strokeWidth={3} />;
        })}
        {it.flow ? Array.from({ length: n }, (_, i) => {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          const tt = (((ctx.f - f0) / 50 + i * 0.37) % 1 + 1) % 1;
          return <circle key={i} cx={cb.cx + Math.cos(a) * rx * tt} cy={cb.cy + Math.sin(a) * ry * tt} r={6} fill={col} opacity={Math.sin(tt * Math.PI) * 0.8} />;
        }) : null}
      </svg>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        const t = clamp01((ctx.f - f0 - i * 2) / 10);
        const mt = mark ? pop((ctx.f - mark.f - i * 2) / 9) : 0;
        return (
          <div key={i} style={{ position: "absolute", left: cb.cx + Math.cos(a) * rx - 34, top: cb.cy + Math.sin(a) * ry - 34, width: 68, height: 68, borderRadius: 34, background: col,
            display: "flex", alignItems: "center", justifyContent: "center", opacity: t, transform: `scale(${pop(t)})`, boxShadow: `0 8px 18px ${hexA(col, 0.3)}` }}>
            <Icon name={ico[i % ico.length]} size={34} />
            {mt > 0 ? <div style={{ position: "absolute", right: -10, top: -10, width: 30, height: 30, borderRadius: 15, background: "#fff", border: `3px solid ${PAL.green}`, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${mt})` }}><Icon name="check" size={17} color={PAL.green} stroke={3.6} /></div> : null}
          </div>
        );
      })}
    </div>
  );
};

// box: a labelled container (data center, region, "your network")
const BoxItem: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id, 12);
  if (t <= 0) return null;
  const b = nodeBox(it);
  return (
    <div style={{ position: "absolute", left: b.cx - b.w / 2, top: b.cy - b.h / 2, width: b.w, height: b.h, opacity: t, transform: `scale(${0.97 + 0.03 * easeOut(t)})`,
      borderRadius: 30, background: "#f8fafcd9", border: `2.5px solid ${C.LINE}` }}>
      <div style={{ position: "absolute", left: 28, top: 20, fontFamily: MONO, fontWeight: 700, fontSize: 22, letterSpacing: 2, color: C.SUB }}>{String(it.label).toUpperCase()}</div>
    </div>
  );
};

// screen: a phone mockup whose UI draws in line by line on "draw"
const Screen: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id);
  if (t <= 0) return null;
  const dr = lastOf(ctx.evs(it.id), "draw", ctx.f);
  const W = 230, H = 420;
  const bars = [{ w: 0.55, h: 26, c: PAL.blue }, { w: 0.8, h: 14, c: C.LINE }, { w: 0.65, h: 14, c: C.LINE }, { w: 0.7, h: 40, c: hexA(PAL.teal, 0.8) }, { w: 0.5, h: 14, c: C.LINE }, { w: 0.75, h: 14, c: C.LINE }];
  return (
    <div style={{ position: "absolute", left: sx(it.x) - W / 2, top: sy(it.y) - H / 2, width: W, height: H, borderRadius: 38, background: "#fff", border: `10px solid ${C.INK}`,
      boxShadow: SHADOW, opacity: Math.min(1, t * 1.6), transform: `translateY(${(1 - easeOut(t)) * 20}px)`, boxSizing: "border-box", padding: "34px 20px" }}>
      {bars.map((bar, i) => {
        const bt = dr ? clamp01((ctx.f - dr.f - i * 5) / 10) : 0;
        return <div key={i} style={{ width: `${bar.w * 100 * easeOut(bt)}%`, height: bar.h, borderRadius: 7, background: bar.c, marginBottom: 18, opacity: bt }} />;
      })}
    </div>
  );
};

// lookup table (name → value), rows light up on "hl" (row)
const Lookup: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id);
  if (t <= 0) return null;
  const evs = ctx.evs(it.id);
  const hl = lastOf(evs, "hl", ctx.f);
  const rows = it.rows as string[][];
  const W = it.w ?? 760;
  const longest = Math.max(...rows.flat().map((v) => String(v).length), 4);
  const cellFont = fitFont("x".repeat(longest), W / 2 - 80, 32, true);
  return (
    <div style={{ position: "absolute", left: sx(it.x) - W / 2, top: sy(it.y) - (70 + rows.length * 78) / 2, width: W, borderRadius: 26, background: "#fff", border: `2px solid ${C.LINE}`,
      boxShadow: SHADOW, opacity: Math.min(1, t * 1.6), transform: `translateY(${(1 - easeOut(t)) * 18}px)`, overflow: "hidden" }}>
      <div style={{ display: "flex", height: 70, alignItems: "center", background: "#f8fafc", borderBottom: `2px solid ${C.LINE}`, fontFamily: MONO, fontSize: 24, color: C.SUB, letterSpacing: 1.5 }}>
        <div style={{ width: "50%", paddingLeft: 34 }}>{(it.head ?? ["NAME", "ADDRESS"])[0]}</div><div style={{ paddingLeft: 34 }}>{(it.head ?? ["NAME", "ADDRESS"])[1]}</div>
      </div>
      {rows.map((r, i) => {
        const rt = clamp01((ctx.f - firstF(evs) - 6 - i * 4) / 9);
        const on = hl && hl.cue.row === i;
        const onT = on ? clamp01((ctx.f - hl!.f) / 8) : 0;
        const right = on && hl!.cue.part === "value";
        return (
          <div key={i} style={{ display: "flex", height: 78, alignItems: "center", opacity: rt, background: onT ? hexA(ctx.ca, 0.08 * onT) : "transparent", fontFamily: MONO, fontSize: cellFont, fontWeight: 700, whiteSpace: "nowrap" }}>
            <div style={{ width: "50%", paddingLeft: 34, color: on && !right ? ctx.ca : C.INK }}>{r[0]}</div>
            <div style={{ paddingLeft: 34, color: on && right ? PAL.green : C.INK, display: "flex", alignItems: "center", gap: 14 }}>
              {on ? <Icon name="arrow-right" size={28} color={PAL.green} /> : null}{r[1]}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// chips grid: faint values popping in one after another (e.g. many IP addresses)
const ChipsGrid: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const f0 = firstF(ctx.evs(it.id), ["in"]);
  if (ctx.f < f0) return null;
  const list = it.list as string[];
  const cols = it.cols ?? 4;
  return (
    <div style={{ position: "absolute", left: sx(it.x), top: sy(it.y), transform: "translate(-50%, 0)", display: "grid", gridTemplateColumns: `repeat(${cols}, auto)`, gap: 18 }}>
      {list.map((v, i) => {
        const t = clamp01((ctx.f - f0 - i * 3) / 9);
        return <div key={i} style={{ opacity: t * 0.9, transform: `scale(${pop(t)})`, fontFamily: MONO, fontWeight: 700, fontSize: 24, color: C.SUB, background: "#fff", border: `2px solid ${C.LINE}`, borderRadius: 12, padding: "10px 18px" }}>{v}</div>;
      })}
    </div>
  );
};

// tile: a big icon tile with a caption (recap trios)
const Tile: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id);
  if (t <= 0) return null;
  const col = colorOf(it, ctx.ca);
  return (
    <div style={{ position: "absolute", left: sx(it.x) - 80, top: sy(it.y) - 80, width: 160, height: 160, borderRadius: 40, background: col, boxShadow: `0 20px 40px ${hexA(col, 0.3)}`,
      display: "flex", alignItems: "center", justifyContent: "center", opacity: Math.min(1, t * 1.6), transform: `translateY(${(1 - easeOut(t)) * 24}px) scale(${0.8 + 0.2 * pop(t)})` }}>
      <Icon name={it.icon} size={84} />
    </div>
  );
};

// text: a big centred statement
const Statement: React.FC<{ it: FlowItem; ctx: Ctx }> = ({ it, ctx }) => {
  const t = enterT(ctx, it.id, 14);
  if (t <= 0) return null;
  return (
    <div style={{ position: "absolute", left: sx(it.x), top: sy(it.y), transform: `translate(-50%, -50%) translateY(${(1 - easeOut(t)) * 20}px)`, opacity: t,
      fontFamily: SANS, fontWeight: 900, fontSize: it.size ?? 64, color: C.INK, whiteSpace: "nowrap", letterSpacing: -1 }}>{it.text}</div>
  );
};

// subtitles — the MARKER design (chosen Jan 2027 for long videos and Shorts): a short phrase in
// ink; a highlighter swipe runs behind the word being said, spoken words stay dark, the rest faint.
// Shared by FlowExplainer (one line under the stage) and FlowShort (two lines, bigger).
export const MarkerSub: React.FC<{ spec: FlowSpec; beats: Beat[]; frame: number; fps: number; ca: string;
  box: React.CSSProperties; fontSize: number; maxWords: number; backing?: boolean }> = ({ spec, beats, frame, fps, ca, box, fontSize, maxWords, backing }) => {
  const ms = (frame / fps) * 1000;
  let b = -1;
  for (let i = 0; i < beats.length; i++) if (ms >= beats[i].startMs - 80) b = i;
  if (b < 0) return null;
  const bt = beats[b];
  if (!bt.words.length || ms > bt.startMs + bt.ms + 250) return null;
  const shown = captionWords(bt.words as any, spec.beats[b]?.text);
  const starts = phraseStarts(shown, maxWords);
  let p = 0;
  for (let k = 1; k < starts.length; k++) if (ms >= bt.startMs + bt.words[starts[k]].s - 60) p = k;
  const from = starts[p], to = p + 1 < starts.length ? starts[p + 1] : shown.length;
  let cur = -1;
  for (let i = 0; i < bt.words.length; i++) if (ms >= bt.startMs + bt.words[i].s - 40) cur = i;
  const curSince = cur >= 0 ? ms - (bt.startMs + bt.words[cur].s - 40) : 0;
  const inT = clamp01((ms - (bt.startMs + (p ? bt.words[from].s - 60 : -80))) / 150);
  return (
    <div style={{ position: "absolute", display: "flex", flexWrap: "wrap", justifyContent: "center", alignContent: "flex-start", columnGap: fontSize * 0.24, rowGap: 6,
      opacity: inT, ...(backing ? { background: "#ffffffe6", borderRadius: 18, padding: "6px 22px", boxShadow: "0 8px 24px #0f172a12" } : {}), ...box }}>
      {shown.slice(from, to).map((w, j) => {
        const i = from + j;
        const now = i === cur, said = i < cur;
        const sweep = now ? clamp01(curSince / 180) : said ? 1 : 0;
        return (
          <span key={i} style={{ position: "relative", fontFamily: SANS, fontWeight: 800, fontSize, lineHeight: 1.2, color: now || said ? C.INK : "#b8c2d1", padding: "0 6px", whiteSpace: "nowrap" }}>
            <span style={{ position: "absolute", left: 0, bottom: fontSize * 0.12, height: "48%", width: `${sweep * 100}%`, background: hexA(ca, now ? 0.42 : 0.18), borderRadius: 8, transform: "skewX(-8deg)", zIndex: 0 }} />
            <span style={{ position: "relative", zIndex: 1 }}>{w}</span>
          </span>
        );
      })}
    </div>
  );
};


const RENDER: Record<string, React.FC<{ it: FlowItem; ctx: Ctx }>> = {
  node: Node, ghost: Node, db: Db, edge: Edge, tag: Tag, pill: Pill, counter: Counter, checklist: Checklist, typer: Typer, chip: Chip,
  ring: Ring, box: BoxItem, screen: Screen, lookup: Lookup, chips: ChipsGrid, tile: Tile, text: Statement,
};
// paint order: containers, edges, then the rest
const LAYER = (t: string) => (t === "box" ? 0 : t === "edge" || t === "ring" ? 1 : 2);

// ---------- the stage: every scene inside its window (fading out when the next one starts)
// 0→1→0 over a focus scene's window (in over 15 frames, out over the last 15 before the next scene)
export const focusRamp = (frame: number, s0: number, s1: number) => Math.min(clamp01((frame - s0) / 15), s1 === Infinity ? 1 : clamp01((s1 - frame) / 15));

export const StageScenes: React.FC<{ spec: FlowSpec; beats: Beat[]; frame: number; fps: number; ca: string; zoomable?: boolean }> = ({ spec, beats, frame, fps, ca, zoomable }) => {
  const cf = (b: number, at?: string) => cueFrame(beats, b, at, fps);
  const scenes = spec.concepts.flatMap((c, ci) => c.scenes.map((s) => ({ ...s, ci })));
  const starts = scenes.map((s) => cf(s.b));
  return (
    <>
      {scenes.map((s, k) => {
        const s0 = starts[k], s1 = k + 1 < starts.length ? starts[k + 1] : Infinity;
        if (frame < s0 - 1 || frame > s1 + FADE) return null;
        const fade = frame > s1 ? 1 - clamp01((frame - s1) / FADE) : 1;
        const items = new Map(s.items.map((it) => [it.id, it] as const));
        const evMap = new Map<string, Ev[]>();
        for (const cue of s.cues) {
          const f = cf(cue.b, cue.at) + (cue.delay ?? 0);
          const id = cue.id ?? "";
          if (!evMap.has(id)) evMap.set(id, []);
          evMap.get(id)!.push({ f, cue });
        }
        for (const list of evMap.values()) list.sort((a, b) => a.f - b.f);
        const ctx: Ctx = { f: frame, fps, evs: (id) => evMap.get(id) ?? [], items, fade, ca };
        const ordered = [...s.items].sort((a, b) => LAYER(a.type) - LAYER(b.type));
        // a focus scene zooms the stage to fill the screen (the frame hides meanwhile)
        const z = zoomable && s.focus ? focusRamp(frame, s0, s1) : 0;
        const zoom = z ? ` translate(${z * (960 - (STAGE.x + STAGE.w / 2))}px, ${z * (540 - (STAGE.y + STAGE.h / 2))}px) scale(${1 + 0.18 * z})` : "";
        return (
          <AbsoluteFill key={k} style={{ opacity: fade, transform: `scale(${0.985 + 0.015 * fade})${zoom}`, transformOrigin: `${STAGE.x + STAGE.w / 2}px ${STAGE.y + STAGE.h / 2}px` }}>
            {ordered.map((it) => { const R = RENDER[it.type]; return R ? <R key={it.id} it={it} ctx={ctx} /> : null; })}
          </AbsoluteFill>
        );
      })}
    </>
  );
};

// ---------- the composition
export const FlowExplainer: React.FC<FlowProps> = ({ spec, beats, still }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!spec?.concepts || !beats?.length) return <AbsoluteFill style={{ background: C.BG }} />;
  const cf = (b: number, at?: string) => cueFrame(beats, b, at, fps);
  const ca = PAL[CHAPTER_COLORS[(Math.max(1, spec.chapter?.n ?? 1) - 1) % CHAPTER_COLORS.length]];

  setStage(STAGE);
  // focus scenes: the frame (header, counter, key points) steps back while the stage zooms in
  const allScenes = spec.concepts.flatMap((c) => c.scenes);
  const sceneStarts = allScenes.map((s) => cf(s.b));
  let focusT = 0;
  allScenes.forEach((s, k) => { if (s.focus) focusT = Math.max(focusT, focusRamp(frame, sceneStarts[k], k + 1 < sceneStarts.length ? sceneStarts[k + 1] : Infinity)); });
  const conceptStarts = spec.concepts.map((c) => cf(c.b));
  let ci = -1;
  for (let i = 0; i < conceptStarts.length; i++) if (frame >= conceptStarts[i]) ci = i;
  const total = spec.total ?? spec.concepts.length;

  // header: swaps with a short slide when a new concept starts
  const mark: React.CSSProperties = { position: "absolute", fontFamily: MONO, fontWeight: 700, letterSpacing: 2.5, whiteSpace: "nowrap" };
  const headT = ci >= 0 ? easeOut((frame - conceptStarts[ci]) / 14) : 0;
  const frameIn = ci >= 0 ? clamp01((frame - conceptStarts[0]) / 14) : 0;
  const concept = ci >= 0 ? spec.concepts[ci] : null;
  const keys = concept?.keys ?? [];
  const keyF = keys.map((kp) => cf(kp.b, kp.at));
  const shownKeys = keys.map((kp, i) => ({ kp, f: keyF[i] })).filter((x) => frame >= x.f);
  const lastB = beats[beats.length - 1];
  const endF = Math.round(((lastB.startMs + lastB.ms) / 1000) * fps);
  const nextStart = ci >= 0 && ci + 1 < conceptStarts.length ? conceptStarts[ci + 1] : endF;
  const progress = ci >= 0 ? (concept!.n - 1 + clamp01((frame - conceptStarts[ci]) / Math.max(1, nextStart - conceptStarts[ci]))) / total : 0;

  // chapter intro (before the first concept): title + the chapter's concept list
  const introOn = spec.intro && ci < 0;
  const introF = spec.intro ? cf(spec.intro.b) : 0;
  const introOut = spec.intro && ci >= 0 ? 1 - clamp01((frame - conceptStarts[0]) / FADE) : 0;
  const intro = spec.intro && (introOn || introOut > 0) ? (
    <AbsoluteFill style={{ opacity: introOn ? 1 : introOut }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 260, textAlign: "center", opacity: clamp01((frame - introF) / 10) }}>
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 30, letterSpacing: 6, color: ca }}>{spec.chapter.tag ? spec.chapter.tag.toUpperCase() : `CHAPTER ${spec.chapter.n}`}</div>
        <div style={{ fontFamily: SANS, fontWeight: 900, fontSize: 104, color: C.INK, letterSpacing: -2, marginTop: 6 }}>{spec.chapter.label}</div>
      </div>
      <div style={{ position: "absolute", left: spec.concepts.length > 4 ? 260 : 560, width: spec.concepts.length > 4 ? 1400 : 800, top: spec.concepts.length > 4 ? 500 : 520,
        display: "grid", gridTemplateColumns: spec.concepts.length > 4 ? "1fr 1fr" : "1fr", columnGap: 28 }}>
        {spec.concepts.map((c, i) => {
          const t = clamp01((frame - introF - 12 - i * 6) / 10);
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 22, height: spec.concepts.length > 4 ? 76 : 84, marginBottom: 16, padding: "0 28px", borderRadius: 20, background: "#fff", border: `2px solid ${C.LINE}`,
              boxShadow: SHADOW, opacity: t, transform: `translateY(${(1 - easeOut(t)) * 20}px)` }}>
              <div style={{ width: 52, height: 52, borderRadius: 14, background: PAL[KEY_CYCLE[i % KEY_CYCLE.length]], color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontWeight: 900, fontSize: 28 }}>{c.n}</div>
              <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: 36, color: C.INK }}>{c.title}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  ) : null;

  return (
    <AbsoluteFill style={{ background: C.BG, fontFamily: SANS, overflow: "hidden" }}>
      <AbsoluteFill style={{ backgroundImage: `linear-gradient(${C.GRID} 1.5px, transparent 1.5px), linear-gradient(90deg, ${C.GRID} 1.5px, transparent 1.5px)`, backgroundSize: "64px 64px", backgroundPosition: "-1px -1px" }} />
      {still ? null : intro}

      {/* fixed frame */}
      <AbsoluteFill style={{ opacity: still ? 0 : frameIn * (1 - focusT) }}>
        <div style={{ ...mark, left: 70, top: 56, fontSize: 24, color: C.SUB }}>{spec.chapter.tag ? spec.chapter.tag.toUpperCase() : `CHAPTER ${spec.chapter.n}`} · {spec.chapter.label.toUpperCase()}</div>
        {concept ? (
          <div key={ci} style={{ position: "absolute", left: 70, top: 100, display: "flex", alignItems: "center", gap: 26, opacity: headT, transform: `translateY(${(1 - headT) * 16}px)` }}>
            <div style={{ minWidth: 96, height: 84, borderRadius: 20, background: ca, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 18px",
              fontFamily: SANS, fontWeight: 900, fontSize: 46, boxShadow: `0 12px 28px ${hexA(ca, 0.3)}`, boxSizing: "border-box" }}>{concept.n}</div>
            <div style={{ fontFamily: SANS, fontWeight: 900, fontSize: 76, color: C.INK, letterSpacing: -1.5 }}>{concept.title}</div>
          </div>
        ) : null}
        <div style={{ ...mark, right: 70, top: 56, fontSize: 26, color: C.SUB }}>
          <span style={{ color: ca }}>{concept?.n ?? 0}</span> / {total}
        </div>
        <div style={{ position: "absolute", right: 70, top: 104, width: 440, height: 10, borderRadius: 5, background: C.LINE }}>
          <div style={{ width: `${progress * 100}%`, height: "100%", borderRadius: 5, background: ca }} />
        </div>
        {/* key points */}
        <div style={{ position: "absolute", left: PANEL.x, top: PANEL.y, width: PANEL.w, height: PANEL.h, borderRadius: 28, background: "#fff", border: `2px solid ${C.LINE}`, boxShadow: SHADOW }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "30px 32px 18px", fontFamily: MONO, fontWeight: 800, fontSize: 24, letterSpacing: 2 }}>
            <span style={{ color: ca }}>KEY POINTS</span><span style={{ color: C.SUB }}>{shownKeys.length}/{keys.length || 5}</span>
          </div>
          {shownKeys.map(({ kp, f }, i) => {
            const t = clamp01((frame - f) / 12);
            const newest = i === shownKeys.length - 1;
            const kc = kp.color && PAL[kp.color] ? PAL[kp.color] : PAL[KEY_CYCLE[i % KEY_CYCLE.length]];
            return (
              <div key={`${ci}-${i}`} style={{ margin: "0 22px 14px", padding: "16px 20px", borderRadius: 16, borderLeft: `6px solid ${kc}`, background: newest ? hexA(kc, 0.1) : "#f8fafc",
                opacity: t, transform: `translateX(${(1 - easeOut(t)) * 40}px)` }}>
                <div style={{ fontFamily: MONO, fontWeight: 800, fontSize: 28, color: kc }}>{kp.t}</div>
                {kp.sub ? <div style={{ fontFamily: SANS, fontWeight: 600, fontSize: 20, color: C.SUB, marginTop: 4 }}>{kp.sub}</div> : null}
              </div>
            );
          })}
        </div>
      </AbsoluteFill>

      {/* stage */}
      <StageScenes spec={spec} beats={beats} frame={frame} fps={fps} ca={ca} zoomable={!still} />

      {spec.subtitles === false || still ? null : (
        <MarkerSub spec={spec} beats={beats} frame={frame} fps={fps} ca={ca} fontSize={44} maxWords={6} backing
          box={{ left: STAGE.x + STAGE.w / 2 + (960 - (STAGE.x + STAGE.w / 2)) * focusT, bottom: 20, transform: "translateX(-50%)", maxWidth: STAGE.w - 40 }} />
      )}
      {still ? null : <>
      <div style={{ ...mark, right: 70, bottom: 34, fontSize: 18, color: C.SUB }}>
        <span style={{ display: "inline-block", width: 12, height: 12, background: ca, marginRight: 10 }} />HOW DEV WORKS
      </div>
      {beats.map((bt) => (
        <Sequence key={bt.i} from={Math.round((bt.startMs / 1000) * fps)}>
          <Audio src={staticFile(`tts/beat-${String(bt.i).padStart(2, "0")}.mp3`)} />
        </Sequence>
      ))}
      </>}
    </AbsoluteFill>
  );
};

// exported for the thumbnail / tests
