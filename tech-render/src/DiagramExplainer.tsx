import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  interpolate,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Lottie, type LottieAnimationData } from "@remotion/lottie";
import { MONO, SANS } from "./fonts";
import { ICON_GEOMETRY, ICON_STROKE, RING_PAD, freshIconLottie, freshRingLottie, type IconName } from "./elements/icons";
import { CAPTION, CAPTIONS_ON, CARD, CHIP, STATUS, captionPages, chipWidth, fitCard, statusSize } from "./textFit";
import { planStage, union, type Box, type Cam, type SafeArea, type StageEl, type StagePlan } from "./stage";
import { CodeBlock } from "./elements/CodeBlock"; // panel kind "code"
import { asCodePanel, codeFocusBeats } from "./codeLayout";
import { DataPanel, dataFocusBeats, isDataKind } from "./elements/DataPanel";
const STILL_CAM: Cam = { tx: 0, ty: 0, s: 1 };

// Spec-driven diagram explainer — the whole video comes from props.spec
// (see specs/*.json + check-spec.mjs). One composition renders ANY topic:
// narration beats drive headline swaps, panel pops, edge draws and captions.

export type Word = { w: string; s: number; d: number };
export type Beat = { i: number; startMs: number; ms: number; words: Word[] };

export type SpecPart = { t: string; tint?: boolean };
export type SpecHeadline = { beat: number; parts: SpecPart[] };
export type SpecBadge = { t: string; beat: number; color?: string };
export type SpecPanel = {
  id: string;
  title: string;
  tab?: string; // small label sitting on the card's bottom edge ("orders · table"); statuses own the top
  sub?: string;
  badge?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  beat: number;
  atWord?: number; // pops as the narrator says word #atWord of its beat (see appearF)
  db?: boolean; // legacy: same as icon "database"
  icon?: IconName; // small line icon before `sub` (see PanelIcon)
  color?: string;
  // lifetime (see `endBeat`): leaves at the start of beat `until`; in scene mode it
  // leaves when the next chapter starts unless `keep` (a spine element that carries over)
  until?: number;
  keep?: boolean;
  // fake UI window instead of a card (see WindowPanel): `lines` type in over the beat
  kind?: PanelKind;
  lines?: string[];
  url?: string; // browser address pill (falls back to `sub`)
  typeBeats?: number; // typing spreads over this many beats from the pop (default 1)
};
export type PanelKind = "card" | "terminal" | "browser" | "phone";
export type SpecEdge = {
  id: string;
  path: string;
  beat: number;
  atWord?: number;
  color?: string;
  label?: string;
  lx?: number;
  ly?: number;
  dash?: boolean;
  pulse?: boolean;
  until?: number;
  keep?: boolean;
  // data flow: glowing dots travel the path while a request/data is described as moving
  // (see flowAlpha / FLOW_* below); never outlives the edge itself
  flow?: SpecFlow;
};
export type SpecFlow = {
  dots?: number; // 1-4, default 2
  beat?: number; // first beat the dots run (default: the edge's beat)
  until?: number; // dots stop at the start of this beat (default: beat + 1)
  reverse?: boolean; // travel end → start (a response riding a request edge)
};
// odometer number that rolls from → to when the narrator says it (see CounterChip);
// x,y = top-left like panels; lifetime rules = panels (until / keep / scene mode)
export type SpecCounter = {
  id: string;
  x: number;
  y: number;
  beat: number;
  atWord?: number;
  from: number;
  to: number;
  durationMs?: number; // roll length, default 1200
  prefix?: string;
  suffix?: string;
  label?: string;
  color?: string;
  until?: number;
  keep?: boolean;
};
export type SpecTakeaway = { t: string; color?: string };
// chapter pill (top-right): label + progress dots, switches at each chapter's beat
// context: the running counter shown top-right during the chapter ("100,000,000 ORDERS");
// teaser: one line under the label on the chapter map ("one page reads the whole table")
export type SpecChapter = { beat: number; label: string; context?: string; teaser?: string };
// status badge pinned to a panel's top-right corner after an action lands on it
// ("201 CREATED", "VALID", "CACHE HIT", "403"); a later status on the same panel replaces it
export type StatusTone = "ok" | "err" | "warn" | "info";
export type SpecStatus = { panel: string; beat: number; t: string; tone?: StatusTone; atWord?: number };
export type Spec = {
  id: string;
  title: string;
  voice?: string;
  rate?: string;
  leadMs?: number;
  gapMs?: number;
  tailMs?: number;
  accentPerBeat?: string[];
  hook?: { beat: number; text: string };
  badgeFadeBeat?: number;
  // narration text per beat (make.mjs passes the spec through) — captions re-attach its
  // punctuation to the TTS words (see captionWords)
  beats?: { i?: number; text: string }[];
  compares?: SpecCompare[];
  badges?: SpecBadge[];
  headlines?: SpecHeadline[];
  panels?: SpecPanel[];
  edges?: SpecEdge[];
  takeaways?: SpecTakeaway[];
  takeawaysBeat?: number;
  chapters?: SpecChapter[];
  statuses?: SpecStatus[];
  counters?: SpecCounter[];
  // scene mode: every chapter is its own scene — what a chapter introduced clears when
  // the next chapter starts ("one idea on screen at a time"). Off = one accumulating map.
  scenes?: boolean;
  outro?: string;
  // "what you'll learn": a full-screen map of every chapter, shown for beats [beat, until)
  chapterMap?: { beat: number; until: number };
};

// still: render for a still image (episode thumbnail): no focus dimming and no camera, so every
// element shows at full strength exactly where the spec puts it (the thumbnail crops by spec
// coordinates)
// bare: the scene alone, for a composition that frames and captions it itself (DiagramShort):
// no progress bar, headline, chapter pill, takeaways, outro or captions, and no camera (identity —
// the parent crops by spec coordinates). Focus dimming and everything else stay as in the video.
export type TimelineProps = { spec: Spec; beats: Beat[]; totalMs: number; fps: number; still?: boolean; bare?: boolean };

// ---------- design tokens: white paper with a light grey grid, ONE accent colour.
// Specs still name colours (cyan, red, …) — every name maps to the one accent, so old and
// AI-written specs render in the same single-colour look. Keep in step with elements/theme.ts.
const BG = "#ffffff";
const PANEL = "#ffffff";
const BORDER = "#cfd8e3";
const TEXT = "#0f172a";
const SUB = "#475569";
const FAINT = "#94a3b8";
const ACCENT = "#2563eb";
const GRID = "#e6eaf0"; // background grid lines
const FLOOR_TOP = 640; // the perspective floor's horizon (1080-px frame)
const FLOOR_LINE = "#dde3ec";
const SHADOW = "0 6px 20px #0f172a14";

const PALETTE: Record<string, string> = {
  cyan: ACCENT,
  amber: ACCENT,
  green: ACCENT,
  violet: ACCENT,
  red: ACCENT,
  orange: ACCENT,
  pink: ACCENT,
};
const col = (c?: string): string => (c && PALETTE[c]) || ACCENT;
// one colour: a status reads by its words, not by red/green
const TONE: Record<StatusTone, string> = { ok: ACCENT, err: ACCENT, warn: ACCENT, info: ACCENT };
const DARK_TEXT = "#ffffff"; // text on an accent fill

// exit length in frames — sized to land inside the silent gap between beats
// (default gapMs 350 ≈ 10.5 frames at 30fps), so old items are gone as the next line starts
const EXIT_FRAMES = 10;
// scene push at a chapter change (scene mode): outgoing slides this far left while it fades,
// incoming starts this far right and settles over SCENE_IN_FRAMES
const SCENE_OUT_PX = 110;
const SCENE_IN_PX = 140;
const SCENE_IN_FRAMES = 16;
// cards (and, ×0.75, counters) rise this many px into place as they fade in
const ENTER_RISE = 18;
// same-kind elements of one beat without atWord pop this many frames apart (array order)
const STAGGER_FRAMES = 4;

// word → match key for the emphasis pulse: lowercase, punctuation stripped, plural "s" dropped
const wordKey = (w: string): string => {
  const k = w.toLowerCase().replace(/[^a-z0-9]/g, "");
  return k.length > 3 && k.endsWith("s") ? k.slice(0, -1) : k;
};
const labelKeys = (t?: string): string[] =>
  (t ?? "").split(/[\s\/·|,]+/).map(wordKey).filter((k) => k.length >= 3);

// The beat an element leaves at, or undefined = stays to the end.
// Shared rule with check-spec.mjs (lifetime()) — keep the two in step.
export const endBeat = (
  spec: Pick<Spec, "scenes" | "chapters">,
  el: { beat: number; until?: number; keep?: boolean }
): number | undefined => {
  if (typeof el.until === "number") return el.until;
  if (!spec.scenes || el.keep) return undefined;
  return (spec.chapters ?? []).map((c) => c.beat).find((cb) => cb > el.beat);
};

