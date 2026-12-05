/**
 * The socket path: audio goes up as it is spoken and words come back, and the
 * session judges those words exactly as it judges a phrase. If the socket cannot
 * open, nothing changes for the session - the phone keeps working.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '../src/features/offline-data');
globalThis.require = (file) => JSON.parse(readFileSync(path.join(dataDir, file), 'utf8'));

const { createWorkerStream, toMulaw } = await import('../src/features/recitation/worker-stream.ts');
const { RecitationSession } = await import('../src/features/recitation/session.ts');
const { DEFAULT_PHRASE_OPTIONS } = await import('../src/features/recitation/phrase.ts');
const { buildCorpus } = await import('../src/features/recitation/corpus.ts');
const { createPositionTracker } = await import('../src/features/recitation/position.ts');
const { getBundledAyahText, getSurahAyahCount } = await import('../src/features/offline-data/index.ts');

function corpus() {
  const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
  return buildCorpus(getBundledAyahText, counts);
}

/** The Worker's own decoder, so the encoder is checked against the real one. */
function mulawToPcm(bytes) {
  const out = new Int16Array(bytes.length);
  for (let index = 0; index < bytes.length; index += 1) {
    const value = ~bytes[index] & 0xff;
    const sign = value & 0x80 ? -1 : 1;
    const exponent = (value >> 4) & 0x07;
    const mantissa = value & 0x0f;
    const magnitude = ((mantissa << 3) + 0x84) << exponent;
    out[index] = sign * (magnitude - 0x84);
  }
  return out;
}

function fakeSocket() {
  const sent = [];
  const socket = {
    sent,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    binaryType: '',
    send(data) {
      sent.push(data);
    },
    close() {},
    open() {
      this.onopen?.();
    },
    deliver(payload) {
      this.onmessage?.({ data: JSON.stringify(payload) });
    },
  };
  return socket;
}

test('mu-law carries the audio closely enough to recognise', () => {
  const samples = new Int16Array(400);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.round(Math.sin(index / 12) * 8000);
  }
  const decoded = mulawToPcm(toMulaw(samples));
  let worst = 0;
  for (let index = 0; index < samples.length; index += 1) {
    worst = Math.max(worst, Math.abs(decoded[index] - samples[index]));
  }
  assert.ok(worst < 400, `mu-law error ${worst} is too large`);
});

test('one chunk of a second goes up, and its words come back', async () => {
  const socket = fakeSocket();
  const heard = [];
  const stream = createWorkerStream({
    socket: () => socket,
    onWords: (words) => heard.push(words),
  });
  const opened = stream.open();
  socket.open();
  assert.equal(await opened, true);
  // Nothing is announced before audio arrives: the start message has to carry
  // the rate the microphone really delivers, not the rate that was asked for.
  assert.equal(socket.sent.length, 0);

  const samples = new Int16Array(16000);
  stream.push(samples, 16000);
  assert.equal(socket.sent[0], JSON.stringify({ type: 'start', sampleRate: 16000 }));
  const audio = socket.sent.filter((item) => typeof item !== 'string');
  assert.equal(audio.length, 1, 'a second of audio is one chunk');
  assert.equal(audio[0].byteLength, 16000, 'one byte per sample');

  socket.deliver({ type: 'text', text: 'الحمد لله', partial: true, serverMs: 800 });
  assert.deepEqual(heard, [['الحمد', 'لله']]);
});

test('a socket that cannot open leaves the session on the phone', async () => {
  const socket = fakeSocket();
  const stream = createWorkerStream({ socket: () => socket, onWords: () => {} });
  const opened = stream.open();
  socket.onerror?.(new Error('no network'));
  assert.equal(await opened, false);
  assert.equal(stream.live, false);
});

test('words from the socket move the position like a phrase does', () => {
  const all = corpus();
  const start = all.refs.findIndex((ref) => ref.surahNumber === 2 && ref.ayahNumber === 2);
  const engine = { async transcribe() { return { ok: true, text: '', words: [], ms: 0 }; } };
  const session = new RecitationSession({ corpus: all, engine, cutter: DEFAULT_PHRASE_OPTIONS });
  session.start();
  session.setStreaming(true);
  session.feedWords(all.words.slice(start, start + 8), 900);
  assert.equal(session.snapshot.status, 'following');
  assert.ok(session.snapshot.position, 'the place is known from streamed words');
  assert.ok(session.snapshot.transcriptions >= 1);
});

/** Puts the tracker on Al-Fatiha, the way the reader does at the start. */
function placed() {
  const all = corpus();
  const tracker = createPositionTracker(all);
  tracker.setAnchor({ surahNumber: 1, fromAyah: 1, toAyah: 7 });
  const start = all.refs.findIndex((ref) => ref.surahNumber === 1 && ref.ayahNumber === 1);
  const update = tracker.feed(all.words.slice(start, start + 8));
  return { all, tracker, start, update };
}

test('a partial that opens mid-word neither moves nor penalises the cursor', () => {
  const { all, tracker } = placed();
  const before = tracker.position.cursor;
  const runOfWords = all.words.slice(before, before + 6);
  // A window that starts on the second half of a word.
  const partial = ['ـ' + runOfWords[0].slice(1), ...runOfWords.slice(1)];
  const update = tracker.feed(partial, { partial: true });
  assert.ok(['following', 'uncertain'].includes(update.status));
  assert.ok(update.position, 'the place stays known');
  assert.ok(
    update.position.cursor >= before,
    'a window never drags him backwards',
  );
});

test('a partial that omits a word does not mark a difference', () => {
  const { all, tracker } = placed();
  const before = tracker.position.cursor;
  const runOfWords = all.words.slice(before, before + 6);
  const withHole = [...runOfWords.slice(0, 2), ...runOfWords.slice(3)];
  const update = tracker.feed(withHole, { partial: true });
  const differences = update.marks.filter((mark) => mark.status === 'wrong');
  assert.equal(differences.length, 0, 'a word the window did not hear is not a mistake');
});

test('three partials that fit nothing leave the place and the page intact', () => {
  const { all, tracker } = placed();
  const before = tracker.position.cursor;
  const foreign = all.words.slice(500, 512); // somewhere else entirely
  for (let round = 0; round < 3; round += 1) {
    const update = tracker.feed(foreign, { partial: true });
    assert.notEqual(update.status, 'searching', 'a window that fits nothing is not a lost reader');
    assert.ok(update.position, 'the place is held');
    assert.equal(update.marks.length, 0, 'and nothing is painted against it');
  }
  assert.equal(tracker.position.cursor, before, 'the cursor did not move on a window it could not use');
});
