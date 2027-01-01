import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { captionWords, type Beat } from "./DiagramExplainer";
import { CAPTIONS_ON } from "./textFit";
import { MONO, SANS, SERIF } from "./fonts";
import { ICON_GEOMETRY, ICON_STROKE, type IconName } from "./elements/icons";

// Concept Short (1080x1920): one idea explained start to finish in 60-90 s — a standalone
// script (shorts/<id>.json, written by write-short.mjs, checked by check-short.mjs), not a
// cut from a long episode. Editorial layout: a topic breadcrumb, a big serif headline with
// one italic accent word that changes with each step, ONE diagram card that changes state
// through the whole Short, and serif captions in a small white box. White grid paper and
// one accent colour, like the long videos.
//
//   ┌──────────── 1080 ────────────┐
//   │ ✱ DATABASE · CACHING         │  y 150  breadcrumb
//   │ Headline with *one* word     │  y 230–440
//   │ ┌──────────────────────────┐ │
//   │ │  diagram card (3×3 grid) │ │  y 500–1260
//   │ └──────────────────────────┘ │
//   │      caption box (serif)     │  y 1300–1480
//   │  (YouTube UI: bottom 12%)    │  y 1690–1920 kept clear
//   └──────────────────────────────┘

export type ConceptNode = {
  id: string;
  label: string;
  sub?: string;
  icon?: IconName;
  col: number; // 0..2
  row: number; // 0..2
  beat: number;
  until?: number;
  items?: string[]; // a stack (pool, queue, shards…): item pills inside the box
  hot?: { beat: number; until?: number; item: number }[]; // highlighted item(s)
};
export type ConceptLink = {
  id: string;
  from: string;
  to: string;
  beat: number;
  until?: number;
  label?: string;
  dash?: boolean;
  many?: number; // draw N tangled lines (the "too many connections" look)
  pulse?: boolean; // a dot travels along it while its beat plays
};
export type ConceptTag = { text: string; beat: number; until?: number; at?: "top" | "bottom" };
export type ConceptMark = { node: string; beat: number; until?: number; kind: "bad" | "ok" | "busy"; note?: string };
export type ConceptHead = { beat: number; text: string }; // *word* = italic accent
export type ConceptSpec = {
  id: string;
  kind: "concept-short";
  title: string;
  cover?: string; // cover headline, *word* = accent (default: title)
  tag: string[]; // breadcrumb, e.g. ["DATABASE", "CACHING"]
  beats: { text: string }[];
  heads: ConceptHead[];
  nodes: ConceptNode[];
  links?: ConceptLink[];
  tags?: ConceptTag[];
  marks?: ConceptMark[];
  tailMs?: number;
  fps?: number;
};
export type ConceptProps = { spec: ConceptSpec; beats: Beat[]; totalMs: number; fps: number };

export const CONCEPT_W = 1080;
export const CONCEPT_H = 1920;
export const CONCEPT_COVER_FRAMES = 12; // 0.4 s title card = the thumbnail frame

const BG = "#ffffff";
const GRID = "#e6eaf0";
export const TEXT = "#0f172a";
export const SUB = "#64748b";
export const FAINT = "#a3adbd";
export const LINE = "#b6c2d1";
export const BORDER = "#dbe2ea";
export const ACCENT = "#2563eb";

export const CARD = { x: 60, y: 500, w: 960, h: 760 };
const COLS = [170, 480, 790];
const ROWS = [180, 390, 600];
const NODE = { w: 224, h: 178, itemH: 50, itemGap: 10 };
const HEAD = { top: 232, left: 72, w: 936, maxFont: 96, minFont: 64 };
const CAP = { top: 1310, w: 940, font: 50, lines: 2 };

// ---------- helpers
const parseEm = (t: string) =>
  t.split(/(\*[^*]+\*)/).filter(Boolean).map((p) => (p.startsWith("*") && p.endsWith("*") ? { t: p.slice(1, -1), em: true } : { t: p, em: false }));
