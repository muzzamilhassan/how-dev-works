// Syntax highlighting for code panels (kind "code") — Shiki, synchronous, deterministic.
//
// Why this shape works in Remotion: the highlighter is created ONCE at module load with
// createHighlighterCoreSync + Shiki's JavaScript regex engine (no Oniguruma WASM to fetch, so
// nothing async, no delayRender), and the grammars are static imports bundled by Remotion's
// webpack. Every render tab (and `remotion still`) builds the same highlighter from the same
// bundle, and tokenizing is a pure function of (lang, code) — so frame N renders identically
// in any tab, in any order. Results are memoised per (lang, code); the first call per
// language compiles its regexes (~0.1–0.2 s once per tab), later frames are a Map lookup.
// Only the grammars below are bundled; callers pass the grammar id (spec "lang" aliases → ids:
// codeLang in codeLayout.ts). No relative imports, so Node can import this file too (tests).
import { createHighlighterCoreSync, type HighlighterCore, type ThemeRegistrationRaw } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import c from "shiki/langs/c.mjs";
import css from "shiki/langs/css.mjs";
import diff from "shiki/langs/diff.mjs";
import docker from "shiki/langs/docker.mjs";
import go from "shiki/langs/go.mjs";
import graphql from "shiki/langs/graphql.mjs";
import html from "shiki/langs/html.mjs";
import ini from "shiki/langs/ini.mjs";
import java from "shiki/langs/java.mjs";
import javascript from "shiki/langs/javascript.mjs";
import json from "shiki/langs/json.mjs";
import kotlin from "shiki/langs/kotlin.mjs";
import python from "shiki/langs/python.mjs";
import rust from "shiki/langs/rust.mjs";
import shellscript from "shiki/langs/shellscript.mjs";
import sql from "shiki/langs/sql.mjs";
import toml from "shiki/langs/toml.mjs";
import tsx from "shiki/langs/tsx.mjs";
import typescript from "shiki/langs/typescript.mjs";
import yaml from "shiki/langs/yaml.mjs";

// channel palette (same values as the design tokens in DiagramExplainer.tsx)
export const CODE_COLORS = {
  bg: "#f8fafc",
  fg: "#0f172a",
  comment: "#94a3b8",
  keyword: "#2563eb", // the one accent
  string: "#475569",
  number: "#2563eb",
  func: "#0f172a",
  type: "#0f172a",
  variable: "#0f172a",
  property: "#334155",
  punct: "#64748b",
};
const K = CODE_COLORS;

const THEME: ThemeRegistrationRaw = {
  name: "hdw-dark",
  type: "dark",
  colors: { "editor.background": K.bg, "editor.foreground": K.fg },
  settings: [
    { settings: { foreground: K.fg, background: K.bg } },
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: K.comment, fontStyle: "italic" } },
    {
      scope: ["keyword", "storage", "storage.type", "storage.modifier", "keyword.other.DML.sql", "keyword.other.DDL.sql", "constant.language.boolean", "variable.language.this", "keyword.control"],
      settings: { foreground: K.keyword },
    },
    { scope: ["keyword.operator", "punctuation", "meta.brace", "keyword.operator.star.sql"], settings: { foreground: K.punct } },
    { scope: ["string", "string.quoted", "punctuation.definition.string", "markup.inserted"], settings: { foreground: K.string } },
    { scope: ["constant.numeric", "constant.language", "constant.character", "keyword.other.unit", "support.constant"], settings: { foreground: K.number } },
    { scope: ["entity.name.function", "support.function", "meta.function-call entity.name.function", "variable.function"], settings: { foreground: K.func } },
    { scope: ["entity.name.type", "entity.name.class", "support.type", "support.class", "storage.type.primitive", "entity.name.tag"], settings: { foreground: K.type } },
    { scope: ["variable.parameter", "variable.other.constant", "text.variable", "variable.other.readwrite.alias", "markup.deleted"], settings: { foreground: K.variable } },
    {
      scope: ["support.type.property-name", "entity.name.tag.yaml", "meta.object-literal.key", "variable.other.property", "entity.other.attribute-name", "keyword.other.definition.ini", "support.type.property-name.toml"],
      settings: { foreground: K.property },
    },
  ],
};

let HL: HighlighterCore | null = null;
const highlighter = (): HighlighterCore => {
  if (!HL)
    HL = createHighlighterCoreSync({
      engine: createJavaScriptRegexEngine({ forgiving: true }),
      themes: [THEME],
      langs: [c, css, diff, docker, go, graphql, html, ini, java, javascript, json, kotlin, python, rust, shellscript, sql, toml, tsx, typescript, yaml],
    });
  return HL;
};

export type CodeToken = { t: string; c: string; i?: boolean; b?: boolean };

// SQL words the bundled grammar leaves unscoped but every walkthrough uses
const SQL_EXTRA = /\b(EXPLAIN|ANALYZE|VERBOSE|BUFFERS|COSTS|INDEX|CONCURRENTLY|RETURNING|USING|LIMIT|OFFSET)\b/gi;
const splitExtra = (tok: CodeToken): CodeToken[] => {
  if (tok.c !== K.fg) return [tok];
  const out: CodeToken[] = [];
  let at = 0;
  for (const m of tok.t.matchAll(SQL_EXTRA)) {
    if (m.index! > at) out.push({ t: tok.t.slice(at, m.index), c: tok.c });
    out.push({ t: m[0], c: K.keyword });
    at = m.index! + m[0].length;
  }
  if (at < tok.t.length) out.push({ t: tok.t.slice(at), c: tok.c });
  return out;
};

const CACHE = new Map<string, CodeToken[][]>();

export const HIGHLIGHT_LANGS = ["c", "css", "diff", "docker", "go", "graphql", "html", "ini", "java", "javascript", "json", "kotlin", "python", "rust", "shellscript", "sql", "toml", "tsx", "typescript", "yaml"];

// tokens per line for the whole snippet (highlighted as one block, so multi-line strings and
// comments colour correctly). id = a Shiki grammar id from HIGHLIGHT_LANGS; unknown id or a
// tokenizer failure → plain foreground text.
export const highlightLines = (lines: string[], id: string | null): CodeToken[][] => {
  const code = lines.join("\n");
  const key = `${id}\u0000${code}`;
  const hit = CACHE.get(key);
  if (hit) return hit;
  let out: CodeToken[][];
  try {
    if (!id || !HIGHLIGHT_LANGS.includes(id)) throw new Error(`no grammar ${String(id)}`);
    // tokenizeTimeLimit 0 = no limit. Shiki's default (500 ms per line) gives up mid-line under
    // load (a busy render tab, or the test suite running files in parallel) and the rest of
    // the line comes out mis-coloured — a frame must not depend on machine speed.
    const res = highlighter().codeToTokens(code, { lang: id, theme: "hdw-dark", tokenizeTimeLimit: 0 });
    out = res.tokens.map((line) =>
      line.map((tk) => ({
        t: tk.content,
        c: (tk.color ?? K.fg).toLowerCase(),
        i: ((tk.fontStyle ?? 0) & 1) !== 0 || undefined,
        b: ((tk.fontStyle ?? 0) & 2) !== 0 || undefined,
      }))
    );
    if (id === "sql") out = out.map((line) => line.flatMap(splitExtra));
    while (out.length < lines.length) out.push([]);
  } catch (err) {
    if (id) console.error("[highlight] falling back to plain text:", err);
    out = lines.map((l) => [{ t: l, c: K.fg }]);
  }
  CACHE.set(key, out);
  return out;
};
