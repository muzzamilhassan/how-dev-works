// Targeted spec repair for write-spec.mjs: when check-spec fails on single items
// (edges[4], statuses[1], counters[1] ...), ask the model to fix ONLY those items, given
// a compact map of the scene (panel boxes + when each is on screen, words per beat).
// Why: resending the whole spec for repair (old way) was ~10.7k tokens for a longform
// episode — over Groq's free-tier 8000 tokens/request — and it was cut at 24000 chars, so
// the model saw a JSON with its end missing. A targeted request is ~1-3k tokens.
// Pure functions only (no network, no files) so they are unit-tested in test/.
import { VOICE_SHORT } from './voice-rules.mjs';

// top-level arrays whose items can be replaced one by one
export const ITEM_COLLECTIONS = ['panels', 'edges', 'counters', 'statuses', 'compares', 'headlines', 'takeaways', 'chapters', 'beats', 'badges'];
// items that may be dropped (null) when they cannot be fixed: decoration, nothing depends on them
export const DROPPABLE = new Set(['edges', 'counters', 'statuses', 'badges']);

// "[check] ERROR: edges[4](e-pool): start point ..." → { targeted: Map("edges[4]" → [msgs]), global: [msgs] }
export function parseCheckErrors(text) {
  const targeted = new Map();
  const global = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\[check\] ERROR: (.*)$/);
    if (!m) continue;
    const msg = m[1];
    const k = msg.match(/^([a-zA-Z]+)\[(\d+)\]/);
    if (k && ITEM_COLLECTIONS.includes(k[1])) {
      const key = `${k[1]}[${k[2]}]`;
      if (!targeted.has(key)) targeted.set(key, []);
      targeted.get(key).push(msg);
    } else global.push(msg);
  }
  return { targeted, global };
}

// "[check] WARN: beats[3].text: voice: ..." → Map("beats[3]" → [msgs]) — check-spec's voice
// lint (always warnings). Only repairable collections; "outro: voice: ..." stays a warning.
export function parseVoiceWarnings(text) {
  const out = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\[check\] WARN: (([a-zA-Z]+)\[(\d+)\][^:]*: voice: .*)$/);
    if (!m || !ITEM_COLLECTIONS.includes(m[2])) continue;
    const key = `${m[2]}[${m[3]}]`;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(m[1]);
  }
  return out;
}

// Same rule as lifetime() in check-spec.mjs and endBeat() in src/DiagramExplainer.tsx — keep
// the three in step: explicit until, else in scene mode the next chapter start (unless keep),
// else the end of the video. On screen for beats [from, to).
export function lifetime(spec, el) {
  const nBeats = (spec.beats || []).length;
  let end = nBeats;
  if (typeof el.until === 'number') end = el.until;
  else if (spec.scenes && !el.keep)
    end = (Array.isArray(spec.chapters) ? spec.chapters : []).map((c) => c?.beat).find((cb) => cb > el.beat) ?? nBeats;
  return [el.beat, end];
}

function itemAt(spec, key) {
  const [, coll, i] = key.match(/^([a-zA-Z]+)\[(\d+)\]$/);
  return { coll, i: Number(i), item: (spec[coll] || [])[Number(i)] };
}

// an item as its author wrote it: the fields auto-layout filled in (listed in its "auto" array,
// see layout.mjs) are left out, so the model never sees — or copies back — numbers the layout owns
export function stripAuto(item) {
  if (!item || typeof item !== 'object' || !Array.isArray(item.auto)) return item;
  const out = { ...item };
  for (const f of item.auto) delete out[f];
  delete out.auto;
  return out;
}
const isAutoPlaced = (item) => Array.isArray(item?.auto) && (item.auto.includes('x') || item.auto.includes('path'));

