import React from "react";
import { AbsoluteFill, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  DiagramExplainer,
  captionWords,
  counterLayout,
  endBeat,
  hookLayout,
  samplePath,
  type Beat,
  type Spec,
  type TimelineProps,
} from "./DiagramExplainer";
import { MONO, SANS } from "./fonts";
import { CAPTIONS_ON, CHIP, STATUS, chipWidth, monoWidth, sansBoldWidth, statusSize } from "./textFit";
import { CROP, pageWords, planCrop, srcMsAt, type Box, type CropEl, type Extra, type Segment, type View } from "./shortLayout";

// Native vertical Short (1080x1920) cut from a diagram episode — make-short.mjs builds the
// props: the episode's own spec + beat timeline (so the scene at any instant is exactly the
// episode's), plus `short`, the slice: which episode milliseconds play when (segments) and
// the slice beats re-timed from 0. Each output frame shows the episode frame its segment maps
// to (a time-shifted <Sequence>), drawn by DiagramExplainer in `bare` mode (scene only, no camera) and viewed
// through a crop window that follows the action (shortLayout.ts planCrop). The headline band,
// karaoke captions and the channel mark are drawn here, sized for a phone.
//
//   ┌──────────── 1080 ────────────┐
//   │  >_ HOWDEVWORKS     (mark)   │  y ≈ 70
//   │  04 · HOST IDENTITY (chip)   │  y ≈ 150
//   │  Headline, ≤ 2 lines         │  y 210–420
//   │ ┌──────────────────────────┐ │
//   │ │  cropped diagram         │ │  y 440–1480 (54%)
//   │ └──────────────────────────┘ │
//   │  karaoke captions, ≤ 2 lines │  y 1500–1680
//   │  (YouTube UI: bottom 12%)    │  y 1690–1920 kept clear
//   └──────────────────────────────┘

export type ShortBeat = Beat & { src: number }; // re-timed from 0; src = episode beat index
export type ShortPlan = {
  segments: Segment[];
  beats: ShortBeat[];
  totalMs: number;
  holdMs?: number;
  hook?: number | null;
  chapter?: { number: number; label: string };
};
export type ShortProps = TimelineProps & { short?: ShortPlan };

export const SHORT_W = 1080;
export const SHORT_H = 1920;
const WIN = { y: 440, h: CROP.h, w: CROP.w };
const HEAD = { top: 212, w: 960, maxFont: 92, minFont: 58, lines: 2 };
const CAP = { top: 1500, w: 960, font: 60, lineH: 1.22, gap: 2, padX: 9, lines: 2 };

// white paper, light grey grid, one accent colour (same tokens as DiagramExplainer.tsx)
const BG = "#ffffff";
const TEXT = "#0f172a";
const FAINT = "#a3adbd";
const ACCENT = "#2563eb";
const col = (_c?: string): string => ACCENT; // every colour name maps to the one accent
const HARD_SHADOW = "none"; // dark text on white needs no shadow
const GRID =
  "linear-gradient(#e6eaf0 1px, transparent 1px), linear-gradient(90deg, #e6eaf0 1px, transparent 1px)";

// ---------- crop elements: the same boxes buildStage (DiagramExplainer) frames, plus the
// screen-space hook typewriter and badge strip (bare mode has no camera, so screen = diagram)
const COMPARE_H = (rows: number) => 2 * 1.5 + 2 * 10 + 46 + rows * 40; // DiagramExplainer compareHeight
const pathBox = (d: string): Box | null => {
  const sp = samplePath(d);
  if (sp.len <= 0) return null;
  const pts = Array.from({ length: 33 }, (_, i) => sp.at((sp.len * i) / 32));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs) - 8, y0: Math.min(...ys) - 8, x1: Math.max(...xs) + 8, y1: Math.max(...ys) + 8 };
};
const unionBox = (bs: Box[]): Box | null =>
  bs.length
    ? {
        x0: Math.min(...bs.map((b) => b.x0)),
        y0: Math.min(...bs.map((b) => b.y0)),
        x1: Math.max(...bs.map((b) => b.x1)),
        y1: Math.max(...bs.map((b) => b.y1)),
      }
    : null;

