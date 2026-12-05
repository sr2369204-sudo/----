import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '../src/features/offline-data');
globalThis.require = (file) => JSON.parse(readFileSync(path.join(dataDir, file), 'utf8'));

const { buildCorpus } = await import('../src/features/recitation/corpus.ts');
const { buildTrigramIndex, createPositionTracker, positionOf } = await import(
  '../src/features/recitation/position.ts'
);
const { getBundledAyahText, getSurahAyahCount } = await import(
  '../src/features/offline-data/index.ts'
);

const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
const started = performance.now();
const corpus = buildCorpus(getBundledAyahText, counts);
const corpusMs = performance.now() - started;
const indexStarted = performance.now();
const index = buildTrigramIndex(corpus);
const indexMs = performance.now() - indexStarted;

const transcripts = JSON.parse(
  readFileSync(path.join(here, 'fixtures/recitation-transcripts.json'), 'utf8'),
);

function tracker(options) {
  return createPositionTracker(corpus, options, index);
}

/** Flat index of the first word of an ayah. */
function ayahStart(surah, ayah) {
  const at = corpus.ayahs.findIndex(([s, a]) => s === surah && a === ayah);
  return corpus.ayahStart[at];
}

/** The ayah the cursor must be in once the ayah (surah, ayah) is finished. */
function ayahAfter(surah, ayah) {
  const at = corpus.ayahs.findIndex(([s, a]) => s === surah && a === ayah);
  return corpus.ayahs[at + 1] ?? null;
}

/** How many places in the Quran begin with exactly these words. */
const occurrences = new Map();
for (let i = 0; i + 5 < corpus.words.length; i += 1) {
  const key = corpus.words.slice(i, i + 6).join(' ');
  const list = occurrences.get(key);
  if (list) list.push(i);
  else occurrences.set(key, [i]);
}

test('the corpus is the whole mushaf, in recitation order', () => {
  assert.equal(corpus.ayahs.length, 6236);
  assert.ok(corpus.words.length > 70000 && corpus.words.length < 90000, `${corpus.words.length}`);
  assert.equal(corpus.words[0], 'بسم');
  assert.deepEqual(corpus.refs[0], { surahNumber: 1, ayahNumber: 1, position: 1 });
  const last = corpus.refs[corpus.refs.length - 1];
  assert.deepEqual([last.surahNumber, last.ayahNumber], [114, 6]);
  const middle = ayahStart(2, 255) + 3;
  assert.equal(positionOf(corpus, middle).surahNumber, 2);
  assert.equal(positionOf(corpus, middle).ayahNumber, 255);
  console.log(
    `corpus: ${corpus.words.length} words in ${corpusMs.toFixed(0)} ms; ` +
      `index: ${index.size} trigrams in ${indexMs.toFixed(0)} ms`,
  );
});

test('a six-word phrase that occurs once locks exactly where it was said', () => {
  let unique = 0;
  let locked = 0;
  let wrong = 0;
  const missed = [];
  for (let start = 0; start + 8 < corpus.words.length; start += 271) {
    const heard = corpus.words.slice(start, start + 6);
    if ((occurrences.get(heard.join(' ')) ?? []).length !== 1) continue;
    unique += 1;
    const result = tracker().feed(heard);
    if (result.status === 'following' && result.position) {
      if (result.position.cursor === start + 6) locked += 1;
      else {
        wrong += 1;
        missed.push({ start, at: result.position.cursor });
      }
    } else {
      missed.push({ start, status: result.status });
    }
  }
  const rate = locked / unique;
  console.log(`unique phrases: ${locked}/${unique} locked exactly (${(rate * 100).toFixed(1)}%)`);
  if (missed.length) console.log('not exact:', JSON.stringify(missed.slice(0, 6)));
  // Nothing is ever shown as a certain position that is not the right one.
  assert.equal(wrong, 0);
  assert.ok(rate >= 0.95, `${locked}/${unique}`);
});

test('a phrase repeated across the Quran is never shown as a certain position', () => {
  let repeated = 0;
  let lockedAnyway = 0;
  for (let start = 0; start + 8 < corpus.words.length; start += 271) {
    const heard = corpus.words.slice(start, start + 6);
    if ((occurrences.get(heard.join(' ')) ?? []).length < 2) continue;
    repeated += 1;
    if (tracker().feed(heard).status === 'following') lockedAnyway += 1;
  }
  console.log(`repeated phrases: ${repeated}, locked on one phrase: ${lockedAnyway}`);
  assert.ok(repeated > 10, `${repeated}`);
  assert.equal(lockedAnyway, 0);
});

test('Ar-Rahman 13 alone is not enough, and the next words settle it', () => {
  const start = ayahStart(55, 13);
  const run = tracker();
  assert.equal(run.feed(corpus.words.slice(start, start + 4)).status, 'searching');
  const second = run.feed(corpus.words.slice(start + 4, start + 9));
  assert.equal(second.status, 'following');
  assert.equal(second.position.surahNumber, 55);
});

