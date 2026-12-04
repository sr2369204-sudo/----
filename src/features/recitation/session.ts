/**
 * One recitation session: microphone samples in, judged words and a position
 * out.
 *
 * It owns the three steps and keeps them in order. Samples go to the phrase
 * cutter; each finished phrase is transcribed by the Worker and handed to the
 * position tracker; the result of the last phrase is what the screen shows.
 * Phrases are processed one at a time, so a slow answer never piles up requests
 * and a phrase is never judged against a position that has not been updated yet.
 *
 * The audio itself is pushed in by the caller (the screen, from expo-audio's
 * live buffer), which keeps this class free of React and testable without a
 * microphone.
 */
import { type RecitationCorpus } from './corpus.ts';
import {
  fromFloat32,
  PhraseCutter,
  toInt16,
  type Phrase,
  type PhraseCutterOptions,
} from './phrase.ts';
import {
  createPositionTracker,
  type RecitationAnchor,
  type PositionOptions,
  type PositionStatus,
  type PositionTracker,
  type PositionUpdate,
  type RecitationPosition,
} from './position.ts';
import type { LiveTranscriber } from './live.ts';
import type { RecitationRecogniser, TranscriptionResult } from './recogniser.ts';

/**
 * Where the wait between him stopping and the words turning colour goes.
 *
 * The target is under a second and a half. Nothing here is guessed: every
 * number is measured on the phone that ran it.
 */
export type RecitationTiming = {
  /** The pause that ends a phrase, before anything is sent. */
  closeMs: number;
  /** WAV and base64 on the JS thread. */
  encodeMs: number;
  /** The request out and the Worker's headers back. */
  waitMs: number;
  /** Reading the answer. */
  readMs: number;
  /** Matching the words to the page. */
  matchMs: number;
  /** From the last spoken sample to the words being ready to paint. */
  totalMs: number;
};

const EMPTY_TIMING: RecitationTiming = {
  closeMs: 0,
  encodeMs: 0,
  waitMs: 0,
  readMs: 0,
  matchMs: 0,
  totalMs: 0,
};

export type RecitationSnapshot = {
  listening: boolean;
  /** A phrase is being transcribed right now. */
  working: boolean;
  phrases: number;
  transcriptions: number;
  /** Seconds of audio the microphone delivered. */
  secondsHeard: number;
  /** Length of the last phrase sent, in seconds. */
  lastPhraseSeconds: number;
  lastText: string;
  lastRoundTripMs: number;
  position: RecitationPosition | null;
  status: PositionStatus;
  /** Words of the last phrase that matched the text. */
  matched: number;
  /** Words of the last phrase. */
  heard: number;
  /** Words that did not match: the differences the screen shows in red. */
  differences: number;
  /** A plain reason the last phrase could not be transcribed, or null. */
  error: 'busy' | 'network' | 'rejected' | 'empty' | null;
  /** The breakdown of the last wait. */
  timing: RecitationTiming;
};

const EMPTY: RecitationSnapshot = {
  listening: false,
  working: false,
  phrases: 0,
  transcriptions: 0,
  secondsHeard: 0,
  lastPhraseSeconds: 0,
  lastText: '',
  lastRoundTripMs: 0,
  position: null,
  status: 'searching',
  matched: 0,
  heard: 0,
  differences: 0,
  error: null,
  timing: EMPTY_TIMING,
};

/**
 * What may be shown as a verdict, from what the tracker knows.
 *
 * A verdict is only shown when the position is known. While it is still being
 * found there is nothing to compare him against, and a correct ayah came back
 * as four differences - the one thing he asked never to see. When the position
 * is doubtful only the words that did match are painted: green on a word he
 * really said is not a claim about anything else.
 */
export function gateVerdicts(update: PositionUpdate): PositionUpdate {
  if (update.status === 'following') return update;
  return {
    ...update,
    matched: 0,
    heard: 0,
    marks:
      update.status === 'uncertain'
        ? update.marks.filter((word) => word.status === 'ok' || word.status === 'close')
        : [],
  };
}

export type RecitationSessionOptions = {
  corpus: RecitationCorpus;
  recogniser: Pick<RecitationRecogniser, 'transcribe'>;
  /**
   * The live socket, when there is one. The microphone goes out while he
   * recites, so the wait after he pauses is only the model.
   */
  stream?: LiveTranscriber;
  onUpdate?: (snapshot: RecitationSnapshot) => void;
  /** Called with each judged phrase, for painting the page. */
  onJudged?: (update: PositionUpdate) => void;
  cutter?: Partial<PhraseCutterOptions>;
  position?: Partial<PositionOptions>;
};

export class RecitationSession {
  private cutter: PhraseCutter;
  private readonly cutterOptions: Partial<PhraseCutterOptions>;
  private sampleRate: number;
  private readonly tracker: PositionTracker;
  private readonly recogniser: Pick<RecitationRecogniser, 'transcribe'>;
  private readonly stream?: LiveTranscriber;
  private readonly onUpdate?: (snapshot: RecitationSnapshot) => void;
  private readonly onJudged?: (update: PositionUpdate) => void;
  private queue: Phrase[] = [];
  /** When each queued phrase closed, so its wait can be measured. */
  private closedAt: number[] = [];
  private running = false;
  private snapshot: RecitationSnapshot = { ...EMPTY };

  constructor(options: RecitationSessionOptions) {
    this.cutterOptions = options.cutter ?? {};
    this.sampleRate = this.cutterOptions.sampleRate ?? 16000;
    this.cutter = new PhraseCutter(this.cutterOptions);
    this.tracker = createPositionTracker(options.corpus, options.position);
    this.recogniser = options.recogniser;
    this.stream = options.stream;
    this.onUpdate = options.onUpdate;
    this.onJudged = options.onJudged;
  }

