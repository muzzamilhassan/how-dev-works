// tech-render write-spec — topic → episode spec via LLM, gated by check-spec.
//   node write-spec.mjs --topic "Why Is My Query Slow?" [--longform] [--out specs/x.json]
// Keys (free tiers both): GROQ_API_KEY (default) or GEMINI_API_KEY.
// House style baked from docs/research/2026-10-04-diagram-channel-automation-research.md:
// evergreen DB/SQL internals, X-vs-Y / N-laws / how-X-works-internally hooks,
// one idea per beat, concrete numbers, no version-specific frameworks.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import https from 'https';
import { UNIVERSE_PROMPT } from './universe.mjs';
import { VOICE_RULES } from './voice-rules.mjs';
import { parseCheckErrors, parseVoiceWarnings, buildRepairPrompt, applyRepair, autoRepair, splitGlobal, wordsNeeded, buildExtendPrompt, applyExtend, MAX_EXTEND_SEC } from './repair-spec.mjs';
import { layoutSpec } from './layout.mjs';
import { buildOutlineMessages, buildChapterMessages, validateOutline, validateChapter, mergeChapters, chaptersForErrors } from './chapter-spec.mjs';

const arg = (name, def) => {
  const i = process.argv.indexOf('--' + name);
  if (i === -1) return def;
  const v = process.argv[i + 1];
  return (v === undefined || v.startsWith('--')) ? true : v;
};
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
const today = new Date().toISOString().slice(0, 10);

const topic = typeof arg('topic', '') === 'string' ? arg('topic', '').trim() : '';
const longform = arg('longform') === true || arg('longform') === 'true';
const outArg = typeof arg('out', '') === 'string' ? arg('out', '').trim() : '';
const waveNote = typeof arg('wave-note', '') === 'string' ? arg('wave-note', '').trim() : '';
// editorial brief from topic-ideas.json (e.g. "follow-up to …, don't re-teach the basics")
const brief = typeof arg('brief', '') === 'string' ? arg('brief', '').trim() : '';
if (!topic) { console.error('[write-spec] --topic required'); process.exit(1); }
if (arg('longform') === true && typeof arg('longform') === 'boolean') { /* bare --longform ok */ }

const GROQ = (process.env.GROQ_API_KEY || '').trim();
const GEM = (process.env.GEMINI_API_KEY || '').trim();
// Cloudflare Workers AI (free daily allowance ~10k neurons ≈ 250k gpt-oss tokens): needs both
const CF_TOKEN = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
const CF_ACCOUNT = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
const CF = Boolean(CF_TOKEN && CF_ACCOUNT);
if (!GROQ && !GEM && !CF) {
  console.error('[write-spec] missing key: set GEMINI_API_KEY (aistudio.google.com), CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID (Workers AI) or GROQ_API_KEY (console.groq.com) — all free');
  console.error('[write-spec] local: export GROQ_API_KEY=... · Actions: gh secret set GROQ_API_KEY');
  process.exit(1);
}

// longform target must stay within check-spec's hard cap (MAX_BEATS 130) and clear its
// length estimate (>= 330s at ~175 wpm). The old 50-60 beat target landed at ~250-290s —
// under the 300s publish law, so no diagram episode could ever upload.
const BEAT_TARGET = longform ? '85-110' : '8-12';
const DUR_TARGET = longform ? '7-9 minutes (>= 300s is the publish law; specs estimated under 330s are rejected)' : '30-60 seconds';

const SCHEMA_RULES = `
Return ONLY valid MINIFIED JSON: one line, no indentation or line breaks (no markdown fences, no commentary), with EXACTLY this shape:
{
 "id": "<ISO-date>-<slug>", "title": "<video title, <=90 chars>", "longform": ${longform},
 "voice": "gemini:Charon", "rate": "+0%",
 "accentPerBeat": ["cyan|amber|green|violet|red|orange|pink", ...one per beat],
 "scenes": true,
 "chapters": [{ "beat": 0, "label": "THE PROBLEM", "layout": <optional { "dir": "TB" }> } ],
 "statuses": [{ "panel": "<panel id>", "beat": <int>, "atWord": <int, optional>, "t": "201 CREATED", "tone": "ok|err|warn|info" } ],
 "hook": { "beat": 0, "text": "<SQL or command line, <=44 chars>" },
 "badges": [{ "t": "01 · WORD", "beat": 1, "color": "cyan" } ], "badgeFadeBeat": <beat>,
 "headlines": [{ "beat": <int>, "parts": [{ "t": "plain " }, { "t": "TINTED", "tint": true }] } ],
 "panels": [{ "id": "kebab-id", "title": "UPPER TITLE", "sub": "mono detail", "badge": "01",
              "beat": <int>, "atWord": <int, optional>, "icon": "server|database|user|phone|cache|queue|lock|cloud|globe|cpu|file|key|bell|card (optional)", "color": "cyan", "keep": false },
            { "id": "kebab-id", "kind": "terminal|browser|phone", "title": "window title", "url": "browser only",
              "lines": ["$ real command", "real output"], "typeBeats": 1, "beat": <int>, "atWord": <int, optional> },
            { "id": "kebab-id", "kind": "code", "lang": "sql|ts|python|go|bash|yaml", "title": "file name", "lines": ["real code"], "beat": <int>,
              "steps": [{ "beat": <int>, "atWord": <int, optional>, "focus": [2, "4-5"], "lines": ["optional: edited code"], "note": "<=24 chars" }] },
            {"id":"kebab-id","kind":"table","title":"orders","columns":["id","user_id"],"rows":[["7","42"]],"beat":<int>,"steps":[{"beat":<int>,"atWord":<opt>,"scan":true,"highlight":{"rows":[0],"cols":[1],"cells":[[0,1]]},"tone":"ok","note":"1 row matches"}]},
            {...,"kind":"array","cells":[3,8,42],"steps":[{"beat":<int>,"pointers":[{"at":0,"label":"lo"}],"highlight":[1],"swap":[0,2]}]},
            {...,"kind":"tree","root":"r","nodes":[{"id":"r","keys":[30,60],"children":["a","b","c"]},...],"steps":[{"beat":<int>,"path":["r","b"],"found":42}]},
            {...,"kind":"bars","unit":"ms","log":false,"bars":[{"label":"seq scan","value":1200,"color":"red"},...],"steps":[{"beat":<int>,"highlight":[0]}]} ],
 "edges": [{ "id": "e-id", "from": "<panel id>", "to": "<panel id>", "beat": <int>, "atWord": <int, optional>, "color": "green",
             "label": "<=10 chars", "dash": false, "pulse": true, "keep": false,
             "flow": <optional, only where something moves: { "dots": 2, "beat": <int>, "until": <int>, "reverse": false }> } ],
 "counters": [{ "id": "kebab-id", "beat": <int>, "atWord": <int, optional>, "from": 0, "to": 12480,
                "suffix": "/min", "label": "<=24 chars", "color": "amber", "durationMs": 1200 } ],
 "compares": [{ "id": "kebab-id", "beat": <int>, "atWord": <int, optional>,
                "left": { "title": "OPTION A", "rows": ["<=40 chars", ...] }, "right": { "title": "OPTION B", "rows": ["same count as left"] },
                "rowBeats": [<int per row, optional>] } ],
 "takeaways": [{ "t": "<=55 chars", "color": "green" } ],
 "takeawaysBeat": <int = last beat index>,
 "outro": "<=55 chars payoff line>",
 "beats": [{ "i": 0, "text": "narration sentence" } ]
}`;

