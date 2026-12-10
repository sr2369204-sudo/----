import assert from 'node:assert/strict';
import test from 'node:test';

import { MAHER_RECORDING, loadMaherAyahSpans, loadMaherWordTimings } from '../src/features/quran/services/maher-word-timings.ts';
import { MAHER_WORD_TIMINGS_MS } from '../src/features/quran/services/maher-word-timings-data.ts';
import {
  TIMED_RECITERS,
  QuranComContentProvider,
  hasAyahTimings,
  hasWordTimings,
  isFullSurahReciter,
} from '../src/features/quran/services/content-provider.ts';

const MAHER_RECITER_ID = -(100000 + MAHER_RECORDING.timingId);
const provider = new QuranComContentProvider();

test('the Maher murattal is a timed whole-surah reciter with word spans', () => {
  const timed = TIMED_RECITERS.find((reciter) => reciter.timingId === MAHER_RECORDING.timingId);
  assert.ok(timed, 'the recording is in the timed list');
  assert.equal(timed.name, 'ماهر المعيقلي');
  assert.ok(timed.style.includes('everyayah'), 'the credit travels with the reciter');
  assert.equal(timed.folder, MAHER_RECORDING.folder, 'its files are named 001.mp3…114.mp3');
  assert.equal(timed.surahUrls, null);
  assert.equal(timed.bundledTimings, null);
  assert.equal(timed.bundledWordTimings, loadMaherWordTimings);
  assert.equal(timed.wordDerivedAyahSpans, loadMaherAyahSpans);
  assert.equal(isFullSurahReciter(MAHER_RECITER_ID), true);
  assert.equal(hasAyahTimings(MAHER_RECITER_ID), true, 'the ayah is known from the word spans');
  assert.equal(hasWordTimings(MAHER_RECITER_ID), true);
  // his المجود recording is a different recitation and keeps its own id
  assert.notEqual(MAHER_RECORDING.timingId, 133);
  assert.notEqual(MAHER_RECORDING.timingId, 901);
  assert.notEqual(MAHER_RECORDING.timingId, 902);
});

test('every surah of the recording answers its own file on the bucket', async () => {
  const urls = new Set();
  for (let surahNumber = 1; surahNumber <= 114; surahNumber += 1) {
    const tracks = await provider.getChapterRecitation(MAHER_RECITER_ID, surahNumber);
    assert.equal(tracks.length, 1, `surah ${surahNumber} is one file`);
    assert.equal(tracks[0].surahNumber, surahNumber);
    assert.equal(tracks[0].ayahNumber, 0);
    assert.equal(
      tracks[0].url,
      `${MAHER_RECORDING.folder}/${String(surahNumber).padStart(3, '0')}.mp3`,
    );
    urls.add(tracks[0].url);
  }
  assert.equal(urls.size, 114, 'no surah repeats another surah file');
  await assert.rejects(provider.getChapterRecitation(MAHER_RECITER_ID, 115), (error) => {
    assert.equal(error.name, 'ContentUnavailableError');
    return true;
  });
});

test('the table carries all 114 surahs and the whole mushaf of words', () => {
  assert.equal(MAHER_WORD_TIMINGS_MS.length, 114);
  let words = 0;
  let ayat = 0;
  for (const surah of MAHER_WORD_TIMINGS_MS) {
    for (const ayah of surah) {
      assert.ok(Array.isArray(ayah));
      assert.equal((ayah.length - 1) % 2, 0, 'each word has a start and an end');
      ayat += 1;
      words += (ayah.length - 1) / 2;
      for (let index = 1; index + 1 < ayah.length; index += 2) {
        assert.ok(ayah[index + 1] > ayah[index], 'a word has length');
        if (index > 1) {
          assert.ok(ayah[index] >= ayah[index - 1] - 50, 'the words run forward in time');
        }
      }
    }
  }
  assert.equal(ayat, 6236, 'every ayah of the mushaf');
  assert.ok(words > 70000, 'the whole mushaf of words');
});

test('a surah answers its word spans and its ayah spans', async () => {
  const timings = await loadMaherWordTimings(1);
  assert.equal(timings.size, 7);
  const first = timings.get('1:1');
  assert.equal(first.length, 4, 'بسم الله الرحمن الرحيم');
  assert.equal(first[0].position, 1);
  const spans = await loadMaherAyahSpans(1);
  assert.equal(spans.length, 7);
  assert.equal(spans[0].ayahNumber, 1);
  assert.equal(spans[0].startMs, first[0].startMs);
  assert.equal(spans[0].endMs, first[3].endMs);
  assert.ok(spans[6].endMs > spans[0].endMs);
  assert.equal((await loadMaherWordTimings(115)).size, 0);
  assert.equal((await loadMaherAyahSpans(115)).length, 0);
});

// The reader marks the last ayah whose span has started and keeps it marked
// until the next span begins, so any audio between one ayah's last word and the
// next ayah's first word plays with the previous ayah still on the page. Every
// surah of this table was rebuilt to tile its file, with no exception.
test('every ayah ends where the next one begins', () => {
  const gaps = [];
  MAHER_WORD_TIMINGS_MS.forEach((surah, index) => {
    const surahNumber = index + 1;
    for (let i = 0; i + 1 < surah.length; i += 1) {
      const end = surah[i][surah[i].length - 1];
      const nextStart = surah[i + 1][1];
      if (nextStart !== end) {
        gaps.push(`${surahNumber}:${surah[i][0]} -> ${surah[i + 1][0]} leaves ${nextStart - end} ms`);
      }
    }
  });
  assert.deepEqual(gaps.slice(0, 20), [], 'no ayah leaves a hole in the recording');
});

test('every ayah runs forward and stays inside its surah', () => {
  MAHER_WORD_TIMINGS_MS.forEach((surah, index) => {
    const surahNumber = index + 1;
    let previousEnd = -1;
    for (const ayah of surah) {
      assert.ok(ayah[1] >= previousEnd, `surah ${surahNumber} ayah ${ayah[0]} starts after the one before it ends`);
      assert.ok(ayah[ayah.length - 1] > ayah[1], `surah ${surahNumber} ayah ${ayah[0]} has length`);
      previousEnd = ayah[ayah.length - 1];
    }
  });
});
