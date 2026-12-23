// Targeted spec repair for write-spec.mjs: when check-spec fails on single items
// (edges[4], statuses[1], counters[1] ...), ask the model to fix ONLY those items, given
// a compact map of the scene (panel boxes + when each is on screen, words per beat).
// Why: resending the whole spec for repair (old way) was ~10.7k tokens for a longform
// episode — over Groq's free-tier 8000 tokens/request — and it was cut at 24000 chars, so
// the model saw a JSON with its end missing. A targeted request is ~1-3k tokens.
// Pure functions only (no network, no files) so they are unit-tested in test/.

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

export function buildRepairPrompt(spec, targeted) {
  const nBeats = (spec.beats || []).length;
  const items = {};
  const errs = [];
  for (const [key, msgs] of targeted) {
    items[key] = itemAt(spec, key).item ?? null;
    for (const m of msgs) errs.push('- ' + m);
  }
  const panels = (spec.panels || []).map((p) => {
    const [from, to] = lifetime(spec, p);
    return `${p.id}: x=${p.x} y=${p.y} w=${p.w} h=${p.h} on screen beats ${from}-${to - 1}${p.keep ? ' (keep)' : ''}${p.until !== undefined ? ' (until ' + p.until + ')' : ''}`;
  });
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
      + '- A status\'s beat must be while its panel is on screen.\n'
      + '- Keep ids, colors and wording unless an error is about them.',
    'REPLY FORMAT: {"<item key>": <fixed item JSON>, ...} with exactly these keys: ' + [...targeted.keys()].join(', ')
      + (droppable.length ? `. Only if an item truly cannot be fixed, you may give null for these (drops it): ${droppable.join(', ')}.` : '.'),
  ].join('\n\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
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
