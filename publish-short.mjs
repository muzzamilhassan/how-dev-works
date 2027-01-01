// How Dev Works — SHORTS lane (runs entirely in this repo; quarry-render is untouched).
// The render engine already ships a short script mode: dispatching tech-video.yml with
// minutes=1 makes it write a 60-100s punchy script (6-7 scenes, 30fps). This lane:
//   dispatch (minutes=1) -> wait -> download -> ffmpeg vertical repack (1080x1920,
//   brand overlay) -> upload PUBLIC immediately -> ledger state/shorts-published.json.
// Idempotent by artifact id, same discipline as the long lane.
//   node publish-short.mjs                -> auto-pick topic (promo for latest long video)
//   node publish-short.mjs --topic "..."  -> named short
//   node publish-short.mjs --test         -> full chain incl. vertical repack, NO upload
//
// SHORT_SOURCE=diagram (env; the workflow's `source` input / repo variable SHORT_SOURCE) swaps
// the render: no quarry dispatch, no letterbox — a NATIVE 1080x1920 Short is cut in-repo from
// the most recent diagram long upload that has no Short yet (tech-render/make-short.mjs: the
// episode's most visual chapter, its own narration/music, DiagramShort composition). Upload,
// ledger and alerts are the same code paths. Unset / "quarry" = the flow above, unchanged.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { google } from 'googleapis';
import { research } from './tools/yt-research.mjs';
import { pickShortTopic } from './tools/bank-rules.mjs';
import { pickDiagramSource } from './tech-render/short-slice.mjs';
import { setShortThumbnail } from './tools/short-thumbnail.mjs';
import { pickConceptIdea, conceptDescription, relatedLongVideo } from './tech-render/write-short.mjs';

const RENDER_REPO = 'muzzamilhassan/quarry-render';
const RENDER_WORKFLOW = 'tech-video.yml';           // same workflow — minutes=1 switches it to short scripts
const ARTIFACT_NAME = 'tech-video';
const BANK_FILE = 'state/tech-topic-bank.json';
const SHORTS_FILE = 'state/shorts-published.json';
const PUBLISHED_FILE = 'state/published.json';
const MIN_DUR = 20, MAX_DUR = 180;                  // Shorts window (YouTube allows <=180s)
const BRAND_BG = '0x0D1117', BRAND_CYAN = '0x22D3EE';

function log(m) { console.log('[short] ' + m); }
function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = process.argv[i + 1];
  return (v === undefined || v.startsWith('--')) ? true : v;
}
function sh(cmd, args) { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return { status: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() }; }
function gh(args) { const r = sh('gh', args); if (r.status !== 0) throw new Error('gh ' + args.join(' ') + ' failed: ' + r.stderr.slice(0, 200)); return r.stdout; }
function ghJson(args) { try { return JSON.parse(gh(args)); } catch { return null; } }
function loadJson(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
function saveJson(f, d) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 2)); }

function dispatchShort(topic) {
  // fallback=false: shorts rely on the engine's short-script AI prompt (the long
  // curated fallback would render long-form; the duration guard below rejects that).
  gh(['workflow', 'run', RENDER_WORKFLOW, '-R', RENDER_REPO,
    '-f', 'topic=' + topic, '-f', 'minutes=1', '-f', 'fallback=false', '-f', 'voice=']);
  log('Short render dispatched: "' + topic + '" (minutes=1 script mode)');
}

