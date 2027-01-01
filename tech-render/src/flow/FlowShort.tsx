import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { MONO, SANS } from "../fonts";
import { captionWords } from "../DiagramExplainer";
import { clamp01, cueFrame, easeOut, phraseStarts, pop, type Beat } from "./cues";
import { SHORT_STAGE, setStage } from "./layout";
import { C, CHAPTER_COLORS, KEY_CYCLE, MarkerSub, PAL, SHADOW, StageScenes, hexA, type FlowSpec } from "./FlowExplainer";

// FlowShort (spec kind "flow-short"): the flow template as a vertical Short (1080 x 1920).
// Same stage and items as the long video (one concept, a tall stage), a top band (area tag +
// title + progress), key points as chips under the stage, and subtitles in one of four designs
// (spec.subStyle): pop · marker · karaoke · caps — all different from the long video's chip.

export const SHORT_W = 1080, SHORT_H = 1920;
export type FlowShortProps = { spec: FlowSpec; beats: Beat[]; totalMs: number; fps: number; still?: boolean };
const SUB_TOP = 1545; // subtitle zone: 1545-1780

// ---------- subtitle designs
type SubProps = { spec: FlowSpec; beats: Beat[]; frame: number; fps: number; ca: string; style: string };
const SUB_WORDS: Record<string, number> = { pop: 3, marker: 5, karaoke: 6, caps: 4 };

const ShortSubtitle: React.FC<SubProps> = ({ spec, beats, frame, fps, ca, style }) => {
  const ms = (frame / fps) * 1000;
  let b = -1;
  for (let i = 0; i < beats.length; i++) if (ms >= beats[i].startMs - 80) b = i;
  if (b < 0) return null;
  const bt = beats[b];
  if (!bt.words.length || ms > bt.startMs + bt.ms + 250) return null;
  const shown = captionWords(bt.words as any, spec.beats[b]?.text);
  const starts = phraseStarts(shown, SUB_WORDS[style] ?? 5);
  let p = 0;
  for (let k = 1; k < starts.length; k++) if (ms >= bt.startMs + bt.words[starts[k]].s - 60) p = k;
  const from = starts[p], to = p + 1 < starts.length ? starts[p + 1] : shown.length;
  let cur = -1;
  for (let i = 0; i < bt.words.length; i++) if (ms >= bt.startMs + bt.words[i].s - 40) cur = i;
  const curSince = cur >= 0 ? ms - (bt.startMs + bt.words[cur].s - 40) : 0;
  const phraseSince = ms - (bt.startMs + (p ? bt.words[from].s - 60 : -80));
  const inT = clamp01(phraseSince / 150);
  const words = shown.slice(from, to).map((w, j) => ({ w, i: from + j }));
  const box: React.CSSProperties = { position: "absolute", left: 60, right: 60, top: SUB_TOP, display: "flex", flexWrap: "wrap", justifyContent: "center", alignContent: "flex-start" };

  if (style === "pop") {
    // A · WORD POP: 1-3 huge words, white with a dark outline; the spoken word in colour, popping
    return (
      <div style={{ ...box, columnGap: 22, rowGap: 0, opacity: inT, transform: `translateY(${(1 - easeOut(inT)) * 16}px)` }}>
        {words.map(({ w, i }) => {
          const now = i === cur, k = now ? pop(curSince / 140) : 1;
          return (
            <span key={i} style={{ fontFamily: SANS, fontWeight: 900, fontSize: 96, lineHeight: 1.08, letterSpacing: -1, color: now ? ca : "#fff",
              WebkitTextStroke: "14px #0f172a", paintOrder: "stroke fill", transform: `scale(${now ? 0.9 + 0.2 * k - 0.1 : 1})`, display: "inline-block",
              textShadow: "0 10px 24px #0f172a40" }}>{w}</span>
          );
        })}
      </div>
    );
  }
  if (style === "marker") {
    // B · MARKER: a short phrase in ink on two lines; a highlighter swipe runs behind the spoken word
    return (
      <div style={{ ...box, columnGap: 16, rowGap: 6, opacity: inT }}>
        {words.map(({ w, i }) => {
          const now = i === cur, said = i < cur;
          const sweep = now ? clamp01(curSince / 180) : said ? 1 : 0;
          return (
            <span key={i} style={{ position: "relative", fontFamily: SANS, fontWeight: 800, fontSize: 66, lineHeight: 1.2, color: now || said ? C.INK : "#b8c2d1", padding: "0 6px" }}>
              <span style={{ position: "absolute", left: 0, bottom: 8, height: "48%", width: `${sweep * 100}%`, background: hexA(ca, now ? 0.42 : 0.18), borderRadius: 8, transform: "skewX(-8deg)", zIndex: 0 }} />
              <span style={{ position: "relative", zIndex: 1 }}>{w}</span>
            </span>
          );
        })}
      </div>
    );
  }
  if (style === "karaoke") {
    // C · KARAOKE CARD: a white card with a colour bar; words fill dark as they are said, the
    // current one in colour with a thick underline
    return (
      <div style={{ position: "absolute", left: 70, right: 70, top: SUB_TOP, opacity: inT, transform: `translateY(${(1 - easeOut(inT)) * 14}px)`,
        background: "#fff", borderRadius: 28, borderLeft: `14px solid ${ca}`, boxShadow: SHADOW, padding: "26px 34px", display: "flex", flexWrap: "wrap", columnGap: 14, rowGap: 4 }}>
        {words.map(({ w, i }) => {
          const now = i === cur, said = i < cur;
          return (
            <span key={i} style={{ fontFamily: SANS, fontWeight: 800, fontSize: 56, lineHeight: 1.25, color: now ? ca : said ? C.INK : "#cbd5e1",
              borderBottom: `7px solid ${now ? ca : "transparent"}` }}>{w}</span>
          );
        })}
      </div>
    );
  }
  // D · BOLD CAPS: big capitals, no card; the current word sits in a solid colour block
  return (
    <div style={{ ...box, columnGap: 14, rowGap: 10, opacity: inT }}>
      {words.map(({ w, i }) => {
        const now = i === cur;
        const k = now ? pop(curSince / 120) : 1;
        return (
          <span key={i} style={{ fontFamily: SANS, fontWeight: 900, fontSize: 80, lineHeight: 1.1, textTransform: "uppercase", letterSpacing: -0.5,
            color: now ? "#fff" : C.INK, background: now ? ca : "transparent", borderRadius: 14, padding: "2px 16px",
            transform: `rotate(${now ? -2 : 0}deg) scale(${now ? 0.92 + 0.08 * k : 1})`, display: "inline-block",
            boxShadow: now ? `0 12px 26px ${hexA(ca, 0.35)}` : "none" }}>{w}</span>
        );
      })}
    </div>
  );
};

