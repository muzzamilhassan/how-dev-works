// tech-render/write-spec.mjs main loop, end to end against a scripted fake Groq
// (test/fixtures/mock-groq.mjs): generate → check-spec fails on items → targeted repair →
// check passes → spec registered in specs/index.json. Runs in a temp copy of tech-render's
// scripts so the real specs/ and index.json are never touched.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ROOT, tmpDir, readJson, writeJson, clone, asLayoutV2 } from './helpers.mjs';

const RENDER = path.join(ROOT, 'tech-render');
const MOCK = pathToFileURL(path.join(ROOT, 'test', 'fixtures', 'mock-groq.mjs')).href;
// write-spec stamps layoutVersion 2 → feed it the episode brought up to the v2 layout rules
const SPEC = asLayoutV2(readJson(path.join(RENDER, 'specs', '2026-12-24-why-is-my-query-slow.json')));
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

function setup(replies, env = {}) {
  const work = tmpDir('hdw-ws-');
  const mock = tmpDir('hdw-mock-');
  dirs.push(work, mock);
  for (const f of ['write-spec.mjs', 'check-spec.mjs', 'universe.mjs', 'voice-rules.mjs', 'repair-spec.mjs', 'chapter-spec.mjs', 'layout.mjs', 'src/textFit.ts', 'src/codeLayout.ts', 'checks/code.mjs', 'checks/data.mjs', 'src/elements/dataLayout.ts']) { fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true }); fs.copyFileSync(path.join(RENDER, f), path.join(work, f)); }
  writeJson(path.join(work, 'specs', 'index.json'), { specs: [] });
  // null = no reply file → the mock answers HTTP 500 for that call
  // { __status, __body } = a scripted HTTP error for that call
  replies.forEach((r, i) => {
    if (r === null) return;
    if (r && r.__status) fs.writeFileSync(path.join(mock, `status-${i + 1}.json`), JSON.stringify({ status: r.__status, body: r.__body || '' }));
    else fs.writeFileSync(path.join(mock, `reply-${i + 1}.txt`), typeof r === 'string' ? r : JSON.stringify(r));
  });
  const run = spawnSync(process.execPath, ['--import', MOCK, 'write-spec.mjs', '--topic', 'Why Is My Query Slow?', '--longform', '--out', 'specs/t.json'], {
    cwd: work, encoding: 'utf8', env: { ...process.env, GROQ_API_KEY: 'test-key', GEMINI_API_KEY: '', GEMINI_MODEL: '', CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_ACCOUNT_ID: '', SPEC_LLM: '', SPEC_CHAPTER_FALLBACK: '0', SPEC_MODE: '', MOCK_DIR: mock, ...env },
  });
  const requests = fs.readdirSync(mock).filter((f) => f.startsWith('request-')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(mock, f), 'utf8')));
  const urls = fs.readdirSync(mock).filter((f) => f.startsWith('url-')).sort((a, b) => parseInt(a.slice(4)) - parseInt(b.slice(4))).map((f) => fs.readFileSync(path.join(mock, f), 'utf8'));
  return { work, run, out: (run.stdout || '') + (run.stderr || ''), requests, urls };
}

test('item errors are fixed by a targeted repair request, not a full resend', () => {
  const bad = clone(SPEC);
  bad.edges[0].path = 'M 5 5 C 1540 570 1460 560 1420 500';
  bad.statuses[0].atWord = 99;
  const { work, run, out, requests } = setup([
    '```json\n' + JSON.stringify(bad) + '\n```',                       // generation (fenced, like models do)
    { 'edges[0]': SPEC.edges[0], 'statuses[0]': SPEC.statuses[0] },    // repair reply
  ]);
  assert.equal(run.status, 0, out);
  assert.match(out, /targeted repair 1\/3: edges\[0\], statuses\[0\]/);
  assert.match(out, /repair: fixed 2, dropped 0, ignored 0/);
  assert.equal(requests.length, 2);
  const repairText = requests[1].messages.map((m) => m.content).join('');
  assert.ok(repairText.length < 14000, `repair request ${repairText.length} chars`);
  assert.ok(!repairText.includes(SPEC.beats[50].text), 'the repair request must not resend the whole spec');
  assert.equal(requests[1].model, 'openai/gpt-oss-120b');
  const idx = readJson(path.join(work, 'specs', 'index.json'));
  assert.equal(idx.specs[0].file, 'specs/t.json');
  assert.equal(idx.specs[0].status, 'new');
  assert.deepEqual(readJson(path.join(work, 'specs', 't.json')).edges[0], SPEC.edges[0]);
  assert.equal(readJson(path.join(work, 'specs', 't.json')).id, 't', 'the id always matches the file name (it names the video file)');
  assert.equal(readJson(path.join(work, 'specs', 't.json')).layoutVersion, 2, 'every written spec is held to the layout v2 rules');
});

