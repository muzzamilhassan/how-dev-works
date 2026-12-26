// tech-render/short-slice.mjs — which 35–60 s of a diagram episode becomes its vertical Short,
// the audio cut graph and the diagram-source pick of publish-short (SHORT_SOURCE=diagram).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SHORT, chapterRanges, layoutRuns, pickChapter, pickDiagramSource, planShortSlice, shortMeta, sliceAudioGraph,
} from '../tech-render/short-slice.mjs';
import { buildTimeline } from '../tech-render/audio.mjs';
import { ROOT, readJson } from './helpers.mjs';

// a synthetic episode: hook chapter 0–3, a sparse mechanism 4–15, a busy mechanism 16–30, a
// recap 31–35 (with takeaways). Every beat 4 s of speech.
function episode({ busy = 6, beatMs = 4000, recapBusy = 0 } = {}) {
  const n = 36;
  const beats = Array.from({ length: n }, (_, i) => ({ text: `Line ${i} says something plain.` }));
  const panels = [];
  const add = (beat, k) => panels.push({ id: `p${beat}-${k}`, beat, x: 100 + k * 400, y: 300, w: 300, h: 100, title: 'X' });
  add(0, 0);
  add(5, 0);
  for (let k = 0; k < busy; k++) add(16 + k * 2, k % 4);
  for (let k = 0; k < recapBusy; k++) add(32, k % 4);
  const spec = {
    id: 'ep', title: 'How Things Work', scenes: true,
    chapters: [{ beat: 0, label: 'THE PROBLEM' }, { beat: 4, label: 'FIRST IDEA' }, { beat: 16, label: 'THE MACHINE' }, { beat: 31, label: 'RECAP' }],
    hook: { beat: 0, text: 'SELECT 1;' },
    takeaways: [{ t: 'a' }], takeawaysBeat: 35,
    panels, edges: [], beats,
  };
  const dur = beats.map((_, i) => ({ i, ms: beatMs, words: [{ w: 'Line', s: 0, d: 300 }] }));
  return { spec, beats: buildTimeline(spec, dur).beats };
}

test('chapters become beat ranges, clipped before the takeaways beat', () => {
  const { spec, beats } = episode();
  const cs = chapterRanges(spec, beats.length);
  assert.deepEqual(cs.map((c) => [c.a, c.e]), [[0, 3], [4, 15], [16, 30], [31, 34]]);
});

test('auto picks the most visual mechanism chapter — never the opening or the recap', () => {
  const { spec, beats } = episode({ recapBusy: 12 }); // the recap is the busiest: still skipped
  assert.equal(pickChapter(spec, beats.length).label, 'THE MACHINE');
  const p = planShortSlice(spec, beats);
  assert.equal(p.chapter.label, 'THE MACHINE');
  assert.equal(p.chapter.number, 3);
  // a sparser machine loses to the first idea only when it has fewer elements
  const sparse = episode({ busy: 0 });
  sparse.spec.panels.push({ id: 'q', beat: 6, x: 0, y: 0, w: 10, h: 10 }, { id: 'r', beat: 7, x: 0, y: 0, w: 10, h: 10 });
  assert.equal(pickChapter(sparse.spec, sparse.beats.length).label, 'FIRST IDEA');
});

