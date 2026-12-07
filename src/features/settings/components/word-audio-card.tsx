import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Circle, Svg } from 'react-native-svg';

import { confirmDelete } from '@/components/confirm-delete';
import { friendlyError } from '@/features/errors/friendly-error';
import { BUNDLED_SURAH_DIRECTORY } from '@/features/quran/data/bundled-surah-directory';
import {
  countWordsOf,
  deleteWordAudio,
  downloadWordAudio,
  getWordAudioStats,
  type WordAudioProgress,
} from '@/features/reader/services/word-audio-offline';
import {
  wordAudioPercent,
  wordAudioRatio,
} from '@/features/reader/services/word-audio-progress';
import { SurahChooseDialog } from '@/features/settings/components/surah-choose-dialog';
import { formatMegabytes, toArabicNumbers } from '@/features/settings/utils/format';
import { useTheme } from '@/hooks/use-theme';

const ALL_SURAH_NUMBERS = BUNDLED_SURAH_DIRECTORY.surahs.map((surah) => surah.surahNumber);

/**
 * Downloads the word-by-word pronunciation (the audio played when a word is
 * tapped) so it works with no connection. One compact card: a ring that fills
 * with what has been fetched, what is left of the chosen surah while it runs,
 * and a single button that opens the 114 surahs to choose from. There is no
 * fixed list of suggestions any more.
 */
export function WordAudioCard() {
  const colors = useTheme();
  const [stats, setStats] = useState(() => getWordAudioStats());
  const [running, setRunning] = useState<string | null>(null);
  const [progress, setProgress] = useState<WordAudioProgress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const cancel = useRef(false);

  // Every word of the mushaf: the ring reads what is stored against this.
  const allWords = useMemo(() => countWordsOf(ALL_SURAH_NUMBERS), []);
  const refresh = useCallback(() => setStats(getWordAudioStats()), []);

  async function start(label: string, surahs: number[]): Promise<void> {
    cancel.current = false;
    setRunning(label);
    setMessage(null);
    try {
      const result = await downloadWordAudio(surahs, {
        onProgress: setProgress,
        shouldCancel: () => cancel.current,
      });
      if (result.cancelled) {
        setMessage('تم إيقاف التحميل. ما نزل منه محفوظ على جهازك.');
      } else if (result.failed > 0) {
        setMessage(
          `تعذر تحميل ${toArabicNumbers(result.failed)} كلمة. تأكد من الإنترنت واضغط مرة أخرى لاستكمال الباقي.`,
        );
      } else {
        setMessage('تم التحميل. صوت الكلمات يعمل الآن بدون إنترنت.');
      }
    } catch (error) {
      setMessage(friendlyError(error, 'تعذر تحميل صوت الكلمات.'));
    } finally {
      setRunning(null);
      setProgress(null);
      refresh();
    }
  }

  function confirmChosen(surahs: number[]): void {
    setPickerOpen(false);
    if (surahs.length === 0) {
      return;
    }
    const label =
      surahs.length === ALL_SURAH_NUMBERS.length
        ? 'المصحف كله'
        : surahs.length === 1
          ? (BUNDLED_SURAH_DIRECTORY.surahs.find((surah) => surah.surahNumber === surahs[0])
              ?.nameArabic ?? 'سورة واحدة')
          : `${toArabicNumbers(surahs.length)} سور`;
    void start(label, surahs);
  }

  function remove(): void {
    confirmDelete(
      'حذف صوت الكلمات المحمّل؟',
      'سيُحذف صوت الكلمات من جهازك لتوفير المساحة، ويمكنك تحميله مرة أخرى.',
      () => {
        try {
          deleteWordAudio();
          setMessage(null);
        } catch (error) {
          setMessage(friendlyError(error, 'تعذر حذف صوت الكلمات.'));
        }
        refresh();
      },
    );
  }

  const runningTotal = progress?.total ?? 0;
  const runningDone = progress?.done ?? 0;
  const storedRatio = allWords > 0 ? Math.min(1, stats.files / allWords) : 0;
  const storedPercent = Math.round(storedRatio * 100);
  // While a download runs the ring follows the words that have landed, and the
  // fraction is kept so the arc moves with every word, not once a percent.
  const ratio = running !== null ? wordAudioRatio(progress) : storedRatio;
  const percent = running !== null ? wordAudioPercent(progress) : storedPercent;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.header}>
        <View style={[styles.icon, { backgroundColor: colors.backgroundSelected }]}>
          <Ionicons name="volume-high-outline" size={20} color={colors.primary} />
        </View>
        <View style={styles.heading}>
          <Text style={[styles.title, { color: colors.text }]}>صوت نطق الكلمات بدون إنترنت</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            تحميل واحد يغطي ما تختاره، ويظهر حول الأيقونة ما تبقّى منه.
          </Text>
        </View>
      </View>

      <View style={styles.progressRow}>
        <ProgressRing ratio={ratio} percent={percent} colors={colors} />
        <View style={styles.progressCopy}>
          <Text style={[styles.progressTitle, { color: colors.text }]}>
            {running ?? 'المحمّل'}
          </Text>
          <Text style={[styles.progressLine, { color: colors.textSecondary }]}>
            {running !== null
              ? `${toArabicNumbers(runningDone)} من ${toArabicNumbers(runningTotal)} كلمة`
              : `${toArabicNumbers(stats.files)} من ${toArabicNumbers(allWords)} كلمة`}
          </Text>
          <View style={[styles.track, { backgroundColor: colors.backgroundSelected }]}>
            <View
              style={[
                styles.fill,
                { backgroundColor: colors.accent, width: `${Math.min(100, Math.max(0, ratio * 100))}%` },
              ]}
            />
          </View>
          <Text style={[styles.progressFoot, { color: colors.textSecondary }]}>
            {running !== null
              ? 'جارٍ التحميل…'
              : `${formatMegabytes(stats.bytes)} ميجابايت · ${toArabicNumbers(storedPercent)}٪`}
          </Text>
        </View>
      </View>

      {running !== null ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            cancel.current = true;
          }}
          style={[styles.button, { backgroundColor: colors.background, borderColor: colors.border }]}>
          <Ionicons name="close-circle-outline" size={18} color={colors.text} />
          <Text style={[styles.buttonText, { color: colors.text }]}>إيقاف التحميل</Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => setPickerOpen(true)}
          style={[styles.button, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
          <Ionicons name="download-outline" size={18} color={colors.onPrimary} />
          <Text style={[styles.buttonText, { color: colors.onPrimary }]}>اختيار السور وتحميلها</Text>
        </Pressable>
      )}

      {message ? <Text style={[styles.body, { color: colors.primary }]}>{message}</Text> : null}

      {running === null && stats.files > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={remove}
          style={[styles.button, { backgroundColor: colors.background, borderColor: colors.border }]}>
          <Ionicons name="trash-outline" size={18} color={colors.text} />
          <Text style={[styles.buttonText, { color: colors.text }]}>حذف صوت الكلمات المحمّل</Text>
        </Pressable>
      ) : null}

      <SurahChooseDialog
        visible={pickerOpen}
        chosen={[]}
        onConfirm={confirmChosen}
        onClose={() => setPickerOpen(false)}
      />
    </View>
  );
}

