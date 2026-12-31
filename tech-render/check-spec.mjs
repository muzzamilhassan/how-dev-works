// tech-render shape-check — a bad spec never reaches the renderer.
// usage: node check-spec.mjs specs/<id>.json [--layout-stats]   (exit 1 on errors, warnings allowed)
//   --layout-stats prints the per-scene coverage / balance numbers the layout rules measure
import fs from 'fs';
import { BANNED_EXAMPLE_TERMS } from './universe.mjs';
import { checkCodePanel } from './checks/code.mjs'; // kind "code" (code walkthrough)
import { DATA_KINDS, checkDataPanels } from './checks/data.mjs';

// ===== TYPE METRICS: the renderer's own measurement module ===================================
// Card, status-pill and edge-chip sizes come from src/textFit.ts — the same functions
// DiagramExplainer.tsx renders with — so the checker and the renderer cannot drift apart.
// (Node 22.18+ strips the TypeScript types on import; textFit.ts has no imports of its own.)
import { CARD, CHIP, STATUS, sansBoldWidth, monoWidth, statusSize, chipWidth } from './src/textFit.ts';
const TYPE = {
  // headline (top 62, 46px Inter, ~56px line → bottom ~118) + the status pill that rises
  // STATUS.rise px above its panel: content boxes start at y ≥ headlineBand
  headlineBand: 140,
};
const CARD_ROOM = (w) => w - 2 * CARD.padX - 2 * CARD.border;
const cardTitleNeed = (p) => ((p.badge ? monoWidth(String(p.badge), CARD.badgeFont) + 2 * CARD.badgePadX + 2 * CARD.badgeBorder + CARD.badgeGap : 0)
  + sansBoldWidth(String(p.title), CARD.titleFont, CARD.titleTrack)) * CARD.safety;
const cardSubNeed = (p) => ((p.icon || p.db ? CARD.icon + CARD.iconGap : 0) + monoWidth(String(p.sub), CARD.subFont)) * CARD.safety;


const file = process.argv[2];
const layoutStats = process.argv.includes('--layout-stats');
if (!file || !fs.existsSync(file)) {
  console.error('[check] no spec file given');
  process.exit(1);
}
const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
const errors = [];
const warns = [];
const W = 1920;
const H = 1080;
const CAPTION_TOP = H - 140;       // karaoke captions sit below this line — nothing may cover them
const COLORS = ['cyan', 'amber', 'green', 'violet', 'red', 'orange', 'pink'];
const TONES = ['ok', 'err', 'warn', 'info'];
// panel icons — same set as IconName in src/elements/icons.ts (test/lottie-icons.test.mjs checks)
const ICONS = ['server', 'database', 'user', 'phone', 'cache', 'queue', 'lock', 'cloud', 'globe', 'cpu', 'file', 'key', 'bell', 'card'];
const MAX_BEATS = 130;              // longform episodes run ~85-110 beats (7-9 min)
const WPM_AT_0 = 170;               // see the length estimate below
const LONGFORM_MIN_EST_SEC = 330;   // publish law is 300s; 30s margin for estimate error
const nBeats = (spec.beats || []).length;

// narration
if (!Array.isArray(spec.beats) || nBeats < 2 || nBeats > MAX_BEATS) errors.push(`beats: need 2–${MAX_BEATS} narration beats`);
(spec.beats || []).forEach((b, i) => {
  if (!b.text || b.text.length < 5 || b.text.length > 400) errors.push(`beats[${i}].text: 5–400 chars`);
});

// length estimate BEFORE rendering — a too-short longform spec used to cost a full render
// (up to 90 min on a runner) before anyone found out. Calibrated on a real edge-tts run
// (en-US-GuyNeural at +6%: 175 wpm measured to the last word; the conversational voices pace about the same at +0%); WPM_AT_0 = 170 assumes
// slightly FASTER speech, so the estimate errs on the short side. Same timeline as
// make.mjs: lead + speech + one gap per beat, plus the composition's tail.
const ratePct = Number((/^([+-]?\d+)%$/.exec(String(spec.rate || '+6%')) || [0, 6])[1]);
const wpm = WPM_AT_0 * (1 + ratePct / 100);
const nWords = (spec.beats || []).reduce((n, b) => n + String(b.text || '').split(/\s+/).filter(Boolean).length, 0);
const estSec = ((spec.leadMs ?? 300) + (nWords / wpm) * 60000 + (spec.gapMs ?? 350) * nBeats + (spec.tailMs ?? 900)) / 1000;
if (spec.longform === true && estSec < LONGFORM_MIN_EST_SEC)
  errors.push(`longform: estimated ~${Math.round(estSec)}s (${nBeats} beats, ${nWords} words) — needs ≥ ${LONGFORM_MIN_EST_SEC}s (300s publish minimum + margin). Add beats: ~${Math.ceil((LONGFORM_MIN_EST_SEC - estSec) / 5)} more of 12-16 words.`);

// accents + colors
(spec.accentPerBeat || []).forEach((c, i) => {
  if (!COLORS.includes(c)) errors.push(`accentPerBeat[${i}]: "${c}" not in ${COLORS.join('/')}`);
});
const useColor = (where, c) => { if (c && !COLORS.includes(c)) errors.push(`${where}: color "${c}" not in ${COLORS.join('/')}`); };

// beat references valid
const checkBeat = (where, b) => {
  if (!Number.isInteger(b) || b < 0 || b >= nBeats) errors.push(`${where}: beat ${b} out of range (0–${nBeats - 1})`);
};
// lifetimes: an element is on screen for beats [beat, end) — SAME rule as endBeat() in
// src/DiagramExplainer.tsx: explicit `until`, else in scene mode the next chapter start
// (unless `keep`), else the end of the video. Keep the two in step.
const lifetime = (el) => {
  let end = nBeats;
  if (typeof el.until === 'number') end = el.until;
  else if (spec.scenes && !el.keep)
    end = (Array.isArray(spec.chapters) ? spec.chapters : []).map((c) => c?.beat).find((cb) => cb > el.beat) ?? nBeats;
  return [el.beat, end];
};
const checkLife = (where, el) => {
  if (el.until !== undefined && (!Number.isInteger(el.until) || el.until <= el.beat || el.until > nBeats))
    errors.push(`${where}: until=${el.until} must be an integer after its beat (${el.beat}) and ≤ ${nBeats}`);
  if (el.keep !== undefined && typeof el.keep !== 'boolean') errors.push(`${where}: keep must be true/false`);
};
// atWord: pop on the narrator's naming word — 0-based index into that beat's words. The
// render uses TTS word timings (clamped to the last word); whitespace-split text is the
// pre-TTS approximation.
const beatWordCount = (b) => String(spec.beats?.[b]?.text || '').split(/\s+/).filter(Boolean).length;
const checkAtWord = (where, el) => {
  if (el.atWord === undefined || !Number.isInteger(el.beat) || el.beat < 0 || el.beat >= nBeats) return;
  const n = beatWordCount(el.beat);
  if (!Number.isInteger(el.atWord) || el.atWord < 0 || el.atWord >= n)
    errors.push(`${where}: atWord=${JSON.stringify(el.atWord)} must be an integer 0–${n - 1} (beat ${el.beat} text has ${n} words)`);
};
if (spec.scenes !== undefined && typeof spec.scenes !== 'boolean') errors.push('scenes: must be true/false');
if (spec.scenes && !(Array.isArray(spec.chapters) && spec.chapters.length >= 2))
  errors.push('scenes: true needs chapters[] — chapters are the scene boundaries');

