import assert from 'node:assert/strict';
import test from 'node:test';

import { IBADA_RECORDING, loadIbadaAyahSpans, loadIbadaWordTimings } from '../src/features/quran/services/ibada-word-timings.ts';
import { IBADA_WORD_TIMINGS_MS } from '../src/features/quran/services/ibada-word-timings-data.ts';
import {
  TIMED_RECITERS,
  QuranComContentProvider,
  hasAyahTimings,
  hasWordTimings,
  isFullSurahReciter,
} from '../src/features/quran/services/content-provider.ts';

const IBADA_RECITER_ID = -(100000 + IBADA_RECORDING.timingId);
const provider = new QuranComContentProvider();

test('the Ibada recording is a timed whole-surah reciter with word spans', () => {
  const timed = TIMED_RECITERS.find((reciter) => reciter.timingId === IBADA_RECORDING.timingId);
  assert.ok(timed, 'the recording is in the timed list');
  assert.equal(timed.name, 'محمد عبادة');
  assert.ok(timed.style.includes('Way2Quran'), 'the credit travels with the reciter');
  assert.equal(timed.folder, IBADA_RECORDING.folder, 'its files are named 001.mp3…114.mp3');
  assert.equal(timed.surahUrls, null);
  assert.equal(timed.bundledTimings, null);
  assert.equal(timed.bundledWordTimings, loadIbadaWordTimings);
  assert.equal(timed.wordDerivedAyahSpans, loadIbadaAyahSpans);
  assert.equal(isFullSurahReciter(IBADA_RECITER_ID), true);
  assert.equal(hasAyahTimings(IBADA_RECITER_ID), true, 'the ayah is known from the word spans');
  assert.equal(hasWordTimings(IBADA_RECITER_ID), true);
  assert.notEqual(IBADA_RECORDING.timingId, 133);
  assert.notEqual(IBADA_RECORDING.timingId, 901);
});

test('every surah of the recording answers its own file on the bucket', async () => {
  const urls = new Set();
  for (let surahNumber = 1; surahNumber <= 114; surahNumber += 1) {
    const tracks = await provider.getChapterRecitation(IBADA_RECITER_ID, surahNumber);
    assert.equal(tracks.length, 1, `surah ${surahNumber} is one file`);
    assert.equal(tracks[0].surahNumber, surahNumber);
    assert.equal(tracks[0].ayahNumber, 0);
    assert.equal(
      tracks[0].url,
      `${IBADA_RECORDING.folder}/${String(surahNumber).padStart(3, '0')}.mp3`,
    );
    urls.add(tracks[0].url);
  }
  assert.equal(urls.size, 114, 'no surah repeats another surah file');
  await assert.rejects(provider.getChapterRecitation(IBADA_RECITER_ID, 115), (error) => {
    assert.equal(error.name, 'ContentUnavailableError');
    return true;
  });
});

test('the table carries all 114 surahs and the whole mushaf of words', () => {
  assert.equal(IBADA_WORD_TIMINGS_MS.length, 114);
  let words = 0;
  let ayat = 0;
  for (const surah of IBADA_WORD_TIMINGS_MS) {
    for (const ayah of surah) {
      assert.ok(Array.isArray(ayah));
      assert.equal((ayah.length - 1) % 2, 0, 'each word has a start and an end');
      ayat += 1;
      words += (ayah.length - 1) / 2;
      for (let index = 1; index + 1 < ayah.length; index += 2) {
        assert.ok(ayah[index + 1] >= ayah[index], 'a word does not end before it starts');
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
  const timings = await loadIbadaWordTimings(1);
  assert.equal(timings.size, 7);
  const first = timings.get('1:1');
  assert.equal(first.length, 4, 'بسم الله الرحمن الرحيم');
  assert.equal(first[0].position, 1);
  const spans = await loadIbadaAyahSpans(1);
  assert.equal(spans.length, 7);
  assert.equal(spans[0].ayahNumber, 1);
  assert.equal(spans[0].startMs, first[0].startMs);
  assert.equal(spans[0].endMs, first[3].endMs);
  assert.ok(spans[6].endMs > spans[0].endMs);
  assert.equal((await loadIbadaWordTimings(115)).size, 0);
  assert.equal((await loadIbadaAyahSpans(115)).length, 0);
});

// The reader marks the last ayah whose span has started and keeps it marked
// until the next span begins, so any audio between one ayah's last word and the
// next ayah's first word plays with the previous ayah still on the page: the
// ayah looks like it never finishes and the word mark stops moving. The spans
// therefore have to tile the file. سور ٩ و١٠ و١١ are still on the earlier spans
// until QUD reopens and they are rebuilt the same way.
const PENDING_REBUILD = new Set([9, 10, 11]);

test('every ayah ends where the next one begins', () => {
  const gaps = [];
  IBADA_WORD_TIMINGS_MS.forEach((surah, index) => {
    const surahNumber = index + 1;
    if (PENDING_REBUILD.has(surahNumber)) {
      return;
    }
    for (let i = 0; i + 1 < surah.length; i += 1) {
      const end = surah[i][surah[i].length - 1];
      const nextStart = surah[i + 1][1];
      if (nextStart - end > 300) {
        gaps.push(`${surahNumber}:${surah[i][0]} -> ${surah[i + 1][0]} leaves ${nextStart - end} ms`);
      }
    }
  });
  assert.deepEqual(gaps.slice(0, 20), [], 'no ayah leaves a hole in the recording');
});

test('every ayah of the rebuilt surahs runs forward and inside the file', () => {
  IBADA_WORD_TIMINGS_MS.forEach((surah, index) => {
    const surahNumber = index + 1;
    if (PENDING_REBUILD.has(surahNumber)) {
      return;
    }
    let previousEnd = -1;
    for (const ayah of surah) {
      assert.ok(ayah[1] >= previousEnd, `surah ${surahNumber} ayah ${ayah[0]} starts after the one before it ends`);
      for (let i = 1; i + 1 < ayah.length; i += 2) {
        assert.ok(ayah[i + 1] > ayah[i], `surah ${surahNumber} ayah ${ayah[0]} word ${(i - 1) / 2 + 1} has length`);
      }
      previousEnd = ayah[ayah.length - 1];
    }
  });
});
