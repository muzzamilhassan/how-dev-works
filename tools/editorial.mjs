// Editorial gate — decides whether a raw trend title may become a How Dev Works video.
//
// Why: once the hand-picked list ran out (Nov 2026), auto-pick published other people's
// headlines verbatim — a freeCodeCamp course ad ("…in Our New Course"), a podcast episode
// ("…with Adam Argyle"), first-person posts ("How I built my own OS"), dated news
// ("…in September 2026"), drama ("Dear Coder: … AI FOMO"). The channel's promise is
// "how software actually works", so a title only passes if it reads as OUR explainer:
// explainer-shaped, about a mechanism, third-person, evergreen, not promo or drama.
//
// Deterministic on purpose (no API key, same verdict every run, testable). Hand-picked
// topics (bank `curated: true`, tech-render/specs/topic-ideas.json) are ours already and
// skip the gate — callers decide that; this module only judges a title.
//
//   import { editorialCheck } from './tools/editorial.mjs';
//   editorialCheck('How TCP Actually Works') → { ok: true, reasons: [] }

const RULES = [
  // [reason, test(title) → true when the title FAILS]
  ['too short or too long (12–90 chars)', (t) => t.length < 12 || t.length > 90],
  ['not explainer-shaped (needs how/why/inside/what happens…, "actually works", "explained", "under the hood" or "X vs Y")',
    (t) => !(
      /^(how|why|inside|under the hood|the hidden|what (really |actually )?happens)\b/i.test(t) ||
      /\b(actually works?|really works?|works internally|under the hood|explained)\b/i.test(t) ||
      /\bvs\.?\s/i.test(t)
    )],
  // "How to Fix…", "How To Become a 10x Programmer" — tutorials/self-help, not how-it-works
  ['a how-to tutorial, not a how-it-works explainer', (t) => /^how to\b/i.test(t)],
  // "How fast is the web? Explore billions of…" — headline + call to action, i.e. an ad
  // ("vs." is an abbreviation, not a sentence end: "X vs. Y" stays allowed)
  ['two sentences (headline + pitch)', (t) => /[.?!]\s+[A-Z]/.test(t.replace(/\bvs\./gi, 'vs'))],
  // first person = someone else's story, not our explanation ("How I built…", "How we made…")
  ['first-person (someone else\'s story)', (t) => /\b(I|I'm|I've|I'd|I'll)\b/.test(t) || /\b(my|mine|we|we're|we've|our|ours)\b/i.test(t)],
  ['promo / meta content (course, podcast, episode, launch…)',
    (t) => /\b(course|bootcamp|podcast|episode|ep\.?\s?\d+|interview|webinar|live ?stream|giveaway|sponsor(ed)?|newsletter|hiring|announc\w*|launch(es|ed|ing)?|releas(e|es|ed)|now available|discount|subscribe)\b/i.test(t)],
  // "Front-end fast money with Adam Argyle" — a guest's name is a show, not a mechanism
  ['names a guest ("with First Last")', (t) => /\bwith [A-Z][a-z]+ [A-Z][a-z]+/.test(t)],
  ['dated (year, month or "this week") — not evergreen',
    (t) => /\b(19|20)\d{2}\b/.test(t) || /\b(january|february|march|april|june|july|august|september|october|november|december|this week|today|yesterday)\b/i.test(t)],
  ['drama / clickbait', (t) => /\b(hacked|is dead|died|drama|huge problem|nobody cares|unpopular opinion|rant|hot take|fomo|vibe ?cod\w*|won'?t believe|shocking|insane|destroyed)\b/i.test(t) || /!|\.\.\.|…/.test(t)],
  // a company/team's process or a career topic is culture, not "how software works"
  ['about people or careers, not a mechanism', (t) => /\b(team|teams|founder|ceo|career|salary|job|jobs|resume|layoffs?)\b/i.test(t)],
  ['asks the audience', (t) => /\b(what do you think|should i|thoughts\?)/i.test(t)],
];

export function editorialCheck(title) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  const reasons = RULES.filter(([, fails]) => fails(t)).map(([reason]) => reason);
  return { ok: reasons.length === 0, reasons };
}

// A bank topic is eligible for auto-pick when it is hand-picked, or its title passes.
export function pickable(topic) {
  return Boolean(topic && (topic.curated || editorialCheck(topic.title).ok));
}
