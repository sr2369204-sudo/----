import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isWindowedTrack,
  recordingFileName,
  windowedRecordingUrls,
} from '../src/features/reader/services/recording-cache.ts';

const PRAYER = 'https://archive.org/download/April102010Makkahisha/SheikhMuayqali_Isha_4-10-1-0.ogg';
const OTHER = 'https://archive.org/download/April132010Makkahisha/SheikhMuayqali_Isha_4-13-10.ogg';

test('a recording keeps its own name, and two recordings never share one', () => {
  const name = recordingFileName(PRAYER);
  assert.equal(recordingFileName(PRAYER), name, 'the same URL always names the same file');
  assert.notEqual(recordingFileName(OTHER), name);
  assert.match(name, /^rec-[0-9a-f]{8}\.ogg$/);
  assert.match(recordingFileName('https://example.test/a/b.mp3'), /\.mp3$/);
  assert.match(recordingFileName('https://example.test/stream?id=7'), /\.audio$/);
});

test('a window inside a longer file is what the cache is for', () => {
  assert.equal(isWindowedTrack({ surahNumber: 1, ayahNumber: 1, url: PRAYER, startMs: 0, endMs: 900 }), true);
  assert.equal(isWindowedTrack({ surahNumber: 1, ayahNumber: 1, url: PRAYER }), false);
  assert.equal(
    isWindowedTrack({ surahNumber: 1, ayahNumber: 1, url: PRAYER, startMs: 0 }),
    false,
    'half a window is not a window',
  );
});

test('the recordings of a queue are listed once each, in play order', () => {
  const tracks = [
    { surahNumber: 1, ayahNumber: 1, url: PRAYER, startMs: 0, endMs: 900 },
    { surahNumber: 1, ayahNumber: 2, url: PRAYER, startMs: 900, endMs: 2000 },
    { surahNumber: 1, ayahNumber: 3, url: OTHER, startMs: 0, endMs: 1200 },
    { surahNumber: 1, ayahNumber: 4, url: PRAYER, startMs: 2000, endMs: 3000 },
  ];
  assert.deepEqual(windowedRecordingUrls(tracks), [PRAYER, OTHER]);
});

test('a file already on the device, or a plain per-ayah track, is not fetched again', () => {
  const tracks = [
    { surahNumber: 1, ayahNumber: 1, url: 'file:///data/rec-1234abcd.ogg', startMs: 0, endMs: 900 },
    { surahNumber: 1, ayahNumber: 2, url: 'https://everyayah.com/data/x/001002.mp3' },
    { surahNumber: 1, ayahNumber: 3, url: OTHER, startMs: 0, endMs: 1200 },
  ];
  assert.deepEqual(windowedRecordingUrls(tracks), [OTHER]);
});
