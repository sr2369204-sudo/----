/**
 * Overlapping windows over POST: the fast path that works.
 *
 * Every tick of new audio the last few seconds are sent to the Worker, which
 * transcribes them and answers in a few hundred milliseconds. The windows
 * overlap, so a word is heard more than once and a word cut by a window edge is
 * still whole in the next one.
 *
 * One rule keeps the lag from growing: a window is never sent while the previous
 * answer is still in flight. That tick is skipped, not queued, so the wait is
 * always one answer and never a backlog of them.
 */
import { WORKER_URL } from './worker-engine.ts';
import { encodeWav, toBase64 } from './wav.ts';

/** How much audio one window carries. */
export const WINDOW_SECONDS = 4.5;
/** How much new audio triggers the next window. */
export const TICK_SECONDS = 1;
/** Failed answers in a row before the session goes back to the phone. */
export const GIVE_UP_AFTER = 3;

export type WindowStream = {
  /** True once an answer has come back. */
  readonly live: boolean;
  /** Windows sent, and the words they brought. */
  readonly windows: number;
  readonly words: number;
  /** Milliseconds the last answer took. */
  readonly lastMs: number;
  /** Adds microphone audio; sends a window when there is enough new audio. */
  push(samples: Int16Array, sampleRate: number): void;
  /** Forgets the audio in hand, as when he stops. */
  close(): void;
};

type FetchLike = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

function words(text: string): string[] {
  return text
    .split(/[\s\u060C\u061B\u061F.,:;!?()"'\-\u2013\u2014]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

export function createWindowStream(options: {
  onWords: (words: string[]) => void;
  onText?: (text: string) => void;
  /** Called when the server has stopped answering: the session takes the phone. */
  onClose?: () => void;
  url?: string;
  fetchImpl?: FetchLike;
  windowSeconds?: number;
  tickSeconds?: number;
  timeoutMs?: number;
}): WindowStream {
  const url = options.url ?? WORKER_URL;
  const windowSeconds = options.windowSeconds ?? WINDOW_SECONDS;
  const tickSeconds = options.tickSeconds ?? TICK_SECONDS;
  const timeoutMs = options.timeoutMs ?? 5000;
  const send = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);

  let buffer = new Int16Array(0);
  let rate = 16000;
  let fresh = 0;
  let busy = false;
  let failures = 0;
  let live = false;
  let windows = 0;
  let heard = 0;
  let lastMs = 0;
  let closed = false;

  const append = (samples: Int16Array) => {
    const cap = Math.round(windowSeconds * rate) + samples.length;
    const next = new Int16Array(buffer.length + samples.length);
    next.set(buffer, 0);
    next.set(samples, buffer.length);
    buffer = next.length > cap ? next.subarray(next.length - cap) : next;
  };

  const tick = async () => {
    if (busy || closed) return;
    if (fresh < Math.round(tickSeconds * rate)) return;
    const window = buffer.slice();
    if (window.length < Math.round(0.5 * rate)) return;
    fresh = 0;
    busy = true;
    const began = Date.now();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const body = JSON.stringify({ audio: toBase64(encodeWav(window, rate)) });
      const response = await send(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: controller?.signal,
      });
      const payload = (await response.json()) as { text?: string; error?: string };
      if (!response.ok || payload?.error) throw new Error(payload?.error ?? `worker ${response.status}`);
      const text = typeof payload?.text === 'string' ? payload.text : '';
      const heardWords = words(text);
      windows += 1;
      lastMs = Date.now() - began;
      failures = 0;
      live = true;
      options.onText?.(text);
      if (heardWords.length > 0) {
        heard += heardWords.length;
        options.onWords(heardWords);
      }
    } catch {
      failures += 1;
      if (failures >= GIVE_UP_AFTER) {
        closed = true;
        options.onClose?.();
      }
    } finally {
      if (timer) clearTimeout(timer);
      busy = false;
    }
  };

  return {
    get live() {
      return live;
    },
    get windows() {
      return windows;
    },
    get words() {
      return heard;
    },
    get lastMs() {
      return lastMs;
    },
    push(samples: Int16Array, sampleRate: number) {
      if (closed) return;
      if (sampleRate > 0) rate = sampleRate;
      append(samples);
      fresh += samples.length;
      void tick();
    },
    close() {
      closed = true;
      buffer = new Int16Array(0);
      fresh = 0;
    },
  };
}
