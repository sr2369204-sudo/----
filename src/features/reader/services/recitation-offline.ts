import { Directory, File, Paths } from 'expo-file-system';
import { createDownloadResumable } from 'expo-file-system/legacy';

import { friendlyError, NETWORK_ERROR_MESSAGE } from '@/features/errors/friendly-error';
import {
  trackDownloadProgress,
  type TrackDownloadProgress,
} from '@/features/reader/services/recitation-download-progress';
import { planChunks, probeRange, resolveSource } from '@/features/reader/services/recitation-source';
import { haramPrayerFileName } from '@/features/reader/services/haram-prayer-file';
import { preferMirror } from '../../quran/services/recitation-mirror.ts';
import type { AyahTimeSpan, RecitationTrack } from '@/features/quran/services/content-provider';
import {
  ContentUnavailableError,
  isFullSurahReciter,
  isHaramReciter,
  quranContentProvider,
} from '@/features/quran/services/content-provider';
import type { QuranSurahSummary } from '@/features/quran/types';

const RECITATION_DIRECTORY = 'recitations';

export type RecitationDownloadProgress = {
  done: number;
  total: number;
};

/** Live state of one surah while a download runs. */
export type SurahDownloadState = {
  done: number;
  total: number;
  failed: number;
};

function getDirectory(reciterId: number): Directory {
  const directory = new Directory(Paths.document, RECITATION_DIRECTORY, String(reciterId));
  directory.create({ idempotent: true, intermediates: true });
  return directory;
}

export function getOfflineTrackFile(reciterId: number, track: RecitationTrack): File {
  return new File(
    getDirectory(reciterId),
    `${track.surahNumber}-${track.ayahNumber}.mp3`,
  );
}

export function getOfflineTrackUri(reciterId: number, track: RecitationTrack): string | null {
  const file = getOfflineTrackFile(reciterId, track);
  return file.exists ? file.uri : null;
}

/**
 * The file one Haram prayer is stored in. Every ayah inside a prayer shares it:
 * the recording is one long file, not one file per ayah.
 */
export function getHaramPrayerFile(reciterId: number, url: string): File | null {
  const name = haramPrayerFileName(url);
  return name ? new File(getDirectory(reciterId), name) : null;
}

export function getHaramPrayerUri(reciterId: number, url: string): string | null {
  const file = getHaramPrayerFile(reciterId, url);
  return file && file.exists ? file.uri : null;
}

function getTimingFile(reciterId: number, surahNumber: number): File {
  return new File(getDirectory(reciterId), `${surahNumber}-0.timing.json`);
}

function readStoredAyahTimings(reciterId: number, surahNumber: number): AyahTimeSpan[] | null {
  try {
    const file = getTimingFile(reciterId, surahNumber);
    if (!file.exists) {
      return null;
    }
    const parsed: unknown = JSON.parse(file.textSync());
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as AyahTimeSpan[]) : null;
  } catch {
    return null;
  }
}

function storeAyahTimings(reciterId: number, surahNumber: number, spans: AyahTimeSpan[]): void {
  try {
    const file = getTimingFile(reciterId, surahNumber);
    if (!file.exists) {
      file.create();
    }
    file.write(JSON.stringify(spans));
  } catch {
    // The timings are re-fetched next time; nothing else depends on the copy.
  }
}

/**
 * Ayah spans of a whole-surah recording: the copy stored next to a downloaded
 * surah first, so the highlight works offline, then the source. Null when the
 * reciter has no timing data.
 */
export async function loadFullSurahAyahTimings(
  reciterId: number,
  surahNumber: number,
): Promise<AyahTimeSpan[] | null> {
  const stored = readStoredAyahTimings(reciterId, surahNumber);
  if (stored) {
    return stored;
  }
  const spans = await quranContentProvider.getFullSurahAyahTimings(reciterId, surahNumber);
  if (spans && getOfflineTrackFile(reciterId, { surahNumber, ayahNumber: 0, url: '' }).exists) {
    storeAyahTimings(reciterId, surahNumber, spans);
  }
  return spans;
}

/** Tracks are fetched this many at a time: faster, without flooding the source. */
const TRACK_CONCURRENCY = 3;
const TRACK_ATTEMPTS = 3;
const TRACK_RETRY_BACKOFF_MS = 600;

