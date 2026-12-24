// YouTube description for a diagram episode, built from the episode itself (pure; no I/O).
//   buildDescription({ spec, beats, endMs, tags }) → string
// spec   = tech-render spec (title, beats[].text, chapters[], takeaways[], outro, hook)
// beats  = rendered timeline [{ startMs, ms, words }] (tools/episode-timeline.mjs)
// endMs  = video length in ms (videoEndMs, or the ffprobe duration)
// tags   = upload tags, only used for one topical hashtag
//
// Two rules shape it:
// - YouTube chapters: first timestamp 00:00, at least 3, each at least 10 s, ascending.
//   Chapters shorter than that are merged into a neighbour; fewer than 3 → no list at all.
// - Not one fixed paragraph: the summary comes from the episode's own opening narration and
//   the section order, headings and bullets vary by spec id (deterministically), so a
//   channel page of these does not read as templated.
// YouTube's own limits: at most 5000 bytes, and no "<" or ">" anywhere (videos.insert
// rejects them with invalidDescription).

export const MAX_DESCRIPTION_BYTES = 5000;
export const MIN_CHAPTER_MS = 10000;
export const BUSINESS_LINE = '📧 Business: muzzamilhassandev@gmail.com';

export function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

// ---------- text helpers
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'into', 'of', 'on', 'or', 'over', 'the', 'to', 'vs', 'via', 'with']);
// always-upper words for labels whose spelling the episode text cannot settle
const KNOWN_ACRONYMS = new Set(['API', 'ACID', 'AEAD', 'AES', 'AWS', 'CDN', 'CI', 'CPU', 'CSS', 'DB', 'DNS', 'GPU', 'HTML', 'HTTP', 'HTTPS',
  'IO', 'IP', 'JS', 'JSON', 'JWT', 'MITM', 'MVCC', 'OS', 'RAM', 'REST', 'RSA', 'SQL', 'SSD', 'SSH', 'SSL', 'TCP', 'TLS', 'UDP', 'UI', 'URL', 'VM', 'WAL']);

// Words the episode writes in capitals (SSH, EXPLAIN, AEAD): counted in the title, narration
// and takeaways — not panel titles, which are all-caps by design.
export function acronymsFrom(spec) {
  const corpus = [spec.title || '', ...(spec.beats || []).map((b) => b.text || ''), ...(spec.takeaways || []).map((t) => t.t || '')].join(' ');
  const upper = new Map(), other = new Map();
  for (const tok of corpus.split(/[^A-Za-z0-9]+/)) {
    if (tok.length < 2 || !/[A-Za-z]/.test(tok)) continue;
    const key = tok.toUpperCase();
    const m = tok === key ? upper : other;
    m.set(key, (m.get(key) || 0) + 1);
  }
  const out = new Set(KNOWN_ACRONYMS);
  for (const [k, n] of upper) if (n >= (other.get(k) || 0)) out.add(k);
  return out;
}

