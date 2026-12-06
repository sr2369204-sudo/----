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
// vocabulary. It carries no word boundary at all: a whole Al-Fatiha take
// settles as a flat run of sounds. The words therefore come from
// `model.reference`, whose units do carry the boundary between words, and the
// settled sounds are lined up against that path instead.
//
// The comparison is forgiving on purpose. He does not want tajweed judged, and
// a word is only red when it is clearly not the word in the text:
//  - vowels and madd never count, and a held consonant counts once, so a long
//    vowel or a shadda can never decide a word;
//  - a single differing sound in a word that was otherwise said is not enough
//    to mark it: a word needs two wrong sounds, or to have been missed whole;
//  - the place re-anchors at every ayah boundary and after a short stall, so a
//    stop at the end of one ayah cannot push the rest of the page out of step.

/** The ikhfa nasal is read as a noon: a ghunna never marks a word. */
const NASAL = 30;
const NOON = 26;
/** The taa and the haa: a word that ends in ة is read with either. */
const TA = 4;
const HA = 27;
/** How far an expected sound may be skipped and still count as a missing one. */
const MAX_DEL = 3;
/** How many heard sounds may be extra and still be dropped silently. */
const MAX_INS = 3;
/** How far ahead two heard sounds may line up again after a lost place. */
const RESYNC = 8;
/** How far the place may be nudged at an ayah boundary. */
const BOUNDARY = 6;
/** How many sounds before the scope he may say without moving the place. */
const LEAD = 40;
/** How many sounds are needed before the start of the take is placed. */
const LEAD_DECIDE = 4;
/** How many words of the scope the start may be placed past. */
const LEAD_WORDS = 3;
/** How many opening sounds settle that the take starts at the scope's start. */
const LEAD_OPEN = 4;
/** How many words in a row must be wrong before the place is doubted. */
const RUN = 2;
/** How many upcoming sounds are compared when looking for a better place. */
const SPAN = 16;
/** How far ahead that better place may be. */
const LOOK = 48;
/** How much better it must line up before the place moves. */
const GAIN = 2;
/** How many sounds in a row make a run a repeat of what he already read. */
const REPEAT_LEN = 8;
/** How many sounds make a run a repeat when the take ends inside it. */
const REPEAT_MIN = 4;
/** How far back a repeat may be found, in sounds. */
const REPEAT_BACK = 90;
/** How many sounds must line up again for the repeat to be over. */
const REPEAT_RESUME = 6;
/** How few sounds can make a garbled repeat of the word before the place. */
const GARBLE_MIN = 2;
/** How many sounds a garbled repeat may run to. */
const GARBLE_MAX = 4;

function normalise(id: number): number {
  return id === NASAL ? NOON : id;
}

/**
 * A word that ends in ة is read with a ت when he carries on and a ه when he
 * stops. The text is written with the ه and the model settles either one, so
 * both are the word he read and neither is a sound he got wrong.
 */
function taaMarbuta(aligner: Aligner, at: number, sound: number): boolean {
  if (sound !== TA || aligner.path[at] !== HA) return false;
  const word = aligner.word[at];
  return word !== undefined && aligner.wordEnd[word] === at + 1;
}

/** A sound the comparison reads: a consonant of the model's vocabulary. */
export function isSoundUnit(id: number): boolean {
  return Number.isInteger(id) && ((id >= CONS_LO && id <= NASAL) || isLongVowel(id));
}

/** The long vowels the model writes: 34 aa (alef), 35 ii (yaa), 36 uu (waw). A long vowel is pronounced, so it is a sound of the word. */
const LONG_VOWEL_LO = 34;
const LONG_VOWEL_HI = 36;
function isLongVowel(id: number): boolean {
  return Number.isInteger(id) && id >= LONG_VOWEL_LO && id <= LONG_VOWEL_HI;
}

/** How a sound is written on the card: a long vowel is shown as its letter. */
function cardLetter(id: number): string {
  if (id === 34) return '\u0627';
  if (id === 35) return '\u064A';
  if (id === 36) return '\u0648';
  return TOKEN_LETTERS[id] ?? '';
}

/** A held consonant is one sound, however many times the model writes it. */
function collapse(sounds: number[]): number[] {
  const out: number[] = [];
  for (const sound of sounds) {
    if (out.length > 0 && out[out.length - 1] === sound) continue;
    out.push(sound);
  }
  return out;
}

