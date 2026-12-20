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

let turnActive = false;
let failsafeTimer: ReturnType<typeof setTimeout> | null = null;

function endTurn() {
  if (failsafeTimer) {
    clearTimeout(failsafeTimer);
    failsafeTimer = null;
  }
  turnActive = false;
  lowerRotationVeil();
}

/**
 * A turn has begun. The veil goes up at once, before the screen re-renders
 * for the new shape. The page itself is a fixed sheet: turning swaps it for
 * the other mode's sheet behind this veil, and the veil comes down when the
 * centred page reports that new sheet painted — not on a timer, and never
 * by asking a painted page to lay itself out again.
 */
export function beginTurn(_scrollMode: boolean) {
  turnActive = true;
  raiseRotationVeil();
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
  // Kept for the host's call shape; a fixed sheet has no refit to track.
}

/**
 * The centred page has painted its new sheet after a turn. That report is
 * the moment the veil has done its job.
 */
export function noteRefitEnd(_origin: RefitOrigin, didLayout: boolean) {
  if (!turnActive || !didLayout) {
    return;
  }
  endTurn();
}