// "THE PROBLEM" → "The Problem", "N+1 QUERIES" → "N+1 Queries", "CHANNELS & RECAP" → "Channels & Recap"
export function titleCase(label, acronyms = KNOWN_ACRONYMS) {
  const words = String(label).trim().split(/\s+/).filter(Boolean);
  return words.map((w, i) => w.split('-').map((part) => {
    const core = part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    if (!core) return part;
    if (/[0-9+#]/.test(part) || acronyms.has(core.toUpperCase())) return part.toUpperCase();
    const low = part.toLowerCase();
    if (i > 0 && SMALL.has(core.toLowerCase())) return low;
    return low.replace(/[a-z]/, (c) => c.toUpperCase());
  }).join('-')).join(' ');
}

// YouTube forbids < and > in descriptions; keep the meaning of common arrows/comparisons
export function sanitize(text) {
  return String(text)
    .replace(/<=>/g, '⇔').replace(/<->/g, '↔').replace(/->/g, '→').replace(/=>/g, '⇒').replace(/<-/g, '←')
    .replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/</g, '‹').replace(/>/g, '›');
}

const sentenceCase = (s) => String(s).trim().replace(/^[a-z]/, (c) => c.toUpperCase());
// "don't search for rows. jump to them." → "Don't search for rows. Jump to them."
const sentencesCase = (s) => sentenceCase(s).replace(/([.!?]\s+)([a-z])/g, (_, p, c) => p + c.toUpperCase());

// narration a viewer would read as a sentence (not "SELECT * FROM orders ...;")
export function isProse(text) {
  const t = String(text || '').trim();
  if (t.length < 20 || /[;{}=*]|\$ /.test(t)) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  const lower = t.replace(/[^a-z]/g, '');
  return letters.length > 0 && lower.length / letters.length >= 0.6;
}

// ---------- summary (from the opening chapter's narration)
const PROMISE = /\b(today|this (video|episode)|let'?s|we('ll| will| are going to)|you('ll| will)|here'?s how|by the end)\b/i;

export function summaryLines(spec) {
  const chapters = spec.chapters || [];
  const openEnd = Math.min(chapters.length > 1 ? chapters[1].beat : 6, 8);
  const opening = (spec.beats || []).slice(0, Math.max(openEnd, 2)).map((b) => (b.text || '').trim()).filter(isProse);
  const promise = opening.find((t) => PROMISE.test(t)) || null;
  const rest = opening.filter((t) => t !== promise);
  return { lead: rest[0] || null, promise, second: rest[1] || null };
}

// ---------- chapters
export function formatTimestamp(ms, withHours = false) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return withHours ? `${h}:${pad(m)}:${pad(s)}` : `${pad(h * 60 + m)}:${pad(s)}`;
}

// [{ ms, label }] that YouTube accepts as chapters, or [] when the episode cannot make 3.
// Times are floored to whole seconds (that is what the timestamp says), first forced to 0.
export function chapterMarks(spec, beats, endMs) {
  const acr = acronymsFrom(spec);
  let marks = (spec.chapters || [])
    .filter((c) => beats[c.beat])
    .map((c) => ({ ms: Math.floor(beats[c.beat].startMs / 1000) * 1000, label: titleCase(c.label, acr) }))
    .sort((a, b) => a.ms - b.ms);
  // same second twice → keep the later label (the earlier chapter has no time of its own)
  marks = marks.filter((m, i) => !(marks[i + 1] && marks[i + 1].ms === m.ms));
  if (!marks.length) return [];
  if (marks[0].ms > 0) {
    // the video opens before the first chapter: that opening joins chapter 1 when short,
    // else it becomes its own "Intro"
    if (marks[0].ms < MIN_CHAPTER_MS) marks[0].ms = 0;
    else marks.unshift({ ms: 0, label: 'Intro' });
  }
  const end = Math.max(endMs || 0, marks[marks.length - 1].ms);
  const len = (i) => (i + 1 < marks.length ? marks[i + 1].ms : end) - marks[i].ms;
  for (;;) {
    const i = marks.findIndex((_, k) => len(k) < MIN_CHAPTER_MS);
    if (i < 0 || marks.length < 2) break;
    if (i === 0) {
      // the 00:00 chapter is too short: it swallows the next one and takes the label of
      // whichever of the two runs longer
      const keep = len(1) > len(0) ? marks[1].label : marks[0].label;
      marks.splice(1, 1);
      marks[0].label = keep;
    } else {
      marks.splice(i, 1); // the previous chapter runs on through it
    }
  }
  return marks.length >= 3 && len(marks.length - 1) >= MIN_CHAPTER_MS ? marks : [];
}

export function chapterLines(marks) {
  const withHours = marks.some((m) => m.ms >= 3600 * 1000);
  return marks.map((m) => formatTimestamp(m.ms, withHours) + ' ' + sanitize(m.label));
}

