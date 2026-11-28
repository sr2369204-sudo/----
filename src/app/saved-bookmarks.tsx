import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import BookmarksScreen from './bookmarks';
import SavedWordsScreen from './saved-words';

type Tab = 'words' | 'bookmarks';

const TABS: { id: Tab; label: string }[] = [
  { id: 'words', label: 'الكلمات المحفوظة' },
  { id: 'bookmarks', label: 'الإشارات' },
];

/** One home box for both lists: two tabs over the existing screens. */
export default function SavedAndBookmarksScreen() {
  const colors = useTheme();
  const [tab, setTab] = useState<Tab>('words');

  return (
    <SafeAreaView edges={['top']} style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <View style={[styles.tabs, { borderBottomColor: colors.border }]}>
        {TABS.map((item) => {
          const active = item.id === tab;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setTab(item.id)}
              style={[styles.tab, active && { borderBottomColor: colors.accent }]}>
              <Text
                style={[
                  styles.tabText,
                  { color: active ? colors.primary : colors.textSecondary },
                  active && styles.tabTextActive,
                ]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.body}>
        {tab === 'words' ? <SavedWordsScreen embedded /> : <BookmarksScreen embedded />}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  body: { flex: 1 },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  tabText: { fontSize: 16 },
  tabTextActive: { fontWeight: '700' },
});
