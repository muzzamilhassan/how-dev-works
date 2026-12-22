# TheCloudXBerry — Deep Audit (format, motion, audio, cadence)

Date: 2026-12-22 · Builds on: `2026-09-26-cloudxberry-animation-dissection.md` (Sept: 2 videos),
`2026-09-26-audio-synced-animations-research.md`, `2026-10-04-diagram-channel-automation-research.md`.

**Method (all primary = the channel itself):**
- Full catalogue metadata via `yt-dlp --flat-playlist -J` on `/videos` (201 long-form) and `/shorts` (346 Shorts),
  plus `--extractor-args youtubetab:approximate_date` for upload months; channel About page HTML (curl).
- Full per-video metadata (exact upload date, likes, chapters, description, tags) for the 16 newest uploads.
- **4 videos downloaded at 720p** and analysed with ffmpeg (scene-cut detection, headline-band change detection,
  whole-frame motion statistics, colour histograms, silencedetect, ebur128, spectrograms) + YouTube auto-captions:
  - `VLlPJOjxvGQ` NVIDIA CUDA Explained in 100 Seconds (3:23, 2026-12-19, 5.5K views) — dark theme
  - `x2lbB2lGqAo` I Wish I Knew These 15 API Best Practices… (14:48, 2026-12-10, 21.9K) — light theme
  - `NWOsfd8pnQY` API Security Laws of Senior Backend Developer (29:00, 2026-12-13, 32.4K) — light theme
  - `7uTGxYXR2ZU` Give Me 27 Minutes, I'll Make Backend System Design Click Forever (27:29, 2026-12-18, 22.5K)
- **Storyboard frames** (YouTube's own 320×180 preview sprites, ~1 frame / 2–5 s) for 6 more, incl. the oldest
  video and the biggest hits: `txE9MO7Vwl4` (oldest, Jan 2026), `qvjRcZcW8CY` (LINUX, 1.5M), `7yNvsFrwpp0`
  (MCP vs API, 779K), `mZ27vUoOEB0` (Backend Ecosystem, 702K), `JcYMtYbNUhU` (7 Coding Laws), `TR0RU2pmMeA`.
- 24 thumbnails from `i.ytimg.com/vi/<id>/hqdefault.jpg` (top-12 by views + 12 most recent).

**What could NOT be fetched (stated plainly):** after ~20 requests YouTube started answering
"Sign in to confirm you're not a bot" / HTTP 429 to this machine, so: (a) older hits could not be downloaded as
video/audio — only storyboard frames, so their *audio* and fine motion are unanalysed; (b) exact upload dates exist
only for the 16 newest videos — older dates are YouTube's relative "N months ago" (month precision, marked ≈);
(c) Shorts view counts and durations were not returned by the flat listing; (d) watch pages (needed to read the
"Altered or synthetic content" disclosure and the "related videos" sidebar) returned 429. Timestamps for
storyboard-only videos are approximate (±3 s).

Notation: **[M]** = measured from the files; **[O]** = observed by eye in extracted frames; **[I]** = inference.

---

## 0. Executive summary — what makes this format work

1. **One fictional product carries the whole video** — "CxB Cart" / "api.cxbcart.com" / "CxB Shop", a persona
   "Maya", "Order 8812" recur across videos, so every abstract rule is shown happening to the same store. [O]
2. **Headline = the narration's thesis, re-stated every 11–17 s** in heavy geometric sans, one keyword tinted
   purple; 3.2–5.3 headline swaps/min measured. [M]
3. **The diagram is never still**: median static stretch 0.5–0.75 s, 90th-percentile ≤ 2.5 s; 31–43 motion
   onsets per minute — yet almost **no hard cuts** (0–1 per video in 3 of 4). [M]
4. **Things *happen* instead of being labelled**: requests fly, server logs print, an order is duplicated, a
   counter ticks, a check-list turns VALID row by row — simulated systems, not static diagrams. [O]
5. **Long, chaptered, "complete" promise packaging**: "I Bet Nobody Has Ever Explained X Like This", "Give Me
   27 Minutes…", "N Laws of Senior …", "[FREE] Full Course" — the >1 h and "I Bet Nobody" buckets have the highest
   median views (106K each). [M]
6. **Dense, flat narration at ~150 wpm with no music and no SFX** — sentence clips separated by ~0.5 s of digital
   silence; the voice is the only audio. [M]
7. **Volume**: ~1 long-form per day since Aug 2026 (27–36/month) plus 346 Shorts; the long-form median length
   grew from ~5 min (Jan–Sep) to ~15–19 min (Nov–Dec). [M]
8. **Dark, diagram-heavy thumbnails with 2–5 words** in all-caps two-tone type and big brand logos; 0 faces in
   24 sampled. [O]
9. **A recurring self-promo mid-roll at ~0:22–0:46** for their own e-book store (CxB Academy) — the identical audio
   clip is reused across videos (envelope correlation 0.995). [M]
10. **Two visual themes now**: the Sept-documented black/neon theme (still used, e.g. CUDA, MCP vs API) and a newer
    white "product-UI" theme with left-aligned headline + chapter progress pill (all three long-forms sampled from
    Dec). [O]

---

## 1. Channel snapshot

| Field | Value | Source |
|---|---|---|
| Name / handle | Cloud X Berry · @TheCloudXBerry · `UCa4bTXWVuhtMJh6bQXAK38A` | About page |
| Subscribers | **128K** | About page `subscriberCountText` |
| Total views | 13,199,356 | About page |
| Video count | 550 (201 long-form in `/videos`, 346 in `/shorts`, remainder not listed) | About page + flat lists |
| Joined | Jun 27, 2025 · country: India | About page |
| Self-description | "We are a **team** of technology professionals…" — lists OS/CS, networking, backend, databases, cloud, DevOps, security, AI, system design, interviews | About page |
| Monetisation links | Udemy course "The Complete Backend System Design Guide" (referral link); e-book store cxbacademy.com ($4.99–$14.99 PDFs, seen on screen at x2lb 0:30–0:39) | About page; video descriptions; frames |
| First long-form | ≈ Jan 2026 ("Every GitHub Concept Explained in 2 Minutes", 2:21) | approximate-date flat list |
| First Shorts | earlier than long-form (oldest Shorts are 2025-style AI-news items: "Google's Doppl…", "What is Notebook LM?") | `/shorts` list order |

**Long-form cadence and performance by month** [M] (dates ≈ month precision; Dec is partial to the 22nd):

| Month | Uploads | Median length | Median views | Max views |
|---|---|---|---|---|
| 2026-01 | 2 | 3:00 | 3.6K | 4.4K |
| 2026-02 | 5 | 4:16 | 2.1K | 5.8K |
| 2026-03 | 5 | 6:23 | 31K | 276K |
| 2026-04 | 9 | 6:01 | 4.2K | 6.9K |
| 2026-05 | 7 | 5:03 | 2.6K | 65K |
| 2026-06 | 8 | 5:29 | 1.5K | 84K |
| 2026-07 | 9 | 4:46 | 2.4K | 6.5K |
| 2026-08 | 29 | 5:10 | 10K | 1.5M |
| 2026-09 | 33 | 5:18 | 12K | 478K |
| 2026-10 | 31 | 8:36 | 44K | 808K |
| 2026-11 | 36 | 14:53 | 30K | 262K |
| 2026-12 | 27 | 19:21 | 19K | 91K |

Reading: a slow 7-month ramp at ~2/week, then an inflection in Aug 2026 (the LINUX video, 1.5M) after which they
went to ~daily uploads and steadily lengthened videos. The 16 newest videos have exact dates: an upload on
**16 of the 18 days** between Dec 5 and Dec 22 (no upload on Dec 14 and 21). [M]

**Top 10 long-form by views** (view counts from the flat list fetched 2026-12-22):

| # | Title | Views | Length | Date |
|---|---|---|---|---|
| 1 | LINUX isn't Hard Once You Understand This (File Directories) | 1.5M | 7:49 | Jul 28, 2026 (read off the channel's own screen capture at x2lb 0:42) |
| 2 | I Bet Nobody Has Ever Explained the Networking Topics Like This Before | 807K | 25:36 | ≈ Oct 2026 |
| 3 | MCP vs API Explained: Do We Still Need API After MCP? | 779K | 6:42 | ≈ Aug 2026 |
| 4 | I Bet Nobody Has Ever Explained the Backend Ecosystem Like This Before | 702K | 12:42 | ≈ Oct 2026 |
| 5 | I Wish Someone Explained Programming to Me Like This | 532K | 20:37 | ≈ Oct 2026 |
| 6 | AI Engineer Full Course in 3 Hours [FREE] | 498K | 2:53:55 | ≈ Oct 2026 |
| 7 | 7 Coding Laws of Senior Developer | 478K | 5:39 | ≈ Sep 2026 |
| 8 | 8 API Laws of Senior Backend Developer | 346K | 9:19 | ≈ Sep 2026 |
| 9 | Every API Authentication Method Explained (Don't Choose the Wrong One) | 276K | 6:33 | ≈ Mar 2026 |
| 10 | NCM Just Killed LLM: This Time, It Might Be for Real | 273K | 14:29 | ≈ Oct 2026 |

Change since the Sept doc: "8 API Laws" went 270K → 346K and "Auto Increment vs UUID" 106K → 128K; neither is the
top video any more. Catalogue-wide: median 14K views, mean 61K, total 12.3M across the 201 long-forms — a classic
hit-driven distribution (top 10 ≈ 6.2M = 50% of long-form views). [M]

**Views by length** [M]: <5 min n=49, median 6.5K · 5–10 min n=84, 9.8K · 10–20 min n=39, **33K** ·
20–30 min n=19, 28K · >1 h ("full course") n=9, **106K**. Longer videos have done better on this channel.

**Shorts** [M/O]: 346 Shorts (more than the long-forms). 266/346 titles carry hashtags, 33 emoji; 49 are
"vs / war / battle / race / comparison / challenge" (e.g. "The Database War that changed Tech Industry🔥😱",
"Black hole simulation using #claude #chatgpt #grok #gemini"); 23 "Explained (in 60 seconds / Plain English)".
Recent Shorts are short explainers ("NGINX Explained in Plain English", "What Exactly is an API?"). The
100-second long-form (CUDA) begins "Now that we've seen how NVIDIA's hardware evolved…" — i.e. it is a segment cut
out of a longer piece [O: transcript 0:00]. Shorts view counts were not available (see Method).

---

## 2. Title + thumbnail patterns (counted)

**Title formulas across the 201 long-forms** [M] (a title can hit several rows):

| Formula (regex family) | n | Median views | Best |
|---|---|---|---|
| Full course / "[FREE]" / "N Hours" / crash course | 11 | **91K** | 498K |
| "I Bet Nobody Has Ever Explained X Like This (Before)" | 9 | **106K** | 807K |
| "… Ecosystem Explained" | 15 | 56K | 702K |
| "The Most Confused Topic Finally Makes Sense" (X vs Y) | 8 | 46K | 180K |
| "N <X> Laws of Senior …" | 8 | 35K | 478K |
| Senior / career / interview framing | 20 | 27.5K | 478K |
| "X vs Y" | 14 | 27K | 779K |
| Number-led listicle ("10 …", "Top 10 …") | 32 | 20.5K | 478K |
| "Will Finally Make Sense" / "isn't Hard Once You Understand" / "Wish Someone Explained" / "Click Forever" | 36 | 19K | 1.5M |
| Contains "Explained" | 75 | 15K | 807K |
| AI/LLM topic words | 42 | 13K | 779K |
| "Explained in N Minutes/Seconds" | 33 | **7.5K** | 93K |

Takeaways: the *promise of completeness or of finally understanding* ("I Bet Nobody…", "Full Course", "Ecosystem")
out-earns the *promise of brevity* ("in N minutes"), which is the weakest family. Several title shapes are
borrowed from other channels' signatures ("… in 100 Seconds" = Fireship's series name; "Laws of …" is also used
by Kantan Coding) — see §10.