const plain = (t: string) => t.replace(/\*/g, "");
const nodeH = (n: ConceptNode) => (n.items?.length ? 96 + n.items.length * (NODE.itemH + NODE.itemGap) : NODE.h);
const nodeBox = (n: ConceptNode) => {
  const h = nodeH(n);
  const cx = COLS[n.col] ?? COLS[1];
  const cy = ROWS[n.row] ?? ROWS[1];
  return { x: cx - NODE.w / 2, y: cy - h / 2, w: NODE.w, h, cx, cy };
};
const alive = (el: { beat: number; until?: number }, b: number) => el.beat <= b && (el.until === undefined || b < el.until);
// serif ~0.5 em per character at weight 500 (a measure for wrapping only)
const serifW = (s: string, f: number) => s.length * f * 0.5;
const headFont = (t: string) => {
  const n = plain(t).length;
  for (let f = HEAD.maxFont; f > HEAD.minFont; f -= 2) if (serifW("x".repeat(n), f) <= HEAD.w * 1.85) return f;
  return HEAD.minFont;
};

export const Icon: React.FC<{ name: IconName; size: number; color: string }> = ({ name, size, color }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={ICON_STROKE} strokeLinecap="round" strokeLinejoin="round">
    {(ICON_GEOMETRY[name] ?? ICON_GEOMETRY.server).map((p, i) =>
      "rect" in p ? <rect key={i} {...p.rect} /> : "ellipse" in p ? <ellipse key={i} {...p.ellipse} /> : "circle" in p ? <circle key={i} {...p.circle} /> : <path key={i} d={p.path} />
    )}
  </svg>
);

export const Pill: React.FC<{ text: string; solid?: boolean; scale?: number; style?: React.CSSProperties }> = ({ text, solid, scale = 1, style }) => (
  <div
    style={{
      fontFamily: MONO,
      fontWeight: 700,
      fontSize: 22,
      letterSpacing: 2,
      whiteSpace: "nowrap",
      color: solid ? "#ffffff" : ACCENT,
      background: solid ? ACCENT : `${ACCENT}0f`,
      border: `2px solid ${solid ? ACCENT : `${ACCENT}55`}`,
      borderRadius: 999,
      padding: "7px 18px",
      transform: `scale(${scale})`,
      ...style,
    }}
  >
    {text}
  </div>
);

