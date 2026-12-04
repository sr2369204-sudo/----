import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/features/offline-data');
// The app bundler provides `require` for the JSON files; load them directly here.
globalThis.require = (file) => JSON.parse(readFileSync(path.join(dir, file), 'utf8'));

const {
  alignChunk,
  alignPartial,
  alignRecitation,
  isCloseWord,
  normalizeWord,
  splitTranscript,
} = await import('../src/features/tasmi3/align.ts');
const { buildExpectedWords } = await import('../src/features/tasmi3/expected-words.ts');
const { verseKeysForScope } = await import('../src/features/tasmi3/scope.ts');
const { getBundledAyahText, getSurahAyahCount } = await import('../src/features/offline-data/index.ts');

function words(list) {
  return list.map((text, index) => ({
    text,
    surahNumber: 1,
    ayahNumber: 1,
    position: index + 1,
    wordId: `1:1:${index + 1}`,
  }));
}

test('normalisation folds the two spellings of the same word together', () => {
  assert.equal(normalizeWord('ٱلرَّحْمَٰنِ'), normalizeWord('الرحمن'));
  assert.equal(normalizeWord('أَنزَلْنَا'), normalizeWord('انزلنا'));
  // A small high alef is dropped, so the word is compared as written; a word
  // that differs only by it comes out as "close", never as a mistake.
  assert.equal(normalizeWord('مَٰلِكِ'), normalizeWord('ملك'));
  assert.equal(isCloseWord(normalizeWord('ٱلْعَٰلَمِينَ'), normalizeWord('العالمين')), true);
  assert.equal(normalizeWord('ٱلصَّلَوٰةِ'), normalizeWord('الصلوة'));
  assert.equal(normalizeWord('رَحْمَةٌ'), normalizeWord('رحمه'));
  assert.equal(normalizeWord('شَيْءٍ'), normalizeWord('شي'));
  assert.notEqual(normalizeWord('قَالَ'), normalizeWord('قُلْ'));
});

test('a transcript is split into bare words and drops punctuation', () => {
  assert.deepEqual(splitTranscript('بسم الله الرحمن الرحيم، '), ['بسم', 'الله', 'الرحمن', 'الرحيم']);
  assert.deepEqual(splitTranscript('  '), []);
});

test('a slip of one or two letters is close, not wrong', () => {
  assert.equal(isCloseWord(normalizeWord('الرحمن'), normalizeWord('الرحمان')), true);
  assert.equal(isCloseWord(normalizeWord('صراط'), normalizeWord('سراط')), true);
  // One letter apart in a long word is flagged for review (yellow), never as a
  // mistake: العالمين and الظالمين differ by a single letter.
  assert.equal(isCloseWord(normalizeWord('العالمين'), normalizeWord('الظالمين')), true);
  assert.equal(isCloseWord(normalizeWord('العالمين'), normalizeWord('الكتاب')), false);
});

test('a matching recitation scores a hundred with no mistakes', () => {
  const expected = words(['بسم', 'الله', 'الرحمن', 'الرحيم']);
  const result = alignRecitation(expected, ['بسم', 'الله', 'الرحمن', 'الرحيم']);
  assert.equal(result.summary.percent, 100);
  assert.equal(result.summary.ok, 4);
  assert.equal(result.mistakes.length, 0);
});

test('a different word in place is a mistake with what was heard', () => {
  const expected = words(['الحمد', 'لله', 'رب', 'العالمين']);
  const result = alignRecitation(expected, ['الحمد', 'لله', 'رب', 'الكتاب']);
  assert.equal(result.summary.wrong, 1);
  assert.equal(result.summary.ok, 3);
  const [mistake] = result.mistakes;
  assert.equal(mistake.status, 'wrong');
  assert.equal(mistake.text, 'العالمين');
  assert.equal(mistake.heard, 'الكتاب');
  assert.equal(mistake.wordId, '1:1:4');
  assert.ok(result.summary.percent < 100 && result.summary.percent > 50);
});

