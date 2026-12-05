import assert from 'node:assert/strict';
import test from 'node:test';

import { estimateWordProgress } from '../src/features/quranlab/feedback/progress.ts';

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
