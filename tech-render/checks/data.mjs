// check-spec: data-structure panels (kind table | array | tree | bars).
// Shapes, limits and the size each panel needs come from src/elements/dataLayout.ts — the
// module DataPanel.tsx renders with — so a spec that passes here never clips on screen.
// Messages start with "panels[i](id): " so repair-spec's targeted repair can patch the panel.
import { DATA_KINDS, DATA_LIMITS, dataPanelSize, treeProblems } from '../src/elements/dataLayout.ts';

export { DATA_KINDS };

// "auto" = layout.mjs bookkeeping (the fields it filled in), so a re-run can strip and re-place them
const BASE_KEYS = ['id', 'kind', 'title', 'x', 'y', 'w', 'h', 'beat', 'atWord', 'color', 'until', 'keep', 'auto'];
const KIND_KEYS = {
  table: ['columns', 'rows', 'steps'],
  array: ['cells', 'steps'],
  tree: ['nodes', 'root', 'steps'],
  bars: ['bars', 'unit', 'log', 'steps'],
};
const STEP_KEYS = {
  table: ['highlight', 'scan'],
  array: ['pointers', 'highlight', 'swap'],
  tree: ['path', 'found'],
  bars: ['highlight'],
};
const STEP_BASE = ['beat', 'atWord', 'tone', 'note'];
const TONES = ['ok', 'err', 'warn', 'info'];
const COLORS = ['cyan', 'amber', 'green', 'violet', 'red', 'orange', 'pink'];

const isCell = (v) => (typeof v === 'string' && v.trim() !== '') || (typeof v === 'number' && Number.isFinite(v));
const isIdx = (v, n) => Number.isInteger(v) && v >= 0 && v < n;

// ctx: { spec, errors, warns, lifetime, checkAtWord, W, CAPTION_TOP }
export function checkDataPanels(ctx) {
  const { spec, errors } = ctx;
  (Array.isArray(spec.panels) ? spec.panels : []).forEach((p, i) => {
    if (!p || !DATA_KINDS.includes(p.kind)) return;
    checkDataPanel(ctx, p, `panels[${i}](${p.id})`, (m) => errors.push(m));
  });
}

