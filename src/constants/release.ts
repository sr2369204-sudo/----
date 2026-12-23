import { useFocusEffect } from 'expo-router';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import {
  compareVersions,
  isDirectApkLink,
  isNewerRelease,
  LATEST_RELEASE_URL,
  type LatestRelease,
  parseLatestRelease,
  releaseCheckRetryDelay,
  shouldStartReleaseCheck,
} from '@/features/release/latest-release';
import {
  clearStaleApkDownload,
  getApkDownloadSnapshot,
  pauseApkDownload,
  restoreSavedApkDownload,
  startApkDownload,
  subscribeApkDownload,
  type ApkDownloadSnapshot,
} from '@/features/release/apk-installer';

/**
 * The first native build that contains `react-native-svg`, which the Quran
 * Heart draws with. `expo-updates` ships JavaScript only, so an older binary
 * can download this code and then die the moment the Heart renders.
 */
export const HEART_MIN_NATIVE_VERSION = '1.0.1';

/**
 * Used only when `latest-release.json` cannot be downloaded (no internet, file
 * missing). The real answer comes from that file, so old builds learn about new
 * APKs without any new code. Download page of the signed Android build on
 * MediaFire; the file's *page* URL is used on purpose because MediaFire hands
 * out a different direct link on every request.
 */
const FALLBACK_RELEASE: LatestRelease = {
  version: HEART_MIN_NATIVE_VERSION,
  apkUrl: 'https://www.mediafire.com/file/cipklohdd8u4xf1/mushaf.apk/file',
  fallbackUrl: 'https://www.mediafire.com/file/cipklohdd8u4xf1/mushaf.apk/file',
};

/** Installed native build version, or null when updates are off (web, Expo Go, dev client). */
export function getInstalledNativeVersion(): string | null {
  if (Platform.OS !== 'android') {
    return null;
  }
  return Updates.runtimeVersion ?? null;
}

/** True when the installed binary predates the native code the Heart needs. */
export function isNativeUpdateRequired(): boolean {
  const installed = getInstalledNativeVersion();
  if (installed === null) {
    return false;
  }
  const result = compareVersions(installed, HEART_MIN_NATIVE_VERSION);
  return result !== null && result < 0;
}

/**
 * Downloads and validates the release file. Null means the check itself
 * failed (offline, HTTP error, malformed file) — distinct from a successful
 * check that found no newer release, so the caller can retry failures.
 */
