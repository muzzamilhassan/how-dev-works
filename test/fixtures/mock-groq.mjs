// Preloaded with `node --import` by test/write-spec-loop.test.mjs: replaces fetch so
// write-spec.mjs talks to a scripted fake Groq (or Gemini, by URL). MOCK_DIR holds reply-1.txt, reply-2.txt ...
// (the model's message content for each call, in order); every request body is saved as
// request-N.json so the test can assert what was sent.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.MOCK_DIR;
let calls = 0;
globalThis.fetch = async (url, init) => {
  calls++;
  fs.writeFileSync(path.join(dir, `request-${calls}.json`), String(init?.body || ''));
  fs.writeFileSync(path.join(dir, `url-${calls}.txt`), String(url));
  // status-N.json = a scripted error response for call N: { "status": 404, "body": "..." }
  const status = path.join(dir, `status-${calls}.json`);
  if (fs.existsSync(status)) {
    const s = JSON.parse(fs.readFileSync(status, 'utf8'));
    return new Response(s.body, { status: s.status });
  }
  const file = path.join(dir, `reply-${calls}.txt`);
  const gemini = String(url).includes('generativelanguage.googleapis.com');
  const openaiShaped = String(url).includes('api.groq.com') || String(url).includes('api.cloudflare.com');
  if ((!openaiShaped && !gemini) || !fs.existsSync(file)) {
    return new Response(JSON.stringify({ error: { message: 'mock: no reply ' + calls } }), { status: 500 });
  }
  const content = fs.readFileSync(file, 'utf8');
  const reply = gemini
    ? { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: content }] } }] }
    : { choices: [{ finish_reason: 'stop', message: { content } }] };
  return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
};
globalThis.fetch.mock = true;   // write-spec's longPost uses fetch (not https) when it sees this