function checkDataPanel(ctx, p, w, err) {
  const L = DATA_LIMITS;
  const allowed = [...BASE_KEYS, ...KIND_KEYS[p.kind]];
  for (const k of Object.keys(p))
    if (!allowed.includes(k)) err(`${w}: "${k}" does not belong on a ${p.kind} panel (allowed: ${allowed.join(', ')})`);
  const before = ctx.errors.length;

  // ---- content
  if (p.kind === 'table') {
    const cols = p.columns;
    if (!Array.isArray(cols) || cols.length < 1 || cols.length > L.table.cols) err(`${w}: table needs columns[] with 1–${L.table.cols} names`);
    else cols.forEach((c, j) => { if (!isCell(c) || String(c).length > L.table.chars) err(`${w}.columns[${j}]: 1–${L.table.chars} chars`); });
    if (!Array.isArray(p.rows) || p.rows.length < 1 || p.rows.length > L.table.rows) err(`${w}: table needs rows[] with 1–${L.table.rows} rows`);
    else p.rows.forEach((r, ri) => {
      if (!Array.isArray(r)) { err(`${w}.rows[${ri}]: must be an array of cells`); return; }
      if (Array.isArray(cols) && r.length !== cols.length) err(`${w}.rows[${ri}]: ${r.length} cells but ${cols.length} columns`);
      r.forEach((c, j) => { if (!isCell(c) || String(c).length > L.table.chars) err(`${w}.rows[${ri}][${j}]: cell must be a string/number of 1–${L.table.chars} chars`); });
    });
  } else if (p.kind === 'array') {
    if (!Array.isArray(p.cells) || p.cells.length < 2 || p.cells.length > L.array.cells) err(`${w}: array needs cells[] with 2–${L.array.cells} values`);
    else p.cells.forEach((c, j) => { if (!isCell(c) || String(c).length > L.array.chars) err(`${w}.cells[${j}]: 1–${L.array.chars} chars`); });
  } else if (p.kind === 'tree') {
    if (!Array.isArray(p.nodes) || p.nodes.length < 1 || p.nodes.length > L.tree.nodes) err(`${w}: tree needs nodes[] with 1–${L.tree.nodes} nodes`);
    else {
      p.nodes.forEach((n, j) => {
        const nw = `${w}.nodes[${j}]`;
        if (!n || typeof n !== 'object') { err(`${nw}: must be { id, keys, children? }`); return; }
        if (typeof n.id !== 'string' || !n.id) err(`${nw}: id required`);
        if (!Array.isArray(n.keys) || n.keys.length < 1 || n.keys.length > L.tree.keys) err(`${nw}(${n.id}): keys[] needs 1–${L.tree.keys} keys`);
        else n.keys.forEach((k, ki) => { if (!isCell(k) || String(k).length > L.tree.chars) err(`${nw}(${n.id}).keys[${ki}]: 1–${L.tree.chars} chars`); });
        if (n.children !== undefined && !Array.isArray(n.children)) err(`${nw}(${n.id}): children must be an array of node ids`);
      });
      if (typeof p.root !== 'string') err(`${w}: root must be the id of the top node`);
      else for (const m of treeProblems(p)) err(`${w}: ${m}`);
    }
  } else if (p.kind === 'bars') {
    if (!Array.isArray(p.bars) || p.bars.length < 2 || p.bars.length > L.bars.bars) err(`${w}: bars needs bars[] with 2–${L.bars.bars} { label, value }`);
    else {
      p.bars.forEach((b, j) => {
        const bw = `${w}.bars[${j}]`;
        if (!b || typeof b !== 'object') { err(`${bw}: must be { label, value }`); return; }
        if (typeof b.label !== 'string' || !b.label.trim() || b.label.length > L.bars.label) err(`${bw}: label 1–${L.bars.label} chars`);
        if (typeof b.value !== 'number' || !Number.isFinite(b.value) || b.value < 0) err(`${bw}: value must be a number ≥ 0 (units go in "unit")`);
        if (b.color !== undefined && !COLORS.includes(b.color)) err(`${bw}: color "${b.color}" not in ${COLORS.join('/')}`);
      });
      if (p.bars.every((b) => !(b?.value > 0))) err(`${w}: every bar is 0 — nothing to compare`);
    }
    if (p.unit !== undefined && (typeof p.unit !== 'string' || !p.unit.trim() || p.unit.length > L.bars.unit)) err(`${w}: unit 1–${L.bars.unit} chars ("ms", "rows", "%")`);
    if (p.log !== undefined && typeof p.log !== 'boolean') err(`${w}: log must be true/false`);
  }
  const contentOk = ctx.errors.length === before;

  // ---- steps: on screen, in order, and pointing at things that exist
  if (p.steps !== undefined) {
    if (!Array.isArray(p.steps) || p.steps.length < 1 || p.steps.length > L.steps) err(`${w}: steps must be an array of 1–${L.steps} steps`);
    else if (Number.isInteger(p.beat)) {
      const [from, to] = ctx.lifetime(p);
      let prev = null;
      p.steps.forEach((s, j) => {
        const sw = `${w}.steps[${j}]`;
        if (!s || typeof s !== 'object' || Array.isArray(s)) { err(`${sw}: must be an object with a beat`); return; }
        const okKeys = [...STEP_BASE, ...STEP_KEYS[p.kind]];
        for (const k of Object.keys(s)) if (!okKeys.includes(k)) err(`${sw}: "${k}" is not a ${p.kind} step field (allowed: ${okKeys.join(', ')})`);
        if (!Number.isInteger(s.beat) || s.beat < from || s.beat >= to) {
          err(`${sw}: beat ${JSON.stringify(s.beat)} must be a beat while the panel is on screen (${from}–${to - 1})`);
          return;
        }
        ctx.checkAtWord(sw, s);
        const at = [s.beat, Number.isInteger(s.atWord) ? s.atWord : -1];
        if (s.beat === p.beat && Number.isInteger(p.atWord) && at[1] < p.atWord)
          err(`${sw}: runs before the panel pops (panel pops at beat ${p.beat} word ${p.atWord}) — give it atWord ≥ ${p.atWord} or a later beat`);
        if (prev && (at[0] < prev[0] || (at[0] === prev[0] && at[1] <= prev[1])))
          err(`${sw}: must come after steps[${j - 1}] (beat ${prev[0]}${prev[1] >= 0 ? ` word ${prev[1]}` : ''}) — steps run in order; two steps in one beat need increasing atWord`);
        prev = at;
        if (s.tone !== undefined && !TONES.includes(s.tone)) err(`${sw}: tone "${s.tone}" not in ${TONES.join('/')}`);
        if (s.note !== undefined && (typeof s.note !== 'string' || !s.note.trim() || s.note.length > L.note)) err(`${sw}: note 1–${L.note} chars`);
        if (contentOk) checkStep(p, s, sw, err);
      });
    }
  }

  // ---- size: w/h must hold the content (same numbers the renderer lays out with)
  if (!contentOk || typeof p.w !== 'number' || typeof p.h !== 'number') return;
  const need = dataPanelSize(p);
  if (need.w > L.maxW) {
    err(`${w}: this ${p.kind} needs ${need.w}px of width even at its smallest — too wide for the frame (max ${L.maxW}): use fewer ${p.kind === 'table' ? 'columns or shorter cells' : p.kind === 'tree' ? 'nodes or keys' : p.kind === 'array' ? 'cells or shorter values' : 'characters in labels'}`);
    return;
  }
  if (p.w < need.w) err(`${w}: ${p.kind} needs w ≥ ${need.w} for its content and title (has ${p.w}) — set w to ${need.w} or more`);
  if (p.h < need.h) err(`${w}: ${p.kind} needs h ≥ ${need.h} for its content (has ${p.h}) — set h to ${need.h} or more`);
}