for (const [name, rows] of Object.entries(transcripts)) {
  test(`real recogniser output (${name}) stays on the right ayah`, () => {
    const run = tracker();
    let checked = 0;
    let right = 0;
    let unknown = 0;
    const wrong = [];
    rows.forEach((row, index) => {
      const update = run.feed(row.words);
      const previous = rows[index - 1];
      // Only a continuous recitation can be checked: the fixture jumps between
      // surahs, and a jump is supposed to lose the position for a phrase.
      if (!previous || previous.s !== row.s || previous.a !== row.a - 1) return;
      const expected = ayahAfter(row.s, row.a);
      if (!expected) return;
      checked += 1;
      const at = update.position;
      if (!at) {
        // One phrase of two words is not enough to place him after a jump; the
        // position is honestly unknown rather than guessed.
        unknown += 1;
        return;
      }
      if (at.surahNumber === expected[0] && at.ayahNumber === expected[1]) right += 1;
      else wrong.push({ ayah: `${row.s}:${row.a}`, status: update.status, at: `${at.surahNumber}:${at.ayahNumber}` });
    });
    console.log(`${name}: ${right}/${checked} right, ${unknown} unknown, ${wrong.length} wrong`);
    if (wrong.length) console.log('   wrong:', JSON.stringify(wrong.slice(0, 4)));
    assert.ok(checked >= 5, `${checked} checked`);
    // A wrong page is the one thing that must never happen.
    assert.equal(wrong.length, 0, JSON.stringify(wrong.slice(0, 3)));
    assert.ok(right >= Math.ceil(checked * 0.85), `${right}/${checked}`);
  });
}

test('skipping a word advances past it and marks it missing', () => {
  const start = ayahStart(2, 1);
  const run = tracker();
  run.feed(corpus.words.slice(start, start + 4));
  const phrase = corpus.words.slice(start + 4, start + 9).filter((_, i) => i !== 2);
  const update = run.feed(phrase);
  assert.equal(update.status, 'following');
  assert.equal(update.marks.filter((mark) => mark.status === 'missing').length, 1);
  assert.equal(update.position.cursor, start + 9);
});

test('reciting the same words again moves the position forward by what is new', () => {
  const start = ayahStart(2, 1);
  const run = tracker();
  run.feed(corpus.words.slice(start, start + 4));
  const update = run.feed(corpus.words.slice(start, start + 5));
  assert.equal(update.status, 'following');
  assert.equal(update.position.cursor, start + 5);
});

test('going back a few words to correct a slip keeps the page where it is', () => {
  const start = ayahStart(2, 1);
  const run = tracker();
  run.feed(corpus.words.slice(start, start + 5));
  const before = run.position.cursor;
  const update = run.feed(corpus.words.slice(start + 2, start + 5));
  assert.ok(['following', 'uncertain'].includes(update.status));
  assert.ok(update.position.cursor >= before, 'never backwards');
});

test('starting again from an earlier ayah is picked up as a re-lock', () => {
  const run = tracker();
  run.feed(corpus.words.slice(ayahStart(2, 1), ayahStart(2, 1) + 6));
  run.feed(corpus.words.slice(ayahStart(2, 2), ayahStart(2, 2) + 6));
  const back = ayahStart(2, 2);
  const first = run.feed(corpus.words.slice(back, back + 6));
  const second = run.feed(corpus.words.slice(back + 6, back + 12));
  assert.ok(first.status === 'following' || first.status === 'uncertain');
  assert.equal(second.status, 'following');
  assert.equal(second.position.surahNumber, 2);
});

test('moving to another surah is picked up within two phrases', () => {
  const run = tracker();
  run.feed(corpus.words.slice(ayahStart(2, 1), ayahStart(2, 1) + 4));
  run.feed(corpus.words.slice(ayahStart(2, 2), ayahStart(2, 2) + 5));
  const moved = ayahStart(18, 1);
  const first = run.feed(corpus.words.slice(moved, moved + 5));
  const second = run.feed(corpus.words.slice(moved + 5, moved + 10));
  // A real move may be placed at once or need one more phrase, but it is never
  // reported at the old place: either it is already right, or it is honestly
  // unknown for a phrase.
  if (first.position) assert.equal(first.position.surahNumber, 18);
  assert.equal(second.status, 'following');
  assert.equal(second.position.surahNumber, 18);
});

test('one phrase is judged in a few milliseconds', () => {
  const run = tracker();
  const phrase = corpus.words.slice(ayahStart(3, 1), ayahStart(3, 1) + 8);
  const runs = 60;
  const began = performance.now();
  for (let i = 0; i < runs; i += 1) run.feed(phrase);
  const each = (performance.now() - began) / runs;
  console.log(`tracking one phrase: ${each.toFixed(2)} ms`);
  assert.ok(each < 25, `${each} ms`);
});
