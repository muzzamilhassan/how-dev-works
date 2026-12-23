// tech-render audio — music bed + SFX layer for make.mjs (the narration premix is untouched).
//
//   audioSettings(spec)                  → { music, sfx }  (spec.audio, default: on for longform)
//   sfxEvents(spec, beats, fps)          → [{ ms, kind }]  when things appear on screen
//   mixGraph({ ... })                    → ffmpeg filtergraph: voice + ducked bed + SFX → [out]
//   ffmpegGraph(pre, graphFile, post)    → run ffmpeg with a filtergraph FILE (old + ffmpeg 8 flags)
//
// Assets come from make-sfx.mjs (sfx/*.flac, synthesized, committed).
// Levels follow docs/research/2026-09-28-storytelling-retention-research.md (bed ducked under
// the voice, SFX at 10-20% of voice level), kept on the quiet side because the reference
// channel is voice-only (docs/research/2026-12-22-cloudxberry-deep-audit.md §6).
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

export const SFX_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sfx');
export const SFX_KINDS = ['pop', 'whoosh', 'tick', 'chime'];

// ---------- switch
// spec.audio = { music?: boolean, sfx?: boolean }; a missing key defaults to spec.longform === true
// (published longform episodes get the bed + SFX; demos/shorts stay voice-only unless asked).
export function audioSettings(spec) {
  const a = spec.audio ?? {};
  if (typeof a !== 'object' || Array.isArray(a)) throw new Error('spec.audio must be an object { music?, sfx? }');
  for (const k of Object.keys(a)) {
    if (!['music', 'sfx'].includes(k)) throw new Error(`spec.audio.${k}: unknown key (music | sfx)`);
    if (typeof a[k] !== 'boolean') throw new Error(`spec.audio.${k}: must be true/false`);
  }
  const def = spec.longform === true;
  return { music: a.music ?? def, sfx: a.sfx ?? def };
}

// ---------- mix levels (dB applied to the -1 dBFS-peak assets) — tuned by measurement on a
// real edge-tts render (README "Music bed + SFX" has the numbers)
export const LEVELS = {
  bed: -20, // pad gain before ducking (≈ -32 dB RMS unducked, ≈ 18 dB under the voice while it speaks)
  duck: { threshold: 0.02, ratio: 5, attack: 25, release: 450 }, // extra dip while the voice speaks
  fadeInS: 2.0,
  fadeOutS: 3.0,
  pop: -20, // cue gains: peaks land ~ -17..-21 dBFS = 10-15 % of the voice peak
  whoosh: -21,
  tick: -24,
  chime: -22,
  limit: 0.944, // -0.5 dBFS ceiling (alimiter, auto-level off) — only touches stray peaks
};

// ---------- event timeline — MIRRORS src/DiagramExplainer.tsx; keep in step with it
const EXIT_FRAMES = 10; // scene exit length before the next chapter (DiagramExplainer EXIT_FRAMES)
const STAGGER_FRAMES = 4; // same-kind, same-beat pops without atWord (DiagramExplainer STAGGER_FRAMES)
const STATUS_AFTER_PANEL = 8; // status lands ≥ 8 frames after its panel …
const STATUS_SETTLE = 6; // … + 6
const TYPE_START = 8; // window typing starts 8 frames after the pop (typedChars t0)
const TYPE_END_EARLY = 4; // … and ends 4 frames before its last beat ends (t1)
const OUTRO_FROM_END = 55; // outro lockup: durationInFrames - 55
const MIN_GAP_MS = 120; // no two SFX closer than this
// …and no two of the SAME kind closer than this: a beat that staggers six panels in
// (STAGGER_FRAMES apart = 133 ms) gets one pop, not a drum roll
const SAME_KIND_GAP_MS = { whoosh: 6000, chime: 400, pop: 300, tick: 150 };
const AVG_SPACING_MS = 1500; // at most one SFX per 1.5 s on average
const PRIORITY = { whoosh: 4, chime: 3, pop: 2, tick: 1 };
// whoosh peaks ~0.40 s into its sample: start it that early so the swell lands on the cut
const WHOOSH_LEAD_MS = 400;

// same rule as endBeat() in DiagramExplainer.tsx
const endBeat = (spec, el) => {
  if (typeof el.until === 'number') return el.until;
  if (!spec.scenes || el.keep) return undefined;
  return (spec.chapters ?? []).map((c) => c.beat).find((cb) => cb > el.beat);
};

// composition length in frames — same as remotion/Root.tsx calculateMetadata
export const durationFrames = (spec, totalMs, fps) =>
  Math.max(Math.ceil(((totalMs + (spec.tailMs ?? 900)) / 1000) * fps), 10);

