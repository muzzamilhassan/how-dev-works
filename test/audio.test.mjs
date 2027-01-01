// tech-render/audio.mjs — pure parts of the audio path: loudness mastering arguments,
// narration pacing, music bed selection. (The ffmpeg runs themselves are exercised by
// `node make.mjs <spec> --audio-only`, which needs network for edge-tts.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';

const A = await import(pathToFileURL(path.join(ROOT, 'tech-render', 'audio.mjs')).href);

// ---------- loudness
const PASS1_STDERR = `[Parsed_loudnorm_0 @ 0000021]
{
	"input_i" : "-16.46",
	"input_tp" : "-1.81",
	"input_lra" : "1.90",
	"input_thresh" : "-26.70",
	"output_i" : "-14.19",
	"output_tp" : "-1.00",
	"output_lra" : "1.60",
	"output_thresh" : "-24.40",
	"normalization_type" : "dynamic",
	"target_offset" : "0.19"
}
[out#0/null @ 000002] video:0KiB audio:1KiB`;

test('parseLoudnorm reads the measurement JSON from ffmpeg stderr', () => {
  const m = A.parseLoudnorm(PASS1_STDERR);
  assert.equal(m.i, -16.46);
  assert.equal(m.tp, -1.81);
  assert.equal(m.lra, 1.9);
  assert.equal(m.thresh, -26.7);
  assert.equal(m.offset, 0.19);
  assert.equal(m.type, 'dynamic');
});

test('parseLoudnorm takes the LAST block and maps -inf to null', () => {
  const two = PASS1_STDERR.replace('"-16.46"', '"-30.00"') + '\n' + PASS1_STDERR.replace('"-1.81"', '"-inf"');
  const m = A.parseLoudnorm(two);
  assert.equal(m.i, -16.46);
  assert.equal(m.tp, null);
  assert.throws(() => A.parseLoudnorm('no json here'), /no measurement JSON/);
});

test('measure filter = pass 1 with the target and JSON output', () => {
  assert.equal(A.loudnormMeasureFilter(), 'loudnorm=I=-14:TP=-2:LRA=11:print_format=json');
  assert.deepEqual(A.LOUDNESS, { I: -14, TP: -2, LRA: 11 });
});

test('apply filter = pass 2: measured values fed back, linear', () => {
  const f = A.loudnormApplyFilter({ i: -16.456, tp: -1.81, lra: 1.9, thresh: -26.7, offset: 0.19 });
  assert.equal(f,
    'loudnorm=I=-14:TP=-2:LRA=11:measured_I=-16.46:measured_TP=-1.81:measured_LRA=1.90:' +
    'measured_thresh=-26.70:offset=0.19:linear=true:print_format=json');
});

test('loudnessPlan: gain to target; pre-limit only when true peaks would pass TP', () => {
  const quietPeaky = A.loudnessPlan({ i: -17, tp: -1 });
  assert.equal(quietPeaky.gainDb, 3);
  assert.equal(quietPeaky.prelimit, true); // -1 + 3 = +2 dBTP > -2
  assert.equal(quietPeaky.ceilingDb, -3);
  assert.ok(Math.abs(quietPeaky.ceiling - 0.7079) < 1e-3);

  const headroom = A.loudnessPlan({ i: -20, tp: -9 });
  assert.equal(headroom.gainDb, 6);
  assert.equal(headroom.prelimit, false); // -9 + 6 = -3 dBTP — under -2, linear gain fits

  const loud = A.loudnessPlan({ i: -10, tp: 0.5 });
  assert.equal(loud.gainDb, -4);
  assert.equal(loud.prelimit, false); // turning down never needs a limiter

  assert.equal(A.loudnessPlan({ i: -70, tp: -90 }).skip, true); // silence
  assert.equal(A.loudnessPlan({ i: null, tp: null }).skip, true);
});

