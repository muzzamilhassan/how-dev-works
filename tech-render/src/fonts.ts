import { continueRender, delayRender, staticFile } from "remotion";

// Bundled fonts, so a CI render on an ubuntu runner looks exactly like a local one
// (before this, CSS asked for Segoe UI / Consolas, neither of which exists on the
// runner, and every CI render silently fell back to a different font).
// Files live in public/fonts/ (copies of assets/fonts/, the repo's font source).
// Headline font stays ours (Inter Black) — deliberately not the reference channel's
// headline lock-up; see docs/research/2026-12-22-cloudxberry-deep-audit.md §10.

export const SANS_FAMILY = "HDW Sans";
export const MONO_FAMILY = "HDW Mono";
export const SANS = `'${SANS_FAMILY}', 'Segoe UI', system-ui, sans-serif`;
export const MONO = `'${MONO_FAMILY}', Consolas, monospace`;

const FONTS: { family: string; file: string; weight: string }[] = [
  // only the Black cut exists in assets/: every sans element is heavy (800+), so
  // declaring it as 900 lets the browser pick it for those weights without faux-bold
  { family: SANS_FAMILY, file: "fonts/inter-black.woff2", weight: "900" },
  { family: MONO_FAMILY, file: "fonts/JetBrainsMono-Regular.ttf", weight: "400" },
];

if (typeof document !== "undefined" && typeof FontFace !== "undefined") {
  // hold every frame until the fonts are in — a frame rendered before they load
  // would be captured in the fallback font
  const handle = delayRender("Loading bundled fonts");
  Promise.all(
    FONTS.map((f) =>
      new FontFace(f.family, `url('${staticFile(f.file)}')`, { weight: f.weight })
        .load()
        .then((loaded) => {
          document.fonts.add(loaded);
        })
    )
  )
    .then(() => continueRender(handle))
    .catch((err) => {
      // never hang the render on a font: log loudly and fall back
      console.error("[fonts] bundled font failed to load, using fallback:", err);
      continueRender(handle);
    });
}