const STYLE_RULES = `
HOUSE LAW (from channel research — never violate):
- Niche: database / SQL internals, evergreen. No framework versions, no news, no hype words.
- Hook formats that work: "X vs Y", "N laws/rules of X", "How X works internally", a concrete number ("one row in a billion").
- beats[]: ONE idea per beat, 6-20 spoken words each, direct sentences, NO em-dashes, NO "imagine", NO "let's dive in". ${BEAT_TARGET} beats total → target duration ${DUR_TARGET}.
  NO CODE IN NARRATION (checked): the voice reads every symbol, so no SQL statements, "$ " commands, URLs, paths,
  snake_case names or ; {} == -> :: in beats[] — code goes on screen (hook, terminal), the voice says it in words.
- Chapter arc: hook (beat 0) → the pain/problem → mechanism built piece by piece → the number/proof → why it matters → takeaways (last beat).
- accentPerBeat: chapter = color. Change color only when the chapter changes. Use red only for the "wrong way / pain" chapter.
- headlines: only at chapter starts (max 8); ONE keyword tinted per headline; headline text <= 48 chars total.
- badges: 3-6 job chips, all at beat 1, words like "01 · POOL". badgeFadeBeat = the beat the first diagram panel appears.
- hook.text: a short real SQL/command that IS the topic (e.g. "SELECT * FROM users WHERE id = 42;").
- panels: scenes:true → 2-5 per chapter (up to 40 total); scenes:false → 6-22 total. Canvas is 1920x1080.
  AUTO-LAYOUT: write NO x, y, w, h, path, lx or ly. A layout engine places and sizes every card, window, compare
  and counter, and draws every edge, from the panels and the edges you name: flow runs left → right along the
  edges (the outside world/client first, the mechanism after it); a chapter that reads top-down (a stack, a tree,
  layers) sets "layout": {"dir": "TB"}. So the picture is WHAT CONNECTS TO WHAT: draw the edges that carry the
  story, so every scene is one connected flow (a box with no edge just sits beside the box shown before it).
  FILL THE FRAME (checked on each scene's busiest beat): 3-5 boxes on screen together (hook and recap 1-3);
  a middle scene with only 1-2 boxes is too empty.
  KEEP IT CLEAR (checked): at most 6 boxes and 5 arrows on screen at once (aim for 4 boxes, 3 arrows); never two
  arrows the same way between the same two boxes at once. A step that needs more gets its own scene.
  Panels pop on the beat where narration names them — panel.beat must match the sentence that introduces it.
  PACING LAW (scenes:true, checked): EVERY chapter — problem, why-it-matters and recap included — opens with a
  panel or compare within its first 3 beats; the canvas is never empty while the narrator talks. Something new
  (panel, edge, status, counter) appears at least every 8 beats: a long mechanism is split into several
  chapters of 8-15 beats each, never one diagram narrated for 40 beats.
- atWord: a panel/edge/status pops as the narrator NAMES it: atWord = 0-based index of the naming word in that
  beat's text, counting whitespace-separated words (beat "Without an index, the database scans the whole table."
  → panel TABLE HEAP atWord 8 ("table."), edge "scan" atWord 5). Give atWord to every element whose name or action
  is spoken in its beat; omit it and same-beat elements just pop a few frames apart. Must be < that beat's word count.
  An edge INTO a panel that pops on a word should use the same or a later atWord, so the arrow never lands on empty space.
- window panels ("kind"): a panel can be a fake UI window whose "lines" type in, character by character, while
  the narration of its beat plays (over "typeBeats" beats if set). Omit kind for a normal card. Use one at the
  moment the narration talks about the REAL artifact: the command being run, the HTTP request or response, the
  query and its result, the app screen the user sees. 1-3 per chapter max; the rest of the scene stays cards.
  terminal: title = shell/tab name ("zsh — api"); lines that start with "$ " are commands (prompt in accent
  color), other lines are output. browser: "url" in the address bar, title = page heading, lines = page/JSON
  body. phone: title = app screen name, lines = list rows / notifications.
  lines: 1-12, each <= 60 chars, SHORT and REAL (real flags, real status codes, real numbers; no lorem ipsum).
  The window is sized to its lines. A status may sit on a window (it pins to the window's top-right corner).
- code panel (kind "code", <= 1 per chapter) when the narration walks through a query/function/config: 1-18 short real
  lines <= 64 chars; one step per beat that explains a part (focus = its line numbers, the rest dims; "lines" = edited code).
  Sized to its code automatically.
- icon (cards only, optional): a small line icon before the sub line, naming WHAT the box is: server, database,
  user, phone, cache, queue, lock, cloud, globe, cpu, file, key, bell, card (payment card). Give most cards one;
  only from this list. (Old "db": true still means icon "database".) Card title <= 24 chars, sub <= 32 chars.
- data panels ("kind" table|array|tree|bars, 0-2 per chapter) draw the data itself: table = rows, a scan, a query
  result; array = sequential slots (a page's sorted keys, binary search); tree = B-tree/index lookup; bars = numbers
  compared (latency; "log": true if 100x+ apart). "steps" (in order, while on screen) animate it on the beats that
  say it: table "scan" sweeps rows, "highlight" rows/cols/cells; array "pointers" glide, "highlight", "swap"; tree
  "path" (parent→child ids) lights node by node, "found" = a key of its last node; bars "highlight". Any step: "note"
  (<=22 chars), "tone". Max: table 5x8, cells 14 chars; array 16 cells, tree 15 nodes x 4 keys (6 chars), 4 levels;
  bars 8. Sized to their data automatically.
- compares (0-2 per episode): an "X vs Y" chapter gets ONE comparison: two side-by-side columns, left.title vs
  right.title, whose rows reveal in pairs (row i of both sides together) — at rowBeats[i] if given (one beat per
  pair, non-decreasing, while the compare is on screen), else staggered right after it pops. 1-6 rows per side,
  BOTH sides the same count, each row <= 40 chars and parallel (row i left answers row i right: "1 round trip" vs
  "3 round trips"). titles <= 28 chars. Lifetime/keep/until work like panels; give it its own scene (at most a
  counter beside it, no panels).
- edges: 4-40, {"from": panel id, "to": panel id} — both panels on screen for the edge's WHOLE time (edge beat >=
  both panels' beats; scenes:true: same chapter, or a keep panel). from = where the arrow starts (the sender).
  Draw structure edges in the beat the structure appears; the ONE edge being discussed gets "pulse": true on its own beat.
  "label" (<= 10 chars) names what travels; "dash": true for an optional/async/return path.
- edges[].flow (data flow): when the narration describes a request, query, row, message or job MOVING along an edge
  ("the request travels to the gateway", "the row comes back", "the job drops into the queue"), give that edge
  "flow": glowing dots run along its path from flow.beat (default: the edge's beat) until flow.until starts
  (default: flow.beat + 1). until must be > beat, and the edge must still be on screen for the whole flow.
  "reverse": true runs them end → start (a response riding back on the request's edge). dots 1-4 (default 2).
  Only while something moves: 1-3 flowing edges per chapter, never on static structure edges.
- takeaways: EXACTLY 3, each <= 55 chars, each with a color.
- outro: <= 55 chars, the payoff.
- scenes: true (default) = ONE IDEA ON SCREEN AT A TIME. Every chapter is its own scene: whatever a chapter
  introduces leaves the screen when the next chapter starts, so each chapter gets a fresh, uncluttered canvas
  and may REUSE the same screen area as earlier chapters. SPINE: mark 1-3 spine panels (the client, the
  database, the table the story returns to) "keep": true, ended by "until" when the story leaves them, so every
  scene shows a familiar spine panel next to its new pieces (it keeps its place; later scenes are laid out around it). Use 2-5 panels per chapter. Set scenes false ONLY for a single-map overview episode where the whole map is the point.
  A status can only sit on a panel that is still on screen.
- chapters: 3-8 entries, one per chapter of the arc, beats strictly increasing, first at beat 0 or 1, usually on the
  same beats as the headlines. label: 1-3 words, <= 22 chars (e.g. "THE PROBLEM", "THE INDEX", "THE PROOF", "RECAP").
  Each chapter also carries "context" (<= 26 chars, the running number it is about, shown top-right:
  "100,000,000 ORDERS", "3 PAGE READS") and "teaser" (<= 36 chars, one line for the chapter map).
- chapterMap (episodes with 4+ chapters): {"beat":1,"until":<the second chapter's beat>} — a full-screen map of
  every chapter ("what you'll learn") right after the hook line.
- panels may carry "tab" (<= 18 chars): a small label on the card's bottom edge naming what it is ("orders · table").
- statuses: 3-12 total. Whenever a request/edge lands on a panel, pin the RESULT on that panel in the beat the
  narration states it: "201 CREATED", "200 OK", "CACHE HIT", "CACHE MISS", "VALID", "403 DENIED", "QUEUED", "2 ms".
  <= 18 chars. tone: ok = success, err = error/denied, warn = slow/caution/4xx, info = neutral. A later status on the
  same panel replaces the earlier one (MISS → HIT). status.beat must be >= that panel's beat. The pill sits over
  the panel's top-right corner.
- counters: whenever the narration SAYS a number (a count, latency, size, price, percentage), roll it in as an
  odometer counter on the beat that says it, atWord = the index of the number word. from = the natural start (0, or
  the "before" value: "from 850 ms down to 2" → from 850, to 2), to = the spoken value. Plain numbers only
  (1000000000, not "1B"; up to 2 decimals, never negative). Units go in "suffix" (<= 8 chars: " ms", "%", "/s") or
  "prefix" (<= 4 chars: "$"); "label" (<= 24 chars) says what is counted. durationMs = roll length (default 1200).
  Placed automatically (right side). 1-2 per chapter. Same lifetime rules as panels (scene / until / keep).
- ids: unique across panels, edges, counters and compares. Colors only: cyan amber green violet red orange pink.
- Coordinates are an escape hatch only: an element WITH x/y (an edge with a "path") is left exactly where it is.
${VOICE_RULES}`;

