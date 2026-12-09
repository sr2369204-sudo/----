import {
  ContentUnavailableError,
  hasAyahTimings,
  isFullSurahReciter,
  isHaramReciter,
  quranContentProvider,
  type AyahTimeSpan,
  type RecitationTrack,
} from '@/features/quran/services/content-provider';
import { loadHaramSurah } from '@/features/quran/services/haram-word-timings';
import { HARAM_COVERED_SURAHS } from '@/features/quran/services/haram-word-timings';
import { BUNDLED_SURAH_DIRECTORY } from '@/features/quran/data/bundled-surah-directory';
import {
  getOfflineTrackFile,
  loadFullSurahAyahTimings,
} from '@/features/reader/services/recitation-offline';

/**
 * A user-chosen playback range. Ranges are resolved into an ordered list of
 * ayah recordings from the source reciter before playback starts.
 */
export type RecitationScope =
  | { type: 'ayah'; surahNumber: number; ayahNumber: number }
  | { type: 'ayahRange'; surahNumber: number; fromAyah: number; toAyah: number }
  | { type: 'surah'; surahNumber: number }
  | { type: 'juz'; juzNumber: number }
  | { type: 'pageRange'; fromPage: number; toPage: number };

export type RecitationQueue = {
  scope: RecitationScope;
  /** Short Arabic description of the range, shown in the mini player. */
  label: string;
  tracks: RecitationTrack[];
  /**
   * Set when the queue plays a slice of one whole-surah file: the player jumps
   * to `startMs` and stops at `endMs` (the end of the chosen ayah or ayahs).
   */
  seek?: { startMs: number; endMs: number };
};

/**
 * The part of a whole-surah recording that holds ayahs `fromAyah..toAyah`, or
 * null when the timings do not cover them.
 */
export function seekWindowFor(
  spans: AyahTimeSpan[] | null,
  fromAyah: number,
  toAyah: number,
): { startMs: number; endMs: number } | null {
  if (!spans) {
    return null;
  }
  const first = spans.find((span) => span.ayahNumber === fromAyah);
  const last = spans.find((span) => span.ayahNumber === toAyah);
  if (!first || !last || last.endMs <= first.startMs) {
    return null;
  }
  return { startMs: first.startMs, endMs: last.endMs };
}

export const AYAH_REPEAT_COUNTS = [1, 2, 3, 5, 10] as const;
export const MAX_REPEATED_PLAYLIST_TRACKS = 4096;

export function getAvailableAyahRepeatCounts(trackCount: number): number[] {
  return AYAH_REPEAT_COUNTS.filter(
    (count) => count === 1 || trackCount * count <= MAX_REPEATED_PLAYLIST_TRACKS,
  );
}

export function resolveAyahRepeatCount(
  tracks: RecitationTrack[],
  requestedCount: number,
): number {
  if (tracks.length === 0 || tracks.some((track) => track.ayahNumber <= 0)) {
    return 1;
  }
  const availableCounts = getAvailableAyahRepeatCounts(tracks.length);
  const eligibleCounts = availableCounts.filter((count) => count <= requestedCount);
  return eligibleCounts[eligibleCounts.length - 1] ?? 1;
}

export function describeRecitationScope(scope: RecitationScope): string {
  switch (scope.type) {
    case 'ayah':
      return `الآية ${scope.surahNumber}:${scope.ayahNumber}`;
    case 'ayahRange':
      return scope.fromAyah === scope.toAyah
        ? `الآية ${scope.surahNumber}:${scope.fromAyah}`
        : `الآيات ${scope.surahNumber}:${scope.fromAyah}–${scope.toAyah}`;
    case 'surah':
      return `سورة ${scope.surahNumber}`;
    case 'juz':
      return `الجزء ${scope.juzNumber}`;
    case 'pageRange':
      return scope.fromPage === scope.toPage
        ? `صفحة ${scope.fromPage}`
        : `صفحات ${scope.fromPage}–${scope.toPage}`;
  }
}

/**
 * Tracks read straight from the downloaded files, with no network call. Returns
 * null unless every wanted ayah (or, for whole-surah reciters, the surah file)
 * is stored, so a partly downloaded surah still goes through the online path.
 */