export function sfxEvents(spec, beats, fps, totalMs) {
  const startF = (b) => Math.round(((beats[b]?.startMs ?? 0) / 1000) * fps);
  const wordF = (b, idx) => {
    const ws = beats[b]?.words ?? [];
    if (!ws.length) return startF(b);
    const w = ws[Math.max(0, Math.min(Math.floor(idx), ws.length - 1))];
    return startF(b) + Math.round((w.s / 1000) * fps);
  };
  const panels = spec.panels ?? [];
  const edges = spec.edges ?? [];
  const statuses = spec.statuses ?? [];
  const staggerRank = new Map();
  const counters = spec.counters ?? [];
  const compares = spec.compares ?? [];
  for (const list of [panels, edges, statuses, compares, counters]) {
    const seen = new Map();
    for (const el of list) {
      if (typeof el.atWord === 'number') continue;
      const n = seen.get(el.beat) ?? 0;
      staggerRank.set(el, n);
      seen.set(el.beat, n + 1);
    }
  }
  const appearF = (el) =>
    typeof el.atWord === 'number' ? wordF(el.beat, el.atWord) : startF(el.beat) + STAGGER_FRAMES * (staggerRank.get(el) ?? 0);
  // visible at frame f? (alive until EXIT_FRAMES before its end beat starts)
  const aliveAt = (el, f) => {
    const end = endBeat(spec, el);
    return end === undefined || end >= beats.length || f < startF(end) - EXIT_FRAMES;
  };
  const durF = durationFrames(spec, totalMs, fps);
  const ev = [];
  const at = (frame, kind, leadMs = 0) => ev.push({ ms: Math.round((frame / fps) * 1000) - leadMs, kind });

  // chapter changes: whoosh across the scene exit + entry
  for (const c of spec.chapters ?? []) {
    if (c.beat > 0) at(startF(c.beat), 'whoosh', WHOOSH_LEAD_MS);
  }
  // no chapter pill → a headline swap that also changes the accent (= chapter colour)
  // carries the "new section" cue
  if (!(spec.chapters ?? []).length) {
    const acc = (b) => spec.accentPerBeat?.[b] ?? 'cyan';
    const hs = spec.headlines ?? [];
    hs.forEach((h, i) => {
      if (i > 0 && acc(h.beat) !== acc(hs[i - 1].beat)) at(startF(h.beat), 'whoosh', WHOOSH_LEAD_MS);
    });
  }
  // the hook typewriter: one tick as typing starts (frame s0 + 8)
  if (spec.hook) at(startF(spec.hook.beat) + 8, 'tick');
  // badge strip: one pop for the strip (first badge lands at startF + 3)
  const badgeBeats = new Set((spec.badges ?? []).map((b) => b.beat));
  for (const b of badgeBeats) at(startF(b) + 3, 'pop');
  // panels: pop; window panels add one tick per line as the typing reaches it
  for (const p of panels) {
    const pf = appearF(p);
    if (!aliveAt(p, pf)) continue;
    at(pf, 'pop');
    const lines = p.lines ?? [];
    if (!p.kind || p.kind === 'card' || !lines.length) continue;
    const total = lines.reduce((n, l) => n + l.length, 0);
    const lb = Math.min(beats.length - 1, p.beat + Math.max(1, Math.floor(p.typeBeats ?? 1)) - 1);
    const endMs = (beats[lb]?.startMs ?? 0) + (beats[lb]?.ms ?? 0);
    const t0 = pf + TYPE_START;
    const t1 = Math.max(Math.round((endMs / 1000) * fps) - TYPE_END_EARLY, t0 + 1);
    let cum = 0;
    for (const l of lines) {
      if (l.length) {
        const f = Math.round(t0 + ((t1 - t0) * cum) / Math.max(total, 1));
        if (aliveAt(p, f)) at(f, 'tick');
      }
      cum += l.length;
    }
  }
  // status badges: chime when the badge lands
  for (const st of statuses) {
    const p = panels.find((x) => x.id === st.panel);
    if (!p) continue;
    const f = Math.max(appearF(st), appearF(p) + STATUS_AFTER_PANEL) + STATUS_SETTLE;
    if (aliveAt(p, f)) at(f, 'chime');
  }
  // counters and comparisons pop in like cards (each staggers among its own kind)
  for (const el of [...counters, ...compares]) {
    const f = appearF(el);
    if (aliveAt(el, f)) at(f, 'pop');
  }
  // takeaways build: a pop per row
  if ((spec.takeaways ?? []).length) {
    const sb = spec.takeawaysBeat ?? beats.length - 1;
    spec.takeaways.forEach((_, i) => at(startF(sb) + 10 + i * 9, 'pop'));
  }
  // outro lockup
  if (spec.outro) at(durF - OUTRO_FROM_END, 'chime');

  return thin(ev.filter((e) => e.ms >= 0 && e.ms < (durF / fps) * 1000 - 200), (durF / fps) * 1000);
}

