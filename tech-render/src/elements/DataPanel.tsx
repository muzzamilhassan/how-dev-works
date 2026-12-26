// Data-structure panels: kind table | array | tree | bars. A panel like any other (x,y,w,h,
// beat, lifetime, statuses, edges attach to its border), but its body draws the data itself —
// rows, slots, B-tree pages, bars — and its `steps` animate it on the beats that narrate them.
// Geometry + step planning live in dataLayout.ts (shared with check-spec).
import React from "react";
import { MONO, SANS } from "../fonts";
import { DL, dataPanelSize, isDataKind, noteWidth, stepIndexAt, logTagWidth, LOG_TAG_TEXT, type DataSpec } from "./dataLayout";
import { BORDER, FAINT, HEAD_BG, PANEL, TEXT, VEIL, pop, ramp, toneOf } from "./theme";
import { TableBody } from "./Table";
import { ArrayBody } from "./ArrayRow";
import { TreeBody } from "./Tree";
import { BarsBody } from "./Bars";

export { isDataKind, dataFocusBeats } from "./dataLayout";

// frame clock of one data panel's steps
export type StepClock = {
  frame: number;
  fps: number;
  popF: number; // the panel pops here
  sf: number[]; // frame each step starts on (ascending)
  k: number; // step on screen (-1 = none yet)
  t: number; // 0..1 ease into step k (STEP_IN frames)
  end: (k: number) => number; // frame by which step k's action has played out
};
export const STEP_IN = 10;
const STEP_AFTER_POP = 12; // a step never starts before the panel has settled

export type DataTiming = {
  at: (beat: number, atWord?: number) => number; // frame of a beat start, or of word #atWord
  beatEndF: (beat: number) => number; // frame the narration of a beat ends
};

type Props = {
  p: { id: string; title: string; x: number; y: number; w: number; h: number; kind?: string };
  frame: number;
  fps: number;
  popF: number;
  timing: DataTiming;
  transform: string;
  opacity: number;
  flash: number;
  accent: string;
  dim: number;
};

export const makeClock = (spec: DataSpec, frame: number, fps: number, popF: number, timing: DataTiming): StepClock => {
  const steps = Array.isArray(spec.steps) ? spec.steps : [];
  const sf: number[] = [];
  steps.forEach((s, i) => {
    const f = Math.max(timing.at(s.beat, s.atWord), popF + STEP_AFTER_POP);
    sf.push(i > 0 ? Math.max(f, sf[i - 1] + 1) : f);
  });
  const k = stepIndexAt(sf, frame);
  return {
    frame,
    fps,
    popF,
    sf,
    k,
    t: k >= 0 ? ramp(frame, sf[k], STEP_IN) : 0,
    end: (i: number) => {
      const s = steps[i];
      if (!s) return frame;
      const next = i + 1 < sf.length ? sf[i + 1] : Infinity;
      return Math.max(sf[i] + 24, Math.min(next - 4, timing.beatEndF(s.beat)));
    },
  };
};