// ---------- the diagram card at episode beat b (t = frames since each element popped)
const Scene: React.FC<{ spec: ConceptSpec; b: number; popAt: (beat: number) => number; frame: number; fps: number; settled?: boolean }> = ({
  spec,
  b,
  popAt,
  frame,
  fps,
  settled,
}) => {
  const pop = (beat: number) => (settled ? 1 : spring({ frame: frame - popAt(beat), fps, config: { damping: 15, stiffness: 150 } }));
  const draw = (beat: number) => (settled ? 1 : interpolate(frame - popAt(beat), [0, 16], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const byId = new Map(spec.nodes.map((n) => [n.id, n]));
  const nodes = spec.nodes.filter((n) => alive(n, b));
  const links = (spec.links ?? []).filter((l) => alive(l, b) && byId.has(l.from) && byId.has(l.to) && alive(byId.get(l.from)!, b) && alive(byId.get(l.to)!, b));
  const marks = (spec.marks ?? []).filter((m) => alive(m, b));
  const tags = (spec.tags ?? []).filter((t) => alive(t, b));
  const markOf = (id: string) => marks.filter((m) => m.node === id).at(-1);

  // edge-to-edge cubic between two node boxes; k spreads tangled copies
  const path = (a: ReturnType<typeof nodeBox>, z: ReturnType<typeof nodeBox>, k = 0, n = 1) => {
    const off = n > 1 ? ((k / (n - 1)) - 0.5) * Math.min(a.h, z.h) * 0.62 : 0;
    const off2 = n > 1 ? (((n - 1 - k) / (n - 1)) - 0.5) * Math.min(a.h, z.h) * 0.62 : 0;
    if (Math.abs(a.cx - z.cx) >= Math.abs(a.cy - z.cy)) {
      const dir = z.cx > a.cx ? 1 : -1;
      const x0 = a.cx + (dir * a.w) / 2, x1 = z.cx - (dir * z.w) / 2;
      const y0 = a.cy + off, y1 = z.cy + off2;
      const mx = (x0 + x1) / 2;
      return { d: `M ${x0} ${y0} C ${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`, mid: { x: mx, y: (y0 + y1) / 2 }, p0: [x0, y0], p1: [x1, y1] };
    }
    const dir = z.cy > a.cy ? 1 : -1;
    const y0 = a.cy + (dir * a.h) / 2, y1 = z.cy - (dir * z.h) / 2;
    const x0 = a.cx + off, x1 = z.cx + off2;
    const my = (y0 + y1) / 2;
    return { d: `M ${x0} ${y0} C ${x0} ${my} ${x1} ${my} ${x1} ${y1}`, mid: { x: (x0 + x1) / 2, y: my }, p0: [x0, y0], p1: [x1, y1] };
  };
  const at = (p: { p0: number[]; p1: number[]; d: string }, u: number) => {
    // point on the cubic (control points recovered from d)
    const nums = p.d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = nums;
    const m = 1 - u;
    return {
      x: m * m * m * x0 + 3 * m * m * u * c1x + 3 * m * u * u * c2x + u * u * u * x1,
      y: m * m * m * y0 + 3 * m * m * u * c1y + 3 * m * u * u * c2y + u * u * u * y1,
    };
  };

  return (
    <div style={{ position: "absolute", left: CARD.x, top: CARD.y, width: CARD.w, height: CARD.h }}>
      <div style={{ position: "absolute", inset: 0, background: "#ffffff", border: `2px solid ${BORDER}`, borderRadius: 30, boxShadow: "0 26px 60px #0f172a14" }} />
      <svg width={CARD.w} height={CARD.h} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <defs>
          <marker id="cs-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={ACCENT} />
          </marker>
          <marker id="cs-arr-g" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={LINE} />
          </marker>
        </defs>
        {links.map((l) => {
          const a = nodeBox(byId.get(l.from)!), z = nodeBox(byId.get(l.to)!);
          const n = Math.max(1, Math.min(14, l.many ?? 1));
          const fresh = l.beat === b; // the link the narration is on right now
          const d = draw(l.beat);
          return (
            <g key={l.id}>
              {Array.from({ length: n }, (_, k) => {
                const p = path(a, z, k, n);
                const len = 900;
                return (
                  <path
                    key={k}
                    d={p.d}
                    fill="none"
                    stroke={n > 1 || fresh ? ACCENT : LINE}
                    strokeWidth={n > 1 ? 2 : fresh ? 3.5 : 2.5}
                    strokeOpacity={n > 1 ? 0.55 : 1}
                    strokeDasharray={l.dash ? "10 9" : `${len}`}
                    strokeDashoffset={l.dash ? 0 : len * (1 - d)}
                    opacity={l.dash ? d : 1}
                    markerEnd={n === 1 && d > 0.95 ? (fresh ? "url(#cs-arr)" : "url(#cs-arr-g)") : undefined}
                  />
                );
              })}
              {l.pulse && fresh && !settled
                ? (() => {
                    const p = path(a, z);
                    const u = ((frame - popAt(l.beat)) % 36) / 36;
                    const q = at(p, u);
                    return <circle cx={q.x} cy={q.y} r={9} fill={ACCENT} />;
                  })()
                : null}
            </g>
          );
        })}
      </svg>
      {/* link labels */}
      {links.map((l) => {
        if (!l.label) return null;
        const na = nodeBox(byId.get(l.from)!), nz = nodeBox(byId.get(l.to)!);
        const p = path(na, nz);
        const s = pop(l.beat);
        // a short link (neighbouring boxes) has no room for its pill between them: the label
        // sits above a horizontal link / beside a vertical one instead of under the boxes
        const labelW = l.label.length * 19 * 0.6 + 34;
        const horiz = Math.abs(na.cx - nz.cx) >= Math.abs(na.cy - nz.cy);
        const gap = horiz ? Math.abs(p.p1[0] - p.p0[0]) : Math.abs(p.p1[1] - p.p0[1]);
        // only a straight link (same row / same column) can be squeezed; a diagonal one keeps
        // its label on the curve, between the two rows
        const straight = horiz ? na.cy === nz.cy : na.cx === nz.cx;
        const tight = straight && (horiz ? gap < labelW + 16 : gap < 60);
        const pos = !tight
          ? { left: p.mid.x, top: p.mid.y - 22, transform: "translateX(-50%)" }
          : horiz
            ? { left: p.mid.x, top: Math.min(na.y, nz.y) - 48, transform: "translateX(-50%)" }
            : { left: Math.max(na.x + na.w, nz.x + nz.w) + 12, top: p.mid.y - 22, transform: "none" };
        return (
          <div key={l.id} style={{ position: "absolute", ...pos, opacity: s }}>
            <Pill text={l.label} solid={l.beat === b} scale={0.85 + 0.15 * s} style={{ fontSize: 19, padding: "5px 14px", background: l.beat === b ? ACCENT : "#ffffff" }} />
          </div>
        );
      })}
      {/* nodes */}
      {nodes.map((n) => {
        const bx = nodeBox(n);
        const s = pop(n.beat);
        const m = markOf(n.id);
        const ms = m ? pop(m.beat) : 0;
        const bad = m?.kind === "bad", ok = m?.kind === "ok", busy = m?.kind === "busy";
        return (
          <div
            key={n.id}
            style={{
              position: "absolute",
              left: bx.x,
              top: bx.y,
              width: bx.w,
              height: bx.h,
              opacity: s,
              transform: `translateY(${(1 - s) * 18}px) scale(${0.9 + 0.1 * s})`,
              background: bad ? `${ACCENT}0d` : "#ffffff",
              border: `${m ? 3 : 2}px solid ${m ? ACCENT : BORDER}`,
              borderRadius: 22,
              boxShadow: "0 10px 26px #0f172a12",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: n.items?.length ? "flex-start" : "center",
              paddingTop: n.items?.length ? 18 : 0,
              gap: 8,
            }}
          >
            {n.icon && !n.items?.length ? <Icon name={n.icon} size={64} color={m ? ACCENT : TEXT} /> : null}
            <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 25, letterSpacing: 2, color: TEXT }}>{n.label}</div>
            {n.sub && !n.items?.length ? <div style={{ fontFamily: MONO, fontSize: 18, color: SUB, letterSpacing: 1 }}>{n.sub}</div> : null}
            {n.items?.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: NODE.itemGap, marginTop: 8, width: NODE.w - 44 }}>
                {n.items.map((it, i) => {
                  const hot = (n.hot ?? []).some((h) => h.item === i && alive(h, b));
                  return (
                    <div
                      key={i}
                      style={{
                        height: NODE.itemH,
                        borderRadius: 12,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontFamily: MONO,
                        fontWeight: 700,
                        fontSize: 20,
                        letterSpacing: 1,
                        color: hot ? "#ffffff" : ACCENT,
                        background: hot ? ACCENT : `${ACCENT}0f`,
                        border: `2px solid ${hot ? ACCENT : `${ACCENT}44`}`,
                      }}
                    >
                      {it}
                    </div>
                  );
                })}
              </div>
            ) : null}
            {busy ? (
              <div style={{ width: 120, height: 8, borderRadius: 4, background: `${ACCENT}22`, overflow: "hidden", marginTop: 4 }}>
                <div style={{ width: `${((frame / 2) % 100).toFixed(0)}%`, height: "100%", background: ACCENT }} />
              </div>
            ) : null}
            {(bad || ok) && ms > 0 ? (
              <div
                style={{
                  position: "absolute",
                  right: -16,
                  top: -16,
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  background: ACCENT,
                  color: "#ffffff",
                  fontFamily: SANS,
                  fontWeight: 900,
                  fontSize: 26,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  transform: `scale(${ms})`,
                  boxShadow: "0 0 0 5px #ffffff",
                }}
              >
                {bad ? "×" : "✓"}
              </div>
            ) : null}
            {m?.note && ms > 0 ? (
              <div style={{ position: "absolute", top: bx.h + 14, left: "50%", transform: `translateX(-50%) scale(${0.8 + 0.2 * ms})`, opacity: ms }}>
                <Pill text={m.note} solid style={{ fontSize: 18, padding: "5px 14px" }} />
              </div>
            ) : null}
          </div>
        );
      })}
      {/* tags */}
      <div style={{ position: "absolute", left: 34, top: 30, display: "flex", gap: 12 }}>
        {tags.filter((t) => (t.at ?? "top") === "top").map((t, i) => (
          <Pill key={i} text={t.text} scale={0.8 + 0.2 * pop(t.beat)} style={{ opacity: pop(t.beat), transformOrigin: "left center" }} />
        ))}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 30, display: "flex", justifyContent: "center", gap: 12 }}>
        {tags.filter((t) => t.at === "bottom").map((t, i) => (
          <Pill key={i} text={t.text} solid={t.beat === b} scale={0.8 + 0.2 * pop(t.beat)} style={{ opacity: pop(t.beat) }} />
        ))}
      </div>
    </div>
  );
};

