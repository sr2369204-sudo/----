import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LOAD_GUARD_INITIAL,
  afterLoadFailure,
  afterLoadSuccess,
  canWriteAfterLoad,
} from '../src/features/memorization/state/load-failure-guard.ts';

test('no write before the first load succeeds', () => {
  assert.equal(canWriteAfterLoad(LOAD_GUARD_INITIAL), false);
  assert.equal(canWriteAfterLoad({ loaded: false, loadFailed: false }), false);
});

test('write is allowed after a successful load', () => {
  assert.equal(canWriteAfterLoad(afterLoadSuccess()), true);
});

test('a failed load blocks writes instead of looking like empty data', () => {
  const failed = afterLoadFailure();
  assert.equal(failed.loaded, false);
  assert.equal(failed.loadFailed, true);
  assert.equal(canWriteAfterLoad(failed), false);
  // Even a stale `loaded` flag must not re-open writes after a failure.
  assert.equal(canWriteAfterLoad({ loaded: true, loadFailed: true }), false);
});

test('a successful retry after a failure allows writes again', () => {
  let state = afterLoadFailure();
  assert.equal(canWriteAfterLoad(state), false);
  state = afterLoadSuccess();
  assert.equal(canWriteAfterLoad(state), true);
});

test('a failure after a success blocks writes until the next success', () => {
  let state = afterLoadSuccess();
  assert.equal(canWriteAfterLoad(state), true);
  state = afterLoadFailure();
  assert.equal(canWriteAfterLoad(state), false);
  state = afterLoadSuccess();
  assert.equal(canWriteAfterLoad(state), true);
});
