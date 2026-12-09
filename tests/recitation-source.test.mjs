import assert from 'node:assert/strict';
import test from 'node:test';

import {
  estimateTransfer,
  formatEta,
  formatRate,
  pickFastest,
  planChunks,
} from '../src/features/reader/services/recitation-source.ts';

test('a whole surah is cut into ordered, complete byte ranges', () => {
  const chunks = planChunks(22_687_466, 1_048_576);
  assert.equal(chunks.length, 22, 'twenty-two pieces of a megabyte, plus the tail');
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks[0].end, 1_048_575);
  assert.equal(chunks[chunks.length - 1].end, 22_687_465, 'the last byte is included');
  for (let index = 1; index < chunks.length; index += 1) {
    assert.equal(chunks[index].start, chunks[index - 1].end + 1, 'no gap and no overlap');
  }
  const covered = chunks.reduce((total, chunk) => total + (chunk.end - chunk.start + 1), 0);
  assert.equal(covered, 22_687_466);
});

test('a file smaller than one piece is one range, and nonsense gives none', () => {
  assert.deepEqual(planChunks(1_000), [{ start: 0, end: 999 }]);
  assert.deepEqual(planChunks(0), []);
  assert.deepEqual(planChunks(-5), []);
});

test('the quickest server wins, and a silent one never does', () => {
  assert.equal(
    pickFastest([
      { url: 'slow', milliseconds: 900 },
      { url: 'fast', milliseconds: 120 },
      { url: 'medium', milliseconds: 400 },
    ]),
    'fast',
  );
  assert.equal(pickFastest([]), null, 'nothing answered');
  assert.equal(
    pickFastest([{ url: 'bad', milliseconds: Number.NaN }]),
    null,
    'a failed probe is not a candidate',
  );
});

test('speed reads like a person wrote it', () => {
  assert.equal(formatRate(614_400), '0.6 ميجابايت/ث');
  assert.equal(formatRate(80 * 1024), '80 كيلوبايت/ث');
  assert.equal(formatRate(0), null);
  assert.equal(formatRate(null), null);
});

test('time left uses the Arabic counts, not "3 دقيقة"', () => {
  assert.equal(formatEta(1), 'باقي ثانية');
  assert.equal(formatEta(2), 'باقي ثانيتان');
  assert.equal(formatEta(45), 'باقي 45 ثانية');
  assert.equal(formatEta(60), 'باقي دقيقة');
  assert.equal(formatEta(120), 'باقي دقيقتان');
  assert.equal(formatEta(180), 'باقي 3 دقائق');
  assert.equal(formatEta(900), 'باقي 15 دقيقة');
  assert.equal(formatEta(3_600), 'باقي ساعة');
  assert.equal(formatEta(4_500), 'باقي ساعة و15 دقيقة');
  assert.equal(formatEta(0), null);
});

test('speed and time left come from the bytes already seen', () => {
  const early = estimateTransfer(1_000_000, 22_687_466, null);
  assert.equal(early.rate, null, 'one sample is not a speed');
  assert.equal(early.eta, null);

  const moving = estimateTransfer(5_242_880, 22_687_466, 1_048_576);
  assert.equal(moving.rate, '1.0 ميجابايت/ث');
  assert.equal(moving.eta, 'باقي 17 ثانية', 'about 17 MB left at 1 MB/s');

  const done = estimateTransfer(22_687_466, 22_687_466, 1_048_576);
  assert.equal(done.eta, null, 'nothing left to wait for');
});
