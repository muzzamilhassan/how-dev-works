import React from "react";
import {
  AbsoluteFill,
  Audio,
  interpolate,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { MONO, SANS } from "./fonts";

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
  sub?: string;
  badge?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  beat: number;
  db?: boolean;
  color?: string;
  // lifetime (see `endBeat`): leaves at the start of beat `until`; in scene mode it
  // leaves when the next chapter starts unless `keep` (a spine element that carries over)
  until?: number;
  keep?: boolean;
};
export type SpecEdge = {
  id: string;
  path: string;
  beat: number;
  color?: string;
  label?: string;
  lx?: number;
  ly?: number;
  dash?: boolean;
  pulse?: boolean;
  until?: number;
  keep?: boolean;
};
export type SpecTakeaway = { t: string; color?: string };
// chapter pill (top-right): label + progress dots, switches at each chapter's beat
export type SpecChapter = { beat: number; label: string };
// status badge pinned to a panel's top-right corner after an action lands on it
// ("201 CREATED", "VALID", "CACHE HIT", "403"); a later status on the same panel replaces it
export type StatusTone = "ok" | "err" | "warn" | "info";
export type SpecStatus = { panel: string; beat: number; t: string; tone?: StatusTone };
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
  badges?: SpecBadge[];
  headlines?: SpecHeadline[];
  panels?: SpecPanel[];
  edges?: SpecEdge[];
  takeaways?: SpecTakeaway[];
  takeawaysBeat?: number;
  chapters?: SpecChapter[];
  statuses?: SpecStatus[];
  // scene mode: every chapter is its own scene — what a chapter introduced clears when
  // the next chapter starts ("one idea on screen at a time"). Off = one accumulating map.
  scenes?: boolean;
  outro?: string;
};

export type TimelineProps = { spec: Spec; beats: Beat[]; totalMs: number; fps: number };

// ---------- design tokens (ByteByteGo grammar: dark, one idea, accent = chapter)
const BG = "#0a0e16";
const PANEL = "#131b2c";
const BORDER = "#2b3b55";
const TEXT = "#e7eefb";
const SUB = "#8fa1bd";
const FAINT = "#516179";

const PALETTE: Record<string, string> = {
  cyan: "#38bdf8",
  amber: "#fbbf24",
  green: "#34d399",
  violet: "#a78bfa",
  red: "#f87171",
  orange: "#fb923c",
  pink: "#f472b6",
};
const col = (c?: string): string => (c && PALETTE[c]) || PALETTE.cyan;
// status semantics stay fixed across episodes: green = success, red = error/denied,
// orange = caution/4xx, cyan = neutral system info
const TONE: Record<StatusTone, string> = {
  ok: PALETTE.green,
  err: PALETTE.red,
  warn: PALETTE.orange,
  info: PALETTE.cyan,
};
const DARK_TEXT = "#081018";

