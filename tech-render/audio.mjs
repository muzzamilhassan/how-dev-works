// tech-render audio — music bed + SFX layer for make.mjs (the narration premix is untouched).
//
//   audioSettings(spec)                  → { music, sfx }  (spec.audio, default: on for longform)
//   sfxEvents(spec, beats, fps)          → [{ ms, kind }]  when things appear on screen
//   beatGapMs / buildTimeline            → narration pacing → beats[].startMs (make.mjs step 3)
//   bedPlan(spec, beats, durS, names)    → which music bed plays when (hash of spec.id, chapters)
//   mixGraph({ ... })                    → ffmpeg filtergraph: voice + ducked bed + SFX → [out]
//   masterLoudness({ input, output })    → two-pass loudnorm to -14 LUFS / -1 dBTP
//   ffmpegGraph(pre, graphFile, post)    → run ffmpeg with a filtergraph FILE (old + ffmpeg 8 flags)
//
// Assets come from make-sfx.mjs: SFX = sfx/*.flac (synthesized, committed); music beds =
// BEDS, synthesized to out/beds/*.wav on first use (bedPlan() below picks them).
// Levels follow docs/research/2026-09-28-storytelling-retention-research.md (bed ducked under
// the voice, SFX at 10-20% of voice level), kept on the quiet side because the reference
// channel is voice-only (docs/research/2026-12-22-cloudxberry-deep-audit.md §6).
import fs from 'fs';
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

// ---------- narration pacing: the silence after each beat.
// A fixed gap between independently synthesized sentences sounds metronomic; a narrator
// breathes longer before a new section and lets a question or a number land. Rules, in
// priority order, for the gap AFTER beat i (all derived from the spec — no new fields):
//   next beat starts a chapter (spec.chapters[].beat)          → chapterMs
//   next beat is an element's end beat (`until`) → exit fade    → exitMs (EXIT_FRAMES must fit)
//   beat ends with "?"  /  beat reveals a counter or compare    → landMs
//   otherwise                                                   → spec.gapMs ?? normalMs
// spec.gapMs still sets the normal gap; the longer rules never go below it. The last beat
// keeps the normal gap (tailMs covers the ending). make.mjs → buildTimeline() → props.json
// beats[].startMs, which captions, animation and the SFX timeline all read.
export const PACING = { normalMs: 300, exitMs: 400, landMs: 500, chapterMs: 800 };

// flow episodes breathe with the picture: connected sentences inside one scene follow closely, a new
// scene gets a beat to land, a new concept a real pause (a fixed gap everywhere sounds mechanical)
export const FLOW_PACING = { flow: { withinMs: 180, sceneMs: 550, conceptMs: 800, askMs: 500 }, 'flow-short': { withinMs: 140, sceneMs: 350, conceptMs: 450, askMs: 400 } };

