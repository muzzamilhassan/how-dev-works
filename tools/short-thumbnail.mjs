// Custom thumbnail for a Short (best effort, never throws).
// YouTube applies a Short's custom thumbnail only after the video has finished processing
// (thumbnails.set docs: call it once processingDetails.processingStatus is "succeeded").
// Channels outside the Partner Program may still get 403 for Shorts thumbnails. That is
// fine: the Short's first frame is the same cover card (DiagramShort COVER_FRAMES), so the
// auto-picked thumbnail matches anyway.
import fs from 'fs';

export const MAX_THUMB_BYTES = 2 * 1024 * 1024;

export async function setShortThumbnail(youtube, videoId, file, {
  log = () => {}, waitMs = 10 * 60 * 1000, everyMs = 15000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  if (!file || !fs.existsSync(file)) return { ok: false, why: 'no cover file' };
  if (fs.statSync(file).size > MAX_THUMB_BYTES) return { ok: false, why: 'cover over 2 MB' };
  let status = 'unknown';
  for (let waited = 0; ; waited += everyMs) {
    try {
      const r = await youtube.videos.list({ part: ['processingDetails'], id: [videoId] });
      status = r?.data?.items?.[0]?.processingDetails?.processingStatus || 'unknown';
    } catch (e) {
      status = 'unknown (' + String(e?.message || e).slice(0, 60) + ')';
    }
    if (status === 'succeeded') break;
    if (status === 'failed' || status === 'terminated') return { ok: false, why: 'processing ' + status };
    if (waited >= waitMs) return { ok: false, why: 'still ' + status + ' after ' + Math.round(waitMs / 60000) + ' min' };
    await sleep(everyMs);
  }
  try {
    await youtube.thumbnails.set({ videoId, media: { body: fs.createReadStream(file) } });
    log('thumbnail: cover set on the Short');
    return { ok: true };
  } catch (e) {
    const why = String(e?.message || e).slice(0, 160);
    log('WARN thumbnail not set (the first frame is the same cover): ' + why);
    return { ok: false, why };
  }
}
