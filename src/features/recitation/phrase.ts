/**
 * Cuts the live microphone stream into phrases, from the sound itself.
 *
 * The first attempt at this feature stopped and restarted the recorder every
 * couple of seconds. On Android that finalises a file each time, the microphone
 * is silent during the hand-over, and the recogniser was handed fragments of
 * two words. Measured on the same audio: whole ayahs came out at 97.9-100%
 * correct, two-second windows produced substitutions, inserted words and two
 * outright hallucinations.
 *
 * So nothing is restarted here. The stream keeps running and this class watches
 * the samples it already has: speech starts when the level rises above the
 * room, and a phrase ends when the room comes back for half a second. A phrase
 * is therefore roughly an ayah, which is exactly the size the recogniser is
 * good at.
 *
 * Everything here is plain arithmetic on samples, so it can be tested without a
 * microphone (see tests/recitation-audio.test.mjs).
 */

export type PhraseCutterOptions = {
  sampleRate: number;
  /** Length of the window the level is measured over. */
  frameMs: number;
  /** Silence this long ends the phrase. */
  silenceMs: number;
  /** Shorter bursts are a cough or a door, not recitation. */
  minSpeechMs: number;
  /** A phrase is cut here even if he never pauses. */
  maxPhraseMs: number;
  /** How far above the room the level must rise to count as speech. */
  speechRatio: number;
  /** Level below which nothing is speech, however quiet the room. */
  absoluteFloor: number;
  /**
   * A phrase whose average level is below this is silence, and silence is never
   * sent anywhere.
   *
   * Measured on real recordings: a phone held at arm's length reads about 0.013
   * of full scale while he recites, and 0.002 in the room. This sits between
   * them, high enough that a silent stream can never reach the recogniser and
   * low enough that a quiet reciter still does.
   */
  minPhraseLevel: number;
  /** And a phrase with no sample above this is silence too. */
  minPhrasePeak: number;
  /**
   * A phrase is silence unless its loudest sample is at least this many times
   * the room. A quiet room can sit at 0.0036 and a phone held away at 0.0044,
   * and the difference between those two numbers is not a recitation.
   */
  peakOverRoom: number;
};

export const DEFAULT_PHRASE_OPTIONS: PhraseCutterOptions = {
  sampleRate: 16000,
  frameMs: 20,
  silenceMs: 300,
  minSpeechMs: 700,
  maxPhraseMs: 3500,
  // Twice the room. Higher than this and a phone held at arm's length, whose
  // recitation sits around 0.013 of full scale, never crosses it.
  speechRatio: 2,
  // 0.002 of full scale, about -54 dBFS: below a quiet room and above the noise
  // floor of a phone recording.
  absoluteFloor: 0.002,
  minPhraseLevel: 0.006,
  minPhrasePeak: 0.008,
  peakOverRoom: 2.5,
};

/**
 * The phrase policy for the path the app ships: short phrases over POST.
 *
 * Two seconds is the longest phrase the Worker is asked to judge, and a quarter
 * second of silence closes one. The verdict therefore lands while he is still on
 * the same ayah instead of after a whole breath, and the page paints soon after
 * he speaks.
 */
export const SHORT_PHRASE_POLICY: Partial<PhraseCutterOptions> = {
  maxPhraseMs: 2000,
  silenceMs: 250,
  minSpeechMs: 500,
};

export type Phrase = {
  /** Mono 16-bit samples of the phrase. */
  samples: Int16Array;
  /** Samples per second of `samples`. */
  sampleRate: number;
  /** Length in seconds. */
  duration: number;
};

function level(samples: Int16Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i += 1) {
    const value = samples[i] / 32768;
    sum += value * value;
  }
  return Math.sqrt(sum / Math.max(1, to - from));
}

export class PhraseCutter {
  private readonly options: PhraseCutterOptions;
  private samples: Int16Array;
  private length = 0;
  /** Next sample that starts an unmeasured frame. */
  private cursor = 0;
  /** First sample of the phrase being spoken. */
  private phraseStart = 0;
  private state: 'quiet' | 'speech' = 'quiet';
  private noiseFloor = 0.002;
  private speechFrames = 0;
  private silentFrames = 0;
  private speechSamples = 0;
  /** Phrases thrown away for being silence, for the self-test screen. */
  private dropped = 0;

