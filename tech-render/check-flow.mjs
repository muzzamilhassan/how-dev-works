// Shape-check a flow spec (kind "flow", FlowExplainer) before it reaches the renderer.
//   node check-flow.mjs specs/<id>.json      → exit 1 with the list of problems
// Every cue must land on a word its sentence really says, name an item of its scene and use a
// known action; items must be known types with their anchors present; scenes go forward in time.
import fs from 'fs';
import { findPhrase } from './src/flow/cues.ts';
import { overlaps, outOfStage, setStage, stageOf, nodeBox, curStage } from './src/flow/layout.ts';

export const FLOW_TYPES = ['node', 'ghost', 'db', 'edge', 'tag', 'pill', 'counter', 'checklist', 'typer', 'chip', 'ring', 'box', 'screen', 'lookup', 'chips', 'tile', 'text'];
export const FLOW_ACTIONS = ['in', 'out', 'draw', 'send', 'flow', 'count', 'type', 'check', 'morph', 'mark', 'pulse', 'hl', 'set'];
const MAX_WORDS = 24;
export const MIN_LONG_SEC = 320;
// the "premium look" rules push the writer to rewrite; they never block a render on their own
export const isLookRule = (e) => /only \d+ things|uses only \d+% of the stage|loose pills\/counters|covers \d+ sentences|one-sentence scenes|show nothing new/.test(e);
// narration must never read code: symbols, snake_case, SQL, or token-like strings (base64, hashes, ids)
export const CODE_ALOUD = /[`{}<>;=_]|\b\d{7,}\b|\b(underscore|backslash|semicolon|curly brace)\b|\b(SELECT|INSERT|UPDATE|DELETE)\b[^.?!]*\b(FROM|INTO|SET)\b|\b(?=[A-Za-z0-9]{10,}\b)(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]+\b/;
export const MAX_SCENE = 6; // sentences one picture may cover (the reference rebuilds every 2-4; the prompt asks <= 5)
export const RICH_MIN = 4; // things a Short scene shows (not its last)
export const FILL_MIN = 0.5; // share of a Short's tall stage the main objects must span
export const MAX_AUTO = 2;  // still sentences per concept the writer's auto-fix may fill with a pulse

export function checkFlow(spec) {
  const errors = [], warnings = [];
  setStage(stageOf(spec.kind));
  const beatWhere = (i) => { let k = -1; (spec.concepts ?? []).forEach((c, ci) => { if (c.b <= i) k = ci; }); return k >= 0 ? `concepts[${k}]: ` : ''; };
  const beats = spec.beats ?? [];
  if (spec.kind !== 'flow' && spec.kind !== 'flow-short') errors.push('kind must be "flow" or "flow-short"');
  if (!beats.length) errors.push('no beats');
  beats.forEach((b, i) => {
    const n = String(b.text ?? '').split(/\s+/).filter(Boolean).length;
    if (!n) errors.push(`beats[${i}]: empty`);
    if (n > MAX_WORDS) warnings.push(`beats[${i}]: ${n} words (keep sentences short, <= ${MAX_WORDS})`);
    if (CODE_ALOUD.test(String(b.text ?? ''))) errors.push(`${beatWhere(i)}beats[${i}]: reads code or a token aloud ("${b.text}") — say what it is in plain words; the stage shows the code`);
  });
  if (!spec.chapter?.label) errors.push('chapter.label missing');
  const words = (b) => String(beats[b]?.text ?? '').split(/\s+/).filter(Boolean);
  let lastScene = -1;
  const used = new Set();
  (spec.concepts ?? []).forEach((c, ci) => {
    if (!c.title) errors.push(`concepts[${ci}]: title missing`);
    if (!c.scenes?.length) errors.push(`concepts[${ci}]: no scenes`);
    (c.keys ?? []).forEach((k, ki) => {
      if (!(k.b >= 0 && k.b < beats.length)) errors.push(`concepts[${ci}].keys[${ki}]: beat ${k.b} out of range`);
      else if (k.at && findPhrase(words(k.b), k.at) < 0) errors.push(`concepts[${ci}].keys[${ki}]: "${k.at}" is not said in beat ${k.b}`);
      if (String(k.t ?? '').length > 18) warnings.push(`concepts[${ci}].keys[${ki}]: key "${k.t}" is long (<= 18 chars reads best)`);
    });
    const auto = (c.scenes ?? []).flatMap((s) => (s.cues ?? []).filter((q) => q.auto).map((q) => q.b));
    // a picture per sentence is jumpy: the reference holds each picture for 2-4 sentences
    const cEnd = ci + 1 < spec.concepts.length ? spec.concepts[ci + 1].b : beats.length;
    const sb = (c.scenes ?? []).map((s) => s.b);
    const single = sb.filter((b, i) => (i + 1 < sb.length ? sb[i + 1] : cEnd) - b === 1).length;
    if (single > 3) errors.push(`concepts[${ci}]: ${single} one-sentence scenes — jumpy; let each picture hold for 2-4 sentences (one scene per step)`);
    if (auto.length > MAX_AUTO) errors.push(`concepts[${ci}]: ${auto.length} sentences show nothing new on the stage (beats ${auto.join(', ')}) — give each sentence its own cue, or cut filler sentences`);
    (c.scenes ?? []).forEach((s, si) => {
      const where = `concepts[${ci}].scenes[${si}]`;
      if (!(s.b > lastScene)) errors.push(`${where}: starts at beat ${s.b}, not after the previous scene (${lastScene})`);
      lastScene = s.b;
      const ids = new Map();
      for (const it of s.items ?? []) {
        if (!it.id) { errors.push(`${where}: an item has no id`); continue; }
        if (ids.has(it.id)) errors.push(`${where}: duplicate id "${it.id}"`);
        ids.set(it.id, it);
        if (!FLOW_TYPES.includes(it.type)) errors.push(`${where}: item "${it.id}" has unknown type "${it.type}"`);
      }
      for (const it of s.items ?? []) {
        if (it.type === 'edge' && (!ids.has(it.from) || !ids.has(it.to))) errors.push(`${where}: edge "${it.id}" joins a missing item (${it.from} → ${it.to})`);
        if ((it.type === 'tag' || it.type === 'checklist') && it.on && !ids.has(it.on)) errors.push(`${where}: ${it.type} "${it.id}" is on missing item "${it.on}"`);
        if (it.type === 'ring' && !ids.has(it.center)) errors.push(`${where}: ring "${it.id}" has a missing centre "${it.center}"`);
        if (!['edge', 'tag', 'checklist', 'ring'].includes(it.type) && !(it.on) && (typeof it.x !== 'number' || typeof it.y !== 'number'))
          errors.push(`${where}: item "${it.id}" needs x and y (percent of the stage)`);
      }
      const sEnd = si + 1 < c.scenes.length ? c.scenes[si + 1].b : (ci + 1 < spec.concepts.length ? spec.concepts[ci + 1].b : beats.length);
      if (sEnd - s.b > MAX_SCENE) errors.push(`${where}: covers ${sEnd - s.b} sentences (max ${MAX_SCENE}) — split it into scenes that each show a new picture`);
      const cued = new Set();
      (s.cues ?? []).forEach((q, qi) => {
        const w = `${where}.cues[${qi}]`;
        if (!FLOW_ACTIONS.includes(q.do)) errors.push(`${w}: unknown action "${q.do}"`);
        if (!ids.has(q.id)) errors.push(`${w}: "${q.id}" is not an item of this scene`);
        if (!(q.b >= 0 && q.b < beats.length)) errors.push(`${w}: beat ${q.b} out of range`);
        else if (q.b < s.b) errors.push(`${w}: beat ${q.b} is before its scene (${s.b})`);
        else if (q.at && findPhrase(words(q.b), q.at) < 0) errors.push(`${w}: "${q.at}" is not said in beat ${q.b} ("${beats[q.b].text}")`);
        if (q.do === 'count' && typeof q.to !== 'number') errors.push(`${w}: count needs a number "to"`);
        if (q.do === 'check' && !Number.isInteger(q.n)) errors.push(`${w}: check needs an item index "n"`);
        cued.add(q.id);
        for (let b = s.b; b <= q.b; b++) used.add(b);
      });
      for (const id of ids.keys()) if (!cued.has(id)) warnings.push(`${where}: item "${id}" is never cued (it will not show)`);
      for (const [a, b] of overlaps(s.items ?? [])) warnings.push(`${where}: items "${a}" and "${b}" overlap`);
      // premium look: labels belong to things — at most LOOSE_MAX loose pills/counters (recaps with tiles exempt)
      const its = s.items ?? [];
      const loose = its.filter((it) => it.type === 'pill' || it.type === 'counter').length;
      const limit = spec.kind === 'flow-short' ? 2 : 3;
      if (!its.some((it) => it.type === 'tile') && loose > limit) errors.push(`${where}: ${loose} loose pills/counters (max ${limit}) — attach labels to things as tags, or show the thing itself`);
      // a Short fills its tall stage: the main objects span at least half of its height
      {
        const short = spec.kind === 'flow-short';
        const main = its.filter((it) => ['node', 'ghost', 'db', 'chip', 'typer', 'screen', 'lookup', 'tile'].includes(it.type));
        if (main.length >= 2) {
          const bx = main.map((it) => nodeBox(it));
          const top = Math.min(...bx.map((b) => b.cy - b.h / 2)), bottom = Math.max(...bx.map((b) => b.cy + b.h / 2));
          const left = Math.min(...bx.map((b) => b.cx - b.w / 2)), right = Math.max(...bx.map((b) => b.cx + b.w / 2));
          // a Short fills its tall stage top to bottom; a long video its wide stage left to right
          const share = short ? (bottom - top) / curStage().h : Math.max((right - left) / curStage().w, (bottom - top) / curStage().h);
          if (share < (short ? FILL_MIN : FILL_MIN - 0.05) && !its.some((it) => it.type === 'tile')) errors.push(`${where}: uses only ${Math.round(share * 100)}% of the stage ${short ? 'height — spread the items top to bottom (y 10-90)' : 'width and height — spread the items across the stage (x 10-90)'} and use md cards`);
        }
        // rich, not a slide: every scene but the last shows 4+ things and one structure
        const last = (si === c.scenes.length - 1 && ci === spec.concepts.length - 1) || its.some((it) => it.type === 'tile');
        // rich items weigh more: a table shows its rows, a typer or a value grid a whole line, a ring many clients
        const W = { node: 1, ghost: 1, db: 1, chip: 1, tile: 1, tag: 1, screen: 2, typer: 2, chips: 2, checklist: 2, ring: 3 };
        const things = its.reduce((n, it) => n + (it.type === 'lookup' ? 1 + (Array.isArray(it.rows) ? it.rows.length : 2) : W[it.type] ?? 0), 0);
        const structure = its.some((it) => ['edge', 'lookup', 'typer', 'checklist', 'ring', 'screen'].includes(it.type));
        if (!last && (things < RICH_MIN || !structure)) errors.push(`${where}: only ${things} things${structure ? '' : ' and no structure'} — show 4+ things (cards, tags, chips, a table…) joined by edges, a table, a typer, a checklist or a ring`);
      }
      for (const it of s.items ?? []) if (outOfStage(it)) warnings.push(`${where}: item "${it.id}" sticks out of the stage`);
    });
  });
  // every sentence should move something (the picture never sits still while the narrator talks)
  const moving = new Set();
  for (const c of spec.concepts ?? []) for (const s of c.scenes ?? []) for (const q of s.cues ?? []) moving.add(q.b);
  for (const c of spec.concepts ?? []) for (const k of c.keys ?? []) moving.add(k.b);
  const first = spec.concepts?.[0]?.b ?? 0;
  const still = beats.map((_, i) => i).filter((i) => i >= first && !moving.has(i));
  if (still.length) warnings.push(`beats with nothing moving: ${still.join(', ')}`);
  // a long episode must really be long: ~2.3 spoken words a second plus the gaps between sentences
  const nWords = beats.reduce((n, b) => n + String(b.text ?? '').split(/\s+/).filter(Boolean).length, 0);
  const estSec = nWords / 2.3 + beats.length * 0.35;
  if (spec.kind === 'flow-short' && (estSec < 20 || estSec > 58)) errors.push(`short: ~${Math.round(estSec)} s (${beats.length} sentences, ${nWords} words) — a Short must run 20-58 s; ${estSec > 58 ? 'cut sentences or words' : 'add sentences'}`);
  if (spec.longform === true && estSec < MIN_LONG_SEC) errors.push(`longform: ~${Math.round(estSec)} s (${beats.length} beats, ${nWords} words) — needs >= ${MIN_LONG_SEC} s; add sentences`);
  return { errors, warnings };
}

if (process.argv[1] && process.argv[1].endsWith('check-flow.mjs')) {
  const file = process.argv[2];
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  const res = checkFlow(spec);
  const errors = res.errors.filter((e) => !isLookRule(e));
  const warnings = [...res.warnings, ...res.errors.filter(isLookRule).map((e) => 'look: ' + e)];
  for (const w of warnings) console.log(`[check] warning: ${w}`);
  if (errors.length) {
    for (const e of errors) console.error(`[check] ERROR ${e}`);
    process.exit(1);
  }
  const items = (spec.concepts ?? []).reduce((n, c) => n + c.scenes.reduce((m, s) => m + s.items.length, 0), 0);
  const cues = (spec.concepts ?? []).reduce((n, c) => n + c.scenes.reduce((m, s) => m + s.cues.length, 0), 0);
  console.log(`[check] ${spec.id}: OK · ${spec.concepts.length} concepts · ${items} items · ${cues} cues`);
}
