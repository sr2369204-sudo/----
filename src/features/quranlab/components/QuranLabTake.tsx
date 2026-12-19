import { Ionicons } from '@expo/vector-icons';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  Vibration,
} from 'react-native';

import { friendlyError } from '@/features/errors/friendly-error';
import type { RecitationScope } from '@/features/reader/services/recitation-queue';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import { useTheme } from '@/hooks/use-theme';

import {
  createAligner,
  expectedWords,
  feedAligner,
  isWordConfirmed,
  isWordJudged,
  isWordWrong,
  lettersOfText,
  lettersOfUnits,
  mapWords,
  heardPath,
  wordLetters,
  heardWords,
  type Aligner,
  type LiveToken,
} from '../feedback/live-compare';
import type { QuranLabWordReview } from '../feedback/recitation-review';
import { useTasmi3DevStore } from '../state/tasmi3-dev-store';
import { joinAyahUnits } from '../feedback/multi-ayah';
import { createSessionGate } from '../feedback/scheduling';
import {
  cancelQuranLabTake,
  finishQuranLabTake,
  observeQuranLabChunks,
  observeQuranLabEvents,
  prefetchQuranLabModel,
  quranLabReferenceUnits,
  reportQuranLabRecited,
  startQuranLabTake,
} from '../services/quranlab-native';
import { createTakeGate, startWithGenerationGuard } from '../services/take-gate';

type Props = {
  scope: RecitationScope;
  /** The words of the scope, in order, one flat list across its ayat. */
  ayahWords: string[] | null;
  /** How many words each ayah of the scope has, in order. */
  ayahWordCounts: number[] | null;
  /** Clears the previous take's marks before a new one starts. */
  onHide: () => void;
  onReveal: () => void;
  /** How far the recitation has reached, in words of the flat list. */
  onProgress?: (word: number | null) => void;
  /** Reports whether the take is running, so the floating control can follow. */
  onRunningChange?: (running: boolean, stop?: () => void) => void;
  /** Publishes one ayah's word reviews so the reader can paint its words. */
  onAyahFeedback?: (ayahNumber: number, reviews: QuranLabWordReview[]) => void;
  /** Silences both tones; the switch that sets it sits in the tasmi3 sheet. */
  muted?: boolean;
};

type Phase = 'idle' | 'starting' | 'listening';

/** The known ayah range of a scope, when the reader picked one. */
function scopeRange(scope: RecitationScope): { surah: number; from: number; to: number } | null {
  if (scope.type === 'ayah') {
    return { surah: scope.surahNumber, from: scope.ayahNumber, to: scope.ayahNumber };
  }
  if (scope.type === 'ayahRange') {
    return { surah: scope.surahNumber, from: scope.fromAyah, to: scope.toAyah };
  }
  return null;
}

/** How long a take may take to open before the screen stops waiting. */
const START_TIMEOUT_MS = 20000;

/**
 * How long a silence ends the wait for the newest sound. The last sound of what
 * he said is held back for the sound after it, and a silence means there is no
 * next sound, so the word he just finished is revealed instead of staying
 * hidden until he says another one.
 */
const SETTLE_AFTER_SILENCE_MS = 1100;

/**
 * The opening tone of a take. It is played and finished *before* the microphone
 * opens: on the build of 01a24b0a it played as the take opened the mic and the
 * recorder lost capture, so nothing reached the model.
 *
 * A word that needs a look is signalled with a short vibration instead of a
 * sound, because a vibration never enters the microphone stream: it can fire the
 * moment the word is flagged, while he is still reciting, which a tone could not
 * do without its own sound landing in the model's stream.
 */
const START_TONE = require('../../../../assets/sounds/tasmi3-start.wav');
/** How long the opening tone runs, so the take can wait it out before the mic. */
const START_TONE_MS = 260;
/** One short, quiet buzz for a word to look at. */
const WRONG_BUZZ_MS = 35;
/**
 * How long to wait before buzzing again. Several words can be flagged in one
 * pass, and three buzzes in a row read as an alarm rather than as "look here".
 */
const BUZZ_GAP_MS = 700;

/**
 * Where the one-time Quran Lab disclosure acceptance is remembered, in the
 * app's own settings table (the same pattern as the tasmi3 developer switch).
 * The version suffix lets a changed disclosure be shown again.
 */
const DISCLOSURE_CONSENT_KEY = 'quranlab.disclosureConsent.v1';

/**
 * The diagnostic block stays in the build but off the screen: he will not copy
 * it, so it is a fallback for the next take that needs it, one flag away.
 */
const SHOW_DIAGNOSTIC = false;

/**
 * One compact readout of a take, small enough to read in a screenshot and to
 * copy by hand: the page's word list and the reference's, the word boundaries
 * the model sent, and where every verdict landed. It carries no audio and it
 * leaves the device only when the reader copies it.
 */
