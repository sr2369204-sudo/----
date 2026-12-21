import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  PORTRAIT_PAGE_CANVAS,
  SCROLL_PAGE_CANVAS,
  canvasRectToSlot,
  fitPageCanvas,
  pageCanvasForMode,
  resolveStableSlotSize,
  pageCanvasForSlot,
  shouldRepickCanvas,
} from '../src/features/reader/components/page-canvas.ts';

const INSET_X = 11;
const INSET_Y = 9;

test('the sheet is one fixed size per mode, swapped only by turning', () => {
  assert.equal(pageCanvasForMode(false), PORTRAIT_PAGE_CANVAS);
  assert.equal(pageCanvasForMode(true), SCROLL_PAGE_CANVAS);
  // Same object every call: a page built on it can never be handed a new size.
  assert.equal(pageCanvasForMode(false), pageCanvasForMode(false));
});

test('fitting a sheet to a slot is only a scale and a centred offset', () => {
  // A tall phone slot: the sheet fits by width and centres vertically.
  const fit = fitPageCanvas(PORTRAIT_PAGE_CANVAS, 393, 840, INSET_X, INSET_Y);
  assert.equal(fit.frameWidth, 402);
  assert.equal(fit.frameHeight, 848);
  assert.ok(Math.abs(fit.scale - 393 / 402) < 1e-9);
  assert.ok(Math.abs(fit.offsetX) < 1e-9);
  assert.ok(fit.offsetY > 0);
  // The scaled frame never exceeds the slot in either dimension.
  assert.ok(fit.frameWidth * fit.scale <= 393 + 1e-9);
  assert.ok(fit.frameHeight * fit.scale <= 840 + 1e-9);
});

test('a short or wide slot fits by height instead, never cropping', () => {
  const fit = fitPageCanvas(PORTRAIT_PAGE_CANVAS, 800, 600, INSET_X, INSET_Y);
  assert.ok(Math.abs(fit.scale - 600 / 848) < 1e-9);
  assert.ok(fit.offsetX > 0);
  assert.ok(Math.abs(fit.offsetY) < 1e-9);
});

test('the sideways sheet fits a landscape slot by width', () => {
  const fit = fitPageCanvas(SCROLL_PAGE_CANVAS, 840, 393, INSET_X, INSET_Y);
  assert.ok(fit.frameWidth * fit.scale <= 840 + 1e-9);
  assert.ok(fit.frameHeight * fit.scale <= 393 + 1e-9);
  assert.ok(fit.scale > 0.9);
});

test('tap rects convert from sheet pixels to slot pixels', () => {
  const fit = fitPageCanvas(PORTRAIT_PAGE_CANVAS, 402, 848, INSET_X, INSET_Y);
  assert.equal(fit.scale, 1);
  assert.deepEqual(canvasRectToSlot({ x: 10, y: 20, width: 30, height: 40 }, fit, INSET_X, INSET_Y), {
    x: 21,
    y: 29,
    width: 30,
    height: 40,
  });
  const half = { ...fit, scale: 0.5, offsetX: 100, offsetY: 50 };
  assert.deepEqual(canvasRectToSlot({ x: 10, y: 20, width: 30, height: 40 }, half, INSET_X, INSET_Y), {
    x: 100 + 21 * 0.5,
    y: 50 + 29 * 0.5,
    width: 15,
    height: 20,
  });
});

test('the slot locks at first measurement; bar wobbles cannot rescale the page', () => {
  const locked = { width: 360, height: 800 };
  // First real measurement locks.
  assert.deepEqual(resolveStableSlotSize({ width: 0, height: 0 }, locked), locked);
  // System bars coming and going while swiping re-measure the container a
  // few dozen pixels shorter and taller, over and over. Every one of those
  // returns the locked object itself: no state change, no re-render, no
  // new scale — the page cannot grow, shrink, or shift while reading.
  for (const next of [
    { width: 360, height: 756 },
    { width: 360, height: 800 },
    { width: 359, height: 752 },
    { width: 360, height: 776 },
    { width: 360, height: 800 },
  ]) {
    assert.equal(resolveStableSlotSize(locked, next), locked);
  }
  // A panel breathing or a pager settle is likewise ignored.
  assert.equal(resolveStableSlotSize(locked, { width: 360, height: 720 }), locked);
  // Turning the phone adopts the new size…
  const turned = { width: 800, height: 360 };
  assert.equal(resolveStableSlotSize(locked, turned), turned);
  // …and during the settle that follows, measurements may refine it…
  const settled = { width: 800, height: 344 };
  assert.equal(resolveStableSlotSize(turned, settled, true), settled);
  // …but once locked again, bar wobbles in the new orientation are ignored.
  assert.equal(resolveStableSlotSize(settled, { width: 800, height: 360 }), settled);
  // Split screen to a tablet-like shape adopts; unfolding adopts.
  const split = { width: 800, height: 1100 };
  assert.equal(resolveStableSlotSize(locked, split), split);
  const unfolded = { width: 720, height: 1600 };
  assert.equal(resolveStableSlotSize(locked, unfolded), unfolded);
  // A degenerate measurement never unlocks or replaces the lock.
  assert.equal(resolveStableSlotSize(locked, { width: 0, height: 0 }), locked);
});

