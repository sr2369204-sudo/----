import type { QuranAyah } from '@/features/quran/types';
import type { ReaderSelection } from '@/features/reader/state/selection-store';

/** An ayah together with the surah it belongs to, as a Mushaf page carries it. */
export type PageAyah = QuranAyah & { surahNumber: number };

/**
 * A run of ayahs can cross a page break, and the reader only ever holds the
 * ayahs of the page in front of him. So a run is kept as its surah plus its
 * first and last ayah number, and the ayah texts it has collected so far are
 * carried along for the highlight and the panels.
 */

/** The ayahs a selection already carries, when it belongs to this surah. */
function carriedAyahs(
  selection: ReaderSelection | null,
  surahNumber: number,
): QuranAyah[] {
  if (!selection || selection.surahNumber !== surahNumber) {
    return [];
  }
  if (selection.type === 'range') {
    return selection.ayahs;
  }
  return [selection.ayah];
}

/**
 * The ayahs of `fromAyah`–`toAyah` that are known: the ones already carried
 * plus the ones the page in hand supplies, ordered by ayah number.
 */
export function mergeRangeAyahs(
  carried: readonly QuranAyah[],
  pageAyahs: readonly PageAyah[],
  surahNumber: number,
  fromAyah: number,
  toAyah: number,
): QuranAyah[] {
  const byNumber = new Map<number, QuranAyah>();
  for (const ayah of carried) {
    if (ayah.ayahNumber >= fromAyah && ayah.ayahNumber <= toAyah) {
      byNumber.set(ayah.ayahNumber, ayah);
    }
  }
  for (const ayah of pageAyahs) {
    if (
      ayah.surahNumber === surahNumber &&
      ayah.ayahNumber >= fromAyah &&
      ayah.ayahNumber <= toAyah &&
      !byNumber.has(ayah.ayahNumber)
    ) {
      byNumber.set(ayah.ayahNumber, ayah);
    }
  }
  return [...byNumber.values()].sort((first, second) => first.ayahNumber - second.ayahNumber);
}

/**
 * Stretches the selection to `fromAyah`–`toAyah`, keeping the ayahs that were
 * already picked. The ayah the run started from stays its start even when the
 * second tap lands several pages later.
 */
export function extendSelectionRange(
  current: ReaderSelection | null,
  surahNumber: number,
  fromAyah: number,
  toAyah: number,
  pageAyahs: readonly PageAyah[],
  presentation: ReaderSelection['presentation'],
): ReaderSelection {
  const startAyah = Math.min(fromAyah, toAyah);
  const endAyah = Math.max(fromAyah, toAyah);
  return {
    type: 'range',
    surahNumber,
    ayahs: mergeRangeAyahs(
      carriedAyahs(current, surahNumber),
      pageAyahs,
      surahNumber,
      startAyah,
      endAyah,
    ),
    startAyah,
    endAyah,
    presentation,
  };
}

/**
 * Adds the ayahs of a page the reader has just opened to a run that covers
 * them, so the run is highlighted on every page it passes through. Returns null
 * when the page adds nothing, which keeps the caller from re-rendering.
 */
export function withPageAyahs(
  selection: ReaderSelection,
  pageAyahs: readonly PageAyah[],
): ReaderSelection | null {
  if (selection.type !== 'range') {
    return null;
  }
  const covered = pageAyahs.filter(
    (ayah) =>
      ayah.surahNumber === selection.surahNumber &&
      ayah.ayahNumber >= selection.startAyah &&
      ayah.ayahNumber <= selection.endAyah,
  );
  if (covered.length === 0) {
    return null;
  }
  const known = new Set(selection.ayahs.map((ayah) => ayah.ayahNumber));
  if (covered.every((ayah) => known.has(ayah.ayahNumber))) {
    return null;
  }
  return {
    ...selection,
    ayahs: mergeRangeAyahs(
      selection.ayahs,
      covered,
      selection.surahNumber,
      selection.startAyah,
      selection.endAyah,
    ),
  };
}

/**
 * Every ayah number the selection covers. A run is complete by its numbers
 * even when only some of its ayahs have their text loaded, so marking the
 * khatma or starting playback never depends on which pages were opened.
 */
export function rangeAyahNumbers(selection: ReaderSelection): number[] {
  if (selection.type !== 'range') {
    return [selection.ayah.ayahNumber];
  }
  const numbers: number[] = [];
  for (let ayahNumber = selection.startAyah; ayahNumber <= selection.endAyah; ayahNumber += 1) {
    numbers.push(ayahNumber);
  }
  return numbers;
}
