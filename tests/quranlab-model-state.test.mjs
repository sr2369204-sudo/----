import assert from 'node:assert/strict';
import test from 'node:test';

import { createQuranLabModelStore } from '../src/features/quranlab/services/model-state.ts';

/** A loader the test drives: it keeps its progress callback and its resolver. */
function controlledLoader() {
  const calls = [];
  const load = (onProgress) =>
    new Promise((resolve) => {
      calls.push({ onProgress, resolve });
    });
  return { calls, load };
}

test('a second caller joins the download already running', async () => {
  const { calls, load } = controlledLoader();
  const store = createQuranLabModelStore(load);

  const first = store.ensure();
  const second = store.ensure();
  assert.equal(calls.length, 1, 'one download, not two');

  calls[0].resolve(true);
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.deepEqual(store.getSnapshot(), { status: 'ready', percent: 100 });
});

test('a ready model is not downloaded again', async () => {
  const { calls, load } = controlledLoader();
  const store = createQuranLabModelStore(load);

  const first = store.ensure();
  calls[0].resolve(true);
  await first;

  assert.equal(await store.ensure(), true);
  assert.equal(await store.retry(), true);
  assert.equal(calls.length, 1);
});

test('the download reports its percentage to every screen watching', async () => {
  const { calls, load } = controlledLoader();
  const store = createQuranLabModelStore(load);
  const seen = [];
  store.subscribe(() => seen.push(store.getSnapshot()));

  const done = store.ensure();
  assert.deepEqual(store.getSnapshot(), { status: 'checking', percent: null });

  calls[0].onProgress(0, 55800000);
  assert.deepEqual(store.getSnapshot(), { status: 'downloading', percent: 0 });

  calls[0].onProgress(27900000, 55800000);
  assert.deepEqual(store.getSnapshot(), { status: 'downloading', percent: 50 });

  calls[0].resolve(true);
  await done;
  assert.deepEqual(store.getSnapshot(), { status: 'ready', percent: 100 });

  const states = seen.map((entry) => `${entry.status}:${entry.percent}`);
  assert.deepEqual(states, [
    'checking:null',
    'downloading:0',
    'downloading:50',
    'ready:100',
  ]);
});

test('a progress report with no size leaves the state checking', async () => {
  const { calls, load } = controlledLoader();
  const store = createQuranLabModelStore(load);

  const done = store.ensure();
  calls[0].onProgress(0, 0);
  calls[0].onProgress(Number.NaN, 100);
  assert.deepEqual(store.getSnapshot(), { status: 'checking', percent: null });

  calls[0].resolve(true);
  await done;
  assert.deepEqual(store.getSnapshot(), { status: 'ready', percent: 100 });
});

test('a download that fails is a failure, not a ready model', async () => {
  const { calls, load } = controlledLoader();
  const store = createQuranLabModelStore(load);

  const done = store.ensure();
  calls[0].resolve(false);
  assert.equal(await done, false);
  assert.deepEqual(store.getSnapshot(), { status: 'failed', percent: null });
});

test('a loader that throws is a failure, not a crash', async () => {
  const store = createQuranLabModelStore(() => Promise.reject(new Error('needs_connection')));

  assert.equal(await store.ensure(), false);
  assert.deepEqual(store.getSnapshot(), { status: 'failed', percent: null });
});

test('the retry button downloads again after a failure', async () => {
  const { calls, load } = controlledLoader();
  const store = createQuranLabModelStore(load);

  const first = store.ensure();
  calls[0].resolve(false);
  await first;

  const retry = store.retry();
  assert.equal(calls.length, 2, 'the retry is a new download');
  calls[1].onProgress(55800000, 55800000);
  calls[1].resolve(true);
  assert.equal(await retry, true);
  assert.deepEqual(store.getSnapshot(), { status: 'ready', percent: 100 });
});

test('opening the screen again tries a failed download again', async () => {
  const { calls, load } = controlledLoader();
  const store = createQuranLabModelStore(load);

  const first = store.ensure();
  calls[0].resolve(false);
  await first;

  const again = store.ensure();
  assert.equal(calls.length, 2);
  calls[1].resolve(true);
  assert.equal(await again, true);
  assert.equal(store.getSnapshot().status, 'ready');
});

test('unsubscribing stops the notifications', async () => {
  const { calls, load } = controlledLoader();
  const store = createQuranLabModelStore(load);
  let count = 0;
  const stop = store.subscribe(() => {
    count += 1;
  });

  const done = store.ensure();
  calls[0].onProgress(1, 4);
  const seenBefore = count;
  stop();
  calls[0].onProgress(2, 4);
  assert.equal(count, seenBefore);

  calls[0].resolve(true);
  await done;
});
