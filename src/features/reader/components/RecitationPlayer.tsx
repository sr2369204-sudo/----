/* eslint-disable react-hooks/refs -- the scroll-to-selected helper hands ref-backed callbacks to list items */
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  ReduceMotion,
} from 'react-native-reanimated';
import { Circle, Svg } from 'react-native-svg';

import { SeekBar } from '@/components/ui/seek-bar';
import { Spacing } from '@/constants/theme';
import { ReciterAvatar } from '@/features/quran/components/reciter-avatar';
import {
  REWAYAH_OPTIONS,
  isHaramReciter,
  type QuranReciter,
  type RecitationTrack,
  type Rewayah,
} from '@/features/quran/services/content-provider';
import type { QuranSurahSummary } from '@/features/quran/types';
import {
  getAvailableAyahRepeatCounts,
  type RecitationScope,
} from '@/features/reader/services/recitation-queue';
import { useTheme } from '@/hooks/use-theme';

import { friendlyError, NETWORK_ERROR_MESSAGE } from '@/features/errors/friendly-error';
type Palette = ReturnType<typeof useTheme>;

export type RecitationPlayerStatus = {
  playing: boolean;
  isBuffering: boolean;
  currentIndex: number;
  trackCount: number;
  currentTime: number;
  duration: number;
};

/**
 * How far the recording the player is opening on has been fetched. `null` while
 * the size is still unknown, which is when the ring sweeps instead of filling.
 */
export type RecitationLoad = {
  preparing: boolean;
  percent: number | null;
};

export type RepeatMode = 'none' | 'all';

type PlayerProps = {
  label: string;
  /** Distance from the bottom edge of the screen, below the safe area. */
  offsetBottom: number;
  colors: Palette;
  status: RecitationPlayerStatus;
  tracks: RecitationTrack[];
  ayahRepeatCount: number;
  repeatMode: RepeatMode;
  onCycleRepeat: () => void;
  onSelectAyahRepeat: (count: number) => void;
  playbackRate: number;
  onCycleRate: () => void;
  /** Minutes left on the sleep timer, or null when it is off. */
  sleepTimerMinutes?: number | null;
  onCycleSleepTimer?: () => void;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
  onOpenPicker: () => void;
  onOpenReciterPicker?: () => void;
  reciters: QuranReciter[];
  reciterId: number;
  onSelectReciter: (reciterId: number) => void;
  /** Set while the ayah being opened is still being fetched to the device. */
  load?: RecitationLoad | null;
  hidden?: boolean;
};

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];
/** Gold wash behind the memorisation action, matching the theme accent. */
const TASMI3_TINT = 'rgba(201,151,60,0.16)';

