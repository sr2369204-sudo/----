import assert from 'node:assert/strict';
import test from 'node:test';

import { BARQI_RECORDING, loadBarqiAyahSpans, loadBarqiWordTimings } from '../src/features/quran/services/barqi-word-timings.ts';
import { BARQI_WORD_TIMINGS_MS } from '../src/features/quran/services/barqi-word-timings-data.ts';
import {
  TIMED_RECITERS,
  QuranComContentProvider,
  hasAyahTimings,
  hasWordTimings,
  isFullSurahReciter,
} from '../src/features/quran/services/content-provider.ts';
import { BUNDLED_SURAH_DIRECTORY } from '../src/features/quran/data/bundled-surah-directory.ts';

const BARQI_RECITER_ID = -(100000 + BARQI_RECORDING.timingId);
const provider = new QuranComContentProvider();

test('the Barqi recording is a timed whole-surah reciter with word spans', () => {
  const timed = TIMED_RECITERS.find((reciter) => reciter.timingId === BARQI_RECORDING.timingId);
  assert.ok(timed, 'the recording is in the timed list');
  assert.equal(timed.name, 'محمد زاهر البارقي');
  assert.equal(timed.folder, null, 'its files are not named 001.mp3…114.mp3');
  assert.equal(timed.surahUrls.length, 114);
  assert.equal(timed.bundledTimings, null);
  assert.equal(timed.bundledWordTimings, loadBarqiWordTimings);
  assert.equal(isFullSurahReciter(BARQI_RECITER_ID), true);
  assert.equal(hasAyahTimings(BARQI_RECITER_ID), true, 'the ayah is known from the word spans');
  assert.equal(hasWordTimings(BARQI_RECITER_ID), true);
  assert.equal(hasWordTimings(-100133), false, 'the mujawwad has no word spans');
  assert.equal(hasWordTimings(7), true, 'a verse-by-verse reciter carries segments');
});

test('every surah of the recording answers its own archive.org file', async () => {
  const urls = new Set();
  for (let surahNumber = 1; surahNumber <= 114; surahNumber += 1) {
    const tracks = await provider.getChapterRecitation(BARQI_RECITER_ID, surahNumber);
    assert.equal(tracks.length, 1, `surah ${surahNumber} is one file`);
    assert.equal(tracks[0].surahNumber, surahNumber);
    assert.equal(tracks[0].ayahNumber, 0);
    assert.ok(
      tracks[0].url.startsWith('https://archive.org/download/002-1446/'),
      `surah ${surahNumber} streams from the recording`,
    );
    assert.ok(tracks[0].url.endsWith('.mp3'));
    urls.add(tracks[0].url);
  }
  assert.equal(urls.size, 114, 'no surah repeats another surah file');
  await assert.rejects(provider.getChapterRecitation(BARQI_RECITER_ID, 115), (error) => {
    assert.equal(error.name, 'ContentUnavailableError');
    return true;
  });
});

test('the table carries all 114 surahs and the whole mushaf of words', () => {
  assert.equal(BARQI_WORD_TIMINGS_MS.length, 114);
  let words = 0;
  let ayat = 0;
  for (const surah of BARQI_WORD_TIMINGS_MS) {
    for (const ayah of surah) {
      assert.ok(Array.isArray(ayah));
      assert.equal(ayah.length % 2, 1, 'an ayah is its number then a start/end pair per word');
      assert.ok(ayah.length > 1, 'every ayah in the table has at least one word');
      words += (ayah.length - 1) / 2;
      ayat += 1;
    }
  }
  assert.equal(ayat, 6234, 'every ayah the recording carries');
  assert.equal(words, 80943, 'every word the aligner heard');
});

test('each surah keeps its ayat in order and the spans run forward', () => {
  for (let index = 0; index < BARQI_WORD_TIMINGS_MS.length; index += 1) {
    const surahNumber = index + 1;
    const surah = BARQI_WORD_TIMINGS_MS[index];
    let previousAyah = 0;
    for (const ayah of surah) {
      const ayahNumber = ayah[0];
      assert.ok(Number.isInteger(ayahNumber));
      assert.ok(ayahNumber > previousAyah, `surah ${surahNumber}: ayah ${ayahNumber} follows ${previousAyah}`);
      previousAyah = ayahNumber;
      for (let word = 1; word + 1 < ayah.length; word += 2) {
        assert.ok(Number.isInteger(ayah[word]) && Number.isInteger(ayah[word + 1]));
        assert.ok(ayah[word + 1] > ayah[word], `surah ${surahNumber}:${ayahNumber} word lasts`);
      }
      assert.ok(ayah[1] >= 0, `surah ${surahNumber}:${ayahNumber} starts inside the file`);
    }
  }
});

test('the two passages the recording lacks carry no span', async () => {
  const fatiha = await loadBarqiWordTimings(1);
  assert.equal(fatiha.has('1:1'), false, 'no basmala in the file');
  assert.ok(fatiha.has('1:2'), 'the file opens on ١:٢');

  const hijr = await loadBarqiWordTimings(15);
  assert.equal(hijr.has('15:20'), false, 'ayah 20 was not recited');
  assert.ok(hijr.has('15:19') && hijr.has('15:21'), 'the ayat either side are there');

  const fatihaSpans = await loadBarqiAyahSpans(1);
  assert.equal(fatihaSpans[0].ayahNumber, 2);
  assert.ok(fatihaSpans[0].startMs > 0);
});

test('every other surah carries each of its ayat', async () => {
  for (const surah of BUNDLED_SURAH_DIRECTORY.surahs) {
    const number = surah.surahNumber;
    if (number === 1 || number === 15) {
      continue;
    }
    const spans = await loadBarqiAyahSpans(number);
    assert.equal(spans.length, surah.ayahCount, `surah ${number} carries all its ayat`);
    assert.equal(spans[0].ayahNumber, 1);
    assert.equal(spans[spans.length - 1].ayahNumber, surah.ayahCount);
  }
});

test('an ayah runs from its first word to its last inside the surah file', async () => {
  const spans = await loadBarqiAyahSpans(2);
  const timings = await loadBarqiWordTimings(2);
  const words = timings.get('2:1');
  assert.ok(words && words.length > 0);
  assert.equal(spans[0].startMs, words[0].startMs);
  assert.equal(spans[0].endMs, words[words.length - 1].endMs);
  for (let index = 1; index < spans.length; index += 1) {
    assert.ok(
      spans[index].startMs >= spans[index - 1].startMs,
      `ayah ${spans[index].ayahNumber} does not start before the one before it`,
    );
  }
});

test('the provider answers the word spans of a whole-surah recording', async () => {
  const timings = await provider.getChapterWordTimings(BARQI_RECITER_ID, 112);
  assert.equal(timings.size, 4);
  const words = timings.get('112:1');
  assert.ok(words && words.length > 0);
  assert.deepEqual(words.map((word) => word.position), words.map((_, index) => index + 1));
  const full = await provider.getFullSurahAyahTimings(BARQI_RECITER_ID, 112);
  assert.equal(full.length, 4);
  assert.equal(full[0].ayahNumber, 1);
});
