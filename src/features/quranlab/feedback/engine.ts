/**
 * Quran Lab feedback engine.
 *
 * Implements the calibrated check of the TajweedFormer SDK docs page
 * (https://sdk.quranlab.ai/docs/engine), steps 1-14: the full-sequence CTC
 * forward log-likelihood on two heads, their fusion, the sites and their
 * alternatives, the flags, the timing spans, lengthening, qalqalah, shadda and
 * the per-word readout.
 *
 * Pure TypeScript. No React, React Native, Expo or Node imports, no enums, no
 * namespaces, no parameter properties, no decorators: erasable syntax that runs
 * in Hermes and under `node --experimental-strip-types`. It never reads the
 * decoded text or tokens and never diffs them, and it never hardcodes a
 * threshold: every threshold, cut, weight, status and clip comes from the loaded
 * model's calibration, at the take's context.
 */

// -- The input the app hands the engine -------------------------------------

export type EngineHead = { frames: number; classes: number; values: ArrayLike<number> };
export type LengtheningEntry = { unit: number; class: string; scoring: number[] };

export type EngineInput = {
  heads: Record<string, EngineHead>; // "log_probs","inter1_log_probs","timing_log_probs","attr_qalqalah","gem"
  calibrationJson: string;
  context: string;
  units: number[];
  words?: number[];
  lengthening?: LengtheningEntry[];
  geminate?: number[];
  preset?: string; // default "strict"
  optIn?: string[]; // default []
};

// -- The output -------------------------------------------------------------

export type FeedbackFlag = { index: number; siteClass: string; alternative: number[] };

export type SiteClassEvidence = {
  siteClass: string;
  alternative: number[];
  label: string;
  llrLogProbs: number;
  llrInter1: number;
  fused: number;
};

export type SiteFeedback = {
  index: number;
  window: number[];
  word: number;
  siteClass: string | null; // chosen flagged class at the take's preset
  classes: SiteClassEvidence[];
  flagged: Record<string, string[]>; // set -> flagged class names, calibration order
  flaggedSiteClass: Record<string, string | null>; // set -> chosen flagged class
};

export type WordFeedback = {
  index: number;
  label: string;
  wordClass: string;
  fused: number;
  flagged: Record<string, boolean>;
};

export type MaddFeedback = {
  index: number;
  maddClass: string;
  scoring: number[];
  aaredAtStop: boolean;
  ratio: number | null;
  count: number | null; // count at the take's preset
  counts: Record<string, number | null>;
  flagged: Record<string, boolean>;
};

export type QalqalahFeedback = { index: number; pBurst: number | null; flagged: Record<string, boolean> };
export type GeminationFeedback = { index: number; pHeld: number | null; flagged: Record<string, boolean> };

export type FeedbackResult = {
  path: number[];
  pathWord: number[];
  spans: number[][]; // per unit: [unitIndex, firstFrame, frameAfterLast]
  sites: SiteFeedback[];
  words: WordFeedback[];
  madd: MaddFeedback[];
  maddMedian: number | null; // median short-vowel span in frames, or null
  qalqalah: QalqalahFeedback[];
  gemination: GeminationFeedback[];
  mustFlag: Record<string, string[]>; // set -> "index:class" of each flagged site
};

// -- The model's vocabulary and fixed ids -----------------------------------

const NEG = -1e30;
const WORD_BAR = 1;
const CONS_LO = 2;
const CONS_HI = 29;
const NASAL = 30;
const VOWEL_LO = 31;
const VOWEL_HI = 36;
const SHORT_LO = 31;
const SHORT_HI = 33;
const QALQALAH_IDS = [3, 6, 9, 17, 22];
const LENGTHENING_SETS = ['strict', 'balanced'];
const WORD_SETS = ['strict', 'general', 'beginner'];

// The model's fixed token names (38 tokens, named by model.tokens). These are
// vocabulary names used for the readout labels, not calibration thresholds.
const TOKEN_NAMES: string[] = [
  '', '|',
  'ء', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
  'نّ',
  'a', 'i', 'u',
  'aa', 'ii', 'uu',
  '',
];

// -- Small helpers ----------------------------------------------------------

function logaddexp(a: number, b: number): number {
  if (a === NEG) return b;
  if (b === NEG) return a;
  const m = a > b ? a : b;
  return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
}

