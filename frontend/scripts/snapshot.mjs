// Build-time snapshot of the pipeline's committed state → src/generated/pipeline.json.
// Runs before `vite` / `vite build` (npm predev/prebuild). Reads only files committed in
// this repo — no tokens, no network — so the dashboard shows the real ledgers as of the
// commit it was built from. A missing source (e.g. a host that only ships frontend/)
// becomes `null` and the UI says so instead of failing the build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(HERE, '..');
const REPO = path.resolve(FRONTEND, '..');
const OUT = path.join(FRONTEND, 'src', 'generated', 'pipeline.json');

const rel = (p) => path.join(REPO, p);
function readJson(p) {
  try { return JSON.parse(fs.readFileSync(rel(p), 'utf8')); } catch { return null; }
}

// editorial gate verdicts (same module Publish uses) — optional
let editorialCheck = null;
try {
  ({ editorialCheck } = await import(pathToFileURL(rel('tools/editorial.mjs')).href));
} catch { /* gate not available in this checkout */ }

// --- tech lane ledgers
const published = readJson('state/published.json');
const longUploads = published
  ? published.uploads.map((u) => ({
      title: u.title || u.topic || '(untitled)',
      topic: u.topic || null,
      videoId: u.videoId || null,
      date: u.date || null,
      publishAt: u.publishAt || null,
    }))
  : null;

const shortsLedger = readJson('state/shorts-published.json');
const shorts = shortsLedger
  ? shortsLedger.uploads.map((u) => ({
      title: u.title || u.topic || '(untitled)',
      topic: u.topic || null,
      videoId: u.videoId || null,
      date: u.date || null,
    }))
  : null;

// --- topic bank: open ideas in the same order Publish ranks them, with the gate verdict
const bankRaw = readJson('state/tech-topic-bank.json');
let bank = null;
if (bankRaw) {
  const now = Date.now();
  const waveLive = (t) => Boolean(t.wave && (!t.expires || new Date(t.expires).getTime() > now));
  const counts = {};
  for (const t of bankRaw.topics) counts[t.status] = (counts[t.status] || 0) + 1;
  const open = bankRaw.topics
    .filter((t) => t.status === 'new')
    .sort((a, b) => (waveLive(b) ? 1 : 0) - (waveLive(a) ? 1 : 0)
      || (b.curated ? 1 : 0) - (a.curated ? 1 : 0)
      || (b.score || 0) - (a.score || 0))
    .map((t) => {
      const verdict = editorialCheck ? editorialCheck(t.title) : null;
      return {
        id: t.id || t.title,
        title: t.title,
        score: t.score ?? null,
        source: t.source || null,
        addedAt: t.addedAt || null,
        curated: Boolean(t.curated),
        wave: waveLive(t),
        expires: t.expires || null,
        // curated topics skip the gate by design (tools/editorial.mjs → pickable)
        gate: t.curated ? 'curated' : verdict ? (verdict.ok ? 'pass' : 'fail') : 'unknown',
        reasons: !t.curated && verdict && !verdict.ok ? verdict.reasons.map((r) => r.split(' (')[0]) : [],
      };
    });
  bank = { updated: bankRaw.updated || null, counts, open };
}

// --- Urdu lane: queue of record + the episode scripts themselves
const WORDS_PER_SEC = 3.1; // same calibration as urdu-render/check-episode.mjs
const words = (t) => String(t || '').split(/\s+/).filter(Boolean).length;
const queue = readJson('state/urdu-queue.json');
let urdu = null;
if (queue) {
  const done = new Set(queue.done || []);
  const epDir = rel('urdu-render/episodes');
  const onDisk = fs.existsSync(epDir)
    ? fs.readdirSync(epDir).filter((f) => f.endsWith('.json')).map((f) => `episodes/${f}`)
    : [];
  // order: published (done order) → queued (queue order) → scripts not in the queue
  const order = [...(queue.done || []), ...(queue.queue || []).filter((s) => !done.has(s))];
  for (const s of onDisk.sort()) if (!order.includes(s)) order.push(s);
  const episodes = order.map((script) => {
    const ep = readJson(`urdu-render/${script}`);
    const status = done.has(script) ? 'done' : (queue.queue || []).includes(script) ? 'queued' : 'unqueued';
    if (!ep) return { script, slug: path.basename(script, '.json'), status, missing: true };
    // yt.title law: "<English keyword> — <Urdu hook> | #history"
    const t = String(ep.yt?.title || '');
    const [en, rest = ''] = t.split(' — ');
    const ur = rest.split(' | ')[0].trim();
    const phrases = Array.isArray(ep.phrases) ? ep.phrases : [];
    const nWords = phrases.reduce((n, p) => n + words(p.text), 0);
    const estSec = phrases.reduce((s, p) => s + Math.max(words(p.text) / WORDS_PER_SEC + 0.7, 2.4), 0)
      + (ep.titleCard ? 2.6 : 0) + (ep.endCard ? 3.2 : 0) + 0.4;
    return {
      script,
      slug: ep.slug || path.basename(script, '.json'),
      status,
      title: (en || t || ep.slug).trim(),
      titleUr: ur || null,
      headline: ep.titleCard?.headline || null,
      words: nWords,
      phrases: phrases.length,
      estSec: Math.round(estSec),
      shorts: Array.isArray(ep.shorts) ? ep.shorts.map((s) => s.title).filter(Boolean) : [],
    };
  });
  urdu = { episodes };
}

// --- diagram lane ledger
const specIndex = readJson('tech-render/specs/index.json');
const diagram = specIndex
  ? {
      updated: specIndex.updated || null,
      specs: (specIndex.specs || []).map((s) => ({
        file: s.file,
        topic: s.topic || s.file,
        status: s.status || 'new',
        longform: Boolean(s.longform),
        note: s.note || null,
      })),
    }
  : null;

// --- workflows: names + crons straight from .github/workflows
let workflows = null;
const wfDir = rel('.github/workflows');
if (fs.existsSync(wfDir)) {
  workflows = fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)).sort().map((file) => {
    const text = fs.readFileSync(path.join(wfDir, file), 'utf8');
    const name = (/^name:\s*(.+)$/m.exec(text)?.[1] || file).trim().replace(/^["']|["']$/g, '');
    const crons = [...text.matchAll(/^\s*-\s*cron:\s*["']?([^"'\n]+?)["']?\s*$/gm)].map((m) => m[1].trim());
    return { id: file.replace(/\.ya?ml$/, ''), file, name, crons, dispatch: /workflow_dispatch/.test(text) };
  });
}

const snapshot = {
  generatedAt: new Date().toISOString(),
  longUploads,
  shorts,
  bank,
  urdu,
  diagram,
  workflows,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(snapshot, null, 2) + '\n');
const n = (x) => (x ? x.length : 'n/a');
console.log(`[snapshot] ${path.relative(FRONTEND, OUT)}: ${n(longUploads)} long, ${n(shorts)} shorts, `
  + `${bank ? bank.open.length : 'n/a'} open ideas, ${urdu ? urdu.episodes.length : 'n/a'} urdu scripts, `
  + `${diagram ? diagram.specs.length : 'n/a'} diagram specs, ${n(workflows)} workflows`);
