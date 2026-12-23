// Fix an uploaded video's title / description first line / tags via the YouTube API.
// Runs on GitHub via the "Update video details" workflow. Env:
//   YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET / TECH_YT_REFRESH_TOKEN (repo secrets)
//   INPUT_VIDEO_ID (required), INPUT_TITLE, INPUT_FIRST_LINE, INPUT_TAGS (comma-separated),
//   INPUT_DRY_RUN ("true" = print before/after, change nothing)
// Blank inputs leave that field as it is. Only the snippet is sent, so privacy and the
// scheduled publish time (status part) are never touched. A changed video's entry in
// state/published.json gets the new title/tags too.
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const PUBLISHED_FILE = 'state/published.json';
const TAGS_MAX_CHARS = 500; // YouTube's limit for all tags together

export function parseTags(raw) {
  const seen = new Set();
  return String(raw || '').split(',').map((t) => t.trim()).filter((t) => {
    const k = t.toLowerCase();
    if (!t || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// YouTube counts a tag with a space as if it were quoted (+2), plus a separator per tag.
export function tagsLength(tags) {
  return tags.reduce((n, t) => n + t.length + (t.includes(' ') ? 2 : 0), 0) + Math.max(tags.length - 1, 0);
}

// Returns the snippet to send: the current one with only the given fields changed.
export function applyEdits(snippet, { title, firstLine, tags }) {
  const next = { ...snippet };
  if (title) {
    if (title.length > 100) throw new Error('title is ' + title.length + ' chars (max 100)');
    if (/[<>]/.test(title)) throw new Error('title may not contain < or >');
    next.title = title;
  }
  if (firstLine) {
    if (firstLine.includes('\n')) throw new Error('first line must be one line');
    const desc = snippet.description || '';
    const nl = desc.indexOf('\n');
    next.description = nl === -1 ? firstLine : firstLine + desc.slice(nl);
  }
  if (tags && tags.length) {
    const len = tagsLength(tags);
    if (len > TAGS_MAX_CHARS) throw new Error('tags total ' + len + ' chars (max ' + TAGS_MAX_CHARS + ')');
    next.tags = tags;
  }
  return next;
}

function show(label, s) {
  console.log('--- ' + label);
  console.log('title: ' + s.title);
  console.log('description line 1: ' + String(s.description || '').split('\n')[0]);
  console.log('tags: ' + JSON.stringify(s.tags || []));
}

async function main() {
  const videoId = (process.env.INPUT_VIDEO_ID || '').trim();
  const edits = {
    title: (process.env.INPUT_TITLE || '').trim(),
    firstLine: (process.env.INPUT_FIRST_LINE || '').trim(),
    tags: parseTags(process.env.INPUT_TAGS),
  };
  const dryRun = (process.env.INPUT_DRY_RUN || '').trim() === 'true';
  if (!videoId) throw new Error('need INPUT_VIDEO_ID');
  if (!edits.title && !edits.firstLine && !edits.tags.length) throw new Error('nothing to change: give a title, first_line or tags');

  const { google } = await import('googleapis');
  const oauth = new google.auth.OAuth2((process.env.YOUTUBE_CLIENT_ID || '').trim(), (process.env.YOUTUBE_CLIENT_SECRET || '').trim());
  oauth.setCredentials({ refresh_token: (process.env.TECH_YT_REFRESH_TOKEN || '').trim() });
  const youtube = google.youtube({ version: 'v3', auth: oauth });

  const res = await youtube.videos.list({ part: ['snippet'], id: [videoId] });
  const item = res.data.items?.[0];
  if (!item) throw new Error('video ' + videoId + ' not found on this channel');
  const before = item.snippet;
  const after = applyEdits(before, edits);
  show('before', before);
  show('after', after);
  if (dryRun) { console.log('DRY RUN: nothing changed'); return; }

  // send only fields videos.update accepts; categoryId and title are required
  const snippet = { title: after.title, description: after.description, tags: after.tags, categoryId: after.categoryId };
  if (after.defaultLanguage) snippet.defaultLanguage = after.defaultLanguage;
  if (after.defaultAudioLanguage) snippet.defaultAudioLanguage = after.defaultAudioLanguage;
  await youtube.videos.update({ part: ['snippet'], requestBody: { id: videoId, snippet } });
  console.log('OK: updated https://youtube.com/watch?v=' + videoId);

  if (fs.existsSync(PUBLISHED_FILE)) {
    const published = JSON.parse(fs.readFileSync(PUBLISHED_FILE, 'utf8'));
    const entry = (published.uploads || []).find((u) => u.videoId === videoId);
    if (entry) {
      if (edits.title) entry.title = after.title;
      if (edits.tags.length) entry.tags = after.tags.slice(0, 10);
      if (edits.firstLine) entry.searchPhrase = edits.firstLine.split(' — ')[0];
      entry.detailsUpdatedAt = new Date().toISOString();
      fs.writeFileSync(PUBLISHED_FILE, JSON.stringify(published, null, 2));
      console.log('ledger: updated ' + PUBLISHED_FILE + ' entry');
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => { console.error('FAIL: ' + String(e?.message || e).slice(0, 300)); process.exit(1); });
}