**Thumbnails — 24 sampled (top-12 by views + 12 most recent)** [O]:

| Trait | Count /24 |
|---|---|
| Near-black background (often faint grid/glow) | 24 |
| Human face | **0** (one product photo with a hand: "LOCAL AI" Mac mini) |
| All-caps heavy sans headline, two-tone (white + green/purple/red/yellow) | 23 |
| ≤ 5 words of text | 20 |
| Big brand/tech logos or icon tiles as the hero (Tux, NVIDIA, PHP elephant, MCP/API tiles, symbol tiles `{ } => &&`) | 15 |
| **The whole diagram as the thumbnail** (Networking, Backend, TypeScript ecosystems, 20 system-design concepts, API-security 6-panel, LINUX dir map) | 6 |
| "VS" comparison layout | 2 (MCP VS API; AUTO-INCREMENT VS UUID) |
| Neon/glow outlined tiles | ~14 |

Examples: "7 CODING HABITS → THAT MAKE YOU A SENIOR DEVELOPER" (row of seven glowing symbol tiles);
"8 API RULES" (tiles `GET /v2 ?= { } :id 200 =>`); "~~LLM~~ NCM" (strike-through); "100 SECONDS OF CUDA"
(NVIDIA logo → green grid). Note the thumbnails are **all dark even when the video is in the light theme**
(x2lb, NWOs, 7uTG). Thumbnail text often differs from the title (title = curiosity sentence; thumb = 2–4-word
noun phrase). Thumbnail URLs are listed in §11.

---

## 3. Script / narration structure

**Hook (first 15–25 s)** — transcripts [M: auto-captions]:
- x2lb 0:00: definition first ("An API is how one piece of software asks another…"), then **scope + running
  example** ("we'll follow CxB Cart and look at 15 API best practices…"), then "Let's get started." (0:22).
