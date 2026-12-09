import type { SurahDownloadState } from '@/features/reader/services/recitation-offline';
import { estimateTransfer } from './recitation-source.ts';

/**
 * One download as the settings screen shows it. The download itself outlives
 * that screen: leaving Settings while a surah is being stored must not lose the
 * percentage, the counts or which reciter is being stored, so the whole state
 * of a running download lives here rather than in the screen's own state.
 */
/** Bytes of the one file arriving right now, for a surah stored as a single recording. */
export type RecitationFileProgress = {
  surahNumber: number;
  receivedBytes: number;
  /** 0 when the server did not send a length, which leaves the file size unknown. */
  expectedBytes: number;
  /** Smoothed bytes per second, or null until two samples have arrived. */
  bytesPerSecond: number | null;
};

export type RecitationDownloadSnapshot = {
  reciterId: number;
  reciterName: string;
  done: number;
  total: number;
  surahs: Record<number, SurahDownloadState>;
  running: boolean;
  error: string | null;
  /** Null between files, and always null when a surah is many small ayat. */
  file: RecitationFileProgress | null;
};

export function startSnapshot(
  reciterId: number,
  reciterName: string,
  surahNumbers: readonly number[],
): RecitationDownloadSnapshot {
  const surahs: Record<number, SurahDownloadState> = {};
  for (const surahNumber of surahNumbers) {
    surahs[surahNumber] = { done: 0, total: 0, failed: 0 };
  }
  return { reciterId, reciterName, done: 0, total: 0, surahs, running: true, error: null, file: null };
}

export function withProgress(
  snapshot: RecitationDownloadSnapshot,
  progress: { done: number; total: number },
): RecitationDownloadSnapshot {
  return { ...snapshot, done: progress.done, total: progress.total };
}

export function withFileProgress(
  snapshot: RecitationDownloadSnapshot,
  file: RecitationFileProgress | null,
): RecitationDownloadSnapshot {
  return { ...snapshot, file };
}

export function withSurahs(
  snapshot: RecitationDownloadSnapshot,
  surahs: Record<number, SurahDownloadState>,
): RecitationDownloadSnapshot {
  return { ...snapshot, surahs };
}

export function withFinished(
  snapshot: RecitationDownloadSnapshot,
  error: string | null,
): RecitationDownloadSnapshot {
  return { ...snapshot, running: false, error, file: null };
}

/** The number the bar prints, or null while nothing has been counted yet. */
export function downloadPercentOf(snapshot: RecitationDownloadSnapshot | null): number | null {
  if (!snapshot || snapshot.total <= 0) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round((snapshot.done / snapshot.total) * 100)));
}

/** The line above the bar: which reciter, and how far. */
export function downloadSummaryLine(snapshot: RecitationDownloadSnapshot | null): string | null {
  if (!snapshot) {
    return null;
  }
  const name = snapshot.reciterName.trim();
  if (snapshot.total <= 0) {
    return name.length > 0 ? `جارٍ تحضير تحميل ${name}…` : 'جارٍ تحضير التحميل…';
  }
  return name.length > 0
    ? `${name}: ${snapshot.done} من ${snapshot.total}`
    : `${snapshot.done} من ${snapshot.total}`;
}

/** How far the file arriving right now has got, or null when nothing is counted. */
export function filePercentOf(file: RecitationFileProgress | null): number | null {
  if (!file || file.expectedBytes <= 0) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round((file.receivedBytes / file.expectedBytes) * 100)));
}

function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

/**
 * The progress that is actually meaningful for the download in hand. A whole
 * surah arrives as one file, so "0 من 1" would sit there for the whole
 * transfer; its own bytes are the real answer and they win when present.
 */
export function downloadPercent(
  snapshot: RecitationDownloadSnapshot | null,
): number | null {
  return filePercentOf(snapshot?.file ?? null) ?? downloadPercentOf(snapshot);
}

/** The bar's line for the download in hand, preferring the file's own numbers. */
export function downloadProgressLine(snapshot: RecitationDownloadSnapshot | null): string | null {
  if (!snapshot) {
    return null;
  }
  const name = snapshot.reciterName.trim();
  const file = snapshot.file;
  if (file) {
    const percent = filePercentOf(file);
    // A server that sends no length still gives us bytes, which is more than
    // "preparing" ever told anyone.
    const sizes =
      percent !== null && file.expectedBytes > 0
        ? `${megabytes(file.receivedBytes)} من ${megabytes(file.expectedBytes)} ميجابايت`
        : `${megabytes(file.receivedBytes)} ميجابايت`;
    const head = name.length > 0 ? `جارٍ تحميل ${name}…` : 'جارٍ التحميل…';
    const main = percent !== null ? `${head} ${percent}٪ (${sizes})` : `${head} ${sizes}`;
    // How fast it is going and how much longer it needs: on a slow line the
    // difference between "stuck" and "slow" is exactly these two numbers.
    const { rate, eta } = estimateTransfer(file.receivedBytes, file.expectedBytes, file.bytesPerSecond);
    return [main, rate, eta].filter((part): part is string => Boolean(part)).join(' • ');
  }
  return downloadSummaryLine(snapshot);
}
