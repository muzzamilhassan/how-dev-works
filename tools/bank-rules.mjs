// Topic-bank rules shared by the side-effecting lane scripts, extracted so they can be
// tested without network, tokens or the filesystem (tools/bank-rules.test.mjs).
// Pure functions only: no I/O, no logging — callers keep their own logs and alerts.
//
//   tools/trend-radar.mjs → isExpiredWave   (daily prune)
//   publish.mjs           → rankLongCandidates (long-video auto-pick order)
//   publish-short.mjs     → pickShortTopic  (promo / fallback pick)
//   publish-diagram.mjs   → alreadyUploaded (diagram-lane dedupe against the upload ledger)
import { pickable } from './editorial.mjs';

// An OPEN wave past its expiry is dropped by the radar. Only open ones: a used/rejected
// topic is a dedupe tombstone and must stay forever — dropping it let the topic brain
// re-add the same article as 'new' and Publish upload it a second time.
export function isExpiredWave(t, now = new Date()) {
  return Boolean(t.wave && t.status === 'new' && t.expires && new Date(t.expires) < now);
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

// Words that frame a title without naming its subject: "How HTTPS Actually Works" and
// "How HTTPS Works" are the same video. Subject = what is left, as a sorted set.
const FILLER = new Set(('how what why when where which who does do did is are was were the a an of to in on at for '
  + 'and or with from by your my our you we it its this that really actually works work working explained explain '
  + 'happens happen inside behind scenes under hood guide intro introduction understanding deep dive').split(' '));
export function subjectWords(title) {
  return [...new Set(norm(title).replace(/[^a-z0-9+#. ]/g, ' ').split(' ')
    .map((w) => w.replace(/^\.+|\.+$/g, '')).filter((w) => w && !FILLER.has(w)))].sort();
}

// The upload already in the ledger that covers this topic (same title, or the same subject
// words), else null. Conservative on purpose: "How DNS Actually Works" and "How DNS Finds a
// Website in Milliseconds" are different angles and both stay allowed.
export function alreadyUploaded(topic, uploads) {
  const n = norm(topic);
  const s = subjectWords(topic).join(' ');
  if (!n) return null;
  return (uploads || []).find((u) => [u.topic, u.title].some((x) => x && (norm(x) === n || (s && subjectWords(x).join(' ') === s)))) || null;
}

// Open bank topics in auto-pick order for the long lane: fresh (unexpired) waves outrank
// curated outrank regular, then score. Topics already in the upload ledger are excluded —
// the ledger is the source of truth even if a bank tombstone was lost. The editorial gate
// is NOT applied here: publish.mjs logs every skipped title, then takes the first pickable.
export function rankLongCandidates(topics, uploads, now = Date.now()) {
  const waveRank = (t) => (t.wave && (!t.expires || new Date(t.expires) > now) ? 1 : 0);
  return (topics || []).filter(t => t.status === 'new' && !alreadyUploaded(t.title, uploads))
    .sort((a, b) => waveRank(b) - waveRank(a)
      || (b.curated ? 1 : 0) - (a.curated ? 1 : 0)
      || b.score - a.score);
}

// Shorts topic: explicit input wins; else promo the most recent PUBLISHED long video that
// has no short yet. (Sorting the bank's `used` topics by addedAt repeatedly returned the
// same one — HTTPS got promoted four times before this dedupe.) When every long already
// has its promo, fall back to a fresh bank idea that has not had a short yet and passes the
// editorial gate (shorts never mark bank topics used, so without this check the same top
// idea got a new short every run: "No more tech debt" went up 5 times). null = nothing.
export function pickShortTopic(bank, explicit, longUploads, promotedTopics) {
  if (explicit) return explicit;
  const recent = [...(longUploads || [])]
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const u of recent) {
    const t = u.topic || u.title;
    if (t && !promotedTopics.has(t)) return t;
  }
  const idea = bank.topics.filter(t => t.status === 'new' && !promotedTopics.has(t.title) && pickable(t))
    .sort((a, b) => (b.curated ? 1 : 0) - (a.curated ? 1 : 0) || b.score - a.score)[0];
  return idea ? idea.title : null;
}
