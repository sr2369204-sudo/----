import assert from 'node:assert/strict';
import test from 'node:test';

import { HARAM_AYAT } from '../src/features/quran/services/haram-word-timings-data.ts';
import {
  HARAM_COVERED_SURAHS,
  HARAM_UNCOVERED_SURAHS,
  isHaramSurahCovered,
} from '../src/features/quran/services/haram-word-timings.ts';

test('the covered list is exactly what the recordings carry', () => {
  const fromTable = HARAM_AYAT.map((surah, index) => (surah && surah.length > 0 ? index + 1 : 0))
    .filter((surahNumber) => surahNumber > 0);
  assert.deepEqual([...HARAM_COVERED_SURAHS], fromTable);
  assert.equal(HARAM_COVERED_SURAHS.length, 66, 'the prayers cover 66 of the 114 surahs');
});

test('every surah is either covered or listed as not', () => {
  const all = [...HARAM_COVERED_SURAHS, ...HARAM_UNCOVERED_SURAHS].sort((a, b) => a - b);
  assert.deepEqual(all, Array.from({ length: 114 }, (_, index) => index + 1));
  assert.equal(HARAM_UNCOVERED_SURAHS.length, 48);
});

test('a surah outside the prayers is known before anything is played', () => {
  assert.equal(isHaramSurahCovered(1), true, 'الفاتحة is in the recordings');
  assert.equal(isHaramSurahCovered(36), false, 'يس is not');
  assert.equal(isHaramSurahCovered(114), false, 'الناس is not');
  assert.equal(HARAM_UNCOVERED_SURAHS.includes(36), true);
});
