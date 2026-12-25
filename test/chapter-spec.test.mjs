// tech-render/chapter-spec.mjs — chapter-by-chapter writing. The hand-written query-slow
// episode (scene mode, no keep) is cut into an outline + per-chapter replies with local beat
// numbers, exactly what the model is asked for; merging them must give back a spec that passes
// check-spec. Plus the end-to-end write-spec run in SPEC_MODE=chapters against the fake model.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ROOT, runNode, tmpDir, readJson, writeJson, clone, asLayoutV2 } from './helpers.mjs';
import { mergeChapters, chaptersForErrors, validateChapter, validateOutline, buildChapterMessages } from '../tech-render/chapter-spec.mjs';

const RENDER = path.join(ROOT, 'tech-render');
// write-spec stamps layoutVersion 2 → feed it the episode brought up to the v2 layout rules
const SPEC = asLayoutV2(readJson(path.join(RENDER, 'specs', '2026-12-24-why-is-my-query-slow.json')));
const MOCK = pathToFileURL(path.join(ROOT, 'test', 'fixtures', 'mock-groq.mjs')).href;
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

// SPEC → what a model would have returned in chapter mode
function split(spec) {
  const starts = spec.chapters.map((c) => c.beat);
  const n = spec.beats.length;
  const outline = {
    title: spec.title, hook: spec.hook.text, badges: spec.badges.map((b) => b.t),
    takeaways: spec.takeaways, outro: spec.outro,
    chapters: spec.chapters.map((c, k) => ({
      label: c.label, color: spec.accentPerBeat[c.beat], beats: (starts[k + 1] ?? n) - c.beat,
      headline: spec.headlines.find((h) => h.beat === c.beat)?.parts, goal: 'g', visual: 'v',
    })),
  };
  const chapters = starts.map((s0, k) => {
    const end = starts[k + 1] ?? n;
    const loc = (v) => (Number.isInteger(v) ? v - s0 : v);
    const out = { beats: spec.beats.slice(s0, end).map((b) => b.text) };
    for (const key of ['panels', 'edges', 'statuses', 'counters', 'compares']) {
      out[key] = (spec[key] || []).filter((e) => e.beat >= s0 && e.beat < end).map((e) => {
        const c = clone(e);
        c.beat = loc(c.beat);
        if (c.until !== undefined) c.until = loc(c.until);
        if (c.flow) { if (c.flow.beat !== undefined) c.flow.beat = loc(c.flow.beat); if (c.flow.until !== undefined) c.flow.until = loc(c.flow.until); }
        if (c.rowBeats) c.rowBeats = c.rowBeats.map(loc);
        return c;
      });
    }
    return out;
  });
  return { outline, chapters };
}

test('outline + chapter replies merge into a spec that passes check-spec', () => {
  const { outline, chapters } = split(SPEC);
  const merged = mergeChapters(validateOutline(clone(outline)), chapters.map((c, k) => validateChapter(clone(c), outline.chapters[k].beats)), { id: 'merged' });
  assert.equal(merged.beats.length, SPEC.beats.length);
  assert.deepEqual(merged.chapters.map((c) => c.beat), SPEC.chapters.map((c) => c.beat));
  assert.equal(merged.panels.length, SPEC.panels.length);
  assert.ok(merged.panels.every((p) => /^c\d+-/.test(p.id)), 'ids carry the chapter prefix');
  assert.ok(merged.statuses.every((s) => merged.panels.some((p) => p.id === s.panel)), 'statuses follow their renamed panels');
  assert.equal(merged.takeawaysBeat, merged.beats.length - 1);
  const dir = tmpDir('hdw-ch-'); dirs.push(dir);
  const file = path.join(dir, 'merged.json');
  writeJson(file, merged);
  const r = runNode(path.join(RENDER, 'check-spec.mjs'), [file], { cwd: RENDER });
  assert.equal(r.code, 0, r.out);
});

test('two chapters may reuse an id: the prefix keeps them apart', () => {
  const outline = validateOutline({ title: 't', chapters: [{ label: 'A', beats: 2 }, { label: 'B', beats: 2 }, { label: 'C', beats: 2 }] });
  const ch = { beats: ['one two three four five six', 'one two three four five six'], panels: [{ id: 'client', beat: 0 }], statuses: [{ panel: 'client', beat: 1 }] };
  const m = mergeChapters(outline, [clone(ch), clone(ch), clone(ch)], { id: 'x' });
  assert.deepEqual(m.panels.map((p) => p.id + '@' + p.beat), ['c1-client@0', 'c2-client@2', 'c3-client@4']);
  assert.deepEqual(m.statuses.map((s) => s.panel), ['c1-client', 'c2-client', 'c3-client']);
});

test('a chapter reply with the wrong sentence count is rejected (later offsets depend on it)', () => {
  assert.throws(() => validateChapter({ beats: ['a b c d e f'] }, 3), /has 1 sentences, needs 3/);
  assert.equal(validateChapter({ beats: [{ text: 'a' }, ' b '] }, 2).beats[1], 'b');
  assert.throws(() => validateOutline({ chapters: [{ label: 'A', beats: 4 }] }), /3-10 chapters/);
  assert.throws(() => validateOutline({ chapters: [{ label: 'A', beats: 4 }, { label: 'B', beats: 99 }, { label: 'C', beats: 4 }] }), /beats=99/);
});

