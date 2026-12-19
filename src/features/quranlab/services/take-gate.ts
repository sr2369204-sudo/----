/**
 * Generation guard for opening a Quran Lab take (AUDIO-04).
 *
 * Opening a take is a chain of awaits (permission, tone, audio mode, the
 * native `start`), and any of them can outlive the reader's intent: the start
 * times out, he cancels, or the screen closes while the native side is still
 * opening the microphone. Without a guard the native start can succeed *after*
 * the screen already gave up, leaving a live microphone behind an idle UI.
 *
 * The gate hands each start attempt a generation id. Cancelling, timing out,
 * unmounting or beginning a newer attempt invalidates the id, and the id is
 * checked after every await. If the native start still resolves successfully
 * for an invalidated id, it is cancelled immediately — unless a newer
 * attempt is already under way, because the native side keeps a single
 * session, so the newer start replaces (and cancels) the older one itself,
 * and a late cancel from here could land on the newer start instead.
 *
 * This module is pure: it judges nothing and touches no native code, so the
 * lifecycle rules are unit-tested in tests/quranlab-lifecycle.test.mjs.
 */

export type TakeGate = {
  /** Begins a start attempt, invalidating any earlier one. Returns its id. */
  begin: () => number;
  /** Invalidates the current attempt (cancel, timeout, unmount, stop). */
  invalidate: () => void;
  /** True while `id` is still the current attempt. */
  isCurrent: (id: number) => boolean;
  /** The current attempt's id, or null when none is current. */
  current: () => number | null;
  /** Marks attempt `id` as the live take; false when it is no longer current. */
  markLive: (id: number) => boolean;
  /** The live take's id, or null. */
  liveId: () => number | null;
};

export function createTakeGate(): TakeGate {
  let latest = 0;
  let current: number | null = null;
  let live: number | null = null;
  return {
    begin() {
      latest += 1;
      current = latest;
      live = null;
      return latest;
    },
    invalidate() {
      current = null;
      live = null;
    },
    isCurrent(id) {
      return current === id;
    },
    current() {
      return current;
    },
    markLive(id) {
      if (current !== id) {
        return false;
      }
      live = id;
      return true;
    },
    liveId() {
      return live;
    },
  };
}

export type GuardedStartOutcome = 'started' | 'failed' | 'cancelled' | 'timeout';

export type GuardedStartOptions = {
  gate: TakeGate;
  /** The generation id from `gate.begin()` for this attempt. */
  id: number;
  /** Opens the native take; resolves true once the microphone is live. */
  start: () => Promise<boolean>;
  /** Cancels whatever native session exists. Must be safe to call twice. */
  cancel: () => void;
  /** How long the native start may take before the attempt is abandoned. */
  timeoutMs: number;
};

/**
 * Runs one native start under the generation guard.
 *
 * - Resolves `'started'` only when the native start succeeded while the
 *   attempt was still current; the take is then marked live on the gate.
 * - On timeout the attempt is invalidated and the native side is cancelled
 *   at once; if the start still succeeds afterwards it is cancelled again
 *   the moment it lands, so no microphone is left open behind an idle UI.
 * - If the attempt was invalidated while starting (cancel, unmount, a newer
 *   attempt), a late success is cancelled the same way, unless a newer take
 *   is already live — the native single-session rule means that take has
 *   already replaced this one, and cancelling would kill it instead.
 * - A native failure resolves `'failed'` (or `'cancelled'` when the attempt
 *   was already abandoned); nothing is left open either way.
 */
export function startWithGenerationGuard(
  options: GuardedStartOptions,
): Promise<GuardedStartOutcome> {
  const { gate, id, start, cancel, timeoutMs } = options;
  return new Promise<GuardedStartOutcome>((resolve) => {
    let settled = false;
    const settle = (outcome: GuardedStartOutcome) => {
      if (!settled) {
        settled = true;
        resolve(outcome);
      }
    };
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      // The screen stops waiting now, not when the native side answers:
      // invalidate first so a late success is recognised as abandoned, then
      // cancel whatever may already be opening.
      gate.invalidate();
      cancel();
      settle('timeout');
    }, timeoutMs);

    let starting: Promise<boolean>;
    try {
      starting = start();
    } catch {
      clearTimeout(timer);
      settle(gate.isCurrent(id) ? 'failed' : 'cancelled');
      return;
    }
    starting.then(
      (opened) => {
        clearTimeout(timer);
        if (!opened) {
          settle(gate.isCurrent(id) ? 'failed' : 'cancelled');
          return;
        }
        if (gate.markLive(id)) {
          settle('started');
          return;
        }
        // The microphone opened for an attempt nobody wants any more. Close
        // it now — unless a newer attempt is already under way: its native
        // start replaces (and cancels) this session under the native
        // single-session rule, and a cancel from here could land on that
        // newer start instead. If the newer attempt is abandoned before it
        // reaches the native side, its own cancel path closes the session.
        if (gate.current() === null) {
          cancel();
        }
        settle('cancelled');
      },
      () => {
        clearTimeout(timer);
        settle(gate.isCurrent(id) ? 'failed' : 'cancelled');
      },
    );
  });
}