(spec.headlines || []).forEach((h, i) => checkBeat(`headlines[${i}]`, h.beat));
(spec.badges || []).forEach((b, i) => checkBeat(`badges[${i}]`, b.beat));
if (spec.hook) checkBeat('hook', spec.hook.beat);
if (spec.takeawaysBeat) checkBeat('takeawaysBeat', spec.takeawaysBeat);

// window panels (kind terminal/browser/phone): fake UI windows whose `lines` type in.
// windowNeeds() mirrors the GEOMETRY CONTRACT in src/DiagramExplainer.tsx (TERM/BROW/PHONE,
// WIN_BORDER, MONO_ADV) — keep in step. Lines that would not fit are an error with the size
// needed, never a silent clip. Sans width (titles in browser/phone) is a safe overestimate.
const KINDS = ['card', 'terminal', 'browser', 'phone', 'code', ...DATA_KINDS];
const MAX_LINES = 12;
const MAX_LINE_CHARS = 60;
const MONO_ADV = 0.6;
const SANS_ADV = 0.72;
const windowNeeds = (p) => {
  const lines = p.lines || [];
  const n = lines.length;
  const longest = lines.reduce((m, l) => Math.max(m, String(l).length), 0);
  const title = String(p.title || '').length;
  const B = 3; // 1.5px border, both sides
  if (p.kind === 'terminal') return {
    h: B + 34 + 2 * 12 + 25 * n,
    w: Math.max(B + 2 * 16 + (longest + 1) * 16 * MONO_ADV, B + 2 * 14 + 52 + 14 + title * 13 * MONO_ADV),
  };
  if (p.kind === 'browser') {
    const url = String(p.url ?? p.sub ?? '').length;
    return {
      h: B + 44 + 10 + 34 + 12 + 25 * n,
      w: Math.max(B + 2 * 18 + longest * 16 * MONO_ADV, B + 2 * 18 + title * 19 * SANS_ADV,
        B + 2 * 14 + 52 + 16 + 2 * 12 + 7 + 8 + url * 13 * MONO_ADV),
    };
  }
  return { // phone: bezel 8, status 28, header 44, list padding 4+4, home 16, rows 36
    h: B + 2 * 8 + 28 + 44 + 2 * 4 + 16 + 36 * n,
    w: Math.max(B + 2 * 8 + 2 * 16 + 7 + 10 + longest * 15 * MONO_ADV, B + 2 * 8 + 2 * 16 + 4 + 10 + title * 18 * SANS_ADV),
  };
};
const checkWindow = (w, p) => {
  if (p.kind === 'code') { const r = checkCodePanel(w, p, { lifetime, beatWordCount }); errors.push(...r.errors); warns.push(...r.warns); return; }
  if (p.kind !== undefined && !KINDS.includes(p.kind)) {
    errors.push(`${w}: kind "${p.kind}" not in ${KINDS.join('/')}`);
    return;
  }
  if (DATA_KINDS.includes(p.kind)) return; // table/array/tree/bars: checks/data.mjs
  const isWin = p.kind !== undefined && p.kind !== 'card';
  if (!isWin) {
    for (const k of ['lines', 'url', 'typeBeats'])
      if (p[k] !== undefined) errors.push(`${w}: ${k} only works on kind terminal/browser/phone (this is a card)`);
    return;
  }
  if (!Array.isArray(p.lines) || p.lines.length < 1 || p.lines.length > MAX_LINES) {
    errors.push(`${w}: kind ${p.kind} needs lines[] with 1–${MAX_LINES} entries`);
    return;
  }
  p.lines.forEach((l, j) => {
    if (typeof l !== 'string') errors.push(`${w}.lines[${j}]: must be a string`);
    else if (l.length > MAX_LINE_CHARS) errors.push(`${w}.lines[${j}]: ${l.length} chars — max ${MAX_LINE_CHARS}`);
  });
  if (p.url !== undefined) {
    if (p.kind !== 'browser') errors.push(`${w}: url only works on kind browser`);
    else if (typeof p.url !== 'string' || !p.url.trim() || p.url.length > MAX_LINE_CHARS) errors.push(`${w}: url 1–${MAX_LINE_CHARS} chars`);
  }
  if (p.typeBeats !== undefined) {
    if (!Number.isInteger(p.typeBeats) || p.typeBeats < 1) errors.push(`${w}: typeBeats=${p.typeBeats} must be an integer ≥ 1`);
    else if (Number.isInteger(p.beat)) {
      const [, end] = lifetime(p);
      if (p.beat + p.typeBeats > end) errors.push(`${w}: typeBeats=${p.typeBeats} types past the panel's exit (on screen beats ${p.beat}–${end - 1}) — max ${end - p.beat}`);
    }
  }
  if (typeof p.w === 'number' && typeof p.h === 'number') {
    const need = windowNeeds(p);
    const nh = Math.ceil(need.h), nw = Math.ceil(need.w);
    if (p.h < nh) errors.push(`${w}: ${p.kind} with ${p.lines.length} line(s) needs h ≥ ${nh} (has ${p.h}) — raise h or cut lines`);
    if (p.w < nw) errors.push(`${w}: ${p.kind} needs w ≥ ${nw} for its longest line/title/url (has ${p.w}) — widen it or shorten the text`);
  }
};

// panels: bounds, unique ids, overlap warnings
const ids = new Set();
const rects = [];
(spec.panels || []).forEach((p, i) => {
  const w = `panels[${i}](${p.id})`;
  if (ids.has(p.id)) errors.push(`${w}: duplicate id`);
  ids.add(p.id);
  if (!p.title || p.title.length > 40) errors.push(`${w}: title 1–40 chars`);
  checkBeat(w, p.beat);
  for (const [k, max] of [['x', W], ['y', H]]) {
    const v = p[k];
    if (typeof v !== 'number' || v < 0 || v > max) errors.push(`${w}: ${k}=${v} outside 0–${max}`);
  }
  for (const [k, max] of [['w', W], ['h', H]]) {
    const v = p[k];
    if (typeof v !== 'number' || v < 60 || v > max) errors.push(`${w}: ${k}=${v} implausible (60–${max})`);
  }
  if (p.x + p.w > W) errors.push(`${w}: x+w=${p.x + p.w} overflows width`);
  if (p.y + p.h > CAPTION_TOP) errors.push(`${w}: y+h=${p.y + p.h} enters the caption band (captions would be hidden) — keep y+h ≤ ${CAPTION_TOP}: move it up or make it shorter`);
  checkLife(w, p);
  checkAtWord(w, p);
  checkWindow(w, p);
  if (p.icon !== undefined) {
    if (!ICONS.includes(p.icon)) errors.push(`${w}: icon "${p.icon}" not in ${ICONS.join('/')}`);
    else if (p.kind !== undefined && p.kind !== 'card') errors.push(`${w}: icon only shows on cards (this is a ${p.kind} window)`);
    if (p.db) warns.push(`${w}: db and icon both set — icon wins (db is the legacy spelling of icon "database")`);
  }
  // card sub line (src/textFit.ts CARD): 22px MONO after an optional icon — past the card width
  // the renderer shrinks it (down to 0.55×), then wraps it
  if ((p.kind === undefined || p.kind === 'card') && p.sub && typeof p.w === 'number') {
    const need = cardSubNeed(p);
    const room = CARD_ROOM(p.w);
    if (need > room) warns.push(`${w}: sub "${p.sub}" needs ~${Math.ceil(need)}px${p.icon || p.db ? ' (with icon)' : ''} but the card has ~${Math.floor(room)}px — it renders smaller or wraps; widen w to ≥${Math.ceil(need + p.w - room)} or shorten sub`);
  }
  rects.push({ id: p.id, ...p });
  useColor(w, p.color);
});
checkDataPanels({ spec, errors, warns, lifetime, checkAtWord, W, CAPTION_TOP }); // data-structure panels
// overlap only matters while both are on screen — scenes may reuse the same space
for (let i = 0; i < rects.length; i++)
  for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    const ov = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const [a0, a1] = lifetime(a), [b0, b1] = lifetime(b);
    if (ov && a0 < b1 && b0 < a1) warns.push(`panels overlap while both on screen: ${a.id} ↔ ${b.id}`);
  }

