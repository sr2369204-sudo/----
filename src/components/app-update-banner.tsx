import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useApkInstall, useNewerRelease } from '@/constants/release';
import { Radius, Spacing, TypeScale } from '@/constants/theme';
import {
  formatDownloadPercent,
  formatDownloadSize,
} from '@/features/release/apk-download-state';
import { useTheme } from '@/hooks/use-theme';

/**
 * Announces a newer APK (from latest-release.json) and installs it from inside
 * the app: downloads the file (resumable across app restarts), then opens
 * Android's installer. An over-the-air update can never add native code, so a
 * new binary is the only way to get it. «فتح في المتصفح» is always available
 * as the escape hatch if the in-app download misbehaves.
 */
export function AppUpdateBanner() {
  const colors = useTheme();
  const [dismissed, setDismissed] = useState(false);
  const release = useNewerRelease();
  const { state, start, openInBrowser } = useApkInstall(release);

  if (dismissed || release === null) {
    return null;
  }

  const downloading = state.status === 'downloading';
  const installing = state.status === 'installing';
  const busy = downloading || installing;
  const progress = 'progress' in state ? state.progress : null;
  const percent = formatDownloadPercent(progress);
  const size =
    'bytesWritten' in state ? formatDownloadSize(state.bytesWritten, state.totalBytes) : null;

  let caption = `الإصدار ${release.version} متاح الآن — نزّله وثبّته فوق النسخة الحالية من غير ما تخسر بياناتك.`;
  if (state.status === 'paused') {
    caption = 'التحميل متوقف مؤقتًا وهيكمل من حيث وقف.';
  } else if (state.status === 'error') {
    caption = 'حصلت مشكلة في التحميل. جرّب تاني وهيكمل من حيث وقف، أو افتح في المتصفح.';
  } else if (state.status === 'complete') {
    caption = 'التحميل خلص. دوس «تثبيت الآن» لو شاشة التثبيت ما ظهرتش.';
  } else if (state.status === 'opened-page') {
    caption = 'فتحنا لك صفحة التنزيل في المتصفح.';
  }

  const primaryLabel =
    state.status === 'paused'
      ? 'استكمال التحميل'
      : state.status === 'error'
        ? 'إعادة المحاولة'
        : state.status === 'complete'
          ? 'تثبيت الآن'
          : 'تنزيل التحديث';

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.accent },
      ]}>
      <View style={styles.headerRow}>
        <View style={[styles.iconBadge, { backgroundColor: colors.backgroundSelected }]}>
          <Ionicons name="cloud-download-outline" size={26} color={colors.primary} />
        </View>

        <View style={styles.textColumn}>
          <Text style={[styles.title, { color: colors.text }]}>
            تحديث جديد للمصحف {release.version}
          </Text>
          <Text style={[styles.caption, { color: colors.textSecondary }]}>{caption}</Text>
        </View>

        {!busy && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="إخفاء"
            hitSlop={10}
            onPress={() => setDismissed(true)}
            style={styles.closeButton}>
            <Ionicons name="close" size={20} color={colors.textSecondary} />
          </Pressable>
        )}
      </View>

      {busy ? (
        <View style={styles.progressBlock}>
          <View style={styles.progressLabels}>
            <Text style={[styles.progressTitle, { color: colors.text }]}>
              {installing ? 'جاري فتح المثبّت…' : `جاري التحميل${percent ? ` ${percent}` : '…'}`}
            </Text>
            {size !== null && (
              <Text style={[styles.progressSize, { color: colors.textSecondary }]}>{size}</Text>
            )}
          </View>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="تقدم تحميل التحديث"
            accessibilityValue={{
              min: 0,
              max: 100,
              now: progress === null ? undefined : Math.round(progress * 100),
            }}
            style={[styles.progressTrack, { backgroundColor: colors.backgroundSelected }]}>
            <View
              style={[
                styles.progressFill,
                {
                  backgroundColor: colors.primary,
                  width: `${Math.round((installing ? 1 : (progress ?? 0)) * 100)}%`,
                },
              ]}
            />
          </View>
          <Text style={[styles.progressHint, { color: colors.textSecondary }]}>
            لو قفلت التطبيق ورجعت، التحميل هيكمل من حيث وقف.
          </Text>
        </View>
      ) : (
        <View style={styles.actionsRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            onPress={() => void start()}
            style={({ pressed }) => [
              styles.primaryAction,
              { backgroundColor: colors.primary, borderColor: colors.primary },
              pressed && styles.pressed,
            ]}>
            <Ionicons name="download-outline" size={19} color={colors.onPrimary} />
            <Text style={[styles.primaryActionText, { color: colors.onPrimary }]}>
              {primaryLabel}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="فتح في المتصفح"
            onPress={() => void openInBrowser()}
            style={({ pressed }) => [
              styles.secondaryAction,
              { borderColor: colors.border },
              pressed && styles.pressed,
            ]}>
            <Ionicons name="open-outline" size={17} color={colors.primary} />
            <Text style={[styles.secondaryActionText, { color: colors.primary }]}>
              فتح في المتصفح
            </Text>
          </Pressable>
        </View>
      )}

      {busy && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="فتح في المتصفح"
          onPress={() => void openInBrowser()}
          style={({ pressed }) => [styles.browserLink, pressed && styles.pressed]}>
          <Ionicons name="open-outline" size={15} color={colors.primary} />
          <Text style={[styles.browserLinkText, { color: colors.primary }]}>
            فيه مشكلة؟ افتح في المتصفح
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
    borderWidth: 1.5,
    borderRadius: Radius.xl,
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.four,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 22,
    elevation: 10,
  },
  headerRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.three,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textColumn: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontSize: TypeScale.heading,
    fontWeight: '900',
    textAlign: 'right',
  },
  caption: {
    fontSize: TypeScale.caption,
    lineHeight: 18,
    textAlign: 'right',
  },
  closeButton: {
    alignSelf: 'flex-start',
    padding: 2,
  },
  actionsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.two,
  },
  primaryAction: {
    flex: 1.2,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 50,
    paddingHorizontal: Spacing.three,
    borderWidth: 1,
    borderRadius: Radius.pill,
  },
  primaryActionText: {
    fontSize: TypeScale.body,
    fontWeight: '900',
  },
  secondaryAction: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 50,
    paddingHorizontal: Spacing.two,
    borderWidth: 1.5,
    borderRadius: Radius.pill,
  },
  secondaryActionText: {
    fontSize: TypeScale.label,
    fontWeight: '800',
  },
  progressBlock: {
    gap: Spacing.two,
  },
  progressLabels: {
    flexDirection: 'row-reverse',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  progressTitle: {
    fontSize: TypeScale.body,
    fontWeight: '900',
    textAlign: 'right',
  },
  progressSize: {
    fontSize: TypeScale.caption,
    fontWeight: '700',
  },
  progressTrack: {
    height: 12,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: Radius.pill,
    // Fill grows from the right, matching the Arabic reading direction.
    alignSelf: 'flex-end',
  },
  progressHint: {
    fontSize: TypeScale.micro,
    textAlign: 'right',
  },
  browserLink: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  browserLinkText: {
    fontSize: TypeScale.caption,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.86,
    transform: [{ scale: 0.98 }],
  },
});
