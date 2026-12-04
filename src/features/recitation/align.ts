/**
 * Compares what the recogniser heard with the words of the mushaf.
 *
 * Both sides are a flat list of words in recitation order, so this is a
 * sequence alignment: every written word ends up `ok`, `close` (a small slip
 * such as ص/س or a different haraka), `wrong` (another word was recited in its
 * place) or `missing` (skipped), and a heard word with no written counterpart
 * is an `extra`.
 *
 * The alignment is banded around the diagonal. A recitation of a page is a few
 * hundred words and a whole surah a few thousand, and a full matrix would cost
 * tens of megabytes on the phone for no gain: the heard words never drift far
 * from the written ones, and the band widens by itself when the counts differ.
 */
export type WordStatus = 'ok' | 'close' | 'wrong' | 'missing' | 'extra';

export type ExpectedWord = {
  /** The word exactly as the page writes it. */
  text: string;
  surahNumber: number;
  ayahNumber: number;
  /** 1-based position of the word inside its ayah. */
  position: number;
  /** Document id of the word on the rendered page, when the ayah is on it. */
  wordId?: string;
};

export type AlignedWord = {
  status: WordStatus;
  /** The mushaf word; for an `extra`, the word that was heard instead. */
  text: string;
  /** What the recogniser heard, when that is not the same word. */
  heard?: string;
  surahNumber?: number;
  ayahNumber?: number;
  position?: number;
  wordId?: string;
};

export type AlignmentSummary = {
  /** Written words in the scope. */
  total: number;
  ok: number;
  close: number;
  wrong: number;
  missing: number;
  /** Heard words that are not in the scope at all. */
  extra: number;
  /** 0–100: a correct word counts fully, a close one half. */
  percent: number;
};

export type Alignment = {
  words: AlignedWord[];
  summary: AlignmentSummary;
  /** Everything that is not `ok` or `close`, in recitation order. */
  mistakes: AlignedWord[];
};

/** Harakat, tanween, shadda, sukun, madd signs, small high letters, tatweel. */
const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
/** Everything that is not an Arabic letter once the letters above are folded. */
const NON_LETTERS = /[^\u0621-\u063A\u0641-\u064A]+/g;

export function normalizeWord(value: string): string {
  return value
    // A small high alef (العَٰلَمِينَ, ٱلرَّحْمَٰنِ) is written differently from the
    // modern spelling and is silent in some words and a long alef in others, so
    // it is dropped on both sides. The comparison then sees العالمين and
    // الرحمن as written; a word that only differs by that letter is reported as
    // "close" rather than as a mistake.
    .replace(DIACRITICS, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0626/g, '\u064A')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0621/g, '')
    .replace(NON_LETTERS, '');
}

/**
 * A word with every alef taken out, for looking words up rather than judging
 * them.
 *
 * The Uthmani text writes the alef of العالمين as a small high mark, which
 * normalization drops, while the recogniser writes it as a full alef. The two
 * therefore differ by one letter for every word like it - العالمين against
 * العلمين - and a phrase containing one could never be found in the index at
 * all. Measured on his phone: "الحمد لله رب العالمين", recited correctly, was
 * placed nowhere. Dropping the alef from both sides makes the lookup agree;
 * judging a word still uses the full comparison, where that difference is
 * already a "close" word and never a mistake.
 */
export function skeletonWord(value: string): string {
  return normalizeWord(value).replace(/[\u0627\u0671]/g, '');
}

