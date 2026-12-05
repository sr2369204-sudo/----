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

const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
const corpus = buildCorpus(getBundledAyahText, counts);

test('the ayah he can see settles a phrase that fits several places', () => {
  // "الحمد لله رب العالمين" occurs in five places; on its own it is never
  // certain, which is what left his page on «أبحث عن الموضع» while he recited
  // the ayah in front of him.
  const alone = createPositionTracker(corpus);
  assert.equal(alone.feed(['الحمد', 'لله', 'رب', 'العالمين']).status, 'searching');

  const anchored = createPositionTracker(corpus);
  anchored.setAnchor({ surahNumber: 1, fromAyah: 1, toAyah: 7 });
  const update = anchored.feed(['الحمد', 'لله', 'رب', 'العالمين']);
  assert.equal(update.status, 'following');
  assert.equal(update.position?.surahNumber, 1);
});

test('the anchor never moves a phrase that only fits somewhere else', () => {
  const tracker = createPositionTracker(corpus);
  tracker.setAnchor({ surahNumber: 1, fromAyah: 1, toAyah: 7 });
  // A phrase from another surah entirely: the page must not drag it onto itself.
  const update = tracker.feed(['قل', 'أعوذ', 'برب', 'الناس']);
  if (update.status === 'following') {
    assert.notEqual(update.position?.surahNumber, 1);
  } else {
    assert.equal(update.status, 'searching');
  }
});

test('a page with no anchor behaves exactly as before', () => {
  const tracker = createPositionTracker(corpus);
  tracker.setAnchor(null);
  assert.equal(tracker.feed(['بسم', 'الله', 'الرحمن', 'الرحيم']).status, 'searching');
});
