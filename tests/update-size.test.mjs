import assert from 'node:assert/strict';
import test from 'node:test';

import {
  bytesToDownload,
  formatUpdateSize,
  parseUpdateSizeMap,
} from '../src/features/updates/update-size.ts';

const MiB = 1024 * 1024;

test('a published size map is read only when it carries a bundle', () => {
  assert.deepEqual(parseUpdateSizeMap({ bundleBytes: 100, assets: { a: 5, b: 0, c: 'x' } }), {
    bundleBytes: 100,
    assets: { a: 5 },
  });
  assert.equal(parseUpdateSizeMap({ assets: { a: 5 } }), null);
  assert.equal(parseUpdateSizeMap({ bundleBytes: 0 }), null);
  assert.equal(parseUpdateSizeMap(null), null);
  assert.equal(parseUpdateSizeMap('nope'), null);
});

test('the size is the bundle plus the assets the device does not already hold', () => {
  const map = { bundleBytes: 10 * MiB, assets: { shared: 4 * MiB, fresh: 6 * MiB } };
  const offered = { assets: [{ key: 'shared' }, { key: 'fresh' }] };
  const running = { assets: [{ key: 'shared' }] };
  assert.equal(bytesToDownload(offered, running, map), 16 * MiB);
  // Nothing held yet: the whole update is counted.
  assert.equal(bytesToDownload(offered, { assets: [] }, map), 20 * MiB);
  // An asset the map does not know means the map is from another release.
  assert.equal(
    bytesToDownload({ assets: [{ key: 'stranger' }] }, running, map),
    null,
  );
  assert.equal(bytesToDownload(offered, running, null), null);
});

test('the size reads as Arabic megabytes', () => {
  assert.equal(formatUpdateSize(15.4 * MiB), '١٥ ميجا');
  assert.equal(formatUpdateSize(8.4 * MiB), '٨٫٤ ميجا');
  assert.equal(formatUpdateSize(1024), '٠ ميجا');
});