test('the slice fits the 35–60 s budget, is whole beats, and is re-timed from 0', () => {
  const { spec, beats } = episode();
  const p = planShortSlice(spec, beats);
  assert.ok(p.totalMs >= SHORT.minMs && p.totalMs <= SHORT.maxMs, `total ${p.totalMs}`);
  assert.equal(p.underMin, false);
  // re-timed: first beat at 0, every beat at its segment's offset, in order, same lengths
  assert.equal(p.beats[0].startMs, 0);
  p.beats.forEach((b, k) => {
    assert.equal(b.i, k);
    assert.equal(b.ms, beats[b.src].ms);
    if (k) assert.ok(b.startMs > p.beats[k - 1].startMs + p.beats[k - 1].ms - 1);
  });
  // each segment = whole beats: starts exactly on a beat start, ends after its last word and
  // before the next beat's first word — never mid-beat, never into a neighbour
  let bi = 0;
  for (const s of p.segments) {
    const inSeg = p.beats.filter((b) => b.startMs >= s.startMs && b.startMs < s.endMs);
    assert.ok(inSeg.length >= 1);
    const first = beats[inSeg[0].src];
    const last = beats[inSeg[inSeg.length - 1].src];
    assert.equal(s.srcMs, first.startMs);
    const srcEnd = s.srcMs + (s.endMs - s.startMs);
    assert.ok(srcEnd >= last.startMs + last.ms, 'segment cuts the last word');
    const next = beats[inSeg[inSeg.length - 1].src + 1];
    if (next) assert.ok(srcEnd <= next.startMs, 'segment runs into the next beat');
    // within a segment the episode spacing is kept exactly
    for (const b of inSeg) assert.equal(b.startMs - s.startMs, beats[b.src].startMs - s.srcMs);
    bi += inSeg.length;
  }
  assert.equal(bi, p.beats.length);
  assert.equal(p.totalMs, p.segments.at(-1).endMs + SHORT.holdMs);
});

test('the hook line is prefixed when it fits, and the window ends on the chapter’s last beat', () => {
  const { spec, beats } = episode({ busy: 0 });
  // one element per machine beat: no window is busier than another, so the ending decides
  for (let b = 16; b <= 30; b++) spec.panels.push({ id: `m${b}`, beat: b, x: 100, y: 300, w: 300, h: 100 });
  const p = planShortSlice(spec, beats);
  assert.equal(p.hook, 0);
  assert.equal(p.segments.length, 2);
  assert.equal(p.srcBeats[0], 0);
  assert.equal(p.to, 30); // the chapter resolves on its own last beat
  assert.deepEqual(p.srcBeats.slice(1), Array.from({ length: p.to - p.from + 1 }, (_, k) => p.from + k));
  const noHook = planShortSlice(spec, beats, { hook: false });
  assert.equal(noHook.hook, null);
  assert.equal(noHook.segments.length, 1);
  assert.ok(noHook.srcBeats.every((b) => b >= 16 && b <= 30));
});

test('a whole chapter that fits is taken from its first beat', () => {
  const { spec, beats } = episode({ beatMs: 2500 }); // THE MACHINE: 15 × ~2.8 s ≈ 42 s
  const p = planShortSlice(spec, beats, { hook: false });
  assert.equal(p.from, 16);
  assert.equal(p.to, 30);
});

test('an unresolved line (question, colon) never ends the Short unless it is the chapter’s end', () => {
  const { spec, beats } = episode();
  spec.beats[30].text = 'And what happens next?';
  spec.beats[29].text = 'Here is the catch:';
  const p = planShortSlice(spec, beats, { hook: false });
  assert.ok(p.to !== 29);
  // 30 is the chapter's own last beat: allowed (the scorer still prefers it)
  assert.ok(p.to <= 30);
});

test('--chapter picks by pill number or label; a short chapter is taken whole and flagged', () => {
  const { spec, beats } = episode();
  assert.equal(planShortSlice(spec, beats, { chapter: '2' }).chapter.label, 'FIRST IDEA');
  assert.equal(planShortSlice(spec, beats, { chapter: 'machine' }).chapter.label, 'THE MACHINE');
  assert.throws(() => planShortSlice(spec, beats, { chapter: '9' }), /no chapter/);
  const p = planShortSlice(spec, beats, { chapter: 'THE PROBLEM' }); // 4 beats ≈ 17 s
  assert.equal(p.underMin, true);
  assert.equal(p.hook, null); // the hook beat is inside the chapter itself
  assert.deepEqual(p.srcBeats, [0, 1, 2, 3]);
});

