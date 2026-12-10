import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Link } from 'expo-router';
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { useCallback, useRef, type ReactNode, type RefObject } from 'react';
import {
  Animated as RNAnimated,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type FlatList,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { useTourAnchor } from '@/features/onboarding';
import { useAmbientLoop } from '@/hooks/use-ambient-loop';
import { StreakBrandMark, streakPhrase, useStreakMoment } from '@/features/home/components/streak-brand-mark';
import type { SearchAnchor } from '@/features/home/components/home-search-results';

const GRAIN_SOURCE = require('../../../../assets/images/glass-grain.png');
const HERO_IMAGE = require('../../../../assets/images/quran-hero.png');

/** Visual height of the hero band, on top of which the status-bar inset is added. */
const HERO_HEIGHT = 232;
/** How far the search bar hangs below the header's lower edge. */
const SEARCH_OVERHANG = 24;

/** Light foreground colours that sit on the dark glass search bar. */
const SEARCH_TEXT_COLOR = '#FFF9EA';
const SEARCH_PLACEHOLDER_COLOR = 'rgba(239,248,243,0.55)';
const SEARCH_ICON_COLOR = '#E8C77F';

type HomeHeroProps = {
  searchValue: string;
  onSearchChange: (value: string) => void;
  onSearchAnchorChange: (anchor: SearchAnchor) => void;
  /** Days in a row; above zero, a flame badge now and then replaces the app icon. */
  streak?: number;
  /** Shown inside the header under the brand row, e.g. the continue-reading card. */
  children?: ReactNode;
  /**
   * The list the header scrolls in. The tour needs it for the streak and settings
   * anchors: without it, once a later step has scrolled the page down, those two
   * are above the fold and the tour can only point at empty space.
   */
  scrollRef?: RefObject<ScrollViewInstance | FlatList<unknown> | null>;
};

/**
 * The home header: the Qur'an hero photograph in a rounded, gold-rimmed frame
 * with a grain layer, carrying the greeting, settings entry and the app-wide
 * search on a frosted glass bar.
 */
export function HomeHero({
  searchValue,
  onSearchChange,
  onSearchAnchorChange,
  streak = 0,
  scrollRef,
  children,
}: HomeHeroProps) {
  const streakShow = useStreakMoment(streak);
  const insets = useSafeAreaInsets();
  const searchContainerRef = useRef<ViewInstance>(null);
  // The intro tour points at the search bar itself, so the step highlights the
  // one field it is talking about rather than the whole header.
  const searchAnchor = useTourAnchor('home-search');
  const streakAnchor = useTourAnchor('home-streak', { scrollRef });
  const settingsAnchor = useTourAnchor('home-settings', { scrollRef });
  /** Last anchor reported upward, so unchanged measurements are dropped. */
  const anchorRef = useRef<SearchAnchor | null>(null);
  // A slow drift pans and zooms the photograph without ever stealing focus from
  // the search bar that sits on top of it.
  const drift = useAmbientLoop(16_000);
  // A soft light breathes over the frame, so the photograph reads as lit rather
  // than merely nudged. It stays in place, so nothing travels as a rectangle.
  const light = useAmbientLoop(6_200, 800);

  const imageStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: interpolate(drift.value, [0, 1], [1.06, 1.18]) },
      { translateX: interpolate(drift.value, [0, 1], [-10, 10]) },
      { translateY: interpolate(drift.value, [0, 1], [6, -6]) },
    ],
  }));

  const lightStyle = useAnimatedStyle(() => ({
    opacity: interpolate(light.value, [0, 1], [0.04, 0.16]),
  }));

  const measureSearchAnchor = useCallback(() => {
    searchContainerRef.current?.measureInWindow((x, y, width, height) => {
      // Typing re-measures the bar, but its window position only changes when
      // the layout does; reporting an unchanged anchor re-rendered the whole
      // screen on every keystroke for nothing.
      const previous = anchorRef.current;
      if (
        previous !== null &&
        previous.x === x &&
        previous.y === y &&
        previous.width === width &&
        previous.height === height
      ) {
        return;
      }
      const anchor = { x, y, width, height };
      anchorRef.current = anchor;
      onSearchAnchorChange(anchor);
    });
  }, [onSearchAnchorChange]);
  const handleSearchLayout = useCallback((_event: LayoutChangeEvent) => {
    requestAnimationFrame(measureSearchAnchor);
  }, [measureSearchAnchor]);

  return (
    <View style={[styles.shell, { height: HERO_HEIGHT + insets.top }]}>
      <View style={styles.frame}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, imageStyle]}>
          <Image source={HERO_IMAGE} style={StyleSheet.absoluteFill} contentFit="cover" transition={600} />
        </Animated.View>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.imageScrim]} />
        <Image
          source={GRAIN_SOURCE}
          resizeMode="repeat"
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.grain]}
        />
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.lightVeil, lightStyle]}
        />
      </View>

      <View style={[styles.content, { paddingTop: insets.top + Spacing.three }]}>
        <View style={styles.topRow}>
          <View ref={streakAnchor} style={styles.identity}>
            <View style={styles.brandMark}>
              <StreakBrandMark streak={streak} show={streakShow}>
                <Image
                  source={require('../../../../assets/images/icon.png')}
                  contentFit="contain"
                  style={styles.brandMarkImage}
                  accessibilityLabel="شعار مصحف"
                />
              </StreakBrandMark>
            </View>
            <View style={styles.brandCopy}>
              <RNAnimated.Text
                style={[
                  styles.title,
                  {
                    transform: [
                      { translateX: streakShow.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) },
                      { scale: streakShow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.16] }) },
                    ],
                  },
                ]}>
                مصحف
              </RNAnimated.Text>
              <View>
                <RNAnimated.Text
                  style={[
                    styles.subtitle,
                    {
                      opacity: streakShow.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }),
                      transform: [
                        { translateY: streakShow.interpolate({ inputRange: [0, 1], outputRange: [0, -10], extrapolate: 'clamp' }) },
                      ],
                    },
                  ]}>
                  اقرأ القرآن وتدبّر آياته
                </RNAnimated.Text>
                {streak > 0 ? (
                  <RNAnimated.Text
                    numberOfLines={1}
                    style={[
                      styles.subtitle,
                      styles.streakSubtitle,
                      {
                        opacity: streakShow.interpolate({ inputRange: [0.2, 0.8], outputRange: [0, 1], extrapolate: 'clamp' }),
                        transform: [
                          { translateY: streakShow.interpolate({ inputRange: [0, 1], outputRange: [12, 0], extrapolate: 'clamp' }) },
                          { scale: streakShow.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1], extrapolate: 'clamp' }) },
                        ],
                      },
                    ]}>
                    {streakPhrase(streak)}
                  </RNAnimated.Text>
                ) : null}
              </View>
            </View>
          </View>

          {/* The anchor sits on a plain View: <Link asChild> hands its own ref to
              the child, which would leave this one empty and the step with nothing
              to point at. */}
          <View ref={settingsAnchor} collapsable={false}>
            <Link href="/settings" asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="الإعدادات"
                style={({ pressed }) => [styles.settingsButton, pressed && styles.pressed]}>
                <Ionicons name="settings-outline" size={22} color="#FFF" />
              </Pressable>
            </Link>
          </View>
        </View>

        {children}

        <View ref={searchAnchor} collapsable={false} style={styles.searchEntry}>
          <View
            ref={searchContainerRef}
            onLayout={handleSearchLayout}
            collapsable={false}
            style={styles.searchBar}>
            <Ionicons name="search" size={19} color={SEARCH_ICON_COLOR} style={styles.searchIcon} />
            <TextInput
              accessibilityLabel="ابحث باسم السورة أو آية أو كلمة من القرآن"
              placeholder="ابحث باسم السورة أو آية أو كلمة..."
              placeholderTextColor={SEARCH_PLACEHOLDER_COLOR}
              value={searchValue}
              onChangeText={(value) => {
                onSearchChange(value);
                measureSearchAnchor();
              }}
              onFocus={measureSearchAnchor}
              style={[styles.searchInput, { color: SEARCH_TEXT_COLOR }]}
              textAlign="right"
              returnKeyType="search"
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    marginHorizontal: -Spacing.three,
    marginBottom: SEARCH_OVERHANG,
    zIndex: 1000,
    elevation: 1000,
  },
  frame: {
    ...StyleSheet.absoluteFill,
    borderBottomLeftRadius: Radius.xl,
    borderBottomRightRadius: Radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(216,181,109,0.5)',
  },
  imageScrim: {
    backgroundColor: 'rgba(4,26,20,0.5)',
  },
  grain: {
    opacity: 0.22,
  },
  lightVeil: {
    backgroundColor: '#FFF6E2',
  },
  content: {
    flex: 1,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five + Spacing.two,
    justifyContent: 'space-between',
    gap: Spacing.three,
    zIndex: 1,
  },
  topRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  identity: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    flexShrink: 1,
  },
  brandMark: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(227,183,94,0.5)',
  },
  brandMarkImage: {
    width: 40,
    height: 40,
    borderRadius: 12,
  },
  brandCopy: {
    flexShrink: 1,
    gap: 2,
  },
  title: {
    fontSize: TypeScale.hero + 2,
    fontWeight: '900',
    color: '#FFF',
    textAlign: 'right',
    letterSpacing: 0.2,
  },
  subtitle: {
    fontSize: TypeScale.caption,
    color: 'rgba(255,255,255,0.82)',
    textAlign: 'right',
  },
  streakSubtitle: {
    position: 'absolute',
    top: 0,
    right: 0,
    color: '#F3D28C',
    fontWeight: '800',
  },
  settingsButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
    transform: [{ scale: 0.96 }],
  },
  searchEntry: {
    position: 'absolute',
    start: Spacing.three,
    end: Spacing.three,
    bottom: -SEARCH_OVERHANG,
  },
  searchBar: {
    height: 48,
    borderRadius: Radius.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    backgroundColor: '#0B382D',
    borderWidth: 1,
    borderColor: 'rgba(216,181,109,0.35)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 6,
  },
  searchIcon: {
    marginLeft: Spacing.two,
  },
  searchInput: {
    flex: 1,
    fontSize: TypeScale.body,
    fontWeight: '600',
  },
});
