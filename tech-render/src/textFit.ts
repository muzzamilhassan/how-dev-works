// Text measurement + fit rules for cards, statuses, chips and captions.
// Pure functions (no DOM, no fonts needed): widths come from an advance table measured
// from the bundled Inter Bold (public/fonts/inter-bold.woff2, Inter 4.1) in headless Chrome,
// and JetBrains Mono's fixed 0.6 em advance. Kerning is ignored (it only makes text shorter).
//
// GEOMETRY CONTRACT (cards) — check-spec.mjs / write-spec.mjs should mirror CARD:
//   room = w − 2·padX − 2·border = w − 51
//   title row: 1.05 × ((badge ? 10.8·badgeChars + 30 : 0) + Σ InterBold advance·30 + 0.3·chars)
//              (caps ≈ 23 px/char → w ≥ 52 + 23·titleChars, + 11.3·badgeChars + 32 with a badge)
//   sub row:   1.05 × ((icon ? 36 : 0) + 13.2·subChars)    (22px mono → w ≥ 89 + 13.9·chars with an
//              icon, w ≥ 51 + 13.9·chars without)
//   height:    h ≥ 3 + 20 + 34.5 + 6 + 27.5·subLines  (= 91 for a one-line sub)
// A card narrower than that still renders: the row shrinks to fit (down to minScale), then
// the sub wraps; a card too short shrinks both rows to fit its height.

export const MONO_ADV_EM = 0.6;

export const CARD = {
  border: 1.5,
  padX: 24,
  padY: 10,
  titleFont: 30,
  titleTrack: 0.3,
  titleLineH: 1.15,
  subFont: 22,
  subLineH: 1.25,
  gap: 6,
  icon: 26,
  iconGap: 10,
  badgeFont: 18,
  badgePadX: 7,
  badgeBorder: 1,
  badgeGap: 12,
  minScale: 0.55,
  // estimates × this: glyph advances snap to whole device pixels at small sizes, so real
  // text runs a few % wider than the 1000px measurement
  safety: 1.05,
};

export const STATUS = { font: 22, padX: 15, padY: 6, track: 0.8, lineH: 1.2, gapX: 10, rise: 20 };
export const CHIP = { font: 20, padX: 12, border: 1.5, h: 40 };
export const CAPTION = { font: 38, padX: 12, padY: 4, lineH: 1.2, gap: 8, rowGap: 6, sidePad: 120, bottom: 40, lines: 2 };

// Inter Bold advance widths in em (measured at 1000px; see header)
const INTER_BOLD: Record<string, number> = {
  "0": 0.674, "1": 0.431, "2": 0.63, "3": 0.646, "4": 0.676, "5": 0.622, "6": 0.649, "7": 0.582, "8": 0.651, "9": 0.649,
  " ": 0.237, "!": 0.338, '"': 0.552, "#": 0.649, $: 0.655, "%": 1.016, "&": 0.672, "'": 0.339, "(": 0.377, ")": 0.377,
  "*": 0.559, "+": 0.679, ",": 0.334, "-": 0.468, ".": 0.334, "/": 0.388, ":": 0.334, ";": 0.343, "<": 0.679, "=": 0.679,
  ">": 0.679, "?": 0.56, "@": 1.016, A: 0.747, B: 0.662, C: 0.74, D: 0.722, E: 0.607, F: 0.587, G: 0.75, H: 0.747,
  I: 0.281, J: 0.584, K: 0.719, L: 0.565, M: 0.932, N: 0.762, O: 0.771, P: 0.648, Q: 0.777, R: 0.657, S: 0.655,
  T: 0.667, U: 0.732, V: 0.747, W: 1.038, X: 0.738, Y: 0.731, Z: 0.664, "[": 0.377, "\\": 0.388, "]": 0.377,
  "^": 0.487, _: 0.476, "`": 0.365, a: 0.581, b: 0.63, c: 0.588, d: 0.63, e: 0.596, f: 0.398, g: 0.632, h: 0.623,
  i: 0.271, j: 0.271, k: 0.58, l: 0.271, m: 0.913, n: 0.623, o: 0.613, p: 0.63, q: 0.63, r: 0.407, s: 0.56,
  t: 0.366, u: 0.623, v: 0.6, w: 0.85, x: 0.58, y: 0.602, z: 0.573, "{": 0.469, "|": 0.372, "}": 0.469, "~": 0.679,
  "·": 0.334, "→": 0.954, "←": 0.954, "×": 0.679, "≤": 0.679, "≥": 0.679, "—": 1, "–": 0.5, "‘": 0.311, "’": 0.311,
  "“": 0.54, "”": 0.532, "•": 0.474, "…": 1.002,
};
const UNKNOWN_ADV = 0.75; // a glyph not in the table: assume a wide capital

