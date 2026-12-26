// check-short — shape + clarity rules for a standalone concept Short (shorts/<id>.json,
// rendered by src/ConceptShort.tsx). Same contract as check-spec.mjs: prints
// "[check] ERROR: …" / "[check] WARN: …" lines, exit 1 on any error. Errors feed the
// write-short repair loop; warnings never block.
//   node check-short.mjs shorts/<id>.json
import fs from 'fs';
import { fileURLToPath } from 'url';

export const SHORT_RULES = {
  beats: [8, 16], words: [130, 230], beatWords: [4, 28],
  heads: [3, 8], headChars: 46, nodes: [2, 6], nodeLabel: 12, nodeSub: 16, items: 4, itemChars: 12,
  linkLabel: 10, tagChars: 22, noteChars: 14, title: 100, tagParts: [1, 3], tagPartChars: 24,
  maxNodesOnScreen: 4, maxLinksOnScreen: 4, many: 14,
};
export const SHORT_ICONS = ['server', 'database', 'user', 'phone', 'cache', 'queue', 'lock', 'cloud', 'globe', 'cpu', 'file', 'key', 'bell', 'card'];

const words = (t) => String(t || '').split(/\s+/).filter(Boolean);

export function checkShort(spec) {
  const R = SHORT_RULES;
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  if (!spec || typeof spec !== 'object') return { errors: ['spec: not an object'], warnings };
  if (spec.kind !== 'concept-short') E('kind: must be "concept-short"');
  if (typeof spec.id !== 'string' || !/^[a-z0-9-]{6,80}$/.test(spec.id)) E('id: lowercase letters, digits and dashes (6-80 chars)');
  if (typeof spec.title !== 'string' || !spec.title.trim() || spec.title.length > R.title) E(`title: 1-${R.title} chars`);
  if (!Array.isArray(spec.tag) || spec.tag.length < R.tagParts[0] || spec.tag.length > R.tagParts[1] || spec.tag.some((t) => typeof t !== 'string' || !t.trim() || t.length > R.tagPartChars))
    E(`tag: ${R.tagParts[0]}-${R.tagParts[1]} breadcrumb parts, each 1-${R.tagPartChars} chars (e.g. ["DATABASE","REPLICATION"])`);

  const beats = Array.isArray(spec.beats) ? spec.beats : [];
  const n = beats.length;
  if (n < R.beats[0] || n > R.beats[1]) E(`beats: need ${R.beats[0]}-${R.beats[1]} narration sentences (got ${n})`);
  let total = 0;
  beats.forEach((b, i) => {
    const w = words(b?.text).length;
    total += w;
    if (w < R.beatWords[0] || w > R.beatWords[1]) E(`beats[${i}]: ${w} words — keep each sentence ${R.beatWords[0]}-${R.beatWords[1]} words`);
    if (/[`_{}<>]|\b[a-z]+_[a-z]+\b/.test(b?.text || '')) E(`beats[${i}]: no code, symbols or snake_case read aloud — say what it does in plain words`);
  });
  if (n && (total < R.words[0] || total > R.words[1])) E(`beats: ${total} words in total — a 60-90 s Short needs ${R.words[0]}-${R.words[1]}`);

  const okBeat = (b) => Number.isInteger(b) && b >= 0 && b < n;
  const life = (el, where) => {
    if (!okBeat(el?.beat)) E(`${where}: beat ${el?.beat} out of range (0-${n - 1})`);
    if (el?.until !== undefined && (!Number.isInteger(el.until) || el.until <= el.beat || el.until > n)) E(`${where}: until=${el.until} must be after its beat and ≤ ${n}`);
  };
  const alive = (el, b) => el.beat <= b && (el.until === undefined || b < el.until);

  const heads = Array.isArray(spec.heads) ? spec.heads : [];
  if (heads.length < R.heads[0] || heads.length > R.heads[1]) E(`heads: need ${R.heads[0]}-${R.heads[1]} headlines (one per step of the story)`);
  if (heads.length && heads.every((h) => h.beat !== 0)) E('heads: the first headline must be at beat 0');
  heads.forEach((h, i) => {
    life(h, `heads[${i}]`);
    const plain = String(h?.text || '').replace(/\*/g, '');
    if (!plain.trim() || plain.length > R.headChars) E(`heads[${i}]: 1-${R.headChars} chars (two short lines)`);
    if ((String(h?.text || '').match(/\*[^*]+\*/g) || []).length !== 1) E(`heads[${i}]: mark exactly ONE accent word or short phrase with *stars*, e.g. "Too many connections *overload* the DB"`);
  });

  const nodes = Array.isArray(spec.nodes) ? spec.nodes : [];
  const ids = new Set();
  if (nodes.length < R.nodes[0] || nodes.length > R.nodes[1]) E(`nodes: need ${R.nodes[0]}-${R.nodes[1]} boxes`);
  nodes.forEach((nd, i) => {
    const w = `nodes[${i}](${nd?.id})`;
    if (typeof nd?.id !== 'string' || !nd.id) E(`${w}: id required`);
    else if (ids.has(nd.id)) E(`${w}: duplicate id`);
    else ids.add(nd.id);
    life(nd, w);
    if (![0, 1, 2].includes(nd?.col) || ![0, 1, 2].includes(nd?.row)) E(`${w}: col and row must be 0, 1 or 2 (a 3x3 grid inside the card)`);
    if (typeof nd?.label !== 'string' || !nd.label.trim() || nd.label.length > R.nodeLabel) E(`${w}: label 1-${R.nodeLabel} chars, caps (e.g. "DATABASE")`);
    if (nd?.sub !== undefined && (typeof nd.sub !== 'string' || nd.sub.length > R.nodeSub)) E(`${w}: sub ≤ ${R.nodeSub} chars`);
    if (nd?.icon !== undefined && !SHORT_ICONS.includes(nd.icon)) E(`${w}: icon must be one of ${SHORT_ICONS.join(', ')}`);
    if (nd?.items !== undefined) {
      if (!Array.isArray(nd.items) || nd.items.length < 2 || nd.items.length > R.items || nd.items.some((t) => typeof t !== 'string' || !t || t.length > R.itemChars))
        E(`${w}: items = 2-${R.items} short labels (≤ ${R.itemChars} chars each)`);
      if (nd.row !== 1 && nd.items?.length > 3) E(`${w}: a stack with ${nd.items.length} items only fits in row 1 (the middle row)`);
    }
    (nd?.hot ?? []).forEach((h, j) => {
      life(h, `${w}.hot[${j}]`);
      if (!Number.isInteger(h?.item) || h.item < 0 || h.item >= (nd.items?.length ?? 0)) E(`${w}.hot[${j}]: item must index items[]`);
    });
  });
  const byId = new Map(nodes.map((x) => [x.id, x]));

  const links = Array.isArray(spec.links) ? spec.links : [];
  links.forEach((l, i) => {
    const w = `links[${i}](${l?.id})`;
    life(l, w);
    for (const end of ['from', 'to']) if (!byId.has(l?.[end])) E(`${w}: ${end} "${l?.[end]}" is not a node id`);
    if (l?.from === l?.to) E(`${w}: from and to must differ`);
    if (l?.label !== undefined && (typeof l.label !== 'string' || l.label.length > R.linkLabel)) E(`${w}: label ≤ ${R.linkLabel} chars`);
    if (l?.many !== undefined && (!Number.isInteger(l.many) || l.many < 2 || l.many > R.many)) E(`${w}: many = 2-${R.many} tangled lines`);
    const a = byId.get(l?.from), z = byId.get(l?.to);
    // a labelled link between neighbours in one row (or column) has no room for its label
    if (a && z && l?.label && ((a.row === z.row && Math.abs(a.col - z.col) === 1) || (a.col === z.col && Math.abs(a.row - z.row) === 1 && (a.items?.length || z.items?.length))))
      E(`${w}: "${l.label}" has no room between neighbouring boxes ${l.from} and ${l.to} — leave an empty column (or row) between them, or drop the label`);
    if (a && z && okBeat(l?.beat)) {
      const end = l.until ?? n;
      for (let b = l.beat; b < end; b++) if (!alive(a, b) || !alive(z, b)) { E(`${w}: both boxes must be on screen for the whole link (beat ${b})`); break; }
    }
  });
  (spec.tags ?? []).forEach((t, i) => {
    life(t, `tags[${i}]`);
    if (typeof t?.text !== 'string' || !t.text.trim() || t.text.length > R.tagChars) E(`tags[${i}]: text 1-${R.tagChars} chars`);
    if (t?.at !== undefined && !['top', 'bottom'].includes(t.at)) E(`tags[${i}]: at must be "top" or "bottom"`);
  });
  (spec.marks ?? []).forEach((m, i) => {
    life(m, `marks[${i}]`);
    if (!byId.has(m?.node)) E(`marks[${i}]: node "${m?.node}" is not a node id`);
    if (!['bad', 'ok', 'busy'].includes(m?.kind)) E(`marks[${i}]: kind must be bad, ok or busy`);
    if (m?.note !== undefined && (typeof m.note !== 'string' || m.note.length > R.noteChars)) E(`marks[${i}]: note ≤ ${R.noteChars} chars`);
  });

  // clarity: a phone screen holds one small diagram — few boxes, few arrows, no stacking
  for (let b = 0; b < n; b++) {
    const on = nodes.filter((x) => Number.isInteger(x.beat) && alive(x, b));
    if (on.length > R.maxNodesOnScreen) { E(`clarity: ${on.length} boxes on screen at beat ${b} — at most ${R.maxNodesOnScreen}`); break; }
    const cells = new Map();
    for (const x of on) {
      const k = x.col + ',' + x.row;
      if (cells.has(k)) { E(`clarity: "${cells.get(k)}" and "${x.id}" share grid cell col ${x.col}, row ${x.row} at beat ${b}`); b = n; break; }
      cells.set(k, x.id);
    }
  }
  for (let b = 0; b < n; b++) {
    const on = links.filter((l) => Number.isInteger(l.beat) && alive(l, b));
    if (on.length > R.maxLinksOnScreen) { E(`clarity: ${on.length} links on screen at beat ${b} — at most ${R.maxLinksOnScreen}; give finished ones an "until"`); break; }
  }
  // pacing: something changes on screen at least every 3 beats
  const changes = new Set([...heads, ...nodes, ...links, ...(spec.tags ?? []), ...(spec.marks ?? []), ...nodes.flatMap((x) => x.hot ?? [])]
    .flatMap((el) => [el.beat, el.until]).filter(Number.isInteger));
  let last = 0;
  for (let b = 1; b < n; b++) {
    if (changes.has(b)) last = b;
    else if (b - last >= 3) { W(`pacing: nothing changes on screen at beats ${last + 1}-${b}`); last = b; }
  }
  return { errors, warnings, words: total };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) {
    console.error('usage: node check-short.mjs shorts/<id>.json');
    process.exit(1);
  }
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { errors, warnings, words: w } = checkShort(spec);
  for (const m of errors) console.log('[check] ERROR: ' + m);
  for (const m of warnings) console.log('[check] WARN: ' + m);
  const est = Math.round((w / 151) * 60 + (spec.beats?.length || 0) * 0.35 + 1.5);
  console.log(`[check] ${spec.id}: ${errors.length ? errors.length + ' error(s) — fix the spec' : 'OK'}${warnings.length ? ` (${warnings.length} warning(s))` : ''} · ~${est}s (${spec.beats?.length || 0} beats, ${w} words)`);
  process.exit(errors.length ? 1 : 0);
}
