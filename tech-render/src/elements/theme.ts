// Design tokens for the data panels — the same values as DiagramExplainer.tsx's tokens (kept
// local so this folder never edits the main renderer file; keep the two in step).
import { interpolate, spring } from "remotion";

export const BG = "#ffffff";
export const PANEL = "#ffffff";
export const PANEL_DEEP = "#f1f5f9"; // cells, keys, bar tracks: a step off the white panel
export const HEAD_BG = "#f8fafc";
export const BORDER = "#cfd8e3";
export const LINE = "#94a3b8"; // tree links, grid rules
export const TEXT = "#0f172a";
export const SUB = "#475569";
export const FAINT = "#94a3b8";
export const DARK_TEXT = "#ffffff"; // text on an accent fill

// one accent colour: every colour name a spec uses maps to it (see DiagramExplainer.tsx)
export const ACCENT = "#2563eb";
export const PALETTE: Record<string, string> = {
  cyan: ACCENT,
  amber: ACCENT,
  green: ACCENT,
  violet: ACCENT,
  red: ACCENT,
  orange: ACCENT,
  pink: ACCENT,
};
export const TONE: Record<string, string> = { ok: ACCENT, err: ACCENT, warn: ACCENT, info: ACCENT };
export const colorOf = (c: string | undefined, fallback: string): string => (c && PALETTE[c]) || fallback;
export const toneOf = (t: string | undefined, fallback: string): string => (t && TONE[t]) || fallback;

export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
export const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ramp = (frame: number, from: number, len: number): number =>
  interpolate(frame, [from, from + Math.max(1, len)], [0, 1], CLAMP);
export const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3);
export const pop = (frame: number, at: number, fps: number, damping = 14): number =>
  frame < at ? 0 : spring({ frame: frame - at, fps, config: { damping, stiffness: 160, mass: 0.7 } });
// alpha 0..1 → two hex digits, for "#rrggbb" + hexA(a)
export const hexA = (a: number): string =>
  Math.round(clamp01(a) * 255)
    .toString(16)
    .padStart(2, "0");
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

// how far the focus veil darkens an out-of-focus element (same as DiagramExplainer VEIL)
export const VEIL = 0.58;