// ---------- the composition
export const FlowShort: React.FC<FlowShortProps> = ({ spec, beats, still }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!spec?.concepts || !beats?.length) return <AbsoluteFill style={{ background: C.BG }} />;
  setStage(SHORT_STAGE);
  const cf = (b: number, at?: string) => cueFrame(beats, b, at, fps);
  const ca = PAL[CHAPTER_COLORS[(Math.max(1, spec.chapter?.n ?? 1) - 1) % CHAPTER_COLORS.length]];
  const concept = spec.concepts[0];
  const last = beats[beats.length - 1];
  const endF = Math.round(((last.startMs + last.ms) / 1000) * fps);
  const progress = clamp01(frame / Math.max(1, endF));
  const keys = (concept.keys ?? []).map((kp, i) => ({ kp, i, f: cf(kp.b, kp.at) })).filter((x) => frame >= x.f).slice(-3);
  const inT = clamp01(frame / 12);
  return (
    <AbsoluteFill style={{ background: C.BG, fontFamily: SANS, overflow: "hidden" }}>
      <AbsoluteFill style={{ backgroundImage: `linear-gradient(${C.GRID} 1.5px, transparent 1.5px), linear-gradient(90deg, ${C.GRID} 1.5px, transparent 1.5px)`, backgroundSize: "60px 60px" }} />
      {still ? null : (
        <>
          {/* top band: progress, area tag, title */}
          <div style={{ position: "absolute", left: 60, right: 60, top: 60, height: 12, borderRadius: 6, background: C.LINE }}>
            <div style={{ width: `${progress * 100}%`, height: "100%", borderRadius: 6, background: ca }} />
          </div>
          <div style={{ position: "absolute", left: 60, right: 60, top: 112, opacity: inT, fontFamily: MONO, fontWeight: 800, fontSize: 30, letterSpacing: 4, color: ca }}>
            {(spec.chapter.tag ?? "HOW DEV WORKS").toUpperCase()}
          </div>
          <div style={{ position: "absolute", left: 60, right: 60, top: 160, opacity: inT, transform: `translateY(${(1 - easeOut(inT)) * 14}px)`,
            fontFamily: SANS, fontWeight: 900, fontSize: concept.title.length > 18 ? 76 : 92, lineHeight: 1.02, letterSpacing: -2, color: C.INK }}>{concept.title}</div>
        </>
      )}
      <StageScenes spec={spec} beats={beats} frame={frame} fps={fps} ca={ca} />
      {still ? null : (
        <>
          {/* key points: the latest three, as coloured chips under the stage */}
          <div style={{ position: "absolute", left: 50, right: 50, top: 1385, display: "flex", gap: 16, justifyContent: "center" }}>
            {keys.map(({ kp, i, f }) => {
              const t = clamp01((frame - f) / 10);
              const kc = kp.color && PAL[kp.color] ? PAL[kp.color] : PAL[KEY_CYCLE[i % KEY_CYCLE.length]];
              return (
                <div key={i} style={{ flex: "0 1 320px", padding: "14px 20px", borderRadius: 18, background: hexA(kc, 0.1), borderLeft: `8px solid ${kc}`,
                  opacity: t, transform: `translateY(${(1 - easeOut(t)) * 18}px)` }}>
                  <div style={{ fontFamily: MONO, fontWeight: 800, fontSize: 32, color: kc, whiteSpace: "nowrap" }}>{kp.t}</div>
                  {kp.sub ? <div style={{ fontFamily: SANS, fontWeight: 600, fontSize: 22, color: C.SUB, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{kp.sub}</div> : null}
                </div>
              );
            })}
          </div>
          {spec.subtitles === false ? null : (spec.subStyle ?? "marker") === "marker"
            ? <MarkerSub spec={spec} beats={beats} frame={frame} fps={fps} ca={ca} fontSize={66} maxWords={5} box={{ left: 60, right: 60, top: SUB_TOP }} />
            : <ShortSubtitle spec={spec} beats={beats} frame={frame} fps={fps} ca={ca} style={spec.subStyle!} />}
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 56, textAlign: "center", fontFamily: MONO, fontWeight: 800, fontSize: 24, letterSpacing: 3, color: C.SUB }}>
            <span style={{ display: "inline-block", width: 14, height: 14, background: ca, marginRight: 12 }} />HOW DEV WORKS
          </div>
          {beats.map((bt) => (
            <Sequence key={bt.i} from={Math.round((bt.startMs / 1000) * fps)}>
              <Audio src={staticFile(`tts/beat-${String(bt.i).padStart(2, "0")}.mp3`)} />
            </Sequence>
          ))}
        </>
      )}
    </AbsoluteFill>
  );
};
