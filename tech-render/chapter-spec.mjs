// Chapter-by-chapter spec writing — the fallback when a model cannot write a whole longform
// episode in one reply (Groq's free tier: cut-off or looping replies; one diagram narrated for
// minutes). One small OUTLINE request plans the arc; then each chapter is its own small
// request on a fresh canvas (scene mode: a chapter's elements leave when the next starts, so
// chapters are independent); mergeChapters() stitches them into one spec for check-spec.
// Pure functions only — write-spec.mjs does the calls, checks and repairs.

const COLORS = ['cyan', 'amber', 'green', 'violet', 'red', 'orange', 'pink'];
const ITEM_KEYS = ['panels', 'edges', 'statuses', 'counters', 'compares'];

export const OUTLINE_RULES = (beatTarget) => `
Plan the episode as chapters first. Return ONLY minified JSON (one line, no fences) with EXACTLY this shape:
{"title":"<video title, <=90 chars>","hook":"<real SQL/command line that IS the topic, <=44 chars>",
 "badges":["01 · WORD", ...3-6 job chips],
 "chapters":[{"label":"THE PROBLEM","color":"red","beats":<int>,
   "context":"<the running number this chapter is about, <=26 chars, e.g. \"100,000,000 ORDERS\", \"3 PAGE READS\">",
   "teaser":"<one line for the chapter map, <=36 chars, e.g. \"one page reads the whole table\">",
   "headline":[{"t":"plain "},{"t":"TINTED","tint":true}],
   "goal":"<1-2 sentences: what this chapter explains, in order>",
   "visual":"<what is on screen: which cards / windows / compare, and what moves between them>"}],
 "takeaways":[{"t":"<=55 chars","color":"green"},{"t":"...","color":"amber"},{"t":"...","color":"cyan"}],
 "outro":"<=55 chars payoff line"}
Rules: 6-8 chapters following the arc hook → problem → mechanism (split into 2-4 chapters, one step each)
→ proof/number → why it matters → recap. beats per chapter: hook 2-4, recap 4-6, others 8-16; all chapters
together ${beatTarget} beats. label 1-3 words <= 22 chars. headline <= 48 chars total, ONE tinted keyword.
color: one of ${COLORS.join(' ')}; red only for the pain/problem chapter. Every chapter must have its own
visual — no chapter is narration over an empty screen, the recap included.`;

export const CHAPTER_RULES = `
Write ONE chapter of the episode. Its canvas starts EMPTY (nothing from earlier chapters stays). Return ONLY
minified JSON (one line, no fences):
{"beats":["narration sentence", ...exactly the requested count],
 "panels":[...], "edges":[...], "statuses":[...], "counters":[...], "compares":[...], "layout": <optional {"dir":"TB"}>}
Element shapes and rules are the ones above (panels, windows, edges, flow, statuses, counters, compares), with:
- "beat" (and until, flow.beat, flow.until, rowBeats, steps[].beat of code/data panels) count from 0 = this chapter's FIRST sentence.
- A panel or compare pops on beat 0 or 1. Something new (panel, edge, status, counter) appears at least every
  4 beats — the picture moves with the words. 2-5 panels, 1-5 edges, 0-4 statuses, 0-2 counters.
- No "keep" (the next chapter gets a fresh canvas). Edges and statuses only refer to panels in THIS chapter.
- No coordinates (auto-layout places everything; edges are {"from","to"}). FILL THE FRAME applies to this chapter
  alone: 3-5 boxes on screen at its busiest beat (hook/recap 1-3), joined by edges into one flow. KEEP IT CLEAR:
  at most 5 arrows on screen at once, never two the same way between the same two boxes. "layout":
  {"dir":"TB"} when the chapter reads top-down (a stack, a tree, layers).
- ids unique inside the chapter. Sentences 6-20 words, continuing from the previous chapter, no code read aloud.`;

export function buildOutlineMessages({ system, topic, beatTarget, waveNote, brief, lessons }) {
  const user = [
    waveNote ? 'TREND CONTEXT:\n' + waveNote : '',
    brief ? 'EDITORIAL BRIEF (follow it):\n' + brief : '',
    lessons ? 'A previous attempt was rejected for these reasons — avoid them:\n' + lessons : '',
    'TOPIC: ' + topic,
    'TASK: the chapter outline only (no narration, no coordinates).',
  ].filter(Boolean).join('\n\n');
  return [{ role: 'system', content: system + '\n' + OUTLINE_RULES(beatTarget) }, { role: 'user', content: user }];
}