export type RecitationDownloadOptions = {
  onProgress?: (progress: RecitationDownloadProgress) => void;
  /** Reports the per-surah counts every time a track finishes or fails. */
  onSurahProgress?: (states: Record<number, SurahDownloadState>) => void;
  /** Bytes of the file currently arriving, so a big surah shows its own bar. */
  onFileProgress?: (surahNumber: number, progress: TrackDownloadProgress) => void;
  /** Checked between tracks; returning true stops the download cleanly. */
  shouldCancel?: () => boolean;
};

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Fetches one ayah recording into the reciter's folder, reporting how much of it
 * has arrived. Playing a track that is not on the device starts with this, so
 * the player can show a real percentage instead of an open-ended wait; the file
 * it leaves behind is the same one the offline download writes, so the ayah is
 * on the device from then on.
 *
 * A whole-surah recording is left to the stream: it is one large file, and
 * fetching it before playing would turn a tap into a long download. A window
 * inside a longer recording (a Haram prayer) is refused outright, since the
 * file is one prayer for many ayat and belongs to no single one of them.
 */
export async function downloadRecitationTrack(
  reciterId: number,
  track: RecitationTrack,
  options: { onProgress?: (progress: TrackDownloadProgress) => void } = {},
): Promise<{ uri: string; stored: boolean }> {
  if (isHaramReciter(reciterId) || track.startMs !== undefined) {
    throw new ContentUnavailableError(
      'invalid-data',
      'تسجيلات الحرم تُبثّ من الشبكة ولا تُحمَّل على الجهاز.',
    );
  }
  const file = getOfflineTrackFile(reciterId, track);
  if (file.exists) {
    return { uri: file.uri, stored: true };
  }
  const tempFile = new File(file.parentDirectory, `${file.name}.part`);
  try {
    if (tempFile.exists) {
      tempFile.delete();
    }
  } catch {
    // A leftover part file that cannot be removed is simply overwritten below.
  }
  const download = createDownloadResumable(track.url, tempFile.uri, {}, (data) => {
    options.onProgress?.(
      trackDownloadProgress(data.totalBytesWritten, data.totalBytesExpectedToWrite),
    );
  });
  const result = await download.downloadAsync();
  if (!result || result.status < 200 || result.status >= 300) {
    try {
      if (tempFile.exists) {
        tempFile.delete();
      }
    } catch {
      // Best-effort cleanup only.
    }
    throw new Error(`تعذر تحميل التلاوة (${result?.status ?? 0}).`);
  }
  await tempFile.move(file);
  options.onProgress?.(
    trackDownloadProgress(file.size ?? 0, file.size ?? 0),
  );
  return { uri: file.uri, stored: true };
}

/**
 * How long a single request may go without receiving a byte before it is
 * treated as dead. A whole-surah recording is twenty-odd megabytes, and a
 * transfer that stops moving must fail loudly instead of leaving the screen on
 * 0% forever.
 */
const STALL_TIMEOUT_MS = 60_000;
/** One piece of a large file: each piece is retried on its own, so a drop costs seconds. */
const CHUNK_ATTEMPTS = 4;
const CHUNK_RETRY_BACKOFF_MS = 800;
/**
 * Pieces fetched at once. A single connection to archive.org often runs well
 * under the phone's bandwidth, so three at a time turns a slow line into a
 * usable one; they are appended in order, so the file stays correct.
 */
const PARALLEL_CHUNKS = 3;

function deleteQuietly(file: File): void {
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cleanup only.
  }
}

/**
 * Fetches one URL into one file, giving up when no byte arrives for a minute.
 * The caller decides what to do next, which is what makes a piece of a big file
 * restartable without touching the pieces already stored.
 */
async function fetchInto(
  url: string,
  destination: File,
  headers: Record<string, string> | undefined,
  onBytes: (written: number, total: number) => void,
): Promise<void> {
  const controller = new AbortController();
  let lastByteAt = Date.now();
  const watchdog = setInterval(() => {
    if (Date.now() - lastByteAt >= STALL_TIMEOUT_MS) {
      controller.abort();
    }
  }, 5_000);
  try {
    await File.downloadFileAsync(url, destination, {
      headers,
      idempotent: true,
      signal: controller.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        lastByteAt = Date.now();
        onBytes(bytesWritten, totalBytes);
      },
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('توقف التحميل: لا تصل بيانات. تحقق من الاتصال.');
    }
    throw error;
  } finally {
    clearInterval(watchdog);
  }
}

