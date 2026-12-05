/**
 * Finds where in the mushaf the reciter is, from the words alone.
 *
 * The reader is not asked which surah or page he is on: he presses the button
 * and recites, and the position comes out of what the recogniser heard. That
 * makes this the backbone of the feature - the page follows the voice, not the
 * other way round.
 *
 * Three moves, in order:
 *
 * 1. **Lock.** A trigram index over the whole mushaf turns the first phrase
 *    into a short list of candidate positions. Each candidate is scored by
 *    aligning the phrase against the text around it. A position is accepted
 *    only when it is good *and* clearly better than the best unrelated one:
 *    "فبأي آلاء ربكما تكذبان" is in the Quran 31 times, and locking on the first
 *    of them would be a confident lie. His rule: a wrong position is never
 *    shown as certain.
 * 2. **Track.** Once locked, each new phrase is compared with the text at the
 *    cursor, with a couple of words of backtrack so a word cut in half by the
 *    phrase boundary can still settle. Reading on, skipping a word and going
 *    back are all fine inside that window.
 * 3. **Re-lock.** A phrase that does not match means nothing on its own (a
 *    cough, a noise, a stumble). Two in a row means he moved - a new surah, a
 *    jump, or the lock was wrong - so the search starts again from the words
 *    heard since.
 */
import { alignChunk, alignRecitation, normalizeWord, skeletonWord, type AlignedWord, type ExpectedWord } from './align.ts';
import { type RecitationCorpus } from './corpus.ts';

export type RecitationPosition = {
  surahNumber: number;
  ayahNumber: number;
  /** 1-based position of the word inside its ayah. */
  position: number;
  /** Index of the word in the flat corpus. */
  cursor: number;
};

export type PositionStatus =
  /** No idea where he is yet; keep listening. */
  | 'searching'
  /** The phrase matched at the known position. */
  | 'following'
  /** The position is known but this phrase did not match it. */
  | 'uncertain'
  /** He reached the last word of the page: there is nothing ahead to place. */
  | 'finished';

export type PositionUpdate = {
  status: PositionStatus;
  /** Where the next word is, or null while searching. */
  position: RecitationPosition | null;
  /** Words of the phrase that matched (identical or one letter apart). */
  matched: number;
  /** Words in the phrase. */
  heard: number;
  /** `matched / heard`, 0 when nothing was heard. */
  confidence: number;
  /** Verdicts for the words of this phrase, in order. Empty while searching. */
  marks: AlignedWord[];
};

export type PositionOptions = {
  /** A lock needs at least this many words in hand. */
  minLockWords: number;
  /** Share of the phrase that must match for a candidate to count as a lock. */
  lockThreshold: number;
  /** How much better the best candidate must be than the best unrelated one. */
  lockMargin: number;
  /** Share of the phrase that must match for the position to keep following. */
  trackThreshold: number;
  /** Phrases in a row below `trackThreshold` before the position is dropped. */
  missesBeforeRelock: number;
  /**
   * Words of context on each side when scoring a lock candidate.
   *
   * One word each side, no more. A wider window puts extra written words after
   * the phrase, and when the last heard word also occurs in those trailing
   * words the alignment can match it there instead: two paths of equal cost,
   * and the one that drifts three words forward wins. That is a wrong page
   * shown as certain, so the window is kept too narrow for the tie to exist.
   */
  searchRadius: number;
  /**
   * Words past the cursor a phrase may reach.
   *
   * Kept short for the same reason as `searchRadius`: trailing written words
   * create equal-cost alignments that drift the cursor forward. A phrase that
   * really jumped further than this is picked up as a miss and re-locked.
   */
  lookaheadWords: number;
  /**
   * Words before the cursor a phrase may also cover.
   *
   * Reciting a word twice, or going back a few words to correct a slip, is
   * ordinary in memorisation, so the window reaches back far enough to place
   * such a phrase where it really is instead of calling it a miss.
   */
  backtrackWords: number;
  /** Candidates scored per lock attempt, best trigram hits first. */
  maxCandidates: number;
  /** Words heard while searching that are kept for the next lock attempt. */
  pendingLimit: number;
  /** A trigram appearing more often than this is too common to point anywhere. */
  maxTrigramHits: number;
};

