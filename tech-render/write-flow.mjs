// write-flow — an AI-written flow episode (kind "flow", rendered by src/flow/FlowExplainer.tsx):
// a fixed frame (numbered concept badge + title, counter, KEY POINTS panel, phrase subtitles) and
// a stage built word by word — every item appears / draws / moves on the word that names it.
//   node write-flow.mjs --topic "Why COUNT(*) Is Slow" [--brief "..."] [--out specs/x.json]
// Last line: "WROTE specs/<id>.json". Registers the spec in specs/index.json (status "new").
//
// Two steps: 1) an outline = title, intro line, 6-8 concepts (the episode's "chapter" list);
// 2) one request per concept = its sentences, 5 key points and its scenes (items + word cues).
// Mechanical mistakes are auto-fixed (autoFixFlow); the merged spec goes through check-flow.mjs
// and concepts its errors point at are rewritten (ROUNDS). The best attempt is kept.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { checkFlow, FLOW_TYPES, FLOW_ACTIONS } from './check-flow.mjs';
import { findPhrase } from './src/flow/cues.ts';
import { nodeBox, overlaps, outOfStage, SOLID, overlapArea } from './src/flow/layout.ts';
import { VOICE_RULES } from './voice-rules.mjs';
import { UNIVERSE_PROMPT } from './universe.mjs';
import { callShortLLM, parseLoose, slugify } from './write-short.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FLOW_VOICE = 'gemini:Charon';
export const ROUNDS = 3;
export const BEAT_TARGET = 100; // sentences in the whole episode (~7 minutes)
const COLORS = ['blue', 'purple', 'teal', 'green', 'orange', 'pink', 'red', 'ink'];
const AREAS = ['SYSTEM DESIGN', 'DATABASES', 'NETWORKING', 'CACHING', 'SCALING', 'SECURITY', 'APIS', 'MESSAGING', 'STORAGE', 'OBSERVABILITY', 'DISTRIBUTED SYSTEMS', 'FRONTEND', 'OPERATING SYSTEMS', 'DEVOPS'];

export const OUTLINE_RULES = (beatTarget) => `Plan one How Dev Works explainer episode. The video is a fixed frame with a stage that is built word by word
(like a crash course: one numbered concept after another, a KEY POINTS panel filling up). Return ONLY minified JSON:
{"title":"<YouTube title, plain, <= 80 chars>","label":"<the topic's short name for the frame, <= 24 chars>",
 "area":"<one of: ${AREAS.join(', ')}>",
 "thumb":"<the thumbnail headline: 2-4 words, <= 22 chars, the hook in big letters, e.g. \"Why OFFSET Gets Slow\">",
 "intro":"<ONE spoken sentence, <= 22 words, that says what the viewer will understand by the end>",
 "concepts":[{"title":"<= 26 chars, a name, e.g. \\"Client-Server\\", \\"Offset Pagination\\", \\"The Fix: Keyset\\">","goal":"<what this concept explains, one line>","beats":<11-16>}]}
6-8 concepts in teaching order: the hook (a concrete moment in the running example where it matters, with a real number) →
the parts and the mechanism, one idea per concept (follow one request through the system) → the problem or trade-off with
real numbers → the fix → how real companies/products do it → the LAST concept is "Recap" and sums up the whole episode.
All concepts together: about ${beatTarget} sentences.`;

