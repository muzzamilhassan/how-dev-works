// write-shots — an AI-written shots episode (kind "shots", rendered by src/ShotsExplainer.tsx):
// real objects (tables with rows, queries, time cards, a counter, a phone, a server, people)
// listed once as the episode's CAST, then keyframes that move them between named slots in one
// continuous shot.
//   node write-shots.mjs --topic "Why COUNT(*) Is Slow" [--brief "..."] [--out specs/x.json]
// Last line: "WROTE specs/<id>.json". Registers the spec in specs/index.json (status "new").
//
// Two steps, like write-spec's chapter mode: 1) an outline = chapters + the cast; 2) one request
// per chapter = its sentences + keys, told what is on screen when it starts. The merged spec goes
// through check-shots.mjs; chapters its errors point at are rewritten (CHAPTER_ROUNDS).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { checkShots, SHOT_SLOTS, SHOT_TYPES, MAX_ON_SCREEN, MAX_STILL, SLOT_BOXES } from './check-shots.mjs';
import { VOICE_RULES } from './voice-rules.mjs';
import { UNIVERSE_PROMPT } from './universe.mjs';
import { callShortLLM, parseLoose, slugify } from './write-short.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SHOTS_VOICE = 'gemini:Charon';
export const CHAPTER_ROUNDS = 3;
export const BEAT_TARGET = 96;

export const CAST_RULES = `CAST — every object the episode shows, defined ONCE (ids are lowercase words):
- {"id":"orders","type":"table","tabs":["orders","table"],"columns":["id","customer_id","status"],"rows":[["4096","42","paid"],...],"cellLabels":["order number","customer","status"]}
  real rows from the running example, 4-9 rows, 2-5 columns, cells <= 12 chars. A table can scan its rows, focus one row,
  lift one row out and split it into labelled cells, or show rows pouring in (growth).
- {"id":"sql","type":"query","text":"SELECT * FROM orders WHERE customer_id = 42;"}  <= 60 chars, types itself on screen.
- {"id":"time","type":"metric","label":"my orders","unit":"ms","value":0.68}  a measured number; keys roll it to new values and can flip it to state "bad".
- {"id":"count","type":"counter","value":1000,"max":100000000,"unit":"orders"}  the big running number; lives in the "corner" slot.
- {"id":"app","type":"phone","title":"My orders","rows":["#4096 · paid","#4097 · on the way"]}  the user's screen; state "loading" shows a spinner.
- {"id":"db","type":"server","label":"PostgreSQL"}  a machine; state "busy" (lights run), "bad" (× badge), "ok" (✓).
- {"id":"noor","type":"avatar","name":"Noor"}  a person from the running example.
- {"id":"err","type":"note","text":"sorry, too many clients already"}  <= 50 chars: an error, a rule, a key fact.`;

export const KEY_RULES = `KEYS — what happens on screen, in order: {"beat":<int>,"atWord":<word index>,"id":"<cast id>", plus one or more of:
  "at":"<slot>" (place / move; "off" removes it), "scan":true, "focus":<row index or null>, "lift":<row index>, "split":true,
  "stream":true (tables), "value":<number> (metric / counter roll), "state":"ok"|"bad"|"busy"|"loading"|null, "label":"<new metric/note label>"}
SLOTS: ${SHOT_SLOTS.join(', ')}. full = most of the screen; top / bottom = wide halves; left / right = tall halves; the four
  quarters top-left, top-right, bottom-left, bottom-right; center = a big middle area; corner = the counter's band at the top right.
  Two objects on screen must never share space: pair top+bottom, left+right, a half with the two quarters on the other side, or
  the four quarters. full and center stand alone (with the corner counter). A phone needs a tall slot (left, right, center, full).
RULES: scan, focus, lift, split and stream are TABLE actions only — never put them on a phone, metric, note or any
  other object (a phone uses "state", a metric "value"/"state"/"label"). The first key of an object places it ("at"). At most ${MAX_ON_SCREEN} objects on screen (corner not counted): send finished
  ones "off". EVERY sentence gets at least one key — a move, a scan, a focus, a value rolling, a state — so the picture never
  sits still while the narrator talks. EVERY key has "atWord": the 0-based index (split on spaces) of the word in that sentence
  that names the change ("...takes over EIGHT seconds" → the metric rolls on "eight"; "...reaches POSTGRES" → the server moves
  on "Postgres"), so the motion lands exactly as the word is said. The screen SHOWS what the narration says; prefer one object
  morphing (moving, focusing, rolling) over adding new ones.`;

