// Flow writer (tech-render/write-flow.mjs): outline + concepts merge into one spec with the intro
// as sentence 0; autoFixFlow repairs mechanical mistakes; the write loop rewrites broken concepts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeFlow, autoFixFlow, validateOutline, writeFlow } from '../tech-render/write-flow.mjs';
import { checkFlow } from '../tech-render/check-flow.mjs';
import { overlaps } from '../tech-render/src/flow/layout.ts';

const outline = () => validateOutline({
  title: 'How a Request Finds Its Server', label: 'Client-Server', area: 'networking', intro: 'By the end you will know where your tap goes.',
  concepts: [{ title: 'The Tap', goal: 'hook', beats: 3 }, { title: 'Client', goal: 'c', beats: 3 }, { title: 'Server', goal: 's', beats: 3 }, { title: 'Recap', goal: 'r', beats: 3 }],
});
const concept = (k) => ({
  beats: [`You tap refresh on screen ${k}.`, 'The server answers in ninety milliseconds.', 'Then the screen updates.'],
  keys: [{ t: 'Tap', sub: 'a request', b: 0, at: 'tap' }],
  scenes: [{
    b: 0,
    items: [
      { id: 'app', type: 'node', icon: 'smartphone', title: 'App', x: 20, y: 50 },
      { id: 'srv', type: 'node', icon: 'server', title: 'Server', x: 78, y: 50 },
      { id: 'e', type: 'edge', from: 'app', to: 'srv' },
      { id: 't', type: 'counter', x: 50, y: 8, fmt: '{} ms', value: 0 },
      { id: 'ta', type: 'tag', on: 'app', text: 'client' }, { id: 'ts', type: 'tag', on: 'srv', text: 'server' },
    ],
    cues: [
      { b: 0, at: 'tap', do: 'in', id: 'app' }, { b: 0, at: 'refresh', do: 'draw', id: 'e' },
      { b: 1, at: 'server', do: 'in', id: 'srv' }, { b: 1, at: 'ninety', do: 'count', id: 't', to: 90 }, { b: 2, at: 'screen', do: 'pulse', id: 'app' },
      { b: 0, at: 'tap', do: 'in', id: 'ta' }, { b: 1, at: 'server', do: 'in', id: 'ts' },
    ],
  }],
});

test('write-flow: merge puts the intro first and shifts every concept by its offset', () => {
  const o = outline();
  assert.equal(o.area, 'NETWORKING');
  const spec = mergeFlow(o, [0, 1, 2, 3].map(concept), { id: 'x' });
  assert.equal(spec.beats[0].text, o.intro);
  assert.deepEqual(spec.concepts.map((c) => c.b), [1, 4, 7, 10]);
  assert.equal(spec.concepts[1].scenes[0].cues[0].b, 4);
  assert.equal(spec.concepts[2].keys[0].b, 7);
  assert.equal(spec.total, 4);
  assert.deepEqual(checkFlow(spec).errors.filter((e) => !e.startsWith('longform')), []);
});

test('write-flow: autoFix repairs synonyms, missing words, overlaps, uncued items, undrawn edges and still sentences', () => {
  const c = concept(0);
  const s = c.scenes[0];
  s.items.push({ id: 'db', type: 'database', title: 'DB', x: 21, y: 52 });                    // synonym type + overlaps "app"
  s.items.push({ id: 'e2', type: 'edge', from: 'srv', to: 'db' });                           // sent before drawn
  s.items.push({ id: 'ghosty', type: 'sparkle', x: 50, y: 50 });                             // unknown type
  s.cues.push({ b: 1, at: 'server', do: 'appear', id: 'db' });                               // synonym action
  s.cues.push({ b: 1, at: 'answers', do: 'send', id: 'e2' });
  s.cues.push({ b: 0, at: 'quantum', do: 'pulse', id: 'app' });                              // word not in the sentence
  s.cues = s.cues.filter((q) => q.b !== 2);                                                  // sentence 2 now still
  const spec = mergeFlow(outline(), [c, concept(1), concept(2), concept(3)], { id: 'x' });
  const n = autoFixFlow(spec);
  assert.ok(n >= 5, `fixed ${n}`);
  const sc = spec.concepts[0].scenes[0];
  assert.equal(sc.items.find((i) => i.id === 'db').type, 'db');
  assert.ok(!sc.items.some((i) => i.id === 'ghosty'));
  assert.deepEqual(overlaps(sc.items), [], 'the database was moved off the app card');
  assert.ok(sc.cues.some((q) => q.id === 'db' && q.do === 'in'));
  assert.ok(sc.cues.some((q) => q.id === 'e2' && q.do === 'draw'), 'an edge is drawn before it sends');
  assert.ok(!sc.cues.some((q) => q.at === 'quantum'));
  assert.ok(sc.cues.some((q) => q.b === 3), 'the still sentence got a cue');
  assert.deepEqual(checkFlow(spec).errors.filter((e) => !e.startsWith('longform')), []);
});

