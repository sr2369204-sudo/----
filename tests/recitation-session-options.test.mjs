/**
 * How the model session is created decides whether his phone can keep up, and a
 * device that cannot take NNAPI must end up on the CPU rather than on nothing.
 * These are the two things a change here can break, and both are testable
 * without the native module.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const { sessionOptions, createSession } = await import('../src/features/recitation/session-options.ts');

test('threads follow the cores, and never exceed four', () => {
  assert.equal(sessionOptions(8).intraOpNumThreads, 4);
  assert.equal(sessionOptions(4).intraOpNumThreads, 4);
  assert.equal(sessionOptions(2).intraOpNumThreads, 2);
  assert.equal(sessionOptions(1).intraOpNumThreads, 1);
  assert.equal(sessionOptions(0).intraOpNumThreads, 1, 'a device that reports nothing still gets a session');
});

test('the graph runs one op at a time: it is a single chain, not parallel branches', () => {
  const options = sessionOptions(4);
  assert.equal(options.interOpNumThreads, 1);
  assert.equal(options.executionMode, 'sequential');
  assert.equal(options.graphOptimizationLevel, 'all');
});

test('NNAPI is used when the device takes it', async () => {
  const seen = [];
  const factory = {
    async create(path, options) {
      seen.push(options);
      return { path };
    },
  };
  const { runtime } = await createSession(factory, '/model.onnx', 4);
  assert.equal(runtime.provider, 'nnapi');
  assert.deepEqual(seen[0].executionProviders, ['nnapi']);
  assert.equal(seen[0].intraOpNumThreads, 4, 'the NNAPI session keeps the same thread settings');
});

test('a device that refuses NNAPI gets a CPU session, not a dead engine', async () => {
  const seen = [];
  const factory = {
    async create(path, options) {
      if (options.executionProviders) throw new Error('nnapi unavailable');
      seen.push(options);
      return { path };
    },
  };
  const { runtime } = await createSession(factory, '/model.onnx', 4);
  assert.equal(runtime.provider, 'cpu');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].executionProviders, undefined);
  assert.equal(seen[0].intraOpNumThreads, 4);
});