// edges: path shape, bounds of labels
// from/to edges (auto-layout, layout.mjs): name the two panels; layout draws the path and puts
// the label. Both must be panels, on screen together for the edge's whole time (error in scene
// mode, like the endpoint rule below). Without a path the renderer has nothing to draw — the spec
// skipped layout (write-spec runs it; or node layout.mjs <spec> --write).
const panelIds = new Set((spec.panels || []).map((p) => p?.id));
const linked = (e) => typeof e?.from === 'string' && typeof e?.to === 'string' && panelIds.has(e.from) && panelIds.has(e.to);
(spec.edges || []).forEach((e, i) => {
  if (!e || (e.from === undefined && e.to === undefined)) return;
  const w = `edges[${i}](${e.id})`;
  for (const k of ['from', 'to'])
    if (typeof e[k] !== 'string' || !panelIds.has(e[k])) errors.push(`${w}: ${k} ${JSON.stringify(e[k])} is not a panel id`);
  if (!linked(e) || !Number.isInteger(e.beat)) return;
  const [e0, e1] = lifetime(e);
  const off = [e.from, e.to].filter((id, j, a) => a.indexOf(id) === j).map((id) => spec.panels.find((p) => p.id === id))
    .filter((p) => Number.isInteger(p.beat) && !(lifetime(p)[0] <= e0 && lifetime(p)[1] >= e1))
    .map((p) => `"${p.id}" is on screen beats ${lifetime(p)[0]}–${lifetime(p)[1] - 1}`);
  if (off.length) (spec.scenes ? errors : warns).push(`${w}: from/to panels must both be on screen for the whole edge (beats ${e0}–${e1 - 1}): ${off.join(', ')} — move the edge's beat/until inside that time`);
  if (typeof e.path !== 'string') errors.push(`${w}: no path — from/to edges get theirs from auto-layout (layout.mjs; write-spec runs it before this check)`);
});
(spec.edges || []).forEach((e, i) => {
  const w = `edges[${i}](${e.id})`;
  if (linked(e) && typeof e.path !== 'string') { checkBeat(w, e.beat); checkLife(w, e); checkAtWord(w, e); useColor(w, e.color); return; } // reported above
  if (typeof e.path !== 'string' || !e.path.trim().startsWith('M ')) errors.push(`${w}: path must start "M x y ..."`);
  if (e.id && ids.has(e.id) && spec.panels.some((p) => p.id === e.id)) warns.push(`${w}: edge id collides with panel id`);
  checkBeat(w, e.beat);
  checkLife(w, e);
  checkAtWord(w, e);
  useColor(w, e.color);
  if (e.label && (typeof e.lx !== 'number' || typeof e.ly !== 'number')) warns.push(`${w}: label without lx/ly → chip lands at 0,0`);
  if (typeof e.lx === 'number' && (e.lx < 0 || e.lx > W)) errors.push(`${w}: lx out of range`);
  if (typeof e.ly === 'number' && (e.ly < 0 || e.ly > H)) errors.push(`${w}: ly out of range`);
});

// edges must touch panels: both endpoints within ATTACH_PX of a panel that is on screen for
// the edge's whole lifetime. In scene mode a panel can leave while an edge drawn to it stays
// (or the spec writer places coordinates blind) → an arrow starting in mid-air. Error in scene
// mode (new specs — the repair loop fixes it), warning for legacy map specs.
const ATTACH_PX = 24;
const nearRect = (x, y, p) => {
  const dx = Math.max(p.x - x, 0, x - (p.x + p.w));
  const dy = Math.max(p.y - y, 0, y - (p.y + p.h));
  return Math.hypot(dx, dy) <= ATTACH_PX;
};
(spec.edges || []).forEach((e, i) => {
  const nums = String(e.path || '').match(/-?\d+(\.\d+)?/g)?.map(Number) || [];
  if (nums.length < 4 || !Number.isInteger(e.beat)) return; // shape errors reported above
  const [eFrom, eTo] = lifetime(e);
  const ends = [['start', nums[0], nums[1]], ['end', nums[nums.length - 2], nums[nums.length - 1]]];
  if (linked(e)) {
    // from/to edges: each end on its own panel (their time together is checked above)
    for (const [which, x, y] of ends) {
      const p = spec.panels.find((q) => q.id === (which === 'start' ? e.from : e.to));
      if ([p.x, p.y, p.w, p.h].every((v) => typeof v === 'number') && !nearRect(x, y, p))
        (spec.scenes ? errors : warns).push(`edges[${i}](${e.id}): ${which} point (${x},${y}) is not on its ${which === 'start' ? 'from' : 'to'} panel "${p.id}"`);
    }
    return;
  }
  for (const [which, x, y] of ends) {
    const ok = (spec.panels || []).some((p) => {
      const [pFrom, pTo] = lifetime(p);
      return pFrom <= eFrom && pTo >= eTo && nearRect(x, y, p);
    });
    if (!ok) (spec.scenes ? errors : warns).push(`edges[${i}](${e.id}): ${which} point (${x},${y}) touches no panel that is on screen for the whole edge (beats ${eFrom}–${eTo - 1})`);
  }
});

// edge flow (dots riding the path): runs beats [flow.beat, flow.until) and only while the
// edge itself is on screen. Defaults mirror the renderer: beat = edge beat, until = beat + 1.
const FLOW_KEYS = ['dots', 'beat', 'until', 'reverse'];
(spec.edges || []).forEach((e, i) => {
  if (e.flow === undefined) return;
  const w = `edges[${i}](${e.id}).flow`;
  const f = e.flow;
  if (!f || typeof f !== 'object' || Array.isArray(f)) {
    errors.push(`${w}: must be an object like {"dots":2,"beat":${e.beat},"until":${e.beat + 1}} (use {} for the defaults)`);
    return;
  }
  for (const k of Object.keys(f)) if (!FLOW_KEYS.includes(k)) errors.push(`${w}: unknown key "${k}" (allowed: ${FLOW_KEYS.join(', ')})`);
  if (f.dots !== undefined && (!Number.isInteger(f.dots) || f.dots < 1 || f.dots > 4)) errors.push(`${w}: dots=${JSON.stringify(f.dots)} must be an integer 1–4`);
  if (f.reverse !== undefined && typeof f.reverse !== 'boolean') errors.push(`${w}: reverse must be true/false`);
  if (!Number.isInteger(e.beat)) return; // edge beat error reported above
  const fb = f.beat ?? e.beat;
  const fu = f.until ?? fb + 1;
  const [eFrom, eTo] = lifetime(e);
  if (f.beat !== undefined) checkBeat(`${w}.beat`, f.beat);
  if (!Number.isInteger(fb) || !Number.isInteger(fu)) {
    if (f.until !== undefined && !Number.isInteger(f.until)) errors.push(`${w}: until=${JSON.stringify(f.until)} must be an integer`);
    return;
  }
  if (fb < eFrom || fb >= eTo) errors.push(`${w}: beat ${fb} is outside the edge's time on screen (beats ${eFrom}–${eTo - 1})`);
  if (fu <= fb) errors.push(`${w}: until=${fu} must be after flow.beat (${fb})`);
  else if (fu > eTo) errors.push(`${w}: until=${fu} outlives the edge (it leaves at beat ${eTo}) — max ${eTo}`);
});

