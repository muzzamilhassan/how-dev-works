import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setShortThumbnail } from './short-thumbnail.mjs';

const cover = () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cover-')), 'c.jpg');
  fs.writeFileSync(f, Buffer.alloc(2048));
  return f;
};
const fakeYT = (statuses, setErr) => {
  const calls = { list: 0, set: 0 };
  return {
    calls,
    videos: { list: async () => ({ data: { items: [{ processingDetails: { processingStatus: statuses[Math.min(calls.list++, statuses.length - 1)] } }] } }) },
    thumbnails: { set: async () => { calls.set++; if (setErr) throw new Error(setErr); } },
  };
};
const opts = { everyMs: 10, waitMs: 50, sleep: async () => {} };

test('short thumbnail: waits for processing to succeed, then sets the cover once', async () => {
  const yt = fakeYT(['processing', 'processing', 'succeeded']);
  const r = await setShortThumbnail(yt, 'vid', cover(), opts);
  assert.deepEqual(r, { ok: true });
  assert.equal(yt.calls.list, 3);
  assert.equal(yt.calls.set, 1);
});

test('short thumbnail: never throws — 403, failed processing, timeout and a missing file all return ok:false', async () => {
  const denied = await setShortThumbnail(fakeYT(['succeeded'], 'Forbidden (403)'), 'vid', cover(), opts);
  assert.equal(denied.ok, false);
  assert.match(denied.why, /403/);
  assert.deepEqual(await setShortThumbnail(fakeYT(['failed']), 'vid', cover(), opts), { ok: false, why: 'processing failed' });
  const slow = fakeYT(['processing']);
  assert.equal((await setShortThumbnail(slow, 'vid', cover(), opts)).ok, false);
  assert.equal(slow.calls.set, 0);
  assert.deepEqual(await setShortThumbnail(fakeYT(['succeeded']), 'vid', '/nope.jpg', opts), { ok: false, why: 'no cover file' });
});
