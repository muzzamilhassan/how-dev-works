# How Dev Works — project audit: video animation quality and production pipeline (as of 2026-12-24, HEAD cb36e7c)

Method: local code audit of this repo (read-only). All "Source" links are repo-relative file paths with line numbers. Density numbers come from a throwaway script run over the three 2026-12-24 specs (see "Spec density measurements" below). Two Remotion facts were checked against remotion.dev. Nothing was rendered.

## 1. What visual vocabulary does DiagramExplainer.tsx support, and what is missing compared to a polished explainer?

### Takeaway
The diagram lane is one 1,965-line Remotion component. It draws a dark "blueprint" canvas with absolutely positioned flat cards, three fake window types, SVG arrows that draw themselves, flow dots, status pills, odometer counters, a two-column compare block, a headline, a chapter pill, karaoke captions and takeaways. Almost every motion is a single spring pop (scale 0.72→1 plus opacity) or a 10-frame fade. There is no camera (pan, zoom or focus), no dimming of inactive elements, no syntax highlighting, no charts or images, no morphing, and no real scene transition. All text is small for 1080p: 13–24 px for everything except the 46 px headline and the 44 px counters.

### Cited Findings
**Architecture**
- The whole video comes from `props.spec`: one composition renders any topic, and narration beats drive headline swaps, panel pops, edge draws and captions. — [tech-render/src/DiagramExplainer.tsx:14-16](tech-render/src/DiagramExplainer.tsx)
- Spec element types are headlines, badges, panels (card / terminal / browser / phone), edges with optional flow, counters, statuses, compares, takeaways, chapters, hook, outro, plus a `scenes` boolean. — [DiagramExplainer.tsx:21-125](tech-render/src/DiagramExplainer.tsx), [1813-1826](tech-render/src/DiagramExplainer.tsx)
- Canvas: fixed 1920×1080 at 30 fps. Every coordinate in a spec is an absolute pixel value. — [tech-render/remotion/Root.tsx:185-201](tech-render/remotion/Root.tsx), [tech-render/README.md:71](tech-render/README.md)

**Design tokens**
- One dark palette: BG `#0a0e16`, panel `#131b2c`, border `#2b3b55`, and 7 accent colours (cyan, amber, green, violet, red, orange, pink). The comment calls it the "ByteByteGo grammar: dark, one idea, accent = chapter". — [DiagramExplainer.tsx:129-146](tech-render/src/DiagramExplainer.tsx)
- Status tones are fixed: ok = green, err = red, warn = orange, info = cyan. — [DiagramExplainer.tsx:147-154](tech-render/src/DiagramExplainer.tsx)
- Background is a faint 64 px grid at 0.35 opacity, plus a 4 px progress bar along the top. — [DiagramExplainer.tsx:303-324](tech-render/src/DiagramExplainer.tsx)

**Typography**
- Only two font files are loaded: Inter **Black** (declared weight 900) and JetBrains Mono **Regular** (400). — [tech-render/src/fonts.ts:220-225](tech-render/src/fonts.ts)
- The code nonetheless asks for mono weights 700/800 in many places: chip labels, statuses, counters, captions, takeaways. — e.g. [DiagramExplainer.tsx:652](tech-render/src/DiagramExplainer.tsx), [777](tech-render/src/DiagramExplainer.tsx), [869](tech-render/src/DiagramExplainer.tsx), [933](tech-render/src/DiagramExplainer.tsx), [1545](tech-render/src/DiagramExplainer.tsx)

**Font sizes on the 1080p canvas**

| Element | Size | Source |
|---|---|---|
| Headline | 46 px | [:346](tech-render/src/DiagramExplainer.tsx) |
| Card title | 19 px | [:735](tech-render/src/DiagramExplainer.tsx) |
| Card sub line | 14 px | [:740](tech-render/src/DiagramExplainer.tsx) |
| Card badge | 13 px | [:723](tech-render/src/DiagramExplainer.tsx) |
| Edge label chip | 16 px | [:1716](tech-render/src/DiagramExplainer.tsx) |
| Status pill | 14 px | [:776](tech-render/src/DiagramExplainer.tsx) |
| Chapter pill | 15 px | [:404-410](tech-render/src/DiagramExplainer.tsx) |
| Terminal / browser text | 16 px | [:982-983](tech-render/src/DiagramExplainer.tsx) |
| Phone rows | 15 px | [:984](tech-render/src/DiagramExplainer.tsx) |
| Compare rows / titles | 15 / 18 px | [:1827](tech-render/src/DiagramExplainer.tsx) |
| Counter number / label | 44 / 14 px | [:1446](tech-render/src/DiagramExplainer.tsx) |
| Karaoke captions | 24 px | [:932](tech-render/src/DiagramExplainer.tsx) |
| Takeaways | 30 px | [:869](tech-render/src/DiagramExplainer.tsx) |
| Footer | 14 px | [:954](tech-render/src/DiagramExplainer.tsx) |

**Animation and easing**
- Nearly every entrance uses one helper: `spring({damping: 12})` (`pop`). Panels scale `0.72 + 0.28·s` and fade with opacity `s`. — [DiagramExplainer.tsx:209-210](tech-render/src/DiagramExplainer.tsx), [679](tech-render/src/DiagramExplainer.tsx)
- Exits are a linear 10-frame fade in the gap before the element's end beat (`EXIT_FRAMES = 10`). — [DiagramExplainer.tsx:157-159](tech-render/src/DiagramExplainer.tsx), [212-220](tech-render/src/DiagramExplainer.tsx)
- Elements of the same kind that pop on the same beat are staggered 4 frames apart. — [DiagramExplainer.tsx:160-161](tech-render/src/DiagramExplainer.tsx), [238-254](tech-render/src/DiagramExplainer.tsx)
- `atWord` makes an element pop on a specific narrated word, using TTS word timings. — [DiagramExplainer.tsx:192-200](tech-render/src/DiagramExplainer.tsx)
- Edges draw on through strokeDashoffset with `spring({damping: 16})`, capped at 22 frames. Optional dashed style. `pulse` thickens the stroke with a sine while its own beat plays. — [DiagramExplainer.tsx:580-603](tech-render/src/DiagramExplainer.tsx)
- Flow dots: 1–4 glowing dots travel the edge path every 1.2 s, using a custom SVG path sampler. The sampler supports M/L/H/V/C/Q/Z but not arcs. — [DiagramExplainer.tsx:1304-1438](tech-render/src/DiagramExplainer.tsx)