const FEWSHOT = `
EXAMPLE (trimmed — real spec had 8 beats; yours follows the same shape):
{"id":"2026-10-05-btree","title":"Why Databases Love B-Trees","longform":false,"voice":"gemini:Charon","rate":"+0%",
 "accentPerBeat":["cyan","red","cyan","amber","amber","green","violet","green"],
 "hook":{"beat":0,"text":"SELECT * FROM users WHERE id = 42;"},
 "badges":[{"t":"01 · SCAN","beat":1,"color":"red"},{"t":"02 · TREE","beat":1,"color":"cyan"},{"t":"03 · ROOT","beat":1,"color":"amber"},{"t":"04 · LEAF","beat":1,"color":"amber"},{"t":"05 · ROW","beat":1,"color":"green"}],"badgeFadeBeat":2,
 "scenes":true,
 "chapters":[{"beat":0,"label":"THE PROBLEM"},{"beat":3,"label":"THE TREE","layout":{"dir":"TB"}},{"beat":7,"label":"RECAP"}],
 "statuses":[{"panel":"heap","beat":1,"t":"1B ROWS SCANNED","tone":"warn"},{"panel":"leaf2","beat":5,"t":"ROW 42 FOUND","tone":"ok"}],
 "headlines":[{"beat":0,"parts":[{"t":"Find "},{"t":"one row","tint":true},{"t":" in a billion."}]},{"beat":3,"parts":[{"t":"Start at the "},{"t":"root.","tint":true}]}],
 "panels":[{"id":"heap","title":"TABLE HEAP","sub":"1,000,000,000 rows","beat":1,"atWord":8,"icon":"database","color":"red"},
           {"id":"root","badge":"01","title":"ROOT PAGE","sub":"17 · 35 · 78","beat":2,"icon":"file","color":"cyan","keep":true},
           {"id":"psql","kind":"terminal","title":"psql — shop","lines":["$ EXPLAIN SELECT * FROM users","    WHERE id = 42;","Seq Scan on users","  rows=1000000000 cost=0..2.1M"],"beat":1,"color":"red"},
           {"id":"leaf2","title":"LEAF β","sub":"rows 17–77","beat":2,"db":true,"color":"cyan","keep":true}],
 "edges":[{"id":"scan","from":"psql","to":"heap","beat":1,"atWord":5,"color":"red","dash":true,"label":"scan all"},
          {"id":"q1","from":"root","to":"leaf2","beat":3,"color":"amber","pulse":true,"label":"42 > 35","flow":{"dots":2,"until":5}}],
 "counters":[{"id":"rows","beat":0,"atWord":10,"from":0,"to":1000000000,"label":"rows in users","color":"red"}],
 "compares":[{"id":"scan-vs-tree","beat":6,"left":{"title":"FULL SCAN","rows":["reads every page","1,000,000,000 rows","minutes"],"color":"red"},"right":{"title":"B-TREE","rows":["reads 4 pages","1 row","under 1 ms"],"color":"green"}}],
 "takeaways":[{"t":"every page ≈ 500 sorted keys","color":"green"},{"t":"depth ≈ log₅₀₀(N) → 3–4 hops","color":"amber"},{"t":"one lookup, always fast","color":"cyan"}],
 "takeawaysBeat":7,"outro":"a billion rows, four hops",
 "beats":[{"i":0,"text":"You ask for one user, by id. Somewhere inside a billion rows."},{"i":1,"text":"Without an index, the database scans the whole table. Row, by row, by row."}]}`;

