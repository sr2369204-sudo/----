/**
 * The Worker engine is the same seam as the on-device one, and the phone stays
 * behind it. What matters: the request carries the phrase, the words come back,
 * and every way the server can fail ends on the on-device engine rather than on
 * a dead session.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const { createWorkerEngine } = await import('../src/features/recitation/worker-engine.ts');

const phrase = { samples: new Int16Array(16000).fill(100), sampleRate: 16000 };

function fallbackEngine(answer = { ok: true, text: 'من الفولباك', words: ['من', 'الفولباك'], ms: 7 }) {
  const calls = { count: 0 };
  return {
    calls,
    engine: {
      ready: true,
      runtime: null,
      async prepare() {
        return true;
      },
      async transcribe() {
        calls.count += 1;
        return answer;
      },
    },
  };
}

test('the phrase is sent and its words come back', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ text: 'الحمد لله رب العالمين', serverMs: 900 }) };
  };
  const { engine: fallback, calls } = fallbackEngine();
  const engine = createWorkerEngine(fallback, { fetchImpl });
  const result = await engine.transcribe(phrase);
  assert.equal(result.ok, true);
  assert.deepEqual(result.words, ['الحمد', 'لله', 'رب', 'العالمين']);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'https://tasmi3-worker.mohamed-saeed.workers.dev');
  assert.equal(seen[0].init.method, 'POST');
  const body = JSON.parse(seen[0].init.body);
  assert.ok(body.audio.length > 1000, 'the audio is in the request');
  assert.equal(calls.count, 0, 'the phone was not used');
  assert.equal(engine.runtime.provider, 'worker');
  assert.equal(engine.runtime.served, 1);
});

test('a refused request falls back to the on-device engine', async () => {
  const fetchImpl = async () => ({ ok: false, status: 429, json: async () => ({ error: 'daily allowance reached' }) });
  const { engine: fallback, calls } = fallbackEngine();
  const engine = createWorkerEngine(fallback, { fetchImpl });
  const result = await engine.transcribe(phrase);
  assert.equal(calls.count, 1, 'the phone took the phrase back');
  assert.equal(result.words.join(' '), 'من الفولباك');
  assert.equal(engine.runtime.fellBack, 1);
});

test('a dead network falls back instead of failing the session', async () => {
  const fetchImpl = async () => {
    throw new Error('network request failed');
  };
  const { engine: fallback, calls } = fallbackEngine();
  const engine = createWorkerEngine(fallback, { fetchImpl });
  const result = await engine.transcribe(phrase);
  assert.equal(calls.count, 1);
  assert.equal(result.ok, true);
});

test('silence on the server is not a verdict, and the phone decides', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ text: '   ' }) });
  const { engine: fallback, calls } = fallbackEngine();
  const engine = createWorkerEngine(fallback, { fetchImpl });
  await engine.transcribe(phrase);
  assert.equal(calls.count, 1);
});
