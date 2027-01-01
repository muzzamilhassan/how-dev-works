import React from "react";
import { AbsoluteFill, Audio, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { Beat } from "./DiagramExplainer";
import { MONO, SANS } from "./fonts";
import { easeInOut, MOVE_FRAMES, resolve, SLOTS, type ShotKey, type ShotObject } from "./shots/engine";
import { anchorKeys, mentions } from "./shots/anchor";
import { C, ShotObjectView } from "./shots/objects";

// A shots episode (kind "shots"): objects that morph between keyframed states in one continuous
// shot (shots/engine.ts + shots/objects.tsx), under the house frame — numbered section header and
// running context (top), channel mark and chapter dashes (bottom) — on white grid paper with one
// accent colour. No captions: the picture carries the words. Motion follows the narration: every
// key lands on the word that says it (shots/anchor.ts), an object pulses when it is named, and
// the camera drifts toward whatever just changed. Rendered by make.mjs like any spec (TTS → timeline).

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
  const keys = React.useMemo(() => anchorKeys(spec.objects, spec.keys, (bi) => (beats[bi]?.words ?? []).map((w) => w.w)), [spec, beats]);
  const keyF = (k: ShotKey) => wordF(k.beat, k.atWord);
  const resolved = resolve(spec.objects, keys, frame, keyF, beatFrames);

  // camera: drifts toward the object of the latest key (a slow push, never a cut)
  const events = React.useMemo(() => {
    const ev: { f: number; x: number; y: number }[] = [];
    const at = new Map<string, string>();
    for (const k of [...keys].sort((a, c) => keyF(a) - keyF(c))) {
      if (k.at) at.set(k.id, k.at);
      const slot = at.get(k.id);
      if (!slot || slot === "off" || slot === "corner") continue;
      const bx = SLOTS[slot] ?? SLOTS.center;
      ev.push({ f: keyF(k), x: bx.x + bx.w / 2, y: bx.y + bx.h / 2 });
    }
    return ev;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, beats, fps]);
  let cam = { x: 960, y: 560 };
  for (let i = 0; i < events.length && events[i].f <= frame; i++) {
    const t = easeInOut(Math.min(1, (frame - events[i].f) / 45));
    cam = { x: cam.x + (events[i].x - cam.x) * t, y: cam.y + (events[i].y - cam.y) * t };
  }
  const zoom = 1.025 + 0.008 * Math.sin(frame / 95);
  const stage = `translate(${(960 - cam.x) * 0.045}px, ${(560 - cam.y) * 0.045}px) scale(${zoom})`;

  let b = 0;
  for (let i = 0; i < beats.length; i++) if (frame >= startF(i)) b = i;
  const cs = spec.chapters ?? [];
  let cur = -1;
  for (let i = 0; i < cs.length; i++) if (frame >= startF(cs[i].beat)) cur = i;
  const hs = cur >= 0 ? spring({ frame: frame - startF(cs[cur].beat), fps, config: { damping: 16 } }) : 0;
  const mark: React.CSSProperties = { position: "absolute", fontFamily: MONO, fontSize: 21, fontWeight: 700, letterSpacing: 2.5, whiteSpace: "nowrap" };

  // pulse: an object on screen gives a small pop each time the narrator names it (unless it is
  // already moving on that word)
  const pulse = (r: (typeof resolved)[number]) => {
    if (!r.visible || r.obj.type === "counter") return 0;
    let best = 0;
    for (const bi of [b - 1, b]) {
      if (bi < 0) continue;
      const ws = beats[bi]?.words ?? [];
      for (const wi of mentions(r.obj, ws.map((w) => w.w))) {
        const d = frame - wordF(bi, wi);
        if (d < 0 || d > 18 || r.since < d + MOVE_FRAMES) continue;
        best = Math.max(best, Math.sin((d / 18) * Math.PI));
      }
    }
    return best;
  };

  return (
    <AbsoluteFill style={{ background: C.BG, fontFamily: SANS, overflow: "hidden" }}>
      <AbsoluteFill style={{ backgroundImage: `linear-gradient(${GRID} 1px, transparent 1px), linear-gradient(90deg, ${GRID} 1px, transparent 1px)`, backgroundSize: "64px 64px", backgroundPosition: "-1px -1px" }} />
      <AbsoluteFill style={{ transform: still ? undefined : stage, transformOrigin: "960px 560px" }}>
        {resolved.map((r) => <ShotObjectView key={r.obj.id} r={r} frame={frame} pulse={still ? 0 : pulse(r)} />)}
      </AbsoluteFill>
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