export const ITEM_RULES = `STAGE: positions are PERCENT of the stage (x 0-100 left→right, y 0-100 top→bottom) and give the item's CENTRE.
The stage is 1330 x 720 px, so a normal card ("node", size md, 276 x 208 px) is about 21% wide and 29% tall; sm 206x152 (15% x 21%),
xs 160x120 (12% x 17%). Keep every solid item inside x 10-90, y 14-86, and never let two solid items overlap.
ITEMS (each has a unique "id", lowercase):
- node  {"type":"node","icon":"<lucide icon name: smartphone, laptop, globe, server, database, user, users, shield, lock, key, zap, timer, mail, inbox, list, cpu, cloud, network, hard-drive, git-branch, scale, triangle-alert, bug, search, file-text, credit-card, bell, gauge, layers>","title":"<= 14 chars","sub":"<= 18 chars, optional","x":..,"y":..,"size":"md|sm|xs"}
- ghost {"type":"ghost", same fields as node}  a dashed "?" card until a "morph" cue reveals it (the unknown thing the narrator then names)
- db    {"type":"db","title":"<= 6 chars, e.g. DB, R1, Redis","sub":"<= 16 chars","x":..,"y":..}  a database cylinder
- edge  {"type":"edge","from":"<id>","to":"<id>","label":"<= 14 chars, optional","dashed":true for a response/return line,"offset":-24 / -30 to draw a request and its response as two parallel lines}
- tag   {"type":"tag","on":"<node id>","text":"<= 16 chars","pos":"below|above|right","solid":true|false,"row":0|1 (second tag below)}
- pill  {"type":"pill","x":..,"y":..,"text":"<= 20 chars","tone":"soft" optional}  a verb on an arrow, a status, a recap phrase
- counter {"type":"counter","x":..,"y":..,"icon":"timer|users|gauge|database","fmt":"{} ms" (or "{}" / "{} req/s" / "{} rows"),"label":"<= 10 chars, optional","value":<start number>}
- checklist {"type":"checklist","on":"<node id>","items":["<= 20 chars", ...2-4]}  ticks one line per "check" cue
- typer {"type":"typer","x":..,"y":..,"w":420-620,"text":"<= 24 chars: a URL, a search, a short command>"}
- chip  {"type":"chip","x":..,"y":..,"w":280-480,"text":"<= 18 chars: a value, an IP, 8,200 ms, a key>","tone":"soft" optional}
- ring  {"type":"ring","center":"<node id>","n":8-12,"rx":380-520,"ry":220-270,"flow":true,"icons":["user","laptop","smartphone"]}  many clients around a server (put the center node at y 55)
- box   {"type":"box","x":..,"y":..,"w":<width %>,"h":<height %>,"label":"<= 16 chars"}  a container: data center, region, your network (items inside it are separate items)
- screen {"type":"screen","x":..,"y":..}  a phone mockup whose UI draws in (230 x 420 px)
- lookup {"type":"lookup","x":50,"y":55,"w":760,"head":["NAME","ADDRESS"],"rows":[["a","b"], ...2-4]}  a two-column table; "hl" a row
- chips {"type":"chips","x":50,"y":<top %>,"cols":4,"list":["...", 6-8 short values]}  many faint values popping in (e.g. many IPs)
- tile  {"type":"tile","icon":"...","x":..,"y":..}  a big icon tile (recap trio)
- text  {"type":"text","x":50,"y":50,"text":"<= 28 chars","size":56-72}  a big centred statement
COLOUR: add "color" (${COLORS.join(', ')}) to items where it carries meaning; otherwise it follows the icon (devices blue, servers and
databases purple, caches orange, queues pink, security green). Failure = red (a "mark" with "bad" turns a node red), success = green,
responses = dashed edges (green). Give the three recap pills three different colours.
LAYOUT RECIPES (x, y): two cards: 18,50 and 80,50 · three in a row: 12,45 / 49,45 / 86,43 · a chain of four: 9,50 / 36,50 / 63,50 / 90,50 ·
one on the left + three stacked on the right: 12,50 and 74,14 / 74,48 / 74,82 (size sm) · hub and ring: node 50,55 + ring ·
a typer at 50,14 with an arrow down to a chip at 50,52 · recap: tiles at 22,38 / 50,38 / 78,38 and pills at 22,70 / 50,70 / 78,70.
A counter or a soft pill sits at the top (y 4-10) or under the cards (y 84-92); tags sit under their node automatically.`;

