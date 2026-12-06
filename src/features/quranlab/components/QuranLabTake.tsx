import { Ionicons } from '@expo/vector-icons';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { friendlyError } from '@/features/errors/friendly-error';
import type { RecitationScope } from '@/features/reader/services/recitation-queue';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import { useTheme } from '@/hooks/use-theme';

import { analyzeTakeAsync, type EngineInput, type FeedbackResult } from '../feedback/engine';
import { referenceWordCount } from '../feedback/multi-ayah';
import {
  compareWords,
  expectedWords,
  heardWords as wordsFromTokens,
  liveReviews,
  type LiveToken,
} from '../feedback/live-compare';
import type { QuranLabWordReview } from '../feedback/recitation-review';
import { createSerialQueue, createSessionGate, yieldToUi } from '../feedback/scheduling';
import {
  cancelQuranLabTake,
  finishQuranLabTake,
  observeQuranLabChunks,
  observeQuranLabEvents,
  playQuranLabSample,
  quranLabCalibration,
  quranLabReferenceUnits,
  reportQuranLabRecited,
  prefetchQuranLabModel,
  startQuranLabTake,
  type QuranLabTakeResult,
} from '../services/quranlab-native';

type Props = {
  scope: RecitationScope;
  /** The words of every ayah in the scope, in order, joined into one list. */
  ayahWords: string[] | null;
  /** How many words each ayah of the scope has, in order. */
  ayahWordCounts: number[] | null;
  onHide: () => void;
  onReveal: () => void;
  /**
   * Reports how much of the scope is ready to be uncovered: the number of words
   * from the start of the scope up to the end of the ayah just finished. It is a
   * place in the text, never a judgement.
   */
  onProgress?: (word: number | null) => void;
  /** Reports whether listening is running, so the floating control can follow. */
  onRunningChange?: (running: boolean, stop?: () => void) => void;
  /** Publishes one ayah's review so the reader can mark its words in the Mushaf. */
  onAyahFeedback?: (ayahNumber: number, reviews: QuranLabWordReview[]) => void;
};

type Phase = 'idle' | 'starting' | 'listening' | 'analyzing';

/** One ayah of the scope, with its place among the scope's words. */
type AyahSlice = {
  number: number;
  words: string[];
  start: number;
  end: number;
};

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

/** What was heard against what the ayah has, in the screen's own words. */
const CLASS_LABELS: Record<string, string> = {
  vowel_sub: 'حركة مختلفة محتملة',
  vowel_del: 'حركة ناقصة',
  vowel_ins: 'حركة زائدة',
  short_to_long: 'مد قصير أطول من المتوقع',
  long_to_short: 'مد طويل أقصر من المتوقع',
  cons_sub: 'حرف مختلف محتمل',
  cons_del: 'حرف ناقص',
};

function classLabel(siteClass: string): string {
  return CLASS_LABELS[siteClass] ?? siteClass;
}

/** An analysis step that never settles must not leave the screen loading forever. */
const ANALYSIS_TIMEOUT_MS = 20000;
/** How long a take may take to open before the screen stops waiting. */
const START_TIMEOUT_MS = 20000;

/**
 * The silence that has to hold after the SDK reports the reader stopped before
 * the ayah is taken as finished. It is counted on top of the SDK's own silence
 * window, so a pause to think inside an ayah is cancelled by the recitation that
 * follows and never ends the ayah.
 */
const AYAH_END_GRACE_MS = 1500;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

