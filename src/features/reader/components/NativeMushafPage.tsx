import { useFonts } from 'expo-font';
import { memo, useMemo } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import type { Highlight } from '@/features/annotations/types';
import type { MushafPage, MushafPageWord } from '@/features/quran/types';
import { tajweedRuleColors } from '@/features/quran/services/tajweed';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import {
  loadNativeData,
  nativeLineFontSize,
  nativeLineIsCentred,
  planNativeRows,
  tajweedSegmentsFor,
} from '@/features/reader/services/native-page';
import type { ElementRect, TopicBand } from './MushafPageViewer';
import { MUSHAF_FRAME_INSET_X, MUSHAF_FRAME_INSET_Y } from './MushafFrame';
import type { PageCanvas } from './page-canvas';

type Props = {
  page: MushafPage;
  canvas: PageCanvas;
  showTajweed: boolean;
  isDark: boolean;
  highlights: Highlight[];
  selectedElementIds: string[] | null;
  topicBands?: TopicBand[];
  hiddenAyahIds?: string[];
  tasmi3Active?: boolean;
  activeAyahId?: string | null;
  activeWordId?: string | null;
  recitationFocus?: boolean;
  onWordPress: (
    surahNumber: number,
    ayahNumber: number,
    wordId: string,
    rect: ElementRect,
    gesture: 'tap' | 'longPress',
  ) => void;
  onAyahPress: (
    surahNumber: number,
    ayahNumber: number,
    rect: ElementRect,
    gesture: 'tap' | 'longPress',
  ) => void;
  onBackgroundPress?: () => void;
};

/**
 * One mushaf page as native text: 15 printed lines, each justified by word
 * spacing exactly as the printed page assigns its words, never re-wrapped.
 * No WebView, no per-page font download, no document to paint — the page is
 * on screen in the same frame the pager lands on it. Rendered only when the
 * reader.nativeText switch is on; the WebView page remains the fallback.
 *
 * Font: KFGQPC HAFS Uthmanic Script v0.18 (the Madinah Mushaf hand),
 * bundled unmodified in assets/fonts/ and loaded at runtime through
 * expo-font, which ships in the current build; source and licence are
 * recorded in docs/uthmanic-font.md. Until it loads — or if loading
 * fails — the platform Arabic serif renders the text, so a font failure
 * never blanks a page. Header, footer and title-side text stay on the
 * platform serif: the Uthmani font has no «·» separator and draws «۞» as
 * a plain asterisk. Tajweed colours come from the bundled source
 * segments as coloured spans.
 */
