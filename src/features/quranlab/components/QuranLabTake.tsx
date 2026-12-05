import { Ionicons } from '@expo/vector-icons';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { friendlyError } from '@/features/errors/friendly-error';
import type { RecitationScope } from '@/features/reader/services/recitation-queue';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import { useTheme } from '@/hooks/use-theme';

import { analyzeTake, type EngineInput } from '../feedback/engine';
import { joinAyahUnits, joinedWordIndices, referenceWordCount } from '../feedback/multi-ayah';
import {
  estimateWordProgress,
  estimateWordProgressFromCount,
  shouldFinishTakeAfterSpeech,
} from '../feedback/progress';
import {
  cancelQuranLabTake,
  finishQuranLabTake,
  observeQuranLabChunks,
  observeQuranLabEvents,
  playQuranLabSample,
  quranLabCalibration,
  quranLabReferenceUnits,
  reportQuranLabRecited,
  startQuranLabTake,
  type QuranLabTakeResult,
} from '../services/quranlab-native';

type Props = {
  scope: RecitationScope;
  /** The words of every ayah in the scope, in order, joined into one list. */
  ayahWords: string[] | null;
  /** How many words each ayah of the scope has, in order, for the join rule. */
  ayahWordCounts: number[] | null;
  onHide: () => void;
  onReveal: () => void;
  /**
   * Reports the word the reader has reached, so the page can uncover the text
   * word by word as it is read. It is a place in the text, never a judgement.
   */
  onProgress?: (word: number | null) => void;
  /** Reports whether listening is running, so the floating control can follow. */
  onRunningChange?: (running: boolean) => void;
};

