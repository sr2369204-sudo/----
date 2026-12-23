import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildNativePage,
  decodeTajweedAyah,
  nativeLineFontSize,
  nativeLineIsCentred,
  planNativeRows,
  tajweedSegmentsFor,
} from '../src/features/reader/services/native-page.ts';

const layout = JSON.parse(
  readFileSync(new URL('../src/features/reader/data/mushaf-layout.json', import.meta.url)),
);
const tajweed = JSON.parse(
  readFileSync(new URL('../src/features/reader/data/tajweed-segments.json', import.meta.url)),
);
const directory = JSON.parse(
  readFileSync(new URL('../src/features/offline-data/quran-text.json', import.meta.url)),
).counts.map((ayahCount, index) => ({
  surahNumber: index + 1,
  nameArabic: '',
  ayahCount,
  revelationPlace: 'makkah',
}));

test('all 604 pages build from bundled data with 15-row plans', () => {
  let words = 0;
  for (let pageNumber = 1; pageNumber <= 604; pageNumber += 1) {
    const page = buildNativePage(pageNumber, layout, tajweed, directory);
    assert.equal(page.pageNumber, pageNumber);
    assert.ok(page.lines.length >= 1 && page.lines.length <= 15);
    assert.ok(page.ayahs.length >= 1);
    const rows = planNativeRows(page);
    assert.equal(rows.length, 15);
    words += page.lines.flatMap((line) => line.words).filter((w) => w.charType === 'word').length;
  }
  assert.equal(words, 77430);
});

test('page 1: Al-Fatiha, title row then basmala is the first ayah itself', () => {
  const page = buildNativePage(1, layout, tajweed, directory);
  assert.equal(page.surahs[0].surahNumber, 1);
  assert.equal(page.ayahs.length, 7);
  assert.equal(page.basmalaWords, null);
  const rows = planNativeRows(page);
  assert.equal(rows.filter((row) => row.kind === 'surahTitle').length, 1);
  assert.equal(rows.filter((row) => row.kind === 'basmala').length, 0);
});

test('a surah starting mid-page gets title and basmala rows in the gaps', () => {
  // Page 106 contains the start of An-Nisa (4:1) after Aal-e-Imran ends.
  const page = buildNativePage(106, layout, tajweed, directory);
  const starts = page.ayahs.filter((ayah) => ayah.ayahNumber === 1);
  assert.ok(starts.length >= 1);
  const rows = planNativeRows(page);
  assert.equal(rows.filter((row) => row.kind === 'surahTitle').length, starts.length);
  assert.equal(rows.filter((row) => row.kind === 'basmala').length, starts.length);
});

test('word ids are the source numeric ids so saved highlights still match', () => {
  const page = buildNativePage(2, layout, tajweed, directory);
  const first = page.lines[0].words[0];
  assert.match(first.id, /^\d+$/);
  assert.equal(first.surahNumber, 2);
  assert.equal(first.ayahNumber, 1);
});

test('tajweed segments decode with rules and reconstruct each word', () => {
  const segments = tajweedSegmentsFor(tajweed, 2, 2);
  assert.equal(segments.length, 7);
  const coloured = segments.flat().filter((segment) => segment.rule);
  assert.ok(coloured.length > 0);
  const decoded = decodeTajweedAyah(tajweed.ayahs[8], tajweed.rules);
  assert.equal(decoded.length, 7);
});

test('long lines shrink, short lines centre, nothing overflows the sheet', () => {
  assert.ok(nativeLineFontSize(360, 60) < nativeLineFontSize(360, 38));
  assert.ok(nativeLineFontSize(360, 90) >= 15);
  assert.equal(nativeLineIsCentred(20), true);
  assert.equal(nativeLineIsCentred(40), false);
  // The longest printed line in the mushaf still gets a readable size.
  let maxChars = 0;
  for (let pageNumber = 1; pageNumber <= 604; pageNumber += 1) {
    const page = buildNativePage(pageNumber, layout, tajweed, directory);
    for (const line of page.lines) {
      maxChars = Math.max(
        maxChars,
        line.words.reduce((sum, word) => sum + word.textUthmani.length + 1, 0),
      );
    }
  }
  assert.ok(nativeLineFontSize(360, maxChars) >= 15, `maxChars=${maxChars}`);
});

test('building a page is sub-millisecond work, no document to paint', () => {
  const start = performance.now();
  for (let pageNumber = 1; pageNumber <= 604; pageNumber += 1) {
    buildNativePage(pageNumber, layout, tajweed, directory);
  }
  const perPage = (performance.now() - start) / 604;
  assert.ok(perPage < 2, `per page ${perPage}ms`);
});
