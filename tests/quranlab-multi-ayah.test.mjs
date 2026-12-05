import assert from 'node:assert/strict';
import test from 'node:test';

import {
  joinAyahUnits,
  joinedWordIndices,
  referenceWordCount,
  WORD_BAR,
} from '../src/features/quranlab/feedback/multi-ayah.ts';

test('joins the units of each ayah with one word bar at the join', () => {
  assert.deepEqual(joinAyahUnits([[2, 31, 1, 6], [9, 32]]), [2, 31, 1, 6, WORD_BAR, 9, 32]);
});

test('a single ayah keeps its own units untouched', () => {
  assert.deepEqual(joinAyahUnits([[2, 31, 1, 6]]), [2, 31, 1, 6]);
});

test('counts the words of a joined sequence from its bars', () => {
  assert.equal(referenceWordCount([2, 31, 1, 6]), 2);
  assert.equal(referenceWordCount([2, 31, 1, 6, WORD_BAR, 9, 32]), 3);
  assert.equal(referenceWordCount([]), 0);
});

test('marks the last word of every ayah but the last as a join word', () => {
  assert.deepEqual(joinedWordIndices([4, 3, 5]), [3, 6]);
  assert.deepEqual(joinedWordIndices([4]), []);
});
