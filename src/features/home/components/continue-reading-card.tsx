import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { GlassSurface } from '@/components/ui/glass-surface';
import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import {
  orderForPager,
  type ReadingPositionEntry,
} from '@/features/reader/services/reading-progress';
import { useIsDarkTheme, useTheme } from '@/hooks/use-theme';

/** How long the card takes to settle on the next place after a drag. */
const SNAP_DURATION_MS = 220;
const DOT_SIZE = 6;
const DOT_GAP = 5;
/** A card is the 52 icon plus the surface's own 16 of padding on each side. */
const FALLBACK_CARD_HEIGHT = 84;

type ContinueReadingCardProps = {
  /** Places the reader stopped at, newest first. The card swipes through them. */
  positions: ReadingPositionEntry[];
  surahNameByNumber: Map<number, string>;
  loading?: boolean;
  onTogglePin?: (surahNumber: number) => void;
};

/**
 * The home focal point: a deep emerald glass slab that takes the reader back to
 * where they stopped. It carries the last few places, one per swipe: dragging
 * to the left brings a newer place and dragging to the right an older one, the
 * way the Arabic page runs. A pinned place keeps the landing card for itself.
 */
export function ContinueReadingCard({
  positions,
  surahNameByNumber,
  loading = false,
  onTogglePin,
}: ContinueReadingCardProps) {
  const router = useRouter();

  const items = useMemo(
    () => orderForPager(positions).filter((entry) => surahNameByNumber.has(entry.surahNumber)),
    [positions, surahNameByNumber],
  );
  // Identifies the list as it stands. Pinning a place or arriving at a new one
  // rebuilds the card, so it lands on the place that now belongs in front.
  const listSignature = items
    .map((entry) => `${entry.surahNumber}:${entry.pinned ? 1 : 0}`)
    .join('|');

  const openEntry = useCallback(
    (entry: ReadingPositionEntry) => {
      router.push({
        pathname: '/reader',
        params: {
          surahNumber: String(entry.surahNumber),
          ayahNumber: String(entry.ayahNumber),
        },
      });
    },
    [router],
  );

  if (loading) {
    return <CardBody loading onPress={() => router.push('/reader')} />;
  }

  if (items.length === 0) {
    return <CardBody onPress={() => router.push('/reader')} />;
  }

  return (
    <ReadingPositionPager
      key={listSignature}
      items={items}
      surahNameByNumber={surahNameByNumber}
      onOpen={openEntry}
      onTogglePin={onTogglePin}
    />
  );
}

type ReadingPositionPagerProps = {
  /** Oldest place first, so a drag to the left moves towards the newest one. */
  items: ReadingPositionEntry[];
  surahNameByNumber: Map<number, string>;
  onOpen: (entry: ReadingPositionEntry) => void;
  onTogglePin?: (surahNumber: number) => void;
};