/**
 * The model listens to one ayah at a time. As soon as a take ends, the next
 * microphone take opens; the calibrated engine then analyzes the closed take
 * in parallel and sends marks back to that ayah. The engine reads a take as one
 * ayah from its start to its stop (its docs' "Limits"), which is exactly one
 * take here.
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
}: Props) {
  const colors = useTheme();
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [currentAyah, setCurrentAyah] = useState(0);
  const [heardWords, setHeardWords] = useState(0);
  const [analysisCount, setAnalysisCount] = useState(0);
  // How much of the model has been downloaded, so the wait before a take has a
  // number on it instead of a still label.
  const [modelPct, setModelPct] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const runningRef = useRef(false);
  const phaseRef = useRef<Phase>('idle');
  const indexRef = useRef(0);
  const runIdRef = useRef(0);
  // Which take may speak to the screen, and the one-at-a-time analysis queue.
  const gateRef = useRef(createSessionGate());
  const queueRef = useRef(
    createSerialQueue((pending) => {
      pendingAnalysesRef.current = pending;
      setAnalysisCount(pending);
      if (pending === 0) {
        finishWhenAnalyzedRef.current();
      }
    }),
  );
  const busyRef = useRef(false);
  const heardWordsRef = useRef(0);
  const pendingAnalysesRef = useRef(0);
  const finishWhenAnalyzedRef = useRef<() => void>(() => undefined);
  // The live word check: the expected words of the ayah being recited, the
  // settled tokens of its take, and how many heard words were compared already.
  const expectedRef = useRef<number[][] | null>(null);
  const tokensRef = useRef<LiveToken[] | null>(null);
  const settledRef = useRef(0);
  const liveWordsRef = useRef(0);
  const takesFinishedRef = useRef(false);
  const analysisErrorsRef = useRef(false);
  const graceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completeAyahRef = useRef<() => void>(() => undefined);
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
  const multiple = !!range && range.from !== range.to;

  // The scope's words, split into the words of each ayah in turn.
  const ayahs = useMemo<AyahSlice[] | null>(() => {
    if (!range || !ayahWords || !ayahWordCounts) {
      return null;
    }
    if (ayahWordCounts.length !== range.to - range.from + 1) {
      return null;
    }
    const slices: AyahSlice[] = [];
    let cursor = 0;
    for (let i = 0; i < ayahWordCounts.length; i += 1) {
      const count = ayahWordCounts[i];
      slices.push({
        number: range.from + i,
        words: ayahWords.slice(cursor, cursor + count),
        start: cursor,
        end: cursor + count,
      });
      cursor += count;
    }
    return slices;
  }, [range, ayahWords, ayahWordCounts]);

  const canAnalyze = !!range && !!ayahs && ayahs.length > 0 && wordCount > 0;
  const current = ayahs && ayahs[currentAyah] ? ayahs[currentAyah] : null;
  // The handlers below run outside the render, so they read the slices from a
  // ref rather than from the render they were created in.
  const ayahsRef = useRef<AyahSlice[] | null>(ayahs);
  ayahsRef.current = ayahs;

  const clearGrace = useCallback(() => {
    if (graceRef.current !== null) {
      clearTimeout(graceRef.current);
      graceRef.current = null;
    }
  }, []);

  // The reader stopped: finish the ayah only if the silence holds. A pause to
  // think ends here and the recitation that follows cancels it.
  const scheduleAyahEnd = useCallback(() => {
    clearGrace();
    graceRef.current = setTimeout(() => {
      graceRef.current = null;
      completeAyahRef.current();
    }, AYAH_END_GRACE_MS);
  }, [clearGrace]);

  useEffect(() => {
    const offChunks = observeQuranLabChunks((chunk) => {
      if (phaseRef.current !== 'listening' || !gateRef.current.isLive()) {
        return;
      }
      // The SDK's own word split of the take so far is how much of the ayah was
      // heard; it only decides that something was recited, never a judgement.
      const heard = Number.isInteger(chunk.wordCount) ? chunk.wordCount : 0;
      if (heard > heardWordsRef.current) {
        heardWordsRef.current = heard;
        setHeardWords(heard);
      }
      // The live check: the words the model has settled, against the expected
      // words of this ayah. One pass over a handful of words, no model work, so
      // the mark shows while he is still reciting.
      const expected = expectedRef.current;
      if (!expected || typeof chunk.tokens !== 'string' || chunk.tokens.length === 0) {
        return;
      }
      let tokens: LiveToken[] | null = null;
      try {
        const parsed = JSON.parse(chunk.tokens);
        tokens = Array.isArray(parsed) ? (parsed as LiveToken[]) : null;
      } catch {
        tokens = null;
      }
      if (!tokens) {
        return;
      }
      tokensRef.current = tokens;
      settledRef.current = Number.isInteger(chunk.settled) ? chunk.settled : 0;
      const heardSoFar = wordsFromTokens(tokens, settledRef.current, false);
      if (!heardSoFar || heardSoFar.length <= liveWordsRef.current) {
        return;
      }
      liveWordsRef.current = heardSoFar.length;
      const ayahNow = ayahsRef.current ? ayahsRef.current[indexRef.current] : null;
      if (!ayahNow) {
        return;
      }
      onAyahFeedbackRef.current?.(
        ayahNow.number,
        liveReviews(ayahNow.words.length, compareWords(expected, heardSoFar, false)),
      );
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
      // A late event from a take that already ended finds the gate closed.
      if (phaseRef.current !== 'listening' || !gateRef.current.isLive()) {
        return;
      }
      if (event.type === 'speech_started') {
        // The reader resumed: any pending end of the ayah is cancelled.
        clearGrace();
      } else if (event.type === 'speech_ended') {
        if (heardWordsRef.current >= 1) {
          scheduleAyahEnd();
        }
      } else if (event.type === 'ended') {
        completeAyahRef.current();
      }
    });
    return () => {
      offChunks();
      offEvents();
      clearGrace();
    };
  }, [clearGrace, scheduleAyahEnd]);

  // Get the model ready as soon as this screen opens: the first start must not
  // wait for a 55 MB download it could have done while he was reading.
  useEffect(() => {
    let live = true;
    void prefetchQuranLabModel((done, total) => {
      if (!live || !Number.isFinite(done) || !Number.isFinite(total) || total <= 0) {
        return;
      }
      setModelPct(Math.min(100, Math.round((done / total) * 100)));
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // Leaving the screen drops any analysis still waiting and closes the gate.
  useEffect(() => {
    const gate = gateRef.current;
    return () => {
      gate.close();
      runIdRef.current += 1;
    };
  }, []);

  async function buildInput(
    result: QuranLabTakeResult,
    surah: number,
    ayah: AyahSlice,
  ): Promise<{ input: EngineInput | null; error: string | null }> {
    const requiredHeads = ['log_probs', 'inter1_log_probs', 'timing_log_probs'];
    if (requiredHeads.some((name) => !result.heads[name])) {
      return { input: null, error: 'بيانات التحليل الصوتي غير مكتملة؛ لم نعرض حكمًا على التلاوة.' };
    }
    const calibration = await quranLabCalibration();
    if (!calibration) {
      return { input: null, error: 'معايرة النموذج غير متاحة؛ لم نعرض حكمًا على التلاوة.' };
    }
    const units = await quranLabReferenceUnits(surah, ayah.number);
    if (!units?.length) {
      return { input: null, error: 'مرجع الآية غير متاح؛ لم نعرض حكمًا على التلاوة.' };
    }
    if (ayahWords && ayahWords.length !== wordCount) {
      return { input: null, error: 'تعذّر مطابقة كلمات المقطع بمرجع النموذج؛ لم نعرض حكمًا.' };
    }
    if (referenceWordCount(units) !== ayah.words.length) {
      return { input: null, error: 'تعذّر مطابقة كلمات الآية بمرجع النموذج؛ لم نعرض حكمًا.' };
    }
    return {
      input: {
        heads: result.heads,
        calibrationJson: calibration.json,
        context: calibration.defaultContext,
        units,
        lengthening: [],
        geminate: [],
        preset: 'strict',
        optIn: [],
      },
      error: null,
    };
  }

  function applyFeedback(feedback: FeedbackResult, ayah: AyahSlice): void {
    const reasonsByWord = new Map<number, Set<string>>();
    const addReason = (index: number, reason: string) => {
      const reasons = reasonsByWord.get(index) ?? new Set<string>();
      reasons.add(reason);
      reasonsByWord.set(index, reasons);
    };
    for (const word of feedback.words) {
      if (word.flagged.strict) {
        addReason(word.index, 'احتمال اختلاف في الكلمة');
      }
    }
    for (const site of feedback.sites) {
      const siteClass = site.flaggedSiteClass.strict;
      if (siteClass) {
        addReason(site.word, classLabel(siteClass));
      }
    }
    const reviews: QuranLabWordReview[] = ayah.words.map((_, index) => {
      const reasons = reasonsByWord.get(index) ?? new Set<string>();
      return {
        index,
        flagged: reasons.size > 0,
        reasons: [...reasons],
      };
    });
    onAyahFeedbackRef.current?.(ayah.number, reviews);
  }

  function setRunningState(value: boolean): void {
    runningRef.current = value;
    setRunning(value);
    onRunningChangeRef.current?.(value, value ? stop : undefined);
  }

  function finishLoop(message?: string): void {
    clearGrace();
    busyRef.current = false;
    phaseRef.current = 'idle';
    setPhase('idle');
    setRunningState(false);
    onReveal();
    if (message) {
      setNote(message);
    }
  }

  function finishWhenAnalyzed(): void {
    if (!takesFinishedRef.current || pendingAnalysesRef.current > 0) {
      return;
    }
    finishLoop(
      analysisErrorsRef.current
        ? 'اكتمل التسميع؛ تعذّر تحليل بعض الآيات. راجع الكلمات التي ظهرت عليها علامة في المصحف.'
        : 'اكتمل التسميع. راجع الكلمات المعلّمة في المصحف إن وُجدت.',
    );
  }

  async function beginTake(): Promise<void> {
    const runId = runIdRef.current;
    if (!runningRef.current) {
      return;
    }
    // Listening is declared only after the native side confirms the take began.
    phaseRef.current = 'starting';
    setPhase('starting');
    heardWordsRef.current = 0;
    setHeardWords(0);
    const sessionId = gateRef.current.begin();
    // A start that never answers (model still downloading, no network) must not
    // leave the screen on «جارٍ تجهيز الاستماع» for ever.
    const started = await withTimeout(startQuranLabTake(), START_TIMEOUT_MS);
    if (runId !== runIdRef.current || !runningRef.current) {
      return;
    }
    if (started === null) {
      // It timed out: the take may still be opening on the native side.
      cancelQuranLabTake();
    }
    if (!started) {
      gateRef.current.close();
      finishLoop(
        'تعذّر بدء الاستماع. تحقق من إذن الميكروفون واتصال الإنترنت أو جاهزية النموذج.',
      );
      return;
    }
    if (!gateRef.current.open(sessionId)) {
      return;
    }
    phaseRef.current = 'listening';
    setPhase('listening');
    // The expected words of this ayah, for the live check. Fetched in the
    // background; until they arrive the live check does not run at all.
    const ayahNow = ayahsRef.current ? ayahsRef.current[indexRef.current] : null;
    const indexNow = indexRef.current;
    expectedRef.current = null;
    tokensRef.current = null;
    settledRef.current = 0;
    liveWordsRef.current = 0;
    if (ayahNow && range) {
      const surah = range.surah;
      const ayahNumber = ayahNow.number;
      void quranLabReferenceUnits(surah, ayahNumber)
        .then((units) => {
          if (runId !== runIdRef.current || indexRef.current !== indexNow || !units?.length) {
            return;
          }
          expectedRef.current = expectedWords(units);
        })
        .catch(() => undefined);
    }
  }

  async function analyzeFinishedAyah(
    result: QuranLabTakeResult,
    surah: number,
    ayah: AyahSlice,
    runId: number,
  ): Promise<void> {
    try {
      // Let the tap that ended the ayah, and the next take opening, be drawn
      // before any analysis work starts.
      await yieldToUi();
      if (runId !== runIdRef.current) {
        return;
      }
      const built = await withTimeout(buildInput(result, surah, ayah), ANALYSIS_TIMEOUT_MS);
      if (runId !== runIdRef.current) {
        return;
      }
      if (!built?.input) {
        analysisErrorsRef.current = true;
        setNote(built?.error ?? 'تعذّر تجهيز مرجع الآية؛ لم نعرض حكمًا على التلاوة.');
        return;
      }
      // Sliced: the screen keeps drawing and answering taps while this runs.
      const feedback = await analyzeTakeAsync(built.input, {
        shouldCancel: () => runId !== runIdRef.current,
      });
      if (!feedback || runId !== runIdRef.current) {
        return;
      }
      if (feedback.words.length !== ayah.words.length) {
        analysisErrorsRef.current = true;
        setNote('تعذّر مطابقة نتيجة التحليل بكلمات الآية؛ لم نعرض حكمًا.');
        return;
      }
      applyFeedback(feedback, ayah);
    } catch {
      if (runId === runIdRef.current) {
        analysisErrorsRef.current = true;
        setNote('تعذّر تشغيل التحليل؛ لم نعرض حكمًا على التلاوة.');
      }
    }
  }

  async function completeAyah(): Promise<void> {
    if (phaseRef.current !== 'listening' || busyRef.current) {
      return;
    }
    if (!ayahs || !range) {
      finishLoop();
      return;
    }
    const ayah = ayahs[indexRef.current];
    if (!ayah) {
      finishLoop();
      return;
    }
    busyRef.current = true;
    const runId = runIdRef.current;
    clearGrace();
    // This take stops speaking to the screen now; its late events are ignored.
    gateRef.current.close();
    // The ayah ended: whatever was never heard is missing now.
    if (expectedRef.current && tokensRef.current) {
      const finalWords = wordsFromTokens(tokensRef.current, settledRef.current, true);
      if (finalWords) {
        onAyahFeedbackRef.current?.(
          ayah.number,
          liveReviews(ayah.words.length, compareWords(expectedRef.current, finalWords, true)),
        );
      }
    }
    phaseRef.current = 'analyzing';
    setPhase('analyzing');

    // The take knows the ayah it recited, so the one search reports it.
    reportQuranLabRecited(range.surah, ayah.number, ayah.number);

    const result = await withTimeout(finishQuranLabTake(), ANALYSIS_TIMEOUT_MS);
    if (!result) {
      if (runId === runIdRef.current && runningRef.current) {
        finishLoop('تعذّر إنهاء الاستماع؛ أُوقف الأخذ. أعد المحاولة.');
      }
      return;
    }
    if (runId !== runIdRef.current) {
      return;
    }

    onProgressRef.current?.(ayah.end);

    const nextIndex = indexRef.current + 1;
    if (runningRef.current && nextIndex < ayahs.length) {
      indexRef.current = nextIndex;
      setCurrentAyah(nextIndex);
      busyRef.current = false;
      // Open the next microphone take before doing the previous ayah's analysis.
      void beginTake();
    } else if (runningRef.current) {
      takesFinishedRef.current = true;
      busyRef.current = false;
      phaseRef.current = 'analyzing';
      setPhase('analyzing');
      setRunningState(false);
    } else {
      busyRef.current = false;
    }

    // One analysis at a time, in the order the ayat were finished. The queue's
    // count is what the screen shows.
    void queueRef.current.enqueue(() => analyzeFinishedAyah(result, range.surah, ayah, runId));
  }

  useEffect(() => {
    completeAyahRef.current = () => {
      void completeAyah();
    };
    finishWhenAnalyzedRef.current = finishWhenAnalyzed;
  });

  async function start(): Promise<void> {
    if (!canAnalyze || !ayahs || !range) {
      setNote(
        range
          ? 'نص المقطع غير متاح للمقارنة الآن.'
          : 'اختر آية أو مقطعًا من الآيات لبدء الاستماع والتحليل.',
      );
      return;
    }
    setBusy(true);
    setNote(null);
    runIdRef.current += 1;
    setHeardWords(0);
    takesFinishedRef.current = false;
    analysisErrorsRef.current = false;
    indexRef.current = 0;
    setCurrentAyah(0);
    let granted = false;
    try {
      const permission = await requestRecordingPermissionsAsync();
      granted = permission.granted;
    } catch {
      granted = false;
    }
    if (!granted) {
      setBusy(false);
      setNote('لم يتم منح إذن الميكروفون. اسمح به من إعدادات التطبيق ثم أعد المحاولة.');
      return;
    }
    onHide();
    busyRef.current = false;
    setBusy(false);
    setRunningState(true);
    await beginTake();
  }

  function stop(): void {
    gateRef.current.close();
    if (phaseRef.current === 'listening' || phaseRef.current === 'starting') {
      // The open take is the SDK's to close; the loop stops after this ayah.
      cancelQuranLabTake();
    }
    finishLoop('أُوقف التسميع. نتائج الآيات المكتملة ظاهرة على الكلمات في المصحف.');
  }

  async function playSample(): Promise<void> {
    setBusy(true);
    setNote(null);
    const result = await playQuranLabSample();
    setBusy(false);
    if (!result) {
      setNote('تعذّر تشغيل المقطع النموذجي.');
      return;
    }
    setNote('انتهى المقطع التجريبي؛ لا يُستخدم لتقييم الآية التي تقرؤها.');
  }

  const phaseLabel = busy
    ? 'جارٍ تجهيز التسميع…'
    : phase === 'starting'
      ? modelPct !== null && modelPct < 100
        ? `جارٍ تنزيل النموذج ${toArabicNumberString(modelPct)}٪…`
        : 'جارٍ تجهيز الاستماع…'
      : phase === 'listening'
      ? current
        ? `جارٍ الاستماع للآية ${toArabicNumberString(current.number)}…`
        : 'جارٍ الاستماع…'
      : phase === 'analyzing'
        ? 'جارٍ تحليل الآية…'
        : 'اضغط لبدء التسميع';

  return (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <View style={styles.head}>
        <Text style={[styles.heading, { color: colors.textSecondary }]}>
          الاستماع والتحليل (Quran Lab)
        </Text>
      </View>

      <View
        style={[
          styles.takeRing,
          { borderColor: running ? 'rgba(198,40,40,0.32)' : 'rgba(201,151,60,0.38)' },
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={running ? 'إيقاف التسميع' : 'بدء التسميع'}
          disabled={busy || phase === 'analyzing' || (!running && !canAnalyze)}
          onPress={() => void (running ? stop() : start())}
          style={({ pressed }) => [
            styles.takeButton,
            { backgroundColor: running ? '#C62828' : colors.primary },
            pressed && styles.pressed,
            busy && styles.disabled,
          ]}>
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Ionicons name={running ? 'stop' : 'mic'} size={30} color="#FFFFFF" />
          )}
        </Pressable>
      </View>
      <Text style={[styles.timer, { color: running ? '#C62828' : colors.textSecondary }]}>
        {phaseLabel}
      </Text>

      {multiple && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          اقرأ كل آية ثم توقّف عند نهايتها؛ يبدأ الاستماع للآية التالية بينما تظهر مراجعة السابقة
          على كلماتها في المصحف.
        </Text>
      )}
      {!ayahWords?.length && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          نص المقطع غير متاح حاليًا، لذلك لن يبدأ التحليل.
        </Text>
      )}

      {phase === 'listening' && (
        <View style={[styles.heard, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            {heardWords >= 1
              ? `سمع النموذج ${toArabicNumberString(heardWords)} كلمة حتى الآن.`
              : 'جارٍ الاستماع...'}
          </Text>
          <Text style={[styles.progressDisclaimer, { color: colors.textSecondary }]}>
            اقرأ؛ عند توقفك تنتقل الآية التالية تلقائيًا، والكلمة الخاطئة تُعلَّم أثناء القراءة.
          </Text>
          {analysisCount > 0 && (
            <Text style={[styles.progressDisclaimer, { color: colors.textSecondary }]}>
              جارٍ تحليل {toArabicNumberString(analysisCount)} آية بالتوازي مع الاستماع.
            </Text>
          )}
        </View>
      )}

      {__DEV__ && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="تشغيل مقطع نموذجي بلا ميكروفون"
          disabled={busy || running}
          onPress={() => void playSample()}
          style={({ pressed }) => [
            styles.sampleButton,
            { borderColor: colors.border },
            pressed && styles.pressed,
            (busy || running) && styles.disabled,
          ]}>
          <Ionicons name="play-circle-outline" size={16} color={colors.textSecondary} />
          <Text style={[styles.sampleLabel, { color: colors.textSecondary }]}>
            تشغيل مقطع نموذجي (بلا ميكروفون)
          </Text>
        </Pressable>
      )}

      {note && (
        <Text accessibilityRole="alert" style={[styles.note, { color: colors.textSecondary }]}>
          {note}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10, borderTopWidth: 1, paddingTop: 12 },
  head: { flexDirection: 'row', justifyContent: 'flex-end' },
  heading: { fontSize: 12, fontWeight: '800', textAlign: 'right' },
  takeRing: { alignSelf: 'center', width: 96, height: 96, borderRadius: 48, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  takeButton: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center' },
  timer: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  heard: { borderRadius: 12, padding: 12, gap: 6 },
  liveLabel: { fontSize: 12, fontWeight: '700', textAlign: 'right' },
  progressDisclaimer: { fontSize: 10, lineHeight: 16, textAlign: 'right' },
  completeButton: { minHeight: 34, marginTop: 4, borderRadius: 10, borderWidth: 1, flexDirection: 'row-reverse', gap: 6, alignItems: 'center', justifyContent: 'center' },
  completeLabel: { fontSize: 11, fontWeight: '700' },
  sampleButton: { minHeight: 36, borderRadius: 10, borderWidth: 1, flexDirection: 'row-reverse', gap: 6, alignItems: 'center', justifyContent: 'center' },
  sampleLabel: { fontSize: 11, fontWeight: '700' },
  note: { fontSize: 12, lineHeight: 20, textAlign: 'center' },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.55 },
});
