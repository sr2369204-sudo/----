import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  REWAYAH_OPTIONS,
  type Rewayah,
} from '@/features/quran/services/content-provider';
import { useTheme } from '@/hooks/use-theme';

/** What each riwaya holds, in the words the reciter lists use. */
const REWAYAH_DETAIL: Record<Rewayah, { letter: string; caption: string }> = {
  hafs: { letter: 'ح', caption: 'رواية حفص عن عاصم · تلاوة آية آية' },
  shubah: { letter: 'ش', caption: 'رواية شعبة عن عاصم · سورة كاملة' },
};

/**
 * The first box of the settings download: which riwaya to download. The sheikh
 * comes next, then the surahs, so the download is never for a voice he did not
 * pick — the old favourite-reciter list used to decide that, and it is gone.
 */
export function RewayahPickerDialog({
  visible,
  onSelect,
  onClose,
}: {
  visible: boolean;
  onSelect: (rewayah: Rewayah) => void;
  onClose: () => void;
}) {
  const colors = useTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.accent, { backgroundColor: colors.accent }]} />
          <View style={styles.headerRow}>
            <View style={[styles.headerIcon, { backgroundColor: `${colors.primary}1A` }]}>
              <Ionicons name="download-outline" size={16} color={colors.primary} />
            </View>
            <View style={styles.headerCopy}>
              <Text style={[styles.title, { color: colors.text }]}>تحميل التلاوات</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                اختر الرواية أولًا، ثم الشيخ
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="إغلاق"
              onPress={onClose}
              style={[styles.closeCircle, { backgroundColor: colors.backgroundSelected }]}>
              <Ionicons name="close" size={17} color={colors.text} />
            </Pressable>
          </View>

          <View style={styles.steps}>
            {['الرواية', 'الشيخ', 'السور'].map((step, index) => {
              const active = index === 0;
              return (
                <View key={step} style={styles.step}>
                  <View
                    style={[
                      styles.stepNumber,
                      {
                        backgroundColor: active ? colors.primary : 'transparent',
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.stepNumberText,
                        { color: active ? colors.onPrimary : colors.textSecondary },
                      ]}>
                      {index + 1}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.stepLabel,
                      { color: active ? colors.primary : colors.textSecondary },
                    ]}>
                    {step}
                  </Text>
                </View>
              );
            })}
          </View>

          {REWAYAH_OPTIONS.map((option) => {
            const detail = REWAYAH_DETAIL[option.value];
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                onPress={() => onSelect(option.value)}
                style={({ pressed }) => [
                  styles.option,
                  { backgroundColor: colors.background, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}>
                <View style={[styles.optionBadge, { borderColor: colors.accent }]}>
                  <Text style={[styles.optionBadgeText, { color: colors.accent }]}>
                    {detail.letter}
                  </Text>
                </View>
                <View style={styles.optionCopy}>
                  <Text style={[styles.optionTitle, { color: colors.text }]}>{option.label}</Text>
                  <Text style={[styles.optionCaption, { color: colors.textSecondary }]}>
                    {detail.caption}
                  </Text>
                </View>
                <Ionicons name="chevron-back" size={16} color={colors.border} />
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: 24,
    padding: 16,
    gap: 12,
  },
  accent: {
    alignSelf: 'center',
    width: 46,
    height: 3,
    borderRadius: 2,
    marginTop: -4,
  },
  headerRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  headerIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontWeight: '900',
    textAlign: 'right',
  },
  subtitle: {
    fontSize: 12.5,
    textAlign: 'right',
  },
  closeCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  steps: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  step: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  stepNumber: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: {
    fontSize: 10.5,
    fontWeight: '900',
  },
  stepLabel: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  option: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  optionBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionBadgeText: {
    fontSize: 18,
    fontWeight: '900',
  },
  optionCopy: {
    flex: 1,
    gap: 2,
  },
  optionTitle: {
    fontSize: 15.5,
    fontWeight: '900',
    textAlign: 'right',
  },
  optionCaption: {
    fontSize: 11.5,
    textAlign: 'right',
  },
  pressed: {
    opacity: 0.7,
  },
});
