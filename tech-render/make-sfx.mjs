// tech-render make-sfx — procedural sound assets for the music bed + SFX layer.
//   node make-sfx.mjs            → (re)writes sfx/*.flac (committed; run again only to change a sound)
//   node make-sfx.mjs --beds     → writes every music bed to out/beds/ (to listen to them)
//
// Every sound is synthesized from math — no samples, no licences, reproducible.
//
// SFX (ffmpeg lavfi aevalsrc / seeded anoisesrc → committed flac, peak -1 dBFS; the MIX
// levels live in audio.mjs, not in the assets):
//   pop.flac     element appears (panel, takeaway, badge strip) — soft downward blip
//   whoosh.flac  chapter / scene change — airy filtered pink-noise swell
//   tick.flac    window typing reaches a new line — tiny key click
//   chime.flac   status badge lands — two-note bell (E5 + B5)
//
// Music beds (BEDS below): a small library of calm loops in different keys, tempos,
// progressions and textures. Synthesized in plain JS at render time (ensureBed → a cached
// wav under out/beds/, ~1 s per bed) instead of committed — no binary churn, sample-exact
// loops. audio.mjs bedPlan() picks one per episode (hash of spec.id) and switches to a
// second bed at chapter boundaries with an equal-power crossfade.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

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

function makeSfx() {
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
}

// =====================================================================================
// Music beds
// =====================================================================================
// A bed = one loop of `loop` seconds, seamless BY CONSTRUCTION: every frequency is snapped
// to a whole number of cycles per loop, and every envelope (chord windows, tremolo, plucks)
// is periodic in the loop — so sample loop*SR continues sample 0 exactly and make.mjs can
// `-stream_loop -1` it. Content sits mostly under ~600 Hz (below the voice's formants),
// with faint overtones; plucks/bells are sparse and quiet. Layers:
//   chords  [[Hz…]…] cycled over the loop; morph 'breathe' = two chords on a cosine
//           (the original pad), or a number = seconds of raised-cosine crossfade between steps
//   levels  per chord note (low notes carry the warmth, top notes tint) · harm [partial, amp]
//   detune  right channel partial offset in Hz (slow, wide beating = stereo)
//   trem    [depth, period s] amplitude breathing · sweep [depth, period s] upper-partial swell
//   plucks  { step s, pattern [[stepIndex, chordNoteIndex, octaveShift]…] per chord, decay, level }
//   bells   { notes [[t s, Hz]…], decay, level, partials [[ratio, amp, decayMul]…] }
//   pulse   { every s, decay, level } chord-root heartbeat (tempo without drums)
export const BED_SR = 22050;
const BED_VERSION = 1; // bump to invalidate cached bed wavs after a synthesis change
const hz = (...midi) => midi.map((m) => 440 * 2 ** ((m - 69) / 12));
const LEVELS5 = [0.32, 0.26, 0.2, 0.12, 0.08];
const HARM3 = [[1, 1], [2, 0.28], [3, 0.08]];