const UTHMANIC_FONT = 'UthmanicHafs';
const UTHMANIC_FONT_MAP = {
  [UTHMANIC_FONT]: require('../../../../assets/fonts/UthmanicHafs1Ver18.ttf'),
};
const SYSTEM_ARABIC_FONT = Platform.OS === 'ios' ? 'Traditional Arabic' : 'serif';
export const NativeMushafPage = memo(function NativeMushafPage({
  page,
  canvas,
  showTajweed,
  isDark,
  highlights,
  selectedElementIds,
  topicBands = [],
  hiddenAyahIds = [],
  tasmi3Active = false,
  activeAyahId = null,
  activeWordId = null,
  recitationFocus = false,
  onWordPress,
  onAyahPress,
  onBackgroundPress: _onBackgroundPress,
}: Props) {
  const [uthmanicLoaded, uthmanicError] = useFonts(UTHMANIC_FONT_MAP);
  const uthmanicReady = uthmanicLoaded && !uthmanicError;
  const quranFont = uthmanicReady ? UTHMANIC_FONT : SYSTEM_ARABIC_FONT;
  const rows = useMemo(() => planNativeRows(page), [page]);
  const lineByNumber = useMemo(
    () => new Map(page.lines.map((line) => [line.lineNumber, line])),
    [page],
  );
  const { tajweed } = loadNativeData();
  const textColor = isDark ? '#f3e9d2' : '#1d1608';
  const sheetWidth = canvas.width - MUSHAF_FRAME_INSET_X * 2 - 14;

  const highlightByWord = useMemo(() => {
    const map = new Map<string, Highlight>();
    for (const highlight of highlights) {
      if (highlight.target.type === 'word') {
        map.set(highlight.target.wordId, highlight);
      }
    }
    return map;
  }, [highlights]);
  const ayahHighlight = useMemo(() => {
    const map = new Map<string, Highlight>();
    for (const highlight of highlights) {
      if (highlight.target.type === 'ayah') {
        map.set(`${highlight.target.surahNumber}:${highlight.target.ayahNumber}`, highlight);
      }
    }
    return map;
  }, [highlights]);
  const bandByAyah = useMemo(() => {
    const map = new Map<string, string>();
    for (const band of topicBands) {
      for (const ayahId of band.ayahIds) {
        map.set(ayahId, band.color);
      }
    }
    return map;
  }, [topicBands]);
  const selected = useMemo(() => new Set(selectedElementIds ?? []), [selectedElementIds]);
  const hidden = useMemo(() => new Set(hiddenAyahIds), [hiddenAyahIds]);

  const segmentsCache = useMemo(() => new Map<string, ReturnType<typeof tajweedSegmentsFor>>(), []);

  function wordSegments(word: MushafPageWord) {
    if (!showTajweed) {
      return [{ text: word.textUthmani, rule: null }];
    }
    const key = `${word.surahNumber}:${word.ayahNumber}`;
    let ayahSegments = segmentsCache.get(key);
    if (!ayahSegments) {
      ayahSegments = tajweedSegmentsFor(tajweed, word.surahNumber, word.ayahNumber);
      segmentsCache.set(key, ayahSegments);
    }
    return ayahSegments[word.position - 1] ?? [{ text: word.textUthmani, rule: null }];
  }

  function renderWord(word: MushafPageWord, fontSize: number) {
    const ayahId = `ayah-${word.surahNumber}-${word.ayahNumber}`;
    const concealed = tasmi3Active || hidden.has(ayahId);
    const wordHighlight = highlightByWord.get(word.id);
    const ayahMark = ayahHighlight.get(`${word.surahNumber}:${word.ayahNumber}`);
    const band = bandByAyah.get(ayahId);
    const isSelected =
      !recitationFocus &&
      (selected.has(`word-${word.id}`) || selected.has(ayahId));
    const isActiveWord = activeWordId === `word-${word.id}`;
    const isActiveAyah = activeAyahId === ayahId;
    const backgroundColor = isActiveWord
      ? 'rgba(46, 160, 90, 0.45)'
      : isSelected
        ? 'rgba(184, 146, 63, 0.35)'
        : wordHighlight
          ? withOpacity(wordHighlight.color, wordHighlight.opacity)
          : ayahMark
            ? withOpacity(ayahMark.color, ayahMark.opacity * 0.55)
            : isActiveAyah
              ? 'rgba(46, 160, 90, 0.18)'
              : band
                ? withOpacity(band, 0.22)
                : undefined;

    if (word.charType === 'end') {
      return (
        <Text
          key={word.id + word.position}
          accessibilityRole="button"
          accessibilityLabel={`إجراءات الآية ${word.ayahNumber}`}
          onPress={(event) =>
            onAyahPress(word.surahNumber, word.ayahNumber, rectFromEvent(event), 'tap')
          }
          onLongPress={(event) =>
            onAyahPress(word.surahNumber, word.ayahNumber, rectFromEvent(event), 'longPress')
          }
          style={[
            styles.marker,
            {
              fontFamily: quranFont,
              fontSize: fontSize * 0.82,
              color: concealed ? 'transparent' : isDark ? '#d4b872' : '#8a6d2f',
              backgroundColor,
              textShadowColor: concealed ? textColor : 'transparent',
              textShadowRadius: concealed ? 14 : 0,
            },
          ]}>
          {/* In the Uthmani font the Arabic-Indic digits themselves draw
              inside the ayah medallion; prefixing ۝ would double it. The
              system fallback needs the ۝ ornament spelled out. */}
          {uthmanicReady
            ? toArabicNumberString(word.ayahNumber)
            : `۝${toArabicNumberString(word.ayahNumber)}`}
        </Text>
      );
    }

    return (
      <Text
        key={word.id}
        accessibilityRole="button"
        accessibilityLabel={`${word.textUthmani}، كلمة ${word.position} من الآية ${word.ayahNumber}`}
        onPress={(event) =>
          onWordPress(word.surahNumber, word.ayahNumber, word.id, rectFromEvent(event), 'tap')
        }
        onLongPress={(event) =>
          onWordPress(
            word.surahNumber,
            word.ayahNumber,
            word.id,
            rectFromEvent(event),
            'longPress',
          )
        }
        style={[
          styles.word,
          {
            fontFamily: quranFont,
            fontSize,
            backgroundColor,
            color: concealed ? 'transparent' : textColor,
            textShadowColor: concealed ? textColor : 'transparent',
            textShadowRadius: concealed ? 16 : 0,
          },
        ]}>
        {wordSegments(word).map((segment, index) => (
          <Text
            key={index}
            style={{
              color: concealed
                ? 'transparent'
                : showTajweed && segment.rule
                  ? tajweedRuleColors[segment.rule] ?? textColor
                  : textColor,
            }}>
            {segment.text}
          </Text>
        ))}
      </Text>
    );
  }

  const firstSurah = page.surahs[0];

  return (
    <View
      style={[
        styles.sheet,
        {
          left: MUSHAF_FRAME_INSET_X + 7,
          right: MUSHAF_FRAME_INSET_X + 7,
          top: MUSHAF_FRAME_INSET_Y + 4,
          bottom: MUSHAF_FRAME_INSET_Y + 4,
        },
      ]}>
      <View style={styles.header}>
        <Text style={[styles.headerText, { color: textColor }]}>
          {`الجزء ${toArabicNumberString(page.juzNumber)} · الحزب ${toArabicNumberString(page.hizbNumber)}`}
        </Text>
        <Text style={[styles.headerText, { color: textColor }]}>
          {firstSurah ? `سورة ${firstSurah.nameArabic}` : ''}
        </Text>
      </View>
      {rows.map((row) => {
        if (row.kind === 'empty') {
          return <View key={row.row} style={styles.row} />;
        }
        if (row.kind === 'surahTitle') {
          const surah = page.surahs.find((item) => item.surahNumber === row.surahNumber);
          return (
            <View key={row.row} style={[styles.row, styles.titleBand, isDark && styles.titleBandDark]}>
              <Text style={[styles.titleSide, { color: textColor }]}>
                {`آياتها ${toArabicNumberString(surah?.ayahCount ?? 0)}`}
              </Text>
              <Text
                style={[
                  styles.titleName,
                  {
                    color: textColor,
                    fontFamily: quranFont,
                    // The Uthmani font has one weight; never fake-bold it.
                    fontWeight: uthmanicReady ? '400' : '700',
                  },
                ]}>
                {`سورة ${surah?.nameArabic ?? ''}`}
              </Text>
              <Text style={[styles.titleSide, { color: textColor }]}>
                {`ترتيبها ${toArabicNumberString(row.surahNumber)}`}
              </Text>
            </View>
          );
        }
        if (row.kind === 'basmala') {
          return (
            <View key={row.row} style={[styles.row, styles.centredRow]}>
              <Text
                style={[
                  styles.word,
                  {
                    fontFamily: quranFont,
                    fontSize: nativeLineFontSize(sheetWidth, 22),
                    color: tasmi3Active ? 'transparent' : textColor,
                    textShadowColor: tasmi3Active ? textColor : 'transparent',
                    textShadowRadius: tasmi3Active ? 16 : 0,
                  },
                ]}>
                {(page.basmalaWords ?? []).map((word) => word.textUthmani).join(' ')}
              </Text>
            </View>
          );
        }
        const line = lineByNumber.get(row.lineNumber);
        if (!line) {
          return <View key={row.row} style={styles.row} />;
        }
        const chars = line.words.reduce((sum, word) => sum + word.textUthmani.length + 1, 0);
        const fontSize = nativeLineFontSize(sheetWidth, chars);
        return (
          <View
            key={row.row}
            style={[
              styles.row,
              nativeLineIsCentred(chars) ? styles.centredRow : styles.justifiedRow,
            ]}>
            {line.words.map((word) => renderWord(word, fontSize))}
          </View>
        );
      })}
      <Text style={[styles.footer, { color: textColor }]}>
        {`۞ ${toArabicNumberString(page.pageNumber)} ۞`}
      </Text>
    </View>
  );
});

