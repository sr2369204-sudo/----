/**
 * The socket carries mu-law at whatever rate the microphone really delivers.
 *
 * A stream that says 16 kHz while the phone hands over 48 kHz plays back three
 * times too slow, and the model answers «لا» - which is what he saw. These tests
 * pin the encoder against the Worker's own decoder, and pin the rate the socket
 * announces to the rate of the samples it is given.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const { toMulaw } = await import('../src/features/recitation/worker-stream.ts');
const { mulawToPcm } = await import('../server/tasmi3-worker/index.js');

function sine(sampleRate, seconds, hz = 440, peak = 12000) {
  const out = new Int16Array(Math.round(sampleRate * seconds));
  for (let index = 0; index < out.length; index += 1) {
    out[index] = Math.round(peak * Math.sin((2 * Math.PI * hz * index) / sampleRate));
  }
  return out;
}

function fakeSocket() {
  const sent = [];
  const socket = {
    sent,
    send(data) {
      sent.push(data);
    },
    close() {},
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    binaryType: 'arraybuffer',
  };
  return socket;
}

test('the Worker decoder inverts the app encoder inside mu-law error', () => {
  const pcm = sine(16000, 0.5);
  const decoded = mulawToPcm(toMulaw(pcm));
  assert.equal(decoded.length, pcm.length);
  let worst = 0;
  for (let index = 0; index < pcm.length; index += 1) {
    worst = Math.max(worst, Math.abs(decoded[index] - pcm[index]));
  }
  // 8-bit mu-law keeps about 1/256 of full scale at these amplitudes.
  assert.ok(worst < 400, `worst sample error ${worst} is inside mu-law error`);
});

test('the start message carries the rate the samples really are', async () => {
  const { createWorkerStream } = await import('../src/features/recitation/worker-stream.ts');
  const socket = fakeSocket();
  const stream = createWorkerStream({ onWords: () => {}, socket: () => socket });
  const opening = stream.open();
  socket.onopen();
  assert.equal(await opening, true);
  assert.equal(socket.sent.length, 0, 'nothing is announced before audio arrives');

  stream.push(sine(48000, 0.5), 48000);
  const first = JSON.parse(socket.sent[0]);
  assert.deepEqual(first, { type: 'start', sampleRate: 48000 });
  assert.equal(socket.sent.length, 1, 'half a second is not a full chunk yet');

  stream.push(sine(48000, 0.5), 48000);
  assert.equal(socket.sent.length, 2, 'one second of audio is one chunk');
  assert.equal(socket.sent[1].byteLength, 48000, 'a 48 kHz second is 48000 bytes');
});

test('a 16 kHz stream still chunks by its own second', async () => {
  const { createWorkerStream } = await import('../src/features/recitation/worker-stream.ts');
  const socket = fakeSocket();
  const stream = createWorkerStream({ onWords: () => {}, socket: () => socket });
  const opening = stream.open();
  socket.onopen();
  await opening;
  stream.push(sine(16000, 1), 16000);
  assert.deepEqual(JSON.parse(socket.sent[0]), { type: 'start', sampleRate: 16000 });
  assert.equal(socket.sent[1].byteLength, 16000);
});