export function buildChapterMessages({ system, topic, outline, k, prevTail, brief, lessons }) {
  const ch = outline.chapters[k];
  const arc = outline.chapters.map((c, i) => `${i + 1}. ${c.label} (${c.beats} beats)${i === k ? '  ← THIS ONE' : ''}: ${c.goal}`).join('\n');
  const user = [
    'TOPIC: ' + topic + '\nEPISODE: ' + outline.title,
    brief ? 'EDITORIAL BRIEF: ' + brief : '',
    'ARC:\n' + arc,
    `THIS CHAPTER: "${ch.label}", exactly ${ch.beats} sentences. Goal: ${ch.goal}\nOn screen: ${ch.visual}`,
    k === 0 ? 'This is the hook: the first sentence grabs attention with the concrete problem. The hook query is shown on screen; the narration says what it asks in plain words, never the query itself.' : '',
    k === outline.chapters.length - 1 ? 'This is the recap: restate the 3 takeaways in plain words and end on the concrete result (a number, or what the viewer can now do), never a slogan or a rhyme.' : '',
    prevTail ? 'The previous chapter ended with: "' + prevTail + '" — continue naturally from there.' : '',
    lessons ? 'Your last draft of this chapter was rejected for these reasons — fix them:\n' + lessons : '',
  ].filter(Boolean).join('\n\n');
  return [{ role: 'system', content: system + '\n' + CHAPTER_RULES }, { role: 'user', content: user }];
}

// throws on an outline write-spec cannot build from
export function validateOutline(o) {
  if (!o || typeof o !== 'object') throw new Error('outline is not an object');
  if (!Array.isArray(o.chapters) || o.chapters.length < 3 || o.chapters.length > 10) throw new Error('outline needs 3-10 chapters');
  o.chapters.forEach((c, i) => {
    if (!c || typeof c.label !== 'string' || !c.label.trim()) throw new Error(`chapter ${i + 1} has no label`);
    const n = Number(c.beats);
    if (!Number.isInteger(n) || n < 2 || n > 24) throw new Error(`chapter ${i + 1} beats=${c.beats} (need 2-24)`);
    c.beats = n;
    if (!COLORS.includes(c.color)) c.color = COLORS[i % COLORS.length];
  });
  if (typeof o.title !== 'string' || !o.title.trim()) o.title = o.chapters[0].label;
  return o;
}

// a chapter reply must narrate exactly the planned number of sentences (the beat offsets of
// every later chapter depend on it); extra items are kept, check-spec judges them
export function validateChapter(c, beats) {
  if (!c || !Array.isArray(c.beats)) throw new Error('chapter reply has no beats[]');
  const text = c.beats.map((b) => (typeof b === 'string' ? b : b?.text)).filter((t) => typeof t === 'string' && t.trim());
  if (text.length !== beats) throw new Error(`chapter reply has ${text.length} sentences, needs ${beats}`);
  c.beats = text.map((t) => t.trim());
  for (const k of ITEM_KEYS) if (c[k] !== undefined && !Array.isArray(c[k])) c[k] = [];
  return c;
}

const shift = (v, off) => (Number.isInteger(v) ? v + off : v);

