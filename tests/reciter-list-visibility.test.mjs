import assert from 'node:assert/strict';
import test from 'node:test';

import {
  HARAM_RECITER_ID,
  bundledReciters,
} from '../src/features/quran/services/content-provider.ts';

test('the Haram reciter is not in the list a reader gets', () => {
  const reciters = bundledReciters();
  assert.ok(reciters.length > 0, 'the bundled reciters are still listed');
  assert.equal(
    reciters.some((reciter) => reciter.id === HARAM_RECITER_ID),
    false,
    'the Haram reciter stays out until the developer switch asks for it',
  );
});

test('the developer switch adds the Haram reciter to that same list', () => {
  const withHaram = bundledReciters({ includeExperimental: true });
  const haram = withHaram.find((reciter) => reciter.id === HARAM_RECITER_ID);
  assert.ok(haram, 'the Haram reciter is listed once the switch is on');
  assert.match(haram.name, /الحرم/);
  assert.equal(
    withHaram.length,
    bundledReciters().length + 1,
    'nothing else changes when the switch is on',
  );
});

test('an empty options object behaves like no options at all', () => {
  assert.deepEqual(
    bundledReciters({}).map((reciter) => reciter.id),
    bundledReciters().map((reciter) => reciter.id),
  );
});
