// check-shots — shape rules for a shots episode (kind "shots", src/ShotsExplainer.tsx): objects
// listed once, keyframes that move them between named slots. Same contract as check-spec.mjs:
// "[check] ERROR: …" lines, exit 1 on any error.
//   node check-shots.mjs <spec.json>
import fs from 'fs';
import { fileURLToPath } from 'url';

export const SHOT_SLOTS = ['full', 'top', 'bottom', 'left', 'right', 'center', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'corner', 'off'];
// the same boxes as src/shots/engine.ts SLOTS (kept in step by test/shots-engine.test.mjs; this
// file stays plain JS so publish workflows on Node 22 can run it without TypeScript)
export const SLOT_BOXES = {
  full: { x: 150, y: 190, w: 1620, h: 800 },
  top: { x: 150, y: 185, w: 1620, h: 395 },
  bottom: { x: 150, y: 640, w: 1620, h: 360 },
  left: { x: 110, y: 190, w: 820, h: 800 },
  right: { x: 990, y: 190, w: 820, h: 800 },
  center: { x: 460, y: 220, w: 1000, h: 720 },
  'top-left': { x: 110, y: 185, w: 820, h: 380 },
  'top-right': { x: 990, y: 185, w: 820, h: 380 },
  'bottom-left': { x: 110, y: 590, w: 820, h: 410 },
  'bottom-right': { x: 990, y: 590, w: 820, h: 410 },
  corner: { x: 1260, y: 70, w: 620, h: 104 },
};
export const MAX_ON_SCREEN = 4; // objects at once, the corner counter not counted
export const MAX_STILL = 4; // beats without any key
const overlap = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 8 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 8;
const CODE_ALOUD = /[`{}<>;=]|\b[a-z]+_[a-z]+\b|\b(SELECT|INSERT|UPDATE|DELETE)\b[^.?!]*\b(FROM|INTO|SET)\b/;
export const SHOT_TYPES = ['table', 'query', 'metric', 'counter', 'server', 'phone', 'avatar', 'note'];
const STATES = ['ok', 'bad', 'busy', 'loading', null];

export function checkShots(spec) {
  const errors = [], warnings = [];
  const E = (m) => { if (!errors.includes(m)) errors.push(m); };
  if (spec?.kind !== 'shots') E('kind: must be "shots"');
  const n = Array.isArray(spec?.beats) ? spec.beats.length : 0;
  if (n < 2) E('beats: need narration beats');
  const ids = new Map();
  (spec?.objects ?? []).forEach((o, i) => {
    const w = `objects[${i}](${o?.id})`;
    if (typeof o?.id !== 'string' || !o.id) E(`${w}: id required`);
    else if (ids.has(o.id)) E(`${w}: duplicate id`);
    else ids.set(o.id, o);
    if (!SHOT_TYPES.includes(o?.type)) E(`${w}: type must be one of ${SHOT_TYPES.join(', ')}`);
    if (o?.type === 'table') {
      const cols = Array.isArray(o.columns) ? o.columns.length : 0;
      if (!cols || cols > 6) E(`${w}: columns: 1-6 names`);
      if (!Array.isArray(o.rows) || o.rows.length < 1 || o.rows.length > 12 || o.rows.some((r) => !Array.isArray(r) || r.length !== cols)) E(`${w}: rows: 1-12 rows of ${cols} cells`);
    }
    if (o?.type === 'query' && (typeof o.text !== 'string' || !o.text.trim() || o.text.length > 70)) E(`${w}: text 1-70 chars`);
    if (o?.type === 'note' && (typeof o.text !== 'string' || !o.text.trim() || o.text.length > 60)) E(`${w}: text 1-60 chars`);
    if (o?.type === 'phone' && (!Array.isArray(o.rows) || o.rows.length > 6)) E(`${w}: rows: up to 6 list items`);
  });
  const seen = new Set();
  (spec?.keys ?? []).forEach((k, i) => {
    const w = `keys[${i}]`;
    if (!ids.has(k?.id)) E(`${w}: id "${k?.id}" is not an object`);
    if (!Number.isInteger(k?.beat) || k.beat < 0 || k.beat >= n) E(`${w}: beat ${k?.beat} out of range (0-${n - 1})`);
    if (k?.at !== undefined && !SHOT_SLOTS.includes(k.at)) E(`${w}: at must be one of ${SHOT_SLOTS.join(', ')}`);
    if (k?.state !== undefined && !STATES.includes(k.state)) E(`${w}: state must be ok, bad, busy, loading or null`);
    const o = ids.get(k?.id);
    if (o && !seen.has(k.id) && k.at === undefined) E(`${w}: the first key of "${k.id}" must place it ("at")`);
    if (o) seen.add(k.id);
    if (o && o.type !== 'table' && ['scan', 'focus', 'lift', 'split', 'stream'].some((f) => k[f] !== undefined)) E(`${w}: scan/focus/lift/split/stream only apply to a table`);
    if (o?.type === 'table') for (const f of ['focus', 'lift']) if (k[f] !== undefined && k[f] !== null && (!Number.isInteger(k[f]) || k[f] < 0 || k[f] >= o.rows.length)) E(`${w}: ${f} must be a row index (0-${o.rows.length - 1}) or null`);
  });
  if (errors.length) return { errors, warnings };

  // narration: sentence length, no code read aloud, long enough for a long video
  let words = 0;
  spec.beats.forEach((b, i) => {
    const w = String(b?.text || '').split(/\s+/).filter(Boolean).length;
    words += w;
    if (w < 4 || w > 30) E(`beats[${i}]: ${w} words — keep each sentence 4-30 words`);
    if (CODE_ALOUD.test(String(b?.text || ''))) E(`beats[${i}]: no code, symbols or snake_case read aloud — the query sits on screen, the narration says what it asks in plain words`);
  });
  const estSec = (words / 150) * 60 + n * 0.35 + 1.5;
  if (spec.longform === true && estSec < 320) E(`longform: ~${Math.round(estSec)} s (${n} beats, ${words} words) — needs ≥ 320 s; add beats`);
  (spec.chapters ?? []).forEach((c, i) => {
    if (!Number.isInteger(c?.beat) || c.beat < 0 || c.beat >= n) E(`chapters[${i}]: beat out of range`);
    if (typeof c?.label !== 'string' || !c.label.trim() || c.label.length > 26) E(`chapters[${i}]: label 1-26 chars`);
    if (c?.context !== undefined && (typeof c.context !== 'string' || c.context.length > 26)) E(`chapters[${i}].context: ≤ 26 chars`);
  });

  // screen per beat: who is on screen where (from the keys, in beat order)
  const keysBy = [...spec.keys].sort((a, b) => a.beat - b.beat || (a.atWord ?? 0) - (b.atWord ?? 0));
  const place = new Map();
  const used = new Set();
  let lastMove = 0;
  const clashes = new Set();
  for (let b = 0; b < n; b++) {
    const ks = keysBy.filter((k) => k.beat === b);
    for (const k of ks) if (k.at !== undefined) place.set(k.id, k.at);
    if (ks.length) lastMove = b;
    else if (b - lastMove >= MAX_STILL) { E(`pacing: nothing moves on screen at beats ${lastMove + 1}-${b} — give every 2-4 sentences a key (a move, a scan, a value, a state)`); lastMove = b; }
    const on = [...place].filter(([, at]) => at !== 'off');
    on.forEach(([id]) => used.add(id));
    const big = on.filter(([, at]) => at !== 'corner');
    if (big.length > MAX_ON_SCREEN) E(`clarity: ${big.length} objects on screen at beat ${b} (${big.map(([id]) => id).join(', ')}) — at most ${MAX_ON_SCREEN}; send finished ones "off"`);
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const [ia, sa] = on[i], [ib, sb] = on[j];
      const key = [ia, sa, ib, sb].join('|');
      if (overlap(SLOT_BOXES[sa], SLOT_BOXES[sb]) && !clashes.has(key)) {
        clashes.add(key);
        E(`layout: "${ia}" (${sa}) and "${ib}" (${sb}) overlap from beat ${b} — use slots that do not overlap (full/top/bottom/left/right cover big areas; pair top with bottom, left with right, or the four quarters)`);
      }
    }
  }
  for (const o of spec.objects) {
    if (!used.has(o.id)) warnings.push(`objects: "${o.id}" is never placed on screen`);
  }
  for (const k of spec.keys) {
    const o = spec.objects.find((x) => x.id === k.id);
    if (o?.type === 'phone' && ['top', 'bottom', 'corner', 'top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(k.at)) warnings.push(`keys: the phone "${k.id}" in "${k.at}" renders tiny — give it a tall slot (left, right, center, full)`);
  }
  return { errors, warnings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const { errors, warnings } = checkShots(spec);
  for (const m of errors) console.log('[check] ERROR: ' + m);
  for (const m of warnings) console.log('[check] WARN: ' + m);
  console.log(`[check] ${spec.id}: ${errors.length ? errors.length + ' error(s) — fix the spec' : 'OK'} · ${spec.objects?.length ?? 0} objects, ${spec.keys?.length ?? 0} keys`);
  process.exit(errors.length ? 1 : 0);
}