function offlineTracksFor(
  reciterId: number,
  wanted: { surahNumber: number; ayahNumber: number }[],
): RecitationTrack[] | null {
  try {
    const tracks: RecitationTrack[] = [];
    for (const item of wanted) {
      const ayahNumber = isFullSurahReciter(reciterId) ? 0 : item.ayahNumber;
      const probe = { surahNumber: item.surahNumber, ayahNumber, url: '' };
      const file = getOfflineTrackFile(reciterId, probe);
      if (!file.exists) {
        return null;
      }
      if (isFullSurahReciter(reciterId) && tracks.some((track) => track.surahNumber === item.surahNumber)) {
        continue;
      }
      tracks.push({ surahNumber: item.surahNumber, ayahNumber, url: file.uri });
    }
    return tracks;
  } catch {
    return null;
  }
}

/** Resolves an ordered ayah key list into playable recordings for one reciter. */
export async function resolveVerseKeyTracks(
  reciterId: number,
  verseKeys: string[],
): Promise<RecitationTrack[]> {
  const wanted: { surahNumber: number; ayahNumber: number }[] = [];
  const seen = new Set<string>();
  for (const verseKey of verseKeys) {
    if (seen.has(verseKey)) {
      continue;
    }
    seen.add(verseKey);
    const [rawSurah, rawAyah] = verseKey.split(':');
    wanted.push({ surahNumber: Number(rawSurah), ayahNumber: Number(rawAyah) });
  }
  if (wanted.length === 0) {
    throw new ContentUnavailableError('invalid-data', 'لا توجد آيات في النطاق المحدد.');
  }

  const stored = offlineTracksFor(reciterId, wanted);
  if (stored) {
    return stored;
  }

  const chapters = [...new Set(wanted.map((item) => item.surahNumber))];
  if (isFullSurahReciter(reciterId)) {
    const chapterTracks = await Promise.all(
      chapters.map((chapter) => quranContentProvider.getChapterRecitation(reciterId, chapter)),
    );
    return chapterTracks.flat();
  }
  const chapterTracks = await Promise.all(
    chapters.map((chapter) => quranContentProvider.getChapterRecitation(reciterId, chapter)),
  );
  const urlByVerseKey = new Map<string, string>();
  for (const track of chapterTracks.flat()) {
    urlByVerseKey.set(`${track.surahNumber}:${track.ayahNumber}`, track.url);
  }

  return wanted.map((item) => {
    const url = urlByVerseKey.get(`${item.surahNumber}:${item.ayahNumber}`);
    if (!url) {
      throw new ContentUnavailableError(
        'invalid-data',
        `لا يتوفر تسجيل صوتي للآية ${item.ayahNumber} من سورة ${item.surahNumber}.`,
      );
    }
    return { surahNumber: item.surahNumber, ayahNumber: item.ayahNumber, url };
  });
}

export type RecitationQueueOptions = {
  /**
   * Verse keys of a Mushaf page read from the pages stored on the device. When
   * given, a page range is resolved from it first, so playing the page on screen
   * needs no connection once its recitation is downloaded.
   */
  pageVerseKeys?: (pageNumber: number) => Promise<string[]>;
};

