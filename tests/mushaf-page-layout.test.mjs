import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  computeMushafPageLayout,
  MUSHAF_FALLBACK_INK_RATIO,
  MUSHAF_LINE_AIR_RATIO,
  MUSHAF_LINE_HEIGHT_RATIO,
  MUSHAF_PAGE_CHROME_HEIGHT,
  MUSHAF_SAFE_ROW_FONT_RATIO,
  MUSHAF_SCROLL_PAGE_CHROME_HEIGHT,
} from '../src/features/reader/services/mushaf-page-markup.ts';

/**
 * Synthetic line geometry: the widest printed line fills the column at a font
 * size of roughly a ninth of the column width, and the tallest line's ink is
 * a little shorter than the font size on an ordinary page but taller on a
 * page dense with vowels. Both are stand-ins for what the page measures from
 * the loaded font at runtime; the invariants below must hold for either.
 */
const LINE_WIDTH_PER_FONT = 8.7;
const ORDINARY_INK_RATIO = 0.95;
const DENSE_INK_RATIO = 1.15;
const LINE_COUNT = 15;

function layoutFor({ width, height, scrollMode, inkRatio = ORDINARY_INK_RATIO }) {
  return computeMushafPageLayout({
    pageWidth: width,
    pageHeight: height,
    lineCount: LINE_COUNT,
    widthFitFontSize: width / LINE_WIDTH_PER_FONT,
    scrollMode,
    inkRatio,
  });
}

function assertFittedPageFits(layout, height, inkRatio) {
  // The whole page, chrome included, is the box it was fitted to: no row is
  // pushed past the bottom of a short screen.
  assert.ok(layout.totalHeight <= height + 1e-9, `total ${layout.totalHeight} > ${height}`);
  assert.equal(layout.contentHeight, layout.rowHeight * LINE_COUNT);
  assert.equal(layout.totalHeight, layout.contentHeight + MUSHAF_PAGE_CHROME_HEIGHT);
  // The tallest line's ink, plus its air, fits inside its own row, so no
  // line's vowels paint over the line above or below it.
  assert.ok(
    layout.fontSize * inkRatio * MUSHAF_LINE_AIR_RATIO <= layout.rowHeight + 1e-9,
    `ink ${layout.fontSize * inkRatio} does not fit row ${layout.rowHeight}`,
  );
  assert.ok(layout.lineHeight >= layout.fontSize * MUSHAF_LINE_HEIGHT_RATIO - 1e-9);
  assert.ok(layout.fontSize > 0);
}

function assertScrolledPageDoesNotOverlap(layout, inkRatio) {
  // Sideways the row is derived from the font and never drops below the safe
  // multiple of it, however short the screen is: the page grows and scrolls
  // instead of squeezing its lines together.
  assert.ok(
    layout.rowHeight >= layout.fontSize * MUSHAF_SAFE_ROW_FONT_RATIO - 1e-9,
    `row ${layout.rowHeight} < safe ${layout.fontSize * MUSHAF_SAFE_ROW_FONT_RATIO}`,
  );
  assert.ok(
    layout.rowHeight >= layout.fontSize * inkRatio * MUSHAF_LINE_AIR_RATIO - 1e-9,
    `ink ${layout.fontSize * inkRatio} does not fit row ${layout.rowHeight}`,
  );
  assert.ok(layout.lineHeight >= layout.fontSize * MUSHAF_LINE_HEIGHT_RATIO - 1e-9);
  assert.equal(layout.contentHeight, layout.rowHeight * LINE_COUNT);
  assert.equal(
    layout.totalHeight,
    layout.contentHeight + MUSHAF_SCROLL_PAGE_CHROME_HEIGHT,
  );
  assert.ok(layout.fontSize > 0);
}

test('a small phone in portrait fits the whole page without lines touching', () => {
  const layout = layoutFor({ width: 320, height: 568, scrollMode: false });
  assertFittedPageFits(layout, 568, ORDINARY_INK_RATIO);
});

test('a normal phone in portrait keeps the width-fitted font size', () => {
  const layout = layoutFor({ width: 393, height: 750, scrollMode: false });
  assertFittedPageFits(layout, 750, ORDINARY_INK_RATIO);
  // Nothing about the fix shrinks an ordinary upright page: the font is the
  // size the column asks for, capped only by the width share.
  assert.ok(Math.abs(layout.fontSize - 393 / LINE_WIDTH_PER_FONT) < 1e-9);
});