// Providers. Groq default model openai/gpt-oss-120b (llama-3.3-70b-versatile was retired;
// checked 2026-12-23 with the "Verify YouTube token" workflow). gpt-oss is a reasoning model:
// its thinking counts toward max_tokens. A longform spec is ~8k tokens of JSON plus thinking,
// on 2026-12-23 medium + pretty JSON ran out at 32768 twice; low wrote far-too-short specs (5 of 6
// attempts, 15-85 beats) → default medium, and the prompt asks for minified JSON. Free tier allows only
// 8000 tokens/minute, so after one generation the key is locked out for minutes: 429 and the
// burst-time 413 wait for retry-after (≤ 120s, 3 tries).
// Order: Gemini first when GEMINI_API_KEY is set (its free tier fits a whole episode), else
// Groq; SPEC_LLM=groq|gemini overrides. If the first provider throws, the other one is tried.
const sleep = (s) => new Promise((res) => setTimeout(res, s * 1000));
async function callGroq(messages) {
  const model = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
  for (let i = 0; ; i++) {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + GROQ },
      body: JSON.stringify({
        model,
        messages, temperature: 0.4, max_tokens: 32768,
        ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: process.env.GROQ_REASONING || 'medium' } : {})
      })
    });
    if ((r.status === 429 || r.status === 413) && i < 3) {
      const wait = Math.min(Math.max(Number(r.headers.get('retry-after')) || 60, 5), 120);
      console.error(`[write-spec] groq ${r.status} (token limit) — waiting ${wait}s`);
      await sleep(wait);
      continue;
    }
    if (!r.ok) throw new Error('groq ' + r.status + ': ' + (await r.text()).slice(0, 300));
    const body = await r.json();
    const choice = body.choices[0];
    if (choice.finish_reason === 'length') {
      const u = body.usage || {};
      console.error(`[write-spec] groq reply hit max_tokens (completion ${u.completion_tokens ?? '?'}, reasoning ${u.completion_tokens_details?.reasoning_tokens ?? '?'}) — JSON is cut off`);
    }
    return choice.message.content;
  }
}
// Google retires Gemini models for new keys without notice (gemini-2.5-flash: "no longer
// available to new users"), and some models have no free-tier quota. So: try these in order,
// move on when one is gone (404) or has no quota for this key, and stick with the first that
// answers for the rest of the run. GEMINI_MODEL pins one. tools/verify-gemini.mjs probes the
// same list — keep the two in step.
// Node's fetch gives up when response headers take over 300 s, and Gemini thinking through a
// whole episode can take longer: both "fetch failed" errors in run 51631083013 came exactly
// 300 s after the request. Plain https has no such limit; ours is 12 minutes. (Tests replace
// globalThis.fetch and mark it .mock — then fetch is used so the scripted replies still work.)
const GEMINI_TIMEOUT_MS = 12 * 60 * 1000;
function longPost(url, headers, body) {
  if (globalThis.fetch?.mock) return globalThis.fetch(url, { method: 'POST', headers, body });
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({
        ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode,
        text: async () => data, json: async () => JSON.parse(data)
      }));
    });
    req.setTimeout(GEMINI_TIMEOUT_MS, () => req.destroy(new Error('no reply after ' + GEMINI_TIMEOUT_MS / 60000 + ' min')));
    req.on('error', reject);
    req.end(body);
  });
}
const GEMINI_MODELS = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
let geminiModels = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : [...GEMINI_MODELS];
async function callGemini(messages) {
  const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const body = JSON.stringify({
    ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}),
    contents: messages.filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    // thinking counts toward maxOutputTokens; JSON mime type = no fences/prose
    generationConfig: { temperature: 0.4, maxOutputTokens: 65536, responseMimeType: 'application/json' }
  });
  let lastErr;
  while (geminiModels.length) {
    const model = geminiModels[0];
    for (let i = 0; ; i++) {
      const r = await longPost('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
        { 'Content-Type': 'application/json', 'x-goog-api-key': GEM }, body);
      if (r.ok) {
        const cand = (await r.json()).candidates?.[0];
        if (cand?.finishReason === 'MAX_TOKENS') console.error(`[write-spec] gemini (${model}) reply hit maxOutputTokens — JSON is cut off`);
        return cand?.content?.parts?.filter((p) => !p.thought).map((p) => p.text).join('') || '';
      }
      const text = await r.text();
      lastErr = new Error(`gemini ${model} ${r.status}: ${text.slice(0, 300)}`);
      // 429 with a retry delay = per-minute limit: wait it out (twice at most). 429 that says
      // the quota limit is 0 = this model has no free tier for the key: next model.
      const noQuota = r.status === 429 && /limit:\s*0\b|free_tier.*limit.*\b0\b/i.test(text);
      const delay = Number((text.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/) || [])[1]);
      if (r.status === 429 && !noQuota && i < 2) {
        const s = Math.min(Math.max(Number.isFinite(delay) ? delay : 30, 5), 90);
        console.error(`[write-spec] gemini ${model} 429 (rate limit) — waiting ${Math.round(s)}s`);
        await new Promise((res) => setTimeout(res, s * 1000));
        continue;
      }
      // 5xx = overloaded ("high demand") or down: the next model is usually fine — seen on
      // gemini-flash-latest the day the key was added
      if (r.status === 404 || r.status >= 500 || noQuota || (r.status === 400 && /not (found|supported)|no longer available/i.test(text))) {
        console.error(`[write-spec] gemini ${model} unavailable (${r.status}${r.status >= 500 ? ', overloaded' : ''}) — trying the next model`);
        geminiModels.shift();
        break;
      }
      throw lastErr;
    }
  }
  throw lastErr || new Error('gemini: no usable model');
}
// Cloudflare Workers AI, OpenAI-compatible chat endpoint (checked 2026-12-25 with the "Verify
// YouTube token" workflow: gpt-oss-120b answers there, reasoning_effort accepted). Same model as
// Groq but without Groq's 8000-tokens-a-minute wall; long thinking goes over longPost (12 min).
async function callCloudflare(messages) {
  const model = process.env.CF_MODEL || '@cf/openai/gpt-oss-120b';
  const body = JSON.stringify({
    model, messages, temperature: 0.4, max_tokens: 32768,
    ...(model.includes('gpt-oss') ? { reasoning_effort: process.env.CF_REASONING || 'medium' } : {})
  });
  for (let i = 0; ; i++) {
    const r = await longPost('https://api.cloudflare.com/client/v4/accounts/' + CF_ACCOUNT + '/ai/v1/chat/completions',
      { 'Content-Type': 'application/json', Authorization: 'Bearer ' + CF_TOKEN }, body);
    if (r.status === 429 && i < 2) {
      console.error('[write-spec] cloudflare 429 (rate limit) — waiting 30s');
      await sleep(30);
      continue;
    }
    const text = await r.text();
    if (!r.ok) throw new Error('cloudflare ' + r.status + ': ' + text.slice(0, 300));
    const j = JSON.parse(text);
    const choice = j.choices?.[0];
    if (choice?.finish_reason === 'length') console.error(`[write-spec] cloudflare reply hit max_tokens (completion ${j.usage?.completion_tokens ?? '?'}) — JSON is cut off`);
    if (j.usage?.neurons) console.error(`[write-spec] cloudflare: ${j.usage.total_tokens} tokens, ${Math.round(j.usage.neurons)} neurons (free ≈ 10k/day)`);
    return choice?.message?.content || '';
  }
}

