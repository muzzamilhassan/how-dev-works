// Code walkthrough panel (panel kind "code") — the pure half: geometry, languages, step
// planning and the line diff between steps. Shared by the renderer (src/elements/CodeBlock.tsx),
// the spec checker (checks/code.mjs) and the tests, so the size the checker asks for is the
// size the renderer draws. No imports and no TS-only runtime syntax: Node imports this file
// directly (type stripping), like textFit.ts.
//
// Spec shape:
//   { "id", "kind": "code", "lang": "sql", "title": "slow_query.sql", "lines": ["…"], "x","y","w","h",
//     "beat", "atWord"?, "steps"?: [{ "beat", "atWord"?, "focus": [3, "5-7"], "lines"?: [...], "note"? }] }
// A step moves the focus (1-based line numbers / "a-b" ranges of the step's lines; [] = no
// focus) and may replace the whole line array (a diff step: kept lines slide, removed lines
// collapse, added lines open up). The panel's own `lines` are the starting state, all in focus.

// ---- geometry (GEOMETRY CONTRACT: CodeBlock.tsx draws exactly this; check-spec asks for it)
export const CODE = {
  border: 1.5,
  bar: 40, // title bar
  padY: 12,
  padX: 18,
  font: 21, // code font (JetBrains Mono)
  lineH: 31,
  gutterGap: 18, // line numbers → code
  minDigits: 2,
  titleFont: 15,
  langFont: 13,
  langPadX: 8,
  lights: 52, // three traffic-light dots + gaps
  barPadX: 14,
  barGap: 14,
  noteFont: 16,
  notePadX: 12,
  noteH: 30,
  noteGap: 28, // the noted line's text → the chip
  noteBorder: 1.5,
  maxLines: 18,
  maxChars: 64,
  maxSteps: 8,
  maxNote: 24,
};
export const CODE_MONO_ADV = 0.6; // JetBrains Mono advance, em

// timing (frames at 30 fps)
export const CODE_TIMING = {
  focusFrames: 14, // focus-only step: bar glides, dimming crossfades
  diffFrames: 26, // diff step: lines collapse / slide / open
  noteIn: 8, // note chip fades in this long, starting noteDelay after the step
  noteDelay: 6,
  revealDelay: 6, // first appearance: lines wipe in top to bottom
  revealStagger: 2,
  revealFrames: 7,
};
export const CODE_DIM = 0.35; // opacity of a line outside the focus

// ---- languages: spec "lang" (and aliases) → the Shiki grammar id bundled in highlight.ts
export const CODE_LANGS: Record<string, string> = {
  sql: "sql", postgres: "sql", postgresql: "sql", psql: "sql", mysql: "sql", sqlite: "sql",
  js: "javascript", javascript: "javascript", node: "javascript", jsx: "tsx",
  ts: "typescript", typescript: "typescript", tsx: "tsx",
  python: "python", py: "python",
  go: "go", golang: "go",
  rust: "rust", rs: "rust",
  java: "java", kotlin: "kotlin", kt: "kotlin", c: "c",
  bash: "shellscript", sh: "shellscript", shell: "shellscript", zsh: "shellscript", shellscript: "shellscript",
  json: "json", yaml: "yaml", yml: "yaml", toml: "toml", ini: "ini", env: "ini", conf: "ini",
  dockerfile: "docker", docker: "docker",
  html: "html", css: "css", graphql: "graphql", gql: "graphql", diff: "diff",
};
export const codeLang = (lang: unknown): string | null =>
  typeof lang === "string" ? CODE_LANGS[lang.trim().toLowerCase()] ?? null : null;

// ---- spec types (structural: SpecPanel in DiagramExplainer.tsx carries the common fields)
export type CodeFocus = number | string | number[];
export type CodeStep = { beat: number; atWord?: number; focus?: CodeFocus[]; lines?: string[]; note?: string };
export type CodePanel = {
  id: string;
  kind: "code";
  lang?: string;
  title: string;
  lines?: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  beat: number;
  atWord?: number;
  color?: string;
  steps?: CodeStep[];
};
export const asCodePanel = (p: { kind?: string }): CodePanel | null =>
  p && p.kind === "code" ? (p as unknown as CodePanel) : null;