test('layoutRuns stops before elements that leave at the next beat', () => {
  const { spec, beats } = episode();
  // beat 16 starts a scene: the exit fade of chapter 2's elements runs before it
  const lay = layoutRuns(spec, beats, [[10, 15]]);
  const srcEnd = lay.segments[0].srcMs + lay.audioMs;
  assert.ok(srcEnd <= beats[16].startMs - SHORT.exitGuardMs + 1);
  assert.ok(srcEnd >= beats[15].startMs + beats[15].ms);
});

test('the audio graph trims every segment, joins them and fades out over the hold', () => {
  const { spec, beats } = episode();
  const p = planShortSlice(spec, beats);
  const g = sliceAudioGraph(p);
  assert.equal((g.match(/atrim=start=/g) || []).length, p.segments.length);
  assert.match(g, new RegExp(`concat=n=${p.segments.length}:v=0:a=1\\[cat\\]`));
  assert.match(g, /apad=whole_dur=/);
  assert.match(g, /\[out\]$/);
  assert.ok(g.includes(`atrim=start=${(p.segments[1].srcMs / 1000).toFixed(3)}`));
});

test('real episodes: SSH and query-slow slices stay in budget', () => {
  for (const f of ['2026-12-24-how-ssh-actually-works.json', '2026-12-24-why-is-my-query-slow.json']) {
    const spec = readJson(path.join(ROOT, 'tech-render', 'specs', f));
    // ~330 ms per word, like scripts/smoke-still.mjs
    const dur = spec.beats.map((b, i) => {
      const n = b.text.split(/\s+/).filter(Boolean).length;
      return { i, ms: n * 330, words: [] };
    });
    const { beats } = buildTimeline(spec, dur);
    const p = planShortSlice(spec, beats);
    assert.ok(p.totalMs >= SHORT.minMs && p.totalMs <= SHORT.maxMs, `${f}: ${p.totalMs}`);
    assert.ok(p.chapter.k > 0 && !/recap/i.test(p.chapter.label), `${f}: ${p.chapter.label}`);
    const m = shortMeta(spec, p);
    assert.ok(m.title.length <= 100 && m.description.includes('#shorts'));
  }
});

test('diagram source: newest public diagram upload with a spec and no Short yet', () => {
  const longs = [
    { date: '2026-12-10', style: 'diagram', spec: 'specs/a.json', videoId: 'A' },
    { date: '2026-12-20', style: 'diagram', spec: 'specs/b.json', videoId: 'B' },
    { date: '2026-12-22', title: 'classic', videoId: 'C' },
    { date: '2026-12-23', style: 'diagram', spec: 'specs/d.json', videoId: 'D', publishAt: '2026-12-29T23:30:00Z' },
  ];
  const now = Date.parse('2026-12-25T12:00:00Z');
  assert.equal(pickDiagramSource(longs, [], now).spec, 'specs/b.json'); // D is not public yet
  assert.equal(pickDiagramSource(longs, [{ spec: 'specs/b.json' }], now).spec, 'specs/a.json');
  assert.equal(pickDiagramSource(longs, [{ longVideoId: 'B' }, { spec: 'specs/a.json' }], now), null); // only D left: not public yet
  assert.equal(pickDiagramSource(longs, [{ longVideoId: 'B' }, { spec: 'specs/a.json' }], Date.parse('2026-12-30T00:00:00Z')).spec, 'specs/d.json');
  assert.equal(pickDiagramSource(longs, [{ spec: 'specs/a.json' }, { spec: 'specs/b.json' }, { spec: 'specs/d.json' }], now), null);
  assert.equal(pickDiagramSource([], [], now), null);
  // the real ledger has at least one diagram upload with a spec
  const ledger = readJson(path.join(ROOT, 'state', 'published.json'));
  const pick = pickDiagramSource(ledger.uploads, [], Date.parse('2027-06-01T00:00:00Z'));
  assert.ok(pick && fs.existsSync(path.join(ROOT, 'tech-render', pick.spec)));
});