export const OUTLINE_RULES = (beatTarget) => `Plan the episode. Return ONLY minified JSON:
{"title":"<video title, plain, <= 80 chars>",
 "chapters":[{"label":"<1-3 words, CAPS>","context":"<<= 24 chars: the running number this chapter is about, e.g. 100,000,000 ORDERS>",
   "teaser":"<<= 34 chars>","beats":<int>,"goal":"<what this chapter explains>","screen":"<which cast objects and how they move>"}],
 "cast":[ ...objects... ]}
Arc: hook (a real number that hurts) → the problem → the mechanism in 2-4 steps → the fix → the proof (numbers) → recap.
6-8 chapters; beats: hook 3-4, recap 4-6, others 9-16; all chapters together ${beatTarget} beats. 5-10 cast objects.
${CAST_RULES}`;

export const CHAPTER_RULES = `Write ONE chapter. Return ONLY minified JSON: {"beats":["<sentence>", ...exactly the requested count], "keys":[ ...keys... ]}
"beat" in keys counts from 0 = this chapter's first sentence. Sentences 8-22 words, spoken English for a developer ("you"),
real numbers, never code or symbols read aloud (the query is ON SCREEN; say what it asks). Continue from the previous chapter.
${KEY_RULES}`;

export function buildOutlineMessages({ topic, brief, lessons, beatTarget = BEAT_TARGET }) {
  return [
    { role: 'system', content: OUTLINE_RULES(beatTarget) + '\n' + UNIVERSE_PROMPT + '\n' + VOICE_RULES },
    { role: 'user', content: [brief ? 'EDITORIAL BRIEF: ' + brief : '', lessons ? 'A previous attempt failed — avoid this:\n' + lessons : '', 'TOPIC: ' + topic].filter(Boolean).join('\n\n') },
  ];
}

// what is on screen when chapter k starts, from the keys merged so far
export function screenAt(keys) {
  const place = new Map();
  for (const k of [...keys].sort((a, b) => a.beat - b.beat)) if (k.at !== undefined) place.set(k.id, k.at);
  const on = [...place].filter(([, at]) => at !== 'off').map(([id, at]) => `${id}@${at}`);
  return on.length ? on.join(', ') : 'nothing yet';
}

export function buildChapterMessages({ topic, outline, k, keysSoFar, prevTail, lessons }) {
  const ch = outline.chapters[k];
  const arc = outline.chapters.map((c, i) => `${i + 1}. ${c.label} (${c.beats} beats)${i === k ? '  ← THIS ONE' : ''}: ${c.goal}`).join('\n');
  return [
    { role: 'system', content: CHAPTER_RULES + '\n' + UNIVERSE_PROMPT + '\n' + VOICE_RULES },
    {
      role: 'user', content: [
        'TOPIC: ' + topic, 'EPISODE ARC:\n' + arc,
        'CAST (use these ids only):\n' + JSON.stringify(outline.cast),
        `THIS CHAPTER: "${ch.label}", exactly ${ch.beats} sentences. Goal: ${ch.goal}\nOn screen plan: ${ch.screen}`,
        'ON SCREEN WHEN IT STARTS: ' + screenAt(keysSoFar),
        prevTail ? 'The previous chapter ended with: "' + prevTail + '"' : '',
        lessons ? 'Fix these problems from the last attempt:\n' + lessons : '',
      ].filter(Boolean).join('\n\n'),
    },
  ];
}

export function validateOutline(o) {
  if (!o || !Array.isArray(o.chapters) || o.chapters.length < 3) throw new Error('outline: needs 3+ chapters');
  if (!Array.isArray(o.cast) || o.cast.length < 2) throw new Error('outline: needs a cast of 2+ objects');
  o.chapters.forEach((c, i) => {
    if (!c || typeof c.label !== 'string' || !c.label.trim()) throw new Error(`chapter ${i + 1}: label`);
    c.beats = Math.max(3, Math.min(18, Math.round(Number(c.beats) || 10)));
  });
  for (const ob of o.cast) if (!SHOT_TYPES.includes(ob?.type)) throw new Error(`cast: "${ob?.id}" has unknown type ${ob?.type}`);
  return o;
}
export function validateChapter(c, beats) {
  if (!c || !Array.isArray(c.beats)) throw new Error('chapter: beats[] missing');
  if (c.beats.length !== beats) throw new Error(`chapter: ${c.beats.length} sentences, need exactly ${beats}`);
  if (!Array.isArray(c.keys)) c.keys = [];
  c.keys = c.keys.filter((k) => k && Number.isInteger(k.beat) && k.beat >= 0 && k.beat < beats && typeof k.id === 'string');
  return c;
}