test('a skipped word is missing and keeps its place', () => {
  const expected = words(['مالك', 'يوم', 'الدين']);
  const result = alignRecitation(expected, ['مالك', 'الدين']);
  assert.equal(result.summary.missing, 1);
  const missing = result.mistakes.find((word) => word.status === 'missing');
  assert.equal(missing.text, 'يوم');
  assert.equal(missing.position, 2);
});

test('a word that is not in the text at all is extra', () => {
  const expected = words(['إياك', 'نعبد']);
  const result = alignRecitation(expected, ['إياك', 'نعبد', 'وإياك']);
  assert.equal(result.summary.extra, 1);
  assert.equal(result.summary.ok, 2);
  assert.equal(result.mistakes[0].status, 'extra');
  assert.equal(result.mistakes[0].text, 'وإياك');
});

test('a small slip counts as close and is not listed as a mistake', () => {
  const expected = words(['اهدنا', 'الصراط', 'المستقيم']);
  const result = alignRecitation(expected, ['اهدنا', 'السراط', 'المستقيم']);
  assert.equal(result.summary.close, 1);
  assert.equal(result.summary.wrong, 0);
  assert.equal(result.mistakes.length, 0);
  assert.ok(result.summary.percent > 80 && result.summary.percent < 100);
});

test('a whole page of matching words stays exact at length', () => {
  const list = Array.from({ length: 400 }, (_, index) => `كلمة${index}`);
  const expected = words(list);
  const result = alignRecitation(expected, list);
  assert.equal(result.summary.ok, 400);
  assert.equal(result.summary.percent, 100);
});

test('a long skip in the middle is still found', () => {
  const list = Array.from({ length: 300 }, (_, index) => `كلمة${index}`);
  const expected = words(list);
  const heard = list.filter((_, index) => index < 120 || index > 170);
  const result = alignRecitation(expected, heard);
  assert.equal(result.summary.missing, 51);
  assert.equal(result.summary.wrong, 0);
});

test('the scope turns into verse keys without touching the network', async () => {
  const ayahKeys = await verseKeysForScope(
    { type: 'ayah', surahNumber: 2, ayahNumber: 255 },
    { pageVerseKeys: async () => [], juzVerseKeys: async () => [], surahAyahCount: getSurahAyahCount },
  );
  assert.deepEqual(ayahKeys, ['2:255']);

  const rangeKeys = await verseKeysForScope(
    { type: 'ayahRange', surahNumber: 112, fromAyah: 1, toAyah: 4 },
    { pageVerseKeys: async () => [], juzVerseKeys: async () => [], surahAyahCount: getSurahAyahCount },
  );
  assert.deepEqual(rangeKeys, ['112:1', '112:2', '112:3', '112:4']);

  const surahKeys = await verseKeysForScope(
    { type: 'surah', surahNumber: 108 },
    { pageVerseKeys: async () => [], juzVerseKeys: async () => [], surahAyahCount: getSurahAyahCount },
  );
  assert.equal(surahKeys.length, 3);
});

test('expected words come from the page when the ayah is on it', () => {
  const page = {
    ayahs: [
      {
        surahNumber: 1,
        ayahNumber: 1,
        words: [
          { id: '1:1:1', position: 1, textUthmani: 'بِسْمِ' },
          { id: '1:1:2', position: 2, textUthmani: 'ٱللَّهِ' },
        ],
      },
    ],
  };
  const result = buildExpectedWords(['1:1'], page, getBundledAyahText);
  assert.equal(result.length, 2);
  assert.equal(result[0].wordId, '1:1:1');
  assert.equal(result[1].text, 'ٱللَّهِ');
});

test('expected words fall back to the bundled text for an ayah off the page', () => {
  const result = buildExpectedWords(['1:2'], { ayahs: [] }, getBundledAyahText);
  assert.ok(result.length > 0);
  assert.equal(result[0].surahNumber, 1);
  assert.equal(result[0].ayahNumber, 2);
  assert.equal(result[0].wordId, undefined);
});

