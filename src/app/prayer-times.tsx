import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import { useChapterAutoStart, useTourAnchor } from '@/features/onboarding';
import { KhatmaRing } from '@/features/khatma/components/khatma-ring';
import {
  GlassBackground,
  GlassCard,
  HeroBox,
  useGlassPalette,
} from '@/features/prayer/components/glass-kit';
import { PRAYER_CITIES, type PrayerCity } from '@/features/prayer/data/cities';
import { syncAdhanNotifications } from '@/features/prayer/services/adhan-scheduler';
import { detectCity } from '@/features/prayer/services/auto-location';
import { formatHijriDate } from '@/features/prayer/data/ummalqura';
import {
  nightTimes,
  nextPrayer,
  prayerTimesForDay,
  type PrayerId,
} from '@/features/prayer/services/prayer-engine';
import {
  loadPrayerCity,
  savePrayerAutoCity,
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

/** Arabic count words: ساعة، ساعتان، ٣ ساعات، ١١ ساعة. */
function arabicCount(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) {
    return one;
  }
  if (n === 2) {
    return two;
  }
  return `${toArabicNumbers(n)} ${n >= 3 && n <= 10 ? few : many}`;
}

/** «مضى ٤ ساعات و٣٠ دقيقة» */
function formatElapsed(millis: number): string {
  const totalMinutes = Math.max(0, Math.floor(millis / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const hourText = hours > 0 ? arabicCount(hours, 'ساعة', 'ساعتان', 'ساعات', 'ساعة') : '';
  const minuteText =
    minutes > 0 ? arabicCount(minutes, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة') : '';
  if (!hourText && !minuteText) {
    return 'مضى أقل من دقيقة';
  }
  return `مضى ${[hourText, minuteText].filter(Boolean).join(' و')}`;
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
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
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

  /** The prayer before the next one. Sunrise is not a prayer, so Dhuhr looks back to Fajr. */
  const previous = useMemo(() => {
    if (!times || !upcoming) {
      return null;
    }
    const index = ORDER.indexOf(upcoming.id);
    if (upcoming.id === 'dhuhr') {
      return { id: 'fajr' as PrayerId, at: times.today.fajr };
    }
    return { id: ORDER[(index + ORDER.length - 1) % ORDER.length], at: upcoming.previousAt };
  }, [times, upcoming]);

  useEffect(() => {
    if (!upcoming || !previous) {
      return;
    }
    const span = upcoming.at.getTime() - previous.at.getTime();
    const elapsed = now.getTime() - previous.at.getTime();
    ringProgress.setValue(Math.min(1, Math.max(0, span > 0 ? elapsed / span : 0)));
  }, [now, previous, ringProgress, upcoming]);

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
    void savePrayerCity(database, next.id)
      .then(() => syncAdhanNotifications(database))
      .catch((error) => {
        console.error('تعذر حفظ مدينة المواقيت.', error);
      });
  };

  const locateMe = async () => {
    setLocating(true);
    setLocationError('');
    const result = await detectCity();
    setLocating(false);
    if (!result.ok) {
      setLocationError(
        result.reason === 'denied'
          ? 'لم يُسمح بالوصول للموقع. اختر مدينتك من القائمة أو اسمح بالموقع من إعدادات الهاتف.'
          : 'تعذر تحديد موقعك الآن. جرّب مرة أخرى أو اختر مدينتك.',
      );
      return;
    }
    setCity(result.city);
    setPickerOpen(false);
    void savePrayerAutoCity(database, result.city)
      .then(() => syncAdhanNotifications(database))
      .catch((error) => {
        console.error('تعذر حفظ الموقع التلقائي.', error);
      });
  };

  const nextIsToday = upcoming ? sameDay(upcoming.at, now) : false;

  // The three things the prayer chapter points at: the countdown, the adhan
  // bell, and the city. All of them are on the first screen of the tab.
  const tourScrollRef = useRef<ScrollViewInstance>(null);
  const heroAnchor = useTourAnchor('prayer-hero', { scrollRef: tourScrollRef });
  const bellAnchor = useTourAnchor('prayer-bell', { scrollRef: tourScrollRef });
  const cityAnchor = useTourAnchor('prayer-city', { scrollRef: tourScrollRef });
  useChapterAutoStart('prayer');

  return (
    <GlassBackground palette={glass}>
    <SafeAreaView style={styles.safe}>
      <ScrollView ref={tourScrollRef} contentContainerStyle={styles.content}>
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
          <Pressable
            ref={bellAnchor}
            accessibilityRole="button"
            accessibilityLabel="إعدادات الأذان"
            onPress={() => router.push('/adhan-settings')}
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <GlassCard palette={glass} style={styles.backButton}>
              <Ionicons name="notifications-outline" size={21} color={glass.text} />
            </GlassCard>
          </Pressable>
        </View>

        <View style={styles.cityRow}>
          <Pressable
            ref={cityAnchor}
            accessibilityRole="button"
            accessibilityLabel="تغيير المدينة"
            onPress={() => setPickerOpen(true)}
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <GlassCard palette={glass} style={styles.cityPill}>
              <Text style={[styles.cityText, { color: glass.text }]}>
                {city ? (city.id === 'auto' ? `${city.name} · تلقائي` : `${city.name}، ${city.country}`) : 'اختر مدينتك'}
              </Text>
              <Ionicons name="chevron-down" size={14} color={glass.textSecondary} />
            </GlassCard>
          </Pressable>
          <Text style={[styles.hijriText, { color: glass.gold }]}>
            {formatHijriDate(now, toArabicNumbers)}
          </Text>
        </View>

        {upcoming ? (
          <View ref={heroAnchor} collapsable={false}>
          <HeroBox palette={glass} height={232}>
            <View style={styles.heroTop}>
              <View style={styles.heroNameBlock}>
                <Text style={[styles.heroLabel, { color: glass.heroSub }]}>الصلاة القادمة</Text>
                <Text style={[styles.heroName, { color: glass.heroText }]}>
                  {PRAYER_NAMES[upcoming.id]}
                </Text>
                <View style={styles.heroUnderline} />
                <Text style={[styles.heroClock, { color: glass.heroText }]}>
                  {nextIsToday ? '' : 'غدًا '}
                  {formatClock(upcoming.at)}
                </Text>
              </View>
              <KhatmaRing
                progress={ringProgress}
                size={128}
                thickness={7}
                trackColor={glass.ringTrack}
                color={glass.ringColor}
              >
                <Text style={[styles.ringLabel, { color: glass.heroSub }]}>بقي</Text>
                <Text style={[styles.ringTime, { color: glass.heroText }]}>
                  {formatCountdown(upcoming.at.getTime() - now.getTime())}
                </Text>
              </KhatmaRing>
            </View>
            {previous ? (
              <View style={styles.heroStrip}>
                <View style={styles.heroStripRow}>
                  <Text style={[styles.stripText, { color: glass.heroText }]}>
                    <Text style={{ color: glass.heroSub }}>
                      {formatElapsed(now.getTime() - previous.at.getTime()).slice(0, 3)}
                    </Text>
                    {formatElapsed(now.getTime() - previous.at.getTime()).slice(3)}
                  </Text>
                  <Text style={[styles.stripText, { color: glass.heroText }]}>
                    {PRAYER_NAMES[previous.id]} {formatClock(previous.at)}
                  </Text>
                </View>
                <View style={styles.heroBarTrack}>
                  <Animated.View
                    style={[
                      styles.heroBarFill,
                      {
                        backgroundColor: glass.ringColor,
                        width: ringProgress.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0%', '100%'],
                        }),
                      },
                    ]}
                  />
                </View>
              </View>
            ) : null}
          </HeroBox>
          </View>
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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="تحديد الموقع تلقائيا"
              disabled={locating}
              onPress={() => void locateMe()}
              style={[styles.autoButton, { backgroundColor: glass.primary }]}
            >
              <Ionicons name="locate" size={20} color="#fff" />
              <View style={styles.autoText}>
                <Text style={styles.autoTitle}>{locating ? 'جارٍ تحديد موقعك...' : 'تلقائي (حسب موقعك)'}</Text>
                <Text style={styles.autoSub}>يُستخدم الموقع لحساب المواقيت على جهازك فقط</Text>
              </View>
            </Pressable>
            {locationError ? (
              <Text style={[styles.autoError, { color: colors.textSecondary }]}>{locationError}</Text>
            ) : null}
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
    flexDirection: 'row-reverse',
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
    flexDirection: 'row-reverse',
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
  heroTop: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.three - 4,
  },
  heroNameBlock: { alignItems: 'flex-end' },
  heroLabel: { fontSize: TypeScale.label },
  heroName: { fontSize: 46, fontWeight: '800', lineHeight: 58 },
  heroUnderline: { width: 64, height: 2, borderRadius: 1, backgroundColor: '#E6C46E', marginVertical: 2 },
  heroClock: { fontSize: TypeScale.title, marginTop: 4, opacity: 0.9 },
  ringLabel: { fontSize: TypeScale.caption, fontWeight: '600' },
  ringTime: {
    fontSize: 21,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  heroStrip: {
    marginTop: 'auto',
    marginBottom: 0,
    borderRadius: Radius.lg,
    backgroundColor: 'rgba(0,0,0,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: Spacing.three - 2,
    paddingVertical: Spacing.two + 1,
  },
  heroStripRow: { flexDirection: 'row-reverse', justifyContent: 'space-between' },
  stripText: { fontSize: TypeScale.body },
  heroBarTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginTop: Spacing.two,
    overflow: 'hidden',
    flexDirection: 'row-reverse',
  },
  heroBarFill: { height: 4, borderRadius: 2 },
  strip: {
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    minHeight: 52,
    paddingHorizontal: Spacing.three + 2,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stripName: { fontSize: TypeScale.title, fontWeight: '700' },
  stripTime: { fontSize: TypeScale.title, fontWeight: '700', fontVariant: ['tabular-nums'] },
  nightRow: {
    flexDirection: 'row-reverse',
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
  autoButton: { flexDirection: 'row-reverse', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, marginBottom: 8 },
  autoText: { flex: 1, alignItems: 'flex-end' },
  autoTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  autoSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12 },
  autoError: { fontSize: 12, textAlign: 'right', marginBottom: 8, lineHeight: 20 },
  modalCity: { fontSize: TypeScale.heading, fontWeight: '600' },
  modalCountry: { fontSize: TypeScale.caption },
});