// counters: odometer chips rolling from → to. counterSize() mirrors the GEOMETRY CONTRACT
// (COUNTER, MONO_ADV) in src/DiagramExplainer.tsx — keep in step.
const COUNTER_MAX = 999999999999;
const decimalsOf = (n) => (/\.(\d+)$/.exec(String(n))?.[1].length ?? 0);
const counterSize = (c) => {
  const dec = Math.max(decimalsOf(c.from), decimalsOf(c.to));
  const top = Math.round(Math.max(Math.abs(c.from), Math.abs(c.to)) * 10 ** dec);
  const slots = Math.max(dec + 1, String(top).length);
  const seps = Math.floor((slots - dec - 1) / 3) + (dec > 0 ? 1 : 0);
  const chars = String(c.prefix ?? '').length + slots + seps + String(c.suffix ?? '').length;
  const label = String(c.label ?? '');
  // border 1.5, padX 20, padY 10, number 44px on a 52px line, label 14px + 2px tracking on 20px + 2 gap
  return {
    w: Math.ceil(3 + 40 + Math.max(chars * 44 * MONO_ADV, label.length * (14 * MONO_ADV + 2))),
    h: Math.ceil(3 + 20 + 52 + (label ? 22 : 0)),
  };
};
const edgeIds = new Set((spec.edges || []).map((e) => e.id));
const counterIds = new Set();
const counterRects = [];
if (spec.counters !== undefined && !Array.isArray(spec.counters)) errors.push('counters: must be an array');
(Array.isArray(spec.counters) ? spec.counters : []).forEach((c, i) => {
  const w = `counters[${i}](${c?.id})`;
  if (!c || typeof c !== 'object') { errors.push(`${w}: must be an object`); return; }
  if (typeof c.id !== 'string' || !c.id.trim()) errors.push(`${w}: id required`);
  else if (counterIds.has(c.id) || ids.has(c.id) || edgeIds.has(c.id)) errors.push(`${w}: id "${c.id}" is already used by another counter, panel or edge`);
  counterIds.add(c.id);
  checkBeat(w, c.beat);
  checkAtWord(w, c);
  checkLife(w, c);
  useColor(w, c.color);
  let numsOk = true;
  for (const k of ['from', 'to']) {
    const v = c[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > COUNTER_MAX) {
      errors.push(`${w}: ${k}=${JSON.stringify(v)} must be a number 0–${COUNTER_MAX}`);
      numsOk = false;
    } else if (decimalsOf(v) > 2) {
      errors.push(`${w}: ${k}=${v} has more than 2 decimals`);
      numsOk = false;
    }
  }
  if (numsOk && c.from === c.to) warns.push(`${w}: from = to = ${c.to} — nothing rolls`);
  if (c.durationMs !== undefined && (typeof c.durationMs !== 'number' || c.durationMs < 200 || c.durationMs > 10000))
    errors.push(`${w}: durationMs=${JSON.stringify(c.durationMs)} must be 200–10000`);
  for (const [k, max] of [['prefix', 4], ['suffix', 8], ['label', 24]]) {
    const v = c[k];
    if (v !== undefined && (typeof v !== 'string' || !v.length || v.length > max)) errors.push(`${w}: ${k} must be a string of 1–${max} chars`);
  }
  for (const [k, max] of [['x', W], ['y', H]]) {
    const v = c[k];
    if (typeof v !== 'number' || v < 0 || v > max) errors.push(`${w}: ${k}=${v} outside 0–${max}`);
  }
  if (!numsOk || typeof c.x !== 'number' || typeof c.y !== 'number') return;
  const size = counterSize(c);
  if (c.x + size.w > W) errors.push(`${w}: chip is ${size.w}px wide, x+w=${c.x + size.w} overflows the 1920 canvas — move it left (x ≤ ${W - size.w})`);
  if (c.y + size.h > CAPTION_TOP) errors.push(`${w}: chip y+h=${c.y + size.h} enters the caption band (captions would be hidden) — move it up (y ≤ ${CAPTION_TOP - size.h})`);
  counterRects.push({ id: c.id, i, x: c.x, y: c.y, w: size.w, h: size.h, beat: c.beat, until: c.until, keep: c.keep });
});
// counters must not sit on a panel or another counter while both are on screen
for (let i = 0; i < counterRects.length; i++)
  for (const b of [...counterRects.slice(i + 1), ...rects]) {
    const a = counterRects[i];
    const ov = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const [a0, a1] = lifetime(a), [b0, b1] = lifetime(b);
    if (ov && a0 < b1 && b0 < a1) warns.push(`counter ${a.id} overlaps ${b.id} while both on screen`);
  }

// takeaways + outro
(spec.takeaways || []).forEach((t, i) => {
  if (!t.t || t.t.length > 70) errors.push(`takeaways[${i}].t: 1–70 chars`);
  useColor(`takeaways[${i}]`, t.color);
});
if (spec.outro && spec.outro.length > 70) errors.push('outro: max 70 chars');

// chapters (top-right pill): 2–10, labels short enough for the pill, beats strictly increasing
if (spec.chapters !== undefined) {
  if (!Array.isArray(spec.chapters) || spec.chapters.length < 2 || spec.chapters.length > 10) {
    errors.push('chapters: need 2–10 entries');
  } else {
    spec.chapters.forEach((c, i) => {
      const w = `chapters[${i}]`;
      checkBeat(w, c.beat);
      if (typeof c.label !== 'string' || !c.label.trim() || c.label.length > 22) errors.push(`${w}.label: 1–22 chars`);
      // auto-layout direction for this scene (layout.mjs): "layout": {"dir": "LR"|"TB"|"RL"|"BT"}
      if (c.layout !== undefined && !(c.layout && typeof c.layout === 'object' && ['LR', 'TB', 'RL', 'BT'].includes(String(c.layout.dir).toUpperCase())))
        errors.push(`${w}.layout: must be {"dir": "LR"} or {"dir": "TB"} (also RL / BT)`);
      if (i > 0 && c.beat <= spec.chapters[i - 1].beat) errors.push(`${w}: beat ${c.beat} must be after chapters[${i - 1}] (beat ${spec.chapters[i - 1].beat})`);
    });
    if (spec.chapters[0].beat > 2) warns.push(`chapters[0] starts at beat ${spec.chapters[0].beat} — pill is hidden until then`);
  }
}

// statuses (badge on a panel after an action lands): panel must exist and already be on screen
const panelById = new Map((spec.panels || []).map((p) => [p.id, p]));
(spec.statuses || []).forEach((s, i) => {
  const w = `statuses[${i}]`;
  checkBeat(w, s.beat);
  checkAtWord(w, s);
  const p = panelById.get(s.panel);
  if (!p) errors.push(`${w}: panel "${s.panel}" does not exist`);
  else if (Number.isInteger(s.beat)) {
    const [from, to] = lifetime(p);
    if (s.beat < from) errors.push(`${w}: beat ${s.beat} is before panel "${s.panel}" appears (beat ${from})`);
    else if (s.beat >= to) errors.push(`${w}: beat ${s.beat} is after panel "${s.panel}" has left (beat ${to})`);
  }
  if (typeof s.t !== 'string' || !s.t.trim() || s.t.length > 18) errors.push(`${w}.t: 1–18 chars`);
  if (s.tone !== undefined && !TONES.includes(s.tone)) errors.push(`${w}.tone: "${s.tone}" not in ${TONES.join('/')}`);
});

