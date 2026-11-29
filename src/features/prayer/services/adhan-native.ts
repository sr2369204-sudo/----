import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

type NativeAdhan = {
  schedule(json: string): string;
  cancelAll(): boolean;
  status(): string;
  showBar(json: string): boolean;
  hideBar(): boolean;
  barDiagnostics(): string;
  adhanDiagnostics(): string;
  adhanPlayback(): string;
  stopAdhan(): boolean;
  recordScreen(via: string, prayer: string): boolean;
  setImmersive(enable: boolean): boolean;
  scheduleTest(json: string): string;
};

export type NativeAdhanItem = {
  id: string;
  prayer: string;
  title: string;
  body: string;
  channel: string;
  sound: string;
  at: number;
};

export type NativeAdhanResult = { count: number; exact: boolean; fullScreen: boolean };

/** The Android alarm module; null on iOS, on the web and in builds that lack it. */
const native: NativeAdhan | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<NativeAdhan>('AdhanAlarm') : null;

export function nativeAdhanAvailable(): boolean {
  return native !== null;
}

/** Schedules the alarms natively; null means "use ordinary notifications instead". */
export function scheduleNativeAdhan(items: NativeAdhanItem[]): NativeAdhanResult | null {
  if (!native) {
    return null;
  }
  try {
    const raw = native.schedule(JSON.stringify(items));
    if (!raw) {
      return null;
    }
    const result = JSON.parse(raw) as NativeAdhanResult;
    return result.count === items.length ? result : null;
  } catch {
    return null;
  }
}

export function cancelNativeAdhan(): void {
  try {
    native?.cancelAll();
  } catch {
    // Nothing scheduled or module unavailable.
  }
}

export function nativeAdhanStatus(): { exact: boolean; fullScreen: boolean } | null {
  if (!native) {
    return null;
  }
  try {
    const raw = native.status();
    return raw ? (JSON.parse(raw) as { exact: boolean; fullScreen: boolean }) : null;
  } catch {
    return null;
  }
}

/** Shows or updates the prayer notification; false means it could not be shown. */
export function showNativePrayerBar(json: string): boolean {
  try {
    return native?.showBar(json) === true;
  } catch {
    return false;
  }
}

export function hideNativePrayerBar(): void {
  try {
    native?.hideBar();
  } catch {
    // Module unavailable or nothing shown.
  }
}

export type PrayerBarDiagnostics = {
  at: number;
  mode: 'custom' | 'plain' | 'none';
  posted: boolean;
  error: string;
  markers: number;
  nextAt: number;
  sdk: number;
  device: string;
  enabled: boolean;
  channelImportance?: number;
};

/** What the Android side did the last time it built the prayer notification. */
export function nativePrayerBarDiagnostics(): PrayerBarDiagnostics | null {
  try {
    const raw = native?.barDiagnostics();
    return raw ? (JSON.parse(raw) as PrayerBarDiagnostics) : null;
  } catch {
    return null;
  }
}

export type AdhanDiagnostics = {
  schedule: string;
  fire: string;
  service?: string;
  screen?: string;
  exact: boolean;
  fullScreen: boolean;
  nextAlarmClock: number;
};

/** What the Android side scheduled and the last alarm that fired. */
export function nativeAdhanDiagnostics(): AdhanDiagnostics | null {
  try {
    const raw = native?.adhanDiagnostics();
    return raw ? (JSON.parse(raw) as AdhanDiagnostics) : null;
  } catch {
    return null;
  }
}

/**
 * When the native service is already playing the adhan, stops it and returns
 * where it was (in seconds) so the adhan screen can carry on from there;
 * null when nothing is playing natively.
 */
export function takeOverNativeAdhan(expectedSound: string): number | null {
  try {
    const raw = native?.adhanPlayback();
    if (!raw) {
      return null;
    }
    const state = JSON.parse(raw) as { playing: boolean; positionMs: number; sound: string };
    if (!state.playing) {
      return null;
    }
    native?.stopAdhan();
    return state.sound === expectedSound ? state.positionMs / 1000 : 0;
  } catch {
    return null;
  }
}

/** Notes that the adhan screen opened and how ("auto", "tap" or "app"), for the check report. */
export function recordNativeAdhanScreen(via: string, prayer: string): void {
  try {
    native?.recordScreen(via, prayer);
  } catch {
    // Diagnostics only.
  }
}

/** Hides (or shows) the Android navigation bar; false when the build has no native module. */
export function setNativeImmersive(enable: boolean): boolean {
  try {
    return native?.setImmersive(enable) === true;
  } catch {
    return false;
  }
}

/** Read only: is the background service playing the adhan right now, and for which prayer. */
export function nativeAdhanPlaying(): { playing: boolean; prayer: string } | null {
  try {
    const raw = native?.adhanPlayback();
    if (!raw) {
      return null;
    }
    const state = JSON.parse(raw) as { playing: boolean; prayer: string };
    return { playing: state.playing === true, prayer: state.prayer ?? '' };
  } catch {
    return null;
  }
}

/** Developer test: one real adhan alarm; returns null when it was set, else the reason it was not. */
export function scheduleNativeTestAdhan(item: NativeAdhanItem): string | null {
  if (!native) {
    return 'وحدة الأذان غير موجودة في هذه النسخة';
  }
  try {
    const raw = native.scheduleTest(JSON.stringify(item));
    if (!raw) {
      return 'لم يرد أي رد من أندرويد';
    }
    const result = JSON.parse(raw) as { ok: boolean; error: string };
    return result.ok ? null : result.error || 'فشل الضبط';
  } catch (error) {
    return String(error);
  }
}