/** The ring around the reciter photo, filled from its stroke offset. */
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Floating recitation controller pinned to the bottom of the screen. */
export function RecitationPlayer({
  label,
  offsetBottom,
  colors,
  status,
  tracks,
  ayahRepeatCount,
  repeatMode,
  onCycleRepeat,
  onSelectAyahRepeat,
  playbackRate,
  onCycleRate,
  sleepTimerMinutes = null,
  onCycleSleepTimer,
  onTogglePlay,
  onSeek,
  onNext,
  onPrevious,
  onClose,
  onOpenPicker,
  onOpenReciterPicker,
  reciters,
  reciterId,
  onSelectReciter,
  load = null,
  hidden,
}: PlayerProps) {
  const activeTrackIndex = Math.floor(status.currentIndex / ayahRepeatCount);
  const repetitionNumber = (status.currentIndex % ayahRepeatCount) + 1;
  const currentTrack = tracks[activeTrackIndex];
  const trackLabel = currentTrack
    ? currentTrack.ayahNumber > 0
      ? ayahRepeatCount > 1
        ? `الآية ${toArabicDigits(currentTrack.ayahNumber)} · التكرار ${toArabicDigits(repetitionNumber)}/${toArabicDigits(ayahRepeatCount)}`
        : tracks.length > 1
          ? `الآية ${toArabicDigits(currentTrack.ayahNumber)} · ${toArabicDigits(activeTrackIndex + 1)}/${toArabicDigits(tracks.length)}`
          : `الآية ${toArabicDigits(currentTrack.ayahNumber)}`
      : 'السورة كاملة'
    : 'الآية الحالية';
  const rangeLabel = getTrackRangeLabel(tracks);
  const availableAyahRepeatCounts = getAvailableAyahRepeatCounts(tracks.length);
  const canRepeatAyahs =
    tracks.length > 0 && tracks.every((track) => track.ayahNumber > 0) &&
    availableAyahRepeatCounts.length > 1;

  const reciterIndex = reciters.findIndex((reciter) => reciter.id === reciterId);
  const currentReciter = reciterIndex >= 0 ? reciters[reciterIndex] : null;
  const canCycleReciter = reciters.length > 1 && reciterIndex >= 0;
  // The ring belongs to whatever is still on its way: the fetch of an ayah that
  // is not on the device, or the stream the player is buffering.
  const loadingAudio = load !== null || status.isBuffering;
  const loadingPercent = load?.percent ?? null;

  /** Steps to the neighbouring reciter, wrapping around the list. */
  function cycleReciter(step: number): void {
    if (!canCycleReciter) {
      return;
    }
    const next = (reciterIndex + step + reciters.length) % reciters.length;
    onSelectReciter(reciters[next].id);
  }

  if (hidden) {
    return null;
  }

  return (
    <View style={[styles.wrap, { bottom: offsetBottom }]} pointerEvents="box-none">
      <View
        style={[
          styles.player,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
        accessibilityRole="toolbar"
        accessibilityLabel="مشغل التلاوة">
        <View style={styles.topRow}>
        <View style={[styles.reciterBox, { backgroundColor: colors.backgroundSelected }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="القارئ السابق"
            hitSlop={6}
            disabled={!canCycleReciter}
            onPress={() => cycleReciter(-1)}
            style={({ pressed }) => [
              styles.reciterArrow,
              !canCycleReciter && styles.disabled,
              pressed && styles.pressed,
            ]}>
            <Ionicons name="chevron-forward" size={16} color={colors.text} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تغيير القارئ"
            onPress={onOpenReciterPicker ?? onOpenPicker}
            style={({ pressed }) => [styles.reciterName, pressed && styles.pressed]}>
            {loadingAudio ? (
              <ReciterLoadingAvatar
                reciterId={currentReciter?.id ?? reciterId}
                name={currentReciter ? getArabicReciterName(currentReciter) : 'قارئ القرآن'}
                percent={loadingPercent}
                colors={colors}
              />
            ) : (
              <ReciterAvatar
                reciterId={currentReciter?.id ?? reciterId}
                name={currentReciter ? getArabicReciterName(currentReciter) : 'قارئ القرآن'}
                size={24}
                backgroundColor={colors.backgroundSelected}
                iconColor={colors.primary}
              />
            )}
            <Text style={[styles.reciterLabel, { color: colors.text }]} numberOfLines={1}>
              {currentReciter ? getArabicReciterName(currentReciter) : 'جارٍ تحميل القرّاء…'}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="القارئ التالي"
            hitSlop={6}
            disabled={!canCycleReciter}
            onPress={() => cycleReciter(1)}
            style={({ pressed }) => [
              styles.reciterArrow,
              !canCycleReciter && styles.disabled,
              pressed && styles.pressed,
            ]}>
            <Ionicons name="chevron-back" size={16} color={colors.text} />
          </Pressable>
        </View>

          <AyahRepeatSelect
            colors={colors}
            value={ayahRepeatCount}
            options={availableAyahRepeatCounts}
            enabled={canRepeatAyahs}
            onSelect={onSelectAyahRepeat}
          />
        </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تغيير نطاق التلاوة"
            onPress={onOpenPicker}
            style={({ pressed }) => [styles.playerInfo, pressed && styles.pressed]}>
            <Text style={[styles.playerTitle, { color: colors.text }]} numberOfLines={1}>
              {label}
            </Text>
            <Text
              style={[styles.playerSubtitle, { color: colors.textSecondary }]}
              numberOfLines={1}>
              {loadingAudio
                ? loadingPercent === null
                  ? 'جارٍ تحميل التلاوة…'
                  : `جارٍ تحميل التلاوة · ${toArabicDigits(loadingPercent)}٪`
                : `${trackLabel} · ${rangeLabel}`}
            </Text>
          </Pressable>
        <SeekBar
          position={status.currentTime}
          duration={status.duration}
          enabled={!status.isBuffering && status.duration > 0}
          direction="rtl"
          accentColor={colors.accent}
          accessibilityLabel="شريط التقدم في التلاوة"
          onSeek={onSeek}
        />

        <View style={styles.playerControls}>
          {onCycleSleepTimer && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                sleepTimerMinutes === null
                  ? 'مؤقت النوم متوقف'
                  : `إيقاف التلاوة بعد ${sleepTimerMinutes} دقيقة`
              }
              accessibilityHint="اضغط للتبديل بين ١٥ و٣٠ و٦٠ دقيقة أو إيقاف المؤقت"
              hitSlop={6}
              onPress={onCycleSleepTimer}
              style={({ pressed }) => [
                styles.rateButton,
                {
                  backgroundColor:
                    sleepTimerMinutes === null ? colors.backgroundSelected : `${colors.primary}1A`,
                },
                pressed && styles.pressed,
              ]}>
              <View style={styles.sleepContent}>
                <Ionicons
                  name={sleepTimerMinutes === null ? 'moon-outline' : 'moon'}
                  size={15}
                  color={sleepTimerMinutes === null ? colors.textSecondary : colors.primary}
                />
                {sleepTimerMinutes !== null && (
                  <Text style={[styles.rateLabel, { color: colors.primary }]}>
                    {toArabicDigits(sleepTimerMinutes)}
                  </Text>
                )}
              </View>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="الآية السابقة"
            hitSlop={6}
            disabled={activeTrackIndex <= 0 && repeatMode !== 'all'}
            onPress={onPrevious}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundSelected },
              activeTrackIndex <= 0 && repeatMode !== 'all' && styles.disabled,
              pressed && styles.pressed,
            ]}>
            <Ionicons name="play-skip-back" size={17} color={colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={status.playing ? 'إيقاف التلاوة مؤقتًا' : 'متابعة التلاوة'}
            onPress={onTogglePlay}
            style={({ pressed }) => [
              styles.playButton,
              { backgroundColor: colors.primary },
              pressed && styles.pressed,
            ]}>
            {status.isBuffering ? (
              <ActivityIndicator size="small" color={colors.background} />
            ) : (
              <Ionicons
                name={status.playing ? 'pause' : 'play'}
                size={24}
                color={colors.background}
              />
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="الآية التالية"
            hitSlop={6}
            disabled={activeTrackIndex >= tracks.length - 1 && repeatMode !== 'all'}
            onPress={onNext}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundSelected },
              activeTrackIndex >= tracks.length - 1 && repeatMode !== 'all' && styles.disabled,
              pressed && styles.pressed,
            ]}>
            <Ionicons name="play-skip-forward" size={17} color={colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              repeatMode === 'none'
                ? 'تفعيل تكرار المقطع المحدد'
                : 'إيقاف تكرار المقطع المحدد'
            }
            accessibilityHint="يتكرر النطاق كاملًا بشكل مستقل عن عدد تكرار كل آية"
            accessibilityState={{ selected: repeatMode !== 'none' }}
            hitSlop={6}
            onPress={onCycleRepeat}
            style={({ pressed }) => [
              styles.iconButton,
              {
                backgroundColor:
                  repeatMode === 'none'
                    ? colors.backgroundSelected
                    : `${colors.primary}1A`,
                borderColor: repeatMode === 'none' ? 'transparent' : colors.primary,
              },
              pressed && styles.pressed,
            ]}>
            <Ionicons
              name="repeat"
              size={17}
              color={repeatMode === 'none' ? colors.textSecondary : colors.primary}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`سرعة التلاوة ${playbackRate} ضعف`}
            accessibilityHint="اضغط للتبديل بين سرعات التلاوة"
            hitSlop={6}
            onPress={onCycleRate}
            style={({ pressed }) => [
              styles.rateButton,
              { backgroundColor: colors.backgroundSelected },
              pressed && styles.pressed,
            ]}>
            <Text style={[styles.rateLabel, { color: colors.text }]}>
              {formatRate(playbackRate)}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="إيقاف التلاوة"
            hitSlop={6}
            onPress={onClose}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundSelected },
              pressed && styles.pressed,
            ]}>
            <Ionicons name="stop-circle-outline" size={17} color={colors.text} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/**
 * The reciter's photo ringed by the download of the ayah that is about to play.
 * The gold arc fills as the bytes arrive and the number in the middle is the
 * same percentage the subtitle prints; while the size is unknown the arc sweeps
 * instead of filling, so the ring never claims a progress it does not have.
 */
