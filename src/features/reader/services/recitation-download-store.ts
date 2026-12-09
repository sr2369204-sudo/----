import { friendlyError } from '@/features/errors/friendly-error';
import { downloadRecitationSurahs } from '@/features/reader/services/recitation-offline';
import {
  startSnapshot,
  withFileProgress,
  withFinished,
  withProgress,
  withSurahs,
  type RecitationDownloadSnapshot,
} from '@/features/reader/services/recitation-download-state';

/**
 * The one running recitation download. It belongs to the app, not to the
 * settings screen that started it, so closing that screen no longer throws the
 * progress away: the screen reads this snapshot again when it comes back, and
 * the download keeps going in between.
 */
let snapshot: RecitationDownloadSnapshot | null = null;
let cancelRequested = false;
/** Last bytes-and-time sample, so the screen can show a speed and a time left. */
let rateSample: { surahNumber: number; at: number; bytes: number; rate: number | null } | null = null;
/** How often the screen is told about new bytes. */
const PROGRESS_PUBLISH_INTERVAL_MS = 250;
let lastPublishAt = 0;

/**
 * Bytes per second, smoothed so the number does not jump with every callback.
 * A file that starts over resets the sample instead of reporting a negative
 * speed.
 */
function rateOf(surahNumber: number, bytes: number): number | null {
  const now = Date.now();
  if (!rateSample || rateSample.surahNumber !== surahNumber || bytes < rateSample.bytes) {
    rateSample = { surahNumber, at: now, bytes, rate: null };
    return null;
  }
  const elapsed = (now - rateSample.at) / 1000;
  if (elapsed < 0.5) {
    return rateSample.rate;
  }
  const instant = (bytes - rateSample.bytes) / elapsed;
  const smoothed = rateSample.rate === null ? instant : rateSample.rate * 0.6 + instant * 0.4;
  rateSample = { surahNumber, at: now, bytes, rate: smoothed };
  return smoothed;
}
const listeners = new Set<() => void>();

function publish(next: RecitationDownloadSnapshot): void {
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeRecitationDownload(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getRecitationDownloadSnapshot(): RecitationDownloadSnapshot | null {
  return snapshot;
}

/** Asks the running download to stop between files. */
export function cancelRecitationDownload(): void {
  cancelRequested = true;
}

/** True while a download is storing files, whichever screen is on top. */
export function isRecitationDownloadRunning(): boolean {
  return snapshot?.running ?? false;
}

/**
 * Stores the chosen surahs. Calling it again while one is running is ignored:
 * two downloads writing the same folder would only fight each other.
 */
export function startRecitationDownload(
  reciterId: number,
  reciterName: string,
  surahNumbers: readonly number[],
): void {
  if (snapshot?.running) {
    return;
  }
  cancelRequested = false;
  rateSample = null;
  lastPublishAt = 0;
  publish(startSnapshot(reciterId, reciterName, surahNumbers));
  void downloadRecitationSurahs(reciterId, [...surahNumbers], {
    onProgress: (progress) => {
      if (snapshot) {
        publish(withProgress(snapshot, progress));
      }
    },
    onSurahProgress: (surahs) => {
      if (snapshot) {
        publish(withSurahs(snapshot, surahs));
      }
    },
    onFileProgress: (surahNumber, progress) => {
      // The download reports every few kilobytes; redrawing the screen that
      // often is what made a fast download feel like a frozen phone.
      const now = Date.now();
      const finished = progress.expectedBytes > 0 && progress.receivedBytes >= progress.expectedBytes;
      if (!finished && now - lastPublishAt < PROGRESS_PUBLISH_INTERVAL_MS) {
        return;
      }
      lastPublishAt = now;
      if (snapshot) {
        publish(
          withFileProgress(snapshot, {
            surahNumber,
            receivedBytes: progress.receivedBytes,
            expectedBytes: progress.expectedBytes,
            bytesPerSecond: rateOf(surahNumber, progress.receivedBytes),
          }),
        );
      }
    },
    shouldCancel: () => cancelRequested,
  })
    .then(() => {
      if (snapshot?.running) {
        publish(withFinished(snapshot, null));
      }
    })
    .catch((error: unknown) => {
      if (snapshot?.running) {
        publish(withFinished(snapshot, friendlyError(error, 'تعذر تحميل التلاوة.')));
      }
    });
}
