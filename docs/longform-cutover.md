# Long-form cutover: quarry-render → tech-render

Status: **plan only**. Nothing in this document has been switched on. The live long-form
lane is still `publish.yml` → `publish.mjs` → the external `quarry-render` repo.

## 0. What runs today

| | Old lane (live) | New lane (manual only) |
|---|---|---|
| Workflow | `.github/workflows/publish.yml` | `.github/workflows/publish-diagram.yml` ("Publish diagram episode") |
| Trigger | cron `30 23 * * 2,5` (Tue + Fri 23:30 UTC) + dispatch | `workflow_dispatch` only, no schedule |
| Script | `publish.mjs`: dispatches `quarry-render/tech-video.yml`, waits, downloads the artifact | `publish-diagram.mjs`: renders in this repo (`tech-render/make.mjs`) |
| Topic source | `state/tech-topic-bank.json` (wave > curated > score, editorial gate, upload ledger dedupe) | wave from the same bank (editorial gate) → else next `status:"new"` idea in `tech-render/specs/topic-ideas.json` |
| Script/spec | quarry-render's AI writes the script | `tech-render/write-spec.mjs` (Groq / Gemini) → `check-spec.mjs` with a 3-attempt repair loop |
| Upload | private + `publishAt` = next Tue/Fri 23:30 UTC slot | same: private + `publishAt`, plus thumbnail, `state/published.json` (`style: "diagram"`) |
| Length law | < 300 s never uploads | same (`longform:false` specs never upload; longform < 300 s gets parked as `too-short`) |

Shorts (`publish-shorts.yml` → `publish-short.mjs`) also render in quarry-render. They are **out of
scope** here and keep working after the cutover.

## 1. One-time manual step: publish the first episode

The first diagram episode is hand-written and already registered:
`tech-render/specs/2026-12-24-why-is-my-query-slow.json`. It is listed in `tech-render/specs/index.json`
as `status:"new"`, `longform:true` and has topic `Why Is My Query Slow?` (idea `db-01`). It passes
`check-spec` with 0 warnings (est. ~519 s). A full local render (`CONCURRENCY=4 node make.mjs … --render`, 2026-12-23) came out at 500.5 s, 1920×1080 with AAC narration.

**Before you dispatch:**
1. Merge the branch with the spec, the `index.json` entry and the two `publish-diagram.mjs` fixes into
   `main`. The workflow checks out the branch you run it from, and its "Commit state" step pushes
   to that same branch.