// exit length in frames — sized to land inside the silent gap between beats
// (default gapMs 350 ≈ 10.5 frames at 30fps), so old items are gone as the next line starts
const EXIT_FRAMES = 10;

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

  if (!beats.length || !spec) {
    return <AbsoluteFill style={{ backgroundColor: BG }} />;
  }

  const startF = (b: number) => Math.round(((beats[b]?.startMs ?? 0) / 1000) * fps);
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
    });
  };

  // scene mode: the diagram eases in (0.96 → 1) at every chapter start
  const sceneScale = (() => {
    if (!spec.scenes) return 1;
    let at = -1;
    for (const c of spec.chapters ?? []) if (frame >= startF(c.beat)) at = startF(c.beat);
    return at < 0 ? 1 : 0.96 + 0.04 * pop(at);
  })();

  const badges = spec.badges ?? [];
  const panels = spec.panels ?? [];
  const edges = spec.edges ?? [];
  const takeaways = spec.takeaways ?? [];
  const shrinkBeat = spec.takeawaysBeat ?? lastBeat;
  const hook = spec.hook;
  const hookFade = hook ? startF(hook.beat + 1) : durationInFrames + 10;

  const edgeColors = Array.from(new Set(["cyan", ...edges.map((e) => e.color || "cyan")]));

  return (
    <AbsoluteFill style={{ backgroundColor: BG, fontFamily: SANS }}>
      {/* faint blueprint grid */}
      <AbsoluteFill
        style={{
          backgroundImage:
            "linear-gradient(#111a2b 1px, transparent 1px), linear-gradient(90deg, #111a2b 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          opacity: 0.35,
        }}
      />

      {/* progress bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          height: 4,
          width: `${(frame / durationInFrames) * 100}%`,
          background: `linear-gradient(90deg, ${PALETTE.cyan}, ${PALETTE.green})`,
          opacity: 0.7,
        }}
      />

      {/* headline: the new one springs in while the previous one drifts up and fades
          (a crossfade — this used to be a hard cut) */}
      {(() => {
        const hs = spec.headlines ?? [];
        let cur = -1;
        for (let i = 0; i < hs.length; i++) {
          if (frame >= startF(hs[i].beat)) cur = i;
        }
        if (cur < 0) return null;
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
                fontWeight: 800,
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

      {/* chapter pill (top-right): number + label + one progress dot per chapter */}
      {(() => {
        const cs = spec.chapters ?? [];
        let cur = -1;
        for (let i = 0; i < cs.length; i++) {
          if (frame >= startF(cs[i].beat)) cur = i;
        }
        if (cur < 0) return null;
        const s = pop(startF(cs[cur].beat));
        // follow the CURRENT accent (like captions do), not the chapter's first beat — a
        // chapter that opens on its red "pain" beat would otherwise stay red under a green headline
        const c = accent;
        return (
          <div
            style={{
              position: "absolute",
              top: 18,
              right: 40,
              display: "flex",
              alignItems: "center",
              gap: 14,
              fontFamily: MONO,
              background: "#0d1524",
              border: `1.5px solid ${c}55`,
              borderRadius: 999,
              padding: "8px 18px",
              boxShadow: `0 0 18px ${c}22`,
            }}
          >
            <span style={{ fontSize: 15, fontWeight: 700, color: c }}>{String(cur + 1).padStart(2, "0")}</span>
            <span
              key={cur}
              style={{
                display: "inline-block",
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: 1.5,
                color: TEXT,
                opacity: s,
                transform: `translateY(${(1 - s) * 6}px)`,
              }}
            >
              {cs[cur].label.toUpperCase()}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {cs.map((_, i) => (
                <span
                  key={i}
                  style={{
                    width: i === cur ? 7 + 11 * s : 7,
                    height: 7,
                    borderRadius: 4,
                    background: i <= cur ? c : FAINT,
                    opacity: i < cur ? 0.55 : 1,
                  }}
                />
              ))}
            </span>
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
                        fontSize: 17,
                        fontWeight: 700,
                        color: c,
                        border: `1.5px solid ${c}55`,
                        background: `${c}14`,
                        borderRadius: 999,
                        padding: "7px 16px",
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

      {/* SQL / query typewriter (hook) */}
      {hook
        ? (() => {
            const s0 = startF(hook.beat);
            const fade = interpolate(frame, [hookFade - 6, hookFade + 8], [1, 0], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
            if (fade <= 0) return null;
            const chars = Math.max(
              0,
              Math.round(
                interpolate(
                  frame - s0,
                  [8, Math.max((beats[hook.beat].ms / 1000) * fps - 6, 12)],
                  [0, hook.text.length],
                  { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
                )
              )
            );
            const shown = hook.text.slice(0, chars);
            const cursorOn = Math.floor(frame / 4) % 2 === 0;
            const c = col(spec.accentPerBeat?.[hook.beat]);
            return (
              <div
                style={{
                  position: "absolute",
                  top: 250,
                  left: 0,
                  right: 0,
                  display: "flex",
                  justifyContent: "center",
                  opacity: fade,
                }}
              >
                <div
                  style={{
                    fontFamily: MONO,
                    fontSize: 30,
                    color: c,
                    background: "#0d1524",
                    border: `1.5px solid ${c}44`,
                    borderRadius: 12,
                    padding: "16px 28px",
                    boxShadow: `0 0 34px ${c}22`,
                  }}
                >
                  {shown}
                  <span style={{ opacity: cursorOn ? 1 : 0, color: TEXT }}>▌</span>
                </div>
              </div>
            );
          })()
        : null}

      {/* diagram group (shrinks up when takeaways arrive) */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `translateY(${interpolate(pop(startF(shrinkBeat)), [0, 1], [0, -70], {
            extrapolateRight: "clamp",
          })}px) scale(${
            interpolate(pop(startF(shrinkBeat)), [0, 1], [1, 0.88], {
              extrapolateRight: "clamp",
            }) * sceneScale
          })`,
          transformOrigin: "960px 300px",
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
            if (frame < startF(e.beat)) return null;
            const alive = life(e);
            if (alive <= 0) return null;
            const t = Math.min(frame - startF(e.beat), 22);
            const draw = spring({ frame: t, fps, config: { damping: 16 } });
            const c = col(e.color);
            const pulse = e.pulse && beatIdx === e.beat ? 3 + 2.4 * Math.abs(Math.sin(frame / 3)) : 3;
            return (
              <path
                key={e.id}
                d={e.path}
                fill="none"
                stroke={c}
                strokeWidth={pulse}
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray={e.dash ? "0.045 0.03" : 1}
                strokeDashoffset={1 - draw}
                opacity={0.95 * alive}
                markerEnd={`url(#arr-${e.color || "cyan"})`}
                style={{ filter: `drop-shadow(0 0 6px ${c}66)` }}
              />
            );
          })}
        </svg>

        {/* edge label chips */}
        {edges.map((e) => {
          if (!e.label || frame < startF(e.beat) + 14) return null;
          const alive = life(e);
          if (alive <= 0) return null;
          const s = pop(startF(e.beat) + 14) * alive;
          const c = col(e.color);
          return (
            <div
              key={e.id + "-lbl"}
              style={{
                position: "absolute",
                left: (e.lx ?? 0) - 60,
                top: (e.ly ?? 0) - 20,
                width: 120,
                textAlign: "center",
                transform: `scale(${0.7 + 0.3 * s})`,
                opacity: s,
                fontFamily: MONO,
                fontSize: 16,
                fontWeight: 700,
                color: c,
                background: "#0d1420",
                border: `1.5px solid ${c}55`,
                borderRadius: 999,
                padding: "5px 8px",
              }}
            >
              {e.label}
            </div>
          );
        })}

        {/* panels */}
        {panels.map((p) => {
          if (frame < startF(p.beat)) return null;
          const alive = life(p);
          if (alive <= 0) return null;
          const s = pop(startF(p.beat));
          const flash = Math.max(0, 1 - (frame - startF(p.beat)) / 26);
          const c = col(p.color || spec.accentPerBeat?.[p.beat]);
          return (
            <div
              key={p.id}
              style={{
                position: "absolute",
                left: p.x,
                top: p.y,
                width: p.w,
                height: p.h,
                transform: `scale(${(0.72 + 0.28 * s) * (0.9 + 0.1 * alive)})`,
                opacity: s * alive,
                background: PANEL,
                border: `1.5px solid ${flash > 0 ? c : BORDER}`,
                borderRadius: 14,
                boxShadow: flash > 0 ? `0 0 ${26 * flash}px ${c}55` : "0 6px 22px #00000066",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                paddingLeft: 22,
                gap: 5,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {p.badge ? (
                  <span
                    style={{
                      fontFamily: MONO,
                      fontSize: 13,
                      fontWeight: 700,
                      color: c,
                      background: `${c}16`,
                      border: `1px solid ${c}44`,
                      borderRadius: 6,
                      padding: "2px 7px",
                    }}
                  >
                    {p.badge}
                  </span>
                ) : null}
                <span style={{ fontSize: 19, fontWeight: 800, color: TEXT, letterSpacing: 0.4 }}>{p.title}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {p.db ? (
                  <svg width="20" height="24" viewBox="0 0 20 24">
                    <ellipse cx="10" cy="5" rx="7" ry="3" fill="none" stroke={SUB} strokeWidth="1.6" />
                    <path d="M3 5 L3 19 A7 3 0 0 0 17 19 L17 5" fill="none" stroke={SUB} strokeWidth="1.6" />
                  </svg>
                ) : null}
                {p.sub ? (
                  <span style={{ fontFamily: MONO, fontSize: 14, color: SUB }}>{p.sub}</span>
                ) : null}
              </div>
            </div>
          );
        })}

        {/* status badges: the latest status per panel, pinned over its top-right corner */}
        {(() => {
          const latest = new Map<string, SpecStatus>();
          for (const st of spec.statuses ?? []) {
            if (frame < startF(st.beat)) continue;
            const prev = latest.get(st.panel);
            if (!prev || st.beat >= prev.beat) latest.set(st.panel, st);
          }
          return [...latest.values()].map((st) => {
            const p = panels.find((x) => x.id === st.panel);
            if (!p) return null;
            // land just after the panel itself has popped, never before it
            const at = Math.max(startF(st.beat), startF(p.beat) + 8) + 6;
            if (frame < at) return null;
            const alive = life(p); // a status lives and leaves with its panel
            if (alive <= 0) return null;
            const s = pop(at) * alive;
            const c = TONE[st.tone ?? "info"] ?? TONE.info;
            return (
              <div
                key={`${st.panel}@${st.beat}:${st.t}`}
                style={{
                  position: "absolute",
                  left: p.x + p.w + 10,
                  top: p.y - 14,
                  transform: `translateX(-100%) scale(${0.5 + 0.5 * s})`,
                  transformOrigin: "right center",
                  opacity: s,
                  fontFamily: MONO,
                  fontSize: 14,
                  fontWeight: 700,
                  letterSpacing: 0.6,
                  whiteSpace: "nowrap",
                  color: DARK_TEXT,
                  background: c,
                  borderRadius: 999,
                  padding: "4px 11px",
                  boxShadow: `0 0 16px ${c}66`,
                }}
              >
                {st.t}
              </div>
            );
          });
        })()}
      </div>

      {/* takeaways */}
      {frame >= startF(shrinkBeat) + 10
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
      {spec.outro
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
                    background: "#0d1524",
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

      {/* karaoke captions */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 52,
          display: "flex",
          justifyContent: "center",
          flexWrap: "wrap",
          gap: 7,
          padding: "0 120px",
        }}
      >
        {(() => {
          const b = beats[beatIdx];
          return b.words.map((w, i) => {
            const abs = b.startMs + w.s;
            const end = abs + w.d;
            const active = msNow >= abs - 40 && msNow < end + 150;
            const spoken = msNow >= end + 150;
            return (
              <span
                key={i}
                style={{
                  fontFamily: MONO,
                  fontSize: 24,
                  fontWeight: active ? 700 : 500,
                  color: active ? "#081018" : spoken ? TEXT : FAINT,
                  background: active ? accent : "transparent",
                  borderRadius: 8,
                  padding: "3px 9px",
                }}
              >
                {w.w}
              </span>
            );
          });
        })()}
      </div>

      {/* footer */}
      <div
        style={{
          position: "absolute",
          left: 48,
          bottom: 24,
          fontFamily: MONO,
          fontSize: 14,
          color: FAINT,
          letterSpacing: 1,
        }}
      >
        how dev works · diagram lab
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
