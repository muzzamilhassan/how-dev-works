// CI smoke render: ONE still frame of a spec through the real Remotion component —
// no TTS, no ffmpeg. Fake but plausible beat timings stand in for tts-durations.json
// (same props shape make.mjs writes), then `remotion still` renders a frame and the
// PNG is checked for being a real picture (not blank / one flat colour).
//
//   node scripts/smoke-still.mjs [spec.json] [--frame=N] [--out=out/smoke/still.png]
//
// Run from tech-render/. Default spec: ../test/fixtures/spec-scene.json.
// Exit 0 = rendered and non-blank; anything else fails the CI job.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { spawnSync } from 'child_process';

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const specFile = args.find((a) => !a.startsWith('--')) || '../test/fixtures/spec-scene.json';
const out = flag('out') || 'out/smoke/still.png';

const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
if (!Array.isArray(spec.beats) || !spec.beats.length) throw new Error(`${specFile}: no beats`);
const fps = spec.fps || 30;

// fake TTS: ~330 ms per word (edge-tts at +6% is close), words evenly spaced
const MS_PER_WORD = 330;
let t = spec.leadMs ?? 300;
const beats = spec.beats.map((b, i) => {
  const tokens = String(b.text || '').split(/\s+/).filter(Boolean);
  const words = tokens.map((w, k) => ({ w, s: k * MS_PER_WORD, d: MS_PER_WORD - 40 }));
  const ms = Math.max(tokens.length, 1) * MS_PER_WORD;
  const o = { i, startMs: t, ms, words };
  t += ms + (spec.gapMs ?? 350);
  return o;
});
const totalMs = t;

// default frame: 1 s into the beat ~60% through the episode — panels, edges and
// captions are on screen there for any real spec
const pick = beats[Math.min(beats.length - 1, Math.floor(beats.length * 0.6))];
const totalFrames = Math.ceil(((totalMs + (spec.tailMs ?? 900)) / 1000) * fps);
const frame = Math.min(totalFrames - 1, Number(flag('frame') ?? Math.round(((pick.startMs + 1000) / 1000) * fps)));

fs.mkdirSync(path.dirname(out), { recursive: true });
const propsFile = path.join(path.dirname(out), 'props.json');
fs.writeFileSync(propsFile, JSON.stringify({ spec, beats, totalMs, fps }, null, 2));
fs.rmSync(out, { force: true });
console.log(`[smoke] ${specFile}: ${beats.length} beats, ${(totalMs / 1000).toFixed(1)}s, frame ${frame}/${totalFrames}`);

const r = spawnSync('npx', [
  'remotion', 'still', 'remotion/index.ts', 'DiagramExplainer', out,
  `--props=${propsFile}`, `--frame=${frame}`, '--image-format=png', '--timeout=120000',
], { stdio: 'inherit', shell: process.platform === 'win32' });
if (r.status !== 0) fail(`remotion still exited ${r.status}`);
if (!fs.existsSync(out)) fail(`no PNG at ${out}`);

const size = fs.statSync(out).size;
const { width, height, px, channels } = decodePng(fs.readFileSync(out));
// colour histogram over a grid sample (every 4th pixel each way)
const counts = new Map();
let n = 0;
for (let y = 0; y < height; y += 4) {
  for (let x = 0; x < width; x += 4) {
    const o = (y * width + x) * channels;
    const key = (px[o] << 16) | (px[o + 1] << 8) | px[o + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
    n++;
  }
}
const dominant = Math.max(...counts.values()) / n;
console.log(`[smoke] ${out}: ${width}x${height}, ${(size / 1024).toFixed(0)} KB, ` +
  `${counts.size} distinct colours sampled, dominant colour ${(dominant * 100).toFixed(1)}%`);
if (width !== 1920 || height !== 1080) fail(`expected 1920x1080, got ${width}x${height}`);
if (size < 20 * 1024) fail(`PNG only ${size} bytes — looks blank`);
if (counts.size < 32) fail(`only ${counts.size} distinct colours — looks blank`);
if (dominant > 0.98) fail(`one colour covers ${(dominant * 100).toFixed(1)}% of the frame — looks blank`);
console.log('[smoke] OK');

function fail(msg) {
  console.error(`[smoke] FAILED: ${msg}`);
  process.exit(1);
}

// minimal PNG decoder: 8-bit RGB/RGBA, non-interlaced (what Chrome screenshots are)
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) fail('not a PNG');
  let pos = 8;
  let width, height, depth, type, interlace;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const kind = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      depth = data[8]; type = data[9]; interlace = data[12];
    } else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8 || (type !== 2 && type !== 6) || interlace !== 0) {
    fail(`unsupported PNG (depth ${depth}, colour type ${type}, interlace ${interlace})`);
  }
  const channels = type === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[row + x - channels] : 0;
      const b = y > 0 ? px[row - stride + x] : 0;
      const c = x >= channels && y > 0 ? px[row - stride + x - channels] : 0;
      let v = src[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[row + x] = v & 0xff;
    }
  }
  return { width, height, px, channels };
}