export async function buildRecitationQueue(
  reciterId: number,
  scope: RecitationScope,
  options: RecitationQueueOptions = {},
): Promise<RecitationQueue> {
  const label = describeRecitationScope(scope);

  // The Haram prayers hold an ayah here and there rather than whole surahs, so
  // every ayah is a window inside its own file and the queue is the ayat of
  // the range the recordings carry, in order.
  if (isHaramReciter(reciterId)) {
    return buildHaramQueue(scope, label, options);
  }

  // A whole-surah recording with ayah timings plays any range inside it by
  // starting the surah file at the range's first ayah and stopping at its
  // last, so every scope except a whole surah goes through that path.
  if (
    isFullSurahReciter(reciterId) &&
    hasAyahTimings(reciterId) &&
    scope.type !== 'surah'
  ) {
    return buildWholeSurahSlice(reciterId, scope, label, options);
  }

  if (scope.type === 'ayah') {
    // A downloaded surah plays with no connection: no lookup is needed.
    const stored = offlineTracksFor(reciterId, [
      { surahNumber: scope.surahNumber, ayahNumber: scope.ayahNumber },
    ]);
    if (stored) {
      return {
        scope,
        label,
        tracks: stored.map((track) => ({ ...track, ayahNumber: scope.ayahNumber })),
      };
    }
    const url = await quranContentProvider.getAyahAudioUrl(
      reciterId,
      scope.surahNumber,
      scope.ayahNumber,
    );
    return {
      scope,
      label,
      tracks: [
        { surahNumber: scope.surahNumber, ayahNumber: scope.ayahNumber, url },
      ],
    };
  }

  if (scope.type === 'surah') {
    const surah = BUNDLED_SURAH_DIRECTORY.surahs.find((entry) => entry.surahNumber === scope.surahNumber);
    const stored = surah
      ? offlineTracksFor(
          reciterId,
          Array.from({ length: isFullSurahReciter(reciterId) ? 1 : surah.ayahCount }, (_, index) => ({
            surahNumber: scope.surahNumber,
            ayahNumber: index + 1,
          })),
        )
      : null;
    if (stored) {
      return { scope, label, tracks: stored };
    }
    return {
      scope,
      label,
      tracks: await quranContentProvider.getChapterRecitation(reciterId, scope.surahNumber),
    };
  }

  if (scope.type === 'ayahRange') {
    const verseKeys: string[] = [];
    for (let ayahNumber = scope.fromAyah; ayahNumber <= scope.toAyah; ayahNumber += 1) {
      verseKeys.push(`${scope.surahNumber}:${ayahNumber}`);
    }
    return { scope, label, tracks: await resolveVerseKeyTracks(reciterId, verseKeys) };
  }

  if (scope.type === 'juz') {
    const verseKeys = await quranContentProvider.getVerseKeysForJuz(scope.juzNumber);
    return { scope, label, tracks: await resolveVerseKeyTracks(reciterId, verseKeys) };
  }

  const verseKeys = await verseKeysForScope(scope, options);
  return {
    scope,
    label,
    tracks: await resolveVerseKeyTracks(reciterId, verseKeys),
  };
}

/** Every ayah key of a scope, in reading order. */
async function verseKeysForScope(
  scope: Exclude<RecitationScope, { type: 'surah' }>,
  options: RecitationQueueOptions,
): Promise<string[]> {
  if (scope.type === 'ayah') {
    return [`${scope.surahNumber}:${scope.ayahNumber}`];
  }
  if (scope.type === 'ayahRange') {
    const keys: string[] = [];
    for (let ayahNumber = scope.fromAyah; ayahNumber <= scope.toAyah; ayahNumber += 1) {
      keys.push(`${scope.surahNumber}:${ayahNumber}`);
    }
    return keys;
  }
  if (scope.type === 'juz') {
    return quranContentProvider.getVerseKeysForJuz(scope.juzNumber);
  }
  const pages = pageSequence(scope.fromPage, scope.toPage);
  const verseKeyLists = await Promise.all(
    pages.map(async (pageNumber) => {
      if (options.pageVerseKeys) {
        try {
          const stored = await options.pageVerseKeys(pageNumber);
          if (stored.length > 0) {
            return stored;
          }
        } catch {
          // Fall through to the online lookup below.
        }
      }
      return quranContentProvider.getVerseKeysForPage(pageNumber);
    }),
  );
  return verseKeyLists.flat();
}

/** One track per ayah the Haram recordings carry, each with its own window. */
async function buildHaramQueue(
  scope: RecitationScope,
  label: string,
  options: RecitationQueueOptions,
): Promise<RecitationQueue> {
  const slicesOf = async (surahNumber: number) => loadHaramSurah(surahNumber);
  const trackOf = (surahNumber: number, slice: Awaited<ReturnType<typeof slicesOf>>[number]) => ({
    surahNumber,
    ayahNumber: slice.ayahNumber,
    url: slice.url,
    startMs: slice.startMs,
    endMs: slice.endMs,
  });

  if (scope.type === 'surah') {
    const slices = await slicesOf(scope.surahNumber);
    if (slices.length === 0) {
      const name =
        BUNDLED_SURAH_DIRECTORY.surahs.find((entry) => entry.surahNumber === scope.surahNumber)
          ?.nameArabic ?? '';
      throw new ContentUnavailableError(
        'invalid-data',
        `لا يوجد تسجيل من الحرم لسورة ${name}. تسجيلات الحرم تغطي ${HARAM_COVERED_SURAHS.length} سورة فقط، والسور غير المتاحة باهتة في القائمة.`,
      );
    }
    return { scope, label, tracks: slices.map((slice) => trackOf(scope.surahNumber, slice)) };
  }

  const verseKeys = await verseKeysForScope(scope, options);
  if (verseKeys.length === 0) {
    throw new ContentUnavailableError('invalid-data', 'لا توجد آيات في النطاق المحدد.');
  }
  const tracks: RecitationTrack[] = [];
  const chapters = [...new Set(verseKeys.map((key) => Number(key.split(':')[0])))];
  for (const chapter of chapters) {
    const wanted = new Set(
      verseKeys
        .filter((key) => Number(key.split(':')[0]) === chapter)
        .map((key) => Number(key.split(':')[1])),
    );
    for (const slice of await slicesOf(chapter)) {
      if (wanted.has(slice.ayahNumber)) {
        tracks.push(trackOf(chapter, slice));
      }
    }
  }
  if (tracks.length === 0) {
    throw new ContentUnavailableError(
      'invalid-data',
      `لا يوجد تسجيل من الحرم للآيات المختارة. تسجيلات الحرم تغطي ${HARAM_COVERED_SURAHS.length} سورة فقط، والسور غير المتاحة باهتة في القائمة.`,
    );
  }
  return { scope, label, tracks };
}

