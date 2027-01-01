// Word sync (tech-render/src/shots/anchor.ts): keys without atWord land on the word that names
// the change; objects are "mentioned" by their names; spoken numbers parse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorKeys, mentions, numberAt } from '../tech-render/src/shots/anchor.ts';

const objects = [
  { id: 'db', type: 'server', label: 'PostgreSQL' },
  { id: 'orders', type: 'table', tabs: ['orders', 'table'], columns: ['id'], rows: [['1']] },
  { id: 'time', type: 'metric', label: 'query time', unit: 'ms', value: 2 },
  { id: 'count', type: 'counter', value: 0, unit: 'rows scanned' },
];
const words = (t) => t.split(' ');
const anchor = (key, text) => anchorKeys(objects, [key], () => words(text))[0].atWord;

test('anchor: a move lands on the word that names the object', () => {
  assert.equal(anchor({ beat: 0, id: 'db', at: 'right' }, 'Your query now reaches Postgres over the network'), 4);
  assert.equal(anchor({ beat: 0, id: 'orders', at: 'full' }, 'Here is the orders table with ten rows'), 3);
});

test('anchor: a value lands on the number closest to it, in digits or words', () => {
  assert.equal(anchor({ beat: 0, id: 'time', value: 8200 }, 'That same page now takes over eight thousand milliseconds'), 6);
  assert.equal(anchor({ beat: 0, id: 'count', value: 100000 }, 'It reads ten rows then 100,000 more'), 5);
  assert.equal(anchor({ beat: 0, id: 'count', value: 1 }, 'It reads the very first tuple'), 4);
});

test('anchor: actions land on their verbs; no cue → moves at the start, actions a third in', () => {
  assert.equal(anchor({ beat: 0, id: 'orders', scan: true }, 'The engine reads every row one by one'), 2);
  assert.equal(anchor({ beat: 0, id: 'db', state: 'bad' }, 'All of that work was thrown away'), 5);
  assert.equal(anchor({ beat: 0, id: 'db', at: 'left' }, 'Nothing here names it at all today'), 0);
  assert.equal(anchor({ beat: 0, id: 'orders', focus: 0 }, 'Nothing here helps at all today, sadly'), 2);
  assert.equal(anchor({ beat: 0, id: 'db', at: 'right', atWord: 6 }, 'Postgres is named but the writer chose word six'), 6);
});

test('anchor: mentions find every word naming an object; numbers parse', () => {
  assert.deepEqual(mentions(objects[0], words('The database engine and PostgreSQL agree')), [1, 2, 4]);
  assert.deepEqual(mentions(objects[1], words('Every order in the orders table')), [1, 4, 5]);
  assert.equal(numberAt(words('one hundred thousand rows'), 0), 100000);
  assert.equal(numberAt(words('Ninety-nine percent'), 0), 99);
  assert.equal(numberAt(['4,096'], 0), 4096);
  assert.equal(numberAt(['rows'], 0), null);
});