function checkStep(p, s, sw, err) {
  const idxList = (v, n, what) => {
    if (v === undefined) return;
    if (!Array.isArray(v) || !v.every((x) => isIdx(x, n))) err(`${sw}: ${what} must be a list of indexes 0–${n - 1}`);
  };
  if (p.kind === 'table') {
    const nr = p.rows.length, nc = p.columns.length;
    const h = s.highlight;
    if (h !== undefined) {
      if (!h || typeof h !== 'object' || Array.isArray(h)) err(`${sw}: highlight must be { rows?, cols?, cells? }`);
      else {
        for (const k of Object.keys(h)) if (!['rows', 'cols', 'cells'].includes(k)) err(`${sw}: highlight.${k} unknown (rows, cols, cells)`);
        idxList(h.rows, nr, 'highlight.rows');
        idxList(h.cols, nc, 'highlight.cols');
        if (h.cells !== undefined && (!Array.isArray(h.cells) || !h.cells.every((c) => Array.isArray(c) && c.length === 2 && isIdx(c[0], nr) && isIdx(c[1], nc))))
          err(`${sw}: highlight.cells must be [[row, col], ...] with row 0–${nr - 1}, col 0–${nc - 1}`);
      }
    }
    if (s.scan !== undefined && typeof s.scan !== 'boolean') err(`${sw}: scan must be true/false`);
    if (h === undefined && !s.scan && !s.note) err(`${sw}: does nothing — give it highlight, scan or note`);
  } else if (p.kind === 'array') {
    const n = p.cells.length;
    const lim = DATA_LIMITS.array;
    if (s.pointers !== undefined) {
      if (!Array.isArray(s.pointers) || s.pointers.length > lim.pointers) err(`${sw}: pointers must be a list of up to ${lim.pointers} { at, label }`);
      else {
        const per = new Map();
        const labels = new Set();
        s.pointers.forEach((q, j) => {
          if (!q || !isIdx(q.at, n)) err(`${sw}.pointers[${j}]: at must be a cell index 0–${n - 1}`);
          if (!q || typeof q.label !== 'string' || !q.label.trim() || q.label.length > lim.label) err(`${sw}.pointers[${j}]: label 1–${lim.label} chars ("lo", "mid", "hi", "i")`);
          else if (labels.has(q.label)) err(`${sw}.pointers[${j}]: label "${q.label}" used twice in one step`);
          else labels.add(q.label);
          if (q && isIdx(q.at, n)) per.set(q.at, (per.get(q.at) || 0) + 1);
        });
        for (const [at, c] of per) if (c > 2) err(`${sw}: ${c} pointers on cell ${at} — at most 2 can stack on one cell`);
      }
    }
    idxList(s.highlight, n, 'highlight');
    if (s.swap !== undefined && (!Array.isArray(s.swap) || s.swap.length !== 2 || !s.swap.every((x) => isIdx(x, n)) || s.swap[0] === s.swap[1]))
      err(`${sw}: swap must be [i, j], two different cell indexes 0–${n - 1}`);
    if (s.pointers === undefined && s.highlight === undefined && s.swap === undefined && !s.note) err(`${sw}: does nothing — give it pointers, highlight, swap or note`);
  } else if (p.kind === 'tree') {
    const byId = new Map(p.nodes.map((n) => [n.id, n]));
    if (!Array.isArray(s.path) || s.path.length < 1) { err(`${sw}: path must list node ids from the top down, e.g. ["${p.root}", ...]`); return; }
    s.path.forEach((id, j) => {
      if (!byId.has(id)) err(`${sw}.path[${j}]: "${id}" is not a node`);
      else if (j > 0 && byId.has(s.path[j - 1]) && !(byId.get(s.path[j - 1]).children || []).includes(id))
        err(`${sw}.path[${j}]: "${id}" is not a child of "${s.path[j - 1]}" — a search path walks parent → child`);
    });
    if (s.found !== undefined) {
      const last = byId.get(s.path[s.path.length - 1]);
      if (!isCell(s.found)) err(`${sw}: found must be a key value`);
      else if (last && !last.keys.some((k) => String(k) === String(s.found)))
        err(`${sw}: found ${JSON.stringify(s.found)} is not a key of the last node on the path ("${last.id}": ${last.keys.join(', ')})`);
    }
  } else if (p.kind === 'bars') {
    idxList(s.highlight, p.bars.length, 'highlight');
    if (s.highlight === undefined && !s.note) err(`${sw}: does nothing — give it highlight or note`);
  }
}
