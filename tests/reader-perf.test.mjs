import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  getReaderPerfLog,
  perfEnd,
  perfRecord,
  perfStart,
} from '../src/features/reader/services/reader-perf.ts';

test('perf marks queue per key instead of overwriting each other', () => {
  const before = getReaderPerfLog().length;
  perfStart('page-turn');
  perfStart('page-turn');
  assert.notEqual(perfEnd('page-turn', 'first'), null);
  assert.notEqual(perfEnd('page-turn', 'second'), null);
  // No unmatched start remains, so a third end records nothing.
  assert.equal(perfEnd('page-turn', 'third'), null);
  assert.equal(getReaderPerfLog().length, before + 2);
});

test('perfRecord rejects nonsense durations', () => {
  assert.equal(perfRecord('bad', Number.NaN), null);
  assert.equal(perfRecord('bad', -5), null);
  assert.equal(perfRecord('ok', 12.4), 12);
});

test('production builds stay silent: nothing timed, logged, or retained', () => {
  const previous = process.env.NODE_ENV;
  const before = getReaderPerfLog().length;
  process.env.NODE_ENV = 'production';
  try {
    perfStart('page-turn');
    assert.equal(perfEnd('page-turn', 'page-turn animation'), null);
    assert.equal(perfRecord('page scroll (start to settle)', 100), null);
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
  assert.equal(getReaderPerfLog().length, before);
});

test('recitation auto-scroll reads rect.top, the field unionRect returns', () => {
  const source = readFileSync(
    new URL('../src/features/reader/components/MushafPageViewer.tsx', import.meta.url),
    'utf8',
  );
  // READER-16: rect.y does not exist on unionRect's result, so every
  // comparison was NaN and the scrolled page never followed the recitation.
  assert.equal(source.includes('rect.y'), false);
  assert.match(source, /rects\.map\(\(rect\) => rect\.top\)/);
});

test('a same-mode refit never blanks an already-painted page', () => {
  const source = readFileSync(
    new URL('../src/features/reader/components/MushafPageViewer.tsx', import.meta.url),
    'utf8',
  );
  // The flash on every turn was the refit hiding the page (opacity 0) for a
  // few frames when the pager resized it on settle. Hiding is now gated on
  // an actual mode change (rotation) in both refit paths.
  const hides = source.match(/classList\.remove\("is-ready"\)/g) ?? [];
  const gated = source.match(/if \(modeChanged\) \{\s*\n\s*document\.documentElement\.classList\.remove\("page-ready"\);/g) ?? [];
  assert.equal(hides.length, 2);
  assert.equal(gated.length, 2);
});
