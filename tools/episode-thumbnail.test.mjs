// Run: node --test tools/   (or npm test at the repo root)
// Episode thumbnail plan: which moment of the episode, which crop, which headline.
// (The still itself is rendered by Remotion — not part of the unit tests.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickThumbnailBeat, visibleAt, focusBox, viewWindow, thumbnailHeadline, thumbnailPlan, chipFor, endBeat } from './episode-thumbnail.mjs';
import { acronymsFrom } from './episode-description.mjs';
import { timelineFromDurations } from './episode-timeline.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const load = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'tech-render/specs', id + '.json'), 'utf8'));
const QUERY = load('2026-12-24-why-is-my-query-slow');
const SSH = load('2026-12-24-how-ssh-actually-works');
const timeline = (spec) => timelineFromDurations(spec, spec.beats.map((b, i) => {
  const ws = b.text.split(/\s+/);
  return { i, ms: ws.length * 330, words: ws.map((w, k) => ({ w, s: k * 330, d: 280 })) };
}));

test('pick: the busiest beat, never the hook beat or the takeaways', () => {
  for (const spec of [QUERY, SSH]) {
    const tl = timeline(spec);
    const p = pickThumbnailBeat(spec, tl.beats, 30);
    assert.notEqual(p.beat, spec.hook.beat);
    assert.ok(p.beat < spec.takeawaysBeat);
    const weight = (b) => visibleAt(spec, b).reduce((s, e) => s + e.weight, 0);
    for (let b = 0; b < spec.takeawaysBeat; b++) if (b !== spec.hook.beat) assert.ok(weight(b) <= weight(p.beat) + (spec.edges || []).length * 0.25, `beat ${b} busier than ${p.beat}`);
    // the frame sits inside the beat, before the next beat's exits start
    const f = (ms) => Math.round((ms / 1000) * 30);
    assert.ok(p.frame >= f(tl.beats[p.beat].startMs) && p.frame < f(tl.beats[p.beat + 1].startMs) - 10, String(p.frame));
  }
});

test('pick: deterministic, and a compare beat outweighs a few cards', () => {
  assert.deepEqual(pickThumbnailBeat(SSH, timeline(SSH).beats), pickThumbnailBeat(SSH, timeline(SSH).beats));
  const spec = {
    beats: [{ text: 'a' }, { text: 'b' }, { text: 'c' }],
    panels: [{ id: 'p1', x: 100, y: 200, w: 300, h: 100, beat: 1, until: 2 }, { id: 'p2', x: 500, y: 200, w: 300, h: 100, beat: 1, until: 2 }],
    compares: [{ id: 'c', beat: 2, x: 400, y: 200, w: 960, left: { title: 'L', rows: ['a', 'b'] }, right: { title: 'R', rows: ['c', 'd'] } }],
  };
  const beats = [0, 3000, 6000].map((startMs) => ({ startMs, ms: 2500, words: [] }));
  assert.equal(pickThumbnailBeat(spec, beats).beat, 2);
});

test('visibleAt follows element lifetimes (until / scene mode / keep)', () => {
  const spec = { scenes: true, chapters: [{ beat: 0 }, { beat: 5 }], panels: [
    { id: 'a', x: 0, y: 200, w: 10, h: 10, beat: 1 }, { id: 'b', x: 0, y: 200, w: 10, h: 10, beat: 1, keep: true }, { id: 'c', x: 0, y: 200, w: 10, h: 10, beat: 2, until: 3 },
  ] };
  assert.equal(endBeat(spec, spec.panels[0]), 5);
  assert.equal(visibleAt(spec, 2).length, 3);
  assert.equal(visibleAt(spec, 3).length, 2);
  assert.equal(visibleAt(spec, 6).length, 1);
});

