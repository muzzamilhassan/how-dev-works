// kind "table": a header row + up to 8 data rows. Rows reveal top to bottom as the panel pops;
// a step highlights rows / columns / cells, and `scan: true` sweeps a cursor row by row over
// the step (a full table scan) — highlighted rows light up only as the cursor reaches them.
import React from "react";
import { MONO } from "../fonts";
import { DL, scanPos, tableLayout, type TableSpec, type TableStep } from "./dataLayout";
import { BORDER, SUB, TEXT, easeInOut, easeOut, ramp, toneOf } from "./theme";
import type { StepClock } from "./DataPanel";

type Marks = { rows: Set<number>; cols: Set<number>; cells: Set<string> };
const marksOf = (s?: TableStep): Marks => ({
  rows: new Set(s?.highlight?.rows ?? []),
  cols: new Set(s?.highlight?.cols ?? []),
  cells: new Set((s?.highlight?.cells ?? []).map(([r, c]) => `${r}:${c}`)),
});

export const TableBody: React.FC<{ spec: TableSpec; clock: StepClock; accent: string; width: number }> = ({ spec, clock, accent, width }) => {
  const T = DL.table;
  const L = tableLayout(spec, width);
  const { frame, popF, k } = clock;
  const steps = spec.steps ?? [];
  const cur = k >= 0 ? steps[k] : undefined;
  const prev = k >= 1 ? steps[k - 1] : undefined;
  const mNow = marksOf(cur);
  const mPrev = marksOf(prev);
  const cNow = toneOf(cur?.tone, accent);
  const cPrev = toneOf(prev?.tone, accent);
  const tIn = clock.t;
  const nRows = spec.rows.length;
  // scan cursor (current step only)
  const scanning = !!cur?.scan;
  const scanEnd = k >= 0 ? clock.end(k) : 0;
  const raw = scanning ? scanPos(frame, clock.sf[k], scanEnd, nRows) : -1;
  // the cursor reads row by row: it rests on a row, then hops to the next one
  const pos = raw < 0 ? -1 : Math.floor(raw) + easeInOut(Math.min(1, (raw - Math.floor(raw)) * 2.5));
  const cursorFade = scanning ? 1 - ramp(frame, scanEnd, 10) * 0.85 : 0;
  // with a scan, a highlighted row lights once the cursor has reached it
  const reached = (r: number) => !scanning || pos >= r - 0.15;

  // highlight amount of a row / column / cell: current step eases in, previous eases out
  const amt = (now: boolean, before: boolean, gate = true) => Math.max(now && gate ? tIn : 0, before ? 1 - tIn : 0);
  const colorFor = (now: boolean) => (now ? cNow : cPrev);

  return (
    <div style={{ position: "relative", width: L.cw, height: L.ch }}>
      {/* column highlight bands (behind everything) */}
      {spec.columns.map((_, j) => {
        const a = amt(mNow.cols.has(j), mPrev.cols.has(j));
        if (a <= 0) return null;
        const c = colorFor(mNow.cols.has(j));
        return (
          <div
            key={`col-${j}`}
            style={{
              position: "absolute",
              left: L.colX[j],
              top: 0,
              width: L.colW[j],
              height: L.ch,
              borderRadius: 8,
              background: `${c}18`,
              boxShadow: `inset 0 0 0 1.5px ${c}66`,
              opacity: a,
            }}
          />
        );
      })}
      {/* header */}
      <div style={{ position: "absolute", left: 0, top: 0, width: L.cw, height: T.headH, borderBottom: `1.5px solid ${BORDER}` }}>
        {spec.columns.map((name, j) => {
          const a = amt(mNow.cols.has(j), mPrev.cols.has(j));
          const c = colorFor(mNow.cols.has(j));
          return (
            <div
              key={`h-${j}`}
              style={{
                position: "absolute",
                left: L.colX[j],
                top: 0,
                width: L.colW[j],
                height: T.headH,
                lineHeight: `${T.headH}px`,
                padding: `0 ${T.cellPadX}px`,
                boxSizing: "border-box",
                fontFamily: MONO,
                fontSize: T.headFont,
                fontWeight: 700,
                color: a > 0.5 ? c : SUB,
                whiteSpace: "pre",
              }}
            >
              {String(name)}
            </div>
          );
        })}
      </div>
      {/* scan cursor fill (behind the row text; its outline is drawn on top, below) */}
      {scanning && pos >= 0 ? (
        <div
          style={{
            position: "absolute",
            left: -10,
            top: T.headH + pos * T.rowH,
            width: L.cw + 20,
            height: T.rowH,
            borderRadius: 8,
            background: `linear-gradient(90deg, ${cNow}40, ${cNow}0a)`,
            opacity: cursorFade,
          }}
        />
      ) : null}
      {/* rows */}
      {spec.rows.map((row, r) => {
        const inF = popF + 10 + r * 3;
        const show = easeOut(ramp(frame, inF, 8));
        if (show <= 0) return null;
        const y = T.headH + r * T.rowH;
        const ra = amt(mNow.rows.has(r), mPrev.rows.has(r), reached(r));
        const rc = colorFor(mNow.rows.has(r));
        const visited = scanning && pos >= r ? 1 : 0;
        return (
          <div
            key={`r-${r}`}
            style={{
              position: "absolute",
              left: 0,
              top: y,
              width: L.cw,
              height: T.rowH,
              opacity: show,
              transform: `translateY(${((1 - show) * 8).toFixed(2)}px)`,
            }}
          >
            {/* zebra + visited tint + row highlight */}
            <div
              style={{
                position: "absolute",
                inset: "2px 0",
                borderRadius: 7,
                background: r % 2 ? "rgba(255, 255, 255, 0.025)" : "transparent",
              }}
            />
            {visited ? (
              <div style={{ position: "absolute", inset: "2px 0", borderRadius: 7, background: `${cNow}10` }} />
            ) : null}
            {ra > 0 ? (
              <div
                style={{
                  position: "absolute",
                  inset: "2px 0",
                  borderRadius: 7,
                  background: `${rc}2e`,
                  boxShadow: `inset 0 0 0 1.5px ${rc}, 0 0 ${18 * ra}px ${rc}55`,
                  opacity: ra,
                }}
              />
            ) : null}
            {row.map((cell, j) => {
              const key = `${r}:${j}`;
              const ca = amt(mNow.cells.has(key), mPrev.cells.has(key), reached(r));
              const cc = colorFor(mNow.cells.has(key));
              const hot = Math.max(ra, ca);
              return (
                <div
                  key={`c-${j}`}
                  style={{
                    position: "absolute",
                    left: L.colX[j],
                    top: 0,
                    width: L.colW[j],
                    height: T.rowH,
                    boxSizing: "border-box",
                    padding: `0 ${T.cellPadX}px`,
                    lineHeight: `${T.rowH}px`,
                    fontFamily: MONO,
                    fontSize: DL.mono,
                    fontWeight: hot > 0.5 ? 700 : 400,
                    color: ca > 0.5 ? cc : hot > 0.5 ? TEXT : "#c9d5e8",
                    whiteSpace: "pre",
                  }}
                >
                  {ca > 0 ? (
                    <div
                      style={{
                        position: "absolute",
                        inset: "4px 4px",
                        borderRadius: 6,
                        background: `${cc}30`,
                        boxShadow: `inset 0 0 0 2px ${cc}, 0 0 ${16 * ca}px ${cc}77`,
                        opacity: ca,
                      }}
                    />
                  ) : null}
                  <span style={{ position: "relative" }}>{String(cell)}</span>
                </div>
              );
            })}
          </div>
        );
      })}
      {/* scan cursor: a bright band riding the rows, with a ▸ marker in the left gutter */}
      {scanning && pos >= 0 ? (
        <div
          style={{
            position: "absolute",
            left: -10,
            top: T.headH + pos * T.rowH,
            width: L.cw + 20,
            height: T.rowH,
            borderRadius: 8,
            border: `2px solid ${cNow}`,
            boxSizing: "border-box",
            boxShadow: `0 0 22px ${cNow}66`,
            opacity: cursorFade,
          }}
        />
      ) : null}
    </div>
  );
};
