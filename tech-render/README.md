# tech-render — diagram-style explainer lane (the "ByteByteGo style" pipeline)

One spec file = one video. The composition (`src/DiagramExplainer.tsx`) is fully
spec-driven: narration beats, headline chapters, panels, self-drawing edges,
badges, takeaways, outro — all data in `specs/*.json`. This is the production
home of the style prototyped in `../diagram-lab/video` (kept as the lab).

## Render an episode

```bash
cd tech-render
npm install                # once (same pinned remotion as urdu-render)
node make.mjs specs/2026-10-05-btree.json            # TTS + timeline + shape-check
node make.mjs specs/2026-10-05-btree.json --render   # + muted render + premix/mux → out/<id>.mp4
```

Render flags that matter (env): `CONCURRENCY` (default 1 — raise on a runner
with free RAM), plus the Robustness Law baked in: **muted jpeg render +
ffmpeg premix/mux** — the audio mix never runs inside the browser.
Picture quality is explicit: `--jpeg-quality=95` (Remotion's default 80 rings around
the thin borders, small mono text and glows on the dark UI) and H.264 `--crf=17`
(default 18); override with `JPEG_QUALITY` / `CRF`. The mux copies this video stream,
so it is the final picture YouTube receives. `LOUDNORM=off` skips the loudness master.

## Narration pacing (`beatGapMs()` in `audio.mjs`)

The silence after each beat is no longer a fixed 350 ms: a narrator breathes longer
before a new section and lets a question or a number land. Derived from the spec (no
new fields), first match wins:

| after beat *i* … | gap |
|---|---|
| beat *i+1* starts a chapter (`chapters[].beat`) | 800 ms |
| beat *i+1* is an element's `until` (exit fade must fit — EXIT_FRAMES = 10) | 400 ms |
| beat *i* ends with `?`, or reveals a counter / compare | 500 ms |
| otherwise | `spec.gapMs` ?? 300 ms |

`spec.gapMs` still sets the normal gap (the long rules never go below it). Captions,
animation, SFX and the narration premix all read the same `beats[].startMs` from
`buildTimeline()`, so they stay in sync. Episode length barely moves (SSH spec: 30.9 s of
gaps vs 31.5 s fixed). make.mjs logs the gap histogram.

## Music bed + SFX (`audio.mjs`, `make-sfx.mjs`, `sfx/`)

After the narration premix, `make.mjs` can lay a quiet ambient bed and a few cue
sounds under the voice (one extra ffmpeg pass → `out/<id>-mix.wav` → muxed):

| spec | effect |
|---|---|
| `"audio": {"music": true, "sfx": true}` | explicit switch per layer |
| no `audio` / a key left out | that layer defaults to **on for `longform:true`**, **off otherwise** |

Both off → the narration wav is muxed exactly as before (same files, same commands).

- **Assets** — `sfx/*.flac`, synthesized from math by `node make-sfx.mjs` (ffmpeg
  lavfi `aevalsrc` + a seeded `anoisesrc`; no samples, no licences). Committed, so a
  render never regenerates them; re-run the script only to change a sound. `pop`
  (element appears), `whoosh` (chapter change), `tick` (typing reaches a new line),
  `chime` (status badge / outro).
- **Music beds** — `BEDS` in `make-sfx.mjs`: 7 calm loops, all procedurally synthesized
  in plain JS (licence-clean), seamless by construction (every frequency a whole number
  of cycles per loop, every envelope periodic), content mostly under ~600 Hz:

  | bed | key / progression | loop | texture |
  |---|---|---|---|
  | `drift` | Dmaj9 ⇄ Bm9 | 24 s | the original pad (same math) |
  | `harbor` | Cmaj9 – Am9 – Fmaj9 – G6/9 | 32 s | slow walk, no rhythm |
  | `lantern` | Am9 – Fmaj7 – Cmaj7 – Em7 | 32 s | soft eighth-note arpeggio (60 bpm feel) |
  | `orbit` | Ebmaj9 ⇄ Abmaj7 (lydian) | 24 s | wide detune, slow upper-partial swell |
  | `circuit` | Gm9 – Ebmaj7 – Bbmaj7 – Fsus2 | 32 s | root heartbeat at 75 bpm |
  | `dawn` | Fadd9 – Dm7 – Bbmaj7 – Csus4 | 32 s | sparse pentatonic bells |
  | `still` | D open fifths, F#4 ⇄ B3 colour | 24 s | minimal drone |

  Not committed: `ensureBed()` synthesizes a bed into `out/beds/<name>-<hash>.wav` the
  first time a render needs it (~1–2.5 s; the hash covers the definition, so an edit never
  reuses a stale wav). `node make-sfx.mjs --beds` writes all of them to listen to.
  **Which bed** — `bedPlan()` in `audio.mjs`: an FNV-1a hash of `spec.id` picks bed A and a
  different bed B (stable across re-renders, spread across episodes); with chapters the bed
  alternates A/B at each chapter start (skipped when < 20 s from the previous switch or
  the end), with a 3 s equal-power (`qsin`) crossfade starting 2 s before the chapter's
  first beat — i.e. inside the 800 ms chapter pause and the whoosh. Each bed is trimmed
  to the old pad's loudness (`LEVELS.bedRefLufs`, measured with loudnorm at mix time), so
  `LEVELS.bed` means the same level whichever bed plays; ducking is unchanged.
