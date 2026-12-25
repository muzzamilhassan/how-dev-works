// Narration voice rules for every LLM call that writes words the viewer hears or reads.
// Distilled from three skills in .claude/skills (read 2026-12-25): humanizer (blader/humanizer
// 5.0.2, Wikipedia "Signs of AI writing"), copywriting + marketing-psychology
// (coreyhaines31/marketingskills). The pipeline runs on GitHub Actions with Groq/Gemini/
// Cloudflare, where skills never load, so the rules ride in the prompt instead.
// Keep it short: it is sent with every whole-spec, outline and chapter request.

export const VOICE_RULES = `
NARRATION VOICE (an engineer explaining to a colleague, never an AI-sounding script):
- Say it straight. No staged contrasts ("it's not X, it's Y", "not just X but Y") unless viewers really believe X.
- No setups or reveals: "here's the thing", "here's the catch", "the secret", "spoiler", "but wait", "the result? ...", "the answer: ...". State the result.
- No moral after a point: "that's the power of X", "and that changes everything", "let that sink in", "this is why X matters", "simple, right?". The next beat moves the story on.
- No hype or filler words: delve, crucial, robust, seamless, leverage, landscape, tapestry, testament, pivotal, unlock, supercharge, game-changer, revolutionary, incredibly, truly, magic. Give the number instead ("2 ms", "4 pages", "a billion rows").
- A list of three only when there are three real things. At most one dramatic fragment per chapter ("Row, by row, by row.").
- Vary sentence length; never start three beats in a row with the same word.
- Talk to "you" in words a junior developer knows; explain each term the first time it is said.
- HOOK (beats 0-2): open a question the viewer wants answered: a surprising number, a failure they have hit, or a thing they use daily but never looked inside. Promise only what the episode shows, and pay it off before the recap.
- On-screen words (headlines, takeaways, outro) follow the same rules: specific, no slogans.`;

// one-line version for small follow-up requests (extend, repair)
export const VOICE_SHORT = 'Voice: an engineer talking to a colleague. Plain words and concrete detail; no "here\'s the thing" setups, no "not X but Y" contrasts, no moral one-liners, no hype words (crucial, robust, seamless, delve, unlock).';
