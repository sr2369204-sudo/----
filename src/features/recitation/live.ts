/**
 * The live socket to the Worker: the microphone goes out while he recites.
 *
 * The measured wait was almost entirely his own uplink: 205 KB of WAV took 4.8
 * seconds to leave the phone, and only then did the model start. Sending the
 * audio as it arrives moves that upload into the time he is already speaking,
 * so when he pauses there is nothing left to send - only the model.
 *
 * It fails quietly. If the socket cannot be opened, or drops, the session falls
 * back to one request per phrase, which is slower but always works.
 */
import { splitTranscript } from './align.ts';
import { encodeMulaw } from './mulaw.ts';
import type { TranscriptionResult } from './recogniser.ts';

export type LiveOptions = {
  endpoint: string;
  sampleRate: number;
  /** A phrase is given up on after this long, so nothing stalls the loop. */
  timeoutMs: number;
};

const DEFAULT_OPTIONS: LiveOptions = {
  endpoint: 'https://tasmi3-worker.mohamed-saeed.workers.dev',
  sampleRate: 16000,
  timeoutMs: 20000,
};

type Waiter = {
  resolve: (result: TranscriptionResult) => void;
  timer: ReturnType<typeof setTimeout>;
  began: number;
  /** How many samples the phrase was, so a short answer can be refused. */
  requested: number;
};

export class LiveTranscriber {
  private readonly options: LiveOptions;
  private socket: WebSocket | null = null;
  private open = false;
  private closed = false;
  private waiters = new Map<number, Waiter>();
  private seq = 0;
  private sentSamples = 0;

  constructor(options: Partial<LiveOptions> = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  get ready(): boolean {
    return this.open;
  }

  /** The rate the microphone really delivers, so the Worker labels it right. */
  setSampleRate(rate: number): void {
    if (!rate) return;
    this.options.sampleRate = rate;
    if (this.open) this.post({ type: 'start', sampleRate: rate });
  }

  /** Starts connecting. Safe to call once per session. */
  connect(): void {
    if (this.socket || this.closed) return;
    try {
      const url = this.options.endpoint.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws';
      const socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
      this.socket = socket;
      socket.onopen = () => {
        this.open = true;
        this.post({ type: 'start', sampleRate: this.options.sampleRate });
      };
      socket.onclose = () => {
        this.open = false;
        this.failAll('network', 'socket closed');
      };
      socket.onerror = () => {
        this.open = false;
        this.failAll('network', 'socket error');
      };
      socket.onmessage = (event: WebSocketMessageEvent) => this.receive(event.data);
    } catch {
      this.socket = null;
      this.open = false;
    }
  }

  /**
   * Sends microphone samples that have just arrived. Never throws.
   *
   * The bytes go as base64 inside a text frame rather than a binary frame.
   * React Native's binary frame support differs between builds, and a frame
   * that arrives as the string "[object ArrayBuffer]" would cost a phrase with
   * nothing on screen to explain it. The 33% that base64 adds still leaves the
   * stream at about 21 KB a second against an uplink measured at 40.
   */
  send(samples: Int16Array): void {
    if (!this.open || !this.socket || samples.length === 0) return;
    this.sentSamples += samples.length;
    this.post({ type: 'audio', pcm: base64(encodeMulaw(samples)) });
  }

  /**
   * Asks for the last `samples` samples of what has been sent, which is exactly
   * the phrase that just ended.
   */
  transcribeLast(samples: number): Promise<TranscriptionResult> {
    if (!this.open || !this.socket) {
      return Promise.resolve({ ok: false, reason: 'network', detail: 'socket not open' });
    }
    const id = (this.seq += 1);
    const began = Date.now();
    return new Promise<TranscriptionResult>((resolve) => {
      const timer = setTimeout(() => {
        this.waiters.delete(id);
        resolve({ ok: false, reason: 'network', detail: 'timed out' });
      }, this.options.timeoutMs);
      this.waiters.set(id, { resolve, timer, began, requested: Math.max(0, Math.round(samples)) });
      this.post({ type: 'end', id, samples: Math.max(0, Math.round(samples)) });
    });
  }

  close(): void {
    this.closed = true;
    this.open = false;
    this.failAll('network', 'closed');
    try {
      this.socket?.close();
    } catch {
      // Already gone.
    }
    this.socket = null;
  }

  private post(message: unknown): void {
    try {
      this.socket?.send(JSON.stringify(message));
    } catch {
      // A send that fails means the socket is gone; the close handler reports it.
    }
  }

  private receive(data: unknown): void {
    if (typeof data !== 'string') return;
    let message: { type?: string; id?: number; text?: string; error?: string | null; samples?: number };
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message.type !== 'text') return;
    const id = typeof message.id === 'number' ? message.id : null;
    if (id === null) return;
    const waiter = this.waiters.get(id);
    if (!waiter) return;
    this.waiters.delete(id);
    clearTimeout(waiter.timer);
    const ms = Date.now() - waiter.began;
    // A phrase longer than the audio that reached the Worker is a phrase it
    // only heard part of. Its transcript would be missing the end, and a
    // missing end reads as a mistake on the page; the caller falls back to
    // sending the whole phrase instead.
    const got = typeof message.samples === 'number' ? message.samples : waiter.requested;
    if (got < waiter.requested * 0.9) {
      waiter.resolve({ ok: false, reason: 'network', detail: 'stream was behind' });
      return;
    }
    if (message.error) {
      const reason = message.error === 'daily allowance reached' ? 'busy' : 'rejected';
      waiter.resolve({ ok: false, reason, detail: message.error });
      return;
    }
    const text = typeof message.text === 'string' ? message.text : '';
    waiter.resolve({ ok: true, text, words: splitTranscript(text), ms, waitMs: ms });
  }

  private failAll(reason: 'network', detail: string): void {
    for (const [, waiter] of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve({ ok: false, reason, detail });
    }
    this.waiters.clear();
  }
}

function base64(bytes: Uint8Array): string {
  const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  let index = 0;
  for (; index + 2 < bytes.length; index += 3) {
    const triple = (bytes[index] << 16) | (bytes[index + 1] << 8) | bytes[index + 2];
    out += table[triple >> 18] + table[(triple >> 12) & 63] + table[(triple >> 6) & 63] + table[triple & 63];
  }
  const left = bytes.length - index;
  if (left === 1) {
    const triple = bytes[index] << 16;
    out += `${table[(triple >> 18) & 63]}${table[(triple >> 12) & 63]}==`;
  } else if (left === 2) {
    const triple = (bytes[index] << 16) | (bytes[index + 1] << 8);
    out += `${table[(triple >> 18) & 63]}${table[(triple >> 12) & 63]}${table[(triple >> 6) & 63]}=`;
  }
  return out;
}
