import type { SurahDownloadState } from '@/features/reader/services/recitation-offline';

/**
 * One download as the settings screen shows it. The download itself outlives
 * that screen: leaving Settings while a surah is being stored must not lose the
 * percentage, the counts or which reciter is being stored, so the whole state
 * of a running download lives here rather than in the screen's own state.
 */
export type RecitationDownloadSnapshot = {
  reciterId: number;
  reciterName: string;
  done: number;
  total: number;
  surahs: Record<number, SurahDownloadState>;
  running: boolean;
  error: string | null;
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
  return { reciterId, reciterName, done: 0, total: 0, surahs, running: true, error: null };
}

export function withProgress(
  snapshot: RecitationDownloadSnapshot,
  progress: { done: number; total: number },
): RecitationDownloadSnapshot {
  return { ...snapshot, done: progress.done, total: progress.total };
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
  return { ...snapshot, running: false, error };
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
