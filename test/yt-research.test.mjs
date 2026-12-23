// tools/yt-research.mjs keepRelevant(): which YouTube autocomplete suggestions may become a
// video's search phrase and tags. Offline: suggestions are the real ones the endpoint returned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepRelevant } from '../tools/yt-research.mjs';

test('a generic word like "slow" alone never makes a suggestion relevant', () => {
  // real autocomplete for "Why Is My Query Slow?" on 2026-12-23 — all three got tagged
  const got = keepRelevant('Why Is My Query Slow?', [
    'why is my phone charging very slow',
    'why is my laptop very slow',
    'why is my phone very slow',
    'why is my sql query slow',
  ]);
  assert.deepEqual(got, ['why is my sql query slow']);
});

test('off-niche office tools are dropped even when every subject word matches', () => {
  assert.deepEqual(keepRelevant('Why Is My Query Slow?', ['power query slow refresh', 'excel query slow']), []);
});

test('two subject words: one match is still enough (unchanged from before)', () => {
  assert.deepEqual(
    keepRelevant('How Database Indexes Work', ['what is database indexing', 'how database indexing works', 'cooking recipes']),
    ['what is database indexing', 'how database indexing works'],
  );
});

test('generic words are ignored when counting: "expensive" alone does not match', () => {
  // subject [database, connections, expensive] -> counted [database, connections] -> need 1
  assert.deepEqual(
    keepRelevant('Database Connections Are Expensive', ['database connections explained', 'why are cars so expensive', 'database pool']),
    ['database connections explained', 'database pool'],
  );
});

test('three counted words: half rounded up (2) is needed', () => {
  assert.deepEqual(
    keepRelevant('MVCC Database Concurrency', ['mvcc database', 'database tutorial', 'concurrency in java mvcc']),
    ['mvcc database', 'concurrency in java mvcc'],
  );
});

test('non-English and other-channel queries stay dropped', () => {
  assert.deepEqual(keepRelevant('How Git Works', ['how git works in hindi', 'git fireship', 'how git works']), ['how git works']);
});