- **When** — `sfxEvents()` mirrors the composition's timing rules (beat start,
  `atWord`, `STAGGER_FRAMES`, status landing, window typing span, takeaways, outro,
  chapter starts; without chapters, a headline swap that changes the accent colour).
  Constants are copied from `src/DiagramExplainer.tsx` — keep them in step. Density
  cap: ≥120 ms between any two cues, same-kind cues further apart (one pop per
  staggered cluster), and ≤ 1 cue per 1.5 s on average (low-priority cues dropped first).
- **Levels** (`LEVELS` in `audio.mjs`) — the bed is sidechain-ducked under the voice and
  sits **~18 dB below the speech** (the quiet end of the research's -12..-18 dB; the
  reference channel is voice-only, audit §6); cue peaks land at ~10–15 % of the voice
  peak. Mono sources (voice, SFX) go to both channels at full level, so the voice plays
  exactly as loud as in a voice-only episode. An `alimiter` (auto-level off, 5 ms
  lookahead compensated) at -0.5 dBFS only catches stray peaks. Measured on the B-tree
  demo (real edge-tts): voice -20.5 dB RMS in speech, bed under it -38.5 dB, integrated
  -17.0 LUFS both for the voice alone and for the final mix, peak -1.0 dBFS. Standard
  filters only (`sidechaincompress`, `amix`, `adelay`, `afade`, `pan`, `alimiter`) —
  works on the runner's apt ffmpeg; the `-filter_complex_script` → `-/filter_complex`
  (ffmpeg 8+) fallback applies to this pass too.
- **Loudness master** (`masterLoudness()` in `audio.mjs`) — the soundtrack (mix, or the
  bare narration when both layers are off) is mastered to **-14 LUFS integrated, -1 dBTP**
  with a two-pass `loudnorm` before the mux (YouTube turns loud uploads down but never
  quiet ones up; -17 LUFS played ~3 LU quieter than its neighbours). Pass 1 measures;
  if the static gain would push true peaks past -1 dBTP, a `volume` + `alimiter` at
  -2 dBFS runs first (delay-compensated) and is measured again, so pass 2 stays
  **linear** (one static gain, no loudnorm dynamic-mode pumping); output 48 kHz. The log
  prints input → output LUFS/dBTP/LRA, then the final mp4's loudness after AAC.
  `LOUDNORM=off` skips it. The Urdu lane uses the same function on its rendered mp4s.
  Measured on the 6-beat fixture (real edge-tts, bed + SFX on): mix -16.5 LUFS /
  -1.8 dBTP → master -14.0 LUFS / -1.8 dBTP (linear).
- **Audio only** — `node make.mjs specs/<id>.json --audio-only` runs TTS + premix + mix +
  master and stops at `out/<id>-master.wav` (no Remotion render) — for tuning the mix.

## Spec format (see check-spec.mjs for the enforced rules)

| field | what |
|---|---|
| `beats[]` | narration sentences — one idea each; TTS + word timestamps are generated from these |
| `accentPerBeat[]` | chapter color per beat: `cyan · amber · green · violet · red` |
| `hook` | `{beat, text}` — the typewriter SQL/code chip |
| `headlines[]` | `{beat, parts:[{t, tint?}]}` — chapter headline swaps |
| `badges[]` + `badgeFadeBeat` | the numbered job chips strip |
| `panels[]` | `{id, title, sub, badge?, x,y,w,h, beat, db?, color?}` — pop when their beat is spoken |
| `edges[]` | `{id, path:"M …", beat, color?, label?, lx,ly?, dash?, pulse?}` — draw-on in narration order; `pulse` = thickens while its own beat is spoken |
| `takeaways[]` + `takeawaysBeat` | the closing comparison build (diagram shrinks up) |
| `outro` | final lockup chip |