// Errors on auto-laid items that need no model: the layout owns their numbers, so asking the
// model for coordinates is pointless (the next layout run overwrites them). Fixed in place:
//   - a box (panel / compare / counter) placed by the layout with a position or size error:
//     its author-given w/h go too, so the layout sizes it to its text
//   - a from/to edge whose panels are not both on screen for its whole time: its beat moves to
//     when both are there and its until to when the first leaves (atWord dropped on a move)
//   - a from/to edge with no path (layout was skipped): the layout draws it
//   - an auto-placed label chip that still covers a box: the label is dropped, the arrow stays
// Returns { spec: patched copy, fixed: [keys], targeted: Map of what is left for the model }.
// Never removes items, so the indices in the remaining keys stay valid.
const POSITION_ERR = /(headline band|caption band|overflows|outside 0–|implausible|needs [wh] ≥|widen w|x\+w|y\+h)/;
const EDGE_TIME_ERR = /(touches no panel that is on screen|must both be on screen|is not on its (from|to) panel)/;
export function autoRepair(spec, targeted) {
  const out = JSON.parse(JSON.stringify(spec));
  const fixed = [];
  const rest = new Map();
  const panelById = new Map((out.panels || []).filter((p) => p && typeof p === 'object').map((p) => [p.id, p]));
  const nBeats = (out.beats || []).length;
  for (const [key, msgs] of targeted) {
    const { coll, item } = itemAt(out, key);
    let ok = false;
    if (item && typeof item === 'object') {
      if (['panels', 'compares', 'counters'].includes(coll) && isAutoPlaced(item) && msgs.every((m) => POSITION_ERR.test(m))) {
        for (const f of ['x', 'y', 'w', 'h']) delete item[f];
        delete item.auto;
        ok = true;
      } else if (coll === 'edges' && typeof item.from === 'string' && typeof item.to === 'string' && panelById.has(item.from) && panelById.has(item.to)) {
        const a = panelById.get(item.from), b = panelById.get(item.to);
        if (msgs.every((m) => /no path/.test(m))) ok = true;
        else if (msgs.every((m) => EDGE_TIME_ERR.test(m) || /no path/.test(m)) && Number.isInteger(a.beat) && Number.isInteger(b.beat) && Number.isInteger(item.beat)) {
          const lo = Math.max(a.beat, b.beat);
          const hi = Math.min(lifetime(out, a)[1], lifetime(out, b)[1]);
          if (lo < hi) {
            if (item.beat < lo) { item.beat = lo; delete item.atWord; }
            if (item.beat >= hi) { item.beat = lo; delete item.atWord; }
            if (lifetime(out, item)[1] > hi && hi <= nBeats) item.until = hi;
            if (item.flow && typeof item.flow === 'object') {
              const [f0, f1] = lifetime(out, item);
              if (item.flow.beat !== undefined && (item.flow.beat < f0 || item.flow.beat >= f1)) delete item.flow.beat;
              const fb = item.flow.beat ?? item.beat;
              if (item.flow.until !== undefined && (item.flow.until <= fb || item.flow.until > f1)) delete item.flow.until;
            }
            if (isAutoPlaced(item)) { for (const f of item.auto) delete item[f]; delete item.auto; }
            ok = true;
          }
        } else if (isAutoPlaced(item) && msgs.every((m) => /: label ".*" \(chip .* covers/.test(m))) {
          delete item.label;
          delete item.lx;
          delete item.ly;
          item.auto = item.auto.filter((f) => f !== 'lx' && f !== 'ly');
          ok = true;
        }
      }
    }
    if (ok) fixed.push(key);
    else rest.set(key, msgs);
  }
  return { spec: out, fixed, targeted: rest };
}

export function buildRepairPrompt(spec, targeted) {
  const nBeats = (spec.beats || []).length;
  const items = {};
  const errs = [];
  for (const [key, msgs] of targeted) {
    items[key] = stripAuto(itemAt(spec, key).item ?? null);
    for (const m of msgs) errs.push('- ' + m);
  }
  const panels = (spec.panels || []).map((p) => {
    const [from, to] = lifetime(spec, p);
    return `${p.id}: x=${p.x} y=${p.y} w=${p.w} h=${p.h} on screen beats ${from}-${to - 1}${p.keep ? ' (keep)' : ''}${p.until !== undefined ? ' (until ' + p.until + ')' : ''}${isAutoPlaced(p) ? ' (auto-laid)' : ''}`;
  });
  const autoItems = [...targeted.keys()].some((k) => { const it = itemAt(spec, k).item; return isAutoPlaced(it) || typeof it?.from === 'string'; });
  const words = (spec.beats || []).map((b) => String(b?.text || '').split(/\s+/).filter(Boolean).length);
  const droppable = [...targeted.keys()].filter((k) => DROPPABLE.has(itemAt(spec, k).coll));
  const system = 'You repair single items of a diagram-video spec (JSON). Reply with ONE JSON object only, no prose.';
  const user = [
    'These items failed validation. Fix each one so its errors go away, changing as little as possible.',
    'ERRORS:\n' + errs.join('\n'),
    'ITEMS (current JSON):\n' + JSON.stringify(items),
    `SCENE: canvas 1920x1080 · ${nBeats} beats (0-${nBeats - 1}) · scenes=${!!spec.scenes} · chapter starts at beats ${(spec.chapters || []).map((c) => c.beat).join(', ') || 'none'}`,
    'PANELS (box, and the beats it is on screen):\n' + panels.join('\n'),
    'WORDS PER BEAT (index = beat; atWord must be 0..count-1):\n' + JSON.stringify(words),
    'RULES:\n'
      + '- An element shows for beats [beat, end): end = its "until" if set; else, when scenes=true and it has no "keep", the next chapter start; else the last beat.\n'
      + '- Edge "path" is an SVG path "M x y ...": its first point and its last point must each be within 24px of a panel box that is on screen for the edge\'s WHOLE time. Move the points onto the right panels\' edges, and/or set the edge\'s beat/until so it lives inside both panels\' time.\n'
      + '- A status\'s beat must be while its panel is on screen. Its pill sits over the panel\'s top-right corner.\n'
      + '- Boxes (panels, compares, counters) start at y >= 140 (headline above), end by y+h <= 940 (captions below) and x+w <= 1920. When an error names a size or position, use it.\n'
      + '- A label chip is centred on lx,ly: move it into free space beside its arrow, off every other box.\n'
      + '- beats[i] text is spoken by a voice that reads every symbol. Never read code, a path, a URL or a snake_case name, not even word by word: say what it does in plain words ("You ask the database how many orders are still pending."), and never name a symbol ("semicolon", "asterisk", "underscore"). Reply {"i":<i>,"text":"..."}, keeping the words before any atWord-named word in place.\n'
      + '- ' + VOICE_SHORT + '\n'
      + (autoItems ? '- Items without x/y, and edges with "from"/"to", are placed by auto-layout: never add x, y, w, h, path, lx or ly to them — fix their text, timing (beat/until) or from/to; the layout redraws them.\n' : '')
      + '- Keep ids, colors and wording unless an error is about them.',
    'REPLY FORMAT: {"<item key>": <fixed item JSON>, ...} with exactly these keys: ' + [...targeted.keys()].join(', ')
      + (droppable.length ? `. Only if an item truly cannot be fixed, you may give null for these (drops it): ${droppable.join(', ')}.` : '.'),
  ].join('\n\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

// ---------- too short: extend existing beats instead of rewriting the episode
// The 2026-12-23 third test run produced a spec whose ONLY error was "estimated ~316s ...
// needs ≥ 330s", and the whole episode was thrown away. Appending a sentence to some beats
// fixes that: words go on the END of a beat, so beat indices and every atWord stay valid.
export const MAX_EXTEND_SEC = 90;   // further short than this → rewrite instead
const BEAT_MAX_CHARS = 400;         // check-spec: beats[i].text 5–400 chars

// split whole-spec errors into the length shortfall (if any) and the rest
export function splitGlobal(global) {
  let shortfall = null;
  const other = [];
  for (const m of global) {
    const s = m.match(/^longform: estimated ~(\d+)s .*needs ≥ (\d+)s/);
    if (s) shortfall = { est: Number(s[1]), min: Number(s[2]) };
    else other.push(m);
  }
  return { shortfall, other };
}

// words to add, from check-spec's estimate (same wpm: 170 × (1 + rate%)), + 5s margin
export function wordsNeeded(spec, shortfall) {
  const ratePct = Number((/^([+-]?\d+)%$/.exec(String(spec.rate || '+6%')) || [0, 6])[1]);
  const wpm = 170 * (1 + ratePct / 100);
  return Math.ceil((shortfall.min - shortfall.est + 5) * wpm / 60);
}

export function buildExtendPrompt(spec, words) {
  const beats = (spec.beats || []).map((b, i) => `${i}: ${String(b?.text || '')}`);
  const n = Math.max(2, Math.ceil(words / 12));
  const system = 'You lengthen the narration of a calm, visual explainer video. Reply with ONE JSON object only, no prose.';
  const user = [
    `The narration is about ${words} words too short. Add at least ${words} words in total by appending ONE short sentence (8-16 words) to each of about ${n} beats.`,
    'Each added sentence continues that beat\'s own thought: a concrete detail, number or consequence of what was just said. Same calm voice; no new topics, no "subscribe", no questions to the viewer.',
    VOICE_SHORT,
    'Spread the additions across the episode (the mechanism and the proof chapters are best); skip the first beat and the last beat.',
    `A beat's text including the addition must stay under ${BEAT_MAX_CHARS} characters.`,
    'NARRATION (index: text):\n' + beats.join('\n'),
    'REPLY FORMAT: {"<beat index>": "<sentence to append>", ...}',
  ].join('\n\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

// Appends each addition to its beat. Returns { spec, added: words added, used: [indices] }.
export function applyExtend(spec, reply) {
  const out = JSON.parse(JSON.stringify(spec));
  let added = 0;
  const used = [];
  for (const [k, v] of Object.entries(reply || {})) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 0 || i >= (out.beats || []).length || typeof v !== 'string') continue;
    const add = v.replace(/\s+/g, ' ').trim();
    if (!add) continue;
    const text = String(out.beats[i].text || '').trim();
    const next = text + (/[.!?…]$/.test(text) ? ' ' : '. ') + add;
    if (next.length > BEAT_MAX_CHARS) continue;
    out.beats[i].text = next;
    added += add.split(/\s+/).filter(Boolean).length;
    used.push(i);
  }
  return { spec: out, added, used };
}

// Returns { spec: patched copy, applied: [...keys], dropped: [...keys], ignored: [...keys] }.
// Keys not asked for are ignored; null is honoured only for DROPPABLE collections.
export function applyRepair(spec, targetedKeys, reply) {
  const out = JSON.parse(JSON.stringify(spec));
  const applied = [], dropped = [], ignored = [];
  const drops = [];
  for (const key of targetedKeys) {
    if (!reply || !Object.prototype.hasOwnProperty.call(reply, key)) { ignored.push(key); continue; }
    const { coll, i } = itemAt(out, key);
    const v = reply[key];
    if (v === null) {
      if (DROPPABLE.has(coll) && Array.isArray(out[coll]) && i < out[coll].length) { drops.push([coll, i]); dropped.push(key); }
      else ignored.push(key);
    } else if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(out[coll]) && i < out[coll].length) {
      out[coll][i] = v;
      applied.push(key);
    } else ignored.push(key);
  }
  // drop from the highest index down so earlier indices stay valid
  drops.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : b[1] - a[1])).forEach(([coll, i]) => out[coll].splice(i, 1));
  return { spec: out, applied, dropped, ignored };
}
