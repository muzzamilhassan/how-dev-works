// refill-short-ideas: new ideas are appended with the next ids; topics already listed or uploaded
// (in any spelling) are dropped; "X vs Y" becomes a comparison.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeIdeas } from '../tech-render/refill-short-ideas.mjs';

test('refill: next ids, no duplicates of listed or uploaded topics, vs = compare', () => {
  const doc = { ideas: [{ id: 'cs-07', topic: 'What a Deadlock Is', status: 'used' }, { id: 'cmp-03', topic: 'REST vs gRPC', kind: 'compare', status: 'new' }] };
  const added = mergeIdeas(doc, [
    { topic: 'what a deadlock is!', kind: 'concept' },            // already listed (other spelling)
    { topic: 'How HTTPS Keeps Secrets', kind: 'concept' },        // already uploaded
    { topic: 'Redis vs Memcached', kind: 'concept' },             // "vs" → compare
    { topic: 'How a CDN Picks a Server', kind: 'concept' },
    { topic: '', kind: 'concept' },
  ], [{ title: 'How HTTPS Keeps Secrets' }]);
  assert.equal(added, 2);
  const fresh = doc.ideas.slice(2);
  assert.deepEqual(fresh.map((i) => [i.id, i.kind ?? 'concept', i.status]), [['cmp-04', 'compare', 'new'], ['cs-08', 'concept', 'new']]);
});