2. The secrets the old lane uses must already exist: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`,
   `TECH_YT_REFRESH_TOKEN`, `SECRET_WRITER_PAT` (for the state push) and `NTFY_TOPIC` (optional).
   An explicit spec does **not** need `GROQ_API_KEY` or `GEMINI_API_KEY`.
3. **Slot collision: read this.** Both lanes book the same Tue/Fri 23:30 UTC slots.
   `publish-diagram.mjs` now skips any slot that is already in `state/published.json`. `publish.mjs`
   (the live lane, unchanged) does **not**, and every cron run books the next slot. So the old
   lane's next cron run can land on the slot the diagram episode just took. Pick one:
   - **(recommended)** Publish the first episode as part of the cutover (§2). The old lane then has
     no cron left to collide with.
   - Or disable `publish.yml` for one cycle (Actions → Publish → ⋯ → Disable workflow), dispatch
     the diagram episode, then re-enable it after the slot the episode took.
   - Or dispatch it, then check YouTube Studio → Content → Scheduled. If two videos share a time,
     move one of them by hand.

**Dispatch:** Actions → **"Publish diagram episode (render → YouTube)"** → Run workflow → branch `main`:
- `topic`: *(blank)*
- `spec`: `specs/2026-12-24-why-is-my-query-slow.json`. The full path
  `tech-render/specs/2026-12-24-why-is-my-query-slow.json` works too, because matching uses the
  file name.
- `demo`: `false`
- `test`: `false`

**What the run does** (checked against `publish-diagram.mjs`):
1. The trend radar runs. It is non-fatal and does not change which spec gets rendered.
2. `--spec` finds the ledger entry by file name. Since this branch, an unregistered spec path
   **fails the run**. Before, it silently rendered the first other `status:"new"` spec, which today
   would be the demo-length `backend-ecosystem` spec.
3. The entry is set to `rendering` with a `claimedAt` stamp. Then `make.mjs … --render` runs
   (TTS → muted render → narration premix → mux), and ffprobe measures the duration.
4. The run checks `longform:true`, at least 300 s and no `test`. Then it does YouTube metadata
   research (non-fatal) and calls `videos.insert` with `privacyStatus: "private"` and
   `publishAt` = the next free Tue/Fri 23:30 UTC slot. It attaches a thumbnail from
   `tools/thumbnail-factory.mjs`. This matches `publish.mjs` (same slots, same private-then-scheduled
   status, same category 27).
5. State: a `state/published.json` entry (`style:"diagram"`, `spec`), the index entry becomes
   `done` with `rendered:{at,dur,videoId}`, idea `db-01` in `topic-ideas.json` becomes `used`,
   and the workflow commits `state/` and `tech-render/specs/` back.

Afterwards, check the video in Studio: its schedule, title (from `research()`, falling back to the
topic) and thumbnail.

## 2. Cutover checklist

### 2.1 Preconditions
- [ ] §1 is done and the first episode is acceptable on YouTube.
- [ ] `gh secret set GROQ_API_KEY` (free key from console.groq.com). This is the default writer.
      `GEMINI_API_KEY` (aistudio.google.com) is used only if Groq is not set. Without either key,
      `write-spec` exits non-zero and the run fails with a GAP push. Nothing gets uploaded.
- [ ] **AI spec dry run:** dispatch "Publish diagram episode" with `topic` blank, `spec` blank,
      `test=true`. Expect: the next idea (`db-02` once `db-01` is used) → write-spec →
      check-spec OK → render ≥ 300 s → "TEST mode — skipping upload".
      ⚠ Test mode marks the idea `tested` and the index entry `done`. If you want that topic
      for a real video, set the idea back to `"new"`, or set the index entry back to `"new"` so the
      tested spec gets reused.
- [ ] Watch the dry-run video in full: a generated spec is the biggest quality risk (§3).
- [ ] Old lane drained: `state/pending-renders.json` has no renders waiting, and no successful
      `quarry-render/tech-video.yml` run is still waiting to be uploaded. Otherwise run
      **Publish** once by hand (it uploads a waiting render first).

### 2.2 Required code change before scheduling: upload-ledger dedupe
`publish.mjs` never auto-picks a topic whose title already appears in `state/published.json`.
`publish-diagram.mjs` does not do this yet: a wave title the old lane already uploaded could be
made again. Add this to the diagram lane's two auto-picks (wave and idea):

```js
// near the top of main(), after loading the index
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const alreadyUp = new Set(loadJson(PUBLISHED_FILE, { uploads: [] }).uploads
  .flatMap((u) => [norm(u.topic), norm(u.title)]).filter(Boolean));
// wave pick:  … && pickable(t) && !alreadyUp.has(norm(t.title))
// idea pick:  ideas.ideas.find((i) => i.status === 'new' && !alreadyUp.has(norm(i.topic)))
```

### 2.3 The editorial gate (`tools/editorial.mjs`)
- Wave topics (raw trend titles) already pass through `pickable()` in `publish-diagram.mjs`, the same
  gate `publish.mjs` uses. **Keep it.** It is what stops course ads, podcast titles and
  first-person posts from becoming episodes.
- Ideas in `topic-ideas.json` are hand-picked, so they skip the gate by design. The same applies to
  `curated:true` bank topics. When you add ideas, keep them evergreen mechanism titles.
- The manual `topic` input bypasses the gate (the owner's choice), just as in `publish.mjs`.
- Overlap: `db-08` "How a Query Planner Thinks" and `db-09` "Why LIKE '%text%' Kills Your Database"
  are each one chapter of the first episode. Before they come up (in order, after
  `db-02`…`db-07`), either make them clearly deeper follow-ups or set them to `"used"`.

### 2.4 Schedule move (one commit, both files)
`publish.yml`: delete the `schedule:` block. Keep `workflow_dispatch` so you can roll back and drain:
```yaml
on:
  # schedule moved to publish-diagram.yml (long-form cutover) — see docs/longform-cutover.md
  workflow_dispatch:
    inputs: …            # unchanged
