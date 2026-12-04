/**
 * Sends one recording to the transcriber and compares the answer with the
 * words of the scope.
 *
 * The heavy work (speech to text) happens behind the Worker; the comparison
 * itself runs here, so a wrong transcript can never hide a mistake and the app
 * needs nothing but a text answer back.
 */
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

export async function transcribeRecording(fileUri: string): Promise<string> {
  if (TASMI3_MOCK_TRANSCRIPT !== null) {
    return TASMI3_MOCK_TRANSCRIPT;
  }
  if (!TASMI3_ENDPOINT) {
    throw new Tasmi3Error('التصحيح غير مفعّل في هذا الإصدار.', 'refused');
  }

  const body = new FormData();
  // React Native uploads the file straight from disk: no base64 copy of the
  // take is ever held in memory.
  body.append('audio', {
    uri: fileUri,
    name: 'tasmi3.m4a',
    type: 'audio/mp4',
  } as unknown as Blob);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(TASMI3_ENDPOINT, {
      method: 'POST',
      body,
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
    return text;
  } catch (error) {
    if (error instanceof Tasmi3Error) {
      throw error;
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Tasmi3Error('التصحيح خد وقت طويل. جرّب تاني.', 'server');
    }
    // The upload can fail for reasons that have nothing to do with the
    // connection, so the line says what it knows instead of blaming the net.
    throw new Tasmi3Error('مش قادر أوصل بسيرفر التصحيح. جرّب تاني بعد شوية.', 'offline');
  } finally {
    clearTimeout(timer);
  }
}

/** Transcribes one live segment and judges the words it covers. */
export async function checkRecitationChunk(
  fileUri: string,
  expected: ExpectedWord[],
  cursor: number,
): Promise<ChunkCheck> {
  const transcript = await transcribeRecording(fileUri);
  return alignChunk(expected, cursor, splitTranscript(transcript));
}
