import React from "react";
import { spring } from "remotion";
import type { Beat } from "./DiagramExplainer";
import { MONO, SANS, SERIF } from "./fonts";
import type { IconName } from "./elements/icons";
import { ACCENT, BORDER, CARD, FAINT, Icon, Pill, SUB, TEXT, ShortFrame, type ConceptHead } from "./ConceptShort";

// Comparison Short (1080x1920): "X vs Y" in 60-100 s — shorts/<id>.json with kind
// "compare-short" (write-short.mjs --kind compare, checked by check-short.mjs). Same frame as a
// concept Short (breadcrumb, serif headline with one accent word, captions, cover); the middle is
// two sides head to head, rounds that fill one row each (winner ✓, or a tie), round tabs above
// the card that light up as the Short moves on, and a verdict card at the end.

export type CompareSide = { name: string; sub?: string; icon?: IconName };
export type CompareRound = { label: string; beat: number; left: string; right: string; win?: "left" | "right" | "tie" };
export type CompareSpec = {
  id: string;
  kind: "compare-short";
  title: string;
  cover?: string;
  tag: string[];
  beats: { text: string }[];
  heads: ConceptHead[];
  sides: [CompareSide, CompareSide];
  rounds: CompareRound[];
  verdict: { beat: number; left: string; right: string };
  tailMs?: number;
};
export type CompareProps = { spec: CompareSpec; beats: Beat[]; totalMs: number; fps: number };

const COL_W = 420;
const GAP = 60;
const LX = (960 - 2 * COL_W - GAP) / 2; // left column x inside the card
const RX = LX + COL_W + GAP;
const HEAD_H = 186;
const ROW_H = 132;

const Side: React.FC<{ side: CompareSide; x: number; s: number; lead: boolean }> = ({ side, x, s, lead }) => (
  <div
    style={{
      position: "absolute",
      left: x,
      top: 36,
      width: COL_W,
      height: HEAD_H - 36,
      opacity: s,
      transform: `translateY(${(1 - s) * 16}px)`,
      background: lead ? `${ACCENT}0d` : "#ffffff",
      border: `${lead ? 3 : 2}px solid ${lead ? ACCENT : BORDER}`,
      borderRadius: 22,
      display: "flex",
      alignItems: "center",
      gap: 18,
      padding: "0 24px",
      boxShadow: "0 10px 26px #0f172a12",
    }}
  >
    {side.icon ? <Icon name={side.icon} size={58} color={lead ? ACCENT : TEXT} /> : null}
    <div style={{ minWidth: 0 }}>
      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 30, letterSpacing: 2, color: TEXT, whiteSpace: "nowrap" }}>{side.name}</div>
      {side.sub ? <div style={{ fontFamily: MONO, fontSize: 19, color: SUB, marginTop: 4 }}>{side.sub}</div> : null}
    </div>
  </div>
);

const Cell: React.FC<{ text: string; x: number; y: number; win: boolean; lose: boolean; s: number }> = ({ text, x, y, win, lose, s }) => (
  <div
    style={{
      position: "absolute",
      left: x,
      top: y,
      width: COL_W,
      height: ROW_H - 18,
      opacity: s * (lose ? 0.55 : 1),
      transform: `scale(${0.94 + 0.06 * s})`,
      borderRadius: 16,
      background: win ? ACCENT : "#ffffff",
      border: `2px solid ${win ? ACCENT : BORDER}`,
      color: win ? "#ffffff" : TEXT,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      padding: "0 18px",
      fontFamily: SANS,
      fontWeight: 700,
      fontSize: 29,
      textAlign: "center",
      lineHeight: 1.15,
    }}
  >
    {win ? <span style={{ fontWeight: 900 }}>✓</span> : null}
    <span>{text}</span>
  </div>
);