export const DEFAULT_POSITION_OPTIONS: PositionOptions = {
  minLockWords: 4,
  lockThreshold: 0.55,
  lockMargin: 0.12,
  trackThreshold: 0.45,
  missesBeforeRelock: 2,
  searchRadius: 1,
  lookaheadWords: 3,
  backtrackWords: 6,
  maxCandidates: 300,
  pendingLimit: 24,
  maxTrigramHits: 60,
};

/**
 * The stretch of the mushaf he is looking at.
 *
 * A phrase such as "الحمد لله رب العالمين" occurs in five places, so on its own
 * it is never certain, and the page sits on «أبحث عن الموضع» while he recites
 * the ayah right in front of him. When two places tie, the one on his screen is
 * the one he means; that is a tie-break, never a guess about a phrase that only
 * fits elsewhere.
 */
export type RecitationAnchor = {
  surahNumber: number;
  fromAyah: number;
  toAyah: number;
};

/** `three-word phrase -> flat indices where it starts`. */
export type TrigramIndex = Map<string, number[]>;

export function buildTrigramIndex(
  corpus: RecitationCorpus,
  maxHits: number = DEFAULT_POSITION_OPTIONS.maxTrigramHits,
): TrigramIndex {
  const { words } = corpus;
  const index: TrigramIndex = new Map();
  for (let i = 0; i + 2 < words.length; i += 1) {
    const key = `${skeletonWord(words[i])} ${skeletonWord(words[i + 1])} ${skeletonWord(words[i + 2])}`;
    const list = index.get(key);
    if (list) list.push(i);
    else index.set(key, [i]);
  }
  // A phrase such as "في ذلك اليوم" points at hundreds of places at once, so it
  // costs memory and answers nothing. Dropping the common ones keeps the index
  // small enough to build on the phone.
  for (const [key, list] of index) {
    if (list.length > maxHits) index.delete(key);
  }
  return index;
}

const indexCache = new WeakMap<RecitationCorpus, TrigramIndex>();

/** The index for a corpus, built once and reused. */
export function trigramIndexOf(
  corpus: RecitationCorpus,
  options: PositionOptions = DEFAULT_POSITION_OPTIONS,
): TrigramIndex {
  const cached = indexCache.get(corpus);
  if (cached) return cached;
  const index = buildTrigramIndex(corpus, options.maxTrigramHits);
  indexCache.set(corpus, index);
  return index;
}

/** The flat word range of a surah's ayahs, for the page on screen. */
/**
 * The page on screen, widened by the last ayah before it and the first after
 * it.
 *
 * A lock is only ever looked for inside this window. The page he is looking at
 * is the prior: a phrase that also exists somewhere else in the mushaf - and
 * «بسم الله الرحمن الرحيم» exists at 27:30 too - must not carry him to another
 * surah. The neighbouring ayat are allowed only because a page can open or
 * close mid-ayah.
 */
function anchorWindow(
  corpus: RecitationCorpus,
  anchor: RecitationAnchor,
): { from: number; to: number } | null {
  const slice = anchorSlice(corpus, anchor);
  if (!slice) return null;
  let from = slice.from;
  let to = slice.to;
  let index = from - 1;
  while (index >= 0) {
    const ref = corpus.refs[index];
    if (ref.surahNumber !== anchor.surahNumber || ref.ayahNumber !== anchor.fromAyah - 1) break;
    from = index;
    index -= 1;
  }
  index = to + 1;
  while (index < corpus.refs.length) {
    const ref = corpus.refs[index];
    if (ref.surahNumber !== anchor.surahNumber || ref.ayahNumber !== anchor.toAyah + 1) break;
    to = index;
    index += 1;
  }
  return { from, to };
}

function anchorSlice(
  corpus: RecitationCorpus,
  anchor: RecitationAnchor,
): { from: number; to: number } | null {
  let from = -1;
  let to = -1;
  for (let index = 0; index < corpus.refs.length; index += 1) {
    const ref = corpus.refs[index];
    if (ref.surahNumber !== anchor.surahNumber) continue;
    if (ref.ayahNumber < anchor.fromAyah || ref.ayahNumber > anchor.toAyah) continue;
    if (from < 0) from = index;
    to = index;
  }
  return from < 0 ? null : { from, to };
}

