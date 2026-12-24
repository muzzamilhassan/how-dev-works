// Check GEMINI_API_KEY works for the model tech-render/write-spec.mjs uses — one tiny request.
// Runs on GitHub via the "Verify YouTube token" workflow. Never prints the key (sent as a
// header, not in the URL).
//   GEMINI_API_KEY (repo secret), GEMINI_MODEL (optional, same default as write-spec)
const key = (process.env.GEMINI_API_KEY || '').trim();
const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const API = 'https://generativelanguage.googleapis.com/v1beta';
const headers = { 'x-goog-api-key': key, 'Content-Type': 'application/json' };
if (!key) {
  console.error('FAIL: GEMINI_API_KEY is not set for this run (add it under Settings → Secrets → Actions)');
  process.exit(1);
}
try {
  const r = await fetch(`${API}/models/${model}:generateContent`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'Reply with exactly: OK' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 1024 },
    }),
    signal: AbortSignal.timeout(60000),
  });
  const text = await r.text();
  if (!r.ok) {
    console.error(`FAIL: Gemini HTTP ${r.status} for model ${model}: ${text.slice(0, 300)}`);
    if (r.status === 400 || r.status === 401 || r.status === 403)
      console.error('HINT: the key is wrong, revoked or not enabled for the Gemini API — make a new one at aistudio.google.com/apikey and update the secret.');
    if (r.status === 404) {
      // the key is fine but the model is gone: list what this key can use
      const m = await fetch(`${API}/models?pageSize=200`, { headers, signal: AbortSignal.timeout(30000) });
      const ids = m.ok
        ? ((await m.json()).models || [])
          .filter((x) => (x.supportedGenerationMethods || []).includes('generateContent'))
          .map((x) => `${x.name.replace('models/', '')} (max out ${x.outputTokenLimit ?? '?'})`).sort()
        : [];
      console.error('KEY OK, MODEL GONE. Models this key can use:\n  ' + (ids.join('\n  ') || '(list failed: HTTP ' + m.status + ')'));
    }
    process.exit(1);
  }
  const body = JSON.parse(text);
  const reply = (body.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text).join('').trim();
  console.log(`OK: Gemini key works · model ${model} replied "${reply}" (finish ${body.candidates?.[0]?.finishReason ?? '?'})`);

  // size: write-spec asks for maxOutputTokens 65536 — confirm the model allows that much
  const info = await fetch(`${API}/models/${model}`, { headers, signal: AbortSignal.timeout(30000) });
  if (info.ok) {
    const j = await info.json();
    const out = j.outputTokenLimit ?? 0;
    console.log(`SIZE ${out >= 65536 ? 'OK' : 'TOO SMALL'}: ${model} takes ${j.inputTokenLimit ?? '?'} input / ${out || '?'} output tokens (write-spec asks for up to 65536 out)`);
  } else console.log(`SIZE ?: model info HTTP ${info.status}`);
} catch (e) {
  console.error('FAIL: ' + String(e?.message || e).slice(0, 200));
  process.exit(1);
}