export const BEDS = {
  // the original pad: Dmaj9 ⇄ Bm9 breathing over 24 s (same math as the old aevalsrc pad)
  drift: {
    loop: 24, morph: 'breathe', detune: 0.125, trem: [0.12, 8],
    chords: [[73.42, 110.0, 185.0, 277.18, 329.63], [61.74, 92.5, 146.83, 220.0, 277.18]],
  },
  // C major, slow four-chord walk (Cmaj9 – Am9 – Fmaj9 – G6/9), no rhythm at all
  harbor: {
    loop: 32, morph: 3, detune: 0.0625, trem: [0.08, 16],
    chords: [hz(36, 43, 52, 59, 62), hz(33, 45, 52, 55, 59), hz(29, 41, 48, 57, 64), hz(31, 43, 50, 59, 64)],
  },
  // A minor (Am9 – Fmaj7 – Cmaj7 – Em7) with a soft eighth-note arpeggio, 60 bpm feel
  lantern: {
    loop: 32, morph: 2, detune: 0.09375, trem: [0.06, 8], levels: [0.3, 0.24, 0.17, 0.1, 0.06],
    chords: [hz(45, 52, 60, 64, 71), hz(41, 48, 57, 64, 69), hz(36, 43, 52, 59, 64), hz(40, 47, 55, 62, 67)],
    plucks: { step: 0.5, decay: 0.55, level: 0.07, pattern: [[0, 2, 0], [3, 3, 0], [5, 4, 0], [6, 3, 0], [10, 2, 0], [13, 4, 0]] },
  },
  // E♭ lydian float (Ebmaj9 ⇄ Abmaj7), airy: wide detune + a slow upper-partial swell
  orbit: {
    loop: 24, morph: 'breathe', detune: 0.25, trem: [0.1, 12], sweep: [0.8, 24],
    harm: [[1, 1], [2, 0.3], [3, 0.12], [4, 0.05]],
    chords: [hz(39, 46, 55, 62, 65), hz(32, 44, 51, 60, 67)],
  },
  // G minor (Gm9 – Ebmaj7 – Bbmaj7 – Fsus2) over a soft root heartbeat at 75 bpm
  circuit: {
    loop: 32, morph: 1.5, detune: 0.0625, trem: [0.05, 16], levels: [0.28, 0.22, 0.16, 0.1, 0.06],
    chords: [hz(43, 50, 58, 62, 69), hz(39, 46, 55, 62, 67), hz(34, 46, 53, 57, 62), hz(41, 48, 55, 60, 65)],
    pulse: { every: 0.8, decay: 0.22, level: 0.16 },
  },
  // F major (Fadd9 – Dm7 – Bbmaj7 – Csus4) with sparse pentatonic bells
  dawn: {
    loop: 32, morph: 3, detune: 0.09375, trem: [0.07, 8],
    chords: [hz(41, 48, 55, 57, 60), hz(38, 45, 53, 57, 60), hz(34, 46, 53, 57, 62), hz(36, 43, 53, 55, 60)],
    bells: {
      decay: 1.6, level: 0.06, partials: [[1, 1, 1], [2.76, 0.18, 2.2], [5.4, 0.05, 3.5]],
      notes: [[1.0, 65], [3.5, 69], [6.25, 72], [9.5, 67], [12.5, 74], [15.0, 69], [19.75, 72], [22.0, 65], [26.5, 67], [29.25, 69]]
        .map(([t, m]) => [t, hz(m)[0]]),
    },
  },
  // D open fifths drone, the colour tone drifting between F#4 and B3 — the most minimal
  still: {
    loop: 24, morph: 'breathe', detune: 0.125, trem: [0.14, 12], levels: [0.32, 0.28, 0.18, 0.12, 0.07],
    chords: [hz(38, 45, 52, 57, 66), hz(38, 45, 52, 59, 64)],
  },
};
export const BED_NAMES = Object.keys(BEDS);

const TAU = 2 * Math.PI;
const mod = (x, m) => ((x % m) + m) % m;
const panGains = (p) => [Math.cos(((p + 1) * Math.PI) / 4), Math.sin(((p + 1) * Math.PI) / 4)];

// chord windows: periodic in the loop and summing to 1 at every t
function chordWindows(def, t) {
  const K = def.chords.length;
  if (def.morph === 'breathe') {
    const wA = 0.5 + 0.5 * Math.cos((TAU * t) / def.loop); // 1 → 0 → 1 over the loop
    return K === 1 ? [1] : [wA, 1 - wA];
  }
  const S = def.loop / K;
  const X = Math.min(def.morph, S / 2);
  return def.chords.map((_, k) => {
    // local time with the fade-in centred on the step start: [0, X] rise, [X, S] hold,
    // [S, S+X] fall (= the next chord's rise), else 0
    const u = mod(t - k * S + X / 2, def.loop);
    if (u < X) return 0.5 - 0.5 * Math.cos((Math.PI * u) / X);
    if (u < S) return 1;
    if (u < S + X) return 0.5 + 0.5 * Math.cos((Math.PI * (u - S)) / X);
    return 0;
  });
}

// everything frequency-dependent, snapped and precomputed once per bed
function prepare(def) {
  const L = def.loop;
  const snap = (f) => Math.max(1, Math.round(f * L)) / L;
  const levels = def.levels ?? LEVELS5;
  const harm = def.harm ?? HARM3;
  const det = def.detune ?? 0;
  const partials = [];
  def.chords.forEach((notes, c) => notes.forEach((f, n) => harm.forEach(([k, a], h) => partials.push({
    c, h, amp: levels[n] * a, fL: snap(f * k), fR: snap(f * k + det * k),
  }))));
  const events = []; // percussive notes: { t0, f, decay, amp, pan, partials }
  const K = def.chords.length;
  if (def.plucks) {
    const P = def.plucks;
    const steps = Math.round(L / K / P.step);
    def.chords.forEach((notes, c) => P.pattern.forEach(([s, n, oct], j) => {
      if (s >= steps) return;
      events.push({
        t0: c * (L / K) + s * P.step, f: snap(notes[n] * 2 ** (oct ?? 0)), decay: P.decay, amp: P.level,
        pan: [-0.5, 0.4, -0.2, 0.55, 0.1, -0.45][j % 6], partials: [[1, 1, 1], [2, 0.22, 1.8]],
      });
    }));
  }
  if (def.pulse) {
    const P = def.pulse;
    const n = Math.round(L / P.every);
    for (let s = 0; s < n; s++) {
      const t0 = s * P.every;
      const c = Math.min(K - 1, Math.floor((t0 + 1e-9) / (L / K)));
      events.push({
        t0, f: snap(def.chords[c][0] * 2), decay: P.decay, amp: P.level * (s % 2 ? 0.7 : 1), pan: 0,
        partials: [[1, 1, 1], [2, 0.15, 2]],
      });
    }
  }
  if (def.bells) {
    const B = def.bells;
    B.notes.forEach(([t0, f], j) => events.push({
      t0, f, decay: B.decay, amp: B.level, pan: [-0.6, 0.5, -0.1, 0.65, -0.35, 0.2][j % 6], partials: B.partials,
    }));
  }
  for (const e of events) {
    e.parts = e.partials.map(([r, a, dm]) => ({ f: snap(e.f * r), a, dm }));
    [e.gL, e.gR] = panGains(e.pan);
  }
  return { def, partials, events };
}

