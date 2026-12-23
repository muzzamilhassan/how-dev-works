// Episode-script validator — a bad script never reaches a 45-minute render.
//   node check-episode.mjs episodes/sugar.json [more.json ...]   (exit 1 on errors)
// Rules come from the script schema (build-episode.mjs), YouTube's metadata limits and the
// retention research (docs/research/2026-09-28-storytelling-retention-research.md).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Length estimate, calibrated on the Tea episode's real render: 511 words → 183 s timeline
// at ur-PK-AsadNeural -2% ≈ 3.1 spoken words/s. Timeline = speech + 0.7 s per phrase +
// 2.6 s title card + 3.2 s end card + 0.4 s tail (same arithmetic as build-episode.mjs).
const WORDS_PER_SEC = 3.1;
const URDU = /[\u0600-\u06FF]/;
const words = (t) => String(t || '').split(/\s+/).filter(Boolean).length;
const estPhraseSec = (p) => Math.max(words(p.text) / WORDS_PER_SEC + 0.7, 2.4);

function check(file) {
  const errors = [], warns = [];
  let S;
  try { S = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { errors: ['not valid JSON: ' + e.message], warns, info: '' }; }
  const P = Array.isArray(S.phrases) ? S.phrases : [];
  const n = P.length;

  if (!/^[a-z0-9-]+$/.test(S.slug || '')) errors.push('slug: lowercase a-z 0-9 - only');
  else if (S.slug !== path.basename(file, '.json')) warns.push(`slug "${S.slug}" differs from the file name`);
  if (S.rate !== undefined && !/^[+-]\d+%$/.test(S.rate)) errors.push('rate: like "-2%"');
  if (n < 12 || n > 22) errors.push(`phrases: ${n} — need 12-22 (≈ one shot every 8-12 s)`);
  if (!Number.isInteger(S.hookLines) || S.hookLines < 1 || S.hookLines > Math.min(4, n)) errors.push('hookLines: integer 1-4 (the cold open before the title card)');

  // title card + end card
  const tc = S.titleCard;
  if (!tc || typeof tc.headline !== 'string') errors.push('titleCard.headline required');
  else {
    const m = /^clips\/([a-z0-9-]+)\/p(\d{2})\.mp4$/.exec(tc.clip || '');
    if (!m || m[1] !== S.slug || +m[2] < 1 || +m[2] > n) errors.push(`titleCard.clip: "clips/${S.slug}/pNN.mp4" with NN = a phrase number`);
    if (tc.headline.length > 32) errors.push('titleCard.headline: ≤ 32 chars');
  }
  if (!S.endCard || typeof S.endCard.headline !== 'string') errors.push('endCard.headline required');

  // phrases
  let total = 0;
  P.forEach((p, i) => {
    const w = `phrases[${i + 1}]`;
    const nw = words(p.text);
    total += nw;
    if (!p.text || !URDU.test(p.text)) errors.push(`${w}: text must be Urdu`);
    if (nw > 48) warns.push(`${w}: ${nw} words — long phrases hold one shot too long; split it`);
    if (nw < 6) warns.push(`${w}: only ${nw} words`);
    if (typeof p.q !== 'string' || !/^[\x20-\x7E]+$/.test(p.q) || words(p.q) < 2 || words(p.q) > 8) errors.push(`${w}.q: 2-8 English words (Pexels/Pixabay search)`);
    for (const k of ['era', 'headline']) {
      if (p[k] === undefined) continue;
      if (typeof p[k] !== 'string' || !p[k].trim() || p[k].length > 32) errors.push(`${w}.${k}: 1-32 chars`);
      else if (p[k] !== p[k].toUpperCase()) warns.push(`${w}.${k}: on-screen cards are UPPERCASE`);
    }
    if (p.zoom !== undefined && p.zoom !== 1 && p.zoom !== -1) errors.push(`${w}.zoom: 1 or -1`);
  });
  // retention rules: no greeting in the cold open, no subscribe-begging, end on the next loop
  if (P[0] && /(السلام|خوش آمدید|آج ہم .{0,20}بات کریں گے|ناظرین)/.test(P[0].text)) errors.push('phrases[1]: cold open must be the hook, not a greeting/intro');
  P.forEach((p, i) => { if (/سبسکرائب|بیل آئیکن|لائک کریں/.test(p.text || '')) warns.push(`phrases[${i + 1}]: subscribe/like begging — the end screen asks, the script doesn't`); });
  if (n && !/اگلی مہر بند کہانی/.test(P[n - 1].text)) warns.push('last phrase: tease the next episode ("اگلی مہر بند کہانی ...") + one comment question');
  if (total < 300 || total > 600) warns.push(`total ${total} words — episodes run ~400-520 (≈ 2:30-3:10)`);

  // YouTube metadata (title ≤ 100, desc ≤ 5000, tags ≤ 500 chars total)
  const yt = S.yt || {};
  if (typeof yt.title !== 'string' || !yt.title.length || yt.title.length > 100) errors.push('yt.title: 1-100 chars');
  else if (!/ — /.test(yt.title) || !/#history/.test(yt.title)) warns.push('yt.title: title law is "<English keyword> — <Urdu hook> | #history"');
  if (typeof yt.desc !== 'string' || !yt.desc.length || yt.desc.length > 5000) errors.push('yt.desc: 1-5000 chars');
  if (!Array.isArray(yt.tags) || yt.tags.length < 5 || yt.tags.length > 20) errors.push('yt.tags: 5-20 tags');
  else if (yt.tags.join(',').length > 500) errors.push(`yt.tags: ${yt.tags.join(',').length} chars — YouTube allows 500`);

  // shorts — phrase spans timed from the real TTS (legacy start/end still accepted)
  const shorts = Array.isArray(S.shorts) ? S.shorts : [];
  if (shorts.length < 1 || shorts.length > 3) errors.push('shorts: 1-3 promo shorts');
  shorts.forEach((sh, i) => {
    const w = `shorts[${i}]`;
    if (Array.isArray(sh.phrases)) {
      const [a, b] = sh.phrases;
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > n || a > b) errors.push(`${w}.phrases: [from, to] within 1-${n}`);
      else {
        const sec = P.slice(a - 1, b).reduce((s, p) => s + estPhraseSec(p), 0);
        if (sec < 15 || sec > 60) warns.push(`${w}: ~${Math.round(sec)}s estimated — promo shorts run 15-60 s`);
      }
    } else if (!(typeof sh.start === 'number' && typeof sh.end === 'number' && sh.end > sh.start)) {
      errors.push(`${w}: give phrases [from, to] (or legacy start/end seconds)`);
    }
    if (typeof sh.title !== 'string' || !sh.title.length || sh.title.length > 100) errors.push(`${w}.title: 1-100 chars`);
    if (typeof sh.tags !== 'string' || sh.tags.length > 500) errors.push(`${w}.tags: comma string ≤ 500 chars`);
  });

  const est = P.reduce((s, p) => s + estPhraseSec(p), 0) + (S.titleCard ? 2.6 : 0) + (S.endCard ? 3.2 : 0) + 0.4;
  if (est < 120 || est > 240) warns.push(`estimated ${Math.round(est)}s — aim for 150-200 s`);
  const info = `${n} phrases, ${total} words, est. ~${Math.floor(est / 60)}:${String(Math.round(est % 60)).padStart(2, '0')}`;
  return { errors, warns, info };
}

const files = process.argv.slice(2);
if (!files.length) { console.error('usage: node check-episode.mjs episodes/<slug>.json [...]'); process.exit(1); }
let bad = 0;
for (const f of files) {
  const file = fs.existsSync(f) ? f : path.resolve(HERE, f); // works from repo root or urdu-render/
  const { errors, warns, info } = check(file);
  for (const w of warns) console.log(`[episode] ${path.basename(f)} WARN: ${w}`);
  for (const e of errors) console.error(`[episode] ${path.basename(f)} ERROR: ${e}`);
  console.log(`[episode] ${path.basename(f)}: ${errors.length ? 'FAIL' : 'OK'} (${info}${warns.length ? ', ' + warns.length + ' warning(s)' : ''})`);
  if (errors.length) bad++;
}
process.exit(bad ? 1 : 0);
