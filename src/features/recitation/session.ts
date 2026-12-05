/**
 * One recitation session: microphone samples in, judged words and a position
 * out.
 *
 * It owns the three steps and keeps them in order. Samples go to the phrase
 * cutter; each finished phrase is transcribed by the on-device engine and handed
 * to the position tracker; the result of the last phrase is what the page shows.
 * Phrases are processed one at a time, so a slow answer never piles up and a
 * phrase is never judged against a position that has not been updated yet.
 *
 * The audio is pushed in by the caller (the reader, from expo-audio's live
 * buffer), which keeps this class free of React and testable without a
 * microphone.
 */
import { type RecitationCorpus } from './corpus.ts';
import type { EngineResult, RecitationEngine } from './engine.ts';
import {
  fromFloat32,
  PhraseCutter,
  toInt16,
  type Phrase,
  type PhraseCutterOptions,
} from './phrase.ts';
import {
  createPositionTracker,
  type PositionOptions,
  type PositionStatus,
  type PositionTracker,
  type PositionUpdate,
  type RecitationAnchor,
  type RecitationPosition,
} from './position.ts';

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
  /** Words that did not match: the differences the page shows in red. */
  differences: number;
  /** A plain reason the last phrase could not be transcribed, or null. */
  error: 'busy' | 'network' | 'engine' | 'empty' | 'no-speech' | null;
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
};

/**
 * What may be shown as a verdict, from what the tracker knows.
 *
 * A verdict is only shown when the position is known. While it is still being
 * found there is nothing to compare him against, and a correct ayah once came
 * back as four differences - the one thing he asked never to see. When the
 * position is doubtful only the words that did match are painted: green on a
 * word he really said is not a claim about anything else.
 */
export function gateVerdicts(update: PositionUpdate): PositionUpdate {
  // While the position is known, everything the tracker says is about the place
  // he is actually in: a word that did not match is a difference to show, not a
  // reason to hide the page. Only when there is no position at all is there
  // nothing to compare him against.
  if (
    update.status === 'following' ||
    update.status === 'uncertain' ||
    update.status === 'finished'
  ) {
    return update;
  }
  return { ...update, matched: 0, heard: 0, marks: [] };
}

export type RecitationSessionOptions = {
  corpus: RecitationCorpus;
  engine: Pick<RecitationEngine, 'transcribe'>;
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
  private readonly engine: Pick<RecitationEngine, 'transcribe'>;
  private readonly onUpdate?: (snapshot: RecitationSnapshot) => void;
  private readonly onJudged?: (update: PositionUpdate) => void;
  private queue: Phrase[] = [];
  private running = false;
  /** The server is judging the audio as it arrives, so phrases are not sent. */
  private streaming = false;
  private dropped = 0;
  private snapshot: RecitationSnapshot = { ...EMPTY };

  constructor(options: RecitationSessionOptions) {
    this.cutterOptions = options.cutter ?? {};
    this.sampleRate = this.cutterOptions.sampleRate ?? 16000;
    this.cutter = new PhraseCutter(this.cutterOptions);
    this.tracker = createPositionTracker(options.corpus, options.position);
    this.engine = options.engine;
    this.onUpdate = options.onUpdate;
    this.onJudged = options.onJudged;
  }

  get state(): RecitationSnapshot {
    return this.snapshot;
  }

  /** Phrases thrown away because newer audio had already arrived. */
  get droppedPhrases(): number {
    return this.dropped;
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
   * Tells the cutter the rate the microphone really delivers. The hardware does
   * not always honour the rate that was asked for, and a phrase labelled with
   * the wrong rate is played back at the wrong speed.
   */
  setSampleRate(rate: number): void {
    if (!rate || rate === this.sampleRate) return;
    this.sampleRate = rate;
    this.cutter = new PhraseCutter({ ...this.cutterOptions, sampleRate: rate });
  }

  /** The page on screen, used only to settle a tie between two places. */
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
    const phrases = this.cutter.push(samples);
    this.snapshot = {
      ...this.snapshot,
      secondsHeard: this.snapshot.secondsHeard + samples.length / this.sampleRate,
    };
    for (const phrase of phrases) this.enqueue(phrase);
    if (phrases.length === 0) this.publish();
  }

  /**
   * True while the server is judging the audio as it arrives. The phrase cutter
   * keeps running for the counters, but a phrase is not sent to the engine any
   * more: the same words are already coming back from the socket.
   */
  setStreaming(on: boolean): void {
    this.streaming = on;
    if (on) this.queue = [];
  }

  /**
   * Words the server recognised while he was still speaking, judged against the
   * same place as a phrase: the position logic does not know where the words
   * came from.
   */
  feedWords(heard: string[], ms = 0): void {
    if (!this.snapshot.listening || heard.length === 0) return;
    this.snapshot = { ...this.snapshot, phrases: this.snapshot.phrases + 1 };
    this.apply({ ok: true, text: heard.join(' '), words: heard, ms }, { partial: true });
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
    this.snapshot = {
      ...this.snapshot,
      phrases: this.snapshot.phrases + 1,
      lastPhraseSeconds: phrase.duration,
    };
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    if (this.streaming) {
      this.queue = [];
      return;
    }
    this.running = true;
    try {
      while (this.queue.length > 0) {
        // Only the newest audio is worth judging. He is speaking now, and a
        // phrase that waited behind a slow answer would put the page further
        // behind with every phrase that follows it, without ever catching up.
        if (this.queue.length > 1) {
          this.dropped += this.queue.length - 1;
          this.queue = [this.queue[this.queue.length - 1]];
        }
        const phrase = this.queue.shift() as Phrase;
        this.snapshot = { ...this.snapshot, working: true };
        this.publish();
        const result = await this.engine.transcribe({
          samples: phrase.samples,
          sampleRate: phrase.sampleRate,
        });
        this.apply(result);
      }
    } finally {
      this.running = false;
      this.snapshot = { ...this.snapshot, working: false };
      this.publish();
    }
  }

  private apply(result: EngineResult, options: { partial?: boolean } = {}): void {
    if (!result.ok) {
      const reason =
        result.reason === 'no-speech'
          ? 'no-speech'
          : result.reason === 'engine'
            ? 'engine'
            : result.reason === 'empty'
              ? 'empty'
              : 'network';
      this.snapshot = {
        ...this.snapshot,
        transcriptions: this.snapshot.transcriptions + 1,
        lastText: '',
        lastRoundTripMs: 0,
        error: reason,
      };
      return;
    }
    const update = gateVerdicts(this.tracker.feed(result.words, options));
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
    };
    this.onJudged?.(update);
  }

  private publish(): void {
    this.onUpdate?.(this.snapshot);
  }
}
