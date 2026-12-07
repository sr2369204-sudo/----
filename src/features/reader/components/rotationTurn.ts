import { Animated, Easing } from 'react-native';

/**
 * The veil over the page while the phone is turned, and the bookkeeping that
 * keeps it up until the page is really drawn.
 *
 * All of it lives outside the reader's React state on purpose. A turn re-lays
 * the whole screen out, so a veil that only appears once that render commits
 * arrives after the page has already been redrawn in the old shape, and a veil
 * driven by state is torn down and rebuilt with the screen under it. Its opacity
 * is an Animated value animated on the native thread, so raising it costs no
 * React work, and the values are made once for the life of the app.
 */
export const veilOpacity = new Animated.Value(0);
export const veilSpin = new Animated.Value(0);

const FADE_IN_MS = 120;
const FADE_OUT_MS = 90;
/** A hair of a floor, so a turn that reports at once does not strobe. */
const MIN_VISIBLE_MS = 60;
/** The page is asked again after this, if its box was still the old one. */
const SETTLE_ASK_MS = 250;
/** Last resort only: the veil never outlives this, even if a report is lost. */
const FAILSAFE_MS = 3000;

export type RefitOrigin = 'host' | 'self';

let up = false;
let shownAt = 0;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let spinLoop: Animated.CompositeAnimation | null = null;

function fadeIn() {
  Animated.timing(veilOpacity, {
    toValue: 1,
    duration: FADE_IN_MS,
    easing: Easing.out(Easing.quad),
    useNativeDriver: true,
  }).start();
  if (!spinLoop) {
    spinLoop = Animated.loop(
      Animated.timing(veilSpin, {
        toValue: 1,
        duration: 1600,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    spinLoop.start();
  }
}

function fadeOut() {
  up = false;
  Animated.timing(veilOpacity, {
    toValue: 0,
    duration: FADE_OUT_MS,
    easing: Easing.in(Easing.quad),
    useNativeDriver: true,
  }).start(({ finished }) => {
    if (finished && spinLoop) {
      spinLoop.stop();
      spinLoop = null;
      veilSpin.setValue(0);
    }
  });
}

/** Puts the veil up now, with no React render in the way. */
export function raiseRotationVeil() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  shownAt = Date.now();
  if (up) {
    return;
  }
  up = true;
  fadeIn();
}

/** Takes it down, but never inside the same blink it came up in. */
function lowerRotationVeil() {
  if (!up || hideTimer) {
    return;
  }
  const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt));
  hideTimer = setTimeout(() => {
    hideTimer = null;
    fadeOut();
  }, wait);
}

type RelayoutListener = (scrollMode: boolean) => void;

const listeners = new Set<RelayoutListener>();
let lastScrollMode = false;
let turnActive = false;
let asksOutstanding = 0;
let laidOut = false;
let refitInFlight = false;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
let failsafeTimer: ReturnType<typeof setTimeout> | null = null;

function askPage() {
  listeners.forEach((listener) => listener(lastScrollMode));
}

function endTurn() {
  if (settleTimer) {
    clearTimeout(settleTimer);
    settleTimer = null;
  }
  if (failsafeTimer) {
    clearTimeout(failsafeTimer);
    failsafeTimer = null;
  }
  turnActive = false;
  asksOutstanding = 0;
  refitInFlight = false;
  lowerRotationVeil();
}

/**
 * A turn has begun. The veil goes up before anything is asked of the page, and
 * the page is told which way the phone now is. The veil comes down on the first
 * layout the page reports as drawn, not on a timer.
 */
export function beginTurn(scrollMode: boolean) {
  lastScrollMode = scrollMode;
  turnActive = true;
  laidOut = false;
  refitInFlight = false;
  asksOutstanding = 1;
  raiseRotationVeil();
  askPage();
  if (settleTimer) {
    clearTimeout(settleTimer);
  }
  settleTimer = setTimeout(() => {
    settleTimer = null;
    // Nothing drawn yet: the first ask can have measured the box the phone had
    // before it finished resizing, so the page is asked once more.
    if (laidOut || !turnActive) {
      return;
    }
    asksOutstanding += 1;
    askPage();
  }, SETTLE_ASK_MS);
  if (failsafeTimer) {
    clearTimeout(failsafeTimer);
  }
  failsafeTimer = setTimeout(() => {
    failsafeTimer = null;
    if (turnActive) {
      endTurn();
    }
  }, FAILSAFE_MS);
}

export function noteRefitStart() {
  if (!turnActive) {
    return;
  }
  refitInFlight = true;
}

/**
 * The page says it has finished laying itself out. It reports after the frame
 * that draws the new metrics, so a report that really laid the page out is the
 * moment the veil has done its job.
 */
export function noteRefitEnd(origin: RefitOrigin, didLayout: boolean) {
  if (!turnActive) {
    return;
  }
  refitInFlight = false;
  if (origin === 'host') {
    asksOutstanding = Math.max(0, asksOutstanding - 1);
  }
  if (didLayout) {
    laidOut = true;
  }
  if (laidOut && !refitInFlight && asksOutstanding === 0) {
    endTurn();
  }
}

/**
 * A page that mounts in the middle of a turn (a rebuilt screen, a WebView that
 * reloaded) takes over the ask that was already made.
 */
export function onPageRelayoutRequest(listener: RelayoutListener) {
  listeners.add(listener);
  if (turnActive) {
    listener(lastScrollMode);
  }
  return () => {
    listeners.delete(listener);
  };
}
