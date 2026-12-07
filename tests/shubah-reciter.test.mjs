import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_SHUBAH_RECITER_ID,
  SHUBAH_RECITERS,
  SHUBAH_STYLE,
  QuranComContentProvider,
  getShubahReciter,
  hasAyahTimings,
  isFullSurahReciter,
  isRewayah,
  isShubahReciter,
} from '../src/features/quran/services/content-provider.ts';

const provider = new QuranComContentProvider();

/** The folders verified on 7 Dec 2026, mp3quran first. */
const VERIFIED_FOLDERS = [
  'https://cdn.mp3quran.net/audio/ahmad-deeban/r2',
  'https://cdn.mp3quran.net/audio/ali-hudhaifi/r3',
  'https://cdn.mp3quran.net/audio/saber-abdulhakam/r7',
  'https://archive.org/download/shayaa-altamimy-shuaba',
  'https://archive.org/download/syed-abdul-sattar',
  'https://archive.org/download/way2sona_20151222_2053',
];

test('the Shubah list holds the reciters whose Mushaf was verified whole', () => {
  assert.deepEqual(
    SHUBAH_RECITERS.map((reciter) => reciter.server),
    VERIFIED_FOLDERS,
  );
  for (const reciter of SHUBAH_RECITERS) {
    assert.ok(reciter.name.trim().length > 0, 'every reciter carries a name');
    assert.match(reciter.server, /^https:\/\//);
    assert.ok(!reciter.server.endsWith('/'), 'the folder is stored without a trailing slash');
    // No source publishes ayah timings measured on a Shubah recording yet.
    assert.equal(reciter.timings, null);
  }
});

test('the Shubah ids stay clear of the Hafs and timed reciter ids', () => {
  const ids = new Set();
  for (const reciter of SHUBAH_RECITERS) {
    assert.ok(reciter.id < 0, 'a whole-surah reciter keeps a negative id');
    assert.ok(!ids.has(reciter.id), 'ids are unique');
    ids.add(reciter.id);
    assert.ok(Math.abs(reciter.id) > 200000, 'the Shubah range is its own');
    assert.equal(isShubahReciter(reciter.id), true);
    assert.equal(getShubahReciter(reciter.id), reciter);
    assert.equal(isFullSurahReciter(reciter.id), true);
  }
  assert.equal(isShubahReciter(7), false);
  assert.equal(getShubahReciter(7), undefined);
  assert.equal(DEFAULT_SHUBAH_RECITER_ID, SHUBAH_RECITERS[0].id);
});

test('a Shubah reciter claims no ayah timings until a timing source is filled in', () => {
  // A Shubah id sits past the timed offset, so the list is asked first; without
  // that check these reciters would advertise timings they do not have.
  for (const reciter of SHUBAH_RECITERS) {
    assert.equal(hasAyahTimings(reciter.id), false);
  }
});

test('the riwaya values the setting stores are the two the app knows', () => {
  assert.equal(isRewayah('hafs'), true);
  assert.equal(isRewayah('shubah'), true);
  assert.equal(isRewayah('warsh'), false);
  assert.equal(isRewayah(''), false);
});

test('the Shubah list is served without a request, mp3quran folders first', async () => {
  const reciters = await provider.getReciters('shubah');
  assert.equal(reciters.length, SHUBAH_RECITERS.length);
  assert.deepEqual(
    reciters.map((reciter) => reciter.id),
    SHUBAH_RECITERS.map((reciter) => reciter.id),
  );
  assert.deepEqual(
    reciters.map((reciter) => reciter.name),
    SHUBAH_RECITERS.map((reciter) => reciter.name),
  );
  for (const reciter of reciters) {
    assert.equal(reciter.style, SHUBAH_STYLE);
  }
});

test('every Shubah surah is one file inside the reciter folder', async () => {
  for (const reciter of SHUBAH_RECITERS) {
    const first = await provider.getChapterRecitation(reciter.id, 1);
    assert.deepEqual(first, [
      { surahNumber: 1, ayahNumber: 0, url: `${reciter.server}/001.mp3` },
    ]);
    const middle = await provider.getChapterRecitation(reciter.id, 50);
    assert.equal(middle[0].url, `${reciter.server}/050.mp3`);
    const last = await provider.getChapterRecitation(reciter.id, 114);
    assert.equal(last[0].url, `${reciter.server}/114.mp3`);
  }
  await assert.rejects(
    provider.getChapterRecitation(SHUBAH_RECITERS[0].id, 115),
    RangeError,
  );
  await assert.rejects(
    provider.getChapterRecitation(SHUBAH_RECITERS[0].id, 0),
    RangeError,
  );
});

test('an ayah of a Shubah reciter plays the surah file it sits in', async () => {
  const reciter = SHUBAH_RECITERS[0];
  const url = await provider.getAyahAudioUrl(reciter.id, 2, 255);
  assert.equal(url, `${reciter.server}/002.mp3`);
});

test('a Shubah recording without timings reports none instead of guessing', async () => {
  const reciter = SHUBAH_RECITERS[0];
  assert.equal(await provider.getFullSurahAyahTimings(reciter.id, 1), null);
  assert.equal(await provider.getFullSurahAyahTimings(reciter.id, 114), null);
});