- NWOs 0:00: **framing question** ("the server needs to answer two questions. Who or what is making this
  request? And what is this caller allowed to do?"), then a misconception ("Some names that are often grouped
  together, such as OAuth, JWT and API keys, solve different parts of the problem"), then the promise ("we'll
  build a clear map of the major methods").
- 7uTG 0:00: **status/identity hook** ("Senior backend engineering means thinking beyond whether the code works
  when everything is healthy"), then scope ("20 system design concepts using one familiar example, an online
  store").
- LINUX (storyboard, ≈0:00–0:35): question cards "Why is everything inside a single slash?", "Where is the C
  drive?", "Why does Linux seem so different?", then an explicit **3-item promise list** "In the next few
  minutes, you'll understand: 1 How Linux organizes everything · 2 What each major directory is used for · 3 How
  to remember them forever". [O]
- CUDA: no hook — opens mid-story (it is a cut-down segment). [M]

No "hey guys", no channel intro, no on-camera persona; the first sentence is always content.

**Mid-roll self-promo (~0:22–0:46)**: "Before we continue with the video, a quick note. CxB Academy is our learning
platform… explore CxB Academy using the link in the description or pinned comment. Now, let's get back to it."
Present in x2lb (0:22–0:45), 7uTG (0:24–0:46), NWOs (ends 1:48). Visually: a "Before we continue" card, the CxB
Academy logo, a screen capture of cxbacademy.com and of their own YouTube watch page (x2lb 0:24–0:44). The audio
envelope of this segment in x2lb (≈0:25) and 7uTG (0:26) correlates at **0.995** over 16 s vs **0.37** for a
control window → the same recording is pasted into each video. [M] (YouTube's auto-captions transcribe the brand
as "ByteByteGo Academy" in 7uTG — an ASR error, not what is said.)

**Body shape**: numbered chapters announced aloud ("Number one, design the API around what people need to do")
that match the description's chapter list one-to-one (x2lb: 14 chapters; NWOs: 19; 7uTG: 20 numbered). Chapter
length ≈ 50–110 s. Inside a chapter, each paragraph = one on-screen headline (11–17 s), and each sentence adds one
element. Every concept is grounded in the running store example (orders, carts, uploads), and most chapters end
with a trade-off ("what new problems it can introduce").

**Payoff / ending**: a **recap chapter** that re-assembles all items on one screen (x2lb 13:39 "Recap of all 15
practices": an icon strip that lights up item-by-item, then grouped cards), followed by a 2–3 sentence reflective
close ("The right question is not which method is the most secure in isolation. It is, who is calling?…" — NWOs
end). **No spoken subscribe/like CTA at the end** in any of the 4 transcripts [M]; the only CTA is the promo.

**Narration metrics** [M]: words/min — CUDA 156, x2lb 153, NWOs 149, 7uTG 149 (auto-caption word counts ÷ duration).
Sentence register is written prose (complete sentences, no fillers, no "um"), US-English.

**Human or AI voice?** — *not settled; evidence both ways:*
- For synthetic/assembled: inter-sentence gaps are **true digital silence** (spectrogram floor −120 dBFS, astats
  noise floor −inf on x2lb), with no room tone or breath noise; pause lengths are tightly bunched (x2lb: 194 pauses
  ≥150 ms, median 0.50 s, p90 0.66 s, **max 0.85 s** over 15 min; CUDA median 0.27 s, max 0.65 s) — a human read
  normally shows occasional >1 s breaths. Steady ~150 wpm across four videos recorded on different days. [M]
- Against certainty: a noise gate + tight editing produces the same signature; the About page says "team of
  technology professionals". I could not reach the watch page to check for YouTube's "Altered or synthetic
  content" label (429). **Verdict: consistent with per-sentence TTS clips (e.g. an ElevenLabs-class voice)
  concatenated with fixed gaps — [I], unverified.**

---

## 4. Visual system

### 4.1 Two themes (new since Sept)

| | **Dark "neon" theme** (Sept doc's theme) | **Light "product-UI" theme** (new) |
|---|---|---|
| Where seen | MCP vs API (≈Aug), LINUX (Jul 28), 7 Coding Laws, CUDA (Dec 19) | Backend Ecosystem (≈Oct), x2lb, NWOs, 7uTG (all Dec) |
| Background | pure black — 86% of sampled pixels exactly `#000000` [M] | off-white — 83% of pixels `#f8f8f8` (±8) [M] |
| Headline | centered, white, heavy geometric sans with soft glow, second half tinted purple (CUDA 1:10) [O] | left-aligned at x≈6%, near-black, keyword tinted purple, **short purple underline bar** beneath (x2lb 1:10) [O] |
| Chapter marker | none (headline only) | **pill top-right**: progress dots + chapter name ("INTRO", "DESIGN FOR JOBS", "SAFE RETRIES", "RECAP" — x2lb throughout) or numbered ("01 Scaling", "08 Events", "09 Queues" — 7uTG 0:48, 10:00) [O] |
| Panels | outlined, 1–2 px neon stroke with glow, no fill, tiny mono ALL-CAPS label in the top-left corner ("CPU", "GPU", "CUDA") (CUDA 1:12) [O] | white cards, soft drop shadow, 12–16 px radius; title bars in solid indigo with white ALL-CAPS label + icon ("WHAT PEOPLE NEED", "CXB CART API") (x2lb 0:48, NWOs 0:24) [O] |
| Logo bug | small "cloud x berry" mark top-right, ~45 px [O] | same mark inside a black rounded-square app-icon, top-right (x2lb all frames) [O] |
| On-screen captions | **none** in any sampled frame of any video [O] | none [O] |

Oldest video (`txE9MO7Vwl4`, Jan 2026, storyboard) used a third, abandoned style: off-white kinetic typography in a
rounded display face with red outline text, large 3D logos ("Because", "Free versio…") — no diagrams. [O]

### 4.2 Palette (sampled) [M — 320×180 frame histograms, values quantised to 8 levels, so ±8 per channel]

- **Dark theme (CUDA, 7 frames):** bg `#000000`; headline white `#f0f0f0`; headline accent purple **`#b068f8`**
  (the single most frequent saturated colour, 0.43% of pixels); GPU green `#50b890` / `#188860`; CPU amber
  `#d0b060`; AI pink `#b85078`; CUDA cyan `#28c8e0`. Colour here encodes **the entity** (CPU = amber, GPU =
  green, AI = pink), not the chapter — the Sept rule "accent = chapter" is **not** what this video does; the
  headline tint stays purple all video. [O]
- **Light theme (x2lb, 8 frames):** bg `#f8f8f8`; indigo **`#4840e0`** (primary: title bars, icons, method chips);
  violet `#7030e8` (headline keyword + underline); blue `#0080c0` / `#2060e0` (GET, buttons); orange `#d07000`
  (PUT, warnings, CxB brand orange); green `#10a040` (POST, 201, VALID); teal `#089080` (PATCH, idempotency);
  red `#d82020` / rose `#d81840` (errors, 4xx/5xx, "Not allowed"). These sit within ±8 of Tailwind's `-600`
  shades (indigo `#4f46e5`, violet `#7c3aed`, green `#16a34a`, teal `#0d9488`, red `#dc2626`, amber `#d97706`) —
  [I] they may use a Tailwind-like palette; not provable.
- Status semantics are consistent: green = success/valid, red = error/denied, orange = caution/4xx, indigo =
  system/neutral. [O]

### 4.3 Type

- Headlines: geometric heavy sans — letterforms (single-storey "a" absent, round "o", wide "J", flat "t") match
  **Montserrat ExtraBold/Black** [I, visual match only] (x2lb 1:10, CUDA 1:10).
- All technical strings (endpoints, JSON, logs, IDs like `7f3c9a2e`, `req_7Hc2`) in a monospace (looks like
  JetBrains Mono / SF Mono) [I].
- Micro-labels in tracked ALL-CAPS 8–10 px ("ONE THREAD", "ENOUGH INDEPENDENT WORK", "SIMILAR OPERATIONS") [O].

### 4.4 Layout + iconography [O]

- One headline + one diagram per scene; diagram occupies the middle 60–70% of the frame; large margins.
- **Device/UI mockups everywhere**: phone frame with a fake app (x2lb 0:00, 6:46), browser windows with traffic-light
  dots and fake URLs (`api.cxbcart.com`, `shop.cxb.dev`, `studio.cxb.dev`), dark terminal windows with server logs
  (x2lb 6:55), code-editor windows with line numbers (7uTG 0:00), YAML/OpenAPI panels (x2lb 1:30), dashboards with
  line charts (x2lb 13:18), jwt.io-like decoder (NWOs 10:00).
- Icons: Lucide/Feather-style line icons inside solid rounded-square colour tiles (light theme); outline line icons
  (dark theme); semi-3D server racks and DB cylinders + real vendor logos (PostgreSQL, Redis, RabbitMQ, NVIDIA,
  PyTorch, TensorFlow, OAuth, OpenID, JWT) (7uTG 0:06–0:21, 10:00; CUDA 2:48).
- **Photographic elements are now used**: portrait "avatars" for personas (customers, staff, "Maya" — x2lb 0:51,
  1:00, NWOs 0:24 — they look like stock or AI-generated photos [I]); supermarket photos as an analogy (x2lb
  2:18–2:24); a grey cat photo used as image data (CUDA 0:36, 1:30, 2:08). Illustrated avatars in 7uTG 0:51.
- Connectors: thin 1.5–2 px, orthogonal (elbow) routing with small arrowheads, colour = sender/state (NWOs 0:33).

---

## 5. Motion grammar — Sept signatures re-checked + new ones

### 5.1 Pacing, measured [M]

Method: ffmpeg `select='gt(scene,T)'` for hard cuts; a headline-band crop (2 fps, change vs 2 s earlier, 4 s
de-dupe) for "statement changes"; whole-frame 160×90 diff at 4 fps (threshold 0.15 grey-level) for motion.

| Video | Length | Hard cuts (scene>0.3) | Headline changes | /min | Mean hold | Motion onsets/min | % frames moving | Median / p90 / max still |
|---|---|---|---|---|---|---|---|---|
| CUDA (dark) | 3:23 | **0** | 11 | 3.2 | 17.0 s | 34.8 | 39% | 0.75 / 2.25 / 8.5 s |
| x2lb (light) | 14:48 | 1 (0:40.7, promo screen-capture) | 79 | **5.3** | 11.1 s | **43.0** | 48% | 0.50 / **1.50** / 3.8 s |
| NWOs (light) | 29:00 | 1 (1:43.9, promo) | 139 | 4.8 | 12.4 s | 36.0 | 37% | 0.75 / 2.25 / 8.2 s |
| 7uTG (light) | 27:29 | 36 (≈ chapter boundaries, e.g. 1:55.8, 4:07.9, 5:12.3, 7:45.5) | 96 | 3.5 | 17.0 s | 31.3 | 38% | 0.75 / 2.50 / 10.5 s |

So "cuts per minute" in the editing sense is ≈ 0–1.3; the real rhythm is **one new statement every 11–17 s and a
visual change every 1.4–1.9 s**. Sept's rule "screen never still for more than ~2 s" holds at the 90th percentile
(1.5–2.5 s) but not as an absolute (max 3.8–10.5 s).

### 5.2 The 10 Sept signatures, re-checked on the new videos

| # | Sept signature | Status Dec 2026 | Evidence (video @ time) |
|---|---|---|---|
| 1 | Narration-ordered progressive reveal | **Confirmed — still the core** | CUDA 0:35–0:39: "pixels, textures, and geometry" → PIXELS, TEXTURES, GEOMETRY chips pop in that order; x2lb 0:00–0:09: phone → `GET /products/2041` → JSON response → `POST /orders` → `201 Created` as each is said; NWOs 0:33–0:42: Credentials → Protocols → Token formats → Ways of proving |
| 2 | Rolling counters | **Confirmed** | CUDA 1:12→1:18 core count 3→4; 1:30→1:39 GPU units 128→1152; 7uTG 0:06 "requests/min 8,536" and "orders rows 3,821,032"; 7uTG 10:42→10:45 "pending 4 s → pending 35 s" |
| 3 | Simulated data flow (the system runs) | **Confirmed, expanded into multi-step stories** | x2lb 6:46–7:22: Place order → network → server log prints `POST /orders received / order 8812 created / 201 Created sent` → network fails → user taps Try again → log shows `order 8813 created` (duplicate) → idempotency key `7f3c9a2e` → second request deduped to Order 8812; 7uTG 10:39–10:57: upload progress → API → `202 Accepted {jobId}` → queue → worker → `ffmpeg -i course-intro.mp4…` terminal → "Processing 65%" |
| 4 | Self-drawing connectors with callouts | **Confirmed** (now orthogonal elbows, thinner) | CUDA 0:03 line draws chip → GPU grid; x2lb 1:18 tables → `GET /order_headers…` arrows; NWOs 0:36 branching elbows out of "API authentication" |
| 5 | Interactive-selector simulation | **Confirmed, generalised to "checklist fills"** | x2lb 6:43 `limit` row gets an orange highlight ring; NWOs 0:15–0:21 two "?" boxes resolve into AUTHENTICATION / AUTHORIZATION; NWOs 10:30–10:42 JWT checks Signature → Issuer → Audience → Expiration → Supported algorithms turn green VALID one by one; NWOs 0:24–0:27 "Identified" then "Not allowed" + `403 Forbidden` |
| 6 | Typing sync | **Confirmed** | 7uTG 0:00–0:03 code types to `const order = await createOrde▌`; x2lb 7:07 `POST /orde…`, 7:25 "Retry ever…"; NWOs 0:06 "Who is mak…"; 7uTG 10:15–10:21 consumer config typed line by line |
| 7 | Staggered overshoot pops | **Partly verified** — staggered entry confirmed (x2lb 0:48–0:57 avatars arrive one by one); overshoot not measured (3 s sheets too coarse) | — |
| 8 | Headline crossfade | **Changed → text-morph + strip-wipe** | x2lb 70.27–70.53 s at 15 fps: headline morphs character-wise "Jobs for customers and staff" → "…aructure" → "custabase structure" → "Jobposed database structure" → "Exposed database structure" (~0.3 s), while the old diagram exits in vertical strips (70.47 s), then ~0.5 s of empty canvas before the next build. Chapter pill + underline persist. |
| 9 | Comparison builds | **Confirmed** | CUDA 1:09–1:42 CPU vs GPU panels build in lockstep; x2lb 7:31–7:37 TEMPORARY FAILURES vs SAFE TO REPEAT; NWOs 10:51–10:57 Opaque tokens vs JWTs |
| 10 | Zero footage | **No longer strictly true** | still no stock *video*, but photos (x2lb 2:18 supermarkets; portraits throughout), a cat photo as data (CUDA 1:30), and screen-recordings of their own site/YouTube page in the promo (x2lb 0:30–0:42) |

### 5.3 New signatures (not in the Sept doc)

| # | Signature | Evidence |
|---|---|---|
| 11 | **Persistent chapter pill with progress dots** (top-right), changes name per chapter | x2lb every frame ("INTRO" → "DESIGN FOR JOBS" 0:48 → "CLEAR NAMES" 1:48 → "HTTP METHODS" 2:30 → "SAFE RETRIES" 6:46 → "DOCS AND TESTS" 13:00 → "RECAP" 13:42); 7uTG numbered "01 Scaling" 0:48, "08 Events" 10:00, "09 Queues" 10:30 |
| 12 | **Recurring fictional product universe** | "CxB Cart", `api.cxbcart.com`, "Backend APIs Course" product, "Order 8812", persona "Maya" (x2lb 0:00–2:00; NWOs 0:24; 7uTG "CxB Shop" 0:12) |
| 13 | **Device mockups as the stage** (phone app, store admin, browser, terminal, editor) | x2lb 1:00–1:06 phone + "Store admin" window; 7uTG 0:00–0:03 editor + terminal (`npm test … 12 passed`) |
| 14 | **Status-pill outcomes** after every action | `201 Created`, `403 Forbidden`, `503 Service Unavailable`, `VALID`, `Identified`, `Not allowed`, `HIT` (7uTG 0:21 cache HIT `$49.00`) |
| 15 | **Recap mosaic** — icon strip of all N items lights up one by one, then cards regroup into themes | x2lb 13:42–14:24 |
| 16 | **Raster image as data** — a photo is decomposed into a pixel/thread grid | CUDA 1:30–1:39, 2:08 ("ONE THREAD → ONE PIXEL") |
| 17 | **Mini live charts** inside panels | x2lb 13:18 error-rate spike + latency; 7uTG 0:03 "Checkout errors", 10:24 response-time/errors lines |
| 18 | **Analogy cut-aways** to photos | x2lb 2:18 "Organized like a store" (supermarket aisles) |
| 19 | **Final "chain" summary line** | CUDA 3:16–3:20 "HARDWARE → SOFTWARE → DEVELOPERS" types along the bottom |

---

## 6. Audio [M unless marked]

- **No music bed**: in every inter-sentence gap the signal drops to digital silence (spectrograms CUDA 0–40 s,
  x2lb 60–100 s: gaps at −110 to −120 dBFS; astats noise floor −166 dB / −inf). A bed at any audible level would
  fill those gaps.
- **No SFX**: no broadband transients in the gaps; pops/whooshes absent in both spectrograms.
- **Voice only**: integrated loudness **−21.0 LUFS** (CUDA), LRA 2.9 LU (very compressed); RMS −24 dB, peak −1.6
  to −1.7 dBFS (both). They do not normalise to YouTube's −14 LUFS reference (YouTube only turns *down*, so these
  play quieter than most channels).
- Spectrum: full-band speech to ~15–16 kHz (AAC limit), strong low end; clean, no reverb tail.
- Pauses: CUDA 37 pauses ≥150 ms, median 0.27 s; x2lb 194 pauses, median 0.50 s, p90 0.66 s, max 0.85 s.
- Promo segment = identical audio reused across videos (§3).
- Older videos' audio could not be analysed (download blocked) — whether earlier videos had music is unknown.

---

## 7. Likely toolchain — evidence-labelled

| Layer | Likely tool | Evidence | Confidence |
|---|---|---|---|
| Animation | A code/keyframe motion tool that can do character-level text morphs, strip wipes, typed text and counters — e.g. **After Effects** or a programmatic engine (Remotion / Motion Canvas) | 60 fps masters (all 4 files are 1280×720@60 in the 720p rendition); pixel-identical layout grid and reused UI components (method chips, title bars, avatar frames) across videos made on different days; text-morph transition (x2lb 70.3 s) is a stock AE/text-animator style effect | [I] low–medium — no metadata names a tool |
| Diagram components | A reusable component library (cards, chips, phone, browser, terminal) + Tailwind-like colour tokens | identical components in x2lb, NWOs, 7uTG; palette within ±8 of Tailwind 600s | [I] medium |
| Icons | Lucide/Feather-style icon set; vendor logos; 3D server/DB icon pack | visual match | [I] medium |
| Photos/avatars | stock or AI-generated portraits | look; unverified | [I] low |
| Voice | per-sentence TTS clips (e.g. ElevenLabs-class) **or** human read with hard gate | digital-silence gaps, max pause 0.85 s, 150 wpm in 4 videos | [I] medium — unverified (watch-page disclosure unreachable) |
| Scripts | written prose, numbered sections mirrored 1:1 in description chapters, a "WHO THIS IS FOR" block in every description | descriptions of the 16 newest | [M] for structure; authorship unknown |
| Volume | "team" (About page); ~1 long-form/day of 15–29 min with this density implies a pipeline/template + several people [I] | cadence table | [I] |

---

## 8. Related channels

*Measured 2026-12-22 from YouTube itself (channel pages plus `yt-dlp --flat-playlist -J` on each channel's `/videos` and `/shorts` tabs). CloudXBerry is covered elsewhere and is not analysed here.*

**How to read the numbers**
- **Subs / videos:** YouTube's own label on the channel header (for example "1.44 million subscribers, 174 videos"). The video total includes Shorts.
- **Long-form:** the number of entries on the `/videos` tab.
- **Cadence:** long-form uploads in the last ~6 months. Dates come from YouTube's relative labels ("2 months ago"), read through yt-dlp's `approximate_date`, so they are only accurate to about a month. Shorts are not counted, because the Shorts tab gives no dates.
- **Median length / median views:** taken over the 20 newest long-form videos. View counts are YouTube's rounded display values (for example "66K").
- **Shorts:** the number of items on the Shorts tab. Shorts view counts and dates could **not** be measured: the listing does not return them, and individual watch pages returned "Sign in to confirm you're not a bot".
- **Animation style:** an **inference** from one or two thumbnails per channel plus video titles. No videos were watched or downloaded.

How the channels were found: the candidates I was given (ByteByteGo, ByteMonk, Core Dumped, Kantan Coding), plus YouTube search results (`ytsearch40`) for 7 queries, among them "will finally make sense after this video", "system design explained animated" and "how kafka works animated". Channels were then ranked by how often they appeared. CloudXBerry's "Channels" tab lists no featured channels. Its watch pages (the "related videos" list) were bot-blocked, so YouTube's own "related channels" signal could **not** be read directly.

### (a) Comparison table

| Channel | URL | Subs | Videos (all / long-form) | Cadence, last ~6 mo (long-form) | Median length, last 20 | Median views, last 20 | Animation style (inferred) | Shorts |
|---|---|---|---|---|---|---|---|---|
| ByteByteGo | https://www.youtube.com/@ByteByteGo | 1.44M | 174 / 147 | ~10 (≈1.5/mo) | 6.9 min | 66K | Dense hand-drawn-look neon diagrams on a dark chalkboard, many columns | Yes (27) |
| ByteMonk | https://www.youtube.com/@ByteMonk | 409K | 585 / 351 | ~51 (≈8/mo) | 11.3 min | 33.5K | Glossy 3D-ish product/brand visuals, big bold number hook | Yes (187) |
| Core Dumped | https://www.youtube.com/@CoreDumpped | 518K | 54 / 53 | ~10 (≈1.5/mo) | 18.1 min | 149.5K | Minimal dark code/terminal scenes, one highlighted arrow and question | Barely (1) |
| Kantan Coding | https://www.youtube.com/@kantancoding | 82K | 88 / 88 | ~4 (<1/mo) | 5.5 min | 21K | Plain code-on-black panels, "3 laws" structure | No (no Shorts tab) |
| LearnThatStack | https://www.youtube.com/@LearnThatStack | 112K | 84 / 64 | ~28 (≈4–5/mo) | 8.2 min | 9.25K | Dark background, glowing orange node/graph diagrams; "chaos vs order" split | Yes (16) |
| PawelCodeStuff | https://www.youtube.com/@pawel_code_stuff | 47.5K | 34 / 30 | ~20 (≈3/mo) | 8.1 min | 37K | Dark blueprint grid, one glowing logo, three-word title | Yes (4) |
| Bit Byte Talks | https://www.youtube.com/@BitByteTalks | 45.4K | 115 / 102 | ~75 (≈12/mo) | 12.1 min | 11.5K | White line-art doodles on black (cute mascot / house metaphors) | Yes (13) |
| Ashish Pratap Singh | https://www.youtube.com/@ashishps_1 | 292K | 40 / 23 | ~7 (≈1/mo; latest ~2 mo ago) | 9.5 min | 374.5K* | Clean isometric server/DB icons, colored flow lines on dark navy | Yes (17) |

\*Ashish has only 23 long-form videos, so his "last 20" reaches back about 2–3 years and includes 2M-view hits. His views on 2026 uploads range from 19K to 838K.

**Top 3 long-form videos by views (measured)**
- **ByteByteGo:**
  - Kubernetes Explained in 6 Minutes (2.0M, 6.5 min)
  - What Is REST API? … Crash Course System Design #3 (1.5M, 5.3 min)
  - SSL, TLS, HTTPS Explained (1.3M, 5.9 min)
- **ByteMonk:**
  - The Truth About the 700 OpenAI Agents That Attacked Hugging Face (990K, 6.5 min)
  - How UPI Works: Real-Time Payments in India (796K, 9.6 min)
  - How Big Tech Checks Your Username in Milliseconds (711K, 11.2 min)
- **Core Dumped:**
  - HOW TRANSISTORS RUN CODE? (1.7M, 14.5 min)
  - Why Some Projects Use Multiple Programming Languages (1.5M, 19.5 min)
  - How CPUs Interact with So Many Different Devices (847K, 23.5 min)
- **Kantan Coding:**
  - The 3 Laws of Writing Readable Code (1.8M, 5.5 min)
  - The Paradox of Why AI Code Is Failing Us – 3 Pillars (728K, 17.3 min, ~3 mo ago)
  - Linus's Laws of Writing Readable Code (509K, 4.0 min)
- **LearnThatStack:**
  - Git Will Finally Make Sense After This (1.3M, 13.4 min)
  - How LLMs Actually Generate Text (932K, 9.4 min)
  - Stop Confusing API Gateway, Load Balancer And Reverse Proxy (486K, 10.0 min)
- **PawelCodeStuff:**
  - Why Windows Laptops Still Can't Copy This (1.1M, 4.7 min)
  - The Most Overengineered Part of Your iPhone (1.1M, 4.8 min)
  - Why AirPods Beat Every Other Earbud (490K, 5.0 min)

  His dev videos sit lower. Two were found in YouTube search: "Nginx will finally make sense after this video" (~223K) and "Kubernetes finally makes sense after this video" (30K).
- **Bit Byte Talks:**
  - x86 vs ARM difference explained for Beginners (749K, 10.9 min)
  - I Wish Someone Explained Linux to Me Like This (427K, 13.4 min)
  - Nvidia CUDA Explained – Animated (223K, 10.4 min)
- **Ashish Pratap Singh:**
  - System Design was HARD until I Learned these 30 Concepts (2.0M, 20.7 min)
  - LeetCode was HARD until I Learned these 15 Patterns (2.0M, 13.0 min)
  - How to Start Leetcode (as a beginner) (1.8M, 8.8 min)

**Considered but left out of the table**
- **Fireship** (4.36M subs, ~69 long-form uploads in 6 mo, 5.6 min median, 1.85M median views). It is active and huge, but it has turned into a daily tech-news/commentary format. It is a benchmark, not a peer.
- **Spanning Tree** (270K subs, 32 videos). It makes 3D-character animated CS explainers (8.9 min median, 210K median views), but it uploaded only **1** video in the last 6 months (Dec 2026, after a ~1-year gap). It does not meet the "active" bar.
- **Hayk Simonyan** (157K subs, ~27 uploads in 6 mo). Its titles show mostly 25–135 min courses and career videos rather than short animated explainers. Thumbnail style was not checked.

### (b) Per channel: format and the ONE thing to borrow

- **ByteByteGo.** 5–9 min "X Explained" system-design videos that walk one big, dense diagram piece by piece. It uploads rarely (~1.5/mo) but every video is evergreen: its top 3 are all basics (K8s, REST, TLS).
  **Borrow:** the "X Explained in N Minutes" evergreen fundamentals slate. Treat every video as a reference people will search for years later.
- **ByteMonk.** High-volume (~8/mo, plus 187 Shorts) 8–15 min "how does Big Tech do X" and outage/incident breakdowns. Its biggest hits are news-pegged (the OpenAI agents story, Azure/Outlook outages).
  **Borrow:** the news-pegged "how it actually works" video (outage, launch, incident) alongside evergreen topics. This channel shows it brings spikes.
- **Core Dumped.** Long (12–25 min), slow, very visual deep dives into CPUs/OS. It uploads only ~1.5/mo yet has the highest median views per video among the peers measured (~150K). Thumbnails are a single code line plus one arrow and "How?".
  **Borrow:** the curiosity-question title ("Who Actually Calls the main Function?", "What Happens If You Execute a Random File?"). It pairs with a minimal thumbnail that poses the question.
- **Kantan Coding.** Short (4–6 min) "The 3 Laws of …" code-quality videos with code-on-black visuals. It uploads rarely, and its catalog lives off a few viral numbered-list titles.
  **Borrow:** the numbered-rule framing ("3 Laws of …", "3 Pillars"). It makes a topic feel finite and finishable.
- **LearnThatStack.** *Closest small peer.* ~4–5 dev/backend explainers a month (API design, Git, LLMs, Claude Code), 6–12 min, dark glowing-diagram style. Its long-form uploads span only about 1–2 years, it is now at 112K subs, and one "Git Will Finally Make Sense After This" video reached 1.3M. Median recent views are modest (~9K), so its growth is carried by breakout videos.
  **Borrow:** the "Stop Confusing A, B and C" and "Why X Breaks and Y Doesn't" contrast titles. Its diagrams show the broken version against the fixed version.
- **PawelCodeStuff.** *Small, fast-growing peer.* It reached 47.5K subs with only 30 long-form videos; the oldest is ~8 months old. It started with DevOps/backend "finally makes sense" videos (Nginx ~223K, Kubernetes, TLS, Postgres). Its 1M+ hits came after it moved to 4–5 min "why is this hardware/product engineered this way" topics.
  **Borrow:** the 4–5 min "Why [everyday product] does X" engineering-curiosity angle, as a reach play next to core dev topics.
- **Bit Byte Talks.** *Small, very high-cadence peer.* 45.4K subs, oldest long-form upload ~8 months ago, ~12 long-form uploads a month, mostly Linux internals at ~11–13 min. White line-art doodle thumbnails with metaphors (a house with "pipe / socket / signal / memory" rooms).
  **Borrow:** one consistent visual metaphor per concept (a building, people, rooms). It is cheap to produce and instantly readable in a thumbnail.
- **Ashish Pratap Singh.** Few videos but huge ones. "X was HARD until I Learned these N Concepts" (2M views) and "X Will Finally Make Sense After This", with clean isometric server/DB diagrams on dark navy.
  **Borrow:** the "N Concepts" mega-roundup (15–20 min). These are his biggest videos (2M, 838K) and work as cornerstone videos that people binge.

### (c) Patterns across all of them

Measured:
1. **Length clusters at 5–13 min.** 6 of 8 channels have a median length of 5.5–12.1 min. Only Core Dumped (18 min) runs long. Breakout videos run 4.7–20 min, so length alone does not cap performance.
2. **Cadence varies a lot and does not predict views.** Cadence runs from <1/mo (Kantan) to ~12/mo (Bit Byte Talks). The highest-cadence peers have the lowest median views (Bit Byte Talks 11.5K, LearnThatStack 9.25K). The slowest have among the highest (Core Dumped 149.5K, Ashish 374.5K). Each channel's top videos are 5–30x its median, so growth comes from a few hits.
3. **The "X Will Finally Make Sense After This" title is a genre-wide formula, not CloudXBerry's alone.** YouTube search showed it on LearnThatStack (Git, 1.3M), PawelCodeStuff (Nginx ~223K, Kubernetes), Ashish Pratap Singh (System Design, OOP) and Bit Byte Talks (Containers), plus many tiny channels with 0–250 views.
4. **7 of 8 post Shorts** (Kantan Coding has no Shorts tab), but whether Shorts drive views could not be measured.
5. **Every breakout is an evergreen fundamental or a clear contrast:** Git, Kubernetes, REST, TLS, x86 vs ARM, "API Gateway vs Load Balancer vs Reverse Proxy", "transistors run code".

Inferred (from thumbnails and titles):
6. **Dark backgrounds dominate** (7 of 8 thumbnails), with 1 or 2 bright accent colors on a single diagram or logo. Thumbnail text is 1–3 huge words, and the full title lives in the title, not the image.
7. **Titles state a promise or a confusion**, not a topic: "finally makes sense", "was HARD until", "Stop Confusing", "Actually Works", "Why X Breaks", "You've Been Lied To About".
8. **One visual system per channel, used every time** (neon chalkboard, glowing orange graph, doodle line art, isometric icons), so a viewer recognises the channel from the thumbnail.
9. **Realistic peer trajectory for a new channel:** PawelCodeStuff and Bit Byte Talks reached ~45–48K subs in ~8 months of long-form uploads, and LearnThatStack reached 112K within ~1–2 years. In each case a handful of breakout videos did the work, not steady medians.

### (d) Sources

Channel pages (subscriber / video-count labels):
- https://www.youtube.com/channel/UCZgt6AzoyjslHTC9dz0UoTw (ByteByteGo)
- https://www.youtube.com/channel/UCzCsyvyrq38R6TnztEzOmgg (ByteMonk)
- https://www.youtube.com/channel/UCGKEMK3s-ZPbjVOIuAV8clQ (Core Dumped)
- https://www.youtube.com/channel/UC5UgemAz061hkjTFHOfxNpg (Kantan Coding)
- https://www.youtube.com/channel/UCdM0LgFN54j-pRL-P0Ea_lg (LearnThatStack)
- https://www.youtube.com/channel/UCLvVXWEcwO68vBIfLl9VirQ (PawelCodeStuff)
- https://www.youtube.com/channel/UCSCbKHkfKWTQBL6hYfpXSzg (Bit Byte Talks)
- https://www.youtube.com/channel/UCUicT5osQLEL11TimsC8I1g (Ashish Pratap Singh)
- https://www.youtube.com/channel/UCsBjURrPoezykLs9EqgamOA (Fireship)
- https://www.youtube.com/channel/UCDzVUXiTr3hClI-zzCWbYzg (Spanning Tree)
- https://www.youtube.com/channel/UC__zoQSleSVci-tlhkCYaEg (Hayk Simonyan)
- https://www.youtube.com/@TheCloudXBerry/channels (checked for featured channels; none listed)

Video and Shorts listings (via yt-dlp):
- `/videos` and `/shorts` tabs of each channel above, for example https://www.youtube.com/@ByteByteGo/videos, https://www.youtube.com/@ByteByteGo/shorts, https://www.youtube.com/@ByteMonk/videos, https://www.youtube.com/@CoreDumpped/videos, https://www.youtube.com/@KantanCoding/videos, https://www.youtube.com/channel/UCdM0LgFN54j-pRL-P0Ea_lg/videos, https://www.youtube.com/channel/UCLvVXWEcwO68vBIfLl9VirQ/videos, https://www.youtube.com/channel/UCSCbKHkfKWTQBL6hYfpXSzg/videos, https://www.youtube.com/channel/UCUicT5osQLEL11TimsC8I1g/videos, https://www.youtube.com/@Fireship/videos, https://www.youtube.com/@SpanningTree/videos, https://www.youtube.com/channel/UC__zoQSleSVci-tlhkCYaEg/videos

Discovery (YouTube search results via `yt-dlp "ytsearch40:<query>"`):
- will finally make sense after this video
- system design explained animated
- how kafka works animated
- how databases work explained animation
- load balancer explained animation
- how does the internet work animated developer
- message queue explained visually

Thumbnails viewed (i.ytimg.com, hqdefault):
- https://i.ytimg.com/vi/TlHvYWVUZyc/hqdefault.jpg
- https://i.ytimg.com/vi/bF28LFPjFsI/hqdefault.jpg
- https://i.ytimg.com/vi/0ruLMRFezcQ/hqdefault.jpg
- https://i.ytimg.com/vi/8gnvx11j288/hqdefault.jpg
- https://i.ytimg.com/vi/-AzSRHiV9Cc/hqdefault.jpg
- https://i.ytimg.com/vi/Ala6PHlYjmw/hqdefault.jpg
- https://i.ytimg.com/vi/9IUU8Q8Ow8Y/hqdefault.jpg
- https://i.ytimg.com/vi/PTdvPtERQBI/hqdefault.jpg
- https://i.ytimg.com/vi/HN2ZCko4GxA/hqdefault.jpg
- https://i.ytimg.com/vi/Yc8QS10payQ/hqdefault.jpg
- https://i.ytimg.com/vi/SMh5XR0_NQQ/hqdefault.jpg
- https://i.ytimg.com/vi/04MpTEsSTHE/hqdefault.jpg

Raw data: `C:\Users\hp\AppData\Local\Temp\claude\s\531175680563\scratchpad\related-channels\` (one `*.videos.json` and `*.shorts.json` per channel, `ch_*.html` channel pages, `search_*.json`, `thumbs\`).

Third-party roundups were searched (vidiq.com, learnwithpath.com, designgurus.io) but **no number in this section comes from them**.

---

## 9. Gap analysis vs our `tech-render` engine

Scope: `tech-render/` only (quarry-render is not in this repo). Read-only analysis at HEAD `118b5b2`. Checklist = the 10 motion signatures + design system in `docs/research/2026-09-26-cloudxberry-animation-dissection.md` (§1, §2). `DE` = `tech-render/src/DiagramExplainer.tsx`. All scripts pass `node --check` (make.mjs, check-spec.mjs, write-spec.mjs, publish-diagram.mjs).

**The core finding:** the engine is a **single accumulating canvas** with **beat-level (one sentence) timing**. Panels and edges appear on their beat and never leave (`DE:379`, `DE:322`: the only condition is `frame < startF(beat)`). No element type has an exit. So a 4–5 minute episode is one map that keeps growing, while CloudXBerry shows "one idea on screen at a time" and "a statement scene lives 5–8s" (dissection §1 line 15, §2 line 59). In the CloudXBerry reference spec (`specs/2026-10-05-backend-ecosystem.json`), **34 of 56 beats (61%) add no new visual element** (no panel, edge or headline), and the longest stretch with nothing new is 6 beats in a row, about 30s. The target pacing rule is "never still for more than ~2s".

### (a) Status table

| # | CloudXBerry item | Ours | Evidence (file:line) |
|---|---|---|---|
| S1 | Narration-ordered progressive reveal | 🟡 | Elements are keyed to whole **beats** (sentences): `startF(b)` `DE:97`; panels `DE:379-380`, edges `DE:322`, headlines `DE:148-149`. There is no word-level trigger (no `atWord` field; type `SpecPanel` `DE:23-35`). Elements in the same beat pop on the **same frame**, with no stagger. Only badges (`DE:208`, `+i*5`) and takeaways (`DE:443`, `+i*9`) stagger. CloudXBerry pops cards "as the narrator counts", which needs word-level timing. |
| S2 | Rolling counters (odometer) | ❌ | No counter type in `Spec` (`DE:48-66`). It existed only in the reverted commit 3166ceb. |
| S3 | Simulated data flow (INSERT→pulse→counter→row→chart) | ❌ | Only `pulse` (stroke thickens while its own beat plays, `DE:326`), and the reference spec uses `pulse` on **0 of 11** edges. No travelling dots, no `addRow`/`increment`/`grow` events. Flow dots existed only in 3166ceb. |
| S4 | Self-drawing connector lines + callouts | ✅ (🟡 polish) | Edges draw themselves with a spring (`DE:321-343`, `strokeDashoffset={1-draw}`). Label chips pop 14 frames later (`DE:347-375`). Missing: callout **boxes** (the chip is a fixed 120px pill, `DE:356-358`), sequencing several callouts within one beat, and the "=" joiner. |
| S5 | Interactive-selector simulation | ❌ | No selector type. It existed only in 3166ceb, and there it was time-sliced, not synced to words. |
| S6 | Typing sync | 🟡 | Only the hook chip types, with characters spread over the hook beat's duration (`DE:236-288`, interpolation `DE:244-254`). There are no terminal or chat windows, and nothing types after the hook fades (`DE:115`, `DE:239`). |
| S7 | Staggered overshoot pops + constant micro-motion | 🟡 | Spring pops have overshoot: `pop()` damping 12 (`DE:106-107`), panels scale 0.72→1 (`DE:392`). But after an element settles it is **static**: there is no idle motion or "active" state, and the border flash lasts only 26 frames (`DE:381`, `DE:395-397`). The 1.5% breathing and the float were in 3166ceb only. |
| S8 | Headline crossfades + panel scale-in on scene start | 🟡 | The new headline springs in (`DE:153-169`), but the old one is **hard-cut**: only `hs[cur]` is rendered (`DE:147-152`). With no scenes, there is no scene-level 0.9→1.0 scale-in. The only group transform is the end-of-video shrink (`DE:291-301`). |
| S9 | Comparison builds (side-by-side, lockstep rows/counters) | ❌ | No two-column or lockstep primitive. The closest thing is the closing takeaways list (`DE:441-465`). |
| S10 | Zero footage, 100% vector | ✅ | Everything is DOM/SVG (`DE:119-558`). There are no image or video assets. |
| D1 | Pure black background, huge margins, one idea at a time | ❌ | Background is navy `#0a0e16` (`DE:71`) with a blueprint grid (`DE:122-129`) and a progress bar (`DE:131-142`). The canvas accumulates (see the core finding). The layout rules pack 6–22 panels onto one canvas (`write-spec.mjs:69-72`). |
| D2 | Headline: heavy white sans, exactly one tinted keyword | ✅ | Weight 800, size 46, centred (`DE:155-176`). `parts[].tint` colours a keyword (`DE:171-175`). The prompt enforces one tinted keyword per headline (`write-spec.mjs:66`). |
| D3 | Accent colour = chapter (purple→red/orange→gold→green→pink) | 🟡 | The mechanism exists: `accentPerBeat` (`DE:105`), with "change colour only on chapter change" enforced in the prompt (`write-spec.mjs:65`). The palette is only cyan/amber/green/violet/red (`DE:78-84`, validator `check-spec.mjs:15`). There is no pink, orange or gradient, and no chapter concept: the accent is stored per beat. |
| D4 | Fake windows (browser/terminal/DB, traffic lights, URL bar) | ❌ | Panels are plain rounded cards (`DE:384-436`). The hook is a plain box (`DE:270-285`). Traffic-light terminals existed only in 3166ceb. |
| D5 | Monospace for all technical text | 🟡 | Text is set in `Consolas, monospace` (e.g. `DE:216, 272, 362, 432, 521`) and `'Segoe UI'` (`DE:120`), but **no font is bundled or loaded**. Neither font exists on the ubuntu runner. `tech-render.yml` installs no fonts. `publish-diagram.yml:54` copies `assets/fonts/*.ttf` (JetBrainsMono, ArchivoBlack), but the CSS never names them, so CI renders in a fallback font (probably DejaVu) and looks different from local Windows renders. |
| D6 | Gradient pill badges (POST/GET chips, WORKS badges) | 🟡 | Pills are flat tint plus border: badges `DE:211-227`, panel badge `DE:406-420`, edge chip `DE:352-371`. No gradients. |
| D7 | Soft glows; borders light up when active | 🟡 | Glow appears only during the 26-frame entry flash (`DE:381, 397`) and on edges (`DE:340`). There is no "currently discussed" highlight state. |
| D8 | Icons | ❌ | The only icon is the DB cylinder (`DE:425-430`, `db:true`). No server, user, cache, queue, lock, cloud or phone icons. |
| A1 | Voice | 🟡 | edge-tts `en-US-GuyNeural` at +6% (`make.mjs:37`, `tts/tts.py:8-9`). Each beat is synthesized separately (`tts.py:39-42`), so intonation resets on every sentence, and a fixed 350ms gap follows each beat (`make.mjs:45`). There is no SSML emphasis. edge-tts uses an unofficial endpoint, which is a fragility risk. |
| A2 | Music bed | ❌ | The premix only takes beat mp3s (`make.mjs:74-85`). There is no music input, no ducking, and no music asset in the repo. (The quarry lane has a "music engine", per the audio research doc line 185; tech-render does not.) |
| A3 | SFX (pops, whooshes, typing ticks) | ❌ | Nothing in the composition or the premix (`DE:552-557`, `make.mjs:74-85`). |
| A4 | Karaoke captions | ✅ (🟡) | Word-timed highlight (`DE:497-535`). It shows **all words of the current beat** (`DE:511-512`), and beats may be up to 400 chars (`check-spec.mjs:21`), so a long beat becomes a multi-line block of caption text. There is no 3-word window as in quarry. |
| A5 | Emphasis pulses on spoken numbers/terms | ❌ | Word timings reach only the captions. No diagram element reads `words[]`. |

**Score:** 2 ✅, 4 🟡, 4 ❌ across the 10 signatures. Design system: 1 ✅, 4 🟡, 3 ❌. Audio: music and SFX missing, voice partial.

### (b) Reverted commit 3166ceb ("FULL motion grammar"), reverted by cbc3a70

**What it added** (`git show 3166ceb`, +538/−48 lines in 4 files):
- **Spec fields:** `counters[]`, `terminals[]`, `selectors[]`, `edges[].flow/dots`, and `panels[].rows`.
- **Counters:** odometer chips that ease from→to over their beat.
- **Flow dots:** `FlowEdge`, pure-math SVG path sampling (`parsePath`/`pointAt`, M/L/C commands). Dots loop forever on the path.
- **Terminals:** windows with traffic-light dots whose lines type character-by-character across the beat.
- **Selectors:** a highlight that walks the options.
- **Headlines:** crossfade (the previous headline fades up and out over 12 frames).
- **Panels:** "breathing" glow and 1.5% scale while the panel's beat plays; an idle ±2.5px float forever; staggered `rows`.
- **Background:** the grid opacity shimmers.
- **Validator and docs:** check-spec rules for all of the above, and README rows.
- **Demo spec:** `backend-ecosystem-v2.json` (56 beats: 3 counters, 2 terminals, 1 selector, 9 flow edges). The commit message says it rendered at 269s.

**Why it was reverted:** no stated reason. cbc3a70 is the bare default revert message, made 14h later and one minute before an unrelated commit (a5f6b45, untracking TTS audio). Nothing in the repo docs explains it. These are the concrete defects I found in the diff:
1. **New widgets sit outside the diagram group and never leave.** Counters, terminals and selectors are rendered after the diagram group closes (3166ceb `DE:570` closes the group; counters start at `:572`). So they don't shrink or shift with the takeaway transition (`DE:291-301`) and can collide with takeaway rows at y 690–912. They also persist to the end of the video, which makes the clutter problem worse.
2. **The commit's overlap-check claim is false.** The message says "overlap-checks counters/terminals/selectors", but the overlap loop runs first (3166ceb `check-spec.mjs:65-69`). The counter, terminal and selector rects are pushed later (`:95`, `:108`, `:120`), so they are never checked.
3. **Terminals clip their own text.** Height is fixed at 130px with `overflow:hidden` (3166ceb `DE:629`), but the validator allows 5 lines. 5 lines × ~21px + a ~31px header + 20px padding is about 156px, so lines 4–5 are cut off.
4. **Selector and counter are not synced to speech.** The selector index is `floor(prog * n)` over the beat's duration (3166ceb `DE:684`), and the counter eases on beat duration too. Neither reads word timings, so the highlight can land on "gRPC" before the narrator says it. That works against the "UI obeys the narration" property this feature exists for.
5. **The idle float detaches panels from edges.** The float and breathing scale apply to panels only (3166ceb `DE:501, 512`), not to edges or labels, so arrowheads visibly jitter off panel borders.
6. **Flow dots never stop.** With 9 flow edges, the map gets busier every minute and there is no off switch.
7. **Type error.** `const out: React.CSSProperties[]` is filled with JSX (3166ceb `DE:273`). It renders anyway because there is no tsconfig or typecheck in tech-render, but it is wrong.
8. **The AI writer was never updated.** `write-spec.mjs` was not touched (it is absent from the diffstat), so the automatic pipeline could never emit any of the new fields. Only the hand-written v2 spec could use them.
9. **It still couldn't publish.** v2 was `longform:false` and 269s, under the 300s publish rule (`publish-diagram.mjs:20, 201`).

**Verdict: worth restoring, but not as-is.** About 70% of the code is directly reusable: `parsePath`/`pointAt`/`FlowEdge`, the counter, terminal and selector renderers, the headline crossfade, and the validator rules. It is also the fastest route to S2, S3, S5, S6 and S8. Restore it with these fixes:
- move the new widgets into the scene/diagram layer and give every element a lifetime (`until` beat);
- run the overlap check after all rects are pushed;
- auto-size terminal height from the line count;
- drive selectors and counters from word indices (`atWord[]`) instead of beat fractions;
- drop the per-panel float, or apply it to the whole group;
- give flow dots an `until`;
- fix the type;
- add the fields plus a few-shot example to `write-spec.mjs`.

### (c) Gaps ranked by visual impact on "looks like CloudXBerry"

| Rank | Gap | Effort | Where it goes |
|---|---|---|---|
| 1 | **Scene model: one idea at a time.** Elements need exits (`until` beat or `scene` id); chapters clear the canvas, the new scene scales in 0.9→1.0, and the old headline crossfades out. Optional camera pan/zoom over a big map as a cheaper variant. This fixes D1, S8 and the 61%-idle-beats problem. | L | `DE` visibility tests `:322, :348, :379`; group transform `:291-301`; headline block `:145-178`; `check-spec.mjs` (scene and lifetime rules); `write-spec.mjs:40-78` (schema and arc). |
| 2 | **Word-level choreography plus emphasis.** Each element gets `atWord` (word index within its beat) so cards pop as the narrator counts; elements in the same beat stagger; on-screen labels pulse while the matching word is spoken. Fixes S1 and A5. The data is already in `beats[].words` (`tts.py:26`, `make.mjs:44`). | M | A `wordF(beat, idx)` helper next to `startF` `DE:97`; used by panels, edges, chips and counters; an emphasis-match pass over `beats[beatIdx].words` (as captions do, `DE:511-516`); write-spec prompt emits `atWord`. |
| 3 | **Fake UI windows plus typing.** A browser frame (URL bar), terminal and DB table panel, all with traffic lights, whose content types and fills in sync. Restore and extend the 3166ceb terminal, and generalize the hook chip into a window. Fixes D4 and S6. | M | New panel `kind: browser/terminal/table` in the panel renderer `DE:378-437` (inside the diagram group); hook `DE:236-288`; validator (auto height). |
| 4 | **Simulated data flow.** Restore `FlowEdge` dots with an `until`, then add a `sim` event list per beat or word (`addRow`, `increment`, `pulse`, `grow`) so a table row pops with an ID badge as the INSERT lands. Fixes S3. | M (dots) / L (sim events) | `FlowEdge` from 3166ceb into the SVG `DE:304-344`; new table-panel rows; validator. |
| 5 | **Design tokens and fonts.** Pure black background, drop the grid and progress bar (or make them optional), a chapter palette including purple, orange, gold and pink, gradient pills, and a lit active-border state. Bundle fonts via `@font-face` + `staticFile` (`assets/fonts/inter-black.woff2` and `JetBrainsMono-Regular.ttf` already exist) so CI matches local. | S | `DE:71-85` tokens, `:120-142`, pill styles `:211-227, :406-420, :352-371`; `check-spec.mjs:15` COLORS; copy the fonts into `tech-render/public/`. |
| 6 | **Odometer counters, word-synced.** Restore the 3166ceb counter, keyed to the spoken number word. Fixes S2. | S | Counter renderer inside the scene layer; validator (fix the overlap-check order). |
| 7 | **Music bed plus SFX.** A low ducked bed, plus a pop tick on element entry, a whoosh on scene change and typing ticks. The event times are already computable from the spec and beats. Needs CC0 audio assets. | M | `make.mjs:72-94` premix: add a music input with `sidechaincompress`/`volume` and an SFX `adelay` list generated from spec events; no composition change needed. |
| 8 | **Interactive selector with a status pill.** Restore the 3166ceb selector, keyed to the word index of each option, and add a status pill (RETRIEVED→REPLACED→DELETED) plus a "react" effect on the linked panel (dim). Fixes S5. | S/M | Selector renderer; spec `selectors[].atWord[]`, `status[]`, `target`. |
| 9 | **Comparison build.** Two side-by-side panels whose rows and counters grow in lockstep. Fixes S9. | M | New `compare` element (two columns of rows, shared word cues), built from rows + counters. |
| 10 | **Icon set.** Server, user, cache, queue, lock, cloud, phone, etc. as inline SVG, chosen with `icon:` per panel. Fixes D8. | M | Replace the `db` special case `DE:425-430` with an icon map. |
| 11 | **Micro-motion and active state.** The panel being discussed glows or breathes; other elements get subtle idle motion applied at **group** level so edges stay attached. Fixes S7 and D7. | S | Panel style `DE:384-404` (`beatIdx === p.beat` exists at `DE:101-104`). |
| 12 | **Callout boxes.** Auto-width label boxes, multiple callouts per beat in sequence, and the "=" joiner. S4 polish. | S | Edge label chips `DE:347-375`. |

### (d) Pipeline gaps

1. **Length vs the publish rule (blocker).** `publish-diagram.mjs:20, 201-210` uploads only if `longform:true` AND at least 300s. Several limits work against reaching 300s:
   - check-spec caps beats at 60 (`check-spec.mjs:19`), and write-spec asks for 50–60 beats of 6–20 words (`write-spec.mjs:37, 63`).
   - The CloudXBerry reference spec has 56 beats and 726 words. Its v2 (same narration) **rendered at 269s** (3166ceb message). So a compliant longform spec lands under 300s about as often as not.
   - Nothing estimates duration before rendering: check-spec has no word-count or `longform` check.
   - A short render is marked `done` and the idea `tested` (`publish-diagram.mjs:205-208`), so the topic is used up after a full render and is never retried.
   - Every committed spec is `longform:false` (`specs/*.json:4`; `specs/index.json`), so this lane has never uploaded.

   Fixes: raise the beat cap (e.g. to 90), or ask for 14–22-word beats; add a pre-render estimate (words ÷ ~2.7 wps + gaps) to check-spec as an error when `longform:true` and the estimate is under 320s.
2. **The reference spec is unreachable in auto mode.** `backend-ecosystem.json` is `status:"new"` in the index, but auto mode always sets `topicArg` from a wave or idea (`publish-diagram.mjs:132-156`). The "any new spec" fallback runs only when `!topicArg` (`:161`), and auto mode returns early when ideas run out (`:148-152`). So it can only render through an explicit `--spec`.
3. **Spec writer quality.**
   - The LLM places absolute pixel coordinates blind (`write-spec.mjs:69-74`). There is no auto-layout (dagre/ELK) and no rendered-still QA.
   - The validator only *warns* on panel overlap (`check-spec.mjs:61-65`) and doesn't check that edge endpoints touch panels or that edge paths stay in bounds (`:70-77` checks only the `M ` prefix and label coordinates).
   - The one few-shot example is the 8-beat B-tree demo (`write-spec.mjs:80-94`); there is no longform or CloudXBerry-shaped example.
   - The niche is locked to DB/SQL internals (`write-spec.mjs:61`), narrower than CloudXBerry's API and system-design range.
   - The default model is Groq `llama-3.3-70b-versatile` at temperature 0.4 (`write-spec.mjs:102-103`).
   - Nothing asks for visual-event density. A rule like "every beat must reveal or change something" would directly fix the 61% idle beats.
4. **Bug in write-spec's repair loop.** If attempt 1 fails to *parse*, the spec file is never written (`write-spec.mjs:151-157`; the write happens at `:162`). Attempt 2 then passes `specPath` as `priorSpecFile` (`:150`), and `fs.readFileSync(priorSpecFile)` (`:136`) throws ENOENT, so the run crashes instead of repairing.
5. **Validator gaps.**
   - No duration or word estimate (see 1).
   - No idle-beat density check.
   - `hook.text` length unchecked (`check-spec.mjs:36` checks only the beat).
   - Headline count unchecked.
   - Beat text up to 400 chars (`:21`), which produces large caption blocks.
   - The `if (spec.takeawaysBeat)` truthiness check (`:37`) skips validation when the value is 0. Harmless today.
6. **TTS quality.**
   - One edge-tts neural voice (`make.mjs:37`).
   - Per-sentence synthesis, so intonation resets on every sentence (`tts.py:39-42`).
   - Fixed 350ms gaps (`make.mjs:45`) give a list-reading cadence.
   - No SSML pauses or emphasis.
   - Beat duration is taken as the last word boundary's end (`tts.py:25-26`), not the mp3 length, so trailing breath gets cut by the next beat's start (mixed, not clipped, via `amix`).

   Options: synthesize per chapter and split by word boundaries, vary the gap by punctuation or chapter, or try a stronger free voice.
7. **Render and CI.**
   - Muted render plus ffmpeg mux is solid (`make.mjs:59-97`).
   - The CI concurrency of 3 is fine (`publish-diagram.yml` `CONCURRENCY: "3"`).
   - There is no audio-asset step for music or SFX.
   - The fonts problem described under D5 also affects CI.
   - `tech-render.yml` is render-only (no publish), as designed.

### (e) Not covered above: the new signatures from §5.3

The table above checks the 10 September signatures. The style has since moved on (§5.3): chapter pill with progress dots, recurring fictional product, device mockups, status pills after each action, recap mosaic, live mini-charts, photo-to-grid, photo cut-aways, closing chain line, and the letter-morph headline transition with strip-wipe exit (§5.2 #8). A keyword search of `tech-render/src/DiagramExplainer.tsx` finds none of these — the only related element is a progress bar (`DiagramExplainer.tsx:131`). Treat them as ❌ missing; the chapter pill and status pills are the cheapest (S) and most recognisable of the set.

---

## 10. Originality guardrails — match the *style*, not the channel

Policy context (from our 2026-10-04 doc, which cites YouTube's July-2025 "inauthentic content" monetisation update
and the reused-content rules): channels get demonetised for content that is *repetitive / templated with minimal
narrative* or *reused from others*. Copyright risk is separate: scripts, specific diagrams, thumbnails and
characters are protectable expression; a general look (dark bg, cards, progressive reveal) is not.

**Do (safe to adopt — these are genre conventions):**
- Narration-ordered reveal, simulated request/response flows, typed code, counters, status pills, checklist-fills,
  comparisons, recap mosaics, chapter pill + progress dots, no-music voice-forward mix.
- A **running example of our own** — invent our product universe (e.g. a fictional bookstore / ride app / bank
  with its own name, domain, IDs, personas). Never "CxB Cart", `cxbcart.com`, "Order 8812", "Maya", or a
  "… Academy" promo card.
- Our own palette and type: pick tokens that are *ours* (we already have cyan/amber/green/violet/red on
  `#0a0e16` in `DiagramExplainer.tsx`); keep a distinct headline font (not Montserrat ExtraBold + purple keyword +
  purple underline, which is their exact headline lock-up), and our own logo bug.

**Don't (copy risk):**
- Don't re-tell their specific scripts or chapter lists (e.g. "15 API best practices" in their order, "20 concepts
  with one online store", "8 API Laws"). Choose our own topic angle and our own ordering; write from primary docs
  (RFCs, vendor docs, source code), not from their transcript.
- Don't reproduce their diagram compositions or thumbnails (e.g. "7 CODING HABITS" symbol-tile row, NVIDIA→grid,
  "~~LLM~~ NCM"); don't trace frames.
- Don't reuse their title formulas verbatim *as a series*: "I Bet Nobody Has Ever Explained X Like This",
  "The Most Confused Topic Finally Makes Sense", "N Laws of Senior …". (Formulas aren't owned, but a channel that
  mirrors another's exact title series + look reads as a clone to viewers and reviewers. They themselves borrow
  "in 100 Seconds" from Fireship and "Laws" from Kantan Coding — not a model to follow.)
- Don't download their media into the repo, and don't cut clips from them (reused-content strike + copyright).

**Prove originality (YPP appeal evidence):** keep each episode's spec, script, sources list and render logs in
git (we already do); vary structure across episodes (not every video is "N items"); our own voice settings and,
before monetising, a licensed TTS (see 2026-10-04 doc on edge-tts vs Azure Speech).

---

## 11. Sources

**Channel / catalogue (fetched 2026-12-22):**
- Channel: https://www.youtube.com/@TheCloudXBerry · About: https://www.youtube.com/@TheCloudXBerry/about
- Long-form list: https://www.youtube.com/@TheCloudXBerry/videos (yt-dlp flat-playlist, 201 entries; approximate
  dates via `youtubetab:approximate_date`) · Shorts list: https://www.youtube.com/@TheCloudXBerry/shorts (346)
- Udemy link on About page: https://www.udemy.com/course/the-complete-backend-system-design-guide/ · e-book store
  named in descriptions: https://cxbacademy.com/ · site: https://www.cloudxberry.com/

**Videos analysed from full files (frames + audio + auto-captions):**
- https://www.youtube.com/watch?v=VLlPJOjxvGQ (CUDA, 2026-12-19)
- https://www.youtube.com/watch?v=x2lbB2lGqAo (15 API Best Practices, 2026-12-10)
- https://www.youtube.com/watch?v=NWOsfd8pnQY (API Security Laws, 2026-12-13)
- https://www.youtube.com/watch?v=7uTGxYXR2ZU (Backend System Design 27 min, 2026-12-18)

**Videos analysed from YouTube storyboard frames only (320×180):**
- https://www.youtube.com/watch?v=txE9MO7Vwl4 (oldest, ≈Jan 2026) · https://www.youtube.com/watch?v=qvjRcZcW8CY
  (LINUX, Jul 28 2026) · https://www.youtube.com/watch?v=7yNvsFrwpp0 (MCP vs API) ·
  https://www.youtube.com/watch?v=mZ27vUoOEB0 (Backend Ecosystem) · https://www.youtube.com/watch?v=JcYMtYbNUhU
  (7 Coding Laws) · https://www.youtube.com/watch?v=TR0RU2pmMeA (Networking)

**Exact metadata (upload date, likes, chapters, descriptions) for the 16 newest uploads:** vYOEGnJ-3zk,
xv88vzfVm64, VLlPJOjxvGQ, 7uTGxYXR2ZU, DUyYDwIEbMg, cH2HaGXKHXk, 7eInvwz7m7U, NWOsfd8pnQY, idvilW1USLs,
PAg0wgICSpw, x2lbB2lGqAo, nVOIQfNvdpQ, 4ooLKBeIp_E, Su46Pzd-8_8, Uoo7Yef3_Fo, Mc4LewTqodQ (each at
`https://www.youtube.com/watch?v=<id>`).

**Thumbnails:** `https://i.ytimg.com/vi/<id>/hqdefault.jpg` for qvjRcZcW8CY, TR0RU2pmMeA, 7yNvsFrwpp0,
mZ27vUoOEB0, Nxy_UROEkd4, XFNggsFFZJw, JcYMtYbNUhU, -40xErgJIBg, _lTECv25N2U, SMYzc9FMXj0, gjCBASA-1as,
LJ_HY0AKZnM, vYOEGnJ-3zk, xv88vzfVm64, VLlPJOjxvGQ, 7uTGxYXR2ZU, DUyYDwIEbMg, cH2HaGXKHXk, NWOsfd8pnQY,
idvilW1USLs, PAg0wgICSpw, x2lbB2lGqAo, nVOIQfNvdpQ, NrqScxAqz44.

**Repo context:** `docs/research/2026-09-26-cloudxberry-animation-dissection.md`,
`docs/research/2026-10-04-diagram-channel-automation-research.md`,
`docs/research/2026-09-26-audio-synced-animations-research.md`.

**Tools:** yt-dlp 2026.12.06, ffmpeg N-129650 (2026-12-08). Analysis scripts and media were kept outside the repo
(session scratchpad), per the house rule.