/**
 * Stores a large file in byte ranges. Every piece that lands is appended to the
 * file being built, so a piece that fails is the only thing fetched again: on a
 * line that keeps dropping, a twenty-megabyte surah no longer starts over from
 * zero each time.
 */
async function downloadInChunks(
  url: string,
  tempFile: File,
  totalBytes: number,
  onProgress: (receivedBytes: number) => void,
): Promise<void> {
  const chunks = planChunks(totalBytes);
  const parts = new Map<number, File>();
  const written = new Map<number, number>();
  let received = 0;
  const report = (): void => {
    let arriving = 0;
    for (const value of written.values()) {
      arriving += value;
    }
    onProgress(Math.min(totalBytes, received + arriving));
  };
  const partFor = (index: number): File => {
    const existing = parts.get(index);
    if (existing) {
      return existing;
    }
    const part = new File(tempFile.parentDirectory, `${tempFile.name}.${index}`);
    parts.set(index, part);
    return part;
  };
  /** Fetches one piece, retrying it alone: the pieces already stored are kept. */
  const fetchChunk = async (index: number): Promise<void> => {
    const chunk = chunks[index];
    const expected = chunk.end - chunk.start + 1;
    const part = partFor(index);
    for (let attempt = 1; ; attempt += 1) {
      try {
        deleteQuietly(part);
        written.set(index, 0);
        await fetchInto(url, part, { Range: `bytes=${chunk.start}-${chunk.end}` }, (bytes) => {
          written.set(index, Math.min(bytes, expected));
          report();
        });
        if ((part.size ?? 0) !== expected) {
          throw new Error('وصل جزء من التلاوة ناقصاً.');
        }
        return;
      } catch (error) {
        deleteQuietly(part);
        written.delete(index);
        if (attempt >= CHUNK_ATTEMPTS) {
          throw error;
        }
        await delay(CHUNK_RETRY_BACKOFF_MS * attempt);
      }
    }
  };
  try {
    for (let windowStart = 0; windowStart < chunks.length; windowStart += PARALLEL_CHUNKS) {
      const window = chunks
        .map((_, index) => index)
        .slice(windowStart, windowStart + PARALLEL_CHUNKS);
      await Promise.all(window.map(fetchChunk));
      // Appended in order, so the file reads exactly like the original.
      for (const index of window) {
        const part = partFor(index);
        const bytes = await part.bytes();
        await tempFile.write(bytes, { append: true });
        received += bytes.byteLength;
        written.delete(index);
        deleteQuietly(part);
        report();
      }
    }
    if ((tempFile.size ?? 0) !== totalBytes) {
      throw new Error('وصلت التلاوة ناقصة. أعد المحاولة.');
    }
  } finally {
    for (const part of parts.values()) {
      deleteQuietly(part);
    }
  }
}

/** One file in a single request, retried a few times: for the small ones. */
async function downloadWhole(
  url: string,
  tempFile: File,
  onProgress?: (progress: TrackDownloadProgress) => void,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      deleteQuietly(tempFile);
      await fetchInto(url, tempFile, undefined, (written, total) => {
        onProgress?.(trackDownloadProgress(written, total > 0 ? total : written));
      });
      onProgress?.(trackDownloadProgress(tempFile.size ?? 0, tempFile.size ?? 0));
      return;
    } catch (error) {
      deleteQuietly(tempFile);
      if (attempt >= TRACK_ATTEMPTS) {
        throw error;
      }
      await delay(TRACK_RETRY_BACKOFF_MS * attempt);
    }
  }
}

async function downloadUrlToFile(
  url: string,
  file: File,
  onProgress?: (progress: TrackDownloadProgress) => void,
): Promise<void> {
  // Download to a temporary .part file first, so an interrupted download never
  // looks like a completed file.
  const tempFile = new File(file.parentDirectory, `${file.name}.part`);
  try {
    const source = await resolveSource(url);
    const probe = await probeRange(source.url);
    const totalBytes = probe.sizeBytes > 0 ? probe.sizeBytes : source.sizeBytes;
    if (probe.supportsRanges && totalBytes > 0) {
      deleteQuietly(tempFile);
      await downloadInChunks(source.url, tempFile, totalBytes, (received) =>
        onProgress?.(trackDownloadProgress(received, totalBytes)),
      );
    } else {
      await downloadWhole(source.url, tempFile, onProgress);
    }
    await tempFile.move(file);
  } catch (error) {
    deleteQuietly(tempFile);
    throw error;
  }
}

