import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_HAFS_RECITER_ID,
  DEFAULT_SHUBAH_RECITER_ID,
  SHUBAH_RECITERS,
  SHUBAH_STYLE,
  QuranComContentProvider,
  getShubahReciter,
  hasAyahTimings,
  isFullSurahReciter,
  isRewayah,
  isShubahReciter,
  reciterForRewayah,
} from '../src/features/quran/services/content-provider.ts';
import { getReciterPortrait } from '../src/features/quran/services/reciter-portraits.ts';

const provider = new QuranComContentProvider();

test('the Shubah list holds the one recording that carries ayah timings', () => {
  assert.equal(SHUBAH_RECITERS.length, 1);
  const [reciter] = SHUBAH_RECITERS;
  assert.equal(reciter.name, 'صابر عبد الحكم');
  assert.equal(
    reciter.server,
    'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim',
    'the folder whose files the bundled timings were measured on',
  );
  assert.ok(!reciter.server.endsWith('/'), 'the folder is stored without a trailing slash');
  assert.equal(reciter.timings, 'bundled');
  assert.equal(DEFAULT_SHUBAH_RECITER_ID, reciter.id);
  assert.equal(isShubahReciter(reciter.id), true);
  assert.equal(getShubahReciter(reciter.id), reciter);
  assert.equal(isFullSurahReciter(reciter.id), true);
  assert.equal(hasAyahTimings(reciter.id), true, 'the bundled timings start any ayah');
  assert.equal(isShubahReciter(DEFAULT_HAFS_RECITER_ID), false);
  assert.equal(getShubahReciter(DEFAULT_HAFS_RECITER_ID), undefined);
});

test('the riwaya values the setting stores are the two the app knows', () => {
  assert.equal(isRewayah('hafs'), true);
  assert.equal(isRewayah('shubah'), true);
  assert.equal(isRewayah('warsh'), false);
  assert.equal(isRewayah(''), false);
});

test('the Shubah riwaya offers that reciter with no request', async () => {
  const reciters = await provider.getReciters('shubah');
  assert.deepEqual(reciters, [
    { id: SHUBAH_RECITERS[0].id, name: 'صابر عبد الحكم', style: SHUBAH_STYLE },
  ]);
});

test('every Shubah surah is one file inside the reciter folder', async () => {
  const reciter = SHUBAH_RECITERS[0];
  for (const surahNumber of [1, 50, 114]) {
    const tracks = await provider.getChapterRecitation(reciter.id, surahNumber);
    assert.deepEqual(tracks, [
      {
        surahNumber,
        ayahNumber: 0,
        url: `${reciter.server}/${String(surahNumber).padStart(3, '0')}.mp3`,
      },
    ]);
  }
  await assert.rejects(provider.getChapterRecitation(reciter.id, 115), RangeError);
  await assert.rejects(provider.getChapterRecitation(reciter.id, 0), RangeError);
});

test('an ayah of the Shubah reciter plays the surah file it sits in', async () => {
  const reciter = SHUBAH_RECITERS[0];
  const url = await provider.getAyahAudioUrl(reciter.id, 2, 255);
  assert.equal(url, `${reciter.server}/002.mp3`);
});

test('the Shubah reciter answers every ayah of a surah from the bundled timings', async () => {
  const reciter = SHUBAH_RECITERS[0];
  const spans = await provider.getFullSurahAyahTimings(reciter.id, 2);
  assert.equal(spans.length, 286, 'البقرة carries 286 ayahs');
  assert.equal(spans[0].ayahNumber, 1);
  assert.equal(spans[spans.length - 1].ayahNumber, 286);
  for (const span of spans) {
    assert.ok(span.endMs > span.startMs, `${span.ayahNumber} lasts`);
  }
  assert.ok(spans[0].startMs > 0, 'the basmala comes before ayah 1');
  assert.ok(spans[spans.length - 1].endMs < 9258000, 'the last ayah ends inside the file');
  assert.equal(await provider.getFullSurahAyahTimings(reciter.id, 114).then((list) => list.length), 6);
  await assert.rejects(provider.getFullSurahAyahTimings(reciter.id, 115), RangeError);
});

test('the Shubah reciter carries a photo taken from the source page', () => {
  const portrait = getReciterPortrait(DEFAULT_SHUBAH_RECITER_ID);
  assert.ok(portrait);
  assert.equal(portrait.imageKey, 'saber-abdul-hakam');
  assert.equal(
    portrait.sourceUrl,
    'https://way2quran.com/ar/reciters/saber-abdel-hakam/shubah-an-asim',
  );
  assert.equal(getReciterPortrait(-200000), undefined, 'no id outside the list gets a photo');
});

test('a riwaya only ever plays its own reciter', () => {
  assert.equal(reciterForRewayah('shubah', DEFAULT_HAFS_RECITER_ID), DEFAULT_SHUBAH_RECITER_ID);
  assert.equal(reciterForRewayah('shubah', SHUBAH_RECITERS[0].id), SHUBAH_RECITERS[0].id);
  assert.equal(reciterForRewayah('hafs', SHUBAH_RECITERS[0].id), DEFAULT_HAFS_RECITER_ID);
  assert.equal(reciterForRewayah('hafs', 217), 217);
});
