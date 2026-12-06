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
  isWordJudged,
  isWordConfirmed,
  wordLetters,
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
const RA = 11;
const NOON = 26;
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

test('75 percent of a word is green, below that is red (his rule)', () => {
  // One of two letters is 50 percent: a different word.
  const two = createAligner([BA, TA, BAR, SEEN, U, BAR]);
  feedAligner(two, [BA, JEEM, SEEN], 0, true);
  assert.equal(isWordWrong(two, 0), true);
  // Three of four letters is 75 percent: the same word.
  const four = createAligner([BA, TA, SEEN, MEEM, BAR]);
  feedAligner(four, [BA, TA, SEEN], 0, true);
  assert.equal(isWordWrong(four, 0), false);
  assert.equal(isWordConfirmed(four, 0), true);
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

test('a long vowel is a sound of the word: heard counts, left out is a missing sound', () => {
  // Reference: ب, then a word م + ii, then س. The madd letter is pronounced.
  const reference = [BA, A, BAR, MEEM, 35, BAR, SEEN, U, BAR];
  const said = createAligner(reference);
  feedAligner(said, [BA, MEEM, 35, SEEN], 0, true);
  assert.equal(said.wordSounds[1], 2);
  assert.equal(said.hits[1], 2);
  assert.equal(isWordConfirmed(said, 1), true);
  const short = createAligner(reference);
  feedAligner(short, [BA, MEEM, SEEN], 0, true);
  assert.equal(short.hits[1], 1);
  assert.equal(isWordWrong(short, 1), true);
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

test('a word nothing was heard for carries no colour (his rule)', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [BA, SEEN]);
  assert.equal(aligner.reached, 3);
  assert.deepEqual(alignerMarks(aligner), []);
  assert.equal(isWordConfirmed(aligner, 1), false);
});

test('a word said as another word is wrong even though extra sounds were heard', () => {
  // Three consonants of the text, one of them heard, and a different word said
  // in its place: fewer than half of it was covered, so it is not the word.
  const aligner = createAligner([BA, A, BAR, SEEN, RA, NOON, BAR, MEEM, A, BAR]);
  feedAligner(aligner, [BA, JEEM, MEEM, MEEM, 19, MEEM]);
  assert.equal(isWordWrong(aligner, 1), true);
  assert.equal(isWordWrong(aligner, 0), false);
});

test('a word left out at the start carries no colour when his sounds begin at the next word', () => {
  // He opened at the second word: the opening lines up with it sound for sound,
  // so the first word is a word he did not say, not a place we lost.
  const aligner = createAligner([BA, A, BAR, TA, I, BAR, SEEN, U, BAR]);
  feedAligner(aligner, [TA, SEEN], 0, true);
  // Nothing was heard for the first word, so it carries no colour.
  assert.equal(isWordWrong(aligner, 0), false);
  assert.equal(isWordConfirmed(aligner, 0), false);
  assert.equal(isWordWrong(aligner, 1), false);
  assert.equal(isWordWrong(aligner, 2), false);
});

test('a repeat of what he already read does not move the place', () => {
  // He reads three words, goes back over them, then carries on. Repeating is
  // normal in tasmi3: the repeat is not new text and must not push the place.
  const aligner = createAligner([
    BA, A, BAR, TA, I, BAR, SEEN, U, BAR,
    MEEM, A, BAR, JEEM, I, BAR, RA, A, BAR, NOON, A, BAR, 7, A, BAR, 9, A, BAR,
  ]);
  const heard = [BA, TA, SEEN, BA, TA, SEEN, MEEM, JEEM, RA, NOON, 7, 9];
  feedAligner(aligner, heard, 0, true);
  assert.equal(aligner.reached, 9);
  for (let w = 0; w < 9; w += 1) assert.equal(isWordWrong(aligner, w), false);
});

test('a word he left out is red even when its only sound opens the next word', () => {
  // وَٱلْفَتْحُ then وَرَأَيْتَ: the و that opens وَرَأَيْتَ was heard while the
  // place was still in وَٱلْفَتْحُ. That word has one sound of six, and the
  // place jumped over it, so it is a word he did not say.
  const aligner = createAligner([
    BA, A, BAR,
    TA, I, SEEN, U, JEEM, A, MEEM, I, NOON, A, SEEN, I, BAR,
    RA, A, MEEM, I, BAR,
  ]);
  feedAligner(aligner, [BA, TA, RA, MEEM]);
  assert.equal(isWordWrong(aligner, 1), true);
  assert.equal(isWordWrong(aligner, 0), false);
  assert.equal(isWordWrong(aligner, 2), false);
});

test('a word is never painted while it is still being heard', () => {
  const aligner = createAligner([BA, A, BAR, SEEN, U, RA, A, NOON, U, BAR]);
  feedAligner(aligner, [BA, SEEN, RA], 0, false);
  assert.equal(isWordJudged(aligner, 1), false);
  feedAligner(aligner, [BA, SEEN, RA, NOON], 0, true);
  assert.equal(isWordJudged(aligner, 1), true);
  assert.equal(isWordWrong(aligner, 1), false);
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

test('a word the place was slow for is the only mark, and the words after it stay clean', () => {
  const aligner = createAligner(EIGHT);
  feedAligner(aligner, [BA, TA, MEEM, JEEM, 7, 9, 11]);
  // The word that was never heard is the mark; the place is not doubted, and
  // every word after it lines up again and stays clean.
  assert.deepEqual(alignerMarks(aligner), []);
  for (const w of [0, 1, 3, 4, 5, 6, 7]) assert.equal(isWordWrong(aligner, w), false);
});

test('two sounds that are not the text make a word red, a word heard as written does not', () => {
  const reference = [BA, A, BAR, SEEN, U, RA, A, NOON, U, BAR];
  const clean = createAligner(reference);
  feedAligner(clean, [BA, SEEN, RA, NOON], 0, true);
  assert.equal(clean.hits[1], 3);
  assert.equal(isWordWrong(clean, 1), false);
  const wrong = createAligner(reference);
  feedAligner(wrong, [BA, SEEN, BA, BA], 0, true);
  assert.equal(wrong.hits[1], 1);
  assert.equal(wrong.diff[1], 2);
  assert.equal(isWordWrong(wrong, 1), true);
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

// -- A shadda never decides a word, in either direction

test('a doubled consonant counts once on the reference side and once in the stream', () => {
  // شَرِّ as the reference writes it: ش ر ر, and as the model sends it: ش ر.
  const aligner = createAligner([SEEN, RA, RA, BAR, BA, A, BAR]);
  feedAligner(aligner, [SEEN, RA, BA], 0, true);
  assert.equal(isWordWrong(aligner, 0), false);
  assert.equal(aligner.hits[0], 2);
});

test('a stream that doubles a consonant the reference holds once is still the word', () => {
  const aligner = createAligner([SEEN, RA, BAR, BA, A, BAR]);
  feedAligner(aligner, [SEEN, RA, RA, BA], 0, true);
  assert.equal(isWordWrong(aligner, 0), false);
});

// -- The newest sound is decided with the sound after it

test('the newest settled sound waits for the next chunk', () => {
  const aligner = createAligner([BA, A, BAR, TA, I, BAR]);
  feedAligner(aligner, [BA], 0, false);
  assert.equal(aligner.heard, 0);
  feedAligner(aligner, [BA, TA]);
  assert.equal(aligner.hits[0], 1);
});

test('a nasal the text has no consonant for does not shift the words after it', () => {
  // مِن شَرِّ: the model writes a nasal for the tanween of a word before, then
  // the words continue. The nasal must be dropped, not spent on the next word.
  const aligner = createAligner([SEEN, RA, BAR, MEEM, A, BAR, BA, A, BAR]);
  feedAligner(aligner, [SEEN, RA, NOON, MEEM, BA], 0, true);
  assert.equal(isWordWrong(aligner, 0), false);
  assert.equal(isWordWrong(aligner, 1), false);
  assert.equal(isWordWrong(aligner, 2), false);
});

// -- A garbled repeat of the word he just read is not a fault

const LAM = 24;
const HA = 27;
const FA = 21;
const QAF = 22;

/** A scope of four words, the shape a tasmi3 take is compared on. */
function fourWords() {
  const words = [
    [BA, TA],
    [SEEN, MEEM],
    [NOON, JEEM],
    [RA, LAM],
  ];
  const units = words.flatMap((word, index) => (index === 0 ? word : [BAR, ...word]));
  return { words, units };
}

test('a short run of the wrong sounds right after a word, then the text again, is ignored', () => {
  // He finishes a word, tries it again and it comes out garbled, then he goes on
  // with the next word sound for sound.
  const { words, units } = fourWords();
  const garbled = [FA, QAF, JEEM];
  const aligner = createAligner(units);
  feedAligner(aligner, [...words[0], ...words[1], ...garbled, ...words[2], ...words[3]], 0, true);
  assert.equal(aligner.reached, 4);
  for (let w = 0; w < 4; w += 1) assert.equal(isWordWrong(aligner, w), false);
});

test('the same garbled run while the take is still coming does not move the place', () => {
  const { words, units } = fourWords();
  const heard = [...words[0], ...words[1], ...words[2]];
  const aligner = createAligner(units);
  for (let i = 1; i <= heard.length; i += 1) feedAligner(aligner, heard.slice(0, i), aligner.heard, false);
  assert.equal(isWordWrong(aligner, 2), false);
});

test('a garbled run never hides a word left out whole', () => {
  // The word at the place is not said at all: after the run his voice is on the
  // word after it, so nothing picks the place up and the word stays his to
  // answer for.
  const words = [
    [BA, TA],
    [SEEN, MEEM],
    [NOON, JEEM, SEEN],
    [RA, LAM],
  ];
  const units = words.flatMap((word, index) => (index === 0 ? word : [BAR, ...word]));
  const aligner = createAligner(units);
  feedAligner(aligner, [...words[0], ...words[1], FA, QAF, ...words[3]], 0, true);
  assert.equal(isWordWrong(aligner, 2), true);
});

test('a word said wrong in its middle is not forgiven', () => {
  // The run is not right after a word: the place is inside the word being read,
  // so nothing about it is a repeat.
  const words = [
    [BA, TA],
    [SEEN, MEEM],
    [NOON, JEEM, SEEN],
    [RA, LAM],
  ];
  const units = words.flatMap((word, index) => (index === 0 ? word : [BAR, ...word]));
  const aligner = createAligner(units);
  feedAligner(aligner, [...words[0], ...words[1], NOON, FA, QAF, ...words[3]], 0, true);
  assert.equal(isWordWrong(aligner, 2), true);
});

test('a word ending in a taa marbuta is the word with a haa or a taa', () => {
  // رَحْمَةٌ: the model settles a ت when he carries on and a ه when he stops.
  const aligner = createAligner([RA, HA, MEEM, HA, BAR, BA, TA, BAR]);
  feedAligner(aligner, [RA, HA, MEEM, TA, BA, TA], 0, true);
  assert.equal(aligner.hits[0], 4);
  assert.equal(isWordWrong(aligner, 0), false);
});

test('nonsense speech is never confirmed green; a correct take is', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const cons = () => 2 + Math.floor(rnd() * 28);
  const joined = [];
  const counts = [];
  for (let a = 0; a < 7; a += 1) {
    if (a) joined.push(BAR);
    for (let w = 0; w < 4; w += 1) {
      if (w) joined.push(BAR);
      for (let k = 0; k < 3; k += 1) joined.push(cons(), A);
    }
    counts.push(4);
  }
  const noise = createAligner(joined, counts);
  feedAligner(noise, Array.from({ length: 24 }, cons), 0, true);
  let green = 0;
  for (let w = 0; w < noise.reached; w += 1) if (isWordConfirmed(noise, w)) green += 1;
  assert.ok(green <= 2, `nonsense gave ${green} green words`);
  const good = createAligner(joined, counts);
  feedAligner(good, joined.filter((x) => x >= 2 && x <= 29), 0, true);
  for (let w = 0; w < good.reached; w += 1) assert.ok(isWordConfirmed(good, w));
});

// His three acceptance cases, with the basmala as the scope. Letters as token ids:
// ب3 س13 م25 ل24 ه27 ر11 ح7 ي29 ن26 ع19 ز12 ك23.
// الله has its long alef and الرحمن its alef, الرحيم its yaa: all pronounced.
const BASMALA = [
  3, A, 13, A, 25, A, BAR, 24, 34, 27, A, BAR,
  11, A, 7, A, 25, 34, 26, A, BAR, 11, A, 7, 35, 25, A, BAR,
];
const BASMALA_COUNTS = [4];
const say = (sounds) => {
  const aligner = createAligner(BASMALA, BASMALA_COUNTS);
  feedAligner(aligner, sounds, 0, true);
  return aligner;
};
const verdict = (aligner, w) =>
  isWordWrong(aligner, w) ? 'red' : isWordConfirmed(aligner, w) ? 'green' : 'plain';

test('his case 1: the basmala with the last letter missing is all green', () => {
  const a = say([3, 13, 25, 24, 34, 27, 11, 7, 25, 34, 26, 11, 7, 35]);
  assert.deepEqual([0, 1, 2, 3].map((w) => verdict(a, w)), ['green', 'green', 'green', 'green']);
});

test('his case 2: الرحيم where الرحمن was expected is red', () => {
  const a = say([3, 13, 25, 24, 34, 27, 11, 7, 35, 25]);
  assert.equal(verdict(a, 2), 'red');
});

test('his case 3: العزيز الحكيم where the basmala words were expected is red', () => {
  const a = say([3, 13, 25, 24, 34, 27, 19, 12, 35, 12, 7, 23, 35, 25]);
  assert.equal(verdict(a, 2), 'red');
});

test('the tap card detail carries the letters, what was heard in order, and the match count', () => {
  const a = say([3, 13, 25, 24, 34, 27, 11, 7, 35, 25]);
  const detail = JSON.parse(wordLetters(a, 2).detail);
  assert.equal(detail.n, 5);
  assert.deepEqual(detail.e, ['ر', 'ح', 'م', 'ا', 'ن']);
  // ر and ح matched, ي was an extra sound heard before م, then م matched.
  assert.deepEqual(detail.h.map((item) => item[1]), [1, 1, 3, 1]);
  assert.equal(detail.m, 2);
  const none = say([3, 13, 25, 24, 34, 27, 19, 12, 35, 12]);
  const d2 = JSON.parse(wordLetters(none, 2).detail);
  assert.equal(d2.h[0][1], 2);
  assert.equal(d2.m, 0);
});

test('the reference path carries a word\'s long vowel and not the assimilated lam', () => {
  // الرحمن is ر ح م ا ن: the alef is pronounced, the lam of the article is not.
  const a = createAligner(BASMALA, BASMALA_COUNTS);
  assert.deepEqual(JSON.parse(wordLetters(a, 2).detail).e, ['ر', 'ح', 'م', 'ا', 'ن']);
  assert.deepEqual(JSON.parse(wordLetters(a, 1).detail).e, ['ل', 'ا', 'ه']);
  assert.deepEqual(JSON.parse(wordLetters(a, 3).detail).e, ['ر', 'ح', 'ي', 'م']);
});

// A missing long vowel makes the word red whatever the percentage (his rule).
const QAALA = [28, A, 22, 34, 24, A, BAR];
const sayQaala = (sounds) => {
  const aligner = createAligner([BA, A, BAR, ...QAALA]);
  feedAligner(aligner, [BA, ...sounds], 0, true);
  return aligner;
};

test('وقال: with the alif heard it is green, without it it is red', () => {
  const heardAlif = sayQaala([28, 22, 34, 24]);
  assert.equal(heardAlif.wordSounds[1], 4);
  assert.equal(isWordWrong(heardAlif, 1), false);
  assert.equal(isWordConfirmed(heardAlif, 1), true);
  const noAlif = sayQaala([28, 22, 24]);
  assert.equal(noAlif.hits[1], 3);
  assert.equal(isWordWrong(noAlif, 1), true);
  assert.equal(isWordConfirmed(noAlif, 1), false);
});

test('a missing letter that is not a long vowel stays green at 75 percent', () => {
  const a = say([3, 13, 25, 24, 34, 27, 11, 7, 25, 34, 26, 11, 7, 35]);
  assert.equal(verdict(a, 3), 'green');
});

test('the basmala said exactly is green and nonsense is never green', () => {
  const a = say([3, 13, 25, 24, 34, 27, 11, 7, 25, 34, 26, 11, 7, 35, 25]);
  assert.deepEqual([0, 1, 2, 3].map((w) => verdict(a, w)), ['green', 'green', 'green', 'green']);
  const nonsense = say([19, 12, 5, 9, 28, 14, 6, 20, 15, 8, 2, 16]);
  for (let w = 0; w < nonsense.reached; w += 1) assert.notEqual(verdict(nonsense, w), 'green');
});