  constructor(options: Partial<PhraseCutterOptions> = {}) {
    this.options = { ...DEFAULT_PHRASE_OPTIONS, ...options };
    this.samples = new Int16Array(this.options.sampleRate * 4);
  }

  /** Samples per frame at the configured rate. */
  private get frameSamples(): number {
    return Math.max(1, Math.round((this.options.sampleRate * this.options.frameMs) / 1000));
  }

  /** Everything heard since the last cut, for the self-test screen. */
  get buffered(): number {
    return this.length - this.phraseStart;
  }

  get currentState(): 'quiet' | 'speech' {
    return this.state;
  }

  get roomLevel(): number {
    return this.noiseFloor;
  }

  /** How many phrases were thrown away before they could be sent. */
  /**
   * The pause that ended the last phrase, in milliseconds.
   *
   * It is the wait he feels between his last word and anything happening, so it
   * is reported rather than hidden. Zero when a phrase was cut for length
   * instead of on a pause, or flushed by hand.
   */
  lastClosePauseMs = 0;

  get droppedPhrases(): number {
    return this.dropped;
  }

  reset(): void {
    this.length = 0;
    this.cursor = 0;
    this.phraseStart = 0;
    this.state = 'quiet';
    this.speechFrames = 0;
    this.silentFrames = 0;
    this.speechSamples = 0;
    this.dropped = 0;
  }

  /** Feeds one buffer from the microphone and returns any phrases it finished. */
  push(chunk: Int16Array): Phrase[] {
    this.append(chunk);
    const phrases: Phrase[] = [];
    const frame = this.frameSamples;

    while (this.cursor + frame <= this.length) {
      const from = this.cursor;
      const to = from + frame;
      const rms = level(this.samples, from, to);
      const threshold = Math.max(this.options.absoluteFloor, this.noiseFloor * this.options.speechRatio);

      if (this.state === 'quiet') {
        // The room is measured only while nothing is being said, so a long
        // recitation does not teach it that the voice is the background.
        this.noiseFloor = this.noiseFloor * 0.95 + rms * 0.05;
        if (rms > threshold) {
          this.speechFrames += 1;
          if (this.speechFrames >= 3) {
            this.state = 'speech';
            this.phraseStart = Math.max(this.phraseStart, from - (this.speechFrames - 1) * frame);
            this.speechSamples = this.speechFrames * frame;
            this.silentFrames = 0;
          }
        } else {
          this.speechFrames = 0;
        }
      } else {
        if (rms > threshold) {
          // Only frames that are actually voiced count towards the minimum: a
          // phrase of three loud words and a second of room noise is not speech,
          // and sending it to the recogniser is how the first attempt got
          // "ترجمة نانسي قنقر" out of silence.
          this.speechSamples += frame;
          this.silentFrames = 0;
        } else {
          this.silentFrames += 1;
        }
        const paused = this.silentFrames * this.options.frameMs >= this.options.silenceMs;
        const tooLong = this.buffered >= (this.options.maxPhraseMs / 1000) * this.options.sampleRate;
        if (paused || tooLong) {
          this.lastClosePauseMs = paused ? this.silentFrames * this.options.frameMs : 0;
          const phrase = this.cut(to);
          if (phrase) phrases.push(phrase);
          if (tooLong && !paused) {
            // He did not pause: carry on listening from here rather than
            // dropping the microphone for the rest of the ayah.
            this.state = 'speech';
            this.phraseStart = to;
            this.speechSamples = 0;
            this.silentFrames = 0;
          }
        }
      }
      this.cursor = to;
    }

    this.compact();
    return phrases;
  }

  /** Ends the phrase being spoken, for when he presses stop. */
  flush(): Phrase | null {
    if (this.state !== 'speech') {
      this.reset();
      return null;
    }
    this.lastClosePauseMs = 0;
    const phrase = this.cut(this.length);
    this.reset();
    return phrase;
  }