export const CUE_RULES = `CUES make things happen ON THE WORD: {"b":<sentence index>,"at":"<1-3 words copied EXACTLY from that sentence>","do":"<action>","id":"<item id>", extras}
ACTIONS: in (appear), out (leave), draw (an edge draws from → to), send (a packet travels an edge: "text":"<= 14 chars" rides on it,
"back":true travels to → from), flow (dots keep flowing on an edge), count (a counter rolls: "to":<number>, "dur":<frames 15-45>),
type (a typer types its text), check (a checklist ticks line "n":<0-based>), morph (a ghost becomes its real card), mark (a ✓ or ✗:
"mark":"ok" or "bad"), pulse (a tap ring on a node), hl (highlight a node, or a lookup row: "row":<0-based>,"part":"name|value").
Optional "delay": frames (3-10) to stagger several cues on the same word.
RULES:
- EVERY sentence has at least one cue, on the word that names what moves. An item appears when the narrator first names it.
- "at" must be words that are really in that sentence (same spelling). Numbers: cue the word where the number is said.
- An edge needs a "draw" cue before any "send"/"flow"; the nodes it joins must already be in.
- Nodes that talk to each other are JOINED by an edge (drawn when the narrator says they talk), and requests travel on it
  as packets; a scene with two or more nodes and no edge looks dead. Prefer nodes + edges + packets over loose chips.
- A scene covers 2-4 sentences (NEVER more than 5) and shows 3-8 items. A new scene starts when the story moves to a new picture;
  the old one fades. A 12-sentence concept therefore has 3-5 scenes.
- Show what is SAID: if the sentence says "checks your login", a checklist line ticks; "80 milliseconds" → a counter rolls to 80;
  "thousands of clients" → a ring; "the server answers" → a dashed response edge draws and a packet goes back.
KEY POINTS: 5 per concept: {"t":"<= 14 chars, mono keyword or number, e.g. \\"~80 ms\\", \\"1 : many\\", \\"Cache first\\">","sub":"<= 26 chars gloss>","b":<sentence>,"at":"<words from it>"}
spread over the concept, each appearing when it is explained.`;

const EXAMPLE = JSON.stringify({
  beats: ['You open your banking app and tap refresh.', 'Somewhere far away, a machine you never see does the work.', 'That split has a name: client and server.', 'The client asks, and the server answers.'],
  keys: [{ t: 'Client', sub: 'asks · draws the screen', b: 3, at: 'client asks' }],
  scenes: [{
    b: 0,
    items: [
      { id: 'app', type: 'node', icon: 'smartphone', title: 'Your app', sub: 'tap refresh', x: 17, y: 50 },
      { id: 'srv', type: 'ghost', icon: 'server', title: 'Server', sub: 'does the work', x: 76, y: 50 },
      { id: 'req', type: 'edge', from: 'app', to: 'srv', label: 'request', offset: -24 },
      { id: 'res', type: 'edge', from: 'srv', to: 'app', label: 'response', offset: -30, dashed: true, labelDy: 70 },
      { id: 'tagC', type: 'tag', on: 'app', text: 'client' }, { id: 'tagS', type: 'tag', on: 'srv', text: 'server' },
      { id: 'pAsk', type: 'pill', x: 46.5, y: 20, text: 'asks' }, { id: 'pAns', type: 'pill', x: 46.5, y: 84, text: 'answers', color: 'green' },
    ],
    cues: [
      { b: 0, at: 'open', do: 'in', id: 'app' }, { b: 0, at: 'refresh', do: 'pulse', id: 'app' },
      { b: 1, at: 'machine', do: 'in', id: 'srv' }, { b: 1, at: 'never', do: 'draw', id: 'req' }, { b: 1, at: 'work', do: 'send', id: 'req' },
      { b: 2, at: 'client', do: 'in', id: 'tagC' }, { b: 2, at: 'server', do: 'morph', id: 'srv' }, { b: 2, at: 'server', do: 'in', id: 'tagS', delay: 5 },
      { b: 3, at: 'asks', do: 'in', id: 'pAsk' }, { b: 3, at: 'asks', do: 'send', id: 'req' }, { b: 3, at: 'server answers', do: 'draw', id: 'res' },
      { b: 3, at: 'answers', do: 'in', id: 'pAns' }, { b: 3, at: 'answers', do: 'send', id: 'res', delay: 4 },
    ],
  }],
});