/**
 * The sounds the model has settled so far, in order, as consonants only. Vowels
 * and word bars are dropped, and a held consonant is written once: the
 * comparison is on the word itself, never on a madd or a shadda.
 */
export function heardPath(tokens: LiveToken[] | null, settled: number): number[] | null {
  if (!Array.isArray(tokens)) return null;
  const end =
    Number.isInteger(settled) && settled > 0 ? Math.min(settled, tokens.length) : tokens.length;
  const out: number[] = [];
  for (let i = 0; i < end; i += 1) {
    const token = tokens[i];
    const id = token && typeof token === 'object' ? (token as { id?: unknown }).id : undefined;
    if (typeof id !== 'number' || !Number.isInteger(id)) return null;
    if (isSoundUnit(id)) out.push(normalise(id));
  }
  return collapse(out);
}

export type Aligner = {
  /** The expected sounds of the scope, in order. */
  path: number[];
  /** The word of the scope each expected sound belongs to. */
  word: number[];
  /** For each word, the index in `path` just after its last sound. */
  wordEnd: number[];
  /** The sounds of each word, as the reference has them. */
  wordSounds: number[];
  /** How many of each word's sounds were heard as written. */
  hits: number[];
  /** How many of each word's sounds were heard differently or not at all. */
  diff: number[];
  /** How many heard sounds were spent on each word, matched or not. */
  consumed: number[];
  /** The sounds he actually said for each word, in the order they came. */
  heardOf: number[][];
  /** How many of a word's sounds were given up when the place was doubted. */
  doubted: number[];
  /** Extra sounds heard inside the word that the text does not have (a nasal is not counted). */
  extra: number[];
  /** Every sound heard inside a word, in order: [sound, kind, expected sound]. Kind 1 matched, 2 a different sound, 3 an extra one. */
  seq: [number, number, number][][];
  /** Per path sound: whether it was heard as written at its place. */
  hitAt: boolean[];
  /** The `path` index each ayah of the scope starts at. */
  boundaries: Set<number>;
  /** The next expected sound to line up. */
  ei: number;
  /** How many words are behind the sound and can be judged. */
  reached: number;
  /** The last word any sound of which was heard as written. */
  lastMatched: number;
  /** How many heard sounds have been lined up. */
  heard: number;
  /** Whether the start of the take has been placed (0 undecided, 1 decided). */
  lead: number;
  /** How many times the place was moved to a better position. */
  resyncs: number;
};

/** The path of the whole scope, with the word of every expected sound. */
export function createAligner(units: number[], ayahWordCounts?: number[]): Aligner | null {
  const words = expectedWords(Array.isArray(units) ? units : []);
  const raw: number[] = [];
  const word: number[] = [];
  words.forEach((unitsOfWord, index) => {
    for (const u of unitsOfWord) {
      if (!isSoundUnit(u)) continue;
      raw.push(normalise(u));
      word.push(index);
    }
  });
  if (raw.length === 0) return null;
  // A held consonant is one sound here too, so a shadda matches a single one:
  // the reference's doubled consonant is collapsed exactly the way the heard
  // side collapses the one the model gives, and a shadda can never decide a
  // word in either direction.
  const path: number[] = [];
  const wordOfPath: number[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    if (path.length > 0 && raw[i] === path[path.length - 1] && wordOfPath[wordOfPath.length - 1] === word[i]) {
      continue;
    }
    path.push(raw[i]);
    wordOfPath.push(word[i]);
  }
  const wordEnd: number[] = new Array(words.length).fill(0);
  for (let i = 0; i < path.length; i += 1) wordEnd[wordOfPath[i]] = i + 1;
  for (let w = 1; w < wordEnd.length; w += 1) {
    if (wordEnd[w] < wordEnd[w - 1]) wordEnd[w] = wordEnd[w - 1];
  }
  const boundaries = new Set<number>();
  if (Array.isArray(ayahWordCounts) && ayahWordCounts.length > 1) {
    let start = 0;
    for (let a = 0; a < ayahWordCounts.length - 1; a += 1) {
      start += Math.max(0, ayahWordCounts[a] | 0);
      if (start > 0 && start <= wordEnd.length) {
        const at = wordEnd[start - 1];
        if (at > 0 && at < path.length) boundaries.add(at);
      }
    }
  }
  const wordSounds = new Array(words.length).fill(0);
  for (let i = 0; i < path.length; i += 1) wordSounds[wordOfPath[i]] += 1;
  return {
    path,
    word: wordOfPath,
    wordEnd,
    wordSounds,
    hits: new Array(words.length).fill(0),
    diff: new Array(words.length).fill(0),
    consumed: new Array(words.length).fill(0),
    heardOf: words.map(() => []),
    doubted: new Array(words.length).fill(0),
    extra: new Array(words.length).fill(0),
    seq: words.map(() => []),
    hitAt: new Array(path.length).fill(false),
    boundaries,
    ei: 0,
    reached: 0,
    lastMatched: -1,
    heard: 0,
    lead: 0,
    resyncs: 0,
  };
}

