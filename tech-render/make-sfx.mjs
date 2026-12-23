// tech-render make-sfx — procedural sound assets for the music bed + SFX layer.
//   node make-sfx.mjs            → (re)writes sfx/*.flac (committed; run again only to change a sound)
//
// Every sound is synthesized from math (ffmpeg lavfi aevalsrc / seeded anoisesrc) — no samples,
// no licences, reproducible. Each file is peak-normalised to -1 dBFS here; the MIX levels
// (how loud each one sits under the voice) live in audio.mjs, not in the assets.
//
//   pop.flac     element appears (panel, takeaway, badge strip) — soft downward blip
//   whoosh.flac  chapter / scene change — airy filtered pink-noise swell
//   tick.flac    window typing reaches a new line — tiny key click
//   chime.flac   status badge lands — two-note bell (E5 + B5)
//   pad.flac     ambient music bed — 24 s stereo loop, seamless (see padExpr)
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'sfx');
const SR = 44100;

// shell:false — the graphs carry '|' (channel separator), which a Windows shell would eat
function ff(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(r.stderr);
    throw new Error(`[make-sfx] ffmpeg failed: ${args.join(' ')}`);
  }
  return r.stderr;
}

// render a lavfi source (+ optional filter chain) to flac, peak-normalised to -1 dBFS
function make(name, src, af = '', sr = SR) {
  const tmp = path.join(OUT, `.${name}.tmp.wav`);
  ff(['-f', 'lavfi', '-i', src, ...(af ? ['-af', af] : []), '-ar', String(sr), '-c:a', 'pcm_s16le', tmp]);
  const det = ff(['-i', tmp, '-af', 'volumedetect', '-f', 'null', '-']);
  const peak = parseFloat((/max_volume:\s*(-?[\d.]+) dB/.exec(det) || [0, 0])[1]);
  const gain = (-1 - peak).toFixed(2);
  const dst = path.join(OUT, `${name}.flac`);
  ff(['-i', tmp, '-af', `volume=${gain}dB`, '-c:a', 'flac', '-compression_level', '12', dst]);
  fs.unlinkSync(tmp);
  console.log(`[make-sfx] ${name}.flac (${(fs.statSync(dst).size / 1024).toFixed(0)} KB, gain ${gain} dB)`);
}

// ---------- the pad: two warm chords breathing into each other over a 24 s cycle.
// Seamless loop by construction: every frequency is snapped to a whole number of cycles in
// LOOP_S, the chord crossfade and the tremolo have periods that divide LOOP_S, so sample
// LOOP_S*SR continues sample 0 exactly — no crossfade needed when make.mjs loops it.
// Content stays mostly below ~600 Hz (under the voice's formants) with faint overtones.
const LOOP_S = 24;
const snap = (f) => Math.round(f * LOOP_S) / LOOP_S;
const CHORD_A = [73.42, 110.0, 185.0, 277.18, 329.63]; // D2 A2 F#3 C#4 E4  (Dmaj9 colour)
const CHORD_B = [61.74, 92.5, 146.83, 220.0, 277.18]; //  B1 F#2 D3 A3 C#4  (Bm9 colour)
const LEVELS = [0.32, 0.26, 0.2, 0.12, 0.08]; // low notes carry the warmth, top notes just tint
const HARM = [[1, 1], [2, 0.28], [3, 0.08]]; // partial, relative amplitude

function chordExpr(notes, detune) {
  const terms = [];
  notes.forEach((f, n) => {
    for (const [k, a] of HARM) {
      const fr = snap(f * k + detune * k);
      terms.push(`${(LEVELS[n] * a).toFixed(4)}*sin(2*PI*${fr}*t)`);
    }
  });
  return `(${terms.join('+')})`;
}
function padExpr(detune) {
  const wA = `(0.5+0.5*cos(2*PI*t/${LOOP_S}))`; // 1 → 0 → 1 over the loop
  const trem = `(0.88+0.12*sin(2*PI*t/8))`;
  return `${trem}*(${wA}*${chordExpr(CHORD_A, detune)}+(1-${wA})*${chordExpr(CHORD_B, detune)})`;
}

fs.mkdirSync(OUT, { recursive: true });

// soft "pop": 520 Hz falling to ~270 Hz in 140 ms, 1.6 ms attack (no click)
make('pop',
  `aevalsrc='(1-exp(-t*600))*exp(-t*32)*(sin(2*PI*(520*t-900*t*t))+0.25*sin(4*PI*(520*t-900*t*t)))':s=${SR}:d=0.14`,
  'afade=t=out:st=0.11:d=0.03');
// airy "whoosh": band-limited pink noise, swells to its peak at 0.40 s then dies by 0.70 s
make('whoosh',
  `anoisesrc=d=0.7:c=pink:r=${SR}:a=0.5:seed=7`,
  'highpass=f=320,lowpass=f=3200,afade=t=in:d=0.4:curve=qsin,afade=t=out:st=0.4:d=0.3:curve=qsin');
// "tick": 35 ms key click
make('tick',
  `aevalsrc='(1-exp(-t*3000))*exp(-t*240)*(sin(2*PI*1900*t)+0.35*sin(2*PI*3800*t))':s=${SR}:d=0.035`);
// "chime": E5 + B5 bell partials with staggered decays
make('chime',
  `aevalsrc='(1-exp(-t*400))*(0.5*sin(2*PI*659.25*t)*exp(-t*3.2)+0.3*sin(2*PI*987.77*t)*exp(-t*4)+0.12*sin(2*PI*1318.5*t)*exp(-t*6)+0.05*sin(2*PI*2637*t)*exp(-t*9))':s=${SR}:d=1.4`,
  'afade=t=out:st=1.2:d=0.2');
// pad: stereo by detuning the right channel 0.125 Hz (slow, wide beating) — 22.05 kHz is
// plenty for content this low and keeps the committed loop small
make('pad', `aevalsrc='${padExpr(0)}|${padExpr(0.125)}':s=22050:d=${LOOP_S}`, '', 22050);
