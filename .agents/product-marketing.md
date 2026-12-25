# Product Marketing Context

**Document version:** v1
**Last updated:** 2026-12-25

Read by the marketing skills in `.claude/skills` (copywriting, content-strategy, marketing-psychology).
Built from repo facts: BRANDING.md, README.md, tech-render/write-spec.mjs (house law),
tech-render/voice-rules.mjs, state/published.json and research_notes/. Anything unknown is marked
`[NEED: …]`: fill it in rather than let a skill guess.

## Product Overview
**One-liner:** How software actually works: animated deep-dives into the systems developers use every day.
**What it does:** A YouTube channel (How Dev Works, @HowDevWorks) that opens up one system per video (a database index, a lock, SSH, TCP) and shows the mechanism step by step as animated dark-mode diagrams with narration.
**Product category:** Educational tech explainer channel (YouTube, category Education 27).
**Product type:** Long-form videos (house law: at least 300 s, written for 7–9 min; branding says 8–12 min) published Tue/Fri 23:30 UTC (19:30 ET), plus vertical Shorts Mon/Wed/Sat.
**Business model:** YouTube Partner Program ad revenue, US-primetime slots for US CPMs (country set to US). Business contact in the channel description. [NEED: sponsorship / course / other revenue plans, if any]

## Target Audience
**Target companies:** n/a (consumer channel)
**Decision-makers:** The viewer.
**Primary use case:** Understand what happens under the hood of a tool they already use, well enough to debug it or explain it.
**Jobs to be done:**
- Fill gaps a junior developer was never taught (why is my query slow, what a lock actually does).
- Give a senior developer the full picture of a system they use but never looked inside.
- Prepare for interviews and system-design conversations. [NEED: confirm from comments/analytics]
**Use cases:**
- Watching a deep-dive after hitting a real problem (slow query, lock wait, connection limits).
- Binge-learning one area through a playlist (Databases & Backend, Networking Explained).

## Personas
B2C channel: no buying committee. The two viewer types from BRANDING.md:
| Persona | Cares about | Challenge | Value we promise |
|---------|-------------|-----------|------------------|
| Junior dev filling the gaps | Understanding, not memorising | Docs assume knowledge they lack | See the machine, step by step, in plain words |
| Senior who wants the full picture | Accuracy, depth, no padding | Most videos are shallow or hype | Real mechanisms, real numbers, no fluff |

## Problems & Pain Points
**Core problem:** Developers use databases, networks and tools daily without a mental model of how they work inside, so problems feel like magic.
**Why alternatives fall short:**
- Docs and textbooks are accurate but abstract and slow to read.
- Many YouTube explainers chase news or hype and expire quickly.
- Talking-head videos describe a mechanism instead of showing it.
**What it costs them:** Hours lost debugging (slow queries, lock waits, timeouts) and weak answers in design discussions and interviews.
**Emotional tension:** Feeling like an impostor who uses tools they don't really understand.

## Competitive Landscape
From research_notes/Video animation improvement research/explainer_channels.md:
**Direct:** ByteByteGo (system-design animations: tech icons, flowing connectors, step-by-step reveals) — falls short because [NEED: your view; the research only documents its look].
**Direct:** Fireship (fast, meme-heavy, stock assets) — falls short because it's built for speed and entertainment, not depth.
**Secondary:** 3Blue1Brown, Reducible (Manim, math/CS) — not about everyday developer tools.
**Indirect:** Official docs, blog posts, database textbooks — accurate but static and abstract.

## Differentiation
**Key differentiators:**
- One system per video, explained as a mechanism you can watch, not a list of facts.
- Evergreen topics, not news: "these videos don't expire".
- Calm and visual: dark-mode diagrams, one idea on screen at a time.
- Current long-form focus: database and SQL internals (write-spec.mjs house law; the topic-ideas queue is all databases).
**How we do it differently:** Each episode is a diagram spec: cards, arrows that carry requests, status pills and real commands on screen, timed to the narration word by word.
**Why that's better:** You see the request travel, the lock wait, the index lookup, so the mental model sticks.
**Why customers choose us:** [NEED: from comments and returning-viewer data]

## Objections
| Objection | Response |
|-----------|----------|
| "AI voice, AI script: this is slop" | Every script is checked for code read aloud, pacing and AI-script tells before render; the claims are concrete and technically checked. [NEED: decide whether to state the tooling openly] |
| "I can just read the docs" | Watch once to get the mental model, then the docs make sense. |
| "Too basic for me" | Each video goes inside the mechanism: pages, locks, round trips, real numbers. |

**Anti-persona:** Viewers who want news, framework drama, hot takes or "learn X in 10 minutes" tutorials.