  private cut(end: number): Phrase | null {
    const from = this.phraseStart;
    const samples = this.samples.slice(from, end);
    const speechMs = (this.speechSamples / this.options.sampleRate) * 1000;
    this.state = 'quiet';
    this.speechFrames = 0;
    this.silentFrames = 0;
    this.speechSamples = 0;
    this.phraseStart = end;
    if (speechMs < this.options.minSpeechMs || samples.length === 0) return null;
    // The last gate before the recogniser: a stream of silence must never
    // become a transcript. A refused microphone permission still delivers
    // buffers, and they are all zeros - sending them produced phrases, a round
    // trip and a verdict out of nothing at all.
    let peak = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const value = Math.abs(samples[i]) / 32768;
      if (value > peak) peak = value;
    }
    const floor = Math.max(this.options.minPhrasePeak, this.noiseFloor * this.options.peakOverRoom);
    if (peak < floor) {
      this.dropped += 1;
      return null;
    }
    // What is uploaded is the speech, not the pause around it.
    const trimmed = trimSilence(samples, this.options.sampleRate, floor);
    return {
      samples: trimmed,
      sampleRate: this.options.sampleRate,
      duration: trimmed.length / this.options.sampleRate,
    };
  }

  private append(chunk: Int16Array): void {
    if (this.length + chunk.length > this.samples.length) {
      let size = this.samples.length * 2;
      while (size < this.length + chunk.length) size *= 2;
      const grown = new Int16Array(size);
      grown.set(this.samples.subarray(0, this.length));
      this.samples = grown;
    }
    this.samples.set(chunk, this.length);
    this.length += chunk.length;
  }

  /**
   * Drops the audio that can no longer be part of a phrase.
   *
   * While quiet, only the tail matters: it is what a phrase would start from if
   * he speaks on the next buffer.
   */
  private compact(): void {
    const keepFrom = this.state === 'speech'
      ? this.phraseStart
      : Math.max(this.phraseStart, this.cursor - this.frameSamples * 3);
    if (keepFrom <= 0) return;
    this.samples.copyWithin(0, keepFrom, this.length);
    this.length -= keepFrom;
    this.cursor -= keepFrom;
    this.phraseStart = Math.max(0, this.phraseStart - keepFrom);
  }
}

/**
 * Cuts the silence off both ends of a phrase.
 *
 * Every byte of it is uploaded, and the pause that ended the phrase is the
 * largest part of a short one. A little padding is kept so the first and last
 * word are never clipped.
 */
export function trimSilence(
  samples: Int16Array,
  sampleRate: number,
  threshold: number,
  paddingMs = 150,
): Int16Array {
  const frame = Math.max(1, Math.round((sampleRate * 20) / 1000));
  const loud = (from: number): number => {
    let sum = 0;
    const to = Math.min(samples.length, from + frame);
    for (let i = from; i < to; i += 1) {
      const value = samples[i] / 32768;
      sum += value * value;
    }
    return Math.sqrt(sum / Math.max(1, to - from));
  };
  let first = 0;
  while (first + frame <= samples.length && loud(first) < threshold) first += frame;
  let last = samples.length;
  while (last - frame >= first && loud(last - frame) < threshold) last -= frame;
  const padding = Math.round((paddingMs / 1000) * sampleRate);
  const from = Math.max(0, first - padding);
  const to = Math.min(samples.length, last + padding);
  return to > from ? samples.slice(from, to) : samples;
}

/** Turns the little-endian bytes the microphone delivers into samples. */
export function toInt16(buffer: ArrayBuffer): Int16Array {
  return new Int16Array(buffer.slice(0));
}

/** Turns 32-bit float samples into the 16-bit ones the recogniser expects. */
export function fromFloat32(buffer: ArrayBuffer): Int16Array {
  const floats = new Float32Array(buffer);
  const samples = new Int16Array(floats.length);
  for (let i = 0; i < floats.length; i += 1) {
    const value = Math.max(-1, Math.min(1, floats[i]));
    samples[i] = value < 0 ? value * 32768 : value * 32767;
  }
  return samples;
}
