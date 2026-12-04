import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '../src/features/offline-data');
globalThis.require = (file) => JSON.parse(readFileSync(path.join(dataDir, file), 'utf8'));

const { skeletonWord } = await import('../src/features/recitation/align.ts');
const { gateVerdicts } = await import('../src/features/recitation/session.ts');

const wrong = { status: 'wrong' };
const ok = { status: 'ok' };
const base = { position: null, confidence: 0, marks: [] };

test('nothing is called a difference while the position is still unknown', () => {
  // The exact case measured on his phone: a correct "الحمد لله رب العالمين"
  // came back as 0 matched and 4 differences while the place was being found.
  const gated = gateVerdicts({ ...base, status: 'searching', matched: 0, heard: 4, marks: [wrong] });
  assert.equal(gated.matched, 0);
  assert.equal(gated.heard, 0);
  assert.deepEqual(gated.marks, []);
});

test('a doubtful position paints only the words that did match', () => {
  const gated = gateVerdicts({
    ...base,
    status: 'uncertain',
    matched: 2,
    heard: 4,
    marks: [ok, wrong, ok],
  });
  assert.equal(gated.matched, 0);
  assert.equal(gated.heard, 0);
  assert.deepEqual(gated.marks.map((word) => word.status), ['ok', 'ok']);
});

test('a known position keeps every verdict', () => {
  const update = { ...base, status: 'following', matched: 3, heard: 4, marks: [ok, wrong] };
  assert.deepEqual(gateVerdicts(update), update);
});

test('a word written with a small high alef is the same word to the index', () => {
  // The Uthmani text writes العالمين with a small high alef, which
  // normalization drops; the recogniser writes a full alef. Before this, a
  // phrase containing such a word could not be found in the index at all.
  assert.equal(skeletonWord('الْعَٰلَمِينَ'), skeletonWord('العالمين'));
  assert.equal(skeletonWord('ٱلرَّحْمَٰنِ'), skeletonWord('الرحمن'));
  assert.notEqual(skeletonWord('العالمين'), skeletonWord('العلمين').replace('ل', ''));
});
