import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createTakeGate,
  startWithGenerationGuard,
} from '../src/features/quranlab/services/take-gate.ts';

/*
 * AUDIO-04: a Quran Lab take that is abandoned while the native side is still
 * opening the microphone must never leave a live session behind an idle UI.
 * These cases drive the pure generation guard with a controllable native
 * start: slow start past the timeout, stop during start, and double start.
 */

/** A native start the test resolves by hand, counting cancels. */
function fakeNative() {
  const native = {
    cancels: 0,
    resolveStart: null,
    start() {
      return new Promise((resolve) => {
        native.resolveStart = resolve;
      });
    },
    cancel() {
      native.cancels += 1;
    },
  };
  return native;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a start that succeeds while current goes live and is never cancelled', async () => {
  const gate = createTakeGate();
  const native = fakeNative();
  const id = gate.begin();
  const outcome = startWithGenerationGuard({
    gate,
    id,
    start: native.start,
    cancel: native.cancel,
    timeoutMs: 1000,
  });
  native.resolveStart(true);
  assert.equal(await outcome, 'started');
  assert.equal(gate.liveId(), id);
  assert.equal(native.cancels, 0);
});

test('slow start past the timeout: cancelled at once and again when it lands', async () => {
  const gate = createTakeGate();
  const native = fakeNative();
  const id = gate.begin();
  const outcome = startWithGenerationGuard({
    gate,
    id,
    start: native.start,
    cancel: native.cancel,
    timeoutMs: 10,
  });
  assert.equal(await outcome, 'timeout');
  assert.equal(gate.current(), null, 'the attempt is abandoned at the timeout');
  assert.equal(native.cancels, 1, 'cancelled immediately, not when start answers');
  // The native start finally opens the microphone after the timeout.
  native.resolveStart(true);
  await tick();
  assert.equal(native.cancels, 2, 'the late success is cancelled the moment it lands');
  assert.equal(gate.liveId(), null, 'no live take behind the idle UI');
});

test('stop during start: the late success is cancelled, nothing goes live', async () => {
  const gate = createTakeGate();
  const native = fakeNative();
  const id = gate.begin();
  const outcome = startWithGenerationGuard({
    gate,
    id,
    start: native.start,
    cancel: native.cancel,
    timeoutMs: 1000,
  });
  // The reader stops / the screen closes while the microphone is opening:
  // the attempt is invalidated and the native side cancelled immediately.
  gate.invalidate();
  native.cancel();
  native.resolveStart(true);
  assert.equal(await outcome, 'cancelled');
  assert.equal(native.cancels, 2, 'immediate cancel plus cancel of the late success');
  assert.equal(gate.liveId(), null);
});

test('double start: the first attempt cannot cancel or replace the second', async () => {
  const gate = createTakeGate();
  const first = fakeNative();
  const second = fakeNative();
  const firstId = gate.begin();
  const firstOutcome = startWithGenerationGuard({
    gate,
    id: firstId,
    start: first.start,
    cancel: first.cancel,
    timeoutMs: 1000,
  });
  const secondId = gate.begin();
  const secondOutcome = startWithGenerationGuard({
    gate,
    id: secondId,
    start: second.start,
    cancel: second.cancel,
    timeoutMs: 1000,
  });
  // The second take opens first and goes live.
  second.resolveStart(true);
  assert.equal(await secondOutcome, 'started');
  assert.equal(gate.liveId(), secondId);
  // The first start lands late. The native single-session rule means the
  // second start already replaced it, so no cancel may be sent from here:
  // it would land on the live take.
  first.resolveStart(true);
  assert.equal(await firstOutcome, 'cancelled');
  assert.equal(first.cancels, 0);
  assert.equal(second.cancels, 0);
  assert.equal(gate.liveId(), secondId, 'the live take is untouched');
});

test('a native failure while current is a failure, not a cancellation', async () => {
  const gate = createTakeGate();
  const native = fakeNative();
  const id = gate.begin();
  const outcome = startWithGenerationGuard({
    gate,
    id,
    start: native.start,
    cancel: native.cancel,
    timeoutMs: 1000,
  });
  native.resolveStart(false);
  assert.equal(await outcome, 'failed');
  assert.equal(gate.liveId(), null);
  assert.equal(native.cancels, 0, 'nothing opened, nothing to cancel');
});

test('beginning a new attempt invalidates the previous id', () => {
  const gate = createTakeGate();
  const first = gate.begin();
  assert.equal(gate.isCurrent(first), true);
  const second = gate.begin();
  assert.equal(gate.isCurrent(first), false);
  assert.equal(gate.isCurrent(second), true);
  gate.invalidate();
  assert.equal(gate.current(), null);
  assert.equal(gate.isCurrent(second), false);
});