// ---------- hashtags (YouTube shows the first three above the title: keep it to three)
const CATEGORIES = [
  [/database|sql|query|index|postgres|mysql|lock|transaction/i, '#Databases'],
  [/javascript|\bjs\b|v8|node|typescript|promise|event loop/i, '#JavaScript'],
  [/docker|kubernetes|container|devops|deploy|ci\/cd/i, '#DevOps'],
  [/https|tls|ssl|ssh|encrypt|security|auth|crypto/i, '#Security'],
  [/memory|garbage|ram|heap/i, '#Memory'],
  [/dns|http|network|tcp|url|udp/i, '#Networking'],
];
export function hashtags(spec, tags = []) {
  const acr = acronymsFrom(spec);
  const topicText = [spec.title || '', ...tags].join(' ');
  const out = [];
  const cat = CATEGORIES.find(([re]) => re.test(topicText));
  out.push(cat ? cat[1] : '#Programming');
  for (const t of tags) {
    const words = String(t).trim().split(/\s+/);
    if (!words[0] || words.length > 2 || words.some((w) => !/^[A-Za-z0-9]+$/.test(w))) continue;
    const tag = '#' + words.map((w) => (acr.has(w.toUpperCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join('');
    if (tag.length > 21 || out.some((o) => o.toLowerCase() === tag.toLowerCase())) continue;
    out.push(tag);
    break;
  }
  out.push('#HowDevWorks');
  return out;
}

// ---------- the description
const STYLES = [
  { chapters: 'Chapters', takeaways: 'What to remember', bullet: '•', order: ['summary', 'chapters', 'takeaways', 'outro'] },
  { chapters: 'Timestamps', takeaways: 'Three things this episode makes clear', bullet: '→', order: ['opener', 'takeaways', 'chapters', 'context'] },
  { chapters: 'In this video', takeaways: 'Key takeaways', bullet: '✓', order: ['summary', 'covers', 'chapters', 'takeaways'] },
  { chapters: 'Chapters', takeaways: 'The short version', bullet: '–', order: ['opener', 'outro', 'takeaways', 'chapters'] },
];
const SIGNOFFS = [
  'New deep-dive every week. Subscribe to see the whole machine.',
  'One system, opened up, every week. Subscribe for the next one.',
  'A new system explained every week. Subscribe so you catch the next one.',
];

const joinList = (xs) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

export function descriptionStyle(spec) { return hash(spec.id || spec.title || '') % STYLES.length; }

export function buildDescription({ spec, beats, endMs, tags = [] }) {
  const style = STYLES[descriptionStyle(spec)];
  const { lead, promise, second } = summaryLines(spec);
  const marks = chapterMarks(spec, beats || [], endMs);
  const takeaways = (spec.takeaways || []).map((t) => sentenceCase(t.t || t)).filter(Boolean);
  const outro = spec.outro ? '"' + sentencesCase(spec.outro) + '"' : '';
  const topics = marks.slice(1, -1).map((m) => m.label).filter((l) => !/^(intro|recap|the hook)$/i.test(l)).slice(0, 4);
  const fallbackSummary = sanitize(spec.title || '') + ', explained step by step with animated diagrams.';

  const blocks = {
    // two lines of the episode's own opening: the scene, then what the video promises
    summary: [lead, promise || second].filter(Boolean).join(' ') || fallbackSummary,
    opener: promise || lead || fallbackSummary,
    context: promise ? (lead || '') : (second || ''),
    covers: topics.length >= 2 ? 'We go through ' + joinList(topics.map((t) => t.replace(/^The /, 'the '))) + '.' : '',
    outro,
    chapters: marks.length ? style.chapters + '\n' + chapterLines(marks).join('\n') : '',
    takeaways: takeaways.length ? style.takeaways + '\n' + takeaways.map((t) => style.bullet + ' ' + t).join('\n') : '',
  };
  const footer = SIGNOFFS[hash((spec.id || '') + '/signoff') % SIGNOFFS.length] + '\n\n' + BUSINESS_LINE + '\n\n' + hashtags(spec, tags).join(' ');

  // drop optional blocks (never chapters, never the footer) until it fits YouTube's byte cap
  const optional = ['covers', 'context', 'outro', 'takeaways'];
  let order = style.order.filter((k) => blocks[k]);
  const render = () => sanitize(order.map((k) => blocks[k]).join('\n\n') + '\n\n' + footer) + '\n';
  let text = render();
  for (const k of optional) {
    if (Buffer.byteLength(text, 'utf8') <= MAX_DESCRIPTION_BYTES) break;
    if (order.length > 1 && order.includes(k)) { order = order.filter((o) => o !== k); text = render(); }
  }
  while (Buffer.byteLength(text, 'utf8') > MAX_DESCRIPTION_BYTES) {
    const cut = text.lastIndexOf('\n', text.length - 2);
    text = cut > 0 ? text.slice(0, cut + 1) : Array.from(text).slice(0, -100).join('');
  }
  return text;
}
