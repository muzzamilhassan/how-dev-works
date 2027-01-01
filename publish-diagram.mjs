// How Dev Works — diagram-style publish pipeline (tech-render lane).
//   node publish-diagram.mjs                       → pick first status:"new" spec from specs/index.json
//   node publish-diagram.mjs --topic "Why ..."     → match a spec by topic
//   node publish-diagram.mjs --spec specs/x.json   → explicit spec
//   node publish-diagram.mjs --test                → render + validate ONLY (no upload)
//
// Renders IN THIS REPO (no cross-repo dispatch): spec → TTS → muted render → premix/mux
// → description (chapters) + SRT + episode-still thumbnail (tools/episode-assets.mjs, built in
// test mode too) → upload → captions → thumbnail → state. LAW kept: longform:false specs never
// upload (the channel's 300s minimum stands; demo-length specs run the chain in test mode).
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { google } from 'googleapis';
import { research } from './tools/yt-research.mjs';
import { pickable } from './tools/editorial.mjs';
import { alreadyUploaded } from './tools/bank-rules.mjs';
import { buildEpisodeAssets } from './tools/episode-assets.mjs';

const INDEX_FILE = 'tech-render/specs/index.json';
const IDEAS_FILE = 'tech-render/specs/topic-ideas.json';
const PUBLISHED_FILE = 'state/published.json';
const BANK_FILE = 'state/tech-topic-bank.json';
const MIN_DURATION_SEC = 300;

function log(m) { console.log('[publish-diagram] ' + m); }
function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = process.argv[i + 1];
  return (v === undefined || v.startsWith('--')) ? true : v;
}
function loadJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } }
function saveJson(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); }
function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', env: process.env, shell: process.platform === 'win32', ...opts });
  return { status: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
}
function durationSec(file) {
  const r = sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const d = parseFloat(r.stdout);
  return isFinite(d) ? Math.round(d) : 0;
}
function notify(title, body) {
  const topic = (process.env.NTFY_TOPIC || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!topic) return;
  fetch('https://ntfy.sh/' + topic, {
    method: 'POST',
    headers: { 'Title': title, 'Tags': 'clapper' },
    body: body
  }).catch(() => {});
}
// taken: publishAt ISO strings already in state/published.json. Both long-form lanes share
// the Tue/Fri slots, so without this a diagram upload lands on the same minute as the
// quarry-render video the other lane already scheduled there (two videos, one slot).
function nextSlotUTC(taken = new Set()) {
  const SLOTS_UTC = [{ dow: 2, h: 23, m: 30 }, { dow: 5, h: 23, m: 30 }];
  const now = new Date(Date.now() + 2 * 3600 * 1000);
  for (let d = 0; d < 14; d++) {
    const t = new Date(now.getTime() + d * 24 * 3600 * 1000);
    for (const s of SLOTS_UTC) {
      if (t.getUTCDay() !== s.dow) continue;
      const slot = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), s.h, s.m));
      if (slot > now && !taken.has(slot.toISOString())) return slot.toISOString();
    }
  }
  return new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
}
// last-resort description, only when the episode description builder failed
function buildDescription(topic, phrase) {
  return (phrase || topic) + ' — explained in one calm, visual deep-dive. No hype, no fluff: just the machine, opened up.\n\n'
    + 'WHAT YOU GET\n• One system explained end to end — what really happens, step by step\n'
    + '• Clean dark-mode animated diagrams of the parts you never see\n'
    + '• Evergreen knowledge — this video will not expire\n\n'
    + 'New deep-dive every week. Subscribe and finally see the whole machine.\n\n'
    + '📧 Business: muzzamilhassandev@gmail.com\n';
}
// upload tags: research tags, else the bank's, else generic (also feed the description's hashtag)
function uploadTags(meta, bankTags) {
  return (meta?.tags?.length ? meta.tags : (bankTags && bankTags.length ? bankTags : ['programming', 'software engineering', 'explained', 'how it works'])).slice(0, 15);
}