test('crop: 16:9, inside the scene horizontally bounded, safe box off captions and headline', () => {
  for (const spec of [QUERY, SSH]) {
    const { beat } = pickThumbnailBeat(spec, timeline(spec).beats);
    const v = viewWindow(spec, beat);
    assert.ok(Math.abs(v.w / v.h - 16 / 9) < 0.01);
    assert.ok(v.x + v.w <= 1920 && v.y >= 0 && v.y + v.h <= 1080, JSON.stringify(v));
    const box = focusBox(spec, beat);
    assert.ok(box.y >= 130 && box.y + box.h <= 945, JSON.stringify(box));
    // most of what is on screen is in the crop
    const els = visibleAt(spec, beat);
    const inside = els.filter((e) => e.x >= v.x && e.x + e.w <= v.x + v.w && e.y >= v.y && e.y + e.h <= v.y + v.h);
    assert.ok(inside.length >= Math.min(3, els.length), `${inside.length}/${els.length} in crop`);
  }
});

test('headline: 2-4 (at most 5 short) words from the title, accent on the acronym', () => {
  const q = thumbnailHeadline(QUERY.title, acronymsFrom(QUERY));
  assert.deepEqual(q.lines, ['WHY IS MY', 'QUERY SLOW?']);
  assert.equal(q.words[q.accentWord], 'SLOW?');
  const s = thumbnailHeadline(SSH.title, acronymsFrom(SSH));
  assert.deepEqual(s.words, ['HOW', 'SSH', 'ACTUALLY', 'WORKS']); // "Internally" dropped
  assert.equal(s.words[s.accentWord], 'SSH');
  const l = thumbnailHeadline('How Database Locks Work – Internals Explained');
  assert.deepEqual(l.lines, ['HOW DATABASE', 'LOCKS WORK']);
  const long = thumbnailHeadline('The Complete Guide To Distributed Consensus Algorithms In Practice');
  assert.ok(long.words.length <= 4, long.words.join(' '));
  assert.ok(long.lines.length <= 3);
});

test('plan: carries frame, crop, headline, accent colour and chip', () => {
  const p = thumbnailPlan(SSH, timeline(SSH), SSH.title);
  assert.equal(p.chip, 'SECURITY');
  assert.equal(p.accent, SSH.accentPerBeat[p.beat]);
  assert.ok(Number.isInteger(p.frame) && p.frame > 0);
  assert.ok(p.view && p.box && p.lines.length);
  assert.equal(chipFor('Why Is My Query Slow?'), 'DATABASES');
  assert.equal(chipFor('Something Else'), 'HOW DEV WORKS');
});

test('chip: whole words only, so a word inside another word does not pick the category', () => {
  assert.equal(chipFor('How an OS Runs Programs'), 'HOW DEV WORKS'); // not MEMORY (prog-ram-s)
  assert.equal(chipFor('Diagrams and Frameworks'), 'HOW DEV WORKS');
  assert.equal(chipFor('Why Cheap Servers Block'), 'HOW DEV WORKS'); // not heap / lock
  assert.equal(chipFor('The Author of the Compromise'), 'HOW DEV WORKS'); // not auth / promise
  assert.equal(chipFor('Why COUNT(*) Is Slow on Big Tables'), 'HOW DEV WORKS');
  assert.equal(chipFor('Why Your Queries Are Slow'), 'DATABASES'); // plural still counts
  assert.equal(chipFor('How Database Indexes Work'), 'DATABASES');
  assert.equal(chipFor('How Row Locks Work'), 'DATABASES');
  assert.equal(chipFor('Where Does RAM Go?'), 'MEMORY');
  assert.equal(chipFor('How the Heap Works'), 'MEMORY');
  assert.equal(chipFor('How Node.js Runs Your Code'), 'JAVASCRIPT');
  assert.equal(chipFor('How SSH Actually Works'), 'SECURITY');
  assert.equal(chipFor('How Deployments Roll Out'), 'DEVOPS');
  assert.equal(chipFor('What CI/CD Does'), 'DEVOPS');
  assert.equal(chipFor('How URLs Become Requests'), 'NETWORKING');
});
