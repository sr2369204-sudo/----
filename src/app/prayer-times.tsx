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
import {
  GlassBackground,
  GlassCard,
  HeroBox,
  useGlassPalette,
} from '@/features/prayer/components/glass-kit';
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
import { useTheme } from '@/hooks/use-theme';

const ORDER: PrayerId[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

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
  const glass = useGlassPalette();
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

  const neighbours = useMemo(() => {
    if (!times || !upcoming) {
      return null;
    }
    const index = ORDER.indexOf(upcoming.id);
    const before = ORDER[(index + ORDER.length - 1) % ORDER.length];
    const after = ORDER[(index + 1) % ORDER.length];
    return {
      before: { id: before, at: upcoming.previousAt },
      after: { id: after, at: index === ORDER.length - 1 ? times.tomorrow[after] : times.today[after] },
    };
  }, [times, upcoming]);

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
    <GlassBackground palette={glass}>
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="رجوع"
            onPress={() => router.back()}
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <GlassCard palette={glass} style={styles.backButton}>
              <Ionicons name="chevron-forward" size={22} color={glass.text} />
            </GlassCard>
          </Pressable>
          <View style={styles.titleGroup}>
            <Text style={[styles.title, { color: glass.text }]}>المواقيت</Text>
            <Text style={[styles.caption, { color: glass.textSecondary }]}>
              مواقيت الصلاة حسب مدينتك
            </Text>
          </View>
        </View>

        <View style={styles.cityRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تغيير المدينة"
            onPress={() => setPickerOpen(true)}
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <GlassCard palette={glass} style={styles.cityPill}>
              <Text style={[styles.cityText, { color: glass.text }]}>
                {city ? `${city.name}، ${city.country}` : 'اختر مدينتك'}
              </Text>
              <Ionicons name="chevron-down" size={14} color={glass.textSecondary} />
            </GlassCard>
          </Pressable>
          <Text style={[styles.hijriText, { color: glass.gold }]}>
            {formatHijriDate(now, toArabicNumbers)}
          </Text>
        </View>

        {upcoming ? (
          <HeroBox palette={glass} height={210}>
            <KhatmaRing
              progress={ringProgress}
              size={176}
              thickness={8}
              trackColor={glass.ringTrack}
              color={glass.ringColor}
            >
              <Text style={[styles.ringLabel, { color: glass.heroSub }]}>
                بقي على {PRAYER_NAMES[upcoming.id]}
              </Text>
              <Text style={[styles.ringTime, { color: glass.heroText }]}>
                {formatCountdown(upcoming.at.getTime() - now.getTime())}
              </Text>
              <Text style={[styles.ringSub, { color: glass.heroText }]}>
                {nextIsToday ? '' : 'غدًا '}
                {formatClock(upcoming.at)}
              </Text>
            </KhatmaRing>
            {neighbours ? (
              <View style={styles.heroSide}>
                <View>
                  <Text style={[styles.sideLabel, { color: glass.heroSub }]}>السابق</Text>
                  <Text style={[styles.sideValue, { color: glass.heroText }]}>
                    {PRAYER_NAMES[neighbours.before.id]} {formatClock(neighbours.before.at)}
                  </Text>
                </View>
                <View style={styles.sideDivider} />
                <View>
                  <Text style={[styles.sideLabel, { color: glass.heroSub }]}>التالي</Text>
                  <Text style={[styles.sideValue, { color: glass.heroText }]}>
                    {PRAYER_NAMES[neighbours.after.id]} {formatClock(neighbours.after.at)}
                  </Text>
                </View>
              </View>
            ) : null}
          </HeroBox>
        ) : null}

        {ROWS.map((row) => {
          const time = rowTime(row.id);
          if (!time) {
            return null;
          }
          const isNext = upcoming?.id === row.id && sameDay(upcoming.at, now) === sameDay(time, now);
          return (
            <GlassCard key={row.id} palette={glass} active={isNext} style={styles.strip}>
              <Text
                style={[
                  styles.stripName,
                  { color: row.muted ? glass.textSecondary : glass.text },
                ]}
              >
                {row.label}
              </Text>
              <Text
                style={[
                  styles.stripTime,
                  { color: isNext ? glass.gold : row.muted ? glass.textSecondary : glass.text },
                ]}
              >
                {formatClock(time)}
              </Text>
            </GlassCard>
          );
        })}

        {times ? (
          <View style={styles.nightRow}>
            {[
              { label: 'منتصف الليل', value: formatClock(times.night.midnight) },
              { label: 'الثلث الأخير', value: formatClock(times.night.lastThird) },
              { label: 'القيام', value: `من ${formatClock(times.night.lastThird)}` },
            ].map((chip) => (
              <GlassCard key={chip.label} palette={glass} style={styles.nightChip}>
                <Text style={[styles.nightLabel, { color: glass.textSecondary }]}>{chip.label}</Text>
                <Text style={[styles.nightValue, { color: glass.text }]}>{chip.value}</Text>
              </GlassCard>
            ))}
          </View>
        ) : null}

        <Text style={[styles.note, { color: glass.textSecondary }]}>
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
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingBottom: Spacing.six },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  pressed: { opacity: 0.7 },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleGroup: { flex: 1 },
  title: { fontSize: TypeScale.hero + 5, fontWeight: '700', textAlign: 'right' },
  caption: { fontSize: TypeScale.label, textAlign: 'right', marginTop: 2 },
  cityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three,
    marginBottom: Spacing.three - 2,
  },
  cityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    minHeight: 40,
  },
  cityText: { fontSize: TypeScale.body, fontWeight: '600' },
  hijriText: { fontSize: TypeScale.heading, fontWeight: '700' },
  ringLabel: { fontSize: TypeScale.label, fontWeight: '600' },
  ringTime: {
    fontSize: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  ringSub: { fontSize: TypeScale.caption, marginTop: 2, opacity: 0.9 },
  heroSide: { flex: 1, paddingHorizontal: Spacing.three, gap: Spacing.three - 4 },
  sideLabel: { fontSize: TypeScale.caption, textAlign: 'right' },
  sideValue: { fontSize: TypeScale.heading, fontWeight: '700', textAlign: 'right', marginTop: 2 },
  sideDivider: { height: 1, backgroundColor: 'rgba(230,196,110,0.5)' },
  strip: {
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    minHeight: 52,
    paddingHorizontal: Spacing.three + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stripName: { fontSize: TypeScale.title, fontWeight: '700' },
  stripTime: { fontSize: TypeScale.title, fontWeight: '700', fontVariant: ['tabular-nums'] },
  nightRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    marginTop: Spacing.two,
  },
  nightChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two + 2,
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
