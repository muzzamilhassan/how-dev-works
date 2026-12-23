// Run: node --test tools/
// Cases are real titles this pipeline has seen (state/published.json, shorts ledger,
// topic-bank history) — the rejects are ones that actually went out before the gate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editorialCheck, pickable } from './editorial.mjs';

const ACCEPT = [
  'How Git Actually Works',
  'What Really Happens When You Type a URL and Press Enter',
  'Inside the V8 Engine: How JavaScript Gets Fast',
  'Promises vs Async/Await: What Actually Happens',
  'Garbage Collection Explained',
  'How React Re-Renders (and Why Your App Gets Slow)',
  'The Hidden Bugs Behind Duplicate API Requests',
  'Postgres vs. MySQL: What Actually Differs', // "vs." is not a sentence end
  'How TCP Actually Works',
];

const REJECT = [
  'Learn How to Design Software Systems Like a Senior Engineer in Our New Course', // course ad
  'Front-end fast money with Adam Argyle', // podcast guest
  'How I built my own OS', // first person
  'How we made a 9 MB WebAssembly module feel faster without removing a single byte',
  'How to speed up the Rust compiler in September 2026', // dated how-to
  'Dear Coder: Open This If You\'re Feeling AI FOMO', // drama
  'How the Claude Code team thinks about verification', // a team's process
  'No more tech debt', // not explainer-shaped
  'What code looks like when you\'re blind', // bare "What …" no longer passes
  'Stop building side projects. Nobody cares — and here\'s the uncomfortable math.',
  'How fast is the web? Explore billions of real-user measurements with BEACON', // pitch
  'How To Become A 10x Programmer', // how-to / self-help
  'Tailwind has a huge problem...',
  'What do you think I should make next?',
  'Astro 7.4',
];

test('accepts our explainer-style titles', () => {
  for (const t of ACCEPT) assert.equal(editorialCheck(t).ok, true, `should accept: ${t} — ${editorialCheck(t).reasons}`);
});

test('rejects headlines that went out before the gate', () => {
  for (const t of REJECT) {
    const r = editorialCheck(t);
    assert.equal(r.ok, false, `should reject: ${t}`);
    assert.ok(r.reasons.length > 0, `a rejection must say why: ${t}`);
  }
});

test('hand-picked topics bypass the gate; raw ones do not', () => {
  assert.equal(pickable({ title: 'Database Connections Are Expensive', curated: true }), true);
  assert.equal(pickable({ title: 'Database Connections Are Expensive' }), false);
  assert.equal(pickable(null), false);
});