function expectedSlice(corpus: RecitationCorpus, from: number, to: number): ExpectedWord[] {
  const out: ExpectedWord[] = [];
  const stop = Math.min(to, corpus.words.length);
  for (let i = Math.max(0, from); i < stop; i += 1) {
    const ref = corpus.refs[i];
    out.push({
      text: corpus.words[i],
      surahNumber: ref.surahNumber,
      ayahNumber: ref.ayahNumber,
      position: ref.position,
    });
  }
  return out;
}

type Candidate = {
  /** Flat index where the phrase is believed to start. */
  start: number;
  /** Flat index of the first word after the phrase. */
  cursor: number;
  matched: number;
  score: number;
  marks: AlignedWord[];
};

/**
 * Drops the written words that come after the last word he actually said.
 *
 * The alignment window always reaches a little past the phrase, so the words at
 * its end are simply not reached yet - they are not words he skipped. Only a gap
 * between words he did say can be a missing word, and a mark on a word he never
 * got to is a difference shown on a correct recitation.
 */
function trimTrailingMissing(marks: AlignedWord[]): AlignedWord[] {
  let lastSaid = -1;
  for (let index = 0; index < marks.length; index += 1) {
    const status = marks[index].status;
    if (status === 'ok' || status === 'close' || status === 'wrong') lastSaid = index;
  }
  return marks.filter((mark, index) => index <= lastSaid || mark.status !== 'missing');
}

function scoreAt(
  corpus: RecitationCorpus,
  start: number,
  heard: string[],
  radius: number,
): Candidate {
  // The window is deliberately tight on both sides: a wide one lets the
  // alignment slide the phrase onto a later repetition of the same words and
  // report a position several words past the one it was asked about.
  const from = Math.max(0, start - radius);
  const to = Math.min(corpus.words.length, start + heard.length + radius);
  const expected = expectedSlice(corpus, from, to);
  const alignment = alignRecitation(expected, heard);
  let matched = 0;
  let first = -1;
  let last = -1;
  alignment.words.forEach((word, index) => {
    if (word.status === 'ok' || word.status === 'close') {
      matched += 1;
      if (first < 0) first = index;
      last = index;
    } else if (word.status !== 'missing' && last >= 0) {
      last = index;
    }
  });
  // Words of the page that fall between his first and last word and were never
  // heard count against the score: a tight window otherwise lets a phrase skip
  // them for free and score a perfect one where it does not belong.
  let insideGaps = 0;
  if (first >= 0) {
    for (let index = first; index <= last; index += 1) {
      if (alignment.words[index].status === 'missing') insideGaps += 1;
    }
  }
  const span = matched + insideGaps;
  return {
    start,
    cursor: last < 0 ? from : from + last + 1,
    matched,
    score: span === 0 || heard.length === 0 ? 0 : matched / Math.max(heard.length, span),
    marks: trimTrailingMissing(alignment.words),
  };
}

/** Candidate start positions for a phrase, most trigram hits first. */
function candidateStarts(
  index: TrigramIndex,
  heard: string[],
  options: PositionOptions,
): number[] {
  const hits = new Map<number, number>();
  for (let i = 0; i + 2 < heard.length; i += 1) {
    const list = index.get(
      `${skeletonWord(heard[i])} ${skeletonWord(heard[i + 1])} ${skeletonWord(heard[i + 2])}`,
    );
    if (!list) continue;
    for (const at of list) {
      const start = at - i;
      if (start < 0) continue;
      hits.set(start, (hits.get(start) ?? 0) + 1);
    }
  }
  return [...hits.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, options.maxCandidates)
    .map(([start]) => start);
}

/** Positions closer than this are the same reading of the same words. */
const SAME_PLACE = 8;

