import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Keyboard, useColorScheme, useWindowDimensions } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import {
  reducer,
  initialState,
  getActiveTour,
  getCurrentStep,
  isLast,
  activeStepCount,
  progress as progressOf,
} from './engine/machine';
import { measureStable, measureTarget, padRect, scrollTargetIntoView } from './measure';
import { radiusForShape } from './overlay/paths';
import { TourContext, TourRegistryContext, type ResolvedTheme } from './context';
import { resolveTheme, type ThemeOverride } from './theme';
import { pickAutoStartTour, clearSeen, DEFAULT_SEEN_PREFIX, type TourStorage } from './persistence';
import { TourHost } from './TourHost';
import type {
  TourDefinition,
  TourController,
  ResolvedCutout,
  Cutout,
  TargetRect,
  TargetRegistry,
  TooltipComponent,
  Insets,
  OverlayTapBehavior,
} from './types';

const DEFAULT_CUTOUT: ResolvedCutout = { shape: 'rounded', padding: 8, radius: 12 };

export interface TourProviderProps {
  children: React.ReactNode;
  /** Register tours up front (you can also register at runtime later). */
  tours?: TourDefinition[];
  /** Partial theme, deep-merged over the chosen light/dark base. */
  theme?: ThemeOverride;
  /** 'light' | 'dark' | 'auto' (follows the device). Default 'light'. */
  colorScheme?: 'light' | 'dark' | 'auto';
  defaultCutout?: Cutout;
  /** Global custom tooltip (step.render takes precedence). */
  tooltipComponent?: TooltipComponent;
  /** What tapping the dimmed scrim does. Default 'next'. */
  overlayTapBehavior?: OverlayTapBehavior;
  /** Let taps reach the highlighted target (the spotlight hole becomes interactive). Default false. */
  allowTargetInteraction?: boolean;
  /** Safe-area insets so tooltips avoid the notch / home indicator.
   *  Pass `useSafeAreaInsets()` from react-native-safe-area-context. */
  insets?: Insets;
  /** Storage adapter (AsyncStorage/MMKV) enabling `showOnce` tours to auto-start once. */
  storage?: TourStorage;
  /** Key prefix for the persisted "seen" flags. Default 'guideway:seen:'. */
  storageKeyPrefix?: string;
}

const ENTER = { duration: 140 };
const MOVE = { duration: 180 };
const SCROLL_SETTLE = 120; // ms before measuring; measureStable then follows the scroll to rest
/** How long a scroll we started may still be moving, so a rect read now is not trusted. */
const SCROLL_FLIGHT = 600;
/**
 * How long a step may go without a spotlight before it shows its card anyway.
 * A step whose target never answers is a dim screen with no card and no way
 * forward, so this is the last line of defence: after this the card is there,
 * centred, whatever the measurement is doing.
 */
const FIRST_REVEAL_MS = 900;

/**
 * The tour's state, readable without subscribing a component to it.
 *
 * `useTour()` re-renders its caller whenever the tour moves. Screens that only
 * need to *react* to a step (start the next chapter, notice the tour ended) can
 * read this instead and stay still, which keeps a step change from re-rendering
 * the whole screen it happens on.
 */
export type TourStatus = {
  isActive: boolean;
  activeTourId: string | null;
  stepIndex: number;
  totalSteps: number;
};

let statusSnapshot: TourStatus = {
  isActive: false,
  activeTourId: null,
  stepIndex: -1,
  totalSteps: 0,
};
const statusListeners = new Set<() => void>();

/** The live controller, for callers that act without rendering. */
let controllerRef: TourController | null = null;

export function startTour(tourId: string, options?: { fromIndex?: number }): void {
  controllerRef?.start(tourId, options);
}

export function stopTour(): void {
  controllerRef?.stop();
}

export function getTourStatus(): TourStatus {
  return statusSnapshot;
}

