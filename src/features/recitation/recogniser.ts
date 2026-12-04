/**
 * Sends one phrase to the transcription Worker and hands back its words.
 *
 * The Worker holds the model; the app holds no key. A phrase is a WAV of a few
 * seconds, sent as base64 JSON - React Native's multipart file parts depend on
 * the XHR bridge, and a failure there is indistinguishable from a dead network,
 * which is exactly how the first attempt wasted an evening.
 */
import { splitTranscript } from './align.ts';
import type { Phrase } from './phrase.ts';
import { wavBase64 } from './wav.ts';

export const TRANSCRIPTION_ENDPOINT = 'https://tasmi3-worker.mohamed-saeed.workers.dev';

export type TranscriptionResult =
  | { ok: true; text: string; words: string[]; ms: number }
  | { ok: false; reason: 'busy' | 'network' | 'rejected' | 'empty'; detail: string };

export type RecogniserOptions = {
  endpoint: string;
  /** Requests longer than this are abandoned so a phrase never stalls the loop. */
  timeoutMs: number;
};

export const DEFAULT_RECOGNISER_OPTIONS: RecogniserOptions = {
  endpoint: TRANSCRIPTION_ENDPOINT,
  timeoutMs: 20000,
};

export class RecitationRecogniser {
  private readonly options: RecogniserOptions;

  constructor(options: Partial<RecogniserOptions> = {}) {
    this.options = { ...DEFAULT_RECOGNISER_OPTIONS, ...options };
  }

  /** One phrase in, its words out. Never throws. */
  async transcribe(phrase: Phrase): Promise<TranscriptionResult> {
    if (phrase.samples.length === 0) {
      return { ok: false, reason: 'empty', detail: 'no samples' };
    }
    const body = JSON.stringify({ audio: wavBase64(phrase.samples, phrase.sampleRate) });
    const began = Date.now();
    const controller = typeof AbortController === 'undefined' ? null : new AbortController();
    const timer = controller
      ? setTimeout(() => controller.abort(), this.options.timeoutMs)
      : null;
    try {
      const response = await fetch(this.options.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: controller ? controller.signal : undefined,
      });
      const ms = Date.now() - began;
      if (response.status === 429) {
        return { ok: false, reason: 'busy', detail: 'daily allowance reached' };
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        return { ok: false, reason: 'rejected', detail: `HTTP ${response.status} ${detail.slice(0, 120)}` };
      }
      const payload = (await response.json()) as { text?: string };
      const text = typeof payload.text === 'string' ? payload.text : '';
      return { ok: true, text, words: splitTranscript(text), ms };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const aborted = controller !== null && controller.signal.aborted;
      return { ok: false, reason: aborted ? 'network' : 'network', detail };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** True when the Worker answers at all, so a failure can be named honestly. */
  async reachable(): Promise<boolean> {
    try {
      const response = await fetch(this.options.endpoint.replace(/\/$/, '') + '/health', {
        method: 'GET',
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