test('prelimitFilter: gain, then a delay-compensated limiter at the ceiling', () => {
  const f = A.prelimitFilter(A.loudnessPlan({ i: -17, tp: -1 }));
  assert.match(f, /^volume=3\.00dB,apad=pad_dur=0\.005,alimiter=limit=0\.7079:level=0:/);
  assert.match(f, /atrim=start=0\.005,asetpts=PTS-STARTPTS$/);
});

// ---------- pacing
const paceSpec = () => ({
  beats: [
    { text: 'A request leaves the browser.' },
    { text: 'What does the server check first?' },
    { text: 'It counts the rows.' },
    { text: 'Then the panel goes away.' },
    { text: 'A new chapter starts here.' },
    { text: 'And it ends.' },
  ],
  chapters: [{ beat: 0, label: 'ONE' }, { beat: 4, label: 'TWO' }],
  counters: [{ id: 'c', beat: 2 }],
  panels: [{ id: 'p', beat: 0, until: 4 }, { id: 'q', beat: 1, until: 3 }],
});

test('beatGapMs: chapter > exit > question/reveal > normal', () => {
  const s = paceSpec();
  assert.deepEqual(s.beats.map((_, i) => A.beatGapMs(s, i)), [300, 500, 400, 800, 300, 300]);
  // beat 2 reveals a counter AND precedes an exit: the exit (400) wins only because the
  // rule order says so — both are longer than normal
  assert.equal(A.PACING.normalMs, 300);
});

test('beatGapMs: a reveal or a question alone lands for landMs; quotes after "?" count', () => {
  const s = { beats: [{ text: 'He asked, "why?"' }, { text: 'Look.' }, { text: 'Done.' }], compares: [{ beat: 1 }] };
  assert.deepEqual([0, 1, 2].map((i) => A.beatGapMs(s, i)), [500, 500, 300]);
});

test('beatGapMs: spec.gapMs sets the normal gap and never shortens the long rules', () => {
  const s = { ...paceSpec(), gapMs: 450 };
  assert.deepEqual(s.beats.map((_, i) => A.beatGapMs(s, i)), [450, 500, 450, 800, 450, 450]);
  const wide = { ...paceSpec(), gapMs: 1000 };
  assert.ok(wide.beats.every((_, i) => A.beatGapMs(wide, i) === 1000));
});

test('buildTimeline: startMs = lead + cumulative (ms + gap); totalMs ends after the last gap', () => {
  const s = paceSpec();
  const dur = s.beats.map((_, i) => ({ i, ms: 1000, words: [{ w: 'x', s: 0, d: 100 }] }));
  const { beats, totalMs } = A.buildTimeline(s, dur);
  assert.deepEqual(beats.map((b) => b.startMs), [300, 1600, 3100, 4500, 6300, 7600]);
  assert.equal(totalMs, 7600 + 1000 + 300);
  assert.deepEqual(beats[0].words, dur[0].words);
  assert.equal(A.buildTimeline({ ...s, leadMs: 0 }, dur).beats[0].startMs, 0);
});

// ---------- music beds
const S = await import(pathToFileURL(path.join(ROOT, 'tech-render', 'make-sfx.mjs')).href);

test('bed library: 5-8 beds, all loops whole seconds, every one seamless by construction', () => {
  assert.ok(S.BED_NAMES.length >= 5 && S.BED_NAMES.length <= 8, `${S.BED_NAMES.length} beds`);
  for (const name of S.BED_NAMES) {
    const def = S.BEDS[name];
    assert.ok(Number.isInteger(def.loop) && def.loop >= 16, `${name}: loop ${def.loop}`);
    // sample t and t + loop must be the same signal (snapped frequencies, periodic envelopes)
    for (const t of [0, 0.37, 5.5, def.loop / 2 + 0.01, def.loop - 0.004]) {
      const [l0, r0] = S.bedSample(def, t);
      const [l1, r1] = S.bedSample(def, t + def.loop);
      assert.ok(Math.abs(l0 - l1) < 1e-6 && Math.abs(r0 - r1) < 1e-6, `${name} not periodic at t=${t}`);
    }
    // …and continuous across the seam: the step from the last sample into sample 0 is no
    // bigger than a normal sample-to-sample step
    const dt = 1 / S.BED_SR;
    const [a] = S.bedSample(def, def.loop - dt);
    const [b] = S.bedSample(def, 0);
    const [c] = S.bedSample(def, dt);
    assert.ok(Math.abs(b - a) < 4 * Math.abs(c - b) + 1e-3, `${name}: seam jump ${Math.abs(b - a)}`);
  }
});