export function mergeShots(outline, chapters, { id, voice = SHOTS_VOICE, longform = true }) {
  const spec = { id, kind: 'shots', title: outline.title, longform, voice, rate: '+0%', audio: { music: true, sfx: false }, beats: [], chapters: [], objects: outline.cast, keys: [] };
  let off = 0;
  outline.chapters.forEach((oc, k) => {
    spec.chapters.push({ beat: off, label: String(oc.label).slice(0, 26), ...(oc.context ? { context: String(oc.context).slice(0, 26) } : {}), ...(oc.teaser ? { teaser: String(oc.teaser).slice(0, 36) } : {}) });
    for (const t of chapters[k].beats) spec.beats.push({ text: String(t) });
    for (const key of chapters[k].keys) spec.keys.push({ ...key, beat: key.beat + off });
    off += chapters[k].beats.length;
  });
  return spec;
}

// mechanical mistakes fixed without another model call: table-only actions on other objects,
// row indexes that do not exist, unknown states, keys for objects that are not in the cast
const TABLE_ONLY = ['scan', 'focus', 'lift', 'split', 'stream'];
const STATES = ['ok', 'bad', 'busy', 'loading', null];
export function autoFix(spec) {
  const byId = new Map(spec.objects.map((o) => [o.id, o]));
  let fixed = 0;
  spec.keys = spec.keys.filter((k) => {
    const o = byId.get(k.id);
    if (!o) { fixed++; return false; }
    if (o.type !== 'table') for (const f of TABLE_ONLY) if (k[f] !== undefined) { delete k[f]; fixed++; }
    if (o.type === 'table') for (const f of ['focus', 'lift']) if (k[f] !== undefined && k[f] !== null && !(Number.isInteger(k[f]) && k[f] >= 0 && k[f] < (o.rows || []).length)) { delete k[f]; fixed++; }
    if (k.state !== undefined && !STATES.includes(k.state)) { delete k.state; fixed++; }
    // a key left with nothing to do is dropped
    const acts = Object.keys(k).filter((x) => !['beat', 'atWord', 'id'].includes(x));
    if (!acts.length) { fixed++; return false; }
    return true;
  });
  // an object whose first key forgets to place it: give it the first slot that is free (overlaps
  // nothing on screen) at that beat — a phone prefers a tall slot
  const ov = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 8 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 8;
  const sorted = [...spec.keys].sort((a, b) => a.beat - b.beat || (a.atWord ?? 0) - (b.atWord ?? 0));
  const placed = new Set();
  const where = new Map();
  for (const k of sorted) {
    if (!placed.has(k.id) && k.at === undefined) {
      const o = byId.get(k.id);
      const order = o.type === 'counter' ? ['corner'] : o.type === 'phone' ? ['left', 'right', 'center'] :
        ['right', 'left', 'bottom', 'top', 'bottom-right', 'bottom-left', 'top-right', 'top-left', 'center', 'full'];
      const busy = [...where].filter(([id, at]) => id !== k.id && at !== 'off').map(([, at]) => SLOT_BOXES[at]).filter(Boolean);
      const free = order.find((s) => !busy.some((b) => ov(SLOT_BOXES[s], b)));
      if (free) { k.at = free; fixed++; }
    }
    if (k.at !== undefined) where.set(k.id, k.at);
    placed.add(k.id);
  }
  return fixed;
}

