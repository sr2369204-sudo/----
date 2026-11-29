import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { toArabicNumbers } from '@/features/home/utils/format';
import { GlassBackground, GlassCard, useGlassPalette } from '@/features/prayer/components/glass-kit';
import { ADHAN_IMAGES } from '@/features/prayer/data/adhan-media';
import {
  DEFAULT_ADHAN_SETTINGS,
  loadAdhanSettings,
  saveAdhanSettings,
  type AdhanSettings,
} from '@/features/prayer/services/adhan-settings';

/** Every photo the adhan screen can show; tap one to hide or show it. */
export default function AdhanImagesScreen() {
  const glass = useGlassPalette();
  const database = useSQLiteContext();
  const [settings, setSettings] = useState<AdhanSettings>(DEFAULT_ADHAN_SETTINGS);

  useEffect(() => {
    void loadAdhanSettings(database).then(setSettings);
  }, [database]);

  const hiddenCount = settings.hiddenImages.length;
  const lastOne = ADHAN_IMAGES.length - hiddenCount <= 1;

  const toggle = (id: string) => {
    const hidden = settings.hiddenImages.includes(id);
    if (!hidden && lastOne) {
      return; // At least one photo must stay.
    }
    const next = {
      ...settings,
      hiddenImages: hidden
        ? settings.hiddenImages.filter((entry) => entry !== id)
        : [...settings.hiddenImages, id],
    };
    setSettings(next);
    void saveAdhanSettings(database, next).catch((error) => {
      console.error('تعذر حفظ اختيار الصور.', error);
    });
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
                اضغط على الصورة لإخفائها أو إظهارها
              </Text>
            </View>
          </View>
          <View style={styles.grid}>
            {ADHAN_IMAGES.map((image, index) => {
              const label = image.place || `صورة ${toArabicNumbers(index + 1)}`;
              const hidden = settings.hiddenImages.includes(image.id);
              return (
                <Pressable
                  key={image.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !hidden }}
                  accessibilityLabel={label}
                  onPress={() => toggle(image.id)}
                  style={styles.cell}
                >
                  <Image
                    source={image.source}
                    style={[styles.thumb, hidden && styles.thumbHidden]}
                    contentFit="cover"
                  />
                  <View style={[styles.badge, { backgroundColor: hidden ? 'rgba(0,0,0,0.6)' : glass.primary }]}>
                    <Ionicons name={hidden ? 'eye-off' : 'checkmark'} size={16} color="#fff" />
                  </View>
                  <Text style={[styles.place, { color: glass.text }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.caption, { color: glass.textSecondary, textAlign: 'right' }]}>
            تبقى صورة واحدة على الأقل ظاهرة.
          </Text>
        </ScrollView>
      </SafeAreaView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.six, gap: 10 },
  topRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: Spacing.three, paddingTop: Spacing.two },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  titleGroup: { flex: 1, alignItems: 'flex-end' },
  title: { fontSize: 28, fontWeight: '700' },
  caption: { fontSize: 13 },
  grid: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 10 },
  cell: { width: '48%' },
  thumb: { width: '100%', aspectRatio: 9 / 14, borderRadius: 18 },
  thumbHidden: { opacity: 0.3 },
  badge: { position: 'absolute', top: 8, right: 8, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  place: { fontSize: 12, textAlign: 'right', marginTop: 4 },
});
