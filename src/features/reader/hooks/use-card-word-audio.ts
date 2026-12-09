import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioPlayer, AudioStatus } from 'expo-audio';

import type { CardWordAudioTarget } from '@/features/reader/data/card-word-audio';
import { cardWordKey } from '@/features/reader/data/card-word-audio';
import { shubaWordAudioUrl } from '@/features/reader/data/shuba-word-audio';
import { shubaWordSpan } from '@/features/reader/data/shuba-word-timings';

export type { CardWordAudioTarget, CardWordReading } from '@/features/reader/data/card-word-audio';

/** What a small button in the difference card shows. */
export type CardWordAudioPhase = 'idle' | 'loading' | 'playing';

export type CardWordAudioState = {
  /** `reading:surah:ayah:position` of the word this state belongs to, or null. */
  key: string | null;
  phase: CardWordAudioPhase;
};

export type CardWordAudioOptions = {
  /**
   * The حفص clip of one word, from the reader's own word-by-word source: the
   * same call a tap on the word itself makes, so the card never opens a second
   * source or a second numbering.
   */
  hafsWordUrl: (target: Omit<CardWordAudioTarget, 'reading'>) => string;
  /** Called before the sound starts, so any other recitation can be paused. */
  onBeforePlay?: () => void;
  /** A word whose sound could not be fetched or played, in plain Arabic. */
  onError?: (message: string) => void;
};

const IDLE: CardWordAudioState = { key: null, phase: 'idle' };
/** A word is a fraction of a second of audio; this only guards a dead connection. */
const LOAD_TIMEOUT_MS = 20000;

/**
 * Plays one word of the difference card: the حفص word out of its own clip, and
 * the شعبة word out of its surah's recording.
 *
 * One word at a time, across both readings: a new press stops the one before
 * it, and the same press again stops the sound. The شعبة file is opened once
 * per surah and then seeked, so two words of the same surah do not refetch it,
 * and both readings stop on their own the moment the sound reaches its end —
 * the player is watched, not timed.
 */
export function useCardWordAudio(
  player: AudioPlayer,
  status: AudioStatus,
  options: CardWordAudioOptions,
): {
  state: CardWordAudioState;
  play: (target: CardWordAudioTarget) => void;
  stop: () => void;
  /** Stops, and forgets which file the player holds: another clip was loaded into it. */
  forgetSource: () => void;
} {
  const [state, setState] = useState<CardWordAudioState>(IDLE);
  const stateRef = useRef<CardWordAudioState>(IDLE);
  const targetRef = useRef<CardWordAudioTarget | null>(null);
  /** Where the next loaded word has to start, in milliseconds. */
  const pendingSeekRef = useRef<number | null>(null);
  /** True once the sound has started: only then can the end be watched. */
  const armedRef = useRef(false);
  /** The file currently open in the player, so a second word reuses it. */
  const sourceRef = useRef<string | null>(null);
  const requestRef = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { hafsWordUrl, onBeforePlay, onError } = options;

  const apply = useCallback((next: CardWordAudioState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const clearTimeoutRef = useCallback(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    requestRef.current += 1;
    pendingSeekRef.current = null;
    armedRef.current = false;
    targetRef.current = null;
    clearTimeoutRef();
    player.pause();
    apply(IDLE);
  }, [apply, clearTimeoutRef, player]);

  // The reader also plays single-word pronunciation clips in this same player.
  // Once one of those is loaded, the file this hook believes is open is gone.
  const forgetSource = useCallback(() => {
    sourceRef.current = null;
    stop();
  }, [stop]);

  const play = useCallback(
    (target: CardWordAudioTarget) => {
      const key = cardWordKey(target);
      const current = stateRef.current;
      if (current.key === key && current.phase !== 'idle') {
        stop();
        return;
      }
      let url: string;
      let seekMs: number;
      if (target.reading === 'shuba') {
        const span = shubaWordSpan(target.surahNumber, target.ayahNumber, target.position);
        if (!span) {
          // Only a marked word has a sound; the button is not drawn for others.
          onError?.('لا يتوفر تسجيل لهذه الكلمة.');
          return;
        }
        url = shubaWordAudioUrl(target.surahNumber);
        seekMs = span[0];
      } else {
        try {
          url = hafsWordUrl({
            surahNumber: target.surahNumber,
            ayahNumber: target.ayahNumber,
            position: target.position,
          });
        } catch {
          onError?.('لا يتوفر تسجيل صوتي لهذه الكلمة من المصدر.');
          return;
        }
        seekMs = 0;
      }
      requestRef.current += 1;
      const requestId = requestRef.current;
      armedRef.current = false;
      pendingSeekRef.current = seekMs;
      targetRef.current = target;
      clearTimeoutRef();
      onBeforePlay?.();
      player.pause();
      if (sourceRef.current !== url) {
        sourceRef.current = url;
        try {
          player.replace({ uri: url });
        } catch {
          sourceRef.current = null;
          pendingSeekRef.current = null;
          targetRef.current = null;
          apply(IDLE);
          onError?.('تعذر تشغيل تسجيل الكلمة.');
          return;
        }
      }
      apply({ key, phase: 'loading' });
      timeoutRef.current = setTimeout(() => {
        if (requestId !== requestRef.current) {
          return;
        }
        stop();
        onError?.('التسجيل لم يصل. جرّب تاني لما النت يرجع.');
      }, LOAD_TIMEOUT_MS);
    },
    [apply, clearTimeoutRef, hafsWordUrl, onBeforePlay, onError, player, stop],
  );

  // The seek waits for the file: seeking a source that is still opening is
  // dropped by the platform, which would leave the word playing from the start
  // of the surah.
  useEffect(() => {
    const startMs = pendingSeekRef.current;
    if (startMs === null || !status.isLoaded) {
      return;
    }
    const requestId = requestRef.current;
    pendingSeekRef.current = null;
    clearTimeoutRef();
    void player
      .seekTo(startMs / 1000)
      .catch(() => undefined)
      .then(() => {
        if (requestId !== requestRef.current) {
          return;
        }
        armedRef.current = true;
        apply({ key: stateRef.current.key, phase: 'playing' });
        player.play();
      });
  }, [apply, clearTimeoutRef, player, status.isLoaded, state.key]);

  // The end of the word, watched on the player's own clock. The شعبة word ends
  // where its span says; a حفص word is its own short file, so it ends when the
  // file does.
  useEffect(() => {
    const target = targetRef.current;
    if (!target || !armedRef.current) {
      return;
    }
    const span =
      target.reading === 'shuba'
        ? shubaWordSpan(target.surahNumber, target.ayahNumber, target.position)
        : null;
    const finished =
      target.reading === 'hafs'
        ? status.didJustFinish
        : status.playing && span !== null && status.currentTime * 1000 >= span[1];
    if (!finished) {
      return;
    }
    armedRef.current = false;
    player.pause();
    targetRef.current = null;
    apply(IDLE);
  }, [apply, player, status.currentTime, status.didJustFinish, status.playing]);

  // A source the phone refused to open (a dropped connection, a missing file).
  useEffect(() => {
    if (!status.error || stateRef.current.phase === 'idle') {
      return;
    }
    stop();
    onError?.('تعذر تشغيل تسجيل الكلمة.');
  }, [onError, status.error, stop]);

  useEffect(
    () => () => {
      if (timeoutRef.current !== null) {
        clearTimeout(timeoutRef.current);
      }
    },
    [],
  );

  return { state, play, stop, forgetSource };
}
