import { Ionicons } from '@expo/vector-icons';
import { startActivityAsync } from 'expo-intent-launcher';
import { useAudioPlayer } from 'expo-audio';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { GlassBackground, GlassCard, useGlassPalette } from '@/features/prayer/components/glass-kit';
import {
  adhanCheckReport,
  loadPrayerBarEnabled,
  runPrayerBarCheck,
  savePrayerBarEnabled,
  syncPrayerBar,
} from '@/features/prayer/services/prayer-bar';
import { nativeAdhanStatus } from '@/features/prayer/services/adhan-native';
import { MUEZZINS, type MuezzinId } from '@/features/prayer/data/adhan-media';
import {
  ensureNotificationPermission,
  PRAYER_LABELS,
  scheduleTestAdhan,
  syncAdhanNotifications,
} from '@/features/prayer/services/adhan-scheduler';
import {
  ADHAN_PRAYERS,
  DEFAULT_ADHAN_SETTINGS,
  loadAdhanSettings,
  saveAdhanSettings,
  type AdhanSettings,
} from '@/features/prayer/services/adhan-settings';

const PACKAGE = 'com.mohamedsaeed7.mushaf';
const PREVIEW_SECONDS = 15;

async function openAndroidSettings(action: string, withPackage: boolean) {
  try {
    await startActivityAsync(action, withPackage ? { data: `package:${PACKAGE}` } : undefined);
  } catch {
    try {
      await startActivityAsync('android.settings.APPLICATION_DETAILS_SETTINGS', {
        data: `package:${PACKAGE}`,
      });
    } catch {
      // No settings screen to open on this phone.
    }
  }
}

