import assert from 'node:assert/strict';
import test from 'node:test';

import {
  alignerMarks,
  compareWords,
  consonants,
  createAligner,
  expectedWords,
  feedAligner,
  heardPath,
  heardWords,
  isWordWrong,
  lettersOfText,
  mapWords,
  wordReviewsFor,
  liveReviews,
  resetAligner,
} from '../src/features/quranlab/feedback/live-compare.ts';

// Token ids: 1 = word bar, 2..29 = consonants, 31..36 = vowels.
const BAR = 1;
const BA = 3;
const TA = 4;
const JEEM = 6;
const SEEN = 13;
const MEEM = 25;
const A = 31;
const I = 32;
const U = 33;

const tokensOf = (units) => units.map((id) => ({ id }));
const wordsOf = (unitsList) => unitsList.map((u) => [...u]);

test('correct recitation stays unmarked', () => {
  const expected = wordsOf([
    [BA, A],
    [TA, I],
    [SEEN, U],
  ]);
  const heard = heardWords(
    tokensOf([BA, A, BAR, TA, I, BAR, SEEN, U, BAR]),
    9,
  );
  assert.deepEqual(compareWords(expected, heard), []);
});

test('a different vowel never marks a word', () => {
  const expected = wordsOf([
    [BA, A],
    [TA, I],
  ]);
  const heard = heardWords(tokensOf([BA, U, BAR, TA, A, BAR]), 6);
  assert.deepEqual(compareWords(expected, heard), []);
});

test('a substituted consonant is marked once the next word lines up', () => {
  const expected = wordsOf([
    [BA, A],
    [TA, I],
    [SEEN, U],
  ]);
  const heard = heardWords(tokensOf([BA, A, BAR, JEEM, I, BAR, SEEN, U, BAR]), 9);
  const marks = compareWords(expected, heard);
  assert.deepEqual(marks, [{ index: 1, kind: 'sub' }]);
});

test('a skipped word is marked as missing', () => {
  const expected = wordsOf([
    [BA, A],
    [TA, I],
    [SEEN, U],
  ]);
  const heard = heardWords(tokensOf([BA, A, BAR, SEEN, U, BAR]), 6);
  assert.deepEqual(compareWords(expected, heard), [{ index: 1, kind: 'missing' }]);
});

test('a word still being heard is not looked at', () => {
  const expected = wordsOf([
    [BA, A],
    [TA, I],
  ]);
  // The second word has no bar after it yet, so it is not settled as a word.
  const heard = heardWords(tokensOf([BA, A, BAR, TA, I]), 5);
  assert.equal(heard.length, 1);
  assert.deepEqual(compareWords(expected, heard), []);
});

test('two ayat read joined are not marked', () => {
  const expected = wordsOf([
    [BA, A],
    [TA, I],
  ]);
  const heard = heardWords(tokensOf([BA, A, TA, I, BAR]), 5);
  assert.deepEqual(compareWords(expected, heard), []);
});

test('one word split in two by the model is not marked', () => {
  const expected = wordsOf([[SEEN, U, MEEM]]);
  const heard = heardWords(tokensOf([SEEN, U, BAR, MEEM, BAR]), 5);
  assert.deepEqual(compareWords(expected, heard), []);
});

test('an alignment that never recovers marks nothing more than the first word', () => {
  const expected = wordsOf([
    [BA, A],
    [TA, I],
    [SEEN, U],
  ]);
  const heard = heardWords(tokensOf([JEEM, A, BAR, MEEM, I, BAR, BA, U, BAR]), 9);
  const marks = compareWords(expected, heard);
  assert.ok(marks.length <= 1, `too many marks: ${JSON.stringify(marks)}`);
});

test('at the end of the ayah, words never heard are missing', () => {
  const expected = wordsOf([
    [BA, A],
    [TA, I],
    [SEEN, U],
  ]);
  const heard = heardWords(tokensOf([BA, A, BAR]), 3, true);
  assert.deepEqual(compareWords(expected, heard, true), [
    { index: 1, kind: 'missing' },
    { index: 2, kind: 'missing' },
  ]);
});

test('the reviews paint exactly the marked words', () => {
  const reviews = liveReviews(3, [{ index: 1, kind: 'sub' }]);
  assert.deepEqual(
    reviews.map((r) => r.flagged),
    [false, true, false],
  );
  assert.equal(reviews[1].reasons.length, 1);
});

test('the expected words come from the reference, split at the bars', () => {
  const words = expectedWords([BA, A, BAR, TA, I]);
  assert.deepEqual(words, [
    [BA, A],
    [TA, I],
  ]);
  assert.deepEqual(consonants([BA, A, TA]), [BA, TA]);
});

// -- The unit path: the words come from the reference, not from the heard stream

test('the decoded stream has no word boundary, and sounds still come out', () => {
  // Exactly what a take settles as: sounds only, not one word bar in the run.
  const sounds = heardPath(tokensOf([BA, A, SEEN, I, MEEM, A]), 6);
  assert.deepEqual(sounds, [BA, SEEN, MEEM]);
});