export const CONCEPT_RULES = `Write ONE concept of the episode. Return ONLY minified JSON:
{"beats":["<sentence>", ...exactly the requested count],"keys":[...5 key points...],"scenes":[{"b":<first sentence>,"items":[...],"cues":[...]}]}
All "b" count from 0 = this concept's first sentence. EVERY sentence adds a new concrete fact, step or number that the stage can SHOW
(no filler like "users expect instant feedback" or "let us look at how it works"). Sentences: spoken English for a developer ("you"), median 8-10 words, never more
than 20; short declarative sentences, present tense, real numbers; explain each term when it is first said; never read code or symbols
aloud (say what it does; the stage shows it). The first scene starts at b 0; scenes go forward in time.
If this is the LAST concept (Recap): 3-5 sentences that sum up the whole episode, then one scene of three tiles + three pills whose
words are the three phrases of the final sentence ("X. a, b, and c.").
${ITEM_RULES}
${CUE_RULES}
EXAMPLE (the first 4 sentences of a concept — match this density of cues):
${EXAMPLE}`;

export function buildOutlineMessages({ topic, brief, lessons, beatTarget = BEAT_TARGET }) {
  return [
    { role: 'system', content: OUTLINE_RULES(beatTarget) + '\n' + UNIVERSE_PROMPT + '\n' + VOICE_RULES },
    { role: 'user', content: [brief ? 'EDITORIAL BRIEF: ' + brief : '', lessons ? 'A previous attempt failed — avoid this:\n' + lessons : '', 'TOPIC: ' + topic].filter(Boolean).join('\n\n') },
  ];
}

export function buildConceptMessages({ topic, outline, k, prevTail, prevKeys, lessons }) {
  const c = outline.concepts[k];
  const arc = outline.concepts.map((x, i) => `${i + 1}. ${x.title} (${x.beats} sentences)${i === k ? '  ← THIS ONE' : ''}: ${x.goal}`).join('\n');
  return [
    { role: 'system', content: CONCEPT_RULES + '\n' + UNIVERSE_PROMPT + '\n' + VOICE_RULES },
    {
      role: 'user', content: [
        'TOPIC: ' + topic, 'EPISODE: ' + outline.title, 'CONCEPTS:\n' + arc,
        `THIS CONCEPT: ${k + 1}. "${c.title}" — exactly ${c.beats} sentences. Goal: ${c.goal}${k === outline.concepts.length - 1 ? '\nThis is the LAST concept: the recap of the whole episode.' : ''}`,
        prevTail ? 'The previous concept ended with: "' + prevTail + '"' : 'This is the first concept: open with the hook.',
        prevKeys ? 'Key points already used (do not repeat): ' + prevKeys : '',
        lessons ? 'Fix these problems from the last attempt:\n' + lessons : '',
      ].filter(Boolean).join('\n\n'),
    },
  ];
}

export function validateOutline(o) {
  if (!o || !Array.isArray(o.concepts) || o.concepts.length < 4) throw new Error('outline: needs 4+ concepts');
  if (typeof o.title !== 'string' || !o.title.trim()) throw new Error('outline: title');
  o.label = String(o.label || o.title).slice(0, 24);
  o.area = AREAS.includes(String(o.area || '').toUpperCase()) ? String(o.area).toUpperCase() : 'SYSTEM DESIGN';
  o.intro = String(o.intro || '').trim() || `Here is how ${o.label} really works.`;
  const th = String(o.thumb || '').trim();
  o.thumb = th && th.split(/\s+/).length <= 5 && th.length <= 26 ? th : '';
  o.concepts = o.concepts.slice(0, 9);
  o.concepts.forEach((c, i) => {
    if (!c || typeof c.title !== 'string' || !c.title.trim()) throw new Error(`concept ${i + 1}: title`);
    c.title = c.title.slice(0, 26);
    const last = i === o.concepts.length - 1;
    c.beats = last ? Math.max(3, Math.min(5, Math.round(Number(c.beats) || 4))) : Math.max(8, Math.min(16, Math.round(Number(c.beats) || 12)));
  });
  return o;
}

