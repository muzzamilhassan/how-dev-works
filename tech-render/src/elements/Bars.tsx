// kind "bars": horizontal bar chart for numbers compared (latency, rows read, throughput).
// Bars grow in one after another with a spring while their value counts up at the bar's end;
// a step highlights bars (the others step back). `log: true` = log scale (1200 ms next to 2 ms
// stays readable), flagged with a LOG SCALE tag in the title bar.
import React from "react";
import { SANS, MONO } from "../fonts";
import { DL, barFrac, barsLayout, fmtValue, type BarsSpec } from "./dataLayout";
import { PANEL_DEEP, SUB, TEXT, colorOf, hexA, ramp, toneOf } from "./theme";
import { spring } from "remotion";
import type { StepClock } from "./DataPanel";

const GROW_DELAY = 10;
const GROW_STAGGER = 6;
const MIN_BAR = 6; // a non-zero value always shows a sliver

const decimals = (v: number) => (/\.(\d+)$/.exec(String(Math.round(v * 100) / 100))?.[1].length ?? 0);

export const BarsBody: React.FC<{ spec: BarsSpec; clock: StepClock; accent: string; width: number }> = ({ spec, clock, accent, width }) => {
  const B = DL.bars;
  const L = barsLayout(spec, width + 2 * DL.border + 2 * DL.padX);
  const { frame, fps, popF, k } = clock;
  const steps = spec.steps ?? [];
  const cur = k >= 0 ? steps[k] : undefined;
  const prev = k >= 1 ? steps[k - 1] : undefined;
  const hlNow = new Set(cur?.highlight ?? []);
  const hlPrev = new Set(prev?.highlight ?? []);
  const anyNow = hlNow.size > 0;
  const anyPrev = hlPrev.size > 0;
  const t = clock.t;
  const hc = toneOf(cur?.tone, "");

  return (
    <div style={{ position: "relative", width: L.cw, height: L.ch }}>
      {spec.bars.map((bar, i) => {
        const y = i * B.rowH;
        const at = popF + GROW_DELAY + i * GROW_STAGGER;
        const g = frame < at ? 0 : spring({ frame: frame - at, fps, config: { damping: 15, stiffness: 120, mass: 0.9 } });
        const show = ramp(frame, at - 4, 6);
        const c = hc && hlNow.has(i) ? hc : colorOf(bar.color, accent);
        const frac = barFrac(bar.value, L.max, spec.log);
        const len = bar.value > 0 ? Math.max(MIN_BAR, frac * L.trackW) * g : 0;
        // highlight: chosen bars glow, the rest step back
        const on = Math.max(hlNow.has(i) ? t : 0, hlPrev.has(i) ? 1 - t : 0);
        const back = Math.max(anyNow && !hlNow.has(i) ? t : 0, anyPrev && !hlPrev.has(i) ? 1 - t : 0);
        const shown = Math.min(bar.value, bar.value * Math.min(1, g));
        const dec = decimals(bar.value);
        const txt = fmtValue(dec ? Math.round(shown * 10 ** dec) / 10 ** dec : Math.round(shown), spec.unit);
        return (
          <div key={i} style={{ position: "absolute", left: 0, top: y, width: L.cw, height: B.rowH, opacity: show * (1 - 0.6 * back) }}>
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: L.labelW,
                height: B.rowH,
                lineHeight: `${B.rowH}px`,
                textAlign: "right",
                fontFamily: SANS,
                fontSize: B.labelFont,
                fontWeight: 600,
                color: on > 0.5 ? TEXT : SUB,
                whiteSpace: "nowrap",
              }}
            >
              {bar.label}
            </div>
            {/* track */}
            <div
              style={{
                position: "absolute",
                left: L.trackX,
                top: (B.rowH - B.barH) / 2,
                width: L.trackW,
                height: B.barH,
                borderRadius: 7,
                background: PANEL_DEEP,
              }}
            />
            {/* bar */}
            <div
              style={{
                position: "absolute",
                left: L.trackX,
                top: (B.rowH - B.barH) / 2,
                width: len,
                height: B.barH,
                borderRadius: 7,
                background: `linear-gradient(90deg, ${c}${hexA(0.75)}, ${c})`,
                boxShadow: on > 0 ? `0 0 ${22 * on}px ${c}99` : `0 0 8px ${c}33`,
              }}
            />
            {/* value at the bar's end */}
            <div
              style={{
                position: "absolute",
                left: L.trackX + len + B.valueGap,
                top: 0,
                height: B.rowH,
                lineHeight: `${B.rowH}px`,
                fontFamily: MONO,
                fontSize: B.valueFont,
                fontWeight: 700,
                color: on > 0.5 ? c : TEXT,
                whiteSpace: "pre",
                opacity: Math.min(1, g * 1.5),
              }}
            >
              {txt}
            </div>
          </div>
        );
      })}
    </div>
  );
};
