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
import { nodeBox, overlaps, outOfStage, SOLID, overlapArea, setStage, stageOf, labelBoxes } from './src/flow/layout.ts';
import { VOICE_RULES } from './voice-rules.mjs';
import { UNIVERSE_PROMPT } from './universe.mjs';
import { callShortLLM, parseLoose as parseLoose0, slugify } from './write-short.mjs';

// a reply can be valid JSON followed by more text ("Unexpected non-whitespace character after JSON at
// position N"): the JSON part is used
export function parseLoose(text) {
  try { return parseLoose0(text); } catch (e) {
    const m = /after JSON at position (\d+)/.exec(String(e.message));
    const t = String(text).trim().replace(/^```(?:json)?\s*/i, '');
    if (m) return JSON.parse(t.slice(0, Number(m[1])));
    throw e;
  }
}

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
 "thumb":"<the thumbnail headline: 2-4 words, <= 22 chars, that ADD curiosity instead of repeating the title (title \"How a Load Balancer Works\" → \"One Server Died\")>",
 "intro":"<ONE spoken sentence, <= 22 words, that opens INSIDE the problem — a failure or tension with a real number (\"At 8 PM, 12,000 orders a minute hit one server, and it fell over.\"), never \"you will learn\">",
 "concepts":[{"title":"<= 26 chars, a name, e.g. \\"Client-Server\\", \\"Offset Pagination\\", \\"The Fix: Keyset\\">","goal":"<what this concept explains, one line>","beats":<11-16>}]}
6-8 concepts in teaching order: the hook (a concrete moment in the running example where it matters, with a real number) →
the parts and the mechanism, one idea per concept (follow one request through the system) → the problem or trade-off with
real numbers → the fix → how real companies/products do it → the LAST concept is "Recap" and sums up the whole episode.
All concepts together: about ${beatTarget} sentences.`;

const STAGE_WIDE = `STAGE: positions are PERCENT of the stage (x 0-100 left→right, y 0-100 top→bottom) and give the item's CENTRE.
The stage is 1330 x 720 px, so a normal card ("node", size md, 276 x 208 px) is about 21% wide and 29% tall; sm 206x152 (15% x 21%),
xs 160x120 (12% x 17%). Keep every solid item inside x 10-90, y 14-86, and never let two solid items overlap.`;
const STAGE_TALL = `STAGE (a vertical Short): positions are PERCENT of the stage (x 0-100 left→right, y 0-100 top→bottom), the item's CENTRE.
The stage is 980 x 1010 px (TALL), so a card ("node", md, 276 x 208 px) is about 28% wide and 21% tall; sm 206x152 (21% x 15%),
xs 160x120 (16% x 12%). Keep every solid item inside x 14-86, y 10-90, never let two overlap. Prefer flows that go DOWN the screen.`;
export const ITEM_RULES = `${STAGE_WIDE}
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
// the same item rules for a vertical Short: tall stage, portrait layout recipes
export const ITEM_RULES_TALL = ITEM_RULES.replace(STAGE_WIDE, STAGE_TALL).replace(/LAYOUT RECIPES[\s\S]*$/, `LAYOUT RECIPES (x, y) for the TALL stage:
two cards stacked: 50,16 and 50,80 (arrow down) · two side by side: 26,40 and 74,40 · a chain of three down: 50,12 / 50,48 / 50,84 (size sm) ·
one on the left + three stacked on the right: 22,48 and 78,12 / 78,46 / 78,80 (size sm) · hub and ring: node 50,50 + ring (rx 360-400, ry 380-420) ·
a typer at 50,10 with an arrow down to a chip at 50,46 · a lookup table at 50,45 (w 900) · X vs Y: two columns at x 26 and x 74, a header card on
each at y 12 and the facts as tags / chips / counters down each column · the ending: one big counter or chip at 50,35 + a tile at 50,65 + a pill at 50,88.
A counter or a soft pill can sit at the top (y 4-8); tags sit under their node automatically.`);

export const CUE_RULES = `CUES make things happen ON THE WORD: {"b":<sentence index>,"at":"<1-3 words copied EXACTLY from that sentence>","do":"<action>","id":"<item id>", extras}
ACTIONS: in (appear), out (leave), draw (an edge draws from → to), send (a packet travels an edge: "text":"<= 14 chars" rides on it,
"back":true travels to → from), flow (dots keep flowing on an edge), count (a counter rolls: "to":<number>, "dur":<frames 15-45>),
type (a typer types its text), check (a checklist ticks line "n":<0-based>), morph (a ghost becomes its real card), mark (a ✓ or ✗:
"mark":"ok" or "bad"), pulse (a tap ring on a node), hl (highlight a node, or a lookup row: "row":<0-based>,"part":"name|value"),
set (a chip's text changes on the word: "text":"<new text>", e.g. version 4 → version 5).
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

// the hand-made long demo is the quality bar: its first concept's scenes (sentences 1-11) as the example
let LONG_EXAMPLE = EXAMPLE;
try {
  const d = JSON.parse(fs.readFileSync(path.join(HERE, 'demos', 'flow-demo-client-server-dns.json'), 'utf8'));
  const c = d.concepts[0], off = c.b, upTo = 12;
  const sh = (x) => ({ ...x, b: x.b - off });
  LONG_EXAMPLE = JSON.stringify({
    beats: d.beats.slice(off, upTo).map((b) => b.text),
    keys: c.keys.filter((k) => k.b < upTo).map(sh),
    scenes: c.scenes.filter((sc) => sc.b < upTo).map((sc) => ({ b: sc.b - off, items: sc.items, cues: sc.cues.filter((q) => q.b < upTo).map(sh) })),
  });
} catch { /* keep the short example */ }

export const PREMIUM_WIDE = `PREMIUM LOOK (what makes it feel expensive, not like a slide):
- FILL the stage: each scene's objects spread across it (x 10-90), main cards size md; no small cluster in one corner.
- SHOW THE THING, don't label it: a row lighting up in a lookup table, text typing into a typer, a checklist ticking, a packet
  carrying its value ("text"), a chip whose value changes on the word ("do":"set"), a node turning red with a ✗ ("mark":"bad").
- RICH: every scene shows 4-8 things (cards, tags on them, chips, a table, a checklist) and at least one structure (edges between
  cards, a lookup table, a typer, a checklist, a ring). Labels belong to things: tags on nodes; at most 3 loose pills/counters.
- Each scene is one clear picture: a flow left → right, a chain, a hub with a ring, a table, a before/after split.
- FOCUS moments reset attention: at most ONE scene per concept may have "focus": true — a full-screen moment (the side panel hides
  and the camera zooms in) for a key number or a real company/product example, with 2-4 big items and little text.`;

export const CONCEPT_RULES = `Write ONE concept of the episode. Return ONLY minified JSON:
{"beats":["<sentence>", ...exactly the requested count],"keys":[...5 key points...],"scenes":[{"b":<first sentence>,"items":[...],"cues":[...]}]}
All "b" count from 0 = this concept's first sentence. EVERY sentence adds a new concrete fact, step or number that the stage can SHOW
(no filler like "users expect instant feedback" or "let us look at how it works"). Sentences: spoken English for a developer ("you"), median 8-10 words, never more
than 20; short declarative sentences, present tense, real numbers; explain each term when it is first said; never read code or symbols
aloud (say what it does; the stage shows it). The first scene starts at b 0; scenes go forward in time.
If this is the LAST concept (Recap): 3-5 sentences that sum up the whole episode, then one scene of three tiles + three pills whose
words are the three phrases of the final sentence ("X. a, b, and c.").
${PREMIUM_WIDE}
${ITEM_RULES}
${CUE_RULES}
EXAMPLE (the first sentences of a finished concept at the quality we want — a different topic: match its density of items and cues,
its layouts and scene changes, not its words):
${LONG_EXAMPLE}`;

export const SHORT_RULES = (compare) => `Write ONE vertical YouTube Short (25-45 seconds) for the How Dev Works channel: a tall stage built word by word,
key points appearing as chips, highlighted subtitles. Return ONLY minified JSON:
{"title":"<YouTube title, <= 60 chars, plain>","label":"<the topic's short name shown big at the top, <= 18 chars>",
 "area":"<one of: ${AREAS.join(', ')}>","thumb":"<2-4 words for the cover>",
 "beats":["<sentence>", ...8-12 sentences],"keys":[...3-4 key points...],"scenes":[{"b":<first sentence>,"items":[...],"cues":[...]}, ...3-4 scenes]}
${compare ? 'This Short COMPARES two things (X vs Y): the first sentence names both and the everyday moment where you must choose; then what each one does, where each wins with a number, and the rule of thumb in the last sentence. Use the X vs Y layout for the main scene.' : 'The first sentence is the hook (a concrete everyday moment or a surprising number); then the mechanism step by step; the last sentence is the payoff (the one fact to remember).'}
All "b" count from 0. EVERY sentence adds a new concrete fact the stage can SHOW (no filler). Sentences: spoken English for a developer ("you"),
6-12 words, never more than 16, present tense, real numbers; never read code, symbols, tokens or long digit strings aloud. Under 110 words in all.
A scene covers 2-4 sentences.
PREMIUM LOOK (what makes a Short feel expensive, not like a slide):
- FILL the tall stage: each scene's objects run from the top (y 10-20) to the bottom (y 80-90); main cards are size md.
- SHOW THE THING, don't label it: a row lighting up in a lookup table, text typing into a typer, a checklist ticking, a packet carrying
  its value ("text"), a chip whose value changes on the word ("do":"set","text":"version 5"), a node turning red with a ✗ ("mark":"bad").
- Labels belong to things: use tags on nodes; at most 2 loose pills/counters per scene. Nodes that talk are joined by edges.
- Each scene is one clear picture: a chain going down, a split into two columns, a table, a hub with a ring — never a loose scatter.
- RICH: every scene but the last shows 4-7 things (cards, tags on them, chips, a table, a checklist) and at least one structure
  (edges between cards, a lookup table, a typer, a checklist or a ring). Packets on edges carry their value as "text".
- "label" in Title Case (not ALL CAPS). The last scene lands the payoff with a big counter or chip + a tile + one pill.
${ITEM_RULES_TALL}
${CUE_RULES.replace('KEY POINTS: 5 per concept', 'KEY POINTS: 3-4 for the Short')}`;

// the hand-made demo Short is the quality bar: sent as the worked example (ids, cues, layout)
let SHORT_EXAMPLE = '';
try {
  const d = JSON.parse(fs.readFileSync(path.join(HERE, 'demos', 'flow-short-dns.json'), 'utf8'));
  SHORT_EXAMPLE = JSON.stringify({ title: d.title, label: d.chapter.label, area: d.chapter.tag, beats: d.beats.map((b) => b.text), keys: d.concepts[0].keys, scenes: d.concepts[0].scenes });
} catch { /* the example is optional */ }

export function buildShortMessages({ topic, compare, lessons }) {
  return [
    { role: 'system', content: SHORT_RULES(compare) + (SHORT_EXAMPLE ? '\nEXAMPLE of a finished Short at the quality we want (a different topic — match its density, layout and cue timing, not its words):\n' + SHORT_EXAMPLE : '') + '\n' + UNIVERSE_PROMPT + '\n' + VOICE_RULES },
    { role: 'user', content: [lessons ? 'Fix these problems from the last attempt:\n' + lessons : '', 'TOPIC: ' + topic].filter(Boolean).join('\n\n') },
  ];
}

export function mergeFlowShort(o, { id, voice = FLOW_VOICE }) {
  if (!o || !Array.isArray(o.beats) || o.beats.length < 5) throw new Error('short: needs 5+ sentences');
  if (!Array.isArray(o.scenes) || !o.scenes.length) throw new Error('short: scenes[] missing');
  const area = AREAS.includes(String(o.area || '').toUpperCase()) ? String(o.area).toUpperCase() : 'SYSTEM DESIGN';
  let label = String(o.label || o.title || '').slice(0, 20);
  // "DB LOCKING" shouts next to "How DNS Works": all-caps labels become Title Case (acronyms stay)
  if (label.length > 4 && label === label.toUpperCase()) label = label.split(/\s+/).map((w) => (w.length <= 4 && /^[A-Z0-9]+$/.test(w) && !/^(THE|AND|FOR|WITH|HOW|WHY|WHAT)$/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
  const n = 1 + (AREAS.indexOf(area) >= 0 ? AREAS.indexOf(area) : 0) % 6;
  const th = String(o.thumb || '').trim();
  return {
    id, kind: 'flow-short', title: String(o.title || label).slice(0, 90), ...(th && th.length <= 26 ? { thumb: th } : {}),
    voice, rate: '+0%', subStyle: 'marker', leadMs: 400, audio: { music: true, sfx: false }, longform: false,
    chapter: { n, label, tag: area }, tag: [area, label],
    beats: o.beats.map((t) => ({ text: String(t) })),
    concepts: [{ n: 1, title: label, b: 0, keys: (Array.isArray(o.keys) ? o.keys : []).filter((k) => k && typeof k.t === 'string').slice(0, 4),
      scenes: o.scenes.map((s) => ({ b: Number.isInteger(s.b) ? s.b : 0, items: Array.isArray(s.items) ? s.items : [], cues: Array.isArray(s.cues) ? s.cues : [] })) }],
  };
}

export async function writeFlowShort({ topic, compare = false, id, callLLM: rawLLM, log = () => {}, waitMs }) {
  const callLLM = patient(rawLLM, log, waitMs);
  let best = null, lessons = '';
  for (let round = 1; round <= ROUNDS; round++) {
    let spec;
    try {
      spec = mergeFlowShort(parseLoose(await callLLM(buildShortMessages({ topic, compare, lessons }))), { id });
    } catch (e) {
      log(`round ${round}: ${String(e.message).slice(0, 110)}`);
      lessons = '- ' + String(e.message).slice(0, 200);
      continue;
    }
    const n = autoFixFlow(spec);
    const { errors, warnings } = checkFlow(spec);
    log(`round ${round}: ${spec.beats.length} sentences, ${spec.concepts[0].scenes.length} scenes${n ? `, auto-fixed ${n}` : ''} — ${errors.length ? errors.length + ' error(s)' : 'OK'}${warnings.length ? `, ${warnings.length} warning(s)` : ''}`);
    if (!best || errors.length < best.errors.length) best = { spec, errors };
    if (!errors.length) return { ok: true, spec };
    lessons = errors.slice(0, 12).map((m) => '- ' + m.replace(/concepts\[0\]\.?/, '')).join('\n');
  }
  if (best && best.errors.length && best.errors.every(isPremiumOnly)) { log(`accepting with ${best.errors.length} look warning(s)`); return { ok: true, spec: best.spec }; }
  return best ? { ok: !best.errors.length, spec: best.spec, errors: best.errors } : { ok: false, errors: ['no usable reply'] };
}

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
  // a sentence or two off the plan is fine (the outline follows the concept); far off is a bad reply
  if (Math.abs(c.beats.length - beats) > 2) throw new Error(`concept: ${c.beats.length} sentences, need ${beats} (±2)`);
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
    const labels = labelBoxes(items).filter((l) => l.from !== it.id && l.to !== it.id).map((l) => l.box);
    return others.every((o) => { const ob = nodeBox(o); return overlapArea(b, ob) <= 0.04 * Math.min(b.w * b.h, ob.w * ob.h); })
      && labels.every((lb) => overlapArea(b, lb) <= 0.1 * lb.w * lb.h);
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

// a Short's scene should fill the tall stage: small cards grow to md when few, and the main objects
// are spread top to bottom (y 12-88) keeping their order
const MAIN = ['node', 'ghost', 'db', 'chip', 'typer', 'screen', 'lookup', 'tile'];
export function fillTall(items) {
  let n = 0;
  const cards = items.filter((it) => it.type === 'node' || it.type === 'ghost');
  if (cards.length && cards.length <= 4) for (const c of cards) if (c.size === 'sm' || c.size === 'xs') { c.size = 'md'; n++; }
  const main = items.filter((it) => MAIN.includes(it.type) && typeof it.y === 'number');
  if (main.length < 2) return n;
  const ys = main.map((it) => it.y);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 4 || hi - lo >= 60) return n; // one row, or already spread
  for (const it of main) { it.y = Math.round(14 + ((it.y - lo) / (hi - lo)) * 72); n++; }
  return n;
}

export function autoFixFlow(spec) {
  let fixed = 0;
  setStage(stageOf(spec.kind));
  const nB = spec.beats.length;
  spec.concepts.forEach((c, ci) => {
    c.scenes = c.scenes.filter((s) => Number.isInteger(s.b)).sort((a, b) => a.b - b.b);
    c.scenes = c.scenes.filter((s, i) => i === 0 || s.b > c.scenes[i - 1].b);
    if (!c.scenes.length) return;
    const cEnd = ci + 1 < spec.concepts.length ? spec.concepts[ci + 1].b : nB;
    // a picture per sentence is jumpy: a one-sentence scene joins the previous one when they fit
    // together (<= 8 solid things); ids that clash get a suffix, the overlap repair spaces them out
    for (let i = 1; i < c.scenes.length; i++) {
      const cur = c.scenes[i], prev = c.scenes[i - 1];
      const len = (i + 1 < c.scenes.length ? c.scenes[i + 1].b : cEnd) - cur.b;
      const solid = (sc) => (sc.items || []).filter((it) => SOLID.includes(it.type)).length;
      if (len !== 1 || solid(prev) + solid(cur) > 8 || (cur.items || []).some((it) => it.type === 'tile')) continue;
      const taken = new Set((prev.items || []).map((it) => String(it.id)));
      const ren = new Map();
      for (const it of cur.items || []) { let id = String(it.id); while (taken.has(id)) id += '_'; ren.set(String(it.id), id); taken.add(id); }
      const map = (v) => (ren.has(String(v)) ? ren.get(String(v)) : v);
      prev.items = [...(prev.items || []), ...(cur.items || []).map((it) => ({ ...it, id: map(it.id), ...(it.from ? { from: map(it.from) } : {}), ...(it.to ? { to: map(it.to) } : {}), ...(it.on ? { on: map(it.on) } : {}), ...(it.center ? { center: map(it.center) } : {}) }))];
      prev.cues = [...(prev.cues || []), ...(cur.cues || []).map((q) => ({ ...q, id: map(q.id) }))];
      c.scenes.splice(i, 1); i--; fixed++;
    }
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
      if (spec.kind === 'flow-short') fixed += fillTall(s.items);
      // the same card twice in one scene (a merge, or the writer repeating itself) is one card:
      // same type + same title/text → the first copy; edges, tags and cues follow it
      {
        const key = (it) => (['edge', 'tag', 'checklist', 'ring'].includes(it.type) ? null : `${it.type}|${String(it.title ?? it.text ?? it.label ?? '').toLowerCase().trim()}`);
        const first = new Map(), alias = new Map();
        for (const it of s.items) { const k = key(it); if (!k || k.endsWith('|')) continue; if (first.has(k)) alias.set(it.id, first.get(k)); else first.set(k, it.id); }
        if (alias.size) {
          const to = (v) => alias.get(v) ?? v;
          s.items = s.items.filter((it) => !alias.has(it.id)).map((it) => ({ ...it, ...(it.from ? { from: to(it.from) } : {}), ...(it.to ? { to: to(it.to) } : {}), ...(it.on ? { on: to(it.on) } : {}), ...(it.center ? { center: to(it.center) } : {}) }));
          s.items = s.items.filter((it) => it.type !== 'edge' || it.from !== it.to);
          // the same arrow twice (after merging its ends): keep one, its cues move to it
          const seenE = new Map();
          s.items = s.items.filter((it) => { if (it.type !== 'edge') return true; const k = it.from + '>' + it.to + '|' + (it.dashed ? 1 : 0); if (seenE.has(k)) { alias.set(it.id, seenE.get(k)); return false; } seenE.set(k, it.id); return true; });
          const live2 = new Set(s.items.map((it) => it.id));
          s.cues = s.cues.map((q) => ({ ...q, id: to(q.id) })).filter((q) => live2.has(q.id));
          fixed += alias.size;
        }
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

// Gemini answers "503 high demand" when it is overloaded: wait (40 s, 80 s, 120 s) and ask again
const BUSY = /\b(503|429)\b|UNAVAILABLE|high demand|overloaded/i;
export function patient(callLLM, log = () => {}, waitMs = 40000) {
  return async (messages) => {
    for (let k = 1; ; k++) {
      try { return await callLLM(messages); } catch (e) {
        if (k > 3 || !BUSY.test(String(e.message))) throw e;
        log(`model busy — waiting ${(waitMs * k) / 1000} s (try ${k}/3)`);
        await new Promise((r) => setTimeout(r, waitMs * k));
      }
    }
  };
}

// checkpoints (work in parts): the outline and each finished concept are saved to
// out/checkpoints/<id>.json as soon as they exist, so a lost connection or a crash costs only the
// request in flight — a rerun with the same id + topic continues from there
const CKPT_DIR = path.join(HERE, 'out', 'checkpoints');
export function loadCheckpoint(id, topic, dir = CKPT_DIR) {
  try { const c = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8')); return c.topic === topic ? c : null; } catch { return null; }
}
export function saveCheckpoint(id, data, dir = CKPT_DIR) {
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, id + '.json.tmp'), JSON.stringify(data)); fs.renameSync(path.join(dir, id + '.json.tmp'), path.join(dir, id + '.json')); } catch { /* best effort */ }
}

export async function writeFlow({ topic, brief, id, callLLM: rawLLM, log = () => {}, beatTarget = BEAT_TARGET, longform = true, waitMs, checkpoints = false }) {
  const callLLM = patient(rawLLM, log, waitMs);
  const ck = checkpoints ? loadCheckpoint(id, topic) : null;
  const save = (outline, concepts) => { if (checkpoints) saveCheckpoint(id, { topic, outline, concepts }); };
  // the outline gets 3 tries: a reply can be broken JSON or a whole script instead of an outline
  let outline = ck?.outline ? validateOutline(ck.outline) : null, lessons = '';
  if (outline) log(`resuming from checkpoint: outline + ${(ck.concepts || []).filter(Boolean).length} concept(s) already written`);
  for (let attempt = 1; attempt <= 3 && !outline; attempt++) {
    try {
      outline = validateOutline(parseLoose(await callLLM(buildOutlineMessages({ topic, brief, beatTarget, lessons }))));
    } catch (e) {
      log(`outline attempt ${attempt}: ${String(e.message).slice(0, 120)}`);
      lessons = '- ' + String(e.message).slice(0, 160) + '\n- Return ONLY the outline JSON (title, label, area, thumb, intro, concepts with title/goal/beats count) — no sentences, no scenes.';
      if (attempt === 3) throw e;
    }
  }
  log(`outline: "${outline.title}" — ${outline.concepts.length} concepts: ${outline.concepts.map((c) => c.title + ' ' + c.beats).join(' · ')}`);
  const concepts = ck?.concepts ? [...ck.concepts] : [];
  save(outline, concepts);
  const writeConcept = async (k, lessons) => {
    const prevTail = k > 0 && concepts[k - 1] ? concepts[k - 1].beats.at(-1) : '';
    const prevKeys = concepts.slice(0, k).flatMap((c) => (c?.keys || []).map((x) => x.t)).join(', ');
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const c = validateConcept(parseLoose(await callLLM(buildConceptMessages({ topic, outline, k, prevTail, prevKeys, lessons }))), outline.concepts[k].beats);
        outline.concepts[k].beats = c.beats.length;
        return c;
      } catch (e) {
        log(`concept ${k + 1}: ${String(e.message).slice(0, 110)}${attempt < 2 ? ' — retrying' : ''}`);
        if (attempt === 2) throw e;
      }
    }
  };
  for (let k = 0; k < outline.concepts.length; k++) {
    if (concepts[k]) { log(`concept ${k + 1}/${outline.concepts.length} from checkpoint`); continue; }
    concepts[k] = await writeConcept(k);
    save(outline, concepts);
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
      try {
        concepts[k] = await writeConcept(k, mine.map((m) => '- ' + m.replace(/concepts\[\d+\]\./, '')).join('\n'));
      } catch (e) {
        log(`concept ${k + 1}: rewrite failed (${String(e.message).slice(0, 80)}) — keeping the previous version`);
      }
    }
    spec = build();
  }
  const last = checkFlow(spec).errors;
  if (last.length < best.errors.length) best = { spec, errors: last };
  if (best.errors.length && best.errors.every(isPremiumOnly)) { log(`accepting with ${best.errors.length} look warning(s): ${best.errors.slice(0, 3).join(' | ')}`); return { ok: true, spec: best.spec }; }
  return best.errors.length ? { ok: false, spec: best.spec, errors: best.errors } : { ok: true, spec: best.spec };
}

// the "premium look" rules (rich scenes, filled stage, few loose labels) push for quality; if only they
// remain after every rewrite, the episode is still better than falling back to the old style
export { isLookRule as isPremiumOnly } from './check-flow.mjs';

// ---------- CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : undefined; };
  const topic = arg('topic');
  if (!topic) { console.error('usage: node write-flow.mjs --topic "<topic>" [--short [--compare]] [--brief "..."] [--out specs/x.json]'); process.exit(1); }
  const log = (m) => console.log('[write-flow] ' + m);
  const id = new Date().toISOString().slice(0, 10) + '-' + slugify(topic);
  if (process.argv.includes('--short')) {
    // a vertical flow Short → shorts/<id>.json (publish-short.mjs renders + uploads it)
    const res = await writeFlowShort({ topic, compare: process.argv.includes('--compare'), id: 'fs-' + id, callLLM: (m) => callShortLLM(m, log), log });
    if (!res.ok) { log('FAILED:\n- ' + (res.errors || []).slice(0, 12).join('\n- ')); process.exit(1); }
    const rel = (arg('out') || `shorts/fs-${id}.json`).replace(/\\/g, '/');
    fs.writeFileSync(path.join(HERE, rel), JSON.stringify(res.spec, null, 2) + '\n');
    console.log('WROTE ' + rel);
    process.exit(0);
  }
  const res = await writeFlow({ topic, brief: arg('brief'), id, callLLM: (m) => callShortLLM(m, log), log, checkpoints: true });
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
