/**
 * Every word whose letters differ between the Hafs text the reader draws and
 * the KFGQPC Shuba text, with both readings as they are printed.
 *
 * `assets/shuba/hafs-shuba-diff.json` holds `surah:ayah -> word position ->
 * [hafs, shuba]`: 140 words in 127 ayat over the whole mushaf. The word
 * position is the printed position inside its ayah, the same number the page
 * carries on every word, so a word can be matched without loading the page's
 * text twice.
 *
 * The comparison is on the written letters only. Vowels are not part of it: a
 * difference in harakat is a difference on nearly every word of the mushaf and
 * would mark whole pages instead of the words that are written differently.
 */

export type ShubaDiffWord = readonly [hafs: string, shuba: string];

const DATA = require('../../../../assets/shuba/hafs-shuba-diff.json') as {
  v: Record<string, Record<string, ShubaDiffWord>>;
};

/** `surah:ayah` -> word position -> the two readings of that word. */
export const HAFS_SHUBA_DIFF: Readonly<Record<string, Record<string, ShubaDiffWord>>> = DATA.v;

/** The two readings of one word, or null when both mushafs write it the same. */
export function shubaDiffWord(
  surahNumber: number,
  ayahNumber: number,
  position: number,
): ShubaDiffWord | null {
  const ayah = HAFS_SHUBA_DIFF[`${surahNumber}:${ayahNumber}`];
  return ayah ? ayah[String(position)] ?? null : null;
}

/**
 * One of those words as running text, for the small popup: the Shuba dataset
 * marks its sukun with U+06E1 and stretches a hamza seat with a tatweel, and
 * neither belongs in a line of ordinary text.
 */
export function shubaDiffDisplayText(text: string): string {
  return text.replace(/\u0640/g, '').replace(/\u06E1/g, '\u0652');
}
