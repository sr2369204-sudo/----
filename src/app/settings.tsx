import { Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { resolveNativeTextPreference } from '@/features/reader/services/native-text-default';
import { getInstalledNativeVersion } from '@/constants/release';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSQLiteContext } from 'expo-sqlite';
import * as Updates from 'expo-updates';

import { Spacing } from '@/constants/theme';
import { ReciterPickerDialog } from '@/features/reader/components/RecitationPlayer';
import { RewayahPickerDialog } from '@/features/settings/components/recitation-download-dialogs';
import {
  quranContentProvider,
  reciterForRewayah,
  type Rewayah,
} from '@/features/quran/services/content-provider';
import type { QuranSurahSummary } from '@/features/quran/types';
import { LocalQuranCache } from '@/features/quran/services/local-quran-cache';
import { normalizeSurahSearch } from '@/features/quran/services/surah-search';
import {
  cancelRecitationDownload,
  getRecitationDownloadSnapshot,
  startRecitationDownload,
  subscribeRecitationDownload,
} from '@/features/reader/services/recitation-download-store';
import {
  downloadPercent,
  downloadProgressLine,
  filePercentOf,
  type RecitationFileProgress,
} from '@/features/reader/services/recitation-download-state';
import {
  deleteRecitations,
  getRecitationStoredBytes,
  getRecitationSurahStatuses,
  type RecitationDownloadProgress,
  type SurahDownloadState,
} from '@/features/reader/services/recitation-offline';
import { confirmDelete } from '@/components/confirm-delete';
import { formatMegabytes } from '@/features/settings/utils/format';
import {
  DEFAULT_READER_TOOLBAR_SHAPE,
  READER_TOOLBAR_SHAPE_OPTIONS,
  isReaderToolbarShape,
  useReaderPreferencesStore,
  type ThemePreference,
} from '@/features/reader/state/reader-preferences-store';
import { useTheme } from '@/hooks/use-theme';
import { BackupCard } from '@/features/settings/components/backup-card';
import { OfflineMushafCard } from '@/features/settings/components/offline-mushaf-card';
import { WordAudioCard } from '@/features/settings/components/word-audio-card';
import { openChapter, useChapterAutoStart, useTourAnchor } from '@/features/onboarding';
import { useDeveloperOptionsStore } from '@/features/settings/state/developer-options-store';
import { useGentleReminderStore } from '@/features/reminders/state/gentle-reminder-store';

import { friendlyError } from '@/features/errors/friendly-error';
const themeOptions: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'تلقائي' },
  { value: 'light', label: 'فاتح' },
  { value: 'dark', label: 'داكن' },
  { value: 'night', label: 'ليلي' },
];

/**
 * The reader-tools card is hidden on his request (7 Dec 2026). The controls and
 * the values they write stay in the code; only the card is off the screen.
 */
const DISPLAY_PREFERENCES_VISIBLE = false;

/** Shipped defaults for the reader tools and verse marks. */
const DISPLAY_DEFAULT_TOOLBAR_SIZE = 44;
const DISPLAY_DEFAULT_MARKER_SCALE = 1.1;


