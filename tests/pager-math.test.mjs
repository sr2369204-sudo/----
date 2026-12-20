import assert from 'node:assert/strict';
import test from 'node:test';

import {
  indexForPage,
  needsRecenter,
  pageForIndex,
  planHostSync,
  reduceSettle,
  shouldMountPage,
  windowContains,
  windowForAnchor,
} from '../src/features/reader/components/pager-math.ts';

test('the window is anchored on the page and clamped to the mushaf ends', () => {
  assert.deepEqual(windowForAnchor(100), { startPage: 75, length: 51 });
  assert.deepEqual(windowForAnchor(1), { startPage: 1, length: 51 });
  assert.deepEqual(windowForAnchor(2), { startPage: 1, length: 51 });
  assert.deepEqual(windowForAnchor(604), { startPage: 554, length: 51 });
  assert.deepEqual(windowForAnchor(603), { startPage: 554, length: 51 });
});

test('index and page round-trip, next page is the next index (laid out to the left)', () => {
  const window = windowForAnchor(100);
  assert.equal(indexForPage(100, window), 25);
  assert.equal(pageForIndex(25, window), 100);
  // RTL layout: index + 1 is the next mushaf page, physically on the left,
  // reached by swiping right; index - 1 is the previous page on the right.
  assert.equal(pageForIndex(indexForPage(100, window) + 1, window), 101);
  assert.equal(pageForIndex(indexForPage(100, window) - 1, window), 99);
  assert.equal(windowContains(75, window), true);
  assert.equal(windowContains(125, window), true);
  assert.equal(windowContains(74, window), false);
  assert.equal(windowContains(126, window), false);
});

test('recentring only near a window edge that is not the mushaf end', () => {
  const window = windowForAnchor(100); // pages 75..125
  assert.equal(needsRecenter(100, window), false);
  assert.equal(needsRecenter(80, window), false);
  assert.equal(needsRecenter(79, window), true);
  assert.equal(needsRecenter(120, window), false);
  assert.equal(needsRecenter(121, window), true);
  assert.equal(needsRecenter(200, window), true);

  const firstWindow = windowForAnchor(1); // pages 1..51
  assert.equal(needsRecenter(1, firstWindow), false);
  assert.equal(needsRecenter(3, firstWindow), false);
  assert.equal(needsRecenter(47, firstWindow), true);

  const lastWindow = windowForAnchor(604); // pages 554..604
  assert.equal(needsRecenter(604, lastWindow), false);
  assert.equal(needsRecenter(602, lastWindow), false);
  assert.equal(needsRecenter(558, lastWindow), true);
});

test('host sync: adopting a reported turn does nothing', () => {
  const window = windowForAnchor(100);
  assert.deepEqual(planHostSync(101, 101, window), { action: 'none' });
});

test('host sync: a nearby external move jumps inside the same window', () => {
  const window = windowForAnchor(100);
  assert.deepEqual(planHostSync(105, 100, window), {
    action: 'jump',
    targetIndex: indexForPage(105, window),
  });
  assert.deepEqual(planHostSync(99, 100, window), {
    action: 'jump',
    targetIndex: indexForPage(99, window),
  });
});

test('host sync: a far external move re-anchors the window then jumps', () => {
  const window = windowForAnchor(100);
  const plan = planHostSync(400, 100, window);
  assert.equal(plan.action, 'recenter-jump');
  assert.deepEqual(plan.window, windowForAnchor(400));
  assert.equal(pageForIndex(plan.targetIndex, plan.window), 400);
});

test('only the resting page and direct neighbours mount during movement', () => {
  // Outer pair not armed yet (pager moving or just landed): 3 WebViews.
  assert.equal(shouldMountPage(100, 100, false, false), true);
  assert.equal(shouldMountPage(99, 100, false, false), true);
  assert.equal(shouldMountPage(101, 100, false, false), true);
  assert.equal(shouldMountPage(98, 100, false, false), false);
  assert.equal(shouldMountPage(102, 100, false, false), false);
  assert.equal(shouldMountPage(103, 100, true, false), false);
  // At rest the outer pair mounts ahead; a started page stays mounted.
  assert.equal(shouldMountPage(102, 100, true, false), true);
  assert.equal(shouldMountPage(102, 100, false, true), true);
});