// compares (two side-by-side columns, rows reveal in lockstep). compareNeeds() mirrors the
// GEOMETRY CONTRACT of CompareBlock in src/DiagramExplainer.tsx (COMPARE, WIN_BORDER) — keep in step.
const MAX_COMPARE_ROWS = 6;
const MAX_COMPARE_CHARS = 40;
const MAX_COMPARE_TITLE = 28;
const CMP = { gap: 56, padY: 10, head: 46, rowH: 40, padX: 16, font: 15, titleFont: 18 };
const compareNeeds = (cm) => {
  const n = Math.max(cm.left?.rows?.length || 0, cm.right?.rows?.length || 0);
  const sides = [cm.left, cm.right];
  const longest = Math.max(0, ...sides.flatMap((s) => (s?.rows || []).map((r) => String(r).length)));
  const title = Math.max(0, ...sides.map((s) => String(s?.title || '').length));
  const B = 3;
  const colW = Math.max(B + 2 * CMP.padX + 7 + 10 + longest * CMP.font * MONO_ADV, B + 2 * CMP.padX + 4 + 10 + title * CMP.titleFont * SANS_ADV);
  return { h: B + 2 * CMP.padY + CMP.head + n * CMP.rowH, w: 2 * colW + CMP.gap };
};
const cmpIds = new Set();
const cmpRects = []; // compare boxes, for the layout rules at the end
(spec.compares || []).forEach((cm, i) => {
  const w = `compares[${i}](${cm?.id})`;
  if (!cm || typeof cm !== 'object') { errors.push(`compares[${i}]: must be an object`); return; }
  if (!cm.id || typeof cm.id !== 'string') errors.push(`${w}: id required`);
  else if (cmpIds.has(cm.id) || ids.has(cm.id)) errors.push(`${w}: duplicate id (ids are unique across panels and compares)`);
  cmpIds.add(cm.id);
  checkBeat(w, cm.beat);
  checkLife(w, cm);
  checkAtWord(w, cm);
  let shapeOk = true;
  for (const side of ['left', 'right']) {
    const s = cm[side];
    if (!s || typeof s !== 'object') { errors.push(`${w}.${side}: { title, rows[] } required`); shapeOk = false; continue; }
    if (typeof s.title !== 'string' || !s.title.trim() || s.title.length > MAX_COMPARE_TITLE) errors.push(`${w}.${side}.title: 1–${MAX_COMPARE_TITLE} chars`);
    useColor(`${w}.${side}`, s.color);
    if (!Array.isArray(s.rows) || s.rows.length < 1 || s.rows.length > MAX_COMPARE_ROWS) {
      errors.push(`${w}.${side}.rows: need 1–${MAX_COMPARE_ROWS} rows`);
      shapeOk = false;
      continue;
    }
    s.rows.forEach((r, j) => {
      if (typeof r !== 'string' || !r.trim()) errors.push(`${w}.${side}.rows[${j}]: non-empty string`);
      else if (r.length > MAX_COMPARE_CHARS) errors.push(`${w}.${side}.rows[${j}]: ${r.length} chars — max ${MAX_COMPARE_CHARS}`);
    });
  }
  if (shapeOk && cm.left.rows.length !== cm.right.rows.length)
    errors.push(`${w}: left has ${cm.left.rows.length} rows, right has ${cm.right.rows.length} — both sides need the same row count (rows reveal in pairs)`);
  if (cm.rowBeats !== undefined && shapeOk) {
    const n = cm.left.rows.length;
    const [from, to] = Number.isInteger(cm.beat) ? lifetime(cm) : [0, nBeats];
    if (!Array.isArray(cm.rowBeats) || cm.rowBeats.length !== n)
      errors.push(`${w}: rowBeats needs exactly ${n} entries (one per row pair)`);
    else cm.rowBeats.forEach((b, j) => {
      if (!Number.isInteger(b) || b < from || b >= to) errors.push(`${w}.rowBeats[${j}]: ${b} must be a beat while the compare is on screen (${from}–${to - 1})`);
      else if (j > 0 && Number.isInteger(cm.rowBeats[j - 1]) && b < cm.rowBeats[j - 1]) errors.push(`${w}.rowBeats[${j}]: ${b} before rowBeats[${j - 1}] — rows reveal top to bottom`);
    });
  }
  for (const [k, max] of [['x', W], ['y', H]])
    if (typeof cm[k] !== 'number' || cm[k] < 0 || cm[k] > max) errors.push(`${w}: ${k}=${cm[k]} outside 0–${max}`);
  if (typeof cm.w !== 'number' || cm.w < 200 || cm.w > W) errors.push(`${w}: w=${cm.w} implausible (200–${W})`);
  if (shapeOk && typeof cm.x === 'number' && typeof cm.y === 'number' && typeof cm.w === 'number') {
    const need = compareNeeds(cm);
    const nw = Math.ceil(need.w), nh = Math.ceil(need.h);
    if (Number.isInteger(cm.beat)) cmpRects.push({ id: cm.id, i, x: cm.x, y: cm.y, w: cm.w, h: nh, beat: cm.beat, until: cm.until, keep: cm.keep });
    if (cm.w < nw) errors.push(`${w}: needs w ≥ ${nw} for its longest row/title (has ${cm.w}) — widen it or shorten the text`);
    if (cm.x + cm.w > W) errors.push(`${w}: x+w=${cm.x + cm.w} overflows width ${W}`);
    if (cm.y + nh > H) errors.push(`${w}: y+h=${cm.y + nh} overflows height ${H} (h=${nh} for ${cm.left.rows.length} rows)`);
    else if (cm.y + nh > CAPTION_TOP) errors.push(`${w}: y+h=${cm.y + nh} enters the caption band (captions would be hidden) — move it up (y ≤ ${CAPTION_TOP - nh}) or use fewer rows (h=${nh})`);
    // overlap with panels while both on screen
    if (Number.isInteger(cm.beat)) {
      const [c0, c1] = lifetime(cm);
      for (const p of rects) {
        const ov = cm.x < p.x + p.w && p.x < cm.x + cm.w && cm.y < p.y + p.h && p.y < cm.y + nh;
        const [p0, p1] = lifetime(p);
        if (ov && c0 < p1 && p0 < c1) warns.push(`${w}: overlaps panel ${p.id} while both on screen`);
      }
    }
  }
});

// headline parts
(spec.headlines || []).forEach((h, i) => {
  if (!h.parts?.length) errors.push(`headlines[${i}]: parts[] needed`);
  h.parts?.forEach((p) => { if (typeof p.t !== 'string' || p.t.length > 60) errors.push(`headlines[${i}] part too long`); });
});

// originality guardrail: never another channel's example world (universe.mjs, audit §10)
{
  const text = JSON.stringify(spec);
  for (const re of BANNED_EXAMPLE_TERMS) {
    const m = text.match(re);
    if (m) errors.push(`originality: "${m[0]}" belongs to another channel's example world — use the channel's own running example (universe.mjs)`);
  }
}