async function downloadTrack(
  reciterId: number,
  track: RecitationTrack,
  onProgress?: (progress: TrackDownloadProgress) => void,
): Promise<void> {
  const file = getOfflineTrackFile(reciterId, track);
  if (file.exists) {
    return;
  }
  await downloadUrlToFile(track.url, file, onProgress);
}

/**
 * Fetches one Haram prayer to the device and answers with the file it now
 * plays from. The prayers are the only recitation that has to come off the
 * network to be heard: every other reciter plays a file that is already on the
 * phone, and a prayer streamed straight into the player never started at all.
 * One copy serves every ayah inside that prayer.
 */
export async function downloadHaramPrayer(
  reciterId: number,
  url: string,
  onProgress?: (progress: TrackDownloadProgress) => void,
): Promise<string> {
  const file = getHaramPrayerFile(reciterId, url);
  if (!file) {
    throw new ContentUnavailableError(
      'invalid-data',
      'تعذر تجهيز تسجيل الحرم على الجهاز.',
    );
  }
  if (file.exists) {
    return file.uri;
  }
  await downloadUrlToFile(url, file, onProgress);
  return file.uri;
}

export async function downloadRecitationSurahs(
  reciterId: number,
  surahNumbers: number[],
  optionsOrProgress?: RecitationDownloadOptions | ((progress: RecitationDownloadProgress) => void),
): Promise<{ failed: number; cancelled: boolean }> {
  // A Haram prayer is one long file holding a few ayat; storing it once per
  // ayah would copy the same recording hundreds of times, so it streams.
  if (isHaramReciter(reciterId)) {
    throw new ContentUnavailableError(
      'invalid-data',
      'تسجيلات الحرم تُبثّ من الشبكة ولا تُحمَّل على الجهاز.',
    );
  }
  const options: RecitationDownloadOptions =
    typeof optionsOrProgress === 'function' ? { onProgress: optionsOrProgress } : optionsOrProgress ?? {};
  const tracks: RecitationTrack[] = [];
  const surahStates: Record<number, SurahDownloadState> = {};
  for (const surahNumber of surahNumbers) {
    surahStates[surahNumber] = { done: 0, total: 0, failed: 0 };
  }
  // A surah the reciter never recorded is skipped, not fatal: one missing
  // surah must not stop the rest of the selection from downloading.
  const unavailableSurahs: number[] = [];
  for (const surahNumber of surahNumbers) {
    if (options.shouldCancel?.()) {
      return { failed: 0, cancelled: true };
    }
    try {
      tracks.push(...(await quranContentProvider.getChapterRecitation(reciterId, surahNumber)));
    } catch (error) {
      if (error instanceof ContentUnavailableError && error.reason === 'invalid-data') {
        unavailableSurahs.push(surahNumber);
        surahStates[surahNumber] = { done: 0, total: 0, failed: 1 };
      } else {
        throw error;
      }
    }
  }
  const total = tracks.length;
  for (const track of tracks) {
    surahStates[track.surahNumber].total += 1;
  }
  const emitSurahs = (): void => {
    const copy: Record<number, SurahDownloadState> = {};
    for (const key of Object.keys(surahStates)) {
      copy[Number(key)] = { ...surahStates[Number(key)] };
    }
    options.onSurahProgress?.(copy);
  };
  let done = 0;
  let failed = 0;
  let cursor = 0;
  let firstError: unknown = null;
  options.onProgress?.({ done, total });
  emitSurahs();

  const worker = async (): Promise<void> => {
    for (;;) {
      if (options.shouldCancel?.()) {
        return;
      }
      const index = cursor;
      cursor += 1;
      if (index >= tracks.length) {
        return;
      }
      try {
        await downloadTrack(reciterId, tracks[index], (progress) =>
          options.onFileProgress?.(tracks[index].surahNumber, progress),
        );
        if (isFullSurahReciter(reciterId)) {
          // Keep the ayah timings with the file so the highlight works offline.
          await loadFullSurahAyahTimings(reciterId, tracks[index].surahNumber).catch(() => null);
        }
        done += 1;
        surahStates[tracks[index].surahNumber].done += 1;
        options.onProgress?.({ done, total });
        emitSurahs();
      } catch (error) {
        failed += 1;
        surahStates[tracks[index].surahNumber].failed += 1;
        emitSurahs();
        firstError ??= error;
      }
    }
  };
  await Promise.all(Array.from({ length: TRACK_CONCURRENCY }, worker));

  const cancelled = options.shouldCancel?.() ?? false;
  if ((failed > 0 || unavailableSurahs.length > 0) && !cancelled) {
    const problems: string[] = [];
    if (failed > 0) {
      problems.push(
        friendlyError(firstError, '') === NETWORK_ERROR_MESSAGE
          ? `${NETWORK_ERROR_MESSAGE} تعذر تحميل ${failed} مقطع، أعد المحاولة لاستكمال الباقي.`
          : `تعذر تحميل ${failed} مقطع. أعد المحاولة لاستكمال الباقي.`,
      );
    }
    if (unavailableSurahs.length > 0) {
      problems.push(
        unavailableSurahs.length === 1
          ? 'سورة واحدة غير متوفرة بصوت هذا القارئ؛ اختر قارئًا آخر لتحميلها.'
          : `${unavailableSurahs.length} سور غير متوفرة بصوت هذا القارئ؛ اختر قارئًا آخر لتحميلها.`,
      );
    }
    throw new Error(problems.join(' '));
  }
  return { failed: failed + unavailableSurahs.length, cancelled };
}

