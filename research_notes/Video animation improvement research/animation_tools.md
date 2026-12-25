# Open-source / free animation tools for a Remotion diagram-explainer pipeline (as of 24 Dec 2026)

Context checked in the repo: `diagram-lab/video`, `tech-render` and `urdu-render` all depend only on `remotion` + `@remotion/cli` `^4.0.524`. No other `@remotion/*` packages, and no three.js, Shiki, GSAP, ELK or dagre, are installed yet. Latest Remotion is 4.0.551, so the `^` range already allows it.

Method note: versions, release dates and licenses come from the npm registry API (`registry.npmjs.org/<pkg>`), PyPI, and the GitHub REST API, all queried on 2026-12-24. License terms, GL options, performance tips and the blog come from pages fetched this session. API behaviour of individual Remotion packages (evolvePath, CameraMotionBlur and so on) is described from the official docs pages linked below, but those pages were **not re-fetched this session**. The Gaps sections say so where it matters.

## 1. Remotion itself: version, license, useful official packages, rendering speed

### Takeaway
Remotion is still on the 4.0.x line: 4.0.551 came out on 21 Dec 2026, with roughly weekly releases. 5.0 is announced but not released, and a 4.1.0 alpha exists. The license is free for individuals and companies of **up to 3 people**. For a CPU-only GitHub Actions pipeline, the biggest gains for little cost are: `@remotion/transitions`, `@remotion/paths` (evolvePath, plus getPointAtLength for packets), `@remotion/layout-utils` (fitText), `@remotion/noise`, `@remotion/google-fonts`, `@remotion/captions` with `@remotion/install-whisper-cpp`, and `@remotion/sfx`. On rendering, use JPEG frames, benchmark concurrency, avoid GPU-only CSS effects, and never use `--gl=angle` on GitHub Actions.

