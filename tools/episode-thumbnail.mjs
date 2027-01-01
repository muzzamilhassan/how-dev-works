// Episode thumbnail: a still of the episode's own busiest diagram moment under a bold
// 2-4 word headline, rendered by the tech-render "Thumbnail" composition (1280x720).
//   thumbnailPlan(spec, timeline, title) → { beat, frame, box, view, lines, accentWord, accent, chip }  (pure)
//   renderEpisodeThumbnail({ spec, timeline, title, out }) → { ok, file, plan, error }
// The fallback (stock-photo poster, tools/thumbnail-factory.mjs) stays with the caller.
//
// Which moment: the beat with the most on screen (panels, windows, compares, counters,
// edges) before the takeaways shrink the diagram and after the hook typewriter has gone;
// ties go to the later beat (more of the story drawn). The frame is just before the next
// beat starts, when that beat's elements have popped in and nothing has begun to leave.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { acronymsFrom } from './episode-description.mjs';
import { CHIP, topicCategory } from './topic-category.mjs';
import { SLOT_BOXES } from '../tech-render/check-shots.mjs';
import { nodeBox, SOLID } from '../tech-render/src/flow/layout.ts';
import { cueFrame } from '../tech-render/src/flow/cues.ts';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const RENDER_DIR = path.join(ROOT, 'tech-render');

// DiagramExplainer.tsx geometry this has to mirror (kept in step by hand, like check-spec):
const EXIT_FRAMES = 10; // fade-out length before an element's end beat
const CAPTION_TOP = 945; // the karaoke caption band starts below panels' max y (940)
const HEADLINE_BOTTOM = 130; // the episode's own headline sits above this
const COMPARE = { head: 46, rowH: 40, padY: 10 };
const COUNTER = { w: 230, h: 90 };

// same rule as DiagramExplainer.endBeat / check-spec lifetime()
export function endBeat(spec, el) {
  if (typeof el.until === 'number') return el.until;
  if (!spec.scenes || el.keep) return undefined;
  return (spec.chapters || []).map((c) => c.beat).find((cb) => cb > el.beat);
}
const aliveAt = (spec, el, b) => el.beat <= b && (() => { const e = endBeat(spec, el); return e === undefined || e > b; })();

// what is on screen during beat b: [{x,y,w,h,weight}]
export function visibleAt(spec, b) {
  const out = [];
  for (const p of spec.panels || []) if (aliveAt(spec, p, b)) out.push({ x: p.x, y: p.y, w: p.w, h: p.h, weight: p.kind && p.kind !== 'card' ? 1.5 : 1 });
  for (const c of spec.compares || []) {
    if (!aliveAt(spec, c, b)) continue;
    const rows = Math.max(c.left?.rows?.length || 0, c.right?.rows?.length || 0);
    const shown = c.rowBeats ? c.rowBeats.filter((rb) => rb <= b).length : rows;
    out.push({ x: c.x, y: c.y, w: c.w, h: COMPARE.head + rows * COMPARE.rowH + 2 * COMPARE.padY, weight: 1 + 2 * (rows ? shown / rows : 1) });
  }
  for (const c of spec.counters || []) if (aliveAt(spec, c, b)) out.push({ x: c.x, y: c.y, w: COUNTER.w, h: COUNTER.h, weight: 1 });
  // edge label chips: centred on lx/ly, sized to the text (mono 16 px ≈ 9.6 px/char + padding)
  for (const e of spec.edges || []) {
    if (!e.label || typeof e.lx !== 'number' || typeof e.ly !== 'number' || !aliveAt(spec, e, b)) continue;
    const w = Math.round(e.label.length * 9.6 + 24);
    out.push({ x: e.lx - w / 2, y: e.ly - 17, w, h: 34, weight: 0.25 });
  }
  return out;
}

