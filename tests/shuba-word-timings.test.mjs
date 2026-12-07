import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  SHUBA_WORD_TIMINGS_MS,
  shubaWordSpan,
} from '../src/features/reader/data/shuba-word-timings.ts';
import { shubaWordAudioUrl } from '../src/features/reader/data/shuba-word-audio.ts';
import { SHUBAH_VERSE_TIMINGS_MS } from '../src/features/quran/services/shubah-verse-timings.ts';

/** The difference dataset as it is shipped, read straight from the bundle. */
const HAFS_SHUBA_DIFF = JSON.parse(
  readFileSync(new URL('../assets/shuba/hafs-shuba-diff.json', import.meta.url), 'utf8'),
).items;

/** Every `surah:ayah:position` the difference marks carry. */
function markedWords() {
  const keys = [];
  for (const [ref, words] of Object.entries(HAFS_SHUBA_DIFF)) {
    for (const position of Object.keys(words)) {
      keys.push(`${ref}:${position}`);
    }
  }
  return keys;
}

test('every marked word has a sound, and nothing else does', () => {
  const marked = markedWords();
  assert.equal(marked.length, 466, 'the difference dataset marks 466 words');
  assert.deepEqual(Object.keys(SHUBA_WORD_TIMINGS_MS).sort(), marked.sort());
});

test('each span is a real slice of its surah file', () => {
  for (const [key, span] of Object.entries(SHUBA_WORD_TIMINGS_MS)) {
    const [surah, ayah, position] = key.split(':').map(Number);
    const [start, end] = span;
    assert.ok(Number.isInteger(start) && Number.isInteger(end), `${key} is whole milliseconds`);
    assert.ok(start >= 0, `${key} starts inside the file`);
    assert.ok(end > start, `${key} lasts`);
    // The longest words in the recording are the spelled-out letters that open
    // a surah; a word is never more than a few seconds.
    assert.ok(end - start < 15000, `${key} is a word, not a passage`);
    const verse = SHUBAH_VERSE_TIMINGS_MS[surah - 1];
    assert.ok(verse, `surah ${surah} carries ayah timings`);
    const verseStart = verse[(ayah - 1) * 2];
    const verseEnd = verse[(ayah - 1) * 2 + 1];
    assert.ok(
      start >= verseStart && end <= verseEnd,
      `${key} sits inside its own ayah (${verseStart}..${verseEnd})`,
    );
    assert.ok(position > 0, `${key} counts its words from one`);
  }
});

test('the word a reader cannot look up returns nothing', () => {
  assert.equal(shubaWordSpan(1, 1, 1), null);
  assert.equal(shubaWordSpan(2, 255, 1), null);
  assert.deepEqual(shubaWordSpan(15, 7, 1), [78900, 79630]);
});

test('15:7 hears the joined word whole', () => {
  // شعبة writes 15:7's first word joined ("لَوۡمَا") where the page and the
  // timing file carry "لَوْ" and "مَا" apart, so its sound runs to the end of
  // the second one — the only word in the Mushaf whose span covers two.
  const [start, end] = shubaWordSpan(15, 7, 1);
  assert.equal(start, 78900);
  assert.equal(end, 79630);
  const verse = SHUBAH_VERSE_TIMINGS_MS[14];
  assert.ok(end <= verse[12 + 1], 'it still ends inside its ayah');
});

test('the surah files keep the folder’s own names', () => {
  assert.equal(shubaWordAudioUrl(1), 'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim/001.mp3');
  assert.equal(shubaWordAudioUrl(6), 'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim/6.mp3');
  assert.equal(shubaWordAudioUrl(30), 'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim/030.mp3');
  assert.equal(shubaWordAudioUrl(31), 'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim/31.mp3');
  assert.equal(shubaWordAudioUrl(99), 'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim/99.mp3');
  assert.equal(shubaWordAudioUrl(100), 'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim/100.mp3');
  assert.equal(shubaWordAudioUrl(114), 'https://media.way2quran.com/saber-abdel-hakam/shubah-an-asim/114.mp3');
  const names = new Set();
  for (let surah = 1; surah <= 114; surah += 1) {
    names.add(shubaWordAudioUrl(surah));
  }
  assert.equal(names.size, 114, 'one file per surah, no repeats');
});