test('layout v2: a too-narrow card title and code in the narration are fixed by one targeted repair', () => {
  // the hand-written episode as a model might write it today: old card widths, "pg_trgm" spoken
  const legacy = readJson(path.join(RENDER, 'specs', '2026-12-24-why-is-my-query-slow.json'));
  const fix = Object.fromEntries([...SPEC.panels.map((p, i) => ['panels[' + i + ']', p]), ...SPEC.beats.map((b, i) => ['beats[' + i + ']', b])]);
  const { work, run, out, requests } = setup([JSON.stringify(legacy), fix]);
  assert.equal(run.status, 0, out);
  assert.match(out, /title "[^"]+" needs ~\d+px at 30px/);
  assert.match(out, /targeted repair 1\/3: panels\[\d+\].*beats\[61\]/);
  assert.match(out, /repair: fixed \d+, dropped 0, ignored 0/);
  assert.equal(requests.length, 2, 'no rewrite: these are item errors');
  assert.match(requests[0].messages[0].content, /FILL THE FRAME/);
  assert.match(requests[0].messages[0].content, /NO CODE IN NARRATION/);
  const saved = readJson(path.join(work, 'specs', 't.json'));
  assert.equal(saved.layoutVersion, 2);
  assert.equal(saved.beats[61].text, SPEC.beats[61].text);
});

test('a whole-spec error (too short) triggers a fresh rewrite carrying the reason, no old JSON', () => {
  const short = clone(SPEC);
  short.beats = short.beats.slice(0, 30);
  short.longform = true;
  const { run, out, requests } = setup([JSON.stringify(short), JSON.stringify(SPEC)]);
  assert.equal(run.status, 0, out);
  assert.match(out, /not repairable in place — next attempt rewrites the spec/);
  assert.equal(requests.length, 2);
  const second = requests[1].messages[1].content;
  assert.match(second, /rejected for these reasons/);
  assert.ok(!second.includes(short.beats[5].text), 'the rewrite request must not carry the old spec');
});

test('slightly too short: sentences are appended to existing beats, no rewrite (2026-12-23 run 3)', () => {
  const short = clone(SPEC);
  short.rate = '+84%';                       // same beats, faster voice → estimate ~315s of 330s
  const sentence = 'Every one of those steps costs real time on a busy server.'; // 12 words
  const extend = Object.fromEntries([10, 20, 30, 40, 50, 60, 70, 80, 90].map((i) => [String(i), sentence]));
  const { work, run, out, requests } = setup([JSON.stringify(short), extend]);
  assert.equal(run.status, 0, out);
  assert.match(out, /extend 1\/3: ~315s of 330s → adding ~105 words/);
  assert.match(out, /extend: \+108 words on 9 beats/);
  assert.equal(requests.length, 2, 'one generation + one extend call, no rewrite');
  const ext = requests[1].messages[1].content;
  assert.match(ext, /about 105 words too short/);
  assert.ok(!ext.includes('"panels"') && !ext.includes('PANELS'), 'extend request carries narration only');
  const saved = readJson(path.join(work, 'specs', 't.json'));
  assert.equal(saved.beats.length, SPEC.beats.length);
  assert.ok(saved.beats[10].text.startsWith(SPEC.beats[10].text), 'original words stay first (atWord indices unchanged)');
  assert.ok(saved.beats[10].text.endsWith(sentence));
});