const Breadcrumb: React.FC<{ tag: string[] }> = ({ tag }) => (
  <>
    <div style={{ position: "absolute", left: HEAD.left, top: 140, fontFamily: MONO, fontWeight: 700, fontSize: 26, letterSpacing: 4, color: SUB, whiteSpace: "nowrap" }}>
      <span style={{ color: ACCENT }}>✱ </span>
      {tag.map((t, i) => (
        <span key={i} style={{ color: i === tag.length - 1 ? ACCENT : SUB }}>
          {i ? "  ·  " : ""}
          {t.toUpperCase()}
        </span>
      ))}
    </div>
    <div style={{ position: "absolute", left: HEAD.left, right: HEAD.left, top: 194, height: 2, background: BORDER }} />
  </>
);

export const Headline: React.FC<{ text: string; size: number; style?: React.CSSProperties }> = ({ text, size, style }) => (
  <div style={{ fontFamily: SERIF, fontWeight: 500, fontSize: size, lineHeight: 1.05, letterSpacing: -1, color: TEXT, ...style }}>
    {parseEm(text).map((p, i) => (
      <span key={i} style={p.em ? { fontStyle: "italic", color: ACCENT, fontWeight: 500 } : undefined}>
        {p.t}
      </span>
    ))}
  </div>
);

