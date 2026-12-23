// urdu-render/pick-episode.mjs — decides what the Mon/Thu cron publishes. It writes its
// decision to $GITHUB_ENV and reads state/urdu-queue.json relative to the cwd, so each case
// runs in its own temp repo-shaped directory with its own env file.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runNode, tmpDir, writeJson } from './helpers.mjs';

const PICK = path.join(ROOT, 'urdu-render', 'pick-episode.mjs');
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

function pick(args, queue) {
  const cwd = tmpDir('hdw-pick-');
  dirs.push(cwd);
  const qFile = path.join(cwd, 'state', 'urdu-queue.json');
  if (typeof queue === 'string') { fs.mkdirSync(path.dirname(qFile), { recursive: true }); fs.writeFileSync(qFile, queue); } // raw (broken) text
  else if (queue !== undefined) writeJson(qFile, queue);
  const envFile = path.join(cwd, 'github_env');
  fs.writeFileSync(envFile, '');
  const r = runNode(PICK, args, { cwd, env: { ...process.env, GITHUB_ENV: envFile } });
  const env = Object.fromEntries(fs.readFileSync(envFile, 'utf8').split('\n').filter(Boolean)
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  return { ...r, env };
}

const QUEUE = { queue: ['episodes/tea.json', 'episodes/sugar.json', 'episodes/time.json'], done: ['episodes/salt.json', 'episodes/tea.json'] };

test('manual dispatch passes the inputs through and ignores the queue', () => {
  const r = pick(['episodes/time.json', 'true', 'unlisted'], QUEUE);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.env, { SCRIPT: 'episodes/time.json', UPLOAD: 'true', PRIVACY: 'unlisted', SKIP: 'false' });
});

test('manual dispatch defaults to render-only and public', () => {
  const r = pick(['episodes/tea.json', '', ''], QUEUE);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.env, { SCRIPT: 'episodes/tea.json', UPLOAD: 'false', PRIVACY: 'public', SKIP: 'false' });
});

test('manual dispatch: anything but "true" means no upload', () => {
  for (const v of ['false', 'TRUE', 'yes', '1']) {
    const r = pick(['episodes/tea.json', v, 'public'], QUEUE);
    assert.equal(r.env.UPLOAD, 'false', `upload=${v}`);
  }
});

test('scheduled run picks the first queued episode that is not done, and publishes it', () => {
  const r = pick(['', '', ''], QUEUE);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.env, { SCRIPT: 'episodes/sugar.json', UPLOAD: 'true', PRIVACY: 'public', SKIP: 'false' });
});

test('scheduled run with no args behaves like empty inputs', () => {
  const r = pick([], QUEUE);
  assert.equal(r.env.SCRIPT, 'episodes/sugar.json');
  assert.equal(r.env.UPLOAD, 'true');
});

test('scheduled run keeps queue order, not done order', () => {
  const r = pick([], { queue: ['episodes/b.json', 'episodes/a.json'], done: [] });
  assert.equal(r.env.SCRIPT, 'episodes/b.json');
});

test('everything done → SKIP=true and nothing else', () => {
  const r = pick([], { queue: ['episodes/tea.json'], done: ['episodes/tea.json'] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.env, { SKIP: 'true' });
  assert.match(r.stdout, /queue empty/);
});

test('empty queue → SKIP=true', () => {
  assert.deepEqual(pick([], { queue: [], done: [] }).env, { SKIP: 'true' });
});

test('missing or unreadable queue file → SKIP=true (never crashes the cron)', () => {
  const missing = pick([]);
  assert.equal(missing.code, 0, missing.out);
  assert.deepEqual(missing.env, { SKIP: 'true' });
  const garbled = pick([], '{ "queue": [ "episodes/tea.json", ');
  assert.equal(garbled.code, 0, garbled.out);
  assert.deepEqual(garbled.env, { SKIP: 'true' });
});

test('the committed queue yields a real, existing episode', () => {
  const r = pick([], JSON.parse(fs.readFileSync(path.join(ROOT, 'state', 'urdu-queue.json'), 'utf8')));
  assert.equal(r.code, 0, r.out);
  if (r.env.SKIP === 'true') return; // a fully published queue is legitimate
  assert.ok(fs.existsSync(path.join(ROOT, 'urdu-render', r.env.SCRIPT)), `${r.env.SCRIPT} does not exist`);
});
