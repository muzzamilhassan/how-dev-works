# Animation stack research: "objects move with the words" diagram explainers

Date: 2027-01-01. Scope: open-source and free-to-use libraries, assets and reference projects for a Remotion 4 / React / TypeScript pipeline that renders 1920x1080 @ 30 fps deterministically (every frame is a pure function of `useCurrentFrame()`), driven by TTS word timestamps.

How the facts were gathered: npm versions, licenses and "modified" dates came from `npm view` against the public registry on 2027-01-01. Stars, license SPDX IDs and last-push dates came from the GitHub REST API (`gh api repos/...`) on the same day. License terms were read from the projects' own pages, linked in each table. "Last push" is the last commit to any branch, so it can overstate activity. For example, Motion Canvas's last push is a docs-domain change.

---

## TL;DR: recommended stack

| # | Pick | Role |
|---|------|------|
| 1 | **Remotion 4.0.553** (keep it; pin the exact version) | Frame-pure renderer, `interpolate`/`spring`/`Easing`, `<Sequence>`, Studio |
| 2 | **@remotion/paths** (+ **@remotion/shapes**) | Connectors that draw on (`evolvePath`), packets riding a connector (`getPointAtLength` + `getTangentAtLength`), shape morphs (`interpolatePath`), box outlines drawn as paths |
| 3 | **elkjs 0.12.2** (layered layout + orthogonal edge routing), precomputed in Node; **@dagrejs/dagre 3.1.5** as a fast sync fallback; **perfect-arrows** for short curved arrows | Auto-placing boxes and routing arrows so the LLM never writes coordinates |
| 4 | **In-house word-anchor cue system**, modelled on manim-voiceover bookmarks and whiteboard-explainer-engine `@ phrase` anchors | Every enter, draw, packet, highlight and camera keyframe points to a spoken word. The word's TTS `startMs` becomes its frame |
| 5 | **In-house `<Camera>`** (target = bounding box of named nodes from the layout → spring-interpolated translate/scale). Optionally `@remotion/motion-blur` for fast moves | Pan and zoom to whatever is being discussed |
| 6 | **@remotion/layout-utils** + **@remotion/google-fonts** (Inter) + **shiki 4.8.3** | Text that fits its box, auto-sized cards, highlighted code and query cards |
| 7 | **Lucide** (ISC) as the main icon set, **Tabler** (MIT) as fallback, **Simple Icons** (CC0 data; trademarks apply) only when a brand is named | One consistent flat, stroke-based icon language in the #2563EB accent |
| 8 | **@remotion/noise** (idle micro-motion) + a curated subset of **@remotion/sfx** (whoosh/click/ding) + **@remotion/transitions** only at chapter breaks | Continuous motion and audible sync accents, with camera moves replacing slide cuts |

Keep on a watch list: **@remotion/gsap** (only if timeline authoring is preferred over `interpolate`), **HyperFrames** (Apache-2.0 alternative if Remotion licensing ever becomes a problem), **libavoid-js** (only if ELK routing cannot handle boxes you placed yourself).

---

## The 10 most important findings