  get state(): RecitationSnapshot {
    return this.snapshot;
  }

  get cutterState(): {
    state: 'quiet' | 'speech';
    buffered: number;
    roomLevel: number;
    dropped: number;
  } {
    return {
      state: this.cutter.currentState,
      buffered: this.cutter.buffered,
      roomLevel: this.cutter.roomLevel,
      dropped: this.cutter.droppedPhrases,
    };
  }

  /**
   * Tells the cutter the rate the microphone really delivers.
   *
   * The hardware does not always honour the rate that was asked for, and a
   * phrase labelled with the wrong rate is played back at the wrong speed - the
   * recogniser then hears something that was never said.
   */
  setSampleRate(rate: number): void {
    if (!rate || rate === this.sampleRate) return;
    this.sampleRate = rate;
    this.cutter = new PhraseCutter({ ...this.cutterOptions, sampleRate: rate });
    this.stream?.setSampleRate(rate);
  }

  /** Tells the tracker which page is on screen, for settling a tie. */
  setAnchor(anchor: RecitationAnchor | null): void {
    this.tracker.setAnchor(anchor);
  }

  start(): void {
    this.cutter.reset();
    this.tracker.reset();
    this.queue = [];
    this.snapshot = { ...EMPTY, listening: true };
    this.publish();
  }

  stop(): void {
    const tail = this.cutter.flush();
    this.snapshot = { ...this.snapshot, listening: false };
    if (tail) this.enqueue(tail);
    else this.publish();
  }

  reset(): void {
    this.cutter.reset();
    this.tracker.reset();
    this.queue = [];
    this.snapshot = { ...EMPTY };
    this.publish();
  }

  /** A live buffer from the microphone. */
  pushBuffer(buffer: ArrayBuffer, encoding: 'int16' | 'float32'): void {
    const samples = encoding === 'float32' ? fromFloat32(buffer) : toInt16(buffer);
    this.pushSamples(samples);
  }

  pushSamples(samples: Int16Array): void {
    if (!this.snapshot.listening) return;
    // Sent before the cut, so the phrase's last sample is already on its way
    // to the Worker when the phrase closes.
    this.stream?.send(samples);
    const phrases = this.cutter.push(samples);
    this.snapshot = {
      ...this.snapshot,
      secondsHeard: this.snapshot.secondsHeard + samples.length / this.sampleRate,
    };
    for (const phrase of phrases) this.enqueue(phrase);
    if (phrases.length === 0) this.publish();
  }

  /** Waits for every queued phrase to be judged; used by the tests and by stop. */
  async settled(): Promise<RecitationSnapshot> {
    while (this.running || this.queue.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return this.snapshot;
  }

  private enqueue(phrase: Phrase): void {
    this.queue.push(phrase);
    this.closedAt.push(Date.now());
    this.snapshot = {
      ...this.snapshot,
      phrases: this.snapshot.phrases + 1,
      lastPhraseSeconds: phrase.duration,
    };
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const phrase = this.queue.shift() as Phrase;
        const closedAt = this.closedAt.shift() ?? Date.now();
        this.snapshot = { ...this.snapshot, working: true };
        this.publish();
        const result = await this.transcribe(phrase);
        this.apply(result, closedAt);
      }
    } finally {
      this.running = false;
      this.snapshot = { ...this.snapshot, working: false };
      this.publish();
    }
  }

  /**
   * The phrase's words: from the live socket when it is up, otherwise the one
   * request per phrase that always works.
   */
  private async transcribe(phrase: Phrase): Promise<TranscriptionResult> {
    const stream = this.stream;
    if (stream?.ready) {
      const live = await stream.transcribeLast(phrase.rawSamples ?? phrase.samples.length);
      if (live.ok) return live;
      // A socket that went away mid-session is not a reason to lose the phrase.
      if (live.reason !== 'busy') return this.recogniser.transcribe(phrase);
      return live;
    }
    return this.recogniser.transcribe(phrase);
  }

  private apply(result: TranscriptionResult, closedAt: number): void {
    if (!result.ok) {
      this.snapshot = {
        ...this.snapshot,
        transcriptions: this.snapshot.transcriptions + 1,
        lastText: '',
        lastRoundTripMs: 0,
        error: result.reason,
      };
      return;
    }
    const matchBegan = Date.now();
    const raw = this.tracker.feed(result.words);
    const matchMs = Date.now() - matchBegan;
    // A verdict is only shown when the position is known. While it is still
    // being found there is nothing to compare him against, and a correct ayah
    // came back as four differences - the one thing he asked never to see.
    // When the position is doubtful only the words that did match are painted:
    // green on a word he really said is not a claim about anything else.
    const update = gateVerdicts(raw);
    // The pause that ended the phrase is already spent by the time it closes.
    const closeMs = this.cutter.lastClosePauseMs;
    this.snapshot = {
      ...this.snapshot,
      transcriptions: this.snapshot.transcriptions + 1,
      lastText: result.text,
      lastRoundTripMs: result.ms,
      position: update.position,
      status: update.status,
      matched: update.matched,
      heard: update.heard,
      differences: Math.max(0, update.heard - update.matched),
      error: null,
      timing: {
        closeMs,
        encodeMs: result.encodeMs ?? 0,
        waitMs: result.waitMs ?? 0,
        readMs: result.readMs ?? 0,
        matchMs,
        totalMs: Date.now() - closedAt,
      },
    };
    this.onJudged?.(update);
  }

  private publish(): void {
    this.onUpdate?.(this.snapshot);
  }
}
