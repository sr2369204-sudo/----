import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_REWAYAH,
  resolveSavedRewayah,
} from '../src/features/reader/state/rewayah-default.ts';

test('a fresh install opens on حفص', () => {
  assert.equal(DEFAULT_REWAYAH, 'hafs');
  assert.equal(resolveSavedRewayah(undefined), 'hafs');
  assert.equal(resolveSavedRewayah(null), 'hafs');
  assert.equal(resolveSavedRewayah(''), 'hafs');
});

test('a reading the reader chose is kept', () => {
  assert.equal(resolveSavedRewayah('shubah'), 'shubah');
  assert.equal(resolveSavedRewayah('hafs'), 'hafs');
});

test('a stored value the app cannot read falls back to حفص instead of breaking', () => {
  assert.equal(resolveSavedRewayah('warsh'), 'hafs');
  assert.equal(resolveSavedRewayah('SHUBAH'), 'hafs');
  assert.equal(resolveSavedRewayah('{"riwaya":"shubah"}'), 'hafs');
});
