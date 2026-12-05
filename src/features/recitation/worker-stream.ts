/**
 * The live socket to the Worker: audio in as it is spoken, words out as they are
 * recognised.
 *
 * The phone does no recognition at all here - it encodes the microphone to the
 * same 8-bit mu-law the phone networks use (one byte per sample, so a second of
 * audio is 16 KB), sends it in one-second chunks, and hands each partial
 * transcript to the session. The socket is opened only for a session and closed
 * when he stops.
 *
 * Nothing here decides anything: if the socket cannot open or drops, the caller
 * keeps the on-device engine, which is the path that always works.
 */
import { WORKER_URL } from './worker-engine.ts';

export const STREAM_CHUNK_SECONDS = 1;

export type WorkerStream = {
  /** Opens the socket. Resolves true once it is usable. */
  open(): Promise<boolean>;
  /** True while the socket is open. */
  readonly live: boolean;
  /** Bytes of audio actually sent on the socket. */
  readonly sentBytes: number;
  /**
   * Bytes of the last chunk that were not 0xFF, the value mu-law gives silence.
   *
   * A socket can carry a hundred kilobytes a second of pure silence and look
   * perfectly healthy: the rate is right, the bytes flow, and the model answers
   * with nothing. This is the number that tells the two apart.
   */
  readonly lastChunkVoiced: number;
  /** How many chunks have been sent, and the first eight bytes as hex. */
  readonly chunksSent: number;
  readonly headHex: string;
  /** Microphone samples, in the order they were heard. */
  push(samples: Int16Array, sampleRate: number): void;
  /** Ends the utterance and closes the socket. */
  close(): void;
};

export type StreamSocket = {
  send(data: ArrayBuffer | string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: (() => void) | null;
  binaryType?: string;
};

export type SocketFactory = (url: string) => StreamSocket;

/** mu-law encoding, the one byte per sample the socket carries. */
const MULAW = new Uint8Array(65536);
for (let index = 0; index < 65536; index += 1) {
  let sample = index > 32767 ? index - 65536 : index;
  const sign = sample < 0 ? 0x80 : 0;
  if (sample < 0) sample = -sample;
  if (sample > 32635) sample = 32635;
  sample += 0x84;
  let exponent = 7;
  for (let mask = 0x4000; (sample & mask) === 0 && exponent > 0; mask >>= 1) exponent -= 1;
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  MULAW[index] = ~(sign | (exponent << 4) | mantissa) & 0xff;
}

export function toMulaw(samples: Int16Array): Uint8Array {
  const out = new Uint8Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    out[index] = MULAW[samples[index] & 0xffff];
  }
  return out;
}

function words(text: string): string[] {
  return text
    .split(/[\s\u060C\u061B\u061F.,:;!?()"'\-\u2013\u2014]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

export function createWorkerStream(options: {
  onWords: (words: string[]) => void;
  /** The transcript exactly as the server sent it, for the readout. */
  onText?: (text: string) => void;
  onClose?: () => void;
  url?: string;
  socket?: SocketFactory;
}): WorkerStream {
  const url = options.url ?? WORKER_URL.replace(/^https/, 'wss') + '/ws';
  const openSocket =
    options.socket ??
    ((target: string) => new WebSocket(target) as unknown as StreamSocket);

  let socket: StreamSocket | null = null;
  let live = false;
  let pending: number[] = [];
  let sampleRate = 16000;
  let sentSamples = 0;
  /**
   * The hardware does not always deliver the rate that was asked for, and the
   * server has to be told the rate the bytes really are. The start message is
   * therefore sent with the first audio, when the real rate is known, instead of
   * at open time with a guess: a stream labelled 16 kHz that is really 48 kHz
   * plays back three times too slow and transcribes as nothing.
   */
  let started = false;
  let lastChunkVoiced = 0;
  let chunksSent = 0;
  let headHex = '';

  const flush = () => {
    if (!socket || !live) return;
    const chunk = toMulaw(Int16Array.from(pending));
    pending = [];
    chunksSent += 1;
    let voiced = 0;
    for (let index = 0; index < chunk.length; index += 1) {
      if (chunk[index] !== 0xff) voiced += 1;
    }
    lastChunkVoiced = voiced;
    if (!headHex && chunk.length > 0) {
      headHex = Array.from(chunk.subarray(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    sentSamples += chunk.length;
    socket.send(chunk.buffer as ArrayBuffer);
  };

  return {
    get live() {
      return live;
    },
    get sentBytes() {
      return sentSamples;
    },
    get lastChunkVoiced() {
      return lastChunkVoiced;
    },
    get chunksSent() {
      return chunksSent;
    },
    get headHex() {
      return headHex;
    },
    open() {
      return new Promise<boolean>((resolve) => {
        let settled = false;
        let handle: StreamSocket;
        try {
          handle = openSocket(url);
        } catch {
          resolve(false);
          return;
        }
        socket = handle;
        handle.binaryType = 'arraybuffer';
        const fail = () => {
          live = false;
          if (!settled) {
            settled = true;
            resolve(false);
          }
          options.onClose?.();
        };
        handle.onopen = () => {
          live = true;
          if (!settled) {
            settled = true;
            resolve(true);
          }
        };
        handle.onerror = fail;
        handle.onclose = fail;
        handle.onmessage = (event) => {
          if (typeof event.data !== 'string') return;
          let message: { type?: string; text?: string; error?: string };
          try {
            message = JSON.parse(event.data);
          } catch {
            return;
          }
          if (message?.type !== 'text' || message.error) return;
          options.onText?.(message.text ?? '');
          const heard = words(message.text ?? '');
          if (heard.length > 0) options.onWords(heard);
        };
        // A socket that never opens must not hold the session hostage.
        setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }, 1500);
      });
    },
    push(samples: Int16Array, rate: number) {
      sampleRate = rate || sampleRate;
      if (!live || !socket) return;
      if (!started) {
        started = true;
        socket.send(JSON.stringify({ type: 'start', sampleRate }));
      }
      for (let index = 0; index < samples.length; index += 1) pending.push(samples[index]);
      if (pending.length >= sampleRate * STREAM_CHUNK_SECONDS) flush();
    },
    close() {
      if (socket && live) {
        if (pending.length > 0) flush();
        try {
          socket.send(JSON.stringify({ type: 'end', id: 1, samples: sentSamples }));
        } catch {
          // The socket is already gone; nothing to end.
        }
      }
      live = false;
      pending = [];
      try {
        socket?.close();
      } catch {
        // Already closed.
      }
      socket = null;
    },
  };
}
