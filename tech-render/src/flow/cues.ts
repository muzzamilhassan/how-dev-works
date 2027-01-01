// Flow explainer cues: "when the narrator says THIS word in sentence b, do THAT to item X".
// Pure functions (no React), shared by FlowExplainer.tsx and check-flow.mjs / tests.
//
// A cue is { b: beat index, at: "phrase from that sentence", do: action, id: item id, ... }.
// The phrase is matched against the narration words of beat b (TTS words, or the spec text when
// there is no audio yet), so a cue lands on the exact frame the word starts.

export type Word = { w: string; s: number; d: number };
export type Beat = { i: number; startMs: number; ms: number; words: Word[] };

export const norm = (w: string) => String(w ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

// the index of the first word of `phrase` inside `words` (normalized, in order), or -1
export function findPhrase(words: string[], phrase: string): number {
  const want = String(phrase ?? "").split(/\s+/).map(norm).filter(Boolean);
  if (!want.length) return -1;
  const have = words.map(norm);
  for (let i = 0; i + want.length <= have.length; i++) {
    let ok = true;
    for (let k = 0; k < want.length; k++) {
      const a = have[i + k], b = want[k];
      // "github.com" said as "github dot com", "140.82.112.3" as several words: accept a prefix
      if (!(a === b || (b.length >= 4 && a.startsWith(b)) || (a.length >= 4 && b.startsWith(a)))) { ok = false; break; }
    }
    if (ok) return i;
  }
  // a looser pass: the phrase's first word anywhere
  return have.findIndex((a) => a === want[0] || (want[0].length >= 4 && a.startsWith(want[0])));
}

// frame a cue fires on. `lead` frames earlier than the word: the eye should meet the element
// as the ear meets the word (2 frames ≈ 67 ms).
export function cueFrame(beats: Beat[], b: number, at: string | undefined, fps: number, lead = 2): number {
  const bt = beats[Math.max(0, Math.min(b, beats.length - 1))];
  if (!bt) return 0;
  const base = (bt.startMs / 1000) * fps;
  if (!at) return Math.round(base);
  const k = findPhrase(bt.words.map((w) => w.w), at);
  if (k < 0) return Math.round(base);
  return Math.max(0, Math.round(base + (bt.words[k].s / 1000) * fps) - lead);
}

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInOut = (t: number) => { const x = clamp01(t); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
// a soft overshoot for pops (cards, pills): 0 → 1.06 → 1
export const pop = (t: number) => { const x = clamp01(t); return x < 0.7 ? easeOut(x / 0.7) * 1.06 : 1.06 - 0.06 * easeInOut((x - 0.7) / 0.3); };

// subtitle phrases: split a sentence's words into short phrases (<= max words), breaking after
// punctuation when a phrase is already half full. Returns the start index of each phrase.
export function phraseStarts(words: string[], max = 6): number[] {
  const out = [0];
  let n = 0;
  for (let i = 0; i < words.length; i++) {
    n++;
    const brk = /[,.;:!?]$/.test(words[i]) && n >= Math.ceil(max / 2);
    if ((brk || n >= max) && i + 1 < words.length) { out.push(i + 1); n = 0; }
  }
  return out;
}
