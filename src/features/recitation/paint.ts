/**
 * Turns the verdicts on a phrase into the colour of the words on the page.
 *
 * His rule for the page: nothing changes. Not the font, not the frame, not the
 * spacing, not the gestures - the only thing that moves is a word's colour, and
 * every word goes back to normal when he stops. So this module produces nothing
 * but a list of "this word is matched, that one differs" and a script that adds
 * a class to the word element the page already has. No markup is rewritten, no
 * style attribute is set, no element is created.
 *
 * What counts as a confirmed difference: a word he recited in place of another
 * one. A word he did not say at all is left alone - a pause, a breath or the
 * recogniser dropping a word are all more likely than a skipped word, and
 * painting it red would accuse him of a mistake the app cannot prove.
 */
import type { AlignedWord } from './align.ts';
import type { PositionUpdate } from './position.ts';

export type WordMarkState = 'ok' | 'wrong';

export type WordMark = {
  surahNumber: number;
  ayahNumber: number;
  /** 1-based position of the word inside its ayah. */
  position: number;
  state: WordMarkState;
};

function keyOf(mark: { surahNumber: number; ayahNumber: number; position: number }): string {
  return `${mark.surahNumber}:${mark.ayahNumber}:${mark.position}`;
}

/** The marks of one judged phrase. Words with no verdict are left out. */
export function marksFromUpdate(update: PositionUpdate): WordMark[] {
  const marks: WordMark[] = [];
  const seen = new Map<string, number>();
  for (const word of update.marks as AlignedWord[]) {
    if (!word.surahNumber || !word.ayahNumber || !word.position) continue;
    const state: WordMarkState | null =
      word.status === 'ok' || word.status === 'close'
        ? 'ok'
        : word.status === 'wrong'
          ? 'wrong'
          : null;
    if (!state) continue;
    const mark: WordMark = {
      surahNumber: word.surahNumber,
      ayahNumber: word.ayahNumber,
      position: word.position,
      state,
    };
    const key = keyOf(mark);
    const at = seen.get(key);
    if (at === undefined) {
      seen.set(key, marks.length);
      marks.push(mark);
    } else {
      // The same word can appear twice in one alignment when he repeats it; the
      // later verdict is the one he finished on.
      marks[at] = mark;
    }
  }
  return marks;
}

/**
 * Adds a phrase's marks to the ones already on the page.
 *
 * The page keeps what he recited before: a word stays green after he has moved
 * on, so the page reads as a record of the session rather than a moving dot.
 */
export function mergeMarks(previous: WordMark[], next: WordMark[], limit = 600): WordMark[] {
  const merged = previous.slice();
  const at = new Map<string, number>();
  merged.forEach((mark, index) => at.set(keyOf(mark), index));
  for (const mark of next) {
    const key = keyOf(mark);
    const index = at.get(key);
    if (index === undefined) {
      at.set(key, merged.length);
      merged.push(mark);
    } else {
      merged[index] = mark;
    }
  }
  return merged.length > limit ? merged.slice(merged.length - limit) : merged;
}

/**
 * The script that paints the page.
 *
 * Entries are `[surah, ayah, position, wrong]` because a page update runs on
 * every phrase and the shorter the string the less it costs to hand to the
 * WebView. Nothing but numbers and the function name goes into it.
 */
export function recitationStatesScript(marks: WordMark[]): string {
  const entries = marks.map((mark) => [
    mark.surahNumber,
    mark.ayahNumber,
    mark.position,
    mark.state === 'wrong' ? 1 : 0,
  ]);
  return `window.setRecitationStates?.(${JSON.stringify(entries)}); true;`;
}

/** The same marks in the compact form the page takes. */
export function statesFrom(marks: WordMark[]): Array<[number, number, number, number]> {
  return marks.map((mark) => [
    mark.surahNumber,
    mark.ayahNumber,
    mark.position,
    mark.state === 'wrong' ? 1 : 0,
  ]);
}

/** The script that puts every word back to how the page draws it. */
export function clearRecitationScript(): string {
  return 'window.setRecitationStates?.([]); true;';
}