export function validateConcept(c, beats) {
  if (!c || !Array.isArray(c.beats)) throw new Error('concept: beats[] missing');
  if (c.beats.length !== beats) throw new Error(`concept: ${c.beats.length} sentences, need exactly ${beats}`);
  if (!Array.isArray(c.scenes) || !c.scenes.length) throw new Error('concept: scenes[] missing');
  c.keys = Array.isArray(c.keys) ? c.keys.filter((k) => k && typeof k.t === 'string') : [];
  for (const s of c.scenes) { s.items = Array.isArray(s.items) ? s.items : []; s.cues = Array.isArray(s.cues) ? s.cues : []; }
  return c;
}

// one spec from the outline + concepts: sentence 0 is the intro; concept k's sentences follow
export function mergeFlow(outline, concepts, { id, voice = FLOW_VOICE, longform = true }) {
  const n = 1 + (AREAS.indexOf(outline.area) >= 0 ? AREAS.indexOf(outline.area) : 0) % 6;
  const spec = {
    id, kind: 'flow', title: outline.title, ...(outline.thumb ? { thumb: outline.thumb } : {}), longform, voice, rate: '+0%', audio: { music: true, sfx: false },
    chapter: { n, label: outline.label, tag: outline.area }, total: outline.concepts.length, intro: { b: 0 },
    beats: [{ text: outline.intro }], concepts: [], chapters: [],
  };
  let off = 1;
  outline.concepts.forEach((oc, k) => {
    const c = concepts[k];
    const shift = (x) => ({ ...x, b: (Number.isInteger(x.b) ? x.b : 0) + off });
    spec.concepts.push({
      n: k + 1, title: oc.title, b: off,
      keys: (c.keys || []).slice(0, 5).map(shift),
      scenes: c.scenes.map((s) => ({ b: (Number.isInteger(s.b) ? s.b : 0) + off, items: s.items, cues: s.cues.map(shift) })),
    });
    // chapters = concept starts: the timeline pauses longer there and the music bed changes (audio.mjs)
    spec.chapters.push({ beat: off, label: oc.title });
    for (const t of c.beats) spec.beats.push({ text: String(t) });
    off += c.beats.length;
  });
  return spec;
}

// ---------- mechanical fixes (no model call)
const ACTION_SYNONYMS = { appear: 'in', show: 'in', enter: 'in', add: 'in', reveal: 'morph', hide: 'out', remove: 'out', exit: 'out', move: 'send',
  travel: 'send', packet: 'send', request: 'send', highlight: 'hl', tick: 'check', ping: 'pulse', tap: 'pulse', roll: 'count', grow: 'count', write: 'type' };
const TYPE_SYNONYMS = { card: 'node', server: 'node', client: 'node', service: 'node', database: 'db', arrow: 'edge', line: 'edge', label: 'tag', badge: 'tag',
  timer: 'counter', metric: 'counter', list: 'checklist', input: 'typer', url: 'typer', value: 'chip', container: 'box', group: 'box', table: 'lookup', statement: 'text', phone: 'screen' };
const words = (spec, b) => String(spec.beats[b]?.text ?? '').split(/\s+/).filter(Boolean);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function fixAt(spec, b, at) {
  if (!at) return undefined;
  const w = words(spec, b);
  if (findPhrase(w, at) >= 0) return at;
  for (const part of String(at).split(/\s+/).sort((x, y) => y.length - x.length)) if (part.length >= 3 && findPhrase(w, part) >= 0) return part;
  return undefined; // fires at the start of the sentence
}