function tryLock(
  corpus: RecitationCorpus,
  index: TrigramIndex,
  heard: string[],
  options: PositionOptions,
  anchor: { from: number; to: number } | null = null,
): Candidate | null {
  if (heard.length < options.minLockWords) return null;
  const all = candidateStarts(index, heard, options);
  const starts = anchor ? all.filter((start) => start >= anchor.from && start <= anchor.to) : all;
  if (starts.length === 0) return null;

  const scored = new Map<number, Candidate>();
  const scoreOf = (start: number): Candidate => {
    let candidate = scored.get(start);
    if (!candidate) {
      candidate = scoreAt(corpus, start, heard, options.searchRadius);
      scored.set(start, candidate);
    }
    return candidate;
  };

  let best: Candidate | null = null;
  for (const start of starts) {
    const candidate = scoreOf(start);
    if (!best || candidate.score > best.score) best = candidate;
  }
  if (!best || best.score < options.lockThreshold) return null;

  let runnerUp = 0;
  for (const start of starts) {
    if (Math.abs(start - best.start) <= SAME_PLACE) continue;
    const candidate = scoreOf(start);
    if (candidate.score > runnerUp) runnerUp = candidate.score;
  }
  // The phrase fits somewhere else just as well: he could be at either place.
  // Unless one of those places is on the page in front of him, in which case
  // that is the one he means.
  if (best.score - runnerUp < options.lockMargin) {
    if (anchor) {
      let anchored: Candidate | null = null;
      for (const start of starts) {
        if (start < anchor.from || start > anchor.to) continue;
        const candidate = scoreOf(start);
        if (!anchored || candidate.score > anchored.score) anchored = candidate;
      }
      if (anchored && anchored.score >= best.score - 1e-9) return anchored;
    }
    return null;
  }
  return best;
}

type TrackResult = {
  cursor: number;
  matched: number;
  score: number;
  /** Whether the phrase really fits the text at the cursor. */
  fits: boolean;
  marks: AlignedWord[];
};

/**
 * How many words of a phrase must match before it counts as the same words.
 *
 * A third of a phrase may be heard wrong and still be the right place - the
 * words that did match are shown as differences, which is the whole point of
 * the feature. Short phrases get no slack, because two matching words can be
 * found almost anywhere.
 */
/**
 * How much of a phrase must still sit at the cursor for a phrase that does not
 * fit to count as a slip rather than as a move to another place. One matching
 * word is a coincidence that happens all over the Quran; two is a phrase he is
 * still reciting where he was.
 */
const MIN_WORDS_AT_PLACE = 2;

function matchedRequired(heardLength: number): number {
  return Math.max(1, heardLength - Math.floor(heardLength / 3));
}

function track(
  corpus: RecitationCorpus,
  cursor: number,
  heard: string[],
  options: PositionOptions,
  partial = false,
): TrackResult {
  const back = Math.min(Math.max(0, cursor), options.backtrackWords);
  const from = cursor - back;
  const to = Math.min(corpus.words.length, cursor + heard.length + options.lookaheadWords);
  const expected = expectedSlice(corpus, from, to);
  const check = alignChunk(expected, back, heard, Number.POSITIVE_INFINITY, back);
  // A written word after the last word he actually said is not a word he
  // skipped: the window simply ended before he reached it. Only a gap between
  // words he did say can be a missing word.
  const marks = trimTrailingMissing(check.marks);
  let written = 0;
  for (const mark of marks) {
    if (mark.status !== 'extra') written += 1;
  }
  // Where the alignment decided the phrase starts, in corpus coordinates.
  const start = from + check.nextCursor - written;

  let matched = 0;
  let first = -1;
  let last = -1;
  let ordinal = 0;
  for (const mark of marks) {
    if (mark.status === 'extra') continue;
    const at = start + ordinal;
    ordinal += 1;
    if (mark.status === 'ok' || mark.status === 'close') {
      matched += 1;
      if (first < 0) first = at;
      last = at;
    }
  }

  // Matching words scattered over a dozen written words are not one phrase:
  // the same handful of short words occur everywhere in the Quran.
  const span = last < 0 ? 0 : last - first + 1;
  const nearCursor =
    first >= cursor - options.backtrackWords && first <= cursor + 3;
  // A partial is a window of the last few seconds, not an utterance: it can
  // begin and end mid-word and drop words in the middle, so the bar it has to
  // clear is "some of this is here, and it is here in order", never "most of
  // what I heard is here". Silence in a window is not evidence about him.
  const fits = partial
    ? matched >= Math.min(2, Math.max(1, heard.length - 2)) && span > 0 && span <= heard.length + 4 && nearCursor
    : matched >= matchedRequired(heard.length) && span > 0 && span <= heard.length + 2 && nearCursor;

  // The place he has reached is the last word of the phrase that actually
  // matched, not the end of the window: the written words after it are words he
  // has not said yet, and moving onto them paints the page ahead of his voice.
  const reached = last < 0 ? cursor : Math.min(corpus.words.length, last + 1);
  return {
    // The page only ever moves forward: a phrase that re-reads words already
    // passed leaves the position where it was rather than flipping back.
    cursor: Math.max(cursor, reached),
    matched,
    score: heard.length === 0 ? 0 : matched / heard.length,
    fits,
    marks,
  };
}

