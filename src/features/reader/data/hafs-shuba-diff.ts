/**
 * Every word whose letters differ between the Hafs text the reader draws and
 * the KFGQPC Shuba text, with both readings as they are printed.
 *
 * `assets/shuba/hafs-shuba-diff.json` holds `surah:ayah -> word position ->
 * {h, s, k}`: the two readings and how they differ (`حرف`, `إمالة`, `إدغام`). The word
 * position is the printed position inside its ayah, the same number the page
 * carries on every word, so a word can be matched without loading the page's
 * text twice.
 *
 * The comparison is on the written letters only. Vowels are not part of it: a
 * difference in harakat is a difference on nearly every word of the mushaf and
 * would mark whole pages instead of the words that are written differently.
 */

/** How the two readings differ on that word. */
export type ShubaDiffKind = 'حرف' | 'إمالة' | 'إدغام' | 'تشكيل';

export type ShubaDiffWord = readonly [hafs: string, shuba: string, kind: ShubaDiffKind];

type StoredWord = { h: string; s: string; k: ShubaDiffKind };

const DATA = require('../../../../assets/shuba/hafs-shuba-diff.json') as {
  v: number;
  items: Record<string, Record<string, StoredWord>>;
};

function asDiffWord(stored: StoredWord | undefined): ShubaDiffWord | null {
  if (!stored) return null;
  return [stored.h, stored.s, stored.k];
}

/** `surah:ayah` -> word position -> the two readings of that word and the kind. */
export const HAFS_SHUBA_DIFF: Readonly<Record<string, Record<string, StoredWord>>> = DATA.items;

/** The two readings of one word, or null when both mushafs write it the same. */
export function shubaDiffWord(
  surahNumber: number,
  ayahNumber: number,
  position: number,
): ShubaDiffWord | null {
  const ayah = HAFS_SHUBA_DIFF[`${surahNumber}:${ayahNumber}`];
  return ayah ? asDiffWord(ayah[String(position)]) : null;
}

/**
 * One of those words as running text, for the small popup: the Shuba dataset
 * marks its sukun with U+06E1 and stretches a hamza seat with a tatweel, and
 * neither belongs in a line of ordinary text.
 */
export function shubaDiffDisplayText(text: string): string {
  return text.replace(/\u0640/g, '').replace(/\u06E1/g, '\u0652');
}