// ---- focus: [3, "5-7", [9, 10]] → sorted unique 1-based line numbers + contiguous ranges
export type FocusPlan = { lines: number[]; ranges: [number, number][]; errors: string[] };
export const parseFocus = (focus: unknown, nLines: number): FocusPlan => {
  const errors: string[] = [];
  const set = new Set<number>();
  if (focus !== undefined && !Array.isArray(focus)) errors.push("focus must be an array of line numbers or \"a-b\" ranges");
  for (const f of Array.isArray(focus) ? focus : []) {
    let a: number, b: number;
    if (typeof f === "number") a = b = f;
    else if (typeof f === "string" && /^\s*\d+\s*(-\s*\d+\s*)?$/.test(f)) {
      const [x, y] = f.split("-").map((s) => Number(s.trim()));
      a = x;
      b = y ?? x;
    } else if (Array.isArray(f) && f.length === 2 && f.every((v) => typeof v === "number")) [a, b] = f as number[];
    else {
      errors.push(`focus entry ${JSON.stringify(f)} is not a line number or "a-b" range`);
      continue;
    }
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > nLines) {
      errors.push(`focus ${JSON.stringify(f)} outside lines 1–${nLines} (or reversed)`);
      continue;
    }
    for (let i = a; i <= b; i++) set.add(i);
  }
  const lines = [...set].sort((x, y) => x - y);
  const ranges: [number, number][] = [];
  for (const n of lines) {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === n - 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return { lines, ranges, errors };
};

// ---- states: index 0 = the panel's own lines (no focus); state k = after step k-1
export type CodeState = {
  lines: string[];
  focus: number[]; // 1-based; empty = everything in focus
  ranges: [number, number][];
  note?: string;
  beat: number;
  atWord?: number;
  diff: boolean; // this state replaced the previous state's lines
};
export const codeStates = (p: Pick<CodePanel, "lines" | "steps" | "beat" | "atWord">): CodeState[] => {
  const first: CodeState = { lines: p.lines ?? [], focus: [], ranges: [], beat: p.beat, atWord: p.atWord, diff: false };
  const out = [first];
  for (const s of p.steps ?? []) {
    const prev = out[out.length - 1];
    const lines = Array.isArray(s.lines) ? s.lines : prev.lines;
    const f = parseFocus(s.focus ?? [], lines.length);
    out.push({
      lines,
      focus: f.lines,
      ranges: f.ranges,
      note: typeof s.note === "string" && s.note.trim() ? s.note : undefined,
      beat: s.beat,
      atWord: s.atWord,
      diff: Array.isArray(s.lines) && !sameLines(lines, prev.lines),
    });
  }
  return out;
};
const sameLines = (a: string[], b: string[]) => a.length === b.length && a.every((l, i) => l === b[i]);

// beats a code panel acts on after it pops (camera / focus dimming keep it in focus there)
export const codeFocusBeats = (p: { kind?: string; steps?: unknown }): number[] => {
  const c = asCodePanel(p);
  return c && Array.isArray(c.steps) ? c.steps.map((s) => s?.beat).filter((b): b is number => Number.isInteger(b)) : [];
};

// ---- line diff (LCS on exact line text) between two states
export type DiffOp = { t: "keep"; a: number; b: number } | { t: "del"; a: number } | { t: "add"; b: number };
export const diffLines = (a: string[], b: string[]): DiffOp[] => {
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops: DiffOp[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) ops.push({ t: "keep", a: i++, b: j++ });
    else if (L[i + 1][j] >= L[i][j + 1]) ops.push({ t: "del", a: i++ });
    else ops.push({ t: "add", b: j++ });
  }
  while (i < n) ops.push({ t: "del", a: i++ });
  while (j < m) ops.push({ t: "add", b: j++ });
  return ops;
};

const commonPrefix = (x: string, y: string) => {
  let k = 0;
  while (k < x.length && k < y.length && x[k] === y[k]) k++;
  return k;
};
// an edit (not a different line): they share real text past the indent, and that shared
// opening is a fair part of the shorter line
export const isEdit = (oldT: string, newT: string): boolean => {
  const pre = commonPrefix(oldT, newT);
  const indent = oldT.length - oldT.trimStart().length;
  return pre - indent >= 3 && pre >= Math.min(oldT.length, newT.length) * 0.3;
};

// One row of a transition: where it starts and ends (row indices, fractional allowed) and what
// happens to it. "change" = a removed line and an added line that are edits of each other
// (same opening text): drawn as one row whose shared prefix stays put while the tail rewrites.
export type MoveRow =
  | { kind: "keep"; text: string; a: number; b: number; from: number; to: number }
  | { kind: "del"; text: string; a: number; from: number; to: number }
  | { kind: "add"; text: string; b: number; from: number; to: number }
  | { kind: "change"; text: string; old: string; a: number; b: number; from: number; to: number; prefix: number };

