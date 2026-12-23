import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('no activity is allowed over the lock screen or to turn the screen on', () => {
  const plugin = readFileSync(new URL('../plugins/with-adhan-activity.js', import.meta.url), 'utf8');
  assert.match(plugin, /android:showWhenLocked'\] = 'false'/);
  assert.match(plugin, /android:turnScreenOn'\] = 'false'/);
  assert.doesNotMatch(plugin, /(showWhenLocked|turnScreenOn)'\] = 'true'/);
});
