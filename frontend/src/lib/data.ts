/*
 * Types shared by the dashboard + the SAMPLE data that has no committed source yet.
 *
 * Real data (episodes, uploads, topic bank, Urdu queue, diagram specs, workflow list)
 * comes from ./pipeline.ts — a build-time snapshot of the repo's state files. What stays
 * here is placeholder: channel stats/analytics (need the yt-analytics scope), run history
 * and logs (need the GitHub API at runtime), media and credential states. Every page that
 * shows it carries a "Sample data" badge (components/ui.tsx → SampleBadge).
 */

export type EpisodeStatus = "published" | "queued" | "rendering" | "unlisted" | "draft";
export type Format = "episode" | "short";

export interface Episode {
  id: string;
  code: string;
  title: string;
  titleUr?: string;
  status: EpisodeStatus;
  format: Format;
  videoId?: string;
  scheduledFor?: string; // ISO
  publishedAt?: string; // ISO
  durationSec?: number;
  words?: number;
  hue: number; // placeholder-poster hue
  stage?: string;
  progress?: number; // 0-100 for the lane's current work
  checklist?: { label: string; done: boolean }[];
  notes?: string;
  lane?: string; // workflow file that publishes it
  script?: string; // Urdu lane: episode script path inside urdu-render/
}

export interface Workflow {
  id: string;
  name: string;
  file: string;
  schedule: string;
  cron: string;
  lane: string;
}

export type RunStatus = "success" | "failed" | "in_progress" | "queued";

export interface Run {
  id: number;
  workflowId: string;
  trigger: "schedule" | "workflow_dispatch" | "push";
  status: RunStatus;
  startedAt: string;
  durationSec: number;
  actor: string;
}

/** SAMPLE run history — the real one lives in GitHub Actions. */
export const runs: Run[] = [
  { id: 842, workflowId: "urdu-publish", trigger: "schedule", status: "success", startedAt: "2026-09-28T01:02:11Z", durationSec: 1493, actor: "cron" },
  { id: 841, workflowId: "publish-shorts", trigger: "workflow_dispatch", status: "success", startedAt: "2026-09-28T01:41:36Z", durationSec: 486, actor: "muzzamilhassan" },
  { id: 840, workflowId: "set-thumbnail", trigger: "workflow_dispatch", status: "success", startedAt: "2026-09-26T09:22:04Z", durationSec: 212, actor: "muzzamilhassan" },
  { id: 839, workflowId: "publish", trigger: "schedule", status: "queued", startedAt: "2026-09-29T10:00:00Z", durationSec: 0, actor: "cron" },
  { id: 838, workflowId: "urdu-publish", trigger: "schedule", status: "success", startedAt: "2026-09-24T01:01:58Z", durationSec: 1611, actor: "cron" },
  { id: 837, workflowId: "urdu-publish", trigger: "schedule", status: "failed", startedAt: "2026-09-21T01:00:41Z", durationSec: 372, actor: "cron" },
  { id: 836, workflowId: "urdu-publish", trigger: "schedule", status: "success", startedAt: "2026-09-17T01:02:20Z", durationSec: 1544, actor: "cron" },
];

