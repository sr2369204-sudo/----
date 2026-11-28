import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { BlurView, LinearGradient } from '@/components/ui/optional-native-views';
import { ConcentricRings } from '@/features/khatma/components/khatma-ring';
import { useIsDarkTheme } from '@/hooks/use-theme';

/**
 * Frosted-glass look for the prayer-times and occasions screens. Light mode is
 * a pale mint wash with white glass cards; dark mode is deep emerald with
 * translucent glass. Gradients and blur come from `optional-native-views`, so a
 * phone without those native views falls back to flat tints instead of crashing.
 */
export type GlassPalette = {
  dark: boolean;
  gradient: [string, string, string];
  blobs: [string, string, string];
  card: string;
  cardBorder: string;
  cardShadow: string;
  text: string;
  textSecondary: string;
  primary: string;
  gold: string;
  heroGradient: [string, string];
  heroBorder: string;
  heroText: string;
  heroSub: string;
  activeCard: string;
  activeBorder: string;
  chip: string;
  ringTrack: string;
  ringColor: string;
};

const LIGHT: GlassPalette = {
  dark: false,
  gradient: ['#DDEFE6', '#EAF3EE', '#F3F1E4'],
  blobs: ['#7FCBA8', '#F0D79A', '#A8D8E0'],
  card: 'rgba(255,255,255,0.66)',
  cardBorder: 'rgba(255,255,255,0.95)',
  cardShadow: '#0E7A57',
  text: '#0E3B2D',
  textSecondary: '#5C7B6E',
  primary: '#0E7A57',
  gold: '#A47A1E',
  heroGradient: ['#178363', '#0A543E'],
  heroBorder: 'rgba(230,196,110,0.6)',
  heroText: '#FFFFFF',
  heroSub: '#F0D79A',
  activeCard: 'rgba(255,255,255,0.92)',
  activeBorder: '#C9A24A',
  chip: 'rgba(255,255,255,0.55)',
  ringTrack: 'rgba(255,255,255,0.2)',
  ringColor: '#F0D79A',
};

const DARK: GlassPalette = {
  dark: true,
  gradient: ['#0B3B30', '#0F5A47', '#1C6A68'],
  blobs: ['#2FB584', '#D9B45B', '#3E9DB0'],
  card: 'rgba(255,255,255,0.10)',
  cardBorder: 'rgba(255,255,255,0.22)',
  cardShadow: '#000000',
  text: '#F4F1E6',
  textSecondary: '#A9C9BD',
  primary: '#8EE0BC',
  gold: '#E6C46E',
  heroGradient: ['rgba(255,255,255,0.20)', 'rgba(255,255,255,0.07)'],
  heroBorder: 'rgba(230,196,110,0.55)',
  heroText: '#FFFFFF',
  heroSub: '#F0D79A',
  activeCard: 'rgba(255,255,255,0.22)',
  activeBorder: '#E6C46E',
  chip: 'rgba(255,255,255,0.14)',
  ringTrack: 'rgba(255,255,255,0.2)',
  ringColor: '#F0D79A',
};

export function useGlassPalette(): GlassPalette {
  return useIsDarkTheme() ? DARK : LIGHT;
}

/** Full-screen gradient with three soft colour blobs behind the content. */
export function GlassBackground({ palette, children }: { palette: GlassPalette; children: ReactNode }) {
  const blobOpacity = palette.dark ? 0.4 : 0.42;
  return (
    <View style={styles.fill}>
      <LinearGradient colors={palette.gradient} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={[styles.blob, { width: 260, height: 260, top: -80, left: -90, backgroundColor: palette.blobs[0], opacity: blobOpacity }]} />
        <View style={[styles.blob, { width: 240, height: 240, top: 300, right: -110, backgroundColor: palette.blobs[1], opacity: blobOpacity * 0.8 }]} />
        <View style={[styles.blob, { width: 280, height: 280, bottom: -100, left: -80, backgroundColor: palette.blobs[2], opacity: blobOpacity }]} />
        <BlurView intensity={palette.dark ? 55 : 45} tint={palette.dark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
      </View>
      {children}
    </View>
  );
}

/** Translucent card with a soft border and, where available, a blur behind it. */
export function GlassCard({
  palette,
  style,
  active = false,
  children,
}: {
  palette: GlassPalette;
  style?: StyleProp<ViewStyle>;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: active ? palette.activeCard : palette.card,
          borderColor: active ? palette.activeBorder : palette.cardBorder,
          borderWidth: active ? 1.5 : 1,
          shadowColor: palette.cardShadow,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/**
 * Countdown / next-occasion box: gradient glass, gold hairline, a very faint
 * round pattern. Children are laid out by the caller.
 */
export function HeroBox({
  palette,
  height,
  children,
}: {
  palette: GlassPalette;
  height: number;
  children: ReactNode;
}) {
  return (
    <View style={[styles.hero, { height, borderColor: palette.heroBorder }]}>
      <LinearGradient colors={palette.heroGradient} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={styles.heroPattern}>
        <ConcentricRings size={height * 1.7} color="#FFFFFF" opacity={0.07} />
      </View>
      <View style={styles.heroBody}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  blob: { position: 'absolute', borderRadius: 999 },
  card: {
    borderRadius: 20,
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 0,
  },
  hero: {
    marginHorizontal: 16,
    marginBottom: 14,
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
  },
  heroPattern: { ...(StyleSheet.absoluteFill as object), alignItems: 'center', justifyContent: 'center' },
  heroBody: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
});