// pacing (scene mode): the picture must keep up with the narration. Two failure modes seen in
// AI specs: a scene that narrates over an empty canvas, and one diagram left unchanged for
// minutes while the voice moves on. Headline swaps and agenda badges don't count — only content.
// Messages start with "scene"/"pacing" (never "chapters[i]") so the repair loop treats them as
// whole-spec problems: the next attempt rewrites with them as lessons, no item patching.
// chapter context (top-right counter), chapter-map teaser, the map itself, panel tabs
(spec.chapters || []).forEach((c, i) => {
  if (c?.context !== undefined && (typeof c.context !== 'string' || !c.context.trim() || c.context.length > 26)) errors.push(`chapters[${i}].context: 1-26 chars (the running number, e.g. "100,000,000 ORDERS")`);
  if (c?.teaser !== undefined && (typeof c.teaser !== 'string' || !c.teaser.trim() || c.teaser.length > 36)) errors.push(`chapters[${i}].teaser: 1-36 chars`);
});
if (spec.chapterMap !== undefined) {
  const m = spec.chapterMap;
  if (!m || !Number.isInteger(m.beat) || !Number.isInteger(m.until) || m.beat < 0 || m.until <= m.beat || m.until > nBeats)
    errors.push(`chapterMap: {"beat":<int>,"until":<int after beat, ≤ ${nBeats}>}`);
  else if ((spec.chapters || []).length < 3) errors.push('chapterMap: needs at least 3 chapters to map');
}
(spec.panels || []).forEach((p, i) => {
  if (p?.tab !== undefined && (typeof p.tab !== 'string' || !p.tab.trim() || p.tab.length > 18)) errors.push(`panels[${i}](${p?.id}).tab: 1-18 chars`);
});

const SCENE_FIRST_CONTENT = 2;   // a scene shows content within its first 3 beats (start + 2)
const MAX_STILL_BEATS = 8;       // something new appears at least every 8 beats (~35 s)
if (spec.scenes === true && nBeats >= 2) {
  const beatsOf = (keys) => keys.flatMap((k) => (spec[k] || []).map((e) => e?.beat));
  const takeaways = (spec.takeaways || []).length ? [spec.takeawaysBeat] : [];
  const valid = (list) => new Set(list.filter((b) => Number.isInteger(b) && b >= 0 && b < nBeats));
  // anything new on screen (pacing) vs. what can open a scene (a whole card, not an arrow or label)
  const contentAt = valid([...beatsOf(['panels', 'edges', 'counters', 'statuses', 'compares']), ...takeaways]);
  const sceneShows = valid([...beatsOf(['panels', 'compares']), ...takeaways, spec.hook?.beat]);

  const starts = (spec.chapters || []).map((c) => c?.beat).filter((b) => Number.isInteger(b));
  starts.forEach((s0, i) => {
    const end = i + 1 < starts.length ? starts[i + 1] : nBeats;
    const last = Math.min(s0 + SCENE_FIRST_CONTENT, end - 1);
    let ok = false;
    for (let b = s0; b <= last; b++) if (sceneShows.has(b)) { ok = true; break; }
    if (!ok) {
      const label = spec.chapters[i]?.label || `#${i + 1}`;
      errors.push(`scene "${label}" (beats ${s0}–${end - 1}): no panel, compare or takeaways card in its first ${SCENE_FIRST_CONTENT + 1} beats — the narration plays over an empty canvas. Open every scene with a panel the narration names.`);
    }
  });

  const beats = [...contentAt].sort((a, b) => a - b);
  let prev = beats.length ? beats[0] : 0;
  const stills = [];
  for (const b of [...beats.slice(1), nBeats - 1]) {
    if (b - prev > MAX_STILL_BEATS) stills.push(`${prev}–${b}`);
    prev = Math.max(prev, b);
  }
  if (stills.length) {
    errors.push(`pacing: nothing new appears on screen for more than ${MAX_STILL_BEATS} beats at beats ${stills.join(', ')} — add a panel, edge, status or counter every few beats, and give a long mechanism its own scenes instead of narrating over one finished diagram.`);
  }
}

// clarity (scene mode): a crowded screen is unreadable however well it is laid out. At no beat may
// more than MAX_BOXES_ON_SCREEN boxes (panels + compares) or MAX_EDGES_ON_SCREEN arrows be on screen,
// and two arrows the same way between the same two panels at once say one thing twice (clutter).
// Whole-spec message ("clarity:"): the fix is to split a scene, not to patch one item.
const MAX_BOXES_ON_SCREEN = 6;
const MAX_EDGES_ON_SCREEN = 5;
if (spec.scenes === true && nBeats >= 2) {
  const live = (list) => (list || []).filter((e) => e && Number.isInteger(e.beat)).map((e) => ({ e, life: lifetime(e) }));
  const boxes = live([...(spec.panels || []), ...(spec.compares || [])]);
  const arrows = live(spec.edges);
  const crowded = [], doubled = new Set();
  for (let b = 0; b < nBeats; b++) {
    const on = (x) => x.life[0] <= b && b < x.life[1];
    const nb = boxes.filter(on).length, ne = arrows.filter(on);
    if (nb > MAX_BOXES_ON_SCREEN || ne.length > MAX_EDGES_ON_SCREEN) crowded.push({ b, nb, ne: ne.length });
    const seen = new Map();
    for (const { e } of ne) {
      if (!e.from || !e.to) continue;
      const k = e.from + '→' + e.to;
      const pair = `${seen.get(k)} and ${e.id} (${k})`;
      if (seen.has(k) && ![...doubled].some((d) => d.startsWith(pair))) doubled.add(`${pair}, from beat ${b}`);
      else seen.set(k, e.id);
    }
  }
  if (crowded.length) {
    const worst = crowded.reduce((a, c) => (c.nb + c.ne > a.nb + a.ne ? c : a));
    errors.push(`clarity: too much on screen at beats ${crowded[0].b}–${crowded.at(-1).b} (worst: beat ${worst.b}, ${worst.nb} boxes and ${worst.ne} arrows) — at most ${MAX_BOXES_ON_SCREEN} boxes and ${MAX_EDGES_ON_SCREEN} arrows at once. Split that scene into two chapters, or give finished parts an "until" so they leave.`);
  }
  if (doubled.size) errors.push(`clarity: two parallel arrows the same way between the same two boxes at once: ${[...doubled].slice(0, 3).join('; ')} — keep one (change its label), or give the first an "until" before the second appears.`);
}

// ---------- LAYOUT v2: visual-quality rules
// The 2026-12 audit (research_notes/Video animation improvement research/project_audit.md) found
// AI specs filling 2-14% of the usable canvas, nothing right of x≈1460, panels under the
// headline, titles too wide for their cards and narration that reads code aloud. These rules are
// ERRORS for specs with "layoutVersion": 2 or higher (write-spec stamps every spec it writes)
// and WARNINGS for older specs, which were approved and render as they are.
// Routing in the repair loop (repair-spec.mjs parseCheckErrors): per-item messages start with the
// item ("panels[i](id)", "edges[i](id)", "statuses[i]", "counters[i](id)", "compares[i](id)",
// "beats[i]") → targeted repair of that item. Per-scene coverage and balance start with
// 'scene "LABEL"' → a whole-spec problem: the next generation rewrites with it as a lesson, and
// chapter mode rewrites just that chapter (chapter-spec.mjs chaptersForErrors).
if (spec.layoutVersion !== undefined && (!Number.isInteger(spec.layoutVersion) || spec.layoutVersion < 1))
  errors.push(`layoutVersion: ${JSON.stringify(spec.layoutVersion)} must be an integer ≥ 1 (2 = the layout rules are errors)`);