// one stereo sample at time t (seconds) — the whole bed is this function
function sampleAt(prep, t) {
  const { def, partials, events } = prep;
  const L = def.loop;
  const w = chordWindows(def, t);
  const trem = def.trem ? 1 - def.trem[0] + def.trem[0] * Math.sin((TAU * t) / def.trem[1]) : 1;
  const sweep = def.sweep ? 0.5 - 0.5 * Math.cos((TAU * t) / def.sweep[1]) : 0;
  let l = 0;
  let r = 0;
  for (const p of partials) {
    const wc = w[p.c];
    if (wc === 0) continue;
    // sweep: upper partials (h ≥ 1) swell from (1 - depth) to 1 over the sweep period
    const a = p.amp * wc * (p.h > 0 && def.sweep ? 1 - def.sweep[0] + def.sweep[0] * sweep : 1);
    l += a * Math.sin(TAU * p.fL * t);
    r += a * Math.sin(TAU * p.fR * t);
  }
  l *= trem;
  r *= trem;
  for (const e of events) {
    const tau = mod(t - e.t0, L); // periodic: a note near the loop end rings into the start
    const env0 = (1 - Math.exp(-tau / 0.006)) * Math.exp(-tau / e.decay);
    if (env0 < 1e-5 && tau > 0.05) continue;
    let s = 0;
    for (const q of e.parts) s += q.a * Math.exp((-tau * (q.dm - 1)) / e.decay) * Math.sin(TAU * q.f * t);
    s *= e.amp * env0;
    l += s * e.gL;
    r += s * e.gR;
  }
  return [l, r];
}

export function bedSample(def, t) {
  return sampleAt(prepare(def), t);
}

// whole loop → { sr, L: Float32Array, R: Float32Array }, peak-normalised to -1 dBFS
export function synthBed(def, sr = BED_SR) {
  const prep = prepare(def);
  const n = Math.round(def.loop * sr);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const [l, r] = sampleAt(prep, i / sr);
    L[i] = l;
    R[i] = r;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
  }
  const g = peak > 0 ? 10 ** (-1 / 20) / peak : 1;
  for (let i = 0; i < n; i++) {
    L[i] *= g;
    R[i] *= g;
  }
  return { sr, L, R };
}

// 16-bit PCM stereo wav
export function wavBuffer({ sr, L, R }) {
  const n = L.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  const q = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32767)));
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(q(L[i]), 44 + i * 4);
    buf.writeInt16LE(q(R[i]), 46 + i * 4);
  }
  return buf;
}

// small stable hash of the definition → cache key (a changed bed never reuses an old wav)
function defHash(name) {
  const s = `${BED_VERSION}:${name}:${JSON.stringify(BEDS[name])}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

// cached wav for a bed: `<dir>/<name>-<hash>.wav` (dir relative to the cwd — make.mjs runs
// from tech-render/, so this stays out/beds/… and never carries a space-laden absolute path)
export function ensureBed(name, dir = path.join('out', 'beds')) {
  if (!BEDS[name]) throw new Error(`unknown music bed "${name}" (${BED_NAMES.join(' | ')})`);
  const file = path.join(dir, `${name}-${defHash(name)}.wav`).split(path.sep).join('/');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, wavBuffer(synthBed(BEDS[name])));
  }
  return file;
}

// ---------- CLI
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.includes('--beds')) {
    for (const name of BED_NAMES) {
      const t0 = Date.now();
      const f = ensureBed(name, path.join(HERE, 'out', 'beds'));
      console.log(`[make-sfx] bed ${name}: ${f} (${Date.now() - t0} ms)`);
    }
  } else {
    makeSfx();
  }
}
