import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { RecitationScope } from '@/features/reader/services/recitation-queue';
import { useTheme } from '@/hooks/use-theme';

import { analyzeTake, flaggedSites, type EngineInput, type FeedbackFlag } from '../feedback/engine';
import {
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
  onHide: () => void;
  onReveal: () => void;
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
  vowel_sub: 'حركة في غير موضعها',
  vowel_del: 'حركة ناقصة',
  vowel_ins: 'حركة زائدة',
  short_to_long: 'مد قصير مُطوَّل',
  long_to_short: 'مد طويل مقصور',
  cons_sub: 'حرف في غير موضعه',
  cons_del: 'حرف ناقص',
};

function classLabel(siteClass: string): string {
  return CLASS_LABELS[siteClass] ?? siteClass;
}

/**
 * One take through Qurans Lab's own listener: `model.listen()` starts it,
 * `chunk.decoded.text` shows what was heard while it runs, and after the take
 * ends the app's own feedback engine reads the whole take. Nothing here judges
 * the recitation while it runs: that is the engine's work, on the whole take.
 */
export function QuranLabTake({ scope, onHide, onReveal }: Props) {
  const colors = useTheme();
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [heard, setHeard] = useState('');
  const [settled, setSettled] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [flags, setFlags] = useState<FeedbackFlag[] | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const runningRef = useRef(false);

  useEffect(() => {
    const offChunks = observeQuranLabChunks((chunk) => {
      setHeard(chunk.text);
      setSettled(chunk.settled);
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
  }, []);

  /**
   * The engine's input, assembled from the take: the whole take's heads, the
   * loaded calibration, the ayah's expected units, and, where the project has
   * them, the lengthening and geminate tables (left out until built).
   */
  async function buildInput(result: QuranLabTakeResult, surah: number, ayah: number): Promise<EngineInput | null> {
    const calibration = await quranLabCalibration();
    if (!calibration) {
      return null;
    }
    const units = await quranLabReferenceUnits(surah, ayah);
    if (!units) {
      return null;
    }
    return {
      heads: result.heads,
      calibrationJson: calibration.json,
      context: calibration.defaultContext,
      units,
      lengthening: [],
      geminate: [],
      preset: 'strict',
      optIn: [],
    };
  }

  async function start(): Promise<void> {
    setBusy(true);
    setNote(null);
    setFlags(null);
    setHeard('');
    setSettled(0);
    const started = await startQuranLabTake();
    setBusy(false);
    if (!started) {
      setNote('تعذّر بدء الاستماع.');
      return;
    }
    runningRef.current = true;
    setRunning(true);
    onHide();
  }

  async function stop(): Promise<void> {
    setBusy(true);
    setNote(null);
    const range = scopeRange(scope);
    // One ayah search per take: report the known range before the take ends.
    if (range) {
      reportQuranLabRecited(range.surah, range.from, range.to);
    }
    const result = await finishQuranLabTake();
    runningRef.current = false;
    setRunning(false);
    setBusy(false);
    onReveal();
    if (!result) {
      setNote('تعذّر إنهاء الاستماع.');
      return;
    }
    setHeard(result.text);
    setSettled(result.settled);
    setNames(result.heads.log_probs?.classNames ?? []);

    // The engine reads one ayah, start to stop. A wider scope is shown as heard.
    if (!range || range.from !== range.to) {
      setNote(range ? 'التحليل يغطي آية واحدة؛ نطاق أوسع يُعرض كما سُمع.' : null);
      return;
    }
    const input = await buildInput(result, range.surah, range.from);
    if (!input) {
      setNote('لا يوجد معايرة للنموذج؛ يُعرض ما سُمع فقط.');
      return;
    }
    try {
      const feedback = analyzeTake(input);
      setFlags(flaggedSites(feedback, 'strict'));
    } catch {
      setNote('تعذّر تشغيل التحليل؛ يُعرض ما سُمع فقط.');
    }
  }

  async function playSample(): Promise<void> {
    setBusy(true);
    setNote(null);
    setFlags(null);
    const result = await playQuranLabSample();
    setBusy(false);
    if (!result) {
      setNote('تعذّر تشغيل المقطع النموذجي.');
      return;
    }
    setHeard(result.text);
    setSettled(0);
    setNames(result.heads.log_probs?.classNames ?? []);
  }

  const settledText = heard;
  const tokenName = (id: number): string => names[id] ?? String(id);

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
        disabled={busy}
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

      {heard.length > 0 && (
        <View style={[styles.heard, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.heardLabel, { color: colors.textSecondary }]}>
            {running ? 'ما سُمِع حتى الآن' : 'ما سُمِع'}
          </Text>
          <Text style={[styles.heardText, { color: colors.text }]}>{settledText}</Text>
          {running && heard.length > settled && (
            <Text style={[styles.changing, { color: colors.textSecondary }]}>
              ما بعد أول {settled} حرفًا لا يزال قابلًا للتغيّر
            </Text>
          )}
        </View>
      )}

      {flags && flags.length > 0 && (
        <View style={[styles.flags, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.heardLabel, { color: colors.textSecondary }]}>
            مواضع يُرجّح أنها خالفت ما في الآية
          </Text>
          {flags.slice(0, 6).map((flag) => (
            <Text key={`${flag.index}-${flag.siteClass}`} style={[styles.flagText, { color: colors.text }]}>
              • {classLabel(flag.siteClass)} عند الموضع {flag.index}
              {flag.alternative.length > 0
                ? ` — سُمع ${flag.alternative.map((id) => tokenName(id)).join(' ')}`
                : ''}
            </Text>
          ))}
          <Text style={[styles.disclaimer, { color: colors.textSecondary }]}>
            التحليل التلقائي للتجويد قد يخطئ، ولا يغني عن معلّم متقن.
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
  takeButton: { minHeight: 44, borderRadius: 12, borderWidth: 1, flexDirection: 'row-reverse', gap: 8, alignItems: 'center', justifyContent: 'center' },
  takeLabel: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  heard: { borderRadius: 12, padding: 12, gap: 6 },
  heardLabel: { fontSize: 11, fontWeight: '800', textAlign: 'right' },
  heardText: { fontSize: 18, lineHeight: 30, textAlign: 'right' },
  changing: { fontSize: 11, textAlign: 'right' },
  flags: { borderRadius: 12, padding: 12, gap: 6 },
  flagText: { fontSize: 13, lineHeight: 22, textAlign: 'right' },
  disclaimer: { marginTop: 4, fontSize: 11, lineHeight: 18, textAlign: 'right' },
  sampleButton: { minHeight: 36, borderRadius: 10, borderWidth: 1, flexDirection: 'row-reverse', gap: 6, alignItems: 'center', justifyContent: 'center' },
  sampleLabel: { fontSize: 11, fontWeight: '700' },
  note: { fontSize: 12, lineHeight: 20, textAlign: 'center' },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.55 },
});