const LAYOUT_V = Number.isInteger(spec.layoutVersion) ? spec.layoutVersion : 1;
const vis = LAYOUT_V >= 2 ? errors : warns;
// coverage: union of the content boxes on screen at a scene's busiest beat, over the usable
// canvas (1920 x 940, above the captions). The hand-written query-slow episode measures 13-23%
// in its middle scenes, its hook 11.7%; the AI ssh/locks specs 3-14%. Hook and recap scenes
// (first and last chapter) carry the hook line / takeaways card instead, so their floor is lower.
const COVER_MIN = 0.12;
const COVER_MIN_EDGE = 0.06;
// balance: at the busiest beat the content must reach into BOTH outer quarters of the width
// (something starts left of x 480 and something ends right of x 1440), OR be a compact group
// centred on the frame (its left-right extent centred within ±5% = 96px of x 960, e.g. one big
// compare). What it catches is a scene living in the left 3/4 with the right quarter empty —
// the ssh spec's middle scenes (x 140-1400), the locks spec's ACQUISITION (x 200-1100). The
// hand-written query-slow episode reaches x 100-130 … 1680-1820 in every scene.
const QUARTER = W / 4;
const CENTRED_TOL = 0.05;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const boxOk = (b) => b && isNum(b.x) && isNum(b.y) && isNum(b.w) && isNum(b.h) && Number.isInteger(b.beat);
const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const together = (a, b) => { const [a0, a1] = lifetime(a), [b0, b1] = lifetime(b); return a0 < b1 && b0 < a1; };
// every content box: panels (cards + windows), compares, counters
const boxes = [
  ...rects.filter(boxOk).map((b) => ({ ...b, what: 'panel' })),
  ...cmpRects.filter(boxOk).map((b) => ({ ...b, what: 'compare' })),
  ...counterRects.filter(boxOk).map((b) => ({ ...b, what: 'counter' })),
];

// (1) headline band: nothing starts under the headline
{
  const band = TYPE.headlineBand;
  const msg = (w, y) => `${w}: y=${y} is in the headline band — content boxes start at y ≥ ${band} (the headline and status pills live above): move it down`;
  (spec.panels || []).forEach((p, i) => { if (p && isNum(p.y) && p.y < band) vis.push(msg(`panels[${i}](${p.id})`, p.y)); });
  (spec.compares || []).forEach((c, i) => { if (c && isNum(c.y) && c.y < band) vis.push(msg(`compares[${i}](${c.id})`, c.y)); });
  (Array.isArray(spec.counters) ? spec.counters : []).forEach((c, i) => { if (c && isNum(c.y) && c.y < band) vis.push(msg(`counters[${i}](${c.id})`, c.y)); });
}

// (2) card title fit: the title runs on one line — past the card's right edge it wraps or clips
(spec.panels || []).forEach((p, i) => {
  if (!p || (p.kind !== undefined && p.kind !== 'card') || !isNum(p.w) || typeof p.title !== 'string' || !p.title) return;
  const need = cardTitleNeed(p);
  const room = CARD_ROOM(p.w);
  if (need > room) vis.push(`panels[${i}](${p.id}): title "${p.title}" needs ~${Math.ceil(need)}px at ${CARD.titleFont}px${p.badge ? ' (with badge)' : ''} but the card has ~${Math.floor(room)}px — widen w to ≥ ${Math.ceil(need + p.w - room)} or shorten the title`);
});

// (3) collisions: an edge label chip or a status pill must not cover a box it does not belong
// to while both are on screen
{
  const listHits = (box, skip) => boxes.filter((b) => !skip(b) && together(box, b) && hits(box, b)).map((b) => `${b.what} ${b.id}`);
  (spec.edges || []).forEach((e, i) => {
    if (!e || !e.label || !isNum(e.lx) || !isNum(e.ly) || !Number.isInteger(e.beat)) return;
    const cw = chipWidth(String(e.label));
    const C = CHIP;
    const chip = { x: e.lx - cw / 2, y: e.ly - C.h / 2, w: cw, h: C.h, beat: e.beat, until: e.until, keep: e.keep };
    // the panels the arrow starts/ends on may sit under their own label
    const nums = String(e.path || '').match(/-?\d+(\.\d+)?/g)?.map(Number) || [];
    const ends = nums.length >= 4 ? [[nums[0], nums[1]], [nums[nums.length - 2], nums[nums.length - 1]]] : [];
    const attached = new Set(rects.filter((p) => isNum(p.x) && ends.some(([x, y]) => nearRect(x, y, p))).map((p) => p.id));
    if (linked(e)) { attached.add(e.from); attached.add(e.to); }
    const hit = listHits(chip, (b) => b.what === 'panel' && attached.has(b.id));
    if (hit.length) vis.push(`edges[${i}](${e.id}): label "${e.label}" (chip ${cw}x${C.h} centred on ${e.lx},${e.ly}) covers ${hit.join(', ')} while both are on screen — move lx/ly into free space beside the arrow`);
  });
  (spec.statuses || []).forEach((s, i) => {
    const p = panelById.get(s?.panel);
    if (!p || !boxOk(p) || !Number.isInteger(s.beat) || typeof s.t !== 'string') return;
    const [pFrom, pTo] = lifetime(p);
    // the pill shows until its panel leaves or a later status on the same panel replaces it
    const next = (spec.statuses || []).filter((o) => o?.panel === s.panel && Number.isInteger(o.beat) && o.beat > s.beat).map((o) => o.beat);
    const from = Math.max(s.beat, pFrom), to = Math.min(pTo, ...next);
    if (from >= to) return;
    const { w: pw, h: ph } = statusSize(s.t);
    const pill = { x: p.x + p.w + STATUS.gapX - pw, y: p.y - STATUS.rise, w: pw, h: ph, beat: from, until: to };
    const hit = listHits(pill, (b) => b.what === 'panel' && b.id === p.id);
    if (hit.length) vis.push(`statuses[${i}]: pill "${s.t}" (${pw}x${ph}, over the top-right corner of ${p.id} at x ${pill.x}–${pill.x + pw}, y ${pill.y}–${pill.y + ph}) covers ${hit.join(', ')} while both are on screen — shorten t, put it on another panel, or drop it`);
    // data panels (table/array/tree/bars) show their step notes in the same top-right corner
    if (DATA_KINDS.includes(p.kind) && (p.steps || []).some((st) => st && st.note && Number.isInteger(st.beat) && st.beat < to && (st.beat >= from || (p.steps || []).every((o) => !(o && Number.isInteger(o.beat) && o.beat > st.beat && o.beat <= from)))))
      vis.push(`statuses[${i}]: pill "${s.t}" on ${p.kind} panel ${p.id} covers its step note (both sit in the top-right corner) while both are on screen — put the status on another panel, drop it, or drop the step notes`);
  });
}