/** Splits a recogniser transcript into bare words, dropping empty fragments. */
export function splitTranscript(text: string): string[] {
  return text
    .split(/[\s\u060C\u061B\u061F.,:;!?()"'\-\u2013\u2014]+/)
    .map((word) => word.trim())
    .filter((word) => normalizeWord(word).length > 0);
}

/**
 * Levenshtein distance with an early exit: nothing longer than `limit` is ever
 * needed, and the band of a recitation comparison is short.
 */
export function editDistance(a: string, b: string, limit = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const previous = new Array<number>(b.length + 1);
  const current = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) previous[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    let rowMin = current[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (current[j] < rowMin) rowMin = current[j];
    }
    if (rowMin > limit) return limit + 1;
    for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
  }
  return previous[b.length];
}

/**
 * True when a word is the same word with a small slip: one letter in a short
 * word, up to two in a long one. These are shown as "قريب" and never as a
 * mistake on their own.
 */
export function isCloseWord(expected: string, heard: string): boolean {
  if (expected === heard) return true;
  const shortest = Math.min(expected.length, heard.length);
  if (shortest === 0) return false;
  const limit = shortest <= 3 ? 1 : 2;
  return editDistance(expected, heard, limit) <= limit;
}

const MATCH = 0;
const CLOSE = 0.6;
const WRONG = 1.2;
const GAP = 1;

const DIAGONAL = 1;
/** The written word has no heard counterpart: it was skipped. */
const MISSING = 2;
/** The heard word has no written counterpart: something else was said. */
const EXTRA = 3;

/** Cells kept at most; the band shrinks for a very long scope. */
const MAX_CELLS = 3_000_000;

export function alignRecitation(
  expected: ExpectedWord[],
  heardWords: string[],
  options: { band?: number } = {},
): Alignment {
  const written = expected.map((word) => normalizeWord(word.text));
  const heard = heardWords.map((word) => normalizeWord(word));
  const n = written.length;
  const m = heard.length;

  const diff = Math.abs(n - m);
  let band = Math.max(options.band ?? 0, diff + 24, Math.ceil(Math.max(n, m) * 0.02));
  band = Math.min(band, Math.max(n, m));
  if (n > 0 && (2 * band + 1) * (n + 1) > MAX_CELLS) {
    band = Math.max(diff + 8, Math.floor(MAX_CELLS / (2 * (n + 1))) - 1);
  }

  const trace: Uint8Array[] = new Array(n + 1);
  const offset: number[] = new Array(n + 1);
  let previous = new Float64Array(m + 1).fill(Infinity);
  let current = new Float64Array(m + 1).fill(Infinity);

  const firstHigh = Math.min(m, band);
  offset[0] = 0;
  trace[0] = new Uint8Array(firstHigh + 1);
  for (let j = 0; j <= firstHigh; j += 1) {
    previous[j] = j * GAP;
    trace[0][j] = EXTRA;
  }

  for (let i = 1; i <= n; i += 1) {
    const low = Math.max(0, i - band);
    const high = Math.min(m, i + band);
    current.fill(Infinity);
    const row = new Uint8Array(high - low + 1);
    offset[i] = low;
    if (low === 0) {
      current[0] = i * GAP;
      row[0] = MISSING;
    }
    for (let j = Math.max(1, low); j <= high; j += 1) {
      const substitution = written[i - 1] === heard[j - 1]
        ? MATCH
        : isCloseWord(written[i - 1], heard[j - 1])
          ? CLOSE
          : WRONG;
      const diagonal = previous[j - 1] + substitution;
      const skipWritten = previous[j] + GAP;
      const skipHeard = current[j - 1] + GAP;
      let best = diagonal;
      let direction = DIAGONAL;
      if (skipWritten < best) {
        best = skipWritten;
        direction = MISSING;
      }
      if (skipHeard < best) {
        best = skipHeard;
        direction = EXTRA;
      }
      current[j] = best;
      row[j - low] = direction;
    }
    trace[i] = row;
    const swap = previous;
    previous = current;
    current = swap;
  }

  const words: AlignedWord[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const direction = directionAt(i, j);
    if (direction === DIAGONAL) {
      const word = expected[i - 1];
      const writtenWord = written[i - 1];
      const heardWord = heard[j - 1];
      const status: WordStatus = writtenWord === heardWord
        ? 'ok'
        : isCloseWord(writtenWord, heardWord)
          ? 'close'
          : 'wrong';
      words.push({
        status,
        text: word.text,
        heard: status === 'ok' ? undefined : heardWords[j - 1],
        surahNumber: word.surahNumber,
        ayahNumber: word.ayahNumber,
        position: word.position,
        wordId: word.wordId,
      });
      i -= 1;
      j -= 1;
    } else if (direction === EXTRA) {
      words.push({ status: 'extra', text: heardWords[j - 1] });
      j -= 1;
    } else {
      const word = expected[i - 1];
      words.push({
        status: 'missing',
        text: word.text,
        surahNumber: word.surahNumber,
        ayahNumber: word.ayahNumber,
        position: word.position,
        wordId: word.wordId,
      });
      i -= 1;
    }
  }
  words.reverse();

  const summary: AlignmentSummary = {
    total: n,
    ok: 0,
    close: 0,
    wrong: 0,
    missing: 0,
    extra: 0,
    percent: 0,
  };
  for (const word of words) {
    summary[word.status] += 1;
  }
  summary.percent = n === 0
    ? 0
    : Math.max(0, Math.min(100, Math.round(((summary.ok + summary.close * 0.5) / n) * 100)));

  const mistakes = words.filter(
    (word) => word.status === 'wrong' || word.status === 'missing' || word.status === 'extra',
  );

  return { words, summary, mistakes };

  function directionAt(row: number, column: number): number {
    if (row === 0) {
      return column > 0 ? EXTRA : 0;
    }
    if (column === 0) {
      return MISSING;
    }
    const line = trace[row];
    const low = offset[row];
    if (!line || column < low || column - low >= line.length) {
      // Only reachable if the band was too narrow for a very long skip; falling
      // back to skipping a written word keeps the walk finite.
      return MISSING;
    }
    return line[column - low] || MISSING;
  }
}

export type ChunkCheck = {
  /** Words of this segment that can already be judged. */
  marks: AlignedWord[];
  /** Index of the first word the next segment continues from. */
  nextCursor: number;
};

/**
 * Judges one live segment against the words that come next.
 *
 * A segment ends mid-ayah, so the words at its tail may simply not have been
 * recited yet: they are left unmarked instead of being reported as skipped, and
 * the cursor stops at the last word the reciter actually reached.
 */
export function alignChunk(
  expected: ExpectedWord[],
  cursor: number,
  heardWords: string[],
  /** How many words past the cursor a phrase may reach; Infinity reads all. */
  lookahead: number = Number.POSITIVE_INFINITY,
  /**
   * How many words before the cursor the phrase may also cover.
   *
   * Audio arrives in windows, so a word can be cut in half at the seam and be
   * heard properly only in the next window. Re-reading the last couple of words
   * lets that window settle the word instead of leaving it unsettled.
   */
  backtrack: number = 0,
): ChunkCheck {
  const from = Math.max(0, Math.min(cursor, expected.length));
  // A phrase is compared with the place the reader is at, not with the whole
  // page: on a long scope the same words recur, and a wide search locks onto a
  // later repetition of what was just recited.
  const reach = Number.isFinite(lookahead) ? Math.max(1, Math.floor(lookahead)) : expected.length;
  const back = Number.isFinite(backtrack) ? Math.max(0, Math.floor(backtrack)) : 0;
  let best: ChunkCheck | null = null;
  let bestScore = -1;
  // Nearest start first, so a tie keeps the phrase where the reader already is.
  for (let start = from; start >= Math.max(0, from - back); start -= 1) {
    const to = Math.min(expected.length, start + reach);
    const alignment = alignRecitation(expected.slice(start, to), heardWords);
    let lastReached = -1;
    alignment.words.forEach((word, index) => {
      if (word.status !== 'missing') {
        lastReached = index;
      }
    });
    if (lastReached < 0) {
      if (!best) {
        best = { marks: [], nextCursor: from };
        bestScore = 0;
      }
      continue;
    }
    const marks = alignment.words.slice(0, lastReached + 1);
    const consumed = marks.filter((word) => word.status !== 'extra').length;
    const score = marks.filter((word) => word.status === 'ok' || word.status === 'close').length;
    if (score > bestScore) {
      best = {
        marks,
        // A window that re-reads a word already passed never moves the reader
        // backwards: the page only ever advances.
        nextCursor: Math.min(expected.length, Math.max(from, start + consumed)),
      };
      bestScore = score;
    }
  }
  return best ?? { marks: [], nextCursor: from };
}

/**
 * Judges the words heard so far in a phrase that is still being spoken.
 *
 * A streaming recogniser rewrites its own interim text as it hears more, so a
 * word it has not reached yet must not be shown as skipped: only words that
 * were actually heard carry a verdict, and nothing is final until the phrase
 * ends. The cursor is left alone for the same reason.
 */
export function alignPartial(
  expected: ExpectedWord[],
  cursor: number,
  heardWords: string[],
): AlignedWord[] {
  return alignChunk(expected, cursor, heardWords).marks.filter((word) => word.status !== 'missing');
}

export type AyahVerdict = {
  /** `ayah-<surah>-<ayah>` of the judged ayah. */
  key: string;
  correct: boolean;
  /** Words of the ayah that did not match. */
  wrongWords: number;
  totalWords: number;
};

export type AyahJudgement = {
  verdicts: AyahVerdict[];
  /** Where the next segment continues from. */
  nextCursor: number;
};

/** The key the page uses for one ayah. */
export function ayahKey(surahNumber: number, ayahNumber: number): string {
  return `ayah-${surahNumber}-${ayahNumber}`;
}

/**
 * Judges whole ayahs from one stretch of heard words.
 *
 * An ayah is correct when every word matched or, in a longer ayah, when one
 * word did not: a single short particle heard wrong should not keep a whole
 * ayah hidden. Judging stops at the first ayah that is not correct, and the
 * cursor stays at its first word, so reciting it again is judged again.
 */
export function judgeAyahs(
  expected: ExpectedWord[],
  cursor: number,
  heardWords: string[],
): AyahJudgement {
  const from = Math.max(0, Math.min(cursor, expected.length));
  if (from >= expected.length || heardWords.length === 0) {
    return { verdicts: [], nextCursor: from };
  }
  const alignment = alignRecitation(expected.slice(from), heardWords);

  // Group the aligned words by ayah, in order. A heard word with no written
  // counterpart belongs to the ayah it was heard inside.
  const groups: Array<{ key: string; words: AlignedWord[]; start: number; end: number }> = [];
  alignment.words.forEach((word, index) => {
    const last = groups[groups.length - 1];
    if (!word.surahNumber || !word.ayahNumber) {
      if (last) {
        last.words.push(word);
        last.end = index;
      }
      return;
    }
    const key = ayahKey(word.surahNumber, word.ayahNumber);
    if (last && last.key === key) {
      last.words.push(word);
      last.end = index;
      return;
    }
    groups.push({ key, words: [word], start: index, end: index });
  });

  const verdicts: AyahVerdict[] = [];
  let nextCursor = from;
  for (const group of groups) {
    // An ayah only counts once every one of its words was reached: a segment
    // that ends mid-ayah says nothing about it yet.
    const total = group.words.filter((word) => word.status !== 'extra').length;
    if (group.words.some((word) => word.status === 'missing') || total === 0) {
      break;
    }
    const wrongWords = group.words.filter(
      (word) => word.status === 'wrong' || word.status === 'extra',
    ).length;
    const tolerance = total >= 4 ? 1 : 0;
    const correct = wrongWords <= tolerance;
    verdicts.push({ key: group.key, correct, wrongWords, totalWords: total });
    if (!correct) {
      // Stay on this ayah: reciting it again must be judged again.
      nextCursor = from + group.start;
      return { verdicts, nextCursor };
    }
    nextCursor = from + group.end + 1;
  }
  return { verdicts, nextCursor };
}