/** Puts an aligner back to the start, keeping the path it was built from. */
export function resetAligner(aligner: Aligner): void {
  aligner.hits.fill(0);
  aligner.diff.fill(0);
  aligner.consumed.fill(0);
  for (const list of aligner.heardOf) list.length = 0;
  aligner.doubted.fill(0);
  aligner.extra.fill(0);
  for (const list of aligner.seq) list.length = 0;
  aligner.hitAt.fill(false);
  aligner.ei = 0;
  aligner.reached = 0;
  aligner.lastMatched = -1;
  aligner.heard = 0;
  aligner.lead = 0;
  aligner.resyncs = 0;
}

/**
 * Lines the newly settled sounds up with the expected path. One pass, forward
 * only: the sounds come in the order he recited them, so the place never moves
 * back. A word is judged only once the sound has passed its last sound.
 */
export function feedAligner(
  aligner: Aligner,
  heard: number[],
  from = aligner.heard,
  final = true,
): void {
  const path = aligner.path;
  const start = Number.isInteger(from) ? Math.max(0, from) : 0;
  // Nothing new to line up, and a shorter list than what is already lined up is
  // never a reason to move the place back.
  if (heard.length <= start) return;
  let i = start;
  // While the take runs, the newest sound is left for the next chunk: every
  // decision below looks one sound ahead, and a sound decided with nothing
  // after it is decided blind. The model writes a nasal for a tanween the text
  // has no consonant for, and a nasal spent blind as a substitution puts every
  // word after it a place out.
  const limit = final ? heard.length : heard.length - 1;
  // Where the take begins is decided once, on the opening sounds rather than on
  // one sound: he may open with an isti'adha or a basmala before the scope, or
  // leave the scope's first word out, and either way the place has to begin
  // where his sound begins. One sound is not evidence enough to move the place,
  // so the decision waits for a few.
  if (aligner.ei === 0 && aligner.lead === 0) {
    if (limit - start < LEAD_DECIDE && !final) {
      aligner.heard = start;
      return;
    }
    const placed = placeStart(aligner, heard, start, limit);
    aligner.ei = placed.path;
    i = placed.heard;
    aligner.lead = 1;
    aligner.reached = reachedAt(aligner, aligner.ei);
  }
  const note = (w: number, hit: boolean): void => {
    if (hit) {
      aligner.hits[w] += 1;
      if (w > aligner.lastMatched) aligner.lastMatched = w;
    } else {
      aligner.diff[w] += 1;
    }
  };
  while (i < limit && aligner.ei < path.length) {
    const sound = heard[i];
    // A repeat of what he already read. Repetition is normal in tasmi3: he goes
    // back over the ayah he just finished and then carries on. Those sounds are
    // not new text, so the place stays where it is, nothing already judged is
    // judged again, and his voice is picked up again where it rejoins the place.
    // Near the live edge there may not be enough sounds yet to tell a repeat
    // from a mistake. When what we have so far is the beginning of a repeat, the
    // decision waits for the next chunk instead of spending his sounds.
    if (
      path[aligner.ei] !== sound &&
      !final &&
      i + REPEAT_LEN > heard.length &&
      repeatPrefix(aligner, heard, i, heard.length)
    ) {
      break;
    }
    if (path[aligner.ei] !== sound && repeatsPassed(aligner, heard, i, heard.length)) {
      // The window is read from every sound the take has, not only the settled
      // ones: a repeat is recognised from the sounds, and the held-back newest
      // sound decides no word here.
      const resume = resumeAt(aligner, heard, i, heard.length);
      i = Math.min(resume > 0 ? resume : limit, limit);
      continue;
    }
    // An ayah boundary is where a stop at the end of the last ayah can leave
    // the sound a little ahead or behind: the place is nudged, never marked.
    if (aligner.boundaries.has(aligner.ei) && path[aligner.ei] !== sound) {
      let forward = -1;
      for (let k = 1; k <= BOUNDARY && i + k < heard.length; k += 1) {
        if (heard[i + k] === path[aligner.ei]) {
          forward = k;
          break;
        }
      }
      if (forward > 0) {
        i += forward;
        continue;
      }
    }
    if (path[aligner.ei] === sound || taaMarbuta(aligner, aligner.ei, sound)) {
      note(aligner.word[aligner.ei], true);
      aligner.hitAt[aligner.ei] = true;
      aligner.consumed[aligner.word[aligner.ei]] += 1;
      aligner.heardOf[aligner.word[aligner.ei]].push(sound);
      aligner.seq[aligner.word[aligner.ei]].push([sound, 1, path[aligner.ei]]);
      aligner.ei += 1;
      i += 1;
      continue;
    }
    // A sound of the text he did not say.
    let skipped = 0;
    for (let d = 1; d <= MAX_DEL && aligner.ei + d < path.length; d += 1) {
      if (path[aligner.ei + d] === sound) {
        skipped = d;
        break;
      }
    }
    if (skipped > 0) {
      for (let d = 0; d < skipped; d += 1) note(aligner.word[aligner.ei + d], false);
      aligner.ei += skipped;
      aligner.reached = reachedAt(aligner, aligner.ei);
      tryResync(aligner, heard, i);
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
      for (let k = 0; k < extra; k += 1) {
        if (heard[i + k] !== NOON && aligner.consumed[aligner.word[aligner.ei]] > 0) {
          aligner.extra[aligner.word[aligner.ei]] += 1;
          aligner.seq[aligner.word[aligner.ei]].push([heard[i + k], 3, path[aligner.ei]]);
        }
      }
      i += extra;
      continue;
    }
    // Two sounds in a row that line up further on: he is somewhere else in the
    // text and what is between was not heard. The words he jumped over are not a
    // doubt: the place is not lost, he simply did not say them, and each one is
    // judged on the sounds it actually got. A word whose only sound is the one
    // that opens the next word is a word he left out, not a word he said.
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
        for (let r = 0; r < jump; r += 1) note(aligner.word[aligner.ei + r], false);
        aligner.ei += jump;
        aligner.reached = reachedAt(aligner, aligner.ei);
        continue;
      }
    }
    // A repeat of the word he just finished that came out garbled. Repetition
    // is normal in tasmi3, and a repeat that is not the word again is still not
    // text: a short run right after a word has closed, lining up with nothing at
    // the place, with his voice picking the place up sound for sound right after
    // it. The run is dropped and the place does not move, so no word pays for
    // it. It is kept tight: only right after a word, only a few sounds, never a
    // run that carries the sound the place is waiting for, and only when the
    // place resumes exactly for two sounds, so a word said wrong at its start
    // and a word left out whole are still his to answer for.
    const garble = garbleSpan(aligner, heard, i, heard.length, final);
    if (garble > 0) {
      i += garble;
      continue;
    }
    if (garble < 0) break;
    // A different sound where the text has this one.
    note(aligner.word[aligner.ei], false);
    aligner.consumed[aligner.word[aligner.ei]] += 1;
    aligner.heardOf[aligner.word[aligner.ei]].push(sound);
    aligner.seq[aligner.word[aligner.ei]].push([sound, 2, path[aligner.ei]]);
    aligner.ei += 1;
    i += 1;
    aligner.reached = reachedAt(aligner, aligner.ei);
    tryResync(aligner, heard, i);
  }
  aligner.heard = aligner.ei >= path.length ? heard.length : Math.min(i, limit);
  aligner.reached = reachedAt(aligner, aligner.ei);
  // The take is over: a word the sound was inside of has all the sounds it will
  // get, so it is judged on them.
  if (final && aligner.ei < path.length) {
    const open = aligner.word[aligner.ei];
    if (open >= aligner.reached && aligner.consumed[open] > 0) aligner.reached = open + 1;
  }
}

