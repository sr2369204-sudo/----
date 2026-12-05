import { Ionicons } from '@expo/vector-icons';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { friendlyError } from '@/features/errors/friendly-error';
import type { RecitationScope } from '@/features/reader/services/recitation-queue';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import { useTheme } from '@/hooks/use-theme';

import { analyzeTake, type EngineInput, type FeedbackResult } from '../feedback/engine';
import { referenceWordCount } from '../feedback/multi-ayah';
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
  onRunningChange?: (running: boolean) => void;
};

type WordResult = {
  text: string;
  flagged: boolean;
  reasons: string[];
};

type Phase = 'idle' | 'listening' | 'analyzing';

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
 * The model listens to one ayah at a time: each ayah is opened, recited, and
 * ended on its own, then the calibrated engine reads that take's heads and marks
 * the ayah's words before the next ayah is opened — no manual stop, and one
 * small analysis per ayah. The engine reads a take as one ayah from its start to
 * its stop (its docs' "Limits"), which is exactly one take here.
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
  const [phase, setPhase] = useState<Phase>('idle');
  const [currentAyah, setCurrentAyah] = useState(0);
  const [completedAyat, setCompletedAyat] = useState(0);
  const [heardWords, setHeardWords] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [wordResults, setWordResults] = useState<WordResult[] | null>(null);

  const runningRef = useRef(false);
  const phaseRef = useRef<Phase>('idle');
  const indexRef = useRef(0);
  const busyRef = useRef(false);
  const heardWordsRef = useRef(0);
  const graceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reasonsRef = useRef<Map<number, Set<string>>>(new Map());
  const completeAyahRef = useRef<() => void>(() => undefined);
  const onProgressRef = useRef(onProgress);
  const onRunningChangeRef = useRef(onRunningChange);
  useEffect(() => {
    onProgressRef.current = onProgress;
    onRunningChangeRef.current = onRunningChange;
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
      if (phaseRef.current !== 'listening') {
        return;
      }
      // The SDK's own word split of the take so far is how much of the ayah was
      // heard; it only decides that something was recited, never a judgement.
      const heard = Number.isInteger(chunk.wordCount) ? chunk.wordCount : 0;
      if (heard > heardWordsRef.current) {
        heardWordsRef.current = heard;
        setHeardWords(heard);
      }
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
      if (phaseRef.current !== 'listening') {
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

  function publishResults(): void {
    if (!ayahWords) {
      return;
    }
    const results = ayahWords.map((text, index) => {
      const reasons = [...(reasonsRef.current.get(index) ?? [])];
      return { text, flagged: reasons.length > 0, reasons };
    });
    setWordResults(results);
  }

  function applyFeedback(feedback: FeedbackResult, ayah: AyahSlice): void {
    const addReason = (localIndex: number, reason: string) => {
      const globalIndex = ayah.start + localIndex;
      const reasons = reasonsRef.current.get(globalIndex) ?? new Set<string>();
      reasons.add(reason);
      reasonsRef.current.set(globalIndex, reasons);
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
    publishResults();
  }

  function setRunningState(value: boolean): void {
    runningRef.current = value;
    setRunning(value);
    onRunningChangeRef.current?.(value);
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

  function summary(): string {
    const flagged = [...reasonsRef.current.values()].filter((reasons) => reasons.size > 0).length;
    return flagged > 0
      ? `اكتمل التسميع؛ رُصدت مواضع محتملة للاختلاف في ${toArabicNumberString(flagged)} كلمة.`
      : `اكتمل التسميع؛ لم يرصد المحرك اختلافًا في ${multiple ? 'كلمات المقطع' : 'كلمات الآية'}.`;
  }

  async function beginTake(): Promise<void> {
    if (!runningRef.current) {
      return;
    }
    phaseRef.current = 'listening';
    setPhase('listening');
    heardWordsRef.current = 0;
    setHeardWords(0);
    const started = await startQuranLabTake();
    if (!started) {
      finishLoop(
        'تعذّر بدء الاستماع. تحقق من إذن الميكروفون واتصال الإنترنت أو جاهزية النموذج.',
      );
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
    clearGrace();
    phaseRef.current = 'analyzing';
    setPhase('analyzing');

    // The take knows the ayah it recited, so the one search reports it.
    reportQuranLabRecited(range.surah, ayah.number, ayah.number);

    const result = await withTimeout(finishQuranLabTake(), ANALYSIS_TIMEOUT_MS);
    if (!result) {
      finishLoop('تعذّر إنهاء الاستماع؛ أُوقف الأخذ. أعد المحاولة.');
      return;
    }
    const built = await withTimeout(buildInput(result, range.surah, ayah), ANALYSIS_TIMEOUT_MS);
    busyRef.current = false;
    if (!runningRef.current) {
      return;
    }
    if (!built || !built.input) {
      finishLoop(built?.error ?? 'تعذّر تجهيز مرجع الآية؛ لم نعرض حكمًا على التلاوة.');
      return;
    }
    let feedback: FeedbackResult;
    try {
      feedback = analyzeTake(built.input);
    } catch {
      finishLoop('تعذّر تشغيل التحليل؛ لم نعرض حكمًا على التلاوة.');
      return;
    }
    if (feedback.words.length !== ayah.words.length) {
      finishLoop('تعذّر مطابقة نتيجة التحليل بكلمات الآية؛ لم نعرض حكمًا.');
      return;
    }
    applyFeedback(feedback, ayah);
    setCompletedAyat(indexRef.current + 1);
    // Uncover the scope up to the end of the ayah just read.
    onProgressRef.current?.(ayah.end);

    indexRef.current += 1;
    if (indexRef.current >= ayahs.length) {
      finishLoop(summary());
      return;
    }
    setCurrentAyah(indexRef.current);
    await beginTake();
  }

  useEffect(() => {
    completeAyahRef.current = () => {
      void completeAyah();
    };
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
    setWordResults(null);
    setHeardWords(0);
    setCompletedAyat(0);
    reasonsRef.current = new Map();
    indexRef.current = 0;
    setCurrentAyah(0);
    onHide();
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
    busyRef.current = false;
    setBusy(false);
    setRunningState(true);
    await beginTake();
  }

  function stop(): void {
    if (phaseRef.current === 'listening') {
      // The open take is the SDK's to close; the loop stops after this ayah.
      cancelQuranLabTake();
    }
    finishLoop('أُوقف التسميع. راجع الكلمات المعلّمة أدناه.');
  }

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

  const phaseLabel = busy
    ? 'جارٍ تجهيز التسميع…'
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
        {phaseLabel}
      </Text>

      {multiple && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          اقرأ كل آية ثم توقّف عند نهايتها؛ يعرضها التطبيق ويعرض مواضع المراجعة قبل أن ينتقل إلى
          الآية التالية تلقائيًا.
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
            اقرأ الآية كاملة ثم توقّف؛ يظهر تصحيحها قبل الاستماع للآية التالية.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="أنهيت هذه الآية"
            onPress={() => completeAyahRef.current()}
            style={({ pressed }) => [
              styles.completeButton,
              { borderColor: colors.border },
              pressed && styles.pressed,
            ]}>
            <Ionicons name="checkmark-circle-outline" size={16} color={colors.textSecondary} />
            <Text style={[styles.completeLabel, { color: colors.textSecondary }]}>
              أنهيت هذه الآية
            </Text>
          </Pressable>
        </View>
      )}

      {wordResults && ayahs && completedAyat > 0 && (
        <View style={[styles.results, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.heardLabel, { color: colors.textSecondary }]}>
            المراجعة آية بآية
          </Text>
          {ayahs.slice(0, completedAyat).map((ayah) => (
            <View key={ayah.number} style={styles.ayahBlock}>
              <Text style={[styles.ayahHeading, { color: colors.textSecondary }]}>
                {multiple ? `الآية ${toArabicNumberString(ayah.number)}` : 'نتيجة الآية'}
              </Text>
              <View style={styles.wordList}>
                {ayah.words.map((text, localIndex) => {
                  const result = wordResults[ayah.start + localIndex];
                  const flagged = result?.flagged ?? false;
                  return (
                    <View
                      key={`${ayah.number}-${localIndex}`}
                      style={[
                        styles.wordChip,
                        {
                          backgroundColor: flagged ? '#6C3030' : '#145A43',
                          borderColor: flagged ? '#D68787' : '#44B78A',
                        },
                      ]}>
                      <Text style={[styles.wordText, { color: '#FFFFFF' }]}>{text}</Text>
                    </View>
                  );
                })}
              </View>
              <View style={styles.flagList}>
                {ayah.words.flatMap((text, localIndex) => {
                  const result = wordResults[ayah.start + localIndex];
                  return result?.flagged
                    ? [
                        <Text
                          key={`${ayah.number}-${localIndex}-reason`}
                          style={[styles.flagText, { color: colors.text }]}>
                          {text}: {result.reasons.join('، ')}
                        </Text>,
                      ]
                    : [];
                })}
              </View>
            </View>
          ))}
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
  completeButton: { minHeight: 34, marginTop: 4, borderRadius: 10, borderWidth: 1, flexDirection: 'row-reverse', gap: 6, alignItems: 'center', justifyContent: 'center' },
  completeLabel: { fontSize: 11, fontWeight: '700' },
  results: { borderRadius: 12, padding: 12, gap: 10 },
  ayahBlock: { gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(128,128,128,0.28)', paddingTop: 8 },
  ayahHeading: { fontSize: 11, fontWeight: '800', textAlign: 'right' },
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
