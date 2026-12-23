// Check GROQ_API_KEY works for the model tech-render/write-spec.mjs uses — one tiny request.
// Runs on GitHub via the "Verify YouTube token" workflow. Never prints the key.
//   GROQ_API_KEY (repo secret), GROQ_MODEL (optional, same default as write-spec)
const key = (process.env.GROQ_API_KEY || '').trim();
const model = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
if (!key) {
  console.error('FAIL: GROQ_API_KEY is not set for this run (add it under Settings → Secrets → Actions)');
  process.exit(1);
}
try {
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with exactly: OK' }], max_tokens: 200, temperature: 0 }),
    signal: AbortSignal.timeout(30000),
  });
  const limits = ['requests', 'tokens'].map((k) => `${k}/limit=${r.headers.get('x-ratelimit-limit-' + k) ?? '?'}`).join(' ');
  const text = await r.text();
  if (!r.ok) {
    console.error(`FAIL: Groq HTTP ${r.status} for model ${model}: ${text.slice(0, 300)}`);
    if (r.status === 401) console.error('HINT: the key is wrong or revoked — make a new one at console.groq.com/keys and update the secret.');
    if (r.status === 404) {
      // the key is fine but the model is gone: list what this key can use
      const m = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(30000) });
      const ids = m.ok ? ((await m.json()).data || []).map((x) => `${x.id} (ctx ${x.context_window ?? '?'}, max out ${x.max_completion_tokens ?? '?'})`).sort() : [];
      console.error('KEY OK, MODEL GONE. Models this key can use:\n  ' + (ids.join('\n  ') || '(list failed: HTTP ' + m.status + ')'));
    }
    process.exit(1);
  }
  const reply = JSON.parse(text)?.choices?.[0]?.message?.content?.trim();
  console.log(`OK: Groq key works · model ${model} replied "${reply}" · rate limits: ${limits}`);

  // size probe: a longform spec request asks for max_tokens 16384 (write-spec.mjs). Groq counts
  // max_tokens against the tokens-per-minute limit and rejects an oversized request up front
  // (HTTP 413) without generating anything, so this is free.
  const p = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with exactly: OK' }], max_tokens: 16384, temperature: 0 }),
    signal: AbortSignal.timeout(60000),
  });
  const pt = await p.text();
  if (p.ok) console.log('SIZE OK: a full-size spec request (max_tokens 16384) is accepted');
  else console.log(`SIZE TOO BIG: a full-size spec request is refused — HTTP ${p.status}: ${pt.slice(0, 300)}`);
} catch (e) {
  console.error('FAIL: ' + String(e?.message || e).slice(0, 200));
  process.exit(1);
}