/** SAMPLE log of an Urdu-lane run. */
export const runLog: { t: string; line: string; kind: "ok" | "info" | "warn" | "err" | "dim" }[] = [
  { t: "00:00:01", line: "Triggered by schedule · 0 1 * * 1,4 (Mon/Thu 06:00 PKT)", kind: "dim" },
  { t: "00:00:03", line: "Run actions/checkout@v4 — picking next queued episode from state/urdu-queue.json", kind: "info" },
  { t: "00:00:05", line: "→ queued: UR-E01 “Salt: The Mineral That Built Empires”", kind: "ok" },
  { t: "00:00:09", line: "python3 tools/tts.py — 22 chunks, voice=ur-PK-narrator, rate=+0%", kind: "info" },
  { t: "00:11:42", line: "voiceover.wav written · 8:32 · loudness −14 LUFS", kind: "ok" },
  { t: "00:11:44", line: "node tools/fetch-clips --script script.lock.md — 9/12 queries matched", kind: "info" },
  { t: "00:14:03", line: "⚠ “salt pans aerial” → re-matched to salt-harvesting footage (dandi clip)", kind: "warn" },
  { t: "00:18:26", line: "node tools/build-episode.mjs — 1920×1080 master, sequential caption chunks ≤72 chars", kind: "info" },
  { t: "00:21:10", line: "DocShort 9:16 render — Shorts-safe layout, era chip font swapped (Nastaliq tofu fix)", kind: "ok" },
  { t: "00:23:58", line: "thumbnail factory — photo-poster v2, CC0 archive photo + flat text", kind: "ok" },
  { t: "00:24:41", line: "upload: episode public + 2 shorts public · captions en+ur", kind: "ok" },
  { t: "00:24:48", line: "state/urdu-queue.json → UR-E01 done · phone push sent (2 links)", kind: "ok" },
];

export interface Channel {
  id: string;
  name: string;
  handle: string;
  kind: string;
  status: "live" | "paused";
  token: { label: string; state: "verified" | "pending" | "missing" };
  note?: string;
  hue: number;
  stats: { subs: number; views28d: number; uploads: number };
}

export const channels: Channel[] = [
  {
    id: "sealed-histories",
    name: "The Sealed Histories",
    handle: "@TheSealedHistories",
    kind: "Urdu documentaries · brand account on the dev mail",
    status: "live",
    token: { label: "URDU OAuth token", state: "verified" },
    note: "Thumbnail upgrade held behind youtube.com/verify for advanced features.",
    hue: 14,
    stats: { subs: 1284, views28d: 94200, uploads: 4 },
  },
  {
    id: "how-dev-works",
    name: "How Dev Works",
    handle: "@HowDevWorks",
    kind: "Tech explainers · dev mail",
    status: "live",
    token: { label: "TECH OAuth token", state: "verified" },
    note: "Long videos Tue/Fri, Shorts Mon/Wed/Sat — upload counts come from the committed ledgers.",
    hue: 205,
    stats: { subs: 0, views28d: 0, uploads: 0 },
  },
];

export interface Credential {
  id: string;
  name: string;
  scope: string;
  state: "verified" | "pending" | "missing";
  hint: string;
}

export const credentials: Credential[] = [
  { id: "yt-tech", name: "YouTube Data API · TECH", scope: "upload, manage", state: "verified", hint: "Rotated 2026-09-28 · client “yt-automation”" },
  { id: "yt-urdu", name: "YouTube Data API · URDU", scope: "upload, manage", state: "verified", hint: "Minted against the Sealed Histories brand account" },
  { id: "yt-analytics", name: "YouTube Analytics scope", scope: "yt-analytics.readonly", state: "missing", hint: "Not yet in the token — analytics page runs on demo data" },
  { id: "groq", name: "Groq API key", scope: "script drafting", state: "missing", hint: "AI script drafts paused; queue advances on hand-written scripts" },
  { id: "push", name: "Phone push (publish links)", scope: "notifications", state: "verified", hint: "Fires on every successful publish step" },
];

/* ---------- analytics (SAMPLE — needs the yt-analytics scope) ---------- */

