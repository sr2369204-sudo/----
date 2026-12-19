/**
 * Write guard for data that is loaded once and then saved back whole.
 *
 * A failed load must never look like “nothing saved yet”: the in-memory
 * fallback (empty set / empty overrides / empty list) is not the reader's
 * data, and persisting anything built on it would overwrite the real
 * stored value. Writes are therefore allowed only after a load has
 * succeeded, and stay blocked after a failure until a retry succeeds.
 */
export type LoadGuardState = {
  /** A load has succeeded, so the in-memory value mirrors storage. */
  loaded: boolean;
  /** The last load failed; the in-memory value must not be trusted. */
  loadFailed: boolean;
};

export const LOAD_GUARD_INITIAL: LoadGuardState = { loaded: false, loadFailed: false };

/** True only when writing the in-memory value back cannot erase stored data. */
export function canWriteAfterLoad(state: LoadGuardState): boolean {
  return state.loaded && !state.loadFailed;
}

export function afterLoadSuccess(): LoadGuardState {
  return { loaded: true, loadFailed: false };
}

export function afterLoadFailure(): LoadGuardState {
  // `loaded` drops back to false so screens show the error/retry state
  // instead of an empty, tappable view of data that may not be empty.
  return { loaded: false, loadFailed: true };
}
