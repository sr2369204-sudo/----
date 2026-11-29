import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import {
  hideNativePrayerBar,
  nativeAdhanAvailable,
  showNativePrayerBar,
} from '@/features/prayer/services/adhan-native';
import { prayerTimesForDay } from '@/features/prayer/services/prayer-engine';
import { loadPrayerCity } from '@/features/prayer/services/prayer-settings';
import { gregorianToHijri, HIJRI_MONTH_NAMES } from '@/features/prayer/data/ummalqura';

const KEY = 'prayerbar.enabled';
const DAYS = 5;
const NAMES = {
  fajr: 'الفجر',
  dhuhr: 'الظهر',
  asr: 'العصر',
  maghrib: 'المغرب',
  isha: 'العشاء',
} as const;

function digits(value: number): string {
  return String(value).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

/** On unless the user turned it off. */
export async function loadPrayerBarEnabled(database: SQLiteDatabase): Promise<boolean> {
  try {
    const row = await database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      KEY,
    );
    return row?.value !== 'off';
  } catch {
    return true;
  }
}

export async function savePrayerBarEnabled(
  database: SQLiteDatabase,
  enabled: boolean,
): Promise<void> {
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    KEY,
    enabled ? 'on' : 'off',
    new Date().toISOString(),
  );
}

/** The schedule the Android side shows: five days of prayer times and the Hijri date for each day. */
export async function buildPrayerBarPayload(database: SQLiteDatabase): Promise<string> {
  const city = await loadPrayerCity(database);
  const markers: { id: string; name: string; at: number }[] = [];
  const hijri: { from: number; day: string; month: string; year: string }[] = [];
  // Start yesterday so the "last prayer" line is right before today's fajr.
  for (let offset = -1; offset < DAYS; offset += 1) {
    const day = new Date();
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() + offset);
    const times = prayerTimesForDay(day, city.latitude, city.longitude, city.method);
    for (const id of Object.keys(NAMES) as (keyof typeof NAMES)[]) {
      markers.push({ id, name: NAMES[id], at: times[id].getTime() });
    }
    // Same rule as the prayer-times screen: the Hijri date changes at midnight.
    const date = gregorianToHijri(day);
    const midnight = new Date(day);
    midnight.setHours(0, 0, 0, 0);
    hijri.push({
      from: midnight.getTime(),
      day: digits(date.day),
      month: HIJRI_MONTH_NAMES[date.month - 1],
      year: digits(date.year),
    });
  }
  return JSON.stringify({ city: city.name, markers, hijri });
}

/** Shows, refreshes or removes the prayer notification to match the saved switch. Android only. */
export async function syncPrayerBar(database: SQLiteDatabase): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeAdhanAvailable()) {
    return false;
  }
  if (!(await loadPrayerBarEnabled(database))) {
    hideNativePrayerBar();
    return false;
  }
  // Android 13+ shows the permission prompt only once a notification channel exists.
  // The native side keeps this same channel id, so create it here first.
  await Notifications.setNotificationChannelAsync('prayer-bar-v1', {
    name: 'شريط الصلاة',
    // eslint-disable-next-line import/namespace
    importance: Notifications.AndroidImportance.LOW,
    sound: null,
    enableVibrate: false,
    showBadge: false,
  });
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) {
    const asked = await Notifications.requestPermissionsAsync();
    if (!asked.granted) {
      return false;
    }
  }
  return showNativePrayerBar(await buildPrayerBarPayload(database));
}
