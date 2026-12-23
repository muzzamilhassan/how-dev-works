/*
 * Real pipeline state, frozen at build time by scripts/snapshot.mjs from the files the
 * GitHub Actions lanes commit: state/published.json, state/shorts-published.json,
 * state/tech-topic-bank.json, state/urdu-queue.json (+ the episode scripts),
 * tech-render/specs/index.json and .github/workflows. No tokens, no runtime fetches —
 * redeploy to refresh. Anything without a committed source stays in ./data.ts as sample.
 */
import raw from "../generated/pipeline.json";
import type { ActivityItem, Episode, Workflow } from "./data";
import { nextUrduRun } from "./utils";

interface Upload {
  title: string;
  topic: string | null;
  videoId: string | null;
  date: string | null;
  publishAt?: string | null;
}

export interface BankIdea {
  id: string;
  title: string;
  score: number | null;
  source: string | null;
  addedAt: string | null;
  curated: boolean;
  wave: boolean;
  expires: string | null;
  gate: "pass" | "fail" | "curated" | "unknown";
  reasons: string[];
}

interface UrduScript {
  script: string;
  slug: string;
  status: "done" | "queued" | "unqueued";
  missing?: boolean;
  title?: string;
  titleUr?: string | null;
  headline?: string | null;
  words?: number;
  phrases?: number;
  estSec?: number;
  shorts?: string[];
}

export interface DiagramSpec {
  file: string;
  topic: string;
  status: string;
  longform: boolean;
  note: string | null;
}

interface RawWorkflow {
  id: string;
  file: string;
  name: string;
  crons: string[];
  dispatch: boolean;
}

export interface PipelineSnapshot {
  generatedAt: string;
  longUploads: Upload[] | null;
  shorts: Upload[] | null;
  bank: { updated: string | null; counts: Record<string, number>; open: BankIdea[] } | null;
  urdu: { episodes: UrduScript[] } | null;
  diagram: { updated: string | null; specs: DiagramSpec[] } | null;
  workflows: RawWorkflow[] | null;
}

export const snapshot = raw as unknown as PipelineSnapshot;
export const snapshotAt = snapshot.generatedAt;

const hueOf = (s: string) => {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
};
const pad = (n: number) => String(n).padStart(2, "0");
// ledger dates are YYYY-MM-DD (UTC run date); publishAt is a full ISO timestamp
const iso = (d: string | null | undefined) => (d ? (d.length === 10 ? `${d}T00:00:00Z` : d) : undefined);

/* ---------- Urdu lane (The Sealed Histories) ---------- */

function buildUrdu(now: Date): Episode[] {
  const list = snapshot.urdu?.episodes ?? [];
  let slot = now;
  let n = 0;
  return list.map((s) => {
    const code = `UR-E${pad(++n)}`;
    const base = {
      id: `ur-${s.slug}`,
      code,
      title: s.title ?? s.slug,
      titleUr: s.titleUr ?? undefined,
      format: "episode" as const,
      durationSec: s.estSec,
      words: s.words,
      hue: hueOf(s.slug),
      lane: "urdu-publish.yml",
      script: s.script,
    };
    if (s.missing)
      return { ...base, status: "draft" as const, notes: `${s.script} is listed in state/urdu-queue.json but the script file is missing.` };
    const shorts = s.shorts?.length ? ` Promo shorts: ${s.shorts.length}.` : "";
    if (s.status === "done")
      return {
        ...base,
        status: "published" as const,
        notes: `Marked done in state/urdu-queue.json (published by the lane; the upload date is not in the ledger).${shorts}`,
      };
    if (s.status === "queued") {
      // the cron takes one queued script per run, in queue order → project the slots
      slot = nextUrduRun(slot);
      return {
        ...base,
        status: "queued" as const,
        scheduledFor: slot.toISOString(),
        notes: `Air date projected from queue position (Mon/Thu 06:00 PKT cron). ${s.phrases} phrases, ~${s.words} words.${shorts}`,
      };
    }
    return { ...base, status: "draft" as const, notes: `Script exists (${s.script}) but is not in state/urdu-queue.json yet.` };
  });
}

/* ---------- Tech lane (How Dev Works) ---------- */

