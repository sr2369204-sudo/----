/**
 * A mistake must not lose his place. He is reciting a page he can see, so the
 * tracker keeps the position, marks the word that was different, and stays with
 * him. The search state belongs to the start of a session, not to a slip.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '../src/features/offline-data');
globalThis.require = (file) => JSON.parse(readFileSync(path.join(dataDir, file), 'utf8'));

const { buildCorpus } = await import('../src/features/recitation/corpus.ts');
const { createPositionTracker } = await import('../src/features/recitation/position.ts');
const { gateVerdicts } = await import('../src/features/recitation/session.ts');
const { getBundledAyahText, getSurahAyahCount } = await import('../src/features/offline-data/index.ts');

function corpus() {
  const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
  return buildCorpus(getBundledAyahText, counts);
}

/** A run of consecutive words from one place in the mushaf, as he would say them. */
function run(all, surahNumber, ayahNumber, count) {
  const start = all.refs.findIndex(
    (ref) => ref.surahNumber === surahNumber && ref.ayahNumber === ayahNumber,
  );
  assert.ok(start >= 0, 'the place exists in the corpus');
  return all.words.slice(start, start + count);
}

/** Every word of one ayah, in order. */
function ayahWords(all, surahNumber, ayahNumber) {
  const out = [];
  for (let index = 0; index < all.refs.length; index += 1) {
    const ref = all.refs[index];
    if (ref.surahNumber === surahNumber && ref.ayahNumber === ayahNumber) {
      out.push(all.words[index]);
    }
  }
  return out;
}

test('a wrong word marks the difference and keeps the position', () => {
  const all = corpus();
  const tracker = createPositionTracker(all);

  const placed = tracker.feed(run(all, 2, 2, 8));
  assert.equal(placed.status, 'following');
  assert.ok(placed.position, 'he is placed');

  const wrong = run(all, 2, 2, 8);
  wrong[3] = 'كلمةغلط';
  const afterMistake = gateVerdicts(tracker.feed(wrong));

  assert.notEqual(afterMistake.status, 'searching', 'a mistake must not send him back to searching');
  assert.ok(afterMistake.position, 'the position survives the mistake');
  assert.ok(
    afterMistake.marks.some((mark) => mark.status === 'wrong'),
    'the word he got wrong is marked as a difference',
  );

  // Two bad phrases in a row still do not lose him.
  const wrongAgain = run(all, 2, 2, 8);
  wrongAgain[0] = 'كلمةغلط';
  wrongAgain[1] = 'كلمةغلط';
  const afterTwo = gateVerdicts(tracker.feed(wrongAgain));
  assert.notEqual(afterTwo.status, 'searching');
  assert.ok(afterTwo.position, 'the position survives repeated mistakes');
});

test('the verdicts are shown while the position is known, even when unsure', () => {
  const shown = gateVerdicts({
    status: 'uncertain',
    position: { surahNumber: 2, ayahNumber: 2, position: 3 },
    matched: 2,
    heard: 4,
    confidence: 0.4,
    marks: [
      { surahNumber: 2, ayahNumber: 2, position: 1, status: 'ok' },
      { surahNumber: 2, ayahNumber: 2, position: 2, status: 'wrong' },
    ],
  });
  assert.equal(shown.marks.length, 2, 'the difference is still shown');
  assert.equal(shown.matched, 2, 'the counts are still shown');
  assert.equal(shown.heard, 4);
});

test('with no position at all there is still nothing to accuse him of', () => {
  const shown = gateVerdicts({
    status: 'searching',
    position: null,
    matched: 0,
    heard: 4,
    confidence: 0,
    marks: [{ surahNumber: 2, ayahNumber: 2, position: 2, status: 'wrong' }],
  });
  assert.equal(shown.marks.length, 0, 'no position means no verdicts');
});

test('finishing the last word of a page never leaves the position searching', () => {
  const all = corpus();
  const tracker = createPositionTracker(all);
  // The page on screen is Al-Fatiha, first to last ayah.
  tracker.setAnchor({ surahNumber: 1, fromAyah: 1, toAyah: 7 });

  assert.equal(tracker.feed(ayahWords(all, 1, 1)).status, 'following');
  const placed = tracker.feed(ayahWords(all, 1, 7));
  assert.equal(placed.status, 'following');

  // What arrives after the last word: not the page, and nothing ahead of it.
  const elsewhere = ayahWords(all, 112, 1);
  const afterEnd = gateVerdicts(tracker.feed(elsewhere));
  assert.notEqual(afterEnd.status, 'searching', 'the end of the page is not a lost place');
  assert.ok(afterEnd.position, 'the place he finished stays known');
  // The cursor sits on the next word after the page, which is where he stopped.
  assert.equal(afterEnd.position.surahNumber, 2);
  assert.equal(afterEnd.position.ayahNumber, 1);
});

test('the end of the whole mushaf is not a lost place either', () => {
  const all = corpus();
  const tracker = createPositionTracker(all);
  const lastRef = all.refs[all.refs.length - 1];
  tracker.setAnchor({ surahNumber: lastRef.surahNumber, fromAyah: 1, toAyah: lastRef.ayahNumber });
  // The last words of the mushaf, then something that is not there at all.
  const placed = tracker.feed(all.words.slice(all.words.length - 8));
  assert.equal(placed.status, 'following');
  const after = tracker.feed(ayahWords(all, 1, 1));
  assert.notEqual(after.status, 'searching', 'the last word of the mushaf is an end, not a loss');
  assert.ok(after.position);
});

test('the line says he finished, in plain words', async () => {
  const { recitationStatusLine } = await import('../src/features/recitation/status-line.ts');
  const line = recitationStatusLine(
    {
      listening: true,
      working: false,
      phrases: 3,
      transcriptions: 3,
      secondsHeard: 40,
      lastPhraseSeconds: 3,
      lastText: '',
      lastRoundTripMs: 1000,
      position: { surahNumber: 1, ayahNumber: 7, position: 9, cursor: 29 },
      status: 'finished',
      matched: 0,
      heard: 3,
      differences: 3,
      error: null,
    },
    false,
  );
  assert.match(line, /^خلصت الصفحة/);
});
