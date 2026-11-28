import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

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
