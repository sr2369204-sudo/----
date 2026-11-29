import * as Notifications from 'expo-notifications';
import { router, usePathname } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { nativeAdhanPlaying } from '@/features/prayer/services/adhan-native';
import {
  configureNotificationHandler,
  syncAdhanNotifications,
} from '@/features/prayer/services/adhan-scheduler';

/** A tap this long after the adhan time still opens the adhan screen. */
const OPEN_WINDOW_MS = 20 * 60_000;

type AdhanData = { type?: string; prayer?: string; at?: number };

function openAdhan(data: AdhanData | undefined, identifier: string) {
  if (data?.type !== 'adhan') {
    return;
  }
  if (typeof data.at === 'number' && Date.now() - data.at > OPEN_WINDOW_MS) {
    return;
  }
  void Notifications.dismissNotificationAsync(identifier).catch(() => undefined);
  router.push({ pathname: '/adhan', params: { prayer: data.prayer ?? '' } });
}

/**
 * Keeps the adhan notifications in step with the saved city and settings, and
 * opens the full-screen adhan when one arrives while the app is open or when
 * the notification is tapped.
 */
export function AdhanBridge() {
  const database = useSQLiteContext();
  const lastResponse = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);
  const opened = useRef(false);

  // The adhan is playing from the background service: whenever the app comes up
  // (opened by the full-screen intent, by a tap or by hand), show the adhan
  // screen even if the deep link was lost on the way.
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    const check = () => {
      const state = nativeAdhanPlaying();
      if (!state || !state.playing) {
        opened.current = false;
        return;
      }
      if (opened.current || pathRef.current === '/adhan') {
        return;
      }
      opened.current = true;
      router.push({ pathname: '/adhan', params: { prayer: state.prayer, via: 'auto' } });
    };
    const first = setTimeout(check, 1200);
    const second = setTimeout(check, 3500);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        setTimeout(check, 600);
      }
    });
    return () => {
      clearTimeout(first);
      clearTimeout(second);
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }
    configureNotificationHandler();
    syncAdhanNotifications(database).catch((error) => {
      console.error('تعذر ضبط تنبيهات الأذان.', error);
    });
    const subscription = Notifications.addNotificationReceivedListener((notification) => {
      openAdhan(
        notification.request.content.data as AdhanData,
        notification.request.identifier,
      );
    });
    return () => subscription.remove();
  }, [database]);

  useEffect(() => {
    if (!lastResponse) {
      return;
    }
    const id = lastResponse.notification.request.identifier;
    if (handled.current === id) {
      return;
    }
    handled.current = id;
    const timer = setTimeout(
      () => openAdhan(lastResponse.notification.request.content.data as AdhanData, id),
      600,
    );
    return () => clearTimeout(timer);
  }, [lastResponse]);

  return null;
}