**Highlighting**
- A panel lights up while the narrator says a word from its title (the emphasis pulse). — [DiagramExplainer.tsx:259-272](tech-render/src/DiagramExplainer.tsx)
- The active panel "breathes" during its own beat: glow, plus a scale pulse of at most 1.2% on a 72-frame cycle. — [DiagramExplainer.tsx:1690-1713](tech-render/src/DiagramExplainer.tsx)
- Nothing ever dims or desaturates the elements that are *not* being discussed. The only states are a brighter border/glow on the active element.

**Scene transitions and "camera"**
- In scene mode the whole diagram group scales 0.96→1 at each chapter start. This is the only scene transition: old elements fade over 10 frames, new ones pop. — [DiagramExplainer.tsx:222-228](tech-render/src/DiagramExplainer.tsx)
- The only other group transform is the takeaways "shrink up" (translateY −70, scale 0.88, origin fixed at 960/300). — [DiagramExplainer.tsx:547-561](tech-render/src/DiagramExplainer.tsx)
- No pan, zoom-to-element, wipe, push or match-cut exists.

**Headline**
- The headline crossfade is a 6-frame exit upward while the new line springs up from 22 px below. The code notes this replaced an earlier hard cut. — [DiagramExplainer.tsx:326-373](tech-render/src/DiagramExplainer.tsx)

**Code display**
- The hook is a single-line mono typewriter chip at top 250, 30 px. — [DiagramExplainer.tsx:492-545](tech-render/src/DiagramExplainer.tsx)
- Terminal windows type lines character by character. The only colouring: lines starting with `$ ` get an accent-coloured prompt and TEXT body; output lines are SUB grey. There is no syntax highlighting, no line highlight and no diff/step view. — [DiagramExplainer.tsx:1099-1123](tech-render/src/DiagramExplainer.tsx)
- Browser and phone windows are plain text lines. — [DiagramExplainer.tsx:1189-1195](tech-render/src/DiagramExplainer.tsx), [1264-1285](tech-render/src/DiagramExplainer.tsx)
- Limits: at most 12 lines of at most 60 characters each. — [tech-render/check-spec.mjs:93-94](tech-render/check-spec.mjs)

**Icons**
- 14 hand-drawn 24-unit line glyphs: server, database, user, phone, cache, queue, lock, cloud, globe, cpu, file, key, bell, card. Rendered at 20 px in SUB grey. There are no logos and no images. — [DiagramExplainer.tsx:1586-1688](tech-render/src/DiagramExplainer.tsx)

**Data visuals**
- Counters are odometer chips (rolling digit strips). — [DiagramExplainer.tsx:1440-1584](tech-render/src/DiagramExplainer.tsx)
- Compares are two columns whose rows reveal in pairs, with a "VS" chip. — [DiagramExplainer.tsx:1808-1965](tech-render/src/DiagramExplainer.tsx)
- No bar, line or latency chart, no tables beyond the compare, no grids or arrays of cells (e.g. B-tree pages as cells), and no 3D.

**Captions**
- One beat's words are shown at a time, centred at bottom 52. The active word gets an accent background pill. Punctuation is re-attached from the spec text. — [DiagramExplainer.tsx:904-945](tech-render/src/DiagramExplainer.tsx), [1756-1806](tech-render/src/DiagramExplainer.tsx)

**Footer text**
- Every production frame carries the footer "how dev works · diagram lab": the lab name is still in the published output. — [DiagramExplainer.tsx:947-960](tech-render/src/DiagramExplainer.tsx)

**Layout**
- Layout is 100% manual absolute coordinates written by the LLM. Edges are hand-written SVG path strings ("M x y L x y" / "C …"). — [tech-render/write-spec.mjs:63-65](tech-render/write-spec.mjs), [124-126](tech-render/write-spec.mjs)
- The checker's own comment says the spec writer "places coordinates blind". — [tech-render/check-spec.mjs:219-221](tech-render/check-spec.mjs)

**Size guidance in the spec-writer prompt**
- The prompt tells the LLM "Panels 200-340 wide, 90-115 tall". — [write-spec.mjs:87-88](tech-render/write-spec.mjs)
- In scene mode it asks for "2-6 panels per chapter, larger (260-340 wide)". — [write-spec.mjs:135-139](tech-render/write-spec.mjs)
- A 300×100 card is about 1.6% of the 1920×940 usable canvas, so 3–4 cards cover under 7%.

**Remotion features not used**
- The composition imports only `AbsoluteFill, Audio, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig`. — [DiagramExplainer.tsx:2-11](tech-render/src/DiagramExplainer.tsx)
- So it uses none of these: `@remotion/transitions` (TransitionSeries), `@remotion/motion-blur`, `@remotion/three`, `@remotion/lottie`, `@remotion/paths` (evolvePath/interpolatePath morphing), `@remotion/noise`, `@remotion/shapes`, `Easing` curves, or `@remotion/captions`.
- package.json lists only `remotion`, `@remotion/cli`, `react`, `react-dom`. — [tech-render/package.json:10-15](tech-render/package.json)

**Spec density measurements** (panel area = summed w×h of the panels on screen at the busiest beat ÷ 1920×940)

| Episode | Panels | Panel kinds | Avg panel size | Peak area per chapter | Horizontal extent |
|---|---|---|---|---|---|
| Hand-written `why-is-my-query-slow` | 62 | 51 cards + 10 terminals + 1 phone | 391×114 | 11.7–23.8% (5–8 panels per chapter) | uses x 110–1820 |
| AI (Gemini) `how-ssh-actually-works` | 27 | 25 cards + 2 terminals | 325×113 | 5.8–9.9% (3–5 panels per chapter) | never past x≈1400–1460, so the right ~24% is empty in every chapter |
| AI `how-database-locks-work` | 23 | — | — | 2.3–14.4% | chapters "THE HOOK" and "RECAP" have only 1 panel each |

Sources: [tech-render/specs/2026-12-24-why-is-my-query-slow.json](tech-render/specs/2026-12-24-why-is-my-query-slow.json), [tech-render/specs/2026-12-24-how-ssh-actually-works.json](tech-render/specs/2026-12-24-how-ssh-actually-works.json), [tech-render/specs/2026-12-24-how-database-locks-work.json](tech-render/specs/2026-12-24-how-database-locks-work.json) (measured).

