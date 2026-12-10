import { usePathname, useRouter } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  TourProvider,
  getTourStatus,
  startTour,
  stopTour,
  subscribeTourStatus,
  useTour,
  useTourTarget,
} from './guideway';
import { useEffect, useMemo, type ReactNode, type RefObject } from 'react';
import type { FlatList, ScrollViewInstance, ViewInstance } from 'react-native';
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
      // Only the tooltip's safe-area margins use these; the spotlight hole is
      // placed from the raw measured rect (see guideway/TourProvider.tsx).
      insets={insets}
      // The spotlight hole stays tappable, so a step can say "try it" and he
      // really uses the element instead of watching a slideshow.
      allowTargetInteraction
      overlayTapBehavior="next"
    >
      {children}
      <TourScreenGuard />
      <JourneyNavigator />
    </TourProvider>
  );
}

/**
 * If he taps through the spotlight and lands on another screen, the chapter he
 * was in no longer has anything to point at, so it pauses instead of leaving a
 * scrim over a screen it does not belong to. The step he reached is remembered,
 * and the chapter picks up there when he comes back.
 */
function TourScreenGuard() {
  const pathname = usePathname();

  useEffect(() => {
    const check = () => {
      const { isActive, activeTourId, stepIndex } = getTourStatus();
      if (!isActive) {
        return;
      }
      const chapter = chapterOfTour(activeTourId);
      if (!chapter || pathname === CHAPTER_ROUTE[chapter]) {
        return;
      }
      const journey = useJourney.getState();
      // A hand-over to the next chapter is already waiting for its screen: the
      // pathname is changing because the journey asked it to, not because he
      // walked out, so the chapter he just finished must not be re-armed.
      if (journey.pending && journey.pending !== chapter) {
        return;
      }
      // Leaving the chapter's screen is a pause, not a finish. The step he had
      // reached is remembered, so coming back resumes the chapter there and the
      // journey is not counted as done.
      journey.interrupt(chapter, Math.max(0, stepIndex));
      stopTour();
    };
    return subscribeTourStatus(check);
  }, [pathname]);

  return null;
}

/**
 * Opens the screen a finished chapter hands over to.
 *
 * It waits for the tour to be idle first: pushing a route while the old tour is
 * still active is what left the journey stuck on the home screen.
 */
function JourneyNavigator() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const go = () => {
      const { pending, navigate } = useJourney.getState();
      if (!pending || !navigate || getTourStatus().isActive) {
        return;
      }
      const route = CHAPTER_ROUTE[pending];
      if (pathname === route) {
        useJourney.getState().clearNavigate();
        return;
      }
      // One frame clear of the tooltip's exit, then go.
      setTimeout(() => {
        useJourney.getState().clearNavigate();
        router.push(route as never);
      }, 80);
    };
    go();
    const unsubscribe = subscribeTourStatus(go);
    const unsubscribeJourney = useJourney.subscribe(go);
    return () => {
      unsubscribe();
      unsubscribeJourney();
    };
  }, [pathname, router]);

  return null;
}

/**
 * Starts a chapter once its screen has settled, and only if that chapter is the
 * one the journey is waiting on.
 */
/** A hand-over older than this is not acted on: he has moved on. */
const PENDING_MAX_AGE_MS = 30 * 60 * 1000;

export function useChapterAutoStart(chapter: ChapterId, ready = true): void {
  useEffect(() => {
    if (!ready) {
      return;
    }
    const attempt = () => {
      if (getTourStatus().isActive) {
        return;
      }
      const journey = useJourney.getState();
      if (journey.pending !== chapter) {
        return;
      }
      const resuming = journey.current === chapter;
      // A hand-over from the previous chapter goes stale; an interrupted chapter
      // does not, because he may come back to its screen much later.
      if (
        !resuming &&
        journey.pendingAt !== null &&
        Date.now() - journey.pendingAt > PENDING_MAX_AGE_MS
      ) {
        useJourney.setState({ pending: null, pendingAt: null });
        return;
      }
      const fromIndex = resuming ? journey.currentStep : 0;
      journey.consume();
      startTour(TOUR_ID[chapter], { fromIndex });
    };
    // The targets register on mount. The spotlight waits for a rect that holds
    // still, so this only needs to clear the screen's own entrance animation.
    const timer = setTimeout(attempt, 320);
    const unsubscribeTour = subscribeTourStatus(attempt);
    const unsubscribeJourney = useJourney.subscribe(attempt);
    return () => {
      clearTimeout(timer);
      unsubscribeTour();
      unsubscribeJourney();
    };
  }, [chapter, ready]);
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
  options: { scrollRef?: RefObject<ScrollViewInstance | FlatList<unknown> | null> } = {},
): RefObject<T | null> {
  return useTourTarget(id, options) as unknown as RefObject<T | null>;
}
