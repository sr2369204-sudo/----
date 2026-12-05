import assert from 'node:assert/strict';
import test from 'node:test';

import {
  estimateWordProgress,
  estimateWordProgressFromCount,
  shouldFinishTakeAfterSpeech,
} from '../src/features/quranlab/feedback/progress.ts';

test('estimates the current word from settled word-boundary tokens', () => {
  const tokens = JSON.stringify([
    { id: 2 },
    { id: 31 },
    { id: 1 },
    { id: 6 },
    { id: 32 },
  ]);

  assert.equal(estimateWordProgress(tokens, 2, 4), 1);
  assert.equal(estimateWordProgress(tokens, 4, 4), 2);
});

test('does not report progress before any token is settled', () => {
  assert.equal(estimateWordProgress('[{\"id\":2}]', 0, 1), null);
});

test('keeps progress within the selected ayah', () => {
  const tokens = JSON.stringify([{ id: 1 }, { id: 1 }, { id: 1 }]);

  assert.equal(estimateWordProgress(tokens, 3, 2), 2);
});

test('ignores malformed tokens and invalid word counts', () => {
  assert.equal(estimateWordProgress('not-json', 1, 3), null);
  assert.equal(estimateWordProgress('[{\"id\":\"word\"}]', 1, 3), null);
  assert.equal(estimateWordProgress('[{\"id\":2}]', 1, 0), null);
});

test('follows the SDK word count as the reader place in the ayah', () => {
  assert.equal(estimateWordProgressFromCount(1, 5), 1);
  assert.equal(estimateWordProgressFromCount(3, 5), 3);
});

test('keeps the counted place within the selected ayah', () => {
  assert.equal(estimateWordProgressFromCount(9, 5), 5);
});

test('counts no place before a word is heard', () => {
  assert.equal(estimateWordProgressFromCount(0, 5), null);
  assert.equal(estimateWordProgressFromCount(2, 0), null);
  assert.equal(estimateWordProgressFromCount(undefined, 5), null);
});

test('does not end a take at an ayah pause before the selected passage is complete', () => {
  assert.equal(shouldFinishTakeAfterSpeech(true, 6, 12), false);
  assert.equal(shouldFinishTakeAfterSpeech(false, 12, 12), false);
});

test('ends automatically after speech stops and the selected passage is reached', () => {
  assert.equal(shouldFinishTakeAfterSpeech(true, 12, 12), true);
  assert.equal(shouldFinishTakeAfterSpeech(true, 13, 12), true);
  assert.equal(shouldFinishTakeAfterSpeech(true, 12, 0), false);
});
