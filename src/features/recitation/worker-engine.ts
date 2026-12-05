/**
 * The recitation engine that runs on the Worker instead of on the phone.
 *
 * It is the same seam - a phrase of microphone audio in, its words out - so the
 * page painting, the position tracker and the phrase cutter are untouched by it.
 * The phone only has to encode the phrase and send it; the model runs on the
 * server, which measured far faster than his device.
 *
 * The on-device engine stays behind it: no connection, a refused request, a
 * timeout or a Worker that is out of allowance all fall back to the engine in
 * his hand, so a session never dies because the network did.
 */
import type { EngineResult, PhraseAudio, RecitationEngine } from './engine.ts';
import { encodeWav, toBase64 } from './wav.ts';

export const WORKER_URL = 'https://tasmi3-worker.mohamed-saeed.workers.dev';

/** How long a phrase may wait for the server before the phone takes it back. */
export const WORKER_TIMEOUT_MS = 6000;

export type WorkerFetch = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Splits a transcript into bare words, the same way the on-device engine does. */
function words(text: string): string[] {
  return text
    .split(/[\s\u060C\u061B\u061F.,:;!?()"'\-\u2013\u2014]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

export function createWorkerEngine(
  fallback: RecitationEngine,
  options: {
    url?: string;
    timeoutMs?: number;
    fetchImpl?: WorkerFetch;
  } = {},
): RecitationEngine {
  const url = options.url ?? WORKER_URL;
  const timeoutMs = options.timeoutMs ?? WORKER_TIMEOUT_MS;
  const send = options.fetchImpl ?? (globalThis.fetch as unknown as WorkerFetch);

  /** Phrases served by the server, and phrases the phone had to take back. */
  let served = 0;
  let fellBack = 0;

  async function askWorker(phrase: PhraseAudio): Promise<EngineResult> {
    const began = Date.now();
    const body = JSON.stringify({
      audio: toBase64(encodeWav(phrase.samples, phrase.sampleRate)),
    });
    const controller =
      typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
    try {
      const response = await send(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: controller?.signal,
      });
      if (!response.ok) {
        return { ok: false, reason: 'failed', detail: `worker ${response.status}` };
      }
      const payload = (await response.json()) as { text?: string; error?: string };
      if (payload?.error) {
        return { ok: false, reason: 'failed', detail: payload.error };
      }
      const text = typeof payload?.text === 'string' ? payload.text : '';
      const heard = words(text);
      if (heard.length === 0) return { ok: false, reason: 'no-speech', detail: 'nothing heard' };
      return { ok: true, text, words: heard, ms: Date.now() - began };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: 'failed', detail };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return {
    get ready() {
      return true;
    },
    get runtime() {
      return {
        threads: 0,
        provider: 'worker' as const,
        cores: 0,
        served,
        fellBack,
      };
    },
    async prepare() {
      return true;
    },
    async transcribe(phrase: PhraseAudio): Promise<EngineResult> {
      const answer = await askWorker(phrase);
      if (answer.ok) {
        served += 1;
        return answer;
      }
      fellBack += 1;
      return fallback.transcribe(phrase);
    },
  };
}
