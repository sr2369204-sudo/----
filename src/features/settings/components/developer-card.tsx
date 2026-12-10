import { Ionicons } from '@expo/vector-icons';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  DEVELOPER_CODE,
  useTasmi3DevStore,
} from '@/features/quranlab/state/tasmi3-dev-store';
import { useDeveloperOptionsStore } from '@/features/settings/state/developer-options-store';
import { getTourSnapshot } from '@/features/onboarding';
import { useTheme } from '@/hooks/use-theme';

/**
 * The developer section of the settings screen.
 *
 * It stays folded away behind a code so a reader never meets it, and it is only
 * a gate: nothing here is protected, and the only thing it controls is whether
 * the tasmi3 take shows its diagnostic box. The choice is remembered in the
 * app's settings table, so it is set once.
 */
export function DeveloperCard() {
  const colors = useTheme();
  const database = useSQLiteContext();
  const diagnostics = useTasmi3DevStore((state) => state.diagnostics);
  const setDiagnostics = useTasmi3DevStore((state) => state.setDiagnostics);
  const hydrate = useTasmi3DevStore((state) => state.hydrate);
  const haramReciter = useDeveloperOptionsStore((state) => state.haramReciter);
  const setHaramReciter = useDeveloperOptionsStore((state) => state.setHaramReciter);
  const hydrateDeveloperOptions = useDeveloperOptionsStore((state) => state.hydrate);
  const [unlocked, setUnlocked] = useState(false);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  // Why the intro tour did or did not start on the last screen that tried. Read
  // on demand, so it shows what happened after a test run rather than at mount.
  const [tour, setTour] = useState<ReturnType<typeof getTourSnapshot> | null>(null);

  useEffect(() => {
    void hydrate(database);
  }, [hydrate, database]);

  useEffect(() => {
    void hydrateDeveloperOptions(database);
  }, [hydrateDeveloperOptions, database]);

  function tryUnlock(): void {
    if (code.trim() === DEVELOPER_CODE) {
      setUnlocked(true);
      setWrong(false);
      setCode('');
      setTour(getTourSnapshot());
      return;
    }
    setWrong(true);
  }

  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <View style={styles.header}>
        <View style={[styles.icon, { backgroundColor: colors.backgroundSelected }]}>
          <Ionicons name="construct-outline" size={18} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.text }]}>أدوات المطوّر</Text>
      </View>

      {!unlocked ? (
        <>
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            هذه الأدوات لعرض تفاصيل تشخيصية، ولا يحتاجها القارئ العادي.
          </Text>
          <View style={styles.codeRow}>
            <TextInput
              value={code}
              onChangeText={(value) => {
                setCode(value);
                setWrong(false);
              }}
              keyboardType="number-pad"
              maxLength={4}
              placeholder="الرمز"
              placeholderTextColor={colors.textSecondary}
              style={[
                styles.input,
                { borderColor: wrong ? '#C62828' : colors.border, color: colors.text },
              ]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="فتح أدوات المطوّر"
              onPress={tryUnlock}
              style={({ pressed }) => [
                styles.openButton,
                { backgroundColor: colors.primary },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.openLabel, { color: colors.onPrimary }]}>فتح</Text>
            </Pressable>
          </View>
          {wrong && <Text style={styles.error}>الرمز غير صحيح.</Text>}
        </>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تحديث حالة الجولة"
            onPress={() => setTour(getTourSnapshot())}
            style={({ pressed }) => [styles.switchRow, pressed && styles.pressed]}>
            <View style={styles.switchText}>
              <Text style={[styles.switchLabel, { color: colors.text }]}>حالة الجولة</Text>
              <Text style={[styles.hint, { color: colors.textSecondary }]}>
                {tour
                  ? `الحالة: ${tour.status.isActive ? 'شغّالة' : 'واقفة'} · الفصل ${tour.status.activeTourId ?? '—'} · الخطوة ${tour.status.stepIndex}\nالرحلة: منتظر ${tour.journey.pending ?? '—'} · حالي ${tour.journey.current ?? '—'} · منتهي [${tour.journey.seen.join(',')}]\nآخر محاولة: ${tour.lastAttempt ? `${tour.lastAttempt.chapter} → ${tour.lastAttempt.outcome} (ready=${tour.lastAttempt.ready}, active=${tour.lastAttempt.active}, pending=${tour.lastAttempt.pending ?? '—'}, current=${tour.lastAttempt.current ?? '—'})` : '—'}`
                  : '—'}
                {tour && tour.history.length > 0
                  ? `\nالتسلسل: ${formatTourHistory(tour.history)}`
                  : ''}
                {'\n'}اضغط لتحديث القراءة.
              </Text>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="تشخيص التسميع"
            accessibilityState={{ checked: diagnostics === true }}
            onPress={() => setDiagnostics(!(diagnostics === true))}
            style={({ pressed }) => [styles.switchRow, pressed && styles.pressed]}>
            <View
              style={[
                styles.switch,
                { backgroundColor: diagnostics === true ? colors.primary : colors.backgroundSelected },
              ]}>
              <View
                style={[
                  styles.knob,
                  diagnostics === true ? styles.knobOn : styles.knobOff,
                ]}
              />
            </View>
            <View style={styles.switchText}>
              <Text style={[styles.switchLabel, { color: colors.text }]}>تشخيص التسميع</Text>
              <Text style={[styles.hint, { color: colors.textSecondary }]}>
                يعرض صندوق التشخيص داخل التسميع: ما سمعه النظام حرفًا حرفًا وعدّاداته.
              </Text>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="قارئ الحرم التجريبي"
            accessibilityState={{ checked: haramReciter === true }}
            onPress={() => setHaramReciter(!(haramReciter === true))}
            style={({ pressed }) => [styles.switchRow, pressed && styles.pressed]}>
            <View
              style={[
                styles.switch,
                { backgroundColor: haramReciter === true ? colors.primary : colors.backgroundSelected },
              ]}>
              <View
                style={[
                  styles.knob,
                  haramReciter === true ? styles.knobOn : styles.knobOff,
                ]}
              />
            </View>
            <View style={styles.switchText}>
              <Text style={[styles.switchLabel, { color: colors.text }]}>قارئ الحرم (ماهر المعيقلي)</Text>
              <Text style={[styles.hint, { color: colors.textSecondary }]}>
                يضيف قارئ تسجيلات الحرم إلى قائمة القرّاء، وهو قارئ لسه بيتظبط: التشغيل بيبدأ
                بعد تحميل جزء من الصلاة على الجهاز. مقفول افتراضيًا، والقارئ مش هيظهر في أي
                قائمة غير لما تفتحه من هنا.
              </Text>
            </View>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 12 },
  header: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  icon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800', textAlign: 'right', flex: 1 },
  hint: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  codeRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  input: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 16,
    textAlign: 'right',
  },
  openButton: { minWidth: 76, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  openLabel: { fontSize: 14, fontWeight: '800' },
  error: { color: '#C62828', fontSize: 12, textAlign: 'right' },
  switchRow: { flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 12 },
  switch: {
    width: 46,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    paddingHorizontal: 3,
    marginTop: 2,
  },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF' },
  knobOn: { alignSelf: 'flex-end' },
  knobOff: { alignSelf: 'flex-start' },
  switchText: { flex: 1, gap: 4 },
  switchLabel: { fontSize: 14, fontWeight: '700', textAlign: 'right' },
  pressed: { opacity: 0.8 },
});

/**
 * The tour attempts in order, one group per screen: "reader: started → tour-active(tour.reader)".
 * A sequence is what tells a tour that never started apart from one that started
 * and was then taken away, which look identical on the phone.
 */
function formatTourHistory(attempts: ReturnType<typeof getTourSnapshot>['history']): string {
  const byChapter = new Map<string, string[]>();
  for (const attempt of attempts) {
    const step =
      attempt.outcome === 'tour-active' && attempt.activeTourId
        ? `tour-active(${attempt.activeTourId})`
        : attempt.outcome;
    byChapter.set(attempt.chapter, [...(byChapter.get(attempt.chapter) ?? []), step]);
  }
  return [...byChapter]
    .map(([chapter, steps]) => `${chapter}: ${steps.join('→')}`)
    .join(' · ');
}
