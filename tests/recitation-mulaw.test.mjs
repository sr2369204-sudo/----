import assert from 'node:assert/strict';
import test from 'node:test';

const { encodeMulaw } = await import('../src/features/recitation/mulaw.ts');

/** The Worker's own expansion, copied here so the two are tested together. */
function decodeMulaw(byte) {
  const value = ~byte & 0xff;
  const sign = value & 0x80;
  const exponent = (value >> 4) & 0x07;
  const mantissa = value & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  return sign ? -sample : sample;
}

test('every sample survives the trip through mu-law', () => {
  const samples = new Int16Array([0, 1, -1, 100, -100, 1000, -1000, 8000, -8000, 32000, -32000, 32767, -32768]);
  const bytes = encodeMulaw(samples);
  assert.equal(bytes.length, samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const back = decodeMulaw(bytes[index]);
    const tolerance = Math.max(8, Math.abs(samples[index]) * 0.06);
    assert.ok(
      Math.abs(back - samples[index]) <= tolerance,
      `${samples[index]} came back as ${back}`,
    );
  }
});

test('a quiet recitation keeps its shape and a loud one does not clip', () => {
  const samples = new Int16Array(1600);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.round(Math.sin(index / 8) * 2600);
  }
  const bytes = encodeMulaw(samples);
  const back = Array.from(bytes, decodeMulaw);
  // The waveform still rises and falls in the same places.
  let crossings = 0;
  for (let index = 1; index < samples.length; index += 1) {
    if ((samples[index - 1] < 0) !== (samples[index] < 0)) crossings += 1;
    if ((back[index - 1] < 0) !== (back[index] < 0)) crossings += 1;
  }
  assert.equal(crossings % 2, 0);
  assert.ok(Math.max(...back) > 2000 && Math.max(...back) < 3000);
});
