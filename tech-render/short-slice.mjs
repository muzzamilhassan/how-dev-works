// Shorts slice planner — which 35–60 s of a diagram episode becomes its vertical Short.
// Pure functions of (spec, episode beat timeline): no I/O, no ffmpeg, no clock — tested in
// test/short-slice.test.mjs, driven by make-short.mjs.
//
//   planShortSlice(spec, beats, opts) → { chapter, hook, beats, segments, totalMs, ... }
//
// The slice is made of whole beats only. auto = the most visual mechanism chapter (most
// panels / edges / statuses / counters / compares introduced; never the opening hook chapter
// or the recap), a window of it that ends on a beat that resolves the idea (the chapter's
// last beat wins when the budget allows), optionally prefixed by the episode's hook beat as
// the first line. Every slice beat keeps its exact episode audio window, so the Short is cut
// from the episode's own master: segments[] say which episode milliseconds play when, and
// beats[] are the slice beats re-timed from 0 (same shape as props.json beats, plus `src`,
// the episode beat index they came from).

export const SHORT = {
  minMs: 35000, // Shorts sweet spot: 35–60 s (YouTube allows 3 min; >1 min + Content ID claim = blocked)
  maxMs: 60000,
  targetMs: 50000, // windows near this length score best
  tailMs: 700, // audio kept after the last word (music rings out), never into the next beat
  joinMs: 300, // after the hook line, before the cut to the chapter
  exitGuardMs: 380, // elements leaving at the next beat fade over the ~333 ms before it — stop before
  holdMs: 600, // frozen last frame at the end (audio fades out over it) — a clean, loopable stop
};

