// urdu-render/check-episode.mjs — the gate in front of a 45-minute render.
// Real committed episodes must pass; each targeted break of a copy must fail with its rule.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone } from './helpers.mjs';

const CHECK = path.join(ROOT, 'urdu-render', 'check-episode.mjs');
const EPISODES = path.join(ROOT, 'urdu-render', 'episodes');
const episodeFiles = fs.readdirSync(EPISODES).filter((f) => f.endsWith('.json')).sort();
// salt.json is the lane's first published episode — a stable base for the broken copies
const BASE = readJson(path.join(EPISODES, 'salt.json'));

const dir = tmpDir('hdw-episode-');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// write a mutated copy under the real slug's file name (slug ≠ file name is only a warning)
function checkMutated(mutate) {
  const ep = clone(BASE);
  mutate(ep);
  const sub = fs.mkdtempSync(path.join(dir, 'case-'));
  const file = path.join(sub, `${ep.slug}.json`);
  writeJson(file, ep);
  return runNode(CHECK, [file]);
}

test('every committed episode script passes', () => {
  assert.ok(episodeFiles.length > 0, 'no episodes found');
  const r = runNode(CHECK, episodeFiles.map((f) => path.join(EPISODES, f)));
  assert.equal(r.code, 0, r.out);
  for (const f of episodeFiles) assert.match(r.stdout, new RegExp(`${f.replace('.', '\\.')}: OK`));
});

test('every queued episode in state/urdu-queue.json exists and passes', () => {
  const q = readJson(path.join(ROOT, 'state', 'urdu-queue.json'));
  assert.ok(Array.isArray(q.queue), 'queue must be an array');
  for (const s of [...q.queue, ...(q.done || [])]) {
    assert.ok(fs.existsSync(path.join(ROOT, 'urdu-render', s)), `${s} listed in the queue but missing`);
  }
  // relative paths are resolved against urdu-render/ — the same form the workflow passes
  const r = runNode(CHECK, q.queue, { cwd: path.join(ROOT, 'urdu-render') });
  assert.equal(r.code, 0, r.out);
});

test('unmodified copy passes (baseline for the failure cases)', () => {
  const r = checkMutated(() => {});
  assert.equal(r.code, 0, r.out);
});

const FAILURES = [
  ['missing Urdu text', (e) => { e.phrases[2].text = 'this phrase was left in English by mistake today'; }, /phrases\[3\]: text must be Urdu/],
  ['empty phrase text', (e) => { delete e.phrases[0].text; }, /phrases\[1\]: text must be Urdu/],
  ['shorts span past the last phrase', (e) => { e.shorts[0].phrases = [3, e.phrases.length + 5]; }, /shorts\[0\]\.phrases: \[from, to\]/],
  ['shorts span reversed', (e) => { e.shorts[0].phrases = [6, 2]; }, /shorts\[0\]\.phrases: \[from, to\]/],
  ['short without a span', (e) => { delete e.shorts[0].phrases; delete e.shorts[0].start; delete e.shorts[0].end; }, /shorts\[0\]: give phrases/],
  ['tags over 500 chars', (e) => { e.yt.tags = Array.from({ length: 20 }, (_, i) => `sealed history tag number ${String(i).padStart(2, '0')} xyz`); }, /yt\.tags: \d+ chars — YouTube allows 500/],
  ['too few tags', (e) => { e.yt.tags = ['a', 'b']; }, /yt\.tags: 5-20 tags/],
  ['greeting cold open', (e) => { e.phrases[0].text = 'السلام علیکم ناظرین، ' + e.phrases[0].text; }, /cold open must be the hook/],
  ['title over 100 chars', (e) => { e.yt.title = 'History of Salt — ' + 'ن'.repeat(90) + ' | #history'; }, /yt\.title: 1-100 chars/],
  ['short title over 100 chars', (e) => { e.shorts[0].title = 'x'.repeat(101); }, /shorts\[0\]\.title: 1-100 chars/],
  ['too few phrases', (e) => { e.phrases = e.phrases.slice(0, 8); e.hookLines = 2; e.shorts = [{ ...e.shorts[0], phrases: [1, 3] }]; e.titleCard.clip = `clips/${e.slug}/p02.mp4`; }, /phrases: 8 — need 12-22/],
  ['title card clip outside the phrases', (e) => { e.titleCard.clip = `clips/${e.slug}/p99.mp4`; }, /titleCard\.clip/],
  ['bad slug', (e) => { e.slug = 'Salt Episode'; }, /slug: lowercase/],
];

for (const [name, mutate, rule] of FAILURES) {
  test(`fails: ${name}`, () => {
    const r = checkMutated(mutate);
    assert.equal(r.code, 1, `expected exit 1\n${r.out}`);
    assert.match(r.stderr, rule);
    assert.match(r.stdout, /: FAIL \(/);
  });
}

test('invalid JSON fails cleanly', () => {
  const file = path.join(dir, 'broken.json');
  fs.writeFileSync(file, '{ "slug": "broken", ');
  const r = runNode(CHECK, [file]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not valid JSON/);
});

test('one bad file among good ones fails the whole run', () => {
  const ep = clone(BASE);
  ep.yt.title = '';
  const sub = fs.mkdtempSync(path.join(dir, 'mixed-'));
  const bad = path.join(sub, 'salt.json');
  writeJson(bad, ep);
  const r = runNode(CHECK, [path.join(EPISODES, 'salt.json'), bad]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /salt\.json: OK/);
});

test('no arguments prints usage and fails', () => {
  const r = runNode(CHECK, []);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /usage/);
});
