/**
 * The recitation engine: a phrase of microphone audio in, its words out.
 *
 * This is the same seam the app already had - a phrase goes in, a transcript
 * comes back - but the model now runs on the phone instead of on a Worker. That
 * removes the reason the last attempt was slow: 200 KB of audio took 4.8
 * seconds to leave his phone, and the model had not even started.
 *
 * The recognition itself is Tilawi's open-source Quran engine (MIT code,
 * CC-BY-4.0 model): a FastConformer-CTC acoustic model and a decoder tuned to
 * the Quran, with a trust gate that answers "no match" rather than guessing.
 * The phone holds no key and sends nothing anywhere.
 */
import { createAsrSession, type AsrAssets, type AsrSession } from '@tilawi/quran-asr';
import {
  createOnnxRunner,
  ENGINE_UNAVAILABLE,
  engineAvailable,
  type EngineRuntime,
} from './onnx-runner.ts';

export type EngineAssets = AsrAssets & {
  /** Local file path of the ONNX model. */
  modelPath: string;
};

export type PhraseAudio = {
  samples: Int16Array;
  sampleRate: number;
};

export type EngineResult =
  | { ok: true; text: string; words: string[]; ms: number }
  | { ok: false; reason: 'engine' | 'empty' | 'no-speech' | 'failed'; detail: string };

export type RecitationEngine = {
  /** True once the model is loaded and ready. */
  readonly ready: boolean;
  /** Threads and provider the session was actually created with, once loaded. */
  readonly runtime: EngineRuntime | null;
  /** Loads the model and its data. Safe to call more than once. */
  prepare(): Promise<boolean>;
  transcribe(phrase: PhraseAudio): Promise<EngineResult>;
};

const MODEL_RATE = 16000;

/** Splits a transcript into bare words, the way the page compares them. */
function words(text: string): string[] {
  return text
    .split(/[\s\u060C\u061B\u061F.,:;!?()"'\-\u2013\u2014]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

/** Linear resampling to the model's rate; the microphone does not always obey. */
function toModelRate(samples: Int16Array, sampleRate: number): Float32Array {
  const ratio = sampleRate / MODEL_RATE;
  const length = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    const at = index * ratio;
    const low = Math.floor(at);
    const high = Math.min(samples.length - 1, low + 1);
    const mix = at - low;
    const value = (samples[low] * (1 - mix) + samples[high] * mix) / 32768;
    out[index] = value;
  }
  return out;
}

export function createRecitationEngine(loadAssets: () => Promise<EngineAssets>): RecitationEngine {
  let session: AsrSession | null = null;
  let loading: Promise<boolean> | null = null;
  let runtime: EngineRuntime | null = null;

  const prepare = (): Promise<boolean> => {
    if (session) return Promise.resolve(true);
    if (loading) return loading;
    loading = (async () => {
      if (!engineAvailable()) return false;
      try {
        const assets = await loadAssets();
        const runner = await createOnnxRunner(assets.modelPath);
        runtime = runner.runtime;
        session = createAsrSession(runner, {
          vocab: assets.vocab,
          quranCtcTokens: assets.quranCtcTokens,
          quran: assets.quran,
          blankId: assets.blankId,
        });
        return true;
      } catch {
        return false;
      } finally {
        loading = null;
      }
    })();
    return loading;
  };

  return {
    get ready() {
      return session !== null;
    },
    get runtime() {
      return runtime;
    },
    prepare,
    async transcribe(phrase: PhraseAudio): Promise<EngineResult> {
      if (phrase.samples.length === 0) {
        return { ok: false, reason: 'empty', detail: 'no samples' };
      }
      if (!(await prepare()) || !session) {
        return { ok: false, reason: 'engine', detail: ENGINE_UNAVAILABLE };
      }
      const began = Date.now();
      try {
        const audio = toModelRate(phrase.samples, phrase.sampleRate);
        const result = await session.transcribeRaw(audio);
        const text = typeof result.text === 'string' ? result.text : '';
        const heard = words(text);
        if (heard.length === 0) {
          return { ok: false, reason: 'no-speech', detail: 'nothing heard' };
        }
        return { ok: true, text, words: heard, ms: Date.now() - began };
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return { ok: false, reason: 'failed', detail };
      }
    },
  };
}
