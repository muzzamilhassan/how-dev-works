// Word sync for the shot engine: motion lands on the word that says it.
//
// anchorKeys: a key the writer left without atWord is pinned to the word in its sentence that
// names the change — "Postgres" brings in the server, "reads" runs the scan, "eight seconds"
// rolls the timer, "freezes" flips the phone to loading. No cue in the sentence → moves land on
// the first word (the stage is set as the sentence starts), actions about a third of the way in.
// mentions: the words in a sentence that name an object (ShotsExplainer pulses it on each one).
// Pure functions (no React): used by ShotsExplainer at render time and by write-shots.mjs.
import type { ShotKey, ShotObject } from "./engine";

export const norm = (w: string) => String(w ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const STOP = new Set(["the", "and", "for", "with", "from", "into", "your", "this", "that", "per", "are", "was", "its", "all", "one", "two"]);

const TYPE_CUES: Record<string, string[]> = {
  table: ["table", "tables"],
  query: ["query", "queries", "sql", "select", "statement"],
  server: ["database", "postgres", "postgresql", "server", "engine", "instance", "db", "mysql"],
  phone: ["app", "phone", "screen", "application"],
  metric: ["latency", "takes", "milliseconds", "seconds"],
  counter: ["counter"],
  avatar: [],
  note: ["error", "warning"],
};
const ACTION_CUES: Record<string, string[]> = {
  scan: ["read", "reads", "reading", "scan", "scans", "scanning", "walk", "walks", "walking", "through", "every", "each", "skip", "skips", "discards", "loads", "checks", "visits", "touches", "inspects", "inspected", "looks", "opens", "fetch", "fetches"],
  stream: ["millions", "thousands", "pour", "pours", "grows", "grow", "growing", "inserts", "inserted", "add", "adds", "keeps", "more"],
  row: ["this", "that", "row", "rows", "record", "records", "single", "cell", "cells", "column", "columns", "pick", "picks", "pulls", "exact", "id", "item", "identifier", "deleted", "invisible", "tuple"],
  bad: ["slow", "slower", "freezes", "freeze", "fails", "failed", "error", "timeout", "stuck", "hangs", "crash", "crashes", "seconds", "waits", "thrown", "wasted", "waste", "expensive", "cannot", "over"],
  ok: ["fast", "faster", "instantly", "instant", "immediately", "immediate", "quick", "quickly", "milliseconds", "done", "returns", "fixed", "directly", "crisp", "loads"],
  busy: ["busy", "working", "churns", "grinding", "load", "struggles", "burns", "consumes", "fetch", "fetches", "inspects", "hates", "work", "cycles"],
  loading: ["taps", "tap", "loading", "waits", "wait", "spinner", "freezes", "spins"],
};
const UNITS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, tenth: 10, half: 0.5, twice: 2, double: 2 };
const SCALES: Record<string, number> = { hundred: 100, hundreds: 100, thousand: 1e3, thousands: 1e3, million: 1e6, millions: 1e6, billion: 1e9, billions: 1e9 };
// the number said from word i on ("100,000", "one hundred thousand", "ninety-nine", "first"), or null
export function numberAt(words: string[], i: number): number | null {
  const w0 = String(words[i] ?? "").toLowerCase();
  const d = w0.replace(/[,$%]/g, "").match(/^\d+(\.\d+)?/);
  if (d) return parseFloat(d[0]);
  let total = 0, cur = 0, any = false;
  for (let j = i; j < words.length; j++) {
    const parts = String(words[j]).toLowerCase().replace(/[^a-z-]/g, "").split("-").filter(Boolean);
    if (!parts.length || !parts.every((p) => p in UNITS || p in SCALES)) break;
    for (const p of parts) {
      any = true;
      if (p in UNITS) cur += UNITS[p];
      else if (SCALES[p] === 100) cur = (cur || 1) * 100;
      else { total += (cur || 1) * SCALES[p]; cur = 0; }
    }
  }
  return any ? total + cur : null;
}

const matches = (word: string, cue: string) => {
  if (!word || !cue) return false;
  if (word === cue) return true;
  const [a, b] = word.length < cue.length ? [word, cue] : [cue, word];
  return a.length >= 4 && b.startsWith(a); // "orders"/"order", "postgres"/"postgresql"
};

// the words that name this object: its id, name, label, title, tabs + its type's usual names
export function nameCues(o: ShotObject): string[] {
  const own = [o.id, o.name, o.label, o.title, ...(Array.isArray(o.tabs) ? o.tabs : []), o.type === "counter" || o.type === "metric" ? o.unit : undefined]
    .filter((v): v is string => typeof v === "string")
    .flatMap((v) => v.split(/[\s_\-·/]+/))
    .map(norm)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set([...own, ...(TYPE_CUES[o.type] ?? [])])];
}

export function mentions(o: ShotObject, words: string[]): number[] {
  const cues = nameCues(o);
  return words.map(norm).flatMap((w, i) => (cues.some((c) => matches(w, c)) ? [i] : []));
}

// the word where a value is said: the number closest to it (by magnitude), else the first number
function valueWord(words: string[], value: number): number {
  let firstHit = -1, best = -1, bestD = Infinity;
  for (let i = 0; i < words.length; i++) {
    const v = numberAt(words, i);
    if (v === null || (i > 0 && numberAt(words, i - 1) !== null && !/\d/.test(words[i]))) continue; // inside "one hundred"
    if (firstHit < 0) firstHit = i;
    const dd = v > 0 && value > 0 ? Math.abs(Math.log10(v) - Math.log10(value)) : v === value ? 0 : Infinity;
    if (dd < bestD) { bestD = dd; best = i; }
  }
  return bestD <= 0.35 ? best : firstHit;
}
const first = (words: string[], pred: (w: string, i: number) => boolean) => words.findIndex((w, i) => pred(w, i));
const firstCue = (words: string[], cues: string[]) => first(words, (w) => cues.some((c) => matches(norm(w), c)));

// the word a key should land on (or -1: no cue in the sentence)
export function cueFor(k: ShotKey, o: ShotObject | undefined, words: string[]): number {
  if (!o) return -1;
  const tries: number[] = [];
  if (k.value !== undefined) tries.push(valueWord(words, k.value));
  if (k.state) tries.push(firstCue(words, ACTION_CUES[k.state] ?? []));
  if (k.scan) tries.push(firstCue(words, ACTION_CUES.scan));
  if (k.stream) tries.push(firstCue(words, ACTION_CUES.stream));
  if (k.lift !== undefined || k.focus !== undefined || k.split) tries.push(firstCue(words, ACTION_CUES.row));
  if (k.label) tries.push(firstCue(words, k.label.split(/\s+/).map(norm).filter((w) => w.length >= 4)));
  if (k.at && k.at !== "off") tries.push(first(words, (_, i) => mentions(o, words).includes(i)));
  for (const t of tries) if (t >= 0) return t;
  return -1;
}

export function anchorKeys(objects: ShotObject[], keys: ShotKey[], beatWords: (beat: number) => string[]): ShotKey[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  return keys.map((k) => {
    if (k.atWord !== undefined && k.atWord !== null) return k;
    const words = beatWords(k.beat) ?? [];
    if (!words.length) return k;
    const hit = k.at === "off" ? -1 : cueFor(k, byId.get(k.id), words);
    const isMove = k.at !== undefined && k.value === undefined && !k.state && !k.scan && !k.stream;
    const atWord = hit >= 0 ? hit : isMove ? 0 : Math.min(words.length - 1, Math.floor(words.length * 0.3));
    return { ...k, atWord };
  });
}
