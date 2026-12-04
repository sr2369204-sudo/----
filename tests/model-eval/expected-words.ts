/**
 * The words a reciter is expected to say, in order.
 *
 * The page on screen already carries every word with its document id, so an
 * ayah that is visible is compared against exactly the words the reader sees,
 * and its marks can be painted on them. Ayahs of the scope that are not on this
 * page come from the Quran text bundled in the app, so a whole surah or juz can
 * be checked even though only one page is rendered.
 */
import type { MushafPage } from '@/features/quran/types';

import type { ExpectedWord } from '@/features/recitation/align';

export function parseVerseKey(key: string): { surahNumber: number; ayahNumber: number } | null {
  const [surahPart, ayahPart] = key.split(':');
  const surahNumber = Number(surahPart);
  const ayahNumber = Number(ayahPart);
  if (!Number.isInteger(surahNumber) || !Number.isInteger(ayahNumber)) {
    return null;
  }
  if (surahNumber < 1 || surahNumber > 114 || ayahNumber < 1) {
    return null;
  }
  return { surahNumber, ayahNumber };
}

/** Looks up the Uthmani text of one ayah from the copy bundled in the app. */
export type AyahTextLookup = (surahNumber: number, ayahNumber: number) => string | null;

export function buildExpectedWords(
  verseKeys: string[],
  page: Pick<MushafPage, 'ayahs'> | null | undefined,
  getAyahText: AyahTextLookup,
): ExpectedWord[] {
  const onPage = new Map<string, { id: string; position: number; textUthmani: string }[]>();
  for (const ayah of page?.ayahs ?? []) {
    onPage.set(
      `${ayah.surahNumber}:${ayah.ayahNumber}`,
      ayah.words.map((word) => ({
        id: word.id,
        position: word.position,
        textUthmani: word.textUthmani,
      })),
    );
  }

  const words: ExpectedWord[] = [];
  for (const key of verseKeys) {
    const parsed = parseVerseKey(key);
    if (!parsed) continue;
    const pageWords = onPage.get(key);
    if (pageWords && pageWords.length > 0) {
      pageWords.forEach((word, index) => {
        words.push({
          text: word.textUthmani,
          surahNumber: parsed.surahNumber,
          ayahNumber: parsed.ayahNumber,
          position: word.position || index + 1,
          wordId: word.id,
        });
      });
      continue;
    }
    const text = getAyahText(parsed.surahNumber, parsed.ayahNumber);
    if (!text) continue;
    text
      .split(/\s+/)
      .filter((word) => word.length > 0)
      .forEach((word, index) => {
        words.push({
          text: word,
          surahNumber: parsed.surahNumber,
          ayahNumber: parsed.ayahNumber,
          position: index + 1,
        });
      });
  }
  return words;
}
