/**
 * The live word check during a take.
 *
 * It reads only what the model has already settled, turns it into the words the
 * model itself split, and compares each of those words with the expected word
 * of the ayah by its consonants. It is a place-in-the-text check, not a
 * judgement of tajweed: the calibrated engine still refines the marks when the
 * ayah ends.
 *
 * The rule is conservative on purpose: it is far worse to mark a correct word
 * wrong than to miss an error, so
 *  - a word is compared only once the model has settled it and closed it with a
 *    word bar (a word still being heard is never looked at);
 *  - only consonants count. A different vowel, a longer madd or a missing
 *    ghunna never marks a word;
 *  - the two shapes the model legitimately produces are accepted: two ayat
 *    joined into one heard word, and one ayah's word split into two;
 *  - a substitution is marked only when the very next word lines up again, so a
 *    lost alignment cannot paint the rest of the ayah;
 *  - an expected word is marked missing only when the word after it is the one
 *    actually heard, or when the ayah has ended.
 * Anything it cannot line up is left unmarked for the engine to decide.
 */

/** The word bar: it ends a word and is dropped from the path. */
export const WORD_BAR = 1;
const CONS_LO = 2;
const CONS_HI = 29;

export type LiveMark = {
  /** Index of the expected word inside the ayah. */
  index: number;
  kind: 'sub' | 'missing';
};

export type LiveToken = { id: number };

/** The consonants of a word: what the live check compares. */
export function consonants(units: number[]): number[] {
  const out: number[] = [];
  for (const u of units) {
    if (u >= CONS_LO && u <= CONS_HI) out.push(u);
  }
  return out;
}

const key = (units: number[]): string => consonants(units).join(',');

/**
 * The words the model has closed so far, from the settled tokens of the take.
 * `settled` counts tokens, so anything past it may still change and is not
 * used. A trailing word with no word bar after it is still being heard and is
 * dropped unless `final` says the take ended.
 */
export function heardWords(
  tokens: LiveToken[],
  settled: number,
  final = false,
): number[][] | null {
  if (!Array.isArray(tokens) || !Number.isInteger(settled)) return null;
  const end = Math.min(Math.max(0, settled), tokens.length);
  const words: number[][] = [];
  let current: number[] = [];
  for (let i = 0; i < end; i += 1) {
    const token = tokens[i];
    const raw = token && typeof token === 'object' ? (token as LiveToken).id : undefined;
    if (typeof raw !== 'number' || !Number.isInteger(raw)) return null;
    const id: number = raw;
    if (id === WORD_BAR) {
      if (current.length > 0) {
        words.push(current);
        current = [];
      }
      continue;
    }
    current.push(id);
  }
  if (final && current.length > 0) words.push(current);
  return words;
}

/** The expected words of one ayah, split at the word bars of its reference. */
export function expectedWords(units: number[]): number[][] {
  const words: number[][] = [];
  let current: number[] = [];
  for (const u of units) {
    if (u === WORD_BAR) {
      if (current.length > 0) {
        words.push(current);
        current = [];
      }
      continue;
    }
    current.push(u);
  }
  if (current.length > 0) words.push(current);
  return words;
}

/**
 * Lines up the heard words with the expected words and returns the marks that
 * are safe to show. Cheap: one pass over the words heard so far, no model work.
 */
export function compareWords(
  expected: number[][],
  heard: number[][],
  final = false,
): LiveMark[] {
  const marks: LiveMark[] = [];
  const keys = expected.map(key);
  const heardKeys = heard.map(key);
  const join = (a: string, b: string): string => (a && b ? `${a},${b}` : a || b);

  let i = 0;
  let j = 0;
  while (i < expected.length && j < heard.length) {
    if (keys[i] === heardKeys[j]) {
      i += 1;
      j += 1;
      continue;
    }
    // One heard word for two expected words: the model read them joined.
    if (i + 1 < expected.length && join(keys[i], keys[i + 1]) === heardKeys[j]) {
      i += 2;
      j += 1;
      continue;
    }
    // Two heard words for one expected word: the model split it.
    if (j + 1 < heard.length && keys[i] === join(heardKeys[j], heardKeys[j + 1])) {
      i += 1;
      j += 2;
      continue;
    }
    // The next expected word is the one being heard: this one was skipped.
    if (i + 1 < expected.length && keys[i + 1] === heardKeys[j]) {
      marks.push({ index: i, kind: 'missing' });
      i += 1;
      continue;
    }
    // A substitution is marked only when the word after it lines up again.
    const resyncs = i + 1 >= expected.length || j + 1 >= heard.length || keys[i + 1] === heardKeys[j + 1];
    if (resyncs && heardKeys[j] !== '' && keys[i] !== '') {
      marks.push({ index: i, kind: 'sub' });
    }
    i += 1;
    j += 1;
  }
  // At the end of the ayah, whatever was not heard at all is missing. During
  // the take those words may simply not have been reached yet.
  if (final) {
    for (; i < expected.length; i += 1) marks.push({ index: i, kind: 'missing' });
  }
  return marks;
}

/** The reviews the Mushaf paints for one ayah, from the live marks. */
export function liveReviews(
  wordCount: number,
  marks: LiveMark[],
): { index: number; flagged: boolean; reasons: string[] }[] {
  const byIndex = new Map<number, string[]>();
  for (const mark of marks) {
    if (mark.index < 0 || mark.index >= wordCount) continue;
    const reasons = byIndex.get(mark.index) ?? [];
    reasons.push(mark.kind === 'missing' ? 'لم تُسمع هذه الكلمة' : 'كلمة مختلفة عمّا هو متوقع');
    byIndex.set(mark.index, reasons);
  }
  const reviews: { index: number; flagged: boolean; reasons: string[] }[] = [];
  for (let index = 0; index < wordCount; index += 1) {
    const reasons = byIndex.get(index) ?? [];
    reviews.push({ index, flagged: reasons.length > 0, reasons });
  }
  return reviews;
}