export const sansBoldWidth = (text: string, font: number, track = 0): number => {
  const cs = Array.from(text);
  return cs.reduce((n, ch) => n + (INTER_BOLD[ch] ?? UNKNOWN_ADV), 0) * font + track * cs.length;
};
export const monoWidth = (text: string, font: number, track = 0): number => {
  const n = Array.from(text).length;
  return n * (font * MONO_ADV_EM + track);
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export type CardFit = {
  titleFont: number;
  badgeFont: number;
  subFont: number;
  icon: number; // icon box size, px
  iconGap: number;
  subWrap: boolean; // sub may wrap (it does not fit on one line even at minScale)
};

// font sizes that make a card's title row and sub row fit its w × h
export const fitCard = (p: {
  title: string;
  sub?: string;
  badge?: string;
  icon?: boolean;
  w: number;
  h: number;
}): CardFit => {
  const C = CARD;
  const room = Math.max(1, p.w - 2 * C.padX - 2 * C.border);
  const badgeW = p.badge ? monoWidth(p.badge, C.badgeFont) + 2 * C.badgePadX + 2 * C.badgeBorder + C.badgeGap : 0;
  const titleNeed = (badgeW + sansBoldWidth(p.title, C.titleFont, C.titleTrack)) * C.safety;
  let ts = clamp(room / titleNeed, C.minScale, 1);

  const subLines = (p.sub ?? "").split("\n");
  const longest = subLines.reduce((m, l) => Math.max(m, monoWidth(l, C.subFont)), 0);
  const subNeed = p.sub ? ((p.icon ? C.icon + C.iconGap : 0) + longest) * C.safety : 0;
  const fitS = subNeed > 0 ? room / subNeed : 1;
  let ss = clamp(fitS, C.minScale, 1);
  const subWrap = fitS < C.minScale;
  // rendered lines of the sub: its own \n lines, each wrapping when it does not fit
  const lines = p.sub
    ? subLines.reduce(
        (n, l) =>
          n + Math.max(1, Math.ceil((((p.icon ? C.icon + C.iconGap : 0) + monoWidth(l, C.subFont)) * C.safety * ss) / room)),
        0
      )
    : 0;

  const avail = p.h - 2 * C.border - 2 * C.padY;
  const contentH =
    C.titleFont * C.titleLineH * ts + (p.sub ? C.gap + lines * C.subFont * C.subLineH * ss : 0);
  if (contentH > avail && contentH > 0) {
    const k = Math.max(0, avail) / contentH;
    ts = Math.max(0.4, ts * k);
    ss = Math.max(0.4, ss * k);
  }
  const r = (v: number) => Math.floor(v * 10) / 10; // floor: never round up past the room
  return {
    titleFont: r(C.titleFont * ts),
    badgeFont: r(C.badgeFont * ts),
    subFont: r(C.subFont * ss),
    icon: r(C.icon * ss),
    iconGap: r(C.iconGap * ss),
    subWrap,
  };
};

// status pill size (sits over a panel's top-right corner)
export const statusSize = (t: string): { w: number; h: number } => ({
  w: Math.ceil(monoWidth(t, STATUS.font, STATUS.track) * CARD.safety + 2 * STATUS.padX),
  h: Math.ceil(STATUS.font * STATUS.lineH + 2 * STATUS.padY),
});

// edge label chip width: MONO advance × code points
export const chipWidth = (label: string): number =>
  Math.ceil(monoWidth(label, CHIP.font) + 2 * CHIP.padX + 2 * CHIP.border + 2);

// karaoke caption pages: split a beat's words into pages that each fit CAPTION.lines lines
// (greedy line packing with the same widths the flex row uses); returns the first word
// index of every page
export const captionPages = (words: string[], width = 1920 - 2 * CAPTION.sidePad): number[] => {
  const C = CAPTION;
  const wordW = (w: string) => monoWidth(w, C.font) + 2 * C.padX;
  const linesOf = (from: number, to: number): number => {
    let lines = 1;
    let x = 0;
    for (let i = from; i < to; i++) {
      const ww = wordW(words[i]);
      if (x > 0 && x + C.gap + ww > width) {
        lines++;
        x = ww;
      } else x += (x > 0 ? C.gap : 0) + ww;
    }
    return lines;
  };
  const n = words.length;
  if (n === 0 || linesOf(0, n) <= C.lines) return [0];
  // fewest pages that fit, words spread evenly by width so pages are balanced
  const total = words.reduce((s, w) => s + wordW(w) + C.gap, 0);
  for (let pages = 2; pages <= n; pages++) {
    const starts = [0];
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const target = (total * starts.length) / pages;
      if (i > starts[starts.length - 1] && acc + (wordW(words[i]) + C.gap) / 2 > target && starts.length < pages)
        starts.push(i);
      acc += wordW(words[i]) + C.gap;
    }
    const ok = starts.every((s, k) => linesOf(s, k + 1 < starts.length ? starts[k + 1] : n) <= C.lines);
    if (ok) return starts;
  }
  return words.map((_, i) => i);
};

// House rule (Jan 2027): no on-screen subtitles in long videos or Shorts — the picture carries
// the words. The caption code stays (layouts still size around it); flip this to bring it back.
export const CAPTIONS_ON = false;
