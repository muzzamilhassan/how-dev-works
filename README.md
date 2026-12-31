# How Dev Works — channel engine

Everything for the **How Dev Works** dev-explainer channel in one place:
topic brain → render dispatch → YouTube upload. YouTube-only pipeline (FB/IG later).

**Channel:** How Dev Works (`@HowDevWorks`) — niche: "how software actually works"
**Style:** Dark Mode Minimalist Tech — calm animated 8–12 min deep-dives
**Branding/copy-paste package:** [BRANDING.md](BRANDING.md) · full research: automation repo `research/tech-channel-branding-2026-09.md`

## Second lane — The Sealed Histories (Urdu)

Same repo, same Google account (**muzzamilhassandev@gmail.com**), second channel: **The Sealed Histories** (`@TheSealedHistories`), a **Brand Account** for Urdu documentary shorts. Rendered locally by [urdu-render/](urdu-render/) (Remotion, Nastaliq/Naskh fonts, Pexels/Pixabay clips), uploaded via `tools/urdu-channel.mjs` with `URDU_YT_REFRESH_TOKEN` (consent picks The Sealed Histories brand identity — the lane split happens on the consent screen, `whoami` guards against the wrong lane). Setup: [docs/urdu-youtube-automation.md](docs/urdu-youtube-automation.md).

## Pipeline (weekly, autonomous)

```
daily.dev (webdev/programming/ai)                quarry-render (public render factory)
        │  topic-bank.yml — daily 05:45 PKT              │
        ▼                                                │
state/tech-topic-bank.json ── top 'new' idea ──▶ publish.yml (Tue/Fri 23:30 UTC)
        │                                                │  1. dispatch tech-video.yml
        │                                                │  2. wait for render (~30-50 min)
        └────────── mark topic used ◀────────────────────┘  3. download artifact
                                                         │  4. upload + schedule US-evening slot
                                                         ▼
                                               YouTube (private → scheduled public)
```

