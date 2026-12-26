// Run: node --test tools/   (or npm test at the repo root)
// Upload description built from the episode: summary, YouTube chapters, takeaways, footer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  buildDescription, chapterMarks, titleCase, acronymsFrom, sanitize, formatTimestamp,
  descriptionStyle, hashtags, summaryLines, MAX_DESCRIPTION_BYTES, BUSINESS_LINE,
} from './episode-description.mjs';
import { timelineFromDurations, videoEndMs, loadTimeline } from './episode-timeline.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SPEC = JSON.parse(fs.readFileSync(path.join(ROOT, 'tech-render/specs/2026-12-24-why-is-my-query-slow.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

// fake TTS: 330 ms per word, like edge-tts at +6%
function fakeTimeline(spec, msPerWord = 330) {
  const dur = spec.beats.map((b, i) => {
    const ws = b.text.split(/\s+/).filter(Boolean);
    return { i, ms: ws.length * msPerWord, words: ws.map((w, k) => ({ w: w.replace(/[^\w'+-]/g, ''), s: k * msPerWord, d: msPerWord - 50 })) };
  });
  return timelineFromDurations(spec, dur);
}
const describe = (spec, tags) => {
  const tl = fakeTimeline(spec);
  return buildDescription({ spec, beats: tl.beats, endMs: videoEndMs(spec, tl.totalMs), tags });
};
const stamps = (text) => [...text.matchAll(/^(\d\d):(\d\d) (.+)$/gm)].map((m) => ({ s: +m[1] * 60 + +m[2], label: m[3] }));

test('description: chapters start at 00:00, ascend, run >= 10 s and read in Title Case', () => {
  const d = describe(SPEC, ['sql', 'database indexing']);
  const st = stamps(d);
  assert.equal(st.length, SPEC.chapters.length);
  assert.equal(st[0].s, 0);
  assert.equal(st[0].label, 'The Problem');
  for (let i = 1; i < st.length; i++) assert.ok(st[i].s - st[i - 1].s >= 10, `chapter ${i} too short`);
  assert.deepEqual(st.map((x) => x.label), ['The Problem', 'Full Scan', 'The Index', 'The Planner', 'The Traps', 'N+1 Queries', 'Column Order', 'Recap']);
  // each timestamp is that chapter beat's start, floored to the second
  const tl = fakeTimeline(SPEC);
  SPEC.chapters.forEach((c, i) => { if (i) assert.equal(st[i].s, Math.floor(tl.beats[c.beat].startMs / 1000)); });
});

test('description: summary comes from the episode narration, takeaways are bullets, footer is short', () => {
  const d = describe(SPEC, ['sql']);
  const first = d.split('\n')[0];
  assert.ok(SPEC.beats.slice(0, 10).some((b) => first.includes(b.text)), 'opening line is the episode’s own narration: ' + first);
  assert.ok(!/calm, visual deep-dive|WHAT YOU GET|will not expire/.test(d), 'old boilerplate is gone');
  for (const t of SPEC.takeaways) assert.ok(d.toLowerCase().includes(t.t.toLowerCase()), 'takeaway: ' + t.t);
  assert.ok(d.includes(BUSINESS_LINE));
  const tags = d.match(/#\w+/g);
  assert.ok(tags.length <= 3 && tags.includes('#HowDevWorks'), String(tags));
  assert.ok(Buffer.byteLength(d, 'utf8') <= MAX_DESCRIPTION_BYTES);
  assert.ok(!/[<>]/.test(d));
});

test('description: deterministic per spec, structure varies across spec ids', () => {
  assert.equal(describe(SPEC), describe(SPEC));
  const styles = new Set();
  const firstLines = new Set();
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']) {
    const s = clone(SPEC); s.id = '2026-12-24-' + id;
    styles.add(descriptionStyle(s));
    firstLines.add(describe(s).split('\n\n').slice(0, 2).join('|'));
  }
  assert.ok(styles.size >= 3, 'styles used: ' + [...styles]);
  assert.ok(firstLines.size >= 3);
});

test('chapters: a chapter under 10 s merges into its neighbour', () => {
  const beats = [0, 5000, 30000, 36000, 60000, 90000].map((startMs) => ({ startMs, ms: 1000, words: [] }));
  const spec = { id: 'x', title: 't', beats: beats.map(() => ({ text: '' })), chapters: [
    { beat: 0, label: 'THE HOOK' }, { beat: 1, label: 'THE PROBLEM' }, { beat: 2, label: 'A' }, { beat: 3, label: 'B' }, { beat: 4, label: 'C' }, { beat: 5, label: 'RECAP' },
  ] };
  const marks = chapterMarks(spec, beats, 120000);
  // the 5 s 00:00 hook swallows THE PROBLEM (and takes its label, the longer of the two);
  // A runs only 6 s → B takes over at 0:36
  assert.deepEqual(marks.map((m) => [m.ms / 1000, m.label]), [[0, 'The Problem'], [36, 'B'], [60, 'C'], [90, 'Recap']]);
});

test('chapters: the last chapter must run 10 s; fewer than 3 valid chapters → no list', () => {
  const beats = [0, 20000, 40000].map((startMs) => ({ startMs, ms: 1000, words: [] }));
  const spec = { id: 'x', title: 't', beats: beats.map(() => ({ text: '' })), chapters: [{ beat: 0, label: 'A' }, { beat: 1, label: 'B' }, { beat: 2, label: 'C' }] };
  assert.equal(chapterMarks(spec, beats, 60000).length, 3);
  assert.equal(chapterMarks(spec, beats, 45000).length, 0); // C would be 5 s → merged → only 2 left
  const d = buildDescription({ spec: { ...spec, takeaways: [{ t: 'x' }] }, beats, endMs: 45000 });
  assert.equal(stamps(d).length, 0);
});

test('chapters: a first chapter after the start still gets 00:00', () => {
  const beats = [300, 4000, 30000, 60000].map((startMs) => ({ startMs, ms: 1000, words: [] }));
  const spec = { id: 'x', title: 't', beats: beats.map(() => ({ text: '' })), chapters: [{ beat: 1, label: 'ONE' }, { beat: 2, label: 'TWO' }, { beat: 3, label: 'THREE' }] };
  assert.deepEqual(chapterMarks(spec, beats, 90000).map((m) => m.ms), [0, 30000, 60000]);
  const beats2 = [300, 4000, 30000, 60000, 80000].map((startMs) => ({ startMs, ms: 1000, words: [] }));
  const late = { ...spec };
  late.chapters = [{ beat: 2, label: 'TWO' }, { beat: 3, label: 'THREE' }, { beat: 4, label: 'FOUR' }];
  assert.deepEqual(chapterMarks(late, beats2, 100000).map((m) => m.label), ['Intro', 'Two', 'Three', 'Four']);
});

test('titleCase: acronyms from the episode stay upper, small words lower', () => {
  const acr = acronymsFrom({ title: 'How SSH Actually Works', beats: [{ text: 'SSH wraps every packet in AEAD.' }] });
  assert.equal(titleCase('AEAD ENCRYPTION', acr), 'AEAD Encryption');
  assert.equal(titleCase('THE UNTRUSTED WIRE', acr), 'The Untrusted Wire');
  assert.equal(titleCase('CHANNELS & RECAP', acr), 'Channels & Recap');
  assert.equal(titleCase('N+1 QUERIES', acr), 'N+1 Queries');
  assert.equal(titleCase('STATE OF THE ART', acr), 'State of the Art');
  assert.equal(titleCase('DIFFIE-HELLMAN', acr), 'Diffie-Hellman');
  assert.equal(titleCase('HOW SSH WORKS', acr), 'How SSH Works');
});

test('sanitize: no < or > reaches YouTube', () => {
  assert.equal(sanitize('a -> b, x >= 2, y < 3 <tag>'), 'a → b, x ≥ 2, y ‹ 3 ‹tag›');
  const s = clone(SPEC); s.takeaways[0].t = 'rows > 1000 means <trouble>';
  assert.ok(!/[<>]/.test(describe(s)));
});

test('description: stays under 5000 bytes even with huge takeaways', () => {
  const s = clone(SPEC); s.takeaways = Array.from({ length: 3 }, () => ({ t: 'é'.repeat(2400) }));
  const d = describe(s);
  assert.ok(Buffer.byteLength(d, 'utf8') <= MAX_DESCRIPTION_BYTES);
  assert.ok(stamps(d).length >= 3, 'chapters survive the trim');
});

test('summary skips code hooks and finds the promise line', () => {
  const s = { chapters: [{ beat: 0 }, { beat: 4 }], beats: [{ text: 'SELECT * FROM orders FOR UPDATE;' }, { text: 'That single statement asks the database to lock the row.' }, { text: "Today we'll see how locks really work inside the engine." }] };
  const { lead, promise } = summaryLines(s);
  assert.equal(lead, 'That single statement asks the database to lock the row.');
  assert.match(promise, /^Today/);
});

test('hashtags: category + one tag + channel, never more than three', () => {
  assert.deepEqual(hashtags({ title: 'How SSH Actually Works', beats: [] }, ['ssh', 'ssh handshake', 'a b c']), ['#Security', '#SSH', '#HowDevWorks']);
  assert.deepEqual(hashtags({ title: 'Something Else', beats: [] }, []), ['#Programming', '#HowDevWorks']);
  // a tag like 'programming' must not read as RAM (#Memory)
  assert.deepEqual(hashtags({ title: 'How an OS Boots', beats: [] }, ['programming']), ['#Programming', '#HowDevWorks']);
});

test('formatTimestamp', () => {
  assert.equal(formatTimestamp(0), '00:00');
  assert.equal(formatTimestamp(64999), '01:04');
  assert.equal(formatTimestamp(3725000, true), '1:02:05');
});

test('loadTimeline: props.json of this spec wins, durations file is the fallback', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdw-tl-'));
  const spec = { id: 's1', leadMs: 300, gapMs: 350, beats: [{ text: 'a' }, { text: 'b' }] };
  fs.mkdirSync(path.join(dir, 'public', 'tts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'public', 'tts', 'tts-durations.json'), JSON.stringify([{ i: 0, ms: 1000, words: [] }, { i: 1, ms: 2000, words: [] }]));
  let tl = loadTimeline(dir, spec);
  assert.equal(tl.source, 'tts-durations.json');
  assert.deepEqual(tl.beats.map((b) => b.startMs), [300, 1650]);
  assert.equal(tl.totalMs, 4000);
  fs.writeFileSync(path.join(dir, 'props.json'), JSON.stringify({ spec: { id: 'other' }, beats: [], totalMs: 1 }));
  assert.equal(loadTimeline(dir, spec).source, 'tts-durations.json'); // another episode's props
  fs.writeFileSync(path.join(dir, 'props.json'), JSON.stringify({ spec: { id: 's1' }, beats: [{ startMs: 1 }, { startMs: 2 }], totalMs: 9, fps: 30 }));
  tl = loadTimeline(dir, spec);
  assert.equal(tl.source, 'props.json');
  assert.equal(tl.totalMs, 9);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.throws(() => loadTimeline(dir, spec), /no beat timeline/);
});