export const shortEls = (spec: Spec): CropEl[] => {
  const els: CropEl[] = [];
  const range = (a: number, n: number) => Array.from({ length: Math.max(1, n) }, (_, i) => a + i);
  for (const p of spec.panels ?? []) {
    const sts = (spec.statuses ?? []).filter((s) => s.panel === p.id);
    // a status pill rides above the panel's top-right corner: widen the panel's box to it
    const pills = sts.map((s) => {
      const z = statusSize(s.t);
      const x1 = p.x + p.w + STATUS.gapX;
      return { x0: x1 - z.w, y0: p.y - STATUS.rise, x1, y1: p.y - STATUS.rise + z.h };
    });
    els.push({
      key: `p:${p.id}`,
      beat: p.beat,
      end: endBeat(spec, p),
      box: unionBox([{ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h }, ...pills]) as Box,
      focus: [
        ...(p.kind && p.kind !== "card" ? range(p.beat, Math.floor(p.typeBeats ?? 1)) : [p.beat]),
        ...sts.map((s) => s.beat),
      ],
    });
  }
  for (const e of spec.edges ?? []) {
    const boxes: Box[] = [];
    const pb = pathBox(e.path);
    if (pb) boxes.push(pb);
    if (e.label && typeof e.lx === "number" && typeof e.ly === "number") {
      const cw = chipWidth(e.label);
      boxes.push({ x0: e.lx - cw / 2, y0: e.ly - CHIP.h / 2, x1: e.lx + cw / 2, y1: e.ly + CHIP.h / 2 });
    }
    const box = unionBox(boxes);
    if (!box) continue;
    const fb = e.flow?.beat ?? e.beat;
    const fu = e.flow?.until ?? fb + 1;
    els.push({ key: `e:${e.id}`, beat: e.beat, end: endBeat(spec, e), box, focus: [e.beat, ...(e.flow ? range(fb, fu - fb) : [])] });
  }
  for (const c of spec.counters ?? []) {
    const { w, h } = counterLayout(c);
    els.push({ key: `c:${c.id}`, beat: c.beat, end: endBeat(spec, c), box: { x0: c.x, y0: c.y, x1: c.x + w, y1: c.y + h }, focus: [c.beat] });
  }
  for (const cm of spec.compares ?? []) {
    const h = COMPARE_H(Math.max(cm.left.rows.length, cm.right.rows.length));
    els.push({ key: `m:${cm.id}`, beat: cm.beat, end: endBeat(spec, cm), box: { x0: cm.x, y0: cm.y, x1: cm.x + cm.w, y1: cm.y + h }, focus: [cm.beat, ...(cm.rowBeats ?? [])] });
  }
  return els;
};

export const shortExtras = (spec: Spec, nBeats: number): Extra[] => {
  const out: Extra[] = [];
  if (spec.hook) {
    // DiagramExplainer's cold-open window, in its Short (bare) size
    const h = hookLayout(spec, true);
    out.push({ key: "hook", from: spec.hook.beat, to: spec.hook.beat, box: { x0: h.left, y0: h.top, x1: h.left + h.width, y1: h.top + h.height } });
  }
  const badges = spec.badges ?? [];
  if (badges.length) {
    const ws = badges.map((b) => monoWidth(b.t, 22) + 36 + 3);
    const w = ws.reduce((s, x) => s + x, 0) + 14 * (ws.length - 1);
    const fade = spec.badgeFadeBeat ?? spec.panels?.[0]?.beat ?? nBeats;
    out.push({ key: "badges", from: badges[0].beat, to: fade - 1, box: { x0: 960 - w / 2, y0: 168, x1: 960 + w / 2, y1: 212 } });
  }
  return out;
};

// headline: largest font (maxFont → minFont) at which the text wraps to ≤ 2 lines in HEAD.w.
// Inter Black runs ~6% wider than the Inter Bold advance table.
const headlineFont = (t: string): number => {
  const words = t.split(/\s+/).filter(Boolean);
  for (let f = HEAD.maxFont; f > HEAD.minFont; f -= 2) {
    const ws = words.map((w) => sansBoldWidth(w, f) * 1.08);
    if (pageWords(ws, HEAD.w, sansBoldWidth(" ", f), HEAD.lines).length === 1) return f;
  }
  return HEAD.minFont;
};

