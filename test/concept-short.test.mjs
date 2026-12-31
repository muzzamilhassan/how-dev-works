import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { checkShort } from '../tech-render/check-short.mjs';
import { writeShort, pickConceptIdea, normalizeShort, parseLoose, buildRepairMessages, SHORT_VOICE } from '../tech-render/write-short.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHORTS = path.join(ROOT, 'tech-render', 'shorts');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const demo = () => readJson(path.join(SHORTS, 'read-replicas.json'));

test('concept short: the hand-made read-replicas Short passes check-short', () => {
  const r = checkShort(demo());
  assert.deepEqual(r.errors, []);
  assert.ok(r.words >= 130 && r.words <= 230);
});

test('concept short: check-short catches what makes a phone screen unclear or the render break', () => {
  const s = demo();
  s.nodes.push({ id: 'x1', label: 'X1', col: 0, row: 0, beat: 9 }, { id: 'x2', label: 'X2', col: 1, row: 1, beat: 9 });
  s.heads[0].text = 'No accent word here';
  s.links.push({ id: 'bad', from: 'app', to: 'nowhere', beat: 3 });
  s.marks.push({ node: 'primary', beat: 2, kind: 'angry' });
  const e = checkShort(s).errors.join('\n');
  assert.match(e, /clarity: 5 boxes on screen at beat 9/);
  assert.match(e, /heads\[0\]: mark exactly ONE accent/);
  assert.match(e, /links\[\d+\]\(bad\): to "nowhere" is not a node id/);
  assert.match(e, /marks\[\d+\]: kind must be bad, ok or busy/);
  const same = demo();
  same.nodes.push({ id: 'twin', label: 'TWIN', col: 0, row: 1, beat: 3 });
  assert.match(checkShort(same).errors.join('\n'), /share grid cell col 0, row 1/);
  const short = demo();
  short.beats = short.beats.slice(0, 5);
  assert.match(checkShort(short).errors.join('\n'), /beats: need 8-16/);
  const code = demo();
  code.beats[0].text = 'Your app runs select_star on the users_table every second.';
  assert.match(checkShort(code).errors.join('\n'), /no code, symbols or snake_case/);
});

test('concept short: a reply that fails the check gets one targeted repair with the errors, then passes', async () => {
  const good = demo();
  const { id, kind, voice, rate, audio, ...body } = good;
  const broken = JSON.parse(JSON.stringify(body));
  broken.heads[1].text = 'Then the reads pile up'; // no accent word
  const replies = ['```json\n' + JSON.stringify(broken) + '\n```', JSON.stringify(body)];
  const seen = [];
  const res = await writeShort({
    topic: 'Read replicas', id: 'test-read-replicas',
    callLLM: async (messages) => { seen.push(messages); return replies.shift(); },
  });
  assert.equal(res.ok, true);
  assert.equal(res.rounds, 2);
  assert.match(seen[1][1].content, /heads\[1\]: mark exactly ONE accent/);
  assert.match(seen[1][1].content, /JSON:/);
  assert.equal(res.spec.id, 'test-read-replicas');
  assert.equal(res.spec.kind, 'concept-short');
  assert.equal(res.spec.voice, SHORT_VOICE);
});

test('concept short: garbage replies start over, and the writer gives up after MAX_ROUNDS with the errors', async () => {
  let calls = 0;
  const res = await writeShort({ topic: 'X', id: 'test-xxxxxx', callLLM: async () => { calls++; return 'sorry, no JSON today'; } });
  assert.equal(res.ok, false);
  assert.equal(calls, 4);
  assert.throws(() => parseLoose('nothing'), /no JSON/);
  // the model never picks id / kind / voice
  const n = normalizeShort({ id: 'evil', kind: 'other', voice: 'en-US-Other', title: 't' }, 'real-id');
  assert.deepEqual([n.id, n.kind, n.voice], ['real-id', 'concept-short', SHORT_VOICE]);
  // a repair resends the body without the fixed fields
  const msg = buildRepairMessages('T', normalizeShort({ title: 't' }, 'abc-def'), ['e1'])[1].content;
  assert.ok(!msg.includes('"voice"') && msg.includes('e1'));
});

test('concept ideas: first new idea without a Short; a named topic wins; the shipped list is valid', () => {
  const ideas = [
    { id: 'a', topic: 'Done One', status: 'used' },
    { id: 'b', topic: 'Has A Short', status: 'new' },
    { id: 'c', topic: 'Next Up', status: 'new' },
  ];
  assert.equal(pickConceptIdea(ideas, [{ topic: 'has a short' }]).id, 'c');
  assert.equal(pickConceptIdea(ideas, [], 'done one').id, 'a');
  assert.deepEqual(pickConceptIdea(ideas, [], 'Brand New'), { id: 'manual', topic: 'Brand New', status: 'new' });
  assert.equal(pickConceptIdea([{ id: 'z', topic: 'Z', status: 'used' }], []), null);
  const doc = readJson(path.join(SHORTS, 'ideas.json'));
  const ids = doc.ideas.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, 'idea ids are unique');
  for (const i of doc.ideas) {
    assert.ok(i.topic && ['new', 'used'].includes(i.status), i.id);
    if (i.spec) assert.deepEqual(checkShort(readJson(path.join(ROOT, 'tech-render', i.spec))).errors, [], i.spec);
  }
});