// which chapters an error message points at (by the beat numbers it names)
export function chaptersForErrors(spec, errors) {
  const starts = spec.chapters.map((c) => c.beat);
  const chOf = (b) => { let k = 0; for (let i = 0; i < starts.length; i++) if (b >= starts[i]) k = i; return k; };
  const hit = new Set();
  for (const m of errors) {
    const kk = /keys\[(\d+)\]/.exec(m);
    if (kk && spec.keys[+kk[1]]) { hit.add(chOf(spec.keys[+kk[1]].beat)); continue; }
    const b = /beats?\[(\d+)\]|beats? (\d+)/.exec(m);
    if (b) hit.add(chOf(+(b[1] ?? b[2])));
  }
  return [...hit].sort((a, b) => a - b);
}

export async function writeShots({ topic, brief, id, callLLM, log = () => {}, beatTarget = BEAT_TARGET, longform = true }) {
  const outline = validateOutline(parseLoose(await callLLM(buildOutlineMessages({ topic, brief, beatTarget }))));
  log(`outline: ${outline.chapters.length} chapters, ${outline.cast.length} cast objects — ${outline.chapters.map((c) => c.label + ' ' + c.beats).join(' · ')}`);
  const chapters = [];
  const writeChapter = async (k, lessons) => {
    const keysSoFar = mergeShots({ ...outline, chapters: outline.chapters.slice(0, k) }, chapters.slice(0, k), { id, longform }).keys;
    const prevTail = k > 0 ? chapters[k - 1].beats.at(-1) : '';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return validateChapter(parseLoose(await callLLM(buildChapterMessages({ topic, outline, k, keysSoFar, prevTail, lessons }))), outline.chapters[k].beats);
      } catch (e) {
        log(`chapter ${k + 1}: ${String(e.message).slice(0, 100)}${attempt ? '' : ' — retrying'}`);
        if (attempt) throw e;
      }
    }
  };
  for (let k = 0; k < outline.chapters.length; k++) chapters[k] = await writeChapter(k);
  const build = () => {
    const sp = mergeShots(outline, chapters, { id, longform });
    const n = autoFix(sp);
    if (n) log(`auto-fixed ${n} mechanical key problem(s)`);
    return sp;
  };
  let spec = build();
  // keep the best attempt seen (fewest errors): a rewrite can make a chapter worse
  let best = { spec, errors: checkShots(spec).errors };
  for (let round = 1; round <= CHAPTER_ROUNDS; round++) {
    const { errors } = checkShots(spec);
    if (errors.length < best.errors.length) best = { spec, errors };
    log(`check round ${round}: ${errors.length ? errors.length + ' error(s)' : 'OK'}`);
    if (!errors.length) return { ok: true, spec };
    const bad = chaptersForErrors(spec, errors);
    if (!bad.length) break;
    for (const k of bad) {
      const mine = errors.filter((m) => chaptersForErrors(spec, [m]).includes(k));
      chapters[k] = await writeChapter(k, mine.map((m) => '- ' + m).join('\n'));
    }
    spec = build();
  }
  const last = checkShots(spec).errors;
  if (last.length < best.errors.length) best = { spec, errors: last };
  return best.errors.length ? { ok: false, spec: best.spec, errors: best.errors } : { ok: true, spec: best.spec };
}

// ---------- CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : undefined; };
  const topic = arg('topic');
  if (!topic) { console.error('usage: node write-shots.mjs --topic "<topic>" [--brief "..."] [--out specs/x.json]'); process.exit(1); }
  const log = (m) => console.log('[write-shots] ' + m);
  const id = new Date().toISOString().slice(0, 10) + '-' + slugify(topic);
  const res = await writeShots({ topic, brief: arg('brief'), id, callLLM: (m) => callShortLLM(m, log), log });
  if (!res.ok) { log('FAILED:\n- ' + (res.errors || []).slice(0, 12).join('\n- ')); process.exit(1); }
  const rel = (arg('out') || `specs/${id}.json`).replace(/\\/g, '/');
  fs.writeFileSync(path.join(HERE, rel), JSON.stringify(res.spec, null, 2) + '\n');
  const INDEX = path.join(HERE, 'specs', 'index.json');
  const idx = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const existing = idx.specs.find((s) => s.file === rel);
  if (existing) Object.assign(existing, { status: 'new', longform: true, generated: new Date().toISOString() });
  else idx.specs.unshift({ file: rel, topic, status: 'new', longform: true, kind: 'shots', generated: new Date().toISOString() });
  idx.updated = new Date().toISOString();
  fs.writeFileSync(INDEX, JSON.stringify(idx, null, 2));
  console.log('WROTE ' + rel);
}