export const DiagramShort: React.FC<ShortProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { short, ...timeline } = props;
  const spec = props.spec;
  const sb = short?.beats ?? [];

  const crop = React.useMemo(() => {
    if (!spec || !sb.length) return null;
    const cuts = (short?.segments ?? []).slice(1).map((s) => Math.round((s.startMs / 1000) * fps));
    return planCrop({
      els: shortEls(spec),
      beats: sb.map((b) => ({ src: b.src, f: Math.round((b.startMs / 1000) * fps) })),
      extras: shortExtras(spec, props.beats.length),
      cuts,
    });
  }, [spec, sb, short, fps, props.beats.length]);

  if (!spec || !short || !sb.length || !crop || !props.beats.length) {
    return <AbsoluteFill style={{ backgroundColor: BG }} />;
  }

  const ms = (frame / fps) * 1000;
  const srcFrame = Math.round((srcMsAt(short.segments, ms) / 1000) * fps);
  const episodeFrames = Math.max(srcFrame + 1, Math.ceil(((props.totalMs + (spec.tailMs ?? 900)) / 1000) * fps));
  const bStart = (k: number) => Math.round((sb[k].startMs / 1000) * fps);
  let k = 0;
  for (let i = 0; i < sb.length; i++) if (frame >= bStart(i)) k = i;
  const src = sb[k].src;
  const accent = col(spec.accentPerBeat?.[src]);
  const view: View = crop.viewAt(frame);
  const tx = WIN.w / 2 - view.cx * view.s;
  const ty = WIN.h / 2 - view.cy * view.s;

  // ---- headline: the episode's headline for the current episode beat
  const hs = [...(spec.headlines ?? [])].sort((a, b) => a.beat - b.beat);
  let hi = -1;
  for (let i = 0; i < hs.length; i++) if (hs[i].beat <= src) hi = i;
  const head = hi >= 0 ? hs[hi] : { beat: 0, parts: [{ t: spec.title, tint: false }] };
  // pops when it changes, or on the first frame of a segment
  let headSince = 0;
  for (let i = 0; i <= k; i++) {
    const prev = i > 0 ? sb[i - 1].src : -1;
    const hiAt = (b: number) => hs.reduce((m, h, j) => (h.beat <= b ? j : m), -1);
    const segStart = short.segments.some((s) => Math.round((s.startMs / 1000) * fps) === bStart(i));
    if (i === 0 || hiAt(sb[i].src) !== hiAt(prev) || segStart) headSince = bStart(i);
  }
  const headPop = spring({ frame: frame - headSince, fps, config: { damping: 14, stiffness: 160 } });
  const headText = head.parts.map((p) => p.t).join("");
  const headFont = headlineFont(headText);
  const headTint = col(spec.accentPerBeat?.[head.beat]);

  // ---- captions: the current Short beat's words, ≤ 2 lines per page
  const beat = sb[k];
  const shown = captionWords(beat.words, spec.beats?.[src]?.text);
  const capWidths = shown.map((w) => sansBoldWidth(w, CAP.font) * 1.04 + 2 * CAP.padX);
  const pages = pageWords(capWidths, CAP.w, CAP.gap, CAP.lines);
  let page = 0;
  for (let p = 1; p < pages.length; p++) if (ms >= beat.startMs + (beat.words[pages[p]]?.s ?? 0) - 40) page = p;
  const pFrom = pages[page];
  const pTo = page + 1 < pages.length ? pages[page + 1] : beat.words.length;
  const capVisible = ms < beat.startMs + beat.ms + 600 || k === sb.length - 1;

  // chapter chip: the Short's subject (the chapter it comes from — its number hints "part of an
  // episode"); one line, shrunk to fit 860 px
  const chap = short.chapter;
  // mono advance 0.6 em + 2 px tracking per character
  const chipFont = chap ? Math.min(26, Math.floor((760 / Math.max(1, chap.label.length) - 2) / 0.6)) : 26;
  const markPop = spring({ frame, fps, config: { damping: 18 } });

  // ---- cover: the first COVER_FRAMES are a full-screen title card. It is the Short's thumbnail:
  // YouTube's auto-pick and the app's frame picker land on the first frame, and make-short also
  // renders it as a PNG for a custom thumbnail upload (publish-short.mjs).
  if (frame < COVER_FRAMES) return <ShortCover spec={spec} chapter={chap} />;

  return (
    <AbsoluteFill style={{ backgroundColor: BG, fontFamily: SANS, overflow: "hidden" }}>
      {/* ---- the diagram window */}
      <div style={{ position: "absolute", left: 0, top: WIN.y, width: WIN.w, height: WIN.h, overflow: "hidden" }}>
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: 1920,
            height: 1080,
            transformOrigin: "0 0",
            transform: `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${view.s.toFixed(4)})`,
          }}
        >
          {/* grid beyond the scene's 1920x1080, aligned with DiagramExplainer's own */}
          <div style={{ position: "absolute", left: -1920, top: -1088, width: 5760, height: 3264, backgroundImage: GRID, backgroundSize: "64px 64px" }} />
          {/* time shift: a Sequence starting (frame − srcFrame) makes its child see srcFrame, and
              as long as the episode (so useVideoConfig inside is the episode's). Not <Freeze>:
              that clamps to this composition's (much shorter) length. */}
          <Sequence from={frame - srcFrame} durationInFrames={episodeFrames} layout="none">
            <DiagramExplainer {...(timeline as TimelineProps)} bare />
          </Sequence>
        </div>
        {/* soft top/bottom edges into the text bands */}
        <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 70, background: `linear-gradient(180deg, ${BG}, ${BG}00)` }} />
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 70, background: `linear-gradient(0deg, ${BG}, ${BG}00)` }} />
      </div>

      {/* ---- channel mark */}
      <div
        style={{
          position: "absolute",
          top: 62,
          left: 0,
          right: 0,
          textAlign: "center",
          fontFamily: MONO,
          fontWeight: 700,
          fontSize: 28,
          letterSpacing: 5,
          color: ACCENT,
          opacity: 0.85 * markPop,
        }}
      >
        &gt;_ HOWDEVWORKS
      </div>

      {/* ---- chapter chip */}
      {chap ? (
        <div style={{ position: "absolute", top: 128, left: 0, right: 0, display: "flex", justifyContent: "center" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 14,
              fontFamily: MONO,
              fontWeight: 700,
              fontSize: 26,
              letterSpacing: 2,
              color: TEXT,
              background: "#ffffff",
              border: `2px solid ${accent}66`,
              borderRadius: 999,
              padding: "8px 24px",
            }}
          >
            <span style={{ width: 14, height: 14, borderRadius: 7, background: accent }} />
            <span style={{ color: accent }}>{String(chap.number).padStart(2, "0")}</span>
            <span style={{ whiteSpace: "nowrap", fontSize: chipFont }}>{chap.label.toUpperCase()}</span>
          </div>
        </div>
      ) : null}

      {/* ---- headline band */}
      <div
        key={`h${headSince}`}
        style={{
          position: "absolute",
          top: HEAD.top,
          left: (SHORT_W - HEAD.w) / 2,
          width: HEAD.w,
          height: 210,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          fontFamily: SANS,
          fontWeight: 900,
          fontSize: headFont,
          lineHeight: 1.04,
          letterSpacing: -1,
          color: TEXT,
          textShadow: HARD_SHADOW,
          opacity: headPop,
          transform: `translateY(${(1 - headPop) * 26}px) scale(${0.96 + 0.04 * headPop})`,
        }}
      >
        <div>
          {head.parts.map((p, i) => (
            <span key={i} style={p.tint ? { color: headTint } : undefined}>
              {p.t}
            </span>
          ))}
        </div>
      </div>

      {/* ---- karaoke captions */}
      {capVisible && CAPTIONS_ON ? (
        <div
          style={{
            position: "absolute",
            top: CAP.top,
            left: (SHORT_W - CAP.w) / 2,
            width: CAP.w,
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            alignContent: "flex-start",
            columnGap: CAP.gap,
            rowGap: 6,
          }}
        >
          {beat.words.slice(pFrom, pTo).map((w, j) => {
            const i = pFrom + j;
            const abs = beat.startMs + w.s;
            const end = abs + w.d;
            // lit from just before the word until just after it — but never into the next word
            const next = beat.words[i + 1];
            const off = Math.min(end + 120, next ? beat.startMs + next.s - 40 : Infinity);
            const active = ms >= abs - 40 && ms < off;
            const spoken = ms >= off;
            return (
              <span
                key={i}
                style={{
                  fontFamily: SANS,
                  fontWeight: 800,
                  fontSize: CAP.font,
                  lineHeight: CAP.lineH,
                  padding: `0 ${CAP.padX}px`,
                  borderRadius: 12,
                  color: active ? "#ffffff" : spoken ? TEXT : FAINT,
                  background: active ? accent : "transparent",
                  textShadow: active ? "none" : HARD_SHADOW,
                  whiteSpace: "pre",
                }}
              >
                {shown[i]}
              </span>
            );
          })}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

// ---------- cover / thumbnail (1080x1920): white grid paper, the chapter in huge type, the
// episode it comes from above it, the hook query below. One accent colour, like the video.
export const COVER_FRAMES = 12; // 0.4 s
const coverLines = (t: string, maxChars = 9): string[] => {
  const out: string[] = [];
  for (const w of t.toUpperCase().split(/\s+/).filter(Boolean)) {
    const last = out[out.length - 1];
    if (last && (last + " " + w).length <= maxChars) out[out.length - 1] = last + " " + w;
    else out.push(w);
  }
  return out.slice(0, 4);
};
export const ShortCover: React.FC<{ spec: Spec; chapter?: { number: number; label: string } }> = ({ spec, chapter }) => {
  const big = chapter?.label || spec.title || "HOW DEV WORKS";
  const lines = coverLines(big);
  const longest = Math.max(4, ...lines.map((l) => l.length));
  const size = Math.round(Math.min(176, 940 / (longest * 0.66)));
  // the episode's punch line: its title up to the first "?" / ":" / "—" (drops the descriptor tail)
  const eyebrow = ((spec.title || "").match(/^[^?:—|]*\??/)?.[0] ?? "").trim().toUpperCase();
  const hook = spec.hook?.text ?? "";
  const hookFont = Math.min(34, Math.floor(860 / (Math.max(10, hook.length + 2) * 0.6)));
  const nWords = lines.join(" ").split(" ").length;
  let wi = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: BG, fontFamily: SANS, overflow: "hidden" }}>
      <AbsoluteFill style={{ backgroundImage: GRID, backgroundSize: "64px 64px", backgroundPosition: "-1px -1px" }} />
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 14, background: ACCENT }} />
      <div style={{ position: "absolute", top: 120, left: 0, right: 0, textAlign: "center", fontFamily: MONO, fontWeight: 700, fontSize: 32, letterSpacing: 6, color: ACCENT }}>
        &gt;_ HOWDEVWORKS
      </div>
      <div style={{ position: "absolute", left: 80, right: 80, top: 0, bottom: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 34 }}>
        {eyebrow && eyebrow !== big.toUpperCase() ? (
          <div style={{ alignSelf: "flex-start", fontFamily: MONO, fontWeight: 700, fontSize: 30, letterSpacing: 3, color: ACCENT, background: "#ffffff", border: `2px solid ${ACCENT}55`, borderRadius: 999, padding: "10px 26px", maxWidth: 920, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {chapter ? String(chapter.number).padStart(2, "0") + " · " : ""}{eyebrow}
          </div>
        ) : null}
        <div>
          {lines.map((line, li) => (
            <div key={li} style={{ fontWeight: 900, fontSize: size, lineHeight: 0.98, letterSpacing: -2, color: TEXT, whiteSpace: "nowrap" }}>
              {line.split(" ").map((w, k) => {
                const hit = ++wi === nWords; // last word in the accent
                return (
                  <span key={k} style={{ color: hit ? ACCENT : TEXT }}>
                    {k ? " " : ""}
                    {w}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <div style={{ width: 160, height: 12, borderRadius: 6, background: ACCENT }} />
        {hook ? (
          <div style={{ marginTop: 26, alignSelf: "stretch", background: "#ffffff", border: "2px solid #cfd8e3", borderRadius: 20, boxShadow: "0 18px 40px #0f172a14", overflow: "hidden" }}>
            <div style={{ height: 42, background: "#f1f5f9", borderBottom: "2px solid #e2e8f0", display: "flex", alignItems: "center", padding: "0 20px", gap: 9 }}>
              {[0, 1, 2].map((d) => <div key={d} style={{ width: 13, height: 13, borderRadius: 7, background: "#cbd5e1" }} />)}
            </div>
            <div style={{ padding: "26px 30px", fontFamily: MONO, fontSize: hookFont, color: TEXT, whiteSpace: "nowrap", overflow: "hidden" }}>
              <span style={{ color: ACCENT }}>› </span>
              {hook}
            </div>
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