export const views28d = [
  { d: "Sep 2", views: 900 }, { d: "Sep 3", views: 1240 }, { d: "Sep 4", views: 1610 },
  { d: "Sep 5", views: 1420 }, { d: "Sep 6", views: 1180 }, { d: "Sep 7", views: 1390 },
  { d: "Sep 8", views: 1520 }, { d: "Sep 9", views: 1840 }, { d: "Sep 10", views: 2210 },
  { d: "Sep 11", views: 2980 }, { d: "Sep 12", views: 3140 }, { d: "Sep 13", views: 2680 },
  { d: "Sep 14", views: 2410 }, { d: "Sep 15", views: 2890 }, { d: "Sep 16", views: 3320 },
  { d: "Sep 17", views: 4480 }, { d: "Sep 18", views: 3910 }, { d: "Sep 19", views: 3460 },
  { d: "Sep 20", views: 3120 }, { d: "Sep 21", views: 2870 }, { d: "Sep 22", views: 3350 },
  { d: "Sep 23", views: 3720 }, { d: "Sep 24", views: 5240 }, { d: "Sep 25", views: 4810 },
  { d: "Sep 26", views: 4380 }, { d: "Sep 27", views: 5920 }, { d: "Sep 28", views: 9840 },
  { d: "Sep 29", views: 7630 },
];

export const retention = [
  { t: "0%", pct: 100 }, { t: "10%", pct: 87 }, { t: "20%", pct: 79 }, { t: "30%", pct: 74 },
  { t: "40%", pct: 69 }, { t: "50%", pct: 66 }, { t: "60%", pct: 61 }, { t: "70%", pct: 58 },
  { t: "80%", pct: 55 }, { t: "90%", pct: 52 }, { t: "100%", pct: 49 },
];

export const topContent = [
  { title: "Salt: The Mineral That Built Empires", kind: "Episode", views: 41200, ctr: 8.4, ret: 61 },
  { title: "Why Wars Were Fought Over Salt", kind: "Short", views: 23800, ctr: 6.1, ret: 78 },
  { title: "The Salt Road That Fed Empires", kind: "Short", views: 17200, ctr: 5.8, ret: 74 },
  { title: "Tea — demo cut v4 (unlisted)", kind: "Episode", views: 6400, ctr: 4.9, ret: 57 },
];

export const geoSplit = [
  { country: "Pakistan", pct: 58 },
  { country: "India", pct: 21 },
  { country: "United States", pct: 8 },
  { country: "Saudi Arabia", pct: 5 },
  { country: "UAE", pct: 3 },
  { country: "Other", pct: 5 },
];

export const formatSplit = [
  { name: "Shorts", value: 61 },
  { name: "Episodes", value: 39 },
];

export interface ActivityItem {
  id: string;
  kind: "publish" | "render" | "cron" | "thumb" | "warn" | "auth";
  text: string;
  meta?: string;
  at: string; // ISO
}

/** SAMPLE activity (the Overview ticker uses the real upload ledgers instead). */
export const activity: ActivityItem[] = [
  { id: "a1", kind: "publish", text: "Published UR-E01 “Salt” + 2 Shorts", meta: "public · captions en/ur", at: "2026-09-28T06:30:00+05:00" },
  { id: "a2", kind: "render", text: "DocShort 9:16 rendered", meta: "Shorts-safe layout", at: "2026-09-28T06:21:10+05:00" },
  { id: "a3", kind: "cron", text: "Cron fired · urdu-publish #842", meta: "Mon/Thu 06:00 PKT", at: "2026-09-28T06:02:11+05:00" },
  { id: "a4", kind: "auth", text: "TECH token rotated and verified", meta: "upload smoke PASS", at: "2026-09-28T03:12:00+05:00" },
  { id: "a5", kind: "warn", text: "Groq key still missing", meta: "AI script drafts paused", at: "2026-09-27T21:00:00+05:00" },
  { id: "a6", kind: "thumb", text: "Thumbnail re-generated (photo-poster)", meta: "both public videos", at: "2026-09-26T09:25:40+05:00" },
];

/** SAMPLE channel KPIs — no committed source until the yt-analytics scope lands. */
export const kpis = {
  subs: { value: 1284, delta: +38, label: "Subscribers" },
  views: { value: 94200, delta: +112, label: "Views · 28d" },
  watchHours: { value: 6100, delta: +64, label: "Watch hours · 28d" },
  ctr: { value: 7.8, delta: +1.9, label: "Avg. thumbnail CTR", suffix: "%" },
};
