import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';

export type Tasmi3WordState = 'ok' | 'wrong' | 'pending';

type Props = {
  /** The words of the scope, in the order he reads them. */
  words: Tasmi3WordState[];
  /** How many words the page has uncovered so far. */
  reached: number;
  /** The scope, as a short line under the title. */
  scopeLabel: string;
  muted: boolean;
  onToggleMute: () => void;
  onStop: () => void;
  onExit: () => void;
};

/**
 * The card that stays on the page while a tasmi3 take runs: the gold mic he
 * stops with, one thin line for the words he has passed, and the two controls
 * he may want mid-take, the tone switch and the way back to ordinary recitation.
 *
 * It reads the take, never the tajweed: green is a word that passed, red is a
 * word to look at, and the gold end of the line is the word he is on.
 */
export function Tasmi3Card({
  words,
  reached,
  scopeLabel,
  muted,
  onToggleMute,
  onStop,
  onExit,
}: Props) {
  const total = words.length;
  const passed = Math.max(0, Math.min(total, reached));
  const percent = total > 0 ? Math.round((passed / total) * 100) : 0;
  const wrongAt = words
    .map((state, index) => (state === 'wrong' ? index : -1))
    .filter((index) => index >= 0);
  const current = passed > 0 && passed <= total ? passed : null;

  return (
    <LinearGradient
      colors={['#0F2F24', '#0B231A']}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={styles.card}>
      <View style={styles.top}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>التسميع</Text>
          <Text style={styles.subtitle}>{scopeLabel}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إيقاف التسميع"
          hitSlop={8}
          onPress={onStop}
          style={({ pressed }) => [styles.micRing, pressed && styles.pressed]}>
          <LinearGradient
            colors={['#D4AF37', '#B8912B']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.mic}>
            <Ionicons name="mic" size={26} color="#0B231A" />
          </LinearGradient>
        </Pressable>
      </View>

      <View style={styles.track}>
        <View style={[styles.trackFill, { width: `${percent}%` }]} />
        {wrongAt.map((index) => (
          <View
            key={index}
            style={[styles.trackMark, { right: `${total > 1 ? (index / (total - 1)) * 100 : 0}%` }]}
          />
        ))}
      </View>

      <Text style={styles.message}>
        {current
          ? `الكلمات مخفية حتى تصلها · الكلمة ${toArabicNumberString(current)} من ${toArabicNumberString(total)}`
          : `الكلمات مخفية حتى تصلها · ${toArabicNumberString(total)} كلمة`}
      </Text>

      <View style={styles.bottom}>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="صوت التنبيه"
          accessibilityState={{ checked: !muted }}
          hitSlop={6}
          onPress={onToggleMute}
          style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
          <View style={[styles.switch, muted && styles.switchOff]}>
            <View style={[styles.knob, muted && styles.knobOff]} />
          </View>
          <Text style={styles.chipLabel}>صوت التنبيه</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="العودة إلى التلاوة العادية"
          hitSlop={6}
          onPress={onExit}
          style={({ pressed }) => [styles.exit, pressed && styles.pressed]}>
          <Text style={styles.exitLabel}>العودة للتلاوة العادية</Text>
        </Pressable>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.40)',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  top: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  titleBlock: { flex: 1, alignItems: 'flex-end' },
  title: { fontSize: 19, fontWeight: '900', color: '#F1ECDD', textAlign: 'right' },
  subtitle: { marginTop: 2, fontSize: 11, color: '#88AB99', textAlign: 'right' },
  micRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2,
    borderColor: 'rgba(198,40,40,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mic: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  track: {
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(212,175,55,0.22)',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  trackFill: {
    position: 'absolute',
    right: 0,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#2F9B74',
  },
  trackMark: { position: 'absolute', width: 3, height: 9, borderRadius: 2, backgroundColor: '#C0492F' },
  message: { fontSize: 12, color: '#9FBFAE', textAlign: 'center' },
  bottom: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(212,175,55,0.18)',
    paddingTop: 10,
  },
  chip: { flexDirection: 'row-reverse', alignItems: 'center', gap: 8 },
  switch: {
    width: 34,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(212,175,55,0.55)',
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: 2,
  },
  switchOff: { backgroundColor: 'rgba(159,191,174,0.28)' },
  knob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#F1ECDD', alignSelf: 'flex-end' },
  knobOff: { backgroundColor: '#9FBFAE', alignSelf: 'flex-start' },
  chipLabel: { fontSize: 12, color: '#C9DCCF' },
  exit: {
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  exitLabel: { fontSize: 12, color: '#E4D3A1' },
  pressed: { opacity: 0.78 },
});