function ReciterLoadingAvatar({
  reciterId,
  name,
  percent,
  colors,
}: {
  reciterId: number;
  name: string;
  percent: number | null;
  colors: Palette;
}) {
  const ringSize = 36;
  const strokeWidth = 2.6;
  const radius = (ringSize - strokeWidth) / 2;
  const center = ringSize / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = percent === null ? 0 : Math.min(1, Math.max(0, percent / 100));
  const fill = useSharedValue(0);
  const sweep = useSharedValue(0);

  useEffect(() => {
    fill.value = withTiming(ratio, {
      duration: 380,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  }, [fill, ratio]);

  useEffect(() => {
    if (percent !== null) {
      cancelAnimation(sweep);
      sweep.value = 0;
      return;
    }
    sweep.value = withRepeat(
      withTiming(1, { duration: 1100, easing: Easing.linear, reduceMotion: ReduceMotion.System }),
      -1,
      false,
    );
    return () => cancelAnimation(sweep);
  }, [percent, sweep]);

  const arcProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - fill.value),
  }));
  const sweepStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${interpolate(sweep.value, [0, 1], [0, 360])}deg` }],
  }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={`جارٍ تحميل تلاوة ${name}`}
      accessibilityValue={{ min: 0, max: 100, now: percent ?? undefined }}
      style={[styles.loadingRing, { width: ringSize, height: ringSize }]}>
      <Svg width={ringSize} height={ringSize} style={StyleSheet.absoluteFill}>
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
          animatedProps={arcProps}
        />
      </Svg>
      {percent === null && (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, sweepStyle]}>
          <Svg width={ringSize} height={ringSize}>
            <Circle
              cx={center}
              cy={center}
              r={radius}
              fill="transparent"
              stroke={colors.accent}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${circumference * 0.24} ${circumference}`}
            />
          </Svg>
        </Animated.View>
      )}
      <View style={styles.loadingRingPhoto}>
        <ReciterAvatar
          reciterId={reciterId}
          name={name}
          size={ringSize - 8}
          backgroundColor={colors.backgroundSelected}
          iconColor={colors.primary}
        />
      </View>
      {percent !== null && (
        <Text style={[styles.loadingRingPercent, { color: colors.accent }]}>
          {`${toArabicDigits(percent)}٪`}
        </Text>
      )}
    </View>
  );
}

/**
 * Opens a scrolling list on the selected item instead of at its start. Each item
 * reports its position as it is laid out; once the selected one and the viewport
 * are known the list is moved so the selected item sits in the middle.
 */
function useScrollToSelected(horizontal: boolean, selectedKey: number) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef(new Map<number, { start: number; size: number }>());
  const viewport = useRef(0);
  const content = useRef(0);
  const placedFor = useRef<number | null>(null);

  const place = useCallback(() => {
    const item = positions.current.get(selectedKey);
    if (!item || viewport.current <= 0 || content.current <= 0 || placedFor.current === selectedKey) {
      return;
    }
    placedFor.current = selectedKey;
    const target = item.start - (viewport.current - item.size) / 2;
    const clamped = Math.max(0, Math.min(target, content.current - viewport.current));
    scrollRef.current?.scrollTo(horizontal ? { x: clamped, animated: false } : { y: clamped, animated: false });
  }, [horizontal, selectedKey]);

  useEffect(() => {
    placedFor.current = null;
    place();
  }, [place]);

  return {
    scrollRef,
    onScrollViewLayout: (event: LayoutChangeEvent) => {
      viewport.current = horizontal ? event.nativeEvent.layout.width : event.nativeEvent.layout.height;
      place();
    },
    onContentSizeChange: (width: number, height: number) => {
      content.current = horizontal ? width : height;
      place();
    },
    onItemLayout: (key: number) => (event: LayoutChangeEvent) => {
      const { x, y, width, height } = event.nativeEvent.layout;
      positions.current.set(key, horizontal ? { start: x, size: width } : { start: y, size: height });
      if (key === selectedKey) {
        place();
      }
    },
  };
}

/**
 * Shown instead of a bare red line when a recitation cannot be fetched without
 * internet. It names the sheikh and says whether his recording is on the device,
 * because "no connection" alone left the reader guessing why a downloaded surah
 * still would not play.
 */
function RecitationErrorNotice({
  message,
  colors,
  reciterName = '',
  trackStored = false,
  streamsOnly = false,
}: {
  message: string;
  colors: Palette;
  reciterName?: string;
  trackStored?: boolean;
  streamsOnly?: boolean;
}) {
  if (message !== NETWORK_ERROR_MESSAGE) {
    return <Text accessibilityRole="alert" style={styles.errorText}>{message}</Text>;
  }
  const body = streamsOnly
    ? `تسجيلات ${reciterName || 'هذا الشيخ'} في الحرم تُبثّ من الشبكة ولا تُحمَّل على الجهاز، فتحتاج اتصالًا. اختر قارئًا محمّلًا لتسمع بلا إنترنت.`
    : trackStored
      ? 'التسجيل محمّل على جهازك، فالمشكلة في الشبكة وحدها. أعد المحاولة.'
      : reciterName
        ? `تسجيل ${reciterName} لهذه السورة غير محمّل على جهازك. حمّله من الإعدادات ← تلاوات بلا إنترنت، أو شغّل الإنترنت ثم حاول.`
        : 'لتشغيل هذه التلاوة حمّلها للاستخدام دون إنترنت، أو شغّل الإنترنت ثم حاول مرة أخرى.';
  return (
    <View
      accessibilityRole="alert"
      style={[styles.offlineNotice, { backgroundColor: `${colors.accent}1F`, borderColor: colors.accent }]}>
      <Ionicons name="cloud-offline-outline" size={22} color={colors.accent} />
      <View style={styles.offlineNoticeText}>
        <Text style={[styles.offlineNoticeTitle, { color: colors.text }]}>لا يوجد اتصال بالإنترنت</Text>
        <Text style={[styles.offlineNoticeBody, { color: colors.textSecondary }]}>{body}</Text>
      </View>
    </View>
  );
}

type ReciterPickerProps = {
  visible: boolean;
  colors: Palette;
  reciters: QuranReciter[];
  reciterId: number;
  onSelect: (reciterId: number) => void;
  onClose: () => void;
  /** Heading of the sheet; the settings download asks for a sheikh. */
  title?: string;
  subtitle?: string;
  /**
   * The riwaya the list belongs to. When given, the sheet opens with the same
   * riwaya row the settings carry, so the reading can be changed without
   * leaving the player: the list follows it at once and the reciter settles on
   * the one that riwaya plays.
   */
  rewayah?: Rewayah;
  onSelectRewayah?: (rewayah: Rewayah) => void;
};