```
`publish-diagram.yml`: add the same cron.
```yaml
on:
  schedule:
    # Tue + Fri 23:30 UTC = 19:30 ET — video lands scheduled for the NEXT free slot
    - cron: '30 23 * * 2,5'
  workflow_dispatch:
    inputs: …            # unchanged
```
Scheduled runs pass empty `inputs.*`. The step maps them to `IN_TEST=""`, `IN_DEMO=""` and
`IN_SPEC=""`, so no flags are added: full auto, longform, upload. This needs no other change.
Optionally fill the topic-ideas list or spec backlog first. Each slot uses one idea, and only
`db-02`…`db-NN` are left.

### 2.5 How a spec gets written each slot (after the cutover)
1. A trend-radar wave, if one is live, passes the editorial gate and has not been uploaded already
   (§2.2), becomes the topic, with a "why now" note for the AI.
2. Otherwise the next `status:"new"` idea in `topic-ideas.json` is used.
3. If `index.json` already has a `status:"new"` spec with that topic, it is used as-is. This is how
   to queue a hand-written episode: write it, register it, and give it the same topic as an idea.
4. Otherwise `write-spec.mjs --topic … --longform` asks Groq (or Gemini) using the house style
   (`STYLE_RULES`/`SCHEMA_RULES`, the Byteburger world from `universe.mjs`). It runs `check-spec`,
   feeds errors back for up to 3 attempts, then registers the spec in `index.json`.
5. `make.mjs` runs `check-spec` again before rendering. A longform render under 300 s gets the
   status `too-short`, is not uploaded, and its topic stays open for a longer rewrite.

### 2.6 Rollback
1. Revert the schedule-move commit: the cron goes back to `publish.yml` and leaves `publish-diagram.yml`.
   The two lanes share nothing except `state/published.json`, `state/tech-topic-bank.json` and the
   slots, so a revert is enough.
2. If a run died mid-render, `index.json` can show `rendering`. The next diagram run resets any
   entry older than 3 h. To reset it by hand, set it to `"new"` and delete `claimedAt`.
3. To pull a bad upload: delete it with `delete-video.yml`, then remove its entry from
   `state/published.json`. Set the index entry and idea back to `"new"` if the topic should be
   made again.

## 3. Risks

| Risk | Why | Mitigation |
|---|---|---|
| **AI spec quality** | A free-tier LLM writes the whole episode: wrong facts, flat pacing, panels that overlap. | `check-spec` is the law (shape, beat count/length, ≥330 s estimate, layout rules) and has a 3-attempt repair loop. It catches *shape* problems, not *wrong facts*. So: run the §2.1 dry run first. For the first few weeks, keep a hand-written or reviewed spec queued (§2.5 step 3), and watch each upload in its private window before it goes public. |
| **TTS throttling** | edge-tts is an unofficial endpoint. It drops bursts (close code 1006), so ~100 beats run one after another. | `tts.py` waits between beats and backs off (5/15/30/45/60 s, 6 attempts per beat). A run that still fails uploads nothing. Fix it by re-running. Long term: the licensed voice (task #13). |
| **Runner time budget** | Ubuntu runner: npm ci + apt ffmpeg + TTS (~100 beats) + a ~9 min render at `CONCURRENCY=3` + upload. | The job timeout is 120 min (`publish.yml` has 100). If runs get close to it, lower the beat count (85–95 beats keeps more than 300 s). If a run gets killed, the crash latch resets `rendering` after 3 h. Watch the first 3 runs' timings. |
| **Slot double-booking** | `publish.mjs` does not check for slots that are already taken. | After the cutover only one lane has a cron. `publish-diagram.mjs` skips taken slots. |
| **Topic list runs out** | Each slot uses one `topic-ideas.json` idea. | When the list is empty, a GAP push is sent and nothing is uploaded. Top up the list. Waves keep coming from the radar. |
| **State push fails** | The ledger is not saved, so the next run could re-render or re-upload. | The workflow sends an ntfy alert and fails. (The silent `git pull --rebase \|\| true` is task #16.) |