function listStoredNames(reciterId: number): Set<string> {
  const names = new Set<string>();
  try {
    for (const entry of getDirectory(reciterId).list()) {
      if (entry instanceof File) {
        names.add(entry.name);
      }
    }
  } catch {
    // An unreadable folder simply counts as empty.
  }
  return names;
}

export async function getRecitationSurahStatuses(
  reciterId: number,
  surahs: QuranSurahSummary[],
): Promise<Record<number, boolean>> {
  // One folder listing replaces thousands of per-track existence checks.
  const names = listStoredNames(reciterId);
  const statuses: Record<number, boolean> = {};
  for (const surah of surahs) {
    if (isFullSurahReciter(reciterId)) {
      statuses[surah.surahNumber] = names.has(`${surah.surahNumber}-0.mp3`);
      continue;
    }
    let complete = true;
    for (let ayahNumber = 1; ayahNumber <= surah.ayahCount; ayahNumber += 1) {
      if (!names.has(`${surah.surahNumber}-${ayahNumber}.mp3`)) {
        complete = false;
        break;
      }
    }
    statuses[surah.surahNumber] = complete;
  }
  return statuses;
}

/** Bytes the stored recitation of one reciter occupies on the device. */
export function getRecitationStoredBytes(reciterId: number): number {
  let bytes = 0;
  try {
    for (const entry of getDirectory(reciterId).list()) {
      // A Haram prayer is stored as the file it came as, which may be an ogg;
      // the card is about space on the device, not about one format.
      if (entry instanceof File && (entry.name.endsWith('.mp3') || entry.name.endsWith('.ogg'))) {
        bytes += entry.size ?? 0;
      }
    }
  } catch {
    // Unreadable folder counts as empty.
  }
  return bytes;
}

/** Removes every stored track of one reciter. Nothing else is affected. */
export function deleteRecitations(reciterId: number): void {
  try {
    for (const entry of getDirectory(reciterId).list()) {
      if (entry instanceof File) {
        entry.delete();
      }
    }
  } catch (error) {
    throw error instanceof Error ? error : new Error('تعذر حذف التلاوات المحمّلة.');
  }
}

export function resolveOfflineTracks(
  reciterId: number,
  tracks: RecitationTrack[],
): RecitationTrack[] {
  return tracks.map((track) => {
    // A Haram ayah plays a window inside a prayer, so its stored copy is the
    // prayer file every ayah in that recording shares.
    if (isHaramReciter(reciterId) || track.startMs !== undefined) {
      const prayer = getHaramPrayerUri(reciterId, track.url);
      return { ...track, url: prayer ?? preferMirror(track.url) };
    }
    return {
      ...track,
      url: getOfflineTrackUri(reciterId, track) ?? preferMirror(track.url),
    };
  });
}