/**
 * Where the take begins: the sound of the stream and the place in the reference
 * that line up best over the opening sounds.
 *
 * It allows for what he says before the scope (an isti'adha, a basmala) and for
 * a word of the scope left out at the start. Moving the place past the scope's
 * first word takes real evidence: the opening has to line up with a later word
 * almost sound for sound, because reddening a word he did say is worse than
 * passing one he did not.
 */
function placeStart(
  aligner: Aligner,
  heard: number[],
  from: number,
  end: number,
): { heard: number; path: number } {
  const path = aligner.path;
  // If the take opens with the scope's own first sounds, it starts at the scope's
  // first word. Without this, a word repeated at the very start can look like
  // something he said before the scope, and the whole page reads one word late.
  const opening = Math.min(LEAD_OPEN, end - from, path.length);
  let opensClean = opening > 0;
  for (let k = 0; k < opening; k += 1) {
    if (path[k] !== heard[from + k]) {
      opensClean = false;
      break;
    }
  }
  if (opensClean) return { heard: from, path: 0 };
  const starts: number[] = [0];
  for (let w = 1; w < Math.min(aligner.wordEnd.length, LEAD_WORDS); w += 1) {
    const at = aligner.wordEnd[w - 1];
    if (at > 0 && at < path.length && !starts.includes(at)) starts.push(at);
  }
  let best = 0;
  let bestSkip = 0;
  let bestPath = 0;
  for (const pathAt of starts) {
    for (let skip = 0; skip <= LEAD && from + skip < end; skip += 1) {
      const reach = Math.min(SPAN, end - from - skip, path.length - pathAt);
      let matches = 0;
      for (let k = 0; k < reach; k += 1) {
        if (path[pathAt + k] === heard[from + skip + k]) matches += 1;
      }
      // Moving the place past a word of the scope takes an exact run: the
      // opening has to be that word's sounds, sound for sound. Anything less is
      // a coincidence of letters, and a word he did say must never pay for it.
      if (pathAt > 0 && (matches < 3 || matches !== reach)) continue;
      if (matches > best || (matches === best && matches > 0 && skip + pathAt < bestSkip + bestPath)) {
        best = matches;
        bestSkip = skip;
        bestPath = pathAt;
      }
    }
  }
  if (best < 2) return { heard: from, path: 0 };
  return { heard: from + bestSkip, path: bestPath };
}