export function pickThumbnailBeat(spec, beats, fps = 30) {
  const n = beats.length;
  const last = typeof spec.takeawaysBeat === 'number' ? Math.min(spec.takeawaysBeat, n) : n;
  const hookBeat = spec.hook ? spec.hook.beat : -1;
  let best = null;
  for (let b = 0; b < last; b++) {
    if (b === hookBeat) continue;
    const els = visibleAt(spec, b);
    if (!els.length) continue;
    const edges = (spec.edges || []).filter((e) => aliveAt(spec, e, b)).length;
    const score = els.reduce((s, e) => s + e.weight, 0) + 0.25 * edges;
    if (!best || score >= best.score) best = { beat: b, score };
  }
  if (!best) best = { beat: Math.max(0, Math.min(last - 1, n - 1)), score: 0 };
  const startF = (i) => Math.round(((beats[i]?.startMs ?? 0) / 1000) * fps);
  const b = best.beat;
  const frame = b + 1 < n
    ? Math.max(startF(b), startF(b + 1) - EXIT_FRAMES - 4)
    : startF(b) + Math.round(((beats[b]?.ms ?? 0) / 1000) * fps * 0.9);
  return { ...best, frame };
}

// bounding box of what is on screen at beat b, padded, kept off the caption band and the
// episode headline (1920x1080 space)
export function focusBox(spec, b, pad = 40) {
  const els = visibleAt(spec, b);
  if (!els.length) return { x: 0, y: HEADLINE_BOTTOM, w: 1920, h: CAPTION_TOP - HEADLINE_BOTTOM };
  const x0 = Math.max(0, Math.min(...els.map((e) => e.x)) - pad);
  const y0 = Math.max(HEADLINE_BOTTOM, Math.min(...els.map((e) => e.y)) - pad);
  const x1 = Math.min(1920, Math.max(...els.map((e) => e.x + e.w)) + pad);
  const y1 = Math.min(CAPTION_TOP, Math.max(...els.map((e) => e.y + e.h)) + pad);
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

// The 16:9 crop of the 1920x1080 scene the thumbnail shows (zoomed in 1.3-1.75x over a
// plain downscale, so cards stay legible at thumbnail size). The headline covers the left
// TEXT_ZONE of the crop, so the crop slides to put as many WHOLE elements as possible in
// the right part; elements under the headline count less, elements cut by the frame edge
// count against (a sliced card looks broken). Wider crops show more but zoom less: each
// width's best score is discounted by sqrt(narrowest / width).
export const VIEW_WIDTHS = [1100, 1300, 1500];
export const TEXT_ZONE = 0.4;
const VIEW_MARGIN = 36;

function bestWindow(els, box, viewW) {
  const viewH = Math.round((viewW * 9) / 16);
  const clampX = (x) => Math.round(Math.max(-0.3 * viewW, Math.min(1920 - viewW, x)));
  const clampY = (y) => Math.round(Math.max(0, Math.min(1080 - viewH, y)));
  const range = (a, c) => [Math.min(a, c), Math.max(a, c)];
  const [xLo, xHi] = range(clampX(box.x - TEXT_ZONE * viewW), clampX(box.x + box.w - viewW * 0.6));
  const [yLo, yHi] = range(clampY(box.y - 60), clampY(box.y + box.h - viewH + 60));
  let best = null;
  for (let x = xLo; x <= xHi; x += 20) {
    for (let y = yLo; y <= yHi; y += 20) {
      const textEdge = x + TEXT_ZONE * viewW;
      let score = 0;
      for (const e of els) {
        const ix = Math.max(0, Math.min(e.x + e.w, x + viewW) - Math.max(e.x, x));
        const iy = Math.max(0, Math.min(e.y + e.h, y + viewH) - Math.max(e.y, y));
        const frac = (ix * iy) / (e.w * e.h);
        // whole = inside with a margin (status pills sit on a card's top-right corner)
        const whole = e.x >= x + VIEW_MARGIN && e.x + e.w <= x + viewW - VIEW_MARGIN && e.y >= y + VIEW_MARGIN && e.y + e.h <= y + viewH - VIEW_MARGIN;
        if (whole) score += e.weight * (e.x >= textEdge - 20 ? 1 : 0.25);
        else score -= e.weight * frac;
      }
      // tie-break: stay near the middle of the action
      const dist = Math.abs(x + viewW * 0.7 - (box.x + box.w / 2)) + Math.abs(y + viewH / 2 - (box.y + box.h / 2));
      if (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) < 1e-9 && dist < best.dist)) best = { x, y, score, dist };
    }
  }
  return best ? { x: best.x, y: best.y, w: viewW, h: viewH, score: best.score } : null;
}

