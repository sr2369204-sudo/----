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