// what the shared frame needs from any Short spec (concept or comparison)
export type FrameSpec = { title: string; cover?: string; tag: string[]; beats: { text: string }[]; heads: ConceptHead[] };
export type SceneFn = (a: { b: number; popAt: (beat: number) => number; frame: number; fps: number; settled?: boolean }) => React.ReactNode;

// The frame every Short shares: grid paper, breadcrumb, serif headline (crossfades per step),
// serif captions, the 0.4 s cover. The middle (the card) comes from `scene`; `above` draws
// between the headline and the card (the comparison's round tabs).
export const ShortFrame: React.FC<{ spec: FrameSpec; beats: Beat[]; scene: SceneFn; above?: (b: number) => React.ReactNode }> = ({ spec, beats, scene, above }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!spec?.beats?.length || !beats?.length) return <AbsoluteFill style={{ backgroundColor: BG }} />;

  const startF = (b: number) => Math.round(((beats[Math.max(0, Math.min(b, beats.length - 1))]?.startMs ?? 0) / 1000) * fps);
  const lastBeat = beats.length - 1;
  let b = 0;
  for (let i = 0; i < beats.length; i++) if (frame >= startF(i)) b = i;
  const grid = (
    <AbsoluteFill
      style={{
        backgroundImage: `linear-gradient(${GRID} 1px, transparent 1px), linear-gradient(90deg, ${GRID} 1px, transparent 1px)`,
        backgroundSize: "64px 64px",
        backgroundPosition: "-1px -1px",
      }}
    />
  );

  // ---- cover (thumbnail frame): title + the finished diagram
  if (frame < CONCEPT_COVER_FRAMES) {
    const cover = spec.cover || spec.title;
    return (
      <AbsoluteFill style={{ backgroundColor: BG }}>
        {grid}
        <Breadcrumb tag={spec.tag} />
        <div style={{ position: "absolute", left: HEAD.left, top: HEAD.top, width: HEAD.w }}>
          <Headline text={cover} size={Math.min(118, headFont(cover) + 18)} />
        </div>
        {scene({ b: lastBeat, popAt: () => 0, frame, fps, settled: true })}
        <div style={{ position: "absolute", left: 0, right: 0, top: CAP.top + 30, textAlign: "center", fontFamily: MONO, fontWeight: 700, fontSize: 30, letterSpacing: 6, color: ACCENT }}>
          &gt;_ HOWDEVWORKS
        </div>
      </AbsoluteFill>
    );
  }

  // ---- headline: the latest head at or before this beat; crossfade on change
  const heads = [...spec.heads].sort((x, y) => x.beat - y.beat);
  const hi = Math.max(0, heads.reduce((m, h, i) => (h.beat <= b ? i : m), 0));
  const head = heads[hi];
  const since = frame - startF(head?.beat ?? 0);
  const hIn = interpolate(since, [0, 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const prev = hi > 0 ? heads[hi - 1] : null;
  const hOut = prev ? interpolate(since, [0, 8], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 0;

  // ---- caption: current beat's words, ≤ 2 lines per page, the spoken word italic + accent
  const beat = beats[b];
  const shown = captionWords(beat.words, spec.beats[b]?.text);
  const perLine = Math.floor(CAP.w / (CAP.font * 0.5));
  const pages: number[] = [0];
  let line = 0, lines = 1;
  shown.forEach((w, i) => {
    const add = (line ? 1 : 0) + w.length;
    if (line + add > perLine) {
      lines++;
      line = w.length;
      if (lines > CAP.lines) {
        pages.push(i);
        lines = 1;
      }
    } else line += add;
  });
  const ms = (frame / fps) * 1000;
  let page = 0;
  for (let k = 1; k < pages.length; k++) if (ms >= beat.startMs + (beat.words[pages[k]]?.s ?? 0) - 40) page = k;
  const from = pages[page];
  const to = page + 1 < pages.length ? pages[page + 1] : beat.words.length;

  return (
    <AbsoluteFill style={{ backgroundColor: BG }}>
      {grid}
      <Breadcrumb tag={spec.tag} />
      <div style={{ position: "absolute", left: HEAD.left, top: HEAD.top, width: HEAD.w }}>
        {prev && hOut > 0 ? (
          <Headline text={prev.text} size={headFont(prev.text)} style={{ position: "absolute", opacity: hOut, transform: `translateY(${-(1 - hOut) * 14}px)` }} />
        ) : null}
        {head ? <Headline text={head.text} size={headFont(head.text)} style={{ opacity: hIn, transform: `translateY(${(1 - hIn) * 18}px)` }} /> : null}
      </div>
      {above ? above(b) : null}
      {scene({ b, popAt: startF, frame, fps })}
      <div style={{ position: "absolute", left: 0, right: 0, top: CAP.top, display: CAPTIONS_ON ? "flex" : "none", justifyContent: "center" }}>
        <div
          style={{
            maxWidth: CAP.w + 60,
            padding: "18px 30px",
            background: "#ffffff",
            border: `2px solid ${BORDER}`,
            borderRadius: 20,
            boxShadow: "0 12px 30px #0f172a12",
            textAlign: "center",
            fontFamily: SERIF,
            fontSize: CAP.font,
            lineHeight: 1.22,
          }}
        >
          {beat.words.slice(from, to).map((w, j) => {
            const i = from + j;
            const abs = beat.startMs + w.s;
            const active = ms >= abs - 40 && ms < abs + w.d + 150;
            const spoken = ms >= abs + w.d + 150;
            return (
              <span key={i} style={{ color: active ? ACCENT : spoken ? TEXT : FAINT, fontStyle: active ? "italic" : "normal", fontWeight: 500 }}>
                {j ? " " : ""}
                {shown[i]}
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const ConceptShort: React.FC<ConceptProps> = ({ spec, beats }) => (
  <ShortFrame spec={spec} beats={beats} scene={(a) => <Scene spec={spec} {...a} />} />
);