Coordinates are 1920×1080 absolute; captions live below y≈940 (checker warns).
`node check-spec.mjs specs/<id>.json` exit-codes on any violation.

## Pipeline integration

- **`.github/workflows/tech-render.yml`** — manual dispatch: renders a spec on a
  runner (no local RAM needed), uploads the mp4 as an artifact.
- **`.github/workflows/publish-diagram.yml`** → `publish-diagram.mjs` — **the
  full auto pipeline**: no inputs needed. It picks the next idea from
  `specs/topic-ideas.json` (seeded from the niche research: DB/SQL internals),
  asks the AI to write the spec (`write-spec.mjs` — house style + schema in the
  prompt, check-spec as syntax oracle with 2 repair retries), renders, then
  uploads → thumbnail → state. Needs a free LLM key in repo secrets:
  `gh secret set GROQ_API_KEY` (console.groq.com) **or** `GEMINI_API_KEY`
  (aistudio.google.com). `--topic "X"` overrides the auto-pick; `demo: true`
  runs a shortform chain-test that never uploads.
- Publishing law unchanged: a video uploads only when the spec is `longform:true`
  AND the render is ≥ 300s. Demo-length specs always run in test mode.
- The old `publish.yml` → quarry-render lane is untouched; flip the cron over
  when the first auto longform episode has been through the chain once.

## Writing specs

Hand-write them (like `specs/`) or generate: the spec format is deliberately
LLM-friendly — prompt for beats + layout JSON, then ALWAYS run check-spec as
the syntax oracle with one repair-retry before rendering (same pattern as the
Mermaid/D2 lanes in the research doc).

## Running example (Byteburger)

Every AI-written spec uses the channel's own recurring world, defined in
[universe.mjs](universe.mjs): **Byteburger**, a burger-delivery app
(`api.byteburger.test` — `.test` is a reserved domain, never a real site),
with Noor (user 42), rider Sam, on-call engineer Priya, restaurant Bun Stack and
orders from #4096. Recurring people and IDs make abstract mechanisms concrete
across episodes. Edit the world in that one file; `write-spec.mjs` injects it
into the prompt. `check-spec.mjs` rejects another channel's example world
(store, persona, order numbers — see the research audit §10).

## Licensed voice (not built yet — what it would take)

The narration is edge-tts: Microsoft's *unofficial* read-aloud endpoint (no key, no
licence for commercial use, throttles bursts — hence the long backoff in `tts/tts.py`).
The licensed drop-in is **Azure AI Speech** — the same neural voices
(`en-US-GuyNeural` etc.), so episodes would sound the same:

- **Needs**: an Azure Speech resource → `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION`
  as repo secrets; `pip install azure-cognitiveservices-speech` in the workflows.
- **Voice choice**: keep `spec.voice` (`TTS_VOICE`) — same names; `spec.rate`
  maps to SSML `<prosody rate="+6%">`.
- **Cost**: neural TTS is billed per character (~US$15–16 per 1M characters
  pay-as-you-go; free tier 0.5M chars/month — check the current price page). An
  ~8-min episode is ~1,400 words ≈ 8–9k characters → **≈ US$0.15 per episode**;
  the free tier alone covers ~50 episodes a month.
- **Where it plugs in**: only `one(b)` in `tts/tts.py`. Replace the
  `edge_tts.Communicate(...).stream()` loop with a `SpeechSynthesizer`
  (output format `Audio24Khz48KBitRateMonoMp3`, `AudioOutputConfig(filename=out)`)
  and collect `synthesis_word_boundary` events — `audio_offset` and `duration` are
  in 100-ns ticks like edge-tts', so `{'w': text, 's': offset // 10**4, 'd': ...}`
  stays the same. The output contract (`beat-NN.mp3` + `tts-durations.json` with
  word timings) is unchanged, so `make.mjs`, captions, `atWord` and the SFX timeline
  need no change. Pick the backend with an env switch (e.g. `TTS_BACKEND=azure`
  when the key is set) so local runs without a key keep using edge-tts.