test('synthBed: deterministic, peak-normalised to -1 dBFS, stereo of loop*sr samples', () => {
  const def = { ...S.BEDS.drift, loop: 2 }; // short loop keeps the test fast
  const x = S.synthBed(def, 8000);
  const y = S.synthBed(def, 8000);
  assert.equal(x.L.length, 16000);
  assert.deepEqual(x.L, y.L);
  let peak = 0;
  for (let i = 0; i < x.L.length; i++) peak = Math.max(peak, Math.abs(x.L[i]), Math.abs(x.R[i]));
  assert.ok(Math.abs(peak - 10 ** (-1 / 20)) < 1e-4, `peak ${peak}`);
  const wav = S.wavBuffer(x);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.length, 44 + 16000 * 4);
});

test('pickBeds: deterministic per id, two different beds, spread across the library', () => {
  const names = S.BED_NAMES;
  assert.deepEqual(A.pickBeds('ep-1', names), A.pickBeds('ep-1', names));
  const seen = new Set();
  for (let k = 0; k < 200; k++) {
    const [a, b] = A.pickBeds(`2026-12-${k}-topic`, names);
    assert.notEqual(a, b);
    assert.ok(names.includes(a) && names.includes(b));
    seen.add(a);
  }
  assert.equal(seen.size, names.length); // every bed gets used by some episode
  assert.deepEqual(A.pickBeds('x', ['solo']), ['solo', 'solo']);
  assert.equal(A.hash32('abc'), 0x1a47e90b); // FNV-1a reference value
});

test('bedPlan: one bed without chapters; alternates at chapter starts ≥ minSegS apart', () => {
  const beats = Array.from({ length: 10 }, (_, i) => ({ startMs: i * 10000, ms: 9000 }));
  const [a, b] = A.pickBeds('plan-test', S.BED_NAMES);
  assert.deepEqual(A.bedPlan({ id: 'plan-test' }, beats, 100, S.BED_NAMES), [{ bed: a, startS: 0, endS: 100 }]);
  const spec = { id: 'plan-test', chapters: [{ beat: 0 }, { beat: 3 }, { beat: 4 }, { beat: 6 }, { beat: 9 }] };
  // beat 4 (40 s) is only 10 s after the switch at 30 s; beat 9 (90 s) leaves < 20 s → both kept as is
  assert.deepEqual(A.bedPlan(spec, beats, 100, S.BED_NAMES), [
    { bed: a, startS: 0, endS: 30 },
    { bed: b, startS: 30, endS: 60 },
    { bed: a, startS: 60, endS: 100 },
  ]);
});

