import assert from 'node:assert/strict';
import test from 'node:test';

import {
  downloadPercentOf,
  downloadSummaryLine,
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
