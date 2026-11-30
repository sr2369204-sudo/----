import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import { KHATMA_GOLD, KHATMA_GOLD_LIGHT, KhatmaRing } from '@/features/khatma/components/khatma-ring';
import { KHATMA_KIND_TEXT, type KhatmaKind } from '@/features/khatma/services/khatma';
import { HasanatOdometer } from '@/features/khatma/components/hasanat-odometer';
import { abbreviateCount, portionLaps, portionsDoneText } from '@/features/khatma/services/khatma';
import { formatPagesAr, hasanatLabel, perDayParts } from '@/features/khatma/utils/khatma-labels';

export type KhatmaReachedEvent = {
  /** Changes on every mark so the same page can celebrate twice. */
  id: number;
  /** Pages done before and after the mark. */
  from: number;
  to: number;
  /** Pages in the whole khatma. */
  total: number;
  /** Mushaf page reached. */
  page: number;
  kind: KhatmaKind;
  todayDone: number;
  perDay: number;
  /** Approximate hasanat from the khatma so far (ten per letter). */
  hasanat: number;
};

const ENCOURAGEMENT: Record<KhatmaKind, string[]> = {
  reading: [
    'بارك الله فيك وفي وقتك',
    'الحرف بحسنة، والحسنة بعشر أمثالها',
    'ثبّتك الله على كتابه',
    'اللهم اجعل القرآن ربيع قلوبنا',
  ],
  memorization: ['ثبّت الله حفظك ويسّره عليك', 'اللهم اجعل القرآن في صدرك نورًا', 'خطوة جديدة في حفظ كتاب الله'],
  review: ['المراجعة تثبّت الحفظ، بارك الله فيك', 'ما شاء الله، حفظك يزداد رسوخًا', 'جزاك الله خيرًا على ثباتك'],
};

const MILESTONES: { at: number; label: string }[] = [
  { at: 0.25, label: 'ربع الختمة' },
  { at: 0.5, label: 'نصف الختمة' },
  { at: 0.75, label: 'ثلاثة أرباع الختمة' },
];

const TODAY_GREEN = '#7FD1AE';
const BALLOONS = 30;
const BALLOON_COLORS = [KHATMA_GOLD, KHATMA_GOLD_LIGHT, '#FFF9EA', '#7FD1AE', '#2A8563', '#E8A87C'];

function percentLabel(fraction: number): string {
  const percent = fraction * 100;
  if (percent > 0 && percent < 10) {
    const text = (Math.round(percent * 10) / 10).toFixed(1).replace('.', '٫');
    return `${text.replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)])}٪`;
  }
  return `${toArabicNumbers(Math.round(percent))}٪`;
}

/**
 * A celebration in the middle of the reader after the page reached is marked: a
 * dim veil, a card popping in, the ring closing from the old to the new
 * progress, and balloons floating up the screen. Everything runs on the native
 * driver from two shared values, with no per-frame state updates, so it stays
 * smooth. Render it with `key={event.id}` so every mark plays it again.
 */
