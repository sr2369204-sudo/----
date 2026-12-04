/**
 * Wraps PCM samples in a WAV file and turns them into base64 for the request.
 *
 * The recogniser on the other side accepts an audio file, and a WAV is the one
 * format that needs no encoder: 44 bytes of header and the samples as they
 * already are. That keeps the phone's work to a copy, and it keeps the request
 * honest - what the microphone heard is what is sent, with no lossy step in
 * between that could be blamed for a wrong word.
 */

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const PAIRS = Array.from({ length: 4096 }, (_, index) => BASE64[index >> 6] + BASE64[index & 63]);

/** Base64 of a byte array, without Buffer or btoa (neither is guaranteed here). */
export function toBase64(bytes: Uint8Array): string {
  // Two characters at a time from a table, appended to an array and joined
  // once. The first version built one long string with `+=` and measured at
  // a tenth of this on a phone; every phrase paid for it before it was sent.
  const length = bytes.length;
  const pieces: string[] = [];
  let piece = '';
  let i = 0;
  for (; i + 2 < length; i += 3) {
    const triple = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    piece += BASE64[triple >> 18] + PAIRS[(triple >> 6) & 4095] + BASE64[triple & 63];
    if (piece.length >= 8192) {
      pieces.push(piece);
      piece = '';
    }
  }
  const left = length - i;
  if (left === 1) {
    const triple = bytes[i] << 16;
    piece += `${BASE64[(triple >> 18) & 63]}${BASE64[(triple >> 12) & 63]}==`;
  } else if (left === 2) {
    const triple = (bytes[i] << 16) | (bytes[i + 1] << 8);
    piece += `${BASE64[(triple >> 18) & 63]}${BASE64[(triple >> 12) & 63]}${BASE64[(triple >> 6) & 63]}=`;
  }
  if (piece) pieces.push(piece);
  return pieces.join('');
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/** A mono 16-bit WAV file around the given samples. */
export function encodeWav(samples: Int16Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, samples.length * 2, true);
  bytes.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.length * 2), 44);
  return bytes;
}

/** A WAV file ready to be put in the request body. */
export function wavBase64(samples: Int16Array, sampleRate: number): string {
  return toBase64(encodeWav(samples, sampleRate));
}