/**
 * Whether the sounds heard so far are the beginning of a repeat: every one of
 * them matches a span behind the place. Two sounds are enough to hold a
 * decision back, because the cost of waiting is a beat and the cost of being
 * wrong is a word he read.
 */
/**
 * Whether the coming sounds are a repeat of a span the place has already passed:
 * a run, sound for sound, somewhere behind the place. A long exact run is what
 * separates a repeat from a coincidence of letters.
 */
function repeatsPassed(aligner: Aligner, heard: number[], from: number, end: number): boolean {
  const path = aligner.path;
  const span = Math.min(REPEAT_LEN, end - from);
  if (span < REPEAT_MIN || aligner.ei < REPEAT_MIN) return false;
  const low = Math.max(0, aligner.ei - REPEAT_BACK);
  for (let q = low; q < aligner.ei && q + span <= path.length; q += 1) {
    let k = 0;
    while (k < span && path[q + k] === heard[from + k]) k += 1;
    if (k === span) return true;
  }
  return false;
}

/**
 * Whether the sounds heard so far are the beginning of a repeat: every one of
 * them matches a span behind the place. Two sounds are enough to hold a
 * decision back, because the cost of waiting is a beat and the cost of being
 * wrong is a word he read.
 */
function repeatPrefix(aligner: Aligner, heard: number[], from: number, end: number): boolean {
  const path = aligner.path;
  const span = end - from;
  if (span < 2 || aligner.ei < REPEAT_MIN) return false;
  const low = Math.max(0, aligner.ei - REPEAT_BACK);
  for (let q = low; q < aligner.ei && q + span <= path.length; q += 1) {
    let k = 0;
    while (k < span && path[q + k] === heard[from + k]) k += 1;
    if (k === span) return true;
  }
  return false;
}

/**
 * How many sounds of a garbled repeat to drop here, or zero.
 *
 * The place has to be exactly at the end of a word, so the run sits right after
 * the word it repeats and never inside a new word. The run must not carry the
 * sound the place is waiting for, because that sound is the expected word being
 * said, not a repeat of an old one. And the place has to resume on the next two
 * sounds exactly, so a word left out whole cannot be hidden by this.
 */
