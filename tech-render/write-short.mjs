// write-short — an AI-written standalone concept Short (shorts/<id>.json, rendered by
// src/ConceptShort.tsx through make.mjs):
//   node write-short.mjs --topic "Why Databases Use a Write-Ahead Log" [--brief "..."]
// Prints the written file's path on the last line ("WROTE shorts/<id>.json").
//
// Loop: generate → check-short → (errors) one repair request with the error list and the
// JSON → check again; up to MAX_ROUNDS model calls. Keys (free tiers): GEMINI_API_KEY,
// CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID, GROQ_API_KEY — tried in that order. A Short
// is ~3k tokens, so this client skips write-spec.mjs's long-episode workarounds.
import fs from 'fs';
import https from 'https';
import path from 'path';
import { fileURLToPath } from 'url';
import { checkShort, SHORT_RULES as R, SHORT_ICONS, COMPARE_RULES as CR } from './check-short.mjs';
import { VOICE_RULES } from './voice-rules.mjs';
import { HASHTAG, topicCategory } from '../tools/topic-category.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SHORT_VOICE = 'gemini:Charon';
export const MAX_ROUNDS = 4;

export const SHORT_RULES_TEXT = `You write ONE standalone YouTube Short (60-80 s) that explains ONE software concept from
start to finish for developers, as JSON for a renderer. The screen shows: a topic breadcrumb, a serif
headline with ONE italic accent word, ONE diagram card that changes state through the whole Short, and
captions. Story shape: the everyday setup → the problem (with a concrete number) → why it hurts → the fix,
step by step on the same diagram → one catch or limit → a one-line recap that names the concept.

JSON shape (minified, no comments):
{"title":"<YouTube title, plain, ≤ 70 chars, the concept named>","cover":"<cover headline ≤ 40 chars with ONE *accent* word>",
 "tag":["<AREA, e.g. DATABASE>","<CONCEPT, e.g. READ REPLICAS>"],
 "beats":[{"text":"<one spoken sentence>"}, ...],
 "heads":[{"beat":0,"text":"<headline ≤ ${R.headChars} chars with exactly ONE *accent* word>"}, ...],
 "nodes":[{"id":"app","label":"APP","sub":"your server","icon":"server","col":0,"row":1,"beat":0}, ...],
 "links":[{"id":"q","from":"app","to":"db","beat":1,"label":"query","pulse":true}, ...],
 "tags":[{"text":"1,000 READS / SEC","beat":2,"until":5}, ...],
 "marks":[{"node":"db","beat":4,"until":6,"kind":"bad","note":"OVERLOADED"}, ...]}

Rules (checked by a program — a reply that breaks one is sent back):
- beats: ${R.beats[0]}-${R.beats[1]} sentences, ${R.beatWords[0]}-${R.beatWords[1]} words each, ${R.words[0] + 20}-${R.words[1] - 20} words in total. Spoken
  English for a developer: "you", concrete numbers, no code, no symbols, no snake_case read aloud.
- heads: ${R.heads[0]}-${R.heads[1]}, the first at beat 0, a new one at each step of the story; each ≤ ${R.headChars} chars, exactly one
  *accent* word or short phrase in stars. Short, punchy, like "Too many connections *overload* the DB".
- nodes: ${R.nodes[0]}-${R.nodes[1]} boxes on a 3x3 grid inside the card: col 0-2 (left→right), row 0-2 (top→bottom). label ≤ ${R.nodeLabel}
  chars in CAPS, sub ≤ ${R.nodeSub} chars lowercase, icon one of: ${SHORT_ICONS.join(', ')}.
  A stack (pool, queue, replicas, shards) is ONE node with "items":["CONN 1","CONN 2","CONN 3"] (2-${R.items}, ≤ ${R.itemChars} chars) and
  optional "hot":[{"beat":7,"item":0}] to light items up. A stack with 4 items must sit in row 1.
  Each box pops on the beat whose sentence names it. At most ${R.maxNodesOnScreen} boxes at once, never two in one grid cell.
  Use "until" to remove a box when the story is done with it.
- links: from/to are node ids, both boxes on screen for the link's whole life. label ≤ ${R.linkLabel} chars. "dash":true for a
  copy/async path, "pulse":true for something travelling now, "many":10 for a tangle (too many connections / requests).
  At most ${R.maxLinksOnScreen} links at once: give finished ones an "until".
- tags: pills with a number or state, ≤ ${R.tagChars} chars, "at":"top" (default) or "bottom" (the result line).
- marks: kind "bad" (× badge: overloaded, failing), "ok" (✓ badge: fixed), "busy" (working); note ≤ ${R.noteChars} chars.
- Something on screen changes at least every 2-3 beats: a head, box, link, tag, mark or hot item.
- Keep the picture small and clear: one flow, left to right, 2-4 boxes. The card must make sense with the sound off.
${VOICE_RULES}`;