export default function SettingsScreen() {
  const colors = useTheme();
  const appVersion = Constants.expoConfig?.version;
  // Which build a report came from: the native version he installed plus the OTA
  // the app is actually running. `updateId` is null in a dev build and on a
  // fresh install before any update has landed, so those say so instead of
  // printing nothing.
  const updateId = Updates.updateId;
  const updateChannel = Updates.channel;
  const buildLine = updateId
    ? `تحديث ${updateId.slice(0, 8)}${updateChannel ? ` · ${updateChannel}` : ''}`
    : 'بدون تحديث';
  const database = useSQLiteContext();
  const themePreference = useReaderPreferencesStore((state) => state.themePreference);
  const storedReciterId = useReaderPreferencesStore((state) => state.reciterId);
  const rewayah = useReaderPreferencesStore((state) => state.rewayah);
  // The reciter shown is the one the chosen riwaya owns, so a Hafs id left in
  // storage never shows as the pick under شعبة.
  const reciterId = reciterForRewayah(rewayah, storedReciterId);
  const savedError = useReaderPreferencesStore((state) => state.error);
  const setPreferences = useReaderPreferencesStore((state) => state.setPreferences);
  const setPreferenceError = useReaderPreferencesStore((state) => state.setError);
  // The Haram reciter is only offered while the developer switch is on, and
  // both the reader and this screen read the same switch.
  const haramReciterEnabled = useDeveloperOptionsStore((state) => state.haramReciter);
  const gentleReminderEnabled = useGentleReminderStore((state) => state.enabled);
  const setGentleReminderEnabled = useGentleReminderStore((state) => state.setEnabled);
  const [saving, setSaving] = useState(false);
  const [recitationPickerOpen, setRecitationPickerOpen] = useState(false);
  const [recitationStatuses, setRecitationStatuses] = useState<Record<number, boolean>>({});
  // The download lives outside this screen, so leaving Settings and coming back
  // shows the same percentage, counts and sheikh instead of an empty box.
  const downloadSnapshot = useSyncExternalStore(
    subscribeRecitationDownload,
    getRecitationDownloadSnapshot,
    getRecitationDownloadSnapshot,
  );
  const recitationDownloading = downloadSnapshot?.running ?? false;
  const surahStates = downloadSnapshot?.surahs ?? {};
  const [recitationRevision, setRecitationRevision] = useState(0);
  // The download asks for its own riwaya and sheikh instead of reading the
  // favourite reciter list, which no longer exists. Until he picks one, the
  // download is for the voice the reader is on.
  const [downloadStep, setDownloadStep] = useState<'closed' | 'rewayah' | 'sheikh'>('closed');
  const [downloadRewayah, setDownloadRewayah] = useState<Rewayah>(rewayah);
  const [downloadReciterChoice, setDownloadReciterChoice] = useState<number | null>(null);
  const downloadReciterId = downloadReciterChoice ?? reciterId;
  // The folder is listed again only when the reciter or the stored files change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recitationBytes = useMemo(() => getRecitationStoredBytes(downloadReciterId), [downloadReciterId, recitationRevision]);

  const quranCache = useMemo(() => new LocalQuranCache(database), [database]);
  // The sheikh list of the riwaya chosen in the download box. The Haram
  // reciter is left out unless the developer switch in this screen asks for
  // it, the same way the reader's own list does.
  const downloadRecitersQuery = useQuery({
    queryKey: ['quran', 'reciters', downloadRewayah, haramReciterEnabled],
    queryFn: () =>
      quranContentProvider.getReciters(downloadRewayah, {
        includeExperimental: haramReciterEnabled,
      }),
    staleTime: 24 * 60 * 60 * 1000,
    enabled: downloadStep === 'sheikh',
  });
  const directoryQuery = useQuery({
    queryKey: ['quran', 'offline-directory'],
    queryFn: () => quranCache.loadSurahDirectory(),
    staleTime: Infinity,
  });

  const readerDisplayQuery = useQuery({
    queryKey: ['settings', 'display-preferences'],
    queryFn: async () => {
      const rows = await database.getAllAsync<{ key: string; value: string }>(
        `SELECT key, value FROM app_settings WHERE key IN ('reader.toolbarSize', 'reader.toolbarShape', 'reader.markerScale', 'reader.nativeText')`,
      );
      const values = new Map(rows.map((row) => [row.key, row.value]));
      const savedShape = values.get('reader.toolbarShape') ?? DEFAULT_READER_TOOLBAR_SHAPE;
      return {
        toolbarSize: Math.min(56, Math.max(32, Number(values.get('reader.toolbarSize') ?? DISPLAY_DEFAULT_TOOLBAR_SIZE) || DISPLAY_DEFAULT_TOOLBAR_SIZE)),
        toolbarShape: isReaderToolbarShape(savedShape) ? savedShape : DEFAULT_READER_TOOLBAR_SHAPE,
        markerScale: Math.min(1.8, Math.max(0.8, Number(values.get('reader.markerScale') ?? DISPLAY_DEFAULT_MARKER_SCALE) || DISPLAY_DEFAULT_MARKER_SCALE)),
        nativeText: resolveNativeTextPreference(values.get('reader.nativeText'), getInstalledNativeVersion()),
      };
    },
    staleTime: Infinity,
  });

  async function writeSetting(key: string, value: string): Promise<void> {
    await database.runAsync(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      value,
      new Date().toISOString(),
    );
  }

  async function savePreference(key: 'theme' | 'reciterId' | 'reader.toolbarSize' | 'reader.toolbarShape' | 'reader.markerScale' | 'reader.nativeText', value: string): Promise<void> {
    setSaving(true);
    setPreferenceError(null);
    try {
      await writeSetting(key, value);
      if (key.startsWith('reader.')) {
        await readerDisplayQuery.refetch();
        return;
      }
      const nextTheme = key === 'theme' ? parseThemePreference(value) : themePreference;
      setPreferences(
        nextTheme,
        key === 'reciterId' ? Number(value) : reciterId,
      );
    } catch (error) {
      setPreferenceError(
        friendlyError(error, 'تعذر حفظ الإعداد على الجهاز.'),
      );
    } finally {
      setSaving(false);
    }
  }

  /** Restores the reader tools and verse marks to their shipped defaults. */
  async function resetDisplayPreferences(): Promise<void> {
    setSaving(true);
    setPreferenceError(null);
    try {
      await writeSetting('reader.toolbarSize', String(DISPLAY_DEFAULT_TOOLBAR_SIZE));
      await writeSetting('reader.toolbarShape', DEFAULT_READER_TOOLBAR_SHAPE);
      await writeSetting('reader.markerScale', String(DISPLAY_DEFAULT_MARKER_SCALE));
      await readerDisplayQuery.refetch();
    } catch (error) {
      setPreferenceError(
        friendlyError(error, 'تعذر إعادة الضبط.'),
      );
    } finally {
      setSaving(false);
    }
  }

  function downloadRecitations(surahNumbers: number[]): void {
    setPreferenceError(null);
    const reciterName =
      downloadRecitersQuery.data?.find((reciter) => reciter.id === downloadReciterId)?.name ?? '';
    startRecitationDownload(downloadReciterId, reciterName, surahNumbers);
  }

  function removeRecitations(): void {
    confirmDelete(
      'حذف التلاوات المحمّلة؟',
      'ستُحذف تلاوات الشيخ المختار من جهازك لتوفير المساحة، ويمكنك تحميلها مرة أخرى.',
      () => {
        try {
          deleteRecitations(downloadReciterId);
          setRecitationStatuses({});
          setRecitationRevision((value) => value + 1);
        } catch (error) {
          setPreferenceError(friendlyError(error, 'تعذر حذف التلاوات المحمّلة.'));
        }
      },
    );
  }

  /** Opens the download flow: the riwaya, then the sheikh, then the surahs. */
  function openDownloadFlow(): void {
    setDownloadRewayah(rewayah);
    setDownloadReciterChoice(null);
    setDownloadStep('rewayah');
  }

  function chooseDownloadRewayah(nextRewayah: Rewayah): void {
    setDownloadRewayah(nextRewayah);
    // The riwaya owns its reciters, so the stored id of the other one is not
    // offered here; it opens on the reciter that riwaya plays by default.
    setDownloadReciterChoice(reciterForRewayah(nextRewayah, downloadReciterId));
    setDownloadStep('sheikh');
  }

  function chooseDownloadReciter(nextReciterId: number): void {
    setDownloadReciterChoice(nextReciterId);
    setDownloadStep('closed');
    setRecitationPickerOpen(true);
  }

  const refreshRecitationStatuses = useCallback(async (): Promise<void> => {
    if (!directoryQuery.data?.surahs) {
      return;
    }
    setRecitationStatuses(
      await getRecitationSurahStatuses(downloadReciterId, directoryQuery.data.surahs),
    );
  }, [directoryQuery.data, downloadReciterId]);

  // The download finishes wherever the reader happens to be, so the statuses and
  // the stored size are refreshed here when it ends, not inside the button that
  // started it.
  const downloadWasRunning = useRef(false);
  useEffect(() => {
    const running = downloadSnapshot?.running ?? false;
    if (downloadWasRunning.current && !running) {
      void refreshRecitationStatuses();
      setRecitationRevision((value) => value + 1);
      if (downloadSnapshot?.error) {
        setPreferenceError(downloadSnapshot.error);
      }
    }
    downloadWasRunning.current = running;
  }, [downloadSnapshot, refreshRecitationStatuses, setPreferenceError]);

  const tourScrollRef = useRef<ScrollViewInstance>(null);
  const appearanceAnchor = useTourAnchor('settings-appearance', { scrollRef: tourScrollRef });
  const offlineAnchor = useTourAnchor('settings-offline', { scrollRef: tourScrollRef });
  const downloadsAnchor = useTourAnchor('settings-downloads', { scrollRef: tourScrollRef });
  const backupAnchor = useTourAnchor('settings-backup', { scrollRef: tourScrollRef });
  useChapterAutoStart('settings');

  return (
    <SafeAreaView style={StyleSheet.flatten([styles.safeArea, { backgroundColor: colors.background }])}>
      <ScrollView ref={tourScrollRef} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Link href="/" replace asChild>
            <Pressable
              style={StyleSheet.flatten([
                styles.backButton,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ])}>
              <Text style={[styles.backText, { color: colors.primary }]}>الرئيسية</Text>
            </Pressable>
          </Link>
          <Text style={[styles.title, { color: colors.text }]}>الإعدادات</Text>
        </View>

        <View
          ref={appearanceAnchor}
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>المظهر</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            اختر المظهر الذي يناسب وقت قراءتك. «داكن» يُبقي صفحات المصحف على لونها الفاتح، بينما «ليلي» يجعل المصحف نفسه داكنًا بخلفية سوداء.
          </Text>
          <View style={styles.optionRow}>
            {themeOptions.map((option) => {
              const selected = themePreference === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  disabled={saving}
                  onPress={() => void savePreference('theme', option.value)}
                  style={[
                    styles.option,
                    {
                      backgroundColor: selected ? colors.backgroundSelected : colors.background,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}>
                  <Text style={[styles.optionText, { color: selected ? colors.primary : colors.text }]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* The reader keeps its shipped display values: the card is hidden on
            his request (7 Dec 2026) and the code behind it is left in place. */}
        {DISPLAY_PREFERENCES_VISIBLE && (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>عرض المصحف</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>عدّل حجم أدوات التحديد وشكلها. التغيير يظهر عند الرجوع للمصحف.</Text>
          <DisplaySizeControl
            label="حجم أدوات التحديد"
            value={readerDisplayQuery.data?.toolbarSize ?? DISPLAY_DEFAULT_TOOLBAR_SIZE}
            minimum={32}
            maximum={56}
            colors={colors}
            disabled={saving}
            onChange={(value) => void savePreference('reader.toolbarSize', String(value))}
          />
          <DisplaySizeControl
            label="حجم أرقام الآيات وعلامات الأرباع"
            value={Math.round((readerDisplayQuery.data?.markerScale ?? DISPLAY_DEFAULT_MARKER_SCALE) * 100)}
            minimum={80}
            maximum={180}
            step={10}
            colors={colors}
            disabled={saving}
            onChange={(value) => void savePreference('reader.markerScale', String(value / 100))}
          />
          <Text style={[styles.body, { color: colors.text }]}>شكل الأدوات</Text>
          <View style={styles.optionRow}>
            {READER_TOOLBAR_SHAPE_OPTIONS.map((option) => {
              const selected = (readerDisplayQuery.data?.toolbarShape ?? DEFAULT_READER_TOOLBAR_SHAPE) === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  disabled={saving}
                  onPress={() => void savePreference('reader.toolbarShape', option.value)}
                  style={[
                    styles.option,
                    {
                      backgroundColor: selected ? colors.backgroundSelected : colors.background,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}>
                  <Text style={[styles.optionText, { color: selected ? colors.primary : colors.text }]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => void resetDisplayPreferences()}
            style={[styles.wideButton, { backgroundColor: colors.background, borderColor: colors.border }]}>
            <Ionicons name="refresh-outline" size={18} color={colors.text} />
            <Text style={[styles.primaryButtonText, { color: colors.text }]}>الوضع الافتراضي</Text>
          </Pressable>
        </View>

        )}

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <View style={[styles.sectionIcon, { backgroundColor: colors.backgroundSelected }]}>
              <Ionicons name="flash-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.sectionHeading}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>العرض النصي السريع</Text>
              <Text style={[styles.body, { color: colors.textSecondary }]}>
                الصفحات نص أصلي من داخل التطبيق، تفتح وتتقلب فورًا من غير تحميل. لو حصلت أي مشكلة أطفئه ويرجع العرض القديم كما هو.
              </Text>
            </View>
            <Switch
              accessibilityLabel="العرض النصي السريع"
              value={readerDisplayQuery.data?.nativeText ?? false}
              onValueChange={(value) => void savePreference('reader.nativeText', String(value))}
              trackColor={{ false: colors.border, true: colors.primary }}
            />
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <View style={[styles.sectionIcon, { backgroundColor: colors.backgroundSelected }]}>
              <Ionicons name="heart-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.sectionHeading}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>تذكير لطيف</Text>
              <Text style={[styles.body, { color: colors.textSecondary }]}>
                كل خمس دقائق أثناء استخدام التطبيق تظهر رسالة صغيرة هادئة: صلاة على النبي ﷺ، ودعاء، وذكر. تختفي وحدها ولا تعطل القراءة.
              </Text>
            </View>
            <Switch
              accessibilityLabel="التذكير اللطيف كل خمس دقائق"
              value={gentleReminderEnabled}
              onValueChange={setGentleReminderEnabled}
              trackColor={{ false: colors.border, true: colors.primary }}
            />
          </View>
        </View>

        <View ref={offlineAnchor}>
          <OfflineMushafCard />
        </View>

        <WordAudioCard />

        <View
          ref={downloadsAnchor}
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <View style={[styles.sectionIcon, { backgroundColor: colors.backgroundSelected }]}>
              <Ionicons name="musical-notes-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.sectionHeading}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>تلاوات بلا إنترنت</Text>
              <Text style={[styles.body, { color: colors.textSecondary }]}>
                اختر الرواية والشيخ، ثم السور التي تريد سماعها دون اتصال.
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={openDownloadFlow}
            style={[styles.wideButton, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
            <Ionicons name="download-outline" size={18} color={colors.background} />
            <Text style={[styles.primaryButtonText, { color: colors.background }]}>تحميل التلاوات</Text>
          </Pressable>
          {downloadSnapshot && downloadSnapshot.running && (
            <View style={styles.pickerProgress}>
              <View style={styles.progressHeader}>
                <Text style={[styles.progressTitle, { color: colors.text }]}>
                  {downloadProgressLine(downloadSnapshot) ?? 'جارٍ تحميل التلاوة…'}
                </Text>
                <Text style={[styles.progressPercent, { color: colors.primary }]}>
                  {`${toArabicNumbers(downloadPercent(downloadSnapshot) ?? 0)}٪`}
                </Text>
              </View>
              <DownloadProgressBar
                progress={(downloadPercent(downloadSnapshot) ?? 0) / 100}
                colors={colors}
              />
            </View>
          )}
          {downloadSnapshot && !downloadSnapshot.running && downloadSnapshot.error && (
            <Text style={[styles.body, { color: FAILED_COLOR }]}>{downloadSnapshot.error}</Text>
          )}
          {recitationBytes > 0 && (
            <>
              <Text style={[styles.body, { color: colors.textSecondary }]}>
                {`المحمّل للشيخ المختار: ${formatMegabytes(recitationBytes)} ميجابايت.`}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={removeRecitations}
                style={[styles.wideButton, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <Ionicons name="trash-outline" size={18} color={colors.text} />
                <Text style={[styles.primaryButtonText, { color: colors.text }]}>حذف التلاوات المحمّلة</Text>
              </Pressable>
            </>
          )}
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>الجولة التعريفية</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            جولة قصيرة تشرح مميزات التطبيق واحدة واحدة، وتوقف عند كل حاجة على شاشتها.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="ابدأ الجولة التعريفية"
            onPress={() => openChapter('home')}
            style={({ pressed }) => [
              styles.primaryButton,
              { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
            ]}>
            <Ionicons name="sparkles-outline" size={18} color={colors.onPrimary} />
            <Text style={[styles.primaryButtonText, { color: colors.onPrimary }]}>
              ابدأ الجولة
            </Text>
          </Pressable>
        </View>

        <View ref={backupAnchor}>
          <BackupCard />
        </View>

        {savedError && (
          <Text accessibilityRole="alert" style={styles.error}>
            {savedError}
          </Text>
        )}
        {appVersion && (
          <Text style={[styles.version, { color: colors.textSecondary }]}>
            {`إصدار التطبيق ${appVersion} · ${buildLine}`}
          </Text>
        )}
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          زخرفة رأس السورة مأخوذة من مصحف المدينة النبوية (الطبعة العادية) الصادر عن مجمع الملك فهد
          لطباعة المصحف الشريف، ومرسومة بالمتجهات عبر مشروع quran-ws/quran-assets. أسماء السور بالخط المصحفي من مكتبة QUL (ترخيص CC BY 4.0)، وسورة الفاتحة من عمل RNRCTG على ويكيميديا كومنز (ترخيص CC BY-SA 4.0).
          خط الرسم العثماني في العرض النصي السريع هو خط مجمع الملك فهد لطباعة المصحف الشريف
          (KFGQPC HAFS Uthmanic Script)، مستخدم كما نُشر دون تعديل وبموجب ترخيصه المرافق له.
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          معاني الكلمات القرآنية من مركز تفسير للدراسات القرآنية (Tafsir Center for Quranic Studies, https://tafsir.net)، بترخيص CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). جرى اختيار المعنى الخاص بكل كلمة وضبط ترتيبها مع نص المصحف في التطبيق دون تغيير في نص المعنى سوى حذف علامات التنسيق غير المرئية.
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          ملفات تلاوة ياسر الدوسري وماهر المعيقلي من موقع everyayah.com، وباقي القراء وملفاتهم وتوقيتات الآيات من موقع quran.com.
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          {'تلاوة رواية شعبة عن عاصم للقارئ صابر عبد الحكم من موقع mp3quran.net، وتوقيتات آياتها وكلماتها من Qur\'anic Universal Audio الصادر عن QUD Technologies (https://qud.dev)، مستخدمة داخل التطبيق بموجب ترخيص QUA Dataset License 1.0، ولا تُعرض للتحميل. Credit: QUD Technologies - Qur\'anic Universal Audio (https://qud.dev).'}
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          {'صوت كلمة الشعبة يُشغَّل من تسجيل السورة نفسه على موقع way2quran.com (https://way2quran.com)، وهو التسجيل الذي قيست عليه التوقيتات.'}
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          {'تلاوة «المصحف المجود» للقارئ ماهر المعيقلي وتوقيتات آياتها من موقع mp3quran.net (https://mp3quran.net).'}
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          {'تلاوة محمد عبادة من موقع Way2Quran (https://way2quran.com)، وتوقيتات كلماتها مقيسة على نفس التسجيل.'}
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          {'تلاوة ماهر المعيقلي (مرتل) من موقع everyayah.com (https://everyayah.com)، وتوقيتات كلماتها مقيسة على نفس التسجيل، ولا تُعرض للتحميل.'}
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          {'تلاوة «رمضان ١٤٤٦» للقارئ محمد زاهر البارقي من موقع archive.org (https://archive.org/details/002-1446)، وتوقيتات كلماتها من Quranic Universal Aligner الصادر عن QUD Technologies (https://qud.dev)، مستخدمة داخل التطبيق بموجب ترخيص QUA Dataset License 1.0، ولا تُعرض للتحميل. Credit: QUD Technologies - Qur\'anic Universal Aligner (https://qud.dev).'}
        </Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          صور القرّاء من ويكيميديا كومنز بعد قصّها مربعة: أحمد العجمي (أحمد زين، CC BY-SA 3.0)، سعد الغامدي (هيثم الدخين، CC BY-SA 4.0)، صلاح البدير (Salah Al Budair، CC BY-SA 4.0)، أحمد نعينع (NeinaaQari، CC BY-SA 4.0)، عبدالمحسن القاسم (شيخ شريف، CC BY 4.0)، وصورة صابر عبد الحكم من صفحة القارئ على way2quran.com.
        </Text>
      </ScrollView>

      <RewayahPickerDialog
        visible={downloadStep === 'rewayah'}
        onSelect={chooseDownloadRewayah}
        onClose={() => setDownloadStep('closed')}
      />

      <ReciterPickerDialog
        visible={downloadStep === 'sheikh'}
        colors={colors}
        reciters={downloadRecitersQuery.data ?? []}
        reciterId={downloadReciterId}
        title="اختر الشيخ"
        subtitle={
          downloadRecitersQuery.isPending
            ? 'جارٍ تحميل أسماء الشيوخ…'
            : `${downloadRewayah === 'shubah' ? 'رواية شعبة' : 'رواية حفص'} · ${downloadRecitersQuery.data?.length ?? 0} شيخًا`
        }
        onSelect={chooseDownloadReciter}
        onClose={() => setDownloadStep('closed')}
      />

      <SurahDownloadPicker
        visible={recitationPickerOpen}
        colors={colors}
        surahs={directoryQuery.data?.surahs}
        loading={directoryQuery.isPending}
        failed={Boolean(directoryQuery.error)}
        onRetry={() => void directoryQuery.refetch()}
        onDownloadRecitation={(surahNumbers) => downloadRecitations(surahNumbers)}
        onCancelRecitation={() => cancelRecitationDownload()}
        recitationDownloading={recitationDownloading}
        recitationStatuses={recitationStatuses}
        recitationProgress={
          downloadSnapshot && downloadSnapshot.running
            ? { done: downloadSnapshot.done, total: downloadSnapshot.total }
            : null
        }
        downloadLabel={downloadProgressLine(downloadSnapshot)}
        downloadPercent={downloadPercent(downloadSnapshot)}
        downloadFile={downloadSnapshot?.file ?? null}
        downloadFilePercent={filePercentOf(downloadSnapshot?.file ?? null)}
        surahStates={surahStates}
        onOpen={refreshRecitationStatuses}
        onClose={() => setRecitationPickerOpen(false)}
      />
    </SafeAreaView>
  );
}

type SurahFilter = 'all' | 'missing' | 'saved';

function DisplaySizeControl({
  label,
  value,
  minimum,
  maximum,
  step = 2,
  colors,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  step?: number;
  colors: ReturnType<typeof useTheme>;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.displayControl}>
      <Text style={[styles.body, { color: colors.text }]}>{label}</Text>
      <View style={styles.displayControlActions}>
        <Pressable accessibilityRole="button" accessibilityLabel={`تصغير ${label}`} disabled={disabled || value <= minimum} onPress={() => onChange(value - step)} style={[styles.sizeButton, { backgroundColor: colors.background, borderColor: colors.border }]}><Text style={[styles.sizeButtonText, { color: colors.text }]}>−</Text></Pressable>
        <Text style={[styles.sizeValue, { color: colors.primary }]}>{toArabicNumbers(value)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`تكبير ${label}`} disabled={disabled || value >= maximum} onPress={() => onChange(value + step)} style={[styles.sizeButton, { backgroundColor: colors.background, borderColor: colors.border }]}><Text style={[styles.sizeButtonText, { color: colors.text }]}>+</Text></Pressable>
      </View>
    </View>
  );
}

const surahFilters: { value: SurahFilter; label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'missing', label: 'غير المحمّلة' },
  { value: 'saved', label: 'المحمّلة' },
];

const FAILED_COLOR = '#C0392B';

type SurahRowStatus = {
  label: string;
  progress: number | null;
  icon: 'checkmark-circle' | 'cloud-download-outline' | 'alert-circle' | 'time-outline' | 'sync-outline';
  done: boolean;
  failed: boolean;
};

/** One line of text, an icon and an optional bar for a surah row. */
function describeSurahStatus(
  state: SurahDownloadState | undefined,
  downloading: boolean,
  stored: boolean,
  file: { percent: number; receivedBytes: number; expectedBytes: number } | null = null,
): SurahRowStatus {
  if (state) {
    const finished = state.done + state.failed >= state.total && state.total > 0;
    if (state.failed > 0 && (finished || !downloading)) {
      return { label: `فشل التحميل (${toArabicNumbers(state.failed)} مقطع). أعد المحاولة`, progress: null, icon: 'alert-circle', done: false, failed: true };
    }
    if (state.total > 0 && state.done >= state.total) {
      return { label: 'تم التحميل', progress: null, icon: 'checkmark-circle', done: true, failed: false };
    }
    // A surah that arrives as one whole recording has no finished tracks to
    // count, so its own bytes are the only progress there is.
    if (downloading && file) {
      const sizes =
        file.expectedBytes > 0
          ? ` (${(file.receivedBytes / (1024 * 1024)).toFixed(1)} من ${(file.expectedBytes / (1024 * 1024)).toFixed(1)} ميجابايت)`
          : '';
      return {
        label: `جارٍ التحميل ${toArabicNumbers(file.percent)}٪${sizes}`,
        progress: file.percent / 100,
        icon: 'sync-outline',
        done: false,
        failed: false,
      };
    }
    if (downloading && state.done > 0) {
      const ratio = state.done / state.total;
      return { label: `جارٍ التحميل ${toArabicNumbers(Math.round(ratio * 100))}٪`, progress: ratio, icon: 'sync-outline', done: false, failed: false };
    }
    if (downloading) {
      return { label: 'في الانتظار', progress: null, icon: 'time-outline', done: false, failed: false };
    }
  }
  return stored
    ? { label: 'التلاوة محمّلة', progress: null, icon: 'checkmark-circle', done: true, failed: false }
    : { label: 'التلاوة غير محمّلة', progress: null, icon: 'cloud-download-outline', done: false, failed: false };
}

function SurahDownloadPicker({
  visible,
  colors,
  surahs,
  loading,
  failed,
  onRetry,
  onDownloadRecitation,
  onCancelRecitation,
  recitationDownloading,
  recitationStatuses,
  recitationProgress,
  downloadLabel,
  downloadPercent,
  downloadFile,
  downloadFilePercent,
  surahStates,
  onOpen,
  onClose,
}: {
  visible: boolean;
  colors: ReturnType<typeof useTheme>;
  surahs: QuranSurahSummary[] | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onDownloadRecitation: (surahNumbers: number[]) => void;
  onCancelRecitation: () => void;
  recitationDownloading: boolean;
  recitationStatuses: Record<number, boolean>;
  recitationProgress: RecitationDownloadProgress | null;
  /** Which sheikh is being stored and how far, kept outside the screen. */
  downloadLabel: string | null;
  downloadPercent: number | null;
  downloadFile: RecitationFileProgress | null;
  downloadFilePercent: number | null;
  surahStates: Record<number, SurahDownloadState>;
  onOpen?: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SurahFilter>('all');
  const [selected, setSelected] = useState<number[]>([]);
  useEffect(() => {
    if (visible) {
      onOpen?.();
    }
  }, [onOpen, visible]);

  /** Clears the selection so the sheet always opens fresh. */
  function closePicker(): void {
    setQuery('');
    setFilter('all');
    setSelected([]);
    onClose();
  }

  const normalizedQuery = normalizeSurahSearch(query);
  const visibleSurahs = useMemo(() => {
    if (!surahs) {
      return [];
    }
    return surahs.filter((surah) => {
      const downloaded = recitationStatuses[surah.surahNumber] === true;
      if (filter === 'missing' && downloaded) {
        return false;
      }
      if (filter === 'saved' && !downloaded) {
        return false;
      }
      return (
        normalizedQuery.length === 0 ||
        normalizeSurahSearch(surah.nameArabic).includes(normalizedQuery) ||
        String(surah.surahNumber).includes(normalizedQuery)
      );
    });
  }, [filter, normalizedQuery, recitationStatuses, surahs]);

  const summary = useMemo(() => {
    const entries = Object.entries(surahStates);
    if (entries.length === 0) {
      return null;
    }
    const failedNumbers = entries
      .filter(([, state]) => state.failed > 0)
      .map(([key]) => Number(key));
    return {
      failed: failedNumbers.length,
      failedNumbers,
      succeeded: entries.length - failedNumbers.length,
    };
  }, [surahStates]);

  const allVisibleSelected =
    visibleSurahs.length > 0 &&
    visibleSurahs.every((surah) => selected.includes(surah.surahNumber));

  function toggle(surahNumber: number): void {
    setSelected((current) =>
      current.includes(surahNumber)
        ? current.filter((item) => item !== surahNumber)
        : [...current, surahNumber],
    );
  }

  function toggleAllVisible(): void {
    setSelected((current) => {
      if (allVisibleSelected) {
        return current.filter(
          (item) => !visibleSurahs.some((surah) => surah.surahNumber === item),
        );
      }
      return [
        ...new Set([...current, ...visibleSurahs.map((surah) => surah.surahNumber)]),
      ];
    });
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={closePicker}>
      <View style={styles.pickerOverlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق"
          style={StyleSheet.absoluteFill}
          onPress={closePicker}
        />
        <View style={[styles.pickerDialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.pickerHandle, { backgroundColor: colors.border }]} />

          <View style={styles.pickerHeader}>
            <View style={styles.sectionHeading}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>اختيار السور</Text>
              <Text style={[styles.pickerCaption, { color: colors.textSecondary }]}>
                {`المحدد ${toArabicNumbers(selected.length)} · اضغط السورة لتحديدها`}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="إغلاق"
              onPress={closePicker}
              style={[styles.iconButton, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Ionicons name="close" size={18} color={colors.text} />
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.pickerStatus}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.body, { color: colors.textSecondary }]}>جارٍ تحميل السور…</Text>
            </View>
          ) : failed || !surahs ? (
            <Pressable accessibilityRole="button" onPress={onRetry} style={styles.pickerStatus}>
              <Text style={[styles.linkText, { color: colors.primary }]}>
                تعذر تحميل السور. اضغط لإعادة المحاولة.
              </Text>
            </Pressable>
          ) : (
            <>
              {!recitationDownloading && summary && (
                <View style={[styles.pickerSummary, { backgroundColor: colors.background, borderColor: summary.failed > 0 ? FAILED_COLOR : colors.primary }]}>
                  <Ionicons
                    name={summary.failed > 0 ? 'alert-circle' : 'checkmark-circle'}
                    size={20}
                    color={summary.failed > 0 ? FAILED_COLOR : colors.primary}
                  />
                  <Text style={[styles.pickerSummaryText, { color: colors.text }]}>
                    {summary.failed > 0
                      ? `تم تحميل ${toArabicNumbers(summary.succeeded)} وفشل ${toArabicNumbers(summary.failed)}. اضغط إعادة المحاولة لاستكمال الباقي.`
                      : `تم تحميل ${toArabicNumbers(summary.succeeded)} سورة بنجاح.`}
                  </Text>
                </View>
              )}
              {recitationProgress && (
                <View style={styles.pickerProgress}>
                  <View style={styles.progressHeader}>
                    <Text style={[styles.progressTitle, { color: colors.text }]}>
                      {downloadLabel ?? `تحميل التلاوة: ${toArabicNumbers(recitationProgress.done)} من ${toArabicNumbers(recitationProgress.total)}`}
                    </Text>
                    <Text style={[styles.progressPercent, { color: colors.primary }]}>
                      {`${toArabicNumbers(downloadPercent ?? 0)}٪`}
                    </Text>
                  </View>
                  <DownloadProgressBar
                    progress={
                      downloadPercent !== null
                        ? downloadPercent / 100
                        : recitationProgress.total > 0
                          ? recitationProgress.done / recitationProgress.total
                          : 0
                    }
                    colors={colors}
                  />
                </View>
              )}
              <View style={[styles.searchField, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <Ionicons name="search" size={16} color={colors.textSecondary} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="ابحث باسم السورة أو رقمها"
                  placeholderTextColor={colors.textSecondary}
                  returnKeyType="search"
                  style={[styles.searchInput, { color: colors.text }]}
                />
                {query.length > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="مسح البحث"
                    onPress={() => setQuery('')}>
                    <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
                  </Pressable>
                )}
              </View>

              <View style={styles.filterRow}>
                {surahFilters.map((option) => {
                  const active = filter === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setFilter(option.value)}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: active ? colors.backgroundSelected : colors.background,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          styles.filterChipText,
                          { color: active ? colors.primary : colors.textSecondary },
                        ]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  accessibilityRole="button"
                  onPress={toggleAllVisible}
                  style={styles.selectAllButton}>
                  <Text style={[styles.linkText, { color: colors.primary }]}>
                    {allVisibleSelected ? 'إلغاء التحديد' : 'تحديد الكل'}
                  </Text>
                </Pressable>
              </View>

              <FlatList
                data={visibleSurahs}
                keyExtractor={(item) => String(item.surahNumber)}
                style={styles.pickerListViewport}
                contentContainerStyle={styles.pickerList}
                initialNumToRender={12}
                maxToRenderPerBatch={12}
                windowSize={7}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text style={[styles.emptyList, { color: colors.textSecondary }]}>
                    لا توجد سورة مطابقة.
                  </Text>
                }
                renderItem={({ item }) => {
                  const recitationDownloaded = recitationStatuses[item.surahNumber] === true;
                  const checked = selected.includes(item.surahNumber);
                  const rowStatus = describeSurahStatus(
                    surahStates[item.surahNumber],
                    recitationDownloading,
                    recitationDownloaded,
                    downloadFile && downloadFile.surahNumber === item.surahNumber && downloadFilePercent !== null
                      ? {
                          percent: downloadFilePercent,
                          receivedBytes: downloadFile.receivedBytes,
                          expectedBytes: downloadFile.expectedBytes,
                        }
                      : null,
                  );
                  return (
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked, disabled: recitationDownloading }}
                      accessibilityLabel={item.nameArabic}
                      disabled={recitationDownloading}
                      onPress={() => toggle(item.surahNumber)}
                      style={[
                        styles.pickerRow,
                        {
                          backgroundColor: checked ? colors.backgroundSelected : 'transparent',
                          borderColor: colors.border,
                        },
                      ]}>
                      <View
                        style={[
                          styles.checkBox,
                          {
                            borderColor: checked ? colors.primary : colors.border,
                            backgroundColor: checked ? colors.primary : 'transparent',
                          },
                        ]}>
                        {checked && (
                          <Ionicons name="checkmark" size={14} color={colors.background} />
                        )}
                      </View>
                      <View
                        style={[
                          styles.surahBadge,
                          { backgroundColor: colors.background, borderColor: colors.border },
                        ]}>
                        <Text style={[styles.surahBadgeText, { color: colors.primary }]}>
                          {toArabicNumbers(item.surahNumber)}
                        </Text>
                      </View>
                      <View style={styles.pickerInfo}>
                        <Text style={[styles.pickerName, { color: colors.text }]}>
                          {item.nameArabic}
                        </Text>
                        <Text style={[styles.pickerMeta, { color: rowStatus.failed ? FAILED_COLOR : colors.textSecondary }]}>
                          {rowStatus.label}
                        </Text>
                        {rowStatus.progress !== null && (
                          <DownloadProgressBar progress={rowStatus.progress} colors={colors} />
                        )}
                      </View>
                      <Ionicons
                        name={rowStatus.icon}
                        size={20}
                        color={rowStatus.failed ? FAILED_COLOR : rowStatus.done ? colors.primary : colors.textSecondary}
                      />
                    </Pressable>
                  );
                }}
              />

              <View style={styles.pickerFooter}>
                <Pressable
                  accessibilityRole="button"
                  disabled={recitationDownloading || (selected.length === 0 && !(summary && summary.failed > 0))}
                  onPress={() => {
                    const targets =
                      selected.length > 0 ? selected : summary?.failedNumbers ?? [];
                    onDownloadRecitation(targets);
                    setSelected([]);
                  }}
                  style={[styles.primaryButton, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                  <Ionicons name="musical-notes-outline" size={18} color={colors.background} />
                  <Text style={[styles.primaryButtonText, { color: colors.background }]}>
                    {recitationDownloading
                      ? downloadPercent !== null
                        ? `جارٍ التحميل ${toArabicNumbers(downloadPercent)}٪…`
                        : 'جارٍ تحميل التلاوة…'
                      : selected.length === 0 && summary && summary.failed > 0
                        ? 'إعادة المحاولة للسور الفاشلة'
                        : 'تحميل التلاوة'}
                  </Text>
                </Pressable>
                {recitationDownloading && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={onCancelRecitation}
                    style={[styles.primaryButton, { backgroundColor: colors.background, borderColor: colors.border }]}>
                    <Ionicons name="close-circle-outline" size={18} color={colors.text} />
                    <Text style={[styles.primaryButtonText, { color: colors.text }]}>إيقاف</Text>
                  </Pressable>
                )}
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

/**
 * The bar tracks the recitation download. Its width is animated from the
 * measured track instead of a percentage string so the growth stays smooth
 * while the download reports a new track every few hundred milliseconds.
 */
function DownloadProgressBar({
  progress,
  colors,
}: {
  progress: number;
  colors: ReturnType<typeof useTheme>;
}) {
  const [trackWidth, setTrackWidth] = useState(0);
  const width = useSharedValue(0);

  useEffect(() => {
    const ratio = Math.min(Math.max(progress, 0), 1);
    width.value = withTiming(trackWidth * ratio, { duration: 350 });
  }, [progress, trackWidth, width]);

  const fillStyle = useAnimatedStyle(() => ({ width: width.value }));

  return (
    <View
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
      style={[styles.progressTrack, { backgroundColor: colors.background, borderColor: colors.border }]}>
      <Animated.View
        style={[styles.progressFill, { backgroundColor: colors.primary }, fillStyle]}
      />
    </View>
  );
}

function parseThemePreference(value: string): ThemePreference {
  if (value !== 'system' && value !== 'light' && value !== 'dark' && value !== 'night') {
    throw new Error('إعداد المظهر غير صالح.');
  }
  return value;
}

function toArabicNumbers(value: number): string {
  return String(value).replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    padding: Spacing.three,
    gap: Spacing.three,
  },
  header: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.two,
  },
  backButton: {
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  backText: {
    fontSize: 14,
    fontWeight: '700',
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
  },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'right',
  },
  body: {
    fontSize: 14,
    lineHeight: 23,
    textAlign: 'right',
  },
  sectionHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  sectionIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeading: {
    flex: 1,
    gap: 3,
  },
  progressTrack: {
    height: 10,
    borderWidth: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 6,
  },
  progressHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressTitle: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  progressPercent: {
    fontSize: 15,
    fontWeight: '800',
  },
  wideButton: {
    minHeight: 46,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: Spacing.three,
  },
  primaryButton: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: Spacing.three,
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  linkText: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  optionRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  option: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 13,
  },
  optionText: {
    fontSize: 14,
    fontWeight: '700',
  },
  displayControl: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  displayControlActions: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
  },
  sizeButton: {
    width: 34,
    height: 34,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sizeButtonText: { fontSize: 22, fontWeight: '700' },
  sizeValue: { minWidth: 28, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  reciterList: {
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  reciterOptionGroup: {
    gap: 3,
  },
  reciterOption: {
    minHeight: 58,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  reciterInfo: {
    gap: 3,
  },
  reciterName: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  reciterStyle: {
    fontSize: 12,
    textAlign: 'right',
  },
  photoCredit: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
  },
  photoCreditText: {
    fontSize: 10,
    textAlign: 'right',
    textDecorationLine: 'underline',
  },
  radio: {
    fontSize: 18,
  },
  error: {
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'right',
  },
  version: {
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: Spacing.two,
  },
  pickerOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.three,
    backgroundColor: 'rgba(0, 0, 0, 0.38)',
  },
  pickerDialog: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '85%',
    borderWidth: 1,
    borderRadius: 20,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  pickerHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  pickerHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginTop: -Spacing.one,
  },
  pickerCaption: {
    fontSize: 12,
    textAlign: 'right',
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchField: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: Spacing.three,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    textAlign: 'right',
    paddingVertical: 0,
  },
  filterRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
  },
  filterChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  selectAllButton: {
    marginStart: 'auto',
    paddingVertical: 6,
  },
  pickerStatus: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.three,
  },
  pickerProgress: {
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  pickerListViewport: {
    flexGrow: 1,
  },
  pickerList: {
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  emptyList: {
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: Spacing.four,
  },
  pickerRow: {
    minHeight: 56,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  surahBadge: {
    minWidth: 34,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  surahBadgeText: {
    fontSize: 13,
    fontWeight: '800',
  },
  pickerInfo: {
    flex: 1,
    gap: 3,
  },
  pickerName: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'right',
  },
  pickerMeta: {
    fontSize: 12,
    textAlign: 'right',
  },
  pickerSummary: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  pickerSummaryText: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
  },
  pickerFooter: {
    flexDirection: 'row-reverse',
    gap: Spacing.two,
  },
});
