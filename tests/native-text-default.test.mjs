import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { resolveNativeTextPreference } from '../src/features/reader/services/native-text-default.ts';

test('old display is default on the 1.4.0 binary, native from 1.5.0', () => {
  assert.equal(resolveNativeTextPreference(null, '1.4.0'), false);
  assert.equal(resolveNativeTextPreference(undefined, '1.4.0'), false);
  assert.equal(resolveNativeTextPreference(null, null), false);
  assert.equal(resolveNativeTextPreference(null, '1.5.0'), true);
  assert.equal(resolveNativeTextPreference(null, '2.0.0'), true);
});

test('an explicit switch choice wins on either binary', () => {
  assert.equal(resolveNativeTextPreference('true', '1.4.0'), true);
  assert.equal(resolveNativeTextPreference('false', '1.5.0'), false);
});

test('reader and settings resolve the preference through the gate', () => {
  for (const file of ['../src/app/reader.tsx', '../src/app/settings.tsx']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(text, /resolveNativeTextPreference\(/);
    assert.doesNotMatch(text, /reader\.nativeText'\) !== 'false'/);
  }
});
