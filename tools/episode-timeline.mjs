// Beat timeline of a rendered diagram episode — where every narration beat starts and how
// long it runs, in ms from the start of the video. tech-render/make.mjs writes it during
// `node make.mjs <spec> --render`:
//   tech-render/props.json                 { spec, beats:[{i,startMs,ms,words:[{w,s,d}]}], totalMs, fps }
//   tech-render/public/tts/tts-durations.json  [{i, ms, words}]  (TTS output; startMs not yet laid out)
// props.json is the exact timeline the video was rendered from, so it wins; the durations
// file is the fallback (same lead + cumsum(ms + gap) rule as make.mjs step 3).
// Word timings: s = offset from the beat start, d = duration (both ms).
import fs from 'fs';
import path from 'path';

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// make.mjs step 3, kept in step with it: lead, then each beat = its TTS ms + the gap
export function timelineFromDurations(spec, dur) {
  let t = spec.leadMs ?? 300;
  const beats = dur.map((b) => {
    const o = { i: b.i, startMs: t, ms: b.ms, words: b.words || [] };
    t += b.ms + (spec.gapMs ?? 350);
    return o;
  });
  return { beats, totalMs: t, fps: spec.fps || 30 };
}

// Length of the rendered video in ms: the composition runs totalMs + tailMs (Root.tsx).
export function videoEndMs(spec, totalMs) {
  return totalMs + (spec.tailMs ?? 900);
}

// renderDir = the tech-render folder. Throws when no timeline for THIS spec is on disk
// (props.json is overwritten by every make.mjs run, so the spec id and beat count must match).
export function loadTimeline(renderDir, spec) {
  const n = (spec.beats || []).length;
  const props = readJson(path.join(renderDir, 'props.json'));
  if (props && props.spec && props.spec.id === spec.id && Array.isArray(props.beats) && props.beats.length === n) {
    return { beats: props.beats, totalMs: props.totalMs, fps: props.fps || spec.fps || 30, source: 'props.json' };
  }
  const dur = readJson(path.join(renderDir, 'public', 'tts', 'tts-durations.json'));
  if (Array.isArray(dur) && dur.length === n) {
    return { ...timelineFromDurations(spec, dur), source: 'tts-durations.json' };
  }
  throw new Error('no beat timeline for ' + spec.id + ' in ' + renderDir + ' (run make.mjs first)');
}
