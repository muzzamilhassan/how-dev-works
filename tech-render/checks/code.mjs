// check-spec rules for code walkthrough panels ("kind": "code", rendered by
// src/elements/CodeBlock.tsx). Sizes come from src/codeLayout.ts — the same geometry the
// renderer draws — so a panel too small for its lines fails with the size it needs.
// Messages start with the panel's "panels[i](id)" prefix so targeted repair can fix them.
import { CODE, CODE_LANGS, codeLang, codeNeeds, diffLines, parseFocus } from '../src/codeLayout.ts';

const STEP_KEYS = ['beat', 'atWord', 'focus', 'lines', 'note'];
const NOT_ON_CODE = ['url', 'typeBeats']; // errors
const IGNORED_ON_CODE = ['sub', 'badge']; // warnings (the editor shows title + lang only)
const MAX_DIFF_LINES = 8; // a diff step adds / removes at most this many lines (more = a new panel)
const LANG_HINT = [...new Set(Object.keys(CODE_LANGS).filter((k) => CODE_LANGS[k] === k || ['js', 'ts', 'bash', 'yaml'].includes(k)))].join('/');

const checkLines = (where, lines, errors) => {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > CODE.maxLines) {
    errors.push(`${where}: needs lines[] with 1–${CODE.maxLines} entries`);
    return false;
  }
  let ok = true;
  lines.forEach((l, j) => {
    if (typeof l !== 'string') { errors.push(`${where}.lines[${j}]: must be a string`); ok = false; }
    else if (l.length > CODE.maxChars) { errors.push(`${where}.lines[${j}]: ${l.length} chars — max ${CODE.maxChars} (break the line)`); ok = false; }
    else if (/\t/.test(l)) { errors.push(`${where}.lines[${j}]: tab character — indent with spaces`); ok = false; }
  });
  return ok;
};

// ctx: { lifetime(el) → [beat, end), beatWordCount(b) } from check-spec
export function checkCodePanel(w, p, ctx) {
  const errors = [];
  const warns = [];
  if (!codeLang(p.lang)) errors.push(`${w}: code needs "lang" (got ${JSON.stringify(p.lang)}) — one of ${LANG_HINT}`);
  for (const k of NOT_ON_CODE) if (p[k] !== undefined) errors.push(`${w}: ${k} does not work on kind code`);
  for (const k of IGNORED_ON_CODE) if (p[k] !== undefined) warns.push(`${w}: ${k} is ignored on kind code`);
  if (!checkLines(w, p.lines, errors)) return { errors, warns };

  const [, end] = Number.isInteger(p.beat) ? ctx.lifetime(p) : [p.beat, p.beat + 1];
  let sizeOk = true;
  if (p.steps !== undefined) {
    if (!Array.isArray(p.steps) || p.steps.length > CODE.maxSteps) {
      errors.push(`${w}: steps must be an array of at most ${CODE.maxSteps} steps`);
      return { errors, warns };
    }
    let prev = { beat: p.beat, pos: Number.isInteger(p.atWord) ? p.atWord : -1, what: 'the panel pops' };
    let lines = p.lines;
    p.steps.forEach((s, k) => {
      const sw = `${w}.steps[${k}]`;
      if (!s || typeof s !== 'object' || Array.isArray(s)) { errors.push(`${sw}: must be an object`); sizeOk = false; return; }
      for (const key of Object.keys(s)) if (!STEP_KEYS.includes(key)) errors.push(`${sw}: unknown field "${key}" (allowed: ${STEP_KEYS.join(', ')})`);
      if (!Number.isInteger(s.beat)) errors.push(`${sw}: beat must be an integer`);
      else {
        if (s.beat < p.beat || s.beat >= end)
          errors.push(`${sw}: beat ${s.beat} is outside the panel's time on screen (beats ${p.beat}–${end - 1})`);
        if (s.atWord !== undefined) {
          const n = ctx.beatWordCount(s.beat);
          if (!Number.isInteger(s.atWord) || s.atWord < 0 || s.atWord >= n)
            errors.push(`${sw}: atWord=${JSON.stringify(s.atWord)} must be an integer 0–${n - 1} (beat ${s.beat} text has ${n} words)`);
        }
        const pos = Number.isInteger(s.atWord) ? s.atWord : -1;
        if (s.beat < prev.beat || (s.beat === prev.beat && pos <= prev.pos))
          errors.push(`${sw}: beat ${s.beat}${s.atWord !== undefined ? ` atWord ${s.atWord}` : ''} must come after ${prev.what} (beat ${prev.beat}${prev.pos >= 0 ? ` word ${prev.pos}` : ''}) — steps run in order, on later beats (or later words of the same beat)`);
        prev = { beat: s.beat, pos, what: `steps[${k}]` };
      }
      if (s.lines !== undefined) {
        if (!checkLines(sw, s.lines, errors)) { sizeOk = false; return; }
        const ops = diffLines(lines, s.lines);
        const kept = ops.filter((o) => o.t === 'keep').length;
        const del = ops.filter((o) => o.t === 'del').length;
        const add = ops.filter((o) => o.t === 'add').length;
        if (!del && !add) warns.push(`${sw}: lines are identical to the previous step — drop "lines" (a focus-only step)`);
        else if (!kept) errors.push(`${sw}: the new lines share no line with the previous code — a diff step edits code; show different code in a new panel`);
        else if (del > MAX_DIFF_LINES || add > MAX_DIFF_LINES)
          errors.push(`${sw}: diff removes ${del} and adds ${add} lines — max ${MAX_DIFF_LINES} each per step (split it into two steps)`);
        lines = s.lines;
      }
      const f = parseFocus(s.focus ?? [], lines.length);
      if (s.focus === undefined) warns.push(`${sw}: no focus — every line stays lit (give the line numbers the narration talks about)`);
      for (const e of f.errors) errors.push(`${sw}: ${e} (line numbers count in this step's lines, from 1)`);
      if (s.note !== undefined && (typeof s.note !== 'string' || !s.note.trim() || s.note.length > CODE.maxNote))
        errors.push(`${sw}: note must be 1–${CODE.maxNote} chars (got ${JSON.stringify(s.note)})`);
    });
  }

  if (sizeOk && typeof p.w === 'number' && typeof p.h === 'number') {
    const need = codeNeeds(p);
    if (p.h < need.h) errors.push(`${w}: code with ${need.rows} line(s) needs h ≥ ${need.h} (has ${p.h}) — raise h or cut lines`);
    else if (p.h > need.h + 3 * CODE.lineH) warns.push(`${w}: code is ${p.h - need.h}px taller than its ${need.rows} line(s) need — size it to the content (h ${need.h})`);
    if (p.w < need.w) errors.push(`${w}: code needs w ≥ ${need.w} for its longest line/title/notes (has ${p.w}) — widen it or shorten the text`);
  }
  return { errors, warns };
}
