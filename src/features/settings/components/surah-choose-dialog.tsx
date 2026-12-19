import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { BUNDLED_SURAH_DIRECTORY } from '@/features/quran/data/bundled-surah-directory';
import { normalizeSurahSearch } from '@/features/quran/services/surah-search';
import { countWordsOf } from '@/features/reader/services/word-audio-offline';
import { toArabicNumbers } from '@/features/settings/utils/format';
import { useTheme } from '@/hooks/use-theme';

/**
 * The 114 surahs with a search box, so the word-by-word audio is downloaded for
 * the surahs he chooses instead of a fixed list of suggestions. Nothing is
 * fetched until the chosen list is confirmed.
 */
export function SurahChooseDialog({
  visible,
  chosen,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  chosen: number[];
  onConfirm: (surahNumbers: number[]) => void;
  onClose: () => void;
}) {
  const colors = useTheme();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<number[]>(chosen);

  // Each opening starts fresh from the chosen list; adjusting during render
  // (React's pattern for state that follows a prop) instead of an effect, so
  // the first painted frame already shows the reset dialog. Only the
  // closed-to-open turn resets: a parent re-render while it is open, with a
  // fresh `chosen` array, must not wipe the search or the selection.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setQuery('');
      setSelected(chosen);
    }
  }

  const surahs = BUNDLED_SURAH_DIRECTORY.surahs;
  const normalizedQuery = normalizeSurahSearch(query);
  const visibleSurahs = useMemo(
    () =>
      surahs.filter(
        (surah) =>
          normalizedQuery.length === 0 ||
          normalizeSurahSearch(surah.nameArabic).includes(normalizedQuery) ||
          String(surah.surahNumber).includes(normalizedQuery),
      ),
    [normalizedQuery, surahs],
  );
  const words = useMemo(() => countWordsOf(selected), [selected]);

  function toggle(surahNumber: number): void {
    setSelected((current) =>
      current.includes(surahNumber)
        ? current.filter((item) => item !== surahNumber)
        : [...current, surahNumber].sort((a, b) => a - b),
    );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={styles.heading}>
              <Text style={[styles.title, { color: colors.text }]}>اختيار السور</Text>
              <Text style={[styles.caption, { color: colors.textSecondary }]}>
                {`المحدد ${toArabicNumbers(selected.length)} · ${toArabicNumbers(words)} كلمة`}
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

          <View style={[styles.search, { backgroundColor: colors.background, borderColor: colors.border }]}>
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

          <View style={styles.selectRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setSelected(selected.length === surahs.length ? [] : surahs.map((surah) => surah.surahNumber))}
              style={styles.selectAll}>
              <Text style={[styles.selectAllText, { color: colors.primary }]}>
                {selected.length === surahs.length ? 'إلغاء التحديد' : 'تحديد الكل (المصحف كله)'}
              </Text>
            </Pressable>
          </View>

          <FlatList
            data={visibleSurahs}
            keyExtractor={(item) => String(item.surahNumber)}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            initialNumToRender={14}
            maxToRenderPerBatch={14}
            windowSize={8}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={[styles.empty, { color: colors.textSecondary }]}>لا توجد سورة مطابقة.</Text>
            }
            renderItem={({ item }) => {
              const checked = selected.includes(item.surahNumber);
              return (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  accessibilityLabel={item.nameArabic}
                  onPress={() => toggle(item.surahNumber)}
                  style={[
                    styles.row,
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
                    {checked && <Ionicons name="checkmark" size={14} color={colors.onPrimary} />}
                  </View>
                  <View
                    style={[styles.badge, { backgroundColor: colors.background, borderColor: colors.border }]}>
                    <Text style={[styles.badgeText, { color: colors.primary }]}>
                      {toArabicNumbers(item.surahNumber)}
                    </Text>
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={[styles.rowName, { color: colors.text }]}>{item.nameArabic}</Text>
                    <Text style={[styles.rowMeta, { color: colors.textSecondary }]}>
                      {`${toArabicNumbers(item.ayahCount)} آية`}
                    </Text>
                  </View>
                </Pressable>
              );
            }}
          />

          <Pressable
            accessibilityRole="button"
            disabled={selected.length === 0}
            onPress={() => onConfirm(selected)}
            style={[
              styles.confirm,
              { backgroundColor: colors.primary, borderColor: colors.primary },
              selected.length === 0 && styles.disabled,
            ]}>
            <Ionicons name="download-outline" size={18} color={colors.onPrimary} />
            <Text style={[styles.confirmText, { color: colors.onPrimary }]}>
              {selected.length === 0
                ? 'اختر سورة واحدة على الأقل'
                : `تحميل المختار (${toArabicNumbers(selected.length)})`}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  dialog: {
    maxHeight: '86%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  header: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  heading: { flex: 1, gap: 2 },
  title: { fontSize: 17, fontWeight: '900', textAlign: 'right' },
  caption: { fontSize: 12, textAlign: 'right' },
  closeCircle: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  search: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  searchInput: { flex: 1, fontSize: 14, textAlign: 'right', paddingVertical: 8 },
  list: { maxHeight: 380 },
  listContent: { gap: 4, paddingBottom: 4 },
  row: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  checkBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    width: 34,
    height: 30,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 12.5, fontWeight: '900' },
  rowCopy: { flex: 1, gap: 1 },
  rowName: { fontSize: 14.5, fontWeight: '700', textAlign: 'right' },
  rowMeta: { fontSize: 11, textAlign: 'right' },
  empty: { fontSize: 13, textAlign: 'center', paddingVertical: 18 },
  selectRow: { flexDirection: 'row-reverse' },
  selectAll: { paddingVertical: 2 },
  selectAllText: { fontSize: 12.5, fontWeight: '700' },
  confirm: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 13,
  },
  confirmText: { fontSize: 14.5, fontWeight: '900' },
  disabled: { opacity: 0.5 },
});