export const DiagramExplainer: React.FC<TimelineProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const spec = props.spec;
  const beats = props.beats;
  // camera + focus dimming plan: a pure function of spec + beat timings (see stage.ts)
  const stage = React.useMemo(
    () => (beats.length && spec ? buildStage(spec, beats, fps) : null),
    [spec, beats, fps]
  );

  if (!beats.length || !spec || !stage) {
    return <AbsoluteFill style={{ backgroundColor: BG }} />;
  }

  const startF = (b: number) => Math.round(((beats[b]?.startMs ?? 0) / 1000) * fps);
  // frame where word #idx of beat b is spoken (idx clamped to the beat's TTS words;
  // no word timings → the beat start)
  const wordF = (b: number, idx: number) => {
    const ws = beats[b]?.words ?? [];
    if (!ws.length) return startF(b);
    const w = ws[Math.max(0, Math.min(Math.floor(idx), ws.length - 1))];
    return startF(b) + Math.round((w.s / 1000) * fps);
  };
  const msNow = (frame / fps) * 1000;
  const lastBeat = beats.length - 1;

  let beatIdx = 0;
  for (let i = 0; i < beats.length; i++) {
    if (frame >= startF(i)) beatIdx = i;
  }
  const accent = col(spec.accentPerBeat?.[beatIdx]);
  const pop = (atFrame: number) =>
    spring({ frame: frame - atFrame, fps, config: { damping: 12 } });
  // 1 while alive, eases to 0 over EXIT_FRAMES just before its end beat starts
  const life = (el: { beat: number; until?: number; keep?: boolean }): number => {
    const end = endBeat(spec, el);
    if (end === undefined || end >= beats.length) return 1;
    const e = startF(end);
    return interpolate(frame, [e - EXIT_FRAMES, e], [1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic), // no linear fade: eases off, then away
    });
  };
  // entrances vary by kind (all fast, little or no bounce): cards rise + fade, windows grow
  // from 0.96, counters/compares settle, statuses and chips keep the springy pop (`pop`)
  const settle = (atFrame: number, damping = 18) =>
    spring({ frame: frame - atFrame, fps, config: { damping, stiffness: 140, mass: 0.8 } });

  // scene mode: a chapter change is a push — the outgoing scene slides left as it fades
  // (over its EXIT_FRAMES), the incoming one slides in from the right while it pops (first
  // SCENE_IN_FRAMES after it pops — the scene's first-beat elements from their own pop, since
  // those are often word-timed). Per element, so `keep` spine elements stay put; the camera
  // cuts to the new framing at the boundary, when the old scene is already gone.
  const sceneStarts = spec.scenes ? (spec.chapters ?? []).map((c) => c.beat).filter((b) => b > 0) : [];
  const sceneShift = (el: { beat: number; until?: number; keep?: boolean }, at: number): number => {
    if (!sceneStarts.length) return 0;
    let dx = 0;
    const end = endBeat(spec, el);
    if (end !== undefined && sceneStarts.includes(end) && end < beats.length) {
      const e = startF(end);
      const t = interpolate(frame, [e - EXIT_FRAMES, e], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
      dx -= SCENE_OUT_PX * t * t; // ease-in: accelerates away
    }
    if (!el.keep) {
      const cb = Math.max(-1, ...sceneStarts.filter((b) => b <= el.beat));
      if (cb > 0) {
        const s = el.beat === cb ? Math.max(startF(cb), at) : startF(cb);
        const t = interpolate(frame, [s, s + SCENE_IN_FRAMES], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        dx += SCENE_IN_PX * Math.pow(1 - t, 3); // ease-out: decelerates into place
      }
    }
    return dx;
  };

  const badges = spec.badges ?? [];
  const panels = spec.panels ?? [];
  const edges = spec.edges ?? [];
  const takeaways = spec.takeaways ?? [];
  const shrinkBeat = spec.takeawaysBeat ?? lastBeat;
  const hook = spec.hook;
  const hookFade = hook ? startF(hook.beat + 1) : durationInFrames + 10;

  // pop frame of a panel / edge / status: on its named word (atWord), else its beat start
  // staggered STAGGER_FRAMES apart among same-kind, same-beat siblings without atWord
  type Timed = { beat: number; atWord?: number };
  const staggerRank = new Map<Timed, number>();
  for (const list of [panels, edges, spec.statuses ?? [], spec.compares ?? []] as Timed[][]) {
    const seen = new Map<number, number>();
    for (const el of list) {
      if (typeof el.atWord === "number") continue;
      const n = seen.get(el.beat) ?? 0;
      staggerRank.set(el, n);
      seen.set(el.beat, n + 1);
    }
  }
  const appearF = (el: Timed): number =>
    typeof el.atWord === "number"
      ? wordF(el.beat, el.atWord)
      : startF(el.beat) + STAGGER_FRAMES * (staggerRank.get(el) ?? 0);
  // an edge never draws before the panels its endpoints touch have popped (a word-timed
  // panel can pop later in the beat than its arrow would) — see edgeAppearF
  const edgeF = edgeAppearF(spec, panels, edges, appearF);

  // emphasis pulse: on-screen labels light up while the narrator says one of their words
  // (word duration + 150ms, short attack/release) — key → 0..1
  const spokenNow = new Map<string, number>();
  for (const w of beats[beatIdx].words) {
    const k = wordKey(w.w);
    if (k.length < 3) continue;
    const abs = beats[beatIdx].startMs + w.s;
    const end = abs + w.d + 150;
    if (msNow < abs || msNow > end) continue;
    const amt = Math.min(1, (msNow - abs) / 60, (end - msNow) / 90);
    spokenNow.set(k, Math.max(spokenNow.get(k) ?? 0, amt));
  }
  const emphasis = (text?: string): number =>
    spokenNow.size ? Math.max(0, ...labelKeys(text).map((k) => spokenNow.get(k) ?? 0)) : 0;

  const edgeColors = Array.from(new Set(["cyan", ...edges.map((e) => e.color || "cyan")]));

  // ---- data flow + counters (renderers: FlowDots / CounterChip at the end of the file)
  const counters = spec.counters ?? [];
  {
    // counters stagger among themselves like panels/edges/statuses do (see appearF)
    const seen = new Map<number, number>();
    for (const c of counters) {
      if (typeof c.atWord === "number") continue;
      const n = seen.get(c.beat) ?? 0;
      staggerRank.set(c, n);
      seen.set(c.beat, n + 1);
    }
  }
  // focus dimming (stage.ts): 0..1 per element; saying an element's name lifts its dim.
  // The dim of a beat fades in when its focus element actually acts (a word-timed pop can be
  // late in the beat), never while the thing being introduced is not on screen yet.
  const actF = (key: string, b: number): number => {
    const [kind, id] = [key.slice(0, 1), key.slice(2)];
    if (kind === "p") {
      const p = panels.find((x) => x.id === id);
      if (!p) return startF(b);
      if (p.beat === b) return appearF(p);
      const st = (spec.statuses ?? []).find((x) => x.panel === id && x.beat === b);
      return st ? Math.max(appearF(st), appearF(p) + 8) + 6 : startF(b);
    }
    if (kind === "e") {
      const e = edges.find((x) => x.id === id);
      return e && e.beat === b ? edgeF(e) : startF(b);
    }
    if (kind === "c") {
      const c = counters.find((x) => x.id === id);
      return c && c.beat === b ? appearF(c) : startF(b);
    }
    if (kind === "m") {
      const m = (spec.compares ?? []).find((x) => x.id === id);
      return m && m.beat === b ? appearF(m) : startF(b);
    }
    return startF(b);
  };
  const focusNow = stage.focusKeys(beatIdx);
  const dimFadeF = focusNow.length ? Math.min(...focusNow.map((k) => actF(k, beatIdx))) : startF(beatIdx);
  const dimOf = (key: string, label?: string): number =>
    props.still ? 0 : stage.dimAt(key, frame, dimFadeF) * (1 - emphasis(label));
  const cam = props.still || props.bare ? STILL_CAM : stage.camAt(frame);

  const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  // flow dots of an edge: start once the edge has drawn (and not before flow.beat), fade
  // out over EXIT_FRAMES before flow.until starts, and never outlive the edge (life)
  const flowState = (e: SpecEdge): { start: number; alpha: number } => {
    const fb = e.flow?.beat ?? e.beat;
    const start = Math.max(edgeF(e) + FLOW_DELAY_FRAMES, startF(fb));
    const until = e.flow?.until ?? fb + 1;
    const fadeIn = interpolate(frame, [start, start + FLOW_FADE_FRAMES], [0, 1], clamp);
    const end = startF(until);
    const fadeOut = until < beats.length ? interpolate(frame, [end - EXIT_FRAMES, end], [1, 0], clamp) : 1;
    return { start, alpha: frame < start ? 0 : fadeIn * fadeOut * life(e) };
  };

  return (
    <AbsoluteFill style={{ backgroundColor: BG, fontFamily: SANS }}>
      {/* graph-paper grid: full light grey lines, horizontal and vertical */}
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(${GRID} 1px, transparent 1px), linear-gradient(90deg, ${GRID} 1px, transparent 1px)`,
          backgroundSize: "64px 64px",
          backgroundPosition: "-1px -1px",
        }}
      />

      {/* perspective floor: the grid tilts away below the horizon, so the diagram stands on
          something (depth without a second colour); fades out toward the horizon */}
      {!props.bare ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: FLOOR_TOP, bottom: 0, overflow: "hidden", perspective: 700, perspectiveOrigin: "50% 0%" }}>
          <div
            style={{
              position: "absolute",
              left: "-60%",
              width: "220%",
              top: 0,
              height: 1400,
              transformOrigin: "50% 0%",
              transform: "rotateX(72deg)",
              backgroundImage: `linear-gradient(${FLOOR_LINE} 2px, transparent 2px), linear-gradient(90deg, ${FLOOR_LINE} 2px, transparent 2px)`,
              backgroundSize: "96px 96px",
              WebkitMaskImage: "linear-gradient(180deg, transparent 0%, #000 22%, #000 100%)",
              maskImage: "linear-gradient(180deg, transparent 0%, #000 22%, #000 100%)",
            }}
          />
        </div>
      ) : null}

      {/* headline: the new one springs in while the previous one drifts up and fades
          (a crossfade — this used to be a hard cut) */}
      {(() => {
        const hs = spec.headlines ?? [];
        let cur = -1;
        for (let i = 0; i < hs.length; i++) {
          if (frame >= startF(hs[i].beat)) cur = i;
        }
        if (cur < 0 || props.bare) return null;
        const line = (idx: number, opacity: number, dy: number) => {
          const h = hs[idx];
          return (
            <div
              key={idx}
              style={{
                position: "absolute",
                top: 62,
                left: 0,
                right: 0,
                textAlign: "center",
                fontSize: 46,
                fontWeight: 900,
                letterSpacing: -0.5,
                color: TEXT,
                opacity,
                transform: `translateY(${dy}px)`,
              }}
            >
              {h.parts.map((p, pi) => (
                <span key={pi} style={p.tint ? { color: col(spec.accentPerBeat?.[h.beat]) } : undefined}>
                  {p.t}
                </span>
              ))}
            </div>
          );
        };
        const since = frame - startF(hs[cur].beat);
        const s = pop(startF(hs[cur].beat));
        // old line leaves fast and upward, new line rises from below — kept apart
        // vertically so the overlap frames read as motion, not as two stacked texts
        const out = interpolate(since, [0, 6], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        return (
          <>
            {cur > 0 && out > 0 ? line(cur - 1, out * out, -26 * (1 - out)) : null}
            {line(cur, s, (1 - s) * 22)}
          </>
        );
      })()}

      {/* frame marks: numbered section header (top-left), the chapter's running context
          (top-right), the channel mark (bottom-left) and one dash per chapter (bottom-right) */}
      {(() => {
        const cs = spec.chapters ?? [];
        if (props.bare || !cs.length) return null;
        let cur = -1;
        for (let i = 0; i < cs.length; i++) if (frame >= startF(cs[i].beat)) cur = i;
        const s = cur >= 0 ? pop(startF(cs[cur].beat)) : 0;
        const ctx = cur >= 0 ? cs[cur].context : undefined;
        const mark: React.CSSProperties = { position: "absolute", fontFamily: MONO, fontSize: 21, fontWeight: 700, letterSpacing: 2.5, whiteSpace: "nowrap" };
        return (
          <>
            {cur >= 0 ? (
              <div key={`h${cur}`} style={{ ...mark, top: 20, left: 40, color: TEXT, opacity: s, transform: `translateY(${(1 - s) * 6}px)` }}>
                <span style={{ color: ACCENT }}>{String(cur + 1).padStart(2, "0")}</span>
                <span style={{ color: FAINT }}> — </span>
                {cs[cur].label.toUpperCase()}
              </div>
            ) : null}
            {ctx ? (
              <div key={`c${cur}`} style={{ ...mark, top: 20, right: 40, color: SUB, opacity: s }}>
                {ctx.toUpperCase()}
              </div>
            ) : null}
            <div style={{ position: "absolute", left: 0, right: 0, top: 56, height: 1.5, background: BORDER, opacity: 0.8 }} />
            <div style={{ ...mark, bottom: 10, left: 40, fontSize: 16, color: SUB }}>
              <span style={{ display: "inline-block", width: 10, height: 10, background: ACCENT, marginRight: 9, verticalAlign: "0px" }} />
              HOW DEV WORKS
            </div>
            <div style={{ position: "absolute", bottom: 20, right: 40, display: "flex", gap: 6 }}>
              {cs.map((_, i) => (
                <span key={i} style={{ width: i === cur ? 30 : 16, height: 3, borderRadius: 2, background: i <= cur ? ACCENT : BORDER, opacity: i < cur ? 0.5 : 1 }} />
              ))}
            </div>
          </>
        );
      })()}

      {/* chapter map ("what you'll learn"): every chapter as a numbered tile, popping in turn */}
      {(() => {
        const m = spec.chapterMap;
        const cs = spec.chapters ?? [];
        if (!m || props.bare || !cs.length) return null;
        const f0 = startF(m.beat), f1 = startF(m.until);
        if (frame < f0 || frame >= f1 + 8) return null;
        const out = interpolate(frame, [f1 - 2, f1 + 8], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const cols = cs.length > 9 ? 4 : 3;
        const tileW = cols === 4 ? 420 : 520;
        return (
          <div style={{ position: "absolute", left: 0, right: 0, top: 56, bottom: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: out, background: "rgba(255,255,255,0.94)", zIndex: 5 }}>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, ${tileW}px)`, gap: 18 }}>
              {cs.map((c, i) => {
                const t = spring({ frame: frame - f0 - i * 4, fps, config: { damping: 15, stiffness: 150 } });
                return (
                  <div
                    key={i}
                    style={{
                      opacity: t,
                      transform: `translateY(${(1 - t) * 16}px)`,
                      background: PANEL,
                      border: `2px solid ${BORDER}`,
                      borderRadius: 14,
                      padding: "20px 24px",
                      boxShadow: SHADOW,
                      display: "flex",
                      gap: 14,
                      alignItems: "flex-start",
                    }}
                  >
                    <span style={{ fontFamily: MONO, fontWeight: 700, fontSize: 28, color: ACCENT }}>{String(i + 1).padStart(2, "0")}</span>
                    <div style={{ minWidth: 0 }}>
                      {c.teaser ? <div style={{ fontFamily: MONO, fontSize: 19, color: SUB, marginBottom: 6 }}>{c.teaser}</div> : null}
                      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 27, letterSpacing: 1, color: TEXT }}>{c.label.toUpperCase()}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* job badge strip */}
      {badges.length
        ? (() => {
            const visible = frame >= startF(badges[0].beat);
            const fadeAt = startF(spec.badgeFadeBeat ?? panels[0]?.beat ?? lastBeat + 1);
            const opacity = visible
              ? frame < fadeAt
                ? 1
                : interpolate(frame, [fadeAt, fadeAt + 10], [1, 0], {
                    extrapolateLeft: "clamp",
                    extrapolateRight: "clamp",
                  })
              : 0;
            if (opacity <= 0) return null;
            return (
              <div
                style={{
                  position: "absolute",
                  top: 168,
                  left: 0,
                  right: 0,
                  display: "flex",
                  justifyContent: "center",
                  gap: 14,
                  opacity,
                }}
              >
                {badges.map((bdg, i) => {
                  const s = pop(startF(bdg.beat) + 3 + i * 5);
                  const c = col(bdg.color);
                  return (
                    <div
                      key={i}
                      style={{
                        transform: `scale(${0.6 + 0.4 * s})`,
                        opacity: s,
                        fontFamily: MONO,
                        fontSize: 22,
                        fontWeight: 700,
                        color: c,
                        border: `1.5px solid ${c}55`,
                        background: `${c}14`,
                        borderRadius: 999,
                        padding: "8px 18px",
                      }}
                    >
                      {bdg.t}
                    </div>
                  );
                })}
              </div>
            );
          })()
        : null}

      {/* cold open (hook): the query in a terminal window — centred on its own screen, or in the
          upper band when a card already shares the hook beat (see hookShares / SAFE_HOOK_TOP) */}
      {hook
        ? (() => {
            const s0 = startF(hook.beat);
            const t = frame - s0;
            const fade = interpolate(frame, [hookFade - 8, hookFade + 6], [1, 0], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
            if (fade <= 0 || t < 0) return null;
            const beatF = (beats[hook.beat].ms / 1000) * fps;
            const len = hook.text.length;
            // type at a natural ~14 chars/s, done by 70 % of the beat at the latest
            const typeEnd = 10 + Math.max(12, Math.min(len * 2.2, beatF * 0.7 - 10));
            const chars = Math.round(interpolate(t, [10, typeEnd], [0, len], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
            const c = col(spec.accentPerBeat?.[hook.beat]);
            const enter = spring({ frame: t, fps, config: { damping: 18, stiffness: 120 } });
            const drift = interpolate(t, [0, beatF], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            const scale = (0.95 + 0.05 * enter) * (1 + 0.025 * drift) * (0.985 + 0.015 * fade);
            const { fontSize, width, height, top } = hookLayout(spec, !!props.bare);
            const isSql = HOOK_SQL.test(hook.text);
            const done = t >= typeEnd + 4;
            const sweep = ((t - typeEnd) / 36) % 1;
            // light syntax colour: SQL keywords in the accent, numbers amber, quoted text green
            const tokens = hook.text.match(/\s+|'[^']*'?|"[^"]*"?|\d+(\.\d+)?|[A-Za-z_][\w.]*|./g) ?? [hook.text];
            let left = chars;
            const typed = tokens.map((tok, i) => {
              if (left <= 0) return null;
              const part = tok.slice(0, left);
              left -= tok.length;
              const color = /^\d/.test(tok) || (isSql && HOOK_SQL_WORDS.has(tok.toUpperCase())) ? c : /^['"]/.test(tok) ? SUB : TEXT;
              return <span key={i} style={{ color }}>{part}</span>;
            });
            return (
              <div style={{ position: "absolute", inset: 0, opacity: fade * Math.min(1, enter * 1.4), pointerEvents: "none" }}>
                <div
                  style={{
                    position: "absolute",
                    left: 960 - 900,
                    top: top + height / 2 - 420,
                    width: 1800,
                    height: 840,
                    background: `radial-gradient(ellipse at center, ${c}14 0%, ${c}08 35%, transparent 65%)`,
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    left: 960 - width / 2,
                    top,
                    width,
                    height,
                    transform: `translateY(${((1 - enter) * 28 - (1 - fade) * 18).toFixed(2)}px) scale(${scale.toFixed(4)})`,
                    transformOrigin: "50% 50%",
                    borderRadius: 18,
                    overflow: "hidden",
                    background: "#ffffff",
                    border: `1.5px solid ${BORDER}`,
                    boxShadow: `0 30px 70px #0f172a1f, 0 0 60px ${c}14`,
                  }}
                >
                  <div
                    style={{
                      height: HOOK_BAR_H,
                      display: "flex",
                      alignItems: "center",
                      padding: "0 22px",
                      background: "#f1f5f9",
                      borderBottom: `1px solid ${BORDER}`,
                      position: "relative",
                    }}
                  >
                    {["#cbd5e1", "#cbd5e1", "#cbd5e1"].map((d, k) => (
                      <div key={k} style={{ width: 14, height: 14, borderRadius: 7, background: d, marginRight: 9 }} />
                    ))}
                    <div style={{ position: "absolute", left: 0, right: 0, textAlign: "center", fontFamily: MONO, fontSize: 17, color: SUB, letterSpacing: 1 }}>
                      {isSql ? "database — query" : "terminal"}
                    </div>
                  </div>
                  <div style={{ padding: "36px 50px 0", fontFamily: MONO, fontSize, lineHeight: 1.35, whiteSpace: "pre", color: TEXT }}>
                    <span style={{ color: c, marginRight: fontSize * 0.5 }}>{isSql ? "›" : "$"}</span>
                    {typed}
                    <span
                      style={{
                        display: "inline-block",
                        width: fontSize * 0.55,
                        height: fontSize * 1.05,
                        marginLeft: 4,
                        verticalAlign: "-0.18em",
                        background: c,
                        opacity: done ? (Math.floor(t / 15) % 2 === 0 ? 0.9 : 0.15) : 0.9,
                      }}
                    />
                  </div>
                  {done ? (
                    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3, background: `${c}1a` }}>
                      <div
                        style={{
                          position: "absolute",
                          top: 0,
                          bottom: 0,
                          width: "32%",
                          left: `${(sweep * 132 - 32).toFixed(2)}%`,
                          background: `linear-gradient(90deg, transparent, ${c}, transparent)`,
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })()
        : null}

      {/* diagram group under the fit-to-content camera (stage.ts): each beat's on-screen
          elements fill the safe area between headline and captions; it glides only when
          that set changes (and clears the takeaway rows once they arrive) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `translate(${cam.tx.toFixed(2)}px, ${cam.ty.toFixed(2)}px) scale(${cam.s.toFixed(4)})`,
          transformOrigin: "0 0",
        }}
      >
        {/* edges (SVG) */}
        <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
          <defs>
            {edgeColors.map((c) => (
              <marker
                key={c}
                id={`arr-${c}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill={col(c)} />
              </marker>
            ))}
          </defs>
          {edges.map((e) => {
            if (frame < edgeF(e)) return null;
            const alive = life(e);
            if (alive <= 0) return null;
            const t = Math.min(frame - edgeF(e), 22);
            const draw = spring({ frame: t, fps, config: { damping: 16 } });
            const c = col(e.color);
            const pulse = e.pulse && beatIdx === e.beat ? 3 + 2.4 * Math.abs(Math.sin(frame / 3)) : 3;
            const op = 0.95 * alive * (1 - EDGE_DIM * dimOf(`e:${e.id}`, e.label));
            const dash = e.dash ? "0.045 0.03" : 1;
            // glow = a wide faint stroke under the line (was a CSS drop-shadow filter — a
            // per-frame blur pass that is slow on GPU-less CI runners)
            return (
              <g key={e.id} transform={`translate(${sceneShift(e, edgeF(e)).toFixed(2)} 0)`}>
                <path
                  d={e.path}
                  fill="none"
                  stroke={c}
                  strokeWidth={pulse + 7}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray={dash}
                  strokeDashoffset={1 - draw}
                  opacity={0.16 * op}
                />
                <path
                  d={e.path}
                  fill="none"
                  stroke={c}
                  strokeWidth={pulse}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray={dash}
                  strokeDashoffset={1 - draw}
                  opacity={op}
                  markerEnd={`url(#arr-${e.color || "cyan"})`}
                />
              </g>
            );
          })}
          {/* data flow: dots riding the edges that have `flow` (over all paths, under panels) */}
          {edges.map((e) => {
            if (!e.flow || frame < edgeF(e)) return null;
            const st = flowState(e);
            if (st.alpha <= 0) return null;
            return (
              <g key={e.id + "-flow"} transform={`translate(${sceneShift(e, edgeF(e)).toFixed(2)} 0)`}>
              <FlowDots
                d={e.path}
                color={col(e.color)}
                dots={e.flow.dots ?? 2}
                reverse={e.flow.reverse === true}
                age={frame - st.start}
                cycle={Math.max(8, Math.round(FLOW_TRAVERSE_S * fps))}
                alpha={st.alpha * (1 - EDGE_DIM * dimOf(`e:${e.id}`, e.label))}
              />
              </g>
            );
          })}
        </svg>

        {/* edge label chips */}
        {edges.map((e) => {
          if (!e.label || frame < edgeF(e) + 14) return null;
          const alive = life(e);
          if (alive <= 0) return null;
          const s = pop(edgeF(e) + 14) * alive;
          const c = col(e.color);
          const em = emphasis(e.label);
          const ld = dimOf(`e:${e.id}`, e.label);
          // sized to its text (MONO advance × chars), centred on lx/ly
          const cw = chipWidth(e.label);
          return (
            <div
              key={e.id + "-lbl"}
              style={{
                position: "absolute",
                left: (e.lx ?? 0) - cw / 2,
                top: (e.ly ?? 0) - CHIP.h / 2,
                width: cw,
                height: CHIP.h,
                boxSizing: "border-box",
                lineHeight: `${CHIP.h - 2 * CHIP.border}px`,
                whiteSpace: "nowrap",
                textAlign: "center",
                transform: `translateX(${sceneShift(e, edgeF(e)).toFixed(2)}px) scale(${0.7 + 0.3 * s})`,
                opacity: s * (1 - EDGE_DIM * ld),
                fontFamily: MONO,
                fontSize: CHIP.font,
                fontWeight: 700,
                color: c,
                background: em > 0 ? `${c}14` : PANEL,
                border: `${CHIP.border}px solid ${em > 0 ? c : `${c}55`}`,
                borderRadius: 999,
                padding: `0 ${CHIP.padX}px`,
                boxShadow: em > 0 ? `0 0 ${16 * em}px ${c}88` : undefined,
              }}
            >
              {e.label}
            </div>
          );
        })}

        {/* panels */}
        {panels.map((p) => {
          if (frame < appearF(p)) return null;
          const alive = life(p);
          if (alive <= 0) return null;
          const isWin = !!p.kind && p.kind !== "card";
          const s = settle(appearF(p), isWin ? 22 : 18);
          // pop flash, or the emphasis pulse while the narrator says the panel's name
          const flash0 = Math.max(0, 1 - (frame - appearF(p)) / 26, 0.8 * emphasis(p.title));
          // active state: the panel being talked about breathes (see activeGlow); merged
          // with the flash by max so it never fights the pop flash / emphasis pulse
          const act = activeGlow(frame, appearF(p), startF(p.beat + 1), p.beat >= lastBeat, emphasis(p.title));
          const flash = Math.max(flash0, act.glow);
          const c = col(p.color || spec.accentPerBeat?.[p.beat]);
          // cards rise ENTER_RISE px into place with a hint of scale; windows grow from 0.96
          const panelScale = (isWin ? 0.96 + 0.04 * s : 0.97 + 0.03 * s) * (0.96 + 0.04 * alive) * act.scale;
          const rise = isWin ? 0 : (1 - s) * ENTER_RISE;
          const dim = dimOf(`p:${p.id}`, p.title);
          const code = asCodePanel(p); // code walkthrough window (src/elements/CodeBlock.tsx)
          if (code)
            return (
              <CodeBlock
                key={p.id}
                p={code}
                frame={frame}
                popF={appearF(p)}
                startF={startF}
                wordF={wordF}
                transform={`translate(${sceneShift(p, appearF(p)).toFixed(2)}px, ${rise.toFixed(2)}px) scale(${panelScale})`}
                opacity={Math.min(1, s) * alive}
                flash={flash}
                accent={c}
                dim={dim}
              />
            );
          // data-structure panels (kind table/array/tree/bars) — see src/elements/
          if (isDataKind(p.kind))
            return (
              <DataPanel
                key={p.id}
                p={p}
                frame={frame}
                fps={fps}
                popF={appearF(p)}
                timing={{
                  at: (b, w) => (typeof w === "number" ? wordF(b, w) : startF(b)),
                  beatEndF: (b) => startF(b) + Math.round(((beats[b]?.ms ?? 0) / 1000) * fps),
                }}
                transform={`translate(${sceneShift(p, appearF(p)).toFixed(2)}px, ${rise.toFixed(2)}px) scale(${panelScale})`}
                opacity={Math.min(1, s) * alive}
                flash={flash}
                accent={c}
                dim={dim}
              />
            );
          if (p.kind && p.kind !== "card")
            return (
              <WindowPanel
                key={p.id}
                p={p}
                kind={p.kind}
                frame={frame}
                fps={fps}
                beats={beats}
                popF={appearF(p)}
                transform={`translate(${sceneShift(p, appearF(p)).toFixed(2)}px, ${rise.toFixed(2)}px) scale(${panelScale})`}
                opacity={Math.min(1, s) * alive}
                flash={flash}
                accent={c}
                dim={dim}
              />
            );
          // text sized to fit the card (see textFit.ts) — an old spec's narrow card shrinks
          // its rows instead of overflowing
          const fit = fitCard({ title: p.title, sub: p.sub, badge: p.badge, icon: !!(p.icon || p.db), w: p.w, h: p.h });
          return (
            <div
              key={p.id}
              style={{
                position: "absolute",
                left: p.x,
                top: p.y,
                width: p.w,
                height: p.h,
                boxSizing: "border-box",
                transform: `translate(${sceneShift(p, appearF(p)).toFixed(2)}px, ${rise.toFixed(2)}px) scale(${panelScale})`,
                opacity: Math.min(1, s) * alive,
                background: PANEL,
                border: `${CARD.border}px solid ${flash > 0 ? c : BORDER}`,
                borderRadius: 14,
                boxShadow: flash > 0 ? `0 0 ${26 * flash}px ${c}55` : SHADOW,
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                padding: `${CARD.padY}px ${CARD.padX}px`,
                gap: CARD.gap,
                overflow: p.tab ? "visible" : "hidden",
              }}
            >
              {p.tab ? (
                <span
                  style={{
                    position: "absolute",
                    bottom: -15,
                    left: 18,
                    fontFamily: MONO,
                    fontSize: 14,
                    fontWeight: 700,
                    letterSpacing: 1.5,
                    color: flash > 0 ? "#ffffff" : c,
                    background: flash > 0 ? c : PANEL,
                    border: `1.5px solid ${flash > 0 ? c : BORDER}`,
                    borderRadius: 8,
                    padding: "3px 10px",
                    whiteSpace: "nowrap",
                  }}
                >
                  {p.tab}
                </span>
              ) : null}
              <div style={{ display: "flex", alignItems: "center", gap: CARD.badgeGap, minWidth: 0 }}>
                {p.badge ? (
                  <span
                    style={{
                      fontFamily: MONO,
                      fontSize: fit.badgeFont,
                      fontWeight: 700,
                      lineHeight: 1.2,
                      color: c,
                      background: `${c}16`,
                      border: `${CARD.badgeBorder}px solid ${c}44`,
                      borderRadius: 6,
                      padding: `1px ${(CARD.badgePadX * fit.titleFont) / CARD.titleFont}px`,
                      flexShrink: 0,
                    }}
                  >
                    {p.badge}
                  </span>
                ) : null}
                <span
                  style={{
                    fontSize: fit.titleFont,
                    fontWeight: 700,
                    lineHeight: CARD.titleLineH,
                    color: TEXT,
                    letterSpacing: (CARD.titleTrack * fit.titleFont) / CARD.titleFont,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {p.title}
                </span>
              </div>
              {p.sub || p.icon || p.db ? (
                <div style={{ display: "flex", alignItems: "center", gap: fit.iconGap, minWidth: 0 }}>
                  {p.icon || p.db ? <PanelIcon name={p.icon ?? "database"} size={fit.icon} drawFrom={appearF(p) + ICON_DRAW_DELAY} /> : null}
                  {p.sub ? (
                    <span
                      style={{
                        fontFamily: MONO,
                        fontSize: fit.subFont,
                        fontWeight: 400,
                        lineHeight: CARD.subLineH,
                        color: SUB,
                        whiteSpace: fit.subWrap ? "pre-line" : "pre",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {p.sub}
                    </span>
                  ) : null}
                </div>
              ) : null}
              <DimVeil dim={dim} />
            </div>
          );
        })}

        {/* status badges: the latest status per panel, pinned over its top-right corner */}
        {(() => {
          const latest = new Map<string, SpecStatus>();
          for (const st of spec.statuses ?? []) {
            if (frame < appearF(st)) continue;
            const prev = latest.get(st.panel);
            if (!prev || st.beat >= prev.beat) latest.set(st.panel, st);
          }
          return [...latest.values()].map((st) => {
            const p = panels.find((x) => x.id === st.panel);
            if (!p) return null;
            // land just after the panel itself has popped, never before it
            const at = Math.max(appearF(st), appearF(p) + 8) + 6;
            if (frame < at) return null;
            const alive = life(p); // a status lives and leaves with its panel
            if (alive <= 0) return null;
            const s = pop(at) * alive;
            const sd = 1 - PILL_DIM * dimOf(`p:${p.id}`, p.title);
            const c = TONE[st.tone ?? "info"] ?? TONE.info;
            const size = statusSize(st.t);
            return (
              <div
                key={`${st.panel}@${st.beat}:${st.t}`}
                style={{
                  position: "absolute",
                  left: p.x + p.w + STATUS.gapX - size.w,
                  top: p.y - STATUS.rise,
                  width: size.w,
                  height: size.h,
                  boxSizing: "border-box",
                  lineHeight: `${size.h}px`,
                  textAlign: "center",
                  transform: `translateX(${sceneShift(p, appearF(p)).toFixed(2)}px) scale(${0.5 + 0.5 * s})`,
                  transformOrigin: "right center",
                  opacity: s * sd,
                  fontFamily: MONO,
                  fontSize: STATUS.font,
                  fontWeight: 700,
                  letterSpacing: STATUS.track,
                  whiteSpace: "nowrap",
                  color: DARK_TEXT,
                  background: c,
                  borderRadius: 999,
                  padding: `0 ${STATUS.padX}px`,
                  boxShadow: `0 0 16px ${c}66`,
                }}
              >
                {st.t}
                {/* landing ring (Lottie overlay): grows out of the pill and fades; it never
                    changes the pill's size, so check-spec/layout geometry stays exact */}
                <StatusRing w={size.w} h={size.h} color={c} from={at} />
              </div>
            );
          });
        })()}

        {/* counters: odometer numbers that roll from → to as the narrator says them */}
        {counters.map((ct) => {
          const at = appearF(ct);
          if (frame < at) return null;
          const alive = life(ct);
          if (alive <= 0) return null;
          const s = settle(at);
          const rollF = Math.max(1, Math.round(((ct.durationMs ?? COUNTER_ROLL_MS) / 1000) * fps));
          const r0 = at + COUNTER_ROLL_DELAY;
          const prog = interpolate(frame, [r0, r0 + rollF], [0, 1], clamp);
          // glow as the roll lands, or while the narrator says the label
          const landed = frame - (r0 + rollF);
          const glow = Math.max(landed >= 0 ? Math.max(0, 1 - landed / 20) : 0, 0.8 * emphasis(ct.label));
          return (
            <CounterChip
              key={ct.id}
              c={ct}
              progress={1 - Math.pow(1 - prog, 3)}
              color={col(ct.color || spec.accentPerBeat?.[ct.beat])}
              transform={`translate(${sceneShift(ct, appearF(ct)).toFixed(2)}px, ${((1 - s) * ENTER_RISE * 0.75).toFixed(2)}px) scale(${(0.94 + 0.06 * s) * (0.96 + 0.04 * alive)})`}
              opacity={s * alive}
              glow={glow}
              dim={dimOf(`c:${ct.id}`, ct.label)}
            />
          );
        })}
        {/* comparisons: two columns whose rows reveal in lockstep (see CompareBlock) */}
        {(spec.compares ?? []).map((cm) => {
          const at = appearF(cm);
          if (frame < at) return null;
          const alive = life(cm);
          if (alive <= 0) return null;
          const n = Math.max(cm.left.rows.length, cm.right.rows.length);
          // row i: at rowBeats[i] if given, else spread over the rest of the appear beat
          const beatEnd = startF(cm.beat) + Math.round(((beats[cm.beat]?.ms ?? 0) / 1000) * fps);
          const gap = Math.max(6, Math.min(24, Math.floor((beatEnd - at - 16) / Math.max(1, n))));
          const rowF = Array.from({ length: n }, (_, i) =>
            typeof cm.rowBeats?.[i] === "number"
              ? Math.max(startF(cm.rowBeats[i]), at + 10)
              : at + 10 + gap * i
          );
          return (
            <CompareBlock
              key={cm.id}
              cm={cm}
              rowF={rowF}
              frame={frame}
              fps={fps}
              pop={settle(at, 20)}
              alive={alive}
              emphasis={emphasis}
              dim={dimOf(`m:${cm.id}`)}
              shift={sceneShift(cm, appearF(cm))}
            />
          );
        })}
      </div>

      {/* takeaways */}
      {!props.bare && frame >= startF(shrinkBeat) + 10
        ? takeaways.map((r, i) => {
            const s = pop(startF(shrinkBeat) + 10 + i * 9);
            const c = col(r.color);
            return (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: 480,
                  top: 690 + i * 74,
                  width: 960,
                  opacity: s,
                  transform: `translateX(${(1 - s) * 60}px)`,
                  display: "flex",
                  alignItems: "center",
                  gap: 18,
                }}
              >
                <div style={{ width: 5, height: 40, borderRadius: 3, background: c, boxShadow: `0 0 12px ${c}88` }} />
                <span style={{ fontFamily: MONO, fontSize: 30, fontWeight: 700, color: TEXT }}>{r.t}</span>
              </div>
            );
          })
        : null}

      {/* outro lockup */}
      {spec.outro && !props.bare
        ? (() => {
            const at = durationInFrames - 55;
            if (frame < at) return null;
            const s = spring({ frame: frame - at, fps, config: { damping: 12 } });
            return (
              <div style={{ position: "absolute", top: 200, left: 0, right: 0, display: "flex", justifyContent: "center", opacity: s }}>
                <div
                  style={{
                    fontFamily: MONO,
                    fontSize: 30,
                    fontWeight: 700,
                    color: PALETTE.green,
                    background: PANEL,
                    border: `2px solid ${PALETTE.green}77`,
                    borderRadius: 16,
                    padding: "18px 34px",
                    transform: `scale(${0.8 + 0.2 * s})`,
                    boxShadow: `0 0 44px ${PALETTE.green}33`,
                  }}
                >
                  {spec.outro}
                </div>
              </div>
            );
          })()
        : null}

      {/* captions: one clean white bar, words appear dark as they are spoken, the current word
          in the accent on a light tint (same paging and word timings as before) */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: CAPTION.bottom - 6,
          display: props.bare || !CAPTIONS_ON ? "none" : "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignContent: "center",
            flexWrap: "wrap",
            columnGap: CAPTION.gap - 2,
            rowGap: CAPTION.rowGap,
            maxWidth: 1920 - 2 * CAPTION.sidePad + 56,
            padding: "14px 28px",
            background: "#ffffffee",
            border: `1.5px solid ${BORDER}`,
            borderRadius: 18,
            boxShadow: "0 10px 30px #0f172a14",
          }}
        >
          {(() => {
            const b = beats[beatIdx];
            // TTS boundaries drop punctuation — show the spec text's tokens where they align
            const shown = captionWords(b.words, spec.beats?.[beatIdx]?.text);
            // at most CAPTION.lines lines: a long beat pages, switching as its first word is said
            const pages = captionPages(shown);
            let page = 0;
            for (let k = 1; k < pages.length; k++)
              if (msNow >= b.startMs + b.words[pages[k]].s - 40) page = k;
            const from = pages[page];
            const to = page + 1 < pages.length ? pages[page + 1] : b.words.length;
            return b.words.slice(from, to).map((w, j) => {
              const i = from + j;
              const abs = b.startMs + w.s;
              const end = abs + w.d;
              const active = msNow >= abs - 40 && msNow < end + 150;
              const spoken = msNow >= end + 150;
              return (
                <span
                  key={i}
                  style={{
                    fontFamily: SANS,
                    fontSize: CAPTION.font + 2,
                    lineHeight: CAPTION.lineH,
                    fontWeight: 600,
                    color: active ? ACCENT : spoken ? TEXT : "#a3adbd",
                    background: active ? `${ACCENT}14` : "transparent",
                    borderRadius: 10,
                    padding: `${CAPTION.padY}px ${CAPTION.padX - 4}px`,
                    whiteSpace: "pre",
                  }}
                >
                  {shown[i]}
                </span>
              );
            });
          })()}
        </div>
      </div>

      {/* narration audio, one clip per beat at its exact start */}
      {beats.map((b) => (
        <Sequence key={b.i} from={startF(b.i)}>
          <Audio src={staticFile(`tts/beat-${String(b.i).padStart(2, '0')}.mp3`)} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

// ---------- focus dimming veil
// Out-of-focus elements are dimmed with an opaque-colour veil (background-coloured, partly
// transparent) laid over them — not CSS filter/opacity on the element, so cards stay opaque
// over the grid and nothing costs a filter pass on GPU-less CI runners.
const VEIL = 0.58; // veil alpha at full dim → content at ~42% brightness
const EDGE_DIM = 0.6; // edges / chips / flow dots: opacity × (1 − EDGE_DIM·dim)
const PILL_DIM = 0.55; // status pills follow their panel
const DimVeil: React.FC<{ dim: number; radius?: number }> = ({ dim, radius }) =>
  dim > 0.001 ? (
    <div
      style={{
        position: "absolute",
        inset: 0,
        borderRadius: radius,
        background: `rgba(255, 255, 255, ${(VEIL * Math.min(1, dim)).toFixed(3)})`,
        pointerEvents: "none",
      }}
    />
  ) : null;

// ---------- stage plan (camera + focus dimming, see stage.ts)
// Every diagram element as a box with its lifetime and the beats it acts on. Statuses and
// edge labels only widen the camera box; their dim follows their panel / edge.
const SAFE = { x0: 80, y0: 150, x1: 1840, y1: 920, minS: 1, maxS: 1.6 };
const HOOK_TOP_SHARED = 196; // cold-open window top when a card shares the hook beat
const HOOK_BAR_H = 46; // its title bar
const SAFE_HOOK_TOP = 420; // …and then the diagram starts below the window (196 + ~190 + margin)
// the hook beat has its own screen unless a panel, compare or counter already pops during it
const hookShares = (spec: Spec) =>
  !!spec.hook && [...(spec.panels ?? []), ...(spec.compares ?? []), ...(spec.counters ?? [])].some((el) => el.beat <= spec.hook!.beat);
// cold-open window geometry (1920x1080 space). bare = drawn inside a vertical Short, whose crop
// shows at most ~1350 px of width: the window narrows and the text shrinks to fit. DiagramShort
// frames exactly this box.
export const hookLayout = (spec: Spec, bare = false) => {
  const len = spec.hook?.text.length ?? 0;
  const maxW = bare ? 1240 : 1640;
  const minW = bare ? 760 : 980;
  const fontSize = Math.min(bare ? 40 : 46, Math.max(24, Math.floor((maxW - 112) / ((len + 3) * MONO_ADV))));
  const width = Math.min(maxW, Math.max(minW, (len + 3) * fontSize * MONO_ADV + 112));
  const height = HOOK_BAR_H + fontSize * 1.35 + 76;
  const top = hookShares(spec) ? HOOK_TOP_SHARED : Math.round(540 - height / 2);
  return { fontSize, width, height, top, left: 960 - width / 2 };
};
const HOOK_SQL = /^\s*(select|insert|update|delete|with|create|alter|drop|begin|explain|vacuum|analyze)\b/i;
const HOOK_SQL_WORDS = new Set(
  "SELECT FROM WHERE AND OR NOT NULL IS IN AS ON JOIN LEFT RIGHT INNER OUTER GROUP BY ORDER LIMIT OFFSET HAVING INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE INDEX ALTER DROP BEGIN COMMIT ROLLBACK EXPLAIN ANALYZE VACUUM WITH DISTINCT COUNT SUM AVG MIN MAX LIKE BETWEEN FOR SHARE LOCK UNIQUE PRIMARY KEY".split(" ")
);
const SAFE_BADGES_TOP = 225; // job badge strip sits at y 168–212
const SAFE_TAKEAWAYS_BOTTOM = 650; // takeaway rows start at y 690
const SAFE_TAKEAWAYS_MIN_S = 0.6; // a full diagram may shrink to clear the takeaways

const pathBox = (d: string): Box | null => {
  const sp = samplePath(d);
  if (sp.len <= 0) return null;
  const pts = Array.from({ length: 33 }, (_, i) => sp.at((sp.len * i) / 32));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const m = 8; // stroke + arrowhead
  return { x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + m, y1: Math.max(...ys) + m };
};

export const buildStage = (spec: Spec, beats: Beat[], fps: number): StagePlan => {
  const startF = (b: number) => Math.round(((beats[b]?.startMs ?? 0) / 1000) * fps);
  const panels = spec.panels ?? [];
  const els: StageEl[] = [];
  const range = (a: number, n: number) => Array.from({ length: Math.max(1, n) }, (_, i) => a + i);
  for (const p of panels) {
    const sts = (spec.statuses ?? []).filter((s) => s.panel === p.id);
    els.push({
      key: `p:${p.id}`,
      beat: p.beat,
      end: endBeat(spec, p),
      box: { x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h },
      focus: [
        ...(p.kind && p.kind !== "card" ? range(p.beat, Math.floor(p.typeBeats ?? 1)) : [p.beat]),
        ...dataFocusBeats(p),
        ...sts.map((s) => s.beat),
        ...codeFocusBeats(p), // code panel steps
      ],
      major: true,
    });
    for (const s of sts) {
      const size = statusSize(s.t);
      const x1 = p.x + p.w + STATUS.gapX;
      els.push({
        key: `s:${p.id}@${s.beat}`,
        beat: Math.max(p.beat, s.beat),
        end: endBeat(spec, p),
        box: { x0: x1 - size.w, y0: p.y - STATUS.rise, x1, y1: p.y - STATUS.rise + size.h },
        focus: [s.beat],
        major: false,
      });
    }
  }
  for (const e of spec.edges ?? []) {
    const boxes: Box[] = [];
    const pb = pathBox(e.path);
    if (pb) boxes.push(pb);
    if (e.label && typeof e.lx === "number" && typeof e.ly === "number") {
      const cw = chipWidth(e.label);
      boxes.push({ x0: e.lx - cw / 2, y0: e.ly - CHIP.h / 2, x1: e.lx + cw / 2, y1: e.ly + CHIP.h / 2 });
    }
    const box = union(boxes);
    if (!box) continue;
    const fb = e.flow?.beat ?? e.beat;
    const fu = e.flow?.until ?? fb + 1;
    els.push({
      key: `e:${e.id}`,
      beat: e.beat,
      end: endBeat(spec, e),
      box,
      focus: [e.beat, ...(e.flow ? range(fb, fu - fb) : [])],
      major: false,
    });
  }
  for (const c of spec.counters ?? []) {
    const { w, h } = counterLayout(c);
    els.push({ key: `c:${c.id}`, beat: c.beat, end: endBeat(spec, c), box: { x0: c.x, y0: c.y, x1: c.x + w, y1: c.y + h }, focus: [c.beat], major: true });
  }
  for (const cm of spec.compares ?? []) {
    els.push({
      key: `m:${cm.id}`,
      beat: cm.beat,
      end: endBeat(spec, cm),
      box: { x0: cm.x, y0: cm.y, x1: cm.x + cm.w, y1: cm.y + compareHeight(cm) },
      focus: [cm.beat, ...(cm.rowBeats ?? [])],
      major: true,
    });
  }
  const badges = spec.badges ?? [];
  const takeawaysAt = (spec.takeaways ?? []).length ? spec.takeawaysBeat ?? beats.length - 1 : Infinity;
  const badgeFade = spec.badgeFadeBeat ?? panels[0]?.beat ?? beats.length;
  const safe = (b: number): SafeArea => {
    const s = { ...SAFE };
    if (spec.hook && b <= spec.hook.beat && hookShares(spec)) s.y0 = Math.max(s.y0, SAFE_HOOK_TOP);
    if (badges.length && b >= badges[0].beat && b < badgeFade) s.y0 = Math.max(s.y0, SAFE_BADGES_TOP);
    if (b >= takeawaysAt) {
      s.y1 = SAFE_TAKEAWAYS_BOTTOM;
      s.minS = SAFE_TAKEAWAYS_MIN_S;
    }
    return s;
  };
  return planStage({
    els,
    nBeats: beats.length,
    startF,
    sceneStarts: spec.scenes ? (spec.chapters ?? []).map((c) => c.beat) : [],
    safe,
    dimAllFrom: Number.isFinite(takeawaysAt) ? takeawaysAt : undefined,
  });
};

// ---------- window panels (kind: terminal | browser | phone)
// A fake UI window that is the stage of the explanation: the real command, request or app
// screen, its `lines` typing in over the beat it pops on (or `typeBeats` beats).
// Rendered inside the diagram group like any panel, so it obeys lifetimes, scene exits,
// the scene ease-in and the takeaways shrink; occupies exactly x,y,w,h (border-box) so a
// status badge lands on its corner.
// GEOMETRY CONTRACT — check-spec.mjs (windowNeeds) mirrors every number below so a spec whose
// lines would not fit fails validation with the needed size instead of clipping. Keep in step.
const WIN_BORDER = 1.5;
const MONO_ADV = 0.6; // JetBrains Mono advance width, em
const TERM = { bar: 34, padY: 12, padX: 16, font: 16, lineH: 25 };
const BROW = { bar: 44, padTop: 10, heading: 34, padBottom: 12, padX: 18, font: 16, lineH: 25 };
const PHONE = { bezel: 8, status: 28, header: 44, listPad: 4, home: 16, padX: 16, font: 15, rowH: 36 };
const PHONE_SCREEN = "#f8fafc"; // light screen inside the dark bezel
const TL_DOTS = ["#cbd5e1", "#cbd5e1", "#cbd5e1"]; // window dots: neutral grey (one accent colour)

type WindowPanelProps = {
  p: SpecPanel;
  kind: Exclude<PanelKind, "card">;
  frame: number;
  fps: number;
  beats: Beat[];
  popF: number; // frame the panel pops on — typing starts just after it
  transform: string;
  opacity: number;
  flash: number;
  accent: string;
  dim: number;
};

// how many characters of `lines` are visible at `frame` — deterministic, no state
const typedChars = (
  lines: string[],
  frame: number,
  fps: number,
  beats: Beat[],
  beat: number,
  popF: number,
  typeBeats: number
): number => {
  const total = lines.reduce((n, l) => n + l.length, 0);
  const lb = Math.min(beats.length - 1, beat + Math.max(1, Math.floor(typeBeats)) - 1);
  const endMs = (beats[lb]?.startMs ?? 0) + (beats[lb]?.ms ?? 0);
  const t0 = popF + 8; // let the pop settle first
  const t1 = Math.max(Math.round((endMs / 1000) * fps) - 4, t0 + 1);
  return Math.round(
    interpolate(frame, [t0, t1], [0, total], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  );
};

const TrafficLights: React.FC = () => (
  <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
    {TL_DOTS.map((d) => (
      <span key={d} style={{ width: 12, height: 12, borderRadius: 6, background: d, opacity: 0.85 }} />
    ))}
  </div>
);

const WindowPanel: React.FC<WindowPanelProps> = ({
  p,
  kind,
  frame,
  fps,
  beats,
  popF,
  transform,
  opacity,
  flash,
  accent,
  dim,
}) => {
  const lines = p.lines ?? [];
  let left = typedChars(lines, frame, fps, beats, p.beat, popF, p.typeBeats ?? 1);
  // per line: the visible slice, and which line the cursor sits on
  let cursorLine = lines.length - 1;
  const shown = lines.map((l, i) => {
    const n = Math.min(l.length, Math.max(0, left));
    if (left >= 0 && left < l.length && cursorLine === lines.length - 1) cursorLine = i;
    left -= l.length;
    return l.slice(0, n);
  });
  // a line is on screen once typing has reached it (an empty line counts as reached)
  const reached = (i: number) => i <= cursorLine;
  const cursorOn = Math.floor(frame / 8) % 2 === 0;

  const frameStyle: React.CSSProperties = {
    position: "absolute",
    left: p.x,
    top: p.y,
    width: p.w,
    height: p.h,
    boxSizing: "border-box",
    transform,
    opacity,
    border: `${WIN_BORDER}px solid ${flash > 0 ? accent : BORDER}`,
    boxShadow: flash > 0 ? `0 0 ${26 * flash}px ${accent}55` : "0 10px 28px #0f172a1a",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
  };
  const lineStyle = (lineH: number, font: number): React.CSSProperties => ({
    height: lineH,
    lineHeight: `${lineH}px`,
    fontFamily: MONO,
    fontSize: font,
    whiteSpace: "pre",
    flexShrink: 0,
  });

  if (kind === "terminal") {
    return (
      <div style={{ ...frameStyle, background: BG, borderRadius: 12 }}>
        <div
          style={{
            height: TERM.bar,
            flexShrink: 0,
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "0 14px",
            background: PANEL,
            borderBottom: `1px solid ${BORDER}`,
          }}
        >
          <TrafficLights />
          <span style={{ fontFamily: MONO, fontSize: 13, color: SUB, whiteSpace: "nowrap" }}>{p.title}</span>
        </div>
        <div style={{ padding: `${TERM.padY}px ${TERM.padX}px`, display: "flex", flexDirection: "column" }}>
          {shown.map((t, i) => {
            if (!reached(i)) return null;
            const prompt = lines[i].startsWith("$ ");
            const head = prompt ? t.slice(0, 2) : "";
            const body = prompt ? t.slice(2) : t;
            return (
              <div key={i} style={{ ...lineStyle(TERM.lineH, TERM.font), color: prompt ? TEXT : SUB }}>
                {head ? <span style={{ color: accent, fontWeight: 700 }}>{head}</span> : null}
                {body}
                {i === cursorLine ? (
                  <span
                    style={{
                      display: "inline-block",
                      width: TERM.font * MONO_ADV,
                      height: TERM.font + 2,
                      marginLeft: 1,
                      verticalAlign: "middle",
                      background: accent,
                      opacity: cursorOn ? 0.9 : 0,
                    }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
        <DimVeil dim={dim} />
      </div>
    );
  }

  if (kind === "browser") {
    const url = p.url ?? p.sub ?? "";
    return (
      <div style={{ ...frameStyle, background: PANEL, borderRadius: 12 }}>
        <div
          style={{
            height: BROW.bar,
            flexShrink: 0,
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            gap: 16,
            padding: "0 14px",
            background: PANEL,
            borderBottom: `1px solid ${BORDER}`,
          }}
        >
          <TrafficLights />
          <div
            style={{
              flex: 1,
              height: 26,
              borderRadius: 13,
              background: BG,
              border: `1px solid ${BORDER}`,
              boxSizing: "border-box",
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "0 12px",
              fontFamily: MONO,
              fontSize: 13,
              color: SUB,
              whiteSpace: "nowrap",
            }}
          >
            <span style={{ width: 7, height: 7, borderRadius: 4, background: accent, flexShrink: 0 }} />
            {url}
          </div>
        </div>
        <div
          style={{
            padding: `${BROW.padTop}px ${BROW.padX}px ${BROW.padBottom}px`,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              height: BROW.heading,
              lineHeight: `${BROW.heading}px`,
              flexShrink: 0,
              fontSize: 19,
              fontWeight: 800,
              color: TEXT,
              whiteSpace: "nowrap",
            }}
          >
            {p.title}
          </div>
          {shown.map((t, i) =>
            reached(i) ? (
              <div key={i} style={{ ...lineStyle(BROW.lineH, BROW.font), color: i === 0 ? TEXT : SUB }}>
                {t}
              </div>
            ) : null
          )}
        </div>
        <DimVeil dim={dim} />
      </div>
    );
  }

  // phone: device frame → screen (status bar + notch, app header, list rows, home bar)
  return (
    <div style={{ ...frameStyle, background: "#1e293b", borderRadius: 38, padding: PHONE.bezel }}>
      <div
        style={{
          flex: 1,
          borderRadius: 30,
          background: PHONE_SCREEN,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          position: "relative",
        }}
      >
        <div
          style={{
            height: PHONE.status,
            flexShrink: 0,
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 22px",
            fontFamily: MONO,
            fontSize: 12,
            fontWeight: 700,
            color: TEXT,
            position: "relative",
          }}
        >
          <span>9:41</span>
          <span
            style={{
              position: "absolute",
              left: "50%",
              top: 0,
              width: 84,
              height: 20,
              marginLeft: -42,
              borderRadius: "0 0 12px 12px",
              background: "#000",
            }}
          />
          <span style={{ width: 20, height: 10, borderRadius: 3, border: `1.5px solid ${SUB}`, boxSizing: "border-box", padding: 1 }}>
            <span style={{ display: "block", width: "70%", height: "100%", borderRadius: 1, background: TEXT }} />
          </span>
        </div>
        <div
          style={{
            height: PHONE.header,
            flexShrink: 0,
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: `0 ${PHONE.padX}px`,
            background: PANEL,
            borderBottom: `1px solid ${BORDER}`,
          }}
        >
          <span style={{ width: 4, height: 20, borderRadius: 2, background: accent, flexShrink: 0 }} />
          <span style={{ fontSize: 18, fontWeight: 800, color: TEXT, whiteSpace: "nowrap" }}>{p.title}</span>
        </div>
        <div style={{ padding: `${PHONE.listPad}px 0`, display: "flex", flexDirection: "column" }}>
          {shown.map((t, i) =>
            reached(i) ? (
              <div
                key={i}
                style={{
                  ...lineStyle(PHONE.rowH, PHONE.font),
                  boxSizing: "border-box",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: `0 ${PHONE.padX}px`,
                  borderBottom: "1px solid #e2e8f0",
                  color: TEXT,
                }}
              >
                <span style={{ width: 7, height: 7, borderRadius: 4, background: accent, flexShrink: 0 }} />
                {t}
              </div>
            ) : null
          )}
        </div>
        <span
          style={{
            position: "absolute",
            left: "50%",
            bottom: 6,
            width: 90,
            height: 4,
            marginLeft: -45,
            borderRadius: 2,
            background: SUB,
            opacity: 0.6,
          }}
        />
      </div>
      <DimVeil dim={dim} />
    </div>
  );
};

// ---------- data flow along edges (edge.flow)
// Dots ride the edge's own path while a request / data is described as moving. Positions come
// from a tiny SVG path parser + arc-length sampler (pure math, deterministic per frame, cached
// per path string) — absolute and relative M/L/H/V/C/Q/Z, multi-segment and multi-subpath.
const FLOW_TRAVERSE_S = 1.2; // one trip along the path
const FLOW_DELAY_FRAMES = 16; // let the edge finish drawing itself before the first dot
const FLOW_FADE_FRAMES = 8;
const CURVE_STEPS = 24; // polyline resolution per curve segment

type PathSampler = { len: number; at: (dist: number) => { x: number; y: number } };
const SAMPLERS = new Map<string, PathSampler>();

export const samplePath = (d: string): PathSampler => {
  const cached = SAMPLERS.get(d);
  if (cached) return cached;
  // flatten to points with cumulative arc length; a mid-path M adds a point at zero extra
  // length (a jump, not a stroke)
  const xs: number[] = [];
  const ys: number[] = [];
  const cs: number[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const add = (nx: number, ny: number, stroke: boolean) => {
    const prev = cs.length ? cs[cs.length - 1] : 0;
    cs.push(stroke && xs.length ? prev + Math.hypot(nx - x, ny - y) : prev);
    xs.push(nx);
    ys.push(ny);
    x = nx;
    y = ny;
  };
  const toks = d.match(/[MLHVCQZmlhvcqz]|[-+]?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const isCmd = (t: string) => /^[a-zA-Z]$/.test(t);
  let i = 0;
  let cmd = "";
  const num = () => (i < toks.length && !isCmd(toks[i]) ? Number(toks[i++]) : NaN);
  while (i < toks.length) {
    if (isCmd(toks[i])) {
      cmd = toks[i++];
      if (cmd === "Z" || cmd === "z") {
        add(sx, sy, true);
        continue;
      }
    } else if (!cmd || cmd === "Z" || cmd === "z") break; // stray numbers: stop
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    const C = cmd.toUpperCase();
    if (C === "M") {
      const nx = ox + num();
      const ny = oy + num();
      if (!Number.isFinite(nx + ny)) break;
      add(nx, ny, false);
      sx = nx;
      sy = ny;
      cmd = rel ? "l" : "L"; // extra pairs after M are line-tos
    } else if (C === "L" || C === "H" || C === "V") {
      const nx = C === "V" ? x : ox + num();
      const ny = C === "H" ? y : oy + num();
      if (!Number.isFinite(nx + ny)) break;
      add(nx, ny, true);
    } else if (C === "C" || C === "Q") {
      const n = C === "C" ? 6 : 4;
      const v: number[] = [];
      for (let k = 0; k < n; k++) v.push((k % 2 ? oy : ox) + num());
      if (!v.every(Number.isFinite)) break;
      const [x0, y0] = [x, y];
      for (let s = 1; s <= CURVE_STEPS; s++) {
        const u = s / CURVE_STEPS;
        const w = 1 - u;
        if (C === "C")
          add(
            w * w * w * x0 + 3 * w * w * u * v[0] + 3 * w * u * u * v[2] + u * u * u * v[4],
            w * w * w * y0 + 3 * w * w * u * v[1] + 3 * w * u * u * v[3] + u * u * u * v[5],
            true
          );
        else add(w * w * x0 + 2 * w * u * v[0] + u * u * v[2], w * w * y0 + 2 * w * u * v[1] + u * u * v[3], true);
      }
    } else break; // A/S/T are not used by specs
  }
  const len = cs.length ? cs[cs.length - 1] : 0;
  const at = (dist: number) => {
    if (!xs.length) return { x: 0, y: 0 };
    const t = Math.max(0, Math.min(len, dist));
    let lo = 0;
    let hi = cs.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cs[mid] < t) lo = mid;
      else hi = mid;
    }
    const span = cs[hi] - cs[lo];
    const u = span > 0 ? (t - cs[lo]) / span : 1;
    return { x: xs[lo] + (xs[hi] - xs[lo]) * u, y: ys[lo] + (ys[hi] - ys[lo]) * u };
  };
  const sampler = { len, at };
  SAMPLERS.set(d, sampler);
  return sampler;
};

// `dots` glowing dots, emitted one after another from the path start (so none pops in
// mid-path), each looping start → end every `cycle` frames, fading at both ends
const FlowDots: React.FC<{
  d: string;
  color: string;
  dots: number;
  reverse: boolean;
  age: number; // frames since the flow started
  cycle: number;
  alpha: number;
}> = ({ d, color, dots, reverse, age, cycle, alpha }) => {
  const path = samplePath(d);
  if (path.len <= 0) return null;
  const n = Math.max(1, Math.min(4, Math.round(dots)));
  return (
    <g>
      {Array.from({ length: n }, (_, k) => {
        const local = age / cycle - k / n;
        if (local < 0) return null;
        const t = local % 1;
        const p = path.at((reverse ? 1 - t : t) * path.len);
        const o = alpha * Math.min(1, t / 0.08, (1 - t) / 0.08);
        if (o <= 0) return null;
        return (
          <g key={k} opacity={o}>
            <circle cx={p.x} cy={p.y} r={11} fill={color} opacity={0.18} />
            <circle cx={p.x} cy={p.y} r={7.5} fill={color} opacity={0.35} />
            <circle cx={p.x} cy={p.y} r={5.5} fill={color} />
            <circle cx={p.x} cy={p.y} r={2.2} fill="#ffffff" opacity={0.75} />
          </g>
        );
      })}
    </g>
  );
};

// ---------- counters (spec.counters): odometer chips
// Every digit is a little strip that rolls; the units spin, higher places tick over only as
// the places below pass 9 → 0 (a real odometer). All slots of the final width are shown from
// the start, leading zeros dimmed, so the chip never changes size mid-roll. Thousands
// separators / decimal point are placed by hand (no toLocaleString — no locale surprises).
// GEOMETRY CONTRACT — check-spec.mjs (counterSize) mirrors these numbers. Keep in step.
const COUNTER = { border: 1.5, padX: 20, padY: 10, font: 44, lineH: 52, labelFont: 14, labelTrack: 2, labelLineH: 20, labelGap: 2 };
const COUNTER_ROLL_MS = 1200;
const COUNTER_ROLL_DELAY = 4; // frames after the pop starts

const decimalsOf = (n: number): number => {
  const m = /\.(\d+)$/.exec(String(n));
  return m ? Math.min(2, m[1].length) : 0;
};
// layout of a counter: decimals, digit slots and the text width in mono advances
export const counterLayout = (c: Pick<SpecCounter, "from" | "to" | "prefix" | "suffix" | "label">) => {
  const dec = Math.max(decimalsOf(c.from), decimalsOf(c.to));
  const top = Math.round(Math.max(Math.abs(c.from), Math.abs(c.to)) * 10 ** dec);
  const slots = Math.max(dec + 1, String(top).length);
  const intDigits = slots - dec;
  const seps = Math.floor((intDigits - 1) / 3) + (dec > 0 ? 1 : 0);
  const chars = (c.prefix ?? "").length + slots + seps + (c.suffix ?? "").length;
  const numW = chars * COUNTER.font * MONO_ADV;
  const label = (c.label ?? "").toUpperCase();
  const labelW = label.length * (COUNTER.labelFont * MONO_ADV + COUNTER.labelTrack);
  const w = Math.ceil(2 * COUNTER.border + 2 * COUNTER.padX + Math.max(numW, labelW));
  const h = Math.ceil(
    2 * COUNTER.border + 2 * COUNTER.padY + COUNTER.lineH + (label ? COUNTER.labelGap + COUNTER.labelLineH : 0)
  );
  return { dec, slots, label, w, h };
};

type Glyph = { sep: string; dim: boolean } | { digit: number; frac: number; dim: boolean };
// the glyph row for value v: one digit strip per slot (with its roll fraction) + separators
export const counterGlyphs = (v: number, dec: number, slots: number): Glyph[] => {
  const raw = Math.abs(v) * 10 ** dec;
  const V = Math.abs(raw - Math.round(raw)) < 1e-6 ? Math.round(raw) : raw; // snap float noise
  const out: Glyph[] = [];
  for (let p = slots - 1; p >= 0; p--) {
    const unit = 10 ** p;
    const whole = Math.floor(V / unit);
    const rem = V - whole * unit; // V mod unit
    const frac = rem > unit - 1 ? rem - (unit - 1) : 0; // rolls only during the last unit below
    const dim = p > dec && whole === 0; // leading zero of the integer part
    out.push({ digit: whole % 10, frac, dim });
    if (p === dec && dec > 0) out.push({ sep: ".", dim: false });
    else if (p - dec > 0 && (p - dec) % 3 === 0) out.push({ sep: ",", dim });
  }
  return out;
};

const CounterChip: React.FC<{
  c: SpecCounter;
  progress: number; // eased 0..1 of the roll
  color: string;
  transform: string;
  opacity: number;
  glow: number;
  dim: number;
}> = ({ c, progress, color, transform, opacity, glow, dim }) => {
  const { dec, slots, label, w, h } = counterLayout(c);
  const v = progress >= 1 ? c.to : c.from + (c.to - c.from) * progress;
  const L = COUNTER.lineH;
  const slot = (key: number, children: React.ReactNode, dim: boolean) => (
    <span
      key={key}
      style={{
        display: "inline-block",
        width: `${MONO_ADV}em`,
        height: L,
        overflow: "hidden",
        color: dim ? FAINT : color,
        opacity: dim ? 0.55 : 1,
      }}
    >
      {children}
    </span>
  );
  return (
    <div
      style={{
        position: "absolute",
        left: c.x,
        top: c.y,
        width: w,
        height: h,
        boxSizing: "border-box",
        transform,
        opacity,
        background: PANEL,
        border: `${COUNTER.border}px solid ${glow > 0 ? color : `${color}55`}`,
        borderRadius: 14,
        boxShadow: glow > 0 ? `0 0 ${28 * glow}px ${color}66` : `0 0 18px ${color}22`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: MONO,
      }}
    >
      <div
        style={{
          display: "flex",
          height: L,
          lineHeight: `${L}px`,
          fontSize: COUNTER.font,
          fontWeight: 800,
          color,
          whiteSpace: "pre",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {c.prefix ? <span>{c.prefix}</span> : null}
        {counterGlyphs(v, dec, slots).map((g, i) =>
          "sep" in g
            ? slot(i, g.sep, g.dim)
            : slot(
                i,
                <span style={{ display: "block", transform: `translateY(${-g.frac * L}px)` }}>
                  <span style={{ display: "block", height: L }}>{g.digit}</span>
                  <span style={{ display: "block", height: L }}>{(g.digit + 1) % 10}</span>
                </span>,
                g.dim
              )
        )}
        {c.suffix ? <span>{c.suffix}</span> : null}
      </div>
      {label ? (
        <div
          style={{
            marginTop: COUNTER.labelGap,
            height: COUNTER.labelLineH,
            lineHeight: `${COUNTER.labelLineH}px`,
            fontSize: COUNTER.labelFont,
            fontWeight: 700,
            letterSpacing: COUNTER.labelTrack,
            color: SUB,
            whiteSpace: "nowrap",
          }}
        >
          {label}
        </div>
      ) : null}
      <DimVeil dim={dim} radius={12.5} />
    </div>
  );
};

// ---------- panel icons (`icon` on a card; `db: true` = "database")
// Our own minimal line glyphs on a 24-unit grid, stroked in SUB like the old db cylinder. The
// geometry lives in elements/icons.ts: the static SVG below and the Lottie draw-on share it.
export type { IconName };
const ICON_DRAW_DELAY = 6; // frames after the card pops before its icon starts drawing itself in
const IconPrimSvg: React.FC<{ p: (typeof ICON_GEOMETRY)[IconName][number] }> = ({ p }) =>
  "rect" in p ? <rect {...p.rect} /> : "ellipse" in p ? <ellipse {...p.ellipse} /> : "circle" in p ? <circle {...p.circle} /> : <path d={p.path} />;
// drawFrom: the frame the draw-on starts (a Lottie played by @remotion/lottie, built from the same
// geometry); without it the icon is the plain static SVG
const PanelIcon: React.FC<{ name: IconName; size?: number; drawFrom?: number }> = ({ name, size = 20, drawFrom }) => {
  const data = React.useMemo(() => (drawFrom === undefined ? null : (freshIconLottie(name, SUB) as LottieAnimationData)), [name, drawFrom]);
  if (data && drawFrom !== undefined)
    return (
      <div style={{ width: size, height: size, flexShrink: 0 }}>
        <Lottie animationData={data} from={drawFrom} loop={false} style={{ width: size, height: size }} />
      </div>
    );
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={SUB}
      strokeWidth={ICON_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      {(ICON_GEOMETRY[name] ?? ICON_GEOMETRY.database).map((p, i) => <IconPrimSvg key={i} p={p} />)}
    </svg>
  );
};

// status landing ring: a Lottie over the pill (its canvas reaches RING_PAD past every edge)
const StatusRing: React.FC<{ w: number; h: number; color: string; from: number }> = ({ w, h, color, from }) => {
  const data = React.useMemo(() => freshRingLottie(w, h, color) as LottieAnimationData, [w, h, color]);
  return (
    <div style={{ position: "absolute", left: -RING_PAD, top: -RING_PAD, width: w + 2 * RING_PAD, height: h + 2 * RING_PAD, pointerEvents: "none" }}>
      <Lottie animationData={data} from={from} loop={false} style={{ width: w + 2 * RING_PAD, height: h + 2 * RING_PAD }} />
    </div>
  );
};

// ---------- active state: the panel being talked about breathes
// Active while its own beat plays (fades in after the pop, out over the last frames before
// the next beat) or while its title is spoken. `glow` feeds the same border/shadow as the pop
// flash (merged by max), `scale` lifts it 3% plus a ≤0.8% slow pulse — calm next to the pop
// spring. Everything else on screen may be dimmed meanwhile (stage.ts / DimVeil).
const BREATH_FRAMES = 72; // 2.4 s per breath at 30 fps
const ACTIVE_LIFT = 0.03;
const activeGlow = (
  frame: number,
  popF: number,
  nextBeatF: number,
  isLastBeat: boolean,
  spoken: number
): { glow: number; scale: number } => {
  if (frame < popF) return { glow: 0, scale: 1 };
  const inBeat = Math.min(
    interpolate(frame, [popF, popF + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
    isLastBeat
      ? 1
      : interpolate(frame, [nextBeatF - 8, nextBeatF], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  );
  const act = Math.max(inBeat, spoken);
  if (act <= 0) return { glow: 0, scale: 1 };
  const breath = 0.5 - 0.5 * Math.cos((2 * Math.PI * (frame - popF)) / BREATH_FRAMES);
  // the panel being talked about stands a little forward (+3%) and breathes on top of that
  return { glow: act * (0.28 + 0.22 * breath), scale: 1 + ACTIVE_LIFT * act + 0.008 * act * breath };
};

// ---------- edges wait for their panels
// Same endpoint rule as check-spec.mjs's attachment check (ATTACH_PX, nearRect): for each end
// of the path, the panels within 24 px that are on screen at the edge's beat; the edge draws
// no earlier than a few frames after the earliest of them has popped (per end, latest end wins).
const ATTACH_PX = 24;
const EDGE_AFTER_PANEL = 4;
const edgeAppearF = (
  spec: Spec,
  panels: SpecPanel[],
  edges: SpecEdge[],
  appearF: (el: { beat: number; atWord?: number }) => number
): ((e: SpecEdge) => number) => {
  const near = (x: number, y: number, p: SpecPanel) =>
    Math.hypot(Math.max(p.x - x, 0, x - (p.x + p.w)), Math.max(p.y - y, 0, y - (p.y + p.h))) <= ATTACH_PX;
  const at = new Map<SpecEdge, number>();
  for (const e of edges) {
    let f = appearF(e);
    const nums = (String(e.path ?? "").match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    if (nums.length >= 4) {
      const ends: [number, number][] = [
        [nums[0], nums[1]],
        [nums[nums.length - 2], nums[nums.length - 1]],
      ];
      for (const [x, y] of ends) {
        const touching = panels.filter((p) => {
          const end = endBeat(spec, p);
          return p.beat <= e.beat && (end === undefined || end > e.beat) && near(x, y, p);
        });
        if (touching.length) f = Math.max(f, Math.min(...touching.map((p) => appearF(p))) + EDGE_AFTER_PANEL);
      }
    }
    at.set(e, f);
  }
  return (e) => at.get(e) ?? appearF(e);
};

// ---------- captions keep their punctuation
// TTS word boundaries strip punctuation ("token, no" → "token" "no"). Walk the beat's TTS
// words and the whitespace tokens of its spec text in order, matching on letters/digits only;
// a word that is a whole token shows the token verbatim, a word that is part of a token gets
// that token's leading/trailing punctuation at its edges. No match within a few tokens → the
// TTS word as-is (timing always stays the TTS word's).
const normWord = (s: string): string => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export const captionWords = (words: Word[], text?: string): string[] => {
  if (!text) return words.map((w) => w.w);
  const toks = text.split(/\s+/).filter(Boolean);
  const nt = toks.map(normWord);
  const out: string[] = [];
  let j = 0; // current token
  let pos = 0; // normalized chars of toks[j] already consumed
  for (const w of words) {
    const nw = normWord(w.w);
    if (!nw) {
      out.push(w.w);
      continue;
    }
    let k = -1;
    if (j < toks.length && nt[j].startsWith(nw, pos)) k = j;
    else
      for (let m = j + 1; m < Math.min(toks.length, j + 4); m++)
        if (nt[m].startsWith(nw)) {
          k = m;
          break;
        }
    if (k < 0) {
      out.push(w.w);
      continue;
    }
    const start = k === j ? pos : 0;
    const endPos = start + nw.length;
    const tok = toks[k];
    if (start === 0 && endPos === nt[k].length) out.push(tok);
    else {
      const lead = start === 0 ? (/^[^\p{L}\p{N}]*/u.exec(tok)?.[0] ?? "") : "";
      const trail = endPos >= nt[k].length ? (/[^\p{L}\p{N}]*$/u.exec(tok)?.[0] ?? "") : "";
      out.push(lead + w.w + trail);
    }
    if (endPos >= nt[k].length) {
      j = k + 1;
      pos = 0;
    } else {
      j = k;
      pos = endPos;
    }
  }
  return out;
};

// ---------- comparison build (spec.compares)
// Two side-by-side columns (left vs right) whose rows reveal in lockstep: row i of both
// sides lands together. Lives in the diagram group with panel lifetimes. Occupies x,y,w and
// a height derived from the row count.
// GEOMETRY CONTRACT — check-spec.mjs (compareNeeds) mirrors these numbers. Keep in step.
export type CompareSide = { title: string; rows: string[]; color?: string };
export type SpecCompare = {
  id: string;
  beat: number;
  atWord?: number;
  x: number;
  y: number;
  w: number;
  left: CompareSide;
  right: CompareSide;
  rowBeats?: number[]; // row i reveals at the start of rowBeats[i]
  until?: number;
  keep?: boolean;
};
const COMPARE = { gap: 56, padY: 10, head: 46, rowH: 40, padX: 16, font: 15, titleFont: 18 };
const COMPARE_DEFAULT = { left: "amber", right: "cyan" };
const compareHeight = (cm: Pick<SpecCompare, "left" | "right">): number =>
  2 * WIN_BORDER + 2 * COMPARE.padY + COMPARE.head + Math.max(cm.left.rows.length, cm.right.rows.length) * COMPARE.rowH;

type CompareBlockProps = {
  cm: SpecCompare;
  rowF: number[];
  frame: number;
  fps: number;
  pop: number;
  alive: number;
  emphasis: (t?: string) => number;
  dim: number;
  shift: number; // scene push, px
};
const CompareBlock: React.FC<CompareBlockProps> = ({ cm, rowF, frame, fps, pop, alive, emphasis, dim, shift }) => {
  const n = rowF.length;
  const colW = (cm.w - COMPARE.gap) / 2;
  const h = 2 * WIN_BORDER + 2 * COMPARE.padY + COMPARE.head + n * COMPARE.rowH;
  const column = (side: CompareSide, which: "left" | "right") => {
    const c = col(side.color ?? COMPARE_DEFAULT[which]);
    const dir = which === "left" ? -1 : 1;
    return (
      <div
        style={{
          width: colW,
          height: h,
          boxSizing: "border-box",
          background: PANEL,
          border: `${WIN_BORDER}px solid ${BORDER}`,
          borderTop: `${WIN_BORDER}px solid ${c}`,
          borderRadius: 14,
          boxShadow: SHADOW,
          padding: `${COMPARE.padY}px 0`,
          display: "flex",
          flexDirection: "column",
          position: "relative",
        }}
      >
        <div
          style={{
            height: COMPARE.head,
            flexShrink: 0,
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: `0 ${COMPARE.padX}px`,
            borderBottom: `1px solid ${BORDER}`,
          }}
        >
          <span style={{ width: 4, height: 20, borderRadius: 2, background: c, flexShrink: 0 }} />
          <span
            style={{
              fontSize: COMPARE.titleFont,
              fontWeight: 800,
              letterSpacing: 0.4,
              color: TEXT,
              whiteSpace: "nowrap",
            }}
          >
            {side.title}
          </span>
        </div>
        {Array.from({ length: n }, (_, i) => {
          const t = side.rows[i];
          const s = frame < rowF[i] ? 0 : spring({ frame: frame - rowF[i], fps, config: { damping: 14 } });
          const em = t ? emphasis(t) : 0;
          return (
            <div
              key={i}
              style={{
                height: COMPARE.rowH,
                flexShrink: 0,
                boxSizing: "border-box",
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: `0 ${COMPARE.padX}px`,
                borderBottom: i < n - 1 ? "1px solid #e2e8f0" : undefined,
                background: em > 0 ? `${c}${Math.round(0x22 * em).toString(16).padStart(2, "0")}` : undefined,
              }}
            >
              {t && s > 0 ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    opacity: s,
                    transform: `translateX(${dir * (1 - s) * 18}px)`,
                  }}
                >
                  <span style={{ width: 7, height: 7, borderRadius: 4, background: c, flexShrink: 0 }} />
                  <span style={{ fontFamily: MONO, fontSize: COMPARE.font, color: TEXT, whiteSpace: "nowrap" }}>{t}</span>
                </div>
              ) : null}
            </div>
          );
        })}
        <DimVeil dim={dim} radius={12.5} />
      </div>
    );
  };
  return (
    <div
      style={{
        position: "absolute",
        left: cm.x,
        top: cm.y,
        width: cm.w,
        height: h,
        display: "flex",
        gap: COMPARE.gap,
        transform: `translateX(${shift.toFixed(2)}px) scale(${(0.96 + 0.04 * pop) * (0.96 + 0.04 * alive)})`,
        opacity: Math.min(1, pop) * alive,
      }}
    >
      {column(cm.left, "left")}
      {column(cm.right, "right")}
      <div
        style={{
          position: "absolute",
          left: cm.w / 2 - 22,
          top: WIN_BORDER + COMPARE.padY + COMPARE.head / 2 - 14,
          width: 44,
          height: 28,
          boxSizing: "border-box",
          lineHeight: "25px",
          textAlign: "center",
          fontFamily: MONO,
          fontSize: 14,
          fontWeight: 700,
          color: SUB,
          background: PANEL,
          border: `1.5px solid ${BORDER}`,
          borderRadius: 999,
        }}
      >
        VS
      </div>
    </div>
  );
};
