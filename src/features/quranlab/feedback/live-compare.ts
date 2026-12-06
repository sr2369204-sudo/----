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

// -- The unit path: words from the reference, never from the heard stream ----
//
// The model's decoded stream is the sounds it heard, in the 38-token
// vocabulary: the word boundary is a token of that vocabulary, but the decoded
// tokens carry no word boundary at all (a whole Al-Fatiha take settles as a
// flat run of sounds). Splitting the heard stream at word bars therefore never
// produced a single word, however long he recited.
//
// The reference is where the words are: `model.reference` gives an ayah's units
// with the word boundary between words, so every expected unit knows its word.
// The heard stream is lined up against that path instead, and a word's verdict
// follows from the units of that word: every one heard as written is green, a
// different sound or a missing one is red. Nothing here needs the heard stream
// to be split at all.

/** The ikhfa nasal is read as a noon: a ghunna never marks a word. */
const NASAL = 30;
const NOON = 26;
/** How far an expected unit may be skipped and still count as a missing letter. */
const MAX_DEL = 3;
/** How many heard sounds may be extra and still be dropped silently. */
const MAX_INS = 3;
/** How far ahead two heard sounds may line up again after a lost place. */
const RESYNC = 8;

function normalise(id: number): number {
  return id === NASAL ? NOON : id;
}

/** A sound the comparison reads: a consonant of the model's vocabulary. */
export function isSoundUnit(id: number): boolean {
  return Number.isInteger(id) && id >= CONS_LO && id <= NASAL;
}

/**
 * The sounds the model has settled so far, in order, as consonants only. Vowels
 * and word bars are dropped: the comparison is on the word itself.
 */
export function heardPath(tokens: LiveToken[] | null, settled: number): number[] | null {
  if (!Array.isArray(tokens)) return null;
  const end =
    Number.isInteger(settled) && settled > 0 ? Math.min(settled, tokens.length) : tokens.length;
  const out: number[] = [];
  for (let i = 0; i < end; i += 1) {
    const token = tokens[i];
    const id =
      token && typeof token === 'object' ? (token as { id?: unknown }).id : undefined;
    if (typeof id !== 'number' || !Number.isInteger(id)) return null;
    if (isSoundUnit(id)) out.push(normalise(id));
  }
  return out;
}

export type Aligner = {
  /** The expected sounds of the scope, in order. */
  path: number[];
  /** The word of the scope each expected sound belongs to. */
  word: number[];
  /** For each word, the index in `path` just after its last sound. */
  wordEnd: number[];
  /** How many of each word's sounds were heard as written. */
  matched: number[];
  /** Whether a word heard something wrong: a different sound or a missing one. */
  flagged: boolean[];
  /** The next expected sound to line up. */
  ei: number;
  /** How many words are behind the sound and can be judged. */
  reached: number;
  /** How many heard sounds have been lined up. */
  heard: number;
};

/** The path of the whole scope, with the word of every expected sound. */
export function createAligner(units: number[]): Aligner | null {
  const words = expectedWords(Array.isArray(units) ? units : []);
  const path: number[] = [];
  const word: number[] = [];
  words.forEach((unitsOfWord, index) => {
    for (const u of unitsOfWord) {
      if (!isSoundUnit(u)) continue;
      path.push(normalise(u));
      word.push(index);
    }
  });
  if (path.length === 0) return null;
  const wordEnd: number[] = new Array(words.length).fill(0);
  for (let i = 0; i < path.length; i += 1) wordEnd[word[i]] = i + 1;
  for (let w = 1; w < wordEnd.length; w += 1) {
    if (wordEnd[w] < wordEnd[w - 1]) wordEnd[w] = wordEnd[w - 1];
  }
  return {
    path,
    word,
    wordEnd,
    matched: new Array(words.length).fill(0),
    flagged: new Array(words.length).fill(false),
    ei: 0,
    reached: 0,
    heard: 0,
  };
}

/** Puts an aligner back to the start, keeping the path it was built from. */
export function resetAligner(aligner: Aligner): void {
  aligner.matched.fill(0);
  aligner.flagged.fill(false);
  aligner.ei = 0;
  aligner.reached = 0;
  aligner.heard = 0;
}

/**
 * Lines the newly settled sounds up with the expected path. One pass, forward
 * only: the sounds come in the order he recited them, so the place never moves
 * back. A word is judged only once the sound has passed its last sound.
 */
export function feedAligner(aligner: Aligner, heard: number[], from = aligner.heard): void {
  const path = aligner.path;
  let i = Math.max(0, Math.min(Number.isInteger(from) ? from : 0, heard.length));
  while (i < heard.length && aligner.ei < path.length) {
    const sound = heard[i];
    if (path[aligner.ei] === sound) {
      aligner.matched[aligner.word[aligner.ei]] += 1;
      aligner.ei += 1;
      i += 1;
      continue;
    }
    // A sound of the text he did not say: the word has a missing letter.
    let skipped = 0;
    for (let d = 1; d <= MAX_DEL && aligner.ei + d < path.length; d += 1) {
      if (path[aligner.ei + d] === sound) {
        skipped = d;
        break;
      }
    }
    if (skipped > 0) {
      for (let d = 0; d < skipped; d += 1) aligner.flagged[aligner.word[aligner.ei + d]] = true;
      aligner.ei += skipped;
      continue;
    }
    // Sounds the text does not have here: dropped, never a mark of their own.
    let extra = 0;
    for (let k = 1; k <= MAX_INS && i + k < heard.length; k += 1) {
      if (heard[i + k] === path[aligner.ei]) {
        extra = k;
        break;
      }
    }
    if (extra > 0) {
      i += extra;
      continue;
    }
    // Two sounds in a row that line up further on: he is somewhere else in the
    // text and what is between was not heard. The place moves on.
    if (i + 1 < heard.length) {
      const next = heard[i + 1];
      let jump = -1;
      for (let r = 1; r <= RESYNC && aligner.ei + r + 1 < path.length; r += 1) {
        if (path[aligner.ei + r] === sound && path[aligner.ei + r + 1] === next) {
          jump = r;
          break;
        }
      }
      if (jump > 0) {
        for (let r = 0; r < jump; r += 1) aligner.flagged[aligner.word[aligner.ei + r]] = true;
        aligner.ei += jump;
        continue;
      }
    }
    // A different sound where the text has this one.
    aligner.flagged[aligner.word[aligner.ei]] = true;
    aligner.ei += 1;
    i += 1;
  }
  aligner.heard = aligner.ei >= path.length ? heard.length : i;
  while (aligner.reached < aligner.wordEnd.length && aligner.wordEnd[aligner.reached] <= aligner.ei) {
    aligner.reached += 1;
  }
}

/** The marks the page paints for the words the sound has passed. */
export function alignerMarks(aligner: Aligner): LiveMark[] {
  const marks: LiveMark[] = [];
  for (let w = 0; w < aligner.reached; w += 1) {
    if (!aligner.flagged[w]) continue;
    marks.push({ index: w, kind: aligner.matched[w] === 0 ? 'missing' : 'sub' });
  }
  return marks;
}