const RECAP = /\b(recap|summary|summar|takeaways?|wrap|outro|conclusion|checklist)\b/i;
// a window should not open on a line that leans on the one before it
const LEANS_BACK = /^(and|but|so|then|also|it|its|it's|this|that|these|those|they|their|she|he|her|his|there|here|both|each|which)\b/i;

const beatEnd = (b) => b.startMs + b.ms;

// chapters as beat ranges [a, e] (inclusive), clipped before the takeaways beat
export function chapterRanges(spec, nBeats) {
  const cs = [...(spec.chapters ?? [])].sort((x, y) => x.beat - y.beat);
  const takeAt = (spec.takeaways ?? []).length ? spec.takeawaysBeat ?? nBeats - 1 : nBeats;
  const out = [];
  cs.forEach((c, k) => {
    const a = c.beat;
    const e = Math.min((cs[k + 1]?.beat ?? nBeats) - 1, takeAt - 1, nBeats - 1);
    out.push({ k, label: c.label, a, e });
  });
  if (!out.length && nBeats) out.push({ k: 0, label: spec.title || 'EPISODE', a: 0, e: Math.min(nBeats, takeAt) - 1 });
  return out;
}

// diagram elements introduced (or landing) on beats a..e
export function visualCount(spec, a, e) {
  const inR = (b) => typeof b === 'number' && b >= a && b <= e;
  let n = 0;
  for (const k of ['panels', 'edges', 'statuses', 'counters', 'compares']) n += (spec[k] ?? []).filter((el) => inR(el.beat)).length;
  n += (spec.edges ?? []).filter((el) => el.flow && inR(el.flow.beat ?? el.beat) && !inR(el.beat)).length;
  n += (spec.compares ?? []).reduce((m, c) => m + (c.rowBeats ?? []).filter(inR).length, 0);
  return n;
}
// beats a..e on which at least one element pops or lands ("steps")
export function stepCount(spec, a, e) {
  const bs = new Set();
  for (const k of ['panels', 'edges', 'statuses', 'counters', 'compares'])
    for (const el of spec[k] ?? []) if (el.beat >= a && el.beat <= e) bs.add(el.beat);
  return bs.size;
}

// the recap: labelled so, or the last chapter of an episode that ends on takeaways
export const isRecap = (spec, ch) =>
  RECAP.test(ch.label || '') || ch.e < ch.a ||
  ((spec.takeaways ?? []).length > 0 && ch.k === (spec.chapters ?? []).length - 1);

// the chapter auto picks: not the first (hook / problem set-up), not the recap; most elements,
// then most steps, then the earlier one. Falls back to every chapter if the filter empties it.
export function pickChapter(spec, nBeats) {
  const all = chapterRanges(spec, nBeats);
  let cands = all.filter((c) => c.k > 0 && !isRecap(spec, c));
  if (!cands.length) cands = all.filter((c) => c.e >= c.a);
  const score = (c) => [visualCount(spec, c.a, c.e), stepCount(spec, c.a, c.e)];
  return cands.reduce((best, c) => {
    if (!best) return c;
    const [v, s] = score(c);
    const [bv, bs] = score(best);
    return v > bv || (v === bv && s > bs) ? c : best;
  }, null);
}

// chapter by --chapter: a number = the chapter's number as the video's pill shows it (1-based),
// anything else = a case-insensitive label match
export function findChapter(spec, nBeats, sel) {
  const all = chapterRanges(spec, nBeats);
  const s = String(sel).trim();
  if (/^\d+$/.test(s)) return all[Number(s) - 1] ?? null;
  return all.find((c) => c.label.toLowerCase() === s.toLowerCase()) ||
    all.find((c) => c.label.toLowerCase().includes(s.toLowerCase())) || null;
}

const text = (spec, b) => String(spec.beats?.[b]?.text ?? '').trim();
const unresolved = (t) => /[?:,;]["'\u201D\u2019)\]]*$/.test(t) || /\b(but|and|so)$/i.test(t);
// does an element leave (or a scene change) at beat b? then the visual exit starts before it
const exitsAt = (spec, b) =>
  (spec.scenes && (spec.chapters ?? []).some((c) => c.beat === b && b > 0)) ||
  ['panels', 'edges', 'statuses', 'counters', 'compares'].some((k) => (spec[k] ?? []).some((el) => el.until === b));

// audio/visual window of the run of beats a..e in episode ms: from the first word's beat start,
// to `post` after the last word, clipped so it never reaches the next beat's speech (nor the
// fade-out of elements that leave at the next beat)
export function runWindow(spec, beats, a, e, post) {
  const next = beats[e + 1];
  const end = beatEnd(beats[e]);
  let limit = Infinity;
  if (next) limit = next.startMs - (exitsAt(spec, e + 1) ? SHORT.exitGuardMs : 20) - end;
  return { srcStart: beats[a].startMs, srcEnd: end + Math.max(0, Math.min(post, limit)) };
}

// lay runs out back to back from 0: segments (short ms ↔ episode ms) and re-timed beats
export function layoutRuns(spec, beats, runs, opts = SHORT) {
  const segments = [];
  const out = [];
  let t = 0;
  runs.forEach(([a, e], r) => {
    const last = r === runs.length - 1;
    const { srcStart, srcEnd } = runWindow(spec, beats, a, e, last ? opts.tailMs : opts.joinMs);
    segments.push({ startMs: t, endMs: t + (srcEnd - srcStart), srcMs: srcStart });
    for (let b = a; b <= e; b++) {
      const src = beats[b];
      out.push({ i: out.length, src: b, startMs: t + (src.startMs - srcStart), ms: src.ms, words: src.words ?? [] });
    }
    t += srcEnd - srcStart;
  });
  return { segments, beats: out, audioMs: t, totalMs: t + opts.holdMs };
}

// score of a candidate window a..e of chapter ch (higher = better)
function windowScore(spec, ch, a, e, totalMs, opts) {
  let s = 0;
  if (e === ch.e) s += 4.5; // the chapter's own resolution (wins a tie with the set-up line)
  if (['statuses', 'counters', 'compares'].some((k) => (spec[k] ?? []).some((el) => el.beat === e))) s += 1;
  if (a === ch.a) s += 4; // the chapter's own set-up line: a Short must stand alone
  if (LEANS_BACK.test(text(spec, a))) s -= 2;
  s += 0.25 * visualCount(spec, a, e);
  s -= Math.abs(totalMs - opts.targetMs) / 10000;
  return s;
}

// the whole plan. opts: { chapter?: number|string (see findChapter), hook?: boolean (default
// true: prefix the hook beat when it fits), ...SHORT overrides }
export function planShortSlice(spec, beats, o = {}) {
  const opts = { ...SHORT, ...o };
  const n = beats.length;
  if (!n) throw new Error('planShortSlice: no beats');
  const ch = o.chapter !== undefined && o.chapter !== null && o.chapter !== true
    ? findChapter(spec, n, o.chapter)
    : pickChapter(spec, n);
  if (!ch) throw new Error(`planShortSlice: no chapter ${o.chapter ?? '(auto)'}`);
  const hookBeat = spec.hook?.beat ?? 0;
  const hookOk = o.hook !== false && hookBeat < ch.a && hookBeat < n;

  const evalRuns = (withHook) => {
    let best = null;
    for (let a = ch.a; a <= ch.e; a++) {
      for (let e = a; e <= ch.e; e++) {
        if (unresolved(text(spec, e)) && e !== ch.e) continue;
        const runs = withHook ? [[hookBeat, hookBeat], [a, e]] : [[a, e]];
        const lay = layoutRuns(spec, beats, runs, opts);
        if (lay.totalMs > opts.maxMs) break; // longer e only grows it
        if (lay.totalMs < opts.minMs) continue;
        const score = windowScore(spec, ch, a, e, lay.totalMs, opts) + (withHook ? 1 : 0);
        if (!best || score > best.score) best = { a, e, score, lay, runs };
      }
    }
    return best;
  };
  let pick = (hookOk && evalRuns(true)) || evalRuns(false);
  let underMin = false;
  if (!pick) {
    // chapter too short for the minimum even whole: take it whole (+ hook if that still fits)
    const withHook = hookOk && layoutRuns(spec, beats, [[hookBeat, hookBeat], [ch.a, ch.e]], opts).totalMs <= opts.maxMs;
    const runs = withHook ? [[hookBeat, hookBeat], [ch.a, ch.e]] : [[ch.a, ch.e]];
    const lay = layoutRuns(spec, beats, runs, opts);
    if (lay.totalMs > opts.maxMs) {
      // no window of this chapter fits (one beat alone over budget?) — shortest single beat
      let e = ch.a;
      for (let b = ch.a; b <= ch.e; b++) if (beats[b].ms < beats[e].ms) e = b;
      pick = { a: e, e, runs: [[e, e]], lay: layoutRuns(spec, beats, [[e, e]], opts) };
    } else pick = { a: ch.a, e: ch.e, runs, lay };
    underMin = pick.lay.totalMs < opts.minMs;
  }
  const hook = pick.runs.length > 1;
  return {
    chapter: { k: ch.k, number: ch.k + 1, label: ch.label, a: ch.a, e: ch.e },
    from: pick.a,
    to: pick.e,
    hook: hook ? hookBeat : null,
    srcBeats: pick.lay.beats.map((b) => b.src),
    beats: pick.lay.beats,
    segments: pick.lay.segments,
    audioMs: pick.lay.audioMs,
    totalMs: pick.lay.totalMs,
    holdMs: opts.holdMs,
    underMin,
  };
}

// ---------- audio: the episode master cut to the slice's segments
// One filtergraph: each segment atrim'd from the master (with short fades at the joins),
// concatenated, padded with silence over the hold, and faded out at the very end. The result
// is then loudness-mastered (audio.mjs masterLoudness) back to -14 LUFS.
export const AUDIO_FADES = { joinMs: 25, endMs: 500 };
export function sliceAudioGraph(slice, f = AUDIO_FADES) {
  const sec = (ms) => (ms / 1000).toFixed(3);
  const parts = slice.segments.map((s, k) => {
    const len = s.endMs - s.startMs;
    const fin = k === 0 ? 10 : f.joinMs; // the very first sample: just a click guard
    return `[0:a]atrim=start=${sec(s.srcMs)}:end=${sec(s.srcMs + len)},asetpts=PTS-STARTPTS,` +
      `afade=t=in:st=0:d=${sec(fin)},afade=t=out:st=${sec(Math.max(0, len - f.joinMs))}:d=${sec(f.joinMs)}[s${k}]`;
  });
  const cat = slice.segments.map((_, k) => `[s${k}]`).join('') + `concat=n=${slice.segments.length}:v=0:a=1[cat]`;
  const fadeSt = Math.max(0, slice.totalMs - slice.holdMs - f.endMs);
  const tail = `[cat]apad=whole_dur=${sec(slice.totalMs)},afade=t=out:st=${sec(fadeSt)}:d=${sec(f.endMs + slice.holdMs)},` +
    `atrim=end=${sec(slice.totalMs)}[out]`;
  return [...parts, cat, tail].join(';');
}

// ---------- which diagram upload gets the next Short (publish-short.mjs SHORT_SOURCE=diagram)
// The most recent diagram long upload (style "diagram" with a spec) that has no Short yet.
// Already-public longs first (a Short points viewers at a video they can open), then the
// newest scheduled one. null = nothing left.
export function pickDiagramSource(longUploads, shortUploads, now = Date.now()) {
  const done = new Set();
  for (const s of shortUploads ?? []) {
    if (s.spec) done.add('spec:' + s.spec);
    if (s.longVideoId) done.add('vid:' + s.longVideoId);
  }
  const cands = (longUploads ?? [])
    .filter((u) => u.style === 'diagram' && u.spec && !done.has('spec:' + u.spec) && !(u.videoId && done.has('vid:' + u.videoId)))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  // public episodes only: a Short whose description says "the full episode is on the channel"
  // must not go live before that episode does (the run logs a GAP and waits instead)
  const live = (u) => !u.publishAt || new Date(u.publishAt).getTime() <= now;
  return cands.find(live) || null;
}

// title / description stub for the upload (publish-short may override the title with research)
export function shortMeta(spec, slice) {
  const base = String(spec.title || 'How it works').trim();
  const ch = slice.chapter.label ? slice.chapter.label.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()) : '';
  const title = (ch && !base.toLowerCase().includes(ch.toLowerCase()) ? `${base}: ${ch}` : base).slice(0, 95);
  const description = `${base} — ${ch || 'the core idea'} in under a minute, drawn step by step.\n\n` +
    'The full episode is on the channel: every step of the machine, opened up.\n\n' +
    '#shorts #programming #softwareengineering #explained\n';
  return { title, description };
}