// (4) narration lint: TTS reads every character, so code on a beat is read out symbol by symbol
// ("SELECT star FROM orders WHERE id equals …"). Code belongs on screen (hook, terminal window);
// the narration says it in words.
const CODE_IN_SPEECH = [
  [/\b(SELECT|INSERT|UPDATE|DELETE)\b[^.?!]*\b(FROM|WHERE|SET|INTO|VALUES)\b[^.?!]*[=*;()<>'"]/, 'a SQL statement'],
  [/\b(SELECT|INSERT|UPDATE|DELETE)\s+\*/, 'a SQL statement'],
  [/(^|\s)\$\s*[a-z]/, 'a shell command'],
  [/https?:\/\/|\bwww\.\w/i, 'a URL'],
  [/[{}`]|==|!=|->|=>|::|&&|\|\|/, 'code symbols'],
  [/;\s*$|;\S/, 'a code semicolon'],
  // SQL read word for word in lower case ("SELECT count from orders where status is pending");
  // "from <table> where" keeps an ordinary sentence about a SELECT query out of it
  [/\b(SELECT|DELETE)\b[^.?!]*\b(from|FROM)\s+\w+\s+(where|WHERE)\b/, 'a SQL statement'],
  // a symbol spelled out is still code read aloud: a repair once turned "pending;" into
  // "pending-semicolon" (run 51751573533)
  [/\b(semicolon|asterisk|underscore|backslash|backtick|open paren(thesis)?|close paren(thesis)?|curly brace|equals sign)\b/i, 'a code symbol spelled out'],
  [/[A-Za-z_]\w*\s*=\s*['"\w]/, 'an assignment'],
  [/\b[A-Za-z0-9]+_[A-Za-z0-9_]+\b/, 'a snake_case identifier'],
  [/(^|\s)~?\.?\/[\w.-]+\/[\w./-]*/, 'a file path'],
];
(spec.beats || []).forEach((b, i) => {
  const t = String(b?.text || '');
  for (const [re, what] of CODE_IN_SPEECH) {
    const m = t.match(re);
    if (!m) continue;
    vis.push(`beats[${i}].text: reads ${what} aloud ("${m[0].trim().slice(0, 40)}") — the voice speaks every symbol. Show the code on screen (hook or a terminal window) and say it in plain words here; keep the words that elements' atWord point at`);
    break;
  }
});

// (4b) voice lint: AI-script tells (tech-render/voice-rules.mjs has the prompt side). Always
// WARNINGS, never errors, so a tell can never block an episode: write-spec runs one
// rewrite pass on the flagged items (repair-spec.mjs parseVoiceWarnings) after the spec passes.
// High-precision phrases only — "unlock", "magic", "the secret" are real words in this niche.
const VOICE_TELLS = [
  [/\bhere'?s the (thing|catch|kicker|twist|deal)\b|\bbut wait\b|\bspoiler\b/i, 'a staged setup', 'state the point directly'],
  [/\blet(?:'s| us) (dive|unpack|explore|break (it|this) down|take a (closer )?look)\b|\bdive (in|into|deep)\b/i, 'a staged run-up', 'start with the point itself'],
  [/\blet that sink in\b|\bthat'?s the power of\b|\b(that|this) changes everything\b|\bsimple,? right\b|\bwhy (it|this|that) matters\b/i, 'a moral one-liner', 'cut it or replace it with the next concrete fact'],
  [/\bnot just\b[^.?!]*\bbut\b|\b(it|this)(?:'s| is) not [^.,?!]{1,40}, (it|this)(?:'s| is)\b/i, 'a staged "not X but Y" contrast', 'say what it is, with the reason'],
  [/\b(delve|delves|tapestry|testament|game[- ]changer|supercharge[sd]?|revolutionar(y|ize)|seamless(ly)?|robust|leverag(e|es|ing)|crucial|pivotal|landscape)\b/i, 'an AI buzzword', 'use the plain word or the number'],
  [/\b(incredibly|truly|dramatically|blazing(ly)? fast|lightning[- ]fast)\b/i, 'a hype intensifier', 'give the number instead'],
  [/\bimagine\b/i, '"imagine" (house law)', 'describe the real situation'],
  [/—/, 'an em-dash (house law)', 'use a period or a comma'],
];
const voiceLint = (where, text) => {
  for (const [re, what, fix] of VOICE_TELLS) {
    const m = String(text || '').match(re);
    if (m) { warns.push(`${where}: voice: ${what} ("${m[0].trim().slice(0, 40)}") — ${fix}; keep the words that elements' atWord point at`); return; }
  }
};
(spec.beats || []).forEach((b, i) => voiceLint(`beats[${i}].text`, b?.text));
(spec.takeaways || []).forEach((t, i) => voiceLint(`takeaways[${i}]`, t?.t));
if (typeof spec.outro === 'string') voiceLint('outro', spec.outro);

// (5) coverage + balance per scene, at its busiest beat
if (spec.scenes === true && Array.isArray(spec.chapters) && nBeats >= 2) {
  const CELL = 10;
  const GW = W / CELL, GH = CAPTION_TOP / CELL;
  const total = GW * GH;
  const lives = boxes.map((b) => ({ b, life: lifetime(b) }));
  const measure = (beat) => {
    const grid = new Uint8Array(total);
    let cells = 0, minX = Infinity, maxX = -Infinity;
    for (const { b, life } of lives) {
      if (beat < life[0] || beat >= life[1]) continue;
      const x0 = Math.max(0, Math.floor(b.x / CELL)), x1 = Math.min(GW, Math.ceil((b.x + b.w) / CELL));
      const y0 = Math.max(0, Math.floor(b.y / CELL)), y1 = Math.min(GH, Math.ceil((b.y + b.h) / CELL));
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++)
          if (!grid[y * GW + x]) { grid[y * GW + x] = 1; cells++; minX = Math.min(minX, x); maxX = Math.max(maxX, x + 1); }
    }
    return cells ? { cover: cells / total, left: minX * CELL, right: maxX * CELL } : { cover: 0 };
  };
  const starts = spec.chapters.map((c) => c?.beat);
  const last = starts.length - 1;
  starts.forEach((s0, k) => {
    if (!Number.isInteger(s0)) return;
    const end = Number.isInteger(starts[k + 1]) ? Math.min(starts[k + 1], nBeats) : nBeats;
    let best = { cover: -1 }, beat = s0;
    for (let b = s0; b < end; b++) { const m = measure(b); if (m.cover > best.cover) { best = m; beat = b; } }
    if (best.cover < 0) return;
    const label = spec.chapters[k]?.label || `#${k + 1}`;
    const where = `scene "${label}" (beats ${s0}–${end - 1})`;
    const floor = k === 0 || k === last ? COVER_MIN_EDGE : COVER_MIN;
    const pct = (v) => `${Math.round(v * 1000) / 10}%`;
    const mid = (best.left + best.right) / 2;
    if (layoutStats) console.log(`[check] LAYOUT ${where}: busiest beat ${beat}, coverage ${pct(best.cover)}` + (best.cover ? `, x ${best.left}–${best.right} (mid ${Math.round(mid)})` : ''));
    if (best.cover < floor) {
      vis.push(`${where}: content covers only ${pct(best.cover)} of the 1920x940 canvas even at its busiest beat (beat ${beat}) — needs ≥ ${pct(floor)}. Use bigger cards (320-520 wide, 120-180 tall), windows sized to their lines, and more of the width (x 1400-1840 is free space).`);
    }
    const wide = best.left < QUARTER && best.right > W - QUARTER;
    if (!wide && Math.abs(mid - W / 2) > CENTRED_TOL * W)
      vis.push(`${where}: content is lopsided at its busiest beat (beat ${beat}): it spans x ${best.left}–${best.right}, leaving the ${best.left >= QUARTER ? 'left' : 'right'} quarter of the frame empty. Use the whole width: something left of x ${QUARTER} and something ending right of x ${W - QUARTER} (x 1400-1840 is valid space, e.g. a card, counter or window) — or centre one compact group on x ${W / 2}.`);
  });
}

for (const w of warns) console.log('[check] WARN: ' + w);
if (errors.length) {
  for (const e of errors) console.error('[check] ERROR: ' + e);
  console.error(`[check] ${spec.id || file}: ${errors.length} error(s) — fix the spec`);
  process.exit(1);
}
console.log(`[check] ${spec.id || file}: OK (${warns.length} warning(s)) · est. ~${Math.round(estSec)}s (${nBeats} beats, ${nWords} words)`);
