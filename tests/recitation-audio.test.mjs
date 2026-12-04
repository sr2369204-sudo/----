import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '../src/features/offline-data');
globalThis.require = (file) => JSON.parse(readFileSync(path.join(dataDir, file), 'utf8'));

const { buildCorpus } = await import('../src/features/recitation/corpus.ts');
const { PhraseCutter, fromFloat32 } = await import('../src/features/recitation/phrase.ts');
const { encodeWav, toBase64, wavBase64 } = await import('../src/features/recitation/wav.ts');
const { RecitationSession } = await import('../src/features/recitation/session.ts');
const { getBundledAyahText, getSurahAyahCount } = await import(
  '../src/features/offline-data/index.ts'
);

const RATE = 16000;

/** A tone burst of `seconds` at `amplitude`, as the microphone would deliver it. */
function tone(seconds, amplitude = 9000, rate = RATE) {
  const samples = new Int16Array(Math.round(seconds * rate));
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * amplitude);
  }
  return samples;
}

function silence(seconds, rate = RATE) {
  return new Int16Array(Math.round(seconds * rate));
}

function concat(...parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Int16Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Feeds samples in microphone-sized buffers, the way the app does. */
function feed(cutter, samples, chunk = 1600) {
  const phrases = [];
  for (let at = 0; at < samples.length; at += chunk) {
    phrases.push(...cutter.push(samples.subarray(at, Math.min(samples.length, at + chunk))));
  }
  return phrases;
}

test('a WAV is the file a recogniser expects', () => {
  const samples = Int16Array.from([0, 1, -1, 32767, -32768, 1234]);
  const wav = encodeWav(samples, RATE);
  const view = new DataView(wav.buffer);
  const ascii = (from, to) => String.fromCharCode(...wav.subarray(from, to));
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 12), 'WAVE');
  assert.equal(ascii(12, 16), 'fmt ');
  assert.equal(view.getUint16(20, true), 1, 'PCM');
  assert.equal(view.getUint16(22, true), 1, 'mono');
  assert.equal(view.getUint32(24, true), RATE);
  assert.equal(view.getUint16(34, true), 16, 'bits');
  assert.equal(ascii(36, 40), 'data');
  assert.equal(view.getUint32(40, true), samples.length * 2);
  assert.equal(view.getUint32(4, true), wav.length - 8);
  // The bytes after the header are the samples themselves.
  const body = Buffer.from(wav.subarray(44));
  assert.deepEqual(Array.from(body), Array.from(new Uint8Array(samples.buffer)));
});

test('base64 is byte-exact, including the padding cases', () => {
  for (const length of [0, 1, 2, 3, 4, 5, 6, 7, 1001]) {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) bytes[i] = (i * 37) % 256;
    assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'), `length ${length}`);
  }
  const samples = Int16Array.from([1, 2, 3]);
  assert.equal(
    wavBase64(samples, RATE),
    Buffer.from(encodeWav(samples, RATE)).toString('base64'),
  );
});

test('the cutter turns speech and pauses into phrases, and nothing else', () => {
  const cutter = new PhraseCutter({ sampleRate: RATE });
  const audio = concat(silence(0.5), tone(1.2), silence(0.7), tone(1.0), silence(0.7));
  const phrases = feed(cutter, audio);
  assert.equal(phrases.length, 2);
  for (const phrase of phrases) {
    assert.equal(phrase.sampleRate, RATE);
    // The speech itself, plus a little padding: the pause before it and the
    // pause that ended it are cut off, because both would be uploaded.
    assert.ok(phrase.duration > 1.0 && phrase.duration < 1.45, `${phrase.duration}`);
  }
});

test('a cough is not a phrase', () => {
  const cutter = new PhraseCutter({ sampleRate: RATE });
  const audio = concat(silence(0.5), tone(0.15), silence(1), tone(1.2), silence(0.8));
  const phrases = feed(cutter, audio);
  assert.equal(phrases.length, 1);
  assert.ok(phrases[0].duration > 1.2, `${phrases[0].duration}`);
});

