// Check the Cloudflare secrets work: the API token is valid and active, and the account can
// run Workers AI (one tiny request). Lists the Workers AI models the pipeline could use
// (text generation, text-to-speech, speech recognition). Never prints the token.
// Runs on GitHub via the "Verify YouTube token" workflow.
//   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (repo secrets)
const token = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
const account = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
const API = 'https://api.cloudflare.com/client/v4';
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
if (!token || !account) {
  console.error(`FAIL: missing ${!token ? 'CLOUDFLARE_API_TOKEN' : ''}${!token && !account ? ' and ' : ''}${!account ? 'CLOUDFLARE_ACCOUNT_ID' : ''} (Settings → Secrets → Actions)`);
  process.exit(1);
}
const get = async (path) => {
  const r = await fetch(API + path, { headers, signal: AbortSignal.timeout(30000) });
  let j = null;
  try { j = await r.json(); } catch { /* not json */ }
  return { status: r.status, ok: r.ok && j?.success !== false, j };
};
const errs = (j) => (j?.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ');

let failed = false;
try {
  // 1. token: user-owned tokens verify at /user/tokens/verify, account-owned at /accounts/{id}/tokens/verify
  let v = await get('/user/tokens/verify');
  let kind = 'user';
  if (!v.ok) { v = await get(`/accounts/${account}/tokens/verify`); kind = 'account'; }
  if (v.ok) console.log(`OK: token valid (${kind}-owned) · status ${v.j?.result?.status}${v.j?.result?.expires_on ? ' · expires ' + v.j.result.expires_on : ''}`);
  else { console.log(`NO: token verify failed — HTTP ${v.status}: ${errs(v.j) || 'no details'}`); failed = true; }

  // 2. account reachable with this token
  const a = await get(`/accounts/${account}`);
  if (a.ok) console.log(`OK: account reachable · "${a.j?.result?.name ?? '?'}"`);
  else console.log(`NO: account details — HTTP ${a.status}: ${errs(a.j) || 'no details'} (fine if the token is scoped to Workers AI only)`);

  // 3. Workers AI: one tiny generation
  const model = '@cf/meta/llama-3.1-8b-instruct';
  const r = await fetch(`${API}/accounts/${account}/ai/run/${model}`, {
    method: 'POST', headers,
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Reply with exactly: OK' }], max_tokens: 10 }),
    signal: AbortSignal.timeout(60000),
  });
  const rj = await r.json().catch(() => null);
  if (r.ok && rj?.success !== false) console.log(`OK: Workers AI works · ${model} replied "${String(rj?.result?.response ?? '').trim()}"`);
  else { console.log(`NO: Workers AI — HTTP ${r.status}: ${errs(rj) || JSON.stringify(rj).slice(0, 200)}`); failed = true; }

  // 3b. the spec-writer model through the OpenAI-compatible endpoint write-spec.mjs uses
  const specModel = process.env.CF_MODEL || '@cf/openai/gpt-oss-120b';
  const c = await fetch(`${API}/accounts/${account}/ai/v1/chat/completions`, {
    method: 'POST', headers,
    body: JSON.stringify({ model: specModel, messages: [{ role: 'system', content: 'Reply with minified JSON only.' }, { role: 'user', content: 'Return {"ok":true}' }], max_tokens: 2000, reasoning_effort: 'low' }),
    signal: AbortSignal.timeout(120000),
  });
  const ct = await c.text();
  let cj = null;
  try { cj = JSON.parse(ct); } catch { /* not json */ }
  const msg = cj?.choices?.[0]?.message;
  if (c.ok && msg) console.log(`OK: spec writer ${specModel} (chat/completions) replied ${JSON.stringify(String(msg.content ?? '').trim()).slice(0, 80)} · finish ${cj.choices[0].finish_reason} · usage ${JSON.stringify(cj.usage || {})}`);
  else { console.log(`NO: spec writer ${specModel} (chat/completions) — HTTP ${c.status}: ${ct.slice(0, 300)}`); failed = true; }

  // 4. what the pipeline could use
  const m = await get(`/accounts/${account}/ai/models/search?per_page=500`);
  if (m.ok) {
    const models = m.j?.result || [];
    const byTask = {};
    for (const x of models) (byTask[x.task?.name || '?'] ||= []).push(x.name);
    for (const task of ['Text Generation', 'Text-to-Speech', 'Automatic Speech Recognition', 'Text-to-Image']) {
      const names = (byTask[task] || []).sort();
      if (!names.length) continue;
      const show = task === 'Text Generation' ? names.filter((n) => /gpt-oss|llama-3\.3|llama-4|qwen|deepseek|mistral-small|gemma-3/i.test(n)) : names;
      console.log(`MODELS ${task} (${names.length}${show.length < names.length ? ', shown: larger ones' : ''}):\n  ` + show.join('\n  '));
    }
  } else console.log(`NO: model list — HTTP ${m.status}: ${errs(m.j) || 'no details'}`);
} catch (e) {
  console.error('FAIL: ' + String(e?.message || e).slice(0, 200));
  process.exit(1);
}
if (failed) process.exit(1);