export const planTransition = (a: string[], b: string[]): MoveRow[] => {
  const ops = diffLines(a, b);
  const rows: MoveRow[] = [];
  // row in the OTHER state where a removed / added line collapses to / opens from
  let lastA = -1, lastB = -1; // last kept pair seen
  let k = 0;
  while (k < ops.length) {
    const op = ops[k];
    if (op.t === "keep") {
      rows.push({ kind: "keep", text: b[op.b], a: op.a, b: op.b, from: op.a, to: op.b });
      lastA = op.a;
      lastB = op.b;
      k++;
      continue;
    }
    // a hunk: consecutive del/add ops
    const dels: number[] = [], adds: number[] = [];
    while (k < ops.length && ops[k].t !== "keep") {
      const o = ops[k++];
      if (o.t === "del") dels.push(o.a);
      else if (o.t === "add") adds.push(o.b);
    }
    // pair each removed line with the first later added line that is an edit of it (order kept)
    const pairOf = new Map<number, number>(); // index into dels → index into adds
    let minQ = 0;
    dels.forEach((da, di) => {
      for (let q = minQ; q < adds.length; q++)
        if (isEdit(a[da], b[adds[q]])) {
          pairOf.set(di, q);
          minQ = q + 1;
          return;
        }
    });
    const addPaired = new Map([...pairOf].map(([di, q]) => [q, di]));
    // an unpaired removed line collapses into the gap just above the next pair's new row (or
    // below the hunk's new block); an unpaired added line opens from the matching old gap
    const ia0 = lastA + 1, ib0 = lastB + 1;
    dels.forEach((da, di) => {
      const q = pairOf.get(di);
      if (q !== undefined) {
        const ab = adds[q];
        rows.push({ kind: "change", text: b[ab], old: a[da], a: da, b: ab, from: da, to: ab, prefix: commonPrefix(a[da], b[ab]) });
        return;
      }
      const next = [...pairOf].find(([d]) => d > di);
      const to = next ? adds[next[1]] - 0.5 : ib0 + adds.length - 0.5;
      rows.push({ kind: "del", text: a[da], a: da, from: da, to: Math.max(0, to) });
    });
    adds.forEach((ab, q) => {
      if (addPaired.has(q)) return;
      const next = [...addPaired].find(([qq]) => qq > q);
      const from = next ? dels[next[1]] - 0.5 : ia0 + dels.length - 0.5;
      rows.push({ kind: "add", text: b[ab], b: ab, from: Math.max(0, from), to: ab });
    });
  }
  return rows;
};

// ---- size: what w/h the panel needs so every state's lines (and notes) fit
const monoW = (chars: number, font: number) => chars * font * CODE_MONO_ADV;
export const codeNoteWidth = (note: string): number =>
  monoW(note.length, CODE.noteFont) + 2 * CODE.notePadX + 2 * CODE.noteBorder + 14; // + dot
export const codeGutterWidth = (rows: number): number =>
  monoW(Math.max(CODE.minDigits, String(Math.max(1, rows)).length), CODE.font);
// x of the code text column from the panel's left edge
export const codeTextX = (rows: number): number => CODE.border + CODE.padX + codeGutterWidth(rows) + CODE.gutterGap;
// the note chip sits on the first focused row of its step
export const codeNoteRow = (st: CodeState): number => (st.focus.length ? st.focus[0] - 1 : 0);

export const codeNeeds = (p: Pick<CodePanel, "title" | "lang" | "lines" | "steps" | "beat" | "atWord">): { w: number; h: number; rows: number } => {
  const states = codeStates(p);
  const rows = Math.max(1, ...states.map((s) => s.lines.length));
  const longest = Math.max(0, ...states.flatMap((s) => s.lines.map((l) => String(l).length)));
  const tx = codeTextX(rows);
  const wCode = tx + monoW(longest + 1, CODE.font) + CODE.padX + CODE.border;
  const lang = String(p.lang ?? "");
  const wBar =
    2 * CODE.border + 2 * CODE.barPadX + CODE.lights + CODE.barGap + monoW(String(p.title ?? "").length, CODE.titleFont) +
    (lang ? CODE.barGap + monoW(lang.length, CODE.langFont) + 2 * CODE.langPadX : 0);
  let wNote = 0;
  for (const st of states) {
    if (!st.note) continue;
    const line = String(st.lines[codeNoteRow(st)] ?? "");
    wNote = Math.max(wNote, tx + monoW(line.length, CODE.font) + CODE.noteGap + codeNoteWidth(st.note) + CODE.padX + CODE.border);
  }
  const h = 2 * CODE.border + CODE.bar + 2 * CODE.padY + rows * CODE.lineH;
  return { w: Math.ceil(Math.max(wCode, wBar, wNote)), h: Math.ceil(h), rows };
};

// ---- timeline: which state transition is playing at `frame`
// stepF[k] = frame step k starts (state k+1). Returns the state pair and eased-free progress 0..1.
export const codePhase = (
  states: CodeState[],
  stepF: number[],
  frame: number
): { from: number; to: number; t: number; startF: number } => {
  let to = 0;
  for (let k = 0; k < stepF.length; k++) if (frame >= stepF[k]) to = k + 1;
  if (to === 0) return { from: 0, to: 0, t: 1, startF: -Infinity };
  const dur = states[to].diff ? CODE_TIMING.diffFrames : CODE_TIMING.focusFrames;
  const s = stepF[to - 1];
  return { from: to - 1, to, t: Math.max(0, Math.min(1, (frame - s) / dur)), startF: s };
};
