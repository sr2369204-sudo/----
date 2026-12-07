import assert from 'node:assert/strict';
import test from 'node:test';

import {
  downloadPercent,
  isStoredTrackUri,
  trackDownloadProgress,
} from '../src/features/reader/services/recitation-download-progress.ts';

test('a download with a known size reports the share that has arrived', () => {
  const half = trackDownloadProgress(500_000, 1_000_000);
  assert.equal(half.ratio, 0.5);
  assert.equal(downloadPercent(half), 50);

  const done = trackDownloadProgress(1_000_000, 1_000_000);
  assert.equal(downloadPercent(done), 100);
});

test('a size the server never sent is unknown, not zero', () => {
  const unknown = trackDownloadProgress(120_000, 0);
  assert.equal(unknown.ratio, null);
  assert.equal(downloadPercent(unknown), null, 'the ring sweeps instead of pretending');
  assert.equal(downloadPercent(null), null);
});

test('a nonsense report never pushes the ring past its ends', () => {
  assert.equal(downloadPercent(trackDownloadProgress(2_000_000, 1_000_000)), 100);
  assert.equal(downloadPercent(trackDownloadProgress(-5, 1_000_000)), 0);
  assert.equal(downloadPercent(trackDownloadProgress(Number.NaN, Number.NaN)), null);
  assert.equal(downloadPercent(trackDownloadProgress(10, -1)), null);
});

test('only a file on the device counts as stored', () => {
  assert.equal(isStoredTrackUri('file:///data/recitations/7/2-5.mp3'), true);
  assert.equal(
    isStoredTrackUri('https://everyayah.com/data/Maher_AlMuaiqly_64kbps/002005.mp3'),
    false,
  );
  assert.equal(isStoredTrackUri(''), false);
});