- All three specs set `keep` on 0 panels. Every chapter therefore starts from an empty canvas, with no persistent "spine" panel carrying context between scenes, even though the prompt asks for 1–3 spine panels with keep. — measured; prompt at [write-spec.mjs:137-138](tech-render/write-spec.mjs)

### Inferences
- What viewers experience as "sparse, flat cards and arrows" is caused by the design, not by one bad spec:
  - The prompt caps card size at 340×115 ([write-spec.mjs:88](tech-render/write-spec.mjs)).
  - Scene mode wipes everything at each chapter.
  - Nothing is checked for coverage.
  - There is no camera to fill the frame with a small diagram.
- The hand-written reference reaches 2–3× the coverage because a human placed 8 panels per chapter.
- Missing for a polished explainer, in rough order of visual impact:
  1. Camera moves (zoom/pan to the active part, a "virtual canvas" larger than the screen).
  2. Focus/dim of non-active elements.
  3. Larger type plus a text-size floor.
  4. Real transitions between scenes (push/slide/morph).
  5. Syntax-highlighted code with line focus and step diffs.
  6. Data-structure primitives (arrays, pages, trees, tables, packets) and simple charts.
  7. Path morphing and element-to-element morph ("shared element") transitions.
  8. Easing variety (anticipation/overshoot vs. a single damping-12 spring everywhere).
  9. Optional illustrative assets (Lottie/SVG illustrations, logos).
  10. Motion blur on fast moves.
- Using Inter Black only means every sans element (titles, headlines) has the same ultra-heavy weight, so there is no typographic hierarchy by weight. Mono "bold" is synthesised from the Regular cut.

### Gaps
- Rendered frames were not inspected in this audit (no render run). Visual claims about how sparse frames look come from the coordinator's frame review, plus the coverage numbers computed from spec coordinates.
- Coverage counts panel rectangles only. Edges, counters and compares add some visual weight that is not measured.

## 2. Audio: how is voice produced, how are word timings obtained, how are music and SFX chosen and mixed, and is loudness normalized?

### Takeaway
The voice is Microsoft edge-tts (unofficial endpoint), en-US-GuyNeural at +6%, synthesised one beat at a time with word-boundary timestamps. The beats are joined with a fixed 350 ms gap. Every episode gets the same procedurally synthesised 24 s pad loop, sidechain-ducked about 18 dB under the voice, plus 4 synthesised cue SFX with density caps. Only a −0.5 dBFS peak limiter is applied; there is no loudness (LUFS) normalisation. The README's measurement is −17 LUFS integrated.

### Cited Findings
**Voice**
- Defaults: `TTS_VOICE` = spec.voice or `en-US-GuyNeural`, `TTS_RATE` = spec.rate or `+6%`. — [tech-render/make.mjs:37-40](tech-render/make.mjs), [tech-render/tts/tts.py:10-12](tech-render/tts/tts.py)
- The spec writer hard-codes `"voice": "en-US-GuyNeural", "rate": "+6%"` in its schema. — [tech-render/write-spec.mjs:51](tech-render/write-spec.mjs), [362-363](tech-render/write-spec.mjs)
- All three Dec-24 specs use GuyNeural at +6% (measured).
- Synthesis is sequential, one mp3 per beat (`beat-NN.mp3`), with a 0.4 s pause between requests. Backoff of 5/15/30/45/60 s on throttling (close code 1006). — [tts.py:7-8](tech-render/tts/tts.py), [15-41](tech-render/tts/tts.py), [43-48](tech-render/tts/tts.py)
- Plain text only: there is no SSML, emphasis, pitch or pause markup, and no per-beat prosody. — [tts.py:23](tech-render/tts/tts.py)
- The README states edge-tts is "Microsoft's *unofficial* read-aloud endpoint (no key, no licence for commercial use, throttles bursts)". It describes, but has not built, an Azure Speech drop-in at about US$0.15 per episode. — [tech-render/README.md:110-133](tech-render/README.md)
- Workflows install `pip install edge-tts` unpinned. The local machine has 7.4.2. — [.github/workflows/publish-diagram.yml:67](.github/workflows/publish-diagram.yml); `pip show edge-tts` (local)

**Word timings**
- Word timings come from edge-tts `WordBoundary` events (offset and duration in 100 ns units, divided by 10⁴ to get ms). — [tts.py:23-29](tech-render/tts/tts.py)
- The beat duration equals the last word's end. — [tts.py:31-33](tech-render/tts/tts.py)
- The timeline is lead 300 ms, then the cumulative sum of (beat ms + `gapMs` 350). — [make.mjs:42-49](tech-render/make.mjs)
- Captions and `atWord` pops use these timings. — [DiagramExplainer.tsx:192-200](tech-render/src/DiagramExplainer.tsx)

**Narration mix**
- Each beat mp3 is delayed with `adelay` to its start ms, then `amix normalize=0` produces a 44.1 kHz WAV. — [make.mjs:70-96](tech-render/make.mjs)
- The composition's own per-beat `<Audio>` is dead in production because the render is `--muted`. — [DiagramExplainer.tsx:962-967](tech-render/src/DiagramExplainer.tsx), [make.mjs:65-68](tech-render/make.mjs)

**Music**
- Music and SFX default ON for `longform: true`, configurable via `spec.audio`. — [tech-render/audio.mjs:19-31](tech-render/audio.mjs)
- None of the Dec-24 specs set `audio`, so they get both (measured).
- The single music asset is `sfx/pad.flac`: a 24 s seamless loop of two synthesised chords (Dmaj9 / Bm9 colour) at 22.05 kHz. It is looped for the whole episode. — [tech-render/make-sfx.mjs:311-358](tech-render/make-sfx.mjs), [audio.mjs:201-206](tech-render/audio.mjs)
- Same bed in every episode: no per-topic or per-chapter music, no tempo, no musical change at chapter boundaries.

**SFX**
- Four procedurally synthesised cues: pop (element appears), whoosh (chapter change), tick (typing line), chime (status / outro). — [make-sfx.mjs:341-355](tech-render/make-sfx.mjs)
- Their timings mirror the composition's rules. — [audio.mjs:47-169](tech-render/audio.mjs)
- Density caps: at least 120 ms between any cues, same-kind gaps (whoosh 6 s, chime 400 ms, pop 300 ms, tick 150 ms), at most one cue per 1.5 s on average, with lower-priority cues dropped first. — [audio.mjs:55-62](tech-render/audio.mjs), [171-195](tech-render/audio.mjs)

