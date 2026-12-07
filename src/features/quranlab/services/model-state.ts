/**
 * The one model download the app runs, and what a screen can say about it.
 *
 * The SDK downloads about 55 MB the first time it is asked for the model, and a
 * take opened before that finishes fails with no reason a learner can act on.
 * So the app keeps one download for the whole process: whoever asks first starts
 * it, every later caller joins the same one, and every screen reads the same
 * state and the same percentage.
 *
 * The loader is passed in, so these rules are tested without the SDK.
 */

export type QuranLabModelStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'failed';

export type QuranLabModelSnapshot = {
  /** `checking`: asked for, no byte counted yet. `downloading`: bytes moving. */
  status: QuranLabModelStatus;
  /** 0-100 while downloading; null when the size is not known yet. */
  percent: number | null;
};

export type QuranLabModelProgress = (done: number, total: number) => void;

/** Downloads and verifies the model; `true` only when it is on the phone. */
export type QuranLabModelLoader = (onProgress: QuranLabModelProgress) => Promise<boolean>;

export type QuranLabModelStore = {
  /** The current state; the same object until something changes. */
  getSnapshot(): QuranLabModelSnapshot;
  subscribe(listener: () => void): () => void;
  /**
   * Downloads the model once. A caller that arrives mid-download joins it, a
   * ready model resolves at once, and a failed attempt is tried again.
   */
  ensure(): Promise<boolean>;
  /** Asks again after a failure, from the retry button. */
  retry(): Promise<boolean>;
};

const IDLE: QuranLabModelSnapshot = { status: 'idle', percent: null };

export function createQuranLabModelStore(load: QuranLabModelLoader): QuranLabModelStore {
  let snapshot = IDLE;
  let inFlight: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();

  function publish(next: QuranLabModelSnapshot): void {
    if (next.status === snapshot.status && next.percent === snapshot.percent) {
      return;
    }
    snapshot = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function run(): Promise<boolean> {
    if (inFlight) {
      return inFlight;
    }
    publish({ status: 'checking', percent: null });
    const started = (async () => {
      try {
        const ready = await load((done, total) => {
          if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) {
            return;
          }
          publish({
            status: 'downloading',
            percent: Math.min(100, Math.max(0, Math.round((done / total) * 100))),
          });
        });
        publish(ready ? { status: 'ready', percent: 100 } : { status: 'failed', percent: null });
        return ready;
      } catch {
        publish({ status: 'failed', percent: null });
        return false;
      } finally {
        inFlight = null;
      }
    })();
    inFlight = started;
    return started;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ensure() {
      if (snapshot.status === 'ready') {
        return Promise.resolve(true);
      }
      return run();
    },
    retry() {
      if (snapshot.status === 'ready') {
        return Promise.resolve(true);
      }
      return run();
    },
  };
}
