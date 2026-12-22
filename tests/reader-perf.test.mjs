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

test('a painted page can never be blanked or re-fitted', () => {
  const source = readFileSync(
    new URL('../src/features/reader/components/MushafPageViewer.tsx', import.meta.url),
    'utf8',
  );
  // The flash on every turn was the fluid document re-fitting (and hiding)
  // when the pager resized it on settle. Gating the hide was not enough —
  // the re-fit itself repainted the text. The page is now a fixed sheet:
  // there is no refit path and no hide path left to gate.
  assert.equal(source.includes('classList.remove("is-ready")'), false);
  assert.equal(source.includes('ResizeObserver'), false);
  assert.equal(source.includes('scheduleRefit'), false);
});

test('the fitted page cannot be dragged vertically; sideways still scrolls', () => {
  const source = readFileSync(
    new URL('../src/features/reader/components/MushafPageViewer.tsx', import.meta.url),
    'utf8',
  );
  // scrollEnabled is iOS-only, so Android dragged the fitted page up and
  // hid the header. The lock is compositor-level only (overflow hidden,
  // overscroll off, touch-action pan-x): position:fixed on html/body and
  // a non-passive touchmove preventDefault guard were tried and made
  // turning paint half-empty pages, so they must not come back.
  assert.match(source, /html:not\(\.scroll-mode\), html:not\(\.scroll-mode\) body \{\s*overflow: hidden;\s*overscroll-behavior: none;/);
  assert.match(source, /html:not\(\.scroll-mode\) body, html:not\(\.scroll-mode\) \.page \{\s*touch-action: pan-x;/);
  assert.match(source, /html:not\(\.scroll-mode\) \.page \{ overflow: hidden; \}/);
  assert.equal(/html:not\(\.scroll-mode\)[^}]*position: fixed/.test(source), false);
  assert.equal(source.includes('dy > 4 && dy > dx'), false);
  assert.match(source, /overScrollMode=\{scrollPage \? 'always' : 'never'\}/);
  // The sideways scroller itself is still there.
  assert.match(source, /html\.scroll-mode, html\.scroll-mode body \{ height: auto; overflow-x: hidden; overflow-y: auto;/);
});

test('page document is slimmed and idle pages run no infinite animation', () => {
  const source = readFileSync(
    new URL('../src/features/reader/components/MushafPageViewer.tsx', import.meta.url),
    'utf8',
  );
  // ~13 KB of template comments are stripped before the WebView parses
  // the document, and the waiting ring only animates while the page is
  // actually not ready — an infinite animation in every live WebView
  // kept the compositor busy on pages nobody was looking at.
  assert.match(source, /return stripMushafHtmlComments\(`<!doctype html>/);
  assert.match(source, /html:not\(\.page-ready\) body::after \{\s*animation: mushaf-wait/);
  assert.equal((source.match(/animation: mushaf-wait/g) ?? []).length, 1);
});