function diagnosticLines(input: {
  pageCounts: number[] | null;
  refCounts: number[] | null;
  map: number[] | null;
  heard: number[][];
  expected: string[] | null;
  pageLetters: string[] | null;
  judged: { index: number; page: number; wrong: boolean }[];
  settled: number;
  tokens: number;
}): string {
  const sum = (values: number[] | null): number =>
    values ? values.reduce((total, value) => total + value, 0) : 0;
  const list = (values: number[] | null): string =>
    values && values.length > 0 ? values.join(',') : '?';
  const shifted = input.map ? input.map.some((value, index) => value !== index) : false;
  const lines = [
    `p${sum(input.pageCounts)}[${list(input.pageCounts)}] r${sum(input.refCounts)}[${list(input.refCounts)}] m${shifted ? (input.map?.join(',') ?? '?') : '='}`,
    `h${input.heard.length}:${input.heard.map((word) => lettersOfUnits(word)).join('|')}`,
    `v:${input.judged.map((word) => `${word.index}${word.wrong ? '-' : '+'}${word.page}`).join(' ')}`,
    `n:${input.settled}/${input.tokens}`,
  ];
  if (input.expected && input.pageLetters) {
    lines.push(`rL:${input.expected.join('|')}`, `pL:${input.pageLetters.join('|')}`);
  }
  return lines.join('\n');
}

/**
 * One continuous take for the whole scope.
 *
 * There are no ayah steps and no silences: he presses start, recites the page in
 * his own flow, and the words of the page are painted as the model settles them
 * — green where the word matches, red where it is different or was skipped. Only
 * the stop button ends the take. The heavy engine is not run here at all.
 */
