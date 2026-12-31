import React from "react";
import { AbsoluteFill, Audio, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { captionWords, type Beat } from "./DiagramExplainer";
import { CAPTION, captionPages } from "./textFit";
import { MONO, SANS } from "./fonts";
import { resolve, type ShotKey, type ShotObject } from "./shots/engine";
import { C, ShotObjectView } from "./shots/objects";

// A shots episode (kind "shots"): objects that morph between keyframed states in one continuous
// shot (shots/engine.ts + shots/objects.tsx), under the house frame — numbered section header and
// running context (top), channel mark and chapter dashes (bottom), the white caption bar — on
// white grid paper with one accent colour. Rendered by make.mjs like any spec (TTS → timeline).

export type ShotsSpec = {
  id: string;
  kind: "shots";
  title: string;
  beats: { text: string }[];
  chapters?: { beat: number; label: string; context?: string }[];
  objects: ShotObject[];
  keys: ShotKey[];
  tailMs?: number;
};
// still: a thumbnail frame — the objects only (no captions, frame marks or audio)
export type ShotsProps = { spec: ShotsSpec; beats: Beat[]; totalMs: number; fps: number; still?: boolean };

const GRID = "#e6eaf0";

export const ShotsExplainer: React.FC<ShotsProps> = ({ spec, beats, still }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!spec?.objects || !beats?.length) return <AbsoluteFill style={{ background: C.BG }} />;
  const startF = (b: number) => Math.round(((beats[Math.max(0, Math.min(b, beats.length - 1))]?.startMs ?? 0) / 1000) * fps);
  const wordF = (b: number, w?: number) => {
    const ws = beats[b]?.words ?? [];
    if (w === undefined || !ws.length) return startF(b);
    return startF(b) + Math.round((ws[Math.max(0, Math.min(w, ws.length - 1))].s / 1000) * fps);
  };
  const beatFrames = (b: number) => Math.max(1, (b + 1 < beats.length ? startF(b + 1) : startF(b) + Math.round((beats[b].ms / 1000) * fps)) - startF(b));
  const resolved = resolve(spec.objects, spec.keys, frame, (k) => wordF(k.beat, k.atWord), beatFrames);

  let b = 0;
  for (let i = 0; i < beats.length; i++) if (frame >= startF(i)) b = i;
  const cs = spec.chapters ?? [];
  let cur = -1;
  for (let i = 0; i < cs.length; i++) if (frame >= startF(cs[i].beat)) cur = i;
  const hs = cur >= 0 ? spring({ frame: frame - startF(cs[cur].beat), fps, config: { damping: 16 } }) : 0;
  const mark: React.CSSProperties = { position: "absolute", fontFamily: MONO, fontSize: 21, fontWeight: 700, letterSpacing: 2.5, whiteSpace: "nowrap" };

  // captions: current beat's words, ≤ 2 lines per page, the spoken word in the accent
  const beat = beats[b];
  const shown = captionWords(beat.words, spec.beats[b]?.text);
  const pages = captionPages(shown);
  const ms = (frame / fps) * 1000;
  let page = 0;
  for (let k = 1; k < pages.length; k++) if (ms >= beat.startMs + beat.words[pages[k]].s - 40) page = k;
  const from = pages[page], to = page + 1 < pages.length ? pages[page + 1] : beat.words.length;

  return (
    <AbsoluteFill style={{ background: C.BG, fontFamily: SANS, overflow: "hidden" }}>
      <AbsoluteFill style={{ backgroundImage: `linear-gradient(${GRID} 1px, transparent 1px), linear-gradient(90deg, ${GRID} 1px, transparent 1px)`, backgroundSize: "64px 64px", backgroundPosition: "-1px -1px" }} />
      {resolved.map((r) => <ShotObjectView key={r.obj.id} r={r} frame={frame} />)}
      {still ? null : (
      <>

      {cur >= 0 ? (
        <div key={`h${cur}`} style={{ ...mark, top: 20, left: 40, color: C.TEXT, opacity: hs }}>
          <span style={{ color: C.A }}>{String(cur + 1).padStart(2, "0")}</span>
          <span style={{ color: C.FAINT }}> — </span>
          {cs[cur].label.toUpperCase()}
        </div>
      ) : null}
      {cur >= 0 && cs[cur].context ? <div key={`c${cur}`} style={{ ...mark, top: 20, right: 40, color: C.SUB, opacity: hs }}>{cs[cur].context!.toUpperCase()}</div> : null}
      <div style={{ position: "absolute", left: 0, right: 0, top: 56, height: 1.5, background: C.BORDER }} />
      <div style={{ ...mark, bottom: 10, left: 40, fontSize: 16, color: C.SUB }}>
        <span style={{ display: "inline-block", width: 10, height: 10, background: C.A, marginRight: 9 }} />HOW DEV WORKS
      </div>
      <div style={{ position: "absolute", bottom: 18, right: 40, display: "flex", gap: 6 }}>
        {cs.map((_, i) => <span key={i} style={{ width: i === cur ? 30 : 16, height: 3, borderRadius: 2, background: i <= cur ? C.A : C.BORDER, opacity: i < cur ? 0.5 : 1 }} />)}
      </div>

      <div style={{ position: "absolute", left: 0, right: 0, bottom: CAPTION.bottom - 6, display: "flex", justifyContent: "center" }}>
        <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", columnGap: CAPTION.gap - 2, rowGap: CAPTION.rowGap, maxWidth: 1920 - 2 * CAPTION.sidePad + 56,
          padding: "14px 28px", background: "#ffffffee", border: `1.5px solid ${C.BORDER}`, borderRadius: 18, boxShadow: "0 10px 30px #0f172a14" }}>
          {beat.words.slice(from, to).map((w, j) => {
            const i = from + j, abs = beat.startMs + w.s;
            const active = ms >= abs - 40 && ms < abs + w.d + 150, spoken = ms >= abs + w.d + 150;
            return (
              <span key={i} style={{ fontFamily: SANS, fontSize: CAPTION.font + 2, lineHeight: CAPTION.lineH, fontWeight: 600, color: active ? C.A : spoken ? C.TEXT : "#a3adbd",
                background: active ? `${C.A}14` : "transparent", borderRadius: 10, padding: `${CAPTION.padY}px ${CAPTION.padX - 4}px`, whiteSpace: "pre" }}>{shown[i]}</span>
            );
          })}
        </div>
      </div>
      {beats.map((bt) => (
        <Sequence key={bt.i} from={startF(bt.i)}>
          <Audio src={staticFile(`tts/beat-${String(bt.i).padStart(2, "0")}.mp3`)} />
        </Sequence>
      ))}
      </>
      )}
    </AbsoluteFill>
  );
};
