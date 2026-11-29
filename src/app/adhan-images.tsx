import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import { GlassBackground, GlassCard, useGlassPalette } from '@/features/prayer/components/glass-kit';
import { ADHAN_IMAGES } from '@/features/prayer/data/adhan-media';
import {
  addGroup,
  assignPrayer,
  groupOfPrayer,
  moveImage,
  removeGroup,
  toggleImage,
  MAX_IMAGE_GROUPS,
  type AdhanPrayer,
  type ImageGroup,
} from '@/features/prayer/services/adhan-image-groups';
import { PRAYER_LABELS } from '@/features/prayer/services/adhan-scheduler';
import {
  DEFAULT_ADHAN_SETTINGS,
  loadAdhanSettings,
  saveAdhanSettings,
  type AdhanSettings,
} from '@/features/prayer/services/adhan-settings';

const PRAYER_ORDER: AdhanPrayer[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

/**
 * Photo groups for the adhan screen (night and day by default). Each prayer
 * uses one group. The prayer chips and the reorder button sit at the top of
 * every group card, and the photos below are large.
 */
export default function AdhanImagesScreen() {
  const glass = useGlassPalette();
  const database = useSQLiteContext();
  const { width } = useWindowDimensions();
  const [settings, setSettings] = useState<AdhanSettings>(DEFAULT_ADHAN_SETTINGS);
  const [reorderId, setReorderId] = useState<string | null>(null);
  const [addingTo, setAddingTo] = useState<string | null>(null);

  useEffect(() => {
    void loadAdhanSettings(database).then(setSettings);
  }, [database]);

  const apply = (next: AdhanSettings) => {
    setSettings(next);
    void saveAdhanSettings(database, next).catch((error) => {
      console.error('تعذر حفظ اختيار الصور.', error);
    });
  };

  // Three photos per row inside the card (screen padding 16*2, card padding 12*2, gaps 8*2, a little spare for the border).
  const thumbWidth = Math.floor((width - 32 - 24 - 16 - 6) / 3);
  const imageById = (id: string) => ADHAN_IMAGES.find((image) => image.id === id);
  const labelOf = (id: string) => {
    const index = ADHAN_IMAGES.findIndex((image) => image.id === id);
    return ADHAN_IMAGES[index]?.place || `صورة ${toArabicNumbers(index + 1)}`;
  };
  const addingGroup = settings.imageGroups.find((group) => group.id === addingTo) ?? null;

  const renderGroup = (group: ImageGroup) => {
    const reordering = reorderId === group.id;
    return (
      <GlassCard key={group.id} palette={glass} style={styles.groupCard}>
        <View style={styles.groupHead}>
          <Text style={[styles.groupTitle, { color: glass.text }]}>{group.name}</Text>
          {settings.imageGroups.length > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="حذف المجموعة"
              onPress={() => apply(removeGroup(settings, group.id))}
              hitSlop={8}
            >
              <Ionicons name="trash-outline" size={18} color={glass.textSecondary} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.controls}>
          {PRAYER_ORDER.map((prayer) => {
            const on = groupOfPrayer(settings, prayer) === group.id;
            return (
              <Pressable
                key={prayer}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => apply(assignPrayer(settings, group.id, prayer))}
                style={[
                  styles.chip,
                  { backgroundColor: on ? glass.primary : glass.chip, borderColor: on ? glass.gold : 'transparent' },
                ]}
              >
                <Text style={[styles.chipText, { color: on ? '#fff' : glass.text }]}>{PRAYER_LABELS[prayer]}</Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: reordering }}
            onPress={() => setReorderId(reordering ? null : group.id)}
            style={[
              styles.chip,
              styles.reorder,
              { backgroundColor: reordering ? glass.primary : glass.chip, borderColor: glass.gold },
            ]}
          >
            <Ionicons name="swap-horizontal" size={14} color={reordering ? '#fff' : glass.text} />
            <Text style={[styles.chipText, { color: reordering ? '#fff' : glass.text }]}>
              {reordering ? 'تم' : 'ترتيب'}
            </Text>
          </Pressable>
        </View>
        {reordering ? (
          <Text style={[styles.caption, { color: glass.textSecondary, textAlign: 'right' }]}>
            حرّك الصورة بالأسهم، والصورة الأولى تظهر أولاً.
          </Text>
        ) : null}
        <View style={styles.grid}>
          {group.images.map((id, index) => {
            const image = imageById(id);
            if (!image) {
              return null;
            }
            return (
              <View key={id} style={{ width: thumbWidth }}>
                <Image
                  source={image.source}
                  style={[styles.thumb, { width: thumbWidth, height: Math.round(thumbWidth * 1.45) }]}
                  contentFit="cover"
                />
                <View style={[styles.badge, { backgroundColor: glass.gold }]}>
                  <Text style={styles.badgeText}>{toArabicNumbers(index + 1)}</Text>
                </View>
                {reordering ? (
                  <View style={styles.moveRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="قدّم الصورة"
                      disabled={index === 0}
                      onPress={() => apply(moveImage(settings, group.id, id, -1))}
                      style={[styles.moveButton, index === 0 && styles.moveOff]}
                    >
                      <Ionicons name="chevron-forward" size={18} color="#fff" />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="أخّر الصورة"
                      disabled={index === group.images.length - 1}
                      onPress={() => apply(moveImage(settings, group.id, id, 1))}
                      style={[styles.moveButton, index === group.images.length - 1 && styles.moveOff]}
                    >
                      <Ionicons name="chevron-back" size={18} color="#fff" />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="إضافة أو إزالة صور"
            onPress={() => setAddingTo(group.id)}
            style={[
              styles.thumb,
              styles.addTile,
              { width: thumbWidth, height: Math.round(thumbWidth * 1.45), borderColor: glass.cardBorder },
            ]}
          >
            <Ionicons name="add" size={28} color={glass.text} />
            <Text style={[styles.chipText, { color: glass.text }]}>إضافة / إزالة</Text>
          </Pressable>
        </View>
      </GlassCard>
    );
  };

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
              <Text style={[styles.title, { color: glass.text }]}>صور شاشة الأذان</Text>
              <Text style={[styles.caption, { color: glass.textSecondary }]}>
                كل صلاة تاخد مجموعة صور وترتيبها
              </Text>
            </View>
          </View>
          {settings.imageGroups.map(renderGroup)}
          {settings.imageGroups.length < MAX_IMAGE_GROUPS ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => apply(addGroup(settings, settings.imageGroups[0]?.id ?? ''))}
            >
              <GlassCard palette={glass} style={styles.newGroup}>
                <Ionicons name="add" size={20} color={glass.text} />
                <Text style={[styles.groupTitle, { color: glass.text }]}>مجموعة جديدة</Text>
              </GlassCard>
            </Pressable>
          ) : null}
        </ScrollView>
      </SafeAreaView>

      <Modal transparent visible={addingGroup !== null} animationType="slide" onRequestClose={() => setAddingTo(null)}>
        <View style={styles.sheetBackdrop}>
          <Pressable accessibilityLabel="إغلاق" style={StyleSheet.absoluteFill} onPress={() => setAddingTo(null)} />
          <View style={[styles.sheet, { backgroundColor: glass.dark ? '#0B3B30' : '#F3F7F4' }]}>
            <View style={styles.groupHead}>
              <Pressable accessibilityRole="button" onPress={() => setAddingTo(null)}>
                <Text style={[styles.chipText, { color: glass.primary }]}>تم</Text>
              </Pressable>
              <Text style={[styles.groupTitle, { color: glass.text }]}>{addingGroup?.name}</Text>
            </View>
            <Text style={[styles.caption, { color: glass.textSecondary, textAlign: 'right' }]}>
              اضغط الصورة لإضافتها أو إزالتها. تبقى صورة واحدة على الأقل.
            </Text>
            <ScrollView contentContainerStyle={styles.sheetGrid}>
              {ADHAN_IMAGES.map((image) => {
                const included = addingGroup?.images.includes(image.id) ?? false;
                const size = Math.floor((width - 32 - 16) / 3);
                return (
                  <Pressable
                    key={image.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: included }}
                    accessibilityLabel={labelOf(image.id)}
                    onPress={() => addingGroup && apply(toggleImage(settings, addingGroup.id, image.id))}
                    style={{ width: size }}
                  >
                    <Image
                      source={image.source}
                      style={[styles.thumb, { width: size, height: Math.round(size * 1.45) }, !included && styles.thumbOff]}
                      contentFit="cover"
                    />
                    {included ? (
                      <View style={[styles.badge, { backgroundColor: glass.primary }]}>
                        <Ionicons name="checkmark" size={16} color="#fff" />
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.six, gap: 12 },
  topRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: Spacing.three, paddingTop: Spacing.two },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  titleGroup: { flex: 1, alignItems: 'flex-end' },
  title: { fontSize: 28, fontWeight: '700' },
  caption: { fontSize: 13 },
  groupCard: { padding: 12, gap: 10 },
  groupHead: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' },
  groupTitle: { fontSize: 17, fontWeight: '800' },
  controls: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1 },
  chipText: { fontSize: 13, fontWeight: '700' },
  reorder: { flexDirection: 'row-reverse', alignItems: 'center', gap: 4 },
  grid: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 },
  thumb: { borderRadius: 14 },
  thumbOff: { opacity: 0.3 },
  addTile: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', gap: 2 },
  badge: { position: 'absolute', top: 6, right: 6, minWidth: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { fontSize: 12, fontWeight: '800', color: '#0B3D2E' },
  moveRow: { position: 'absolute', bottom: 6, left: 0, right: 0, flexDirection: 'row-reverse', justifyContent: 'center', gap: 8 },
  moveButton: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(5,30,24,0.78)', alignItems: 'center', justifyContent: 'center' },
  moveOff: { opacity: 0.3 },
  newGroup: { padding: 14, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 6 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '86%', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 8 },
  sheetGrid: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, paddingBottom: 24 },
});
