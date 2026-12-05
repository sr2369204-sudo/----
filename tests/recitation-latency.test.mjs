/**
 * Latency is the feature. The page has to judge what he is saying now, not what
 * he said twelve seconds ago, so these tests pin the three decisions that make
 * that true: how long a phrase may grow, how much silence closes it, and what
 * happens to audio that has already gone stale.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '../src/features/offline-data');
globalThis.require = (file) => JSON.parse(readFileSync(path.join(dataDir, file), 'utf8'));

const { PhraseCutter, DEFAULT_PHRASE_OPTIONS } = await import('../src/features/recitation/phrase.ts');
const { RecitationSession } = await import('../src/features/recitation/session.ts');
const { buildCorpus } = await import('../src/features/recitation/corpus.ts');
const { createPositionTracker } = await import('../src/features/recitation/position.ts');
const { getBundledAyahText, getSurahAyahCount } = await import('../src/features/offline-data/index.ts');

const RATE = 16000;
const CHUNK_MS = 20;

function tone(ms, amplitude) {
  const length = Math.round((RATE * ms) / 1000);
  const samples = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    samples[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 32767 * amplitude);
  }
  return samples;
}

/** Feeds audio in 20 ms chunks, the way the microphone delivers it. */
function feed(cutter, { speechMs, silenceMs, amplitude = 0.05 }) {
  let audioMs = 0;
  let lastSpeechAt = null;
  const phrases = [];
  for (let elapsed = 0; elapsed < speechMs; elapsed += CHUNK_MS) {
    phrases.push(...cutter.push(tone(CHUNK_MS, amplitude)));
    audioMs += CHUNK_MS;
    lastSpeechAt = audioMs;
  }
  for (let elapsed = 0; elapsed < silenceMs; elapsed += CHUNK_MS) {
    phrases.push(...cutter.push(tone(CHUNK_MS, 0.0005)));
    audioMs += CHUNK_MS;
  }
  return { phrases, audioMs, lastSpeechAt };
}

function corpus() {
  const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
  return buildCorpus(getBundledAyahText, counts);
}

test('a phrase never grows past the cap, even when he never pauses', () => {
  const cutter = new PhraseCutter(DEFAULT_PHRASE_OPTIONS);
  const cap = DEFAULT_PHRASE_OPTIONS.maxPhraseMs;
  assert.ok(cap <= 4000, `the cap has to stay near a breath, not near twelve seconds: ${cap} ms`);

  const { phrases, audioMs } = feed(cutter, { speechMs: cap * 2, silenceMs: 0 });
  assert.ok(phrases.length > 0, 'a reader who never pauses still gets judged');
  assert.ok(audioMs >= cap, 'the audio ran past the cap');

  // The first phrase must have been cut at the cap, not at the end of the feed.
  let clock = 0;
  const fresh = new PhraseCutter(DEFAULT_PHRASE_OPTIONS);
  let cutAt = null;
  while (clock < cap * 2 && cutAt === null) {
    if (fresh.push(tone(CHUNK_MS, 0.05)).length > 0) cutAt = clock + CHUNK_MS;
    clock += CHUNK_MS;
  }
  assert.ok(cutAt !== null, 'no phrase was cut');
  assert.ok(cutAt <= cap + CHUNK_MS, `a phrase was cut at ${cutAt} ms, past the ${cap} ms cap`);
});

test('300 ms of silence closes a phrase', () => {
  assert.equal(DEFAULT_PHRASE_OPTIONS.silenceMs, 300);
  const cutter = new PhraseCutter(DEFAULT_PHRASE_OPTIONS);
  let audioMs = 0;
  let lastSpeechAt = null;
  let cutAt = null;
  for (let elapsed = 0; elapsed < 1000; elapsed += CHUNK_MS) {
    cutter.push(tone(CHUNK_MS, 0.05));
    audioMs += CHUNK_MS;
    lastSpeechAt = audioMs;
  }
  while (audioMs < 2000 && cutAt === null) {
    if (cutter.push(tone(CHUNK_MS, 0.0005)).length > 0) cutAt = audioMs + CHUNK_MS;
    audioMs += CHUNK_MS;
  }
  assert.ok(cutAt !== null, 'the phrase never closed');
  assert.equal(cutAt - lastSpeechAt, 300, 'the phrase closes exactly one silence window after he stops');
});

test('stale audio is dropped: only the newest phrase is judged', async () => {
  const calls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const engine = {
    async transcribe(phrase) {
      calls.push(phrase.samples.length);
      if (calls.length === 1) await gate;
      return { ok: true, text: 'x', words: ['x'], ms: 0 };
    },
  };
  const session = new RecitationSession({ corpus: corpus(), engine, cutter: DEFAULT_PHRASE_OPTIONS });
  session.start();

  // Three phrases of clearly different lengths, pushed while the engine is stuck
  // on the first one, exactly what a slow answer looks like.
  for (const speechMs of [800, 1000, 1200]) {
    for (let elapsed = 0; elapsed < speechMs; elapsed += CHUNK_MS) session.pushSamples(tone(CHUNK_MS, 0.05));
    for (let elapsed = 0; elapsed < 400; elapsed += CHUNK_MS) session.pushSamples(tone(CHUNK_MS, 0.0005));
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  await session.settled();

  assert.equal(calls.length, 2, `only the phrase being judged and the newest one should run, got ${calls.length}`);
  assert.ok(session.droppedPhrases >= 1, 'the phrases in between are counted as dropped');
  assert.ok(calls[1] > calls[0], 'the last call is the newest, longest phrase');
});

test('the first phrase paints the words that placed him', () => {
  const tracker = createPositionTracker(corpus());
  const words = corpus().words.slice(0, 5);
  const update = tracker.feed(words);
  assert.equal(update.status, 'following');
  assert.ok(update.marks.length > 0, 'the first phrase must paint something, not wait for a second phrase');
});