const EXAMPLE = JSON.stringify({
  title: 'Read Replicas: How Databases Handle More Reads', cover: 'Why big apps use *read replicas*', tag: ['DATABASE', 'READ REPLICAS'],
  beats: [{ text: 'Your app sends every query to one database.' }, { text: 'Then traffic grows, and you get a thousand reads every second.' }, { text: '…' }],
  heads: [{ beat: 0, text: 'One database does *everything*' }, { beat: 1, text: 'Then the reads *pile up*' }],
  nodes: [{ id: 'app', label: 'APP', sub: 'your server', icon: 'server', col: 0, row: 1, beat: 0 }, { id: 'primary', label: 'PRIMARY', sub: 'database', icon: 'database', col: 2, row: 0, beat: 0 },
    { id: 'replicas', label: 'REPLICAS', col: 2, row: 2, beat: 5, items: ['REPLICA 1', 'REPLICA 2', 'REPLICA 3'], hot: [{ beat: 8, item: 0 }] }],
  links: [{ id: 'flood', from: 'app', to: 'primary', beat: 1, until: 5, many: 10 }, { id: 'copy', from: 'primary', to: 'replicas', beat: 6, label: 'copy', dash: true }],
  tags: [{ text: '1,000 READS / SEC', beat: 1, until: 5 }], marks: [{ node: 'primary', beat: 4, until: 5, kind: 'bad', note: 'OVERLOADED' }],
});

// next idea to make: the one named by topicArg (matched by topic, else a one-off), or the first
// status:"new" idea whose topic has no Short yet
const normT = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
export function pickConceptIdea(ideas, uploads, topicArg) {
  const used = new Set((uploads ?? []).map((u) => normT(u.topic)));
  if (topicArg) return (ideas ?? []).find((i) => normT(i.topic) === normT(topicArg)) || { id: 'manual', topic: topicArg, status: 'new' };
  return (ideas ?? []).find((i) => i.status === 'new' && !used.has(normT(i.topic))) || null;
}

// ---------- upload metadata
const STOP = new Set(('the a an and or of to in on for with without is are be your you it its how why what when where which ' +
  'who that this these those does do vs into from by at as actually really explained works work database databases data ' +
  'seconds second 60 90 one two problem fix catch trap recap step steps proof number').split(' '));