// move an overlapping / stray solid item to the nearest free spot on the stage
function place(items, it) {
  const others = items.filter((o) => o !== it && SOLID.includes(o.type));
  const free = (x, y) => {
    const me = { ...it, x, y };
    if (outOfStage(me)) return false;
    const b = nodeBox(me);
    return others.every((o) => { const ob = nodeBox(o); return overlapArea(b, ob) <= 0.04 * Math.min(b.w * b.h, ob.w * ob.h); });
  };
  const x0 = it.x ?? 50, y0 = it.y ?? 50;
  let best = null, bd = Infinity;
  for (let x = 10; x <= 90; x += 4) for (let y = 14; y <= 86; y += 4) {
    if (!free(x, y)) continue;
    const d = Math.hypot(x - x0, (y - y0) * 1.6);
    if (d < bd) { bd = d; best = [x, y]; }
  }
  if (best) { it.x = best[0]; it.y = best[1]; return true; }
  return false;
}

export function autoFixFlow(spec) {
  let fixed = 0;
  const nB = spec.beats.length;
  spec.concepts.forEach((c, ci) => {
    c.scenes = c.scenes.filter((s) => Number.isInteger(s.b)).sort((a, b) => a.b - b.b);
    c.scenes = c.scenes.filter((s, i) => i === 0 || s.b > c.scenes[i - 1].b);
    if (!c.scenes.length) return;
    const cEnd = ci + 1 < spec.concepts.length ? spec.concepts[ci + 1].b : nB;
    if (c.scenes[0].b !== c.b) { c.scenes[0].b = c.b; fixed++; }
    c.keys = (c.keys || []).filter((k) => typeof k.t === 'string').map((k) => {
      const b = clamp(Number.isInteger(k.b) ? k.b : c.b, c.b, cEnd - 1);
      const at = fixAt(spec, b, k.at);
      if (b !== k.b || at !== k.at) fixed++;
      return { t: String(k.t).slice(0, 16), ...(k.sub ? { sub: String(k.sub).slice(0, 30) } : {}), b, ...(at ? { at } : {}), ...(COLORS.includes(k.color) ? { color: k.color } : {}) };
    }).slice(0, 5);
    c.scenes.forEach((s, si) => {
      const sEnd = si + 1 < c.scenes.length ? c.scenes[si + 1].b : cEnd;
      // items: known types only, anchors present, unique ids, on the stage
      const seen = new Set();
      s.items = s.items.filter((it) => {
        if (!it || !it.id) { fixed++; return false; }
        it.id = String(it.id);
        if (!FLOW_TYPES.includes(it.type) && TYPE_SYNONYMS[it.type]) { it.type = TYPE_SYNONYMS[it.type]; fixed++; }
        if (!FLOW_TYPES.includes(it.type) || seen.has(it.id)) { fixed++; return false; }
        seen.add(it.id);
        if (it.color && !COLORS.includes(it.color)) { delete it.color; fixed++; }
        return true;
      });
      const ids = new Set(s.items.map((it) => it.id));
      s.items = s.items.filter((it) => {
        const ok = it.type === 'edge' ? ids.has(it.from) && ids.has(it.to) && it.from !== it.to
          : it.type === 'ring' ? ids.has(it.center)
          : (it.type === 'tag' || it.type === 'checklist') ? !it.on || ids.has(it.on) : true;
        if (!ok) fixed++;
        return ok;
      });
      for (const it of s.items) {
        const anchored = ['edge', 'ring'].includes(it.type) || ((it.type === 'tag' || it.type === 'checklist') && it.on);
        if (anchored) continue;
        if (typeof it.x !== 'number' || typeof it.y !== 'number') { it.x = Number(it.x) || 50; it.y = Number(it.y) || 50; fixed++; }
        if (it.type === 'checklist' || it.type === 'tag') continue;
        it.x = clamp(it.x, 4, 96); it.y = clamp(it.y, 2, 98);
        if (SOLID.includes(it.type) && outOfStage(it) && place(s.items, it)) fixed++;
      }
      for (let pass = 0; pass < 3; pass++) {
        const ov = overlaps(s.items);
        if (!ov.length) break;
        for (const [, bId] of ov) { const it = s.items.find((x) => x.id === bId); if (it && place(s.items, it)) fixed++; }
      }
      // cues: known actions on known items, inside the scene, on words the sentence says
      const live = new Set(s.items.map((it) => it.id));
      const checks = new Map();
      s.cues = s.cues.filter((q) => {
        if (!q || !live.has(String(q.id))) { fixed++; return false; }
        q.id = String(q.id);
        if (!FLOW_ACTIONS.includes(q.do) && ACTION_SYNONYMS[q.do]) { q.do = ACTION_SYNONYMS[q.do]; fixed++; }
        if (!FLOW_ACTIONS.includes(q.do)) { fixed++; return false; }
        const b = clamp(Number.isInteger(q.b) ? q.b : s.b, s.b, sEnd - 1);
        if (b !== q.b) { q.b = b; fixed++; }
        const at = fixAt(spec, q.b, q.at);
        if (at !== q.at) { if (at) q.at = at; else delete q.at; fixed++; }
        if (q.do === 'count' && typeof q.to !== 'number') { const v = Number(String(q.to ?? '').replace(/[^0-9.]/g, '')); if (!Number.isFinite(v) || String(q.to ?? '') === '') { fixed++; return false; } q.to = v; fixed++; }
        if (q.do === 'check' && !Number.isInteger(q.n)) { const k = checks.get(q.id) ?? 0; q.n = k; checks.set(q.id, k + 1); fixed++; }
        return true;
      });
      // an item nobody cues would never show: bring it in when its scene starts (edges draw)
      const cued = new Set(s.cues.map((q) => q.id));
      let d = 0;
      for (const it of s.items) if (!cued.has(it.id)) { s.cues.push({ b: s.b, do: it.type === 'edge' ? 'draw' : 'in', id: it.id, delay: (d += 4) }); fixed++; }
      // an edge that sends before it is drawn: draw it at the same moment
      for (const it of s.items.filter((x) => x.type === 'edge')) {
        if (!s.cues.some((q) => q.id === it.id && (q.do === 'draw' || q.do === 'in'))) {
          const first = s.cues.filter((q) => q.id === it.id).sort((a, b) => a.b - b.b)[0];
          s.cues.push({ b: first?.b ?? s.b, ...(first?.at ? { at: first.at } : {}), do: 'draw', id: it.id }); fixed++;
        }
      }
      // every sentence moves something: a still one pulses the scene's main node
      const solid = s.items.filter((it) => it.type === 'node' || it.type === 'ghost' || it.type === 'db');
      for (let b = s.b; b < sEnd; b++) {
        if (s.cues.some((q) => q.b === b) || (c.keys || []).some((k) => k.b === b)) continue;
        const target = solid[solid.length - 1] ?? s.items[0];
        if (target) { s.cues.push({ b, do: target.type === 'node' || target.type === 'ghost' ? 'pulse' : 'hl', id: target.id, auto: true }); fixed++; }
      }
    });
  });
  return fixed;
}

