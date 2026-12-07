import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { toArabicDigits } from '@/features/reader/services/shuba-page';
import { useTheme } from '@/hooks/use-theme';

export type ShubaSurahEntry = { n: number; name: string; page: number };

type Props = {
  visible: boolean;
  surahs: ShubaSurahEntry[];
  totalPages: number;
  currentPage: number;
  onClose: () => void;
  onJump: (page: number) => void;
};

/** Arabic-Indic digits are what the reader types on an Arabic keyboard. */
function parsePageInput(value: string): number | null {
  const normalized = value.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  const trimmed = normalized.replace(/[^0-9]/g, '');
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : null;
}

/**
 * Jumping around the Shuba mushaf: straight to a page number, or to the page a
 * surah opens on. Both are what a reader reaches for before turning a single
 * page, so they sit behind one button instead of a long scroll.
 */
export function ShubaJumpSheet({ visible, surahs, totalPages, currentPage, onClose, onJump }: Props) {
  const colors = useTheme();
  const [input, setInput] = useState('');

  const parsed = useMemo(() => parsePageInput(input), [input]);
  const valid = parsed !== null && parsed >= 1 && parsed <= totalPages;

  const jumpTo = (page: number) => {
    onJump(page);
    setInput('');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="إغلاق" />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.handleRow}>
            <Text style={[styles.title, { color: colors.text }]}>الانتقال</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="إغلاق">
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>

          <View style={styles.pageRow}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={`صفحة ١ - ${toArabicDigits(totalPages)}`}
              placeholderTextColor={colors.textSecondary}
              keyboardType="number-pad"
              returnKeyType="go"
              onSubmitEditing={() => (parsed !== null && valid ? jumpTo(parsed) : undefined)}
              style={[
                styles.input,
                { color: colors.text, borderColor: colors.border, backgroundColor: colors.background },
              ]}
              accessibilityLabel="رقم الصفحة"
            />
            <Pressable
              onPress={() => (parsed !== null && valid ? jumpTo(parsed) : undefined)}
              disabled={!valid}
              accessibilityRole="button"
              style={[
                styles.go,
                { backgroundColor: valid ? colors.primary : colors.backgroundSelected },
              ]}>
              <Text style={[styles.goLabel, { color: valid ? colors.onPrimary : colors.textSecondary }]}>
                انتقال
              </Text>
            </Pressable>
          </View>
          {input.length > 0 && !valid ? (
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              الصفحة من ١ إلى {toArabicDigits(totalPages)}. أنت الآن على صفحة{' '}
              {toArabicDigits(currentPage)}.
            </Text>
          ) : null}

          <FlatList
            data={surahs}
            keyExtractor={(item) => String(item.n)}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                onPress={() => jumpTo(item.page)}
                accessibilityRole="button"
                style={[styles.row, { borderColor: colors.border }]}>
                <Text style={[styles.rowPage, { color: colors.textSecondary }]}>
                  {toArabicDigits(item.page)}
                </Text>
                <Text style={[styles.rowName, { color: colors.text }]} numberOfLines={1}>
                  سورة {item.name}
                </Text>
                <Text style={[styles.rowNumber, { color: colors.textSecondary }]}>
                  {toArabicDigits(item.n)}
                </Text>
              </Pressable>
            )}
          />
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    maxHeight: '82%',
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  handleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.one,
  },
  title: { fontSize: TypeScale.heading, fontWeight: '700' },
  pageRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  input: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.two,
    fontSize: TypeScale.body,
    textAlign: 'right',
  },
  go: { height: 44, paddingHorizontal: Spacing.three, borderRadius: Radius.md, justifyContent: 'center' },
  goLabel: { fontSize: TypeScale.body, fontWeight: '700' },
  hint: { fontSize: TypeScale.micro, textAlign: 'right', paddingBottom: Spacing.one },
  list: { marginTop: Spacing.one },
  listContent: { paddingBottom: Spacing.three },
  row: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowName: { flex: 1, fontSize: TypeScale.body, textAlign: 'right' },
  rowPage: { fontSize: TypeScale.caption, minWidth: 34, textAlign: 'left' },
  rowNumber: { fontSize: TypeScale.caption, minWidth: 22, textAlign: 'right' },
});
