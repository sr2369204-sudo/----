/**
 * mu-law, the telephone companding the live socket speaks.
 *
 * His uplink measured at about 40 KB a second. Raw 16-bit samples at 16 kHz are
 * 32 KB a second, which leaves no room: the audio would arrive barely faster
 * than he speaks, and every extra byte of overhead would push it behind. One
 * mu-law byte per sample halves it to 16 KB a second - comfortable - and costs
 * nothing that matters for speech, because mu-law is built for exactly this:
 * fine resolution where speech lives and coarse where it does not.
 *
 * The table is built once. Encoding a buffer is then one lookup per sample,
 * which is the only part of this that runs on the phone.
 */

let encodeTable: Uint8Array | null = null;

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

function buildEncodeTable(): Uint8Array {
  const table = new Uint8Array(65536);
  for (let index = 0; index < 65536; index += 1) {
    // The table is indexed by the unsigned 16-bit pattern of the sample.
    let sample = index > 32767 ? index - 65536 : index;
    const sign = sample < 0 ? 0x80 : 0;
    if (sample < 0) sample = -sample;
    if (sample > MULAW_CLIP) sample = MULAW_CLIP;
    sample += MULAW_BIAS;
    let exponent = 7;
    for (let mask = 0x4000; (sample & mask) === 0 && exponent > 0; mask >>= 1) {
      exponent -= 1;
    }
    const mantissa = (sample >> (exponent + 3)) & 0x0f;
    table[index] = ~(sign | (exponent << 4) | mantissa) & 0xff;
  }
  return table;
}

/** Encodes 16-bit samples as one mu-law byte each. */
export function encodeMulaw(samples: Int16Array): Uint8Array {
  if (!encodeTable) encodeTable = buildEncodeTable();
  const table = encodeTable;
  const bytes = new Uint8Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    bytes[index] = table[samples[index] & 0xffff];
  }
  return bytes;
}
