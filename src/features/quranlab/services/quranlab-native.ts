import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

/**
 * JS side of Quran Lab's TajweedFormer SDK (Android).
 *
 * The native module owns the recogniser and the microphone. `startQuranLabTake`
 * opens one take, `observeQuranLabChunks` delivers `chunk.decoded.text` as it is
 * recognised, and `finishQuranLabTake` returns the settled text of the whole
 * take. Nothing here judges the recitation: it only reports what was heard.
 *
 * The module is null on iOS, on the web and in builds without the native side,
 * so every call degrades to a no-op and the UI can hide itself.
 */

type Subscription = { remove(): void };

type QuranLabNative = {
  prefetch(): Promise<boolean>;
  modelInfo(): Promise<string>;
  start(): Promise<boolean>;
  finish(): Promise<string>;
  playSample(): Promise<string>;
  diagnose(): Promise<string>;
  calibration(): Promise<string>;
  reference(surah: number, ayah: number): Promise<string>;
  cancel(): boolean;
  reportRecited(surah: number, ayahFrom: number, ayahTo: number): boolean;
  reportChecks(rule: string, checked: number, flagged: number): boolean;
  addListener(
    event: 'onChunk' | 'onEvent' | 'onProgress',
    listener: (payload: Record<string, unknown>) => void,
  ): Subscription;
};

export type QuranLabModelInfo = {
  id: string;
  version: string;
  build: string;
  contexts: string[];
  defaultContext: string;
  chunkMs: number;
  backend: string;
  hasCalibration: boolean;
  hasReference: boolean;
  sampleClips: { name: string; kind: string; durationMs: number }[];
  microphoneSampleRate: number;
};

export type QuranLabChunk = {
  index: number;
  startMs: number;
  endMs: number;
  firstFrame: number;
  speech: boolean;
  /** `chunk.decoded.text`: what was heard so far in this chunk. */
  text: string;
  /** How many tokens of the chunk are settled; the rest may still change. */
  settled: number;
  isFinal: boolean;
  /** Words the SDK has heard in the whole take so far, split at the word bar. */
  wordCount: number;
  /** JSON array of `{ id, name, firstMs, lastMs, confidence }`. */
  tokens: string;
};

export type QuranLabEvent = {
  type:
    | 'speech_started'
    | 'speech_ended'
    | 'interrupted'
    | 'resumed'
    | 'backend_changed'
    | 'ended'
    | 'error'
    | 'unknown';
  atMs?: number;
  silenceMs?: number;
  backend?: string;
  fromChunk?: number;
  reason?: string;
  error?: string;
  fix?: string;
  message?: string;
};

export type QuranLabTakeResult = {
  text: string;
  settled: number;
  isFinal: boolean;
  /** The whole take's heads, keyed by name, for the app's own feedback engine. */
  heads: Record<string, QuranLabHead>;
};

/**
 * One head over the whole take: `frames` rows of `classes` numbers, row by row.
 * The CTC heads are log-probabilities over the 38 tokens; `attr_qalqalah` and
 * `gem` are probabilities per class. The engine is the only reader.
 */
export type QuranLabHead = {
  name: string;
  kind: string;
  frameMs: number;
  frames: number;
  classes: number;
  classNames: string[];
  values: number[];
};

/** The loaded model's calibration: the thresholds the engine reads, and its identity. */
export type QuranLabCalibration = {
  json: string;
  sha256: string;
  format: string;
  modelId: string;
  tokensSha256: string;
  defaultContext: string;
  defaultPreset: string;
  classes: string[];
  presets: string[];
  contexts: string[];
};

/** What one sample-clip run gives: the text it heard and the heads it read. */
export type QuranLabSampleResult = {
  text: string;
  heads: Record<string, QuranLabHead>;
  context: string;
  calibration: QuranLabCalibration | null;
};

const native: QuranLabNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<QuranLabNative>('QuranlabTajweed') : null;

/** Whether this build carries the Quran Lab SDK. */
export function quranLabAvailable(): boolean {
  return native !== null;
}

/**
 * Downloads and verifies the model (about 55 MB the first time). Called only
 * after the reader opens tasmi3 himself and accepts the disclosure shown
 * there (SEC-04/AUDIO-09) — never automatically at launch.
 */