export function viewWindow(spec, b, widths = VIEW_WIDTHS) {
  const els = visibleAt(spec, b);
  const w0 = widths[0];
  if (!els.length) return { x: Math.round(960 - w0 / 2), y: Math.round(540 - (w0 * 9) / 32), w: w0, h: Math.round((w0 * 9) / 16) };
  const box = focusBox(spec, b, 0);
  let best = null;
  for (const w of widths) {
    const win = bestWindow(els, box, w);
    if (!win) continue;
    const value = win.score * (win.score > 0 ? Math.sqrt(w0 / w) : 1);
    if (!best || value > best.value + 1e-9) best = { ...win, value };
  }
  const { x, y, w, h } = best;
  return { x, y, w, h };
}

// ---------- headline: 2-4 bold words from the title
const FILLERS = ['internally', 'explained', 'exactly', 'really', 'actually', 'the', 'a', 'an', 'my', 'your'];
export function thumbnailHeadline(title, acronyms = new Set()) {
  let main = String(title || '').split(/\s*[|—–:]\s*|\s+-\s+/)[0].trim();
  const q = main.indexOf('?');
  if (q >= 0) main = main.slice(0, q + 1);
  let words = main.split(/\s+/).filter(Boolean);
  const fits = (ws) => ws.length <= 4 || (ws.length <= 5 && ws.join(' ').length <= 24);
  for (const f of FILLERS) {
    if (fits(words)) break;
    const i = words.findIndex((w, k) => k > 0 && w.toLowerCase().replace(/[^a-z]/g, '') === f);
    if (i > 0) words.splice(i, 1);
  }
  if (!fits(words)) {
    // keep the payoff word (SLOW, FAST, BREAKS…) even when it sits past word 4
    const key = words.findIndex((w, k) => k >= 4 && /^(slow|slower|fast|faster|break|breaks|fail|fails|wrong|broken|scale|scales)\W*$/i.test(w));
    words = key >= 0 ? [...words.slice(0, 3), words[key].replace(/er\b/i, '')] : words.slice(0, 4);
  }
  const upper = words.map((w) => w.toUpperCase());
  // accent: an acronym of the episode (SSH), else a high-voltage word, else the last word
  let accent = words.findIndex((w) => { const c = w.replace(/[^A-Za-z0-9]/g, ''); return c.length >= 2 && (c === c.toUpperCase() || acronyms.has(c.toUpperCase())) && /[A-Za-z]/.test(c) && !/^(A|I)$/.test(c); });
  if (accent < 0) accent = upper.findIndex((w) => /^(SLOW|FAST|ACTUALLY|REALLY|BROKEN|WRONG)\W*$/.test(w));
  if (accent < 0) accent = upper.length - 1;
  // 2 lines (3 for long ones), most even split
  const text = upper.join(' ');
  const nLines = upper.length <= 2 ? 1 : text.length > 28 ? 3 : 2;
  const lines = splitEven(upper, Math.min(nLines, upper.length));
  return { words: upper, lines, accentWord: accent };
}
function splitEven(words, n) {
  if (n <= 1) return [words.join(' ')];
  let best = null;
  const rec = (start, left, acc) => {
    if (left === 1) {
      const all = [...acc, words.slice(start).join(' ')];
      const worst = Math.max(...all.map((l) => l.length));
      if (!best || worst < best.worst) best = { worst, all };
      return;
    }
    for (let k = start + 1; k <= words.length - left + 1; k++) rec(k, left - 1, [...acc, words.slice(start, k).join(' ')]);
  };
  rec(0, n, []);
  return best.all;
}

export const chipFor = (title) => CHIP[topicCategory(title)] || 'HOW DEV WORKS';