function clip(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function isConsonant(u: number): boolean {
  return u >= CONS_LO && u <= CONS_HI;
}
function isConsOrNasal(u: number): boolean {
  return u >= CONS_LO && u <= NASAL;
}
function isVowel(u: number): boolean {
  return u >= VOWEL_LO && u <= VOWEL_HI;
}
function isShortVowel(u: number): boolean {
  return u >= SHORT_LO && u <= SHORT_HI;
}
function tokenName(id: number): string {
  return TOKEN_NAMES[id] !== undefined ? TOKEN_NAMES[id] : '';
}

/** Step 6: the class of a vowel-for-vowel substitution. */
function vowelSubClass(from: number, to: number): string {
  if ((from === 31 && to === 34) || (from === 32 && to === 35) || (from === 33 && to === 36)) return 'short_to_long';
  if ((from === 34 && to === 31) || (from === 35 && to === 32) || (from === 36 && to === 33)) return 'long_to_short';
  return 'vowel_sub';
}

/**
 * Whether a check shows: validated by default, experimental/unverified only
 * when opted in, off never (opt-in cannot bring an off check back).
 */
function statusShows(status: string | undefined, checkName: string, optIn: Record<string, boolean>): boolean {
  if (status === 'validated') return true;
  if (status === 'experimental' || status === 'unverified') return optIn[checkName] === true;
  return false;
}

// -- Step 2/3: the CTC forward log-likelihood --------------------------------

/** Fold the word bar into blank for head B, as `fusion.inter1_prep` says. */
function* foldInter1(head: EngineHead): Steps<EngineHead> {
  const F = head.frames;
  const C = head.classes;
  const V = head.values;
  const out = new Float64Array(F * C);
  for (let t = 0; t < F; t++) {
    if ((t & YIELD_MASK_FAST) === 0) yield;
    const b = t * C;
    for (let k = 0; k < C; k++) out[b + k] = V[b + k];
    out[b] = logaddexp(V[b], V[b + 1]);
    out[b + 1] = NEG;
  }
  return { frames: F, classes: C, values: out };
}

/** Full-sequence CTC forward log-likelihood of S on head H (log space). */
function* ctcForward(head: EngineHead, S: number[]): Steps<number> {
  const F = head.frames;
  const C = head.classes;
  const V = head.values;
  const L = S.length;
  const NS = 2 * L + 1;
  // The class each state emits (0 = blank, S[k] for the k-th unit) and whether
  // the two-frame jump is open into it (its unit differs from the one before).
  // Both depend on S alone, so they are built once per call instead of being
  // read and compared in every frame of every state.
  const emitClass = new Int32Array(NS);
  const jumpOpen = new Uint8Array(NS);
  for (let s = 1; s < NS; s += 2) {
    const k = (s - 1) >> 1;
    emitClass[s] = S[k];
    if (k > 0 && S[k] !== S[k - 1]) jumpOpen[s] = 1;
  }
  let prev = new Float64Array(NS).fill(NEG);
  let cur = new Float64Array(NS);
  prev[0] = V[0];
  if (L > 0) prev[1] = V[S[0]];
  for (let t = 1; t < F; t++) {
    if ((t & YIELD_MASK_SLOW) === 0) yield;
    const base = t * C;
    cur[0] = prev[0] + V[base];
    for (let s = 1; s < NS; s++) {
      // logaddexp inlined: same arithmetic as the helper, without the call.
      let v = prev[s];
      const p1 = prev[s - 1];
      if (v === NEG) {
        v = p1;
      } else if (p1 !== NEG) {
        const m = v > p1 ? v : p1;
        v = m + Math.log(Math.exp(v - m) + Math.exp(p1 - m));
      }
      if (jumpOpen[s] === 1) {
        const p2 = prev[s - 2];
        if (v === NEG) {
          v = p2;
        } else if (p2 !== NEG) {
          const m = v > p2 ? v : p2;
          v = m + Math.log(Math.exp(v - m) + Math.exp(p2 - m));
        }
      }
      cur[s] = v + V[base + emitClass[s]];
    }
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  let r = prev[NS - 1];
  if (L > 0) r = logaddexp(r, prev[NS - 2]);
  return r;
}

// -- Steps 4/5/6: sites and their alternatives -------------------------------

type Alternative = { win: number[]; cls: string; label: string };

/** Step 5/6: every edit of one window, in order (sub, delete, insert). */
function alternativesFor(win: number[]): Alternative[] {
  const alts: Alternative[] = [];
  for (let p = 0; p < win.length; p++) {
    const u = win[p];
    if (isConsOrNasal(u)) {
      for (let id = CONS_LO; id <= NASAL; id++) {
        if (id === u) continue;
        const w = win.slice();
        w[p] = id;
        alts.push({ win: w, cls: 'cons_sub', label: 'sub' + p + ':' + tokenName(id) });
      }
    } else if (isVowel(u)) {
      for (let id = VOWEL_LO; id <= VOWEL_HI; id++) {
        if (id === u) continue;
        const w = win.slice();
        w[p] = id;
        alts.push({ win: w, cls: vowelSubClass(u, id), label: 'sub' + p + ':' + tokenName(id) });
      }
    }
    // the deletion of that unit
    const del = win.slice();
    del.splice(p, 1);
    alts.push({ win: del, cls: isVowel(u) ? 'vowel_del' : 'cons_del', label: 'del' + p });
    // the insertion right after a consonant or the ikhfa nasal with no vowel after it
    if (isConsOrNasal(u) && !(p + 1 < win.length && isVowel(win[p + 1]))) {
      for (let id = VOWEL_LO; id <= VOWEL_HI; id++) {
        const wi = win.slice();
        wi.splice(p + 1, 0, id);
        alts.push({ win: wi, cls: 'vowel_ins', label: 'ins' + p + ':' + tokenName(id) });
      }
    }
  }
  return alts;
}

// -- Step 10: the timing spans (Viterbi) -------------------------------------

type Span = { unit: number; first: number; end: number };

function* viterbiSpans(head: EngineHead, path: number[], pathWord: number[]): Steps<Span[]> {
  const T = head.frames;
  const C = head.classes;
  const V = head.values;
  // states: blank, units of word 0, blank, units of word 1, ..., blank
  const byWord = new Map<number, number[]>();
  const order: number[] = [];
  for (let i = 0; i < path.length; i++) {
    const w = pathWord[i];
    if (!byWord.has(w)) {
      byWord.set(w, []);
      order.push(w);
    }
    byWord.get(w)!.push(i);
  }
  order.sort((a, b) => a - b);
  const stBlank: number[] = []; // 1 blank, 0 unit
  const stUnit: number[] = []; // path unit index, -1 blank
  stBlank.push(1);
  stUnit.push(-1);
  for (let wi = 0; wi < order.length; wi++) {
    if (wi > 0) {
      stBlank.push(1);
      stUnit.push(-1);
    }
    for (const u of byWord.get(order[wi])!) {
      stBlank.push(0);
      stUnit.push(u);
    }
  }
  stBlank.push(1);
  stUnit.push(-1);
  const NS = stBlank.length;
  const emit = (t: number, s: number): number => (stBlank[s] === 1 ? V[t * C] : V[t * C + path[stUnit[s]]]);
  const jumpOk = new Array<boolean>(NS).fill(false);
  for (let s = 2; s < NS; s++) jumpOk[s] = stBlank[s - 1] === 1 && stBlank[s] === 0;
  const dp: Float64Array[] = new Array(T);
  const bp: Int32Array[] = new Array(T);
  for (let t = 0; t < T; t++) {
    if ((t & YIELD_MASK_FAST) === 0) yield;
    dp[t] = new Float64Array(NS).fill(NEG);
    bp[t] = new Int32Array(NS).fill(-1);
  }
  dp[0][0] = emit(0, 0);
  if (NS > 1) dp[0][1] = emit(0, 1);
  for (let t = 1; t < T; t++) {
    if ((t & YIELD_MASK_SLOW) === 0) yield;
    for (let s = 0; s < NS; s++) {
      let best = NEG;
      let arg = -1;
      if (dp[t - 1][s] > best) {
        best = dp[t - 1][s];
        arg = s;
      }
      if (s - 1 >= 0 && dp[t - 1][s - 1] > best) {
        best = dp[t - 1][s - 1];
        arg = s - 1;
      }
      if (s - 2 >= 0 && jumpOk[s] && dp[t - 1][s - 2] > best) {
        best = dp[t - 1][s - 2];
        arg = s - 2;
      }
      dp[t][s] = best === NEG ? NEG : best + emit(t, s);
      bp[t][s] = arg;
    }
  }
  let endS = NS - 1;
  if (NS >= 2 && dp[T - 1][NS - 2] > dp[T - 1][NS - 1]) endS = NS - 2;
  const stateAt = new Int32Array(T);
  let s = endS;
  for (let t = T - 1; t >= 0; t--) {
    if ((t & YIELD_MASK_FAST) === 0) yield;
    stateAt[t] = s;
    s = bp[t][s];
    if (s < 0 && t > 0) break;
  }
  const first = new Map<number, number>();
  const last = new Map<number, number>();
  for (let t = 0; t < T; t++) {
    const st = stateAt[t];
    if (st >= 0 && stBlank[st] === 0) {
      const u = stUnit[st];
      if (!first.has(u)) first.set(u, t);
      last.set(u, t);
    }
  }
  const spans: Span[] = [];
  for (let i = 0; i < path.length; i++) {
    if (first.has(i)) spans.push({ unit: i, first: first.get(i)!, end: last.get(i)! + 1 });
  }
  return spans;
}

// -- The engine entry points -------------------------------------------------

/**
 * The engine is written as steps that hand control back every few dozen
 * frames. Run to the end in one go it is the plain synchronous engine; driven
 * by `analyzeTakeAsync` it lets the app breathe between slices. The arithmetic
 * is the same either way: a yield changes when the work runs, never what it
 * computes.
 */
type Steps<T> = Generator<void, T, void>;

// A yield every 32 frames of the forward and Viterbi passes (about 1 ms of work
// on a phone) and every 256 frames of the plain copy loops.
const YIELD_MASK_SLOW = 31;
const YIELD_MASK_FAST = 255;

/**
 * Time budget of one slice before the async driver gives the event loop a turn.
 * Long enough that the yields themselves stay a small share of the work (each
 * one costs a frame on a phone), short enough that a tap or a repaint waits at
 * most about one frame and a half.
 */
const SLICE_MS = 45;

/**
 * The cheapest way to hand control back on this runtime: `setImmediate` where
 * it exists (React Native and Node both have it), one macrotask otherwise.
 */
const yieldToLoop = (): Promise<void> =>
  new Promise<void>((resolve) => {
    const immediate = (globalThis as { setImmediate?: (cb: () => void) => unknown }).setImmediate;
    if (typeof immediate === 'function') {
      immediate(resolve);
    } else {
      setTimeout(resolve, 0);
    }
  });

const nowMs = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

/** The engine as steps, for a driver that decides when to pause. */
export function analyzeTakeSteps(input: EngineInput): Steps<FeedbackResult> {
  return analyzeSteps(input);
}

/** Runs the whole engine in one go: the original synchronous entry point. */
export function analyzeTake(input: EngineInput): FeedbackResult {
  const steps = analyzeSteps(input);
  for (;;) {
    const next = steps.next();
    if (next.done) {
      return next.value;
    }
  }
}

/**
 * The same result as `analyzeTake`, computed in slices of about `sliceMs`; after
 * each slice the event loop gets a turn (a macrotask), so a tap or a repaint
 * never waits behind the whole analysis.
 */
export async function analyzeTakeAsync(
  input: EngineInput,
  options: { sliceMs?: number; shouldCancel?: () => boolean } = {},
): Promise<FeedbackResult | null> {
  const sliceMs = options.sliceMs ?? SLICE_MS;
  const steps = analyzeSteps(input);
  let sliceStart = nowMs();
  for (;;) {
    const next = steps.next();
    if (next.done) {
      return next.value;
    }
    if (nowMs() - sliceStart >= sliceMs) {
      await yieldToLoop();
      if (options.shouldCancel?.()) {
        steps.return(undefined as never);
        return null;
      }
      sliceStart = nowMs();
    }
  }
}

function* analyzeSteps(input: EngineInput): Steps<FeedbackResult> {
  const cal = JSON.parse(input.calibrationJson);
  const contextName = input.context;
  const ctx = cal.contexts[contextName] ? cal.contexts[contextName] : cal.contexts[cal.default_context];
  const preset = input.preset !== undefined ? input.preset : 'strict';
  const optInList = input.optIn !== undefined ? input.optIn : [];
  const optIn: Record<string, boolean> = {};
  for (const name of optInList) optIn[name] = true;
  const lengthening = input.lengthening !== undefined ? input.lengthening : [];
  const geminate = input.geminate !== undefined ? input.geminate : [];

  // Step 1: the path (units without the word bars) and the word of each.
  const path: number[] = [];
  const pathWord: number[] = [];
  let wordCounter = 0;
  for (let i = 0; i < input.units.length; i++) {
    const u = input.units[i];
    if (u === WORD_BAR) {
      wordCounter++;
      continue;
    }
    path.push(u);
    pathWord.push(input.words !== undefined ? input.words[i] : wordCounter);
  }

  const siteSets: string[] = Object.keys(cal.presets);
  const classOrder: string[] = cal.classes;

  // Step 2/3: two heads and the path's likelihood on each.
  const headA = input.heads.log_probs;
  const headB = input.heads.inter1_log_probs ? yield* foldInter1(input.heads.inter1_log_probs) : undefined;
  const llAP = headA ? yield* ctcForward(headA, path) : 0;
  const llBP = headB ? yield* ctcForward(headB, path) : 0;
  const clipLo = ctx.fusion.clip[0];
  const clipHi = ctx.fusion.clip[1];

  function* evidence(cls: string, S: number[]): Steps<SiteClassEvidence | null> {
    if (!headA || !headB) return null;
    const llrA = (yield* ctcForward(headA, S)) - llAP;
    const llrB = (yield* ctcForward(headB, S)) - llBP;
    const a = ctx.fusion.a[cls] !== undefined ? ctx.fusion.a[cls] : ctx.fusion.a.default;
    let fused = a * llrA + (1 - a) * llrB;
    if (!isFinite(fused)) fused = clipLo;
    return {
      siteClass: cls,
      alternative: [],
      label: '',
      llrLogProbs: clip(llrA, clipLo, clipHi),
      llrInter1: clip(llrB, clipLo, clipHi),
      fused: clip(fused, clipLo, clipHi),
    };
  }

  // Step 10: spans.
  const timing = input.heads.timing_log_probs;
  const spanList = timing ? yield* viterbiSpans(timing, path, pathWord) : [];
  const spanMap = new Map<number, Span>();
  for (const sp of spanList) spanMap.set(sp.unit, sp);
  const spans: number[][] = [];
  for (let i = 0; i < path.length; i++) {
    const sp = spanMap.get(i);
    if (sp) spans.push([i, sp.first, sp.end]);
    else spans.push([i, 0, 0]);
  }

  // Steps 4-9: the sites.
  const sites: SiteFeedback[] = [];
  for (let i = 0; i < path.length; i++) {
    if (!isConsonant(path[i])) continue;
    const win = [path[i]];
    if (i + 1 < path.length && isVowel(path[i + 1])) win.push(path[i + 1]);
    const alts = alternativesFor(win);
    const best = new Map<string, SiteClassEvidence>();
    for (const alt of alts) {
      const S = path.slice(0, i).concat(alt.win, path.slice(i + win.length));
      const ev = yield* evidence(alt.cls, S);
      if (!ev) continue;
      ev.alternative = alt.win;
      ev.label = alt.label;
      const prevBest = best.get(alt.cls);
      if (!prevBest || ev.fused > prevBest.fused) best.set(alt.cls, ev);
    }
    const classes: SiteClassEvidence[] = [];
    for (const cls of classOrder) {
      const ev = best.get(cls);
      if (ev) classes.push(ev);
    }
    const flagged: Record<string, string[]> = {};
    const flaggedSiteClass: Record<string, string | null> = {};
    for (const set of siteSets) {
      const flaggedClasses: string[] = [];
      let siteClass: string | null = null;
      let bestFused = -Infinity;
      for (const cls of classOrder) {
        const ev = best.get(cls);
        if (!ev) continue;
        const site = ctx.sites[cls];
        if (!site || !statusShows(site.status, cls, optIn)) continue;
        if (ev.fused > site.thresholds[set]) {
          flaggedClasses.push(cls);
          if (ev.fused > bestFused) {
            bestFused = ev.fused;
            siteClass = cls;
          }
        }
      }
      flagged[set] = flaggedClasses;
      flaggedSiteClass[set] = siteClass;
    }
    sites.push({
      index: i,
      window: win.slice(),
      word: pathWord[i],
      siteClass: flaggedSiteClass[preset] !== undefined ? flaggedSiteClass[preset] : null,
      classes,
      flagged,
      flaggedSiteClass,
    });
  }

  // Step 14: the per-word readout.
  const words: WordFeedback[] = [];
  if (ctx.word) {
    const groups: { word: number; start: number; end: number; units: number[] }[] = [];
    let start = 0;
    for (let i = 1; i <= path.length; i++) {
      if (i === path.length || pathWord[i] !== pathWord[i - 1]) {
        groups.push({ word: pathWord[start], start, end: i - 1, units: path.slice(start, i) });
        start = i;
      }
    }
    const wordSets = ctx.word.presets ? Object.keys(ctx.word.presets) : WORD_SETS;
    const floor = ctx.word.floor;
    for (const g of groups) {
      const alts = alternativesFor(g.units);
      let bestFused = -Infinity;
      let bestLabel = '';
      let bestClass = '';
      for (const alt of alts) {
        if (alt.win.length === 0) continue;
        const S = path.slice(0, g.start).concat(alt.win, path.slice(g.end + 1));
        const ev = yield* evidence(alt.cls, S);
        if (!ev) continue;
        if (ev.fused > bestFused) {
          bestFused = ev.fused;
          bestLabel = alt.label;
          bestClass = alt.cls;
        }
      }
      const flagged: Record<string, boolean> = {};
      const gate = statusShows(ctx.word.status, 'word', optIn);
      for (const set of wordSets) {
        const tau = Math.max(ctx.word.presets[set].tau, floor);
        flagged[set] = bestFused >= tau && gate;
      }
      words.push({ index: g.word, label: bestLabel, wordClass: bestClass, fused: bestFused, flagged });
    }
  }

  // Step 11: lengthening (madd).
  const madd: MaddFeedback[] = [];
  let maddMedian: number | null = null;
  {
    let median: number | null = null;
    const lens: number[] = [];
    for (let i = 0; i < path.length; i++) {
      if (isShortVowel(path[i]) && spanMap.has(i)) lens.push(spanMap.get(i)!.end - spanMap.get(i)!.first);
    }
    const minShort = ctx.madd.min_short_vowels !== undefined ? ctx.madd.min_short_vowels : 3;
    if (lens.length >= minShort) {
      lens.sort((a, b) => a - b);
      const n = lens.length;
      median = n % 2 === 1 ? lens[(n - 1) / 2] : (lens[n / 2 - 1] + lens[n / 2]) / 2;
    }
    maddMedian = median;
    const lastWord = groups_lastWord(pathWord);
    for (const entry of lengthening) {
      const i = entry.unit;
      let cls = entry.class;
      let scoring = entry.scoring.slice();
      let aaredAtStop = false;
      // The last word is read with its stop.
      if (cls === 'fixed2' && i === path.length - 2 && pathWord[i] === lastWord && isConsonant(path[i + 1])) {
        cls = 'free';
        scoring = [2, 4, 6];
        aaredAtStop = true;
      }
      const ratio = median === null || !spanMap.has(i) ? null : (spanMap.get(i)!.end - spanMap.get(i)!.first) / median;
      const counts: Record<string, number | null> = {};
      const flagged: Record<string, boolean> = {};
      const maddShown = statusShows(ctx.madd.status, 'madd', optIn);
      const lazimShown = ctx.madd.cuts.lazim ? statusShows(ctx.madd.cuts.lazim.status, 'lazim', optIn) : false;
      const gate = cls === 'lazim' ? maddShown && lazimShown : maddShown;
      for (const set of LENGTHENING_SETS) {
        let cnt: number | null = null;
        if (ratio !== null) {
          const cut = (ctx.madd.preset_cuts[set] && ctx.madd.preset_cuts[set][cls]) || ctx.madd.cuts[cls] || ctx.madd.cuts.free;
          const c24 = cut['2|4'];
          const c46 = cut['4|6'] > c24 ? cut['4|6'] : c24;
          cnt = ratio < c24 ? 2 : ratio < c46 ? 4 : 6;
        }
        counts[set] = cnt;
        flagged[set] = cnt !== null && scoring.indexOf(cnt) === -1 && gate;
      }
      madd.push({
        index: i,
        maddClass: cls,
        scoring,
        aaredAtStop,
        ratio,
        count: counts[preset] !== undefined ? counts[preset] : null,
        counts,
        flagged,
      });
    }
  }

  // Step 12: qalqalah.
  const qalqalah: QalqalahFeedback[] = [];
  {
    const attr = input.heads.attr_qalqalah;
    if (attr) {
      const attrShown = statusShows(ctx.qalqalah.status, 'qalqalah', optIn);
      for (let i = 0; i < path.length; i++) {
        if (QALQALAH_IDS.indexOf(path[i]) === -1) continue;
        if (i + 1 < path.length && isVowel(path[i + 1])) continue;
        let pBurst: number | null = null;
        if (spanMap.has(i)) {
          const e = spanMap.get(i)!.end;
          const startFrame = e + 2;
          const endFrame = Math.min(e + 14, attr.frames);
          if (startFrame < attr.frames && endFrame > startFrame) {
            let sum = 0;
            let n = 0;
            for (let t = startFrame; t < endFrame; t++) {
              const b = t * attr.classes;
              sum += attr.values[b + 1] + attr.values[b + 2];
              n++;
            }
            pBurst = sum / n;
          }
        }
        const flagged: Record<string, boolean> = {};
        for (const set of LENGTHENING_SETS) {
          const tau = ctx.qalqalah.preset_tau && ctx.qalqalah.preset_tau[set] !== undefined ? ctx.qalqalah.preset_tau[set] : ctx.qalqalah.tau;
          flagged[set] = pBurst !== null && pBurst < tau && attrShown;
        }
        qalqalah.push({ index: i, pBurst, flagged });
      }
    }
  }

  // Step 13: gemination.
  const gemination: GeminationFeedback[] = [];
  {
    const gem = input.heads.gem;
    if (gem) {
      const gemShown = statusShows(ctx.gemination.status, 'gemination', optIn);
      for (const i of geminate) {
        let pHeld: number | null = null;
        if (spanMap.has(i)) {
          const sp = spanMap.get(i)!;
          const startFrame = sp.first;
          let endFrame = sp.end > sp.first ? sp.end : sp.first + 1;
          endFrame = Math.min(endFrame, gem.frames);
          if (startFrame < gem.frames && endFrame > startFrame) {
            let sum = 0;
            let n = 0;
            for (let t = startFrame; t < endFrame; t++) {
              sum += gem.values[t * gem.classes + 1];
              n++;
            }
            pHeld = sum / n;
          }
        }
        const flagged: Record<string, boolean> = {};
        for (const set of LENGTHENING_SETS) {
          const tau = ctx.gemination.preset_tau && ctx.gemination.preset_tau[set] !== undefined ? ctx.gemination.preset_tau[set] : ctx.gemination.tau;
          flagged[set] = pHeld !== null && pHeld < tau && gemShown;
        }
        gemination.push({ index: i, pHeld, flagged });
      }
    }
  }

  // The must-flag list per set.
  const mustFlag: Record<string, string[]> = {};
  for (const set of siteSets) {
    const arr: string[] = [];
    for (const site of sites) {
      const cls = site.flaggedSiteClass[set];
      if (cls) arr.push(site.index + ':' + cls);
    }
    mustFlag[set] = arr;
  }

  return { path, pathWord, spans, sites, words, madd, maddMedian, qalqalah, gemination, mustFlag };
}

/** The last word number of the path, for the stop-madd rule. */
function groups_lastWord(pathWord: number[]): number {
  let last = -1;
  for (let i = 0; i < pathWord.length; i++) if (pathWord[i] > last) last = pathWord[i];
  return last;
}

/** The sites flagged at a preset: `{ index, siteClass, alternative }`. */
export function flaggedSites(result: FeedbackResult, preset: string): FeedbackFlag[] {
  const out: FeedbackFlag[] = [];
  for (const site of result.sites) {
    const cls = site.flaggedSiteClass[preset];
    if (!cls) continue;
    let alternative: number[] = [];
    for (const ev of site.classes) {
      if (ev.siteClass === cls) {
        alternative = ev.alternative.slice();
        break;
      }
    }
    out.push({ index: site.index, siteClass: cls, alternative });
  }
  return out;
}