function garbleSpan(
  aligner: Aligner,
  heard: number[],
  from: number,
  end: number,
  final: boolean,
): number {
  const path = aligner.path;
  const ei = aligner.ei;
  if (aligner.reached < 1 || ei <= 0 || !aligner.wordEnd.includes(ei)) return 0;
  const run: number[] = [];
  for (let span = 1; span <= GARBLE_MAX; span += 1) {
    if (from + span - 1 >= end) break;
    // The sound the place is waiting for is the expected word being said, not a
    // repeat of one he already read.
    if (heard[from + span - 1] === path[ei]) return 0;
    run.push(heard[from + span - 1]);
    if (span < GARBLE_MIN) continue;
    if (from + span >= end) return final ? 0 : -1;
    if (heard[from + span] !== path[ei]) continue;
    if (ei + 1 >= path.length) return 0;
    if (from + span + 1 >= end) return final ? 0 : -1;
    if (heard[from + span + 1] !== path[ei + 1]) continue;
    return span;
  }
  // The run is still short enough to be a garbled repeat and there are not
  // enough sounds yet to tell: the next chunk decides, and his sounds are kept.
  return run.length > 0 && !final ? -1 : 0;
}

/**
 * Where the repeat ends: the first sound from which what he says lines up with
 * the place again. Returns -1 when the repeat runs past the sounds we have, so
 * the next chunk can look again.
 */
function resumeAt(aligner: Aligner, heard: number[], from: number, end: number): number {
  const path = aligner.path;
  for (let j = from + 1; j < end; j += 1) {
    const span = Math.min(REPEAT_RESUME, end - j, path.length - aligner.ei);
    if (span < 2) break;
    let k = 0;
    while (k < span && path[aligner.ei + k] === heard[j + k]) k += 1;
    if (k === span) return j;
  }
  return -1;
}

function reachedAt(aligner: Aligner, ei: number): number {
  let reached = 0;
  while (reached < aligner.wordEnd.length && aligner.wordEnd[reached] <= ei) reached += 1;
  return reached;
}

/**
 * One word of the scope in letters: the reference's own sounds for it, and the
 * sounds he said for it, so a word he needs to look at can be shown beside what
 * the model heard him say.
 */
export function wordLetters(aligner: Aligner, word: number): {
  expected: string;
  heard: string;
  /** How many sounds the word has in the reference. */
  expectedCount: number;
  /** How many sounds of it the model actually spent on it. */
  heardCount: number;
  /** JSON for the tap card: expected letters, what was heard in order, and the match count. */
  detail: string;
} {
  const end = aligner.wordEnd[word] ?? 0;
  const start = word > 0 ? (aligner.wordEnd[word - 1] ?? 0) : 0;
  const letters = (ids: number[]): string => ids.map((id) => cardLetter(id)).join('');
  const expectedIds = aligner.path.slice(start, end);
  const heardIds = aligner.heardOf[word] ?? [];
  const matched = matchedLetters(aligner, word);
  const detail = JSON.stringify({
    e: expectedIds.map((id) => cardLetter(id)),
    h: (aligner.seq[word] ?? []).map(([sound, kind, want]) => [
      cardLetter(sound),
      kind,
      cardLetter(want),
    ]),
    m: matched,
    n: expectedIds.length,
  });
  return {
    expected: letters(expectedIds),
    heard: letters(heardIds),
    expectedCount: expectedIds.length,
    heardCount: heardIds.length,
    detail,
  };
}

/** How many of the next sounds line up from a place in the path. */
function scoreAt(aligner: Aligner, at: number, heard: number[], from: number): number {
  let score = 0;
  for (let k = 0; k < SPAN && from + k < heard.length && at + k < aligner.path.length; k += 1) {
    if (aligner.path[at + k] === heard[from + k]) score += 1;
  }
  return score;
}

/**
 * One lost place must not redden the rest of the page. When several words in a
 * row come back wrong, the place is doubted: a short window ahead is searched
 * for the position where the coming sounds line up best, and the place moves
 * there once, forward only. The words of the doubtful run go back to plain ink
 * rather than being called wrong, and if nothing lines up better the place
 * simply stays where it is.
 */
