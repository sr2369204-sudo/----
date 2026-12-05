/**
 * Quran Lab's calibrated check, built to their documentation.
 *
 * The steps here are /docs/engine steps 1 to 14, in their order, with nothing
 * added. Every number the check compares against comes from the calibration
 * that shipped with the model: this file holds no threshold of its own. The
 * vocabulary ids below are the model's 38 tokens as /docs/engine names them,
 * and they are the only fixed ids here, because the doc fixes them.
 *
 * What it reads: two CTC heads (log_probs, and inter1_log_probs with the word
 * bar folded into blank as `fusion.inter1_prep` says), the expected units of
 * the ayah with the word of each, and the dataset join for lengthening and
 * gemination. What it gives: per site and class the fused log-likelihood ratio
 * of each alternative, the best per class, and the flags per threshold set.
 */

/** The model's 38 tokens (/docs/engine, step 3's preamble). */
export const BLANK = 0;
export const WORD_BAR = 1;
export const FIRST_CONSONANT = 2;
export const LAST_CONSONANT = 29;
export const IKHFHA_NASAL = 30;
export const FIRST_VOWEL = 31;
export const LAST_VOWEL = 36;

const QALQALAH_LETTERS = [3, 6, 9, 17, 22];

/** Sites carry every set; lengthening, qalqalah and gemination carry these two. */
const LENGTHENING_SETS = ['strict', 'balanced'];

/** A CTC head: `frames` rows of `classes` numbers, row by row. */
export type CtcHead = {
  frames: number;
  classes: number;
  values: ArrayLike<number>;
};

/** A probability head (gem, attr_qalqalah): same layout, values are probabilities. */
export type ProbabilityHead = CtcHead;

/** One long vowel of the dataset join, as /docs/engine step 11 reads it. */
export type LengtheningEntry = {
  /** Position in the path, the units without the word bars. */
  unit: number;
  class: string;
  scoring: number[];
};

export type FeedbackInput = {
  /** The ayah's units from `model.reference`, the word bar included. */
  units: number[];
  /** The word of each unit, the word bar included. */
  words: number[];
  lengthening: LengtheningEntry[];
  geminate: number[];
};

export type FeedbackHeads = {
  log_probs: CtcHead;
  inter1_log_probs: CtcHead;
  timing_log_probs: CtcHead;
  attr_qalqalah: ProbabilityHead;
  gem: ProbabilityHead;
};

export type FeedbackOptions = {
  /** The context the take ran in, a key of `calibration.contexts`. */
  context: string;
  /** Checks the learner or the app chose beyond `validated`. */
  optIn?: string[];
  /** Token names from `model.tokens`, for reading labels. Optional. */
  tokenNames?: string[];
};

export type Alternative = {
  alternative: number[];
  label: string;
  llr_log_probs: number;
  llr_inter1: number;
  fused: number;
};

export type SiteResult = {
  i: number;
  window: number[];
  word: number;
  classes: Record<string, Alternative>;
  flagged: Record<string, { classes: string[]; site_class: string | null }>;
};

export type FeedbackResult = {
  path: number[];
  path_word: number[];
  sites: SiteResult[];
  words: Array<{
    word: number;
    fused: number;
    label: string;
    class: string;
    flagged: Record<string, boolean>;
  }>;
  spans: number[][];
  madd: {
    short_vowel_median_frames: number | null;
    items: Array<{
      i: number;
      class: string;
      scoring: number[];
      aared_at_stop: boolean;
      ratio: number | null;
      count: Record<string, number | null>;
      flagged: Record<string, boolean>;
    }>;
  };
  qalqalah: Array<{ i: number; p_burst: number | null; flagged: Record<string, boolean> }>;
  gemination: Array<{ i: number; p_held: number | null; flagged: Record<string, boolean> }>;
  must_flag: Record<string, Array<[number, string]>>;
};

// ---------------------------------------------------------------------------
// arithmetic
// ---------------------------------------------------------------------------

function logAddExp(a: number, b: number): number {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const high = a > b ? a : b;
  const low = a > b ? b : a;
  return high + Math.log1p(Math.exp(low - high));
}

/** The per-head values are clipped on their own, for reading; the fused value is not. */
function clipTo(value: number, clip: [number, number]): number {
  if (!Number.isFinite(value)) return clip[0];
  if (value < clip[0]) return clip[0];
  if (value > clip[1]) return clip[1];
  return value;
}

