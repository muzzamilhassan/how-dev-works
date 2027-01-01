// refill-short-ideas — keep shorts/ideas.json stocked for one Short a day.
//   node refill-short-ideas.mjs [--min 10] [--count 20]
// When fewer than --min ideas are "new", asks the LLM for --count more (about a third "X vs Y"
// comparisons), drops any topic already in the list or already uploaded, and appends the rest as
// status "new" (ids cs-NN / cmp-NN). Prints "REFILL +N" (0 when nothing was needed or added).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { callShortLLM, parseLoose } from './write-short.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const IDEAS = path.join(HERE, 'shorts', 'ideas.json');
const UPLOADS = path.join(HERE, '..', 'state', 'shorts-published.json');

export const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export function buildRefillMessages(existing, count) {
  return [
    { role: 'system', content: `You plan YouTube Shorts for "How Dev Works", a channel that explains how software really works to developers.
Return ONLY minified JSON: {"ideas":[{"topic":"<= 60 chars","kind":"concept"|"compare"}, ...exactly ${count}]}
- concept: one mechanism a developer uses daily but never looked inside ("What a Database Index Really Is", "How HTTPS Keeps Secrets").
- compare: two things a developer must choose between ("Redis vs Memcached", "REST vs gRPC"). About a third of the ideas.
- Concrete, searchable, evergreen; backend, databases, networking, system design, security, OS, tooling. No duplicates of the list below.` },
    { role: 'user', content: 'ALREADY USED OR PLANNED (do not repeat or rephrase these):\n' + existing.map((t) => '- ' + t).join('\n') },
  ];
}

export function mergeIdeas(doc, fresh, uploads = []) {
  const seen = new Set([...doc.ideas.map((i) => norm(i.topic)), ...uploads.map((u) => norm(u.topic || u.title))]);
  const next = (prefix) => {
    const nums = doc.ideas.map((i) => String(i.id || '')).filter((id) => id.startsWith(prefix + '-')).map((id) => Number(id.split('-')[1]) || 0);
    return prefix + '-' + String((nums.length ? Math.max(...nums) : 0) + 1).padStart(2, '0');
  };
  let added = 0;
  for (const f of fresh) {
    const topic = String(f?.topic || '').trim().slice(0, 80);
    if (!topic || seen.has(norm(topic))) continue;
    const kind = f.kind === 'compare' || /\bvs\.?\b/i.test(topic) ? 'compare' : 'concept';
    doc.ideas.push({ id: next(kind === 'compare' ? 'cmp' : 'cs'), topic, ...(kind === 'compare' ? { kind: 'compare' } : {}), status: 'new', added: new Date().toISOString().slice(0, 10) });
    seen.add(norm(topic));
    added++;
  }
  return added;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? Number(process.argv[i + 1]) : d; };
  const min = arg('min', 10), count = arg('count', 20);
  const doc = JSON.parse(fs.readFileSync(IDEAS, 'utf8'));
  const left = doc.ideas.filter((i) => i.status === 'new').length;
  if (left >= min) { console.log(`[refill] ${left} new ideas (>= ${min}) — nothing to do`); console.log('REFILL +0'); process.exit(0); }
  let uploads = [];
  try { uploads = JSON.parse(fs.readFileSync(UPLOADS, 'utf8')).uploads || []; } catch { /* no ledger yet */ }
  const existing = [...doc.ideas.map((i) => i.topic), ...uploads.map((u) => u.topic || u.title)].filter(Boolean);
  const reply = parseLoose(await callShortLLM(buildRefillMessages(existing, count), (m) => console.log('[refill] ' + m)));
  const added = mergeIdeas(doc, Array.isArray(reply?.ideas) ? reply.ideas : []);
  doc.updated = new Date().toISOString();
  fs.writeFileSync(IDEAS, JSON.stringify(doc, null, 2) + '\n');
  console.log(`[refill] ${left} new ideas left — added ${added}`);
  console.log('REFILL +' + added);
}
