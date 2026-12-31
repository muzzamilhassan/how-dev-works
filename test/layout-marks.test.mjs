// Long-video frame marks (section header + context counter, chapter map, panel tabs): the
// fields come from the writers (chapter-spec mergeChapters copies them), check-spec bounds them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone } from './helpers.mjs';

const CHECK = path.join(ROOT, 'tech-render', 'check-spec.mjs');
const COUNT = readJson(path.join(ROOT, 'tech-render', 'specs', '2026-12-25-why-count-is-slow-on-big-tables.json'));
const check = (spec) => {
  const dir = tmpDir();
  const f = path.join(dir, 's.json');
  writeJson(f, spec);
  return runNode(CHECK, [f]);
};

test('frame marks: the queued COUNT episode carries context, teasers and a chapter map, and passes', () => {
  assert.ok(COUNT.chapters.every((c) => c.context && c.teaser));
  assert.deepEqual(COUNT.chapterMap, { beat: 1, until: COUNT.chapters[1].beat });
  assert.equal(check(COUNT).code, 0);
});

test('frame marks: check-spec bounds context, teaser, chapterMap and tab', () => {
  const s = clone(COUNT);
  s.chapters[0].context = 'x'.repeat(30);
  s.chapters[1].teaser = 'y'.repeat(40);
  s.chapterMap = { beat: 5, until: 3 };
  s.panels[0].tab = 'a tab label that is too long';
  const r = check(s);
  const out = r.stdout + r.stderr;
  assert.notEqual(r.code, 0);
  assert.match(out, /chapters\[0\]\.context: 1-26 chars/);
  assert.match(out, /chapters\[1\]\.teaser: 1-36 chars/);
  assert.match(out, /chapterMap: \{"beat"/);
  assert.match(out, /panels\[0\]\(.*\)\.tab: 1-18 chars/);
});

test('frame marks: chapter mode copies context/teaser and maps the chapters after the hook', async () => {
  const { mergeChapters } = await import('../tech-render/chapter-spec.mjs');
  const ch = { beats: ['One.', 'Two.', 'Three.'], panels: [], edges: [] };
  const outline = {
    title: 'T',
    chapters: ['HOOK', 'A', 'B', 'RECAP'].map((label, i) => ({ label, color: 'cyan', beats: 3, context: i ? `${i}00 ROWS` : undefined, teaser: 'a line' })),
  };
  const m = mergeChapters(outline, [clone(ch), clone(ch), clone(ch), clone(ch)], { id: 'x' });
  assert.equal(m.chapters[1].context, '100 ROWS');
  assert.equal(m.chapters[0].context, undefined);
  assert.equal(m.chapters[2].teaser, 'a line');
  assert.deepEqual(m.chapterMap, { beat: 1, until: 3 });
});