test('a correct recitation reaches every word and marks none', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [BA, TA, SEEN]);
  assert.equal(aligner.reached, 3);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('one differing sound in a word he said does not mark it', () => {
  const aligner = createAligner([BA, TA, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [BA, SEEN]);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('two differing sounds in one word mark that word', () => {
  const aligner = createAligner([BA, TA, SEEN, BAR, MEEM, U, BAR]);
  feedAligner(aligner, [JEEM, JEEM, SEEN, MEEM]);
  assert.deepEqual(alignerMarks(aligner), [{ index: 0, kind: 'sub' }]);
});

test('a held consonant written twice is one sound and marks nothing', () => {
  const sounds = heardPath(tokensOf([BA, A, BA, A, TA, I]), 6);
  assert.deepEqual(sounds, [BA, TA]);
  const aligner = createAligner([BA, A, BAR, TA, I, BAR]);
  feedAligner(aligner, sounds);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('a long vowel never decides a word', () => {
  // The heard side carries the madd letter as a sound of its own.
  const aligner = createAligner([BA, A, BAR, MEEM, 35, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [BA, MEEM, 29, SEEN]);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('the place re-anchors at an ayah boundary instead of marking ahead', () => {
  // Ayah one ends with a stop the model hears as an extra sound before ayah two.
  const aligner = createAligner([BA, A, BAR, TA, I, BAR, SEEN, U, BAR], [2, 1]);
  feedAligner(aligner, [BA, TA, JEEM, SEEN]);
  assert.equal(aligner.reached, 3);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('a long stall is forced forward rather than marking the page', () => {
  const units = [BA, A, BAR, TA, I, BAR, SEEN, U, BAR, MEEM, A, BAR];
  const aligner = createAligner(units);
  // Three sounds the text does not have, then the rest of the ayah as written.
  feedAligner(aligner, [BA, TA, SEEN, MEEM]);
  assert.deepEqual(alignerMarks(aligner), []);
  assert.equal(aligner.reached, 4);
});

test('a skipped word is marked missing and the next word stays clean', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [BA, SEEN]);
  assert.equal(aligner.reached, 3);
  assert.deepEqual(alignerMarks(aligner), [{ index: 1, kind: 'missing' }]);
});

test('an extra sound is dropped and never marks a word', () => {
  const aligner = createAligner([BA, A, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [BA, TA, SEEN]);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('a word is judged only once the sound has passed it', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR]);
  feedAligner(aligner, [BA]);
  assert.equal(aligner.reached, 1);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('feeding the same sounds twice changes nothing', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR]);
  const sounds = [BA, TA];
  feedAligner(aligner, sounds);
  const reached = aligner.reached;
  feedAligner(aligner, sounds);
  assert.equal(aligner.reached, reached);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('a reset puts the aligner back to the start of the same path', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR]);
  feedAligner(aligner, [BA, TA]);
  resetAligner(aligner);
  assert.equal(aligner.reached, 0);
  assert.equal(aligner.heard, 0);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('a shorter sound list never moves the place back', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [BA, TA, SEEN]);
  const reached = aligner.reached;
  const heard = aligner.heard;
  feedAligner(aligner, [BA]);
  assert.equal(aligner.reached, reached);
  assert.equal(aligner.heard, heard);
  assert.deepEqual(alignerMarks(aligner), []);
});

test('a word nothing of was heard keeps the page ink', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [BA]);
  const reviews = wordReviewsFor(aligner, 0, 3);
  assert.deepEqual(reviews.map((r) => r.index), [0]);
  assert.equal(reviews[0].flagged, false);
});

test('what he says before the scope never shifts the place', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR]);
  // An isti'adha and a basmala before the first word of the scope.
  feedAligner(aligner, [2, 27, 24, 7, 25, 11, 7, 25, 26, 11, 7, 25, BA, TA]);
  assert.equal(aligner.reached, 2);
  assert.deepEqual(alignerMarks(aligner), []);
});

// -- A lost place must not redden the rest of the page

const EIGHT = [
  BA, A, BAR, TA, I, BAR, SEEN, U, BAR, MEEM, A, BAR,
  JEEM, I, BAR, 7, A, BAR, 9, I, BAR, 11, A, BAR,
];

test('a word the place was slow for never reddens the words after it', () => {
  const aligner = createAligner(EIGHT);
  feedAligner(aligner, [BA, TA, MEEM, JEEM, 7, 9, 11]);
  const marks = alignerMarks(aligner);
  assert.equal(marks.length, 1);
  assert.equal(marks[0].index, 2);
  // Every word after the lost one is lined up again and stays clean.
  for (const w of [3, 4, 5, 6, 7]) assert.equal(isWordWrong(aligner, w), false);
});

test('a single wrong word still shows red, and only that word', () => {
  const aligner = createAligner(EIGHT);
  feedAligner(aligner, [BA, TA, SEEN, JEEM, JEEM, 7, 9, 11]);
  const marks = alignerMarks(aligner);
  assert.equal(marks.length, 1);
  assert.equal(marks[0].index, 3);
});

test('the place never moves backwards when it re-syncs', () => {
  const aligner = createAligner(EIGHT);
  feedAligner(aligner, [BA, TA, SEEN]);
  const before = aligner.ei;
  feedAligner(aligner, [BA, TA, SEEN, MEEM, JEEM, 7, 9, 11]);
  assert.equal(aligner.ei >= before, true);
});

// -- The page's words are not always the reference's words

test('a page word is read as its consonants', () => {
  assert.equal(lettersOfText('ٱلْفَلَقِ'), 'لفلق');
  assert.equal(lettersOfText('أَعُوذُ'), 'ءعوذ');
  assert.equal(lettersOfText('ۖ'), '');
});

test('a pause mark on the page does not shift the words after it', () => {
  const reference = ['قل', 'ءعوذ', 'برب', 'لفلق'];
  const page = ['قل', 'ءعوذ', '', 'برب', 'لفلق'];
  assert.deepEqual(mapWords(reference, page), [0, 1, 3, 4]);
});

test('the same words on both sides map straight through', () => {
  const reference = ['قل', 'ءعوذ', 'برب', 'لفلق'];
  const page = ['قل', 'ءعوذ', 'برب', 'لفلق'];
  assert.deepEqual(mapWords(reference, page), [0, 1, 2, 3]);
});
