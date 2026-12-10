import { usePathname } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { TourProvider, useTour, useTourTarget } from 'guideway';
import { useEffect, useMemo, type ReactNode, type RefObject } from 'react';
import type { FlatList, ScrollView, ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useIsDarkTheme, useTheme } from '@/hooks/use-theme';

import {
  CHAPTER_ROUTE,
  chapterOfTour,
  useJourney,
  type ChapterId,
} from './journey';
import { TOURS, TOUR_ID } from './tour-chapters';
import { setTourDatabase } from './tour-progress';
import { TourTooltip } from './tour-tooltip';

/**
 * Wraps the whole app in Guideway's tour host: one provider, so a chapter can
 * be started from any screen and the spotlight layer always sits above the
 * screen it points at.
 */
export function OnboardingTourProvider({
  database,
  children,
}: {
  database: SQLiteDatabase;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const colors = useTheme();
  const dark = useIsDarkTheme();

  useEffect(() => {
    setTourDatabase(database);
    void useJourney.getState().hydrate();
    return () => setTourDatabase(null);
  }, [database]);

  const theme = useMemo(
    () => ({
      // A deep emerald scrim reads as part of the app rather than a blackout.
      overlayColor: dark ? 'rgba(2,10,7,0.86)' : 'rgba(4,24,17,0.82)',
      accent: colors.primary,
      tooltip: { maxWidth: 352, backgroundColor: 'transparent', padding: 0 },
      labels: { next: 'التالي', back: 'السابق', skip: 'تخطي', done: 'خلصنا' },
    }),
    [colors.primary, dark],
  );

  return (
    <TourProvider
      tours={TOURS}
      theme={theme}
      colorScheme={dark ? 'dark' : 'light'}
      tooltipComponent={TourTooltip}
      insets={insets}
      // The spotlight hole stays tappable, so a step can say "try it" and he
      // really uses the element instead of watching a slideshow.
      allowTargetInteraction
      overlayTapBehavior="next"
    >
      {children}
      <TourScreenGuard />
    </TourProvider>
  );
}

/**
 * If he taps through the spotlight and lands on another screen, the chapter he
 * was in no longer has anything to point at, so it ends quietly instead of
 * leaving a scrim over a screen it does not belong to.
 */
function TourScreenGuard() {
  const pathname = usePathname();
  const { activeTourId, isActive, stop } = useTour();

  useEffect(() => {
    if (!isActive) {
      return;
    }
    const chapter = chapterOfTour(activeTourId);
    if (!chapter) {
      return;
    }
    if (pathname !== CHAPTER_ROUTE[chapter]) {
      stop();
    }
  }, [activeTourId, isActive, pathname, stop]);

  return null;
}

/**
 * Starts a chapter once its screen has settled, and only if that chapter is the
 * one the journey is waiting on.
 */
/** A hand-over older than this is not acted on: he has moved on. */
const PENDING_MAX_AGE_MS = 30 * 60 * 1000;

export function useChapterAutoStart(chapter: ChapterId, ready = true): void {
  const { start, isActive } = useTour();
  const pending = useJourney((state) => state.pending);
  const pendingAt = useJourney((state) => state.pendingAt);

  useEffect(() => {
    if (!ready || pending !== chapter || isActive) {
      return;
    }
    if (pendingAt !== null && Date.now() - pendingAt > PENDING_MAX_AGE_MS) {
      useJourney.setState({ pending: null, pendingAt: null });
      return;
    }
    // The targets register on mount; a beat after that the screen is measured
    // correctly, including the first frame of a FlatList header.
    const timer = setTimeout(() => {
      useJourney.getState().consume();
      start(TOUR_ID[chapter]);
    }, 650);
    return () => clearTimeout(timer);
  }, [chapter, isActive, pending, pendingAt, ready, start]);
}

/**
 * The id of the step on screen right now, or null when no chapter is running.
 * A screen that has to change its own state for a step (the reader opening the
 * word menu) watches this instead of guessing from timers.
 */
export function useTourStepId(): string | null {
  const { currentStep, isActive } = useTour();
  return isActive ? (currentStep?.id ?? null) : null;
}

/**
 * The ref for a view a step should point at. Screens attach it directly, so the
 * tour never has to keep a second copy of the node.
 */
export function useTourAnchor<T = ViewInstance>(
  id: string,
  options: { scrollRef?: RefObject<ScrollView | FlatList<unknown> | null> } = {},
): RefObject<T | null> {
  return useTourTarget(id, options) as unknown as RefObject<T | null>;
}