## Switching Dynamics
**Push:** Abstract docs, shallow or hype-driven videos, a real problem they couldn't explain.
**Pull:** Seeing the system move; a calm channel that respects their time.
**Habit:** Their usual creators and newsletters.
**Anxiety:** "Will this be accurate, or AI filler?"

## Customer Language
**How they describe the problem:**
- [NEED: verbatim phrases from YouTube comments, e.g. "finally understood …"]
**How they describe us:**
- [NEED: verbatim, from comments]
**Words to use:** under the hood, how X actually works, the whole machine, step by step, what really happens when.
**Words to avoid:** hype and AI-script words (delve, crucial, robust, seamless, game-changer, revolutionary, incredibly, "let's dive in", "imagine") — enforced in tech-render/voice-rules.mjs and check-spec's voice lint.
**Glossary:**
| Term | Meaning |
|------|---------|
| Deep-dive | One long-form video on one system |
| Wave topic | A trending subject (trend radar) explained through its evergreen mechanism |
| Spec | The JSON script of a diagram episode (narration, panels, arrows) |

## Brand Values
**1. Honest: no hype, no fluff.**
Say what the mechanism does, with real numbers; no "game-changing", no clickbait.
*Costs us:* Titles that would get more clicks with exaggeration.

**2. Evergreen over news.**
Topics that stay true for years.
*Costs us:* The short traffic spikes of news coverage (wave topics take the attention but still teach the evergreen machine).

**3. Show, don't tell.**
Every idea is on screen as it is spoken.
*Costs us:* Production complexity: every episode needs a diagram, not just narration.

**Where each one is enforced:**
1. tech-render/voice-rules.mjs + check-spec.mjs voice lint (hype words, staged setups).
2. write-spec.mjs house law ("evergreen, no framework versions, no news").
3. check-spec.mjs pacing and coverage rules (something new on screen at least every 8 beats).

## Brand Voice
| Attribute | Means | Doesn't mean | Example line |
|-----------|-------|--------------|--------------|
| Calm | Steady pace, one idea per sentence | Boring or slow | "Without an index, the database scans the whole table." |
| Visual | The narration names what appears on screen | Describing what we could show | "A lookup starts at the root page, and takes exactly one branch." |
| Honest | Real numbers, real commands | Hedging everything | "A billion rows. Depth four." |
| Plain | Words a junior dev knows, terms explained once | Dumbed down | "You ask the database how many orders are still pending." |

**Tone by context:**
- Video narration: an engineer explaining to a colleague.
- Titles: the brand pattern "How X Actually Works", or a concrete question ("Why Is My Query Slow?").
- Descriptions: what the video shows, chapters, no hype.
- Social / Shorts: one surprising fact, then the payoff from the long video.
**Terms we own:** "How X Actually Works" title pattern; "Software, explained." (banner tagline); "the whole machine".
**Never use (and why):** Hype words and AI-script tells, because viewers who spot them doubt the facts around them, and YouTube's "inauthentic content" policy (2025-07-15) can demonetise a whole channel that looks mass-produced.

## Proof Points
**Metrics:** 28 long-form and 39 Shorts upload records in state/ as of 2026-12-25. [NEED: subscribers, views, average view duration, CTR from YouTube Studio]
**Customers:** n/a
**Testimonials:**
> [NEED: best viewer comments, verbatim] — [who]
**Value themes:**
| Theme | Proof |
|-------|-------|
| Depth | Real commands and numbers on screen in every episode |
| Evergreen | Topic bank and house law exclude news and framework versions |

## Goals
**Business goal:** Grow to YouTube Partner Program monetisation and a steady audience of developers. [NEED: target subscribers / date]
**Conversion action:** Subscribe; watch the next deep-dive (end screens, playlists).
**Current metrics:** [NEED: from YouTube Studio]

## Learnings
*Decisions and tested lessons. Newest first. Keep it to about 20 active entries.*
| Date | Learning | Evidence | Applies to | Status |
|------|----------|----------|------------|--------|
| 2026-12-25 | Some uploads used raw trend headlines as titles ("Learn How to Design Software Systems Like a Senior Engineer in Our New Course", "How I built my own OS" twice, "No more tech debt"). Titles must follow the brand pattern; never reuse a source headline. | state/published.json, Dec 4–22 uploads | titles, topic picks | open: review those videos |
| 2026-12-25 | Narration voice rules and a voice lint added; the AI script must avoid hype words and staged setups, and say code in plain words. | tech-render/voice-rules.mjs, check-spec.mjs; test run 51751573533 | scripts | active |
| 2026-12-25 | Positioning question: branding says broad "how software works" (JS, Git, networks, databases), but the long-form lane is now databases/SQL only. | BRANDING.md vs write-spec.mjs house law | positioning, topics | open: owner decision |

## Changelog
*Newest first. One line per revision: what changed and why.*
- v1 (2026-12-25) — Initial context from repo facts; metrics, testimonials and customer language marked [NEED].