test('scene and pacing errors map to the chapters they are in', () => {
  const spec = { chapters: [{ beat: 0, label: 'HOOK' }, { beat: 3, label: 'THE PROBLEM' }, { beat: 13, label: 'MECHANISM' }, { beat: 71, label: 'RECAP' }], beats: Array(90).fill({}) };
  assert.deepEqual(chaptersForErrors(spec, ['scene "THE PROBLEM" (beats 3–12): no panel']), [1]);
  assert.deepEqual(chaptersForErrors(spec, ['pacing: nothing new … at beats 26–42, 50–71 — add']), [2, 3]);
  assert.deepEqual(chaptersForErrors(spec, ['longform: estimated ~200s']), []);
  // layout v2: coverage / balance are scene errors too → that chapter is rewritten
  assert.deepEqual(chaptersForErrors(spec, [
    'scene "MECHANISM" (beats 13–70): content covers only 5.8% of the 1920x940 canvas even at its busiest beat (beat 20) — needs ≥ 12%.',
    'scene "RECAP" (beats 71–89): content is lopsided at its busiest beat (beat 80): it spans x 300–640, leaving the right quarter of the frame empty.',
  ]), [2, 3]);
});

test('a chapter request carries the arc and its own goal, not the other chapters\' JSON', () => {
  const { outline } = split(SPEC);
  const msgs = buildChapterMessages({ system: 'SYS', topic: 'T', outline, k: 2, prevTail: 'last words.' });
  const user = msgs[1].content;
  assert.match(user, new RegExp(`THIS CHAPTER: "${outline.chapters[2].label}", exactly ${outline.chapters[2].beats} sentences`));
  assert.match(user, /← THIS ONE/);
  assert.match(user, /ended with: "last words\."/);
  assert.match(buildChapterMessages({ system: 'S', topic: 'T', outline, k: 0, brief: 'FOLLOW-UP to X' })[1].content, /EDITORIAL BRIEF: FOLLOW-UP to X/);
  assert.ok(msgs.map((m) => m.content).join('').length < 20000);
});

test('write-spec SPEC_MODE=chapters: outline → one request per chapter → merged spec passes', () => {
  const { outline, chapters } = split(SPEC);
  const work = tmpDir('hdw-wsc-'); const mock = tmpDir('hdw-mockc-'); dirs.push(work, mock);
  for (const f of ['write-spec.mjs', 'check-spec.mjs', 'universe.mjs', 'voice-rules.mjs', 'repair-spec.mjs', 'chapter-spec.mjs', 'layout.mjs', 'src/textFit.ts', 'src/codeLayout.ts', 'checks/code.mjs', 'checks/data.mjs', 'src/elements/dataLayout.ts']) { fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true }); fs.copyFileSync(path.join(RENDER, f), path.join(work, f)); }
  writeJson(path.join(work, 'specs', 'index.json'), { specs: [] });
  // chapter 2's first reply is one sentence short → retried with the reason
  const short = clone(chapters[1]); short.beats = short.beats.slice(1);
  const replies = [outline, chapters[0], short, ...chapters.slice(1)];
  replies.forEach((r, i) => fs.writeFileSync(path.join(mock, `reply-${i + 1}.txt`), JSON.stringify(r)));
  const run = spawnSync(process.execPath, ['--import', MOCK, 'write-spec.mjs', '--topic', 'Why Is My Query Slow?', '--longform', '--out', 'specs/c.json'], {
    cwd: work, encoding: 'utf8', env: { ...process.env, GROQ_API_KEY: 'k', GEMINI_API_KEY: '', SPEC_MODE: 'chapters', MOCK_DIR: mock },
  });
  const out = (run.stdout || '') + (run.stderr || '');
  assert.equal(run.status, 0, out);
  assert.match(out, new RegExp(`outline: ${outline.chapters.length} chapters, ${SPEC.beats.length} beats`));
  assert.match(out, /chapter 2 try 1 unusable: chapter reply has \d+ sentences, needs \d+/);
  const reqs = fs.readdirSync(mock).filter((f) => f.startsWith('request-')).length;
  assert.equal(reqs, outline.chapters.length + 2, 'outline + every chapter + one retry');
  const retry = JSON.parse(fs.readFileSync(path.join(mock, 'request-4.json'), 'utf8')).messages[1].content;
  assert.match(retry, /rejected for these reasons[\s\S]*needs \d+/);
  const chSys = JSON.parse(fs.readFileSync(path.join(mock, 'request-2.json'), 'utf8')).messages[0].content;
  assert.match(chSys, /ELEMENT SHAPES[\s\S]*"panels"[\s\S]*"edges"[\s\S]*"compares"/, 'chapter requests carry the element field lists');
  assert.ok(!chSys.includes('"takeawaysBeat"'), 'but not the whole-spec shape');
  const saved = readJson(path.join(work, 'specs', 'c.json'));
  assert.equal(saved.id, 'c');
  assert.equal(saved.layoutVersion, 2, 'chapter-mode specs are held to the layout rules too');
  assert.ok(!saved.panels.some((p) => p.keep), 'chapter mode drops keep');
  assert.equal(saved.beats.length, SPEC.beats.length);
});
