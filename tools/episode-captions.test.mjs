// Run: node --test tools/   (or npm test at the repo root)
// Caption track from the exact narration + TTS word timings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCues, buildSrt, timeTokens, wrapLines, srtTime, MAX_LINE, MAX_CUE_MS } from './episode-captions.mjs';
import { timelineFromDurations } from './episode-timeline.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SPEC = JSON.parse(fs.readFileSync(path.join(ROOT, 'tech-render/specs/2026-12-24-why-is-my-query-slow.json'), 'utf8'));

// TTS-like word boundaries: punctuation stripped, "N+1" split in two, numbers spelled out
// (edge-tts reports what it spoke, which is not always the script's token)
function ttsWords(text, msPerWord) {
  return text.split(/\s+/).filter(Boolean)
    .flatMap((w) => (/^\d+[.,]?$/.test(w) ? ['four', 'thousand', 'ninety-six'] : w.split('+')))
    .map((w) => w.replace(/[^\w'-]/g, '')).filter(Boolean)
    .map((w, k) => ({ w, s: k * msPerWord, d: msPerWord - 40 }));
}
function fakeTimeline(spec, msPerWord = 330) {
  const dur = spec.beats.map((b, i) => { const words = ttsWords(b.text, msPerWord); return { i, ms: words.length * msPerWord, words }; });
  return timelineFromDurations(spec, dur);
}
const tokens = (s) => s.split(/\s+/).filter(Boolean);

test('captions: the text is the narration, word for word, in order', () => {
  const tl = fakeTimeline(SPEC);
  const cues = buildCues({ spec: SPEC, beats: tl.beats });
  assert.deepEqual(tokens(cues.map((c) => c.lines.join(' ')).join(' ')), tokens(SPEC.beats.map((b) => b.text).join(' ')));
});

test('captions: <= 2 lines of <= 42 chars, <= 7 s, ascending, never overlapping', () => {
  for (const msPerWord of [250, 330, 520]) {
    const tl = fakeTimeline(SPEC, msPerWord);
    const cues = buildCues({ spec: SPEC, beats: tl.beats });
    let prevEnd = 0;
    for (const c of cues) {
      assert.ok(c.lines.length >= 1 && c.lines.length <= 2, JSON.stringify(c));
      for (const l of c.lines) assert.ok(l.length <= MAX_LINE, `${l.length}: ${l}`);
      assert.ok(c.endMs > c.startMs);
      assert.ok(c.endMs - c.startMs <= MAX_CUE_MS, JSON.stringify(c));
      assert.ok(c.startMs >= prevEnd, 'overlap at ' + c.startMs);
      prevEnd = c.endMs;
    }
  }
});

test('captions: a cue starts when its first word is spoken', () => {
  const tl = fakeTimeline(SPEC);
  const cues = buildCues({ spec: SPEC, beats: tl.beats });
  assert.equal(cues[0].startMs, tl.beats[0].startMs + tl.beats[0].words[0].s);
  // every beat opens a new cue at its own start
  for (const b of tl.beats) assert.ok(cues.some((c) => c.startMs === b.startMs), 'beat at ' + b.startMs);
});

test('captions: cues break at sentence ends and clause punctuation', () => {
  const tl = fakeTimeline(SPEC);
  const cues = buildCues({ spec: SPEC, beats: tl.beats });
  // the first beat is one sentence of 72 chars: one cue, two lines, split after the comma or evenly
  assert.deepEqual(cues[0].lines, ['It is Friday night, and one database', 'query is making a whole app crawl.']);
  const midSentence = cues.filter((c) => !/[.!?,;:—–"')]$/.test(c.lines[c.lines.length - 1]));
  assert.ok(midSentence.length / cues.length < 0.25, `${midSentence.length}/${cues.length} cues end mid-clause`);
});

test('captions: a sentence too long for one cue splits evenly (no orphan tail)', () => {
  const text = 'Right now millions of developers run SSH without ever seeing the mathematical handshake underneath.';
  const words = tokens(text).map((w, k) => ({ w: w.replace(/\W/g, ''), s: k * 330, d: 280 }));
  const cues = buildCues({ spec: { beats: [{ text }] }, beats: [{ startMs: 0, ms: words.length * 330, words }] });
  assert.equal(cues.length, 2);
  const lens = cues.map((c) => c.lines.join(' ').length);
  assert.ok(Math.min(...lens) >= 35, String(lens));
  // a short sentence shares a cue with the next one when both fit
  const t2 = 'It works. Then the planner picks the index for you.';
  const w2 = tokens(t2).map((w, k) => ({ w: w.replace(/\W/g, ''), s: k * 330, d: 280 }));
  const c2 = buildCues({ spec: { beats: [{ text: t2 }] }, beats: [{ startMs: 0, ms: w2.length * 330, words: w2 }] });
  assert.equal(c2.length, 1);
});

test('timeTokens: a token TTS said differently is timed between its neighbours', () => {
  const words = [{ w: 'user', s: 0, d: 200 }, { w: 'forty', s: 300, d: 200 }, { w: 'two', s: 600, d: 200 }, { w: 'opens', s: 900, d: 200 }];
  const t = timeTokens('user 42 opens', words, 1100);
  assert.deepEqual(t.map((x) => x.t), ['user', '42', 'opens']);
  assert.equal(t[0].s, 0);
  assert.equal(t[2].s, 900);
  assert.ok(t[1].s >= 200 && t[1].e <= 900, JSON.stringify(t[1]));
});

test('timeTokens: split TTS words fold back into one token ("N+1")', () => {
  const words = [{ w: 'the', s: 0, d: 100 }, { w: 'N', s: 150, d: 100 }, { w: '1', s: 300, d: 100 }, { w: 'problem', s: 450, d: 300 }];
  const t = timeTokens('the N+1 problem.', words, 750);
  assert.deepEqual(t.map((x) => [x.t, x.s, x.e]), [['the', 0, 100], ['N+1', 150, 400], ['problem.', 450, 750]]);
});

test('captions: a long unpunctuated beat is cut into <= 7 s cues', () => {
  const text = Array.from({ length: 60 }, (_, i) => 'word' + i).join(' ');
  const spec = { beats: [{ text }] };
  const words = tokens(text).map((w, k) => ({ w, s: k * 600, d: 500 }));
  const cues = buildCues({ spec, beats: [{ startMs: 300, ms: 36000, words }] });
  assert.ok(cues.length >= 6);
  for (const c of cues) assert.ok(c.endMs - c.startMs <= MAX_CUE_MS && c.lines.every((l) => l.length <= MAX_LINE));
  assert.deepEqual(tokens(cues.map((c) => c.lines.join(' ')).join(' ')), tokens(text));
});

test('captions: no words from TTS → whole beat spread over its duration', () => {
  const spec = { beats: [{ text: 'Short line here.' }] };
  const cues = buildCues({ spec, beats: [{ startMs: 1000, ms: 2000, words: [] }] });
  assert.equal(cues.length, 1);
  assert.equal(cues[0].startMs, 1000);
  assert.ok(cues[0].endMs >= 3000);
});

test('wrapLines: one line when it fits, balanced two lines otherwise, null when impossible', () => {
  assert.deepEqual(wrapLines(['short', 'line']), ['short line']);
  const two = wrapLines(tokens('The app sends one simple query: every order where the user id is forty-two.'));
  assert.equal(two.length, 2);
  assert.ok(two.every((l) => l.length <= MAX_LINE));
  assert.equal(wrapLines(tokens('x'.repeat(30) + ' ' + 'y'.repeat(30) + ' ' + 'z'.repeat(30))), null);
});

test('SRT: numbered blocks with HH:MM:SS,mmm timestamps', () => {
  const tl = fakeTimeline(SPEC);
  const srt = buildSrt({ spec: SPEC, beats: tl.beats });
  const blocks = srt.trim().split(/\n\n/);
  blocks.forEach((b, i) => {
    const [n, times, ...lines] = b.split('\n');
    assert.equal(n, String(i + 1));
    assert.match(times, /^\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}$/);
    assert.ok(lines.length >= 1 && lines.length <= 2);
  });
  assert.equal(srtTime(3723456), '01:02:03,456');
  assert.equal(srtTime(0), '00:00:00,000');
});