type WordResult = {
  text: string;
  flagged: boolean;
  reasons: string[];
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
 * The model listens to one ayah, or to a run of ayat read in turn; after the
 * take, the calibrated engine reads the whole-take heads and marks the
 * corresponding Quran words across the whole scope.
 */
export function QuranLabTake({
  scope,
  ayahWords,
  ayahWordCounts,
  onHide,
  onReveal,
  onProgress,
  onRunningChange,
}: Props) {
  const colors = useTheme();
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [wordResults, setWordResults] = useState<WordResult[] | null>(null);
  const [readWord, setReadWord] = useState<number | null>(null);
  const runningRef = useRef(false);
  const finishingRef = useRef(false);
  const speechEndedRef = useRef(false);
  const startErrorRef = useRef<string | null>(null);
  const readWordRef = useRef(0);
  const settledWordRef = useRef(0);
  const finishTakeRef = useRef<() => void>(() => undefined);
  const onProgressRef = useRef(onProgress);
  const onRunningChangeRef = useRef(onRunningChange);
  useEffect(() => {
    onProgressRef.current = onProgress;
    onRunningChangeRef.current = onRunningChange;
  });
  const wordCount = ayahWords?.length ?? 0;
  const range = scopeRange(scope);
  const multiple = !!range && range.from !== range.to;
  const canAnalyze = !!range && wordCount > 0;
  // The words at the join of two ayat: no flag shows inside the last word of any
  // ayah but the last, since a joined reading changes it (the engine docs).
  const joinedWords = new Set(joinedWordIndices(ayahWordCounts ?? []));

  useEffect(() => {
    const offChunks = observeQuranLabChunks((chunk) => {
      if (!runningRef.current) {
        return;
      }
      const settledProgress = estimateWordProgress(chunk.tokens, chunk.settled, wordCount);
      if (settledProgress !== null) {
        settledWordRef.current = Math.max(settledWordRef.current, settledProgress);
      }
      // The SDK's own word split of the whole take is the reader's place in the
      // text; the token boundaries stay a fallback for a bridge without it.
      const progress =
        estimateWordProgressFromCount(chunk.wordCount, wordCount) ??
        estimateWordProgress(chunk.tokens, chunk.settled, wordCount);
      if (progress !== null && progress > readWordRef.current) {
        readWordRef.current = progress;
        setReadWord(progress);
        onProgressRef.current?.(progress);
      }
      // Speech-end only completes the take after the expected word count. This
      // lets the learner pause between ayat without ending a multi-ayah take.
      if (
        shouldFinishTakeAfterSpeech(
          chunk.isFinal || speechEndedRef.current,
          settledWordRef.current,
          wordCount,
        )
      ) {
        finishTakeRef.current();
      }
    });
    const offEvents = observeQuranLabEvents((event) => {
      if (event.type === 'error') {
        const message = friendlyError(
          event.message || event.error || event.fix,
          'تعذّر الاستماع. تحقق من إذن الميكروفون واتصال الإنترنت ثم أعد المحاولة.',
        );
        startErrorRef.current = message;
        setNote(message);
      } else if (event.type === 'speech_started') {
        speechEndedRef.current = false;
      } else if (event.type === 'speech_ended') {
        speechEndedRef.current = true;
        if (shouldFinishTakeAfterSpeech(true, settledWordRef.current, wordCount)) {
          finishTakeRef.current();
        }
      } else if (
        event.type === 'ended' &&
        runningRef.current &&
        shouldFinishTakeAfterSpeech(speechEndedRef.current, settledWordRef.current, wordCount)
      ) {
        finishTakeRef.current();
      }
    });
    return () => {
      offChunks();
      offEvents();
    };
  }, [wordCount]);

  async function buildInput(
    result: QuranLabTakeResult,
    surah: number,
    fromAyah: number,
    toAyah: number,
  ): Promise<{ input: EngineInput | null; error: string | null }> {
    const requiredHeads = ['log_probs', 'inter1_log_probs', 'timing_log_probs'];
    if (requiredHeads.some((name) => !result.heads[name])) {
      return { input: null, error: 'بيانات التحليل الصوتي غير مكتملة؛ لم نعرض حكمًا على التلاوة.' };
    }
    const calibration = await quranLabCalibration();
    if (!calibration) {
      return { input: null, error: 'معايرة النموذج غير متاحة؛ لم نعرض حكمًا على التلاوة.' };
    }
    // The reference of each ayah of the scope, in turn, joined into the one
    // sequence the engine reads (the engine docs' "Limits").
    const unitsByAyah: number[][] = [];
    for (let ayah = fromAyah; ayah <= toAyah; ayah += 1) {
      const units = await quranLabReferenceUnits(surah, ayah);
      if (!units?.length) {
        return { input: null, error: 'مرجع الآيات غير متاح؛ لم نعرض حكمًا على التلاوة.' };
      }
      unitsByAyah.push(units);
    }
    const units = joinAyahUnits(unitsByAyah);
    if (!ayahWords || ayahWords.length !== referenceWordCount(units)) {
      return { input: null, error: 'تعذّر مطابقة كلمات المقطع بمرجع النموذج؛ لم نعرض حكمًا.' };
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

  async function start(): Promise<void> {
    if (!canAnalyze) {
      setNote(
        range
          ? 'نص المقطع غير متاح للمقارنة الآن.'
          : 'اختر آية أو مقطعًا من الآيات لبدء الاستماع والتحليل.',
      );
      return;
    }
    setBusy(true);
    setNote(null);
    setWordResults(null);
    startErrorRef.current = null;
    finishingRef.current = false;
    speechEndedRef.current = false;
    setReadWord(null);
    readWordRef.current = 0;
    settledWordRef.current = 0;
    onProgressRef.current?.(null);
    onHide();
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setBusy(false);
        setNote('لم يتم منح إذن الميكروفون. اسمح به من إعدادات التطبيق ثم أعد المحاولة.');
        return;
      }
      const started = await startQuranLabTake();
      setBusy(false);
      if (!started) {
        runningRef.current = false;
        setRunning(false);
        onRunningChangeRef.current?.(false);
        setNote(
          startErrorRef.current ??
            'تعذّر بدء الاستماع. تحقق من إذن الميكروفون واتصال الإنترنت أو جاهزية النموذج.',
        );
        return;
      }
    } catch (error) {
      const message = friendlyError(
        error,
        'تعذّر بدء الاستماع. تحقق من إذن الميكروفون ثم أعد المحاولة.',
      );
      startErrorRef.current = message;
      setBusy(false);
      setRunning(false);
      runningRef.current = false;
      onRunningChangeRef.current?.(false);
      setNote(message);
      return;
    }
    runningRef.current = true;
    setRunning(true);
    onRunningChangeRef.current?.(true);
  }

  function revealForReview(): void {
    setReadWord(null);
    readWordRef.current = 0;
    settledWordRef.current = 0;
    onProgressRef.current?.(null);
    onReveal();
  }

  async function stop(): Promise<void> {
    if (finishingRef.current) {
      return;
    }
    finishingRef.current = true;
    speechEndedRef.current = false;
    setBusy(true);
    setNote(null);
    if (range) {
      reportQuranLabRecited(range.surah, range.from, range.to);
    }
    const result = await withTimeout(finishQuranLabTake(), ANALYSIS_TIMEOUT_MS);
    runningRef.current = false;
    setRunning(false);
    onRunningChangeRef.current?.(false);
    if (!result) {
      // A finish that never settles leaves the take open on the native side.
      cancelQuranLabTake();
      revealForReview();
      setBusy(false);
      setNote('تعذّر إنهاء الاستماع؛ أُوقف الأخذ. أعد المحاولة.');
      return;
    }
    if (!range || !ayahWords) {
      revealForReview();
      setBusy(false);
      setNote('لم يتوفر نص المقطع للمقارنة؛ لم نعرض حكمًا على التلاوة.');
      return;
    }
    const built = await withTimeout(
      buildInput(result, range.surah, range.from, range.to),
      ANALYSIS_TIMEOUT_MS,
    );
    if (!built) {
      revealForReview();
      setBusy(false);
      setNote('تأخّر تجهيز مرجع المقطع؛ لم نعرض حكمًا على التلاوة.');
      return;
    }
    const { input, error } = built;
    if (!input) {
      revealForReview();
      setBusy(false);
      setNote(error);
      return;
    }
    try {
      const feedback = analyzeTake(input);
      const byIndex = new Map(feedback.words.map((word) => [word.index, word]));
      if (
        feedback.words.length !== ayahWords.length ||
        ayahWords.some((_, index) => !byIndex.has(index))
      ) {
        revealForReview();
        setNote('تعذّر مطابقة نتيجة التحليل بكلمات المقطع؛ لم نعرض حكمًا.');
        return;
      }

      const reasonsByWord = new Map<number, Set<string>>();
      const addReason = (index: number, reason: string) => {
        const reasons = reasonsByWord.get(index) ?? new Set<string>();
        reasons.add(reason);
        reasonsByWord.set(index, reasons);
      };
      for (const word of feedback.words) {
        // The last word of a joined ayah changes there (a correct reading): no
        // flag shows inside it (the engine docs' "Limits").
        if (word.flagged.strict && !joinedWords.has(word.index)) {
          addReason(word.index, 'احتمال اختلاف في الكلمة');
        }
      }
      for (const site of feedback.sites) {
        const siteClass = site.flaggedSiteClass.strict;
        if (siteClass && !joinedWords.has(site.word)) {
          addReason(site.word, classLabel(siteClass));
        }
      }

      const results = ayahWords.map((text, index) => {
        const reasons = [...(reasonsByWord.get(index) ?? [])];
        return { text, flagged: reasons.length > 0, reasons };
      });
      setWordResults(results);
      const flaggedCount = results.filter((word) => word.flagged).length;
      setNote(
        flaggedCount > 0
          ? `اكتمل التحليل؛ رُصدت مواضع محتملة للاختلاف في ${flaggedCount} كلمة.`
          : `اكتمل التحليل؛ لم يرصد المحرك اختلافًا في كلمات ${multiple ? 'المقطع' : 'الآية'}.`,
      );
      revealForReview();
    } catch {
      revealForReview();
      setNote('تعذّر تشغيل التحليل؛ لم نعرض حكمًا على التلاوة.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    finishTakeRef.current = () => {
      void stop();
    };
  });

  async function playSample(): Promise<void> {
    setBusy(true);
    setNote(null);
    setWordResults(null);
    const result = await playQuranLabSample();
    setBusy(false);
    if (!result) {
      setNote('تعذّر تشغيل المقطع النموذجي.');
      return;
    }
    setNote('انتهى المقطع التجريبي؛ لا يُستخدم لتقييم الآية التي تقرؤها.');
  }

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
          disabled={busy || (!running && !canAnalyze)}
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
        {busy ? 'جارٍ تجهيز التسميع…' : running ? 'جارٍ الاستماع…' : 'اضغط لبدء التسميع'}
      </Text>

      {multiple && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          اقرأ المقطع كاملًا واقف عند نهاية كل آية؛ لا تُرصد مواضع داخل آخر كلمة من آية موصولة بما بعدها.
        </Text>
      )}
      {!ayahWords?.length && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          نص المقطع غير متاح حاليًا، لذلك لن يبدأ التحليل.
        </Text>
      )}
      {running && (
        <View style={[styles.heard, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            {readWord !== null && ayahWords
              ? `متابعة تقريبية: الكلمة ${toArabicNumberString(readWord)} من ${toArabicNumberString(ayahWords.length)}`
              : 'جارٍ الاستماع...'}
          </Text>
          <Text style={[styles.progressDisclaimer, { color: colors.textSecondary }]}>
            الكلمات تظهر مع موضع القراءة. تظهر المراجعة بعد انتهاء القراءة وسكون الصوت.
          </Text>
        </View>
      )}

      {wordResults && (
        <View style={[styles.results, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.heardLabel, { color: colors.textSecondary }]}>
            {multiple ? 'كلمات المقطع حسب نتيجة التحليل' : 'كلمات الآية حسب نتيجة التحليل'}
          </Text>
          <View style={styles.wordList}>
            {wordResults.map((word, index) => (
              <View
                key={`${index}-${word.text}`}
                style={[
                  styles.wordChip,
                  {
                    backgroundColor: word.flagged ? '#6C3030' : '#145A43',
                    borderColor: word.flagged ? '#D68787' : '#44B78A',
                  },
                ]}>
                <Text style={[styles.wordText, { color: '#FFFFFF' }]}>{word.text}</Text>
              </View>
            ))}
          </View>
          {wordResults.some((word) => word.flagged) && (
            <View style={styles.flagList}>
              {wordResults.flatMap((word, index) =>
                word.flagged
                  ? [
                      <Text
                        key={`${index}-reason`}
                        style={[styles.flagText, { color: colors.text }]}>
                        {word.text}: {word.reasons.join('، ')}
                      </Text>,
                    ]
                  : [],
              )}
            </View>
          )}
          <Text style={[styles.legend, { color: colors.textSecondary }]}>
            الأخضر: لم يرصد المحرك اختلافًا. الأحمر: موضع محتمل يحتاج مراجعة.
          </Text>
          <Text style={[styles.disclaimer, { color: colors.textSecondary }]}>
            التحليل الآلي قد يخطئ؛ الكلمات الخضراء ليست ضمانًا للصحة، ولا يغني عن معلّم متقن.
          </Text>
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
  heardLabel: { fontSize: 11, fontWeight: '800', textAlign: 'right' },
  liveLabel: { fontSize: 12, fontWeight: '700', textAlign: 'right' },
  progressDisclaimer: { fontSize: 10, lineHeight: 16, textAlign: 'right' },
  results: { borderRadius: 12, padding: 12, gap: 8 },
  wordList: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6 },
  wordChip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 4 },
  wordText: { fontSize: 18, lineHeight: 30, textAlign: 'right' },
  flagList: { gap: 4 },
  flagText: { fontSize: 13, lineHeight: 22, textAlign: 'right' },
  legend: { fontSize: 11, lineHeight: 18, textAlign: 'right' },
  disclaimer: { marginTop: 4, fontSize: 11, lineHeight: 18, textAlign: 'right' },
  sampleButton: { minHeight: 36, borderRadius: 10, borderWidth: 1, flexDirection: 'row-reverse', gap: 6, alignItems: 'center', justifyContent: 'center' },
  sampleLabel: { fontSize: 11, fontWeight: '700' },
  note: { fontSize: 12, lineHeight: 20, textAlign: 'center' },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.55 },
});