### Cited Findings
**Versions and release cadence**
- `remotion` latest = **4.0.551** (published 2026-12-21). Dist-tags: `alpha: 4.1.0-alpha12`, `canary: 4.0.0-alpha.217`. — [npm registry: remotion](https://www.npmjs.com/package/remotion)
- GitHub releases: v4.0.551 (2026-12-21), v4.0.550 (2026-12-14), v4.0.549 (2026-12-07), so about one release a week. — [remotion-dev/remotion releases](https://github.com/remotion-dev/remotion/releases)
- Every official package below is also at 4.0.551 (2026-12-21). The license field differs by package:
  - **MIT:** `@remotion/paths`, `@remotion/motion-blur`, `@remotion/three`, `@remotion/captions`, `@remotion/layout-utils`, `@remotion/noise`, `@remotion/shapes`, `@remotion/google-fonts`, `@remotion/fonts`, `@remotion/install-whisper-cpp`, `@remotion/openai-whisper`, `@remotion/whisper-web`, `@remotion/media-utils`, `@remotion/sfx`, `@remotion/elevenlabs`, `@remotion/animated-emoji`, `@remotion/rounded-text-box`, `@remotion/animation-utils`, `@remotion/skia`.
  - **"SEE LICENSE IN LICENSE.md"** (the Remotion license): `remotion`, `@remotion/transitions`, `@remotion/light-leaks`, `@remotion/media`, `@remotion/lottie`, `@remotion/rive`, `@remotion/media-parser`, `@remotion/webcodecs`, `@remotion/web-renderer`, `@remotion/starburst`, `@remotion/svg-3d-engine`, `@remotion/lambda`, `@remotion/vercel`.
  - Source: [npm registry](https://www.npmjs.com/package/@remotion/paths)
  - Packages new since the core set: `@remotion/sfx`, `@remotion/elevenlabs`, `@remotion/light-leaks`, `@remotion/starburst`, `@remotion/svg-3d-engine`, `@remotion/rounded-text-box`, `@remotion/web-renderer`, `@remotion/vercel` and `@remotion/media`. All exist on npm at 4.0.551. — [npm registry](https://www.npmjs.com/package/@remotion/sfx)

**License**
- Free license: "For individuals and companies of up to 3 people." — [Remotion License & Pricing](https://www.remotion.dev/docs/license/pricing)
- Company license:
  - "Remotion for Creators": **$25/month per seat**.
  - "Remotion for Automators": **$0.01 per render**, billed in blocks of 1000 renders ($10), with a **$100 monthly minimum**. Automation developers don't need a Creators seat.
  - Enterprise: from **$500/month**.
  - Source: [Remotion License & Pricing](https://www.remotion.dev/docs/license/pricing)
- 5.0 license changes. 5.0 is called "the upcoming version", with no date given.
  - Companies of "4 or more" people need a license, and contractors, freelancers and founders now count.
  - Automators customers must set up usage reporting ("minimal telemetry") or report render counts another way.
  - If you don't accept the 5.0 license, you can stay on 4.0.
  - Source: [Remotion 5.0 License changes](https://www.remotion.dev/docs/license/5-0-changes)

**2025–2026 news**
- **May 2025:** Remotion Media Parser launched. **Sep 2025:** Remotion said it will sponsor Mediabunny at $1,000/month and phase out its own Media Parser and WebCodecs libraries in favour of Mediabunny. — [Remotion blog](https://www.remotion.dev/blog)
- **Aug 2025:** "Remotion Editor Starter", a **paid** template for building custom video editors. — [Remotion blog](https://www.remotion.dev/blog)
- **Nov 2026** blog post, "Make videos programmatically, interactively and agentically":
  - Agent Skills are now Remotion's default way to make videos.
  - Studio becomes interactive: select, drag, trim, crop and edit.
  - Source: [Remotion blog](https://www.remotion.dev/blog)
- Skills install with `npx remotion skills add`, for Claude Code, Codex and Cursor. A `remotion-interactivity` skill wraps elements in `Interactive.Div` so their values can be edited in Studio. — [Remotion docs: Agent skills](https://www.remotion.dev/docs/ai/skills); [skills.sh listing](https://skills.sh/remotion-dev/skills/remotion-interactivity)
- Repo `remotion-dev/skills`: 10,180 stars, last pushed 2026-12-21. — [GitHub remotion-dev/skills](https://github.com/remotion-dev/skills)
- `<Video>` from `@remotion/media` is now the recommended video tag. `<Html5Video>` and `<OffthreadVideo>` "are not optimized", and migrating is recommended. — [Remotion docs: Performance](https://www.remotion.dev/docs/performance)

**Render performance (relevant to a CPU-only GitHub Actions runner)**
- `--concurrency` can speed a render up or slow it down; run `npx remotion benchmark` to find the best value. — [Remotion docs: Performance](https://www.remotion.dev/docs/performance)
- PNG frames render more slowly than JPEG; PNG is only needed for transparency. — [Remotion docs: Performance](https://www.remotion.dev/docs/performance)
- WebM vp8 and vp9 encode very slowly. — [Remotion docs: Performance](https://www.remotion.dev/docs/performance)
- On machines without a GPU, these are slow: WebGL, 2D canvas, and GPU-accelerated CSS (**box-shadow, text-shadow, gradients, filter blur/drop-shadow**). The docs say to replace them with precomputed images. — [Remotion docs: Performance](https://www.remotion.dev/docs/performance)
- Profiling: use `useMemo` and `useCallback` for expensive work, and `--log=verbose` to list the slowest frames. — [Remotion docs: Performance](https://www.remotion.dev/docs/performance)
- GL options — [Remotion docs: --gl options](https://www.remotion.dev/docs/gl-options):
  - `null` (Chrome decides) is the default in 4.0.
  - `angle` becomes the default in 5.0. It **"fails on GitHub Actions because those runners have no GPU"** and has known memory leaks on long renders.
  - `swangle` is the default on Lambda and Cloud Run, and is recommended for WebGL and Three.js without a GPU, though it may be slow.
  - `angle-egl` is for Linux machines with a GPU.
  - For non-WebGL content, keep the default.

**Official package APIs (from the docs; pages not re-fetched this session)**
- `@remotion/transitions`: `<TransitionSeries>` with `fade()`, `slide()`, `wipe()`, `flip()`, `clockWipe()` presentations and `springTiming`/`linearTiming`. — [docs](https://www.remotion.dev/docs/transitions)
- `@remotion/paths` — [docs](https://www.remotion.dev/docs/paths):
  - `evolvePath(progress, path)` returns `strokeDasharray`/`strokeDashoffset` for a "draw-on" stroke.
  - `getLength` and `getPointAtLength`/`getTangentAtLength` let a token travel along an arrow.
  - `interpolatePath` morphs between paths.
- `@remotion/shapes`: `makeRect`, `makeCircle`, `makeTriangle`, `makeStar`, `makePie` and others, as SVG path strings that can be combined with `@remotion/paths`. — [docs](https://www.remotion.dev/docs/shapes)
- `@remotion/noise`: `noise2D`/`noise3D` for deterministic, seeded drift. — [docs](https://www.remotion.dev/docs/noise)
- `@remotion/motion-blur`: `<CameraMotionBlur>` (renders sub-frames and is costly on CPU) and `<Trail>`. — [docs](https://www.remotion.dev/docs/motion-blur)
- `@remotion/layout-utils`: `measureText`, `fitText`, `fillTextBox` for text that overflows. — [docs](https://www.remotion.dev/docs/layout-utils)
- `@remotion/captions`: `createTikTokStyleCaptions()` groups word-level `Caption[]` into pages. — [docs](https://www.remotion.dev/docs/captions)
- `@remotion/install-whisper-cpp`: `installWhisperCpp`, `downloadWhisperModel`, `transcribe`, with token-level timestamps; `toCaptions()` converts the output to `Caption[]`. — [docs](https://www.remotion.dev/docs/install-whisper-cpp)
- `@remotion/media-utils`: `useAudioData` and `visualizeAudio` for waveforms and bars. — [docs](https://www.remotion.dev/docs/media-utils)
- `@remotion/three`: `<ThreeCanvas>`, which syncs React Three Fiber to `useCurrentFrame`. — [docs](https://www.remotion.dev/docs/three)

### Inferences
- **License fit.** A solo creator or a team of 3 or fewer is on the free license, both under 4.0 and under the announced 5.0 terms. If the team grows to 4 or more people, automated GitHub Actions renders would fall under "Automators": $0.01 per render, $100/month minimum.
- **Packages to add first** (all MIT or Remotion-licensed and free under the threshold): `@remotion/paths`, `@remotion/transitions`, `@remotion/layout-utils`, `@remotion/noise`, `@remotion/google-fonts`, `@remotion/shapes`, `@remotion/captions`, `@remotion/install-whisper-cpp`, `@remotion/sfx`. Keep them on the same exact version as `remotion`; Remotion requires matching versions across its packages.
- **Speed on GitHub Actions:**
  - Render JPEG frames.
  - Run `npx remotion benchmark` once on the runner. A 4-vCPU ubuntu-latest runner probably lands at concurrency 2–4 (unverified).
  - Replace box-shadow, blur and gradient glows with pre-rendered PNGs or flat colours.
  - Leave `--gl` at its default unless three.js is used; with three.js, use `--gl=swangle`.
  - Pin to 4.0.x until 5.0's default `angle` behaviour on GitHub Actions is confirmed.
- **Motion blur cost.** `CameraMotionBlur` multiplies render time by its sample count, so on CPU it is best limited to short camera moves or skipped.
- **Agent Skills.** Remotion's official skills could help the spec-writing agents (Gemini or Claude) generate better components.

### Gaps
- No 5.0 release date was found; the docs only call it "upcoming".
- Not checked: whether Remotion uses chrome-headless-shell vs. Chrome for Testing in late 2026 (the GL page doesn't mention it).
- `@remotion/light-leaks`, `@remotion/starburst`, `@remotion/svg-3d-engine` and `@remotion/web-renderer` exist on npm, but their docs were not fetched, so their exact APIs are unverified.
- No benchmark of 1080p30 render times on GitHub Actions runners was found.

## 2. Alternatives and complements (versions, licenses, maintenance, fit with Remotion)

### Takeaway
Stay on Remotion and add MIT/ISC libraries alongside it:
- Shiki, plus Code Hike or shiki-magic-move, for code.
- ELK.js or dagre for auto-layout.
- roughjs or perfect-freehand for a sketch style.
- D3 for charts.
- three, R3F and drei for occasional 3D.
- Lottie (dotLottie) and Rive for pre-made micro-animations.

Motion Canvas is effectively dormant (last npm release Dec 2024). Revideo is a slower-moving fork (last release Jul 2026). Theatre.js has been inactive since 2024. GSAP is free but **not open source**: it uses a custom Webflow licence with a "no visual no-code animation builder" clause. Manim CE (0.22.1) works well for pre-rendering math or graph segments to composite in.

### Cited Findings
**Programmatic-video alternatives**
- Motion Canvas:
  - `@motion-canvas/core` and `@motion-canvas/2d` latest is **3.17.2**, published **2024-12-14**, MIT. — [npm @motion-canvas/core](https://www.npmjs.com/package/@motion-canvas/core)
  - Repo last pushed 2026-07-02, 21.6k stars, not archived. — [GitHub motion-canvas](https://github.com/motion-canvas/motion-canvas)
- A March 2024 maintainer proposal to move Motion Canvas to GPLv3 was "postponed indefinitely" (Apr 2024). The same post says v4 would "most likely discontinue the player in favor of a Lottie exporter" (a plan, not a release). — [GitHub discussion #1015](https://github.com/orgs/motion-canvas/discussions/1015)
- Revideo:
  - `@revideo/core` and `@revideo/2d` at **0.11.0**, published **2026-07-10**, MIT. Repo last pushed 2026-07-15, 4.3k stars. — [npm @revideo/core](https://www.npmjs.com/package/@revideo/core); [GitHub redotvideo/revideo](https://github.com/redotvideo/revideo)
  - Revideo started as a Motion Canvas fork to turn the editor into a library. — [Revideo docs](https://docs.re.video/)
  - Some 2026 blog comparisons wrongly call Revideo a fork of *Remotion*; discount them. — [pkgpulse comparison](https://www.pkgpulse.com/guides/remotion-vs-motion-canvas-vs-revideo-programmatic-video-2026) (contradicted by [Revideo docs](https://docs.re.video/))
- Manim:
  - Manim Community Edition: `manim` on PyPI at **0.22.1** (2026-10-27). — [PyPI manim](https://pypi.org/project/manim/)
  - The repo is MIT, pushed 2026-12-24, 44.8k stars. — [GitHub ManimCommunity/manim](https://github.com/ManimCommunity/manim)
  - 3b1b/manim (ManimGL): MIT, 98k stars, pushed 2026-09-09. — [GitHub 3b1b/manim](https://github.com/3b1b/manim)
- Theatre.js:
  - `@theatre/core` 0.7.2 (Apache-2.0) and `@theatre/studio` 0.7.2 (**AGPL-3.0-only**), both published **2024-05-19**. — [npm @theatre/studio](https://www.npmjs.com/package/@theatre/studio)
  - Repo last pushed 2024-08-14. — [GitHub theatre-js/theatre](https://github.com/theatre-js/theatre)

**Animation engines**
- GSAP:
  - `gsap` **3.15.1** (2026-11-04). The license field is "Standard 'no charge' license". — [npm gsap](https://www.npmjs.com/package/gsap)
  - Commercial use is covered, and ex-Club plugins (SplitText, MorphSVG) can be used "at no charge".
  - Prohibited: using it in tools that let users "build visual animations without code" and that compete with Webflow's visual animation builder.
  - IP remains "the exclusive property of Webflow", so it is not open source.
  - AI-generated GSAP code is explicitly OK.
  - Source: [GSAP Standard License](https://gsap.com/standard-license)
- anime.js is now at **v5.1.0** (2026-12-16), MIT; v4 has been superseded. Repo: 76k stars. — [npm animejs](https://www.npmjs.com/package/animejs); [GitHub juliangarnier/anime](https://github.com/juliangarnier/anime)
- `motion` (Framer Motion) is at 15.0.3, MIT. — [npm motion](https://www.npmjs.com/package/motion)

**3D**
- `three` **0.188.0** (2026-12-21), `@react-three/fiber` **9.8.2** (2026-10-14), `@react-three/drei` **10.7.9** (2026-09-25), all MIT. — [npm three](https://www.npmjs.com/package/three); [npm @react-three/fiber](https://www.npmjs.com/package/@react-three/fiber); [npm @react-three/drei](https://www.npmjs.com/package/@react-three/drei)
- The official Remotion Three template (`remotion-dev/template-three`, MIT) was updated 2026-12-21. — [GitHub template-three](https://github.com/remotion-dev/template-three)

**Lottie and Rive**
- `lottie-web` 5.13.0 (2025-05-21) and `@lottiefiles/dotlottie-web` 0.85.0 (2026-12-22), both MIT. — [npm @lottiefiles/dotlottie-web](https://www.npmjs.com/package/@lottiefiles/dotlottie-web)
- Free LottieFiles animations:
  - Commercial use is allowed, and attribution "isn't required, but we strongly recommend crediting the creator". — [LottieFiles help: licensing basics](https://help.lottiefiles.com/animation-licensing-basics-); [attribution FAQ](https://help.lottiefiles.com/hc/en-us/articles/900002475966-How-do-I-give-attribution-for-a-Lottie-animation-I-ve-used)
  - LottieFiles' docs also say the license "varies by creator", so check each asset page. — [LottieFiles commercial use guide](https://help.lottiefiles.com/commercial-use-guide)
  - One older third-party guide claims attribution is required (Creative Commons BY-ND based), which conflicts with the official help centre. — [moonb.io](https://www.moonb.io/blog/free-lottie-animations)
- `@rive-app/canvas` 2.61.0 (2026-12-17), MIT runtime. — [npm @rive-app/canvas](https://www.npmjs.com/package/@rive-app/canvas)

**Diagrams, charts, sketch style**
- `d3` **7.9.2** (2026-11-03), ISC. The official Remotion D3 example lives at `remotion-dev/d3-example`. — [npm d3](https://www.npmjs.com/package/d3); [Remotion resources](https://www.remotion.dev/docs/resources)
- `roughjs` **4.6.6**, published 2023-11-20 (stable, no recent releases), MIT. The repo was still pushed 2026-12-15 (21.7k stars). — [npm roughjs](https://www.npmjs.com/package/roughjs); [GitHub rough-stuff/rough](https://github.com/rough-stuff/rough)
- `perfect-freehand` 1.2.3 (2026-02-01), MIT. — [npm perfect-freehand](https://www.npmjs.com/package/perfect-freehand)
- `@excalidraw/excalidraw` 0.18.1 (2026-04-20), MIT; repo pushed 2026-12-23, 138k stars. — [GitHub excalidraw](https://github.com/excalidraw/excalidraw)
- `mermaid` **13.0.0** (2026-12-16), MIT. — [npm mermaid](https://www.npmjs.com/package/mermaid)
- `elkjs` **0.12.2** (2026-11-25), license **EPL-2.0 OR GPL-3.0-or-later**. — [npm elkjs](https://www.npmjs.com/package/elkjs); [GitHub kieler/elkjs](https://github.com/kieler/elkjs)
- `@dagrejs/dagre` **3.1.5** (2026-12-11), MIT. — [npm @dagrejs/dagre](https://www.npmjs.com/package/@dagrejs/dagre)
- `@xyflow/react` (React Flow) 13.1.0, MIT. — [npm @xyflow/react](https://www.npmjs.com/package/@xyflow/react)

**Code animation**
- `shiki` **4.8.2** (2026-12-22), MIT. — [npm shiki](https://www.npmjs.com/package/shiki)
- `shiki-magic-move` **1.4.0** (2026-06-03), MIT, 1.5k stars. — [npm shiki-magic-move](https://www.npmjs.com/package/shiki-magic-move); [GitHub shikijs/shiki-magic-move](https://github.com/shikijs/shiki-magic-move)
- `codehike` **1.1.0** (2026-03-17), MIT. — [npm codehike](https://www.npmjs.com/package/codehike)
- Official Remotion Code Hike template `remotion-dev/template-code-hike` (227 stars) was updated 2026-11-23. Code Hike's examples repo has a `with-remotion` folder. — [GitHub template-code-hike](https://github.com/remotion-dev/template-code-hike); [GitHub code-hike/examples](https://github.com/code-hike/examples)

**Thumbnails, icons, fonts**
- `satori` 0.67.1 (2026-12-18), **MPL-2.0**. — [npm satori](https://www.npmjs.com/package/satori)
- Icons:
  - `lucide-react` 1.96.0, ISC. — [npm lucide-react](https://www.npmjs.com/package/lucide-react)
  - `@tabler/icons-react` 3.61.0, MIT. — [npm @tabler/icons-react](https://www.npmjs.com/package/@tabler/icons-react)
  - `simple-icons` 16.41.0, **CC0-1.0**. The icons depict third-party brand logos, whose trademark guidelines still apply (inference). — [npm simple-icons](https://www.npmjs.com/package/simple-icons)
- `geist` font 1.10.0, **OFL-1.1**. — [npm geist](https://www.npmjs.com/package/geist)

### Inferences
- **Driving GSAP or anime.js frame-accurately in Remotion.** Build the timeline paused, then call `tl.seek(frame / fps)` (GSAP) or `animation.seek(ms)` (anime.js) inside a `useCurrentFrame`-driven effect. This makes them deterministic. Remotion's own `interpolate`/`spring` already cover most diagram needs, so GSAP is worth adding mainly for **MorphSVG / DrawSVG / SplitText**, now free.
- **GSAP license risk.** If the JSON-spec-to-video pipeline is ever productised as a no-code tool for third parties, the GSAP "no-code visual animation builder" clause could apply. Internal use for your own channel is fine. Prefer `@remotion/paths` (MIT) to stay clear of it.
- **ELK.js license.** EPL-2.0 is weak copyleft. Using unmodified elkjs as a dependency is generally fine; only modifications to elkjs itself would need sharing. dagre (MIT) is the zero-friction option.
  - ELK gives better orthogonal edge routing and port and compound-node support. dagre is simpler and lighter.
  - Either can run at spec-compile time in Node to assign x/y to every node, so the LLM never chooses coordinates. That addresses sparse or overlapping layouts.
- **Manim fit.** Manim can render transparent `.mov` or WebM segments (for example graph algorithms or Big-O curves) that are composited into Remotion through `<Video>` from `@remotion/media` or `<OffthreadVideo>`. The cost is adding Python, Cairo/LaTeX and ffmpeg to the GitHub Actions job, and keeping a separate style system. Worth it only for math-heavy topics.
- **Motion Canvas / Revideo.** Neither is worth migrating to: Motion Canvas has had no npm release for two years, and Revideo is slower-moving with a much smaller community. Their best ideas (Code-node diffs, signals) are available in Remotion via shiki-magic-move or Code Hike.
- **Theatre.js.** Skip it: inactive since 2024, and the studio is AGPL.
- **three.js / R3F.** Use them for occasional 3D shots, such as server racks or a B-tree in 3D, rendered with `--gl=swangle` on GitHub Actions. This will be noticeably slower per frame, so keep 3D scenes short.

### Gaps
- Could not fetch the LottieFiles "Lottie Simple License" text directly (HTTP 403); the licensing summary relies on help-centre pages.
- Not verified: Rive's editor pricing and the free-tier limits for exporting `.riv` files (the runtime is MIT).
- No Motion Canvas v4 release was found, and its maintenance level is inferred from npm and GitHub dates only.
- Not checked: Manim CE 0.22's transparent-video export flags and whether it runs well on GitHub Actions runners.
- Not verified this session: the shiki-magic-move React component API and how it handles frame-driven (non-CSS-transition) progress in Remotion. It may need a custom adapter, because magic-move animates with CSS transitions by default, and CSS transitions are not frame-deterministic in Remotion.

## 3. Biggest visual-quality wins for "boxes and arrows" system diagrams

### Takeaway
Ranked by value against effort on a CPU-only pipeline:
1. **Auto-layout at spec-compile time** (ELK or dagre) to remove sparse or overlapping scenes.
2. **Arrows that draw on** with `evolvePath`.
3. **Packet/data tokens moving along edges** with `getPointAtLength`.
4. **Camera zoom/pan to the active node**, plus **dimming inactive nodes**.
5. **Scene transitions** with `@remotion/transitions`.
6. **Animated code** with Shiki plus token morphing.
7. **Subtle noise-driven background drift.**
8. **SFX synced to beats** with `@remotion/sfx`.
9. **Word-level captions** from whisper.cpp.

Motion blur and 3D are lower priority because of their CPU cost.

### Cited Findings
- `evolvePath` and `getPointAtLength`/`getTangentAtLength` in `@remotion/paths` provide path draw-on and point-along-path animation. — [Remotion docs: @remotion/paths](https://www.remotion.dev/docs/paths)
- `@remotion/transitions` provides `TransitionSeries` with fade, slide, wipe and other presentations. — [Remotion docs: transitions](https://www.remotion.dev/docs/transitions)
- `@remotion/noise` provides deterministic `noise2D`/`noise3D`. — [Remotion docs: noise](https://www.remotion.dev/docs/noise)
- `@remotion/sfx` (MIT, 4.0.551) exists as an official package. — [npm @remotion/sfx](https://www.npmjs.com/package/@remotion/sfx)
- GPU-style effects (blur, shadows, gradients) are slow on GPU-less machines, so use flat styling or pre-rendered images. — [Remotion docs: Performance](https://www.remotion.dev/docs/performance)
- ELK.js and dagre are both actively released (Nov and Dec 2026). — [npm elkjs](https://www.npmjs.com/package/elkjs); [npm @dagrejs/dagre](https://www.npmjs.com/package/@dagrejs/dagre)

### Inferences (implementation sketches; not sourced claims)
- **Camera.** Wrap the diagram in an `<AbsoluteFill>` with `transform: translate(-cx, -cy) scale(s)`. Drive it with `spring()` toward the active node's bounding box, taken from the layout step. Ease out, keep zoom at 1.0–1.6×, and hold about 0.5 s before speaking.
- **Focus.** Set inactive nodes to `opacity: 0.25` and desaturate them (use a colour change, not `filter: grayscale`, to avoid filter cost). Give the active node a slight scale-up (1.04) and an accent-colour stroke.
- **Edges.** Draw each edge with `evolvePath(progress, d)` as it is narrated. Then loop 1–3 small circles (the packets) along it with `getPointAtLength(len * ((frame - start) / dur % 1))`. Colour-code packets by request or response.
- **Layout.** In the spec compiler, run ELK `layered` (direction RIGHT, orthogonal edge routing) or dagre `rankdir: LR`. Then fit the bounding box to the 1920×1080 safe area with padding. Use `fitText` for labels and keep font sizes consistent across scenes.
- **Code panels.**
  - Highlight code with Shiki at build time and keep the tokens.
  - Highlight the active lines by dimming the others.
  - For before/after diffs, interpolate token positions per frame (the magic-move algorithm), or use the Code Hike Remotion template's approach.
- **Background.** Use a large, low-contrast grid or dots whose offset follows `noise2D(seed, frame / 300)`. This is cheap; avoid blurred gradient blobs.
- **Sound.** Add a soft "tick" when an edge finishes drawing and a "whoosh" on camera moves, mixed at −18 to −24 dB under the voice. Place them with `<Sequence from={beatFrame}>`.
- **Captions.** Run whisper.cpp on the TTS audio to get word timestamps, use those to sync highlight moments to spoken keywords, and optionally burn in captions with `createTikTokStyleCaptions`.

### Gaps
- No published A/B or retention data was found linking these specific techniques to viewer retention.
- No benchmark was found of the CPU cost of `CameraMotionBlur` at 1080p30.

## 4. Open-source example projects and templates worth learning from

### Takeaway
The most relevant official references are `template-code-hike` (animated code), `template-three`, `template-tiktok` (word captions), `template-prompt-to-video` (AI-script-to-video, close to this project's architecture), `github-unwrapped` (a large production Remotion app), `remotion-dev/skills`, the D3 example, and the light-leak and GL-transitions examples. Code Hike's `with-remotion` example and shiki-magic-move are the code-morph references. No dedicated open-source "system-design animation" project was found.

### Cited Findings
- **`remotion-dev/template-code-hike`:** pushed 2026-11-23, 227 stars. — [GitHub](https://github.com/remotion-dev/template-code-hike)
- **`remotion-dev/template-prompt-to-video`:** pushed 2026-12-14, 188 stars. — [GitHub](https://github.com/remotion-dev/template-prompt-to-video)
- **`remotion-dev/template-tiktok`:** pushed 2026-11-24, 321 stars. — [GitHub](https://github.com/remotion-dev/template-tiktok)
- **`remotion-dev/template-three`:** MIT, pushed 2026-12-21. — [GitHub](https://github.com/remotion-dev/template-three)
- **`remotion-dev/github-unwrapped`:** pushed 2026-12-08, 1.35k stars. — [GitHub](https://github.com/remotion-dev/github-unwrapped)
- **`remotion-dev/skills`:** 10.2k stars. — [GitHub](https://github.com/remotion-dev/skills)
- **Listed on Remotion's resources page:**
  - `remotion-dev/d3-example`
  - `remotion-dev/typewriter`
  - `hylarucoder/remotion-bar-race-chart`
  - `marcusstenbeck/remotion-transition-series`
  - `remotion-dev/remotion-gl-transitions` (last pushed 2024-05)
  - `remotion-dev/light-leak-example`
  - `ahgsql/remotion-subtitles`
  - The page lists **no** explainer-video resources.
  - Sources: [Remotion resources](https://www.remotion.dev/docs/resources); [GitHub gl-transitions](https://github.com/remotion-dev/remotion-gl-transitions)
- **`code-hike/examples`:** includes a `with-remotion` folder (src, remotion.config.js); last pushed 2024-12-25. — [GitHub code-hike/examples](https://github.com/code-hike/examples)

### Inferences
- `template-prompt-to-video` and `template-code-hike` are the closest matches to this pipeline (LLM spec → Remotion render, plus code scenes) and the best to borrow patterns from: scene schema, timing from audio, and code transitions.
- The GL-transitions repo has been inactive since 2024 and needs WebGL (slow on CPU), so prefer `@remotion/transitions`.

### Gaps
- No well-maintained open-source "system design / boxes-and-arrows explainer" animation repo was found. A search for Fireship-style code-animation repos was not run, to stay within the tool-call budget.
- The licenses of `template-prompt-to-video`, `template-code-hike` and `template-tiktok` show as "none" in the GitHub API, so reuse terms should be checked in each repo (they likely follow Remotion's license, but this is unverified).