1. **Remotion is very active and stays on 4.0.x.** 4.0.553 shipped on 2026-12-30, and releases come roughly weekly. Recent additions relevant here: `@remotion/gsap` (4.0.517), `@remotion/effects` (4.0.464), `@remotion/sfx` (4.0.429), `@remotion/rough-notation`, and motion blur based on HTML-in-canvas. **License:** free for individuals and companies of up to 3 people. Larger companies pay $25/seat/month ("Creators") or $0.01/render with a $100/month minimum ("Automators"). Not every package is MIT: transitions, effects, lottie, rive, light-leaks, starburst, svg-3d-engine, media and web-renderer are "SEE LICENSE IN LICENSE.md" (the Remotion License). paths, shapes, layout-utils, noise, motion-blur, animation-utils, captions, gsap, sfx, rough-notation, google-fonts, three and skia are MIT. [pricing](https://www.remotion.dev/docs/license/pricing), [releases](https://github.com/remotion-dev/remotion/releases)
2. **`@remotion/paths` is the core of "arrow draws as the narrator says *sends*".** It has 21 functions, including `evolvePath` (returns dasharray/dashoffset), `getPointAtLength`, `getTangentAtLength`, `interpolatePath`, `cutPath` and `getBoundingBox`. Together they cover line drawing (this replaces Vivus), packets moving along a connector with the correct heading, and morphs. It is MIT. [docs](https://www.remotion.dev/docs/paths)
3. **Motion Canvas is effectively dormant.** The last code release is 3.17.2 (2024-12-14) plus a 3.18.0-alpha.0 (2025-02-16). The only 2026 commit is a docs-domain change. **Revideo** moved to `midrender/revideo` (0.11.0, 2026-07-10) with low activity. Neither can run inside Remotion. Both would mean replacing the renderer, and neither is better at diagrams. Skip both. [npm @motion-canvas/core](https://www.npmjs.com/package/@motion-canvas/core), [midrender/revideo](https://github.com/midrender/revideo)
4. **Third-party animation libraries are fine only if they can be seeked.** Remotion's rule: "All animations in Remotion must be driven by the value returned by the `useCurrentFrame()` hook." GSAP is now officially supported through `@remotion/gsap` (`useGsapTimeline()` seeks a paused timeline each frame). Anime.js works by example. CSS animations work with `animation-play-state`/`animation-delay`. **Framer Motion / motion.dev is not supported.** For this pipeline, plain `interpolate` + `spring` is enough and carries no license or runtime risk. [third-party](https://www.remotion.dev/docs/third-party), [gsap](https://www.remotion.dev/docs/gsap)
5. **GSAP is free, including the old paid plugins, but it is not OSI open source.** GSAP 3.15.1 is under Webflow's "Standard no-charge license": commercial use is allowed and SplitText, MorphSVG and the rest are included. Use is prohibited if it "materially assists in creating a solution that competes with Webflow's visual animation building capabilities". A YouTube render pipeline is fine. Reselling it as a no-code animation builder would not be. [license](https://gsap.com/standard-license)
6. **Layout should come from a layout engine, not from LLM coordinates.** elkjs 0.12.2 (2026-11-25, EPL-2.0) gives layered layout with ports and orthogonal routes with bend points. Its API is async (`elk.layout()` returns a Promise), so run it in Node when the shots are written, or in `calculateMetadata`, and store the coordinates in the shot JSON. `@dagrejs/dagre` is active again (2.0 in 2025-11, 3.0 in 2026-03, 3.1.5 in 2026-12, MIT, synchronous) and makes a good simple fallback. Use the scoped package: the unscoped `dagre` has been frozen at 0.8.5 since 2022. [elkjs](https://github.com/kieler/elkjs), [dagre](https://github.com/dagrejs/dagre)
7. **d3-force is deterministic by default.** The default random source is "a fixed-seed linear congruential generator", and unpositioned nodes start in a deterministic phyllotaxis layout. It is safe for frame-by-frame renders (for example, cluster scenes), but layered layout suits system diagrams better. [d3-force docs](https://d3js.org/d3-force/simulation)
8. **Check every asset license; some are traps.** Lucide (ISC), Tabler (MIT), Iconoir (MIT), Phosphor (MIT) and Simple Icons / gilbarbara/logos (CC0) are all safe. Brand logos are still trademarks: Simple Icons asks users to follow each brand's guidelines. Cloud architecture icons are licensed for *diagrams, presentations and training* only, and Azure forbids cropping, flipping, rotating or distorting them, so do not recolor them to #2563EB. unDraw allows commercial use, but it forbids scraping or automated download and any AI training, so vendor specific SVGs by hand. Lordicon's free tier is attribution plus no-derivatives, so skip it. [unDraw](https://undraw.co/license), [Azure](https://learn.microsoft.com/en-us/azure/architecture/icons/), [AWS](https://aws.amazon.com/architecture/icons/)
9. **Open-source explainer generators converge on the same architecture.** TTS runs first, then word timestamps, then an anchor-based storyboard (phrase anchors, not seconds), then a layout engine with no LLM coordinates, then validators, then render. The best patterns to borrow:
   - whiteboard-explainer-engine: `@ phrase` anchors, a layout system so storyboards "normally contain no coordinates", and blocking checks such as more than 4 s of narration with nothing new on screen, or a number on screen that is never spoken.
   - manim-voiceover: bookmarks plus `wait_until_bookmark`.
   - Code2Video: a Planner/Coder/Critic loop in which a vision-language model critiques layout using anchors.
   - prajwal-y/video_explainer: TTS before storyboard, because "we need audio timing (word-level timestamps) to sync visuals precisely".
10. **HyperFrames (HeyGen, Apache-2.0, ~118k stars, pushed 2027-01-01) is the one credible newcomer.** It authors in HTML plus a paused GSAP timeline, seeks every frame in headless Chrome, encodes with FFmpeg, has a registry of about 450 blocks and no per-render fees. It is worth knowing as an escape hatch from the Remotion License, but adopting it means rewriting the whole renderer. Its own comparison page concedes that Remotion's pure frame-function model is "simpler to reason about". Watch it, don't adopt. [repo](https://github.com/heygen-com/hyperframes), [vs Remotion](https://hyperframes.heygen.com/guides/hyperframes-vs-remotion)

---

## 1. Programmatic animation engines

### 1a. Remotion ecosystem (all packages at 4.0.553, published 2026-12-30)

| Package | What it gives a diagram explainer | License | Fit with frame-pure rendering | Verdict |
|---|---|---|---|---|
| `remotion` core | `useCurrentFrame`, `interpolate` (with `Easing`), `spring`, `<Sequence>`, `<Series>`, `delayRender`, `calculateMetadata`, `<OffthreadVideo>`, `<Audio>` | Remotion License (free ≤3 people) | Native | **Adopt** (already in use) |
| `@remotion/paths` | `evolvePath` (line draw), `getPointAtLength`/`getTangentAtLength` (packets plus rotation), `interpolatePath`/`interpolatePaths` (morphs), `cutPath` (partial arrows), `getBoundingBox`, `translatePath`/`scalePath`/`warpPath` | MIT | Pure functions of progress | **Adopt**. This is the connector engine |
| `@remotion/shapes` | `makeRect`/`makeCircle`/`makeTriangle`/`makePolygon`/`makeStar`/`makePie`… return a path string plus size, so a box outline can be drawn in with `evolvePath` before the fill fades in | MIT | Pure | **Adopt** |
| `@remotion/layout-utils` | `measureText`, `fillTextBox`, `fitText`, `fitTextOnNLines`, used to auto-size cards and table cells and to stop overflow. Load the font first | MIT | Pure, needs a loaded font | **Adopt** |
| `@remotion/google-fonts` | Load Inter or JetBrains Mono deterministically | MIT | Uses `delayRender` internally | **Adopt** |
| `@remotion/transitions` | `<TransitionSeries>`, timing presets (linear/spring), `useTransitionProgress()`, audio transitions, HTML-in-canvas shader presentations | Remotion License | Native | **Adopt, sparingly**. Use it between chapters only; inside a topic, camera moves beat cuts |
| `@remotion/noise` | `noise2D/3D/4D` (simplex). Seeded idle drift or "breathing" keeps otherwise static frames alive | MIT | Seeded, so deterministic | **Adopt** (small amplitudes, 1–3 px) |
| `@remotion/motion-blur` | `<HtmlInCanvasMotionBlur>` (recommended), `<CameraMotionBlur>` and `<Trail>` (both not recommended) | MIT | Deterministic but "expensive". HTML-in-canvas previews only in Chrome | **Maybe**. Only on fast camera whips, with a low sample count. Measure laptop render time first |
| `@remotion/animation-utils` | `makeTransform()`, `interpolateStyles()` | MIT | Pure | **Maybe** (nice ergonomics) |
| `@remotion/captions` | `Caption` type (`text`, `startMs`, `endMs`, `timestampMs`, `confidence`), `createTikTokStyleCaptions`, srt parse/serialize | MIT | Pure | **Maybe**. Use the `Caption` type as the word-timestamp interchange format. **Do not render subtitles**: the owner wants none in long videos or shorts |
| `@remotion/gsap` | `useGsapTimeline()` builds a paused GSAP timeline and seeks it to the frame | MIT (GSAP itself: Standard no-charge license) | Seek-based, so deterministic | **Maybe**. Only if timeline-style authoring is preferred. Adds a dependency that is not OSI-licensed |
| `@remotion/rough-notation` | `Highlight`, `Underline`, `Box`, `Circle`, `Bracket`, `StrikeThrough`, `CrossedOff` around text, driven by a `progress` prop | MIT | Progress-driven | **Maybe**. Good for "highlight the spoken word in a label", but the hand-drawn look clashes with clean flat design. A custom clean underline or box (an `evolvePath` on a rect) is more on-brand |
| `@remotion/sfx` | 32 normalized SFX (whoosh, whip, mouseClick, uiSwitch, ding, pageTurn… plus meme sounds). "All files can be used without attribution" | MIT | Plain `<Audio>` | **Maybe**. Curate 4–5 tasteful ones and key them to the same anchors as the visuals |
| `@remotion/effects` | Pixel effects (blur, light-leak, starburst…), `createEffect()` | Remotion License | Deterministic | **Skip** for this style (flat white design) |
| `@remotion/lottie` | `<Lottie animationData loop playbackRate renderer>` (svg/canvas/html), uses lottie-web | Remotion License | Synced to frame | **Maybe**. Rare accent animations only |
| `@remotion/rive` | `<RemotionRiveCanvas artboard animation>` | Remotion License | Synced | **Skip**. Needs Rive-authored assets; state machines aren't documented for Remotion |
| `@remotion/light-leaks`, `@remotion/starburst` | Moving into `@remotion/effects`. light-leaks is deprecated and stops publishing with 5.0 | Remotion License | n/a | **Skip** |
| `@remotion/three`, `@remotion/skia`, `@remotion/svg-3d-engine` | 3D and Skia canvas | MIT / MIT / Remotion License | Deterministic with care | **Skip** (off-style, slower renders) |

Sources: [paths](https://www.remotion.dev/docs/paths), [layout-utils](https://www.remotion.dev/docs/layout-utils), [transitions](https://www.remotion.dev/docs/transitions), [motion-blur](https://www.remotion.dev/docs/motion-blur), [animation-utils](https://www.remotion.dev/docs/animation-utils), [effects](https://www.remotion.dev/docs/effects), [gsap](https://www.remotion.dev/docs/gsap), [text-highlights](https://www.remotion.dev/docs/text-highlights), [sfx](https://www.remotion.dev/docs/sfx), [lottie](https://www.remotion.dev/docs/lottie/lottie), [rive](https://www.remotion.dev/docs/rive/remotionrivecanvas), [light-leaks](https://remotion.dev/docs/light-leaks), [pricing](https://www.remotion.dev/docs/license/pricing). Package licenses were taken from the npm registry.

### 1b. Other engines and animation libraries

| Project | Latest / activity (2027-01-01) | License | Plugging into Remotion deterministically | Verdict |
|---|---|---|---|---|
| **Motion Canvas** | `@motion-canvas/core` 3.17.2 (2024-12-14); 3.18.0-alpha.0 (2025-02-16); the only 2026 commit is a docs domain update (2026-07-02). 21.9k stars | MIT | Cannot run inside Remotion: it renders a single `<canvas>` through its own player and editor, with an FFmpeg exporter from the editor. No official headless CLI | **Skip**. Dormant, and switching engines gains nothing for diagrams |
| **Revideo** (Motion Canvas fork) | Now `midrender/revideo`; `@revideo/core` 0.11.0 (2026-07-10); 4.3k stars | MIT | Headless `renderVideo()` through Node and headless Chrome; parallel workers | **Skip**. It replaces Remotion rather than adding to it, and activity is low |
| **HyperFrames** (HeyGen) | Pushed 2027-01-01; ~118k stars | Apache-2.0 | HTML plus a paused GSAP timeline on `window.__timelines`, frame seek in headless Chrome, then FFmpeg. Registry of about 450 blocks. Has a `remotion-to-hyperframes` porting skill | **Watch**. Escape hatch if the Remotion License bites; a full rewrite otherwise |
| **ManimCE** | `manim` 0.22.1 on PyPI (2026-10-27); 45k stars, very active | MIT | Separate Python render. Only integration: pre-render clips (e.g., ProRes 4444 or VP9 with alpha) and place them with `<OffthreadVideo>`. Narration sync via manim-voiceover bookmarks | **Skip** for system-design diagrams (Python toolchain, LaTeX, slow). Maybe for a rare math segment |
| **ManimGL** (3b1b) | Pushed 2026-09; 98k stars | MIT | Same as ManimCE, and less stable for automation | **Skip** |
| **manim-web** (maloyan) | 0.42.0 (2026-11-15); ~540 stars; "young" by its own README | MIT | TypeScript port of Manim to a browser `<canvas>`; its own player and WebCodecs export. No documented arbitrary-time seek API for embedding in Remotion | **Skip** (immature; a parallel renderer) |
| **Theatre.js** | `@theatre/core` 0.7.2 (2024-05); last commit 2024-04 | core Apache-2.0, **studio AGPL-3.0** | `sequence.position` can be set per frame | **Skip**. Dormant, and the studio is AGPL |
| **GSAP** | 3.15.1 (2026-12) | Standard no-charge license (Webflow): commercial OK, all plugins, non-compete clause | Official `@remotion/gsap` | **Maybe**. Good for people who think in timelines; adds no capability that `interpolate` lacks |
| **anime.js** | v5.1.0 (2026-12-16); v4.0 was 2025-04; v5.0 (2026-12-01) added a visual editor | MIT | Paused timeline plus `seek(ms)`; Remotion links an example repo | **Skip**. Redundant with Remotion primitives |
| **Motion / Framer Motion** (motion.dev) | `motion` 15.1.0 (2026-12-31) | MIT (Motion+ is a separate paid product) | `animate()` controls support `pause()` and `.time =` seeking, but `<motion.div>` declarative animations run on requestAnimationFrame. Remotion: "we don't have a Framer Motion integration" | **Skip** |
| **Rive** runtime | `@rive-app/canvas` 2.61.0, `@rive-app/react-canvas` 4.45.0 (2026-12) | Runtimes MIT. The editor is proprietary: free exports show a Rive splash screen; Cadet is $9/seat/month | `@remotion/rive` | **Skip**. Proprietary authoring tool plus splash screen on free exports |
| **lottie-web** | 5.13.0 (2025-05-21); airbnb repo last push 2025-09 | MIT | What `@remotion/lottie` wraps | **Maybe** (accent animations only). Maintenance has slowed |
| **dotLottie-web** (ThorVG/WASM) | `@lottiefiles/dotlottie-web` 0.86.0 (2026-12-28), very active | MIT | Has `setFrame()`, but no Remotion integration. You would need to write one (`delayRender` until the frame is drawn) | **Maybe later** |
| **Vivus** (SVG line drawing) | 0.4.6; last commit 2022 | MIT | requestAnimationFrame-driven | **Skip**. `evolvePath` does the same job, frame-pure |

Sources: [Motion Canvas npm](https://www.npmjs.com/package/@motion-canvas/core), [Remotion vs Motion Canvas](https://www.remotion.dev/docs/compare/motion-canvas), [Revideo](https://github.com/midrender/revideo), [HyperFrames](https://github.com/heygen-com/hyperframes), [HyperFrames vs Remotion](https://hyperframes.heygen.com/guides/hyperframes-vs-remotion), [manim PyPI](https://pypi.org/project/manim/), [manim-web](https://github.com/maloyan/manim-web), [GSAP license](https://gsap.com/standard-license), [anime.js 5.0 notes](https://newreleases.io/project/npm/animejs/release/5.0.0), [motion animate()](https://motion.dev/docs/animate), [Remotion third-party](https://www.remotion.dev/docs/third-party), [Rive pricing](https://rive.app/pricing).

---

## 2. Diagram and graph layout, connector routing, path morphing

| Project | Version / activity | License | How it plugs in | Verdict |
|---|---|---|---|---|
| **elkjs** (Eclipse Layout Kernel → JS) | 0.12.2 (2026-11-25), active | EPL-2.0 (npm metadata says "EPL-2.0 OR GPL-3.0-or-later"; the repo LICENSE.md is EPL-2.0). Using it unmodified from npm is fine; changes to ELK's own files must be shared under EPL | `new ELK().layout(graph)` returns a Promise. Algorithms: layered (the flagship, "suited for node-link diagrams with an inherent direction and ports"), stress, mrtree, radial, force, disco. Run it **in Node at shot-writing time** (or in `calculateMetadata`), store node x/y and edge bend points in the shot JSON, and render edges as SVG paths animated with `@remotion/paths`. Also handles compound nodes (a "VPC" group box) | **Adopt** |
| **@dagrejs/dagre** | 3.1.5 (2026-12-11). Revived: 2.0 (2025-11), 3.0 (2026-03), TypeScript codebase | MIT | Synchronous and tiny; ranks plus edge polylines. Good for simple left-to-right pipelines; weaker edge routing than ELK. **Do not use the unscoped `dagre`** (frozen at 0.8.5 since 2022) | **Adopt as fallback** |
| **d3-force** | 3.0.1 | ISC | Deterministic: fixed-seed LCG random source plus phyllotaxis initial placement. Run N ticks offline and store positions | **Maybe** (clusters, "many users", P2P meshes) |
| **WebCola / cola.js** | npm 3.4.0 (2022); small commits in 2026 | MIT | Constraint-based force layout | **Skip** (ELK covers it) |
| **libavoid-js** | 0.5.0 (2026-11), 53 stars, one maintainer; research origin at TU Wien | **LGPL-2.1** (WASM; keep it as a separate npm dependency) | `Router` → shapes → `addConnector` → `processTransaction()`. Orthogonal or polyline connectors routed around obstacles, updated incrementally when shapes move. Works in Node ≥18.3 | **Maybe**. The right tool if you keep your own slot/grid placement and only need arrows that avoid boxes. Otherwise ELK does layout and routing together |
| **perfect-arrows** | 0.3.7; last commit 2023 (feature-complete) | MIT | `getBoxToBoxArrow(...)` returns start, control point, end and angles for a nice curved arrow between two rects. Build the SVG path, then `evolvePath` plus an arrowhead rotated by the end angle | **Adopt** (short curved arrows, callouts) |
| **perfect-freehand** | 1.2.3 (2026-02) | MIT | Pressure-style strokes | **Skip** (sketch look) |
| **rough.js** | npm 4.6.6 (2023); repo pushed 2026-12 | MIT | Deterministic only with a fixed `seed` | **Skip** for flat style; maybe for a whiteboard variant |
| **flubber** | 0.4.2; last commit 2022 (stable) | MIT | `interpolate(pathA, pathB)` returns `t → path`; handles shapes with very different topology (box → cylinder, circle → cloud) | **Maybe**. Try `@remotion/paths` `interpolatePath` first |
| **d3-interpolate-path** | 2.3.0 | BSD-3-Clause | Path tweening across segment-count changes | **Skip** (`interpolatePath` covers it) |
| **polymorph-js** | 1.0.2 (2022) | MIT | Path morphing | **Skip** (stale) |
| **Mermaid / D2** | Mermaid 91k stars MIT; D2 MPL-2.0 | — | They output whole static SVGs and offer no per-element, per-frame control. D2's best layout engine (TALA) is proprietary | **Skip** as renderers. You could borrow their text syntax as an LLM-friendly graph language and lay it out with ELK |
| **React Flow (xyflow)** | MIT, active | — | Interactive node editor that depends on DOM measurement and interaction | **Skip** |

Sources: [elkjs](https://github.com/kieler/elkjs), [dagre](https://github.com/dagrejs/dagre), [d3-force simulation](https://d3js.org/d3-force/simulation), [libavoid-js](https://github.com/Aksem/libavoid-js), [perfect-arrows](https://github.com/steveruizok/perfect-arrows), [flubber](https://github.com/veltman/flubber), [rough](https://github.com/rough-stuff/rough), [D2](https://github.com/d2lang/d2).

**Practical pipeline:** the LLM emits a graph (nodes with a `kind`, edges with a `label`, optional `group`). A Node step runs ELK (layered, direction RIGHT, orthogonal routing) with node sizes from `measureText`. It writes `{x, y, w, h}` per node and a bend-point polyline per edge, rounds corners into an SVG path, and stores `pathLength` too. At render time everything is `evolvePath(progress(frame), d)` and `getPointAtLength(d, t·len)`.

---

## 3. Icons and assets usable commercially in videos

| Set | Version | License / terms | Notes for this channel | Verdict |
|---|---|---|---|---|
| **Lucide** (`lucide-react`) | 1.98.0 (2026-12-31) | ISC | Consistent 24 px stroke icons (server, database, hard-drive, network, shield, cpu, layers…). Render inline SVG and animate `strokeDasharray` to "draw" icons in | **Adopt** (primary) |
| **Tabler Icons** (`@tabler/icons-react`) | 3.65.0 (2026-12-30) | MIT | Large stroke set that visually matches Lucide; good fallback for missing glyphs | **Adopt** (fallback) |
| **Phosphor** (`@phosphor-icons/react`) | 2.1.10 (2025-05) | MIT | Six weights; the React package updates slowly | **Maybe** |
| **Iconoir** (`iconoir-react`) | 7.12.2 (2026-11) | MIT | Clean stroke style | **Maybe** |
| **Simple Icons** | 16.42.0 (2026-12-27) | CC0-1.0 for the SVG data. **Trademarks remain with brands**: "We ask our users read these guidelines and ensure their usage of the brand's icon is in accordance with them." | Single-colour brand glyphs (Redis, Kafka, Postgres, Nginx…). Show them in the brand's own colour or neutral grey, only when the product is named, and never imply endorsement | **Adopt with caveats** |
| **devicon** | 2.18.0 (2026-10) | MIT (repo); logos are still trademarks | Coloured and "plain" variants of dev tools | **Maybe** |
| **gilbarbara/logos** | pushed 2026-11 | CC0-1.0 (repo); logos are still trademarks | Full-colour logos | **Maybe** |
| **AWS Architecture Icons** | Q3 package "07312026" | "We allow customers and partners to use these toolkits and assets to create architecture diagrams", plus whitepapers, presentations, posters | Only in AWS-specific episodes | **Maybe** |
| **Azure architecture icons** | V25, updated 2026-11 | Permitted "in architectural diagrams, training materials, or documentation". **Don't crop, flip, rotate, distort**, or use them to represent your own product | Recolouring to #2563EB is effectively disallowed | **Maybe** (Azure episodes only) |
| **Google Cloud icons** | — | No explicit terms on the download page; treat them as Google brand assets, use unmodified, in diagrams only | | **Maybe** (GCP episodes only) |
| **LottieFiles free animations** | — | Lottie Simple License: free, commercial use allowed, "attribution isn't required, but we strongly recommend crediting the creator" | Quality and style vary; most won't match a one-accent flat look | **Maybe** (vetted, vendored files only) |
| **Lordicon** (free tier) | — | Attribution required; based on CC BY-ND 4.0 (no derivatives, so no recolouring); new terms from 2027-01-01 | | **Skip** |
| **unDraw** | — | Free, commercial, no attribution. **No "packs"**, no building a competing service, **no AI training**, no scraping or automated download | On-site colour picker lets you set #2563EB. Download chosen SVGs by hand and commit them; never fetch them from the pipeline | **Maybe** (intro/outro spot illustrations) |
| **Open Peeps** | — | CC0 | Hand-drawn people | **Maybe** (rare; hand-drawn style) |
| **Humaaans** | — | Site states "CC0 Public Domain License" | Flat people; closer to this style | **Maybe** |
| **Excalidraw libraries** | repo pushed 2026-12 | Repo is MIT; provenance of individual items varies | Hand-drawn style; `excalidraw-animate` (MIT) animates stroke drawing | **Skip** for flat style |

Sources: [Lucide license](https://github.com/lucide-icons/lucide/blob/main/LICENSE), [Tabler](https://github.com/tabler/tabler-icons), [Phosphor](https://github.com/phosphor-icons/react), [Iconoir](https://github.com/iconoir-icons/iconoir), [Simple Icons disclaimer](https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md), [devicon](https://github.com/devicons/devicon), [gilbarbara/logos](https://github.com/gilbarbara/logos), [AWS icons](https://aws.amazon.com/architecture/icons/), [Azure icons](https://learn.microsoft.com/en-us/azure/architecture/icons/), [GCP icons](https://cloud.google.com/icons), [LottieFiles licensing help](https://help.lottiefiles.com/animation-licensing-basics-), [Lordicon licenses](https://lordicon.com/licenses), [unDraw license](https://undraw.co/license), [Open Peeps](https://openpeeps.com), [Humaaans](https://www.humaaans.com/), [excalidraw-libraries](https://github.com/excalidraw/excalidraw-libraries).

**Style recommendation:** generic concepts (server, DB, cache, queue, client, LB) should use **Lucide stroke icons inside a rounded card, stroked #2563EB on the active element and neutral grey elsewhere**. This keeps the one-accent rule intact. Show brand logos only as a small badge when the narrator names the product.

---

## 4. Word sync, kinetic typography, camera, starter kits

### 4a. Word-synced motion (the core requirement)

No library does "this box appears when this word is spoken" for you. Every serious project builds a thin **anchor → frame** layer. Patterns worth copying:

- **manim-voiceover** (MIT, pushed 2026-06): bookmarks go inline in the narration text, and scene code calls `wait_until_bookmark("A")`. The anchor lives in the *text*, so re-voicing never breaks timing. [repo](https://github.com/ManimCommunity/manim-voiceover)
- **whiteboard-explainer-engine** (MIT, Remotion): each storyboard item carries an `@ phrase` anchor ("which narration words trigger it"). Word-level timings turn phrases into seconds, so "re-recording the narration doesn't break the edit". A layout system means storyboards "normally contain no coordinates". It includes **blocking checks**: more than 4 s of narration with no new on-screen content, overlapping text, numbers on screen that the narrator never says. [repo](https://github.com/arztmp/whiteboard-explainer-engine)
- **explainer-kit** (MIT, Remotion): `[[cue]]` markers plus edge-tts word boundaries; scenes read frames through `useScene()`, so animations follow the audio after any rewrite. [repo](https://github.com/runanshao/explainer-kit)
- **video-remotion** (MIT): Kokoro TTS plus faster-whisper word timing; "Remotion moves the diagram when the matching phrase comes up". [repo](https://github.com/satoshinsr/video-remotion)

Recommended shape for this pipeline (the TTS already gives per-word `startMs`):

```
shot.cues: [{ at: "sends",  occurrence: 1, do: "draw", target: "edge:client->lb" },
            { at: "load balancer", do: "enter", target: "node:lb" },
            { at: "cache",  do: "camera", target: ["node:cache","node:db"] }]
frame(cue) = round(wordStartMs(phrase, occurrence) / 1000 * fps) - leadFrames   // lead 2–4 frames so motion starts as the word lands
```

Also: hold the last visual and the audio tail past the final word (don't cut on `endMs`), and give every anchor an `exit` or "settle" so nothing pops.

### 4b. Kinetic typography and text helpers

| Project | Status | License | Notes | Verdict |
|---|---|---|---|---|
| `@remotion/layout-utils` | 4.0.553 | MIT | Fit and measure text | **Adopt** |
| `@remotion/rough-notation` | 4.0.553 | MIT | Progress-driven highlight/underline/box around words | **Maybe** (style clash) |
| **remotion-bits** (av) | npm 0.2.1 (2026-09); repo pushed 2026-12; 536 stars | npm says MIT, but **the GitHub repo has no LICENSE file**, so verify before copying | shadcn-style copy-in components: TypeWriter, AnimatedText, a `useCamera` hook, Scene3D, charts | **Maybe**. Read its sources for ideas |
| remotion-animated | 2.2.0 (2025-02) | MIT | Declarative Move/Scale/Fade wrappers | **Skip** (stale; trivial to write yourself) |
| remotion-animate-text | 1.1.0 (2024) | none declared | Per-character/word animation | **Skip** |
| **shiki** | 4.8.3 (2026-12-29) | MIT | Static token colouring for code/SQL cards; tokens are plain data, so typing them on per frame is trivial | **Adopt** |
| **Code Hike** + Remotion template | codehike 1.1.0; `template-code-hike` pushed 2026-11 | MIT (lib); template has no license file | Token-level code transitions between steps | **Maybe** (pattern for code cards) |
| shiki-magic-move | 1.4.0 (2026-06) | MIT | Its renderers animate with CSS transitions, which is not frame-pure. Reuse its keyed-token diff and drive positions from the frame yourself | **Maybe** (port the idea) |

### 4c. Camera (zoom/pan to a box)

There is no official Remotion camera package. Build a `<Camera>` wrapper: compute the union bounding box of the target node IDs from the stored layout, derive `scale = min(W/(bw+pad), H/(bh+pad))` and a translate that centres it, then `spring()`/`interpolate()` between camera keyframes placed on cue frames. Optionally add slow "drift" with `@remotion/noise` so it never fully freezes, and `<HtmlInCanvasMotionBlur>` on fast moves. remotion-bits' `useCamera` is a reference implementation to read.

### 4d. Starter kits and templates

| Kit | License | What to take from it | Verdict |
|---|---|---|---|
| remotion-dev **template-prompt-to-video** (189 stars) | no license file (Remotion org) | CLI builds a timeline from voice-over timestamps | **Study** |
| remotion-dev **template-prompt-to-motion-graphics-saas** (306 stars) | no license file | Prompt → motion-graphics code loop | **Study** |
| remotion-dev **skills** (10.7k stars) | NOASSERTION | Agent rule files for writing correct Remotion code (useful in the LLM code-writing loop) | **Maybe** |
| **sirioberati/YouTube-AI-Motion-Graphics** (331 stars) | MIT | 74 HTML/GSAP "explainer boards" (node graphs, pipelines, tables, code panels, diff views, decision flowcharts) timed to Whisper words; exports with a **virtual clock**, pausing animations and seeking each to the frame time, rendering in parallel resumable chunks and checking the frame count | **Study** (board catalogue and export design) |
| HyperFrames registry (~450 blocks) | Apache-2.0 | Transitions, captions, charts, camera moves as editable source | **Study** |

---

## 5. Script → explainer video generators (to learn their schemas)

| Project | Stars / activity | License | Schema / approach lessons |
|---|---|---|---|
| **prajwal-y/video_explainer** | 265, pushed 2026-02 | README says MIT; GitHub finds **no LICENSE file** | Document → Parse → Analyze → Script (visual cues plus voice-over) → Narration → **TTS before storyboard** ("we need audio timing (word-level timestamps) to sync visuals precisely") → storyboard JSON → Claude writes per-scene Remotion `.tsx` → render. Optional refinement, fact check, shorts 1080x1920 |
| **arztmp/whiteboard-explainer-engine** | new, pushed 2026-12 | MIT | YAML scenes with `@ phrase` anchors, about 30 block types, no coordinates, automated blocking checks. Python engine produces timeline JSON for Remotion. About 5 min to render a 6-min episode on a laptop |
| **showlab/Code2Video** (ICML 2026) | 2.7k, active | MIT | Planner (storyboard) → Coder (debuggable Manim code) → **Critic (VLM) refines layout using visual anchors**. Best code quality reported with Claude Opus-class models |
| **TIGER-AI-Lab/TheoremExplainAgent** (ACL 2025) | 1.5k, last push 2025-07 | MIT | Planner plus coding agent generating Manim with narration; long-form (5+ min). Dormant |
| **marcelo-earth/generative-manim** | 954, active | Apache-2.0 | Prompt → Manim code, with a render-and-retry loop |
| **HarleyCoops/Math-To-Manim** | 3.5k, active | MIT | Multi-agent "prerequisite tree" expansion before writing Manim |
| **ManimML** | 3.5k, last push 2024 | MIT | Reusable ML-concept mobjects (NN layers, conv). A model for a domain object library |
| **runanshao/explainer-kit**, **satoshinsr/video-remotion**, **Adnaan-Alam/VidBuddy** | small | MIT / MIT / none | Remotion plus edge-tts/Kokoro plus Whisper word timing driving scene cues |
| **dmytsot-debug/video-explainer** | small | MIT | Agent skill for a 60 s explainer with three visual styles |

**Common lessons for our scene schema:**
1. The LLM writes **semantic intent** (nodes, edges, phrase anchors, actions), never pixels or seconds.
2. Timing is resolved **after** TTS from word timestamps.
3. Layout is computed by a **deterministic engine** (ELK/dagre/grid).
4. **Validators** reject bad shots: dead air with no motion for more than ~3–4 s, unspoken numbers, overlaps, text overflow (`fitText`), anchors that don't match any word.
5. A **rendered-still critic** (VLM on a few frames per shot) catches layout ugliness that the validators miss.
6. Domain objects (Server, DB cylinder, Queue, Cache, LB, Table, Packet, CodeCard) are a **fixed component library** with typed props. The LLM composes them and doesn't write TSX.

---

## Verdict summary

- **Adopt:** remotion core, @remotion/paths, @remotion/shapes, @remotion/layout-utils, @remotion/google-fonts, @remotion/noise, @remotion/transitions (chapter breaks only), elkjs, @dagrejs/dagre (fallback), perfect-arrows, shiki, Lucide, Tabler, Simple Icons (with trademark care), in-house anchor cue system and `<Camera>`.
- **Maybe:** @remotion/motion-blur, @remotion/animation-utils, @remotion/captions (data type only, no subtitles), @remotion/gsap + GSAP, @remotion/rough-notation, @remotion/sfx (curated), @remotion/lottie + vetted LottieFiles, dotLottie-web, d3-force, libavoid-js, flubber, Phosphor, Iconoir, devicon, gilbarbara/logos, cloud vendor icon sets (vendor episodes, unmodified), unDraw (hand-vendored), Humaaans/Open Peeps, remotion-bits (license check), Code Hike / shiki-magic-move patterns.
- **Skip:** Motion Canvas, Revideo, ManimCE/ManimGL/manim-web (as the main engine), Theatre.js, anime.js, Motion/Framer Motion, Rive, Vivus, WebCola, polymorph, d3-interpolate-path, rough.js/perfect-freehand/Excalidraw (style), Mermaid/D2 as renderers, React Flow, @remotion/effects/light-leaks/starburst/three/skia, Lordicon free.
- **Watch:** HyperFrames (Apache-2.0) as the fallback if the Remotion License stops fitting.