function findRun(afterMs) {
  const runs = ghJson(['run', 'list', '-R', RENDER_REPO, '-w', RENDER_WORKFLOW, '--status', 'success', '--limit', '5', '--json', 'databaseId,createdAt']) || [];
  for (const r of runs) if (new Date(r.createdAt).getTime() >= afterMs) return r;
  return null;
}
function artifactFor(runId) {
  const j = ghJson(['api', 'repos/' + RENDER_REPO + '/actions/runs/' + runId + '/artifacts', '--jq', '.artifacts']) || [];
  return j.find(a => a.name === ARTIFACT_NAME) || null;
}
function waitForRender(startedMs, minutes) {
  const deadline = Date.now() + minutes * 60 * 1000;
  while (Date.now() < deadline) {
    const run = findRun(startedMs);
    if (run) {
      const art = artifactFor(run.databaseId);
      if (art) return { run, art };
      log('Run ' + run.databaseId + ' succeeded, artifact not ready yet...');
    }
    process.stdout.write('[short] waiting for render (' + Math.round((deadline - Date.now()) / 60000) + ' min left)\r');
    spawnSync('sleep', ['60']);
  }
  throw new Error('render did not finish in time');
}
function downloadArtifact(runId) {
  const inbox = 'inbox/short-' + runId;
  fs.rmSync(inbox, { recursive: true, force: true });
  fs.mkdirSync(inbox, { recursive: true });
  gh(['run', 'download', String(runId), '-R', RENDER_REPO, '-n', ARTIFACT_NAME, '-D', inbox]);
  const mp4 = fs.readdirSync(inbox).find(f => f.endsWith('.mp4'));
  if (!mp4) throw new Error('no mp4 in artifact');
  return path.join(inbox, mp4);
}
function durationSec(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const d = parseFloat((r.stdout || '').trim());
  return isFinite(d) ? Math.round(d) : 0;
}

// Landscape 1920x1080 -> vertical 1080x1920: explainer strip centered on the brand
// background, logo + channel name up top, handle at the bottom. cardPng (a generated
// 1080x1920 title card) is overlaid on the FIRST ~0.8s: YouTube Shorts can't take
// custom thumbnail uploads, so the branded card becomes the video's first frame —
// that's what the auto-thumbnail and the in-app frame picker land on.
function makeVertical(inFile, outFile, cardPng) {
  const wm = path.join('branding', 'watermark-150.png');
  const font = path.join(process.env.HOME || '/root', '.fonts', 'ArchivoBlack-Regular.ttf'); // installed by the workflow
  const filter = [
    // pad (finite) instead of a color source: an infinite `color=` input hangs the
    // encode on runner ffmpeg 6.x — output would never reach end-of-input
    '[0:v]scale=1080:-2,setsar=1,pad=1080:1920:0:656:0x0D1117[base]',
    '[1:v]scale=110:110[wm]',
    '[base][wm]overlay=(W-w)/2:110[v1]',
    `[v1]drawtext=fontfile=${font}:text='HOW DEV WORKS':fontcolor=${BRAND_CYAN}:fontsize=46:x=(w-text_w)/2:y=250[v2]`,
    `[v2]drawtext=fontfile=${font}:text='@HowDevWorks':fontcolor=0x8B949E:fontsize=32:x=(w-text_w)/2:y=1810[v3]`,
    '[2:v]scale=1080:1920[card]',
    "[v3][card]overlay=0:0:enable='lte(t,0.8)'"
  ].join(';');
  const r = spawnSync('ffmpeg', ['-y', '-i', inFile, '-i', wm, '-i', cardPng,
    '-filter_complex', filter,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '160k', outFile],
    { encoding: 'utf8', timeout: 8 * 60 * 1000, killSignal: 'SIGKILL' });
  if (r.error || r.status !== 0) throw new Error('ffmpeg vertical repack failed: ' + String(r.error || r.stderr || '').slice(-300));
}

// topic pick rules live in tools/bank-rules.mjs (pure, tested)
const pickTopic = pickShortTopic;

const BUSINESS_LINE = '📧 Business: muzzamilhassandev@gmail.com\n';
function buildDescription(topic, phrase) {
  return (phrase || topic) + ' — the whole idea in under two minutes. No hype, no fluff: just the machine, opened up.\n\n'
    + 'New deep-dive every week, shorts in between. Subscribe and finally see the whole machine.\n\n'
    + '#shorts #programming #softwareengineering #explained\n'
    + BUSINESS_LINE;
}

