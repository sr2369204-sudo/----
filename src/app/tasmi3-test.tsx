/**
 * A diagnostic screen for the live recitation feature.
 *
 * It exists because the first three attempts failed on the phone and every
 * failure had to be guessed at from a distance. This screen shows, live, what
 * the microphone is actually delivering and what the pipeline did with it:
 * buffers, sample rate, level, phrase sizes, the transcript of each phrase, the
 * round trip, and the position the words were found at. One screenshot of it
 * says whether the microphone never started, arrived silent, or arrived fine.
 *
 * It is not the feature's interface and it does not touch the mushaf page.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { useLiveRecitation } from '@/features/recitation/use-live-recitation';
import { useTheme } from '@/hooks/use-theme';

function Row({ label, value }: { label: string; value: string }) {
  const colors = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.value, { color: colors.text }]} numberOfLines={2}>
        {value}
      </Text>
      <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
    </View>
  );
}

export default function RecitationTestScreen() {
  const colors = useTheme();
  const live = useLiveRecitation();
  const [worker, setWorker] = useState<string>('لم يُختبر');

  const { snapshot, diagnostics } = live;
  const position = snapshot.position
    ? `${snapshot.position.surahNumber}:${snapshot.position.ayahNumber} · كلمة ${snapshot.position.position}`
    : '—';
  const status = {
    searching: 'بيدور على الموضع',
    following: 'متابع',
    uncertain: 'مش متأكد',
  }[snapshot.status];

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, { color: colors.text }]}>اختبار التسميع المباشر</Text>
        {live.notice ? (
          <View style={[styles.notice, { borderColor: colors.accent, backgroundColor: colors.backgroundSelected }]}>
            <Ionicons name="alert-circle" size={18} color={colors.accent} />
            <Text style={[styles.noticeText, { color: colors.text }]}>{live.notice}</Text>
          </View>
        ) : null}
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          الشاشة دي بتوريك اللي المايك بيوصله فعلاً. صوّرها وابعت الصورة لو حصل خطأ.
        </Text>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Row
            label="إذن المايك"
            value={
              diagnostics.buffers > 0 && diagnostics.peak > 0.008
                ? 'بيوصل صوت'
                : live.permission === 'granted'
                  ? 'ممنوح'
                  : live.permission === 'denied'
                    ? 'مرفوض'
                    : 'مش متأكد'
            }
          />
          <Row
            label="المايك بيوصل صوت"
            value={diagnostics.buffers > 0 ? (diagnostics.peak > 0.008 ? 'أيوه' : 'بفرات بس من غير صوت') : 'لأ'}
          />
          <Row label="حالة البث" value={live.isStreaming ? 'شغال' : 'واقف'} />
          <Row label="بجهّز فهرس المصحف" value={live.preparing ? 'أيوه' : 'لأ'} />
          <Row label="البفرات" value={String(diagnostics.buffers)} />
          <Row label="العينات" value={String(diagnostics.samples)} />
          <Row label="معدل العينات" value={diagnostics.sampleRate ? `${diagnostics.sampleRate} Hz` : '—'} />
          <Row label="القنوات" value={diagnostics.channels ? String(diagnostics.channels) : '—'} />
          <Row label="أعلى قمة" value={diagnostics.peak.toFixed(4)} />
          <Row label="أعلى بفر" value={diagnostics.maxRms.toFixed(4)} />
          <Row label="آخر بفر" value={diagnostics.lastRms.toFixed(4)} />
          <Row label="أول عينات" value={diagnostics.firstSamples.join(' ') || '—'} />
          <Row label="أطول بفر" value={`${diagnostics.longestBuffer.toFixed(2)} ث`} />
          <Row label="حالة الصوت" value={diagnostics.phraseState === 'speech' ? 'كلام' : 'سكوت'} />
          <Row label="مستوى الغرفة" value={diagnostics.roomLevel.toFixed(4)} />
          <Row label="جمل مرفوضة" value={String(diagnostics.droppedPhrases)} />
          <Row label="محبوس في الذاكرة" value={`${diagnostics.bufferedSeconds.toFixed(1)} ث`} />
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Row label="الجمل" value={String(snapshot.phrases)} />
          <Row label="آخر جملة" value={`${snapshot.lastPhraseSeconds.toFixed(1)} ث`} />
          <Row label="النقلات" value={String(snapshot.transcriptions)} />
          <Row label="آخر رد" value={snapshot.lastRoundTripMs ? `${snapshot.lastRoundTripMs} مللي` : '—'} />
          <Row label="وقفة الإغلاق" value={`${snapshot.timing.closeMs} مللي`} />
          <Row label="تجهيز الصوت" value={`${snapshot.timing.encodeMs} مللي`} />
          <Row label="رفع وانتظار" value={`${snapshot.timing.waitMs} مللي`} />
          <Row label="قراءة الرد" value={`${snapshot.timing.readMs} مللي`} />
          <Row label="مطابقة الصفحة" value={`${snapshot.timing.matchMs} مللي`} />
          <Row label="من آخر كلمة" value={`${snapshot.timing.totalMs} مللي`} />
          <Row label="الموضع" value={position} />
          <Row label="الحالة" value={status} />
          <Row label="مطابق" value={`${snapshot.matched} / ${snapshot.heard}`} />
          <Row label="فروق" value={String(snapshot.differences)} />
          <Row label="خطأ" value={snapshot.error ?? '—'} />
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.transcript, { color: colors.text }]}>
            {snapshot.lastText || 'لسه مفيش كلام اتسمع'}
          </Text>
        </View>

        <Row label="السيرفر" value={worker} />

        <View style={styles.buttons}>
          <Pressable
            onPress={() => void live.start()}
            style={[styles.button, { backgroundColor: colors.primary }]}>
            <Ionicons name="mic" size={18} color={colors.onPrimary} />
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>ابدأ</Text>
          </Pressable>
          <Pressable
            onPress={live.stop}
            style={[styles.button, { backgroundColor: colors.backgroundSelected }]}>
            <Ionicons name="stop" size={18} color={colors.text} />
            <Text style={[styles.buttonText, { color: colors.text }]}>وقف</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setWorker('بيسأل…');
              void live.checkWorker().then((ok) => setWorker(ok ? 'شغال' : 'مش راد'));
            }}
            style={[styles.button, { backgroundColor: colors.backgroundSelected }]}>
            <Text style={[styles.buttonText, { color: colors.text }]}>اختبر السيرفر</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  title: { fontSize: TypeScale.title, fontWeight: '700', textAlign: 'right' },
  hint: { fontSize: TypeScale.label, textAlign: 'right', lineHeight: 20 },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  row: { flexDirection: 'row-reverse', justifyContent: 'space-between', gap: Spacing.three },
  label: { fontSize: TypeScale.label, writingDirection: 'rtl' },
  value: { fontSize: TypeScale.label, fontWeight: '600', writingDirection: 'ltr', flexShrink: 1 },
  notice: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.three,
  },
  noticeText: { flex: 1, fontSize: TypeScale.body, textAlign: 'right', lineHeight: 22 },
  transcript: { fontSize: TypeScale.body, textAlign: 'right', writingDirection: 'rtl', lineHeight: 26 },
  buttons: { flexDirection: 'row-reverse', gap: Spacing.two, marginTop: Spacing.two },
  button: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.pill,
  },
  buttonText: { fontSize: TypeScale.label, fontWeight: '700' },
});