/** Step 7: fuse the two heads, a result that is not a number becomes -30, then clip. */
function fuse(a: number, llrA: number, llrB: number, clip: [number, number]): number {
  const raw = a * llrA + (1 - a) * llrB;
  const finite = Number.isFinite(raw) ? raw : -30;
  if (finite < clip[0]) return clip[0];
  if (finite > clip[1]) return clip[1];
  return finite;
}

// ---------------------------------------------------------------------------
// step 3: the full-sequence CTC forward log-likelihood
// ---------------------------------------------------------------------------

/**
 * LL(H, S): blank around and between the units, a unit may last several
 * frames, the blank between two different units may be skipped, summed over
 * every path in log space.
 */
export function ctcLogLikelihood(head: CtcHead, sequence: readonly number[]): number {
  const { frames, classes, values } = head;
  const length = sequence.length;
  if (length === 0) {
    let total = 0;
    for (let t = 0; t < frames; t += 1) total += values[t * classes + BLANK];
    return total;
  }
  const states = 2 * length + 1;
  let previous = new Float64Array(states).fill(-Infinity);
  let current = new Float64Array(states);
  previous[0] = values[BLANK];
  previous[1] = values[sequence[0]];
  for (let t = 1; t < frames; t += 1) {
    const row = t * classes;
    for (let s = 0; s < states; s += 1) {
      let total = previous[s];
      if (s >= 1) total = logAddExp(total, previous[s - 1]);
      if (s >= 2 && (s & 1) === 1) {
        const at = (s - 1) / 2;
        if (sequence[at] !== sequence[at - 1]) total = logAddExp(total, previous[s - 2]);
      }
      if (total === -Infinity) {
        current[s] = -Infinity;
      } else {
        const token = (s & 1) === 0 ? BLANK : sequence[(s - 1) / 2];
        current[s] = total + values[row + token];
      }
    }
    const swap = previous;
    previous = current;
    current = swap;
  }
  return logAddExp(previous[states - 1], previous[states - 2]);
}

// ---------------------------------------------------------------------------
// steps 1 and 4: the path, and the sites
// ---------------------------------------------------------------------------

function isVowel(id: number): boolean {
  return id >= FIRST_VOWEL && id <= LAST_VOWEL;
}

function isConsonantOrNasal(id: number): boolean {
  return id >= FIRST_CONSONANT && id <= IKHFHA_NASAL;
}

/** Step 1: the units without the word bars, and the word of each. */
export function pathOf(input: FeedbackInput): { path: number[]; pathWord: number[] } {
  const path: number[] = [];
  const pathWord: number[] = [];
  for (let index = 0; index < input.units.length; index += 1) {
    const unit = input.units[index];
    if (unit === WORD_BAR) continue;
    path.push(unit);
    pathWord.push(input.words[index]);
  }
  return { path, pathWord };
}

/** Step 4: a site starts at each consonant, and its window is that consonant plus a vowel that follows. */
function sitesOf(path: number[], pathWord: number[]): Array<{ i: number; window: number[] }> {
  const sites: Array<{ i: number; window: number[] }> = [];
  for (let i = 0; i < path.length; i += 1) {
    const unit = path[i];
    if (unit < FIRST_CONSONANT || unit > LAST_CONSONANT) continue;
    const window = [unit];
    if (i + 1 < path.length && isVowel(path[i + 1])) window.push(path[i + 1]);
    sites.push({ i, window });
  }
  return sites;
}

// ---------------------------------------------------------------------------
// steps 5 and 6: the alternatives, and the class of each
// ---------------------------------------------------------------------------

type AlternativeDraft = {
  window: number[];
  position: number;
  kind: 'sub' | 'del' | 'ins';
  class: string;
};

function substitutionClass(from: number, to: number): string {
  if (isVowel(from) && isVowel(to)) {
    const sameVowel = (from - FIRST_VOWEL) % 3 === (to - FIRST_VOWEL) % 3;
    if (sameVowel) return from <= 33 ? 'short_to_long' : 'long_to_short';
    return 'vowel_sub';
  }
  return 'cons_sub';
}

function deletionClass(unit: number): string {
  return isVowel(unit) ? 'vowel_del' : 'cons_del';
}

