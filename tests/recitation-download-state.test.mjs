import assert from 'node:assert/strict';
import test from 'node:test';

import {
  downloadPercent,
  downloadPercentOf,
  downloadProgressLine,
  downloadSummaryLine,
  filePercentOf,
  withFileProgress,
  startSnapshot,
  withFinished,
  withProgress,
  withSurahs,
} from '../src/features/reader/services/recitation-download-state.ts';

test('a fresh download names the sheikh before anything has been counted', () => {
  const snapshot = startSnapshot(102, 'ماهر المعيقلي', [1, 2]);
  assert.equal(snapshot.running, true);
  assert.equal(snapshot.done, 0);
  assert.equal(snapshot.total, 0);
  assert.deepEqual(Object.keys(snapshot.surahs), ['1', '2']);
  assert.equal(downloadSummaryLine(snapshot), 'جارٍ تحضير تحميل ماهر المعيقلي…');
  assert.equal(downloadPercentOf(snapshot), null, 'nothing to divide yet');
});

test('the line and the bar carry the sheikh and the percentage', () => {
  let snapshot = startSnapshot(102, 'ماهر المعيقلي', [1]);
  snapshot = withProgress(snapshot, { done: 3, total: 12 });
  assert.equal(downloadSummaryLine(snapshot), 'ماهر المعيقلي: 3 من 12');
  assert.equal(downloadPercentOf(snapshot), 25);
});

test('an unnamed reciter still gets a readable line', () => {
  let snapshot = startSnapshot(7, '   ', [1]);
  assert.equal(downloadSummaryLine(snapshot), 'جارٍ تحضير التحميل…');
  snapshot = withProgress(snapshot, { done: 1, total: 4 });
  assert.equal(downloadSummaryLine(snapshot), '1 من 4');
  assert.equal(downloadPercentOf(snapshot), 25);
});

test('per-surah counts and the end of the download are kept', () => {
  let snapshot = startSnapshot(102, 'ماهر المعيقلي', [1, 2]);
  snapshot = withSurahs(snapshot, {
    1: { done: 1, total: 1, failed: 0 },
    2: { done: 0, total: 2, failed: 1 },
  });
  assert.equal(snapshot.surahs[2].failed, 1);
  snapshot = withFinished(snapshot, null);
  assert.equal(snapshot.running, false);
  assert.equal(snapshot.error, null);
  const failed = withFinished(startSnapshot(102, 'ماهر', [1]), 'تعذر تحميل مقطع.');
  assert.equal(failed.error, 'تعذر تحميل مقطع.');
});

test('the percentage never leaves 0–100', () => {
  let snapshot = startSnapshot(1, 'x', [1]);
  snapshot = withProgress(snapshot, { done: 20, total: 10 });
  assert.equal(downloadPercentOf(snapshot), 100);
  snapshot = withProgress(snapshot, { done: 0, total: 10 });
  assert.equal(downloadPercentOf(snapshot), 0);
});

test('a whole-surah file reports its own bytes, not the track count', () => {
  // One surah, one file: "0 من 1" would sit there for the whole transfer.
  let snapshot = startSnapshot(3, 'محمد زاهر البارقي', [40]);
  snapshot = withProgress(snapshot, { done: 0, total: 1 });
  snapshot = withFileProgress(snapshot, {
    surahNumber: 40,
    receivedBytes: 5_242_880,
    expectedBytes: 22_687_466,
  });
  assert.equal(filePercentOf(snapshot.file), 23);
  assert.equal(downloadPercent(snapshot), 23, 'the file beats the motionless count');
  assert.equal(downloadPercentOf(snapshot), 0, 'the old count-based number is unchanged');
  assert.equal(
    downloadProgressLine(snapshot),
    'جارٍ تحميل محمد زاهر البارقي… 23٪ (5.0 من 21.6 ميجابايت)',
  );
});

test('without a file the count still drives the bar', () => {
  let snapshot = startSnapshot(3, 'محمد زاهر البارقي', [1, 2]);
  snapshot = withProgress(snapshot, { done: 1, total: 4 });
  assert.equal(filePercentOf(null), null);
  assert.equal(downloadPercent(snapshot), 25);
  assert.equal(downloadProgressLine(snapshot), 'محمد زاهر البارقي: 1 من 4');
});

test('a file of unknown size shows bytes without a fake percentage', () => {
  let snapshot = startSnapshot(3, 'محمد زاهر البارقي', [40]);
  snapshot = withFileProgress(snapshot, {
    surahNumber: 40,
    receivedBytes: 1_048_576,
    expectedBytes: 0,
  });
  assert.equal(filePercentOf(snapshot.file), null);
  assert.equal(
    downloadProgressLine(snapshot),
    'جارٍ تحميل محمد زاهر البارقي… 1.0 ميجابايت',
  );
});

test('finishing clears the file so the next surah starts clean', () => {
  let snapshot = startSnapshot(3, 'محمد زاهر البارقي', [40]);
  snapshot = withFileProgress(snapshot, { surahNumber: 40, receivedBytes: 10, expectedBytes: 100 });
  snapshot = withFinished(snapshot, null);
  assert.equal(snapshot.file, null);
  assert.equal(snapshot.running, false);
});

test('the line adds the speed and the time left when they are known', () => {
  let snapshot = startSnapshot(3, 'محمد زاهر البارقي', [40]);
  snapshot = withProgress(snapshot, { done: 0, total: 1 });
  snapshot = withFileProgress(snapshot, {
    surahNumber: 40,
    receivedBytes: 5_242_880,
    expectedBytes: 22_687_466,
    bytesPerSecond: 1_048_576,
  });
  assert.equal(
    downloadProgressLine(snapshot),
    'جارٍ تحميل محمد زاهر البارقي… 23٪ (5.0 من 21.6 ميجابايت) • 1.0 ميجابايت/ث • باقي 17 ثانية',
  );
});