export async function prefetchQuranLabModel(
  onProgress?: (done: number, total: number) => void,
): Promise<boolean> {
  if (!native) {
    return false;
  }
  const subscription = onProgress
    ? native.addListener('onProgress', (payload) => {
        onProgress(Number(payload.done), Number(payload.total));
      })
    : null;
  try {
    return await native.prefetch();
  } catch {
    return false;
  } finally {
    subscription?.remove();
  }
}

export async function quranLabModelInfo(): Promise<QuranLabModelInfo | null> {
  if (!native) {
    return null;
  }
  try {
    const raw = await native.modelInfo();
    return raw ? (JSON.parse(raw) as QuranLabModelInfo) : null;
  } catch {
    return null;
  }
}

/** Recognised chunks, as they come. Returns an unsubscribe function. */
export function observeQuranLabChunks(listener: (chunk: QuranLabChunk) => void): () => void {
  if (!native) {
    return () => undefined;
  }
  const subscription = native.addListener('onChunk', (payload) => {
    listener(payload as unknown as QuranLabChunk);
  });
  return () => subscription.remove();
}

/** Speech, backend and end-of-take events. Returns an unsubscribe function. */
export function observeQuranLabEvents(listener: (event: QuranLabEvent) => void): () => void {
  if (!native) {
    return () => undefined;
  }
  const subscription = native.addListener('onEvent', (payload) => {
    listener(payload as unknown as QuranLabEvent);
  });
  return () => subscription.remove();
}

/** Opens one take from the microphone. */
export async function startQuranLabTake(): Promise<boolean> {
  if (!native) {
    return false;
  }
  try {
    return await native.start();
  } catch {
    return false;
  }
}

/** Ends the take and returns the settled text of the whole take. */
export async function finishQuranLabTake(): Promise<QuranLabTakeResult | null> {
  if (!native) {
    return null;
  }
  try {
    const raw = await native.finish();
    return raw ? (JSON.parse(raw) as QuranLabTakeResult) : null;
  } catch {
    return null;
  }
}

export function cancelQuranLabTake(): void {
  try {
    native?.cancel();
  } catch {
    // Nothing open.
  }
}

/**
 * Plays the model's first sample clip with no microphone; returns what it heard
 * and the heads it read, for the step 7 proof and the live engine check.
 */
export async function playQuranLabSample(): Promise<QuranLabSampleResult | null> {
  if (!native) {
    return null;
  }
  try {
    const raw = await native.playSample();
    return raw ? (JSON.parse(raw) as QuranLabSampleResult) : null;
  } catch {
    return null;
  }
}

/** The loaded model's calibration, for the app's feedback engine. */
export async function quranLabCalibration(): Promise<QuranLabCalibration | null> {
  if (!native) {
    return null;
  }
  try {
    const raw = await native.calibration();
    return raw ? (JSON.parse(raw) as QuranLabCalibration) : null;
  } catch {
    return null;
  }
}

/** The expected units of one ayah, from the model's reference. */
export async function quranLabReferenceUnits(
  surah: number,
  ayah: number,
): Promise<number[] | null> {
  if (!native) {
    return null;
  }
  try {
    const raw = await native.reference(surah, ayah);
    const parsed = raw ? (JSON.parse(raw) as { units: number[] }) : null;
    return parsed?.units ?? null;
  } catch {
    return null;
  }
}

export async function quranLabDiagnose(): Promise<Record<string, unknown> | null> {
  if (!native) {
    return null;
  }
  try {
    const raw = await native.diagnose();
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * One search per take: reports the known ayah range of the take, whether or not
 * it was asked for. `from`/`to` are the ayahs the learner recited.
 */
export function reportQuranLabRecited(surah: number, ayahFrom: number, ayahTo: number): void {
  try {
    native?.reportRecited(surah, ayahFrom, ayahTo);
  } catch {
    // Reporting must never break a take.
  }
}

/** How many of the checks of one rule flagged something, for the portal. */
export function reportQuranLabChecks(rule: string, checked: number, flagged: number): void {
  try {
    native?.reportChecks(rule, checked, flagged);
  } catch {
    // Reporting must never break a take.
  }
}