function ReadingPositionPager({
  items,
  surahNameByNumber,
  onOpen,
  onTogglePin,
}: ReadingPositionPagerProps) {
  const isDark = useIsDarkTheme();
  const colors = useTheme();
  const { width: windowWidth } = useWindowDimensions();

  // The list sits inside the home padding, so this is the width the card will
  // have before it has been measured. It only has to hold for the first frame.
  const fallbackWidth = Math.max(windowWidth - Spacing.three * 2, 1);
  const landingIndex = Math.max(items.length - 1, 0);

  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [cardHeight, setCardHeight] = useState(FALLBACK_CARD_HEIGHT);
  const [index, setIndex] = useState(landingIndex);
  const [dot, setDot] = useState(landingIndex);

  const pageWidth = measuredWidth > 0 ? measuredWidth : fallbackWidth;

  const offset = useSharedValue(-landingIndex * fallbackWidth);
  const startOffset = useSharedValue(0);
  const pageWidthSV = useSharedValue(fallbackWidth);
  const countSV = useSharedValue(items.length);

  const commit = useCallback((next: number) => {
    setIndex(next);
    setDot(next);
  }, []);

  // The dots move with the finger: the page nearest the drag lights up before
  // the card settles on it.
  useAnimatedReaction(
    () => {
      const width = Math.max(pageWidthSV.value, 1);
      const nearest = Math.round(-offset.value / width);
      return Math.min(Math.max(nearest, 0), Math.max(countSV.value - 1, 0));
    },
    (nearest) => {
      runOnJS(setDot)(nearest);
    },
    [],
  );

  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-18, 18])
    .onBegin(() => {
      'worklet';
      startOffset.value = offset.value;
    })
    .onUpdate((event) => {
      'worklet';
      const width = Math.max(pageWidthSV.value, 1);
      offset.value = rubberBand(
        startOffset.value + event.translationX,
        -Math.max(countSV.value - 1, 0) * width,
        0,
      );
    })
    .onEnd((event) => {
      'worklet';
      const width = Math.max(pageWidthSV.value, 1);
      // The throw counts too, so a short flick still reaches the next place.
      const projected = startOffset.value + event.translationX + event.velocityX * 0.18;
      const nearest = Math.round(-projected / width);
      const next = Math.min(Math.max(nearest, 0), Math.max(countSV.value - 1, 0));
      offset.value = withTiming(-next * width, { duration: SNAP_DURATION_MS });
      runOnJS(commit)(next);
    });

  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }));

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const width = Math.round(event.nativeEvent.layout.width);
      if (width <= 0) {
        return;
      }
      // A turn of the phone re-lays the track out on the page that is showing.
      layOutTrack(offset, pageWidthSV, width, index);
      setMeasuredWidth((current) => (current === width ? current : width));
    },
    [index, offset, pageWidthSV],
  );

  return (
    <View>
      <View
        style={[
          styles.clip,
          {
            height: cardHeight,
            // The shadow needs a surface of its own on Android, and it has to
            // follow the emerald card rather than the page behind it.
            backgroundColor: isDark ? '#0B4030' : '#0D6048',
            shadowColor: isDark ? '#000000' : '#03150F',
            shadowOpacity: isDark ? 0.4 : 0.2,
          },
        ]}
        onLayout={handleLayout}>
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.track, trackStyle]}>
            {items.map((entry, position) => (
              <View
                key={entry.surahNumber}
                style={[styles.slot, { width: pageWidth, left: position * pageWidth }]}
                onLayout={(event: LayoutChangeEvent) => {
                  const next = Math.round(event.nativeEvent.layout.height);
                  if (next > 0) {
                    setCardHeight((current) => (current === next ? current : next));
                  }
                }}>
                <CardBody
                  entry={entry}
                  surahName={surahNameByNumber.get(entry.surahNumber) ?? ''}
                  onPress={() => onOpen(entry)}
                  onTogglePin={onTogglePin}
                />
              </View>
            ))}
          </Animated.View>
        </GestureDetector>
      </View>

      {items.length > 1 && (
        <View pointerEvents="none" style={styles.dotsRow}>
          <View
            style={[
              styles.dotsTrack,
              { width: items.length * DOT_SIZE + (items.length - 1) * DOT_GAP },
            ]}>
            {items.map((entry, position) => (
              <View
                key={entry.surahNumber}
                style={[
                  styles.dot,
                  {
                    left: position * (DOT_SIZE + DOT_GAP),
                    backgroundColor:
                      position === dot ? colors.accent : `${colors.accent}59`,
                  },
                ]}
              />
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

type CardBodyProps = {
  entry?: ReadingPositionEntry;
  surahName?: string;
  loading?: boolean;
  onPress: () => void;
  onTogglePin?: (surahNumber: number) => void;
};

/** One card: the place it shows, the pin that holds it, and the way back in. */
function CardBody({ entry, surahName, loading = false, onPress, onTogglePin }: CardBodyProps) {
  const hasPosition = Boolean(entry && surahName);
  const pinned = entry?.pinned ?? false;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        hasPosition && entry && surahName
          ? `متابعة القراءة من سورة ${surahName} الآية ${toArabicNumbers(entry.ayahNumber)}`
          : 'ابدأ القراءة من سورة الفاتحة'
      }
      onPress={onPress}
      style={({ pressed }) => (pressed ? styles.pressed : undefined)}>
      <GlassSurface variant="emerald" radius={Radius.xl} contentStyle={styles.content}>
        <View pointerEvents="none" style={styles.ornament} />
        <View pointerEvents="none" style={styles.glow} />

        <View style={styles.row}>
          <View style={styles.iconWrap}>
            <Ionicons name={hasPosition ? 'book' : 'book-outline'} size={24} color="#F3D28C" />
          </View>

          <View style={styles.copy}>
            <View style={styles.eyebrowRow}>
              <Text style={styles.eyebrow}>{hasPosition ? 'متابعة القراءة' : 'ابدأ رحلتك'}</Text>
              {hasPosition && entry && onTogglePin ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    pinned ? 'إزالة تثبيت هذا الموضع' : 'تثبيت هذا الموضع على الكارت'
                  }
                  hitSlop={10}
                  onPress={() => onTogglePin(entry.surahNumber)}
                  style={styles.pin}>
                  <MaterialCommunityIcons
                    name={pinned ? 'pin' : 'pin-outline'}
                    size={14}
                    color={pinned ? '#F3D28C' : 'rgba(232,199,127,0.55)'}
                  />
                </Pressable>
              ) : null}
            </View>
            <Text style={styles.title} numberOfLines={1}>
              {loading
                ? 'جارٍ التحقق…'
                : hasPosition && entry && surahName
                  ? `سورة ${surahName}`
                  : 'سورة الفاتحة'}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {loading
                ? 'نستعيد موضعك الأخير'
                : hasPosition && entry
                  ? `الآية ${toArabicNumbers(entry.ayahNumber)} · من حيث توقفت`
                  : 'ابدأ قراءتك الأولى اليوم'}
            </Text>
          </View>

          <View style={styles.cta}>
            <Ionicons name={hasPosition ? 'play' : 'arrow-back'} size={16} color="#0B382D" />
            <Text style={styles.ctaText}>{hasPosition ? 'متابعة' : 'ابدأ'}</Text>
          </View>
        </View>
      </GlassSurface>
    </Pressable>
  );
}

/**
 * Puts the track back on the page that is showing after the card has been laid
 * out again, so a turn of the phone does not slide the reader to a neighbour.
 */
function layOutTrack(
  offset: SharedValue<number>,
  pageWidth: SharedValue<number>,
  width: number,
  index: number,
): void {
  'worklet';
  pageWidth.value = width;
  offset.value = -index * width;
}

/** Damped overshoot, so the card leans at either end instead of stopping dead. */
function rubberBand(value: number, min: number, max: number): number {
  'worklet';
  if (value > max) {
    return max + (value - max) * 0.28;
  }
  if (value < min) {
    return min + (value - min) * 0.28;
  }
  return value;
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
    borderRadius: Radius.xl,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 20,
    elevation: 8,
  },
  track: {
    flex: 1,
  },
  slot: {
    position: 'absolute',
    top: 0,
  },
  dotsRow: {
    alignItems: 'center',
    paddingTop: Spacing.one,
  },
  dotsTrack: {
    height: DOT_SIZE,
  },
  dot: {
    position: 'absolute',
    top: 0,
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
  },
  content: {
    padding: Spacing.three,
    overflow: 'hidden',
  },
  pressed: {
    transform: [{ scale: 0.985 }],
  },
  ornament: {
    position: 'absolute',
    top: -46,
    left: -30,
    width: 128,
    height: 128,
    borderWidth: 1,
    borderColor: 'rgba(216,181,109,0.16)',
    borderRadius: 34,
    transform: [{ rotate: '45deg' }],
  },
  glow: {
    position: 'absolute',
    top: -70,
    right: -40,
    width: 190,
    height: 190,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(46,140,104,0.24)',
  },
  row: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.three,
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(216,181,109,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(216,181,109,0.4)',
  },
  copy: {
    flex: 1,
    gap: 1,
    alignItems: 'flex-end',
  },
  eyebrowRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  eyebrow: {
    fontSize: TypeScale.micro,
    fontWeight: '800',
    color: '#E8C77F',
    letterSpacing: 0.4,
  },
  pin: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: TypeScale.display,
    fontWeight: '900',
    color: '#FFF9EA',
    textAlign: 'right',
  },
  subtitle: {
    fontSize: TypeScale.caption,
    color: 'rgba(239,248,243,0.7)',
    textAlign: 'right',
  },
  cta: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: Radius.pill,
    backgroundColor: '#E8C77F',
  },
  ctaText: {
    fontSize: TypeScale.label,
    fontWeight: '900',
    color: '#0B382D',
  },
});