async function fetchLatestRelease(): Promise<LatestRelease | null> {
  try {
    const response = await fetch(`${LATEST_RELEASE_URL}?t=${Date.now()}`, {
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) {
      return null;
    }
    return parseLatestRelease(await response.json());
  } catch {
    return null;
  }
}

/**
 * Shared across every `useNewerRelease` caller (home banner, Heart screen):
 * one in-flight request and one throttle clock for the whole app, so focus
 * and foreground triggers from several mounted screens cannot multiply
 * requests. The last successful answer is cached so a throttled caller still
 * shows the banner immediately instead of waiting for the next window.
 */
let sharedReleaseCheck: Promise<LatestRelease | null> | null = null;
let lastReleaseCheckStartedAt: number | null = null;
let cachedLatestRelease: LatestRelease | null = null;

/**
 * The newest APK when it is newer than the installed build, otherwise null.
 * Shows nothing on web / dev builds and when the check fails offline.
 *
 * Checks on mount, again whenever the app returns to the foreground and
 * whenever the calling screen regains focus — publishing a release while the
 * app is already open (or was opened before the release file updated) must
 * still surface the banner without a cold restart. Triggers are throttled
 * and shared (see above), and a failed check retries with backoff a few
 * times before waiting for the next trigger.
 */
export function useNewerRelease(): LatestRelease | null {
  const [release, setRelease] = useState<LatestRelease | null>(() => {
    const installed = getInstalledNativeVersion();
    return cachedLatestRelease !== null && isNewerRelease(installed, cachedLatestRelease)
      ? cachedLatestRelease
      : null;
  });
  const failureCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const checkRef = useRef<((force?: boolean) => void) | null>(null);

  const check = useCallback((force = false) => {
    const installed = getInstalledNativeVersion();
    if (installed === null) {
      return;
    }
    if (
      !shouldStartReleaseCheck({
        now: Date.now(),
        lastStartedAt: lastReleaseCheckStartedAt,
        inFlight: sharedReleaseCheck !== null,
        force,
      })
    ) {
      // Throttled or already fetching: still apply the shared/cached answer
      // to this caller so a newly focused screen is not left banner-less.
      if (sharedReleaseCheck !== null) {
        void sharedReleaseCheck.then((latest) => {
          if (mountedRef.current && latest !== null) {
            setRelease(isNewerRelease(installed, latest) ? latest : null);
          }
        });
      } else if (cachedLatestRelease !== null) {
        setRelease(isNewerRelease(installed, cachedLatestRelease) ? cachedLatestRelease : null);
      }
      return;
    }

    lastReleaseCheckStartedAt = Date.now();
    const request = fetchLatestRelease();
    sharedReleaseCheck = request;
    void request.then((latest) => {
      if (sharedReleaseCheck === request) {
        sharedReleaseCheck = null;
      }
      if (latest !== null) {
        cachedLatestRelease = latest;
        failureCountRef.current = 0;
        if (mountedRef.current) {
          setRelease(isNewerRelease(installed, latest) ? latest : null);
        }
        if (!isNewerRelease(installed, latest)) {
          void clearStaleApkDownload(installed);
        }
        return;
      }
      // Failed check: retry with backoff, then stop until the next
      // foreground/focus trigger resets the round.
      failureCountRef.current += 1;
      const delay = releaseCheckRetryDelay(failureCountRef.current);
      if (delay === null || !mountedRef.current) {
        return;
      }
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
      }
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        checkRef.current?.(true);
      }, delay);
    });
  }, []);

  // Initial check plus every return to the foreground.
  useEffect(() => {
    mountedRef.current = true;
    checkRef.current = check;
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        // A fresh foreground round may retry again even if the previous
        // round exhausted its automatic retries while offline.
        failureCountRef.current = 0;
        check();
      }
    });
    return () => {
      mountedRef.current = false;
      subscription.remove();
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [check]);

  // And whenever the calling screen regains focus (e.g. back to home).
  useFocusEffect(
    useCallback(() => {
      failureCountRef.current = 0;
      check();
    }, [check]),
  );

  return release;
}

export type ApkInstallState = ApkDownloadSnapshot | { status: 'opened-page' };

/**
 * Downloads the newest APK inside the app (resumable: closing the app
 * mid-download and returning continues from where it stopped) and opens
 * Android's installer. The download state is shared app-wide, so the home
 * banner and the Heart screen always agree. `openInBrowser` is the escape
 * hatch when the in-app download misbehaves; a failed download no longer
 * jumps to the browser on its own — the partial file is kept for resume and
 * the reader chooses.
 */
export function useApkInstall(release: LatestRelease | null) {
  const snapshot = useSyncExternalStore(subscribeApkDownload, getApkDownloadSnapshot);
  const [openedPage, setOpenedPage] = useState(false);

  // Surface (and auto-resume) a download left over from a previous session.
  useEffect(() => {
    if (release !== null && isDirectApkLink(release.apkUrl)) {
      void restoreSavedApkDownload(release);
    }
  }, [release]);

  // Pause + persist when the app leaves the foreground; resume on return.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        void pauseApkDownload();
      } else if (state === 'active' && release !== null && isDirectApkLink(release.apkUrl)) {
        void restoreSavedApkDownload(release, true);
      }
    });
    return () => subscription.remove();
  }, [release]);

  const openInBrowser = useCallback(async () => {
    const target = release ?? FALLBACK_RELEASE;
    try {
      await Linking.openURL(target.fallbackUrl);
      setOpenedPage(true);
    } catch (openError) {
      console.error('تعذر فتح صفحة التنزيل.', openError);
    }
  }, [release]);

  const start = useCallback(async () => {
    const target = release ?? FALLBACK_RELEASE;
    if (!isDirectApkLink(target.apkUrl)) {
      // A download page (MediaFire): the browser handles the download and the installer.
      await openInBrowser();
      return;
    }
    setOpenedPage(false);
    try {
      await startApkDownload(target);
    } catch (error) {
      // Snapshot already shows 'error' with the partial file kept for
      // resume; the banner offers retry and «فتح في المتصفح».
      console.error('تعذر تنزيل التحديث داخل التطبيق.', error);
    }
  }, [openInBrowser, release]);

  const state: ApkInstallState = openedPage ? { status: 'opened-page' } : snapshot;
  return { state, start, openInBrowser };
}