- **Render stays in [quarry-render](https://github.com/muzzamilhassan/quarry-render)** (engine + its Groq/Gemini secrets live there — no engine duplication, no cross-repo copy drift).
- **This repo owns the channel:** topics, publish decisions, upload tokens, upload log.

## Workflows

| Workflow | When | What |
|---|---|---|
| `Topic Bank` | daily 00:45 UTC | scores daily.dev trends → `state/tech-topic-bank.json` (committed back) + phone push of top 3 new ideas |
| `Trend Radar` | daily 06:30 UTC | scans HN front page, Reddit top/week (6 subs, optional), Google Trends RSS, Techmeme, GitHub Trending + YouTube charts → explainer-shaped hits become `wave` topics (72h, max 2/day); Google News amplifier promotes an existing bank topic when its keyword spikes vs the previous week; everything else = phone suggestion. Rationale: [docs/research](docs/research/2026-09-23-hot-topics-and-trend-platforms.md) |
| `Publish` | Tue/Fri 23:30 UTC + manual | picks topic (input, or top idea from bank) → renders in quarry-render → uploads to YouTube, scheduled at next Tue/Fri 19:30 ET slot → marks topic used → ntfy |
| `Urdu publish` | **Mon + Thu 06:00 PKT** (cron) + manual | The Sealed Histories lane: renders the next queued episode script (`state/urdu-queue.json`) in 9:16 → cuts promo Shorts → publishes episode + Shorts PUBLIC. Manual dispatch can render-only (upload=false). Setup: [docs/urdu-youtube-automation.md](docs/urdu-youtube-automation.md) |
| `Publish Short` | Wed/Sat 15:00 UTC + manual | repo variable `SHORT_SOURCE=concept`: a standalone 60-90 s concept Short — the next idea in tech-render/shorts/ideas.json, script by write-short.mjs (AI + check-short repair loop) unless the idea names a ready spec, rendered by ConceptShort (serif headline, one evolving diagram card) via make.mjs; cover frame = thumbnail. Ideas with `"kind": "compare"` become "X vs Y" comparison Shorts (ComparisonShort: two sides, 3-5 rounds with a winner each, round tabs, a verdict) — they alternate with concept Shorts. `diagram`: one chapter of the newest *public* diagram episode (make-short.mjs). `quarry`: the classic letterboxed render |

Shorts never touch the render repo: the vertical repack happens in this repo with ffmpeg.

## Manual run

Actions → **Publish** → Run workflow:
- `topic` — blank = auto-pick from topic bank
- `minutes` — target length (default 10)
- `fallback` — `true` = curated deep-dive script, guaranteed length (default)
- `test` — `true` = render + download only, NO upload (safe chain test)

## Secrets (set via `gh secret set`)

| Secret | Purpose | Status |
|---|---|---|
| `DAILY_DEV_TOKEN` | topic brain (free tier 5 req/day) | ✅ set |
| `NTFY_TOPIC` | phone notifications | ✅ set |
| `SECRET_WRITER_PAT` | cross-repo render dispatch + artifact download + state commits | ✅ set |
| `YOUTUBE_CLIENT_ID/SECRET` | Google OAuth app (same as other channels) | ✅ set |
| `TECH_YT_REFRESH_TOKEN` | THIS channel's upload token | ✅ set (verified via Verify YouTube token workflow) |
| `REDDIT_CLIENT_ID/SECRET` + `REDDIT_USERNAME/PASSWORD` | Reddit "script" app for the radar's r/top week scan (free, ~100 req/min) | ⬜ optional — radar skips Reddit without them |

### One-time Reddit app (optional — enables the radar's Reddit source)

1. Create a dedicated Reddit account (or use yours) → https://reddit.com/prefs/apps → **create another app…** → type **script**, name `how-dev-works-radar`, redirect `http://localhost`.
2. Client ID = the string under the app name; secret = the **secret** field.
3. `gh secret set REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET / REDDIT_USERNAME / REDDIT_PASSWORD` (username/password = the account's login, used for the password grant).

### One-time YouTube token (browser-only — nothing runs locally)

1. Google Cloud Console → **APIs & Services → Credentials** → your OAuth client → Authorized redirect URIs: add `https://developers.google.com/oauthplayground` → Save.
2. Open https://developers.google.com/oauthplayground → ⚙️ gear (top right) → tick **Use your own OAuth credentials** → paste this project's client ID + secret. Keep **Force approval prompt** + access type **offline** ticked.
3. Step 1 → paste scope `https://www.googleapis.com/auth/youtube` → **Authorize APIs** → sign in as the Google account owning @HowDevWorks → unverified-app warning: *Advanced → continue → Allow*.
4. Step 2 → **Exchange authorization code for tokens** → copy the `refresh_token`.
5. GitHub → repo **Settings → Secrets and variables → Actions** → New secret `TECH_YT_REFRESH_TOKEN`.
6. Actions → **Verify YouTube token** → Run workflow — it prints the channel the token belongs to (costs 1 quota unit, uploads nothing).

(Local alternative: `tools/get-refresh-token.mjs`.)

## Editorial gate

Auto-pick never publishes a raw trend headline as-is. [tools/editorial.mjs](tools/editorial.mjs) only lets a title through when it reads as *our* explainer: explainer-shaped ("How X Actually Works", "X vs Y", "Inside…"), about a mechanism, third-person, evergreen, and not promo, drama, a how-to tutorial or someone's career story. It is used by Publish, Publish Short (fallback pick), the diagram lane's wave pick, and the Trend Radar (failing stories become phone suggestions, not waves).

Hand-picked topics (`"curated": true` in `state/tech-topic-bank.json`) skip the gate and outrank regular ideas; only fresh waves that pass the gate outrank them. **Keep that reserve stocked** — when no open topic passes, Publish skips the slot and sends a GAP alert.

## State (committed by CI with `[skip ci]`)

- `state/tech-topic-bank.json` — open topic ideas + used history
- `state/pending-renders.json` — dispatched renders awaiting upload (topic ↔ run mapping)
- `state/published.json` — upload log (videoId, publishAt, artifactId — idempotency: an artifact never uploads twice)

## Tests

`npm test` at the repo root (no install needed — node:test only) runs `tools/*.test.mjs` and `test/*.test.mjs`: the editorial gate, the topic-bank rules (`tools/bank-rules.mjs` — wave prune, long-video and Shorts pick order), the Urdu episode validator and queue picker, and the diagram spec checker against the committed specs plus a small fixture (`test/fixtures/`). CI: `.github/workflows/tests.yml` on push / pull request.
