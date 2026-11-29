import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import {
  cancelNativeAdhan,
  scheduleNativeAdhan,
  scheduleNativeTestAdhan,
  type NativeAdhanItem,
} from '@/features/prayer/services/adhan-native';
import { muezzinById, MUEZZINS } from '@/features/prayer/data/adhan-media';
import {
  ADHAN_PRAYERS,
  loadAdhanSettings,
  type AdhanPrayerId,
} from '@/features/prayer/services/adhan-settings';
import { prayerTimesForDay } from '@/features/prayer/services/prayer-engine';
import { syncPrayerBar } from '@/features/prayer/services/prayer-bar';
import { loadPrayerCity } from '@/features/prayer/services/prayer-settings';

export const PRAYER_LABELS: Record<AdhanPrayerId, string> = {
  fajr: 'الفجر',
  dhuhr: 'الظهر',
  asr: 'العصر',
  maghrib: 'المغرب',
  isha: 'العشاء',
};

const ID_PREFIX = 'adhan-';
const DAYS_AHEAD = 12;

/** Android keeps a channel's sound once created, so each muezzin has its own channel. */
function channelFor(muezzinId: string): string {
  return `adhan-${muezzinId}-v1`;
}

export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    // The app is open: the adhan screen plays the sound itself.
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export async function ensureNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) {
    return true;
  }
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

// The enums are re-exported with `export *`, which the import linter cannot follow.
/* eslint-disable import/namespace */
async function prepareChannels(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  for (const muezzin of MUEZZINS) {
    await Notifications.setNotificationChannelAsync(channelFor(muezzin.id), {
      name: `الأذان، ${muezzin.name}`,
      importance: Notifications.AndroidImportance.MAX,
      sound: muezzin.rawSound,
      audioAttributes: {
        usage: Notifications.AndroidAudioUsage.ALARM,
        contentType: Notifications.AndroidAudioContentType.MUSIC,
      },
      enableVibrate: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: false,
    });
  }
}

/* eslint-enable import/namespace */

async function cancelAdhanNotifications(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((request) => request.identifier.startsWith(ID_PREFIX))
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)),
  );
}

/**
 * Rebuilds the next days of adhan notifications from the saved city and
 * settings. Call it when the app opens and whenever a setting changes.
 * Returns how many were scheduled.
 */
export async function syncAdhanNotifications(database: SQLiteDatabase): Promise<number> {
  if (Platform.OS === 'web') {
    return 0;
  }
  await syncPrayerBar(database).catch((error) => {
    console.error('تعذر ضبط شريط الصلاة.', error);
  });
  const settings = await loadAdhanSettings(database);
  await cancelAdhanNotifications();
  cancelNativeAdhan();
  if (!settings.enabled) {
    return 0;
  }
  if (!(await ensureNotificationPermission())) {
    return 0;
  }
  await prepareChannels();
  const city = await loadPrayerCity(database);
  const muezzin = muezzinById(settings.muezzin);
  const now = Date.now();
  const due: { prayer: AdhanPrayerId; at: Date }[] = [];
  for (let offset = 0; offset < DAYS_AHEAD; offset += 1) {
    const day = new Date();
    day.setDate(day.getDate() + offset);
    const times = prayerTimesForDay(day, city.latitude, city.longitude, city.method);
    for (const prayer of ADHAN_PRAYERS) {
      const at = times[prayer];
      if (settings.prayers[prayer] && at.getTime() > now + 5_000) {
        due.push({ prayer, at });
      }
    }
  }

  // Android: our own alarms, which can open the adhan screen by themselves.
  // If that module is missing or refuses, the ordinary notifications below
  // are used instead, so the adhan still sounds.
  const nativeItems: NativeAdhanItem[] = due.map(({ prayer, at }) => ({
    id: `${prayer}-${at.getTime()}`,
    prayer,
    title: `حان الآن موعد أذان ${PRAYER_LABELS[prayer]}`,
    body: city.name,
    channel: channelFor(muezzin.id),
    sound: muezzin.rawSound,
    at: at.getTime(),
  }));
  if (scheduleNativeAdhan(nativeItems)) {
    return nativeItems.length;
  }
  cancelNativeAdhan();

  let count = 0;
  for (const { prayer, at } of due) {
    await Notifications.scheduleNotificationAsync({
      identifier: `${ID_PREFIX}${prayer}-${at.getTime()}`,
      content: {
        title: `حان الآن موعد أذان ${PRAYER_LABELS[prayer]}`,
        body: city.name,
        sound: muezzin.rawSound,
        priority: Notifications.AndroidNotificationPriority.MAX,
        data: { type: 'adhan', prayer, at: at.getTime() },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: at,
        channelId: channelFor(muezzin.id),
      },
    });
    count += 1;
  }
  return count;
}

/** Developer test: a real adhan alarm in 10 seconds, through the same path as the daily alarms. */
export async function scheduleTestAdhan(database: SQLiteDatabase): Promise<string | null> {
  const settings = await loadAdhanSettings(database);
  const muezzin = muezzinById(settings.muezzin);
  const at = Date.now() + 10_000;
  return scheduleNativeTestAdhan({
    id: `test-${at}`,
    prayer: 'test',
    title: 'تجربة: أذان بعد ١٠ ثواني',
    body: 'تجربة من الإعدادات',
    channel: channelFor(muezzin.id),
    sound: muezzin.rawSound,
    at,
  });
}
