import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import { KhatmaRing } from '@/features/khatma/components/khatma-ring';
import { PRAYER_CITIES, type PrayerCity } from '@/features/prayer/data/cities';
import { formatHijriDate } from '@/features/prayer/data/ummalqura';
import {
  nightTimes,
  nextPrayer,
  prayerTimesForDay,
  type PrayerId,
} from '@/features/prayer/services/prayer-engine';
import {
  loadPrayerCity,
  savePrayerCity,
} from '@/features/prayer/services/prayer-settings';
import { useIsDarkTheme, useTheme } from '@/hooks/use-theme';

const GOLD = '#C9973C';

type RowSpec = { id: string; label: string; muted?: boolean };

const ROWS: RowSpec[] = [
  { id: 'fajr', label: 'الفجر' },
  { id: 'sunrise', label: 'الشروق', muted: true },
  { id: 'duha', label: 'الضحى', muted: true },
  { id: 'dhuhr', label: 'الظهر' },
  { id: 'asr', label: 'العصر' },
  { id: 'maghrib', label: 'المغرب' },
  { id: 'isha', label: 'العشاء' },
];

const PRAYER_NAMES: Record<PrayerId, string> = {
  fajr: 'الفجر',
  sunrise: 'الشروق',
  dhuhr: 'الظهر',
  asr: 'العصر',
  maghrib: 'المغرب',
  isha: 'العشاء',
};