test('write-flow: the loop writes outline + concepts and rewrites a concept whose cues point at a missing item', async () => {
  const calls = [];
  let broken = true;
  const callLLM = async (messages) => {
    const user = messages[1].content;
    calls.push(user.slice(0, 40));
    if (!user.includes('THIS CONCEPT')) return JSON.stringify({ ...outline(), concepts: outline().concepts.map((c) => ({ ...c, beats: 12 })) });
    const k = Number(/THIS CONCEPT: (\d+)\./.exec(user)[1]) - 1;
    const n = Number(/exactly (\d+) sentences/.exec(user)[1]);
    const base = concept(k);
    base.beats = Array.from({ length: n }, (_, i) => `Sentence ${i} tells you about the server and the app in plain words for the viewer.`);
    // a scene every 4 sentences, a cue on every sentence
    base.scenes = [];
    for (let b0 = 0; b0 < n; b0 += 4) {
      const sc = structuredClone(concept(k).scenes[0]);
      sc.b = b0;
      sc.cues = [{ b: b0, at: 'app', do: 'in', id: 'app' }, { b: b0, at: 'server', do: 'in', id: 'srv' }, { b: b0, at: 'app', do: 'draw', id: 'e' }];
      for (let b = b0 + 1; b < Math.min(n, b0 + 4); b++) sc.cues.push({ b, at: 'server', do: 'send', id: 'e' });
      base.scenes.push(sc);
    }
    if (k === 1 && broken) { broken = false; base.scenes[1].b = 0; } // two scenes at sentence 0: broken order
    return JSON.stringify(base);
  };
  const res = await writeFlow({ topic: 'T', id: 'x', callLLM, beatTarget: 48 });
  assert.equal(res.ok, true, (res.errors || []).join('\n'));
  assert.ok(calls.length >= 5);
  assert.equal(res.spec.kind, 'flow');
  assert.equal(res.spec.concepts.length, 4);
});

test('write-flow --short: one reply becomes a vertical flow Short; a too-long Short is rewritten with its errors', async () => {
  const { writeFlowShort } = await import('../tech-render/write-flow.mjs');
  const reply = (n) => JSON.stringify({
    title: 'How DNS Works', label: 'DNS', area: 'networking', thumb: 'DNS in 30s',
    beats: Array.from({ length: n }, (_, i) => `Your laptop asks the resolver for step ${i} of the name.`),
    keys: [{ t: 'Name → IP', sub: 'what DNS does', b: 0, at: 'resolver' }],
    scenes: [0, 3, 6].filter((b) => b < n).map((b) => ({
      b,
      items: [{ id: 'you', type: 'node', size: 'sm', icon: 'laptop', title: 'Laptop', x: 50, y: 14 }, { id: 'rs', type: 'node', size: 'sm', icon: 'server', title: 'Resolver', x: 50, y: 70 },
        { id: 'e', type: 'edge', from: 'you', to: 'rs' }, { id: 'tc', type: 'tag', on: 'you', text: 'cache' }, { id: 'tr', type: 'tag', on: 'rs', text: 'ISP' }],
      cues: [{ b, at: 'laptop', do: 'in', id: 'you' }, { b, at: 'resolver', do: 'in', id: 'rs' }, { b, at: 'asks', do: 'draw', id: 'e' },
        { b, at: 'laptop', do: 'in', id: 'tc' }, { b, at: 'resolver', do: 'in', id: 'tr' },
        ...Array.from({ length: 2 }, (_, k) => ({ b: b + 1 + k, at: 'asks', do: 'send', id: 'e' })).filter((q) => q.b < n)],
    })),
  });
  const seen = [];
  const callLLM = async (m) => { seen.push(m[1].content); return reply(seen.length === 1 ? 30 : 9); }; // 30 sentences = too long
  const res = await writeFlowShort({ topic: 'DNS', id: 'fs-x', callLLM });
  assert.equal(res.ok, true, (res.errors || []).join('\n'));
  assert.equal(seen.length, 2);
  assert.ok(seen[1].includes('a Short must run 20-58 s'), 'the rewrite is told why');
  const s = res.spec;
  assert.equal(s.kind, 'flow-short');
  assert.equal(s.subStyle, 'marker');
  assert.equal(s.chapter.tag, 'NETWORKING');
  assert.equal(s.concepts.length, 1);
});
