import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createSerialQueue,
  createSessionGate,
} from '../src/features/quranlab/feedback/scheduling.ts';

test('a take is live only after it is opened', () => {
  const gate = createSessionGate();
  assert.equal(gate.isLive(), false);
  const id = gate.begin();
  assert.equal(gate.isLive(), false, 'begun but not confirmed');
  assert.equal(gate.open(id), true);
  assert.equal(gate.isLive(), true);
  assert.equal(gate.liveId(), id);
});

test('closing the gate ignores late events from the finished take', () => {
  const gate = createSessionGate();
  const first = gate.begin();
  gate.open(first);
  gate.close();
  assert.equal(gate.isLive(), false);
  // The next take begins; the first take's late "ended" must not be live.
  const second = gate.begin();
  assert.equal(gate.isLive(), false);
  assert.equal(gate.open(second), true);
  assert.notEqual(gate.liveId(), first);
});

test('a take that finishes starting after a newer one began cannot go live', () => {
  const gate = createSessionGate();
  const slow = gate.begin();
  const fast = gate.begin();
  assert.equal(gate.open(fast), true);
  assert.equal(gate.open(slow), false);
  assert.equal(gate.liveId(), fast);
});

test('beginning a take closes the gate of the previous one', () => {
  const gate = createSessionGate();
  gate.open(gate.begin());
  assert.equal(gate.isLive(), true);
  gate.begin();
  assert.equal(gate.isLive(), false);
});

test('the queue runs one task at a time, in order', async () => {
  const log = [];
  let running = 0;
  let maxRunning = 0;
  const queue = createSerialQueue();
  const task = (name, ms) => async () => {
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    log.push(`start ${name}`);
    await new Promise((resolve) => setTimeout(resolve, ms));
    log.push(`end ${name}`);
    running -= 1;
  };
  await Promise.all([
    queue.enqueue(task('a', 15)),
    queue.enqueue(task('b', 1)),
    queue.enqueue(task('c', 5)),
  ]);
  assert.equal(maxRunning, 1);
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
});

test('the queue count is the work still to do, and reaches zero last', async () => {
  const counts = [];
  const queue = createSerialQueue((pending) => counts.push(pending));
  const done = [];
  const p1 = queue.enqueue(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    done.push(1);
  });
  const p2 = queue.enqueue(async () => {
    done.push(2);
  });
  assert.equal(queue.pending(), 2);
  await Promise.all([p1, p2]);
  assert.equal(queue.pending(), 0);
  assert.deepEqual(counts, [1, 2, 1, 0]);
  assert.deepEqual(done, [1, 2]);
});

test('a task that throws does not stop the ones behind it', async () => {
  const queue = createSerialQueue();
  const ran = [];
  const p1 = queue.enqueue(async () => {
    throw new Error('boom');
  });
  const p2 = queue.enqueue(async () => {
    ran.push('second');
  });
  await Promise.all([p1, p2]);
  assert.deepEqual(ran, ['second']);
  assert.equal(queue.pending(), 0);
});
