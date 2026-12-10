import { Ionicons } from '@expo/vector-icons';
import { useChapterAutoStart, useTourAnchor } from '@/features/onboarding';
import { startActivityAsync } from 'expo-intent-launcher';
import { useAudioPlayer } from 'expo-audio';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { toArabicNumbers } from '@/features/home/utils/format';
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
import { FAJR_ADHAN, MUEZZINS, voiceName, type MuezzinId } from '@/features/prayer/data/adhan-media';
import { DOWNLOADABLE_VOICES, type DownloadableVoice } from '@/features/prayer/data/adhan-voices';
import {
  downloadVoice,
  downloadedVoicePath,
  isVoiceDownloaded,
} from '@/features/prayer/services/adhan-voice-files';
import {
  ensureNotificationPermission,
  PRAYER_LABELS,
  syncAdhanNotifications,
} from '@/features/prayer/services/adhan-scheduler';
import {
  ADHAN_PRAYERS,
  DEFAULT_ADHAN_SETTINGS,
  loadAdhanSettings,
  muezzinIdFor,
  saveAdhanSettings,
  type AdhanPrayerId,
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
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [sheet, setSheet] = useState<AdhanPrayerId | null>(null);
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

  const preview = (key: string, audio: number | { uri: string }) => {
    if (previewing === key) {
      stopPreview();
      return;
    }
    stopPreview();
    try {
      player.replace(audio);
      player.play();
      setPreviewing(key);
      stopTimer.current = setTimeout(stopPreview, PREVIEW_SECONDS * 1000);
    } catch {
      setNotice('تعذر تشغيل المعاينة.');
    }
  };

  const closeSheet = () => {
    stopPreview();
    setSheet(null);
  };

  // Fajr only offers voices that have a real Fajr adhan (with «الصلاة خير من النوم»).
  type SheetOption = { id: string; name: string; audio: number | null; voice: DownloadableVoice | null };
  const sheetOptions = (prayer: AdhanPrayerId): SheetOption[] =>
    prayer === 'fajr'
      ? [{ id: 'alafasy', name: 'مشاري راشد العفاسي', audio: FAJR_ADHAN.audio as number, voice: null }]
      : [
          ...MUEZZINS.map((entry) => ({ id: entry.id, name: entry.name, audio: entry.audio, voice: null })),
          ...DOWNLOADABLE_VOICES.map((voice) => ({ id: voice.id, name: voice.name, audio: null, voice })),
        ];

  const choose = async (prayer: AdhanPrayerId, entry: SheetOption) => {
    if (entry.voice && !isVoiceDownloaded(entry.voice.id)) {
      if (downloading) {
        return;
      }
      setDownloading(entry.id);
      try {
        await downloadVoice(entry.voice);
      } catch {
        setNotice('تعذر تحميل هذا الأذان. تأكد من الإنترنت وجرب مرة أخرى.');
        setDownloading(null);
        return;
      }
      setDownloading(null);
      setNotice('');
    }
    await apply({ ...settings, prayerMuezzin: { ...settings.prayerMuezzin, [prayer]: entry.id } });
  };

  const nativeStatus = nativeAdhanStatus();
  const credits = MUEZZINS.filter((entry) => entry.credit);

  const tourScrollRef = useRef<ScrollViewInstance>(null);
  const enableAnchor = useTourAnchor('adhan-enable', { scrollRef: tourScrollRef });
  const stripAnchor = useTourAnchor('adhan-strip', { scrollRef: tourScrollRef });
  const muezzinAnchor = useTourAnchor('adhan-muezzin', { scrollRef: tourScrollRef });
  const imagesAnchor = useTourAnchor('adhan-images', { scrollRef: tourScrollRef });
  useChapterAutoStart('adhan');

  return (
    <GlassBackground palette={glass}>
      <SafeAreaView style={styles.safe}>
        <ScrollView ref={tourScrollRef} contentContainerStyle={styles.content}>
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

          <View ref={enableAnchor}>
          <GlassCard palette={glass} style={styles.row}>
            <Switch value={settings.enabled} onValueChange={(v) => void toggleEnabled(v)} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: glass.text }]}>تفعيل الأذان</Text>
              <Text style={[styles.rowSub, { color: glass.textSecondary }]}>
                يُضبط على مواقيت مدينتك للأيام القادمة
              </Text>
            </View>
          </GlassCard>
          </View>

          {Platform.OS === 'android' ? (
            <View ref={stripAnchor}>
            <GlassCard palette={glass} style={styles.row}>
              <Switch value={barOn} onValueChange={(v) => void toggleBar(v)} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: glass.text }]}>شريط الصلاة في الإشعارات</Text>
                <Text style={[styles.rowSub, { color: glass.textSecondary }]}>
                  الصلاة القادمة بعدّ تنازلي، وما مضى من الصلاة السابقة، والتاريخ الهجري
                </Text>
              </View>
            </GlassCard>
            </View>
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

          {notice ? <Text style={[styles.notice, { color: glass.gold }]}>{notice}</Text> : null}

          <Text style={[styles.section, { color: glass.gold }]}>الصلوات</Text>
          <View ref={muezzinAnchor}>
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
                <Text style={[styles.rowSub, { color: glass.textSecondary }]}>
                  {id === 'fajr' ? 'مشاري راشد العفاسي' : voiceName(muezzinIdFor(settings, id))}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`صوت أذان ${PRAYER_LABELS[id]}`}
                onPress={() => setSheet(id)}
                hitSlop={8}
                style={[styles.soundBtn, { backgroundColor: glass.chip, borderColor: glass.cardBorder }]}
              >
                <Ionicons name="volume-high" size={20} color={glass.gold} />
              </Pressable>
            </GlassCard>
          ))}
          </View>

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

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/adhan', params: { prayer: 'fajr' } })}
          >
            <GlassCard palette={glass} style={styles.row}>
              <Ionicons name="chevron-back" size={20} color={glass.textSecondary} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: glass.text }]}>تجربة أذان الفجر الآن</Text>
              </View>
            </GlassCard>
          </Pressable>

          <Pressable
            ref={imagesAnchor}
            accessibilityRole="button"
            onPress={() => router.push('/adhan-images')}>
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
      <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={closeSheet}>
        <Pressable style={styles.scrim} onPress={closeSheet} accessibilityLabel="إغلاق" />
        {sheet ? (
          <View style={[styles.sheet, { backgroundColor: glass.dark ? '#12463A' : '#F3F7F3', borderColor: glass.gold }]}>
            <View style={styles.grab} />
            <Text style={[styles.sheetTitle, { color: glass.text }]}>{`صوت أذان ${PRAYER_LABELS[sheet]}`}</Text>
            <ScrollView style={styles.sheetList}>
              {sheetOptions(sheet).map((entry) => {
                const on = (sheet === 'fajr' ? 'alafasy' : muezzinIdFor(settings, sheet)) === entry.id;
                return (
                  <Pressable
                    key={entry.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    onPress={() => void choose(sheet, entry)}
                    style={[styles.opt, { borderBottomColor: glass.cardBorder }]}
                  >
                    <View style={[styles.radio, { borderColor: on ? glass.gold : glass.textSecondary }]}>
                      {on ? <View style={[styles.radioDot, { backgroundColor: glass.gold }]} /> : null}
                    </View>
                    <Text style={[styles.optName, { color: glass.text }]}>{entry.name}</Text>
                    {entry.voice && !isVoiceDownloaded(entry.voice.id) ? (
                      <Text style={[styles.previewText, { color: glass.gold }]}>
                        {downloading === entry.id
                          ? 'جارٍ التحميل...'
                          : `تحميل ${toArabicNumbers(Math.max(0.1, Math.round(entry.voice.bytes / 100000) / 10))} م.ب`}
                      </Text>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`معاينة ${entry.name}`}
                        onPress={() => {
                          const audio = entry.voice
                            ? { uri: `file://${downloadedVoicePath(entry.voice.id) ?? ''}` }
                            : entry.audio;
                          if (audio) {
                            preview(`${sheet}-${entry.id}`, audio);
                          }
                        }}
                        hitSlop={8}
                        style={[styles.previewBtn, { borderColor: glass.cardBorder }]}
                      >
                        <Ionicons
                          name={previewing === `${sheet}-${entry.id}` ? 'stop' : 'play'}
                          size={14}
                          color={glass.primary}
                        />
                        <Text style={[styles.previewText, { color: glass.primary }]}>
                          {previewing === `${sheet}-${entry.id}` ? 'إيقاف' : 'معاينة'}
                        </Text>
                      </Pressable>
                    )}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
      </Modal>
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
  soundBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 26, maxHeight: '70%' },
  grab: { alignSelf: 'center', width: 44, height: 4, borderRadius: 2, backgroundColor: 'rgba(128,128,128,0.5)', marginBottom: 10 },
  sheetTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 6 },
  sheetList: { flexGrow: 0 },
  opt: { flexDirection: 'row-reverse', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  optName: { flex: 1, fontSize: 16, textAlign: 'right' },
  hint: { padding: 14, borderRadius: 18, gap: 6 },
  hintButtons: { flexDirection: 'row-reverse', gap: 8, marginTop: 6 },
  hintBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 99 },
  hintBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  credits: { marginTop: 8, gap: 2 },
});