function rectFromEvent(event: { nativeEvent: { pageX: number; pageY: number } }): ElementRect {
  return {
    x: event.nativeEvent.pageX - 24,
    y: event.nativeEvent.pageY - 14,
    width: 48,
    height: 28,
  };
}

function withOpacity(color: string, opacity: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) {
    return 'transparent';
  }
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Math.max(0, Math.min(1, opacity))})`;
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    paddingBottom: 2,
  },
  headerText: {
    fontSize: 12.5,
    fontFamily: SYSTEM_ARABIC_FONT,
  },
  row: {
    flex: 1,
    alignItems: 'center',
  },
  justifiedRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
  },
  centredRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'center',
    gap: 14,
  },
  titleBand: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(24, 96, 60, 0.16)',
    borderWidth: 1,
    borderColor: '#b8923f',
    borderRadius: 6,
    paddingHorizontal: 10,
    marginVertical: 3,
  },
  titleBandDark: {
    backgroundColor: 'rgba(24, 96, 60, 0.3)',
  },
  titleName: {
    fontSize: 19,
    fontWeight: '700',
    fontFamily: SYSTEM_ARABIC_FONT,
  },
  titleSide: {
    fontSize: 11.5,
    fontFamily: SYSTEM_ARABIC_FONT,
  },
  word: {
    fontFamily: SYSTEM_ARABIC_FONT,
    includeFontPadding: false,
  },
  marker: {
    fontFamily: SYSTEM_ARABIC_FONT,
    includeFontPadding: false,
  },
  footer: {
    textAlign: 'center',
    fontSize: 12.5,
    paddingTop: 2,
    fontFamily: SYSTEM_ARABIC_FONT,
  },
});
