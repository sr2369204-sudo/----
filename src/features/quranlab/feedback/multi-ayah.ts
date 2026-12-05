/**
 * The Quran Lab engine reads one take as the units of the ayat recited, in the
 * order they were read, with a word bar between words (the engine docs' step 1).
 * When a learner recites several ayat in one take, the units of each are used in
 * turn (the engine docs' "Limits"): they are joined here with one word bar where
 * one ayah ends and the next begins, so the engine numbers every ayah's words
 * separately. Nothing here judges the recitation.
 */

/** The word bar: it ends a word and is dropped from the path (engine step 1). */
export const WORD_BAR = 1;

/** Joins the units of each ayah, in order, into the one sequence the engine reads. */
export function joinAyahUnits(unitsByAyah: number[][]): number[] {
  const joined: number[] = [];
  for (const units of unitsByAyah) {
    if (units.length === 0) {
      continue;
    }
    if (joined.length > 0) {
      joined.push(WORD_BAR);
    }
    for (const unit of units) {
      joined.push(unit);
    }
  }
  return joined;
}

/** How many words a reference unit sequence holds (a word bar separates two). */
export function referenceWordCount(units: number[]): number {
  if (units.length === 0) {
    return 0;
  }
  let bars = 0;
  for (const unit of units) {
    if (unit === WORD_BAR) {
      bars += 1;
    }
  }
  return bars + 1;
}

/**
 * The words that sit at the join of two ayat: the last word of every ayah but
 * the last. The model reads a joined pair as one ayah, and there the last word
 * of the first changes — a correct reading, not a mistake — so no flag shows
 * inside it (the engine docs' "Limits").
 */
export function joinedWordIndices(wordCounts: number[]): number[] {
  const indices: number[] = [];
  let start = 0;
  for (let i = 0; i < wordCounts.length - 1; i += 1) {
    start += wordCounts[i];
    if (wordCounts[i] > 0) {
      indices.push(start - 1);
    }
  }
  return indices;
}