// shots episode: the busiest moment in the middle of the episode (most objects on screen, the
// corner counter not counted), a second after its keys settle; the box = those objects' slots
export function shotsThumbPlan(spec, timeline) {
  const fps = timeline.fps || 30;
  const n = timeline.beats.length;
  const place = new Map();
  const keys = [...(spec.keys || [])].sort((a, b) => a.beat - b.beat);
  let best = null;
  for (let b = 0; b < n; b++) {
    for (const k of keys.filter((x) => x.beat === b)) if (k.at !== undefined) place.set(k.id, k.at);
    if (b < n * 0.2 || b > n * 0.8) continue;
    const on = [...place].filter(([, at]) => at !== 'off' && at !== 'corner' && SLOT_BOXES[at]);
    if (!best || on.length >= best.on.length) best = { beat: b, on };
  }
  if (!best || !best.on.length) best = { beat: Math.floor(n / 2), on: [['x', 'full']] };
  const boxes = best.on.map(([, at]) => SLOT_BOXES[at]);
  const x0 = Math.min(...boxes.map((q) => q.x)), y0 = Math.min(...boxes.map((q) => q.y));
  const x1 = Math.max(...boxes.map((q) => q.x + q.w)), y1 = Math.max(...boxes.map((q) => q.y + q.h));
  const start = Math.round((timeline.beats[best.beat].startMs / 1000) * fps);
  const next = best.beat + 1 < n ? Math.round((timeline.beats[best.beat + 1].startMs / 1000) * fps) : start + 60;
  return { beat: best.beat, frame: Math.min(start + 30, next - 1), box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}

// flow episode: the busiest scene in the middle of the episode (most solid items), once all its
// cues have fired; the box = those items (with room for their tags); the callout = the key point
// on screen then
export function flowThumbPlan(spec, timeline) {
  const fps = timeline.fps || 30;
  const beats = timeline.beats;
  const n = beats.length;
  const scenes = (spec.concepts || []).flatMap((c) => c.scenes.map((s) => ({ ...s, concept: c })));
  const startF = (b) => Math.round(((beats[Math.min(b, n - 1)]?.startMs ?? 0) / 1000) * fps);
  let best = null;
  scenes.forEach((s, k) => {
    // real objects only (labels, counters and recap tiles don't make a scene "busy")
    const solid = s.items.filter((it) => SOLID.includes(it.type) && !['pill', 'counter', 'tile'].includes(it.type));
    const mid = s.b >= n * 0.15 && s.b <= n * 0.85;
    // a thumbnail is read in a split second: a clear cause → effect with 3-5 objects (a ✗/✓ mark or a
    // number makes the point), not the most crowded diagram
    const marks = s.cues.some((q) => q.do === 'mark') ? 3 : 0;
    const number = s.items.some((it) => it.type === 'counter' || it.type === 'chip') ? 1 : 0;
    const edges = Math.min(3, s.items.filter((it) => it.type === 'edge').length) * 0.5;
    const score = (mid ? 100 : 0) + (solid.length ? 10 - 2 * Math.abs(solid.length - 4) : -50) + marks + number + edges + (s.focus ? 2 : 0);
    if (!best || score > best.score) best = { s, k, solid, score };
  });
  if (!best || !best.solid.length) return { beat: Math.floor(n / 2), frame: startF(Math.floor(n / 2)) + 30, box: { x: 70, y: 240, w: 1330, h: 720 }, context: null };
  const { s, k, solid } = best;
  const next = k + 1 < scenes.length ? startF(scenes[k + 1].b) : startF(n - 1) + 90;
  const last = Math.max(...s.cues.map((q) => cueFrame(beats, q.b, q.at, fps) + (q.delay || 0)));
  const frame = Math.max(startF(s.b) + 10, Math.min(last + 30, next - 3));
  const bx = [...solid, ...s.items.filter((it) => it.type === 'box')].map((it) => nodeBox(it));
  const x0 = Math.min(...bx.map((b) => b.cx - b.w / 2)) - 40, y0 = Math.min(...bx.map((b) => b.cy - b.h / 2)) - 40;
  const x1 = Math.max(...bx.map((b) => b.cx + b.w / 2)) + 40, y1 = Math.max(...bx.map((b) => b.cy + b.h / 2)) + 80;
  const keys = (s.concept.keys || []).filter((kp) => cueFrame(beats, kp.b, kp.at, fps) <= frame);
  const lastBeat = beats.findIndex((b) => Math.round((b.startMs / 1000) * fps) > frame);
  return { beat: lastBeat > 0 ? lastBeat - 1 : s.b, frame, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, context: keys.length ? keys[keys.length - 1].t : null };
}

export function thumbnailPlan(spec, timeline, title) {
  const fps = timeline.fps || spec.fps || 30;
  if (spec.kind === 'flow') {
    const p = flowThumbPlan(spec, timeline);
    const head = thumbnailHeadline(spec.thumb || title || spec.title, acronymsFrom(spec));
    return { ...p, view: p.box, lines: head.lines, accentWord: head.accentWord, accent: 'cyan', chip: chipFor(title || spec.title), context: p.context || spec.chapter?.label || null };
  }
  if (spec.kind === 'shots') {
    const p = shotsThumbPlan(spec, timeline);
    const head = thumbnailHeadline(title || spec.title, acronymsFrom(spec));
    return {
      ...p, view: p.box, lines: head.lines, accentWord: head.accentWord, accent: 'cyan', chip: chipFor(title || spec.title),
      context: [...(spec.chapters || [])].filter((c) => c.beat <= p.beat && c.context).pop()?.context || (spec.chapters || []).find((c) => c.context)?.context || null,
    };
  }
  const pick = pickThumbnailBeat(spec, timeline.beats, fps);
  const head = thumbnailHeadline(title || spec.title, acronymsFrom(spec));
  return {
    beat: pick.beat,
    frame: pick.frame,
    box: focusBox(spec, pick.beat), // the scene is drawn only inside this (no captions / episode headline)
    view: viewWindow(spec, pick.beat), // the 16:9 crop of the scene that fills the thumbnail
    lines: head.lines,
    accentWord: head.accentWord,
    accent: spec.accentPerBeat?.[pick.beat] || 'cyan',
    chip: chipFor(title || spec.title),
    // the running number of the chapter on screen ("1K → 100M ROWS"): the thumbnail's callout tag
    context: [...(spec.chapters || [])].filter((c) => c.beat <= pick.beat && c.context).pop()?.context
      || (spec.chapters || []).find((c) => c.context)?.context || null,
  };
}

// Renders the still. Writes <out>.props.json next to the PNG (inspectable; the composition
// reads the plan from props.thumb). Never throws: { ok:false, error } on any failure.
export function renderEpisodeThumbnail({ spec, timeline, title, out, renderDir = RENDER_DIR, timeoutMs = 10 * 60 * 1000 }) {
  let plan = null;
  try {
    plan = thumbnailPlan(spec, timeline, title);
    const absOut = path.resolve(out);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    const propsFile = absOut.replace(/\.png$/i, '') + '.props.json';
    fs.writeFileSync(propsFile, JSON.stringify({ spec, beats: timeline.beats, totalMs: timeline.totalMs, fps: timeline.fps || 30, thumb: plan }));
    // Windows runs npx through the shell (quote paths there); elsewhere argv goes as-is
    const q = (p) => (process.platform === 'win32' ? JSON.stringify(p) : p);
    const port = 4800 + Math.floor(Math.random() * 90);
    const r = spawnSync('npx', ['remotion', 'still', 'remotion/index.ts', 'Thumbnail', q(absOut),
      '--props=' + q(propsFile), '--frame=' + plan.frame, '--port=' + port, '--image-format=png', '--log=error'],
    { cwd: renderDir, encoding: 'utf8', shell: process.platform === 'win32', timeout: timeoutMs, env: process.env });
    if (r.status !== 0 || !fs.existsSync(absOut)) {
      return { ok: false, plan, error: 'remotion still exit ' + r.status + ': ' + String((r.stderr || '') + (r.stdout || '') || r.error || '').trim().slice(-300) };
    }
    return { ok: true, file: absOut, plan, propsFile };
  } catch (e) {
    return { ok: false, plan, error: String(e.message || e) };
  }
}
