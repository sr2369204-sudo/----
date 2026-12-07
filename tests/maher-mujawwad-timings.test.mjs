import assert from 'node:assert/strict';
import test from 'node:test';

import { MAHER_MUJAWWAD_VERSE_TIMINGS_MS } from '../src/features/quran/services/maher-mujawwad-verse-timings.ts';
import { BUNDLED_SURAH_DIRECTORY } from '../src/features/quran/data/bundled-surah-directory.ts';

test('every surah carries a span for each of its ayahs', () => {
  assert.equal(MAHER_MUJAWWAD_VERSE_TIMINGS_MS.length, 114);
  let ayahCount = 0;
  for (const surah of BUNDLED_SURAH_DIRECTORY.surahs) {
    const flat = MAHER_MUJAWWAD_VERSE_TIMINGS_MS[surah.surahNumber - 1];
    assert.ok(Array.isArray(flat), `surah ${surah.surahNumber} has a list`);
    assert.equal(
      flat.length,
      surah.ayahCount * 2,
      `surah ${surah.surahNumber} carries ${surah.ayahCount} start/end pairs`,
    );
    ayahCount += flat.length / 2;
  }
  assert.equal(ayahCount, 6236, 'the whole Mushaf, ayah by ayah');
});

test('the spans run forward and never overlap inside a surah', () => {
  for (let surahNumber = 1; surahNumber <= 114; surahNumber += 1) {
    const flat = MAHER_MUJAWWAD_VERSE_TIMINGS_MS[surahNumber - 1];
    let previousEnd = -1;
    for (let index = 0; index < flat.length; index += 2) {
      const start = flat[index];
      const end = flat[index + 1];
      const ayahNumber = index / 2 + 1;
      assert.ok(Number.isInteger(start), `surah ${surahNumber}:${ayahNumber} start is whole ms`);
      assert.ok(Number.isInteger(end), `surah ${surahNumber}:${ayahNumber} end is whole ms`);
      assert.ok(start >= 0, `surah ${surahNumber}:${ayahNumber} starts inside the file`);
      assert.ok(end > start, `surah ${surahNumber}:${ayahNumber} lasts`);
      assert.ok(
        start >= previousEnd,
        `surah ${surahNumber}:${ayahNumber} does not start before the ayah before it ends`,
      );
      previousEnd = end;
    }
  }
});

test('the basmala before the first ayah is left out of the span', () => {
  assert.ok(MAHER_MUJAWWAD_VERSE_TIMINGS_MS[0][0] > 0);
  assert.ok(MAHER_MUJAWWAD_VERSE_TIMINGS_MS[1][0] > 0);
});

test('the last ayah of a surah ends inside its own file', () => {
  // Durations read from the mp3quran files themselves with ffprobe, in ms.
  const fileDurationsMs = {
    1: 62615,
    2: 8075416,
    18: 2250554,
    36: 1173629,
    78: 342230,
    114: 54988,
  };
  for (const [surahNumber, durationMs] of Object.entries(fileDurationsMs)) {
    const flat = MAHER_MUJAWWAD_VERSE_TIMINGS_MS[Number(surahNumber) - 1];
    const lastEnd = flat[flat.length - 1];
    assert.ok(
      lastEnd < durationMs,
      `surah ${surahNumber}: ${lastEnd}ms ends before the file's ${durationMs}ms`,
    );
    assert.ok(
      lastEnd > durationMs - 20000,
      `surah ${surahNumber}: ${lastEnd}ms reaches the end of the file`,
    );
  }
});

test('the known opening of al-Fatiha lands where the recording has it', () => {
  const fatiha = MAHER_MUJAWWAD_VERSE_TIMINGS_MS[0];
  assert.equal(fatiha[0], 7820, 'الفاتحة ١ starts at 7.82s');
  assert.equal(fatiha[fatiha.length - 1], 59760, 'الفاتحة ٧ ends at 59.76s');
});