test('a failed API call is retried as a fresh attempt and never becomes a "lesson"; a cut-off reply does', () => {
  const cut = JSON.stringify(SPEC).slice(0, 5000);                     // reply that ran out of tokens
  const { run, out, requests } = setup([null, cut, JSON.stringify(SPEC)]);
  assert.equal(run.status, 0, out);
  assert.match(out, /model call failed: groq 500/);
  assert.match(out, /not complete valid JSON/);
  assert.equal(requests.length, 3);
  assert.ok(!requests[1].messages[1].content.includes('rejected'), 'API failure must not be fed back as a lesson');
  assert.match(requests[2].messages[1].content, /not complete valid JSON .*5000 chars/);
  assert.equal(requests[0].reasoning_effort, 'medium');
});

test('a repair that never works gives up after 3 rounds per attempt and exits 1', () => {
  const bad = clone(SPEC);
  bad.edges[0].path = 'M 5 5 C 1540 570 1460 560 1420 500';
  const same = { 'edges[0]': bad.edges[0] };
  // 3 generations × (1 generate + 3 repairs) = 12 calls, all still broken
  const replies = [];
  for (let g = 0; g < 3; g++) replies.push(JSON.stringify(bad), same, same, same);
  const { run, out, requests } = setup(replies);
  assert.equal(run.status, 1, out);
  assert.match(out, /repairs exhausted/);
  assert.match(out, /spec still failing after retries/);
  assert.equal(requests.length, 12);
});

