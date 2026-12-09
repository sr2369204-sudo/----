import { requireOptionalNativeModule } from 'expo-modules-core';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

/**
 * The screen-on switch Expo already ships inside the `expo` package. It is
 * looked up without requiring it, so a build that lacks it leaves the screen
 * behaving as before instead of failing to open the reader.
 */
type KeepAwakeNative = {
  activate(tag: string): Promise<void>;
  deactivate(tag: string): Promise<void>;
};

const keepAwake = requireOptionalNativeModule<KeepAwakeNative>('ExpoKeepAwake');
const TAG = 'mushaf-reader';

function activate(): void {
  try {
    void Promise.resolve(keepAwake?.activate(TAG)).catch(() => undefined);
  } catch {
    // The screen simply sleeps as it always did.
  }
}

function deactivate(): void {
  try {
    void Promise.resolve(keepAwake?.deactivate(TAG)).catch(() => undefined);
  } catch {
    // Nothing to release.
  }
}

/**
 * Keeps the screen on for as long as the screen that calls it is focused, and
 * lets it sleep again as soon as the reader is left.
 */
export function useKeepScreenAwake(): void {
  useFocusEffect(
    useCallback(() => {
      if (!keepAwake) {
        return undefined;
      }
      activate();
      return deactivate;
    }, []),
  );
}
