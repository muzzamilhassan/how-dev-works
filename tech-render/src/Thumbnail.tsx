import React from "react";
import { AbsoluteFill } from "remotion";
import { DiagramExplainer, type TimelineProps } from "./DiagramExplainer";
import { ShotsExplainer, type ShotsProps } from "./ShotsExplainer";
import { FlowExplainer, type FlowProps } from "./flow/FlowExplainer";
import { MONO, SANS } from "./fonts";

// Episode thumbnail (1280x720): the episode's own diagram at its busiest moment, cropped
// and zoomed, under a bold 2-4 word headline. Rendered as a still by
// tools/episode-thumbnail.mjs (`remotion still ... Thumbnail --frame=<plan.frame>`), which
// also computes the plan: which beat/frame, the crop (view) and the safe area (box).
// The composition runs the episode's full length so DiagramExplainer sees the same
// frame/duration it saw in the video (outro, progress bar).

export type ThumbBox = { x: number; y: number; w: number; h: number };
export type ThumbPlan = {
  beat: number;
  frame: number;
  box: ThumbBox; // scene is drawn only inside this (1920x1080 space): no captions, no episode headline
  view: ThumbBox; // 16:9 crop of the 1920x1080 scene that fills the thumbnail
  lines: string[];
  accentWord: number; // index into the words of `lines`
  accent?: string; // palette name
  chip?: string;
  context?: string | null; // callout tag (the chapter's running number)
};
export type ThumbnailProps = TimelineProps & { thumb?: ThumbPlan };

const W = 1280;
const H = 720;
// white grid paper + one accent colour, the same look as the video (DiagramExplainer.tsx)
const BG = "#ffffff";
const INK = "#0f172a";
const BLUE = "#2563eb";
const ACCENT: Record<string, string> = { cyan: BLUE, amber: BLUE, green: BLUE, violet: BLUE, red: BLUE, orange: BLUE, pink: BLUE };
const HARD_SHADOW = "none"; // dark ink on white needs no shadow

const FULL: ThumbBox = { x: 0, y: 0, w: 1920, h: 1080 };

// soft edges for the safe area: two gradients intersected (left/right × top/bottom)
const feather = (b: ThumbBox, f = 36) => {
  const h = `linear-gradient(90deg, transparent ${b.x}px, #000 ${b.x + f}px, #000 ${b.x + b.w - f}px, transparent ${b.x + b.w}px)`;
  const v = `linear-gradient(180deg, transparent ${b.y}px, #000 ${b.y + f}px, #000 ${b.y + b.h - f}px, transparent ${b.y + b.h}px)`;
  return {
    WebkitMaskImage: `${h}, ${v}`,
    maskImage: `${h}, ${v}`,
    WebkitMaskComposite: "source-in",
    maskComposite: "intersect",
    WebkitMaskSize: "1920px 1080px",
    maskSize: "1920px 1080px",
    WebkitMaskRepeat: "no-repeat",
    maskRepeat: "no-repeat",
  } as React.CSSProperties;
};

// Layout (the house thumbnail): a two-tone headline across the top (and, when it is long, its
// last line across the bottom), the episode's busiest diagram moment centred and large between
// them, one solid callout tag with the chapter's running number. White grid paper, one accent.
export const Thumbnail: React.FC<ThumbnailProps> = (props) => {
  const { thumb, ...timeline } = props;
  const box = thumb?.box ?? FULL;
  const accent = ACCENT[thumb?.accent ?? "cyan"] ?? BLUE;
  const lines = thumb?.lines?.length ? thumb.lines : [(props.spec?.title ?? "HOW DEV WORKS").toUpperCase()];
  const top = lines.length > 1 ? lines.slice(0, -1).join(" ") : lines[0];
  const bottom = lines.length > 1 ? lines[lines.length - 1] : null;
  // Inter Black caps run ~0.64 em per character; each line spans up to 1180 px
  const fontFor = (t: string, max: number) => Math.round(Math.min(max, 1180 / (Math.max(4, t.length) * 0.64)));
  const topSize = fontFor(top, 104);
  const botSize = bottom ? fontFor(bottom, 104) : 0;
  const headH = topSize * 1.05 + 46;
  const footH = bottom ? botSize * 1.05 + 40 : 26;
  // fit the focus box into the space between the headline bands
  const regionTop = headH + 8, regionH = H - regionTop - footH - 8;
  const s = Math.min((W - 80) / box.w, regionH / box.h, 0.95);
  const tx = W / 2 - (box.x + box.w / 2) * s;
  const ty = regionTop + regionH / 2 - (box.y + box.h / 2) * s;
  let wi = 0;
  const words = (line: string) =>
    line.split(" ").map((w, k) => {
      const hit = wi++ === thumb?.accentWord;
      return (
        <span key={k} style={{ color: hit ? accent : INK }}>
          {k ? " " : ""}
          {w}
        </span>
      );
    });
  const lineStyle = (size: number): React.CSSProperties => ({
    position: "absolute",
    left: 0,
    right: 0,
    textAlign: "center",
    fontFamily: SANS,
    fontWeight: 900,
    fontSize: size,
    lineHeight: 1.0,
    letterSpacing: -1.5,
    color: INK,
    whiteSpace: "nowrap",
  });

  return (
    <AbsoluteFill style={{ backgroundColor: BG, overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          backgroundImage: "linear-gradient(#e6eaf0 1px, transparent 1px), linear-gradient(90deg, #e6eaf0 1px, transparent 1px)",
          backgroundSize: "43px 43px",
        }}
      />
      {/* the scene, in its own 1920x1080 space, scaled so the focus box fills the middle band */}
      <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, transformOrigin: "0 0", transform: `translate(${tx}px, ${ty}px) scale(${s})` }}>
        <div style={{ position: "absolute", inset: 0, ...feather(box) }}>
          {(props.spec as unknown as { kind?: string })?.kind === "flow" ? (
            <FlowExplainer {...(timeline as unknown as FlowProps)} still />
          ) : (props.spec as unknown as { kind?: string })?.kind === "shots" ? (
            <ShotsExplainer {...(timeline as unknown as ShotsProps)} still />
          ) : (
            <DiagramExplainer {...(timeline as TimelineProps)} still />
          )}
        </div>
      </div>
      <div style={{ ...lineStyle(topSize), top: 26 }}>{words(top)}</div>
      {bottom ? <div style={{ ...lineStyle(botSize), bottom: 24 }}>{words(bottom)}</div> : null}
      {thumb?.context ? (
        <div
          style={{
            position: "absolute",
            left: 40,
            bottom: footH + 10,
            fontFamily: MONO,
            fontWeight: 700,
            fontSize: 28,
            letterSpacing: 2,
            color: "#ffffff",
            background: accent,
            borderRadius: 10,
            padding: "8px 18px",
          }}
        >
          {thumb.context.toUpperCase()}
        </div>
      ) : null}
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 10, background: accent }} />
    </AbsoluteFill>
  );
};
