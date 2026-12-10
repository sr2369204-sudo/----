import { Ionicons } from '@expo/vector-icons';
import { useChapterAutoStart, useTourAnchor } from '@/features/onboarding';
import { router, Link } from 'expo-router';
import { useMemo, useRef } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import {
  GlassBackground,
  GlassCard,
  HeroBox,
  useGlassPalette,
} from '@/features/prayer/components/glass-kit';
import { ISLAMIC_OCCASIONS } from '@/features/prayer/data/occasions';
import {
  gregorianToHijri,
  hijriToGregorian,
  HIJRI_MONTH_NAMES,
  WEEKDAY_NAMES,
} from '@/features/prayer/data/ummalqura';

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

const SEGMENTS = 20;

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

export default function OccasionsScreen() {
  const glass = useGlassPalette();
  const today = useMemo(() => new Date(), []);
  const entries = useMemo(() => buildEntries(today), [today]);
  const { year } = gregorianToHijri(today);
  const next = entries.find((entry) => !entry.passed) ?? null;
  const previous = [...entries].reverse().find((entry) => entry.passed) ?? null;
  const ringFraction = useMemo(() => {
    if (!next) {
      return 0;
    }
    const gap = previous ? daysUntil(next.date, previous.date) : 120;
    return Math.min(1, Math.max(0.04, 1 - next.days / Math.max(gap, 1)));
  }, [next, previous]);
  const filled = Math.round(ringFraction * SEGMENTS);
  const rest = entries.filter((entry) => entry.id !== next?.id);

  const tourScrollRef = useRef<ScrollViewInstance>(null);
  const heroAnchor = useTourAnchor('occasions-hero', { scrollRef: tourScrollRef });
  useChapterAutoStart('occasions');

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
              <Text style={[styles.title, { color: glass.text }]}>المناسبات</Text>
              <Text style={[styles.caption, { color: glass.textSecondary }]}>
                مناسبات العام الهجري {toArabicNumbers(year)}
              </Text>
            </View>
          </View>

          <View style={styles.gap} />

          {next ? (
            <View ref={heroAnchor}>
            <HeroBox palette={glass} height={176}>
              <View style={styles.heroRow}>
                <View style={styles.heroText}>
                  <Text style={[styles.heroLabel, { color: glass.heroSub }]}>المناسبة القادمة</Text>
                  <Text style={[styles.heroName, { color: glass.heroText }]}>{next.name}</Text>
                  <Text style={[styles.heroDate, { color: glass.heroText }]}>
                    {next.hijriLabel} · {formatGregorian(next.date)}
                  </Text>
                </View>
                <View style={styles.heroNumber}>
                  <Text style={[styles.bigNumber, { color: glass.heroText }]}>
                    {next.days === 0 ? 'اليوم' : toArabicNumbers(next.days)}
                  </Text>
                  {next.days === 0 ? null : (
                    <Text style={[styles.bigUnit, { color: glass.heroSub }]}>يوم متبقٍ</Text>
                  )}
                </View>
              </View>
              <View style={styles.segments}>
                {Array.from({ length: SEGMENTS }, (_, index) => (
                  <View
                    key={index}
                    style={[
                      styles.segment,
                      { backgroundColor: index < filled ? glass.ringColor : glass.ringTrack },
                    ]}
                  />
                ))}
              </View>
              <View style={styles.segmentLabels}>
                <Text style={[styles.segmentLabel, { color: glass.heroText }]}>
                  {previous ? previous.hijriLabel : ''}
                </Text>
                <Text style={[styles.segmentLabel, { color: glass.heroText }]}>{next.hijriLabel}</Text>
              </View>
            </HeroBox>
            </View>
          ) : null}

          {rest.map((entry) => (
            <GlassCard
              key={entry.id}
              palette={glass}
              style={[styles.card, entry.passed && styles.cardPassed]}
            >
              <View style={[styles.edge, { backgroundColor: glass.primary }]} />
              <View style={styles.cardText}>
                <Text style={[styles.name, { color: glass.text }]}>{entry.name}</Text>
                <Text style={[styles.date, { color: glass.textSecondary }]}>
                  <Text style={{ color: glass.gold }}>{entry.hijriLabel}</Text>
                  {' · '}
                  {formatGregorian(entry.date)}
                </Text>
              </View>
              <View style={[styles.pill, { backgroundColor: glass.chip, borderColor: glass.cardBorder }]}>
                <Text style={[styles.pillText, { color: entry.passed ? glass.textSecondary : glass.primary }]}>
                  {entry.passed ? 'مرّت' : entry.days === 0 ? 'اليوم' : `${toArabicNumbers(entry.days)} يوم`}
                </Text>
              </View>
            </GlassCard>
          ))}

          <Link href="/prayer-times" asChild>
            <Pressable accessibilityRole="button" style={({ pressed }) => [pressed && styles.pressed]}>
              <GlassCard palette={glass} style={styles.prayerLink}>
                <Ionicons name="time-outline" size={20} color={glass.primary} />
                <Text style={[styles.prayerLinkText, { color: glass.primary }]}>مواقيت الصلاة</Text>
                <Ionicons name="chevron-back" size={16} color={glass.textSecondary} />
              </GlassCard>
            </Pressable>
          </Link>

          <Text style={[styles.note, { color: glass.textSecondary }]}>
            التواريخ بحسب تقويم أم القرى، وقد تتقدم أو تتأخر يومًا مع رؤية الهلال.
          </Text>
        </ScrollView>
      </SafeAreaView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingBottom: Spacing.six },
  pressed: { opacity: 0.7 },
  gap: { height: Spacing.three },
  topRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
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
  heroRow: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: Spacing.three,
  },
  heroText: { flex: 1, alignItems: 'flex-end' },
  heroLabel: { fontSize: TypeScale.caption },
  heroName: { fontSize: TypeScale.display + 2, fontWeight: '800', marginVertical: 2, textAlign: 'right' },
  heroDate: { fontSize: TypeScale.label, opacity: 0.9, textAlign: 'right' },
  heroNumber: { alignItems: 'center', marginRight: Spacing.two },
  bigNumber: { fontSize: 64, fontWeight: '800', lineHeight: 72, fontVariant: ['tabular-nums'] },
  bigUnit: { fontSize: TypeScale.label },
  segments: { flexDirection: 'row-reverse', gap: 3, marginTop: Spacing.three - 2 },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  segmentLabels: { flexDirection: 'row-reverse', justifyContent: 'space-between', marginTop: 6 },
  segmentLabel: { fontSize: TypeScale.micro, opacity: 0.8 },
  card: {
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two + 1,
    minHeight: 70,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.three - 2,
    overflow: 'hidden',
    paddingRight: 0,
    paddingLeft: Spacing.three - 2,
  },
  cardPassed: { opacity: 0.5 },
  edge: { alignSelf: 'stretch', width: 5, opacity: 0.8 },
  cardText: { flex: 1, paddingVertical: Spacing.two + 2 },
  name: { fontSize: TypeScale.title, fontWeight: '700', textAlign: 'right' },
  date: { fontSize: TypeScale.caption, marginTop: 2, textAlign: 'right' },
  pill: {
    borderRadius: Radius.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.three - 4,
    minHeight: 34,
    justifyContent: 'center',
  },
  pillText: { fontSize: TypeScale.body, fontWeight: '700', fontVariant: ['tabular-nums'] },
  prayerLink: {
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three,
    minHeight: 52,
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