test('pages ahead in the turn direction mount three deep once armed', () => {
  // Flipping forward: +2 and +3 build ahead of need, so the second and
  // third quick turns land on painted pages — but a not-yet-started page
  // waits for the landing frame to paint (forwardArmed), because building a
  // WebView in the settle commit flashed on the page just landed on.
  assert.equal(shouldMountPage(102, 100, false, false, 1, true), true);
  assert.equal(shouldMountPage(103, 100, false, false, 1, true), true);
  assert.equal(shouldMountPage(102, 100, false, false, 1, false), false);
  assert.equal(shouldMountPage(103, 100, false, false, 1, false), false);
  // A page that already started is never torn down by the arming delay.
  assert.equal(shouldMountPage(103, 100, false, true, 1, false), true);
  assert.equal(shouldMountPage(104, 100, false, false, 1, true), false);
  // Behind the reader nothing extra mounts: the outer page still waits for
  // rest, and three behind never mounts.
  assert.equal(shouldMountPage(98, 100, false, false, 1), false);
  assert.equal(shouldMountPage(97, 100, true, false, 1), false);
  // Turning back mirrors the window.
  assert.equal(shouldMountPage(98, 100, false, false, -1), true);
  assert.equal(shouldMountPage(97, 100, false, false, -1), true);
  assert.equal(shouldMountPage(103, 100, false, false, -1), false);
});

test('settle: selection held until idle, notified exactly once', () => {
  let result = reduceSettle(
    { restingPage: 100, pendingPage: null, idle: true },
    { type: 'scroll-state', idle: false },
  );
  assert.equal(result.notifyPage, null);
  result = reduceSettle(result.state, { type: 'selected', pageNumber: 101 });
  assert.equal(result.notifyPage, null);
  result = reduceSettle(result.state, { type: 'scroll-state', idle: true });
  assert.equal(result.notifyPage, 101);
  assert.deepEqual(result.state, { restingPage: 101, pendingPage: null, idle: true });
  // A duplicate idle/selection report does not notify again.
  result = reduceSettle(result.state, { type: 'selected', pageNumber: 101 });
  assert.equal(result.notifyPage, null);
  result = reduceSettle(result.state, { type: 'scroll-state', idle: true });
  assert.equal(result.notifyPage, null);
});

test('settle: idle reported before the selection still settles once', () => {
  let result = reduceSettle(
    { restingPage: 100, pendingPage: null, idle: false },
    { type: 'scroll-state', idle: true },
  );
  assert.equal(result.notifyPage, null);
  result = reduceSettle(result.state, { type: 'selected', pageNumber: 99 });
  assert.equal(result.notifyPage, 99);
  assert.equal(result.state.restingPage, 99);
});

test('settle: dragging back to the resting page notifies nothing', () => {
  let result = reduceSettle(
    { restingPage: 100, pendingPage: null, idle: false },
    { type: 'selected', pageNumber: 101 },
  );
  result = reduceSettle(result.state, { type: 'selected', pageNumber: 100 });
  result = reduceSettle(result.state, { type: 'scroll-state', idle: true });
  assert.equal(result.notifyPage, null);
  assert.equal(result.state.restingPage, 100);
});

test('settle: the initial selection report notifies nothing', () => {
  const result = reduceSettle(
    { restingPage: 100, pendingPage: null, idle: true },
    { type: 'selected', pageNumber: 100 },
  );
  assert.equal(result.notifyPage, null);
  assert.deepEqual(result.state, { restingPage: 100, pendingPage: null, idle: true });
});

test('settle: grabbing the pager again before idle merges into one notice', () => {
  let result = reduceSettle(
    { restingPage: 100, pendingPage: null, idle: false },
    { type: 'selected', pageNumber: 101 },
  );
  result = reduceSettle(result.state, { type: 'selected', pageNumber: 102 });
  result = reduceSettle(result.state, { type: 'scroll-state', idle: true });
  assert.equal(result.notifyPage, 102);
});