export const CompareScene: React.FC<{ spec: CompareSpec; b: number; popAt: (beat: number) => number; frame: number; fps: number; settled?: boolean }> = ({
  spec,
  b,
  popAt,
  frame,
  fps,
  settled,
}) => {
  const pop = (beat: number) => (settled ? 1 : spring({ frame: frame - popAt(beat), fps, config: { damping: 15, stiffness: 150 } }));
  const rounds = spec.rounds.filter((r) => r.beat <= b);
  const vOn = b >= spec.verdict.beat;
  const vs = vOn ? pop(spec.verdict.beat) : 0;
  const wins = { left: rounds.filter((r) => r.win === "left").length, right: rounds.filter((r) => r.win === "right").length };
  // the rows step aside for the verdict (settled cover shows the rows: a better thumbnail)
  const rowsOut = settled ? 0 : vs;
  return (
    <div style={{ position: "absolute", left: CARD.x, top: CARD.y, width: CARD.w, height: CARD.h }}>
      <div style={{ position: "absolute", inset: 0, background: "#ffffff", border: `2px solid ${BORDER}`, borderRadius: 30, boxShadow: "0 26px 60px #0f172a14" }} />
      <Side side={spec.sides[0]} x={LX} s={pop(0)} lead={vOn && wins.left > wins.right} />
      <Side side={spec.sides[1]} x={RX} s={pop(0)} lead={vOn && wins.right > wins.left} />
      <div
        style={{
          position: "absolute",
          left: 480 - 34,
          top: 36 + (HEAD_H - 36) / 2 - 34,
          width: 68,
          height: 68,
          borderRadius: 34,
          background: ACCENT,
          color: "#ffffff",
          fontFamily: SANS,
          fontWeight: 900,
          fontSize: 24,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: "0 0 0 6px #ffffff",
          transform: `scale(${pop(0)})`,
        }}
      >
        VS
      </div>
      <div style={{ position: "absolute", inset: 0, opacity: 1 - rowsOut, transform: `translateY(${-rowsOut * 20}px)` }}>
        {rounds.map((r, i) => {
          const y = HEAD_H + 24 + i * ROW_H;
          const s = pop(r.beat);
          const live = r.beat === b && !vOn;
          return (
            <React.Fragment key={i}>
              <div style={{ position: "absolute", left: 0, right: 0, top: y - 16, display: "flex", justifyContent: "center", zIndex: 2, opacity: s }}>
                <Pill text={r.label} solid={live} style={{ fontSize: 20, padding: "5px 16px", background: live ? ACCENT : "#ffffff" }} />
              </div>
              <Cell text={r.left} x={LX} y={y} win={r.win === "left"} lose={r.win === "right"} s={s} />
              <Cell text={r.right} x={RX} y={y} win={r.win === "right"} lose={r.win === "left"} s={s} />
            </React.Fragment>
          );
        })}
      </div>
      {vOn && !settled ? (
        <div style={{ position: "absolute", left: LX, right: LX, top: HEAD_H + 30, display: "flex", flexDirection: "column", gap: 22, opacity: vs, transform: `translateY(${(1 - vs) * 24}px)` }}>
          {(["left", "right"] as const).map((k, i) => (
            <div key={k} style={{ border: `2px solid ${BORDER}`, borderRadius: 22, padding: "22px 28px", background: "#ffffff", boxShadow: "0 10px 26px #0f172a12" }}>
              <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 22, letterSpacing: 3, color: ACCENT }}>PICK {spec.sides[i].name} IF</div>
              <div style={{ fontFamily: SERIF, fontWeight: 500, fontSize: 40, color: TEXT, lineHeight: 1.15, marginTop: 8 }}>{spec.verdict[k]}</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};

// round tabs between the headline and the card: done = outlined, current = filled, next = grey
const Tabs: React.FC<{ spec: CompareSpec; b: number }> = ({ spec, b }) => {
  const tabs = [...spec.rounds.map((r) => ({ label: r.label, beat: r.beat })), { label: "VERDICT", beat: spec.verdict.beat }];
  const cur = tabs.reduce((m, t, i) => (t.beat <= b ? i : m), -1);
  return (
    <div style={{ position: "absolute", left: 60, right: 60, top: 440, display: "flex", gap: 10, justifyContent: "center" }}>
      {tabs.map((t, i) => (
        <div
          key={i}
          style={{
            flex: "0 1 auto",
            fontFamily: MONO,
            fontWeight: 700,
            fontSize: 21,
            letterSpacing: 2,
            whiteSpace: "nowrap",
            padding: "8px 16px",
            borderRadius: 10,
            color: i === cur ? "#ffffff" : i < cur ? ACCENT : FAINT,
            background: i === cur ? ACCENT : "#ffffff",
            border: `2px solid ${i <= cur ? ACCENT : BORDER}`,
          }}
        >
          {t.label}
        </div>
      ))}
    </div>
  );
};

export const ComparisonShort: React.FC<CompareProps> = ({ spec, beats }) => {
  if (!spec?.sides || !spec?.rounds) return null;
  return (
    <ShortFrame
      spec={spec}
      beats={beats}
      above={(b) => <Tabs spec={spec} b={b} />}
      scene={(a) => <CompareScene spec={spec} {...a} />}
    />
  );
};
