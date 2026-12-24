import React from "react";
import { AbsoluteFill } from "remotion";
import { DiagramExplainer, type TimelineProps } from "./DiagramExplainer";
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
};
export type ThumbnailProps = TimelineProps & { thumb?: ThumbPlan };

const W = 1280;
const H = 720;
const BG = "#0a0e16";
const INK = "#f7fafd";
// DiagramExplainer's palette (not exported there), brightened cyan for the headline accent
const ACCENT: Record<string, string> = {
  cyan: "#22d3ee",
  amber: "#fbbf24",
  green: "#34d399",
  violet: "#a78bfa",
  red: "#f87171",
  orange: "#fb923c",
  pink: "#f472b6",
};
const HARD_SHADOW = "5px 5px 0 rgba(3,6,12,0.65)"; // brand law: one hard, zero-blur shadow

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

export const Thumbnail: React.FC<ThumbnailProps> = (props) => {
  const { thumb, ...timeline } = props;
  const view = thumb?.view ?? FULL;
  const box = thumb?.box ?? FULL;
  const s = W / view.w;
  const accent = ACCENT[thumb?.accent ?? "cyan"] ?? ACCENT.cyan;
  const lines = thumb?.lines?.length ? thumb.lines : [(props.spec?.title ?? "HOW DEV WORKS").toUpperCase()];
  const longest = Math.max(...lines.map((l) => l.length), 4);
  // Inter Black caps run ~0.64 em per character; the text column is ~600 px wide
  const size = Math.round(Math.min(132, Math.max(64, 600 / (longest * 0.64))));
  let wi = 0;

  return (
    <AbsoluteFill style={{ backgroundColor: BG, overflow: "hidden" }}>
      {/* the scene, in its own 1920x1080 space, moved so `view` fills the frame */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 1920,
          height: 1080,
          transformOrigin: "0 0",
          transform: `scale(${s}) translate(${-view.x}px, ${-view.y}px)`,
        }}
      >
        {/* grid continues outside the safe area so the crop has no hard edge */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage:
              "linear-gradient(#111a2b 1px, transparent 1px), linear-gradient(90deg, #111a2b 1px, transparent 1px)",
            backgroundSize: "64px 64px",
            opacity: 0.35,
          }}
        />
        <div style={{ position: "absolute", inset: 0, ...feather(box) }}>
          <DiagramExplainer {...(timeline as TimelineProps)} still />
        </div>
      </div>

      {/* headline side: dark ramp from the left, a little weight at the bottom */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(90deg, rgba(8,11,18,0.97) 0%, rgba(8,11,18,0.9) 32%, rgba(8,11,18,0.45) 52%, rgba(8,11,18,0) 68%)," +
            "linear-gradient(0deg, rgba(8,11,18,0.75) 0%, rgba(8,11,18,0) 26%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 10,
          background: `linear-gradient(180deg, ${accent}, ${accent}88 70%, ${accent}33)`,
        }}
      />

      {thumb?.chip ? (
        <div
          style={{
            position: "absolute",
            left: 60,
            top: 52,
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 24px",
            borderRadius: 999,
            background: "rgba(8,14,22,0.85)",
            border: `1.5px solid ${accent}66`,
            fontFamily: SANS,
            fontWeight: 900,
            fontSize: 22,
            letterSpacing: 5,
            color: INK,
          }}
        >
          <span style={{ width: 12, height: 12, borderRadius: 6, background: accent }} />
          {thumb.chip}
        </div>
      ) : null}

      <div
        style={{
          position: "absolute",
          left: 60,
          right: 560,
          top: 0,
          bottom: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        {lines.map((line, li) => (
          <div
            key={li}
            style={{
              fontFamily: SANS,
              fontWeight: 900,
              fontSize: size,
              lineHeight: 1.0,
              letterSpacing: -1,
              color: INK,
              whiteSpace: "nowrap",
              textShadow: HARD_SHADOW,
            }}
          >
            {line.split(" ").map((w, k) => {
              const hit = wi++ === thumb?.accentWord;
              return (
                <span key={k} style={{ color: hit ? accent : INK }}>
                  {k ? " " : ""}
                  {w}
                </span>
              );
            })}
          </div>
        ))}
      </div>

      <div
        style={{
          position: "absolute",
          left: 60,
          bottom: 44,
          fontFamily: MONO,
          fontSize: 24,
          letterSpacing: 4,
          color: "#a5f3fc",
          textShadow: HARD_SHADOW,
        }}
      >
        &gt;_ HOWDEVWORKS
      </div>
    </AbsoluteFill>
  );
};