async function uploadYouTube(videoFile, topic, bankTags, meta, taken, description) {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || '').trim();
  const refresh = (process.env.TECH_YT_REFRESH_TOKEN || '').trim();
  if (!clientId || !clientSecret || !refresh) throw new Error('missing TECH_YT_REFRESH_TOKEN / YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET');
  const oauth = new google.auth.OAuth2(clientId, clientSecret);
  oauth.setCredentials({ refresh_token: refresh });
  const youtube = google.youtube({ version: 'v3', auth: oauth });
  const publishAt = nextSlotUTC(taken);
  const title = (meta?.title || topic).slice(0, 100);
  const tags = uploadTags(meta, bankTags);
  const res = await youtube.videos.insert({
    part: ['snippet', 'status'],
    requestBody: {
      snippet: { title, description: description || buildDescription(topic, meta?.searchPhrase), tags, categoryId: '27' },
      status: { privacyStatus: 'private', publishAt, selfDeclaredMadeForKids: false }
    },
    media: { body: fs.createReadStream(videoFile) }
  });
  return { videoId: res.data.id, publishAt, title, youtube };
}

function markIdeaUsed(topic, status = 'used') {
  const ideas = loadJson(IDEAS_FILE, { ideas: [] });
  const idea = ideas.ideas.find((i) => (i.topic || '').toLowerCase() === (topic || '').toLowerCase());
  if (idea) { idea.status = status; ideas.updated = new Date().toISOString(); saveJson(IDEAS_FILE, ideas); }
}

