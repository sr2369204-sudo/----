import { useSyncExternalStore } from 'react';

import { createQuranLabModelStore, type QuranLabModelSnapshot } from './model-state';
import { prefetchQuranLabModel } from './quranlab-native';

/**
 * The app's single model download. The first launch asks for it before anyone
 * recites, and the tasmi3 screen reads the same state, so the download already
 * running is the one it shows rather than a second one of its own.
 */
export const quranLabModelStore = createQuranLabModelStore((onProgress) =>
  prefetchQuranLabModel(onProgress),
);

export function ensureQuranLabModel(): Promise<boolean> {
  return quranLabModelStore.ensure();
}

export function retryQuranLabModel(): Promise<boolean> {
  return quranLabModelStore.retry();
}

/** The model's state as the screens read it. */
export function useQuranLabModel(): QuranLabModelSnapshot {
  return useSyncExternalStore(
    quranLabModelStore.subscribe,
    quranLabModelStore.getSnapshot,
    quranLabModelStore.getSnapshot,
  );
}