export function KhatmaReachedToast({
  event,
  onDone,
  onUndo,
}: {
  event: KhatmaReachedEvent;
  onDone: () => void;
  /** Takes back this mark. The box closes after it. */
  onUndo: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const total = Math.max(1, event.total);
  const [pop] = useState(() => new Animated.Value(0));
  const [float] = useState(() => new Animated.Value(0));
  const [ring] = useState(() => new Animated.Value(event.from / total));
  const [swap] = useState(() => new Animated.Value(0));
  const todayBefore = Math.max(0, event.todayDone - (event.to - event.from));
  const [todayRing] = useState(
    () => new Animated.Value(event.perDay > 0 ? Math.min(1, todayBefore / event.perDay) : 0),
  );
  // Reading past today's portion fills rings around the green one: the second portion, then the third.
  const lapsBefore = portionLaps(todayBefore, event.perDay);
  const lapsNow = portionLaps(event.todayDone, event.perDay);
  const lapFill = (laps: { completed: number; partial: number }, lap: number) =>
    laps.completed >= lap ? 1 : laps.completed === lap - 1 ? laps.partial : 0;
  const [lap2] = useState(() => new Animated.Value(lapFill(lapsBefore, 2)));
  const [lap3] = useState(() => new Animated.Value(lapFill(lapsBefore, 3)));
  const outerCount =
    lapsNow.completed >= 3 || (lapsNow.completed === 2 && lapsNow.partial > 0) ? 2 : lapsNow.completed >= 1 && (lapsNow.completed >= 2 || lapsNow.partial > 0) ? 1 : 0;
  const todaySize = outerCount > 0 ? 96 : 112;
  const [closing, setClosing] = useState(false);
  // The hasanat number rolls up from zero like an odometer, then the short form fades in under it.
  const [hasanatNote] = useState(() => new Animated.Value(0));
  const showHasanatNote = useCallback(() => {
    Animated.timing(hasanatNote, { toValue: 1, duration: 350, useNativeDriver: true }).start();
  }, [hasanatNote]);
  const [balloons] = useState(() =>
    Array.from({ length: BALLOONS }, (_, i) => {
      const lane = (i * 0.618034) % 1;
      return {
        x: (lane - 0.5) * (width - 40),
        sway: 8 + (i % 4) * 4,
        start: ((i % 10) / 10) * 0.42,
        width: 22 + (i % 3) * 6,
        color: BALLOON_COLORS[i % BALLOON_COLORS.length],
      };
    }),
  );

  useEffect(() => {
    const animation = Animated.sequence([
      Animated.spring(pop, { toValue: 1, friction: 6, tension: 120, useNativeDriver: true }),
      Animated.parallel([
        Animated.timing(ring, {
          toValue: event.to / total,
          duration: 1100,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(todayRing, {
          toValue: event.perDay > 0 ? Math.min(1, event.todayDone / event.perDay) : 0,
          duration: 1100,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(lap2, {
          toValue: lapFill(lapsNow, 2),
          duration: 1100,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(lap3, {
          toValue: lapFill(lapsNow, 3),
          duration: 1100,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(800),
          Animated.timing(swap, { toValue: 1, duration: 300, useNativeDriver: true }),
        ]),
        Animated.timing(float, {
          toValue: 1,
          duration: 3400,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ]),
    ]);
    animation.start();
    return () => animation.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lapsNow follows event.todayDone and event.perDay
  }, [event.to, event.perDay, event.todayDone, total, ring, todayRing, lap2, lap3, pop, float, swap]);

  // The box stays until a tap anywhere closes it.
  const dismiss = () => {
    if (closing) {
      return;
    }
    setClosing(true);
    Animated.timing(pop, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => onDone());
  };

  const remaining = Math.max(0, Math.round((total - event.to) * 1000) / 1000);
  const finished = remaining === 0;
  const milestone = [...MILESTONES]
    .reverse()
    .find((entry) => event.from / total < entry.at && event.to / total >= entry.at);
  const lines = ENCOURAGEMENT[event.kind];
  const encouragement = lines[Math.abs(event.id) % lines.length];
  const portionsText = portionsDoneText(lapsNow.completed);
  const headline = finished
    ? 'ما شاء الله، ختمت'
    : portionsText
      ? `ما شاء الله، ${portionsText}`
      : event.perDay > 0 && event.todayDone >= event.perDay
      ? 'ما شاء الله، أتممت ورد اليوم'
      : KHATMA_KIND_TEXT[event.kind].headline(toArabicNumbers(event.page));
  const todayRatio = event.perDay > 0 ? Math.min(1, event.todayDone / event.perDay) : 0;
  const todayRatioBefore = event.perDay > 0 ? Math.min(1, todayBefore / event.perDay) : 0;
  const travel = height / 2 + 90;

  return (
    <Pressable accessibilityRole="button" accessibilityLabel="إغلاق" onPress={dismiss} style={styles.overlay}>
      <Animated.View
        style={[styles.veil, { opacity: pop.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }) }]}
      />
      <View pointerEvents="none" style={styles.balloonLayer} renderToHardwareTextureAndroid>
        {balloons.map((balloon, index) => {
          const t0 = balloon.start;
          return (
            <Animated.View
              key={index}
              style={[
                styles.balloon,
                {
                  width: balloon.width,
                  height: balloon.width * 1.25,
                  borderRadius: balloon.width / 2,
                  backgroundColor: balloon.color,
                  transform: [
                    {
                      translateY: float.interpolate({
                        inputRange: [0, t0, Math.min(1, t0 + 0.58)],
                        outputRange: [travel, travel, -travel],
                      }),
                    },
                    {
                      translateX: float.interpolate({
                        inputRange: [0, t0, t0 + 0.15, t0 + 0.3, Math.min(1, t0 + 0.58)],
                        outputRange: [
                          balloon.x,
                          balloon.x,
                          balloon.x + balloon.sway,
                          balloon.x - balloon.sway,
                          balloon.x,
                        ],
                      }),
                    },
                  ],
                },
              ]}
            />
          );
        })}
      </View>
      <Animated.View
        renderToHardwareTextureAndroid
        style={[
          styles.card,
          {
            opacity: pop,
            transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
          },
        ]}
      >
        {milestone ? (
          <View style={styles.badge}>
            <Ionicons name="ribbon" size={14} color="#0B3D2E" />
            <Text style={styles.badgeText}>وصلت {milestone.label}</Text>
          </View>
        ) : null}
        <View style={styles.ringsRow}>
          <View style={styles.ringBox}>
            <KhatmaRing progress={ring} size={112} thickness={10}>
              <Animated.Text
                style={[
                  styles.percent,
                  styles.percentOld,
                  { opacity: swap.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) },
                ]}
              >
                {percentLabel(event.from / total)}
              </Animated.Text>
              <Animated.Text
                style={[
                  styles.percent,
                  styles.percentNew,
                  {
                    opacity: swap,
                    transform: [{ scale: swap.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
                  },
                ]}
              >
                {percentLabel(event.to / total)}
              </Animated.Text>
            </KhatmaRing>
            <Text style={styles.ringTitle}>الختمة</Text>
            <Text style={styles.ringCaption}>
              {formatPagesAr(event.to)} من {toArabicNumbers(total)} صفحة
            </Text>
          </View>
          {event.perDay > 0 ? (
            <View style={styles.ringBox}>
              <View style={{ width: todaySize + outerCount * 20, height: todaySize + outerCount * 20, alignItems: 'center', justifyContent: 'center' }}>
              {outerCount >= 1 ? (
                <View style={styles.outerRing}>
                  <KhatmaRing progress={lap2} size={todaySize + 20} thickness={6} color={TODAY_GREEN} />
                </View>
              ) : null}
              {outerCount >= 2 ? (
                <View style={styles.outerRing}>
                  <KhatmaRing progress={lap3} size={todaySize + 40} thickness={6} color={TODAY_GREEN} />
                </View>
              ) : null}
              <KhatmaRing progress={todayRing} size={todaySize} thickness={10} color={TODAY_GREEN}>
                <Animated.Text
                  style={[
                    styles.percent,
                    styles.percentOld,
                    { opacity: swap.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) },
                  ]}
                >
                  {percentLabel(todayRatioBefore)}
                </Animated.Text>
                <Animated.Text
                  style={[
                    styles.percent,
                    styles.percentNew,
                    {
                      opacity: swap,
                      transform: [{ scale: swap.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
                    },
                  ]}
                >
                  {percentLabel(todayRatio)}
                </Animated.Text>
              </KhatmaRing>
              </View>
              <Text style={styles.ringTitle}>ورد النهارده</Text>
              <Text style={styles.ringCaption}>
                {formatPagesAr(Math.min(event.todayDone, event.perDay))} من {perDayParts(event.perDay).main}
              </Text>
              {perDayParts(event.perDay).sub ? (
                <Text style={styles.ringCaption}>{perDayParts(event.perDay).sub}</Text>
              ) : null}
            </View>
          ) : null}
        </View>
        <View style={styles.hasanatBox}>
          <Text style={styles.hasanatLabel}>حسناتك من الختمة دي لحد دلوقتي</Text>
          <View style={styles.hasanatCounter}>
            <HasanatOdometer
              value={event.hasanat}
              delay={450}
              duration={Math.min(2400, 1300 + Math.log10(event.hasanat + 1) * 160)}
              color="#FFE9A8"
              onDone={showHasanatNote}
            />
            <Text style={styles.hasanatUnit}>حسنة</Text>
          </View>
          <Text style={styles.hasanatNote}>بالتقريب · كل حرف بعشر حسنات</Text>
          <Animated.Text style={[styles.hasanatShort, { opacity: hasanatNote }]}>
            {abbreviateCount(event.hasanat).unit ? `≈ ${hasanatLabel(event.hasanat)}` : ' '}
          </Animated.Text>
        </View>
        <Text style={styles.headline}>{headline}</Text>
        <Text style={styles.encourage}>{encouragement}</Text>
        <Pressable accessibilityRole="button" onPress={onUndo} style={styles.undo}>
          <Ionicons name="arrow-undo" size={16} color="#F3DDA6" />
          <Text style={styles.undoText}>تراجع عن تسجيل صفحة {toArabicNumbers(event.page)}</Text>
        </Pressable>
        <Text style={styles.hint}>اضغط في أي مكان عشان تقفل</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...(StyleSheet.absoluteFill as object),
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 200,
    elevation: 24,
  },
  veil: { ...(StyleSheet.absoluteFill as object), backgroundColor: 'rgba(3, 20, 15, 0.45)' },
  balloonLayer: { ...(StyleSheet.absoluteFill as object), alignItems: 'center', justifyContent: 'center' },
  balloon: { position: 'absolute', opacity: 0.92 },
  card: {
    width: '86%',
    maxWidth: 380,
    backgroundColor: '#0B4F3B',
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    borderColor: 'rgba(216, 181, 109, 0.75)',
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.three,
    gap: 10,
    alignItems: 'center',
  },
  badge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    backgroundColor: KHATMA_GOLD_LIGHT,
    borderRadius: Radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 3,
  },
  badgeText: { fontSize: TypeScale.caption, fontWeight: '900', color: '#0B3D2E' },
  percent: { fontSize: 22, fontWeight: '900', color: '#FFF9EA', textAlign: 'center' },
  percentOld: { position: 'absolute' },
  percentNew: { position: 'absolute' },
  headline: { fontSize: 22, fontWeight: '900', color: '#FFF9EA', textAlign: 'center' },
  encourage: { fontSize: TypeScale.body, color: KHATMA_GOLD_LIGHT, textAlign: 'center', lineHeight: 24 },
  outerRing: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  ringsRow: { flexDirection: 'row-reverse', justifyContent: 'space-around', alignSelf: 'stretch', gap: 8 },
  ringBox: { alignItems: 'center', gap: 4, flex: 1 },
  ringTitle: { fontSize: TypeScale.label, fontWeight: '900', color: '#FFF9EA', textAlign: 'center' },
  ringCaption: { fontSize: TypeScale.caption, color: 'rgba(239, 248, 243, 0.8)', textAlign: 'center' },
  hasanatBox: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(216, 181, 109, 0.5)',
    backgroundColor: 'rgba(216, 181, 109, 0.13)',
  },
  hasanatLabel: { fontSize: TypeScale.caption, color: KHATMA_GOLD_LIGHT, textAlign: 'center' },
  hasanatCounter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 36 },
  hasanatUnit: { fontSize: 16, fontWeight: '900', color: '#FFE9A8' },
  hasanatShort: { fontSize: TypeScale.label, fontWeight: '800', color: KHATMA_GOLD_LIGHT, textAlign: 'center', minHeight: 20 },
  hasanatNote: { fontSize: 11, color: 'rgba(255, 255, 255, 0.7)', textAlign: 'center' },
  undo: {
    alignSelf: 'stretch',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: 'rgba(216, 181, 109, 0.75)',
    borderRadius: Radius.pill,
    paddingVertical: 10,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  undoText: { color: '#FFF9EA', fontWeight: '800', fontSize: TypeScale.label },
  hint: { fontSize: TypeScale.caption, color: 'rgba(243, 221, 166, 0.7)', textAlign: 'center' },
});