/** toArabicNumbers for strings that must keep leading zeros («٠٥»). */
function toArabicDigits(text: string): string {
  return text.replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

/** «٥:٠٠ ص» — Arabic-Indic digits, 12-hour clock with ص/م. */
function formatClock(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const twelve = hours % 12 === 0 ? 12 : hours % 12;
  const period = hours < 12 ? 'ص' : 'م';
  return `${toArabicNumbers(twelve)}:${toArabicDigits(String(minutes).padStart(2, '0'))} ${period}`;
}

/** «٠٩:٢٦:٤٠» for the countdown under the ring. */
function formatCountdown(millis: number): string {
  const total = Math.max(0, Math.round(millis / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const two = (n: number) => toArabicDigits(String(n).padStart(2, '0'));
  return `${two(hours)}:${two(minutes)}:${two(seconds)}`;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export default function PrayerTimesScreen() {
  const colors = useTheme();
  const dark = useIsDarkTheme();
  const database = useSQLiteContext();
  const [city, setCity] = useState<PrayerCity | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [ringProgress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    void loadPrayerCity(database).then(setCity);
  }, [database]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const times = useMemo(() => {
    if (!city) {
      return null;
    }
    const today = prayerTimesForDay(now, city.latitude, city.longitude, city.method);
    const tomorrowDate = new Date(now);
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrow = prayerTimesForDay(tomorrowDate, city.latitude, city.longitude, city.method);
    return { today, tomorrow, night: nightTimes(today, tomorrow) };
  }, [city, now]);

  const upcoming = useMemo(() => {
    if (!times) {
      return null;
    }
    return nextPrayer(now, times.today, times.tomorrow);
  }, [now, times]);

  useEffect(() => {
    if (!upcoming) {
      return;
    }
    const span = upcoming.at.getTime() - upcoming.previousAt.getTime();
    const elapsed = now.getTime() - upcoming.previousAt.getTime();
    ringProgress.setValue(Math.min(1, Math.max(0, span > 0 ? elapsed / span : 0)));
  }, [now, ringProgress, upcoming]);

  const duha = useMemo(() => {
    if (!times) {
      return null;
    }
    const result = new Date(times.today.sunrise);
    result.setMinutes(result.getMinutes() + 20);
    return result;
  }, [times]);

  const rowTime = (id: string): Date | null => {
    if (!times) {
      return null;
    }
    if (id === 'duha') {
      return duha;
    }
    return times.today[id as PrayerId] ?? null;
  };

  const chooseCity = (next: PrayerCity) => {
    setCity(next);
    setPickerOpen(false);
    void savePrayerCity(database, next.id).catch((error) => {
      console.error('تعذر حفظ مدينة المواقيت.', error);
    });
  };

  const nextIsToday = upcoming ? sameDay(upcoming.at, now) : false;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="رجوع"
            onPress={() => router.back()}
            style={[styles.backButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Ionicons name="chevron-forward" size={20} color={colors.text} />
          </Pressable>
          <View style={styles.titleGroup}>
            <Text style={[styles.title, { color: colors.text }]}>المواقيت</Text>
            <Text style={[styles.caption, { color: colors.textSecondary }]}>
              مواقيت الصلاة حسب مدينتك
            </Text>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="تغيير المدينة"
          onPress={() => setPickerOpen(true)}
          style={[styles.cityPill, { backgroundColor: colors.backgroundSelected }]}
        >
          <Ionicons name="refresh" size={14} color={colors.accent} />
          <Text style={[styles.cityText, { color: colors.primaryDark }]}>
            {city ? `${city.name}، ${city.country}` : 'اختر مدينتك'}
          </Text>
        </Pressable>

        <View style={[styles.hijriBand, { backgroundColor: dark ? colors.backgroundElement : '#FFFDF7' }]}>
          <Text style={[styles.hijriText, { color: dark ? colors.accent : '#5C4A1E' }]}>
            {formatHijriDate(now, toArabicNumbers)}
          </Text>
        </View>

        {upcoming ? (
          <View style={styles.ringWrap}>
            <KhatmaRing
              progress={ringProgress}
              size={190}
              thickness={9}
              trackColor="rgba(200, 171, 107, 0.25)"
              color={GOLD}
            >
              <Text style={[styles.ringLabel, { color: colors.primary }]}>
                بقي على {PRAYER_NAMES[upcoming.id]}
              </Text>
              <Text style={[styles.ringTime, { color: colors.text }]}>
                {formatCountdown(upcoming.at.getTime() - now.getTime())}
              </Text>
              <Text style={[styles.ringSub, { color: colors.textSecondary }]}>
                {nextIsToday ? 'الوقت' : 'غدًا'} {formatClock(upcoming.at)}
              </Text>
            </KhatmaRing>
          </View>
        ) : null}

        {ROWS.map((row) => {
          const time = rowTime(row.id);
          if (!time) {
            return null;
          }
          const isNext = upcoming?.id === row.id && sameDay(upcoming.at, now) === sameDay(time, now);
          return (
            <View
              key={row.id}
              style={[
                styles.strip,
                row.muted && styles.stripMuted,
                isNext
                  ? { backgroundColor: colors.primary, borderColor: GOLD }
                  : { backgroundColor: colors.surface },
              ]}
            >
              <Text
                style={[
                  styles.stripName,
                  { color: row.muted ? '#8A7A4E' : colors.text },
                  isNext && styles.stripNameNext,
                ]}
              >
                {row.label}
              </Text>
              <Text
                style={[
                  styles.stripTime,
                  { color: row.muted ? colors.accent : colors.text },
                  isNext && styles.stripTimeNext,
                ]}
              >
                {formatClock(time)}
              </Text>
            </View>
          );
        })}

        {times ? (
          <View style={styles.nightRow}>
            <View style={[styles.nightChip, { backgroundColor: dark ? colors.backgroundElement : '#FFFDF7' }]}>
              <Text style={[styles.nightLabel, { color: dark ? colors.textSecondary : '#6B5C33' }]}>منتصف الليل</Text>
              <Text style={[styles.nightValue, { color: colors.text }]}>{formatClock(times.night.midnight)}</Text>
            </View>
            <View style={[styles.nightChip, { backgroundColor: dark ? colors.backgroundElement : '#FFFDF7' }]}>
              <Text style={[styles.nightLabel, { color: dark ? colors.textSecondary : '#6B5C33' }]}>الثلث الأخير</Text>
              <Text style={[styles.nightValue, { color: colors.text }]}>{formatClock(times.night.lastThird)}</Text>
            </View>
            <View style={[styles.nightChip, { backgroundColor: dark ? colors.backgroundElement : '#FFFDF7' }]}>
              <Text style={[styles.nightLabel, { color: dark ? colors.textSecondary : '#6B5C33' }]}>القيام</Text>
              <Text style={[styles.nightValue, { color: colors.text }]}>من {formatClock(times.night.lastThird)}</Text>
            </View>
          </View>
        ) : null}

        <Text style={[styles.note, { color: colors.textSecondary }]}>
          تُحسب المواقيت على جهازك حسب المدينة المختارة، وقد تختلف دقيقة عن التقويم المطبوع.
        </Text>
      </ScrollView>

      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setPickerOpen(false)}>
          <Pressable style={[styles.modalSheet, { backgroundColor: colors.surface }]} onPress={() => {}}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>اختر مدينتك</Text>
            <ScrollView style={styles.modalList}>
              {PRAYER_CITIES.map((entry) => (
                <Pressable
                  key={entry.id}
                  onPress={() => chooseCity(entry)}
                  style={[
                    styles.modalRow,
                    { borderColor: colors.border },
                    city?.id === entry.id && { backgroundColor: colors.backgroundSelected },
                  ]}
                >
                  <Text style={[styles.modalCity, { color: colors.text }]}>{entry.name}</Text>
                  <Text style={[styles.modalCountry, { color: colors.textSecondary }]}>{entry.country}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingBottom: Spacing.six },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleGroup: { flex: 1 },
  title: { fontSize: TypeScale.hero, fontWeight: '700', textAlign: 'right' },
  caption: { fontSize: TypeScale.caption, textAlign: 'right', marginTop: 2 },
  cityPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    marginTop: Spacing.three,
  },
  cityText: { fontSize: TypeScale.label, fontWeight: '600' },
  hijriBand: {
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three,
    borderWidth: 1.5,
    borderColor: GOLD,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.two + 2,
    alignItems: 'center',
  },
  hijriText: { fontSize: TypeScale.heading, fontWeight: '600' },
  ringWrap: { alignItems: 'center', marginTop: Spacing.four, marginBottom: Spacing.two },
  ringLabel: { fontSize: TypeScale.heading, fontWeight: '600' },
  ringTime: {
    fontSize: 32,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  ringSub: { fontSize: TypeScale.caption, marginTop: 2 },
  strip: {
    marginHorizontal: Spacing.three,
    marginTop: Spacing.two,
    borderWidth: 1.5,
    borderColor: '#C8AB6B',
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stripMuted: { borderStyle: 'dashed', borderColor: '#D3C096' },
  stripName: { fontSize: TypeScale.title, fontWeight: '600' },
  stripNameNext: { color: '#F3E9CF' },
  stripTime: { fontSize: TypeScale.heading, fontWeight: '700', fontVariant: ['tabular-nums'] },
  stripTimeNext: { color: '#FFFFFF' },
  nightRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three,
  },
  nightChip: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#D3C096',
    borderRadius: Radius.sm,
    alignItems: 'center',
    paddingVertical: Spacing.two,
  },
  nightLabel: { fontSize: TypeScale.caption },
  nightValue: {
    fontSize: TypeScale.label,
    fontWeight: '700',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  note: {
    fontSize: TypeScale.micro,
    textAlign: 'center',
    marginTop: Spacing.three,
    marginHorizontal: Spacing.four,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingTop: Spacing.three,
    maxHeight: '70%',
  },
  modalTitle: {
    fontSize: TypeScale.title,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: Spacing.two,
  },
  modalList: { paddingHorizontal: Spacing.three },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    paddingVertical: Spacing.three - 4,
    paddingHorizontal: Spacing.two,
  },
  modalCity: { fontSize: TypeScale.heading, fontWeight: '600' },
  modalCountry: { fontSize: TypeScale.caption },
});
