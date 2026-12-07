import assert from 'node:assert/strict';
import test from 'node:test';

import {
  extendSelectionRange,
  mergeRangeAyahs,
  rangeAyahNumbers,
  withPageAyahs,
} from '../src/features/reader/services/selection-range.ts';
import { selectionCoversAyah } from '../src/features/reader/services/selection-persistence.ts';

function ayah(surahNumber, ayahNumber, text = `ayah ${surahNumber}:${ayahNumber}`) {
  return {
    surahNumber,
    ayahNumber,
    tajweedText: text,
    words: [
      {
        id: `${surahNumber}:${ayahNumber}:1`,
        position: 1,
        textUthmani: text,
        audioUrl: null,
        translationText: null,
      },
    ],
  };
}

// Page 1 carries the first ayahs of the surah, page 16 carries later ones.
const page1 = [ayah(2, 1), ayah(2, 2), ayah(2, 3)];
const page16 = [ayah(2, 200), ayah(2, 201), ayah(2, 202)];
const page8 = [ayah(2, 100), ayah(2, 101)];

const firstAyahSelection = {
  type: 'ayah',
  surahNumber: 2,
  ayah: page1[0],
  presentation: 'compact',
};

test('a run picked on page 1 and stretched on page 16 keeps the ayah it started from', () => {
  const run = extendSelectionRange(
    firstAyahSelection,
    2,
    firstAyahSelection.ayah.ayahNumber,
    201,
    page16,
    'compact',
  );

  assert.equal(run.type, 'range');
  assert.equal(run.surahNumber, 2);
  // The start is the first ayah he picked, not the first ayah of page 16.
  assert.equal(run.startAyah, 1);
  assert.equal(run.endAyah, 201);
  // Both ends are carried, so playback and the khatma start at ayah 1.
  assert.equal(run.ayahs[0].ayahNumber, 1);
  assert.equal(run.ayahs.at(-1).ayahNumber, 201);
  // Only the ayah he actually picked carries its text until page 1 is opened
  // again, which is when the rest of that page joins the run.
  assert.deepEqual(
    run.ayahs.map((item) => item.ayahNumber),
    [1, 200, 201],
  );
  assert.deepEqual(
    withPageAyahs(run, page1)?.ayahs.map((item) => item.ayahNumber),
    [1, 2, 3, 200, 201],
  );
});

test('the run is shown on every page it covers', () => {
  const run = extendSelectionRange(firstAyahSelection, 2, 1, 201, page16, 'compact');

  assert.equal(selectionCoversAyah(run, 2, 1), true);
  assert.equal(selectionCoversAyah(run, 2, 100), true);
  assert.equal(selectionCoversAyah(run, 2, 201), true);
  assert.equal(selectionCoversAyah(run, 2, 202), false);

  // A page the reader has not opened yet has no texts, but it still belongs to
  // the run: opening it adds its ayahs.
  const opened = withPageAyahs(run, page8);
  assert.ok(opened);
  assert.deepEqual(
    opened.ayahs.filter((item) => item.ayahNumber >= 100 && item.ayahNumber <= 101)
      .map((item) => item.ayahNumber),
    [100, 101],
  );
  assert.equal(opened.startAyah, 1);
  assert.equal(opened.endAyah, 201);
});

test('opening a page that adds nothing leaves the selection untouched', () => {
  const run = extendSelectionRange(firstAyahSelection, 2, 1, 201, page16, 'compact');

  assert.equal(withPageAyahs(run, page8)?.ayahs.length, run.ayahs.length + 2);
  const filled = withPageAyahs(run, page8);
  // Opening the same page again, or a page outside the run, changes nothing.
  assert.equal(withPageAyahs(filled, page8), null);
  assert.equal(withPageAyahs(filled, [ayah(3, 5)]), null);
  // A single ayah is not a run, so it never grows.
  assert.equal(withPageAyahs(firstAyahSelection, page8), null);
});

test('the run covers every ayah number between its ends', () => {
  const run = extendSelectionRange(firstAyahSelection, 2, 1, 201, page16, 'compact');

  const numbers = rangeAyahNumbers(run);
  assert.equal(numbers.length, 201);
  assert.equal(numbers[0], 1);
  assert.equal(numbers.at(-1), 201);
  // Marking the khatma covers the middle pages too, not only the loaded ayahs.
  assert.equal(numbers.includes(100), true);
  assert.deepEqual(rangeAyahNumbers(firstAyahSelection), [1]);
});

test('stretching backwards keeps the earlier ayah as the start', () => {
  const laterSelection = {
    type: 'ayah',
    surahNumber: 2,
    ayah: page16[1],
    presentation: 'compact',
  };

  const run = extendSelectionRange(laterSelection, 2, 201, 2, page1, 'compact');

  assert.equal(run.startAyah, 2);
  assert.equal(run.endAyah, 201);
  assert.deepEqual(
    run.ayahs.map((item) => item.ayahNumber),
    [2, 3, 201],
  );
});

test('a run already in hand is stretched again without repeating an ayah', () => {
  const run = extendSelectionRange(firstAyahSelection, 2, 1, 201, page16, 'compact');
  const stretched = extendSelectionRange(run, 2, 1, 202, page16, 'compact');

  const numbers = stretched.ayahs.map((item) => item.ayahNumber);
  assert.deepEqual(numbers, [...new Set(numbers)]);
  assert.equal(stretched.endAyah, 202);
  assert.equal(stretched.startAyah, 1);
});

test('a tap in another surah starts a new run instead of mixing the two', () => {
  const other = extendSelectionRange(
    firstAyahSelection,
    3,
    1,
    5,
    [ayah(3, 1), ayah(3, 5)],
    'compact',
  );

  assert.equal(other.surahNumber, 3);
  assert.deepEqual(other.ayahs.map((item) => item.ayahNumber), [1, 5]);
  assert.equal(other.startAyah, 1);
});

test('the merge keeps one ayah per number and orders them', () => {
  const merged = mergeRangeAyahs(
    [page16[2], page1[0]],
    [ayah(2, 201), ayah(2, 3), ayah(9, 4)],
    2,
    1,
    202,
  );

  assert.deepEqual(merged.map((item) => item.ayahNumber), [1, 3, 201, 202]);
});
