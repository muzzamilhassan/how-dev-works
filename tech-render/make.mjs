// tech-render make — one command per episode:
//   node make.mjs specs/<id>.json            → TTS + timeline + shape-check → props.json
//   node make.mjs specs/<id>.json --render   → + muted Remotion render + ffmpeg premix/mux → out/<id>.mp4
//   node make.mjs specs/<id>.json --audio-only → TTS + premix + music/SFX + loudness master
//                                                → out/<id>-master.wav (no video; for tuning the mix)
//
// Why muted render + manual mux: Remotion's audio mixer needs more RAM than a busy
// dev machine (or a shared runner) can spare; silent jpeg render at low concurrency
// is the proven-robust path, and the narration mix is trivially exact with adelay.
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { spawnSync } from 'child_process';
import {
  audioSettings, sfxEvents, durationFrames, mixInputs, mixGraph, ffmpegGraph, masterLoudness, measureLoudness, LOUDNESS, buildTimeline, bedPlan, LEVELS,
} from './audio.mjs';
import { BED_NAMES, ensureBed } from './make-sfx.mjs';

const specFile = process.argv[2];
const AUDIO_ONLY = process.argv.includes('--audio-only');
const RENDER = process.argv.includes('--render') || AUDIO_ONLY;
if (!specFile || !fs.existsSync(specFile)) {
  console.error('usage: node make.mjs specs/<id>.json [--render | --audio-only]');
  process.exit(1);
}
const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
// a standalone concept Short (shorts/<id>.json) renders the vertical ConceptShort composition and
// is checked by check-short.mjs; its narration starts after the 0.4 s cover frame
const CONCEPT = spec.kind === 'concept-short' || spec.kind === 'compare-short';
if (CONCEPT) spec.leadMs = spec.leadMs ?? 550;
const SHOTS = spec.kind === 'shots'; // objects morphing between keyframes (ShotsExplainer)
const FLOW = spec.kind === 'flow' || spec.kind === 'flow-short'; // fixed frame + stage built word by word (Jan 2027)
const COMPOSITION = spec.kind === 'flow-short' ? 'FlowShort' : FLOW ? 'FlowExplainer' : SHOTS ? 'ShotsExplainer' : spec.kind === 'compare-short' ? 'ComparisonShort' : CONCEPT ? 'ConceptShort' : 'DiagramExplainer';
const CHECKER = FLOW ? 'check-flow.mjs' : SHOTS ? 'check-shots.mjs' : CONCEPT ? 'check-short.mjs' : 'check-spec.mjs';
const AUDIO = audioSettings(spec); // music bed + SFX switch (audio.mjs) — fails fast on a bad spec.audio

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
  if (r.status !== 0) {
    console.error(`[make] FAILED: ${cmd} ${args.join(' ')} (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}

// 1. TTS input from spec narration
fs.mkdirSync('public/tts', { recursive: true });
fs.writeFileSync(
  path.join('tts', 'tts-input.json'),
  JSON.stringify(spec.beats.map((b, i) => ({ i, text: b.text })), null, 2)
);

// 2. synthesize (sequential beats — edge-tts rate-limits parallel streams).
// SKIP_TTS=1 reuses public/tts from the last run (re-render without new voice requests).
if (process.env.SKIP_TTS === '1' && fs.existsSync('public/tts/tts-durations.json') &&
    JSON.parse(fs.readFileSync('public/tts/tts-durations.json', 'utf8')).length === spec.beats.length) {
  console.log('[make] SKIP_TTS=1: reusing the voice clips in public/tts');
} else run('python', ['tts/tts.py', 'public/tts'], {
  env: { ...process.env, TTS_VOICE: spec.voice || 'gemini:Charon', TTS_RATE: spec.rate || '+0%' },
});

// 3. absolute timeline: lead + cumsum(ms + gap) — the gap after each beat follows the
// pacing rules in audio.mjs beatGapMs() (longer before a chapter, after a question/reveal).
// Captions, animation, SFX and the narration premix all read these startMs.
const dur = JSON.parse(fs.readFileSync('public/tts/tts-durations.json', 'utf8'));
const { beats, totalMs: t } = buildTimeline(spec, dur);
fs.writeFileSync('props.json', JSON.stringify({ spec, beats, totalMs: t, fps: spec.fps || 30 }, null, 2));
const gaps = beats.slice(1).map((b, k) => b.startMs - beats[k].startMs - beats[k].ms);
const hist = [...new Set(gaps)].sort((a, b) => a - b).map((g) => `${gaps.filter((x) => x === g).length}×${g}`).join(' ');
console.log(`[make] props.json: ${beats.length} beats, total ${(t / 1000).toFixed(1)}s (gaps ms: ${hist || '-'})`);

// 4. shape-check — bad spec never reaches the renderer
run('node', [CHECKER, specFile]);

if (!RENDER) {
  console.log('[make] prep done (add --render to render the video)');
  process.exit(0);
}

// 5. muted render — jpeg intermediates + low concurrency = robust under memory pressure.
// Quality is explicit: Remotion's defaults are jpeg 80 (ringing around thin 1.5 px borders,
// small mono text and glows on the flat dark UI) and H.264 CRF 18. JPEG_QUALITY / CRF env
// override. The mux below copies this video stream as-is, so this is the final picture.
const port = 4700 + Math.floor(Math.random() * 90);
const conc = process.env.CONCURRENCY || '1';
const jpegQ = process.env.JPEG_QUALITY || '95';
const crf = process.env.CRF || '17';
const silent = `out/${spec.id}-silent.mp4`;
fs.mkdirSync('out', { recursive: true });
// Rendered in PARTS (PART_FRAMES, default 60 s each) saved under out/<id>-parts/: a crash, a lost
// connection or a cancelled run loses only the part in progress, and a rerun skips the finished
// parts. A part is written under a temporary name and renamed when complete. The parts are kept
// only while props + settings are the same (a hash in the folder); then they are joined (no
// re-encode) into the silent video. PART_FRAMES=0 renders in one go.
if (!AUDIO_ONLY) {
  const fpsR = spec.fps || 30;
  const tailMs = spec.tailMs ?? (spec.kind === 'flow' ? 1500 : spec.kind === 'flow-short' ? 1200 : 900);
  const totalF = Math.max(Math.ceil(((t + tailMs) / 1000) * fpsR), 10);
  const partF = Number(process.env.PART_FRAMES ?? 1800);
  const renderArgs = (out, frames) => ['remotion', 'render', 'remotion/index.ts', COMPOSITION, out,
    '--props=props.json', `--port=${port}`, `--concurrency=${conc}`, '--image-format=jpeg', '--muted',
    `--jpeg-quality=${jpegQ}`, `--crf=${crf}`, ...(frames ? [`--frames=${frames}`] : [])];
  if (!(partF > 0) || totalF <= partF * 1.5) {
    run('npx', renderArgs(silent));
  } else {
    const dir = `out/${spec.id}-parts`;
    const hash = crypto.createHash('sha1').update(fs.readFileSync('props.json')).update([COMPOSITION, crf, jpegQ, partF, totalF].join('|')).digest('hex').slice(0, 16);
    const stamp = path.join(dir, 'HASH');
    if (fs.existsSync(dir) && (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8').trim() !== hash)) fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(stamp, hash);
    const parts = [];
    for (let a = 0, k = 0; a < totalF; a += partF, k++) {
      const b = Math.min(totalF - 1, a + partF - 1);
      const file = path.join(dir, `part-${String(k).padStart(3, '0')}.mp4`);
      parts.push(file);
      if (fs.existsSync(file) && fs.statSync(file).size > 0) { console.log(`[make] part ${k + 1}/${Math.ceil(totalF / partF)} (frames ${a}-${b}) already rendered — skipped`); continue; }
      console.log(`[make] part ${k + 1}/${Math.ceil(totalF / partF)}: frames ${a}-${b}`);
      const tmp = path.join(dir, `part-${String(k).padStart(3, '0')}.tmp.mp4`);
      run('npx', renderArgs(tmp, `${a}-${b}`));
      fs.renameSync(tmp, file);
    }
    const list = path.join(dir, 'list.txt');
    fs.writeFileSync(list, parts.map((f) => `file '${path.resolve(f).replace(/\\/g, '/')}'`).join('\n') + '\n');
    run('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
    console.log(`[make] joined ${parts.length} parts → ${silent}`);
  }
}

// 6. premix narration at exact beat offsets, then mux.
// Filtergraph passes through a script FILE (never argv): on Windows shell:true
// would parse "|" as a pipe. Newer ffmpeg (8+) removed -filter_complex_script in
// favor of -/filter_complex — try both, old builds accept the first, new the second.
const narration = `out/${spec.id}-narration.wav`;
const afx = `out/${spec.id}-afx.txt`;
fs.writeFileSync(
  afx,
  beats.map((b, i) => `[${i}]adelay=${b.startMs}|${b.startMs}[a${i}]`).join(';') +
    ';' +
    beats.map((b, i) => `[a${i}]`).join('') +
    `amix=inputs=${beats.length}:normalize=0[out]`
);
const premix = (flag) =>
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    ...beats.flatMap((b, i) => ['-i', `public/tts/beat-${String(b.i).padStart(2, '0')}.mp3`]),
    flag, afx, '-map', '[out]', '-ar', '44100', narration],
    { stdio: 'inherit', shell: process.platform === 'win32' });
const rScript = premix('-filter_complex_script');
if (rScript.status !== 0) {
  console.log('[make] -filter_complex_script unavailable (ffmpeg 8+?) — trying -/filter_complex');
  const rNew = premix('-/filter_complex');
  if (rNew.status !== 0) {
    console.error('[make] FAILED: narration premix');
    process.exit(rNew.status || 1);
  }
}
// 7. optional music bed + SFX over the narration (audio.mjs). Off → the narration wav is
// muxed as-is, exactly as before. On → voice + ducked pad loop + cue SFX → one mix wav.
let soundtrack = narration;
if (AUDIO.music || AUDIO.sfx) {
  const fps = spec.fps || 30;
  const durS = durationFrames(spec, t, fps) / fps;
  const events = AUDIO.sfx ? sfxEvents(spec, beats, fps, t) : [];
  // music: the episode's bed(s) — hash-picked, switching at chapter starts — each one
  // synthesized once into out/beds/ and trimmed to the reference loudness
  let music = false;
  if (AUDIO.music) {
    const lufs = new Map();
    music = bedPlan(spec, beats, durS, BED_NAMES).map((seg) => {
      const file = ensureBed(seg.bed);
      if (!lufs.has(file)) lufs.set(file, measureLoudness('ffmpeg', file).i ?? LEVELS.bedRefLufs);
      return { ...seg, file, gainDb: LEVELS.bedRefLufs - lufs.get(file) };
    });
    console.log(`[make] music: ${music.map((m) => `${m.bed}@${m.startS.toFixed(0)}s`).join(' → ')}`);
  }
  const { graph, kinds } = mixGraph({ durS, music, events });
  const mfx = `out/${spec.id}-mixfx.txt`;
  fs.writeFileSync(mfx, graph);
  soundtrack = `out/${spec.id}-mix.wav`;
  const count = (k) => events.filter((e) => e.kind === k).length;
  console.log(`[make] audio: music ${AUDIO.music ? 'on' : 'off'} · sfx ${events.length} cues` +
    (events.length ? ` (${kinds.map((k) => `${count(k)} ${k}`).join(', ')})` : ''));
  if (!ffmpegGraph(mixInputs({ narration, music, kinds }), mfx, ['-map', '[out]', '-ar', '44100', soundtrack])) {
    console.error('[make] FAILED: music/SFX mix');
    process.exit(1);
  }
}
// 8. loudness master: two-pass loudnorm to -14 LUFS / -1 dBTP (audio.mjs masterLoudness) —
// YouTube turns loud uploads down but never quiet ones up. LOUDNORM=off skips it.
if (process.env.LOUDNORM !== 'off') {
  const master = `out/${spec.id}-master.wav`;
  masterLoudness({ input: soundtrack, output: master, log: (m) => console.log(`[make] ${m}`) });
  soundtrack = master;
}
if (AUDIO_ONLY) {
  console.log(`[make] DONE (audio only) ${soundtrack}`);
  process.exit(0);
}
const final = `out/${spec.id}.mp4`;
// ffmpeg 9.1's AAC encoder can hang forever on some narration (default and "twoloop" coders both
// did, Jan 2027; "fast" finished): each attempt gets a time limit, then the next coder is tried
{
  const tries = [['-c:a', 'aac', '-aac_coder', 'fast'], ['-c:a', 'aac', '-aac_coder', 'twoloop'], ['-c:a', 'libopus']];
  let ok = false;
  for (const codec of tries) {
    const r = spawnSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', '-i', silent, '-i', soundtrack,
      '-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...codec, '-b:a', '192k', '-ar', '48000', '-shortest', final],
      { stdio: 'inherit', shell: process.platform === 'win32', timeout: 240000 });
    if (r.status === 0) { ok = true; break; }
    console.log(`[make] audio encode with ${codec.slice(1).join(' ')} failed or hung — trying the next coder`);
  }
  if (!ok) { console.error('[make] FAILED: final mux'); process.exit(1); }
}
try {
  const m = measureLoudness('ffmpeg', final);
  console.log(`[make] final mp4 audio: ${m.i} LUFS, ${m.tp} dBTP, LRA ${m.lra} (target ${LOUDNESS.I} LUFS)`);
} catch (e) {
  console.log(`[make] (could not measure final loudness: ${e.message.split('\n')[0]})`);
}
const durOut = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', final], { encoding: 'utf8' });
console.log(`[make] DONE ${final} (${(parseFloat(durOut.stdout) || 0).toFixed(1)}s)`);