export const keywords = (t) => new Set(String(t || '').toLowerCase().replace(/\*/g, '').split(/[^a-z0-9+]+/)
  .map((w) => (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
  .filter((w) => w.length >= 3 && !STOP.has(w) || /\d\+\d|\+/.test(w)));

// the long episode a concept Short belongs with: the public diagram upload sharing the most
// keywords (title, topic, chapter labels) with the Short's title, breadcrumb and headlines —
// at least MIN_SHARED, or every keyword of the episode's title — so a vague overlap never links
// the wrong video. loadSpec(rel) → spec | null.
export const MIN_SHARED = 2;
export function relatedLongVideo(spec, uploads, loadSpec = () => null, now = Date.now()) {
  const mine = keywords([spec.title, spec.cover, ...(spec.tag || []), ...(spec.heads || []).map((h) => h.text)].join(' '));
  let best = null;
  for (const u of uploads || []) {
    if (u.style !== 'diagram' || !u.videoId) continue;
    if (u.publishAt && new Date(u.publishAt).getTime() > now) continue; // not public yet
    const ep = u.spec ? loadSpec(u.spec) : null;
    const theirs = keywords([u.title, u.topic, ...(ep?.chapters || []).map((c) => c.label)].join(' '));
    const shared = [...mine].filter((w) => theirs.has(w));
    // …or the Short contains every keyword of the episode's title ("How SSH Actually Works" → ssh)
    const titleWords = [...keywords(u.title)];
    const covers = titleWords.length > 0 && titleWords.every((w) => mine.has(w));
    if ((shared.length >= MIN_SHARED || covers) && (!best || shared.length > best.shared.length)) best = { videoId: u.videoId, title: u.title, shared };
  }
  return best;
}

// the Short's description, from its own script: what it explains, the opening line, the steps
// (its headlines), the full episode when there is one, and topic hashtags. No "<" or ">"
// (YouTube rejects them).
export function conceptDescription(spec, related = null) {
  const plain = (t) => String(t || '').replace(/\*/g, '').replace(/[<>]/g, '').trim();
  const lines = [plain(spec.cover || spec.title) + ' — explained in about a minute.', '', plain(spec.beats?.[0]?.text)];
  // concept Shorts list their headlines; flow Shorts their key points
  const steps = spec.heads ? spec.heads.slice(1, 6).map((h) => '• ' + plain(h.text))
    : (spec.concepts?.[0]?.keys || []).slice(0, 5).map((k) => '• ' + plain(k.t) + (k.sub ? ' — ' + plain(k.sub) : ''));
  if (steps.length) lines.push('', 'In this Short:', ...steps);
  if (related) lines.push('', 'Full episode: ' + plain(related.title) + ' → https://youtu.be/' + related.videoId);
  const tagWords = [...(spec.tag || []), spec.title].join(' ');
  const topical = HASHTAG[topicCategory(tagWords)];
  const own = '#' + plain((spec.tag || []).slice(-1)[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const tags = ['#shorts', topical, own.length > 2 && own.length <= 25 ? own : null, '#howdevworks'].filter(Boolean);
  lines.push('', [...new Set(tags)].join(' '));
  return lines.join('\n');
}

// ---------- "X vs Y" comparison Shorts (kind compare-short, src/ComparisonShort.tsx)
export const COMPARE_RULES_TEXT = `You write ONE YouTube Short (60-100 s) that compares TWO things a developer must choose between,
as JSON for a renderer. The screen shows a breadcrumb, a serif headline with ONE italic accent word, two side cards
(X vs Y), one row per round that fills in as it is narrated (the winner's cell lights up with a check), round tabs,
and a verdict card. Story: what both are for (one line each) → 3-5 rounds, each a concrete difference with a real
fact or number → a fair verdict: when to pick each one.

JSON shape (minified, no comments):
{"title":"<YouTube title ≤ 70 chars, e.g. \"B-Tree vs Hash Index: Which One Should You Use?\">","cover":"<≤ 40 chars, ONE *accent* word>",
 "tag":["<AREA, e.g. DATABASE>","<X VS Y, ≤ 24 chars>"],
 "beats":[{"text":"<one spoken sentence>"}, ...],
 "heads":[{"beat":0,"text":"<≤ ${R.headChars} chars, exactly ONE *accent* word>"}, ...],
 "sides":[{"name":"<X, ≤ ${CR.sideName} chars CAPS>","sub":"<≤ ${CR.sideSub} chars>","icon":"<icon>"},{"name":"<Y>","sub":"...","icon":"<icon>"}],
 "rounds":[{"label":"<≤ ${CR.roundLabel} chars CAPS>","beat":<int>,"left":"<X's answer ≤ ${CR.cell} chars>","right":"<Y's answer ≤ ${CR.cell} chars>","win":"left"|"right"|"tie"}, ...],
 "verdict":{"beat":<int, after the last round>,"left":"<pick X if … ≤ ${CR.verdict} chars>","right":"<pick Y if … ≤ ${CR.verdict} chars>"}}

Rules (checked by a program — a reply that breaks one is sent back):
- beats: ${CR.beats[0]}-${CR.beats[1]} sentences, ${R.beatWords[0]}-${R.beatWords[1]} words each, ${CR.words[0] + 10}-${CR.words[1] - 20} words in total. Spoken English for a
  developer: "you", concrete numbers, no code or symbols read aloud. Announce each round in its own short sentence
  ("Round two: ranges.") on the round's beat, then explain it in the next one or two sentences.
- heads: a new one at beat 0 and at every round and at the verdict; exactly one *accent* word each.
- rounds: ${CR.rounds[0]}-${CR.rounds[1]}, in order, each on a later beat. Answers are short noun phrases, not sentences. Be fair: the
  winner of a round must really be better at it, and the verdict names a real case for EACH side.
- icon one of: ${SHORT_ICONS.join(', ')}.
${VOICE_RULES}`;

const COMPARE_EXAMPLE = JSON.stringify({
  title: 'B-Tree vs Hash Index: Which One Should You Use?', cover: 'B-tree or *hash* index?', tag: ['DATABASE', 'B-TREE VS HASH'],
  beats: [{ text: 'Your database can index a column in two very different ways.' }, { text: 'Round one: find one exact value.' }, { text: '…' }],
  heads: [{ beat: 0, text: 'Two ways to *find* a row' }, { beat: 1, text: 'Round one: *exact* match' }],
  sides: [{ name: 'B-TREE', sub: 'sorted pages', icon: 'database' }, { name: 'HASH', sub: 'buckets', icon: 'key' }],
  rounds: [{ label: 'EXACT', beat: 1, left: 'Fast: a few page reads', right: 'Fast: about one read', win: 'right' }],
  verdict: { beat: 11, left: 'you filter by ranges or sort — almost always', right: 'you only look up exact, long keys' },
});

export const slugify = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const rulesFor = (kind) => (kind === 'compare' ? COMPARE_RULES_TEXT : SHORT_RULES_TEXT);
export function buildShortMessages(topic, brief, kind = 'concept') {
  return [
    { role: 'system', content: rulesFor(kind) + '\nA shortened example of the shape (write a FULL one):\n' + (kind === 'compare' ? COMPARE_EXAMPLE : EXAMPLE) },
    { role: 'user', content: (brief ? 'EDITORIAL BRIEF: ' + brief + '\n' : '') + (kind === 'compare' ? 'COMPARE: ' : 'CONCEPT: ') + topic + '\nReply with the JSON only.' },
  ];
}
export function buildRepairMessages(topic, spec, errors, kind = 'concept') {
  const { id, kind: _k, voice, rate, audio, ...body } = spec;
  return [
    { role: 'system', content: rulesFor(kind) },
    { role: 'user', content: `CONCEPT: ${topic}\nThis Short was rejected by the checker. Fix EVERY error below and keep everything else. Reply with the full corrected JSON only.\nERRORS:\n- ${errors.join('\n- ')}\nJSON:\n${JSON.stringify(body)}` },
  ];
}
export function parseLoose(text) {
  const t = String(text || '').replace(/```json|```/g, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no JSON object in the reply');
  return JSON.parse(t.slice(a, b + 1));
}
// the fields the renderer needs that the model must not choose
export function normalizeShort(raw, id, kind = 'concept') {
  return { audio: { music: true, sfx: false }, ...raw, id, kind: kind === 'compare' ? 'compare-short' : 'concept-short', voice: SHORT_VOICE, rate: '+0%' };
}

export async function writeShort({ topic, brief, id, kind = 'concept', callLLM, log = () => {} }) {
  let spec = null, errors = ['no reply yet'];
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const fresh = !spec;
    const messages = fresh ? buildShortMessages(topic, brief, kind) : buildRepairMessages(topic, spec, errors, kind);
    let raw;
    try {
      raw = parseLoose(await callLLM(messages));
    } catch (e) {
      log(`round ${round}: unusable reply (${String(e.message || e).slice(0, 120)})`);
      spec = null; // next round starts fresh
      continue;
    }
    spec = normalizeShort(raw, id, kind);
    ({ errors } = checkShort(spec));
    log(`round ${round} (${fresh ? 'write' : 'repair'}): ${errors.length ? errors.length + ' error(s)' : 'OK'}`);
    if (!errors.length) return { ok: true, spec, rounds: round };
  }
  return { ok: false, spec, errors };
}

// ---------- providers (Gemini → Cloudflare → Groq)
// Node's fetch gives up when response headers take over 300 s, and Gemini thinking through a big
// script can take longer ("fetch failed" in run 53019054862) — plain https with a 12-minute limit,
// like write-spec.mjs. Tests that mock globalThis.fetch (fetch.mock) keep using it.
function longPost(url, headers, body, timeoutMs = 12 * 60 * 1000) {
  if (globalThis.fetch?.mock) return globalThis.fetch(url, { method: 'POST', headers, body });
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text: async () => data, json: async () => JSON.parse(data) }));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('no reply after ' + timeoutMs / 60000 + ' min')));
    req.on('error', reject);
    req.end(body);
  });
}
const env = (k) => (process.env[k] || '').trim();
async function gemini(messages) {
  const models = env('GEMINI_MODEL') ? [env('GEMINI_MODEL')] : ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
  const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: sys }] },
    contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: 'user', parts: [{ text: m.content }] })),
    generationConfig: { temperature: 0.5, maxOutputTokens: 32768, responseMimeType: 'application/json' },
  });
  let last;
  for (const model of models) {
    const r = await longPost(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { 'Content-Type': 'application/json', 'x-goog-api-key': env('GEMINI_API_KEY') }, body);
    if (r.ok) return (await r.json()).candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text).join('') || '';
    last = new Error(`gemini ${model} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
  throw last;
}
async function openaiLike(url, token, model, messages) {
  const r = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ model, messages, temperature: 0.5, max_tokens: 16384, ...(model.includes('gpt-oss') ? { reasoning_effort: 'medium' } : {}) }),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${url.split('/')[2]} ${r.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text).choices?.[0]?.message?.content || '';
}
export async function callShortLLM(messages, log = () => {}) {
  const providers = [];
  if (env('GEMINI_API_KEY')) providers.push(['gemini', () => gemini(messages)]);
  if (env('CLOUDFLARE_API_TOKEN') && env('CLOUDFLARE_ACCOUNT_ID'))
    providers.push(['cloudflare', () => openaiLike(`https://api.cloudflare.com/client/v4/accounts/${env('CLOUDFLARE_ACCOUNT_ID')}/ai/v1/chat/completions`, env('CLOUDFLARE_API_TOKEN'), env('CF_MODEL') || '@cf/openai/gpt-oss-120b', messages)]);
  if (env('GROQ_API_KEY')) providers.push(['groq', () => openaiLike('https://api.groq.com/openai/v1/chat/completions', env('GROQ_API_KEY'), env('GROQ_MODEL') || 'openai/gpt-oss-120b', messages)]);
  if (!providers.length) throw new Error('no LLM key: set GEMINI_API_KEY, CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID, or GROQ_API_KEY');
  let last;
  for (const [name, call] of providers) {
    try {
      return await call();
    } catch (e) {
      last = e;
      log(`${name} failed: ${String(e.message).slice(0, 160)}`);
    }
  }
  throw last;
}

// ---------- CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : undefined; };
  const topic = arg('topic');
  if (!topic) {
    console.error('usage: node write-short.mjs --topic "<concept>" [--kind concept|compare] [--brief "..."]');
    process.exit(1);
  }
  const log = (m) => console.log('[write-short] ' + m);
  const id = new Date().toISOString().slice(0, 10) + '-' + slugify(topic);
  const kind = arg('kind') === 'compare' ? 'compare' : 'concept';
  const res = await writeShort({ topic, brief: arg('brief'), id, kind, callLLM: (m) => callShortLLM(m, log), log });
  if (!res.ok) {
    log('FAILED after ' + MAX_ROUNDS + ' rounds:\n- ' + (res.errors || []).join('\n- '));
    process.exit(1);
  }
  const rel = `shorts/${id}.json`;
  fs.mkdirSync(path.join(HERE, 'shorts'), { recursive: true });
  fs.writeFileSync(path.join(HERE, rel), JSON.stringify(res.spec, null, 2) + '\n');
  console.log('WROTE ' + rel);
}
