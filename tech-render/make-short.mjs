// tech-render make-short — a native vertical Short (1080x1920) cut from a diagram episode:
//   node make-short.mjs specs/<id>.json [--chapter <n|label> | --auto] [--no-hook] [--render]
//        [--fake] [--stills=<f,f,...>]
//
//   (default)   plan only: pick the slice, write out/<id>-short-props.json + out/<id>-short.json
//   --render    + cut the episode master audio to the slice, loudness-master it (-14 LUFS),
//               render the DiagramShort composition muted, mux → out/<id>-short.mp4
//   --stills=…  render PNG stills of DiagramShort at these Short frames → out/short-stills/
//   --fake      fake TTS timings (~330 ms/word, like scripts/smoke-still.mjs) — no network, no
//               audio; for layout previews and stills only (refuses --render)
//   --chapter n the n-th chapter as the video's pill numbers it (1-based), or a label match;
//               default --auto: the most visual mechanism chapter (short-slice.mjs pickChapter)
//   --no-hook   never prefix the episode's hook line
//
// The episode timeline comes from make.mjs: props.json (beats + word timings) and
// out/<id>-master.wav (narration + music + SFX, -14 LUFS). Both are reused when they belong
// to this spec (same id and narration); otherwise `node make.mjs <spec> --audio-only` makes
// them once (edge-tts for every beat — the slice must be cut from the episode's own mix).
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { masterLoudness, measureLoudness, ffmpegGraph, LOUDNESS } from './audio.mjs';
import { planShortSlice, sliceAudioGraph, shortMeta } from './short-slice.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => {
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const specArg = argv.find((a, i) => !a.startsWith('--') && !['--chapter', '--stills'].includes(argv[i - 1]));
const specFile = specArg && (fs.existsSync(specArg) ? path.resolve(specArg) : path.resolve(HERE, specArg));
if (!specFile || !fs.existsSync(specFile)) {
  console.error('usage: node make-short.mjs specs/<id>.json [--chapter <n|label> | --auto] [--no-hook] [--render] [--fake] [--stills=f,f]');
  process.exit(1);
}
process.chdir(HERE); // make.mjs and Remotion work relative to tech-render/
const RENDER = argv.includes('--render');
const FAKE = argv.includes('--fake');
const chapterSel = flag('chapter');
const stills = typeof flag('stills') === 'string' ? flag('stills').split(',').map(Number).filter(Number.isFinite) : [];
if (FAKE && RENDER) {
  console.error('[short] --fake has no audio — use it for stills/plans only');
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
const fps = spec.fps || 30;
const log = (m) => console.log(`[short] ${m}`);
function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) {
    console.error(`[short] FAILED: ${cmd} ${args.join(' ')} (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}

// ---- 1. the episode timeline
const master = `out/${spec.id}-master.wav`;
const sameEpisode = (p) =>
  p?.spec?.id === spec.id &&
  Array.isArray(p.beats) && p.beats.length === spec.beats.length &&
  p.spec.beats?.every((b, i) => b.text === spec.beats[i].text);
function episodeTimeline() {
  if (FAKE) {
    const MS_PER_WORD = 330;
    let t = spec.leadMs ?? 300;
    const beats = spec.beats.map((b, i) => {
      const tokens = String(b.text || '').split(/\s+/).filter(Boolean);
      const o = { i, startMs: t, ms: Math.max(tokens.length, 1) * MS_PER_WORD, words: tokens.map((w, k) => ({ w, s: k * MS_PER_WORD, d: MS_PER_WORD - 40 })) };
      t += o.ms + (spec.gapMs ?? 350);
      return o;
    });
    return { beats, totalMs: t };
  }
  let p = fs.existsSync('props.json') ? JSON.parse(fs.readFileSync('props.json', 'utf8')) : null;
  const need = !sameEpisode(p) || (RENDER && !fs.existsSync(master));
  if (need) {
    log(sameEpisode(p) ? `${master} missing — running make.mjs --audio-only` : 'no cached timeline for this spec — running make.mjs --audio-only (TTS + master)');
    run('node', ['make.mjs', path.relative(HERE, specFile), '--audio-only']);
    p = JSON.parse(fs.readFileSync('props.json', 'utf8'));
    if (!sameEpisode(p)) throw new Error('make.mjs did not produce props.json for this spec');
  } else log(`reusing cached timeline (props.json${RENDER ? ` + ${master}` : ''}) — no TTS`);
  return { beats: p.beats, totalMs: p.totalMs };
}
const ep = episodeTimeline();

// ---- 2. the slice
const opts = {};
if (chapterSel !== undefined && chapterSel !== true) opts.chapter = chapterSel;
if (argv.includes('--no-hook')) opts.hook = false;
const slice = planShortSlice(spec, ep.beats, opts);
const meta = shortMeta(spec, slice);
log(`chapter ${slice.chapter.number} "${slice.chapter.label}" beats ${slice.from}–${slice.to}` +
  `${slice.hook !== null ? ` + hook beat ${slice.hook}` : ''} → ${(slice.totalMs / 1000).toFixed(1)}s` +
  `${slice.underMin ? ' (UNDER the 35 s minimum — chapter too short)' : ''}`);

fs.mkdirSync('out', { recursive: true });
const propsFile = `out/${spec.id}-short-props.json`;
const short = {
  segments: slice.segments,
  beats: slice.beats,
  totalMs: slice.totalMs,
  holdMs: slice.holdMs,
  hook: slice.hook,
  chapter: { number: slice.chapter.number, label: slice.chapter.label },
};
fs.writeFileSync(propsFile, JSON.stringify({ spec, beats: ep.beats, totalMs: ep.totalMs, fps, short }, null, 2));
const metaFile = `out/${spec.id}-short.json`;
const info = {
  id: spec.id, title: meta.title, description: meta.description,
  chapter: slice.chapter, from: slice.from, to: slice.to, hook: slice.hook,
  durationS: +(slice.totalMs / 1000).toFixed(2), underMin: slice.underMin, fake: FAKE,
};
fs.writeFileSync(metaFile, JSON.stringify(info, null, 2));
log(`${propsFile} + ${metaFile} written`);

// ---- 3. stills (layout check)
const port = () => String(4800 + Math.floor(Math.random() * 90));
if (stills.length) {
  fs.mkdirSync('out/short-stills', { recursive: true });
  for (const f of stills) {
    const out = `out/short-stills/${spec.id}-f${f}.png`;
    run('npx', ['remotion', 'still', 'remotion/index.ts', 'DiagramShort', out, `--props=${propsFile}`,
      `--frame=${f}`, '--image-format=png', '--timeout=120000', `--port=${port()}`]);
    log(`still ${out}`);
  }
}
if (!RENDER) {
  log('plan done (add --render for the mp4)');
  process.exit(0);
}

// ---- 4. audio: the slice of the episode master, re-mastered to -14 LUFS
const graphFile = `out/${spec.id}-short-afx.txt`;
const cut = `out/${spec.id}-short-cut.wav`;
const audio = `out/${spec.id}-short-audio.wav`;
fs.writeFileSync(graphFile, sliceAudioGraph(slice));
if (!ffmpegGraph(['-i', master], graphFile, ['-map', '[out]', '-ar', '48000', '-c:a', 'pcm_s16le', cut])) {
  console.error('[short] FAILED: audio slice');
  process.exit(1);
}
masterLoudness({ input: cut, output: audio, log: (m) => log(m) });

// ---- 5. muted render + mux (same robust path as make.mjs)
const silent = `out/${spec.id}-short-silent.mp4`;
run('npx', ['remotion', 'render', 'remotion/index.ts', 'DiagramShort', silent,
  `--props=${propsFile}`, `--port=${port()}`, `--concurrency=${process.env.CONCURRENCY || '1'}`,
  '--image-format=jpeg', '--muted', `--jpeg-quality=${process.env.JPEG_QUALITY || '95'}`, `--crf=${process.env.CRF || '17'}`]);
const final = `out/${spec.id}-short.mp4`;
run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', audio, '-map', '0:v', '-map', '1:a',
  '-c:v', 'copy', '-c:a', 'aac', '-aac_coder', 'twoloop', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart', final]);
const durOut = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', final], { encoding: 'utf8' });
const durS = parseFloat(durOut.stdout) || 0;
let lufs = null;
try {
  const m = measureLoudness('ffmpeg', final);
  lufs = m.i;
  log(`final audio: ${m.i} LUFS, ${m.tp} dBTP (target ${LOUDNESS.I} LUFS)`);
} catch (e) {
  log(`(could not measure loudness: ${String(e.message).split('\n')[0]})`);
}
// cover still (frame 0 = DiagramShort's title card) for the custom thumbnail upload; optional
const thumb = `out/${spec.id}-short-thumb.jpg`;
const tr = spawnSync('npx', ['remotion', 'still', 'remotion/index.ts', 'DiagramShort', thumb, `--props=${propsFile}`,
  '--frame=0', '--image-format=jpeg', '--jpeg-quality=90', '--timeout=120000', `--port=${port()}`],
  { stdio: 'inherit', shell: process.platform === 'win32' });
const thumbOk = tr.status === 0 && fs.existsSync(thumb);
log(thumbOk ? `cover ${thumb}` : '(cover still failed — the Short still opens on its cover frame)');
fs.writeFileSync(metaFile, JSON.stringify({ ...info, file: final, thumb: thumbOk ? thumb : null, renderedS: +durS.toFixed(2), lufs }, null, 2));
log(`DONE ${final} (${durS.toFixed(1)}s)`);
