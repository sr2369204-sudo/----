import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewer = readFileSync(
  new URL('../src/features/reader/components/MushafPageViewer.tsx', import.meta.url),
  'utf8',
);
const pager = readFileSync(
  new URL('../src/features/reader/components/SwipePageViewer.tsx', import.meta.url),
  'utf8',
);
const snapshot = readFileSync(
  new URL('../src/features/reader/services/page-snapshot.ts', import.meta.url),
  'utf8',
);

test('no loading spinner anywhere in the reader page path', () => {
  // The reader must never look like a feed loading: no spinner in the
  // page document, none overlaid by the pager.
  assert.equal(viewer.includes('mushaf-wait'), false);
  assert.equal(pager.includes('ActivityIndicator'), false);
});

test('unpainted documents are hidden over the stored page picture', () => {
  assert.match(pager, /opacity: painted \? 1 : 0/);
  assert.match(pager, /SnapshotImage/);
  assert.match(pager, /PlaceholderSlot/);
});

test('snapshot key covers everything that changes how the page looks', () => {
  for (const part of ['pageNumber', 'isDark', 'showTajweed', 'canvasWidth', 'canvasHeight']) {
    assert.match(snapshot, new RegExp(part));
  }
  // Capture draws the plain printed page only: words, markers, header,
  // footer, surah art — never selection/highlight/recitation overlays.
  assert.match(snapshot, /\.word, \.ayah-marker, \.basmala-word/);
  assert.equal(snapshot.includes('highlight-layer'), false);
  assert.equal(snapshot.includes('selection-layer'), false);
});
