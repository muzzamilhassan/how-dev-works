// kind "tree": B-tree / BST pages laid out automatically (tidy layout in dataLayout.ts). Pages
// reveal level by level as the panel pops; a step lights its search path node by node (the
// link to each next page draws as the search follows it) and the found key pops in green.
import React from "react";
import { MONO } from "../fonts";
import { DL, treeKeyW, treeLayout, type TreeSpec, type TreeStep } from "./dataLayout";
import { BORDER, DARK_TEXT, LINE, PANEL_DEEP, TEXT, TONE, easeOut, hexA, pop, ramp, toneOf } from "./theme";
import type { StepClock } from "./DataPanel";

const LEVEL_IN = 6; // frames between levels on the reveal
const HOP_MIN = 8;
const HOP_MAX = 30;
const FOUND_AFTER = 6;

// when each node of a step's path lights (frames)
export const pathFrames = (path: string[], start: number, end: number): number[] => {
  const hop = Math.max(HOP_MIN, Math.min(HOP_MAX, Math.floor((end - start - 16) / Math.max(1, path.length))));
  return path.map((_, j) => start + 4 + j * hop);
};

export const TreeBody: React.FC<{ spec: TreeSpec; clock: StepClock; accent: string }> = ({ spec, clock, accent }) => {
  const T = DL.tree;
  const L = treeLayout(spec);
  const { frame, fps, popF, k, sf } = clock;
  const steps = spec.steps ?? [];
  const cur: TreeStep | undefined = k >= 0 ? steps[k] : undefined;
  const prev: TreeStep | undefined = k >= 1 ? steps[k - 1] : undefined;
  const pc = toneOf(cur?.tone, accent);
  const pcPrev = toneOf(prev?.tone, accent);
  const path = cur?.path ?? [];
  const lit = k >= 0 ? pathFrames(path, sf[k], clock.end(k)) : [];
  const fadeOld = 1 - clock.t; // the previous step's path fades as this one starts
  const byId = new Map(spec.nodes.map((n) => [n.id, n] as const));

  // 0..1 lit amount of a node, and whether it is the current search position
  const litAmt = (id: string): { a: number; c: string; head: boolean } => {
    const j = path.indexOf(id);
    const now = j >= 0 ? ramp(frame, lit[j], 6) : 0;
    const before = prev?.path?.includes(id) ? fadeOld : 0;
    const head = j >= 0 && frame >= lit[j] && (j === path.length - 1 || frame < lit[j + 1]);
    return { a: Math.max(now, before), c: now >= before ? pc : pcPrev, head };
  };
  const stepOn = k >= 0 ? clock.t : 0;
  const foundF = k >= 0 && path.length ? lit[path.length - 1] + FOUND_AFTER : Infinity;
  const foundS = cur?.found !== undefined ? pop(frame, foundF, fps, 11) : 0;
  const revealF = (depth: number) => popF + 8 + depth * LEVEL_IN;

  return (
    <div style={{ position: "relative", width: L.cw, height: L.ch }}>
      <svg style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} width={L.cw} height={L.ch}>
        {L.edges.map((e) => {
          const child = L.boxes.get(e.to)!;
          const show = ramp(frame, revealF(child.depth) - 2, 8);
          if (show <= 0) return null;
          const my = (e.y1 + e.y2) / 2;
          const d = `M ${e.x1} ${e.y1} C ${e.x1} ${my} ${e.x2} ${my} ${e.x2} ${e.y2}`;
          // search-path link: draws from parent to child between their light-up frames
          const j = path.indexOf(e.to);
          const onPath = j > 0 && path[j - 1] === e.from;
          const draw = onPath ? ramp(frame, lit[j - 1] + 2, Math.max(4, lit[j] - lit[j - 1] - 2)) : 0;
          const pj = prev?.path?.indexOf(e.to) ?? -1;
          const wasPath = pj > 0 && prev?.path?.[pj - 1] === e.from ? fadeOld : 0;
          return (
            <g key={`${e.from}>${e.to}`}>
              <path d={d} fill="none" stroke={LINE} strokeWidth={2} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - show} />
              {wasPath > 0 && draw < 1 ? (
                <path d={d} fill="none" stroke={pcPrev} strokeWidth={3.5} opacity={wasPath} />
              ) : null}
              {draw > 0 ? (
                // soft glow underlay (a wide translucent stroke — no CSS filter on CI)
                <path
                  d={d}
                  fill="none"
                  stroke={`${pc}44`}
                  strokeWidth={10}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray={1}
                  strokeDashoffset={1 - draw}
                />
              ) : null}
              {draw > 0 ? (
                <path
                  d={d}
                  fill="none"
                  stroke={pc}
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray={1}
                  strokeDashoffset={1 - draw}
                />
              ) : null}
            </g>
          );
        })}
      </svg>
      {[...L.boxes.values()].map((b) => {
        const n = byId.get(b.id);
        if (!n) return null;
        const show = easeOut(ramp(frame, revealF(b.depth), 8));
        if (show <= 0) return null;
        const { a, c, head } = litAmt(b.id);
        // pages off the search path step back while a search runs
        const off = path.length && !path.includes(b.id) ? 0.45 * stepOn : 0;
        const isFoundNode = cur?.found !== undefined && path[path.length - 1] === b.id;
        return (
          <div
            key={b.id}
            style={{
              position: "absolute",
              left: b.x,
              top: b.y,
              width: b.w,
              height: T.nodeH,
              boxSizing: "border-box",
              display: "flex",
              borderRadius: 9,
              border: `${DL.border}px solid ${a > 0.3 ? c : BORDER}`,
              background: a > 0 ? `linear-gradient(${c}${hexA(0.16 * a)}, ${c}${hexA(0.16 * a)}), ${PANEL_DEEP}` : PANEL_DEEP,
              boxShadow: a > 0 ? `0 0 ${(head ? 26 : 14) * a}px ${c}${head ? "99" : "55"}` : "0 4px 14px #0f172a14",
              opacity: show * (1 - off),
              transform: `translateY(${((1 - show) * 10).toFixed(2)}px) scale(${1 + (head ? 0.04 : 0) * a})`,
              overflow: "hidden",
            }}
          >
            {n.keys.map((key, i) => {
              const found = isFoundNode && String(key) === String(cur?.found);
              const fs = found ? foundS : 0;
              return (
                <div
                  key={i}
                  style={{
                    width: treeKeyW(key),
                    flexShrink: 0,
                    height: "100%",
                    boxSizing: "border-box",
                    borderLeft: i ? `1px solid ${a > 0.3 ? `${c}66` : BORDER}` : undefined,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    position: "relative",
                  }}
                >
                  {fs > 0 ? (
                    <div
                      style={{
                        position: "absolute",
                        inset: 4,
                        borderRadius: 6,
                        background: TONE.ok,
                        boxShadow: `0 0 ${22 * Math.min(1, fs)}px ${TONE.ok}`,
                        transform: `scale(${fs})`,
                      }}
                    />
                  ) : null}
                  <span
                    style={{
                      position: "relative",
                      fontFamily: MONO,
                      fontSize: DL.mono,
                      fontWeight: 700,
                      color: fs > 0.5 ? DARK_TEXT : a > 0.5 ? TEXT : "#334155",
                      whiteSpace: "pre",
                      transform: `scale(${1 + 0.15 * Math.min(1, fs)})`,
                    }}
                  >
                    {String(key)}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};