async function uploadYouTube(videoFile, topic, meta) {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || '').trim();
  const refresh = (process.env.TECH_YT_REFRESH_TOKEN || '').trim();
  if (!clientId || !clientSecret || !refresh) throw new Error('missing YouTube secrets');
  const oauth = new google.auth.OAuth2(clientId, clientSecret);
  oauth.setCredentials({ refresh_token: refresh });
  const youtube = google.youtube({ version: 'v3', auth: oauth });
  const title = (meta?.title || topic).slice(0, 100);
  const tags = (meta?.tags?.length ? meta.tags : ['shorts', 'programming', 'software engineering', 'explained', 'how it works']).slice(0, 15);
  const res = await youtube.videos.insert({
    part: ['snippet', 'status'],
    requestBody: {
      snippet: {
        title,
        description: meta?.description || buildDescription(topic, meta?.searchPhrase),
        tags,
        categoryId: '27'
      },
      // a review window: private first, YouTube publishes it by itself SHORT_REVIEW_HOURS later (default 3) —
      // time to catch an odd pronunciation or a weak cover. SHORT_REVIEW_HOURS=0 goes public at once.
      status: reviewHours() > 0
        ? { privacyStatus: 'private', publishAt: new Date(Date.now() + reviewHours() * 3600e3).toISOString(), selfDeclaredMadeForKids: false }
        : { privacyStatus: 'public', selfDeclaredMadeForKids: false }
    },
    media: { body: fs.createReadStream(videoFile) }
  });
  return { videoId: res.data.id, title, youtube };
}

const reviewHours = () => { const h = Number(process.env.SHORT_REVIEW_HOURS ?? 3); return Number.isFinite(h) && h >= 0 ? h : 3; };

async function notify(title, body) {
  const t = (process.env.NTFY_TOPIC || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!t) return;
  try {
    await fetch('https://ntfy.sh/' + t, {
      method: 'POST', headers: { 'Title': title, 'Tags': 'clapper' }, body,
      signal: AbortSignal.timeout(5000),
    });
  } catch { /* best-effort */ }
}