function tryResync(aligner: Aligner, heard: number[], from: number): boolean {
  const run: number[] = [];
  for (let w = aligner.reached - 1; w >= 0 && run.length < RUN; w -= 1) {
    if (!isWordWrong(aligner, w)) break;
    run.push(w);
  }
  if (run.length < RUN) return false;
  const base = scoreAt(aligner, aligner.ei, heard, from);
  let best = base;
  let bestAt = 0;
  for (let c = 1; c <= LOOK && aligner.ei + c < aligner.path.length; c += 1) {
    const score = scoreAt(aligner, aligner.ei + c, heard, from);
    if (score > best) {
      best = score;
      bestAt = c;
    }
  }
  if (bestAt > 0 && best >= 2 && best >= base + GAIN) {
    aligner.ei += bestAt;
    aligner.resyncs += 1;
    aligner.reached = reachedAt(aligner, aligner.ei);
    for (const word of run) {
      aligner.diff[word] = 0;
      aligner.doubted[word] += 1;
    }
    return true;
  }
  // Nothing lines up better: the place is not doubted any more, but a run this
  // long is not his recitation either, so those words keep the page's own ink.
  for (const word of run) {
    aligner.diff[word] = 0;
    aligner.doubted[word] += 1;
  }
  return false;
}

/**
 * Whether a word can carry a colour yet: its place in the text has been passed,
 * so nothing more of it is coming.
 *
 * A word is not coloured while it is still being heard. Colouring it then means
 * colouring it on half its sounds, which paints it green before the rest of it
 * arrives, and a green that is never corrected is worse than no colour at all.
 */
export function isWordJudged(aligner: Aligner, index: number): boolean {
  if (index < 0 || index >= aligner.hits.length) return false;
  return index < aligner.reached;
}

/** Whether a word of the text was heard exactly as written, at its own place. */
function heardExactly(aligner: Aligner, index: number): boolean {
  if (index < 0 || index >= aligner.hits.length) return false;
  if (index >= aligner.reached) return false;
  return (
    aligner.wordSounds[index] > 0 &&
    aligner.hits[index] === aligner.wordSounds[index] &&
    aligner.diff[index] === 0 &&
    aligner.doubted[index] === 0
  );
}

/** Letters of the word heard at their place, less the extra sounds put in among them. */
/** Whether a long vowel of the word's pronounced path was not heard. */
function longVowelMissing(aligner: Aligner, index: number): boolean {
  const end = aligner.wordEnd[index] ?? 0;
  const start = index > 0 ? (aligner.wordEnd[index - 1] ?? 0) : 0;
  for (let at = start; at < end; at += 1) {
    if (isLongVowel(aligner.path[at]) && !aligner.hitAt[at]) return true;
  }
  return false;
}

function matchedLetters(aligner: Aligner, index: number): number {
  return Math.max(0, aligner.hits[index] - aligner.extra[index]);
}

/**
 * Whether a word may be painted green: sounds were heard at its place and at
 * least 75% of its letters matched there, with extra sounds put in among them
 * taken off. A word nothing was heard for is never green.
 */
export function isWordConfirmed(aligner: Aligner, index: number): boolean {
  if (index < 0 || index >= aligner.hits.length) return false;
  if (index >= aligner.reached) return false;
  const sounds = aligner.wordSounds[index];
  if (sounds === 0 || aligner.consumed[index] === 0) return false;
  if (longVowelMissing(aligner, index)) return false;
  return matchedLetters(aligner, index) * 4 >= sounds * 3;
}

/**
 * Whether the place around a word can be trusted: the words next to it were
 * heard exactly where the text has them, and the place itself was never
 * doubted there. A place that has drifted produces no such neighbour, and a
 * doubt is not a verdict, so a doubtful word keeps the page's own ink.
 */
function placeIsConfident(aligner: Aligner, index: number): boolean {
  if (aligner.doubted[index] > 0) return false;
  let exact = 0;
  for (let w = 0; w < aligner.reached; w += 1) {
    if (heardExactly(aligner, w)) exact += 1;
  }
  if (exact >= 2) return true;
  for (let k = 1; k <= 2; k += 1) {
    if (heardExactly(aligner, index - k) || heardExactly(aligner, index + k)) return true;
  }
  return false;
}

/**
 * Whether a word is not the word in the text, by his rule: when sounds were
 * heard at the word's place, fewer than 75% of its letters matched means it is
 * a different word (red); 75% or more is green. A word nothing was heard for
 * carries no colour at all.
 */
export function isWordWrong(aligner: Aligner, index: number): boolean {
  if (index < 0 || index >= aligner.hits.length) return false;
  if (index >= aligner.reached) return false;
  const sounds = aligner.wordSounds[index];
  if (sounds === 0) return false;
  // Nothing was heard for the word: it carries no colour at all.
  if (aligner.consumed[index] === 0) return false;
  // Sounds were heard at its place: green from 75% of its letters, red below.
  if (longVowelMissing(aligner, index)) return true;
  return matchedLetters(aligner, index) * 4 < sounds * 3;
}