**Levels**
- Bed −20 dB, then `sidechaincompress` (threshold 0.02, ratio 5, attack 25, release 450), fade in 2 s, fade out 3 s. Cues −20 to −24 dB. `alimiter` limit 0.944 (−0.5 dBFS) with auto-level off. — [audio.mjs:33-45](tech-render/audio.mjs), [208-252](tech-render/audio.mjs)

**Loudness**
- No `loudnorm` or `ebur128` normalisation step exists anywhere in the pipeline code. A grep found these terms only in docs and README. — grep over `*.mjs/*.py/*.yml` (no hits in code)
- README measurement on the B-tree demo: "integrated -17.0 LUFS both for the voice alone and for the final mix, peak -1.0 dBFS". — [tech-render/README.md:50-53](tech-render/README.md)
- The repo's own reference-channel audit notes that the competitor sits at −21 LUFS, does not normalise to YouTube's −14 LUFS reference, and that YouTube only turns loud audio *down*. — [docs/research/2026-12-22-cloudxberry-deep-audit.md:338-339](docs/research/2026-12-22-cloudxberry-deep-audit.md)

**Encoding**
- Final audio is AAC 192 kbps, muxed with `-shortest`. — [make.mjs:116-118](tech-render/make.mjs)

### Inferences
- At −17 LUFS integrated, episodes play about 3 LU quieter than material mastered near YouTube's −14 reference. YouTube won't raise them, so adding a two-pass `loudnorm` to a target (e.g. −14 to −16 LUFS, TP −1) is a cheap fix. (Inference from the README number plus the repo's own audit note.)
- The fixed 350 ms gap between independently synthesised sentences, and one voice/rate for the whole video, give a metronomic delivery. There is no pause after a reveal or before a punchline.
- Per-beat synthesis also loses cross-sentence intonation.
- The same 24 s two-chord loop under every 6–9 minute episode risks listener fatigue and brand monotony.

### Gaps
- No measured LUFS for the Dec-24 longform renders (AI specs with music and SFX on) was found. Only the B-tree demo number exists.
- edge-tts licence terms beyond the README's statement were not verified here (out of scope).

## 3. Render pipeline: resolution, fps, codec, render time, concurrency and failure points

### Takeaway
The diagram lane renders 1920×1080 at 30 fps on an ubuntu-latest GitHub runner. It uses Remotion's default H.264 encoder from JPEG intermediates (default JPEG quality 80), muted, at concurrency 3. The video stream is then copied as-is and muxed with an ffmpeg-premixed AAC track. The main failure points are external free services (edge-tts throttling, Gemini/Groq free tiers) and the LLM's spec quality.

### Cited Findings
**Format**
- Composition: 1920×1080, 30 fps, duration = (totalMs + tailMs 900)/1000 × fps. — [tech-render/remotion/Root.tsx:185-201](tech-render/remotion/Root.tsx)

**Render command**
- `npx remotion render ... --concurrency=${CONCURRENCY||1} --image-format=jpeg --muted`. No `--crf`, `--jpeg-quality` or `--x264-preset` is passed. — [tech-render/make.mjs:61-68](tech-render/make.mjs)
- Remotion CLI defaults: "If you don't supply `--codec`, it will use the H.264 encoder"; image format default `"jpeg"`; x264 preset default `medium`. — [Remotion CLI render docs](https://www.remotion.dev/docs/cli/render)
- jpegQuality: "Default is to leave it up to the browser, [current default is 80]". — [Remotion renderMedia docs](https://www.remotion.dev/docs/renderer/render-media)
- The final mux uses `-c:v copy`, so no re-encode or quality pass happens after Remotion. — [make.mjs:116-118](tech-render/make.mjs)
- Reason given for muted render plus manual mux: Remotion's audio mixer needs more RAM than a busy machine or shared runner can spare. — [make.mjs:5-7](tech-render/make.mjs)

**Concurrency and limits**
- CI sets `CONCURRENCY: "3"`. Job timeout 120 min (diagram lane); 90 min for the manual tech-render workflow. — [.github/workflows/publish-diagram.yml:52](.github/workflows/publish-diagram.yml), [97](.github/workflows/publish-diagram.yml); [.github/workflows/tech-render.yml:22](.github/workflows/tech-render.yml), [40](.github/workflows/tech-render.yml)

**Render time**
- A local full render of the query-slow episode at `CONCURRENCY=4` came out at 500.5 s of video. The cutover doc budgets "a ~9 min render at CONCURRENCY=3" on the runner. — [docs/longform-cutover.md:26](docs/longform-cutover.md), [161](docs/longform-cutover.md)
- The coordinator reports runner logs of about 11,695 frames rendered in about 10–15 minutes. That is ≈390 s of video at 30 fps, consistent with the ~90-beat SSH spec. Not verifiable from the repo.

**Workflow naming**
- Steps are named "Setup Node.js 20" but install `node-version: 22`. — [publish-diagram.yml:59-62](.github/workflows/publish-diagram.yml), [tech-render.yml:26-29](.github/workflows/tech-render.yml)
- Local Node is v26.14.0.

**Failure points and safeguards**
- TTS throttling: 6 attempts with long backoff per beat. — [tts.py:7](tech-render/tts/tts.py), [15-41](tech-render/tts/tts.py)
- LLM spec writing: 3 generations × 3 targeted repair rounds, then chapter-by-chapter mode. — [write-spec.mjs:336-341](tech-render/write-spec.mjs), [462-491](tech-render/write-spec.mjs)
- Gemini model fallback list (`gemini-flash-latest`, `gemini-3.5-flash`, `gemini-3.5-flash-lite`) and a 12-minute timeout. — [write-spec.mjs:218-290](tech-render/write-spec.mjs)
- Groq `openai/gpt-oss-120b` with free-tier 8,000 tokens/min lockouts. — [write-spec.mjs:180-217](tech-render/write-spec.mjs)
- Stale "rendering" latch reset after 3 h. — [publish-diagram.mjs:124-136](publish-diagram.mjs)
- A too-short render (<300 s) parks the spec. — [publish-diagram.mjs:225-238](publish-diagram.mjs)
- A failed scheduled run hands the slot to the classic lane. — [publish-diagram.yml:148-158](.github/workflows/publish-diagram.yml)
- State push retries. — [publish-diagram.yml:125-146](.github/workflows/publish-diagram.yml)
- Geometry constants are duplicated by hand between the TSX and check-spec.mjs and audio.mjs ("GEOMETRY CONTRACT … keep in step", "MIRRORS src/DiagramExplainer.tsx; keep in step"). This is a drift risk. — [DiagramExplainer.tsx:978-979](tech-render/src/DiagramExplainer.tsx), [1445](tech-render/src/DiagramExplainer.tsx), [1812](tech-render/src/DiagramExplainer.tsx); [audio.mjs:47-62](tech-render/audio.mjs)
- CI does not type-check or test-render the composition. tests.yml triggers on `tech-render/*.mjs` and `tech-render/specs/**` but not `tech-render/src/**`, and tech-render has no tsconfig. — [.github/workflows/tests.yml:9-30](.github/workflows/tests.yml)

### Inferences
- JPEG at quality 80 as the intermediate, then H.264 at Remotion's default CRF, on flat dark UI with thin 1.5 px borders and small mono text, is a likely source of ringing/banding around text and glows. Options: PNG intermediates, or `--jpeg-quality 95-100` plus an explicit `--crf`, or a final re-encode tuned for YouTube.
- Muted render plus ffmpeg mux is robust, but it forces audio cue timing to be re-implemented in a second file (audio.mjs). Every new animation primitive has to be added in three places: TSX, check-spec and audio.

### Gaps
- No stored CI timing logs in the repo, so render time on the runner can't be confirmed.
- The default H.264 CRF value used by Remotion was not confirmed (the docs page fetched does not state it).

## 4. Thumbnails, titles/SEO, Shorts and the Urdu pipeline: how each works and its obvious quality limits

### Takeaway
- **Thumbnails** are puppeteer-rendered HTML posters: the title text over one of 7 stock photos, picked by a hash of the title. They show nothing from the actual video.
- **Titles and tags** come from YouTube autocomplete.
- **Descriptions** are a fixed template with no chapter timestamps.
- **Captions** are not uploaded, even though exact word timings exist.
- **Shorts** don't use the diagram lane at all. They letterbox a landscape render from the old external quarry-render engine into 9:16.
- **Urdu** is a stock-footage Ken Burns documentary with block captions and an unducked music bed.

### Cited Findings
**Thumbnails**
- 1280×720, photo-poster system: CC0 photos plus Anton/Inter typography, flat colours, one hard shadow. — [tools/thumbnail-factory.mjs:1-13](tools/thumbnail-factory.mjs)
- The photo is picked by `hash(seed) % avail.length` from `assets/thumb-photos`. The tech pool is tech-cables, code, cpu, hdd, junk, racks, rotary (7 photos). — [thumbnail-factory.mjs:35-41](tools/thumbnail-factory.mjs), [194](tools/thumbnail-factory.mjs); file list in `git ls-files assets/thumb-photos`
- Headline = the title upper-cased, wrapped to at most 3 lines at 72–132 px. The accent word is an acronym, else ACTUALLY/REALLY/SLOW/FAST, else the last word. — [thumbnail-factory.mjs:43-77](tools/thumbnail-factory.mjs)
- The diagram lane calls the factory with only `--title`. Thumbnail failure is non-fatal. — [publish-diagram.mjs:279-288](publish-diagram.mjs)

**Titles, tags, description**
- `research(topic)` pulls YouTube autocomplete (suggestqueries, ds=yt, about 4 requests) and filters out non-English and brand queries. A suggestion replaces the title only when the topic lacks a question pattern. Tags are capped at 15 / 490 characters. — [tools/yt-research.mjs:1-16](tools/yt-research.mjs), [52-103](tools/yt-research.mjs)
- The description is a fixed boilerplate paragraph plus a business contact line. There are no chapter timestamps, links or episode-specific summary. — [publish-diagram.mjs:67-73](publish-diagram.mjs)
- Upload sets category 27, private + `publishAt`, and not made for kids. There is no captions upload (no `captions.insert`). — [publish-diagram.mjs:74-95](publish-diagram.mjs); grep for captions/srt/vtt found no hits in the publish scripts
- The spec already holds `chapters[]` with beat indexes, and make.mjs computes each beat's `startMs`. So YouTube chapter timestamps and an exact SRT could be derived without any new data. — [make.mjs:42-50](tech-render/make.mjs), [DiagramExplainer.tsx:91-92](tech-render/src/DiagramExplainer.tsx)

**Shorts lane**
- The tech Shorts lane dispatches the external `quarry-render` repo (`tech-video.yml`, minutes=1). It does not use tech-render. — [publish-short.mjs:1-9](publish-short.mjs), [17-19](publish-short.mjs)
- Vertical repack filter: `scale=1080:-2,setsar=1,pad=1080:1920:0:656` (the 16:9 frame becomes a 1080×608 strip with 656 px of brand colour above and below), plus a logo, "HOW DEV WORKS" text, a handle, and a title card overlaid for the first 0.8 s. — [publish-short.mjs:84-108](publish-short.mjs)
- Cron Mon/Wed/Sat 15:00 UTC. — [.github/workflows/publish-shorts.yml:6](.github/workflows/publish-shorts.yml)

**Classic long-form lane**
- Also renders in the external `quarry-render` repo through cross-repo dispatch and an artifact download. That render code is not in this repo. — [publish.mjs:16-18](publish.mjs), [100-118](publish.mjs)
- `LONG_LANE` repo variable picks which lane owns the Tue/Fri 23:30 UTC slot. — [.github/workflows/publish.yml:40-43](.github/workflows/publish.yml), [publish-diagram.yml:46-47](.github/workflows/publish-diagram.yml)

**Urdu pipeline**
- Script JSON (phrases with clip queries), then edge-tts `ur-PK-AsadNeural` at −2%, then Pexels/Pixabay stock clips per phrase, then a Remotion `DocWide` 1920×1080 render at concurrency 1, CRF 21. Shorts are rendered natively as `DocShort` 1080×1920 frame ranges. — [urdu-render/build-episode.mjs:1-9](urdu-render/build-episode.mjs), [106-107](urdu-render/build-episode.mjs), [110-132](urdu-render/build-episode.mjs); [urdu-render/tts.py:6](urdu-render/tts.py), [15-16](urdu-render/tts.py); [urdu-render/fetch-clips.mjs:1-2](urdu-render/fetch-clips.mjs), [55-71](urdu-render/fetch-clips.mjs); [urdu-render/remotion/Root.tsx:32-51](urdu-render/remotion/Root.tsx)
- Clip search is a free-text query per phrase, taking the first suitable result. Modern stock footage stands in for historical subject matter. — [fetch-clips.mjs:55-81](urdu-render/fetch-clips.mjs)
- Visuals: Ken Burns (scale up to 12% plus an 18 px drift) on stills, a ±2% "breathing" scale on clips, a dark gradient, an Archivo headline, and 0.18 s dip fades between sentence scenes. — [urdu-render/remotion/DocShort.tsx:55-83](urdu-render/remotion/DocShort.tsx), [91-96](urdu-render/remotion/DocShort.tsx), [143-169](urdu-render/remotion/DocShort.tsx)
- The headline uses the Archivo (Latin) font, although the type comment calls it a "Nastaliq headline (RTL)". — [DocShort.tsx:16](urdu-render/remotion/DocShort.tsx), [117-120](urdu-render/remotion/DocShort.tsx)
- Captions are whole chunks of about 72 characters or less, with no word-level highlight, in Noto Sans Arabic rather than Nastaliq. — [build-episode.mjs:51-68](urdu-render/build-episode.mjs); [DocShort.tsx:125-141](urdu-render/remotion/DocShort.tsx)
- Music: one fixed `audio/music.mp3` looped at a constant 0.16 volume. No ducking under narration and no loudness normalisation. Audio is mixed inside Remotion (not muted). — [DocShort.tsx:171-174](urdu-render/remotion/DocShort.tsx); [build-episode.mjs:98](urdu-render/build-episode.mjs)

### Inferences
- Thumbnail limits:
  - Generic stock photos rotate across topics, so different videos can share a photo.
  - There is no diagram or visual from the episode itself, and no face or object focal point.
  - Text-heavy layouts reach up to 3 lines of title.
- Shorts limits:
  - The letterbox uses about 32% of the vertical frame (608/1920) for content.
  - The landscape content is downscaled by 1080/1920 = 0.5625, so a 14 px card sub line becomes ~8 px and 24 px captions become ~13.5 px.
  - Shorts don't reuse the diagram lane's word-timed assets at all.
- Urdu limits:
  - Stock clips are only loosely related to the history.
  - Block captions.
  - A constant-level music bed that competes with the voice.
  - The same edge-tts dependency.

### Gaps
- quarry-render's code (classic long-form and Shorts renders) lives in a separate repo and was not audited.

## 5. What do the spec/check system NOT check that affects viewer quality?

### Takeaway
check-spec.mjs is a strong *syntax and geometry* oracle: bounds, caption band, window and compare text fit, edge attachment, lifetimes, pacing (content within 3 beats, something new every 8 beats). It has no notion of *visual quality*. It does not check density or coverage, balance, text-size floor, contrast, the headline band, title width on cards, label collisions, variety between scenes, or whether narration contains code that TTS will read badly.

### Cited Findings
**What it does check**
- Beat count (2–130), text 5–400 characters, and a longform length estimate of at least 330 s. — [tech-render/check-spec.mjs:21-42](tech-render/check-spec.mjs)
- Colours, icons, beat ranges, lifetimes, atWord. — [check-spec.mjs:44-86](tech-render/check-spec.mjs)
- Window line fit (errors with the size needed). — [check-spec.mjs:88-156](tech-render/check-spec.mjs)
- Panel bounds, and a hard error if a panel enters the caption band (y+h > 940). — [check-spec.mjs:158-193](tech-render/check-spec.mjs)
- Panel overlap: a warning only. — [check-spec.mjs:195-202](tech-render/check-spec.mjs)
- Edge endpoints must touch a live panel (an error in scene mode). — [check-spec.mjs:218-240](tech-render/check-spec.mjs)
- Flow, counters, statuses, compares. — [check-spec.mjs:242-450](tech-render/check-spec.mjs)
- Banned terms from the competitor's example world. — [check-spec.mjs:458-465](tech-render/check-spec.mjs)
- Pacing: a scene opens with a panel or compare within its first 3 beats, and nothing stays still for more than 8 beats. — [check-spec.mjs:467-504](tech-render/check-spec.mjs)

**Not checked: the headline band**
- The headline renders at top 62, 46 px; the chapter pill at top 18, right 40; the hook at top 250. — [DiagramExplainer.tsx:342-346](tech-render/src/DiagramExplainer.tsx), [391-392](tech-render/src/DiagramExplainer.tsx), [519](tech-render/src/DiagramExplainer.tsx)
- The checker only enforces y ≥ 0.
- The AI locks spec places `c2-client-a` at y=80 and `c6-proof-panel` at y=50, on top of the headline. — [check-spec.mjs:167-170](tech-render/check-spec.mjs); measured in [specs/2026-12-24-how-database-locks-work.json](tech-render/specs/2026-12-24-how-database-locks-work.json)

**Not checked: card title width**
- Card titles are only length-checked (1–40 characters). The 19 px title is never width-checked against `w`; only the `sub` line gets a wrap *warning*. — [check-spec.mjs:165](tech-render/check-spec.mjs), [185-191](tech-render/check-spec.mjs)

**Not checked: collisions**
- Edge label chips (lx/ly) are only range-checked (0–W/H). Their overlap with panels, other chips or edges is never tested. — [check-spec.mjs:213-215](tech-render/check-spec.mjs)
- Status pills are positioned at `p.x + p.w + 10` and `p.y − 14`, but their width or overflow is never checked against the canvas or neighbouring elements. — [DiagramExplainer.tsx:768-772](tech-render/src/DiagramExplainer.tsx)
- There is no edge-crossing or edge-through-panel test (paths are only checked for start "M " and endpoints).

**Not checked: density and balance**
- No minimum screen coverage, element count or bounding-box rule. Measured AI coverage is 2.3–14.4% (see section 1).
- No left/right or top/bottom balance check. The AI SSH spec never uses x > ~1460.
- No variety rule. Nothing stops every scene from being "3 cards in a row plus 2 arrows" with the same icon set.

**Not checked: readability**
- No contrast check (e.g. FAINT `#516179` on BG `#0a0e16` for unspoken caption words). — [DiagramExplainer.tsx:135](tech-render/src/DiagramExplainer.tsx), [934](tech-render/src/DiagramExplainer.tsx)
- No minimum font-size policy. Sizes are constants in the TSX (see section 1).

**Not checked: narration content**
- Nothing stops code or symbols from being spoken. The locks spec's beat 0 narration is literally `SELECT * FROM orders WHERE id = 4096 FOR UPDATE;`, which edge-tts will read aloud. Only length and "no em-dashes" style rules exist, in the prompt rather than the checker. — measured; [write-spec.mjs:81](tech-render/write-spec.mjs)

**Not checked: spine panels**
- `keep` usage is unchecked. All three specs have 0 kept panels despite the prompt. — measured; [write-spec.mjs:137-138](tech-render/write-spec.mjs)

**What tests cover**
- Tests cover the checker, repair, chapter assembly and the write-spec loop. There is no rendered-frame test (snapshot, OCR or pixel coverage). — [test/check-spec.test.mjs](test/check-spec.test.mjs), [test/repair-spec.test.mjs](test/repair-spec.test.mjs), [test/chapter-spec.test.mjs](test/chapter-spec.test.mjs), [test/write-spec-loop.test.mjs](test/write-spec-loop.test.mjs)

### Inferences
- Because the LLM's only feedback loop is check-spec errors, anything the checker doesn't measure won't improve through repair rounds. Adding these as checker errors would feed straight into the existing repair loop:
  - Coverage floors.
  - A headline-band no-go zone.
  - Title-fit checks.
  - Label/status collision checks.
  - A "use the right side" or balance rule.
  - A "no code in narration" lint.
- A cheap visual QA step would catch empty or overlapping frames before upload: render one still per chapter with `remotion still` and measure the non-background pixel ratio or bounding box.

### Gaps
- Whether the headline actually collides visually at y=50/80 depends on the headline's line box (about 62–120 px). This was inferred from the code, not seen in a render.

## 6. Dependency versions: are any outdated?

### Takeaway
Remotion is pinned to 4.0.532 (tech-render, diagram-lab) and 4.0.524 (urdu-render), against 4.0.551 on npm today: same major, about 20–27 patch releases behind. React is 18.3.1 against 19.3.1 latest. googleapis is 182 against 191. puppeteer-core 26.3.0 is current. Nothing is critically stale, but the lanes run different Remotion versions, and edge-tts is unpinned in CI.

### Cited Findings
- Lockfiles:
  - tech-render: remotion / @remotion/cli 4.0.532, react 18.3.1.
  - urdu-render: remotion 4.0.524.
  - diagram-lab/video: 4.0.532.
  - Manifests use `^4.0.524`.
  - — [tech-render/package-lock.json](tech-render/package-lock.json), [urdu-render/package-lock.json](urdu-render/package-lock.json), [diagram-lab/video/package-lock.json](diagram-lab/video/package-lock.json); [tech-render/package.json:10-15](tech-render/package.json)
- npm registry today (`npm view`): remotion 4.0.551, react 19.3.1, googleapis 191.0.0, puppeteer-core 26.3.0. — `npm view <pkg> version` run 2026-12-24
- Root: googleapis 182.0.0, puppeteer-core 26.3.0, sharp 0.35.6. — [package.json](package.json), [package-lock.json](package-lock.json)
- The frontend dashboard uses Vite ^5.4, Tailwind ^4.1, React 18. It is not part of the video pipeline. — [frontend/package.json](frontend/package.json)
- edge-tts is installed unpinned in CI (`pip install edge-tts`); the local version is 7.4.2. — [publish-diagram.yml:67](.github/workflows/publish-diagram.yml)
- CI ffmpeg comes from Ubuntu apt (version unpinned). make.mjs and audio.mjs carry a fallback for ffmpeg 8's removal of `-filter_complex_script`. — [make.mjs:71-96](tech-render/make.mjs), [audio.mjs:254-266](tech-render/audio.mjs)

### Inferences
- Upgrading tech-render to the latest 4.0.x is low-risk and needed before adding official packages (`@remotion/transitions`, `@remotion/paths`, `@remotion/motion-blur`, `@remotion/three`, `@remotion/captions`, `@remotion/lottie`), which must match the core version exactly.
- An unpinned edge-tts install means a breaking upstream release could silently break a scheduled run.

### Gaps
- Remotion changelog entries between 4.0.532 and 4.0.551 were not reviewed.

## 7. Top 10 concrete weaknesses (file:line evidence)

### Takeaway
The biggest gaps are compositional and typographic: small elements on a big empty canvas, small text, no camera or focus, and no real transitions. Next come missing "explainer primitives" (syntax-highlighted code steps, data structures, charts). Then audio polish (no LUFS target, one monotone voice, one loop) and distribution polish (no chapters or captions in uploads, generic thumbnails, letterboxed Shorts).

### Cited Findings
1. **Sparse frames, by design.**
   - The prompt caps cards at 200–340 × 90–115. — [tech-render/write-spec.mjs:87-88](tech-render/write-spec.mjs)
   - Scene mode wipes the canvas each chapter. — [DiagramExplainer.tsx:121-123](tech-render/src/DiagramExplainer.tsx), [173-180](tech-render/src/DiagramExplainer.tsx)
   - No checker rule for coverage. — [check-spec.mjs](tech-render/check-spec.mjs), whole file
   - Measured result: the AI SSH spec covers 5.8–9.9% of the canvas per chapter and never uses x > ~1460; the locks spec covers 2.3–14.4%; the hand-written episode covers 11.7–23.8%.
2. **Small text for 1080p (and worse on phones and Shorts).** Card sub 14 px, card title 19 px, status 14 px, chips 16 px, captions 24 px. — [DiagramExplainer.tsx:735](tech-render/src/DiagramExplainer.tsx), [740](tech-render/src/DiagramExplainer.tsx), [776](tech-render/src/DiagramExplainer.tsx), [932](tech-render/src/DiagramExplainer.tsx), [1716](tech-render/src/DiagramExplainer.tsx)
3. **No camera and no focus/dim.**
   - The only group transforms are a 0.96→1 scene ease-in and the takeaways shrink. — [DiagramExplainer.tsx:222-228](tech-render/src/DiagramExplainer.tsx), [547-561](tech-render/src/DiagramExplainer.tsx)
   - The active state only brightens and never dims the others. — [DiagramExplainer.tsx:1690-1713](tech-render/src/DiagramExplainer.tsx)
4. **One motion vocabulary everywhere.**
   - A single `spring({damping: 12})` pop for panels, headlines, chips, counters, takeaways and outro. — [DiagramExplainer.tsx:209-210](tech-render/src/DiagramExplainer.tsx)
   - Linear 10-frame exits. — [DiagramExplainer.tsx:157-159](tech-render/src/DiagramExplainer.tsx), [212-220](tech-render/src/DiagramExplainer.tsx)
   - No scene-transition system: no `@remotion/transitions` in [tech-render/package.json:10-15](tech-render/package.json).
5. **Code is plain text.**
   - Terminal windows colour only the `$ ` prompt. — [DiagramExplainer.tsx:1099-1123](tech-render/src/DiagramExplainer.tsx)
   - No syntax highlighting, line focus or step diffs.
   - Max 12 lines × 60 characters. — [check-spec.mjs:93-94](tech-render/check-spec.mjs)
6. **No data-structure, chart or illustration primitives.**
   - The visual set is limited to cards, 3 window kinds, arrows, dots, pills, odometers and a 2-column compare. — [DiagramExplainer.tsx:24-125](tech-render/src/DiagramExplainer.tsx)
   - Icons are 14 generic glyphs at 20 px. — [DiagramExplainer.tsx:1588-1602](tech-render/src/DiagramExplainer.tsx), [1674-1688](tech-render/src/DiagramExplainer.tsx)
7. **Blind absolute layout by the LLM, and gaps in the checker.**
   - Coordinates and SVG paths are hand-written. — [write-spec.mjs:59-65](tech-render/write-spec.mjs)
   - No headline-band rule. — [check-spec.mjs:167-170](tech-render/check-spec.mjs)
   - The locks spec has panels at y=50/80 under the headline (measured).
   - No card-title width check. — [check-spec.mjs:165](tech-render/check-spec.mjs)
   - No label/status collision checks. — [check-spec.mjs:213-215](tech-render/check-spec.mjs)
   - `keep` is never used (measured).
8. **Audio polish.**
   - No LUFS normalisation (only an alimiter at −0.5 dBFS); measured −17 LUFS. — [audio.mjs:44](tech-render/audio.mjs), [247-250](tech-render/audio.mjs); [README.md:50-53](tech-render/README.md)
   - One voice/rate, plain text with no SSML, fixed 350 ms gaps. — [tts.py:23](tech-render/tts/tts.py); [make.mjs:39](tech-render/make.mjs), [47](tech-render/make.mjs)
   - One synthesised 24 s pad loop for every episode. — [make-sfx.mjs:311-358](tech-render/make-sfx.mjs)
   - Unofficial, unlicensed TTS endpoint. — [README.md:110-114](tech-render/README.md)
9. **Upload metadata leaves value on the table.**
   - Boilerplate description with no chapter timestamps. — [publish-diagram.mjs:67-73](publish-diagram.mjs)
   - No caption (SRT) upload, even though exact word timings exist. — [publish-diagram.mjs:74-95](publish-diagram.mjs); [tts.py:28-29](tech-render/tts/tts.py)
   - Thumbnails are title text over one of 7 hash-picked stock photos, with nothing from the episode. — [tools/thumbnail-factory.mjs:35-41](tools/thumbnail-factory.mjs), [194](tools/thumbnail-factory.mjs); [publish-diagram.mjs:279-283](publish-diagram.mjs)
10. **Shorts are letterboxed and don't come from the diagram lane.**
    - Landscape is padded into 9:16 as a 1080×608 strip. — [publish-short.mjs:96](publish-short.mjs)
    - Shorts are rendered by the external quarry-render repo. — [publish-short.mjs:17-19](publish-short.mjs)
    - The diagram lane has no vertical composition. — [tech-render/remotion/Root.tsx:185-201](tech-render/remotion/Root.tsx) registers only 1920×1080

**Honourable mentions**
- The lab label "how dev works · diagram lab" is burned into every published frame. — [DiagramExplainer.tsx:959](tech-render/src/DiagramExplainer.tsx)
- JPEG q80 intermediates with no explicit CRF and a `-c:v copy` final. — [make.mjs:65-68](tech-render/make.mjs), [117-118](tech-render/make.mjs); [Remotion docs](https://www.remotion.dev/docs/renderer/render-media)
- Only Inter Black and Mono Regular fonts are loaded, so there is no weight hierarchy and mono bold is synthetic. — [fonts.ts:220-225](tech-render/src/fonts.ts)
- No CI type-check or still-render of the composition. — [.github/workflows/tests.yml:9-30](.github/workflows/tests.yml)
- Constants are duplicated across the TSX, check-spec and audio.mjs. — [audio.mjs:47-62](tech-render/audio.mjs)
- Urdu music is a constant 0.16 volume with no ducking, and the headline uses a Latin font. — [urdu-render/remotion/DocShort.tsx:117-120](urdu-render/remotion/DocShort.tsx), [171-174](urdu-render/remotion/DocShort.tsx)

### Inferences
- The highest-leverage fixes stay inside the existing architecture (spec → checker → repair loop):
  1. **Camera.** A per-scene "camera" field (or automatic fit-to-content zoom) would make any small diagram fill the frame.
  2. **Bigger type.** Raise all type sizes by about 1.4–1.8× and enlarge the default panel size in the prompt.
  3. **Focus/dim.** Dim non-active elements to about 35–50% opacity.
  4. **Checker rules.** Add coverage, headline-band, title-fit and collision checks.
  5. **Primitives.** Add a code-step primitive (highlighted, line focus, diff) and 2–3 data-structure primitives.
  6. **Distribution.** Derive chapters and an SRT from `beats[].startMs` for the upload.
  7. **Audio.** Add a two-pass loudnorm.
  8. **Shorts.** Add a native 1080×1920 composition for Shorts from the same spec.

### Gaps
- No measured viewer data (retention or CTR per episode) was found in the repo to rank these by impact. The ranking is an engineering judgement.