export default function AdhanSettingsScreen() {
  const glass = useGlassPalette();
  const database = useSQLiteContext();
  const [settings, setSettings] = useState<AdhanSettings>(DEFAULT_ADHAN_SETTINGS);
  const [notice, setNotice] = useState('');
  const [barOn, setBarOn] = useState(true);
  const [barReport, setBarReport] = useState('');
  const [barChecking, setBarChecking] = useState(false);
  const [previewing, setPreviewing] = useState<MuezzinId | null>(null);
  const player = useAudioPlayer(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void loadAdhanSettings(database).then(setSettings);
    void loadPrayerBarEnabled(database).then(setBarOn);
  }, [database]);

  const stopPreview = useCallback(() => {
    if (stopTimer.current) {
      clearTimeout(stopTimer.current);
      stopTimer.current = null;
    }
    try {
      player.pause();
    } catch {
      // Player already released.
    }
    setPreviewing(null);
  }, [player]);

  useEffect(() => stopPreview, [stopPreview]);

  const apply = async (next: AdhanSettings) => {
    setSettings(next);
    try {
      await saveAdhanSettings(database, next);
      const count = await syncAdhanNotifications(database);
      setNotice(
        next.enabled && count === 0
          ? 'لم يُضبط أي تنبيه: اسمح بالإشعارات للتطبيق من إعدادات الهاتف.'
          : '',
      );
    } catch (error) {
      console.error('تعذر حفظ إعدادات الأذان.', error);
      setNotice('تعذر حفظ الإعدادات.');
    }
  };

  const toggleBar = async (value: boolean) => {
    setBarOn(value);
    try {
      await savePrayerBarEnabled(database, value);
      const shown = await syncPrayerBar(database);
      setNotice(
        value && !shown && Platform.OS === 'android'
          ? 'تعذر إظهار شريط الصلاة: اسمح بالإشعارات للتطبيق من إعدادات الهاتف.'
          : '',
      );
    } catch (error) {
      console.error('تعذر حفظ إعداد شريط الصلاة.', error);
      setNotice('تعذر حفظ الإعداد.');
    }
  };

  const [testMsg, setTestMsg] = useState('');
  const runTest = async () => {
    setTestMsg('');
    try {
      const allowed = await ensureNotificationPermission();
      if (!allowed) {
        setTestMsg('الإشعارات غير مسموحة للتطبيق، فعّلها أولا.');
        return;
      }
      const failure = await scheduleTestAdhan(database);
      setTestMsg(
        failure
          ? `تعذر ضبط التجربة: ${failure}`
          : 'اتضبط أذان تجريبي بعد ١٠ ثواني. اقفل الشاشة الآن وانتظر. بعدها اضغط "فحص الشريط والأذان" للنتيجة.',
      );
    } catch (error) {
      setTestMsg(`تعذر ضبط التجربة: ${String(error)}`);
    }
  };

  const checkBar = async () => {
    setBarChecking(true);
    setBarReport('');
    try {
      const bar = await runPrayerBarCheck(database);
      setBarReport(`${bar}\n\nالأذان:\n${adhanCheckReport()}`);
    } catch (error) {
      setBarReport(`تعذر الفحص: ${String(error)}`);
    } finally {
      setBarChecking(false);
    }
  };

  const toggleEnabled = async (value: boolean) => {
    if (value && Platform.OS !== 'web') {
      const allowed = await ensureNotificationPermission();
      if (!allowed) {
        setNotice('الإشعارات غير مسموحة للتطبيق. فعّلها من إعدادات الهاتف ثم أعد المحاولة.');
        return;
      }
    }
    await apply({ ...settings, enabled: value });
  };

  const preview = (id: MuezzinId) => {
    if (previewing === id) {
      stopPreview();
      return;
    }
    stopPreview();
    const entry = MUEZZINS.find((item) => item.id === id);
    if (!entry) {
      return;
    }
    try {
      player.replace(entry.audio);
      player.play();
      setPreviewing(id);
      stopTimer.current = setTimeout(stopPreview, PREVIEW_SECONDS * 1000);
    } catch {
      setNotice('تعذر تشغيل المعاينة.');
    }
  };

  const nativeStatus = nativeAdhanStatus();
  const credits = MUEZZINS.filter((entry) => entry.credit);

  return (
    <GlassBackground palette={glass}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.topRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="رجوع" onPress={() => router.back()}>
              <GlassCard palette={glass} style={styles.back}>
                <Ionicons name="chevron-forward" size={22} color={glass.text} />
              </GlassCard>
            </Pressable>
            <View style={styles.titleGroup}>
              <Text style={[styles.title, { color: glass.text }]}>إعدادات الأذان</Text>
              <Text style={[styles.caption, { color: glass.textSecondary }]}>
                التنبيه بصوت الأذان عند دخول الوقت
              </Text>
            </View>
          </View>

          <GlassCard palette={glass} style={styles.row}>
            <Switch value={settings.enabled} onValueChange={(v) => void toggleEnabled(v)} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: glass.text }]}>تفعيل الأذان</Text>
              <Text style={[styles.rowSub, { color: glass.textSecondary }]}>
                يُضبط على مواقيت مدينتك للأيام القادمة
              </Text>
            </View>
          </GlassCard>

          {Platform.OS === 'android' ? (
            <GlassCard palette={glass} style={styles.row}>
              <Switch value={barOn} onValueChange={(v) => void toggleBar(v)} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: glass.text }]}>شريط الصلاة في الإشعارات</Text>
                <Text style={[styles.rowSub, { color: glass.textSecondary }]}>
                  الصلاة القادمة بعدّ تنازلي، وما مضى من الصلاة السابقة، والتاريخ الهجري
                </Text>
              </View>
            </GlassCard>
          ) : null}
          {Platform.OS === 'android' ? (
            <Pressable accessibilityRole="button" disabled={barChecking} onPress={() => void checkBar()}>
              <GlassCard palette={glass} style={styles.row}>
                <Ionicons name="pulse" size={20} color={glass.textSecondary} />
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: glass.text }]}>
                    {barChecking ? 'جارٍ الفحص...' : 'فحص الشريط والأذان'}
                  </Text>
                  {barReport ? (
                    <Text selectable style={[styles.rowSub, { color: glass.textSecondary }]}>
                      {barReport}
                    </Text>
                  ) : null}
                </View>
              </GlassCard>
            </Pressable>
          ) : null}

          {Platform.OS === 'android' ? (
            <Pressable accessibilityRole="button" onPress={() => void runTest()}>
              <GlassCard palette={glass} style={styles.row}>
                <Ionicons name="timer-outline" size={20} color={glass.textSecondary} />
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: glass.text }]}>تجربة: أذان بعد ١٠ ثواني</Text>
                  {testMsg ? (
                    <Text selectable style={[styles.rowSub, { color: glass.textSecondary }]}>
                      {testMsg}
                    </Text>
                  ) : null}
                </View>
              </GlassCard>
            </Pressable>
          ) : null}

          {notice ? <Text style={[styles.notice, { color: glass.gold }]}>{notice}</Text> : null}

          <Text style={[styles.section, { color: glass.gold }]}>صوت المؤذن</Text>
          {MUEZZINS.map((entry) => {
            const on = settings.muezzin === entry.id;
            return (
              <Pressable
                key={entry.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => void apply({ ...settings, muezzin: entry.id })}
              >
                <GlassCard palette={glass} active={on} style={styles.row}>
                  <View style={[styles.radio, { borderColor: on ? glass.gold : glass.textSecondary }]}>
                    {on ? <View style={[styles.radioDot, { backgroundColor: glass.gold }]} /> : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`معاينة ${entry.name}`}
                    onPress={() => preview(entry.id)}
                    hitSlop={8}
                    style={[styles.previewBtn, { borderColor: glass.cardBorder }]}
                  >
                    <Ionicons
                      name={previewing === entry.id ? 'stop' : 'play'}
                      size={14}
                      color={glass.primary}
                    />
                    <Text style={[styles.previewText, { color: glass.primary }]}>
                      {previewing === entry.id ? 'إيقاف' : 'معاينة'}
                    </Text>
                  </Pressable>
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: glass.text }]}>{entry.name}</Text>
                    <Text style={[styles.rowSub, { color: glass.textSecondary }]}>{entry.note}</Text>
                  </View>
                </GlassCard>
              </Pressable>
            );
          })}

          <Text style={[styles.section, { color: glass.gold }]}>الصلوات</Text>
          {ADHAN_PRAYERS.map((id) => (
            <GlassCard key={id} palette={glass} style={[styles.row, styles.rowSmall]}>
              <Switch
                value={settings.prayers[id]}
                onValueChange={(v) =>
                  void apply({ ...settings, prayers: { ...settings.prayers, [id]: v } })
                }
              />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: glass.text }]}>{PRAYER_LABELS[id]}</Text>
              </View>
            </GlassCard>
          ))}

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/adhan', params: { prayer: 'dhuhr' } })}
          >
            <GlassCard palette={glass} style={styles.row}>
              <Ionicons name="chevron-back" size={20} color={glass.textSecondary} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: glass.text }]}>تجربة شاشة الأذان الآن</Text>
                <Text style={[styles.rowSub, { color: glass.textSecondary }]}>
                  تفتح الشاشة وتشغّل الأذان المختار كاملا
                </Text>
              </View>
            </GlassCard>
          </Pressable>

          <Pressable accessibilityRole="button" onPress={() => router.push('/adhan-images')}>
            <GlassCard palette={glass} style={styles.row}>
              <Ionicons name="chevron-back" size={20} color={glass.textSecondary} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: glass.text }]}>صور شاشة الأذان</Text>
                <Text style={[styles.rowSub, { color: glass.textSecondary }]}>
                  اختر الصور التي تظهر وأخفِ ما لا تريده
                </Text>
              </View>
            </GlassCard>
          </Pressable>

          {Platform.OS === 'android' ? (
            <GlassCard palette={glass} style={styles.hint}>
              <Text style={[styles.rowTitle, { color: glass.gold }]}>لضمان وصول الأذان في وقته</Text>
              <Text style={[styles.rowSub, { color: glass.text }]}>
                اسمح بالتنبيهات الدقيقة، واجعل بطارية التطبيق «غير مقيّدة». بعض الهواتف توقف
                التطبيقات المغلقة وتؤخر التنبيهات حتى تسمح بذلك.
              </Text>
              {nativeStatus && !nativeStatus.exact ? (
                <Text style={[styles.rowSub, { color: glass.gold }]}>
                  التنبيهات الدقيقة غير مسموحة الآن، فقد يتأخر الأذان دقائق. اضغط «التنبيهات الدقيقة».
                </Text>
              ) : null}
              {nativeStatus && !nativeStatus.fullScreen ? (
                <Text style={[styles.rowSub, { color: glass.gold }]}>
                  فتح الشاشة تلقائيا غير مسموح: ستظهر إشعارا بصوت الأذان وتفتح الشاشة بالضغط عليه.
                  اسمح بذلك من إعدادات التطبيق (الإشعارات ثم ملء الشاشة).
                </Text>
              ) : null}
              <View style={styles.hintButtons}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void openAndroidSettings('android.settings.REQUEST_SCHEDULE_EXACT_ALARM', true)}
                  style={[styles.hintBtn, { backgroundColor: glass.primary }]}
                >
                  <Text style={styles.hintBtnText}>التنبيهات الدقيقة</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void openAndroidSettings('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS', false)}
                  style={[styles.hintBtn, { backgroundColor: glass.primary }]}
                >
                  <Text style={styles.hintBtnText}>البطارية</Text>
                </Pressable>
              </View>
            </GlassCard>
          ) : null}

          {credits.length > 0 ? (
            <View style={styles.credits}>
              {credits.map((entry) => (
                <Text key={entry.id} style={[styles.rowSub, { color: glass.textSecondary }]}>
                  {entry.credit}
                </Text>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.six, gap: 8 },
  topRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: Spacing.three, paddingTop: Spacing.two, marginBottom: 6 },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  titleGroup: { flex: 1, alignItems: 'flex-end' },
  title: { fontSize: 28, fontWeight: '700' },
  caption: { fontSize: 13 },
  section: { fontSize: 14, fontWeight: '700', marginTop: 10, marginBottom: 2, textAlign: 'right' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
  },
  rowSmall: { minHeight: 48 },
  rowText: { flex: 1, alignItems: 'flex-end' },
  rowTitle: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  rowSub: { fontSize: 12, textAlign: 'right', lineHeight: 20 },
  notice: { fontSize: 13, textAlign: 'right', lineHeight: 22 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  previewBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99, borderWidth: 1 },
  previewText: { fontSize: 12 },
  hint: { padding: 14, borderRadius: 18, gap: 6 },
  hintButtons: { flexDirection: 'row-reverse', gap: 8, marginTop: 6 },
  hintBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 99 },
  hintBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  credits: { marginTop: 8, gap: 2 },
});