test('a live segment marks only the words it actually reached', () => {
  const expected = words(['بسم', 'الله', 'الرحمن', 'الرحيم', 'الحمد', 'لله']);
  const first = alignChunk(expected, 0, ['بسم', 'الله', 'الرحمن']);
  assert.equal(first.nextCursor, 3);
  assert.equal(first.marks.length, 3);
  assert.equal(first.marks.every((word) => word.status === 'ok'), true);

  const second = alignChunk(expected, first.nextCursor, ['الرحيم', 'الحمد']);
  assert.equal(second.nextCursor, 5);
  assert.deepEqual(second.marks.map((word) => word.text), ['الرحيم', 'الحمد']);
});

test('the tail of a segment is never reported as skipped', () => {
  const expected = words(['اهدنا', 'الصراط', 'المستقيم', 'صراط', 'الذين']);
  // The segment ends after the second word: the rest has not been recited yet.
  const chunk = alignChunk(expected, 0, ['اهدنا', 'السراط']);
  assert.equal(chunk.nextCursor, 2);
  assert.equal(chunk.marks.some((word) => word.status === 'missing'), false);
  assert.equal(chunk.marks[1].status, 'close');
});

test('a segment with nothing recognisable leaves the cursor alone', () => {
  const expected = words(['بسم', 'الله']);
  const chunk = alignChunk(expected, 0, []);
  assert.deepEqual(chunk.marks, []);
  assert.equal(chunk.nextCursor, 0);
});

test('alignPartial leaves the words not yet spoken alone', () => {
  const expected = words(['بسم', 'الله', 'الرحمن', 'الرحيم']);
  const marks = alignPartial(expected, 0, ['بسم', 'الله']);
  assert.deepEqual(
    marks.map((word) => [word.text, word.status]),
    [
      ['بسم', 'ok'],
      ['الله', 'ok'],
    ],
  );
});

test('alignPartial still reports a word that was recited wrongly', () => {
  const expected = words(['الله', 'أكبر']);
  const marks = alignPartial(expected, 0, ['الله', 'أعظم']);
  assert.equal(marks.length, 2);
  assert.equal(marks[1].status, 'wrong');
});

test('a phrase is judged at the place he is at, not against the whole page', () => {
  // The same words occur again further down the page; a phrase recited now must
  // land on the words in front of him and not on the later copy.
  const expected = words([
    'قل', 'هو', 'الله', 'احد', 'الله', 'الصمد', 'لم', 'يلد', 'قل', 'هو', 'الله', 'احد',
  ]);
  const chunk = alignChunk(expected, 0, ['قل', 'هو', 'الله', 'احد'], 6);
  assert.equal(chunk.marks[0].status, 'ok');
  assert.equal(chunk.marks[0].position, 1);
  assert.equal(chunk.nextCursor, 4);
});

test('a short phrase cannot swallow the words far past the cursor', () => {
  const expected = words(['بسم', 'الله', 'الرحمن', 'الرحيم', 'مالك', 'يوم', 'الدين']);
  const chunk = alignChunk(expected, 0, ['بسم', 'الله'], 4);
  assert.equal(chunk.nextCursor, 2);
  assert.ok(chunk.marks.every((word) => word.position <= 2));
});

test('a window that re-hears the seam settles the word instead of repeating it', () => {
  const expected = words(['بسم', 'الله', 'الرحمن', 'الرحيم']);
  // The first window ended after "الله"; the next one starts by hearing it again.
  const chunk = alignChunk(expected, 2, ['الله', 'الرحمن', 'الرحيم'], 8, 2);
  assert.deepEqual(
    chunk.marks.map((word) => [word.text, word.status]),
    [
      ['الله', 'ok'],
      ['الرحمن', 'ok'],
      ['الرحيم', 'ok'],
    ],
  );
  assert.equal(chunk.nextCursor, 4);
});

test('re-reading the seam never moves the reader backwards', () => {
  const expected = words(['بسم', 'الله', 'الرحمن', 'الرحيم']);
  const chunk = alignChunk(expected, 3, ['الله', 'الرحمن'], 8, 2);
  assert.ok(chunk.nextCursor >= 3);
});