// Provider order: Gemini (if its key is set) → Cloudflare Workers AI (if token + account) → Groq.
// SPEC_LLM=gemini|cloudflare|groq puts that one first; the others stay as fallbacks in the same order.
const PROVIDERS = ['gemini', 'cloudflare', 'groq'];
// whole: a whole-episode request. Cloudflare Workers AI cuts long generations off server-side
// (HTTP 408 "AiError: Request timeout" on all 3 whole-spec attempts in run 51649606966, while
// every outline/chapter/repair request there finished), so it only gets the small requests.
async function callLLM(messages, { whole = false } = {}) {
  const pref = (process.env.SPEC_LLM || '').trim().toLowerCase();
  const has = { gemini: Boolean(GEM), cloudflare: CF && !whole, groq: Boolean(GROQ) };
  const order = [...(PROVIDERS.includes(pref) ? [pref] : []), ...PROVIDERS.filter((p) => p !== pref)].filter((p) => has[p]);
  const call = { gemini: callGemini, cloudflare: callCloudflare, groq: callGroq };
  if (!order.length) throw new Error('no provider for a whole-episode request (Cloudflare only takes chapter-sized ones) — chapter mode will use it');
  let last;
  for (const p of order) {
    try {
      return await call[p](messages);
    } catch (e) {
      last = e;
      if (p !== order[order.length - 1]) console.error('[write-spec] ' + String(e.message).slice(0, 200) + ' — trying the other provider');
    }
  }
  throw last;
}

