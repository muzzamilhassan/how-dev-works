// tools/update-video.mjs: the pure parts — which snippet gets sent to YouTube.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, parseTags, tagsLength } from '../tools/update-video.mjs';

const SNIPPET = {
  title: 'Why Is My Query Slow?',
  description: 'why is my phone charging very slow — explained in one calm, visual deep-dive.\n\nWHAT YOU GET\n• rest',
  tags: ['why is my phone very slow', 'how dev works'],
  categoryId: '27',
};

test('first line is replaced and the rest of the description is kept', () => {
  const out = applyEdits(SNIPPET, { firstLine: 'Why Is My Query Slow? — explained.' });
  assert.equal(out.description, 'Why Is My Query Slow? — explained.\n\nWHAT YOU GET\n• rest');
  assert.equal(out.title, SNIPPET.title);
  assert.deepEqual(out.tags, SNIPPET.tags);
});

test('blank fields are left alone; tags replace all tags', () => {
  const out = applyEdits(SNIPPET, { title: '', firstLine: '', tags: ['sql performance'] });
  assert.equal(out.description, SNIPPET.description);
  assert.deepEqual(out.tags, ['sql performance']);
  assert.equal(out.categoryId, '27');
});

test('parseTags trims, drops blanks and case-insensitive duplicates', () => {
  assert.deepEqual(parseTags(' sql , , SQL, slow sql query,'), ['sql', 'slow sql query']);
  assert.deepEqual(parseTags(''), []);
});

test('limits are enforced before anything is sent', () => {
  assert.throws(() => applyEdits(SNIPPET, { title: 'x'.repeat(101) }), /max 100/);
  assert.throws(() => applyEdits(SNIPPET, { title: 'a <b>' }), /< or >/);
  const many = Array.from({ length: 30 }, (_, i) => 'database query tag ' + i);
  assert.ok(tagsLength(many) > 500);
  assert.throws(() => applyEdits(SNIPPET, { tags: many }), /max 500/);
});
