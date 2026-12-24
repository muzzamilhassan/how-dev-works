// Music ducking for the Urdu documentary — the bed dips under the narration and comes
// back up in real pauses (cold-open gap, title sting, end card).
//
// Remotion mixes this lane's audio itself (DocShort.tsx: <Audio music loop volume={f => …}>),
// so instead of an ffmpeg sidechain the duck is a volume envelope computed here from the
// timeline we already know: every scene's narration starts at scene.start and lasts
// scene.voiceMs. Knowing the future lets the music dip slightly BEFORE the voice comes in
// (a sidechain can only react after it).
//
//   duckKeyframes(scenes, opts) → { t: [seconds…], v: [volume…] }  strictly increasing t,
//   fed to Remotion's interpolate() per frame (build-episode.mjs writes it into props.musicDuck)
export const DUCK = {
  high: 0.16, // music alone (the lane's old constant level)
  low: 0.05, // under the voice: ≈ -10 dB from high
  attackS: 0.3, // dip starts this long before the voice
  releaseS: 0.8, // and recovers over this long after it stops
  mergeGapS: 1.4, // pauses shorter than this stay ducked (no pumping between sentences)
};

// speech intervals [{ a, b }] in seconds from the scene list (scenes without audio skipped)
export function speechIntervals(scenes) {
  return (scenes || [])
    .filter((s) => s && s.audio && Number(s.voiceMs) > 0)
    .map((s) => ({ a: Number(s.start), b: Number(s.start) + Number(s.voiceMs) / 1000 }))
    .sort((x, y) => x.a - y.a);
}

export function mergeIntervals(iv, gapS) {
  const out = [];
  for (const x of iv) {
    const last = out[out.length - 1];
    if (last && x.a - last.b < gapS) last.b = Math.max(last.b, x.b);
    else out.push({ ...x });
  }
  return out;
}

export function duckKeyframes(scenes, opts = {}) {
  const o = { ...DUCK, ...opts };
  const iv = mergeIntervals(speechIntervals(scenes), o.mergeGapS);
  const t = [];
  const v = [];
  const add = (time, vol) => {
    const tt = Math.max(0, time);
    // strictly increasing (interpolate() requires it): a point at/behind the last is dropped
    // — e.g. the pre-dip of a voice that starts at t ≈ 0, where the bed already starts low
    if (t.length && tt <= t[t.length - 1]) return;
    t.push(Math.round(tt * 1000) / 1000);
    v.push(vol);
  };
  add(0, iv.length && iv[0].a - o.attackS <= 0 ? o.low : o.high);
  for (const { a, b } of iv) {
    add(a - o.attackS, o.high);
    add(a, o.low);
    add(b, o.low);
    add(b + o.releaseS, o.high);
  }
  if (t.length < 2) {
    t.push(t[0] + 1);
    v.push(v[0]);
  }
  return { t, v };
}
