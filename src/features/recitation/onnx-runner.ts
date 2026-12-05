/**
 * The onnxruntime seam for the Tilawi recitation engine.
 *
 * The model is a FastConformer-CTC graph with the preprocessor inside: it takes
 * raw 16 kHz mono float32 PCM and gives back `[1, T, vocab]` log-probabilities.
 * Nothing else is needed on the phone - no mel filterbank, no server, no key.
 *
 * onnxruntime is imported lazily and guarded: if the native package is not in
 * the build, `NativeModules.Onnxruntime` is null and the module factory throws,
 * which Metro reports as a fatal blank screen. A missing engine has to be a
 * normal, caught error instead.
 */
import { NativeModules } from 'react-native';
import type { SessionOutput, SessionRunner } from '@tilawi/quran-asr';
import {
  createSession,
  deviceCores,
  type EngineRuntime,
  type SessionFactory,
} from './session-options.ts';

export type { EngineRuntime } from './session-options.ts';

export const ENGINE_UNAVAILABLE = 'asr_engine_unavailable';

/** True when this build carries the native onnxruntime module. */
export function engineAvailable(): boolean {
  return NativeModules.Onnxruntime != null;
}

export async function createOnnxRunner(
  modelPath: string,
): Promise<SessionRunner & { runtime: EngineRuntime }> {
  if (!engineAvailable()) throw new Error(ENGINE_UNAVAILABLE);
  const { InferenceSession, Tensor } = await import('onnxruntime-react-native');
  const { session, runtime } = await createSession(
    InferenceSession as unknown as SessionFactory,
    modelPath,
    deviceCores(),
  );

  // Tensor names by role, with an index fallback, so an export that renames
  // them does not need a code change.
  const handle = session as { inputNames: string[]; outputNames: string[]; run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array; dims: number[] }>> };
  const audioName =
    handle.inputNames.find((name) => /audio|signal|input/i.test(name)) ?? handle.inputNames[0];
  const lengthName = handle.inputNames.find((name) => /len/i.test(name)) ?? handle.inputNames[1];
  const outputName = handle.outputNames[0];

  const runner: SessionRunner & { runtime: EngineRuntime } = {
    runtime,
    async run(audio: Float32Array): Promise<SessionOutput> {
      const results = await handle.run({
        [audioName]: new Tensor('float32', audio, [1, audio.length]),
        [lengthName]: new Tensor('int64', BigInt64Array.from([BigInt(audio.length)]), [1]),
      });
      const out = results[outputName];
      const dims = out.dims;
      return {
        logprobs: out.data as Float32Array,
        timeSteps: Number(dims[dims.length - 2]),
        vocabSize: Number(dims[dims.length - 1]),
      };
    },
  };
  return runner;
}