export function beatGapMs(spec, i, P = PACING) {
  const normal = spec.gapMs ?? P.normalMs;
  const n = spec.beats?.length ?? 0;
  if (i >= n - 1) return normal;
  const FP = FLOW_PACING[spec.kind];
  if (FP && Array.isArray(spec.concepts)) {
    const next = i + 1;
    if (spec.concepts.some((c) => c.b === next)) return FP.conceptMs;
    if (spec.concepts.some((c) => (c.scenes ?? []).some((s) => s.b === next))) return FP.sceneMs;
    if (/\?["'\u201D\u2019)\]]*$/.test(String(spec.beats[i]?.text ?? '').trim())) return FP.askMs;
    return FP.withinMs;
  }
  const next = i + 1;
  if ((spec.chapters ?? []).some((c) => c.beat === next && next > 0)) return Math.max(normal, P.chapterMs);
  const exits = ['panels', 'edges', 'statuses', 'counters', 'compares']
    .some((k) => (spec[k] ?? []).some((el) => el.until === next));
  if (exits) return Math.max(normal, P.exitMs);
  const text = String(spec.beats[i]?.text ?? '').trim();
  const asks = /\?["'\u201D\u2019)\]]*$/.test(text);
  const reveals = [...(spec.counters ?? []), ...(spec.compares ?? [])].some((el) => el.beat === i);
  if (asks || reveals) return Math.max(normal, P.landMs);
  return normal;
}

// absolute narration timeline from the TTS durations [{i, ms, words}]:
// lead, then each beat followed by its gap. Returns { beats:[{i,startMs,ms,words}], totalMs }
export function buildTimeline(spec, dur) {
  let t = spec.leadMs ?? 300;
  const beats = dur.map((b) => {
    const o = { i: b.i, startMs: t, ms: b.ms, words: b.words };
    t += b.ms + beatGapMs(spec, b.i);
    return o;
  });
  return { beats, totalMs: t };
}

// ---------- mix levels (dB applied to the -1 dBFS-peak assets) — tuned by measurement on a
// real edge-tts render (README "Music bed + SFX" has the numbers)
export const LEVELS = {
  bed: -20, // pad gain before ducking (≈ -32 dB RMS unducked, ≈ 18 dB under the voice while it speaks)
  // every bed is brought to the original pad's loudness first (make.mjs measures each bed
  // wav; gain = bedRefLufs - measured), so `bed` means the same level whichever bed plays
  bedRefLufs: -11,
  bedXfadeS: 3.0, // equal-power crossfade between beds at a chapter boundary …
  bedXfadeLeadS: 2.0, // … starting this long before the chapter's first beat (in its pause)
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

// ---------- music bed plan: which bed plays when.
// One bed per episode, picked by a hash of spec.id (stable across re-renders, varied across
// episodes); with chapters, the bed alternates with a second one at each chapter start, so
// a new section also SOUNDS new. Chapters closer than minSegS to the previous switch keep
// the current bed (no flip-flopping on short chapters).
export const BED_PLAN = { minSegS: 20 };

export function hash32(str) {
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

export function pickBeds(id, names) {
  const n = names.length;
  if (!n) throw new Error('pickBeds: empty bed library');
  const h = hash32(String(id ?? ''));
  const a = h % n;
  const b = n > 1 ? (a + 1 + ((h >>> 8) % (n - 1))) % n : a;
  return [names[a], names[b]];
}

// → [{ bed, startS, endS }] covering [0, durS], switching at chapter starts
export function bedPlan(spec, beats, durS, names, opts = BED_PLAN) {
  const [a, b] = pickBeds(spec.id, names);
  const cuts = [];
  const chapterBeats = [...new Set((spec.chapters ?? []).map((c) => c.beat))].sort((x, y) => x - y);
  for (const cb of chapterBeats) {
    if (cb <= 0 || cb >= beats.length) continue;
    const t = (beats[cb]?.startMs ?? 0) / 1000;
    const prev = cuts.length ? cuts[cuts.length - 1] : 0;
    if (t - prev >= opts.minSegS && durS - t >= opts.minSegS) cuts.push(t);
  }
  const edges = [0, ...cuts, durS];
  return edges.slice(1).map((endS, k) => ({ bed: a === b || k % 2 === 0 ? a : b, startS: edges[k], endS }));
}

// ---------- the mix graph. Inputs (in this order, built by mixInputs):
//   0 narration wav · one looped bed input per music segment · one input per SFX kind used
// music = false | [{ file, startS, endS, gainDb }] (bedPlan segments + their wav + level trim)
// Output label [out]: stereo 44.1 kHz, exactly durS long (the video's length).
// (relative paths: make.mjs runs from tech-render/, and absolute ones could carry spaces)
export function mixInputs({ narration, music, kinds }) {
  const args = ['-i', narration];
  for (const seg of music || []) args.push('-stream_loop', '-1', '-i', seg.file);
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
    if (!Array.isArray(music) || !music.length) throw new Error('mixGraph: music must be false or a non-empty segment list');
    const fo = Math.max(0, durS - L.fadeOutS).toFixed(3);
    const segs = music.map((seg, k) => {
      // segment k plays [start - lead, end - lead + xf]: its fade-in overlaps the previous
      // segment's fade-out exactly (qsin in + qsin out = equal power), centred in the pause
      // before the chapter's first beat
      const first = k === 0;
      const last = k === music.length - 1;
      const x = L.bedXfadeS;
      const s0 = first ? 0 : Math.max(0, seg.startS - L.bedXfadeLeadS);
      const s1 = last ? durS : Math.min(durS, seg.endS - L.bedXfadeLeadS + x);
      const len = Math.max(0.1, s1 - s0);
      const f = [`[${idx + k}:a]${fmt},atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,volume=${(seg.gainDb ?? 0).toFixed(2)}dB`];
      if (!first) f.push(`afade=t=in:st=0:d=${x}:curve=qsin`);
      if (!last) f.push(`afade=t=out:st=${Math.max(0, len - x).toFixed(3)}:d=${x}:curve=qsin`);
      const ms = Math.round(s0 * 1000);
      if (ms > 0) f.push(`adelay=${ms}|${ms}`);
      g.push(`${f.join(',')}[m${k}]`);
      return `[m${k}]`;
    });
    const sum = segs.length > 1 ? `${segs.join('')}amix=inputs=${segs.length}:normalize=0:duration=longest,` : `${segs[0]}`;
    g.push(
      `${sum}${segs.length > 1 ? '' : 'anull,'}atrim=0:${d},asetpts=PTS-STARTPTS,volume=${L.bed}dB,` +
        `afade=t=in:st=0:d=${L.fadeInS},afade=t=out:st=${fo}:d=${L.fadeOutS}[bed]`
    );
    const k = L.duck;
    g.push(`[bed][key]sidechaincompress=threshold=${k.threshold}:ratio=${k.ratio}:attack=${k.attack}:release=${k.release}[bedd]`);
    mixIn.push('[bedd]');
    idx += music.length;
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

// ---------- loudness mastering: two-pass EBU R128 loudnorm to the YouTube reference.
// YouTube only turns loud uploads DOWN (never quiet ones up), so a -17 LUFS mix plays ~3 LU
// quieter than everything around it. -14 LUFS / -1 dBTP is the usual target (a convention,
// not a published YouTube rule — research_notes voice_audio_captions.md §e).
//   pass 1  measure            loudnorm=…:print_format=json → input_i/tp/lra/thresh
//   (pre)   only when the gain would push true peaks over the ceiling: volume + alimiter
//           into a temp wav, measured again — so pass 2 can stay LINEAR (one static gain,
//           no loudnorm "dynamic mode" pumping on speech)
//   pass 2  apply              loudnorm=…:measured_*=…:linear=true, resampled to 48 kHz
// Also used by the Urdu lane (urdu-render/build-episode.mjs) on its rendered mp4s.
// TP -2 (not -1): the AAC encode after mastering adds up to ~1.8 dB of overshoot (flow episode 2027-01-01
// measured +0.82 dBTP in the final mp4 from a -1 dBTP master) — the extra headroom keeps the upload under 0 dBTP
export const LOUDNESS = { I: -14, TP: -2, LRA: 11 };
const PRELIMIT_MARGIN_DB = 1.0; // sample-peak ceiling sits this far under TP (inter-sample overs)
const SILENT_LUFS = -60; // quieter than this = nothing to normalise (silent / broken input)

const num = (x) => {
  const v = parseFloat(x);
  return Number.isFinite(v) ? v : null;
};

// loudnorm's JSON block is the LAST {...} in ffmpeg's stderr
export function parseLoudnorm(stderr) {
  const m = /\{[^{}]*"input_i"[^{}]*\}/g;
  const all = String(stderr).match(m);
  if (!all) throw new Error('loudnorm: no measurement JSON in ffmpeg output');
  const j = JSON.parse(all[all.length - 1]);
  return {
    i: num(j.input_i), tp: num(j.input_tp), lra: num(j.input_lra), thresh: num(j.input_thresh),
    outI: num(j.output_i), outTp: num(j.output_tp), offset: num(j.target_offset),
    type: j.normalization_type ?? null,
  };
}

const targetArgs = (t) => `I=${t.I}:TP=${t.TP}:LRA=${t.LRA}`;
export const loudnormMeasureFilter = (t = LOUDNESS) => `loudnorm=${targetArgs(t)}:print_format=json`;

export function loudnormApplyFilter(m, t = LOUDNESS) {
  const f = (v) => Number(v).toFixed(2);
  return `loudnorm=${targetArgs(t)}:measured_I=${f(m.i)}:measured_TP=${f(m.tp)}:` +
    `measured_LRA=${f(m.lra)}:measured_thresh=${f(m.thresh)}:offset=${f(m.offset ?? 0)}:linear=true:print_format=json`;
}

// what to do with a measured input: the static gain to the target, and whether that gain
// would push true peaks over TP (→ peak-limit first so pass 2 stays linear)
export function loudnessPlan(m, t = LOUDNESS) {
  if (m.i === null || m.i < SILENT_LUFS) return { skip: true, gainDb: 0, prelimit: false };
  const gainDb = t.I - m.i;
  const prelimit = m.tp === null || m.tp + gainDb > t.TP;
  const ceilingDb = t.TP - PRELIMIT_MARGIN_DB;
  return { skip: false, gainDb, prelimit, ceilingDb, ceiling: Math.pow(10, ceilingDb / 20) };
}

// volume + lookahead limiter, delay-compensated the same way as mixGraph (pad 5 ms, cut 5 ms)
export function prelimitFilter(plan) {
  return `volume=${plan.gainDb.toFixed(2)}dB,apad=pad_dur=0.005,` +
    `alimiter=limit=${plan.ceiling.toFixed(4)}:level=0:attack=5:release=60,atrim=start=0.005,asetpts=PTS-STARTPTS`;
}

// run ffmpeg (no shell: the graphs are plain argv here) and return stderr
function ffRun(ffmpeg, args) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-nostats', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${args.join(' ')}\n${(r.stderr || r.error || '').toString().slice(-1500)}`);
  return r.stderr;
}

export const measureLoudness = (ffmpeg, input, t = LOUDNESS) =>
  parseLoudnorm(ffRun(ffmpeg, ['-i', input, '-map', '0:a:0', '-af', loudnormMeasureFilter(t), '-f', 'null', '-']));

// input: wav or mp4 (first audio stream). video:true → copy the input's video stream and
// encode AAC (an mp4 output); otherwise a 48 kHz 16-bit wav. Returns { before, after, plan }.
export function masterLoudness({ input, output, ffmpeg = 'ffmpeg', video = false, target = LOUDNESS, tmp, log = console.log }) {
  const before = measureLoudness(ffmpeg, input, target);
  const plan = loudnessPlan(before, target);
  const enc = video
    ? ['-c:v', 'copy', '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k', '-movflags', '+faststart']
    : ['-c:a', 'pcm_s16le'];
  if (plan.skip) {
    log(`[loudness] input ${before.i} LUFS — silent, left as is`);
    ffRun(ffmpeg, ['-i', input, ...(video ? ['-map', '0:v:0', '-map', '0:a:0', '-c', 'copy'] : ['-map', '0:a:0', '-c:a', 'pcm_s16le']), output]);
    return { before, after: before, plan };
  }
  let src = input;
  let m = before;
  const tmpWav = tmp || `${output}.prelimit.wav`;
  if (plan.prelimit) {
    ffRun(ffmpeg, ['-i', input, '-map', '0:a:0', '-af', prelimitFilter(plan), '-c:a', 'pcm_f32le', tmpWav]);
    src = tmpWav;
    m = measureLoudness(ffmpeg, tmpWav, target);
  }
  // video comes from the ORIGINAL input (stream 0), audio from src (stream 1 when prelimited)
  const ins = video && src !== input ? ['-i', input, '-i', src] : ['-i', src];
  const aIdx = ins.length / 2 - 1;
  const p2 = parseLoudnorm(ffRun(ffmpeg, [...ins, ...(video ? ['-map', '0:v:0'] : []), '-map', `${aIdx}:a:0`, '-af', loudnormApplyFilter(m, target),
    '-ar', '48000', ...enc, output]));
  if (src !== input) fs.rmSync(src, { force: true });
  const after = measureLoudness(ffmpeg, output, target);
  log(`[loudness] in ${before.i} LUFS / ${before.tp} dBTP / LRA ${before.lra} → out ${after.i} LUFS / ` +
    `${after.tp} dBTP / LRA ${after.lra} (target ${target.I} LUFS, ${target.TP} dBTP; ` +
    `${plan.prelimit ? `peak-limited at ${plan.ceilingDb} dBFS first, ` : ''}${p2.type ?? '?'} pass 2)`);
  return { before, after, plan, pass2: p2 };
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
