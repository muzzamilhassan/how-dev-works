// Preloaded with `node --import` by test/write-spec-loop.test.mjs: replaces fetch so
// write-spec.mjs talks to a scripted fake Groq. MOCK_DIR holds reply-1.txt, reply-2.txt ...
// (the model's message content for each call, in order); every request body is saved as
// request-N.json so the test can assert what was sent.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.MOCK_DIR;
let calls = 0;
globalThis.fetch = async (url, init) => {
  calls++;
  fs.writeFileSync(path.join(dir, `request-${calls}.json`), String(init?.body || ''));
  const file = path.join(dir, `reply-${calls}.txt`);
  if (!String(url).includes('api.groq.com') || !fs.existsSync(file)) {
    return new Response(JSON.stringify({ error: { message: 'mock: no reply ' + calls } }), { status: 500 });
  }
  const content = fs.readFileSync(file, 'utf8');
  return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
};