test('mixGraph: one looped input per segment, equal-power crossfades that line up', () => {
  const music = [
    { file: 'out/beds/a.wav', startS: 0, endS: 30, gainDb: 1 },
    { file: 'out/beds/b.wav', startS: 30, endS: 60, gainDb: -0.5 },
  ];
  const ins = A.mixInputs({ narration: 'n.wav', music, kinds: ['pop'] });
  assert.deepEqual(ins, ['-i', 'n.wav', '-stream_loop', '-1', '-i', 'out/beds/a.wav',
    '-stream_loop', '-1', '-i', 'out/beds/b.wav', '-i', 'sfx/pop.flac']);
  const { graph } = A.mixGraph({ durS: 60, music, events: [{ ms: 1000, kind: 'pop' }] });
  const x = A.LEVELS.bedXfadeS;
  const lead = A.LEVELS.bedXfadeLeadS;
  // segment 0 fades out over [30 - lead, 30 - lead + x]; segment 1 fades in over the same span
  assert.match(graph, new RegExp(`\\[1:a\\][^;]*atrim=0:${(30 - lead + x).toFixed(3)},[^;]*volume=1\\.00dB,afade=t=out:st=${(30 - lead).toFixed(3)}:d=${x}:curve=qsin\\[m0\\]`));
  assert.match(graph, new RegExp(`\\[2:a\\][^;]*volume=-0\\.50dB,afade=t=in:st=0:d=${x}:curve=qsin,adelay=${(30 - lead) * 1000}\\|${(30 - lead) * 1000}\\[m1\\]`));
  assert.match(graph, /\[m0\]\[m1\]amix=inputs=2:normalize=0:duration=longest,atrim=0:60\.000/);
  assert.match(graph, /\[bed\]\[key\]sidechaincompress=/); // still ducked under the voice
  assert.match(graph, /\[3:a\][^;]*volume=-20dB,asplit=1\[pop0\]/); // SFX inputs follow the beds
  assert.throws(() => A.mixGraph({ durS: 10, music: [], events: [] }), /segment list/);
  assert.doesNotMatch(A.mixGraph({ durS: 10, music: false, events: [] }).graph, /sidechain/);
});

// ---------- Urdu lane: music duck envelope
const D = await import(pathToFileURL(path.join(ROOT, 'urdu-render', 'duck.mjs')).href);

test('urdu duckKeyframes: dips before the voice, holds through short pauses, recovers in real ones', () => {
  const scenes = [
    { start: 0, dur: 4, audio: 'a1.mp3', voiceMs: 3300 }, // cold open speaks from t=0
    { start: 4, dur: 3, audio: 'a2.mp3', voiceMs: 2300 }, // 0.7 s pause → stays ducked
    { start: 7, dur: 2.6, audio: null }, // title sting: music up
    { start: 9.6, dur: 4, audio: 'a3.mp3', voiceMs: 3000 },
  ];
  const { t, v } = D.duckKeyframes(scenes);
  const { high, low, attackS, releaseS } = D.DUCK;
  assert.deepEqual(t, [0, 6.3, 6.3 + releaseS, 9.6 - attackS, 9.6, 12.6, 12.6 + releaseS].map((x) => Math.round(x * 1000) / 1000));
  assert.deepEqual(v, [low, low, high, high, low, low, high]);
  for (let k = 1; k < t.length; k++) assert.ok(t[k] > t[k - 1], 'strictly increasing');
});

test('urdu duckKeyframes: no narration → flat full level (still a valid 2-point curve)', () => {
  const { t, v } = D.duckKeyframes([{ start: 0, dur: 3, audio: null }]);
  assert.deepEqual(t, [0, 1]);
  assert.deepEqual(v, [D.DUCK.high, D.DUCK.high]);
  const late = D.duckKeyframes([{ start: 2, dur: 3, audio: 'x.mp3', voiceMs: 1000 }]);
  assert.deepEqual(late.v, [D.DUCK.high, D.DUCK.high, D.DUCK.low, D.DUCK.low, D.DUCK.high]);
  assert.equal(late.t[1], 2 - D.DUCK.attackS);
});

test('beatGapMs (flow): close inside a scene, longer at a new scene, longest at a new concept', () => {
  const s = { kind: 'flow', beats: ['Intro.', 'One.', 'Two?', 'Three.', 'Four.', 'Five.'].map((text) => ({ text })),
    concepts: [{ b: 1, scenes: [{ b: 1 }, { b: 4 }] }, { b: 5, scenes: [{ b: 5 }] }] };
  assert.deepEqual(s.beats.map((_, i) => A.beatGapMs(s, i)), [800, 180, 500, 550, 800, 300]);
  assert.equal(A.beatGapMs({ ...s, kind: 'flow-short' }, 1), 140);
});