/**
 * Step 5, in its order: for each position of the window, every substitution in
 * ascending id, then the deletion, then for a consonant or the ikhfa nasal with
 * no vowel after it inside the window, the insertion of each vowel.
 */
function alternativesOf(window: number[], dropEmpty: boolean): AlternativeDraft[] {
  const out: AlternativeDraft[] = [];
  for (let position = 0; position < window.length; position += 1) {
    const unit = window[position];
    const group = isConsonantOrNasal(unit)
      ? { from: FIRST_CONSONANT, to: IKHFHA_NASAL }
      : isVowel(unit)
        ? { from: FIRST_VOWEL, to: LAST_VOWEL }
        : null;
    if (group) {
      for (let other = group.from; other <= group.to; other += 1) {
        if (other === unit) continue;
        const changed = window.slice();
        changed[position] = other;
        out.push({ window: changed, position, kind: 'sub', class: substitutionClass(unit, other) });
      }
    }
    const deleted = window.slice(0, position).concat(window.slice(position + 1));
    if (!(dropEmpty && deleted.length === 0)) {
      out.push({ window: deleted, position, kind: 'del', class: deletionClass(unit) });
    }
    const vowelFollows = position + 1 < window.length && isVowel(window[position + 1]);
    if (isConsonantOrNasal(unit) && !vowelFollows) {
      for (let vowel = FIRST_VOWEL; vowel <= LAST_VOWEL; vowel += 1) {
        const inserted = window.slice(0, position + 1).concat([vowel], window.slice(position + 1));
        out.push({ window: inserted, position, kind: 'ins', class: 'vowel_ins' });
      }
    }
  }
  return out;
}

function labelOf(draft: AlternativeDraft, names: string[] | undefined): string {
  const name = (id: number): string => (names && names[id] !== undefined ? names[id] : String(id));
  if (draft.kind === 'sub') return `sub${draft.position}:${name(draft.window[draft.position])}`;
  if (draft.kind === 'del') return `del${draft.position}`;
  return `ins${draft.position}:${name(draft.window[draft.position + 1])}`;
}

// ---------------------------------------------------------------------------
// steps 2, 7 and 8: the two heads, the evidence, the best per class
// ---------------------------------------------------------------------------

type Fusion = {
  heads: [string, string];
  a: Record<string, number>;
  clip: [number, number];
};

function prepareInter1(head: CtcHead): CtcHead {
  // `fusion.inter1_prep`: in every frame, blank becomes log(exp(blank) +
  // exp(word bar)), and the word bar becomes minus infinity.
  const values = Float64Array.from(head.values as ArrayLike<number>);
  const { frames, classes } = head;
  for (let t = 0; t < frames; t += 1) {
    const row = t * classes;
    values[row + BLANK] = logAddExp(values[row + BLANK], values[row + WORD_BAR]);
    values[row + WORD_BAR] = -Infinity;
  }
  return { frames, classes, values };
}

function weightFor(fusion: Fusion, cls: string): number {
  const a = fusion.a[cls];
  return a === undefined ? fusion.a.default : a;
}

// ---------------------------------------------------------------------------
// step 10: the spans
// ---------------------------------------------------------------------------

type State = { token: number; blank: boolean };

function statesOf(path: number[], pathWord: number[]): State[] {
  const states: State[] = [{ token: BLANK, blank: true }];
  let word = -1;
  for (let i = 0; i < path.length; i += 1) {
    if (pathWord[i] !== word) {
      if (word !== -1) states.push({ token: BLANK, blank: true });
      word = pathWord[i];
    }
    states.push({ token: path[i], blank: false });
  }
  states.push({ token: BLANK, blank: true });
  return states;
}

/**
 * Viterbi over the word structure on timing_log_probs: starts in the first
 * blank or the first unit, stays, moves on, or jumps over a blank to the unit
 * after it, and ends in the last blank or the last unit. On a tie, staying
 * comes before moving and moving before jumping; of the two ends the last blank
 * wins.
 */