// which concepts an error message points at (by "concepts[k]")
export function conceptsForErrors(errors) {
  const hit = new Set();
  for (const m of errors) { const r = /concepts\[(\d+)\]/.exec(m); if (r) hit.add(+r[1]); }
  return [...hit].sort((a, b) => a - b);
}

export async function writeFlow({ topic, brief, id, callLLM, log = () => {}, beatTarget = BEAT_TARGET, longform = true }) {
  const outline = validateOutline(parseLoose(await callLLM(buildOutlineMessages({ topic, brief, beatTarget }))));
  log(`outline: "${outline.title}" — ${outline.concepts.length} concepts: ${outline.concepts.map((c) => c.title + ' ' + c.beats).join(' · ')}`);
  const concepts = [];
  const writeConcept = async (k, lessons) => {
    const prevTail = k > 0 && concepts[k - 1] ? concepts[k - 1].beats.at(-1) : '';
    const prevKeys = concepts.slice(0, k).flatMap((c) => (c?.keys || []).map((x) => x.t)).join(', ');
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return validateConcept(parseLoose(await callLLM(buildConceptMessages({ topic, outline, k, prevTail, prevKeys, lessons }))), outline.concepts[k].beats);
      } catch (e) {
        log(`concept ${k + 1}: ${String(e.message).slice(0, 110)}${attempt ? '' : ' — retrying'}`);
        if (attempt) throw e;
      }
    }
  };
  for (let k = 0; k < outline.concepts.length; k++) {
    concepts[k] = await writeConcept(k);
    log(`concept ${k + 1}/${outline.concepts.length} "${outline.concepts[k].title}": ${concepts[k].beats.length} sentences, ${concepts[k].scenes.length} scenes, ${concepts[k].scenes.reduce((n, s) => n + s.cues.length, 0)} cues`);
  }
  const build = () => {
    const sp = mergeFlow(outline, structuredClone(concepts), { id, longform });
    const n = autoFixFlow(sp);
    if (n) log(`auto-fixed ${n} mechanical problem(s)`);
    return sp;
  };
  let spec = build();
  let best = { spec, errors: checkFlow(spec).errors };
  for (let round = 1; round <= ROUNDS; round++) {
    const { errors, warnings } = checkFlow(spec);
    if (errors.length < best.errors.length) best = { spec, errors };
    log(`check round ${round}: ${errors.length ? errors.length + ' error(s)' : 'OK'}${warnings.length ? `, ${warnings.length} warning(s)` : ''}`);
    if (!errors.length) return { ok: true, spec };
    // too short: longer concepts (rewrite the shortest ones with more sentences)
    const short = errors.find((e) => e.startsWith('longform:'));
    let bad = conceptsForErrors(errors);
    if (short) {
      const order = outline.concepts.map((c, k) => [c.beats, k]).filter(([, k]) => k < outline.concepts.length - 1).sort((a, b) => a[0] - b[0]);
      for (const [, k] of order.slice(0, 2)) { outline.concepts[k].beats = Math.min(18, outline.concepts[k].beats + 3); if (!bad.includes(k)) bad.push(k); }
    }
    if (!bad.length) break;
    for (const k of bad) {
      const mine = errors.filter((m) => conceptsForErrors([m]).includes(k) || m.startsWith('longform:'));
      concepts[k] = await writeConcept(k, mine.map((m) => '- ' + m.replace(/concepts\[\d+\]\./, '')).join('\n'));
    }
    spec = build();
  }
  const last = checkFlow(spec).errors;
  if (last.length < best.errors.length) best = { spec, errors: last };
  return best.errors.length ? { ok: false, spec: best.spec, errors: best.errors } : { ok: true, spec: best.spec };
}