export type PositionTracker = {
  /** Where he is now, or null while searching. */
  readonly position: RecitationPosition | null;
  readonly status: PositionStatus;
  /**
   * Judges the words of one phrase, or one partial transcript from the socket.
   * A partial is evidence about the last few seconds, never a whole utterance.
   */
  feed(heardWords: string[], options?: { partial?: boolean }): PositionUpdate;
  /** Forgets the position, as when the session starts or he stops. */
  reset(): void;
  /** The page on screen, used only to settle a tie between two places. */
  setAnchor(anchor: RecitationAnchor | null): void;
};

export function positionOf(corpus: RecitationCorpus, cursor: number): RecitationPosition | null {
  if (cursor < 0 || cursor >= corpus.words.length) return null;
  const ref = corpus.refs[cursor];
  return {
    surahNumber: ref.surahNumber,
    ayahNumber: ref.ayahNumber,
    position: ref.position,
    cursor,
  };
}

export function createPositionTracker(
  corpus: RecitationCorpus,
  options: Partial<PositionOptions> = {},
  index?: TrigramIndex,
): PositionTracker {
  const settings: PositionOptions = { ...DEFAULT_POSITION_OPTIONS, ...options };
  const trigrams = index ?? trigramIndexOf(corpus, settings);

  let cursor: number | null = null;
  let status: PositionStatus = 'searching';
  let anchorRange: { from: number; to: number } | null = null;
  /** The page on screen plus one ayah each side: the only place a lock may land. */
  let lockWindow: { from: number; to: number } | null = null;
  let anchorKey = '';
  let misses = 0;
  let pending: string[] = [];

  /** True when the cursor has reached the last word of the page on screen. */
  function atEndOfPlace(): boolean {
    const end = anchorRange ? anchorRange.to + 1 : corpus.words.length;
    return cursor !== null && cursor >= end;
  }

  const empty: PositionUpdate = {
    status: 'searching',
    position: null,
    matched: 0,
    heard: 0,
    confidence: 0,
    marks: [],
  };

  function update(partial: PositionUpdate): PositionUpdate {
    status = partial.status;
    return partial;
  }

  return {
    get position() {
      return cursor === null ? null : positionOf(corpus, cursor);
    },
    get status() {
      return status;
    },
    reset() {
      cursor = null;
      status = 'searching';
      misses = 0;
      pending = [];
    },
    /** The page on screen, used only to settle a tie between two places. */
  setAnchor(anchor: RecitationAnchor | null): void {
    const key = anchor ? `${anchor.surahNumber}:${anchor.fromAyah}:${anchor.toAyah}` : '';
    if (key === anchorKey) return;
    anchorKey = key;
    anchorRange = anchor ? anchorSlice(corpus, anchor) : null;
    lockWindow = anchor ? anchorWindow(corpus, anchor) : null;
  },

  feed(heardWords: string[], options: { partial?: boolean } = {}): PositionUpdate {
      const isPartial = options.partial === true;
      const heard = heardWords.map(normalizeWord).filter((word) => word.length > 0);
      if (heard.length === 0) {
        return update({ ...empty, status });
      }

      if (cursor === null) {
        // A window from the socket is self-contained: it covers the last few
        // seconds and the next window covers them again, so keeping the words of
        // one and adding the next would stack the same words twice and place
        // nothing. Only phrases that do not overlap are accumulated.
        if (!isPartial) {
          pending = pending.concat(heard).slice(-settings.pendingLimit);
        }
        const wordsInHand = isPartial ? heard.length : pending.length;
        const lock = tryLock(corpus, trigrams, isPartial ? heard : pending, settings, lockWindow);
        if (!lock) {
          return update({ ...empty, status: 'searching', heard: heard.length });
        }
        cursor = lock.cursor;
        misses = 0;
        pending = [];
        // The words that placed him are words he really said, so the first
        // phrase paints them instead of leaving the page silent until the next
        // one arrives.
        return update({
          status: 'following',
          position: positionOf(corpus, cursor),
          matched: lock.matched,
          heard: wordsInHand,
          confidence: lock.score,
          marks: lock.marks,
        });
      }

      // The first and last word of a window are where the model is least sure:
      // a window opens and closes mid-word, and a half-heard word at the edge is
      // not something he got wrong. They are left out of the judgement, and the
      // next overlapping window will judge them properly.
      const judged = isPartial && heard.length > 3 ? heard.slice(1, -1) : heard;
      const result = track(corpus, cursor, judged, settings, isPartial);
      if (result.fits && result.score >= settings.trackThreshold) {
        cursor = result.cursor;
        misses = 0;
        return update({
          status: 'following',
          position: positionOf(corpus, cursor),
          matched: result.matched,
          heard: heard.length,
          confidence: result.score,
          marks: result.marks,
        });
      }

      // A partial transcript is a window over the last few seconds: it opens and
      // closes mid-word, it can drop a word, and it can be wrong as a whole. It
      // is evidence, never an utterance - so it either fits and moves him, or it
      // says nothing at all. It never accuses him, never drags him elsewhere and
      // never clears the place.
      if (isPartial) {
        // The window did not clear the following bar, but it does fit here: the
        // words are his, in order, at this place. What it shows - including a
        // word he said differently - is shown. Only a window that fits nowhere
        // near the cursor stays silent, because silence is not an accusation.
        const here =
          result.fits &&
          status === 'following' &&
          result.matched >= MIN_WORDS_AT_PLACE &&
          result.score >= settings.trackThreshold * 0.75;
        return update({
          status: 'uncertain',
          position: positionOf(corpus, Math.min(cursor, corpus.words.length - 1)),
          matched: here ? result.matched : 0,
          heard: heard.length,
          confidence: result.score,
          marks: here ? result.marks : [],
        });
      }

      misses += 1;
      const stillHere = result.matched >= MIN_WORDS_AT_PLACE;

      // Almost none of the phrase is at this place: he really did move, or he
      // reached the end of what is in front of him. Try to place him again from
      // the words of this phrase first - a repeat at the end of the page lands
      // back on the page - and only then decide.
      if (!stillHere) {
        const retry = heard.slice(-settings.pendingLimit);
        const lock = tryLock(corpus, trigrams, retry, settings, lockWindow);
        const onThisPage =
          lock !== null &&
          (!anchorRange || (lock.cursor >= anchorRange.from - 3 && lock.cursor <= anchorRange.to + 1));
        if (lock && (!atEndOfPlace() || onThisPage)) {
          cursor = lock.cursor;
          misses = 0;
          pending = [];
          return update({
            status: 'following',
            position: positionOf(corpus, cursor),
            matched: lock.matched,
            heard: heard.length,
            confidence: lock.score,
            marks: [],
          });
        }
        // The end of the page is not a lost place: there is simply nothing left
        // in front of him to place a phrase against, and saying "searching"
        // there tells him he is lost when he has finished.
        if (atEndOfPlace()) {
          return update({
            status: 'finished',
            position: positionOf(corpus, Math.min(cursor as number, corpus.words.length - 1)),
            matched: result.matched,
            heard: heard.length,
            confidence: result.score,
            marks: [],
          });
        }
        return update({ ...empty, status: 'searching', heard: heard.length });
      }

      // Part of the phrase is still here, so he is still here: this is a slip,
      // not a move. After a couple of them in a row he may also have moved, so
      // try to place him again - but if that fails, stay where he is. A wrong
      // word is never a reason to forget the place he is reading: that is what
      // made the page go blank exactly when he needed the correction.
      if (misses >= settings.missesBeforeRelock) {
        misses = 0;
        const retry = heard.slice(-settings.pendingLimit);
        const lock = tryLock(corpus, trigrams, retry, settings, anchorRange);
        if (lock) {
          cursor = lock.cursor;
          pending = [];
          return update({
            status: 'following',
            position: positionOf(corpus, cursor),
            matched: lock.matched,
            heard: heard.length,
            confidence: lock.score,
            marks: [],
          });
        }
      }
      return update({
        status: 'uncertain',
        position: positionOf(corpus, cursor),
        matched: result.matched,
        heard: heard.length,
        confidence: result.score,
        marks: result.marks,
      });
    },
  };
}
