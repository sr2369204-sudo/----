/**
 * Sends one recording to the transcriber and compares the answer with the
 * words of the scope.
 *
 * The heavy work (speech to text) happens behind the Worker; the comparison
 * itself runs here, so a wrong transcript can never hide a mistake and the app
 * needs nothing but a text answer back.
 */
import { File } from 'expo-file-system';

import {
  alignChunk,
  splitTranscript,
  type ChunkCheck,
  type ExpectedWord,
} from '../align';
import { TASMI3_ENDPOINT, TASMI3_MOCK_TRANSCRIPT } from '../config';

/** Longest a check waits before it gives up and says so. */
const CHECK_TIMEOUT_MS = 90_000;

export class Tasmi3Error extends Error {
  constructor(message: string, readonly kind: 'offline' | 'busy' | 'refused' | 'server') {
    super(message);
    this.name = 'Tasmi3Error';
  }
}

export type TranscriptResult = {
  text: string;
  /** Size of the audio that was uploaded, for the panel's diagnostic line. */
  bytes: number;
  /** HTTP status of the upload, or "mock" when the fixed transcript is used. */
  status: string;
};

export async function transcribeRecording(fileUri: string): Promise<TranscriptResult> {
  if (TASMI3_MOCK_TRANSCRIPT !== null) {
    return { text: TASMI3_MOCK_TRANSCRIPT, bytes: 0, status: 'mock' };
  }
  if (!TASMI3_ENDPOINT) {
    throw new Tasmi3Error('التصحيح غير مفعّل في هذا الإصدار.', 'refused');
  }

  // The segment is read here and sent as base64 JSON. React Native's multipart
  // file parts go through the XHR bridge, and when that path fails it throws
  // the same "Network request failed" as a dead connection, which is how a
  // phone with working internet was told it had none.
  const file = new File(fileUri);
  const bytes = file.size ?? 0;
  const base64 = await file.base64();
  if (!base64) {
    throw new Tasmi3Error('المقطع فاضي. جرّب تقرا تاني.', 'refused');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(TASMI3_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ audio: base64 }),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => null)) as
      | { text?: string; error?: string }
      | null;
    if (!response.ok) {
      if (response.status === 429) {
        throw new Tasmi3Error('التصحيح مشغول دلوقتي. جرّب بعد شوية.', 'busy');
      }
      throw new Tasmi3Error(payload?.error ?? 'التصحيح مش متاح دلوقتي.', 'server');
    }
    const text = payload?.text?.trim() ?? '';
    if (!text) {
      throw new Tasmi3Error('مسمعتش حاجة في التسجيل. جرّب تاني وأنا سامع.', 'server');
    }
    return { text, bytes, status: String(response.status) };
  } catch (error) {
    if (error instanceof Tasmi3Error) {
      throw error;
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Tasmi3Error('التصحيح خد وقت طويل. جرّب تاني.', 'server');
    }
    // Ask the server whether it is there before blaming the connection: the
    // upload can fail for reasons that have nothing to do with the network.
    const reachable = await serverReachable();
    throw new Tasmi3Error(
      reachable
        ? 'السيرفر شغال بس المقطع مش اتبعت. جرّب تاني.'
        : 'مش قادر أوصل بسيرفر التصحيح. جرّب تاني بعد شوية.',
      reachable ? 'server' : 'offline',
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Whether the correction server answers at all right now. */
async function serverReachable(): Promise<boolean> {
  try {
    const response = await fetch(`${TASMI3_ENDPOINT}/health`, { method: 'GET' });
    return response.ok;
  } catch {
    return false;
  }
}

/** Transcribes one live segment and judges the words it covers. */
export async function checkRecitationChunk(
  fileUri: string,
  expected: ExpectedWord[],
  cursor: number,
): Promise<ChunkCheck> {
  const result = await transcribeRecording(fileUri);
  return alignChunk(expected, cursor, splitTranscript(result.text));
}
