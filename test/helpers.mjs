// Shared helpers for the CLI tests: run a repo script with the current node binary and
// give each test its own throwaway directory (cleaned up by the OS temp reaper on CI and
// explicitly by the tests that create them).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function runNode(script, args = [], opts = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', ...opts });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '', out: (r.stdout || '') + (r.stderr || '') };
}

export function tmpDir(prefix = 'hdw-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
export const writeJson = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 2)); };
export const clone = (o) => JSON.parse(JSON.stringify(o));

// The hand-written query-slow episode predates "layoutVersion": 2 (its cards were sized for the
// old 19px titles, one beat says "pg_trgm"). write-spec stamps layoutVersion 2 on every spec it
// writes, so the tests that feed this episode through write-spec use it brought up to the v2
// rules the way a repair would: each card widened to the width check-spec asks for, snake_case
// said with a hyphen (same word count, so every atWord still points at the same word).
export function asLayoutV2(spec) {
  const s = clone(spec);
  s.layoutVersion = 2;
  const render = path.join(ROOT, 'tech-render');
  const dir = tmpDir('hdw-v2-');
  try {
    const file = path.join(dir, 'spec.json');
    writeJson(file, s);
    const r = runNode(path.join(render, 'check-spec.mjs'), [file], { cwd: render });
    for (const line of r.stderr.split(/\r?\n/)) {
      const t = line.match(/ERROR: panels\[(\d+)\]\([^)]*\): title .* widen w to ≥ (\d+)/);
      if (t) { s.panels[Number(t[1])].w = Number(t[2]); continue; }
      const b = line.match(/ERROR: beats\[(\d+)\]\.text: reads a snake_case identifier/);
      if (b) s.beats[Number(b[1])].text = s.beats[Number(b[1])].text.replace(/([A-Za-z0-9])_(?=[A-Za-z0-9])/g, '$1-');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return s;
}
