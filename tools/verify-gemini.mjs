// Check GEMINI_API_KEY works for the models tech-render/write-spec.mjs tries — one tiny
// request each. Runs on GitHub via the "Verify YouTube token" workflow. Never prints the key
// (sent as a header, not in the URL). Passes when at least one model answers.
//   GEMINI_API_KEY (repo secret), GEMINI_MODEL (optional: probe only that one)
const key = (process.env.GEMINI_API_KEY || '').trim();
// same order as GEMINI_MODELS in tech-render/write-spec.mjs — keep in step
const MODELS = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
const API = 'https://generativelanguage.googleapis.com/v1beta';
const headers = { 'x-goog-api-key': key, 'Content-Type': 'application/json' };
if (!key) {
  console.error('FAIL: GEMINI_API_KEY is not set for this run (add it under Settings → Secrets → Actions)');
  process.exit(1);
}

async function probe(model) {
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
    const msg = (() => { try { return JSON.parse(text).error?.message || text; } catch { return text; } })();
    return { ok: false, status: r.status, msg: String(msg).replace(/\s+/g, ' ').slice(0, 220) };
  }
  const body = JSON.parse(text);
  const c = body.candidates?.[0];
  const reply = (c?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text).join('').trim();
  // the alias resolves to a concrete model: report which one actually answered
  return { ok: true, reply, finish: c?.finishReason, version: body.modelVersion };
}

try {
  let first = null;
  for (const model of MODELS) {
    const p = await probe(model);
    if (p.ok) {
      console.log(`OK: ${model}${p.version && p.version !== model ? ' (= ' + p.version + ')' : ''} replied "${p.reply}" (finish ${p.finish ?? '?'})`);
      first ??= model;
    } else {
      console.log(`NO: ${model} → HTTP ${p.status}: ${p.msg}`);
      if (p.status === 400 || p.status === 401 || p.status === 403)
        console.log('HINT: the key may be wrong, revoked or not enabled for the Gemini API — aistudio.google.com/apikey');
    }
  }
  if (!first) {
    console.error('FAIL: no Gemini model in the list answered — write-spec will fall back to Groq');
    process.exit(1);
  }
  console.log(`USING: write-spec will use ${first} (first in its list that answers)`);
} catch (e) {
  console.error('FAIL: ' + String(e?.message || e).slice(0, 200));
  process.exit(1);
}
