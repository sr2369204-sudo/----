/**
 * The fast path: overlapping windows over POST.
 *
 * Every second of new audio the last few seconds are sent, and a window is never
 * sent while the previous answer is still in flight. That one rule is what keeps
 * the lag at one answer instead of a growing queue, so it is what these tests
 * pin, together with the fallback when the server stops answering.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const { createWindowStream, WINDOW_SECONDS, TICK_SECONDS, GIVE_UP_AFTER } = await import(
  '../src/features/recitation/window-stream.ts'
);

const RATE = 16000;

function audio(seconds) {
  return new Int16Array(Math.round(RATE * seconds));
}

function fakeWorker(answer = { text: 'الحمد لله' }) {
  const calls = [];
  let resolveNext = null;
  const impl = async (url, init) => {
    calls.push({ url, init });
    if (resolveNext) {
      const pending = resolveNext;
      resolveNext = null;
      return pending;
    }
    return { ok: true, status: 200, json: async () => answer };
  };
  impl.calls = calls;
  impl.hold = () => {
    let release;
    const promise = new Promise((done) => {
      release = done;
    });
    resolveNext = promise.then(() => ({ ok: true, status: 200, json: async () => answer }));
    return () => release();
  };
  return impl;
}

test('a window goes out once a second of new audio has arrived', async () => {
  const worker = fakeWorker();
  const stream = createWindowStream({ onWords: () => {}, fetchImpl: worker });
  stream.push(audio(TICK_SECONDS), RATE);
  await new Promise((done) => setTimeout(done, 10));
  assert.equal(worker.calls.length, 1, 'one second of audio is one window');
  const body = JSON.parse(worker.calls[0].init.body);
  assert.equal(typeof body.audio, 'string', 'the audio travels as base64');
  assert.ok(WINDOW_SECONDS >= 4 && WINDOW_SECONDS <= 5, 'the window is four to five seconds');
});

test('a window is skipped while the previous answer is in flight', async () => {
  const worker = fakeWorker();
  const stream = createWindowStream({ onWords: () => {}, fetchImpl: worker });
  const release = worker.hold();
  stream.push(audio(1), RATE);
  await new Promise((done) => setTimeout(done, 5));
  stream.push(audio(3), RATE);
  await new Promise((done) => setTimeout(done, 5));
  assert.equal(worker.calls.length, 1, 'the second window waits: it is skipped, not queued');
  release();
  await new Promise((done) => setTimeout(done, 10));
  stream.push(audio(1), RATE);
  await new Promise((done) => setTimeout(done, 10));
  assert.equal(worker.calls.length, 2, 'the next tick sends once the answer is back');
});

test('words come back in order and the counter follows', async () => {
  const worker = fakeWorker({ text: 'الحمد لله رب العالمين' });
  const heard = [];
  const stream = createWindowStream({ onWords: (words) => heard.push(words), fetchImpl: worker });
  stream.push(audio(1), RATE);
  await new Promise((done) => setTimeout(done, 10));
  assert.deepEqual(heard, [['الحمد', 'لله', 'رب', 'العالمين']]);
  assert.equal(stream.words, 4);
  assert.equal(stream.windows, 1);
  assert.ok(stream.live);
});

test('a server that stops answering hands the session back to the phone', async () => {
  const failing = async () => {
    throw new Error('network down');
  };
  let closed = 0;
  const stream = createWindowStream({ onWords: () => {}, fetchImpl: failing, onClose: () => (closed += 1) });
  for (let index = 0; index < GIVE_UP_AFTER; index += 1) {
    stream.push(audio(1), RATE);
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.equal(closed, 1, 'after three failed answers the phrase path takes over');
  assert.equal(stream.live, false);
});