export function QuranLabTake({
  scope,
  ayahWords,
  ayahWordCounts,
  onHide,
  onReveal,
  onProgress,
  onRunningChange,
  onAyahFeedback,
  muted = false,
}: Props) {
  const colors = useTheme();
  const [phase, setPhase] = useState<Phase>('idle');
  const [busy, setBusy] = useState(false);
  const [heardCount, setHeardCount] = useState(0);
  const [markedCount, setMarkedCount] = useState(0);
  const [settledCount, setSettledCount] = useState(0);
  const [soundCount, setSoundCount] = useState(0);
  const [refReady, setRefReady] = useState(false);
  const [heardText, setHeardText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [modelPct, setModelPct] = useState<number | null>(null);
  // 'checking' until the model is confirmed on the phone; a download in progress
  // is not a failure, so the take cannot start and no error is shown for it.
  const [modelState, setModelState] = useState<'checking' | 'ready' | 'failed'>('checking');
  const [diag, setDiag] = useState('');
  // SEC-04/AUDIO-09: nothing contacts Quran Lab — no model download, no
  // reference fetch, no recording — until the reader has read the disclosure
  // below and accepted it once. 'checking' until the saved answer is read.
  const [consent, setConsent] = useState<'checking' | 'needed' | 'granted'>('checking');
  const database = useSQLiteContext();

  const phaseRef = useRef<Phase>('idle');
  const gateRef = useRef(createSessionGate());
  // AUDIO-04: generation guard for the start chain. Checked after every
  // await; cancelling, timing out or unmounting invalidates the attempt, and
  // a native start that still lands afterwards is cancelled immediately.
  const takeGateRef = useRef(createTakeGate());
  const onProgressRef = useRef(onProgress);
  const onRunningChangeRef = useRef(onRunningChange);
  const onAyahFeedbackRef = useRef(onAyahFeedback);
  useEffect(() => {
    onProgressRef.current = onProgress;
    onRunningChangeRef.current = onRunningChange;
    onAyahFeedbackRef.current = onAyahFeedback;
  });

  const range = scopeRange(scope);
  const wordCount = ayahWords?.length ?? 0;

  // The scope's words, split per ayah, so a flat index can be painted on the
  // right ayah of the page.
  const slices = useMemo(() => {
    if (!ayahWordCounts || ayahWordCounts.length === 0) {
      return null;
    }
    // The ayah number of a slice is the ayah it is on the page, not its place in
    // the scope: a scope that opens at 41:30 is ayat 30 to 34, and a review
    // filed under 1 never reaches the page.
    const first = range?.from ?? 1;
    let start = 0;
    return ayahWordCounts.map((count, index) => {
      const slice = { ayahNumber: first + index, start, count };
      start += count;
      return slice;
    });
  }, [ayahWordCounts, range]);

  // The expected units of the whole scope, and the aligner built from them.
  const refUnitsRef = useRef<number[] | null>(null);
  const refCountsRef = useRef<number[] | null>(null);
  const refAyahsRef = useRef<number[][] | null>(null);
  /** The page word of every reference word of the scope. */
  const pageMapRef = useRef<number[] | null>(null);
  const alignerRef = useRef<Aligner | null>(null);
  const tokensRef = useRef<LiveToken[] | null>(null);
  const settledRef = useRef(0);
  const heardWordsRef = useRef(0);
  const progressRef = useRef(0);
  const stallRef = useRef(0);
  const lastSettledRef = useRef(-1);
  /** The sounds heard so far, so a silence can settle the newest one. */
  const soundsRef = useRef<number[]>([]);
  /** Settles the newest sound after a silence, so the last word still appears. */
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canAnalyze = !!range && wordCount > 0 && !!slices;

  // The saved disclosure answer. A read failure asks again rather than
  // assuming consent: the disclosure is shown and nothing is fetched.
  useEffect(() => {
    let live = true;
    void database
      .getFirstAsync<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = ?',
        DISCLOSURE_CONSENT_KEY,
      )
      .then((row) => {
        if (live) setConsent(row?.value === 'accepted' ? 'granted' : 'needed');
      })
      .catch(() => {
        if (live) setConsent('needed');
      });
    return () => {
      live = false;
    };
  }, [database]);

  /** Records the one-time disclosure acceptance, then the model may download. */
  function acceptDisclosure(): void {
    setConsent('granted');
    void database
      .runAsync(
        `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        DISCLOSURE_CONSENT_KEY,
        'accepted',
        new Date().toISOString(),
      )
      .catch(() => undefined);
  }

  // The model is fetched while he is choosing the scope, so the first start
  // does not wait for it — but only after the disclosure is accepted, never
  // on panel open alone and never at app launch (SEC-04/AUDIO-09).
  useEffect(() => {
    if (consent !== 'granted') {
      return;
    }
    let live = true;
    void prefetchQuranLabModel((done, total) => {
      if (!live || !Number.isFinite(done) || !Number.isFinite(total) || total <= 0) {
        return;
      }
      setModelPct(Math.min(100, Math.round((done / total) * 100)));
    })
      .then((ok) => {
        if (live) setModelState(ok ? 'ready' : 'failed');
      })
      .catch(() => {
        if (live) setModelState('failed');
      });
    return () => {
      live = false;
    };
  }, [consent]);

  // The reference words of the whole scope, fetched in the background: every
  // ayah of the range, in order, joined into one flat list. The load belongs to
  // the scope, not to a take: starting a take must not cancel it. It reaches
  // the vendor's model, so it also waits for the disclosure acceptance.
  const refGenRef = useRef(0);
  // scopeRange builds a fresh object on every render, so the effect keys on
  // the range's numbers: depending on the object itself would reload the
  // reference and drop the aligner on every render of a running take.
  const rangeSurah = range?.surah;
  const rangeFrom = range?.from;
  const rangeTo = range?.to;
  useEffect(() => {
    refUnitsRef.current = null;
    alignerRef.current = null;
    if (
      rangeSurah === undefined ||
      rangeFrom === undefined ||
      rangeTo === undefined ||
      consent !== 'granted'
    ) {
      return;
    }
    const surah = rangeSurah;
    const from = rangeFrom;
    const to = rangeTo;
    refGenRef.current += 1;
    const gen = refGenRef.current;
    const load = async () => {
      const counts: number[] = [];
      const perAyah: number[][] = [];
      for (let ayah = from; ayah <= to; ayah += 1) {
        const units = await quranLabReferenceUnits(surah, ayah);
        if (gen !== refGenRef.current) {
          return;
        }
        if (ayah === from) {
          setRefReady(false);
        }
        if (!units?.length) {
          return;
        }
        // The reference carries the word boundary between words, so the words
        // of the scope come from it and never from the heard stream.
        perAyah.push(units);
        counts.push(expectedWords(units).length);
      }
      if (gen !== refGenRef.current) {
        return;
      }
      // One word bar where one ayah ends and the next begins: without it the
      // last word of an ayah and the first word of the next are read as one
      // word, and every word after that boundary is a place out.
      const joined = joinAyahUnits(perAyah);
      refUnitsRef.current = joined;
      refCountsRef.current = counts;
      refAyahsRef.current = perAyah;
      alignerRef.current = createAligner(joined, counts);
      setRefReady(alignerRef.current !== null);
    };
    void load().catch(() => undefined);
    return () => {
      refGenRef.current += 1;
    };
  }, [rangeSurah, rangeFrom, rangeTo, consent]);

  // The page's words and the reference's words are not always the same list: a
  // pause mark or a sajdah sign counts as a word on the page. Every reference
  // word is given the page word it belongs to, so a mark never lands on its
  // neighbour.
  useEffect(() => {
    const perAyah = refAyahsRef.current;
    const counts = refCountsRef.current;
    if (!perAyah || !counts || !ayahWords || !ayahWordCounts) {
      pageMapRef.current = null;
      return;
    }
    const flat: number[] = [];
    let pageStart = 0;
    for (let a = 0; a < perAyah.length; a += 1) {
      const pageCount = ayahWordCounts[a] ?? 0;
      const pageWords = ayahWords.slice(pageStart, pageStart + pageCount).map(lettersOfText);
      const expected = expectedWords(perAyah[a]).map(lettersOfUnits);
      const mapped = mapWords(expected, pageWords);
      for (const index of mapped) flat.push(index < 0 ? -1 : pageStart + index);
      pageStart += pageCount;
    }
    pageMapRef.current = flat.length > 0 ? flat : null;
  }, [ayahWords, ayahWordCounts, refReady]);

  /**
   * Moves the page on to the word he has reached, and only ever forward. If the
   * place has not moved for a while the page still moves on by one word, so a
   * take can never leave it blank.
   */
  function advance(aligner: Aligner): void {
    const map = pageMapRef.current;
    const reached = aligner.reached;
    const lastWord = reached - 1;
    const pageLast = map && lastWord >= 0 && lastWord < map.length ? map[lastWord] : lastWord;
    let next = Math.min(pageLast + 1, wordCount);
    if (next <= progressRef.current && stallRef.current >= 6) {
      next = Math.min(progressRef.current + 1, wordCount);
      stallRef.current = 0;
    }
    if (next > progressRef.current) {
      progressRef.current = next;
      onProgressRef.current?.(next);
    }
  }

  /**
   * The newest settled sound is held back during the take, because a sound is
   * decided with the sound after it. A silence means there is no sound after it:
   * it is settled now, so the last word he said appears instead of waiting for
   * a next word that may never come.
   */
  function settle(): void {
    const aligner = alignerRef.current;
    const sounds = soundsRef.current;
    if (!aligner || !sounds || sounds.length === 0) return;
    feedAligner(aligner, sounds, aligner.heard, true);
    publish(aligner);
    advance(aligner);
  }

  /** Settles after this long without a new sound. */
  function armSettle(): void {
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      if (phaseRef.current !== 'listening') return;
      settle();
    }, SETTLE_AFTER_SILENCE_MS);
  }

  /** Paints the flat marks on the ayat they belong to. */
  function publish(aligner: Aligner): void {
    const current = slices;
    if (!current) {
      return;
    }
    const map = pageMapRef.current;
    const perAyah = new Map<number, QuranLabWordReview[]>();
    let flagged = 0;
    for (let word = 0; word < aligner.reached; word += 1) {
      if (!isWordJudged(aligner, word)) continue;
      const pageWord = map && word < map.length ? map[word] : word;
      if (pageWord < 0) continue;
      const slice = current.find((s) => pageWord >= s.start && pageWord < s.start + s.count);
      if (!slice) continue;
      const wrong = isWordWrong(aligner, word);
      if (wrong) {
        flagged += 1;
        // A word that needs a look is felt, not heard: a vibration never reaches
        // the microphone, so it can fire now, while he is still reciting.
        if (!buzzedRef.current.has(word)) {
          buzzedRef.current.add(word);
          const now = Date.now();
          if (!mutedRef.current && now - lastBuzzRef.current >= BUZZ_GAP_MS) {
            lastBuzzRef.current = now;
            try {
              Vibration.vibrate(WRONG_BUZZ_MS);
            } catch {
              // A buzz that fails is not a reason to lose the take.
            }
          }
        }
      }
      const list = perAyah.get(slice.ayahNumber) ?? [];
      const letters = wrong ? wordLetters(aligner, word) : null;
      // Green is a claim about a word he said, so it is only given to a word the
      // model actually heard and matched. A word the place walked over, or one
      // it had to doubt, is left plain: the take says nothing about it.
      const heardIt = isWordConfirmed(aligner, word);
      const state = wrong ? 'wrong' : heardIt ? 'ok' : 'plain';
      list.push({
        index: pageWord - slice.start,
        flagged: wrong,
        state,
        reasons: wrong
          ? [aligner.hits[word] === 0 ? 'لم تُسمع هذه الكلمة' : 'كلمة مختلفة عمّا هو متوقع']
          : [],
        expected: letters?.expected,
        heard: letters?.heard,
        expectedCount: letters?.expectedCount,
        heardCount: letters?.heardCount,
        detail: letters?.detail,
      });
      perAyah.set(slice.ayahNumber, list);
    }
    for (const [ayahNumber, reviews] of perAyah) {
      onAyahFeedbackRef.current?.(ayahNumber, reviews);
    }
    setMarkedCount(flagged);
  }

  // The native chunk/event subscription below is opened once for the life of
  // the panel and never torn down by a re-render: the handlers it calls are
  // read through this ref, refreshed after every render (the same pattern as
  // onProgressRef above), so they always see the newest slices and words
  // without the listeners being removed and re-added mid-take, where a chunk
  // landing in the gap would be lost.
  const takeLiveRef = useRef({
    advance,
    armSettle,
    ayahWordCounts,
    ayahWords,
    onReveal,
    publish,
    settle,
  });
  useEffect(() => {
    takeLiveRef.current = {
      advance,
      armSettle,
      ayahWordCounts,
      ayahWords,
      onReveal,
      publish,
      settle,
    };
  });

  useEffect(() => {
    const offChunks = observeQuranLabChunks((chunk) => {
      if (phaseRef.current !== 'listening' || !gateRef.current.isLive()) {
        return;
      }
      // Parsing the token list is the only cost here, so it is done only when
      // the take has moved on. The settled token count is the field every build
      // of the native module sends; `wordCount` only exists in newer ones, so it
      // can never be the key here.
      const settledNow = Number.isInteger(chunk.settled)
        ? chunk.settled
        : typeof chunk.tokens === 'string'
          ? chunk.tokens.length
          : -1;
      if (settledNow === lastSettledRef.current) {
        return;
      }
      lastSettledRef.current = settledNow;
      let tokens: LiveToken[] | null = null;
      try {
        const parsed = typeof chunk.tokens === 'string' ? JSON.parse(chunk.tokens) : null;
        tokens = Array.isArray(parsed) ? (parsed as LiveToken[]) : null;
      } catch {
        tokens = null;
      }
      if (!tokens) {
        return;
      }
      tokensRef.current = tokens;
      // What the model itself says it heard, as it hears it.
      if (typeof chunk.text === 'string' && chunk.text !== '') {
        setHeardText(chunk.text);
      }
      settledRef.current = Number.isInteger(chunk.settled) ? chunk.settled : 0;
      setSettledCount(settledRef.current);
      // The settled sounds, consonants only: what the comparison reads. The
      // decoded stream has no word boundary in it, so words come from the
      // reference and the sounds are lined up against it.
      const sounds = heardPath(tokens, settledRef.current);
      if (!sounds) {
        return;
      }
      setSoundCount(sounds.length);
      soundsRef.current = sounds;
      const aligner = alignerRef.current;
      if (!aligner) {
        return;
      }
      // The sounds only ever grow, so a shorter list than what is already lined
      // up carries nothing new: the place never moves back.
      // The newest settled sound is left for the next chunk: every decision in
      // the aligner looks one sound ahead, and a sound decided with nothing
      // after it is decided blind.
      feedAligner(aligner, sounds, aligner.heard, false);
      const reached = aligner.reached;
      if (reached > heardWordsRef.current) {
        heardWordsRef.current = reached;
        setHeardCount(reached);
        stallRef.current = 0;
      } else {
        stallRef.current += 1;
      }
      takeLiveRef.current.publish(aligner);
      // The diagnostic readout: what the two word lists are, where the model
      // put its word boundaries, and where each verdict landed. Nothing here
      // leaves the phone by itself.
      const heardWordList = heardWords(tokens, settledRef.current, false) ?? [];
      const pageMap = pageMapRef.current;
      const judged: { index: number; page: number; wrong: boolean }[] = [];
      for (let word = 0; word < aligner.reached; word += 1) {
        if (!isWordJudged(aligner, word)) continue;
        judged.push({
          index: word,
          page: pageMap && word < pageMap.length ? pageMap[word] : word,
          wrong: isWordWrong(aligner, word),
        });
      }
      const firstRef = refAyahsRef.current?.[0] ?? null;
      const firstPageCount = takeLiveRef.current.ayahWordCounts?.[0] ?? 0;
      setDiag(
        diagnosticLines({
          pageCounts: takeLiveRef.current.ayahWordCounts ?? null,
          refCounts: refCountsRef.current,
          map: pageMap,
          heard: heardWordList,
          expected: firstRef ? expectedWords(firstRef).map(lettersOfUnits) : null,
          pageLetters: takeLiveRef.current.ayahWords
            ? takeLiveRef.current.ayahWords.slice(0, firstPageCount).map(lettersOfText)
            : null,
          judged,
          settled: settledRef.current,
          tokens: tokens.length,
        }),
      );
      takeLiveRef.current.advance(aligner);
      // The newest sound is waiting for the one after it. If he stops talking,
      // there is no next sound, so the wait is ended by a silence instead: the
      // last word he said must appear without him having to say another one.
      takeLiveRef.current.armSettle();
    });
    const offEvents = observeQuranLabEvents((event) => {
      if (event.type === 'error') {
        const message = friendlyError(
          event.message || event.error || event.fix,
          'تعذّر الاستماع. تحقق من إذن الميكروفون واتصال الإنترنت ثم أعد المحاولة.',
        );
        setNote(message);
        return;
      }
      if (event.type === 'ended' && phaseRef.current === 'listening') {
        // The SDK closed the take by itself. Nothing restarts silently.
        if (settleTimerRef.current) {
          clearTimeout(settleTimerRef.current);
          settleTimerRef.current = null;
        }
        takeLiveRef.current.settle();
        gateRef.current.close();
        takeGateRef.current.invalidate();
        phaseRef.current = 'idle';
        setPhase('idle');
        setBusy(false);
        onRunningChangeRef.current?.(false);
        takeLiveRef.current.onReveal();
        // Capture is over, so the audio session goes back to playback.
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
          () => undefined,
        );
        setNote('انتهى الاستماع من جانب النموذج. اضغط للبدء من جديد.');
      }
    });
    return () => {
      offChunks();
      offEvents();
    };
  }, []);

  // The diagnostic box is for a developer, not for a reader: it is off until it
  // is turned on in the settings screen.
  const showDiagnostics = useTasmi3DevStore((state) => state.diagnostics) === true;
  // A quiet halo behind the stop button, so a running take reads as running at a
  // glance without a line of text saying so.
  const pulse = useRef(new Animated.Value(0)).current;
  const listening = phase === 'listening';
  useEffect(() => {
    if (!listening) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1500, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [listening, pulse]);

  const startTone = useAudioPlayer(START_TONE);
  const mutedRef = useRef(muted);
  // The words already buzzed for, so a word that stays flagged never buzzes
  // twice and only a newly flagged word is felt.
  const buzzedRef = useRef<Set<number>>(new Set());
  const lastBuzzRef = useRef(0);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  /** One short tone. A tone is a courtesy: it must never break a take. */
  function playTone(player: typeof startTone): void {
    if (mutedRef.current) return;
    try {
      void player.seekTo(0);
      player.play();
    } catch {
      // A tone that fails is not a reason to lose the take.
    }
  }

  /**
   * Opens one take under the generation guard (AUDIO-04): the attempt's id is
   * checked after every await, so a timeout, a cancel or leaving the screen
   * mid-start abandons the attempt at once, and a native start that still
   * lands afterwards is cancelled immediately by the guard. Every path that
   * does not reach listening restores the audio mode and the UI in `finally`.
   */
  async function start(): Promise<void> {
    if (phaseRef.current !== 'idle') {
      return;
    }
    if (consent !== 'granted') {
      setNote('اقرأ الإفصاح اللي فوق ووافق عليه الأول عشان نبدأ التسميع.');
      return;
    }
    if (modelState === 'checking') {
      return;
    }
    if (!canAnalyze) {
      setNote(
        range
          ? 'نص المقطع غير متاح للمقارنة الآن.'
          : 'اختر آية أو مقطعًا من الآيات لبدء الاستماع.',
      );
      return;
    }
    const takeGate = takeGateRef.current;
    const attemptId = takeGate.begin();
    phaseRef.current = 'starting';
    setPhase('starting');
    setBusy(true);
    setNote(null);
    setDiag('');
    heardWordsRef.current = 0;
    buzzedRef.current.clear();
    lastBuzzRef.current = 0;
    progressRef.current = 0;
    stallRef.current = 0;
    lastSettledRef.current = -1;
    tokensRef.current = null;
    soundsRef.current = [];
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    settledRef.current = 0;
    setHeardCount(0);
    setMarkedCount(0);
    setSoundCount(0);
    setHeardText('');
    const units = refUnitsRef.current;
    if (units) {
      alignerRef.current = createAligner(units, refCountsRef.current ?? undefined);
      setRefReady(alignerRef.current !== null);
    } else {
      alignerRef.current = null;
    }
    let audioModeSet = false;
    let listening = false;
    try {
      let granted = false;
      try {
        const permission = await requestRecordingPermissionsAsync();
        granted = permission.granted;
      } catch {
        granted = false;
      }
      if (!takeGate.isCurrent(attemptId)) {
        return;
      }
      if (!granted) {
        setNote('لم يتم منح إذن الميكروفون. اسمح به من إعدادات التطبيق ثم أعد المحاولة.');
        return;
      }
      // The start tone goes first and is waited out, and only then is the session
      // handed back to recording and the microphone opened. A tone that is still
      // playing when capture starts takes the session from the recorder.
      if (!mutedRef.current) {
        playTone(startTone);
        await new Promise<void>((resolve) => setTimeout(resolve, START_TONE_MS));
        if (!takeGate.isCurrent(attemptId)) {
          return;
        }
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(
        () => undefined,
      );
      audioModeSet = true;
      if (!takeGate.isCurrent(attemptId)) {
        return;
      }
      const sessionId = gateRef.current.begin();
      const outcome = await startWithGenerationGuard({
        gate: takeGate,
        id: attemptId,
        start: startQuranLabTake,
        cancel: cancelQuranLabTake,
        timeoutMs: START_TIMEOUT_MS,
      });
      if (outcome !== 'started') {
        gateRef.current.close();
        if (outcome === 'timeout' || outcome === 'failed') {
          setNote(
            'تعذّر بدء الاستماع. تحقق من إذن الميكروفون واتصال الإنترنت أو جاهزية النموذج.',
          );
        }
        return;
      }
      if (!gateRef.current.open(sessionId)) {
        // The chunk gate was closed under us (stop/unmount) after the native
        // start landed: close the microphone rather than listen unheard.
        takeGate.invalidate();
        cancelQuranLabTake();
        return;
      }
      // A tasmi3 take hides the page only once the take has really started:
      // a word appears only once the place has passed it, then it is tinted
      // green or red.
      listening = true;
      onHide();
      phaseRef.current = 'listening';
      setPhase('listening');
      onRunningChangeRef.current?.(true, stop);
    } finally {
      if (listening) {
        setBusy(false);
      } else if (takeGate.isCurrent(attemptId) || takeGate.current() === null) {
        // This attempt still owns the screen (or nobody does): restore the
        // audio session and the idle UI on every non-listening path. When a
        // newer attempt owns the screen, it owns the restore too.
        if (audioModeSet) {
          void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
            () => undefined,
          );
        }
        gateRef.current.close();
        phaseRef.current = 'idle';
        setPhase('idle');
        setBusy(false);
        onRunningChangeRef.current?.(false);
        // A failed or cancelled start must leave the page readable.
        onReveal();
      }
    }
  }

  function stop(): void {
    if (phaseRef.current === 'idle') {
      return;
    }
    if (phaseRef.current === 'starting') {
      // Cancelling mid-start (AUDIO-04): invalidate the attempt and cancel
      // the native side at once. If the native start still lands afterwards,
      // the generation guard cancels it the moment it opens, and start()'s
      // finally restores the audio mode and the UI.
      takeGateRef.current.invalidate();
      gateRef.current.close();
      cancelQuranLabTake();
      phaseRef.current = 'idle';
      setPhase('idle');
      setBusy(false);
      onRunningChangeRef.current?.(false);
      onReveal();
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
        () => undefined,
      );
      setNote('أُلغي بدء التسميع.');
      return;
    }
    takeGateRef.current.invalidate();
    gateRef.current.close();
    phaseRef.current = 'idle';
    setPhase('idle');
    onRunningChangeRef.current?.(false);
    // The take is over: everything the model settled is lined up, and every
    // word he never reached is marked now.
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    const aligner = alignerRef.current;
    const tokens = tokensRef.current;
    if (aligner && tokens) {
      const sounds = heardPath(tokens, tokens.length);
      if (sounds) {
        // The take is over, so the last sound is decided with everything it had.
        feedAligner(aligner, sounds, aligner.heard, true);
      }
      publish(aligner);
      advance(aligner);
    }
    if (range) {
      reportQuranLabRecited(range.surah, range.from, range.to);
    }
    void finishQuranLabTake().catch(() => undefined);
    onReveal();
    setNote('انتهى التسميع. الكلمات المعلّمة بالأحمر هي ما لم يطابق النص.');
    // Capture is over, so the session can go back to playback and the wrong tone
    // can sound without ever sitting under the microphone.
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
      () => undefined,
    );
  }

  // Leaving the screen closes the take, including one still starting: the
  // attempt is invalidated and the native side cancelled at once, and a
  // native start that lands afterwards is cancelled by the guard (AUDIO-04).
  useEffect(() => {
    const gate = gateRef.current;
    const takeGate = takeGateRef.current;
    return () => {
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      takeGate.invalidate();
      gate.close();
      cancelQuranLabTake();
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
        () => undefined,
      );
    };
  }, []);

  const running = phase === 'listening';
  const starting = phase === 'starting';
  const modelLoading = consent === 'granted' && modelState === 'checking';
  const phaseLabel =
    consent !== 'granted'
      ? 'اقرأ الإفصاح ووافق عليه عشان نبدأ'
      : modelLoading
        ? 'بيتنزّل النموذج، استنى شوية'
        : starting
          ? 'جارٍ تجهيز التسميع… اضغط للإلغاء'
          : busy
            ? 'جارٍ تجهيز التسميع…'
            : running
              ? heardCount >= 1
                ? `جارٍ الاستماع… سمع ${toArabicNumberString(heardCount)} من ${toArabicNumberString(wordCount)} كلمة`
                : `جارٍ الاستماع… لم يبلغ كلمة بعد (رموز ${toArabicNumberString(settledCount)}، حروف ${toArabicNumberString(soundCount)}، نص ${refReady ? '✓' : '✗'})`
              : 'اضغط لبدء التسميع';

  return (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.text }]}>الاستماع والتحليل (Quran Lab)</Text>
      {consent === 'needed' && (
        <View
          style={[
            styles.disclosureBox,
            { borderColor: colors.border, backgroundColor: colors.backgroundSelected },
          ]}>
          <Text style={[styles.disclosureTitle, { color: colors.text }]}>
            قبل ما نبدأ التسميع
          </Text>
          <Text style={[styles.disclosureText, { color: colors.textSecondary }]}>
            التسميع بيستخدم نموذج Quran Lab. أول مرة بس بيتنزّل النموذج على جهازك (حوالي ٥٥
            ميجابايت)، فالأفضل تكون على واي فاي عشان ما يستهلكش من باقة النت.
          </Text>
          <Text style={[styles.disclosureText, { color: colors.textSecondary }]}>
            صوتك بيتلقط بالميكروفون وبيتعالج عشان التسميع يتعرّف على قراءتك ويقارنها بالنص.
            وحسب وثيقة Quran Lab، الـSDK ممكن يرسل إحصاءات استخدام، وممكن يطلب منك مشاركة
            تسجيلاتك مع Quran Lab — فمش بنقول إن مفيش أي حاجة بتتبعت خالص.
          </Text>
          <Text style={[styles.disclosureText, { color: colors.textSecondary }]}>
            مش هيتنزّل النموذج ولا هيتفتح الميكروفون غير لما توافق هنا. الموافقة دي مرة واحدة
            وبتتحفظ على جهازك.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="موافق، نزّل النموذج"
            onPress={acceptDisclosure}
            style={({ pressed }) => [styles.disclosureButton, pressed && styles.pressed]}>
            <Text style={styles.disclosureButtonText}>موافق — نزّل النموذج</Text>
          </Pressable>
        </View>
      )}
      <View style={styles.ring}>
        {running && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.halo,
              {
                opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.42, 0] }),
                transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.55] }) }],
              },
            ]}
          />
        )}
        <View
          style={[
            styles.ringInner,
            running
              ? { borderColor: 'rgba(198,40,40,0.55)' }
              : { borderColor: 'rgba(201,162,39,0.55)' },
          ]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              running ? 'إيقاف التسميع' : starting ? 'إلغاء بدء التسميع' : 'بدء التسميع'
            }
            disabled={
              consent !== 'granted' ||
              modelLoading ||
              (busy && !starting) ||
              (!running && !starting && !canAnalyze)
            }
            onPress={() => void (running || starting ? stop() : start())}
            style={({ pressed }) => [
              styles.button,
              running ? styles.buttonRecording : styles.buttonIdle,
              pressed && styles.pressed,
              (consent !== 'granted' ||
                modelLoading ||
                (busy && !starting) ||
                (!running && !starting && !canAnalyze)) &&
                styles.disabled,
            ]}>
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Ionicons
                name={running ? 'stop' : 'mic'}
                size={running ? 26 : 30}
                color={running ? '#FFFFFF' : '#0B231A'}
              />
            )}
          </Pressable>
        </View>
      </View>
      <Text style={[styles.timer, { color: running ? colors.text : colors.textSecondary }]}>
        {phaseLabel}
      </Text>

      {modelLoading && (
        <View
          accessibilityRole="progressbar"
          style={[styles.modelBox, { borderColor: colors.border, backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.modelPct, { color: colors.text }]}>
            {modelPct !== null ? `${toArabicNumberString(modelPct)}٪` : '…'}
          </Text>
          <View style={styles.modelTrack}>
            <View style={[styles.modelFill, { width: `${modelPct ?? 0}%` }]} />
          </View>
        </View>
      )}

      {!ayahWords?.length && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          بيتجهّز نص المقطع، استنى لحظة.
        </Text>
      )}

      {running && showDiagnostics && (
        <View style={[styles.live, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            {heardCount >= 1
              ? `سمع النموذج ${toArabicNumberString(heardCount)} من ${toArabicNumberString(wordCount)} كلمة.`
              : 'جارٍ الاستماع...'}
          </Text>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            اقرأ الصفحة كاملة كما تحب؛ الأخضر كلمة صحيحة، والأحمر كلمة مختلفة أو لم تُسمع.
          </Text>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            ثبّت النموذج {toArabicNumberString(settledCount)} صوتًا، منها{' '}
            {toArabicNumberString(soundCount)} حرفًا.
          </Text>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            ما سمعه النظام منك حتى الآن:
          </Text>
          <ScrollView
            style={[styles.heardBox, { borderColor: colors.border }]}
            contentContainerStyle={styles.heardInner}
            nestedScrollEnabled>
            <Text
              selectable
              style={[styles.heardText, { color: colors.text }]}
              accessibilityLabel="ما سمعه النظام منك حتى الآن">
              {heardText || 'لم يسمع شيئًا بعد.'}
            </Text>
          </ScrollView>
          {markedCount > 0 && (
            <Text style={[styles.liveLabel, { color: '#C62828' }]}>
              {toArabicNumberString(markedCount)} كلمة بحاجة إلى مراجعة.
            </Text>
          )}
        </View>
      )}

      {SHOW_DIAGNOSTIC && diag !== '' && (
        <View style={[styles.diagBox, { borderColor: colors.border }]}>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            تشخيص التسميع، انسخه وأرسله كما هو:
          </Text>
          <Text selectable style={[styles.diag, { color: colors.textSecondary }]}>
            {diag}
          </Text>
        </View>
      )}

      {note && (
        <Text accessibilityRole="alert" style={[styles.note, { color: colors.textSecondary }]}>
          {note}
        </Text>
      )}
      <Text style={[styles.disclaimer, { color: colors.textSecondary }]}>
        لا يُحكم على التجويد هنا؛ المقارنة على الكلمة نفسها.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
  title: { fontSize: 13, fontWeight: '800', textAlign: 'right' },
  ring: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  halo: {
    position: 'absolute',
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: 'rgba(198,40,40,0.55)',
  },
  ringInner: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonRecording: {
    backgroundColor: '#C62828',
    shadowColor: '#C62828',
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  buttonIdle: { backgroundColor: '#C9A227' },
  button: { width: 58, height: 58, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.5 },
  timer: { fontSize: 12, textAlign: 'center' },
  live: { borderRadius: 12, padding: 12, gap: 6 },
  liveLabel: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  heardBox: {
    maxHeight: 96,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  heardInner: { paddingVertical: 6 },
  heardText: { fontSize: 13, lineHeight: 22, textAlign: 'right', writingDirection: 'rtl' },
  diagBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 8, gap: 4 },
  diag: { fontSize: 11, lineHeight: 16, textAlign: 'left', writingDirection: 'ltr' },
  modelBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 10, gap: 8, alignItems: 'center' },
  modelPct: { fontSize: 18, fontWeight: '800' },
  modelTrack: { alignSelf: 'stretch', height: 6, borderRadius: 3, backgroundColor: 'rgba(201,162,39,0.25)', overflow: 'hidden' },
  modelFill: { height: 6, backgroundColor: '#C9A227' },
  disclosureBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12, gap: 8 },
  disclosureTitle: { fontSize: 13, fontWeight: '800', textAlign: 'right' },
  disclosureText: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  disclosureButton: {
    alignSelf: 'stretch',
    backgroundColor: '#C9A227',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  disclosureButtonText: { fontSize: 13, fontWeight: '800', color: '#0B231A' },
  note: { fontSize: 12, lineHeight: 20, textAlign: 'center' },
  disclaimer: { fontSize: 10, lineHeight: 16, textAlign: 'center' },
});
