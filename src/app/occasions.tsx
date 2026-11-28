import { Ionicons } from '@expo/vector-icons';
import { router, Link } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import { ISLAMIC_OCCASIONS } from '@/features/prayer/data/occasions';
import {
  gregorianToHijri,
  hijriToGregorian,
  HIJRI_MONTH_NAMES,
  WEEKDAY_NAMES,
} from '@/features/prayer/data/ummalqura';
import { useIsDarkTheme, useTheme } from '@/hooks/use-theme';

const GOLD = '#C9973C';

const GREGORIAN_MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

/** «الاثنين، ٨ فبراير ٢٠٢٧» */
function formatGregorian(date: Date): string {
  return `${WEEKDAY_NAMES[date.getDay()]}، ${toArabicNumbers(date.getDate())} ${
    GREGORIAN_MONTH_NAMES[date.getMonth()]
  } ${toArabicNumbers(date.getFullYear())}`;
}

/** Whole days from today to a date (0 when it is today). */
function daysUntil(target: Date, today: Date): number {
  const a = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const b = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((b - a) / 86_400_000);
}

type OccasionEntry = {
  id: string;
  name: string;
  date: Date;
  hijriLabel: string;
  days: number;
  passed: boolean;
};

/** Every occasion of the current Hijri year, in order, against today. */
function buildEntries(today: Date): OccasionEntry[] {
  const { year } = gregorianToHijri(today);
  return ISLAMIC_OCCASIONS.map((occasion) => {
    const date = hijriToGregorian(year, occasion.month, occasion.day);
    const days = daysUntil(date, today);
    return {
      id: occasion.id,
      name: occasion.name,
      date,
      hijriLabel: `${toArabicNumbers(occasion.day)} ${HIJRI_MONTH_NAMES[occasion.month - 1]}`,
      days,
      passed: days < 0,
    };
  }).sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** Small gold diamonds on the four corners of a card, like a printed frame. */
function CornerOrnaments({ color }: { color: string }) {
  const positions = [
    { top: -4, right: -4 },
    { top: -4, left: -4 },
    { bottom: -4, right: -4 },
    { bottom: -4, left: -4 },
  ] as const;
  return (
    <>
      {positions.map((position, index) => (
        <View
          key={index}
          style={[
            styles.corner,
            { backgroundColor: color },
            position,
          ]}
        />
      ))}
    </>
  );
}

export default function OccasionsScreen() {
  const colors = useTheme();
  const dark = useIsDarkTheme();
  const today = useMemo(() => new Date(), []);
  const entries = useMemo(() => buildEntries(today), [today]);
  const { year } = gregorianToHijri(today);
  const nextId = entries.find((entry) => !entry.passed)?.id ?? null;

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
            <Text style={[styles.title, { color: colors.text }]}>المناسبات</Text>
            <Text style={[styles.caption, { color: colors.textSecondary }]}>
              مناسبات العام الهجري وما بقي عليها
            </Text>
          </View>
        </View>

        <View style={[styles.yearBand, { backgroundColor: dark ? colors.backgroundElement : '#FFFDF7' }]}>
          <Text style={[styles.yearText, { color: dark ? colors.accent : '#5C4A1E' }]}>
            عام {toArabicNumbers(year)} هجري
          </Text>
        </View>

        {entries.map((entry) => {
          const isNext = entry.id === nextId;
          return (
            <View
              key={entry.id}
              style={[
                styles.card,
                { borderColor: '#C8AB6B' },
                isNext
                  ? { backgroundColor: colors.primary, borderColor: GOLD }
                  : { backgroundColor: colors.surface },
                entry.passed && styles.cardPassed,
              ]}
            >
              <CornerOrnaments color={isNext ? GOLD : '#C8AB6B'} />
              {isNext ? (
                <View style={styles.ribbon}>
                  <Text style={styles.ribbonText}>المناسبة القادمة</Text>
                </View>
              ) : null}
              <View style={styles.cardText}>
                <Text style={[styles.name, { color: isNext ? '#F3E9CF' : colors.text }]}>
                  {entry.name}
                </Text>
                <Text style={[styles.hijri, { color: isNext ? GOLD : colors.accent }]}>
                  {entry.hijriLabel}
                </Text>
                <Text style={[styles.date, { color: isNext ? '#CFE3D4' : colors.textSecondary }]}>
                  {formatGregorian(entry.date)}
                </Text>
              </View>
              <View
                style={[
                  styles.medallion,
                  isNext ? styles.medallionNext : { borderColor: GOLD, backgroundColor: dark ? colors.backgroundElement : '#FFFDF7' },
                ]}
              >
                {entry.passed ? (
                  <>
                    <Text style={[styles.medallionDash, { color: colors.textSecondary }]}>—</Text>
                    <Text style={[styles.medallionUnit, { color: colors.textSecondary }]}>مرّت</Text>
                  </>
                ) : (
                  <>
                    <Text style={[styles.medallionNumber, isNext ? styles.medallionNumberNext : { color: colors.primary }]}>
                      {toArabicNumbers(entry.days)}
                    </Text>
                    <Text style={[styles.medallionUnit, isNext ? styles.medallionUnitNext : { color: GOLD }]}>
                      {entry.days === 0 ? 'اليوم' : 'يوم'}
                    </Text>
                  </>
                )}
              </View>
            </View>
          );
        })}

        <Link href="/prayer-times" asChild>
          <Pressable
            accessibilityRole="button"
            style={[styles.prayerLink, { borderColor: GOLD, backgroundColor: dark ? colors.backgroundElement : '#FFFDF7' }]}
          >
            <Ionicons name="time-outline" size={18} color={colors.primary} />
            <Text style={[styles.prayerLinkText, { color: colors.primary }]}>مواقيت الصلاة</Text>
            <Ionicons name="chevron-back" size={16} color={colors.textSecondary} />
          </Pressable>
        </Link>

        <Text style={[styles.note, { color: colors.textSecondary }]}>
          التواريخ بحسب تقويم أم القرى، وقد تتقدم أو تتأخر يومًا مع رؤية الهلال.
        </Text>
      </ScrollView>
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
  yearBand: {
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three,
    marginBottom: Spacing.two,
    borderWidth: 1.5,
    borderColor: GOLD,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.two + 2,
    alignItems: 'center',
  },
  yearText: { fontSize: TypeScale.heading, fontWeight: '600' },
  card: {
    position: 'relative',
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three - 4,
    borderWidth: 1.5,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three - 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardPassed: { opacity: 0.45 },
  corner: {
    position: 'absolute',
    width: 7,
    height: 7,
    transform: [{ rotate: '45deg' }],
  },
  ribbon: {
    position: 'absolute',
    top: -10,
    right: 14,
    backgroundColor: GOLD,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: 2,
  },
  ribbonText: { color: '#FFFFFF', fontSize: TypeScale.micro, fontWeight: '700' },
  cardText: { flex: 1 },
  name: { fontSize: TypeScale.title, fontWeight: '700' },
  hijri: { fontSize: TypeScale.caption, fontWeight: '600', marginTop: 2 },
  date: { fontSize: TypeScale.caption, marginTop: 2 },
  medallion: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: Spacing.two,
  },
  medallionNext: { backgroundColor: '#E9CB7F', borderColor: '#E9CB7F' },
  medallionNumber: { fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'], lineHeight: 24 },
  medallionNumberNext: { color: '#16452F' },
  medallionUnit: { fontSize: TypeScale.micro, marginTop: 1 },
  medallionUnitNext: { color: '#5C4A1E' },
  medallionDash: { fontSize: 18, fontWeight: '700', lineHeight: 22 },
  prayerLink: {
    marginHorizontal: Spacing.three,
    marginTop: Spacing.four,
    borderWidth: 1.5,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.three - 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  prayerLinkText: { fontSize: TypeScale.heading, fontWeight: '700' },
  note: {
    fontSize: TypeScale.micro,
    textAlign: 'center',
    marginTop: Spacing.three,
    marginHorizontal: Spacing.four,
  },
});
