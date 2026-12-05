/**
 * A window paints only what he has said.
 *
 * The first window places him, and the place it leaves him at is the last word
 * it matched - not the end of the written window. Otherwise the words after his
 * voice turn green before he says them, which is the page lying about him.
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
const { getBundledAyahText, getSurahAyahCount } = await import('../src/features/offline-data/index.ts');

function corpus() {
  const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
  return buildCorpus(getBundledAyahText, counts);
}

test('a window leaves him on its last matched word, not on the words ahead', () => {
  const all = corpus();
  const tracker = createPositionTracker(all);
  tracker.setAnchor({ surahNumber: 1, fromAyah: 1, toAyah: 7 });
  const update = tracker.feed(['بسم', 'الله', 'الرحمن', 'الرحيم'], { partial: true });
  assert.equal(update.status, 'following');
  // The cursor is where the next word is, so four words said at the start of the
  // page leave him on the first word of the second ayah - never further ahead.
  assert.equal(update.position.surahNumber, 1);
  assert.equal(update.position.ayahNumber, 2);
  assert.equal(update.position.position, 1);
  assert.equal(update.position.cursor, 4);
});

test('the second «الرحمن الرحيم» is not painted before he reaches it', () => {
  const all = corpus();
  const tracker = createPositionTracker(all);
  tracker.setAnchor({ surahNumber: 1, fromAyah: 1, toAyah: 7 });
  const first = tracker.feed(['بسم', 'الله', 'الرحمن', 'الرحيم'], { partial: true });
  const painted = (first.marks || [])
    .filter((mark) => mark.status === 'ok' || mark.status === 'close')
    .map((mark) => `${mark.surahNumber}:${mark.ayahNumber}:${mark.position}`);
  assert.deepEqual(painted, ['1:1:1', '1:1:2', '1:1:3', '1:1:4']);
  assert.ok(!painted.includes('1:3:1'), 'the repeated phrase later in the page is untouched');
});