export const DataPanel: React.FC<Props> = ({ p, frame, fps, popF, timing, transform, opacity, flash, accent, dim }) => {
  if (!isDataKind(p.kind)) return null;
  const spec = p as unknown as DataSpec;
  const need = dataPanelSize(spec);
  // a panel smaller than its content (an unchecked spec) renders at the needed size, scaled down
  const iw = Math.max(p.w, need.w);
  const ih = Math.max(p.h, need.h);
  const k0 = Math.min(1, p.w / iw, p.h / ih);
  const clock = makeClock(spec, frame, fps, popF, timing);
  const step = clock.k >= 0 ? spec.steps?.[clock.k] : undefined;
  // content box: centred in the room the panel has beyond its needed size (bars use the width)
  const room = { w: iw - 2 * DL.border - 2 * DL.padX, h: ih - 2 * DL.border - DL.head - 2 * DL.padY };
  const cw = need.w - 2 * DL.border - 2 * DL.padX;
  const ch = need.h - 2 * DL.border - DL.head - 2 * DL.padY;
  const fills = spec.kind === "bars" || spec.kind === "table"; // these stretch to the panel width
  const offX = fills ? 0 : Math.max(0, (room.w - cw) / 2);
  const offY = Math.max(0, (room.h - ch) / 2);

  const body = (() => {
    const common = { clock, accent };
    switch (spec.kind) {
      case "table":
        return <TableBody spec={spec} width={room.w} {...common} />;
      case "array":
        return <ArrayBody spec={spec} {...common} />;
      case "tree":
        return <TreeBody spec={spec} {...common} />;
      case "bars":
        return <BarsBody spec={spec} width={room.w} {...common} />;
    }
  })();

  const note = step?.note;
  const noteC = toneOf(step?.tone, accent);
  const noteS = note ? pop(frame, clock.sf[clock.k], fps, 13) : 0;

  return (
    <div style={{ position: "absolute", left: p.x, top: p.y, width: p.w, height: p.h, transform, opacity }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: iw,
          height: ih,
          boxSizing: "border-box",
          transform: k0 < 1 ? `scale(${k0})` : undefined,
          transformOrigin: "0 0",
          background: PANEL,
          border: `${DL.border}px solid ${flash > 0 ? accent : BORDER}`,
          borderRadius: 14,
          boxShadow: flash > 0 ? `0 0 ${26 * flash}px ${accent}55` : "0 10px 28px #0f172a1a",
          overflow: "hidden",
        }}
      >
        {/* title bar: accent dot · title ··· step note */}
        <div
          style={{
            height: DL.head,
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            padding: `0 ${DL.padX}px`,
            background: HEAD_BG,
            borderBottom: `1px solid ${BORDER}`,
          }}
        >
          <span
            style={{
              width: DL.dot,
              height: DL.dot,
              borderRadius: 3,
              background: accent,
              boxShadow: `0 0 10px ${accent}88`,
              marginRight: DL.dotGap,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontFamily: SANS,
              fontSize: DL.titleFont,
              fontWeight: 700,
              color: TEXT,
              letterSpacing: 0.3,
              whiteSpace: "nowrap",
            }}
          >
            {p.title}
          </span>
          {spec.kind === "bars" && spec.log ? (
            <span
              style={{
                marginLeft: 12,
                width: logTagWidth() - 12,
                boxSizing: "border-box",
                textAlign: "center",
                fontFamily: MONO,
                fontSize: DL.bars.tagFont,
                fontWeight: 700,
                color: FAINT,
                border: `1px solid ${BORDER}`,
                borderRadius: 6,
                lineHeight: "24px",
                flexShrink: 0,
              }}
            >
              {LOG_TAG_TEXT}
            </span>
          ) : null}
          <div style={{ flex: 1 }} />
          {note ? (
            <span
              key={`note-${clock.k}`}
              style={{
                width: noteWidth(note),
                height: DL.noteH,
                boxSizing: "border-box",
                lineHeight: `${DL.noteH - 2}px`,
                textAlign: "center",
                fontFamily: MONO,
                fontSize: DL.noteFont,
                fontWeight: 700,
                color: noteC,
                background: `${noteC}1c`,
                border: `1px solid ${noteC}88`,
                borderRadius: 999,
                whiteSpace: "pre",
                flexShrink: 0,
                opacity: Math.min(1, noteS),
                transform: `scale(${0.7 + 0.3 * noteS})`,
                transformOrigin: "right center",
              }}
            >
              {note}
            </span>
          ) : null}
        </div>
        <div
          style={{
            position: "absolute",
            // absolute children sit inside the border (padding box)
            left: DL.padX + offX,
            top: DL.head + DL.padY + offY,
            width: fills ? room.w : cw,
            height: ch,
          }}
        >
          {body}
        </div>
        {dim > 0.001 ? (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: `rgba(255, 255, 255, ${(VEIL * Math.min(1, dim)).toFixed(3)})`,
              pointerEvents: "none",
            }}
          />
        ) : null}
      </div>
    </div>
  );
};
