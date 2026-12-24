// kind "array": a row of slots with index labels underneath. Steps move labelled pointers
// (lo / mid / hi) smoothly from cell to cell, highlight slots and swap two slots along arcs.
import React from "react";
import { MONO } from "../fonts";
import { DL, arrayLayout, arrayOrderAt, arrayPointerPlan, type ArraySpec } from "./dataLayout";
import { BORDER, DARK_TEXT, FAINT, PALETTE, PANEL_DEEP, TEXT, easeInOut, easeOut, hexA, lerp, ramp, toneOf } from "./theme";
import type { StepClock } from "./DataPanel";

const SWAP_FRAMES = 20;
const MOVE_FRAMES = 14;

export const ArrayBody: React.FC<{ spec: ArraySpec; clock: StepClock; accent: string }> = ({ spec, clock, accent }) => {
  const A = DL.array;
  const L = arrayLayout(spec);
  const { frame, popF, k, sf } = clock;
  const steps = spec.steps ?? [];
  const cur = k >= 0 ? steps[k] : undefined;
  const prev = k >= 1 ? steps[k - 1] : undefined;
  const hc = toneOf(cur?.tone, accent);
  const hcPrev = toneOf(prev?.tone, accent);

  // cell positions: order before this step's swap → after it, along an arc
  const before = arrayOrderAt(spec, k - 1);
  const after = arrayOrderAt(spec, k);
  const swapT = k >= 0 && cur?.swap ? easeInOut(ramp(frame, sf[k], SWAP_FRAMES)) : 1;
  const swapping = k >= 0 && !!cur?.swap && swapT < 1;
  const hlNow = new Set(cur?.highlight ?? []);
  const hlPrev = new Set(prev?.highlight ?? []);
  const t = clock.t;

  // pointer colours: one per label, in order of first appearance; the accent first
  const plan = arrayPointerPlan(spec);
  const labels: string[] = [];
  for (const ps of plan) for (const q of ps) if (!labels.includes(q.label)) labels.push(q.label);
  const others = Object.values(PALETTE).filter((c) => c !== accent && c !== PALETTE.red);
  const pcol = (label: string) => {
    const i = labels.indexOf(label);
    return i === 0 ? accent : others[(i - 1) % others.length];
  };
  const nowPs = k >= 0 ? plan[k] : [];
  const prevPs = k >= 1 ? plan[k - 1] : [];
  const moveT = k >= 0 ? easeInOut(ramp(frame, sf[k], MOVE_FRAMES)) : 0;
  // binary search: with pointers named lo and hi, the slots outside [lo, hi] are discarded —
  // they step back (gliding with the pointers)
  const span = (ps: { label: string; at: number }[]): [number, number] | null => {
    const lo = ps.find((q) => q.label.toLowerCase() === "lo");
    const hi = ps.find((q) => q.label.toLowerCase() === "hi");
    return lo && hi ? [Math.min(lo.at, hi.at), Math.max(lo.at, hi.at)] : null;
  };
  const spanNow = span(nowPs);
  const spanPrev = span(prevPs);
  const outside = (i: number, sp: [number, number] | null) => (sp && (i < sp[0] || i > sp[1]) ? 1 : 0);
  const discarded = (i: number) => lerp(outside(i, spanPrev), outside(i, spanNow), k >= 0 ? moveT : 0);

  return (
    <div style={{ position: "relative", width: L.cw, height: L.ch }}>
      {/* index labels (fixed: they name positions, not values) */}
      {spec.cells.map((_, i) => {
        const show = ramp(frame, popF + 8 + i * 2, 8);
        const hot = hlNow.has(i) ? t : 0;
        return (
          <div
            key={`i-${i}`}
            style={{
              position: "absolute",
              left: L.cellX(i),
              top: L.cellY + A.cellH,
              width: L.cellW,
              height: A.idxH,
              lineHeight: `${A.idxH}px`,
              textAlign: "center",
              fontFamily: MONO,
              fontSize: A.idxFont,
              color: hot > 0.5 ? hc : FAINT,
              opacity: show,
            }}
          >
            {i}
          </div>
        );
      })}
      {/* slots */}
      {spec.cells.map((value, c) => {
        const p0 = before.indexOf(c);
        const p1 = after.indexOf(c);
        const pos = lerp(p0, p1, swapT);
        const moving = p0 !== p1 && swapping;
        const arc = p0 !== p1 ? Math.sin(Math.PI * swapT) * (p0 < p1 ? -1 : 1) * A.cellH * 0.8 : 0;
        const show = easeOut(ramp(frame, popF + 8 + p0 * 2, 8));
        if (show <= 0) return null;
        const at = Math.round(pos); // the slot it sits in (for highlights)
        const hNow = !swapping && hlNow.has(at) ? t : 0;
        const hPrev = hlPrev.has(at) && !moving ? 1 - t : 0;
        const swapGlow = p0 !== p1 && k >= 0 ? Math.sin(Math.PI * Math.min(1, swapT)) : 0;
        const h = Math.max(hNow, hPrev, swapGlow);
        const color = swapGlow > hNow && swapGlow > hPrev ? hc : hNow >= hPrev ? hc : hcPrev;
        return (
          <div
            key={`v-${c}`}
            style={{
              position: "absolute",
              left: L.cellX(0) + pos * (L.cellW + A.gap),
              top: L.cellY + arc,
              width: L.cellW,
              height: A.cellH,
              boxSizing: "border-box",
              borderRadius: 10,
              background: h > 0 ? `linear-gradient(${color}${hexA(0.22 * h)}, ${color}${hexA(0.22 * h)}), ${PANEL_DEEP}` : PANEL_DEEP,
              border: `1.5px solid ${h > 0.3 ? color : BORDER}`,
              boxShadow: h > 0 ? `0 0 ${20 * h}px ${color}66` : undefined,
              lineHeight: `${A.cellH - 3}px`,
              textAlign: "center",
              fontFamily: MONO,
              fontSize: DL.mono,
              fontWeight: 700,
              color: h > 0.5 ? TEXT : "#c9d5e8",
              whiteSpace: "pre",
              opacity: show * (1 - 0.6 * discarded(at)),
              transform: `scale(${(0.9 + 0.1 * show) * (1 + 0.06 * h)})`,
              zIndex: moving ? 2 : 1,
            }}
          >
            {String(value)}
          </div>
        );
      })}
      {/* pointers: chip + arrow above the cell; a label present in the previous step glides */}
      {labels.map((label) => {
        const a = nowPs.find((q) => q.label === label);
        const b = prevPs.find((q) => q.label === label);
        if (!a && !b) return null;
        let x: number, level: number, alpha: number;
        if (a && b) {
          x = lerp(L.center(b.at), L.center(a.at), moveT);
          level = lerp(b.level, a.level, moveT);
          alpha = 1;
        } else if (a) {
          x = L.center(a.at);
          level = a.level;
          alpha = easeOut(clock.t);
        } else {
          x = L.center(b!.at);
          level = b!.level;
          alpha = 1 - clock.t;
        }
        if (alpha <= 0) return null;
        const c = pcol(label);
        const chipW = Math.ceil(label.length * A.chipFont * 0.6 + 2 * A.chipPadX);
        const chipTop = L.chipY(0) - level * (A.chipH + A.levelGap);
        const arrowTop = L.chipY(0) + A.chipH;
        return (
          <React.Fragment key={`p-${label}`}>
            {/* arrow from the level-0 chip row down to the cell (a stacked chip shares the
                arrow of the chip below it) */}
            <svg
              style={{ position: "absolute", left: x - 10, top: arrowTop, overflow: "visible", opacity: alpha * (1 - Math.min(1, level)) }}
              width={20}
              height={A.arrowH}
            >
              <line x1={10} y1={0} x2={10} y2={A.arrowH - 8} stroke={c} strokeWidth={3} strokeLinecap="round" />
              <path d={`M 3 ${A.arrowH - 10} L 10 ${A.arrowH - 1} L 17 ${A.arrowH - 10} Z`} fill={c} />
            </svg>
            <div
              style={{
                position: "absolute",
                left: x - chipW / 2,
                top: chipTop,
                width: chipW,
                height: A.chipH,
                lineHeight: `${A.chipH}px`,
                textAlign: "center",
                borderRadius: 999,
                background: c,
                color: DARK_TEXT,
                fontFamily: MONO,
                fontSize: A.chipFont,
                fontWeight: 700,
                boxShadow: `0 0 14px ${c}66`,
                opacity: alpha,
                transform: `scale(${0.8 + 0.2 * alpha})`,
                zIndex: 3,
              }}
            >
              {label}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};
