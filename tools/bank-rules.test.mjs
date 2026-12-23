// Run: node --test tools/   (or npm test at the repo root)
// Pure topic-bank rules used by trend-radar (prune), publish (long pick) and publish-short.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isExpiredWave, rankLongCandidates, pickShortTopic } from './bank-rules.mjs';

const NOW = new Date('2026-12-23T12:00:00Z');
const PAST = '2026-12-20T00:00:00Z';
const FUTURE = '2026-12-25T00:00:00Z';

test('prune: an open wave past its expiry is dropped', () => {
  assert.equal(isExpiredWave({ wave: true, status: 'new', expires: PAST }, NOW), true);
});

test('prune: used/rejected waves are tombstones and stay forever', () => {
  assert.equal(isExpiredWave({ wave: true, status: 'used', expires: PAST }, NOW), false);
  assert.equal(isExpiredWave({ wave: true, status: 'rejected', expires: PAST }, NOW), false);
});

test('prune: fresh waves, waves without expiry and non-waves stay', () => {
  assert.equal(isExpiredWave({ wave: true, status: 'new', expires: FUTURE }, NOW), false);
  assert.equal(isExpiredWave({ wave: true, status: 'new' }, NOW), false);
  assert.equal(isExpiredWave({ status: 'new', expires: PAST }, NOW), false);
});

const T = (title, extra = {}) => ({ title, status: 'new', score: 100, ...extra });

test('long pick: fresh waves outrank curated outrank regular, then score', () => {
  const topics = [
    T('How DNS Actually Works', { score: 900 }),
    T('How Kubernetes Actually Works', { curated: true, score: 10 }),
    T('How Rust Borrowing Works', { wave: true, expires: FUTURE, score: 5 }),
    T('How CPUs Cache Memory', { score: 950 }),
  ];
  const ranked = rankLongCandidates(topics, [], NOW.getTime()).map((t) => t.title);
  assert.deepEqual(ranked, ['How Rust Borrowing Works', 'How Kubernetes Actually Works', 'How CPUs Cache Memory', 'How DNS Actually Works']);
});

test('long pick: an expired wave loses its wave rank but stays eligible', () => {
  const topics = [T('Old Wave Explained', { wave: true, expires: PAST, score: 1 }), T('How TLS Works', { score: 2 })];
  assert.deepEqual(rankLongCandidates(topics, [], NOW.getTime()).map((t) => t.title), ['How TLS Works', 'Old Wave Explained']);
});

test('long pick: only open topics, never one already in the upload ledger (case/space-insensitive)', () => {
  const topics = [T('How Git Actually Works'), T('How  HTTPS actually works'), T('Used One', { status: 'used' }), T('How TCP Actually Works')];
  const uploads = [{ title: 'How Git Actually Works' }, { topic: 'How HTTPS Actually Works', title: 'HTTPS, explained' }];
  assert.deepEqual(rankLongCandidates(topics, uploads, NOW.getTime()).map((t) => t.title), ['How TCP Actually Works']);
});

test('long pick: does not mutate the bank', () => {
  const topics = [T('B', { score: 1 }), T('A', { score: 2 })];
  rankLongCandidates(topics, [], NOW.getTime());
  assert.deepEqual(topics.map((t) => t.title), ['B', 'A']);
});

test('short pick: explicit topic wins', () => {
  assert.equal(pickShortTopic({ topics: [] }, 'How Git Actually Works', [], new Set()), 'How Git Actually Works');
});

test('short pick: promo of the most recent long upload without a short', () => {
  const longs = [
    { date: '2026-12-01', title: 'How Git Actually Works' },
    { date: '2026-12-10', title: 'Raw Title', topic: 'How HTTPS Actually Works' },
    { date: '2026-12-05', title: 'How DNS Actually Works' },
  ];
  assert.equal(pickShortTopic({ topics: [] }, '', longs, new Set()), 'How HTTPS Actually Works');
  assert.equal(pickShortTopic({ topics: [] }, '', longs, new Set(['How HTTPS Actually Works'])), 'How DNS Actually Works');
});

test('short pick: fallback to the best fresh bank idea that passes the editorial gate', () => {
  const longs = [{ date: '2026-12-01', title: 'How Git Actually Works' }];
  const promoted = new Set(['How Git Actually Works', 'How TCP Actually Works']);
  const bank = {
    topics: [
      T('How I built my own OS', { score: 999 }),            // fails the gate (first person)
      T('How TCP Actually Works', { score: 800 }),           // already had a short
      T('How DNS Actually Works', { score: 300 }),
      T('Hand-picked: our reserve title', { curated: true, score: 1 }), // curated skips the gate
      T('How Caches Actually Work', { status: 'used', score: 5000 }),
    ],
  };
  assert.equal(pickShortTopic(bank, '', longs, promoted), 'Hand-picked: our reserve title');
  bank.topics.pop(); bank.topics.pop();
  assert.equal(pickShortTopic(bank, '', longs, promoted), 'How DNS Actually Works');
});

test('short pick: nothing left → null (the GAP alert path)', () => {
  const bank = { topics: [T('How I built my own OS')] };
  assert.equal(pickShortTopic(bank, '', [{ title: 'X' }], new Set(['X'])), null);
});
