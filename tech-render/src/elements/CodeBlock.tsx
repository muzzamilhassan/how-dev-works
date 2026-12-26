import React from "react";
import { Easing, interpolate } from "remotion";
import { MONO } from "../fonts";
import { CODE_COLORS, highlightLines, type CodeToken } from "../highlight";
import {
  CODE,
  CODE_DIM,
  CODE_MONO_ADV,
  CODE_TIMING,
  codeGutterWidth,
  codeLang,
  codeNoteRow,
  codeNoteWidth,
  codePhase,
  codeStates,
  codeTextX,
  planTransition,
  type CodePanel,
  type CodeState,
  type MoveRow,
} from "../codeLayout";

// Code walkthrough panel (panel kind "code"): an editor window with line numbers and Shiki
// colours (highlight.ts). Steps move a soft highlight bar between line ranges while the rest
// dims, and a step with new `lines` plays a line diff: kept lines slide to their new rows,
// removed lines collapse, added lines open up, and an edited line keeps its shared prefix while
// the tail rewrites. Everything is a pure function of the frame (interpolate/Easing — no CSS
// transitions), so out-of-order and parallel rendering give identical frames.
// Geometry lives in codeLayout.ts (CODE) — check-spec sizes the panel with the same numbers.

const PANEL = "#ffffff"; // design tokens (DiagramExplainer.tsx)
const BORDER = "#cfd8e3";
const TEXT = "#0f172a";
const SUB = "#475569";
const DEL = "#94a3b8"; // removed line: grey (one accent colour)
const ADD = "#2563eb";
const VEIL = 0.58;
const TL_DOTS = ["#cbd5e1", "#cbd5e1", "#cbd5e1"];
const TINT_HOLD = 30; // frames a diff's red/green row tint lingers after the move

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = Easing.inOut(Easing.cubic);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const charW = CODE.font * CODE_MONO_ADV;

export type CodeBlockProps = {
  p: CodePanel;
  frame: number;
  popF: number;
  startF: (beat: number) => number;
  wordF: (beat: number, word: number) => number;
  transform: string;
  opacity: number;
  flash: number;
  accent: string;
  dim: number;
};

type Row = {
  key: string;
  tokens: CodeToken[];
  y: number; // row index (fractional while moving)
  opacity: number;
  scaleY?: number;
  tint?: { color: string; alpha: number };
  clipRight?: number; // px hidden from the right (reveal / rewrite wipe)
  clipLeft?: number; // px hidden from the left
  len: number;
};

const focusW = (st: CodeState, idx: number): number => (!st.focus.length || st.focus.includes(idx + 1) ? 1 : 0);
const lineOp = (w: number) => CODE_DIM + (1 - CODE_DIM) * w;

