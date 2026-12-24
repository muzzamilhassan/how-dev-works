// Upload extras built from a rendered diagram episode (publish-diagram.mjs, after make.mjs):
//   <outDir>/<id>-description.txt   description with chapters   (tools/episode-description.mjs)
//   <outDir>/<id>.en.srt            exact-narration captions     (tools/episode-captions.mjs)
//   <outDir>/<id>-thumb.png         episode-still thumbnail      (tools/episode-thumbnail.mjs)
// Never throws: a piece that fails is logged and left null, and the caller falls back
// (fixed description / no caption track / stock-photo poster).
import fs from 'fs';
import path from 'path';
import { loadTimeline, videoEndMs } from './episode-timeline.mjs';
import { buildDescription, chapterMarks } from './episode-description.mjs';
import { buildSrt } from './episode-captions.mjs';
import { renderEpisodeThumbnail } from './episode-thumbnail.mjs';

export const MAX_THUMB_BYTES = 2 * 1024 * 1024; // thumbnails.set limit

// renderDir = the tech-render folder (holds props.json from the render); durSec = the
// rendered video's length (ffprobe) — chapters must end 10 s before it.
export function buildEpisodeAssets(spec, {
  title, tags = [], durSec = 0, renderDir = 'tech-render', outDir = path.join(renderDir, 'out'),
  log = console.log, thumbnail = true, render = renderEpisodeThumbnail,
} = {}) {
  const assets = { description: null, descFile: null, srtFile: null, thumbFile: null, chapters: 0, cues: 0 };
  fs.mkdirSync(outDir, { recursive: true });
  let timeline = null;
  try {
    timeline = loadTimeline(renderDir, spec);
    log(`Timeline: ${timeline.beats.length} beats from ${path.join(renderDir, timeline.source)}`);
  } catch (e) {
    log('WARN no beat timeline (' + String(e.message || e).slice(0, 120) + ') — description without chapters, no captions, poster thumbnail');
  }
  const endMs = durSec > 0 ? durSec * 1000 : (timeline ? videoEndMs(spec, timeline.totalMs) : 0);
  try {
    assets.description = buildDescription({ spec, beats: timeline?.beats || [], endMs, tags });
    assets.descFile = path.join(outDir, spec.id + '-description.txt');
    fs.writeFileSync(assets.descFile, assets.description);
    assets.chapters = timeline ? chapterMarks(spec, timeline.beats, endMs).length : 0;
    log(`Description: ${assets.descFile} (${Buffer.byteLength(assets.description, 'utf8')} bytes, ${assets.chapters ? assets.chapters + ' chapters' : 'no chapter list'})`);
  } catch (e) {
    assets.description = null;
    log('WARN description builder failed (fixed description used): ' + String(e.message || e).slice(0, 140));
  }
  if (!timeline) return assets;
  try {
    const srt = buildSrt({ spec, beats: timeline.beats });
    assets.srtFile = path.join(outDir, spec.id + '.en.srt');
    fs.writeFileSync(assets.srtFile, srt);
    assets.cues = srt.trim() ? srt.trim().split(/\n\n/).length : 0;
    log(`Captions: ${assets.srtFile} (${assets.cues} cues)`);
  } catch (e) {
    assets.srtFile = null;
    log('WARN caption builder failed (no captions): ' + String(e.message || e).slice(0, 140));
  }
  if (!thumbnail) return assets;
  try {
    const t = render({ spec, timeline, title: title || spec.title, out: path.join(outDir, spec.id + '-thumb.png') });
    if (t.ok && fs.statSync(t.file).size <= MAX_THUMB_BYTES) {
      assets.thumbFile = t.file;
      log(`Thumbnail: ${t.file} (episode still: beat ${t.plan.beat}, frame ${t.plan.frame}, "${t.plan.lines.join(' ')}")`);
    } else {
      log('WARN episode thumbnail not rendered (poster fallback): ' + (t.ok ? 'file over 2 MB' : String(t.error).slice(-200)));
    }
  } catch (e) {
    log('WARN episode thumbnail failed (poster fallback): ' + String(e.message || e).slice(0, 140));
  }
  return assets;
}
