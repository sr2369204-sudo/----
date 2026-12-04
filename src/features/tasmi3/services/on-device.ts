/**
 * Listening to the recitation on the phone itself.
 *
 * The speech model runs on the device, so nothing is uploaded, there is no
 * account and no daily quota, and a wrong word is marked a second or two after
 * it is said instead of after a recording is sent somewhere.
 *
 * Two files are needed once, both downloaded on first use and kept in the app's
 * own folder afterwards: the speech model (about 78 MB) and the voice-activity
 * model (about 2 MB) that decides where a phrase starts and ends.
 */
import { Directory, File, Paths } from 'expo-file-system';
import {
  initWhisper,
  initWhisperVad,
  type WhisperContext,
  type WhisperVadContext,
} from 'whisper.rn';
import {
  RealtimeTranscriber,
  RingBufferVad,
  type RealtimeTranscribeEvent,
} from 'whisper.rn/realtime-transcription';
import { AudioPcmStreamAdapter } from 'whisper.rn/realtime-transcription/adapters/AudioPcmStreamAdapter';

/** Where the two model files live, inside the app's document folder. */
const FOLDER = 'tasmi3-models';
const SPEECH_MODEL = 'ggml-base-q8_0.bin';
const VAD_MODEL = 'ggml-silero-v6.2.0.bin';
const SPEECH_URL =
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q8_0.bin';
const VAD_URL =
  'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin';

/** A short hint that tells the model the domain, never the expected text. */
const PROMPT = 'تلاوة القرآن الكريم برواية حفص عن عاصم';

export type ListeningHandlers = {
  /** Text heard so far; `final` is true when the phrase has ended. */
  onText: (text: string, final: boolean) => void;
  /** Something went wrong with the microphone or the model. */
  onError: (message: string) => void;
};

let speechContext: WhisperContext | null = null;
let vadContext: WhisperVadContext | null = null;
let transcriber: RealtimeTranscriber | null = null;
let loading: Promise<void> | null = null;

function modelsDirectory(): Directory {
  const directory = new Directory(Paths.document, FOLDER);
  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }
  return directory;
}

/** Whether both model files are already on the phone. */
export function modelsReady(): boolean {
  const directory = modelsDirectory();
  return (
    new File(directory, SPEECH_MODEL).exists && new File(directory, VAD_MODEL).exists
  );
}

async function download(url: string, name: string): Promise<string> {
  const directory = modelsDirectory();
  const target = new File(directory, name);
  if (target.exists) {
    return target.uri;
  }
  const downloaded = await File.downloadFileAsync(url, directory);
  // The download lands under its own name; keep the name the code looks for.
  if (downloaded.uri !== target.uri) {
    await downloaded.move(target);
  }
  return target.uri;
}

/**
 * Makes sure both models are on the phone and loaded.
 *
 * `onDownload` runs once, before the first download, so the panel can say that
 * a one-time download is happening instead of looking frozen.
 */
export async function prepareEngine(onDownload?: () => void): Promise<void> {
  if (speechContext && vadContext) {
    return;
  }
  if (loading) {
    return loading;
  }
  loading = (async () => {
    if (!modelsReady()) {
      onDownload?.();
      await download(SPEECH_URL, SPEECH_MODEL);
      await download(VAD_URL, VAD_MODEL);
    }
    const directory = modelsDirectory();
    if (!speechContext) {
      speechContext = await initWhisper({
        filePath: new File(directory, SPEECH_MODEL).uri,
        useGpu: true,
      });
    }
    if (!vadContext) {
      vadContext = await initWhisperVad({
        filePath: new File(directory, VAD_MODEL).uri,
      });
    }
  })()
    .catch((error) => {
      // A failed download must be retryable: drop the half-loaded state.
      speechContext = null;
      vadContext = null;
      throw error;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/**
 * Starts listening. Audio is captured as raw PCM at 16 kHz and cut at pauses by
 * the voice-activity model, so each phrase is transcribed as soon as he stops
 * speaking it.
 */
export async function startListening(handlers: ListeningHandlers): Promise<void> {
  await prepareEngine();
  if (!speechContext) {
    throw new Error('نموذج السمع مش جاهز.');
  }
  const stream = new AudioPcmStreamAdapter();
  transcriber = new RealtimeTranscriber(
    {
      whisperContext: speechContext,
      // The voice-activity model decides where one phrase ends and the next
      // begins, so a phrase is transcribed the moment he pauses.
      vadContext: vadContext ? new RingBufferVad(vadContext) : undefined,
      audioStream: stream,
    },
    {
      // A phrase longer than this is cut anyway, so one long breath cannot
      // swallow the rest of the page.
      audioSliceSec: 12,
      audioMinSec: 1,
      transcribeOptions: {
        language: 'ar',
        maxThreads: 4,
        translate: false,
        // The draft pass can be cheaper than the final one.
        temperature: 0,
      },
      initialPrompt: PROMPT,
      promptPreviousSlices: false,
    },
    {
      onTranscribe: (event: RealtimeTranscribeEvent) => {
        const text = event.data?.result?.trim();
        if (!text) {
          return;
        }
        handlers.onText(text, event.type === 'end');
      },
      onError: (message: string) => handlers.onError(message),
    },
  );
  await transcriber.start();
}

/** Stops listening and releases the microphone. */
export async function stopListening(): Promise<void> {
  const active = transcriber;
  transcriber = null;
  if (active) {
    await active.stop().catch(() => undefined);
  }
}