// outline + chapter replies → one spec in the shape check-spec expects. Ids get a chapter
// prefix (c3-…) so two chapters may both call a panel "client"; beats are offset; "keep" is
// dropped so every chapter stays its own scene.
export function mergeChapters(outline, chapters, { id, longform = true, voice = 'gemini:Charon', rate = '+0%' } = {}) {
  const spec = {
    id, title: outline.title, longform, voice, rate, scenes: true,
    accentPerBeat: [], chapters: [], headlines: [], beats: [],
    panels: [], edges: [], statuses: [], counters: [], compares: [],
  };
  let off = 0;
  outline.chapters.forEach((oc, k) => {
    const c = chapters[k];
    const pre = `c${k + 1}-`;
    // a chapter may pick its auto-layout direction ("layout": {"dir": "TB"}, layout.mjs)
    const lay = c.layout && typeof c.layout === 'object' && ['LR', 'TB', 'RL', 'BT'].includes(String(c.layout.dir).toUpperCase()) ? { dir: String(c.layout.dir).toUpperCase() } : null;
    spec.chapters.push({
      beat: off, label: oc.label.slice(0, 22), ...(lay ? { layout: lay } : {}),
      ...(typeof oc.context === 'string' && oc.context.trim() ? { context: oc.context.trim().slice(0, 26) } : {}),
      ...(typeof oc.teaser === 'string' && oc.teaser.trim() ? { teaser: oc.teaser.trim().slice(0, 36) } : {}),
    });
    if (Array.isArray(oc.headline) && oc.headline.length) spec.headlines.push({ beat: off, parts: oc.headline });
    c.beats.forEach((t) => { spec.beats.push({ i: spec.beats.length, text: t }); spec.accentPerBeat.push(oc.color); });
    const ren = (s) => (typeof s === 'string' && s ? pre + s : s);
    for (const key of ITEM_KEYS) {
      for (const it of c[key] || []) {
        if (!it || typeof it !== 'object') continue;
        const e = JSON.parse(JSON.stringify(it));
        if (e.id !== undefined) e.id = ren(e.id);
        if (key === 'statuses') e.panel = ren(e.panel);
        if (key === 'edges') { e.from = ren(e.from); e.to = ren(e.to); }
        e.beat = shift(e.beat, off);
        if (e.until !== undefined) e.until = shift(e.until, off);
        delete e.keep;
        if (e.flow && typeof e.flow === 'object') {
          if (e.flow.beat !== undefined) e.flow.beat = shift(e.flow.beat, off);
          if (e.flow.until !== undefined) e.flow.until = shift(e.flow.until, off);
        }
        if (Array.isArray(e.rowBeats)) e.rowBeats = e.rowBeats.map((b) => shift(b, off));
        if (Array.isArray(e.steps)) e.steps = e.steps.map((st) => (st && typeof st === 'object' ? { ...st, beat: shift(st.beat, off) } : st));
        spec[key].push(e);
      }
    }
    off += c.beats.length;
  });
  const last = spec.beats.length - 1;
  spec.hook = { beat: 0, text: String(outline.hook || outline.title).slice(0, 44) };
  const badges = (outline.badges || []).slice(0, 6).map((b) => (typeof b === 'string' ? b : b?.t)).filter(Boolean);
  if (badges.length && spec.beats.length > 2) {
    spec.badges = badges.map((t, i) => ({ t: String(t).slice(0, 16), beat: 1, color: outline.chapters[Math.min(i + 1, outline.chapters.length - 1)].color }));
    const firstPanel = Math.min(...spec.panels.map((p) => p.beat).filter((b) => Number.isInteger(b) && b >= 2), last);
    spec.badgeFadeBeat = Math.max(2, firstPanel);
  }
  spec.takeaways = (outline.takeaways || []).slice(0, 3).map((t, i) => (typeof t === 'string' ? { t, color: COLORS[(i + 2) % COLORS.length] } : t));
  spec.takeawaysBeat = last;
  spec.outro = String(outline.outro || '').slice(0, 55) || undefined;
  for (const key of ['counters', 'compares']) if (!spec[key].length) delete spec[key];
  // "what you'll learn": the chapter map right after the hook line, until the second chapter
  // starts (the hook chapter's own beats) — only when there are enough chapters to map
  if (spec.chapters.length >= 4 && spec.chapters[1].beat >= 3) spec.chapterMap = { beat: 1, until: spec.chapters[1].beat };
  return spec;
}

// which chapters (0-based) a whole-spec check error points at: scene "LABEL" errors by label,
// pacing errors by their beat ranges ("at beats 52–66, 66–76"). [] = not chapter-local.
export function chaptersForErrors(spec, messages) {
  const starts = spec.chapters.map((c) => c.beat);
  const n = spec.beats.length;
  const chapterOf = (b) => { let k = 0; starts.forEach((s, i) => { if (b >= s) k = i; }); return k; };
  const hit = new Set();
  for (const m of messages) {
    const scene = m.match(/^scene "([^"]+)"/);
    if (scene) { const k = spec.chapters.findIndex((c) => c.label === scene[1]); if (k >= 0) hit.add(k); continue; }
    if (/^pacing:/.test(m)) {
      for (const [, a, b] of m.matchAll(/(\d+)–(\d+)/g)) {
        const lo = Number(a), hi = Math.min(Number(b), n - 1);
        for (let k = chapterOf(lo); k <= chapterOf(hi); k++) hit.add(k);
      }
    }
  }
  return [...hit].sort((x, y) => x - y);
}