// ---------- SHORT_SOURCE=diagram: native vertical Short from a diagram episode
const DIAGRAM_DIR = 'tech-render';
function norm(t) { return String(t || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

async function mainDiagram(isTest, topicArg) {
  const shorts = loadJson(SHORTS_FILE, { uploads: [] });
  const publishedIds = shorts.uploads.map(u => String(u.artifactId));
  const longUploads = loadJson(PUBLISHED_FILE, { uploads: [] }).uploads;
  // explicit topic: that diagram upload (even if it already has a Short); else the newest without one
  const src = topicArg
    ? longUploads.filter(u => u.style === 'diagram' && u.spec && [u.topic, u.title].some(x => norm(x) === norm(topicArg)))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null
    : pickDiagramSource(longUploads, shorts.uploads);
  if (!src) {
    log('GAP: ' + (topicArg ? 'no diagram upload titled "' + topicArg + '"' : 'every diagram long upload already has its Short') + '.');
    notify('How Dev Works - GAP', 'Shorts run (diagram source) skipped: nothing new to cut a short from.');
    return;
  }
  const specPath = path.join(DIAGRAM_DIR, src.spec);
  if (!fs.existsSync(specPath)) throw new Error('diagram spec missing: ' + specPath);
  const spec = loadJson(specPath, null);
  if (!spec?.id) throw new Error('unreadable diagram spec: ' + specPath);
  const artifactId = 'diagram:' + spec.id;
  if (publishedIds.includes(artifactId) && !topicArg) { log('Short for ' + spec.id + ' already published — done.'); return; }
  const topic = src.topic || src.title || spec.title;
  log('Diagram source: "' + topic + '" (' + src.spec + ', long ' + (src.videoId || '?') + ')');

  // make-short: TTS + master via make.mjs --audio-only (no cache on a fresh runner), slice,
  // DiagramShort render, mux → tech-render/out/<id>-short.mp4 + <id>-short.json
  const r = spawnSync('node', ['make-short.mjs', src.spec, '--render'], {
    cwd: DIAGRAM_DIR, stdio: 'inherit', timeout: 60 * 60 * 1000, killSignal: 'SIGKILL',
    env: { ...process.env, CONCURRENCY: process.env.CONCURRENCY || '3' },
  });
  if (r.error || r.status !== 0) throw new Error('make-short failed (exit ' + r.status + ')' + (r.error ? ': ' + r.error.message : ''));
  const info = loadJson(path.join(DIAGRAM_DIR, 'out', spec.id + '-short.json'), null);
  const videoFile = info?.file ? path.join(DIAGRAM_DIR, info.file) : null;
  if (!videoFile || !fs.existsSync(videoFile)) throw new Error('make-short produced no video');
  const dur = durationSec(videoFile);
  log('Short ready: ' + dur + 's, ' + Math.round(fs.statSync(videoFile).size / 1048576) + ' MB · chapter "' + info.chapter?.label + '" · ' + (info.lufs ?? '?') + ' LUFS');
  if (dur < MIN_DUR || dur > MAX_DUR) {
    log('GAP: short is ' + dur + 's (window ' + MIN_DUR + '-' + MAX_DUR + 's). NOT publishing.');
    notify('How Dev Works - GAP', 'Diagram short "' + topic + '" came out ' + dur + 's — outside Shorts window, not published.');
    return;
  }
  if (isTest) { log('TEST mode — diagram short rendered + guarded, upload skipped (' + videoFile + ').'); return; }

  let meta = null;
  try {
    meta = await research(topic);
    log('research: phrase="' + meta.searchPhrase + '" · ' + meta.tags.length + ' tags');
  } catch (e) {
    log('WARN research failed (using topic as-is): ' + String(e.message || e).slice(0, 100));
  }
  // the Short's own title names its chapter (the long video already has the topic's title)
  const { videoId, title: usedTitle, youtube } = await uploadYouTube(videoFile, topic, { ...(meta || {}), title: info.title || topic, tags: meta?.tags });
  log((reviewHours() > 0 ? 'SHORT UPLOADED (private, public in ' + reviewHours() + ' h): ' : 'SHORT LIVE: ') + 'https://youtube.com/shorts/' + videoId);
  // custom thumbnail = the cover card (best effort: waits for processing, never throws)
  const thumbRes = await setShortThumbnail(youtube, videoId, info.thumb ? path.join(DIAGRAM_DIR, info.thumb) : null, { log });

  shorts.uploads.push({
    date: new Date().toISOString().slice(0, 10),
    title: usedTitle, topic, videoId, searchPhrase: meta?.searchPhrase || '',
    artifactId, source: 'diagram', spec: src.spec, longVideoId: src.videoId || '',
    chapter: info.chapter?.label || '', durationS: dur, thumbnail: thumbRes.ok ? 'cover' : 'first-frame',
  });
  saveJson(SHORTS_FILE, shorts);
  notify(reviewHours() > 0 ? 'How Dev Works - SHORT uploaded (public in ' + reviewHours() + ' h, review now)' : 'How Dev Works - SHORT live', topic + ' (' + (info.chapter?.label || 'diagram') + ')\nhttps://youtube.com/shorts/' + videoId);
}

// ---------- SHORT_SOURCE=concept: a standalone concept Short (tech-render/shorts/, ConceptShort)
// The first status:"new" idea in shorts/ideas.json (or the idea/topic named by --topic): its
// ready-made "spec", else write-short.mjs writes one (LLM + check-short repair loop). Then
// make.mjs renders it (TTS, music bed, -14 LUFS), the cover frame becomes the thumbnail.
const IDEAS_FILE = path.join(DIAGRAM_DIR, 'shorts', 'ideas.json');

async function mainConcept(isTest, topicArg) {
  const shorts = loadJson(SHORTS_FILE, { uploads: [] });
  // one Short a day: keep the idea list stocked (refill-short-ideas adds 20 when fewer than 10 are left)
  if (!isTest) {
    const rf = spawnSync('node', ['refill-short-ideas.mjs', '--min', '10', '--count', '20'], { cwd: DIAGRAM_DIR, encoding: 'utf8', timeout: 5 * 60 * 1000, env: process.env });
    const m = /REFILL \+(\d+)/.exec(rf.stdout || '');
    log(m ? (Number(m[1]) ? 'ideas refilled: +' + m[1] : 'ideas stocked') : 'WARN idea refill failed (continuing): ' + String(rf.stderr || rf.stdout || '').slice(-160));
  }
  const ideasDoc = loadJson(IDEAS_FILE, { ideas: [] });
  const idea = pickConceptIdea(ideasDoc.ideas, shorts.uploads, topicArg);
  if (!idea) {
    log('GAP: no new concept ideas left in ' + IDEAS_FILE + '.');
    notify('How Dev Works - GAP', 'Shorts run (concept) skipped: shorts/ideas.json has no new ideas.');
    return;
  }
  log((idea.kind === 'compare' ? 'Comparison' : 'Concept') + ': "' + idea.topic + '" [' + idea.id + ']');
  // SHORT_STYLE=flow: the flow writer makes a vertical flow Short (a ready-made classic spec is skipped)
  const flow = (process.env.SHORT_STYLE || '').trim().toLowerCase() === 'flow';
  let specRel = idea.spec && fs.existsSync(path.join(DIAGRAM_DIR, idea.spec)) ? idea.spec : null;
  if (specRel && flow && loadJson(path.join(DIAGRAM_DIR, specRel), {}).kind !== 'flow-short') specRel = null;
  if (!specRel) {
    const wargs = flow
      ? ['write-flow.mjs', '--short', '--topic', idea.topic, ...(idea.kind === 'compare' ? ['--compare'] : [])]
      : ['write-short.mjs', '--topic', idea.topic, '--kind', idea.kind === 'compare' ? 'compare' : 'concept'];
    log('writing with ' + wargs[0] + (flow ? ' (flow Short)' : ''));
    const w = spawnSync('node', wargs, {
      cwd: DIAGRAM_DIR, encoding: 'utf8', timeout: 20 * 60 * 1000, killSignal: 'SIGKILL', env: process.env,
    });
    process.stdout.write(w.stdout || '');
    process.stderr.write(w.stderr || '');
    const m = /WROTE (\S+)/.exec(w.stdout || '');
    if (w.status !== 0 || !m) throw new Error(wargs[0] + ' failed (exit ' + w.status + ')');
    specRel = m[1];
  }
  const spec = loadJson(path.join(DIAGRAM_DIR, specRel), null);
  if (!spec?.id) throw new Error('unreadable concept spec: ' + specRel);
  const r = spawnSync('node', ['make.mjs', specRel, '--render'], {
    cwd: DIAGRAM_DIR, stdio: 'inherit', timeout: 45 * 60 * 1000, killSignal: 'SIGKILL',
    env: { ...process.env, CONCURRENCY: process.env.CONCURRENCY || '3' },
  });
  if (r.error || r.status !== 0) throw new Error('make.mjs failed (exit ' + r.status + ')' + (r.error ? ': ' + r.error.message : ''));
  const videoFile = path.join(DIAGRAM_DIR, 'out', spec.id + '-short.mp4');
  fs.copyFileSync(path.join(DIAGRAM_DIR, 'out', spec.id + '.mp4'), videoFile);
  const dur = durationSec(videoFile);
  log('Short ready: ' + dur + 's, ' + Math.round(fs.statSync(videoFile).size / 1048576) + ' MB');
  if (dur < MIN_DUR || dur > MAX_DUR) {
    log('GAP: short is ' + dur + 's (window ' + MIN_DUR + '-' + MAX_DUR + 's). NOT publishing.');
    notify('How Dev Works - GAP', 'Concept short "' + idea.topic + '" came out ' + dur + 's — outside Shorts window, not published.');
    return;
  }
  // cover = frame 0 of the same render (props.json is make.mjs's output for this spec); a flow Short
  // opens on an empty stage, so its cover is the busiest moment (the thumbnail planner's frame)
  const thumbRel = 'out/' + spec.id + '-short-thumb.jpg';
  const comp = spec.kind === 'flow-short' ? 'FlowShort' : spec.kind === 'compare-short' ? 'ComparisonShort' : 'ConceptShort';
  let coverFrame = 0;
  if (spec.kind === 'flow-short') {
    try {
      const props = loadJson(path.join(DIAGRAM_DIR, 'props.json'), null);
      const { flowThumbPlan } = await import('./tools/episode-thumbnail.mjs');
      coverFrame = props ? flowThumbPlan(props.spec, props).frame : 0;
    } catch (e) { log('WARN cover frame: ' + String(e.message || e).slice(0, 100)); }
  }
  const t = spawnSync('npx', ['remotion', 'still', 'remotion/index.ts', comp, thumbRel, '--props=props.json',
    '--frame=' + coverFrame, '--image-format=jpeg', '--jpeg-quality=90', '--timeout=120000'],
    { cwd: DIAGRAM_DIR, stdio: 'inherit', shell: process.platform === 'win32', timeout: 5 * 60 * 1000 });
  const thumb = t.status === 0 ? path.join(DIAGRAM_DIR, thumbRel) : null;
  log(thumb ? 'cover ' + thumbRel : '(cover still failed — the Short still opens on its cover frame)');
  if (isTest) { log('TEST mode — concept short rendered + guarded, upload skipped (' + videoFile + ').'); return; }

  let meta = null;
  try {
    meta = await research(idea.topic);
    log('research: phrase="' + meta.searchPhrase + '" · ' + meta.tags.length + ' tags');
  } catch (e) {
    log('WARN research failed (using topic as-is): ' + String(e.message || e).slice(0, 100));
  }
  // description from the Short's own script, linking the long episode it belongs with (if public)
  const related = relatedLongVideo(spec, loadJson(PUBLISHED_FILE, { uploads: [] }).uploads, (rel) => loadJson(path.join(DIAGRAM_DIR, rel), null));
  if (related) log('related episode: "' + related.title + '" (' + related.videoId + ') — shared: ' + related.shared.join(', '));
  const description = conceptDescription(spec, related) + '\n' + BUSINESS_LINE;
  const { videoId, title: usedTitle, youtube } = await uploadYouTube(videoFile, idea.topic, { ...(meta || {}), title: spec.title || idea.topic, tags: meta?.tags, description });
  log((reviewHours() > 0 ? 'SHORT UPLOADED (private, public in ' + reviewHours() + ' h): ' : 'SHORT LIVE: ') + 'https://youtube.com/shorts/' + videoId);
  const thumbRes = await setShortThumbnail(youtube, videoId, thumb, { log });

  shorts.uploads.push({
    date: new Date().toISOString().slice(0, 10),
    title: usedTitle, topic: idea.topic, videoId, searchPhrase: meta?.searchPhrase || '',
    artifactId: 'concept:' + spec.id, source: spec.kind === 'flow-short' ? 'flow' : 'concept', spec: specRel, idea: idea.id, durationS: dur, longVideoId: related?.videoId || '',
    thumbnail: thumbRes.ok ? 'cover' : 'first-frame',
  });
  saveJson(SHORTS_FILE, shorts);
  const stored = ideasDoc.ideas.find((i) => i.id === idea.id);
  if (stored) Object.assign(stored, { status: 'used', spec: specRel, videoId });
  ideasDoc.updated = new Date().toISOString();
  saveJson(IDEAS_FILE, ideasDoc);
  notify(reviewHours() > 0 ? 'How Dev Works - SHORT uploaded (public in ' + reviewHours() + ' h, review now)' : 'How Dev Works - SHORT live', idea.topic + ' (concept)\nhttps://youtube.com/shorts/' + videoId);
}

async function main() {
  const isTest = arg('test') === true || arg('test') === 'true';
  const tArg = arg('topic', '');
  const topicArg = typeof tArg === 'string' && tArg.trim() ? tArg.trim() : (process.env.INPUT_TOPIC || '').trim();
  const source = (process.env.SHORT_SOURCE || 'quarry').trim().toLowerCase();
  if (source === 'diagram') return mainDiagram(isTest, topicArg);
  if (source === 'concept') return mainConcept(isTest, topicArg);
  if (source !== 'quarry' && source !== '') log('WARN unknown SHORT_SOURCE "' + source + '" — using quarry');

  const shorts = loadJson(SHORTS_FILE, { uploads: [] });
  const publishedIds = shorts.uploads.map(u => String(u.artifactId));
  const promotedTopics = new Set(shorts.uploads.map(u => u.topic).filter(Boolean));
  const longUploads = loadJson(PUBLISHED_FILE, { uploads: [] }).uploads;

  const bank = loadJson(BANK_FILE, { topics: [] });
  const topic = pickTopic(bank, topicArg, longUploads, promotedTopics);
  if (!topic) {
    log('GAP: no topic for short (every published long already has its promo, bank empty).');
    notify('How Dev Works - GAP', 'Shorts run skipped: nothing new to make a short about.');
    return;
  }
  log('Topic: ' + topic);

  const startedMs = Date.now();
  dispatchShort(topic);
  const { run, art } = waitForRender(startedMs, 45);
  if (publishedIds.includes(String(art.id))) { log('Artifact already published — done.'); return; }

  log('Downloading artifact ' + art.id + ' (run ' + run.databaseId + ')...');
  const inFile = downloadArtifact(run.databaseId);
  const dur = durationSec(inFile);
  log('Rendered: ' + dur + 's, ' + Math.round(fs.statSync(inFile).size / 1048576) + ' MB');
  if (dur < MIN_DUR || dur > MAX_DUR) {
    log('GAP: render is ' + dur + 's (window ' + MIN_DUR + '-' + MAX_DUR + 's) — likely fell back to long script. NOT publishing.');
    notify('How Dev Works - GAP', 'Short "' + topic + '" came out ' + dur + 's — outside Shorts window, not published.');
    return;
  }

  const outDir = path.dirname(inFile);
  const verticalFile = path.join(outDir, 'vertical.mp4');
  const cardPng = path.join(outDir, 'card.png');
  const g = spawnSync('node', [path.join('tools', 'make-thumbnail.mjs'), '--title', topic, '--out', cardPng, '--vertical'], { encoding: 'utf8', timeout: 60 * 1000, killSignal: 'SIGKILL' });
  if (g.status !== 0) throw new Error('title-card generator failed: ' + (g.stderr || '').slice(-140));
  log('Repacking to vertical 1080x1920 (branded first frame)...');
  makeVertical(inFile, verticalFile, cardPng);
  const vDur = durationSec(verticalFile);
  log('Vertical ready: ' + vDur + 's, ' + Math.round(fs.statSync(verticalFile).size / 1048576) + ' MB');
  if (vDur < MIN_DUR || vDur > MAX_DUR) throw new Error('vertical repack changed duration to ' + vDur + 's — refusing upload');
  if (isTest) { log('TEST mode — render + guard + vertical repack verified, upload skipped.'); return; }

  let meta = null;
  try {
    meta = await research(topic);
    log('research: title="' + meta.title + '" · phrase="' + meta.searchPhrase + '" · ' + meta.tags.length + ' tags');
  } catch (e) {
    log('WARN research failed (using topic as-is): ' + String(e.message || e).slice(0, 100));
  }
  const { videoId, title: usedTitle } = await uploadYouTube(verticalFile, topic, meta);
  log((reviewHours() > 0 ? 'SHORT UPLOADED (private, public in ' + reviewHours() + ' h): ' : 'SHORT LIVE: ') + 'https://youtube.com/shorts/' + videoId);

  shorts.uploads.push({
    date: new Date().toISOString().slice(0, 10),
    title: usedTitle, topic, videoId, searchPhrase: meta?.searchPhrase || '',
    artifactId: art.id, runId: run.databaseId
  });
  saveJson(SHORTS_FILE, shorts);
  notify(reviewHours() > 0 ? 'How Dev Works - SHORT uploaded (public in ' + reviewHours() + ' h, review now)' : 'How Dev Works - SHORT live', topic + '\nhttps://youtube.com/shorts/' + videoId);
}

main().catch(async e => {
  log('FAIL: ' + (e.message || e));
  await notify('How Dev Works - SHORTS FAILED', String(e.message || e).slice(0, 180));
  process.exit(1);
});
