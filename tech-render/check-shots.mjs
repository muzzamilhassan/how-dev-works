// check-shots — shape rules for a shots episode (kind "shots", src/ShotsExplainer.tsx): objects
// listed once, keyframes that move them between named slots. Same contract as check-spec.mjs:
// "[check] ERROR: …" lines, exit 1 on any error.
//   node check-shots.mjs <spec.json>
import fs from 'fs';
import { fileURLToPath } from 'url';

export const SHOT_SLOTS = ['full', 'top', 'bottom', 'left', 'right', 'center', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'corner', 'off'];
export const SHOT_TYPES = ['table', 'query', 'metric', 'counter', 'server', 'phone', 'avatar', 'note'];
const STATES = ['ok', 'bad', 'busy', 'loading', null];

export function checkShots(spec) {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m);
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
  return { errors, warnings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const { errors } = checkShots(spec);
  for (const m of errors) console.log('[check] ERROR: ' + m);
  console.log(`[check] ${spec.id}: ${errors.length ? errors.length + ' error(s) — fix the spec' : 'OK'} · ${spec.objects?.length ?? 0} objects, ${spec.keys?.length ?? 0} keys`);
  process.exit(errors.length ? 1 : 0);
}