test('Gemini first when its key is set: a retired model (404) or one with no free quota is skipped, the next one is kept', () => {
  const gone = { __status: 404, __body: JSON.stringify({ error: { code: 404, message: 'This model models/gemini-flash-latest is no longer available to new users.' } }) };
  const noQuota = { __status: 429, __body: JSON.stringify({ error: { code: 429, message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 0, model: gemini-3.5-flash' } }) };
  const bad = clone(SPEC);
  bad.statuses[0].atWord = 99;
  const { run, out, urls } = setup([gone, noQuota, JSON.stringify(bad), { 'statuses[0]': SPEC.statuses[0] }], { GEMINI_API_KEY: 'test-gem' });
  assert.equal(run.status, 0, out);
  assert.match(out, /gemini gemini-flash-latest unavailable \(404\)/);
  assert.match(out, /gemini gemini-3\.5-flash unavailable \(429\)/);
  assert.deepEqual(urls.map((u) => u.match(/models\/([^:]+):/)?.[1] || u), ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
  assert.ok(urls.every((u) => !u.includes('key=')), 'the key travels in a header, never in the URL');
});

test('an overloaded Gemini model (503) hands the call to the next model, not to Groq', () => {
  const busy = { __status: 503, __body: JSON.stringify({ error: { code: 503, message: 'This model is currently experiencing high demand.' } }) };
  const { run, out, urls } = setup([busy, JSON.stringify(SPEC)], { GEMINI_API_KEY: 'test-gem' });
  assert.equal(run.status, 0, out);
  assert.match(out, /gemini gemini-flash-latest unavailable \(503, overloaded\) — trying the next model/);
  assert.ok(urls.every((u) => u.includes('generativelanguage')), 'Groq never called');
  assert.equal(urls.length, 2);
});

const CF_ENV = { CLOUDFLARE_API_TOKEN: 'cf-test', CLOUDFLARE_ACCOUNT_ID: 'acc123' };
const busy = { __status: 503, __body: JSON.stringify({ error: { code: 503, message: 'high demand' } }) };

const kind = (u) => (u.includes('generativelanguage') ? 'gemini' : u.includes('cloudflare') ? 'cloudflare' : 'groq');
const broken = () => { const b = clone(SPEC); b.statuses[0].atWord = 99; return b; };

test('Cloudflare takes the small requests only: the whole-episode request skips it, the repair uses gpt-oss-120b there', () => {
  const { run, out, urls, requests } = setup([JSON.stringify(broken()), { 'statuses[0]': SPEC.statuses[0] }], CF_ENV);
  assert.equal(run.status, 0, out);
  assert.deepEqual(urls.map(kind), ['groq', 'cloudflare']);
  assert.match(urls[1], /api\.cloudflare\.com\/client\/v4\/accounts\/acc123\/ai\/v1\/chat\/completions/);
  assert.equal(requests[1].model, '@cf/openai/gpt-oss-120b');
  assert.equal(requests[1].reasoning_effort, 'medium');
});

test('provider order Gemini → Cloudflare → Groq: a repair with every Gemini model busy goes to Cloudflare, not Groq', () => {
  const { run, out, urls } = setup([JSON.stringify(broken()), busy, busy, busy, { 'statuses[0]': SPEC.statuses[0] }], { GEMINI_API_KEY: 'g', ...CF_ENV });
  assert.equal(run.status, 0, out);
  assert.deepEqual(urls.map(kind), ['gemini', 'gemini', 'gemini', 'gemini', 'cloudflare']);
});

test('a failing Cloudflare repair falls back to Groq; SPEC_LLM=groq puts Groq first', () => {
  const a = setup([JSON.stringify(broken()), null, { 'statuses[0]': SPEC.statuses[0] }], CF_ENV);
  assert.equal(a.run.status, 0, a.out);
  assert.match(a.out, /cloudflare 500/);
  assert.deepEqual(a.urls.map(kind), ['groq', 'cloudflare', 'groq']);
  const b = setup([JSON.stringify(broken()), { 'statuses[0]': SPEC.statuses[0] }], { ...CF_ENV, SPEC_LLM: 'groq' });
  assert.equal(b.run.status, 0, b.out);
  assert.deepEqual(b.urls.map(kind), ['groq', 'groq']);
});

test('only a Cloudflare key: whole-episode attempts find no provider and point to chapter mode', () => {
  const { run, out } = setup([], { ...CF_ENV, GROQ_API_KEY: '', SPEC_CHAPTER_FALLBACK: '0' });
  assert.equal(run.status, 1, out);
  assert.match(out, /no provider for a whole-episode request/);
});

// voice polish (after the spec passes): check-spec's voice lint only warns; one rewrite of the
// flagged beats is kept only if it still passes and has fewer warnings
const withTell = () => { const s = clone(SPEC); s.beats[5].text = s.beats[5].text.replace(/[.!?]?$/, '') + ', dramatically.'; return s; };

test('voice polish: a rewrite that clears the tell is kept', () => {
  const { work, run, out, requests } = setup([JSON.stringify(withTell()), { 'beats[5]': SPEC.beats[5] }]);
  assert.equal(run.status, 0, out);
  assert.match(out, /voice polish: beats\[5\]/);
  assert.match(out, /voice polish: 1 → 0 flagged item\(s\)/);
  assert.equal(requests.length, 2);
  assert.match(requests[1].messages.map((m) => m.content).join(''), /voice: a hype intensifier \("dramatically"\)/);
  assert.equal(readJson(path.join(work, 'specs', 't.json')).beats[5].text, SPEC.beats[5].text);
});

test('voice polish: a rewrite that keeps the tell is dropped and the passing spec stays', () => {
  const tell = withTell();
  const { work, run, out } = setup([JSON.stringify(tell), { 'beats[5]': tell.beats[5] }]);
  assert.equal(run.status, 0, out);
  assert.match(out, /voice polish not kept \(1 still flagged\)/);
  assert.equal(readJson(path.join(work, 'specs', 't.json')).beats[5].text, tell.beats[5].text);
  assert.equal(readJson(path.join(work, 'specs', 'index.json')).specs[0].status, 'new');
});

test('voice polish never blocks: a failed call keeps the spec; SPEC_VOICE_POLISH=0 skips the call', () => {
  const tell = withTell();
  const failed = setup([JSON.stringify(tell)]);   // no reply 2 → the mock answers 500
  assert.equal(failed.run.status, 0, failed.out);
  assert.match(failed.out, /voice polish skipped/);
  assert.equal(readJson(path.join(failed.work, 'specs', 't.json')).beats[5].text, tell.beats[5].text);
  const off = setup([JSON.stringify(tell)], { SPEC_VOICE_POLISH: '0' });
  assert.equal(off.run.status, 0, off.out);
  assert.equal(off.requests.length, 1);
  assert.doesNotMatch(off.out, /voice polish/);
});