async function main() {
  const isTest = arg('test') === true || arg('test') === 'true';
  const isDemo = arg('demo') === true || arg('demo') === 'true';
  const forceTest = isTest || isDemo; // demo specs are chain-tests by law
  // topic travels via INPUT_TOPIC env (shell-safe); --topic argv kept for local runs
  let topicArg = arg('topic', '');
  if (typeof topicArg !== 'string' || !topicArg.trim()) topicArg = (process.env.INPUT_TOPIC || '').trim();
  const specArg = (typeof arg('spec', '') === 'string' ? arg('spec', '') : '').trim();
  // a person named the topic/spec → their call. Auto picks are checked against the upload
  // ledger: the radar re-offers trending subjects the channel already covered.
  const humanPicked = Boolean(topicArg || specArg);
  const uploads = loadJson(PUBLISHED_FILE, { uploads: [] }).uploads || [];
  const skipDup = (title) => {
    const dup = alreadyUploaded(title, uploads);
    if (dup) log('Skip "' + title + '": already on the channel as "' + dup.title + '" (' + dup.videoId + ')');
    return Boolean(dup);
  };

  let index = loadJson(INDEX_FILE, { specs: [] });

  // Crash latch: a killed run (timeout, cancel, runner loss) leaves its spec in
  // status:"rendering" forever and the picker below only takes "new" — the episode
  // would never re-render. The workflow holds a concurrency group, so overlapping
  // renders are impossible; any "rendering" entry older than 3h (or predating the
  // claimedAt stamp) is dead by definition.
  const STALE_RENDER_MS = 3 * 60 * 60 * 1000;
  let unlatched = false;
  for (const s of index.specs) {
    if (s.status !== 'rendering') continue;
    const fresh = s.claimedAt && (Date.now() - new Date(s.claimedAt).getTime()) < STALE_RENDER_MS;
    if (fresh) continue;
    log(`Reset stale rendering latch on ${s.file} (claimed ${s.claimedAt || 'never'}) → new`);
    s.status = 'new';
    delete s.claimedAt;
    unlatched = true;
  }
  if (unlatched) saveJson(INDEX_FILE, index);

  // AUTO mode (default): fresh trend research wins FIRST. A live wave from the
  // radar's shared bank (72h expiry, same precedence as publish.mjs) beats the
  // static evergreen list — "the news made people curious, we explain the thing."
  let autoTopic = false;
  let waveNote = '';
  let brief = '';
  if (!specArg && !topicArg) {
    const bank = loadJson(BANK_FILE, { topics: [] });
    const now = Date.now();
    // only a wave that passes the editorial gate — otherwise fall through to the hand-picked list
    const wave = bank.topics.find((t) => t.status === 'new' && t.wave && (!t.expires || new Date(t.expires).getTime() > now) && pickable(t) && !skipDup(t.title));
    if (wave) {
      topicArg = wave.title;
      waveNote = 'TREND CONTEXT (why now): "' + wave.title + '" is riding a wave right now'
        + (wave.source ? ' — spotted via ' + wave.source : '')
        + (wave.waveFrom ? ' (' + wave.waveFrom + ')' : '')
        + '. Open the video by connecting to this live attention in the first sentences, then settle into the evergreen explanation.';
      log('WAVE picked from trend radar: ' + topicArg);
    }
  }
  if (!specArg && !topicArg) {
    const ideas = loadJson(IDEAS_FILE, { ideas: [] });
    const idea = ideas.ideas.find((i) => i.status === 'new' && !skipDup(i.topic));
    if (!idea) {
      log('No new topic ideas left in tech-render/specs/topic-ideas.json — done.');
      notify('How Dev Works - GAP', 'publish-diagram: topic-ideas.json exhausted.');
      return;
    }
    topicArg = idea.topic;
    autoTopic = true;
    log('Auto-picked topic [' + idea.id + ']: ' + topicArg);
  }

  let entry = null;
  if (specArg) entry = index.specs.find((s) => s.file.replace(/^.*specs[\\/]/, '') === specArg.replace(/^.*specs[\\/]/, ''));
  // an explicit spec that is not in the ledger must stop the run — falling through to the
  // "first new spec" pick below would silently render (and upload) a different episode
  if (specArg && !entry) throw new Error('spec not registered in ' + INDEX_FILE + ': ' + specArg);
  if (!entry && topicArg) entry = index.specs.find((s) => (s.topic || '').toLowerCase() === topicArg.toLowerCase() && s.status === 'new');
  if (!entry && !topicArg) entry = index.specs.find((s) => s.status === 'new');

  // topic named (or auto-picked) but no spec yet → the AI writes it (needs GROQ_API_KEY / GEMINI_API_KEY)
  if (!entry && topicArg) {
    // an idea can carry an editorial brief (follow-ups: "don't re-teach the basics of …") — by
    // topic, so it also applies when the topic is typed in by hand
    const idea = loadJson(IDEAS_FILE, { ideas: [] }).ideas.find((i) => (i.topic || '').toLowerCase() === topicArg.toLowerCase());
    if (idea?.brief) { brief = idea.brief; log('Brief: ' + brief.slice(0, 120) + (brief.length > 120 ? '…' : '')); }
    log('No spec for "' + topicArg + '" — generating with write-spec (' + (isDemo ? 'demo' : 'longform') + ')...');
    const wargs = ['write-spec.mjs', '--topic', topicArg];
    if (waveNote) wargs.push('--wave-note', waveNote);
    if (brief) wargs.push('--brief', brief);
    if (!isDemo) wargs.push('--longform');
    // LONG_STYLE=shots (repo variable): the episode is written as a shots script (real objects
    // morphing in one continuous shot, write-shots.mjs). If that writer fails, the classic diagram
    // writer still makes the episode, so a run never ends without a video.
    // LONG_STYLE=flow (Jan 2027): the crash-course template — fixed frame, a stage built word by
    // word, several colours, phrase subtitles (write-flow.mjs, src/flow/FlowExplainer.tsx).
    let w = { status: 1 };
    const style = (process.env.LONG_STYLE || '').trim().toLowerCase();
    if ((style === 'flow' || style === 'shots') && !isDemo) {
      const writer = style === 'flow' ? 'write-flow.mjs' : 'write-shots.mjs';
      const sargs = [writer, '--topic', topicArg];
      if (brief) sargs.push('--brief', brief);
      w = sh('node', sargs, { cwd: 'tech-render', stdio: 'inherit' });
      if (w.status !== 0) log(`${writer} failed — falling back to the diagram writer`);
    }
    if (w.status !== 0) w = sh('node', wargs, { cwd: 'tech-render', stdio: 'inherit' });
    if (w.status !== 0) {
      notify('How Dev Works - GAP', 'write-spec failed for "' + topicArg + '" — check GROQ_API_KEY / GEMINI_API_KEY.');
      throw new Error('write-spec failed');
    }
    // write-spec registered the new spec on disk: work on THAT ledger from here on — every
    // saveJson below writes `index`, and the copy loaded before generation lacks the entry
    const fresh = loadJson(INDEX_FILE, { specs: [] });
    index = fresh;
    entry = fresh.specs.find((s) => (s.topic || '').toLowerCase() === topicArg.toLowerCase() && s.status === 'new')
         || fresh.specs.find((s) => s.status === 'new');
    if (!entry) throw new Error('write-spec did not register a spec');
  }
  if (!entry) {
    log('No status:"new" spec in specs/index.json — write or generate a spec first. Done.');
    notify('How Dev Works - GAP', 'publish-diagram: no new spec in tech-render/specs/index.json.');
    return;
  }
  const specFile = entry.file.startsWith('specs/') ? `tech-render/${entry.file}` : entry.file;
  const spec = loadJson(specFile, null);
  if (!spec) throw new Error('spec unreadable: ' + specFile);
  log(`Spec: ${spec.id} — "${entry.topic}" (longform: ${!!spec.longform})`);

  // mark rendering immediately so a re-run can't double-render
  entry.status = 'rendering';
  entry.claimedAt = new Date().toISOString();
  saveJson(INDEX_FILE, index);

  // render in-repo (muted jpeg + premix/mux — the robust path)
  const r = sh('node', ['make.mjs', entry.file, '--render'], { cwd: 'tech-render', stdio: 'inherit' });
  if (r.status !== 0) { entry.status = 'new'; delete entry.claimedAt; saveJson(INDEX_FILE, index); throw new Error('render failed'); }
  const videoFile = path.join('tech-render', 'out', `${spec.id}.mp4`);
  const dur = durationSec(videoFile);
  log(`Rendered: ${spec.id} — ${dur}s`);

  // a LONGFORM spec that still came out short is a failed episode, not a demo: don't burn
  // the topic as 'tested' (it never got its video). Park the spec as too-short and leave
  // the idea open so the next run writes a fresh, longer spec. (check-spec now estimates
  // length before render, so this should be rare.)
  if (spec.longform === true && dur < MIN_DURATION_SEC && !forceTest) {
    log(`Too short: ${dur}s < ${MIN_DURATION_SEC}s — not uploading; spec parked, topic stays open for a longer rewrite.`);
    entry.status = 'too-short';
    entry.rendered = { at: new Date().toISOString(), dur };
    saveJson(INDEX_FILE, index);
    notify('How Dev Works - GAP', `${entry.topic}\nrendered ${dur}s (< ${MIN_DURATION_SEC}s) — not uploaded. Topic stays open; next run writes a longer spec.`);
    return;
  }
  const longform = spec.longform === true && dur >= MIN_DURATION_SEC;
  if (!longform || forceTest) {
    // nothing goes to YouTube, but build the upload extras so a test run shows them
    buildEpisodeAssets(spec, { title: spec.title || entry.topic, tags: [], durSec: dur, log });
    log(longform ? 'TEST mode — skipping upload. Chain OK.' :
      `Not uploading: ${dur}s < ${MIN_DURATION_SEC}s or longform:false — demo/test render (chain validated, YouTube untouched).`);
    entry.status = 'done';
    entry.rendered = { at: new Date().toISOString(), dur };
    saveJson(INDEX_FILE, index);
    markIdeaUsed(entry.topic, 'tested');
    notify('How Dev Works - diagram render', `${entry.topic}\n${dur}s (test mode, not uploaded)`);
    return;
  }

  // metadata research + upload + thumbnail + state (same law as publish.mjs)
  const published = loadJson(PUBLISHED_FILE, { uploads: [] });
  // last line of defence before YouTube: an auto-picked episode whose subject is already up
  // (e.g. a spec registered before the ledger had it) is parked, never uploaded twice
  const dup = humanPicked ? null : alreadyUploaded(entry.topic, published.uploads);
  if (dup) {
    log('NOT uploading "' + entry.topic + '": already on the channel as "' + dup.title + '" (' + dup.videoId + ')');
    entry.status = 'duplicate';
    entry.rendered = { at: new Date().toISOString(), dur, duplicateOf: dup.videoId };
    saveJson(INDEX_FILE, index);
    notify('How Dev Works - GAP', entry.topic + '\nrendered but not uploaded: already on the channel as "' + dup.title + '".');
    return;
  }
  const bank = loadJson(BANK_FILE, { topics: [] });
  const matched = bank.topics.find((t) => t.title === entry.topic);
  let meta = null;
  try {
    meta = await research(entry.topic);
    log('research: title="' + meta.title + '" · ' + meta.tags.length + ' tags');
  } catch (e) {
    log('WARN research failed (using topic as-is): ' + String(e.message || e).slice(0, 100));
  }
  // description (chapters), caption file and episode thumbnail from the rendered episode
  // (tech-render/out/<id>-description.txt, <id>.en.srt, <id>-thumb.png — tools/episode-assets.mjs)
  const assets = buildEpisodeAssets(spec, { title: meta?.title || spec.title || entry.topic, tags: uploadTags(meta, matched ? matched.tags : null), durSec: dur, log });
  const { videoId, publishAt, title: usedTitle, youtube } = await uploadYouTube(videoFile, entry.topic, matched ? matched.tags : null, meta,
    new Set(published.uploads.map((u) => u.publishAt).filter(Boolean)), assets.description);
  log('UPLOADED: https://youtube.com/watch?v=' + videoId + ' (goes public ' + publishAt + ')'
    + (assets.description ? ' — episode description ' + assets.descFile : ' — fixed description'));
  // tells the workflow a video is on YouTube: a later failure must NOT start the fallback lane
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'uploaded=true\n');
  // captions: exact narration track (captions.insert = 400 quota units). Non-fatal — the
  // video is up; a missing track only costs YouTube's auto-captions instead of ours.
  let captioned = false;
  if (assets.srtFile) {
    try {
      await youtube.captions.insert({
        part: ['snippet'],
        requestBody: { snippet: { videoId, language: 'en', name: 'English', isDraft: false } },
        media: { mimeType: 'application/octet-stream', body: fs.createReadStream(assets.srtFile) }
      });
      captioned = true;
      log('Captions attached (en, "English"): ' + assets.srtFile);
    } catch (e) {
      const msg = String(e.message || e).slice(0, 160);
      // captions.insert needs the youtube.force-ssl scope; a token minted with only
      // .../auth/youtube gets 403 insufficientPermissions
      const hint = /insufficient|permission|scope|forbidden|403/i.test(msg + ' ' + (e.code || '')) ? ' — the refresh token likely lacks the youtube.force-ssl scope (re-mint it with tools/get-refresh-token.mjs)' : '';
      log('WARN: captions not attached: ' + msg + hint);
      notify('How Dev Works - captions', 'Captions failed for "' + entry.topic + '": ' + msg.slice(0, 100) + hint + '\nSRT: ' + assets.srtFile);
    }
  }
  let thumbKind = 'none';
  try {
    let thumbPng = assets.thumbFile;
    if (thumbPng) thumbKind = 'episode';
    else {
      thumbPng = path.join('inbox', 'thumb-' + videoId + '.png');
      const g = sh('node', [path.join('tools', 'thumbnail-factory.mjs'), '--title', (meta?.title || entry.topic), '--out', thumbPng]);
      if (g.status !== 0) throw new Error('generator failed: ' + (g.stderr || '').slice(-140));
      thumbKind = 'poster';
    }
    await youtube.thumbnails.set({ videoId, media: { body: fs.createReadStream(thumbPng) } });
    log('Thumbnail attached (' + (thumbKind === 'episode' ? 'episode still' : 'stock-photo poster') + '): ' + thumbPng);
  } catch (e) {
    thumbKind = 'none';
    log('WARN: thumbnail not attached: ' + String(e.message || e).slice(0, 140));
    notify('How Dev Works - thumbnail', 'Thumbnail failed for "' + entry.topic + '" — set it via the Set thumbnail workflow.');
  }
  published.uploads.push({
    date: new Date().toISOString().slice(0, 10),
    title: usedTitle, topic: entry.topic, videoId, publishAt, style: 'diagram',
    searchPhrase: meta?.searchPhrase || '', tags: (meta?.tags || []).slice(0, 10),
    spec: entry.file, captions: captioned, thumbnail: thumbKind
  });
  saveJson(PUBLISHED_FILE, published);
  if (matched) { matched.status = 'used'; matched.videoId = videoId; saveJson(BANK_FILE, bank); }
  entry.status = 'done';
  entry.rendered = { at: new Date().toISOString(), dur, videoId };
  saveJson(INDEX_FILE, index);
  markIdeaUsed(entry.topic);
  notify('How Dev Works - scheduled', entry.topic + '\nPublic ' + publishAt + '\nhttps://youtube.com/watch?v=' + videoId);
}

main().catch((e) => { log('FAIL: ' + (e.message || e)); process.exit(1); });