function parseJSONLoose(text) {
  const t = String(text).replace(/```json|```/g, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  return JSON.parse(t.slice(a, b + 1));
}

// A fresh generation never resends an earlier spec (a longform spec + the instructions is
// over Groq's free-tier 8000 tokens/request). lessons = short notes on what made the last
// spec fail as a whole (too short, unparseable ...), so the rewrite avoids it.
async function generate(topic, lessons) {
  const user = [
    waveNote ? 'TREND CONTEXT:\n' + waveNote + '\nHook rule for waves: ride the attention, teach the evergreen machine underneath.' : '',
    lessons ? 'A previous attempt at this topic was rejected for these reasons — avoid them:\n' + lessons : '',
    brief ? 'EDITORIAL BRIEF (follow it):\n' + brief : '',
    'TOPIC: ' + topic,
    'TARGET: ' + (longform ? 'longform YouTube episode' : 'short demo episode')
  ].filter(Boolean).join('\n\n');
  return callLLM([
    { role: 'system', content: 'You are a senior engineer + YouTube scriptwriter for a diagram-animation channel.\n' + STYLE_RULES + '\n' + UNIVERSE_PROMPT + '\n' + SCHEMA_RULES + '\n' + FEWSHOT },
    { role: 'user', content: user }
  ], { whole: true });
}

function runCheck(s) {
  fs.writeFileSync(specPath, JSON.stringify(s, null, 2));
  const chk = spawnSync('node', ['check-spec.mjs', specPath], { encoding: 'utf8', shell: process.platform === 'win32' });
  return { ok: chk.status === 0, out: (chk.stderr || '') + (chk.stdout || ''), stdout: chk.stdout || '' };
}

// ---------- main: up to 3 fresh generations; each gets up to 3 targeted repair rounds.
// Longform specs that still fail fall back to chapter-by-chapter writing (chapter-spec.mjs);
// SPEC_MODE=chapters goes there directly.
const GENERATIONS = 3;
const REPAIR_ROUNDS = 3;
const CHAPTER_ROUNDS = 2;   // chapter mode: rewrite the chapters a pacing/scene error points at, twice at most
const specPath = outArg || path.join('specs', `${today}-${slug(topic)}.json`);
const specId = path.basename(specPath, '.json');
const SYSTEM = 'You are a senior engineer + YouTube scriptwriter for a diagram-animation channel.\n' + STYLE_RULES + '\n' + UNIVERSE_PROMPT;
// chapter requests need the element field lists, but not the whole-spec shape around them:
// cut the statuses … compares lines out of SCHEMA_RULES (hook/badges/headlines come from the outline)
const ELEMENT_SHAPES = (() => {
  const ls = SCHEMA_RULES.split(/\r?\n/);
  const from = ls.findIndex((l) => l.trimStart().startsWith('"statuses"'));
  const panels = ls.findIndex((l) => l.trimStart().startsWith('"panels"'));
  const to = ls.findIndex((l) => l.trimStart().startsWith('"takeaways"'));
  return 'ELEMENT SHAPES (exact fields):\n' + [ls[from], ...ls.slice(panels, to)].join('\n');
})();
let spec = null;
let lessons = '';

function prepare(cand) {
  // the id names the rendered video file — never trust the model's (it wrote "2026-12-08-how-ssh-works")
  cand.id = specId;
  // the visual-quality rules (coverage, balance, headline band, title fit, collisions, no code in
  // the narration) are errors from layoutVersion 2 on; older specs only get warnings (check-spec.mjs)
  cand.layoutVersion = 2;
  cand.voice = cand.voice || 'gemini:Charon';
  cand.rate = cand.rate || '+0%';
  if (waveNote) cand.waveNote = waveNote;
  // auto-layout: panels/compares/counters without x,y get placed and sized, from/to edges get
  // their path and label spot (layout.mjs); elements with explicit coordinates stay as written
  return layoutSpec(cand);
}

// check → (extend | targeted repair) → check …  Returns { spec } when it passes, else
// { lessons, global } with the whole-spec problems that patches cannot fix.
async function settle(cand) {
  for (let round = 0; ; round++) {
    const chk = runCheck(cand);
    if (chk.ok) { console.log(chk.stdout.trim()); return { spec: cand }; }
    const { targeted, global } = parseCheckErrors(chk.out);
    const { shortfall, other } = splitGlobal(global);
    console.error('[write-spec] check failed:\n' + chk.out.trim().split(/\r?\n/).filter((l) => l.includes('ERROR')).slice(0, 12).join('\n'));
    const tooShortToExtend = shortfall && shortfall.min - shortfall.est > MAX_EXTEND_SEC;
    if (other.length || tooShortToExtend || (!targeted.size && !shortfall)) {
      // whole-spec problem (structure, or far too short): patches cannot fix it → rewrite
      console.error('[write-spec] not repairable in place — next attempt rewrites the spec');
      return { cand, global, lessons: (global.length ? global : ['check-spec failed']).map((m) => '- ' + m).join('\n').slice(0, 1500) };
    }
    if (round >= REPAIR_ROUNDS) {
      console.error('[write-spec] repairs exhausted — next attempt rewrites the spec');
      return { cand, global, lessons: '- errors that in-place repairs could not fix: ' + [...targeted.keys(), ...(shortfall ? ['too short'] : [])].join(', ') };
    }
    // too short (but close): append sentences to existing beats — indices and atWords stay valid
    if (shortfall) {
      const words = wordsNeeded(cand, shortfall);
      process.stdout.write(`[write-spec] extend ${round + 1}/${REPAIR_ROUNDS}: ~${shortfall.est}s of ${shortfall.min}s → adding ~${words} words\n`);
      try {
        const x = applyExtend(cand, parseJSONLoose(await callLLM(buildExtendPrompt(cand, words))));
        console.error(`[write-spec] extend: +${x.added} words on ${x.used.length} beats`);
        cand = x.spec;
      } catch (e) {
        console.error('[write-spec] extend reply unusable: ' + String(e.message).slice(0, 160));
      }
    }
    // auto-laid items: position/size/timing errors are fixed here and the layout re-run — no
    // model call (the model would only guess numbers the layout overwrites)
    let rest = targeted;
    if (targeted.size) {
      const a = autoRepair(cand, targeted);
      if (a.fixed.length) {
        console.error(`[write-spec] auto-layout repair: ${a.fixed.join(', ')} (no model call)`);
        cand = layoutSpec(a.spec);
      }
      rest = a.targeted;
    }
    if (rest.size) {
      const keys = [...rest.keys()];
      process.stdout.write(`[write-spec] targeted repair ${round + 1}/${REPAIR_ROUNDS}: ${keys.join(', ')}\n`);
      try {
        const r = applyRepair(cand, keys, parseJSONLoose(await callLLM(buildRepairPrompt(cand, rest))));
        console.error(`[write-spec] repair: fixed ${r.applied.length}, dropped ${r.dropped.length}${r.dropped.length ? ' (' + r.dropped.join(', ') + ')' : ''}, ignored ${r.ignored.length}`);
        // a repaired item without coordinates is placed by the layout like any other
        cand = layoutSpec(r.spec);
      } catch (e) {
        // counts as a round; the check above reruns on the unchanged items
        console.error('[write-spec] repair reply unusable: ' + String(e.message).slice(0, 160));
      }
    }
  }
}

// one chapter, up to 3 tries (a reply with the wrong sentence count or bad JSON is retried)
async function writeChapter(outline, k, prevTail, chLessons) {
  let note = chLessons || '';
  for (let i = 0; i < 3; i++) {
    try {
      const raw = await callLLM(buildChapterMessages({ system: SYSTEM + '\n' + ELEMENT_SHAPES, topic, outline, k, prevTail, brief, lessons: note }));
      return validateChapter(parseJSONLoose(raw), outline.chapters[k].beats);
    } catch (e) {
      note = (chLessons ? chLessons + '\n' : '') + '- ' + String(e.message).slice(0, 160);
      console.error(`[write-spec] chapter ${k + 1} try ${i + 1} unusable: ${String(e.message).slice(0, 160)}`);
    }
  }
  throw new Error(`chapter ${k + 1} failed 3 times`);
}

async function chapterMode(prevLessons) {
  process.stdout.write('[write-spec] chapter mode: outline first, then one request per chapter\n');
  let outline;
  for (let i = 0; i < 3 && !outline; i++) {
    try {
      outline = validateOutline(parseJSONLoose(await callLLM(buildOutlineMessages({ system: SYSTEM, topic, beatTarget: BEAT_TARGET, waveNote, brief, lessons: prevLessons }))));
    } catch (e) {
      console.error(`[write-spec] outline try ${i + 1} unusable: ${String(e.message).slice(0, 160)}`);
    }
  }
  if (!outline) return null;
  const total = outline.chapters.reduce((s, c) => s + c.beats, 0);
  process.stdout.write(`[write-spec] outline: ${outline.chapters.length} chapters, ${total} beats — ${outline.chapters.map((c) => c.label + ' ' + c.beats).join(' · ')}\n`);
  const chapters = [];
  for (let k = 0; k < outline.chapters.length; k++) {
    chapters[k] = await writeChapter(outline, k, k ? chapters[k - 1].beats.at(-1) : '');
    process.stdout.write(`[write-spec] chapter ${k + 1}/${outline.chapters.length} "${outline.chapters[k].label}": ${chapters[k].beats.length} beats, ${(chapters[k].panels || []).length} panels\n`);
  }
  for (let round = 0; ; round++) {
    const r = await settle(prepare(mergeChapters(outline, chapters, { id: specId, longform })));
    if (r.spec) return r.spec;
    const redo = chaptersForErrors(r.cand, r.global || []);
    const rest = (r.global || []).filter((m) => !/^(scene "|pacing:)/.test(m));
    if (!redo.length || rest.length || round >= CHAPTER_ROUNDS) {
      console.error('[write-spec] chapter mode: errors are not chapter-local (or rounds used up) — giving up');
      return null;
    }
    for (const k of redo) {
      process.stdout.write(`[write-spec] rewriting chapter ${k + 1} "${outline.chapters[k].label}" (pacing/scene)\n`);
      const why = (r.global || []).filter((m) => /^(scene "|pacing:)/.test(m) && chaptersForErrors(r.cand, [m]).includes(k)).map((m) => '- ' + m).join('\n').slice(0, 800);
      chapters[k] = await writeChapter(outline, k, k ? chapters[k - 1].beats.at(-1) : '', why);
    }
  }
}

const chaptersOnly = (process.env.SPEC_MODE || '').trim().toLowerCase() === 'chapters';
for (let attempt = 0; attempt < GENERATIONS && !spec && !chaptersOnly; attempt++) {
  process.stdout.write(`[write-spec] generating (attempt ${attempt + 1})...\n`);
  let raw, cand;
  try {
    raw = await generate(topic, lessons);
  } catch (e) {
    // a provider/API failure is not the model's fault — don't turn it into a "lesson"
    console.error('[write-spec] model call failed: ' + String(e.message).slice(0, 300));
    continue;
  }
  try {
    cand = parseJSONLoose(raw);
  } catch (e) {
    lessons = '- The reply was not complete valid JSON (' + String(e.message).slice(0, 80) + ', ' + String(raw || '').length
      + ' chars). Reply with minified JSON only, and keep it compact so it finishes.';
    console.error('[write-spec] ' + lessons.slice(2));
    continue;
  }
  const r = await settle(prepare(cand));
  if (r.spec) spec = r.spec;
  else lessons = r.lessons;
}
if (!spec && longform && (chaptersOnly || process.env.SPEC_CHAPTER_FALLBACK !== '0')) {
  try {
    spec = await chapterMode(lessons);
  } catch (e) {
    console.error('[write-spec] chapter mode failed: ' + String(e.message).slice(0, 300));
  }
}
if (!spec) { console.error('[write-spec] spec still failing after retries'); process.exit(1); }

// Voice polish: check-spec's voice lint (AI-script tells) only warns. One targeted rewrite of
// the flagged beats/takeaways; the result is kept only when it still passes every check AND has
// fewer voice warnings — otherwise the passing spec stays as it was. Never blocks an episode.
async function polishVoice(s) {
  const issues = parseVoiceWarnings(runCheck(s).out);
  if (!issues.size || process.env.SPEC_VOICE_POLISH === '0') return s;
  process.stdout.write(`[write-spec] voice polish: ${[...issues.keys()].join(', ')}\n`);
  try {
    const r = applyRepair(s, [...issues.keys()], parseJSONLoose(await callLLM(buildRepairPrompt(s, issues))));
    const cand = layoutSpec(r.spec);
    const after = runCheck(cand);
    const left = parseVoiceWarnings(after.out).size;
    if (after.ok && left < issues.size) {
      console.error(`[write-spec] voice polish: ${issues.size} → ${left} flagged item(s)`);
      return cand;
    }
    console.error(`[write-spec] voice polish not kept (${after.ok ? left + ' still flagged' : 'it broke the check'}) — keeping the passing spec`);
  } catch (e) {
    console.error('[write-spec] voice polish skipped: ' + String(e.message).slice(0, 160));
  }
  runCheck(s); // runCheck writes the spec file: put the passing version back
  return s;
}
spec = await polishVoice(spec);

// register in the ledger (publish-diagram picks status:"new")
const INDEX = path.join('specs', 'index.json');
const idx = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
const existing = idx.specs.find((s) => s.file === specPath.replace(/\\/g, '/').replace(/^specs\//, 'specs/'));
if (existing) {
  // same file rewritten (e.g. a same-day retry after a too-short render): it is a NEW spec
  // now — reopen the ledger entry, or publish-diagram would never pick the rewrite
  existing.status = 'new';
  existing.longform = spec.longform === true;
  existing.generated = new Date().toISOString();
  delete existing.claimedAt;
  delete existing.rendered;
  idx.updated = new Date().toISOString();
  fs.writeFileSync(INDEX, JSON.stringify(idx, null, 2));
} else {
  idx.specs.unshift({
    file: specPath.replace(/\\/g, '/'),
    topic,
    status: 'new',
    longform: spec.longform === true,
    generated: new Date().toISOString()
  });
  idx.updated = new Date().toISOString();
  fs.writeFileSync(INDEX, JSON.stringify(idx, null, 2));
}
console.log(`[write-spec] DONE ${specPath} — "${spec.title}" (${(spec.beats || []).length} beats, longform=${spec.longform === true})`);
