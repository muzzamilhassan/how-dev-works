// tech-render/src/textFit.ts — card / status / caption fit rules of the diagram renderer.
// Pure TypeScript with erasable syntax only, imported directly (Node type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARD, captionPages, fitCard, monoWidth, sansBoldWidth, statusSize } from '../tech-render/src/textFit.ts';

test('a card wide enough for its text keeps the full sizes', () => {
  const f = fitCard({ title: 'TCP STREAM', sub: 'socket', icon: true, w: 420, h: 110 });
  assert.equal(f.titleFont, CARD.titleFont);
  assert.equal(f.subFont, CARD.subFont);
  assert.equal(f.subWrap, false);
});

test('an old narrow card shrinks its rows to fit instead of overflowing', () => {
  const p = { title: 'BYTEBURGER PROD', sub: 'api.byteburger.test:22', icon: true, w: 300, h: 105 };
  const f = fitCard(p);
  const room = p.w - 2 * CARD.padX - 2 * CARD.border;
  assert.ok(f.titleFont < CARD.titleFont);
  assert.ok(sansBoldWidth(p.title, f.titleFont, (CARD.titleTrack * f.titleFont) / CARD.titleFont) * CARD.safety <= room + 0.5);
  assert.ok((f.icon + f.iconGap + monoWidth(p.sub, f.subFont)) * CARD.safety <= room + 0.5);
});

test('a sub too long even at minScale wraps', () => {
  const f = fitCard({ title: 'X', sub: 'SHA256(V_C,V_S,I_C,I_S,K_S,X,Y,K) and a lot more text', w: 200, h: 200 });
  assert.equal(f.subWrap, true);
});

test('a card too short for its rows shrinks them to its height', () => {
  const tall = fitCard({ title: 'RECAP', sub: 'a\nb\nc\nd', w: 400, h: 200 });
  const short = fitCard({ title: 'RECAP', sub: 'a\nb\nc\nd', w: 400, h: 100 });
  assert.ok(short.subFont < tall.subFont);
});

test('status pill grows with its text', () => {
  assert.ok(statusSize('SIGNATURE VALID').w > statusSize('OK').w);
});

test('captions page so no page needs more than two lines', () => {
  const short = 'a short line'.split(' ');
  assert.deepEqual(captionPages(short), [0]);
  const long = Array.from({ length: 40 }, (_, i) => `word${i}`);
  const pages = captionPages(long);
  assert.ok(pages.length >= 2);
  assert.equal(pages[0], 0);
  for (let i = 1; i < pages.length; i++) assert.ok(pages[i] > pages[i - 1]);
});
