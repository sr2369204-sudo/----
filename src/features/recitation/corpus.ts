/**
 * The whole mushaf as one flat list of words, in recitation order.
 *
 * Live correction needs to answer "where in the Quran is he now?" from the
 * words alone, so the text has to be one continuous sequence: a phrase that
 * crosses from one ayah to the next, or from one surah to the next, is a
 * perfectly normal thing to hear, and it should not look like a jump.
 *
 * Words are stored normalised (the same folding the comparison uses), so the
 * index and the alignment never normalise the same 78k words twice.
 */
import { normalizeWord } from './align.ts';

export type CorpusWord = {
  surahNumber: number;
  ayahNumber: number;
  /** 1-based position of the word inside its ayah. */
  position: number;
};

export type RecitationCorpus = {
  /** Normalised words, in recitation order. */
  words: string[];
  /** Where each word sits in the mushaf, parallel to `words`. */
  refs: CorpusWord[];
  /** Index in `words` of the first word of every ayah, plus one final entry. */
  ayahStart: number[];
  /** `[surah, ayah]` per ayah, parallel to `ayahStart`. */
  ayahs: Array<[number, number]>;
};

/** Reads the Uthmani text of one ayah, or null when it is not available. */
export type AyahTextLookup = (surahNumber: number, ayahNumber: number) => string | null;

/**
 * Flattens the mushaf into words.
 *
 * `ayahCounts` holds the number of ayahs of each surah (114 entries), so the
 * corpus can be built without asking the text lookup whether an ayah exists.
 */
export function buildCorpus(getAyahText: AyahTextLookup, ayahCounts: number[]): RecitationCorpus {
  const words: string[] = [];
  const refs: CorpusWord[] = [];
  const ayahStart: number[] = [];
  const ayahs: Array<[number, number]> = [];

  for (let surahNumber = 1; surahNumber <= ayahCounts.length; surahNumber += 1) {
    const count = ayahCounts[surahNumber - 1] ?? 0;
    for (let ayahNumber = 1; ayahNumber <= count; ayahNumber += 1) {
      const text = getAyahText(surahNumber, ayahNumber);
      ayahStart.push(words.length);
      ayahs.push([surahNumber, ayahNumber]);
      if (!text) continue;
      let position = 0;
      for (const raw of text.split(/\s+/)) {
        const word = normalizeWord(raw);
        if (word.length === 0) continue;
        position += 1;
        words.push(word);
        refs.push({ surahNumber, ayahNumber, position });
      }
    }
  }
  ayahStart.push(words.length);
  return { words, refs, ayahStart, ayahs };
}

/** The ayah a flat word index belongs to, or null past the end. */
export function ayahAt(corpus: RecitationCorpus, index: number): [number, number] | null {
  if (index < 0 || index >= corpus.words.length) return null;
  // ayahStart is sorted, so a binary search is enough; the arrays are 6236 long.
  let low = 0;
  let high = corpus.ayahs.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (corpus.ayahStart[mid] <= index) low = mid;
    else high = mid - 1;
  }
  return corpus.ayahs[low] ?? null;
}