// density cap: keep higher-priority cues; nothing within MIN_GAP_MS of a kept cue (or
// SAME_KIND_GAP_MS of a kept cue of the same kind, earliest wins); then drop
// the lowest-priority, most-crowded cues until the average spacing is ≥ AVG_SPACING_MS
function thin(events, durMs) {
  const byPrio = [...events].sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind] || a.ms - b.ms);
  let kept = [];
  for (const e of byPrio) {
    const clear = (k) => Math.abs(k.ms - e.ms) >= (k.kind === e.kind ? SAME_KIND_GAP_MS[k.kind] : MIN_GAP_MS);
    if (kept.every(clear)) kept.push(e);
  }
  kept.sort((a, b) => a.ms - b.ms);
  const budget = Math.max(1, Math.floor(durMs / AVG_SPACING_MS));
  while (kept.length > budget) {
    const low = Math.min(...kept.map((e) => PRIORITY[e.kind]));
    let worst = -1;
    let worstGap = Infinity;
    kept.forEach((e, i) => {
      if (PRIORITY[e.kind] !== low) return;
      const gap = Math.min(i > 0 ? e.ms - kept[i - 1].ms : Infinity, i < kept.length - 1 ? kept[i + 1].ms - e.ms : Infinity);
      if (gap < worstGap) { worstGap = gap; worst = i; }
    });
    kept.splice(worst, 1);
  }
  return kept;
}

// ---------- the mix graph. Inputs (in this order, built by mixInputs):
//   0 narration wav · [1 pad (looped)] · one input per SFX kind used
// Output label [out]: stereo 44.1 kHz, exactly durS long (the video's length).
// (relative paths: make.mjs runs from tech-render/, and absolute ones could carry spaces)
export function mixInputs({ narration, music, kinds }) {
  const args = ['-i', narration];
  if (music) args.push('-stream_loop', '-1', '-i', 'sfx/pad.flac');
  for (const k of kinds) args.push('-i', `sfx/${k}.flac`);
  return args;
}

export function mixGraph({ durS, music, events }) {
  const fmt = 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo';
  // mono sources (the narration, the SFX) → both channels at FULL level. A plain stereo
  // aformat would upmix at -3 dB per channel, i.e. the voice would play 3 dB quieter than
  // the voice-only (mono) episodes do.
  const fmtMono = 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=mono,pan=stereo|c0=c0|c1=c0';
  const d = durS.toFixed(3);
  // alimiter delays its output by its attack time (5 ms lookahead; the `latency` option that
  // compensates is missing from older apt builds) — run the voice 5 ms long and cut the
  // first 5 ms after the limiter, so the mix stays sample-aligned with the narration/video
  const LIM_S = 0.005;
  const dv = (durS + LIM_S).toFixed(3);
  const L = LEVELS;
  const g = [];
  const mixIn = ['[voice]'];
  g.push(`[0:a]${fmtMono},apad,atrim=0:${dv}${music ? ',asplit=2[voice][key]' : '[voice]'}`);
  let idx = 1;
  if (music) {
    const fo = Math.max(0, durS - L.fadeOutS).toFixed(3);
    g.push(
      `[1:a]${fmt},atrim=0:${d},asetpts=PTS-STARTPTS,volume=${L.bed}dB,` +
        `afade=t=in:st=0:d=${L.fadeInS},afade=t=out:st=${fo}:d=${L.fadeOutS}[bed]`
    );
    const k = L.duck;
    g.push(`[bed][key]sidechaincompress=threshold=${k.threshold}:ratio=${k.ratio}:attack=${k.attack}:release=${k.release}[bedd]`);
    mixIn.push('[bedd]');
    idx = 2;
  }
  const kinds = SFX_KINDS.filter((k) => events.some((e) => e.kind === k));
  for (const k of kinds) {
    const evs = events.filter((e) => e.kind === k);
    const outs = evs.map((_, j) => `[${k}${j}]`);
    g.push(`[${idx}:a]${fmtMono},volume=${L[k]}dB,asplit=${evs.length}${outs.join('')}`);
    evs.forEach((e, j) => {
      g.push(`[${k}${j}]adelay=${e.ms}|${e.ms}[${k}d${j}]`);
      mixIn.push(`[${k}d${j}]`);
    });
    idx++;
  }
  g.push(
    `${mixIn.join('')}amix=inputs=${mixIn.length}:normalize=0:duration=first,` +
      `alimiter=limit=${L.limit}:level=0:attack=${LIM_S * 1000},atrim=start=${LIM_S},asetpts=PTS-STARTPTS,atrim=0:${d}[out]`
  );
  return { graph: g.join(';\n'), kinds };
}

// ---------- ffmpeg with a filtergraph FILE (never argv: on Windows shell:true would parse "|").
// ffmpeg 8 removed -filter_complex_script in favour of -/filter_complex — try both.
export function ffmpegGraph(pre, graphFile, post) {
  const go = (flag) =>
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...pre, flag, graphFile, ...post], {
      stdio: 'inherit',
      shell: process.platform === 'win32', // same as make.mjs run(): npx-style shims resolve
    });
  const r = go('-filter_complex_script');
  if (r.status === 0) return true;
  console.log('[make] -filter_complex_script unavailable (ffmpeg 8+?) — trying -/filter_complex');
  return go('-/filter_complex').status === 0;
}