export function spansOf(head: CtcHead, path: number[], pathWord: number[]): number[][] {
  const states = statesOf(path, pathWord);
  const count = states.length;
  const { frames, classes, values } = head;
  const negative = -Infinity;
  let score = new Float64Array(count).fill(negative);
  let next = new Float64Array(count);
  const back = new Int8Array(count * frames); // 0 stay, 1 move, 2 jump
  score[0] = values[states[0].token];
  if (count > 1) score[1] = values[classes + states[1].token];
  for (let t = 1; t < frames; t += 1) {
    const row = t * classes;
    for (let s = 0; s < count; s += 1) {
      let best = score[s];
      let from = 0;
      if (s >= 1 && score[s - 1] > best) {
        best = score[s - 1];
        from = 1;
      }
      if (s >= 2 && states[s - 1].blank && score[s - 2] > best) {
        best = score[s - 2];
        from = 2;
      }
      back[t * count + s] = from;
      next[s] = best === negative ? negative : best + values[row + states[s].token];
    }
    const swap = score;
    score = next;
    next = swap;
  }
  let end = count - 1;
  if (score[count - 2] > score[count - 1]) end = count - 2;
  const unitOfState: number[] = [];
  let units = 0;
  for (const state of states) unitOfState.push(state.blank ? -1 : units++);
  const held: number[][] = path.map(() => []);
  let state = end;
  for (let t = frames - 1; t >= 0; t -= 1) {
    const unit = unitOfState[state];
    if (unit >= 0) held[unit].push(t);
    if (t > 0) state -= back[t * count + state];
  }
  return held.map((framesOfUnit, i) => {
    if (framesOfUnit.length === 0) return [i, frames, frames];
    const first = framesOfUnit[framesOfUnit.length - 1];
    const last = framesOfUnit[0];
    return [i, first, last + 1];
  });
}

// ---------------------------------------------------------------------------
// the check
// ---------------------------------------------------------------------------

type Calibration = any;

function statusAllows(status: string | undefined, name: string, optIn: Set<string>): boolean {
  if (status === 'validated') return true;
  if (status === 'off') return false;
  if (status === 'experimental' || status === 'unverified') return optIn.has(name);
  return false;
}

/**
 * Runs the documented check. Nothing is flagged when the calibration is null:
 * the caller gets what was heard and no thresholds of its own in its place.
 */