/** The marks the page paints for the words the sound has passed. */
export function alignerMarks(aligner: Aligner): LiveMark[] {
  const marks: LiveMark[] = [];
  for (let w = 0; w < aligner.reached; w += 1) {
    if (!isWordWrong(aligner, w)) continue;
    marks.push({ index: w, kind: aligner.hits[w] === 0 ? 'missing' : 'sub' });
  }
  return marks;
}

/** How far the page should be revealed: every word he has clearly reached. */
export function alignerProgress(aligner: Aligner): number {
  return Math.max(aligner.reached, aligner.lastMatched + 1);
}

/**
 * The reviews of one ayah's words for the page: a word only gets a colour once
 * something of it was heard, so a word he never reached stays plain ink.
 */
export function wordReviewsFor(
  aligner: Aligner,
  start: number,
  count: number,
): { index: number; flagged: boolean; reasons: string[] }[] {
  const reviews: { index: number; flagged: boolean; reasons: string[] }[] = [];
  for (let k = 0; k < count; k += 1) {
    const word = start + k;
    if (!isWordJudged(aligner, word)) continue;
    const flagged = isWordWrong(aligner, word);
    reviews.push({
      index: k,
      flagged,
      reasons: flagged
        ? [aligner.hits[word] === 0 ? 'لم تُسمع هذه الكلمة' : 'كلمة مختلفة عمّا هو متوقع']
        : [],
    });
  }
  return reviews;
}

// -- The words of the page, so a mark lands on the word it belongs to --------
//
// The page's word list is not the reference's word list. A mushaf page carries
// a pause mark or a sajdah sign as a word of its own, so an ayah can have one
// more word on the page than the reference has, and every mark after that extra
// word lands on its neighbour. The two lists are lined up here by their own
// consonants, and the page index of every reference word is what the page
// paints.

/** The model's fixed token names, the same 38 tokens the engine names. */
export const TOKEN_LETTERS: string[] = [
  '', '|',
  'ء', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ',
  'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
  'ن',
  'a', 'i', 'u',
  'aa', 'ii', 'uu',
  '',
];

const SOUND_LETTERS = new Set(
  TOKEN_LETTERS.slice(CONS_LO, NASAL + 1).filter((letter) => letter.length === 1),
);

/** The consonants of a page's word, in the model's own letters. */
export function lettersOfText(text: string): string {
  const out: string[] = [];
  for (const ch of String(text ?? '')) {
    // A wasl alef and a bare alef are long vowels, not sounds of their own.
    if (ch === '\u0671' || ch === '\u0627' || ch === '\u0649') continue;
    if ('\u0623\u0625\u0622\u0624\u0626\u0621'.includes(ch)) {
      out.push('\u0621');
      continue;
    }
    if (ch === '\u0629') {
      out.push('\u0647');
      continue;
    }
    if (SOUND_LETTERS.has(ch)) out.push(ch);
  }
  return out.join('');
}

/** The consonants of one word of the reference, in the same letters. */
export function lettersOfUnits(units: number[]): string {
  let out = '';
  for (const u of units) {
    if (!isSoundUnit(u) || isLongVowel(u)) continue;
    out += TOKEN_LETTERS[normalise(u)] ?? '';
  }
  return out;
}

/**
 * The page word of every reference word of one ayah. Both lists come from the
 * same Uthmani text, so they match word for word; a page word the reference
 * does not have (a pause mark, a sajdah sign) is stepped over, and a reference
 * word the page does not have is left without a place.
 */
export function mapWords(expected: string[], page: string[]): number[] {
  const out: number[] = new Array(expected.length).fill(-1);
  let j = 0;
  for (let i = 0; i < expected.length; i += 1) {
    if (expected[i] === '') {
      out[i] = j < page.length ? j : -1;
      continue;
    }
    let found = -1;
    for (let k = 0; k < 4 && j + k < page.length; k += 1) {
      if (page[j + k] === expected[i]) {
        found = j + k;
        break;
      }
    }
    if (found < 0 && j < page.length) {
      found = j;
    }
    if (found >= 0) {
      out[i] = found;
      j = found + 1;
    }
  }
  return out;
}
