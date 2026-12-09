import assert from 'node:assert/strict';
import test from 'node:test';

import { HARAM_AYAT, HARAM_RECORDINGS } from '../src/features/quran/services/haram-word-timings-data.ts';
import { HARAM_RECORDING, loadHaramSurah } from '../src/features/quran/services/haram-word-timings.ts';
import {
  HARAM_RECITER_ID,
  QuranComContentProvider,
  hasAyahTimings,
  hasWordTimings,
  isFullSurahReciter,
  isHaramReciter,
  usesAlignerWordTimings,
} from '../src/features/quran/services/content-provider.ts';
import { BUNDLED_SURAH_DIRECTORY } from '../src/features/quran/data/bundled-surah-directory.ts';

const provider = new QuranComContentProvider();

test('the Haram prayers are a reciter that plays one ayah at a time', () => {
  assert.equal(isHaramReciter(HARAM_RECITER_ID), true);
  assert.equal(isFullSurahReciter(HARAM_RECITER_ID), false, 'an ayah is a window, not a whole file');
  assert.equal(hasAyahTimings(HARAM_RECITER_ID), false);
  assert.equal(hasWordTimings(HARAM_RECITER_ID), true);
  assert.equal(usesAlignerWordTimings(HARAM_RECITER_ID), true);
  assert.equal(HARAM_RECORDING.name, 'ماهر المعيقلي (الحرم)');
  assert.equal(HARAM_RECORDINGS.length, 165);
});

test('every entry points at a real recording and runs forward', () => {
  let ayat = 0;
  for (let surahNumber = 1; surahNumber <= 114; surahNumber += 1) {
    const surah = HARAM_AYAT[surahNumber - 1];
    assert.ok(Array.isArray(surah), `surah ${surahNumber} has a list`);
    let previousAyah = 0;
    for (const entry of surah) {
      const [ayahNumber, recordingIndex, startMs, endMs] = entry;
      ayat += 1;
      assert.ok(ayahNumber > previousAyah, `surah ${surahNumber} ayat run forward`);
      previousAyah = ayahNumber;
      assert.ok(ayahNumber <= BUNDLED_SURAH_DIRECTORY.surahs[surahNumber - 1].ayahCount);
      const recording = HARAM_RECORDINGS[recordingIndex];
      assert.ok(recording, 'the recording exists');
      assert.ok(recording[0].startsWith('https://archive.org/download/'));
      assert.ok(Number.isInteger(startMs) && Number.isInteger(endMs) && endMs > startMs);
      assert.equal((entry.length - 4) % 2, 0, 'the words come in pairs');
      for (let index = 4; index + 1 < entry.length; index += 2) {
        assert.ok(entry[index + 1] > entry[index]);
        assert.ok(entry[index] >= startMs && entry[index + 1] <= endMs);
      }
    }
  }
  assert.equal(ayat, 1301, 'the ayat the recordings carry');
});

test('an uncovered surah has nothing, a covered one plays from its recording', async () => {
  assert.deepEqual(await loadHaramSurah(12), [], 'سورة يوسف is in no recording');

  const slices = await loadHaramSurah(1);
  assert.ok(slices.length >= 6);
  assert.equal(slices[0].ayahNumber, 1);
  assert.ok(slices[0].url.includes('archive.org/download/'));
  const tracks = await provider.getChapterRecitation(HARAM_RECITER_ID, 1);
  assert.equal(tracks.length, slices.length);
  for (const track of tracks) {
    assert.equal(track.surahNumber, 1);
    assert.ok(track.startMs < track.endMs);
  }
});

test('the word spans of an ayah come from its own recording', async () => {
  const timings = await provider.getChapterWordTimings(HARAM_RECITER_ID, 1);
  const slices = await loadHaramSurah(1);
  assert.equal(timings.size, slices.length);
  for (const slice of slices) {
    const words = timings.get(`1:${slice.ayahNumber}`);
    assert.ok(words);
    assert.equal(words.length, slice.words.length);
    assert.equal(words[0].startMs, slice.startMs);
    assert.equal(words[words.length - 1].endMs, slice.endMs);
  }
});