export const CodeBlock: React.FC<CodeBlockProps> = ({ p, frame, popF, startF, wordF, transform, opacity, flash, accent, dim }) => {
  const states = React.useMemo(() => codeStates(p), [p]);
  const stepF = states.slice(1).map((s) => (typeof s.atWord === "number" ? wordF(s.beat, s.atWord) : startF(s.beat) + 4));
  const ph = codePhase(states, stepF, frame);
  const from = states[ph.from];
  const to = states[ph.to];
  const m = ease(ph.t);
  const lang = codeLang(p.lang);
  const hlFrom = highlightLines(from.lines, lang);
  const hlTo = highlightLines(to.lines, lang);
  const maxRows = Math.max(1, ...states.map((s) => s.lines.length));
  const gutterW = codeGutterWidth(maxRows);
  const textX = codeTextX(maxRows) - CODE.border; // inside the border box
  const innerW = p.w - 2 * CODE.border;

  // ---- rows on screen this frame
  const rows: Row[] = [];
  const dur = to.diff ? CODE_TIMING.diffFrames : CODE_TIMING.focusFrames;
  const since = frame - ph.startF;
  if (ph.to > 0 && to.diff && since < dur + TINT_HOLD) {
    const t = ph.t;
    const tintFade = 1 - clamp01((since - dur) / TINT_HOLD);
    for (const r of planTransition(from.lines, to.lines) as MoveRow[]) {
      const y = lerp(r.from, r.to, m);
      if (r.kind === "keep") {
        rows.push({ key: `k${r.b}`, tokens: hlTo[r.b], y, opacity: lineOp(lerp(focusW(from, r.a), focusW(to, r.b), m)), len: r.text.length });
      } else if (r.kind === "del") {
        const out = clamp01(t / 0.45);
        rows.push({
          key: `d${r.a}`,
          tokens: hlFrom[r.a],
          y,
          opacity: lineOp(focusW(from, r.a)) * (1 - out),
          scaleY: 1 - 0.7 * out,
          tint: { color: DEL, alpha: 0.2 * (1 - out) },
          len: r.text.length,
        });
      } else if (r.kind === "add") {
        const inn = clamp01((t - 0.4) / 0.6);
        rows.push({
          key: `a${r.b}`,
          tokens: hlTo[r.b],
          y,
          opacity: lineOp(focusW(to, r.b)) * inn,
          scaleY: 0.4 + 0.6 * ease(inn),
          tint: { color: ADD, alpha: 0.16 * Math.min(inn, tintFade) },
          len: r.text.length,
        });
      } else {
        // edit: old tail fades, new tail wipes in after the shared prefix
        const pre = r.prefix * charW;
        const wipe = ease(clamp01((t - 0.3) / 0.7));
        const newTail = (r.text.length - r.prefix) * charW;
        const op = lineOp(lerp(focusW(from, r.a), focusW(to, r.b), m));
        rows.push({ key: `co${r.a}`, tokens: hlFrom[r.a], y, opacity: op * (1 - clamp01(t / 0.35)), clipLeft: pre, len: r.old.length });
        rows.push({
          key: `cn${r.b}`,
          tokens: hlTo[r.b],
          y,
          opacity: op,
          clipRight: (r.text.length + 2) * charW - (pre + newTail * wipe),
          tint: { color: ADD, alpha: 0.16 * Math.min(clamp01(t / 0.3), tintFade) },
          len: r.text.length,
        });
      }
    }
  } else {
    // focus-only step (or settled): the lines stay put, focus crossfades from → to
    const lines = to.lines;
    for (let i = 0; i < lines.length; i++) {
      const w = ph.to > 0 ? lerp(focusW(from, i), focusW(to, i), m) : 1;
      // first appearance: rows wipe in top to bottom, typed fast
      const rt =
        ph.to === 0
          ? clamp01((frame - popF - CODE_TIMING.revealDelay - i * CODE_TIMING.revealStagger) / CODE_TIMING.revealFrames)
          : 1;
      if (rt <= 0) continue;
      rows.push({
        key: `k${i}`,
        tokens: hlTo[i],
        y: i,
        opacity: lineOp(w),
        clipRight: rt < 1 ? (lines[i].length + 2) * charW * (1 - rt) : undefined,
        len: lines[i].length,
      });
    }
  }

  // ---- focus bars: one per contiguous range, paired by index between from and to
  const barRect = (r: [number, number]) => ({ y: (r[0] - 1) * CODE.lineH, h: (r[1] - r[0] + 1) * CODE.lineH });
  const bars: { y: number; h: number; a: number }[] = [];
  if (ph.to > 0) {
    const fr = from.ranges.map(barRect);
    const tr = to.ranges.map(barRect);
    for (let k = 0; k < Math.max(fr.length, tr.length); k++) {
      const a = fr[k], b = tr[k];
      if (a && b) bars.push({ y: lerp(a.y, b.y, m), h: lerp(a.h, b.h, m), a: 1 });
      else if (b) bars.push({ ...b, a: m });
      else if (a) bars.push({ ...a, a: 1 - m });
    }
  }

  // ---- line numbers: fixed editor rows; rows past a state's length fade with the diff
  const nFrom = from.lines.length, nTo = to.lines.length;
  const nums: { n: number; a: number }[] = [];
  for (let i = 0; i < Math.max(nFrom, nTo); i++) {
    const inFrom = i < nFrom ? 1 : 0, inTo = i < nTo ? 1 : 0;
    const present = ph.to > 0 ? lerp(inFrom, inTo, m) : inTo;
    const w = ph.to > 0 ? lerp(i < nFrom ? focusW(from, i) : 0, i < nTo ? focusW(to, i) : 0, m) : 1;
    const shown = ph.to === 0 ? rows.some((r) => r.y === i) : true;
    if (present > 0.001 && shown) nums.push({ n: i + 1, a: present * (0.4 + 0.6 * w) });
  }

  // ---- note chips: the current step's fades in; the previous step's fades out as it ends
  const notes: { t: string; row: number; a: number; dx: number }[] = [];
  if (to.note && ph.to > 0) {
    // after a diff the chip waits until the lines have nearly settled
    const delay = to.diff ? Math.round(CODE_TIMING.diffFrames * 0.7) : CODE_TIMING.noteDelay;
    const a = clamp01((since - delay) / CODE_TIMING.noteIn);
    if (a > 0) notes.push({ t: to.note, row: codeNoteRow(to), a, dx: (1 - ease(a)) * 14 });
  }
  if (from.note && ph.to > 0 && ph.from > 0) {
    const a = 1 - clamp01(since / 6);
    if (a > 0) notes.push({ t: from.note, row: codeNoteRow(from), a, dx: 0 });
  }

  const rowTop = (y: number) => CODE.padY + y * CODE.lineH;

  return (
    <div
      style={{
        position: "absolute",
        left: p.x,
        top: p.y,
        width: p.w,
        height: p.h,
        boxSizing: "border-box",
        transform,
        opacity,
        background: CODE_COLORS.bg,
        border: `${CODE.border}px solid ${flash > 0 ? accent : BORDER}`,
        borderRadius: 12,
        boxShadow: flash > 0 ? `0 0 ${26 * flash}px ${accent}55` : "0 10px 28px #0f172a1a",
        overflow: "hidden",
      }}
    >
      {/* title bar: traffic lights, file tab, language badge */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: innerW,
          height: CODE.bar,
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          gap: CODE.barGap,
          padding: `0 ${CODE.barPadX}px`,
          background: PANEL,
          borderBottom: `1px solid ${BORDER}`,
        }}
      >
        <div style={{ display: "flex", gap: 8, flexShrink: 0, width: CODE.lights - 8, justifyContent: "space-between" }}>
          {TL_DOTS.map((d) => (
            <span key={d} style={{ width: 12, height: 12, borderRadius: 6, background: d, opacity: 0.85 }} />
          ))}
        </div>
        <span style={{ fontFamily: MONO, fontSize: CODE.titleFont, color: TEXT, whiteSpace: "nowrap", flexGrow: 1 }}>{p.title}</span>
        {p.lang ? (
          <span
            style={{
              fontFamily: MONO,
              fontSize: CODE.langFont,
              fontWeight: 700,
              color: accent,
              background: `${accent}18`,
              border: `1px solid ${accent}44`,
              borderRadius: 6,
              padding: `2px ${CODE.langPadX - 1}px`,
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {p.lang}
          </span>
        ) : null}
      </div>

      {/* editor body */}
      <div style={{ position: "absolute", left: 0, top: CODE.bar, width: innerW, bottom: 0 }}>
        {bars.map((b, k) =>
          b.a > 0.001 ? (
            <div
              key={`bar${k}`}
              style={{
                position: "absolute",
                left: 0,
                width: innerW,
                top: CODE.padY + b.y,
                height: b.h,
                opacity: b.a,
                background: `linear-gradient(90deg, ${accent}38, ${accent}1a 55%, ${accent}0c)`,
                boxShadow: `inset 3px 0 0 ${accent}`,
              }}
            />
          ) : null
        )}

        {nums.map((nm) => (
          <div
            key={`n${nm.n}`}
            style={{
              position: "absolute",
              left: CODE.padX,
              top: rowTop(nm.n - 1),
              width: gutterW,
              height: CODE.lineH,
              lineHeight: `${CODE.lineH}px`,
              textAlign: "right",
              fontFamily: MONO,
              fontSize: CODE.font,
              color: SUB,
              opacity: nm.a * 0.75,
            }}
          >
            {nm.n}
          </div>
        ))}

        {rows.map((r) => (
          <React.Fragment key={r.key}>
            {r.tint && r.tint.alpha > 0.002 ? (
              <div
                style={{
                  position: "absolute",
                  left: textX - 8,
                  width: innerW - textX + 8,
                  top: rowTop(r.y),
                  height: CODE.lineH,
                  background: r.tint.color,
                  opacity: r.tint.alpha,
                  transform: r.scaleY !== undefined ? `scaleY(${r.scaleY.toFixed(3)})` : undefined,
                }}
              />
            ) : null}
            {r.opacity > 0.002 ? (
              <div
                style={{
                  position: "absolute",
                  left: textX,
                  top: rowTop(r.y),
                  width: (r.len + 2) * charW,
                  height: CODE.lineH,
                  lineHeight: `${CODE.lineH}px`,
                  fontFamily: MONO,
                  fontSize: CODE.font,
                  whiteSpace: "pre",
                  color: CODE_COLORS.fg,
                  opacity: r.opacity,
                  transform: r.scaleY !== undefined ? `scaleY(${r.scaleY.toFixed(3)})` : undefined,
                  clipPath:
                    r.clipLeft !== undefined || r.clipRight !== undefined
                      ? `inset(0 ${Math.max(0, r.clipRight ?? 0).toFixed(1)}px 0 ${(r.clipLeft ?? 0).toFixed(1)}px)`
                      : undefined,
                }}
              >
                {r.tokens.map((tk, j) => (
                  <span key={j} style={{ color: tk.c, fontStyle: tk.i ? "italic" : undefined, fontWeight: tk.b ? 700 : undefined }}>
                    {tk.t}
                  </span>
                ))}
              </div>
            ) : null}
          </React.Fragment>
        ))}

        {notes.map((nt) => {
          const nw = codeNoteWidth(nt.t);
          return (
            <div
              key={`note-${nt.t}`}
              style={{
                position: "absolute",
                left: innerW - CODE.padX - nw,
                top: rowTop(nt.row) + (CODE.lineH - CODE.noteH) / 2,
                width: nw,
                height: CODE.noteH,
                boxSizing: "border-box",
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: `0 ${CODE.notePadX}px`,
                border: `${CODE.noteBorder}px solid ${accent}`,
                borderRadius: 999,
                background: `color-mix(in srgb, ${accent} 16%, ${CODE_COLORS.bg})`,
                color: accent,
                fontFamily: MONO,
                fontSize: CODE.noteFont,
                fontWeight: 700,
                whiteSpace: "nowrap",
                opacity: nt.a,
                transform: `translateX(${nt.dx.toFixed(2)}px)`,
                boxShadow: `0 0 14px ${accent}33`,
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: 3, background: accent, flexShrink: 0 }} />
              {nt.t}
            </div>
          );
        })}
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
  );
};
