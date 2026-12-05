import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { RecitationScope } from '@/features/reader/services/recitation-queue';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import { useTheme } from '@/hooks/use-theme';

import { analyzeTake, type EngineInput } from '../feedback/engine';
import { estimateWordProgress, estimateWordProgressFromCount } from '../feedback/progress';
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
  ayahWords: string[] | null;
  onHide: () => void;
  onReveal: () => void;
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
 * The model listens to one ayah; after the take, the calibrated engine reads
 * the whole-take heads and marks the corresponding Quran words.
 */
export function QuranLabTake({ scope, ayahWords, onHide, onReveal }: Props) {
  const colors = useTheme();
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [wordResults, setWordResults] = useState<WordResult[] | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [readWord, setReadWord] = useState<number | null>(null);
  const runningRef = useRef(false);
  const wordCount = ayahWords?.length ?? 0;
  const range = scopeRange(scope);
  const singleAyah = !!range && range.from === range.to;
  const canAnalyze = singleAyah && wordCount > 0;

  useEffect(() => {
    const offChunks = observeQuranLabChunks((chunk) => {
      if (!runningRef.current) {
        return;
      }
      // The SDK's own word split of the whole take is the reader's place in the
      // text; the token boundaries stay a fallback for a bridge without it.
      const progress =
        estimateWordProgressFromCount(chunk.wordCount, wordCount) ??
        estimateWordProgress(chunk.tokens, chunk.settled, wordCount);
      if (progress !== null) {
        setReadWord((current) => Math.max(current ?? 0, progress));
      }
    });
    const offEvents = observeQuranLabEvents((event) => {
      if (event.type === 'error') {
        setNote(event.message || event.fix || 'تعذّر الاستماع.');
      } else if (event.type === 'ended' && runningRef.current) {
        runningRef.current = false;
        setRunning(false);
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
    ayah: number,
  ): Promise<{ input: EngineInput | null; error: string | null }> {
    const requiredHeads = ['log_probs', 'inter1_log_probs', 'timing_log_probs'];
    if (requiredHeads.some((name) => !result.heads[name])) {
      return { input: null, error: 'بيانات التحليل الصوتي غير مكتملة؛ لم نعرض حكمًا على التلاوة.' };
    }
    const calibration = await quranLabCalibration();
    if (!calibration) {
      return { input: null, error: 'معايرة النموذج غير متاحة؛ لم نعرض حكمًا على التلاوة.' };
    }
    const units = await quranLabReferenceUnits(surah, ayah);
    if (!units?.length) {
      return { input: null, error: 'مرجع الآية غير متاح؛ لم نعرض حكمًا على التلاوة.' };
    }
    const referenceWordCount = units.filter((unit) => unit === 1).length + 1;
    if (!ayahWords || ayahWords.length !== referenceWordCount) {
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

  async function start(): Promise<void> {
    if (!canAnalyze) {
      setNote(
        singleAyah
          ? 'نص الآية غير متاح للمقارنة الآن.'
          : 'اختر آية واحدة لبدء الاستماع والتحليل.',
      );
      return;
    }
    setBusy(true);
    setNote(null);
    setWordResults(null);
    setHeard(null);
    setReadWord(null);
    onHide();
    const started = await startQuranLabTake();
    setBusy(false);
    if (!started) {
      onReveal();
      setNote('تعذّر بدء الاستماع.');
      return;
    }
    runningRef.current = true;
    setRunning(true);
  }

  async function stop(): Promise<void> {
    setBusy(true);
    setNote(null);
    if (range) {
      reportQuranLabRecited(range.surah, range.from, range.to);
    }
    const result = await withTimeout(finishQuranLabTake(), ANALYSIS_TIMEOUT_MS);
    runningRef.current = false;
    setRunning(false);
    setReadWord(null);
    onReveal();
    if (!result) {
      // A finish that never settles leaves the take open on the native side.
      cancelQuranLabTake();
      setBusy(false);
      setNote('تعذّر إنهاء الاستماع؛ أُوقف الأخذ. أعد المحاولة.');
      return;
    }
    // What was heard is shown whether or not the engine can run.
    setHeard(result.text.trim() ? result.text.trim() : null);

    if (!range || range.from !== range.to || !ayahWords) {
      setBusy(false);
      setNote('لم تتوفر آية واحدة ونصّها للمقارنة؛ لم نعرض حكمًا على التلاوة.');
      return;
    }
    const built = await withTimeout(
      buildInput(result, range.surah, range.from),
      ANALYSIS_TIMEOUT_MS,
    );
    if (!built) {
      setBusy(false);
      setNote('تأخّر تجهيز مرجع الآية؛ لم نعرض حكمًا على التلاوة.');
      return;
    }
    const { input, error } = built;
    if (!input) {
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
        setNote('تعذّر مطابقة نتيجة التحليل بكلمات الآية؛ لم نعرض حكمًا.');
        return;
      }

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

      const results = ayahWords.map((text, index) => {
        const reasons = [...(reasonsByWord.get(index) ?? [])];
        return { text, flagged: reasons.length > 0, reasons };
      });
      setWordResults(results);
      const flaggedCount = results.filter((word) => word.flagged).length;
      setNote(
        flaggedCount > 0
          ? `اكتمل التحليل؛ رُصدت مواضع محتملة للاختلاف في ${flaggedCount} كلمة.`
          : 'اكتمل التحليل؛ لم يرصد المحرك اختلافًا في كلمات الآية.',
      );
    } catch {
      setNote('تعذّر تشغيل التحليل؛ لم نعرض حكمًا على التلاوة.');
    } finally {
      setBusy(false);
    }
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

  return (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <View style={styles.head}>
        <Text style={[styles.heading, { color: colors.textSecondary }]}>
          الاستماع والتحليل (Quran Lab)
        </Text>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={running ? 'إيقاف الاستماع' : 'بدء الاستماع والتحليل'}
        disabled={busy || (!running && !canAnalyze)}
        onPress={() => void (running ? stop() : start())}
        style={({ pressed }) => [
          styles.takeButton,
          { backgroundColor: running ? '#C62828' : colors.primary, borderColor: colors.accent },
          pressed && styles.pressed,
          busy && styles.disabled,
        ]}>
        {busy ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Ionicons name={running ? 'stop' : 'analytics'} size={22} color="#FFFFFF" />
        )}
        <Text style={styles.takeLabel}>
          {running ? 'إيقاف الاستماع' : 'بدء الاستماع والتحليل'}
        </Text>
      </Pressable>

      {!singleAyah && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          للمقارنة، اختر آية واحدة واقرأها من بدايتها إلى نهايتها.
        </Text>
      )}
      {singleAyah && !ayahWords?.length && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          نص الآية غير متاح حاليًا، لذلك لن يبدأ التحليل.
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
            المؤشر لموضع القراءة فقط، وليس تقييمًا للصحة أو الخطأ.
          </Text>
        </View>
      )}

      {wordResults && (
        <View style={[styles.results, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.heardLabel, { color: colors.textSecondary }]}>
            كلمات الآية حسب نتيجة التحليل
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

      {heard && !wordResults && (
        <View style={[styles.heard, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.heardLabel, { color: colors.textSecondary }]}>ما سمعه النموذج</Text>
          <Text style={[styles.heardText, { color: colors.text }]}>{heard}</Text>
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
  takeButton: { minHeight: 44, borderRadius: 12, borderWidth: 1, flexDirection: 'row-reverse', gap: 8, alignItems: 'center', justifyContent: 'center' },
  takeLabel: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  heard: { borderRadius: 12, padding: 12, gap: 6 },
  heardLabel: { fontSize: 11, fontWeight: '800', textAlign: 'right' },
  heardText: { fontSize: 20, lineHeight: 34, textAlign: 'right' },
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
