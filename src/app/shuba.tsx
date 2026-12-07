import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { Radius, Spacing, TypeScale } from '@/constants/theme';
import { SHUBA_FONT_SRC } from '@/features/reader/assets/shuba-font-base64';
import {
  ShubaJumpSheet,
  type ShubaSurahEntry,
} from '@/features/reader/components/shuba-jump-sheet';
import { SURAH_HEADER_ART_URI } from '@/features/reader/assets/surah-header-art';
import {
  buildShubaPageHtml,
  toArabicDigits,
  type ShubaMushaf,
} from '@/features/reader/services/shuba-page';
import { useIsDarkTheme, useTheme } from '@/hooks/use-theme';

/**
 * The Shuba mushaf, page by page.
 *
 * The text and the page division are the King Fahd Complex's Shuba dataset:
 * 6,236 ayat over the printed 604 pages, each ayah carrying the lines it
 * occupies on the page. `buildShubaPageHtml` lays a page out in the print's
 * fifteen-line grid with the Complex's own Shuba font.
 *
 * This reader is deliberately plain. Tajweed colours, tasmi3 and word meanings
 * are all built on Hafs data, so none of them are offered here rather than
 * shown broken.
 */
const SHUBA_MUSHAF: ShubaMushaf = require('../../assets/shuba/shuba-mushaf.json');
const LAST_PAGE_KEY = 'shuba.lastPage';

/**
 * Every surah with the page it opens on, taken from the pages themselves so the
 * list cannot drift from the printed division.
 */
const SHUBA_SURAHS: ShubaSurahEntry[] = (() => {
  const seen = new Map<number, ShubaSurahEntry>();
  for (const page of SHUBA_MUSHAF.pages) {
    for (const surah of page.s) {
      if (!seen.has(surah.n)) seen.set(surah.n, { n: surah.n, name: surah.name, page: page.n });
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.n - b.n);
})();

export default function ShubaScreen() {
  const colors = useTheme();
  const isDark = useIsDarkTheme();
  const database = useSQLiteContext();
  const [pageNumber, setPageNumber] = useState(1);
  const [jumpOpen, setJumpOpen] = useState(false);

  useEffect(() => {
    let active = true;
    database
      .getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', LAST_PAGE_KEY)
      .then((row) => {
        const saved = Number(row?.value);
        if (active && Number.isInteger(saved) && saved >= 1 && saved <= SHUBA_MUSHAF.pages.length) {
          setPageNumber(saved);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [database]);

  const page = useMemo(
    () => SHUBA_MUSHAF.pages.find((item) => item.n === pageNumber) ?? SHUBA_MUSHAF.pages[0],
    [pageNumber],
  );

  const goTo = useCallback(
    (next: number) => {
      const total = SHUBA_MUSHAF.pages.length;
      const clamped = Math.min(total, Math.max(1, next));
      setPageNumber(clamped);
      database
        .runAsync(
          `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          LAST_PAGE_KEY,
          String(clamped),
          new Date().toISOString(),
        )
        .catch(() => {});
    },
    [database],
  );

  const html = useMemo(
    () =>
      buildShubaPageHtml({
        page,
        fontSrc: SHUBA_FONT_SRC,
        surahArtUri: SURAH_HEADER_ART_URI,
        isDark,
      }),
    [isDark, page],
  );

  // A swipe inside the page cannot be picked up by the WebView and the pager at
  // once, so the page itself stays inert and the whole area is the swipe target.
  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX([-24, 24])
        .onEnd((event) => {
          if (event.translationX > 60) goTo(pageNumber - 1);
          else if (event.translationX < -60) goTo(pageNumber + 1);
        }),
    [goTo, pageNumber],
  );

  const surahNames = page.s.map((surah) => surah.name).join('، ');

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="رجوع"
          hitSlop={12}
          style={styles.headerButton}>
          <Ionicons name="chevron-forward" size={22} color={colors.text} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.text }]}>شعبة عن عاصم</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
            سورة {surahNames} · الجزء {toArabicDigits(page.j)}
          </Text>
        </View>
        <Pressable
          onPress={() => setJumpOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="الانتقال إلى صفحة أو سورة"
          hitSlop={12}
          style={styles.headerButton}>
          <Ionicons name="list-outline" size={22} color={colors.text} />
        </Pressable>
      </View>

      <Text style={[styles.note, { color: colors.textSecondary }]}>
        النص والصفحات برواية شعبة عن عاصم من مجمع الملك فهد. لا تلوين تجويد ولا تسميع ولا معاني
        كلمات في هذه الرواية.
      </Text>

      <GestureDetector gesture={swipe}>
        <View style={styles.pageArea}>
          <WebView
            key={page.n}
            source={{ html }}
            originWhitelist={['*']}
            scrollEnabled={false}
            bounces={false}
            pointerEvents="none"
            setSupportMultipleWindows={false}
            style={styles.webview}
            containerStyle={styles.webview}
          />
        </View>
      </GestureDetector>

      <View style={styles.footer}>
        <Pressable
          onPress={() => goTo(pageNumber - 1)}
          disabled={pageNumber <= 1}
          accessibilityRole="button"
          accessibilityLabel="الصفحة السابقة"
          style={[styles.navButton, { borderColor: colors.border, opacity: pageNumber <= 1 ? 0.4 : 1 }]}>
          <Ionicons name="chevron-forward" size={20} color={colors.text} />
        </Pressable>
        <Pressable
          onPress={() => setJumpOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="الانتقال إلى صفحة أو سورة"
          style={styles.pageLabelButton}>
          <Text style={[styles.pageLabel, { color: colors.textSecondary }]}>
            {toArabicDigits(page.n)} / {toArabicDigits(SHUBA_MUSHAF.pages.length)}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => goTo(pageNumber + 1)}
          disabled={pageNumber >= SHUBA_MUSHAF.pages.length}
          accessibilityRole="button"
          accessibilityLabel="الصفحة التالية"
          style={[
            styles.navButton,
            {
              borderColor: colors.border,
              opacity: pageNumber >= SHUBA_MUSHAF.pages.length ? 0.4 : 1,
            },
          ]}>
          <Ionicons name="chevron-back" size={20} color={colors.text} />
        </Pressable>
      </View>

      <ShubaJumpSheet
        visible={jumpOpen}
        surahs={SHUBA_SURAHS}
        totalPages={SHUBA_MUSHAF.pages.length}
        currentPage={page.n}
        onClose={() => setJumpOpen(false)}
        onJump={goTo}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    gap: Spacing.two,
  },
  headerButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, alignItems: 'flex-end' },
  title: { fontSize: TypeScale.title, fontWeight: '700' },
  subtitle: { fontSize: TypeScale.caption, marginTop: 2 },
  note: {
    fontSize: TypeScale.micro,
    lineHeight: 18,
    textAlign: 'right',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.two,
  },
  pageArea: { flex: 1, marginHorizontal: Spacing.two },
  webview: { flex: 1, backgroundColor: 'transparent' },
  footer: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  navButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageLabel: { fontSize: TypeScale.label, fontVariant: ['tabular-nums'] },
  pageLabelButton: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.two },
});
