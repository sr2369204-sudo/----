/**
 * Small scheduling pieces for the memorisation loop. They hold no recitation
 * logic and judge nothing: they only decide which microphone take may speak to
 * the screen, and in what order the finished takes are analysed.
 */

/**
 * Says which microphone take is allowed to drive the screen. A take becomes
 * live only after the native side confirmed it started, and stops being live
 * the moment the app begins finishing it. An event that arrives from a take
 * that is no longer live (a late "ended" or "speech_ended" from the previous
 * ayah) finds the gate closed and is ignored.
 */
export type SessionGate = {
  /** Starts a new take: closes the gate and returns the take's id. */
  begin: () => number;
  /** Opens the gate for take `id`; false when a newer take has begun since. */
  open: (id: number) => boolean;
  /** Closes the gate: nothing is live until the next `open`. */
  close: () => void;
  /** True while a confirmed take is live. */
  isLive: () => boolean;
  /** The id of the live take, or null. */
  liveId: () => number | null;
};

export function createSessionGate(): SessionGate {
  let latest = 0;
  let live: number | null = null;
  return {
    begin() {
      latest += 1;
      live = null;
      return latest;
    },
    open(id) {
      if (id !== latest) {
        return false;
      }
      live = id;
      return true;
    },
    close() {
      live = null;
    },
    isLive() {
      return live !== null;
    },
    liveId() {
      return live;
    },
  };
}

/**
 * Runs tasks one at a time, in the order they were queued. `pending()` counts
 * the tasks queued plus the one running, so a count shown on screen is exactly
 * the work still to do. A task that throws does not stop the ones behind it.
 */
export type SerialQueue = {
  enqueue: (task: () => Promise<void>) => Promise<void>;
  pending: () => number;
};

export function createSerialQueue(onChange?: (pending: number) => void): SerialQueue {
  let tail: Promise<void> = Promise.resolve();
  let pending = 0;
  return {
    enqueue(task) {
      pending += 1;
      onChange?.(pending);
      const run = tail.then(async () => {
        try {
          await task();
        } catch {
          // The caller reports its own failures; the queue only keeps order.
        } finally {
          pending -= 1;
          onChange?.(pending);
        }
      });
      tail = run;
      return run;
    },
    pending() {
      return pending;
    },
  };
}

/**
 * Gives the screen a turn before heavy work starts: waits for the next frame
 * where there is one, then one macrotask, so a tap that just happened is drawn
 * first.
 */
export function yieldToUi(): Promise<void> {
  return new Promise<void>((resolve) => {
    const next = () => setTimeout(resolve, 0);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(next);
    } else {
      next();
    }
  });
}
