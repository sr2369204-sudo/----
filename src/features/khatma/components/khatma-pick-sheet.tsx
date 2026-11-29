import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { toArabicNumbers } from '@/features/home/utils/format';
import { KHATMA_GOLD } from '@/features/khatma/components/khatma-ring';
import { KHATMA_KIND_TEXT, khatmaStatus, type KhatmaEntry } from '@/features/khatma/services/khatma';
import { khatmaRangeLabel } from '@/features/khatma/utils/khatma-labels';

type Props = {
  visible: boolean;
  items: KhatmaEntry[];
  today: string;
  /** Mushaf page being marked, shown in the title. */
  page: number | null;
  onPick: (id: string) => void;
  onCancel: () => void;
};

/** Small window that asks which khatma the "reached here" mark belongs to. */
export function KhatmaPickSheet({ visible, items, today, page, onPick, onCancel }: Props) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="إغلاق" style={StyleSheet.absoluteFill} onPress={onCancel} />
        <View style={styles.card}>
          <Text style={styles.title}>أي ختمة؟</Text>
          <Text style={styles.sub}>
            {page !== null ? `سجّل وصولك لصفحة ${toArabicNumbers(page)} في:` : 'اختر الختمة اللي تحدّثها'}
          </Text>
          {items.map(({ id, khatma }) => {
            const status = khatmaStatus(khatma, today);
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                onPress={() => onPick(id)}
                style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="chevron-back" size={16} color={KHATMA_GOLD} />
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>{KHATMA_KIND_TEXT[khatma.kind].title}</Text>
                  <Text style={styles.rowSub}>
                    {khatmaRangeLabel(khatma)} · {toArabicNumbers(status.percent)}٪
                  </Text>
                </View>
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
            <Text style={styles.cancelText}>إلغاء</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 380, borderRadius: 22, backgroundColor: '#0F3B2E', padding: 18, gap: 10 },
  title: { color: '#FFF9EA', fontSize: 20, fontWeight: '900', textAlign: 'right' },
  sub: { color: 'rgba(239,248,243,0.75)', fontSize: 13, textAlign: 'right' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(216,181,109,0.45)',
    borderRadius: 14,
    padding: 12,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  rowCopy: { flex: 1, alignItems: 'flex-end', gap: 2 },
  rowTitle: { color: '#FFF9EA', fontSize: 16, fontWeight: '900' },
  rowSub: { color: 'rgba(239,248,243,0.7)', fontSize: 12 },
  cancel: { alignItems: 'center', paddingVertical: 8 },
  cancelText: { color: 'rgba(239,248,243,0.7)', fontSize: 14 },
});
