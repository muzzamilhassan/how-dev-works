// Gemini TTS voice samples — read-only, for choosing a narrator.
//   GEMINI_API_KEY=... node tts/gemini-voices.mjs "Charon,Sadaltager,Iapetus,Achird" [outDir]
// Two voices per request (multi-speaker mode), so 8 voices cost 4 requests of the small free
// daily quota (~10/day reported). Each voice says its own name, then reads the same paragraph
// in a natural "engineer explaining to a friend" style. Writes <outDir>/<A>-<B>.wav (24 kHz).
import fs from 'fs';
import path from 'path';

const KEY = (process.env.GEMINI_API_KEY || '').trim();
if (!KEY) { console.error('GEMINI_API_KEY missing'); process.exit(1); }
const voices = (process.argv[2] || 'Charon,Sadaltager,Iapetus,Achird,Algieba,Rasalgethi,Sulafat,Kore').split(',').map((v) => v.trim()).filter(Boolean);
const outDir = process.argv[3] || 'out/gemini-voices';
fs.mkdirSync(outDir, { recursive: true });
const MODELS = (process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts').split(',');

const PARAGRAPH = 'Your app sends every query to one database. Then traffic grows, and you get a thousand reads every second. ' +
  'Most of them never change anything, but they still wait in line behind every write. ' +
  'So you keep copies of the database on other machines. One place to write, many places to read.';
const STYLE = 'Read this like a calm, friendly software engineer explaining something to a colleague: natural pace, warm, conversational, not like an announcer.';

function wav(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

let model = null;
async function speak(pair) {
  const text = STYLE + '\n' + pair.map((v) => `${v}: Hi, I'm ${v}. ${PARAGRAPH}`).join('\n');
  const speechConfig = pair.length === 2
    ? { multiSpeakerVoiceConfig: { speakerVoiceConfigs: pair.map((v) => ({ speaker: v, voiceConfig: { prebuiltVoiceConfig: { voiceName: v } } })) } }
    : { voiceConfig: { prebuiltVoiceConfig: { voiceName: pair[0] } } };
  const body = JSON.stringify({ contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig } });
  for (const m of model ? [model] : MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY }, body,
    });
    const t = await r.text();
    if (!r.ok) { console.log(`  ${m}: ${r.status} ${t.slice(0, 160).replace(/\s+/g, ' ')}`); if (r.status === 429) return false; continue; }
    const data = JSON.parse(t).candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
    if (!data) { console.log(`  ${m}: no audio in the reply`); continue; }
    model = m;
    const file = path.join(outDir, pair.join('-') + '.wav');
    const pcm = Buffer.from(data, 'base64');
    fs.writeFileSync(file, wav(pcm));
    console.log(`OK ${file} (${(pcm.length / 48000).toFixed(1)} s, model ${m})`);
    return true;
  }
  return false;
}

for (let i = 0; i < voices.length; i += 2) {
  const pair = voices.slice(i, i + 2);
  console.log('voices: ' + pair.join(' + '));
  const ok = await speak(pair);
  if (ok === false && !model) console.log('  (no model answered for this pair)');
  if (i + 2 < voices.length) await new Promise((r) => setTimeout(r, 25000)); // free tier: ~3 requests a minute
}
