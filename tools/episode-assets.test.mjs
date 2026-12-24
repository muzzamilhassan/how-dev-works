// Run: node --test tools/   (or npm test at the repo root)
// Upload extras from a rendered episode: files written, paths logged, failures non-fatal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEpisodeAssets } from './episode-assets.mjs';
import { timelineFromDurations } from './episode-timeline.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SPEC = JSON.parse(fs.readFileSync(path.join(ROOT, 'tech-render/specs/2026-12-24-why-is-my-query-slow.json'), 'utf8'));

// a tech-render folder as make.mjs leaves it: props.json with this spec's timeline
function renderDirWithProps(spec) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdw-assets-'));
  const tl = timelineFromDurations(spec, spec.beats.map((b, i) => {
    const ws = b.text.split(/\s+/);
    return { i, ms: ws.length * 330, words: ws.map((w, k) => ({ w, s: k * 330, d: 280 })) };
  }));
  fs.writeFileSync(path.join(dir, 'props.json'), JSON.stringify({ spec, ...tl }));
  return dir;
}
const fakeRender = (ok) => ({ out, timeline }) => {
  if (!ok) return { ok: false, error: 'remotion still exit 1: boom' };
  fs.writeFileSync(out, 'png');
  return { ok: true, file: out, plan: { beat: 3, frame: 99, lines: ['WHY IS MY', 'QUERY SLOW?'] }, beats: timeline.beats.length };
};

test('assets: description, SRT and thumbnail written to out/, every path logged', () => {
  const dir = renderDirWithProps(SPEC);
  const logs = [];
  const a = buildEpisodeAssets(SPEC, { title: SPEC.title, durSec: 520, renderDir: dir, log: (m) => logs.push(m), render: fakeRender(true) });
  assert.equal(a.descFile, path.join(dir, 'out', SPEC.id + '-description.txt'));
  assert.equal(fs.readFileSync(a.descFile, 'utf8'), a.description);
  assert.match(a.description, /^00:00 The Problem$/m);
  assert.equal(a.chapters, 8);
  assert.ok(fs.readFileSync(a.srtFile, 'utf8').startsWith('1\n00:00:00,300 --> '));
  assert.ok(a.cues > 100);
  assert.equal(a.thumbFile, path.join(dir, 'out', SPEC.id + '-thumb.png'));
  for (const f of [a.descFile, a.srtFile, a.thumbFile]) assert.ok(logs.some((l) => l.includes(f)), 'logged: ' + f);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets: a failed still render leaves thumbFile null (poster fallback) and warns', () => {
  const dir = renderDirWithProps(SPEC);
  const logs = [];
  const a = buildEpisodeAssets(SPEC, { title: SPEC.title, renderDir: dir, log: (m) => logs.push(m), render: fakeRender(false) });
  assert.equal(a.thumbFile, null);
  assert.ok(a.description && a.srtFile);
  assert.ok(logs.some((l) => /WARN episode thumbnail not rendered.*boom/.test(l)));
  const b = buildEpisodeAssets(SPEC, { renderDir: dir, log: () => {}, render: () => { throw new Error('spawn ENOENT'); } });
  assert.equal(b.thumbFile, null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets: no timeline on disk → description without chapters, no SRT, no still', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdw-assets-'));
  const logs = [];
  let rendered = false;
  const a = buildEpisodeAssets(SPEC, { renderDir: dir, log: (m) => logs.push(m), render: () => { rendered = true; return { ok: false }; } });
  assert.ok(a.description && !/^\d\d:\d\d /m.test(a.description));
  assert.equal(a.srtFile, null);
  assert.equal(a.thumbFile, null);
  assert.equal(rendered, false);
  assert.ok(logs.some((l) => /WARN no beat timeline/.test(l)));
  fs.rmSync(dir, { recursive: true, force: true });
});
