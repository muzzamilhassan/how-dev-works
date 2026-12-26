import { continueRender, delayRender, staticFile } from "remotion";

// Bundled fonts, so a CI render on an ubuntu runner looks exactly like a local one
// (before this, CSS asked for Segoe UI / Consolas, neither of which exists on the
// runner, and every CI render silently fell back to a different font).
// Files live in public/fonts/ (inter-black + JetBrainsMono-Regular are copies of
// assets/fonts/, the repo's font source; the other cuts live only in public/fonts/).
// Headline font stays ours (Inter Black) — deliberately not the reference channel's
// headline lock-up; see docs/research/2026-12-22-cloudxberry-deep-audit.md §10.

export const SANS_FAMILY = "HDW Sans";
export const MONO_FAMILY = "HDW Mono";
export const SERIF_FAMILY = "HDW Serif";
export const SANS = `'${SANS_FAMILY}', 'Segoe UI', system-ui, sans-serif`;
export const MONO = `'${MONO_FAMILY}', Consolas, monospace`;
// concept Shorts (ConceptShort.tsx): editorial serif headline + captions, italic accent word
export const SERIF = `'${SERIF_FAMILY}', Georgia, serif`;

// Real cuts for the weight hierarchy (titles 700, body 400–600, headline 900) — no faux
// bold. Inter 4.1 (rsms/inter release) and JetBrains Mono 2.304 (JetBrains release), both
// SIL OFL 1.1 (licence texts next to the files). CSS weight matching: a request for 800
// resolves to the 900 cut (nearest heavier first), so the 800-weight window/compare titles
// keep the Black cut their GEOMETRY CONTRACT widths were measured with; mono 800 → 700.
// JetBrains Mono has the same advance in every weight, so mono metrics are unchanged.
const FONTS: { family: string; file: string; weight: string; style?: string }[] = [
  { family: SANS_FAMILY, file: "fonts/inter-regular.woff2", weight: "400" },
  { family: SANS_FAMILY, file: "fonts/inter-semibold.woff2", weight: "600" },
  { family: SANS_FAMILY, file: "fonts/inter-bold.woff2", weight: "700" },
  { family: SANS_FAMILY, file: "fonts/inter-black.woff2", weight: "900" },
  { family: MONO_FAMILY, file: "fonts/JetBrainsMono-Regular.ttf", weight: "400" },
  { family: MONO_FAMILY, file: "fonts/JetBrainsMono-Bold.ttf", weight: "700" },
  // Source Serif 4 variable (opsz, wght 200–900), roman + italic — SIL OFL 1.1, from
  // github.com/google/fonts ofl/sourceserif4 (licence: public/fonts/SourceSerif4-OFL.txt)
  { family: SERIF_FAMILY, file: "fonts/SourceSerif4-Roman.ttf", weight: "200 900" },
  { family: SERIF_FAMILY, file: "fonts/SourceSerif4-Italic.ttf", weight: "200 900", style: "italic" },
];

if (typeof document !== "undefined" && typeof FontFace !== "undefined") {
  // hold every frame until the fonts are in — a frame rendered before they load
  // would be captured in the fallback font
  const handle = delayRender("Loading bundled fonts");
  Promise.all(
    FONTS.map((f) =>
      new FontFace(f.family, `url('${staticFile(f.file)}')`, { weight: f.weight, style: f.style ?? "normal" })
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