// ---------- CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : undefined; };
  const topic = arg('topic');
  if (!topic) { console.error('usage: node write-flow.mjs --topic "<topic>" [--brief "..."] [--out specs/x.json]'); process.exit(1); }
  const log = (m) => console.log('[write-flow] ' + m);
  const id = new Date().toISOString().slice(0, 10) + '-' + slugify(topic);
  const res = await writeFlow({ topic, brief: arg('brief'), id, callLLM: (m) => callShortLLM(m, log), log });
  if (!res.ok) { log('FAILED:\n- ' + (res.errors || []).slice(0, 12).join('\n- ')); process.exit(1); }
  const rel = (arg('out') || `specs/${id}.json`).replace(/\\/g, '/');
  fs.writeFileSync(path.join(HERE, rel), JSON.stringify(res.spec, null, 2) + '\n');
  if (!arg('out')) {
    const INDEX = path.join(HERE, 'specs', 'index.json');
    const idx = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
    const existing = idx.specs.find((s) => s.file === rel);
    if (existing) Object.assign(existing, { status: 'new', longform: true, kind: 'flow', generated: new Date().toISOString() });
    else idx.specs.unshift({ file: rel, topic, status: 'new', longform: true, kind: 'flow', generated: new Date().toISOString() });
    idx.updated = new Date().toISOString();
    fs.writeFileSync(INDEX, JSON.stringify(idx, null, 2));
  }
  console.log('WROTE ' + rel);
}