test('a short portrait screen shrinks the font instead of overlapping lines', () => {
  // Split screen / a short phone: the column still asks for a large font,
  // but fifteen rows in 420px cannot hold its ink.
  const layout = layoutFor({
    width: 360,
    height: 420,
    scrollMode: false,
    inkRatio: DENSE_INK_RATIO,
  });
  assertFittedPageFits(layout, 420, DENSE_INK_RATIO);
  assert.ok(layout.fontSize < 360 / LINE_WIDTH_PER_FONT);
});

test('an unmeasured font still cannot overlap a short screen', () => {
  const layout = layoutFor({ width: 360, height: 420, scrollMode: false, inkRatio: null });
  assertFittedPageFits(layout, 420, MUSHAF_FALLBACK_INK_RATIO);
});

test('a short landscape screen scrolls with safe rows instead of squeezing', () => {
  const layout = layoutFor({ width: 740, height: 360, scrollMode: true });
  assertScrolledPageDoesNotOverlap(layout, ORDINARY_INK_RATIO);
  // Taller than the screen is the point: it scrolls, it does not compress.
  assert.ok(layout.totalHeight > 360);
});

test('landscape with dense vowels gives every line room for its ink', () => {
  const layout = layoutFor({
    width: 800,
    height: 360,
    scrollMode: true,
    inkRatio: DENSE_INK_RATIO,
  });
  assertScrolledPageDoesNotOverlap(layout, DENSE_INK_RATIO);
});

test('landscape with an unmeasured font falls back to a generous row', () => {
  const layout = layoutFor({ width: 800, height: 360, scrollMode: true, inkRatio: null });
  assert.ok(layout.rowHeight >= layout.fontSize * MUSHAF_SAFE_ROW_FONT_RATIO);
  assert.ok(layout.rowHeight >= layout.fontSize * 1.6 - 1e-9);
});

test('a tablet fits upright and scrolls sideways without overlap', () => {
  // Upright the page column stops at its 640px measure however wide the
  // tablet is; sideways it takes the full width.
  const upright = layoutFor({ width: 640, height: 1180, scrollMode: false });
  assertFittedPageFits(upright, 1180, ORDINARY_INK_RATIO);

  const sideways = layoutFor({ width: 1180, height: 820, scrollMode: true });
  assertScrolledPageDoesNotOverlap(sideways, ORDINARY_INK_RATIO);
});

test('rotating recomputes from the new box, carrying no stale row height', () => {
  const upright = layoutFor({ width: 393, height: 750, scrollMode: false });
  const sideways = layoutFor({ width: 750, height: 393, scrollMode: true });
  const backAgain = layoutFor({ width: 393, height: 750, scrollMode: false });

  assertFittedPageFits(upright, 750, ORDINARY_INK_RATIO);
  assertScrolledPageDoesNotOverlap(sideways, ORDINARY_INK_RATIO);
  // The sideways row comes from the sideways font, not from the upright row,
  // and turning back lands exactly where the page started.
  assert.notEqual(sideways.rowHeight, upright.rowHeight);
  assert.deepEqual(backAgain, upright);
});

test('the WebView fit script measures ink in the page font and drops stale rows', () => {
  const source = readFileSync(
    new URL('../src/features/reader/components/MushafPageViewer.tsx', import.meta.url),
    'utf8',
  );
  // Measuring through the line's inherited family weighed the glyphs in a
  // font that never draws them and sized landscape rows far too short.
  assert.match(source, /context\.font = size \+ 'px "QcfTajweedPage"'/);
  assert.equal(source.includes('getComputedStyle(firstInner).fontFamily'), false);
  // A previous shape's row height is cleared before every fit, and the
  // sideways font is never capped by the row it is about to derive.
  assert.match(source, /removeProperty\("--mushaf-row-height"\)/);
  assert.match(source, /if \(!SCROLL_MODE\) \{/);
  // No font floor may push the text back over its row on a short screen.
  assert.equal(source.includes('Math.max(12,'), false);
  // The fitted size is recorded after the fit, so the resize observer does
  // not re-fit the page for the height its own rows just gave it.
  const layOut = source.slice(source.indexOf('function layOutPage()'));
  assert.ok(layOut.indexOf('fitRowHeight();') < layOut.indexOf('fittedWidth ='));
  // The stylesheet subtracts the real chrome, not part of it.
  assert.match(source, /100cqb - \$\{MUSHAF_PAGE_CHROME_HEIGHT\}px/);
});
