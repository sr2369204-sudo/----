/**
 * The path the app ships: short phrases over POST, judged by the Worker.
 *
 * The socket carried his audio and never returned a word from his phone, so the
 * session uses the path that is known to read him. These tests pin what that
 * path promises: a phrase never grows past two seconds, and a pause closes it
 * quickly, so the verdict lands while he is still on the same ayah.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const { PhraseCutter, SHORT_PHRASE_POLICY, DEFAULT_PHRASE_OPTIONS } = await import(
  '../src/features/recitation/phrase.ts'
);

const RATE = 16000;
const CHUNK_MS = 20;

function chunk(amplitude) {
  const length = (RATE * CHUNK_MS) / 1000;
  const samples = new Int16Array(length);
  for (let index = 0; index < length; index += 1) {
    samples[index] = Math.round(Math.sin((2 * Math.PI * 220 * index) / RATE) * 32767 * amplitude);
  }
  return samples;
}

test('the shipped phrase policy stays at two seconds and a short pause', () => {
  assert.ok(SHORT_PHRASE_POLICY.maxPhraseMs <= 2000, 'a phrase must not grow past two seconds');
  assert.ok(SHORT_PHRASE_POLICY.silenceMs <= 300, 'a quarter second of silence has to close a phrase');
  assert.ok(SHORT_PHRASE_POLICY.maxPhraseMs < DEFAULT_PHRASE_OPTIONS.maxPhraseMs);
});

test('a reciter who never pauses is still cut into short phrases', () => {
  const cutter = new PhraseCutter({ ...DEFAULT_PHRASE_OPTIONS, ...SHORT_PHRASE_POLICY });
  const phrases = [];
  for (let elapsed = 0; elapsed < 5000; elapsed += CHUNK_MS) {
    phrases.push(...cutter.push(chunk(0.05)));
  }
  assert.ok(phrases.length >= 2, `five seconds of speech is more than one phrase: ${phrases.length}`);
  for (const phrase of phrases) {
    const seconds = phrase.samples.length / RATE;
    assert.ok(seconds <= 2.05, `a phrase ran ${seconds.toFixed(2)} s, past the two second cap`);
  }
});

test('a pause closes the phrase before the cap', () => {
  const cutter = new PhraseCutter({ ...DEFAULT_PHRASE_OPTIONS, ...SHORT_PHRASE_POLICY });
  const phrases = [];
  for (let elapsed = 0; elapsed < 900; elapsed += CHUNK_MS) phrases.push(...cutter.push(chunk(0.05)));
  for (let elapsed = 0; elapsed < 400; elapsed += CHUNK_MS) phrases.push(...cutter.push(chunk(0.0005)));
  assert.equal(phrases.length, 1, 'a third of a second of silence closes one phrase');
  const seconds = phrases[0].samples.length / RATE;
  assert.ok(seconds < 1.4, `the phrase ended with the pause, not at the cap: ${seconds.toFixed(2)} s`);
});