export function ReciterPickerDialog({
  visible,
  colors,
  reciters,
  reciterId,
  onSelect,
  onClose,
  title = 'اختر القارئ',
  subtitle,
  rewayah,
  onSelectRewayah,
}: ReciterPickerProps) {
  const orderedReciters = sortRecitersForDisplay(reciters);
  const pickerScroll = useScrollToSelected(false, reciterId);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.dialogOverlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق قائمة القراء"
          style={styles.dialogBackdrop}
          onPress={onClose}
        />
        <View
          style={[
            styles.dialog,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}>
          <View style={styles.dialogHeader}>
            <View style={[styles.headerAccent, { backgroundColor: colors.accent }]} />
            <View style={styles.headerRow}>
              <View style={styles.titleGroup}>
                <View style={[styles.titleIcon, { backgroundColor: `${colors.primary}1A` }]}>
                  <Ionicons name="headset" size={16} color={colors.primary} />
                </View>
                <View>
                  <Text style={[styles.dialogTitle, { color: colors.text }]}>{title}</Text>
                  <Text style={[styles.dialogSubtitle, { color: colors.textSecondary }]}>
                    {subtitle ?? `${toArabicDigits(reciters.length)} قارئًا متاحًا`}
                  </Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="إغلاق"
                onPress={onClose}
                style={[styles.closeCircle, { backgroundColor: colors.backgroundSelected }]}>
                <Ionicons name="close" size={17} color={colors.text} />
              </Pressable>
            </View>
            <OrnamentDivider colors={colors} />
          </View>

          {rewayah !== undefined && onSelectRewayah !== undefined && (
            <View style={styles.pickerRewayahRow}>
              {REWAYAH_OPTIONS.map((option) => {
                const selected = rewayah === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => onSelectRewayah(option.value)}
                    style={[
                      styles.riwayaChoice,
                      {
                        backgroundColor: selected ? `${colors.primary}14` : colors.background,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.riwayaChoiceText,
                        { color: selected ? colors.primary : colors.text },
                      ]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <ScrollView
            ref={pickerScroll.scrollRef}
            onLayout={pickerScroll.onScrollViewLayout}
            onContentSizeChange={pickerScroll.onContentSizeChange}
            style={styles.reciterList}
            contentContainerStyle={styles.reciterListContent}
            showsVerticalScrollIndicator={false}>
            {orderedReciters.map((reciter) => {
              const selected = reciter.id === reciterId;
              return (
                <Pressable
                  key={reciter.id}
                  onLayout={pickerScroll.onItemLayout(reciter.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    onSelect(reciter.id);
                    onClose();
                  }}
                  style={({ pressed }) => [
                    styles.reciterItem,
                    {
                      backgroundColor: selected ? `${colors.primary}14` : colors.background,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <ReciterAvatar
                    reciterId={reciter.id}
                    name={getArabicReciterName(reciter)}
                    size={44}
                    backgroundColor={selected ? colors.primary : colors.backgroundSelected}
                    iconColor={selected ? colors.onPrimary : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.reciterItemLabel,
                      { color: selected ? colors.primary : colors.text },
                    ]}>
                    {getArabicReciterName(reciter)}
                  </Text>
                  <Ionicons
                    name={selected ? 'checkmark-circle' : 'chevron-back'}
                    size={selected ? 22 : 16}
                    color={selected ? colors.primary : colors.border}
                  />
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Steps the speed through the supported rates and wraps back to normal. */
export function nextPlaybackRate(current: number): number {
  const index = PLAYBACK_RATES.indexOf(current);
  if (index === -1) {
    return 1;
  }
  return PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length];
}

function formatRate(rate: number): string {
  return `${Number.isInteger(rate) ? rate : rate.toFixed(2).replace(/0$/, '')}×`;
}

function getTrackRangeLabel(tracks: RecitationTrack[]): string {
  const first = tracks[0];
  const last = tracks[tracks.length - 1];
  if (!first || !last) {
    return 'نطاق التلاوة';
  }
  if (first.ayahNumber === 0 && last.ayahNumber === 0) {
    return 'السورة كاملة';
  }
  if (first.surahNumber === last.surahNumber) {
    return first.ayahNumber === last.ayahNumber
      ? `الآية ${toArabicDigits(first.ayahNumber)}`
      : `الآيات ${toArabicDigits(first.ayahNumber)}–${toArabicDigits(last.ayahNumber)}`;
  }
  return `من ${toArabicDigits(first.surahNumber)}:${toArabicDigits(first.ayahNumber)} إلى ${toArabicDigits(last.surahNumber)}:${toArabicDigits(last.ayahNumber)}`;
}

/**
 * Select for "repeat each ayah": a pill in the same style as the reciter box
 * that opens a small list of the available counts above it.
 */
function AyahRepeatSelect({
  colors,
  value,
  options,
  enabled,
  onSelect,
}: {
  colors: Palette;
  value: number;
  options: number[];
  enabled: boolean;
  onSelect: (count: number) => void;
}) {
  const anchorRef = useRef<ComponentRef<typeof View>>(null);
  const { height: screenHeight } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState({ x: 0, y: 0, width: 0 });

  function openMenu(): void {
    anchorRef.current?.measureInWindow((x, y, width) => {
      setAnchor({ x, y, width });
      setOpen(true);
    });
  }

  return (
    <>
      <View ref={anchorRef} collapsable={false} style={styles.repeatAnchor}>
      <Pressable
        accessibilityRole="combobox"
        accessibilityLabel={`تكرار كل آية ${formatAyahRepeatCount(value)}`}
        accessibilityHint={
          enabled
            ? 'اضغط لاختيار عدد مرات تكرار كل آية'
            : 'التكرار بعدد محدد غير متاح مع تسجيل السورة كاملة أو النطاق الطويل'
        }
        accessibilityState={{ expanded: open, disabled: !enabled }}
        disabled={!enabled}
        onPress={openMenu}
        style={({ pressed }) => [
          styles.repeatSelect,
          { backgroundColor: colors.backgroundSelected },
          !enabled && styles.disabled,
          pressed && styles.pressed,
        ]}>
        <Text style={[styles.reciterLabel, { color: colors.text }]} numberOfLines={1}>
          {formatAyahRepeatCount(value)}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={colors.primary} />
      </Pressable>
      </View>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق قائمة التكرار"
          style={styles.repeatMenuBackdrop}
          onPress={() => setOpen(false)}
        />
        <View
          accessibilityRole="menu"
          style={[
            styles.repeatMenu,
            {
              left: anchor.x,
              bottom: Math.max(8, screenHeight - anchor.y + 6),
              minWidth: Math.max(anchor.width, 150),
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}>
          <Text style={[styles.repeatMenuTitle, { color: colors.textSecondary }]}>تكرار الآية</Text>
          {options.map((count) => {
            const selected = count === value;
            return (
              <Pressable
                key={count}
                accessibilityRole="menuitem"
                accessibilityState={{ selected }}
                onPress={() => {
                  setOpen(false);
                  onSelect(count);
                }}
                style={({ pressed }) => [
                  styles.repeatMenuItem,
                  selected && { backgroundColor: colors.backgroundSelected },
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.reciterLabel,
                    { color: selected ? colors.primary : colors.text },
                  ]}>
                  {formatAyahRepeatCount(count)}
                </Text>
                {selected && <Ionicons name="checkmark" size={15} color={colors.primary} />}
              </Pressable>
            );
          })}
        </View>
      </Modal>
    </>
  );
}

function formatAyahRepeatCount(count: number): string {
  if (count === 1) {
    return 'مرة واحدة';
  }
  return count === 2 ? 'مرتين' : `${toArabicDigits(count)} مرات`;
}

type Mode = 'current' | 'surah' | 'juz' | 'pages';

type ScopeDialogProps = {
  visible: boolean;
  colors: Palette;
  reciters: QuranReciter[];
  reciterId: number;
  surahs: QuranSurahSummary[] | undefined;
  currentSurahNumber: number;
  currentJuzNumber: number;
  currentPageNumber: number;
  currentAyahNumber: number;
  busy: boolean;
  error: string | null;
  onSelectReciter: (reciterId: number) => void;
  onConfirm: (scope: RecitationScope) => void;
  onTasmi3: (scope: RecitationScope) => void;
  onClose: () => void;
  chapterOnly: boolean;
  ayahSeek?: boolean;
  /**
   * Surahs this reciter never recorded: still listed, so the reader sees the
   * whole mushaf, but dimmed and not selectable. A reciter that covers only
   * part of it must say so rather than stay silent when a surah is played.
   */
  unavailableSurahs?: readonly number[];
  /** One line above the surah list saying what the reciter does cover. */
  availabilityNote?: string;
  /** The reading the reciter list belongs to, and how to change it. */
  rewayah?: Rewayah;
  onSelectRewayah?: (rewayah: Rewayah) => void;
  /** Which button opened the dialog: the player or tasmi3 (memorisation check). */
  intent?: 'play' | 'tasmi3';
};

export function RecitationScopeDialog({
  visible,
  colors,
  reciters,
  reciterId,
  surahs,
  currentSurahNumber,
  currentJuzNumber,
  currentPageNumber,
  currentAyahNumber,
  busy,
  error,
  onSelectReciter,
  onConfirm,
  onTasmi3,
  onClose,
  chapterOnly,
  ayahSeek = false,
  unavailableSurahs,
  availabilityNote,
  rewayah,
  onSelectRewayah,
  intent = 'play',
}: ScopeDialogProps) {
  const isTasmi3 = intent === 'tasmi3';
  const [mode, setMode] = useState<Mode>(() => (chapterOnly ? 'surah' : 'current'));
  const [surahValue, setSurahValue] = useState(String(currentSurahNumber));
  const [juzValue, setJuzValue] = useState(String(currentJuzNumber));
  const [fromPage, setFromPage] = useState(String(currentPageNumber));
  const [toPage, setToPage] = useState(String(Math.min(604, currentPageNumber + 4)));
  const [localError, setLocalError] = useState<string | null>(null);
  const orderedReciters = sortRecitersForDisplay(reciters);
  const chipScroll = useScrollToSelected(true, reciterId);

  const modes: { key: Mode; label: string }[] = chapterOnly
    ? [{ key: 'surah', label: 'سورة' }]
    : [
        { key: 'current', label: 'من هنا' },
        { key: 'surah', label: 'سورة' },
        { key: 'juz', label: 'جزء' },
        { key: 'pages', label: 'صفحات' },
      ];

  function getSelectedScope(): RecitationScope {
    if (mode === 'current') {
      return { type: 'pageRange', fromPage: currentPageNumber, toPage: currentPageNumber };
    }
    if (mode === 'surah') {
      const surahNumber = parseNumber(surahValue);
      if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
        throw new RangeError('رقم السورة يجب أن يكون بين ١ و١١٤.');
      }
      return { type: 'surah', surahNumber };
    }
    if (mode === 'juz') {
      const juzNumber = parseNumber(juzValue);
      if (!Number.isInteger(juzNumber) || juzNumber < 1 || juzNumber > 30) {
        throw new RangeError('رقم الجزء يجب أن يكون بين ١ و٣٠.');
      }
      return { type: 'juz', juzNumber };
    }
    const start = parseNumber(fromPage);
    const end = parseNumber(toPage);
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 1 ||
      end > 604 ||
      start > end
    ) {
      throw new RangeError('نطاق الصفحات يجب أن يكون بين ١ و٦٠٤.');
    }
    return { type: 'pageRange', fromPage: start, toPage: end };
  }

  function submit(): void {
    setLocalError(null);
    try {
      onConfirm(getSelectedScope());
    } catch (validationError) {
      setLocalError(
        friendlyError(validationError, 'تحقق من القيم المدخلة.'),
      );
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.dialogOverlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق اختيار التلاوة"
          style={styles.dialogBackdrop}
          onPress={onClose}
        />
        <View
          style={[
            styles.dialog,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}>
          <View style={styles.dialogHeader}>
            <View style={[styles.headerAccent, { backgroundColor: colors.accent }]} />
            <View style={styles.headerRow}>
              <View style={styles.titleGroup}>
                <View style={[styles.titleIcon, { backgroundColor: `${colors.primary}1A` }]}>
                  <Ionicons name="book" size={16} color={colors.primary} />
                </View>
                <View>
                  <Text style={[styles.dialogTitle, { color: colors.text }]}>
                    {isTasmi3 ? 'التسميع' : 'إعدادات التلاوة'}
                  </Text>
                  <Text style={[styles.dialogSubtitle, { color: colors.textSecondary }]}>
                    {isTasmi3 ? 'اختر النطاق ثم ابدأ' : 'اختر القارئ والنطاق ثم ابدأ'}
                  </Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="إغلاق"
                onPress={onClose}
                style={[styles.closeCircle, { backgroundColor: colors.backgroundSelected }]}>
                <Ionicons name="close" size={17} color={colors.text} />
              </Pressable>
            </View>
            <OrnamentDivider colors={colors} />
          </View>

          <View style={styles.dialogContent}>
            {!isTasmi3 && (
              <>
            {rewayah !== undefined && onSelectRewayah !== undefined && (
              <>
                <View style={styles.sectionLabelRow}>
                  <View style={[styles.sectionBullet, { backgroundColor: colors.accent }]} />
                  <Text style={[styles.sectionLabel, { color: colors.text }]}>الرواية</Text>
                </View>
                <View style={styles.riwayaRow}>
                  {REWAYAH_OPTIONS.map((option) => {
                    const selected = rewayah === option.value;
                    return (
                      <Pressable
                        key={option.value}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => onSelectRewayah(option.value)}
                        style={[
                          styles.riwayaChoice,
                          {
                            backgroundColor: selected ? `${colors.primary}14` : colors.background,
                            borderColor: selected ? colors.primary : colors.border,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.riwayaChoiceText,
                            { color: selected ? colors.primary : colors.text },
                          ]}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}
            <View style={styles.sectionLabelRow}>
              <View style={[styles.sectionBullet, { backgroundColor: colors.accent }]} />
              <Text style={[styles.sectionLabel, { color: colors.text }]}>
                {rewayah === 'shubah' ? 'القرّاء' : 'اختر القارئ'}
              </Text>
            </View>
            <ScrollView
              ref={chipScroll.scrollRef}
              onLayout={chipScroll.onScrollViewLayout}
              onContentSizeChange={chipScroll.onContentSizeChange}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}>
              {reciters.length === 0 ? (
                <Text style={[styles.hintText, { color: colors.textSecondary }]}>
                  جارٍ تحميل قائمة القرّاء…
                </Text>
              ) : (
                orderedReciters.map((reciter) => {
                  const selected = reciter.id === reciterId;
                  return (
                    <Pressable
                      key={reciter.id}
                      onLayout={chipScroll.onItemLayout(reciter.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => onSelectReciter(reciter.id)}
                      style={[
                        styles.reciterChoice,
                        {
                          backgroundColor: selected ? `${colors.primary}14` : colors.background,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}>
                      <ReciterAvatar
                        reciterId={reciter.id}
                        name={getArabicReciterName(reciter)}
                        size={48}
                        backgroundColor={selected ? colors.primary : colors.backgroundSelected}
                        iconColor={selected ? colors.onPrimary : colors.textSecondary}
                      />
                      <Text
                        style={[
                          styles.reciterChoiceLabel,
                          { color: selected ? colors.primary : colors.text },
                        ]}>
                        {getArabicReciterName(reciter)}
                      </Text>
                      {selected && (
                        <View style={[styles.choiceCheck, { backgroundColor: colors.primary }]}>
                          <Ionicons name="checkmark" size={11} color={colors.onPrimary} />
                        </View>
                      )}
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
              </>
            )}

            <View style={styles.sectionLabelRow}>
              <View style={[styles.sectionBullet, { backgroundColor: colors.accent }]} />
              <Text style={[styles.sectionLabel, { color: colors.text }]}>النطاق</Text>
            </View>
            {chapterOnly && (
              <View style={[styles.chapterOnlyNotice, { backgroundColor: colors.backgroundSelected }]}>
                <Ionicons name="information-circle-outline" size={19} color={colors.primary} />
                <Text style={[styles.chapterOnlyNoticeText, { color: colors.text }]}>
                  {ayahSeek
                    ? 'هذا القارئ متاح بتسجيل السورة كاملة. اختر السورة من بدايتها، أو اضغط على أي آية في المصحف لتبدأ التلاوة منها.'
                    : 'هذا القارئ متاح بتسجيل السورة كاملة فقط. اختر السورة من بدايتها، ولا يدعم التشغيل آية بآية أو من منتصف الصفحة.'}
                </Text>
              </View>
            )}
            <View style={[styles.segment, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
              {modes.map((option) => {
                const selected = mode === option.key;
                return (
                  <Pressable
                    key={option.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setMode(option.key)}
                    style={[styles.segmentItem, selected && { backgroundColor: colors.primary }]}>
                    <Text
                      style={[
                        styles.segmentLabel,
                        { color: selected ? colors.onPrimary : colors.textSecondary },
                      ]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {mode === 'current' && (
            <Text style={[styles.hintText, { color: colors.textSecondary }]}>
              سيتم تشغيل الصفحة الحالية ({toArabicDigits(currentPageNumber)}) بدءًا من الآية{' '}
              {toArabicDigits(currentAyahNumber)}.
            </Text>
          )}

          {mode === 'surah' && (
            <>
              {availabilityNote && (
                <Text style={[styles.hintText, { color: colors.textSecondary }]}>
                  {availabilityNote}
                </Text>
              )}
              <ScrollView style={styles.scopeList} contentContainerStyle={styles.scopeListContent}>
                {(surahs ?? []).map((surah) => {
                  const selected = surah.surahNumber === parseNumber(surahValue);
                  const unavailable = unavailableSurahs?.includes(surah.surahNumber) ?? false;
                  return (
                    <Pressable
                      key={surah.surahNumber}
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled: unavailable }}
                      disabled={unavailable}
                      onPress={() => setSurahValue(String(surah.surahNumber))}
                      style={[
                        styles.scopeChoice,
                        {
                          backgroundColor: selected ? `${colors.primary}14` : colors.background,
                          borderColor: selected ? colors.primary : colors.border,
                          opacity: unavailable ? 0.45 : 1,
                        },
                      ]}>
                      <View
                        style={[
                          styles.scopeNumberBadge,
                          { backgroundColor: selected ? colors.primary : colors.backgroundSelected },
                        ]}>
                        <Text
                          style={[
                            styles.scopeChoiceNumber,
                            { color: selected ? colors.onPrimary : colors.primary },
                          ]}>
                          {toArabicDigits(surah.surahNumber)}
                        </Text>
                      </View>
                      <Text style={[styles.scopeChoiceName, { color: colors.text }]}>
                        {surah.nameArabic}
                      </Text>
                      {unavailable ? (
                        <Text style={[styles.scopeUnavailableText, { color: colors.textSecondary }]}>
                          غير متاح
                        </Text>
                      ) : (
                        selected && <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                      )}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          )}

          {mode === 'juz' && (
            <View style={styles.juzGrid}>
              {Array.from({ length: 30 }, (_, index) => index + 1).map((juz) => {
                const selected = juz === parseNumber(juzValue);
                return (
                  <Pressable
                    key={juz}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setJuzValue(String(juz))}
                    style={[
                      styles.juzChoice,
                      {
                        backgroundColor: selected ? colors.backgroundSelected : colors.background,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}>
                    <Text style={[styles.juzChoiceLabel, { color: selected ? colors.primary : colors.text }]}>
                      الجزء {toArabicDigits(juz)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {mode === 'pages' && (
            <View style={styles.pageRow}>
              <TextInput
                accessibilityLabel="من صفحة"
                keyboardType="number-pad"
                value={fromPage}
                onChangeText={setFromPage}
                placeholder="من صفحة"
                placeholderTextColor={colors.textSecondary}
                style={[
                  styles.input,
                  styles.pageInput,
                  { color: colors.text, borderColor: colors.border, backgroundColor: colors.background },
                ]}
              />
              <Text style={[styles.rangeDash, { color: colors.textSecondary }]}>إلى</Text>
              <TextInput
                accessibilityLabel="إلى صفحة"
                keyboardType="number-pad"
                value={toPage}
                onChangeText={setToPage}
                placeholder="إلى صفحة"
                placeholderTextColor={colors.textSecondary}
                style={[
                  styles.input,
                  styles.pageInput,
                  { color: colors.text, borderColor: colors.border, backgroundColor: colors.background },
                ]}
              />
            </View>
          )}

          {(localError || error) && (
            <RecitationErrorNotice
              message={(localError ?? error) as string}
              colors={colors}
              streamsOnly={isHaramReciter(reciterId)}
            />
          )}

          <View style={styles.footerRow}>
            {isTasmi3 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="بدء التسميع"
              disabled={busy}
              onPress={() => {
                setLocalError(null);
                try {
                  onTasmi3(getSelectedScope());
                } catch (validationError) {
                  setLocalError(
                    friendlyError(validationError, 'تحقق من القيم المدخلة.'),
                  );
                }
              }}
              style={({ pressed }) => [
                styles.secondaryConfirmButton,
                { backgroundColor: TASMI3_TINT, borderColor: colors.accent },
                busy && styles.disabled,
                pressed && styles.pressed,
              ]}>
              <Ionicons name="mic" size={17} color={colors.accent} />
              <Text style={[styles.secondaryConfirmLabel, { color: colors.accent }]}>تسميع</Text>
            </Pressable>
            )}

            {!isTasmi3 && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={submit}
              style={({ pressed }) => [
                styles.confirmButton,
                { backgroundColor: colors.primary },
                busy && styles.disabled,
                pressed && styles.pressed,
              ]}>
              {busy ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <View style={styles.confirmContent}>
                  <Ionicons name="play" size={16} color={colors.onPrimary} />
                  <Text style={[styles.confirmLabel, { color: colors.onPrimary }]}>تشغيل</Text>
                </View>
              )}
            </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** The three starting points offered by the long-press play menu. */
export type PlayScopeChoice = 'rest-of-surah' | 'from-page-start' | 'from-surah-start';

type IconName = ComponentProps<typeof Ionicons>['name'];

type PlayMenuProps = {
  visible: boolean;
  colors: Palette;
  /** Surah of the ayah the menu was opened on, shown as the reference. */
  surahName: string;
  ayahNumber: number;
  busy: boolean;
  error: string | null;
  onChoose: (choice: PlayScopeChoice) => void;
  onClose: () => void;
};

/**
 * Small sheet opened by long-pressing the play control. It offers the three
 * starting points for a recitation instead of the full scope dialog, so a
 * reader can start listening from where they are without leaving the page.
 */
export function RecitationPlayMenu({
  visible,
  colors,
  surahName,
  ayahNumber,
  busy,
  error,
  onChoose,
  onClose,
}: PlayMenuProps) {
  const options: { key: PlayScopeChoice; icon: IconName; label: string; hint: string }[] = [
    {
      key: 'rest-of-surah',
      icon: 'play-skip-forward',
      label: 'باقي السورة من هنا',
      hint: 'يبدأ من هذه الآية حتى نهاية السورة',
    },
    {
      key: 'from-page-start',
      icon: 'documents-outline',
      label: 'من أول الصفحة',
      hint: 'يبدأ من أول آية في الصفحة الحالية',
    },
    {
      key: 'from-surah-start',
      icon: 'book-outline',
      label: 'من أول السورة',
      hint: 'يبدأ من الآية الأولى في السورة',
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.dialogOverlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق قائمة التشغيل"
          style={styles.dialogBackdrop}
          onPress={onClose}
        />
        <View
          style={[
            styles.dialog,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}>
          <View style={styles.dialogHeader}>
            <View style={styles.sheetHandle} />
            <View style={styles.headerRow}>
              <Text style={[styles.dialogTitle, { color: colors.text }]}>تشغيل التلاوة</Text>
            </View>
          </View>

          <View style={[styles.ayahReference, { backgroundColor: colors.backgroundSelected }]}>
            <Ionicons name="book-outline" size={14} color={colors.primary} />
            <Text style={[styles.ayahReferenceText, { color: colors.textSecondary }]}>
              {`${surahName} · الآية ${toArabicDigits(ayahNumber)}`}
            </Text>
          </View>

          <View style={styles.optionsList}>
            {options.map((option) => (
              <Pressable
                key={option.key}
                accessibilityRole="button"
                disabled={busy}
                onPress={() => onChoose(option.key)}
                style={({ pressed }) => [
                  styles.playOption,
                  { backgroundColor: colors.background, borderColor: colors.border },
                  busy && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                <View style={[styles.playOptionIcon, { backgroundColor: colors.primary + '15' }]}>
                  <Ionicons name={option.icon} size={20} color={colors.primary} />
                </View>
                <View style={styles.playOptionText}>
                  <Text style={[styles.playOptionLabel, { color: colors.text }]}>{option.label}</Text>
                  <Text style={[styles.playOptionHint, { color: colors.textSecondary }]}>
                    {option.hint}
                  </Text>
                </View>
                <Ionicons name="chevron-back" size={16} color={colors.border} />
              </Pressable>
            ))}
          </View>

          {error && <RecitationErrorNotice message={error} colors={colors} />}
        </View>
      </View>
    </Modal>
  );
}

function parseNumber(value: string): number {
  const normalized = value.replace(/[٠-٩]/g, (digit) =>
    String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)),
  );
  return Number(normalized.trim());
}

/**
 * The reciters readers reach for first. They open every reciter list, while
 * the rest keep the order the source returned so the list stays stable.
 */
const RECITER_LEADER_RANKS: { pattern: RegExp; rank: number }[] = [
  { pattern: /الحصري|الحصرى|husary|hussary|husari/i, rank: 1 },
  { pattern: /عبد ?الباسط|عبدالباسط|abdul ?basit|abdulbasit/i, rank: 2 },
  { pattern: /العفاسي|العفاسى|مشاري|mishary|afasy/i, rank: 3 },
  { pattern: /المنشاوي|المنشاوى|minshawi|minshawy/i, rank: 4 },
  { pattern: /المعيقلي|muaiqly|maher/i, rank: 5 },
  { pattern: /السديس|sudais|sudays/i, rank: 6 },
  { pattern: /الشريم|shuraim/i, rank: 7 },
];

const RECITER_UNRANKED = 99;

/**
 * Reorders the reciters so the well-known ones lead the list. Everyone else
 * keeps the source order, so rows never reshuffle between renders.
 */
export function sortRecitersForDisplay(reciters: QuranReciter[]): QuranReciter[] {
  return reciters
    .map((reciter, index) => {
      const name = getArabicReciterName(reciter);
      const leader = RECITER_LEADER_RANKS.find((entry) => entry.pattern.test(name));
      return { reciter, index, rank: leader ? leader.rank : RECITER_UNRANKED };
    })
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.reciter);
}

/** Gold-flanked rule separating a dialog header from its content. */
function OrnamentDivider({ colors }: { colors: Palette }) {
  return (
    <View style={styles.ornamentRow}>
      <View style={[styles.ornamentLine, { backgroundColor: colors.border }]} />
      <View style={[styles.ornamentDiamond, { backgroundColor: colors.accent }]} />
      <View style={[styles.ornamentLine, { backgroundColor: colors.border }]} />
    </View>
  );
}

function getArabicReciterName(reciter: QuranReciter): string {
  const namesById: Record<number, string> = {
    1: 'عبد الباسط عبد الصمد — مجوّد',
    2: 'عبد الباسط عبد الصمد',
    3: 'عبد الرحمن السديس',
    4: 'أبو بكر الشاطري',
    5: 'هاني الرفاعي',
    6: 'محمود خليل الحصري',
    7: 'مشاري راشد العفاسي',
    9: 'محمد صديق المنشاوي',
    10: 'سعود الشريم',
    12: 'محمود خليل الحصري',
    97: 'ياسر الدوسري',
    161: 'خليفة الطنيجي',
    168: 'محمد صديق المنشاوي — أطفال',
    173: 'مشاري راشد العفاسي — بث مباشر',
    92: 'ياسر الدوسري',
    102: 'ماهر المعيقلي',
  };
  if (namesById[Math.abs(reciter.id)]) {
    return namesById[Math.abs(reciter.id)];
  }
  const name = reciter.name.toLowerCase();
  if (name.includes('abdul basit') || name.includes('abdulbasit')) return 'عبد الباسط عبد الصمد';
  if (name.includes('husary') || name.includes('hussary')) return 'محمود خليل الحصري';
  if (name.includes('minshawi') || name.includes('minshawy')) return 'محمد صديق المنشاوي';
  if (name.includes('mishary')) return 'مشاري راشد العفاسي';
  if (name.includes('sudais')) return 'عبد الرحمن السديس';
  if (name.includes('shuraim')) return 'سعود الشريم';
  if (name.includes('dosari')) return 'ياسر الدوسري';
  if (name.includes('massad') || name.includes('masad')) return 'عبد الرحمن مسعد';
  return reciter.name;
}

function toArabicDigits(value: number): string {
  return String(value).replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

const styles = StyleSheet.create({
  pickerRewayahRow: {
    flexDirection: 'row-reverse',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  riwayaRow: {
    flexDirection: 'row-reverse',
    gap: 8,
    marginBottom: 10,
  },
  riwayaChoice: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  riwayaChoiceText: {
    fontSize: 14,
    fontWeight: '600',
  },
  wrap: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    maxWidth: '100%',
    zIndex: 95,
  },
  topRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  reciterBox: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 2,
    minHeight: 38,
    borderRadius: 19,
    paddingHorizontal: 3,
  },
  reciterArrow: {
    width: 28,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reciterName: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  reciterLabel: {
    fontSize: 13.5,
    fontWeight: '900',
    textAlign: 'center',
  },
  loadingRing: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingRingPhoto: {
    opacity: 0.3,
  },
  loadingRingPercent: {
    position: 'absolute',
    fontSize: 10.5,
    fontWeight: '900',
    textAlign: 'center',
  },
  player: {
    flexDirection: 'column',
    alignSelf: 'stretch',
    minWidth: 0,
    gap: 12,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 12,
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  playerHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 8,
    minHeight: 34,
  },
  playButton: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  playerInfo: {
    minWidth: 0,
    alignSelf: 'stretch',
    alignItems: 'flex-end',
    gap: 2,
  },
  playerTitle: {
    fontSize: 14,
    fontWeight: '900',
    textAlign: 'right',
  },
  playerSubtitle: {
    fontSize: 11.5,
    textAlign: 'right',
    opacity: 0.7,
  },
  playerControls: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    minWidth: 0,
    gap: 0,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rateButton: {
    minWidth: 42,
    height: 38,
    paddingHorizontal: 7,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sleepContent: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 3,
  },
  rateLabel: {
    fontSize: 13,
    fontWeight: '900',
  },
  repeatAnchor: {
    alignSelf: 'flex-start',
  },
  repeatSelect: {
    minHeight: 38,
    minWidth: 104,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    borderRadius: 19,
    paddingHorizontal: 14,
  },
  repeatMenuBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  repeatMenu: {
    position: 'absolute',
    borderRadius: 16,
    borderWidth: 1,
    padding: 6,
    gap: 2,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 14,
  },
  repeatMenuTitle: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 2,
    textAlign: 'right',
  },
  repeatMenuItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 38,
    borderRadius: 19,
    paddingHorizontal: 14,
  },
  ayahRepeatButton: {
    minHeight: 38,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 19,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  ayahRepeatText: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  ayahRepeatTitle: {
    fontSize: 10,
    fontWeight: '700',
  },
  ayahRepeatValue: {
    fontSize: 12,
    fontWeight: '900',
  },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.4 },

  dialogOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
  },
  dialogBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  dialog: {
    width: '100%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingBottom: Platform.OS === 'ios' ? 40 : Spacing.four,
    gap: Spacing.three,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -8 },
    elevation: 20,
  },
  dialogHeader: {
    alignItems: 'center',
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.12)',
  },
  /** Gold handle that tops the redesigned recitation sheets. */
  headerAccent: {
    width: 46,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  dialogSubtitle: {
    fontSize: 12,
    marginTop: 2,
    textAlign: 'right',
  },
  headerRow: {
    width: '100%',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ornamentRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ornamentLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  ornamentDiamond: {
    width: 7,
    height: 7,
    borderRadius: 1,
    transform: [{ rotate: '45deg' }],
  },
  closeCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleGroup: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
  },
  titleIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogTitle: {
    fontSize: 19,
    fontWeight: '900',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'right',
  },
  dialogContent: {
    gap: Spacing.three,
  },
  sectionLabelRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 7,
  },
  sectionBullet: {
    width: 6,
    height: 6,
    borderRadius: 1,
    transform: [{ rotate: '45deg' }],
  },
  segment: {
    flexDirection: 'row-reverse',
    gap: 4,
    padding: 4,
    borderWidth: 1,
    borderRadius: 16,
  },
  segmentItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 12,
  },
  segmentLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  ayahReference: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignSelf: 'center',
  },
  ayahReferenceText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  reciterList: {
    maxHeight: 400,
  },
  reciterListContent: {
    gap: 8,
    paddingBottom: Spacing.two,
  },
  reciterItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  reciterItemLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'right',
  },
  optionsList: {
    gap: 10,
    marginTop: Spacing.one,
  },
  playOption: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1.5,
    borderRadius: 18,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
  },
  playOptionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playOptionText: {
    flex: 1,
    gap: 2,
  },
  playOptionLabel: {
    fontSize: 15.5,
    fontWeight: '800',
    textAlign: 'right',
  },
  playOptionHint: {
    fontSize: 12,
    textAlign: 'right',
    opacity: 0.8,
  },
  chipRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.one,
    paddingBottom: Spacing.one,
  },
  chip: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: 80,
    alignItems: 'center',
  },
  chipLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  reciterChoice: {
    width: 106,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingTop: 12,
    paddingBottom: 14,
    borderRadius: 18,
    borderWidth: 1.5,
  },
  choiceCheck: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reciterChoiceLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  chapterOnlyNotice: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 12,
  },
  chapterOnlyNoticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 19,
    textAlign: 'right',
  },
  inputGroup: {
    gap: Spacing.one,
  },
  scopeList: {
    maxHeight: 220,
  },
  scopeListContent: {
    gap: 7,
    paddingVertical: 2,
  },
  scopeChoice: {
    minHeight: 46,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  scopeChoiceNumber: {
    fontSize: 13,
    fontWeight: '900',
  },
  scopeNumberBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scopeChoiceName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'right',
  },
  scopeUnavailableText: {
    fontSize: 12,
    fontWeight: '700',
  },
  juzGrid: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 7,
  },
  juzChoice: {
    width: '31%',
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    borderWidth: 1,
  },
  juzChoiceLabel: {
    fontSize: 12,
    fontWeight: '800',
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    textAlign: 'right',
    fontSize: 15,
  },
  pageRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
  },
  pageInput: {
    flex: 1,
  },
  rangeDash: {
    fontSize: 13,
    fontWeight: '700',
  },
  hintText: {
    fontSize: 12.5,
    lineHeight: 20,
    textAlign: 'right',
  },
  offlineNotice: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.two,
    borderWidth: 1,
    borderRadius: 12,
  },
  offlineNoticeText: {
    flex: 1,
    gap: 2,
  },
  offlineNoticeTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    textAlign: 'right',
  },
  offlineNoticeBody: {
    fontSize: 12.5,
    lineHeight: 20,
    textAlign: 'right',
  },
  errorText: {
    color: '#B42318',
    fontSize: 12.5,
    lineHeight: 20,
    textAlign: 'right',
  },
  footerRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  confirmButton: {
    flex: 2,
    minHeight: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmContent: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  confirmLabel: {
    fontSize: 15,
    fontWeight: '800',
  },
  secondaryConfirmButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1.5,
    flexDirection: 'row-reverse',
    gap: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryConfirmLabel: {
    fontSize: 14,
    fontWeight: '800',
  },
});
