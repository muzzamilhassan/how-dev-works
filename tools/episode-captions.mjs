// Caption track for a diagram episode (pure; no I/O): the exact narration text of each beat,
// timed by the TTS word boundaries the video was rendered from.
//   buildCues({ spec, beats }) → [{ startMs, endMs, lines:[..] }]
//   buildSrt({ spec, beats })  → SRT text (what youtube.captions.insert gets)
// beats = rendered timeline [{ startMs, ms, words:[{w,s,d}] }] (tools/episode-timeline.mjs);
// word s/d are ms from the beat start. Cue text comes from spec.beats[i].text (punctuation,
// casing and numbers as written), so the track reads like the script, not like TTS tokens.
//
// Cue rules (broadcast-style): at most 2 lines of 42 characters, at most 7 s on screen,
// break at sentence ends, then clause punctuation, never across beats.

export const MAX_LINE = 42;
export const MAX_LINES = 2;
export const MAX_CUE_MS = 7000;
export const MIN_CUE_MS = 800;

const norm = (s) => String(s).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Narration tokens of one beat with their spoken time span (ms from the beat start).
// A TTS word matches the token whose normalized text it continues ("N+1" may come back as
// "N", "1"); tokens TTS said differently ("42" → "forty-two") get no match and are timed by
// interpolation between their matched neighbours, weighted by length.
export function timeTokens(text, words, beatMs) {
  const toks = String(text || '').split(/\s+/).filter(Boolean).map((t) => ({ t, n: norm(t), s: null, e: null }));
  if (!toks.length) return [];
  let j = 0, pos = 0;
  for (const w of words || []) {
    const nw = norm(w.w);
    if (!nw) continue;
    let k = -1, start = 0;
    if (j < toks.length && toks[j].n.startsWith(nw, pos)) { k = j; start = pos; }
    else if (j < toks.length && pos > 0 && toks[j + 1] && toks[j + 1].n.startsWith(nw)) { k = j + 1; }
    else {
      for (let m = j + (pos > 0 ? 1 : 0); m < Math.min(toks.length, j + 5); m++) if (toks[m].n.startsWith(nw)) { k = m; break; }
    }
    if (k < 0) continue; // a word the script does not have — its time is covered by neighbours
    const tok = toks[k];
    if (tok.s === null) tok.s = w.s;
    tok.e = w.s + w.d;
    const end = start + nw.length;
    if (end >= tok.n.length) { j = k + 1; pos = 0; } else { j = k; pos = end; }
  }
  // interpolate unmatched tokens between matched neighbours (or the beat edges)
  const total = beatMs || Math.max(0, ...(words || []).map((w) => w.s + w.d));
  let i = 0;
  while (i < toks.length) {
    if (toks[i].s !== null) { i++; continue; }
    let k = i;
    while (k < toks.length && toks[k].s === null) k++;
    const from = i > 0 ? toks[i - 1].e : 0;
    const to = k < toks.length ? toks[k].s : Math.max(total, from);
    const weight = toks.slice(i, k).map((x) => Math.max(1, x.t.length));
    const sum = weight.reduce((a, b) => a + b, 0);
    let at = from;
    for (let m = i; m < k; m++) {
      const span = ((to - from) * weight[m - i]) / sum;
      toks[m].s = at; toks[m].e = at + span; at += span;
    }
    i = k;
  }
  // monotone: a token never starts before the previous one ended
  for (let m = 1; m < toks.length; m++) {
    if (toks[m].s < toks[m - 1].e) toks[m].s = toks[m - 1].e;
    if (toks[m].e < toks[m].s) toks[m].e = toks[m].s;
  }
  return toks.map(({ t, s, e }) => ({ t, s, e }));
}

// Best split of a cue into <= MAX_LINES lines of <= MAX_LINE chars: one line if it fits,
// else the 2-line split with the most even lengths, preferring a break after punctuation.
// Returns null when the words cannot fit.
export function wrapLines(words) {
  const one = words.join(' ');
  if (one.length <= MAX_LINE) return [one];
  if (MAX_LINES < 2) return null;
  let best = null, bestScore = Infinity;
  for (let k = 1; k < words.length; k++) {
    const a = words.slice(0, k).join(' '), b = words.slice(k).join(' ');
    if (a.length > MAX_LINE || b.length > MAX_LINE) continue;
    const score = Math.abs(a.length - b.length) - (/[,;:.!?—–]$/.test(words[k - 1]) ? 12 : 0);
    if (score < bestScore) { bestScore = score; best = [a, b]; }
  }
  return best;
}

const SENTENCE_END = /[.!?…]["')\]]*$/;
const CLAUSE_END = /[,;:—–]["')\]]*$/;

// Cues of one beat: greedy fill, closing early at a sentence end (once the cue has some
// text) and backing up to the last clause break when the next word would overflow.
function beatCues(toks, beatStart) {
  const cues = [];
  let cur = [];
  const close = (upto = cur.length) => {
    const part = cur.slice(0, upto);
    if (part.length) cues.push(part);
    cur = cur.slice(upto);
  };
  for (const tok of toks) {
    const cand = [...cur, tok];
    const fits = wrapLines(cand.map((x) => x.t)) && (cand[cand.length - 1].e - cand[0].s) <= MAX_CUE_MS;
    if (!fits && cur.length) {
      // back up to the last clause/sentence break if it leaves a reasonable first cue
      let cut = -1;
      for (let m = cur.length - 1; m >= 1; m--) if (SENTENCE_END.test(cur[m - 1].t) || CLAUSE_END.test(cur[m - 1].t)) { cut = m; break; }
      const chars = cut > 0 ? cur.slice(0, cut).map((x) => x.t).join(' ').length : 0;
      close(cut > 0 && chars >= 24 ? cut : cur.length);
    }
    cur.push(tok);
    const text = cur.map((x) => x.t).join(' ');
    if (SENTENCE_END.test(tok.t) && text.length >= 16) close();
  }
  close();
  return cues.map((c) => ({
    startMs: beatStart + c[0].s,
    endMs: beatStart + c[c.length - 1].e,
    lines: wrapLines(c.map((x) => x.t)) || [c.map((x) => x.t).join(' ')],
  }));
}

export function buildCues({ spec, beats }) {
  const cues = [];
  (beats || []).forEach((b, bi) => {
    const text = spec?.beats?.[bi]?.text ?? (b.words || []).map((w) => w.w).join(' ');
    const toks = timeTokens(text, b.words || [], b.ms);
    cues.push(...beatCues(toks, b.startMs));
  });
  // readable minimum on screen, never overlapping the next cue; a short pause after a cue
  // keeps it up (up to 400 ms into the silence) instead of flashing off
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1] ? cues[i + 1].startMs : Infinity;
    const c = cues[i];
    c.startMs = Math.round(c.startMs);
    c.endMs = Math.round(Math.min(next, Math.max(c.endMs + 400, c.startMs + MIN_CUE_MS), c.startMs + MAX_CUE_MS));
    if (c.endMs <= c.startMs) c.endMs = c.startMs + 1;
  }
  return cues;
}

export function srtTime(ms) {
  const t = Math.max(0, Math.round(ms));
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(t / 3600000))}:${pad(Math.floor(t / 60000) % 60)}:${pad(Math.floor(t / 1000) % 60)},${pad(t % 1000, 3)}`;
}

export function toSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.startMs)} --> ${srtTime(c.endMs)}\n${c.lines.join('\n')}\n`).join('\n');
}

export function buildSrt(input) { return toSrt(buildCues(input)); }
