import { Ionicons } from '@expo/vector-icons';
import type { TooltipRenderProps } from './guideway';
import { useEffect, useMemo, type ComponentProps } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import { useIsDarkTheme, useTheme } from '@/hooks/use-theme';

import { STEP_META } from './tour-chapters';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** How far a finger travels before a drag counts as a step swipe. */
const SWIPE_DISTANCE = 34;

/**
 * The tour's own tooltip: a small emerald card with a gold mihrab line on top,
 * Arabic numerals for the count, and swipe as well as buttons. Every step
 * re-mounts it (Guideway keys the tooltip by step id), so the card animates in
 * each time instead of jumping.
 */
export function TourTooltip({
  step,
  stepIndex,
  totalSteps,
  isFirst,
  isLast,
  next,
  back,
  skip,
}: TooltipRenderProps) {
  const colors = useTheme();
  const dark = useIsDarkTheme();
  const meta = STEP_META[step.id];
  const enter = useSharedValue(0);

  useEffect(() => {
    enter.value = withTiming(1, { duration: 260 });
  }, [enter]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [
      { translateY: (1 - enter.value) * 12 },
      { scale: 0.97 + enter.value * 0.03 },
    ],
  }));

  // A drag is a step, the same way the Mushaf page turns: right to left moves
  // forward, left to right goes back.
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > SWIPE_DISTANCE && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dx < -SWIPE_DISTANCE) {
            next();
            return;
          }
          if (gesture.dx > SWIPE_DISTANCE && !isFirst) {
            back();
          }
        },
      }),
    [back, isFirst, next],
  );

  const gold = dark ? '#E3B75E' : '#C9973C';
  const cardBackground = dark ? colors.backgroundElement : colors.surface;

  return (
    <Animated.View style={[cardStyle, { width: 336 }]} {...swipe.panHandlers}>
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackground, borderColor: `${gold}66` },
        ]}>
        {/* The mihrab line: a single soft arch over the card, no ornament. */}
        <View style={[styles.arch, { borderColor: `${gold}59` }]} />

        <View style={styles.headRow}>
          <View style={[styles.chip, { borderColor: `${gold}80`, backgroundColor: `${gold}1F` }]}>
            <Ionicons name={((meta?.icon ?? 'sparkles') as IconName)} size={17} color={gold} />
          </View>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
            {step.title}
          </Text>
          <Text style={[styles.counter, { color: colors.textSecondary }]}>
            {toArabicNumbers(stepIndex + 1)} / {toArabicNumbers(totalSteps)}
          </Text>
        </View>

        {typeof step.body === 'string' ? (
          <Text style={[styles.body, { color: colors.textSecondary }]}>{step.body}</Text>
        ) : (
          step.body ?? null
        )}

        {meta?.hint ? (
          <View style={[styles.hint, { backgroundColor: `${gold}14`, borderColor: `${gold}40` }]}>
            <Ionicons name="hand-left-outline" size={13} color={gold} />
            <Text style={[styles.hintText, { color: gold }]}>{meta.hint}</Text>
          </View>
        ) : null}

        <View style={styles.dotsRow}>
          {Array.from({ length: totalSteps }, (_unused, index) => (
            <View
              key={index}
              style={[
                styles.dot,
                index === stepIndex
                  ? { backgroundColor: gold, width: 18 }
                  : { backgroundColor: `${colors.textSecondary}3D` },
              ]}
            />
          ))}
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isLast ? 'إنهاء الجولة' : 'التالي'}
            onPress={next}
            style={({ pressed }) => [
              styles.primary,
              { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
            ]}>
            <Text style={[styles.primaryText, { color: colors.onPrimary }]}>
              {isLast ? 'خلصنا' : 'التالي'}
            </Text>
            <Ionicons
              name={isLast ? 'checkmark' : 'chevron-back'}
              size={15}
              color={colors.onPrimary}
            />
          </Pressable>

          {!isFirst ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="السابق"
              hitSlop={8}
              onPress={back}
              style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.7 }]}>
              <Text style={[styles.ghostText, { color: colors.text }]}>السابق</Text>
            </Pressable>
          ) : null}

          <View style={styles.spacer} />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تخطي الجولة"
            hitSlop={10}
            onPress={skip}
            style={({ pressed }) => [pressed && { opacity: 0.7 }]}>
            <Text style={[styles.skipText, { color: colors.textSecondary }]}>تخطي</Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
    shadowColor: '#04120C',
    shadowOpacity: 0.28,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 14,
    overflow: 'hidden',
  },
  arch: {
    position: 'absolute',
    top: -26,
    alignSelf: 'center',
    width: 132,
    height: 52,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderTopLeftRadius: 66,
    borderTopRightRadius: 66,
  },
  headRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  chip: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: TypeScale.title,
    fontWeight: '900',
    textAlign: 'right',
  },
  counter: {
    fontSize: TypeScale.micro,
    fontWeight: '700',
  },
  body: {
    fontSize: TypeScale.body,
    lineHeight: 22,
    textAlign: 'right',
  },
  hint: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  hintText: {
    fontSize: TypeScale.caption,
    fontWeight: '700',
  },
  dotsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  dot: {
    height: 5,
    width: 5,
    borderRadius: 3,
  },
  actionsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    marginTop: 6,
  },
  primary: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: Radius.pill,
  },
  primaryText: {
    fontSize: TypeScale.label,
    fontWeight: '900',
  },
  ghost: {
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  ghostText: {
    fontSize: TypeScale.label,
    fontWeight: '800',
  },
  spacer: {
    flex: 1,
  },
  skipText: {
    fontSize: TypeScale.caption,
    fontWeight: '700',
  },
});
