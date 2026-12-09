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
      if (snapshot) {
        publish(
          withFileProgress(snapshot, {
            surahNumber,
            receivedBytes: progress.receivedBytes,
            expectedBytes: progress.expectedBytes,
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
