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
  assert.equal(A.loudnormMeasureFilter(), 'loudnorm=I=-14:TP=-1:LRA=11:print_format=json');
  assert.deepEqual(A.LOUDNESS, { I: -14, TP: -1, LRA: 11 });
});

test('apply filter = pass 2: measured values fed back, linear', () => {
  const f = A.loudnormApplyFilter({ i: -16.456, tp: -1.81, lra: 1.9, thresh: -26.7, offset: 0.19 });
  assert.equal(f,
    'loudnorm=I=-14:TP=-1:LRA=11:measured_I=-16.46:measured_TP=-1.81:measured_LRA=1.90:' +
    'measured_thresh=-26.70:offset=0.19:linear=true:print_format=json');
});

test('loudnessPlan: gain to target; pre-limit only when true peaks would pass TP', () => {
  const quietPeaky = A.loudnessPlan({ i: -17, tp: -1 });
  assert.equal(quietPeaky.gainDb, 3);
  assert.equal(quietPeaky.prelimit, true); // -1 + 3 = +2 dBTP > -1
  assert.equal(quietPeaky.ceilingDb, -2);
  assert.ok(Math.abs(quietPeaky.ceiling - 0.7943) < 1e-3);

  const headroom = A.loudnessPlan({ i: -20, tp: -9 });
  assert.equal(headroom.gainDb, 6);
  assert.equal(headroom.prelimit, false); // -9 + 6 = -3 dBTP — linear gain fits

  const loud = A.loudnessPlan({ i: -10, tp: 0.5 });
  assert.equal(loud.gainDb, -4);
  assert.equal(loud.prelimit, false); // turning down never needs a limiter

  assert.equal(A.loudnessPlan({ i: -70, tp: -90 }).skip, true); // silence
  assert.equal(A.loudnessPlan({ i: null, tp: null }).skip, true);
});

test('prelimitFilter: gain, then a delay-compensated limiter at the ceiling', () => {
  const f = A.prelimitFilter(A.loudnessPlan({ i: -17, tp: -1 }));
  assert.match(f, /^volume=3\.00dB,apad=pad_dur=0\.005,alimiter=limit=0\.7943:level=0:/);
  assert.match(f, /atrim=start=0\.005,asetpts=PTS-STARTPTS$/);
});