/**
 * Plays a range out of a whole-surah recording: the file of every surah the
 * range touches, and, when it stays inside one surah, the window that starts
 * at its first ayah and stops at its last. A range that runs across two surahs
 * plays each file from its start, since one window cannot describe two files.
 */
async function buildWholeSurahSlice(
  reciterId: number,
  scope: Exclude<RecitationScope, { type: 'surah' }>,
  label: string,
  options: RecitationQueueOptions,
): Promise<RecitationQueue> {
  const verseKeys = await verseKeysForScope(scope, options);
  if (verseKeys.length === 0) {
    throw new ContentUnavailableError('invalid-data', 'لا توجد آيات في النطاق المحدد.');
  }
  const chapters = [...new Set(verseKeys.map((key) => Number(key.split(':')[0])))];
  const stored = offlineTracksFor(
    reciterId,
    chapters.map((surahNumber) => ({ surahNumber, ayahNumber: 0 })),
  );
  const tracks =
    stored ??
    (
      await Promise.all(
        chapters.map((chapter) => quranContentProvider.getChapterRecitation(reciterId, chapter)),
      )
    ).flat();
  if (chapters.length > 1) {
    return { scope, label, tracks };
  }
  const spans = await loadFullSurahAyahTimings(reciterId, chapters[0]);
  const firstAyah = Number(verseKeys[0].split(':')[1]);
  const lastAyah = Number(verseKeys[verseKeys.length - 1].split(':')[1]);
  // A recording can lack an ayah the printed page carries: the Barqi recording
  // has no basmala in الفاتحة and does not recite الحجر ٢٠. A range that starts
  // on such an ayah still plays, from the first ayah inside the range that the
  // recording does carry; only asking for a missing ayah alone is refused.
  const seek =
    seekWindowFor(spans, firstAyah, lastAyah) ??
    timedWindowWithin(spans, firstAyah, lastAyah);
  if (!seek) {
    throw new ContentUnavailableError(
      'invalid-data',
      scope.type === 'ayah'
        ? 'هذه الآية ليست في تسجيل هذا القارئ.'
        : 'هذا القارئ لا يدعم التشغيل من منتصف السورة.',
    );
  }
  return { scope, label, tracks, seek };
}

/**
 * The window of the ayat the recording carries inside `fromAyah..toAyah`: used
 * when the range's own first or last ayah has no span.
 */
export function timedWindowWithin(
  spans: AyahTimeSpan[] | null,
  fromAyah: number,
  toAyah: number,
): { startMs: number; endMs: number } | null {
  if (!spans) {
    return null;
  }
  const inside = spans.filter(
    (span) => span.ayahNumber >= fromAyah && span.ayahNumber <= toAyah,
  );
  if (inside.length === 0) {
    return null;
  }
  const startMs = Math.min(...inside.map((span) => span.startMs));
  const endMs = Math.max(...inside.map((span) => span.endMs));
  return endMs > startMs ? { startMs, endMs } : null;
}

function pageSequence(fromPage: number, toPage: number): number[] {
  if (
    !Number.isInteger(fromPage) ||
    !Number.isInteger(toPage) ||
    fromPage < 1 ||
    toPage > 604 ||
    fromPage > toPage
  ) {
    throw new RangeError('نطاق الصفحات غير صالح.');
  }
  const pages: number[] = [];
  for (let page = fromPage; page <= toPage; page += 1) {
    pages.push(page);
  }
  return pages;
}
