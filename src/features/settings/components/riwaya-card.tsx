import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import {
  RIWAYA_OPTIONS,
  loadRiwaya,
  saveRiwaya,
  type Riwaya,
} from '@/features/reader/services/riwaya-preference';
import { useTheme } from '@/hooks/use-theme';

/**
 * Which riwaya the app opens. Hafs keeps every existing screen; Shuba opens the
 * Shuba reader, which is built on the KFGQPC Shuba text and page division and
 * has no tajweed colours, tasmi3 checks or word meanings yet.
 */
export function RiwayaCard() {
  const colors = useTheme();
  const database = useSQLiteContext();
  const [riwaya, setRiwaya] = useState<Riwaya | null>(null);

  useEffect(() => {
    let active = true;
    loadRiwaya(database)
      .then((value) => {
        if (active) setRiwaya(value);
      })
      .catch(() => {
        if (active) setRiwaya('hafs');
      });
    return () => {
      active = false;
    };
  }, [database]);

  const choose = useCallback(
    (value: Riwaya) => {
      setRiwaya(value);
      saveRiwaya(database, value).catch(() => {});
    },
    [database],
  );

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.heading}>
        <Ionicons name="book-outline" size={18} color={colors.primary} />
        <Text style={[styles.title, { color: colors.text }]}>الرواية</Text>
      </View>
      {riwaya === null ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <>
          {RIWAYA_OPTIONS.map((option) => {
            const selected = option.value === riwaya;
            return (
              <Pressable
                key={option.value}
                onPress={() => choose(option.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                style={[
                  styles.option,
                  {
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? colors.backgroundSelected : colors.surface,
                  },
                ]}>
                <View style={styles.optionText}>
                  <Text style={[styles.optionLabel, { color: colors.text }]}>{option.label}</Text>
                  <Text style={[styles.optionCaption, { color: colors.textSecondary }]}>
                    {option.caption}
                  </Text>
                </View>
                <Ionicons
                  name={selected ? 'radio-button-on' : 'radio-button-off'}
                  size={18}
                  color={selected ? colors.primary : colors.textSecondary}
                />
              </Pressable>
            );
          })}
          {riwaya === 'shuba' ? (
            <>
              <Text style={[styles.note, { color: colors.textSecondary }]}>
                في رواية شعبة لا يوجد تلوين تجويد ولا تسميع ولا معاني كلمات، لأن بياناتها كلها
                مبنية على حفص. النص والصفحات من مجمع الملك فهد.
              </Text>
              <Pressable
                onPress={() => router.push('/shuba' as unknown as Href)}
                accessibilityRole="button"
                style={[styles.open, { backgroundColor: colors.primary }]}>
                <Text style={[styles.openLabel, { color: colors.onPrimary }]}>افتح مصحف شعبة</Text>
                <Ionicons name="chevron-back" size={16} color={colors.onPrimary} />
              </Pressable>
            </>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  heading: { flexDirection: 'row-reverse', alignItems: 'center', gap: Spacing.one },
  title: { fontSize: TypeScale.body, fontWeight: '700' },
  option: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { fontSize: TypeScale.body, fontWeight: '600', textAlign: 'right' },
  optionCaption: { fontSize: TypeScale.micro, textAlign: 'right', lineHeight: 18 },
  note: { fontSize: TypeScale.micro, lineHeight: 20, textAlign: 'right' },
  open: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    borderRadius: Radius.md,
    paddingVertical: Spacing.two,
  },
  openLabel: { fontSize: TypeScale.body, fontWeight: '700' },
});