/** The big gold ring: the share of the word audio that is on the device. */
function ProgressRing({
  ratio,
  percent,
  colors,
}: {
  ratio: number;
  percent: number;
  colors: ReturnType<typeof useTheme>;
}) {
  const size = 64;
  const strokeWidth = 4;
  const radius = (size - strokeWidth) / 2 - 1;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(1, Math.max(0, ratio));
  const fill = useSharedValue(clamped);

  useEffect(() => {
    fill.value = withTiming(clamped, {
      duration: 240,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  }, [clamped, fill]);

  const fillProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - fill.value),
  }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="نسبة صوت الكلمات المحمّل"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={styles.ring}>
      <Svg width={size} height={size}>
        <Circle
          cx={center}
          cy={center}
          r={radius}
          fill="transparent"
          stroke={`${colors.accent}33`}
          strokeWidth={strokeWidth}
        />
        <AnimatedCircle
          cx={center}
          cy={center}
          r={radius}
          fill="transparent"
          stroke={colors.accent}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          transform={`rotate(-90 ${center} ${center})`}
          animatedProps={fillProps}
        />
      </Svg>
      <Text style={[styles.ringText, { color: colors.accent }]}>{`${toArabicNumbers(percent)}٪`}</Text>
    </View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 12 },
  header: { flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 10 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, gap: 3 },
  title: { fontSize: 18, fontWeight: '800', textAlign: 'right' },
  body: { fontSize: 14, lineHeight: 23, textAlign: 'right' },
  progressRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 14 },
  ring: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  ringText: { position: 'absolute', fontSize: 14, fontWeight: '900' },
  progressCopy: { flex: 1, gap: 6 },
  progressTitle: { fontSize: 13, fontWeight: '900', textAlign: 'right' },
  progressLine: { fontSize: 12, textAlign: 'right' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  progressFoot: { fontSize: 11, textAlign: 'right' },
  button: {
    minHeight: 46,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 16,
  },
  buttonText: { fontSize: 14, fontWeight: '700' },
});