test('concept short: description comes from the script — opening line, steps, hashtags, no < >', async () => {
  const { conceptDescription } = await import('../tech-render/write-short.mjs');
  const s = demo();
  const d = conceptDescription(s);
  assert.match(d, /^Why big apps use read replicas — explained/);
  assert.ok(d.includes(s.beats[0].text));
  assert.match(d, /• Reads go to the replicas/);
  assert.ok(!d.includes('*') && !/[<>]/.test(d));
  assert.match(d, /#shorts #Databases #readreplicas #howdevworks$/);
  assert.match(conceptDescription(s, { videoId: 'abc123', title: 'Some Episode' }), /Full episode: Some Episode → https:\/\/youtu\.be\/abc123/);
});

test('concept short: the related long episode needs a real keyword match and must already be public', async () => {
  const { relatedLongVideo } = await import('../tech-render/write-short.mjs');
  const uploads = [
    { style: 'diagram', videoId: 'Q', title: 'Why Is My Query Slow?', spec: 'q.json', publishAt: '2027-01-01T00:00:00Z' },
    { style: 'diagram', videoId: 'S', title: 'How SSH Actually Works', publishAt: '2027-03-01T00:00:00Z' },
    { videoId: 'C', title: 'N+1 queries in classic style' }, // not a diagram episode
  ];
  const load = (rel) => (rel === 'q.json' ? { chapters: [{ label: 'THE PROBLEM' }, { label: 'N+1 QUERIES' }] } : null);
  const t = Date.parse('2027-02-01T00:00:00Z');
  const n1 = { title: 'The N+1 Query Problem', tag: ['DATABASE', 'N+1 QUERIES'], heads: [] };
  assert.equal(relatedLongVideo(n1, uploads, load, t).videoId, 'Q');
  assert.equal(relatedLongVideo(n1, uploads, load, Date.parse('2026-12-01')), null, 'not public yet');
  const ssh = { title: 'What Happens in an SSH Handshake', tag: ['SECURITY', 'SSH'], heads: [] };
  assert.equal(relatedLongVideo(ssh, uploads, load, t), null, 'SSH episode not public until March');
  assert.equal(relatedLongVideo(ssh, uploads, load, Date.parse('2027-04-01')).videoId, 'S', 'title keyword "ssh" covered');
  assert.equal(relatedLongVideo(demo(), uploads, load, Date.parse('2027-04-01')), null, 'read replicas matches nothing');
});

test('comparison short: the hand-made B-tree vs hash Short passes; broken rounds and verdicts are caught', () => {
  const cmp = readJson(path.join(SHORTS, 'btree-vs-hash.json'));
  assert.equal(cmp.kind, 'compare-short');
  assert.deepEqual(checkShort(cmp).errors, []);
  const bad = JSON.parse(JSON.stringify(cmp));
  bad.rounds[2].beat = 2; // before round two
  bad.rounds[0].win = 'both';
  bad.sides = [bad.sides[0]];
  bad.verdict.beat = 4;
  bad.rounds[1].left = 'A very long answer that cannot fit inside one cell';
  const e = checkShort(bad).errors.join('\n');
  assert.match(e, /rounds\[2\]: rounds must come in order/);
  assert.match(e, /rounds\[0\]: win must be/);
  assert.match(e, /sides: exactly two sides/);
  assert.match(e, /verdict: beat 4 must come after the last round/);
  assert.match(e, /rounds\[1\]\.left: 1-34 chars/);
});

test('comparison short: the writer asks for the comparison shape and stamps the kind itself', async () => {
  const { buildShortMessages, normalizeShort } = await import('../tech-render/write-short.mjs');
  const m = buildShortMessages('Redis vs a database', null, 'compare');
  assert.match(m[0].content, /"rounds":/);
  assert.match(m[1].content, /^COMPARE: Redis vs a database/);
  assert.equal(normalizeShort({ kind: 'concept-short' }, 'x-y-z-1', 'compare').kind, 'compare-short');
  const doc = readJson(path.join(SHORTS, 'ideas.json'));
  const kinds = doc.ideas.filter((i) => i.status === 'new').slice(0, 6).map((i) => i.kind || 'concept');
  assert.ok(kinds.includes('compare') && kinds.includes('concept'), 'concept and comparison Shorts alternate');
});
