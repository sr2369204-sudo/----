import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import {
  hideNativePrayerBar,
  nativeAdhanAvailable,
  nativeAdhanDiagnostics,
  nativePrayerBarDiagnostics,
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

const MODE_TEXT = { custom: 'التصميم المخصص', plain: 'إشعار بسيط (احتياطي)', none: 'لم يُنشر' } as const;

/** Rebuilds the bar and returns a few Arabic lines saying what happened, for the settings screen. */
export async function runPrayerBarCheck(database: SQLiteDatabase): Promise<string> {
  if (Platform.OS !== 'android') {
    return 'الشريط يعمل على أندرويد فقط.';
  }
  if (!nativeAdhanAvailable()) {
    return 'وحدة أندرويد غير موجودة في هذه النسخة (ربما تعمل في Expo Go). ثبّت الـAPK.';
  }
  if (!(await loadPrayerBarEnabled(database))) {
    return 'المفتاح مقفول.';
  }
  let jsResult = '';
  try {
    const shown = await syncPrayerBar(database);
    jsResult = shown ? '' : 'لم يُرسل الطلب للنظام (الإذن أو الوحدة).';
  } catch (error) {
    jsResult = `خطأ في التطبيق: ${String(error)}`;
  }
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const d = nativePrayerBarDiagnostics();
  if (!d) {
    return `${jsResult} لا توجد نتيجة من أندرويد بعد.`.trim();
  }
  const next = d.nextAt ? new Date(d.nextAt).toLocaleTimeString('ar-EG') : 'لا يوجد';
  return [
    jsResult,
    `الحالة: ${MODE_TEXT[d.mode] ?? d.mode}`,
    `ظاهر في النظام: ${d.posted ? 'نعم' : 'لا'}`,
    `إشعارات التطبيق: ${d.enabled ? 'مسموحة' : 'مقفولة'}`,
    `أهمية القناة: ${d.channelImportance ?? 'غير معروف'}`,
    `عدد المواقيت: ${d.markers}، الصلاة القادمة: ${next}`,
    d.error ? `الخطأ: ${d.error}` : '',
    `${d.device}، أندرويد ${d.sdk}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function clock(ms: number): string {
  return ms ? new Date(ms).toLocaleString('ar-EG') : 'لا يوجد';
}

/** Arabic lines about the adhan alarms: what is scheduled and what happened at the last one. */
export function adhanCheckReport(): string {
  const d = nativeAdhanDiagnostics();
  if (!d) {
    return 'لا توجد معلومات من أندرويد (النسخة بدون وحدة الأذان أو لم يُضبط شيء بعد).';
  }
  const lines: string[] = [];
  try {
    if (d.schedule) {
      const s = JSON.parse(d.schedule) as { at: number; count: number; asked: number };
      lines.push(`آخر ضبط: ${clock(s.at)}، ${s.count} من ${s.asked} تنبيه`);
    } else {
      lines.push('لم يُضبط أي تنبيه من وحدة أندرويد.');
    }
    if (d.fire) {
      const f = JSON.parse(d.fire) as {
        at: number;
        prayer: string;
        delayMs: number;
        appOpen: boolean;
        path: string;
        error: string;
      };
      lines.push(
        `آخر تشغيل: ${clock(f.at)}، صلاة ${f.prayer}، تأخير ${Math.round(f.delayMs / 1000)} ثانية، التطبيق ${f.appOpen ? 'مفتوح' : 'مغلق'}، النتيجة ${f.path}`,
      );
      if (f.error) {
        lines.push(`الخطأ: ${f.error}`);
      }
    } else {
      lines.push('لم يشتغل أي منبه بعد.');
    }
    if (d.service) {
      const v = JSON.parse(d.service) as { at: number; state: string; error: string };
      lines.push(`الصوت المباشر: ${clock(v.at)}، ${v.state}${v.error ? `، ${v.error}` : ''}`);
    } else {
      lines.push('الصوت المباشر: لم يشتغل بعد.');
    }
    if (d.screen) {
      const v = JSON.parse(d.screen) as { at: number; via: string; prayer: string };
      const how =
        v.via === 'auto'
          ? 'فتحت تلقائيا (فوق القفل)'
          : v.via === 'tap'
            ? 'فتحت بالضغط على الإشعار'
            : 'فتحت من داخل التطبيق';
      lines.push(`شاشة الأذان: ${clock(v.at)}، ${how}`);
    } else {
      lines.push('شاشة الأذان: لم تُفتح بعد.');
    }
  } catch {
    lines.push('تعذر قراءة السجل.');
  }
  lines.push(`أقرب منبه مسجّل في النظام: ${clock(d.nextAlarmClock)}`);
  lines.push(`المنبه الدقيق: ${d.exact ? 'مسموح' : 'غير مسموح (نستعمل منبه الساعة بدله)'}`);
  lines.push(`فتح الشاشة فوق القفل: ${d.fullScreen ? 'مسموح' : 'غير مسموح'}`);
  return lines.join('\n');
}
