import { usePathname, useRouter, useFocusEffect } from 'expo-router';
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
import { useCallback, useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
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
    // Also check now, not only when the tour next moves: a chapter left running
    // on the screen he just walked away from stays active otherwise, and an
    // active tour is what stops the next screen from arming its own chapter.
    const unsubscribe = subscribeTourStatus(check);
    check();
    return unsubscribe;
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
  /** The route this navigator is already opening, so one hand-over opens one screen. */
  const opening = useRef<string | null>(null);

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
      if (opening.current === route) {
        return;
      }
      opening.current = route;
      // One frame clear of the tooltip's exit, then go. `navigate` rather than
      // `push`: a hand-over must not stack a second copy of the screen on top of
      // one that is already in the stack, because the copy underneath is the one
      // that would arm the chapter, out of sight.
      setTimeout(() => {
        opening.current = null;
        useJourney.getState().clearNavigate();
        router.navigate(route as never);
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

/**
 * The last time a screen tried to arm its chapter, and what it decided.
 *
 * This exists because a chapter that does not start looks exactly the same on a
 * phone whether the hand-over never arrived, the screen never ran its arming
 * hook, or the tour was already running somewhere. The developer card in
 * Settings shows it, so a report can say which of those it was instead of a
 * guess. It is a read-only record: nothing here changes behaviour.
 */
export type TourAttempt = {
  chapter: ChapterId;
  at: number;
  ready: boolean;
  active: boolean;
  pending: string | null;
  current: string | null;
  seen: string[];
  outcome:
    | 'started'
    | 'not-ready'
    | 'tour-active'
    | 'no-handover'
    | 'stale'
    | 'consume-failed';
};

let lastAttempt: TourAttempt | null = null;

function recordAttempt(attempt: TourAttempt): void {
  lastAttempt = attempt;
}

/** Everything needed to tell why a chapter did or did not start. */
export function getTourSnapshot(): {
  status: ReturnType<typeof getTourStatus>;
  journey: { pending: string | null; current: string | null; navigate: boolean; seen: string[] };
  lastAttempt: TourAttempt | null;
} {
  const journey = useJourney.getState();
  return {
    status: getTourStatus(),
    journey: {
      pending: journey.pending,
      current: journey.current,
      navigate: journey.navigate,
      seen: journey.seen,
    },
    lastAttempt,
  };
}

export function useChapterAutoStart(chapter: ChapterId, ready = true): void {
  const attempt = useCallback(() => {
    const journey = useJourney.getState();
    const log = (
      outcome: TourAttempt['outcome'],
      active = getTourStatus().isActive
    ) => {
      recordAttempt({
        chapter,
        at: Date.now(),
        ready,
        active,
        pending: journey.pending,
        current: journey.current,
        seen: journey.seen,
        outcome,
      });
    };
    if (!ready) {
      log('not-ready');
      return;
    }
    if (getTourStatus().isActive) {
      log('tour-active');
      return;
    }
    const resuming = journey.current === chapter;
    if (journey.pending !== chapter) {
      // The hand-over that was supposed to bring him to this screen never
      // arrived, but the journey still says he is inside this chapter and has
      // not finished it. Arm it from where he is rather than leave him on a
      // screen with no tour at all: that is exactly what a lost hand-over looks
      // like from the outside.
      if (!resuming || journey.seen.includes(chapter)) {
        log('no-handover');
        return;
      }
    } else {
      // A hand-over from the previous chapter goes stale; an interrupted chapter
      // does not, because he may come back to its screen much later.
      if (
        !resuming &&
        journey.pendingAt !== null &&
        Date.now() - journey.pendingAt > PENDING_MAX_AGE_MS
      ) {
        useJourney.setState({ pending: null, pendingAt: null });
        log('stale');
        return;
      }
      // Take the hand-over by name. A screen that is mounted but not on top
      // cannot take it any more, and a second mount cannot take it twice.
      if (!journey.consume(chapter)) {
        log('consume-failed');
        return;
      }
    }
    const fromIndex = resuming ? journey.currentStep : 0;
    log('started');
    startTour(TOUR_ID[chapter], { fromIndex });
  }, [chapter, ready]);

  // Arm on focus, not only on mount. The screen the journey opens is the focused
  // one; a copy of the same screen left in the stack behind is not, so it can
  // neither take the hand-over nor run a chapter nobody can see.
  //
  // The targets register on mount. The spotlight waits for a rect that holds
  // still, so this only needs to clear the screen's own entrance animation.
  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(attempt, 320);
      const unsubscribeTour = subscribeTourStatus(attempt);
      const unsubscribeJourney = useJourney.subscribe(attempt);
      return () => {
        clearTimeout(timer);
        unsubscribeTour();
        unsubscribeJourney();
      };
    }, [attempt])
  );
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