test('a recitation with no pause is still cut, and the stream keeps running', () => {
  const cutter = new PhraseCutter({ sampleRate: RATE, maxPhraseMs: 3000 });
  const audio = concat(tone(7.5), silence(0.7));
  const phrases = feed(cutter, audio);
  assert.ok(phrases.length >= 2, `${phrases.length}`);
  for (const phrase of phrases.slice(0, -1)) {
    assert.ok(phrase.duration <= 3.2, `${phrase.duration}`);
  }
  // Nothing is lost at the cuts: together the phrases cover the 7.5 seconds.
  const covered = phrases.reduce((sum, phrase) => sum + phrase.duration, 0);
  assert.ok(covered > 7.4, `${covered}`);
});

test('a noisy room does not become speech', () => {
  const cutter = new PhraseCutter({ sampleRate: RATE });
  const noise = new Int16Array(RATE * 3);
  for (let i = 0; i < noise.length; i += 1) noise[i] = Math.round((Math.random() - 0.5) * 120);
  const phrases = feed(cutter, noise);
  assert.equal(phrases.length, 0);
});

test('a refused microphone is silence, and silence is never sent', () => {
  // What Android actually delivers with the permission denied: buffers, all
  // zeros, arriving at the normal rate.
  const cutter = new PhraseCutter({ sampleRate: RATE });
  const silent = new Int16Array(RATE * 12);
  const phrases = feed(cutter, silent);
  assert.deepEqual(phrases, []);
  // The same for a stream that is only the room, at the level measured on a
  // real phone recording (0.002 of full scale).
  const room = new Int16Array(RATE * 12);
  for (let i = 0; i < room.length; i += 1) {
    room[i] = Math.round((Math.random() - 0.5) * 130);
  }
  assert.deepEqual(feed(new PhraseCutter({ sampleRate: RATE }), room), []);
});

test('float samples are converted without clipping over', () => {
  const floats = new Float32Array([0, 1, -1, 0.5, 2, -2]);
  const samples = fromFloat32(floats.buffer);
  assert.deepEqual(Array.from(samples), [0, 32767, -32768, 16383, 32767, -32768]);
});

test('a session hears a phrase, transcribes it and finds the place', async () => {
  const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
  const corpus = buildCorpus(getBundledAyahText, counts);
  const heard = [];
  const recogniser = {
    async transcribe(phrase) {
      heard.push(phrase.duration);
      const words = heard.length === 1
        ? ['قل', 'هو', 'الله', 'احد']
        : ['الله', 'الصمد'];
      return { ok: true, text: words.join(' '), words, ms: 900 };
    },
  };
  const session = new RecitationSession({ corpus, recogniser });
  session.start();
  session.pushSamples(concat(silence(0.4), tone(1.1), silence(0.7), tone(1.1), silence(0.7)));
  const state = await session.settled();
  assert.equal(heard.length, 2);
  assert.equal(state.phrases, 2);
  assert.equal(state.transcriptions, 2);
  assert.equal(state.status, 'following');
  assert.equal(state.position.surahNumber, 112);
  assert.equal(state.position.ayahNumber, 3, 'after «الله الصمد» comes 112:3');
  assert.equal(state.differences, 0);
  assert.equal(state.error, null);
  assert.equal(state.listening, true);
});

test('a busy Worker is reported as busy, not as a wrong position', async () => {
  const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
  const corpus = buildCorpus(getBundledAyahText, counts);
  const recogniser = {
    async transcribe() {
      return { ok: false, reason: 'busy', detail: 'daily allowance reached' };
    },
  };
  const session = new RecitationSession({ corpus, recogniser });
  session.start();
  session.pushSamples(concat(silence(0.4), tone(1.1), silence(0.7)));
  const state = await session.settled();
  assert.equal(state.error, 'busy');
  assert.equal(state.position, null);
  assert.equal(state.status, 'searching');
});