export function subscribeTourStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function TourProvider({
  children,
  tours = [],
  theme,
  colorScheme = 'light',
  defaultCutout,
  tooltipComponent,
  overlayTapBehavior = 'next',
  allowTargetInteraction = false,
  insets,
  storage,
  storageKeyPrefix = DEFAULT_SEEN_PREFIX,
}: TourProviderProps) {
  const [state, dispatch] = useReducer(reducer, tours, initialState);
  const registry = useRef<TargetRegistry>(new Map());
  const [currentRect, setCurrentRect] = useState<TargetRect | null>(null);
  /** When the scroll this tour started is expected to have come to rest. */
  const scrollUntil = useRef(0);
  const { width, height } = useWindowDimensions();
  const systemScheme = useColorScheme();

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const w = useSharedValue(0);
  const h = useSharedValue(0);
  const r = useSharedValue(0);
  const opacity = useSharedValue(0);
  const shared = useMemo(() => ({ x, y, w, h, r, opacity }), [x, y, w, h, r, opacity]);

  const resolvedCutout = useMemo<ResolvedCutout>(
    () => ({ ...DEFAULT_CUTOUT, ...defaultCutout }),
    [defaultCutout]
  );

  const scheme = colorScheme === 'auto' ? (systemScheme === 'dark' ? 'dark' : 'light') : colorScheme;
  const resolvedTheme = useMemo<ResolvedTheme>(() => resolveTheme(scheme, theme), [scheme, theme]);

  // Dismiss the keyboard on every step change, so a focused input from the previous
  // step doesn't leave the keyboard covering the next tooltip/target.
  useEffect(() => {
    Keyboard.dismiss();
  }, [state.status, state.activeTourId, state.stepIndex]);

  // Auto-start the first unseen showOnce tour (once per install) when storage is provided.
  useEffect(() => {
    if (!storage) return;
    let cancelled = false;
    pickAutoStartTour(tours, storage, storageKeyPrefix).then((id) => {
      if (!cancelled && id) dispatch({ type: 'START', tourId: id });
    });
    return () => {
      cancelled = true;
    };
    // Run once on mount; storage / tours / prefix are stable for this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Measure the active step's target, then animate the spotlight to it.
  useEffect(() => {
    let cancelled = false;

    if (state.status !== 'active') {
      opacity.value = withTiming(0, ENTER);
      setCurrentRect(null);
      return;
    }

    const step = getCurrentStep(state);
    if (!step) return;
    const entry = registry.current.get(step.id);

    /** True when the rect is inside the window, so he can actually see it. */
    const onScreen = (rect: TargetRect) =>
      rect.x >= -1 &&
      rect.y >= -1 &&
      rect.x + rect.width <= width + 1 &&
      rect.y + rect.height <= height + 1;

    // If the target never resolves (off-screen, not mounted, hidden behind a
    // condition) the tour still has to show something: a step with no tooltip
    // reads as a frozen app, and there is no way forward from it.
    const centred = (): TargetRect => ({
      x: Math.max(0, Math.round(width / 2) - 1),
      y: Math.max(0, Math.round(height / 2) - 1),
      width: 2,
      height: 2,
    });

    const reveal = (rect: TargetRect | null) => {
      if (cancelled) return;
      revealed = true;
      // A rect outside the window cannot be pointed at. The hole falls off the
      // screen and the card is drawn outside it, which on device is a dim screen
      // with nothing on it and no way forward. Such a step gets the centred card.
      const usable = rect && onScreen(rect) ? rect : centred();
      // No platform shift here. The overlay renders inside the app's own root view,
      // and measureInWindow reports in that same window space, so the rect is already
      // in the overlay's coordinates. Adding the status-bar inset (as this library used
      // to on Android) moved every spotlight hole down by the cutout height.
      const cut = { ...resolvedCutout, ...step.cutout };
      const padded = padRect(usable, cut.padding);
      const rad = radiusForShape(cut.shape, padded.width, padded.height, cut.radius);
      setCurrentRect(padded);

      const firstReveal = opacity.value === 0;
      const cfg = firstReveal ? { duration: 0 } : MOVE;
      x.value = withTiming(padded.x, cfg);
      y.value = withTiming(padded.y, cfg);
      w.value = withTiming(padded.width, cfg);
      h.value = withTiming(padded.height, cfg);
      r.value = withTiming(rad, cfg);
      opacity.value = withTiming(1, ENTER);
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    let revealed = false;
    // Nothing on screen yet? Then the card goes up on its own. This covers a
    // measurement that hangs, a target that only mounts much later, and any
    // path that never reaches reveal() at all.
    const watchdog = setTimeout(() => {
      if (!revealed) reveal(null);
    }, FIRST_REVEAL_MS);

    const scroller = entry?.scrollRef?.current;
    const canScroll = !!scroller && (!!entry?.ref.current || entry?.index != null);

    // A target that is already on screen needs no scroll and no settling: read it
    // twice back to back (one confirm that it is not mid-layout), then show it.
    // Only a target that is off-screen, missing, or still moving because of a
    // scroll this tour started pays for the long path below.
    const confirm = () =>
      measureStable(entry?.ref, { attempts: 2, interval: 16 }).then((rect) => {
        if (cancelled) return;
        const visible = !!rect && onScreen(rect);
        // On screen, and no scroll of ours can still be moving it: show it now.
        if (visible && Date.now() >= scrollUntil.current) {
          reveal(rect);
          return;
        }
        // On screen but a scroll we started may still be running, or nothing to
        // scroll: follow the target until it holds still. reveal() falls back to
        // the centred card if it never comes on screen.
        if (visible || !canScroll) {
          void measureStable(entry?.ref).then(reveal);
          return;
        }
        // Off-screen target (rendered or virtualized): scroll it into view, then
        // measure once the scroll settles.
        scrollUntil.current = Date.now() + SCROLL_FLIGHT;
        void scrollTargetIntoView(entry!.ref, entry!.scrollRef!, height, {
          index: entry?.index,
        }).then(() => {
          timer = setTimeout(() => {
            if (!cancelled) void measureStable(entry!.ref).then(reveal);
          }, SCROLL_SETTLE);
        });
      });

    void confirm();

    return () => {
      cancelled = true;
      clearTimeout(watchdog);
      if (timer) clearTimeout(timer);
    };
    // shared values are stable; re-run when the active step or screen changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status, state.activeTourId, state.stepIndex, width, height, resolvedCutout]);

  const controller = useMemo<TourController>(
    () => ({
      start: (tourId, options) =>
        dispatch({ type: 'START', tourId, fromIndex: options?.fromIndex }),
      stop: () => dispatch({ type: 'STOP' }),
      next: () => {
        if (isLast(state)) getActiveTour(state)?.onComplete?.();
        dispatch({ type: 'NEXT' });
      },
      back: () => dispatch({ type: 'BACK' }),
      skip: () => {
        if (state.status === 'active') getActiveTour(state)?.onSkip?.(state.stepIndex);
        dispatch({ type: 'SKIP' });
      },
      reset: (tourId: string) => {
        if (storage) void clearSeen(tourId, storage, storageKeyPrefix);
      },
      isActive: state.status === 'active',
      activeTourId: state.activeTourId,
      currentStep: getCurrentStep(state),
      stepIndex: state.stepIndex,
      totalSteps: activeStepCount(state),
      progress: progressOf(state),
    }),
    [state, storage, storageKeyPrefix]
  );

  useEffect(() => {
    controllerRef = controller;
    return () => {
      if (controllerRef === controller) {
        controllerRef = null;
      }
    };
  }, [controller]);

  const value = useMemo(
    () => ({
      state,
      controller,
      registry: registry.current,
      currentRect,
      shared,
      theme: resolvedTheme,
      defaultCutout: resolvedCutout,
      tooltipComponent,
      overlayTapBehavior,
      allowTargetInteraction,
      insets: insets ?? { top: 0, right: 0, bottom: 0, left: 0 },
      screen: { width, height },
    }),
    [state, controller, currentRect, shared, resolvedTheme, resolvedCutout, tooltipComponent, overlayTapBehavior, allowTargetInteraction, insets, width, height]
  );

  const statusStepIndex = state.stepIndex;
  const statusActive = state.status === 'active';
  const statusTourId = state.activeTourId;
  useEffect(() => {
    statusSnapshot = {
      isActive: statusActive,
      activeTourId: statusTourId,
      stepIndex: statusStepIndex,
      totalSteps: activeStepCount(state),
    };
    statusListeners.forEach((listener) => listener());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusActive, statusStepIndex, statusTourId]);

  return (
    <TourContext.Provider value={value}>
      <TourRegistryContext.Provider value={registry.current}>
        {children}
        <TourHost />
      </TourRegistryContext.Provider>
    </TourContext.Provider>
  );
}
