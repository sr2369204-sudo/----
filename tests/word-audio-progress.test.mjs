import assert from 'node:assert/strict';
import test from 'node:test';

import {
  wordAudioPercent,
  wordAudioRatio,
} from '../src/features/reader/services/word-audio-progress.ts';

const TOTAL = 667;

test('the ring starts empty and ends full', () => {
  assert.equal(wordAudioRatio({ done: 0, total: TOTAL, failed: 0 }), 0);
  assert.equal(wordAudioPercent({ done: 0, total: TOTAL, failed: 0 }), 0);

  const done = { done: TOTAL, total: TOTAL, failed: 0 };
  assert.equal(wordAudioRatio(done), 1);
  assert.equal(wordAudioPercent(done), 100);
});

test('one word of the surah already shows a percent, not a frozen zero', () => {
  // 1/667 is 0.15%: it rounds to 0, which is exactly what made the card look stuck.
  const one = { done: 1, total: TOTAL, failed: 0 };
  assert.equal(wordAudioPercent(one), 1);
  assert.ok(wordAudioRatio(one) > 0);
});

test('the share moves with every word instead of in batches', () => {
  let previousRatio = -1;
  let previousPercent = -1;
  for (const done of [1, 2, 3, 20, 21, 100, 200, 333, 467, 600, TOTAL]) {
    const progress = { done, total: TOTAL, failed: 0 };
    const ratio = wordAudioRatio(progress);
    const percent = wordAudioPercent(progress);
    assert.ok(ratio >= previousRatio, `ratio never goes back at ${done}`);
    assert.ok(percent >= previousPercent, `percent never goes back at ${done}`);
    previousRatio = ratio;
    previousPercent = percent;
  }
  assert.equal(wordAudioPercent({ done: 200, total: TOTAL, failed: 0 }), 30);
  assert.equal(wordAudioPercent({ done: 467, total: TOTAL, failed: 0 }), 70);
});

test('a failed word is not counted as stored', () => {
  const progress = { done: 100, total: TOTAL, failed: 40 };
  assert.equal(wordAudioPercent(progress), 15);
});

test('a total the app does not know is zero, never a made-up number', () => {
  assert.equal(wordAudioRatio({ done: 5, total: 0, failed: 0 }), 0);
  assert.equal(wordAudioPercent({ done: 5, total: 0, failed: 0 }), 0);
  assert.equal(wordAudioPercent(null), 0);
  assert.equal(wordAudioPercent(undefined), 0);
});

test('a nonsense report never pushes the ring past its ends', () => {
  assert.equal(wordAudioPercent({ done: TOTAL * 2, total: TOTAL, failed: 0 }), 100);
  assert.equal(wordAudioPercent({ done: -5, total: TOTAL, failed: 0 }), 0);
  assert.equal(wordAudioPercent({ done: Number.NaN, total: TOTAL, failed: 0 }), 0);
  assert.equal(wordAudioPercent({ done: 5, total: Number.NaN, failed: 0 }), 0);
});