function buildTech(now: Date): Episode[] {
  const longs = (snapshot.longUploads ?? []).map((u, i): Episode => {
    const at = iso(u.publishAt) ?? iso(u.date);
    const scheduled = Boolean(at && new Date(at).getTime() > now.getTime());
    return {
      id: `long-${u.videoId ?? i}`,
      code: `HDW-L${pad(i + 1)}`,
      title: u.title,
      status: scheduled ? "queued" : "published",
      format: "episode",
      videoId: u.videoId ?? undefined,
      publishedAt: scheduled ? undefined : at,
      scheduledFor: scheduled ? at : undefined,
      hue: hueOf(u.title),
      lane: "publish.yml",
      notes: u.topic && u.topic !== u.title ? `Bank topic: ${u.topic}` : undefined,
    };
  });
  const shorts = (snapshot.shorts ?? []).map((u, i): Episode => ({
    id: `short-${u.videoId ?? i}`,
    code: `HDW-S${pad(i + 1)}`,
    title: u.title,
    status: "published",
    format: "short",
    videoId: u.videoId ?? undefined,
    publishedAt: iso(u.date),
    hue: hueOf(u.title),
    lane: "publish-shorts.yml",
  }));
  const t = (e: Episode) => new Date(e.scheduledFor ?? e.publishedAt ?? 0).getTime();
  return [...longs, ...shorts].sort((a, b) => t(b) - t(a));
}

const NOW = new Date();
export const urduEpisodes: Episode[] = buildUrdu(NOW);
export const techUploads: Episode[] = buildTech(NOW);

export const topicBank = snapshot.bank;
export const diagramSpecs = snapshot.diagram;

/* ---------- derived views ---------- */

/** Most recent real uploads from both tech ledgers + the Urdu queue's done markers. */
export const recentActivity: ActivityItem[] = techUploads
  .filter((e) => e.publishedAt || e.scheduledFor)
  .slice(0, 6)
  .map((e) => ({
    id: e.id,
    kind: "publish" as const,
    text: `${e.status === "queued" ? "Scheduled" : "Published"} ${e.format === "short" ? "Short" : "video"} “${e.title}”`,
    meta: e.status === "queued" ? "How Dev Works · scheduled on YouTube" : `How Dev Works · ${e.lane}`,
    at: (e.scheduledFor ?? e.publishedAt)!,
  }));

/** Tech-lane uploads per weekday (UTC) from the two ledgers. */
export const uploadsByWeekday = (() => {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const c = new Array(7).fill(0);
  for (const e of techUploads) {
    const at = e.publishedAt ?? e.scheduledFor;
    if (!at) continue;
    c[(new Date(at).getUTCDay() + 6) % 7]++;
  }
  return days.map((day, i) => ({ day, uploads: c[i] }));
})();

const HUMAN_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "M H * * d,d" → "Mon/Thu · 01:00 UTC"; anything fancier is shown raw. */
function humanCron(c: string): string {
  const m = /^(\d+) (\d+) \* \* ([\d,*]+)$/.exec(c.trim());
  if (!m) return c;
  const time = `${pad(+m[2])}:${pad(+m[1])} UTC`;
  if (m[3] === "*") return `Daily · ${time}`;
  return `${m[3].split(",").map((d) => HUMAN_DAYS[+d % 7]).join("/")} · ${time}`;
}

const LANE_OF: Record<string, string> = {
  "urdu-publish": "The Sealed Histories",
  tests: "Repo",
};

/** The repo's real GitHub Actions workflows (names + crons). Null when not in the build. */
export const realWorkflows: Workflow[] | null = snapshot.workflows
  ? snapshot.workflows.map((w) => ({
      id: w.id,
      name: w.name,
      file: w.file,
      schedule: w.crons.length ? w.crons.map(humanCron).join(" + ") : w.dispatch ? "On demand" : "On push",
      cron: w.crons.length ? w.crons.join(" · ") : w.dispatch ? "workflow_dispatch" : "push / pull_request",
      lane: LANE_OF[w.id] ?? "How Dev Works",
    }))
  : null;

export const laneCounts = {
  urduDone: urduEpisodes.filter((e) => e.status === "published").length,
  urduQueued: urduEpisodes.filter((e) => e.status === "queued").length,
  techLong: snapshot.longUploads?.length ?? 0,
  techShorts: snapshot.shorts?.length ?? 0,
};
