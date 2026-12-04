/**
 * Turns the scope chosen in the recitation dialog into the list of ayahs that
 * will be checked. It is the same scope the memorisation session hides, so the
 * correction covers exactly the range the learner meant to recite.
 */
import type { RecitationScope } from '@/features/reader/services/recitation-queue';

export type ScopeKeySources = {
  /** Verse keys of one page, read from the copy stored on the device. */
  pageVerseKeys: (pageNumber: number) => Promise<string[]>;
  /** Verse keys of one juz; the app asks the content provider for these. */
  juzVerseKeys: (juzNumber: number) => Promise<string[]>;
  /** Number of ayahs in a surah, from the copy bundled in the app. */
  surahAyahCount: (surahNumber: number) => number;
};

export async function verseKeysForScope(
  scope: RecitationScope,
  sources: ScopeKeySources,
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
  if (scope.type === 'surah') {
    const count = sources.surahAyahCount(scope.surahNumber);
    const keys: string[] = [];
    for (let ayahNumber = 1; ayahNumber <= count; ayahNumber += 1) {
      keys.push(`${scope.surahNumber}:${ayahNumber}`);
    }
    return keys;
  }
  if (scope.type === 'juz') {
    return sources.juzVerseKeys(scope.juzNumber);
  }
  const keys: string[] = [];
  for (let pageNumber = scope.fromPage; pageNumber <= scope.toPage; pageNumber += 1) {
    const pageKeys = await sources.pageVerseKeys(pageNumber);
    for (const key of pageKeys) {
      if (!keys.includes(key)) {
        keys.push(key);
      }
    }
  }
  return keys;
}