export function runFeedback(
  heads: FeedbackHeads | null,
  calibration: Calibration | null,
  input: FeedbackInput,
  options: FeedbackOptions,
): FeedbackResult | null {
  const { path, pathWord } = pathOf(input);
  if (!calibration) return null;
  const context = calibration.contexts?.[options.context];
  if (!context) return null;
  const optIn = new Set(options.optIn ?? []);
  const classes: string[] = calibration.classes ?? [];
  const names = options.tokenNames;

  const sitePresets: string[] = Object.keys(calibration.presets ?? {});
  const fusionRaw = context.fusion;
  const fusion: Fusion = {
    heads: fusionRaw.heads,
    a: fusionRaw.a,
    clip: fusionRaw.clip,
  };

  const empty: FeedbackResult = {
    path,
    path_word: pathWord,
    sites: [],
    words: [],
    spans: [],
    madd: { short_vowel_median_frames: null, items: [] },
    qalqalah: [],
    gemination: [],
    must_flag: Object.fromEntries(sitePresets.map((set) => [set, []])),
  };
  if (!heads) return empty;

  const headA = heads[fusion.heads[0] as 'log_probs'];
  const headB = prepareInter1(heads[fusion.heads[1] as 'inter1_log_probs']);
  const baseA = ctcLogLikelihood(headA, path);
  const baseB = ctcLogLikelihood(headB, path);

  const evidence = (sequence: number[]): { llrA: number; llrB: number } => {
    const llrA = ctcLogLikelihood(headA, sequence) - baseA;
    const llrB = ctcLogLikelihood(headB, sequence) - baseB;
    return { llrA, llrB };
  };

  // steps 4 to 9, and the spans of step 10
  const spans = spansOf(heads.timing_log_probs, path, pathWord);
  const sites: SiteResult[] = [];
  for (const site of sitesOf(path, pathWord)) {
    const best: Record<string, Alternative> = {};
    for (const draft of alternativesOf(site.window, false)) {
      const sequence = path
        .slice(0, site.i)
        .concat(draft.window, path.slice(site.i + site.window.length));
      const { llrA, llrB } = evidence(sequence);
      const fused = fuse(weightFor(fusion, draft.class), llrA, llrB, fusion.clip);
      const previous = best[draft.class];
      if (!previous || fused > previous.fused) {
        best[draft.class] = {
          alternative: draft.window,
          label: labelOf(draft, names),
          llr_log_probs: clipTo(llrA, fusion.clip),
          llr_inter1: clipTo(llrB, fusion.clip),
          fused,
        };
      }
    }
    const flagged: SiteResult['flagged'] = {};
    for (const set of sitePresets) {
      const shown: string[] = [];
      for (const cls of classes) {
        const entry = best[cls];
        if (!entry) continue;
        const calibrationSite = context.sites[cls];
        if (!calibrationSite) continue;
        if (!statusAllows(calibrationSite.status, cls, optIn)) continue;
        const threshold = calibrationSite.thresholds[set];
        if (threshold === undefined) continue;
        if (entry.fused > threshold) shown.push(cls);
      }
      let siteClass: string | null = null;
      let top = -Infinity;
      for (const cls of shown) {
        if (best[cls].fused > top) {
          top = best[cls].fused;
          siteClass = cls;
        }
      }
      flagged[set] = { classes: shown, site_class: siteClass };
    }
    sites.push({ i: site.i, window: site.window, word: pathWord[site.i], classes: best, flagged });
  }

  for (const set of sitePresets) {
    empty.must_flag[set] = sites
      .filter((site) => site.flagged[set].site_class !== null)
      .map((site) => [site.i, site.flagged[set].site_class as string] as [number, string]);
  }

  // step 14: the per-word readout, when the context has a word block
  const wordBlock = context.word;
  const words: FeedbackResult['words'] = [];
  if (wordBlock && wordBlock.presets) {
    const wordPresets: string[] = Object.keys(wordBlock.presets);
    const lastWord = pathWord.length > 0 ? pathWord[pathWord.length - 1] : -1;
    for (let word = 0; word <= lastWord; word += 1) {
      const positions: number[] = [];
      for (let i = 0; i < path.length; i += 1) if (pathWord[i] === word) positions.push(i);
      if (positions.length === 0) continue;
      const window = positions.map((i) => path[i]);
      let winner: { fused: number; label: string; class: string } | null = null;
      for (const draft of alternativesOf(window, true)) {
        const sequence = path.slice(0, positions[0]).concat(draft.window, path.slice(positions[0] + window.length));
        const { llrA, llrB } = evidence(sequence);
        const fused = fuse(weightFor(fusion, draft.class), llrA, llrB, fusion.clip);
        if (!winner || fused > winner.fused) {
          winner = { fused, label: labelOf(draft, names), class: draft.class };
        }
      }
      if (!winner) continue;
      const flagged: Record<string, boolean> = {};
      for (const set of wordPresets) {
        const tau = wordBlock.presets[set].tau;
        const gate = Math.max(tau, wordBlock.floor);
        flagged[set] = winner.fused >= gate && statusAllows(wordBlock.status, 'word', optIn);
      }
      words.push({ word, fused: winner.fused, label: winner.label, class: winner.class, flagged });
    }
  }

  // step 11: lengthening
  const maddBlock = context.madd;
  const maddPresets: string[] = LENGTHENING_SETS.filter((set) => maddBlock?.preset_cuts?.[set]);
  const shortVowels: number[] = [];
  for (let i = 0; i < path.length; i += 1) {
    const unit = path[i];
    if (unit >= FIRST_VOWEL && unit <= 33) shortVowels.push(spans[i][2] - spans[i][1]);
  }
  shortVowels.sort((a, b) => a - b);
  let median: number | null = null;
  if (shortVowels.length > 0) {
    const middle = Math.floor(shortVowels.length / 2);
    median =
      shortVowels.length % 2 === 1
        ? shortVowels[middle]
        : (shortVowels[middle - 1] + shortVowels[middle]) / 2;
  }
  const items: FeedbackResult['madd']['items'] = [];
  const entries = new Map<number, LengtheningEntry>();
  for (const entry of input.lengthening ?? []) entries.set(entry.unit, entry);
  const longVowels: number[] = [];
  for (let i = 0; i < path.length; i += 1) if (path[i] >= 34 && path[i] <= 36) longVowels.push(i);
  for (const i of maddBlock ? longVowels : []) {
    const entry = entries.get(i);
    let cls = entry ? entry.class : null;
    let scoring = entry ? entry.scoring.slice() : null;
    let aared = false;
    const atStop =
      i + 1 === path.length - 1 && path[i + 1] >= FIRST_CONSONANT && path[i + 1] <= LAST_CONSONANT;
    if (atStop && (cls === null || cls === 'fixed2')) {
      cls = 'free';
      scoring = [2, 4, 6];
      aared = true;
    }
    if (cls === null || scoring === null) continue;
    const readable = median !== null && shortVowels.length >= (maddBlock?.min_short_vowels ?? 0);
    const ratio = readable ? (spans[i][2] - spans[i][1]) / (median as number) : null;
    const count: Record<string, number | null> = {};
    const flagged: Record<string, boolean> = {};
    const maddShows = statusAllows(maddBlock?.status, 'madd', optIn);
    const cutsForClass = maddBlock?.cuts?.[cls];
    const classShows =
      cls === 'lazim' ? statusAllows(cutsForClass?.status, 'lazim', optIn) : true;
    for (const set of maddPresets) {
      if (ratio === null) {
        count[set] = null;
        flagged[set] = false;
        continue;
      }
      const cuts = maddBlock.preset_cuts[set]?.[cls] ?? maddBlock.cuts?.[cls] ?? maddBlock.cuts.free;
      const low = cuts['2|4'];
      const high = cuts['4|6'] > low ? cuts['4|6'] : low;
      const read = ratio < low ? 2 : ratio < high ? 4 : 6;
      count[set] = read;
      flagged[set] = maddShows && classShows && !scoring.includes(read);
    }
    items.push({ i, class: cls, scoring, aared_at_stop: aared, ratio, count, flagged });
  }

  // step 12: qalqalah
  const qalqalahBlock = context.qalqalah;
  const qalqalahPresets: string[] = LENGTHENING_SETS.filter((set) => qalqalahBlock?.preset_tau?.[set]);
  const qalqalah: FeedbackResult['qalqalah'] = [];
  for (let i = 0; qalqalahBlock && i < path.length; i += 1) {
    if (!QALQALAH_LETTERS.includes(path[i])) continue;
    if (i + 1 < path.length && isVowel(path[i + 1])) continue;
    const end = spans[i][2];
    const from = end + 2;
    const last = heads.attr_qalqalah.frames - 1;
    let pBurst: number | null = null;
    if (from <= last) {
      const to = Math.min(end + 13, last);
      let total = 0;
      for (let frame = from; frame <= to; frame += 1) {
        const row = frame * heads.attr_qalqalah.classes;
        total += heads.attr_qalqalah.values[row + 1] + heads.attr_qalqalah.values[row + 2];
      }
      pBurst = total / (to - from + 1);
    }
    const flagged: Record<string, boolean> = {};
    for (const set of qalqalahPresets) {
      const tau = qalqalahBlock.preset_tau[set] ?? qalqalahBlock.tau;
      flagged[set] =
        pBurst !== null && statusAllows(qalqalahBlock.status, 'qalqalah', optIn) && pBurst < tau;
    }
    qalqalah.push({ i, p_burst: pBurst, flagged });
  }

  // step 13: gemination
  const geminationBlock = context.gemination;
  const geminationPresets: string[] = LENGTHENING_SETS.filter((set) => geminationBlock?.preset_tau?.[set]);
  const gemination: FeedbackResult['gemination'] = [];
  for (const i of geminationBlock ? input.geminate ?? [] : []) {
    const span = spans[i];
    if (!span) continue;
    const from = span[1];
    const to = Math.max(span[2] - 1, from);
    let total = 0;
    for (let frame = from; frame <= to; frame += 1) {
      total += heads.gem.values[frame * heads.gem.classes + 1];
    }
    const pHeld = total / (to - from + 1);
    const flagged: Record<string, boolean> = {};
    for (const set of geminationPresets) {
      const tau = geminationBlock.preset_tau[set] ?? geminationBlock.tau;
      flagged[set] = statusAllows(geminationBlock.status, 'gemination', optIn) && pHeld < tau;
    }
    gemination.push({ i, p_held: pHeld, flagged });
  }

  return {
    path,
    path_word: pathWord,
    sites,
    words,
    spans,
    madd: { short_vowel_median_frames: median, items },
    qalqalah,
    gemination,
    must_flag: empty.must_flag,
  };
}
