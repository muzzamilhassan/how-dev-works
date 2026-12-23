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