test('no path hides or re-lays-out a painted page', () => {
  const viewer = readFileSync(
    new URL('../src/features/reader/components/MushafPageViewer.tsx', import.meta.url),
    'utf8',
  );
  // The flash lived in these mechanisms. They are gone, not gated: a painted
  // page cannot be blanked, re-fitted, or resized by anything.
  for (const banned of [
    'ResizeObserver',
    'scheduleRefit',
    'relayoutMushafPage',
    'classList.remove("is-ready")',
    'classList.remove("page-ready")',
    'addEventListener("resize"',
    'container-type: size',
    'width: 100%;\n  height: 100%;',
  ]) {
    assert.equal(viewer.includes(banned), false, `viewer must not contain ${banned}`);
  }
  // The document is built at the fixed canvas size.
  assert.match(viewer, /width: \$\{canvas\.width\}px;\n  height: \$\{canvas\.height\}px;/);
});

test('the pager scales sheets visually and never measures a page', () => {
  const swipe = readFileSync(
    new URL('../src/features/reader/components/SwipePageViewer.tsx', import.meta.url),
    'utf8',
  );
  assert.match(swipe, /transform: \[\{ scale: fit\.scale \}\]/);
  assert.match(swipe, /resolveStableSlotSize\(previous, next, refining\)/);
  // No per-page layout measurement: pages cannot re-render from a size change.
  assert.equal(swipe.includes('onSlotLayout'), false);
  assert.equal(swipe.includes('setSlotSize'), false);
  // Highlights are painted on neighbours before they are reached.
  assert.match(swipe, /highlights=\{highlights\}/);
});

test('the sheet is shaped like the device, so it fills phone and tablet', () => {
  const slots = [
    ['tall phone', 360, 800],
    ['short phone', 360, 640],
    ['tablet portrait', 800, 1100],
    ['tablet landscape-ish portrait', 768, 1024],
  ];
  for (const [name, w, h] of slots) {
    const canvas = pageCanvasForSlot(false, w, h, INSET_X, INSET_Y);
    const fit = fitPageCanvas(canvas, w, h, INSET_X, INSET_Y);
    const emptyX = w - fit.frameWidth * fit.scale;
    const emptyY = h - fit.frameHeight * fit.scale;
    assert.ok(emptyX < w * 0.03, `${name}: side margins ${emptyX}`);
    assert.ok(emptyY < h * 0.03, `${name}: top/bottom bands ${emptyY}`);
    assert.equal(canvas.width, 380, `${name}: portrait width stays the tuned 380`);
  }
  // Sideways: height stays tuned, width follows the slot shape.
  const land = pageCanvasForSlot(true, 1100, 800, INSET_X, INSET_Y);
  const landFit = fitPageCanvas(land, 1100, 800, INSET_X, INSET_Y);
  assert.equal(land.height, 380);
  assert.ok(1100 - landFit.frameWidth * landFit.scale < 33);
  assert.ok(800 - landFit.frameHeight * landFit.scale < 24);
});

test('the sheet is re-picked only on a turn or shape-class change', () => {
  const phone = pageCanvasForSlot(false, 360, 800, INSET_X, INSET_Y);
  // Panel opening / wobble: same class, keep the built sheet.
  assert.equal(shouldRepickCanvas(phone, pageCanvasForSlot(false, 360, 760, INSET_X, INSET_Y)), false);
  // Turning the phone swaps mode.
  assert.equal(shouldRepickCanvas(phone, pageCanvasForSlot(true, 800, 360, INSET_X, INSET_Y)), true);
  // Split-screen to a tablet-like shape re-picks.
  assert.equal(shouldRepickCanvas(phone, pageCanvasForSlot(false, 800, 1100, INSET_X, INSET_Y)), true);
});
