import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { veilOpacity, veilSpin } from './rotationTurn';

type Props = {
  isDark: boolean;
  accent: string;
  textColor: string;
};

/**
 * Covers the page while the phone is turned and the page is being laid out
 * again. It is a layer over the page, never a replacement for it: the page
 * keeps its place underneath, so lifting the veil shows it where it belongs
 * instead of flashing a white sheet.
 *
 * It is always mounted, and its opacity comes from rotationTurn rather than
 * from state. A turn re-lays this whole screen out; a veil that had to be
 * rendered in order to appear appeared after the page had already been redrawn
 * in the old shape, and one that lived in state was rebuilt with the screen
 * under it. Raised from outside React it is on screen on the first frame of the
 * turn.
 */
export function RotationVeil({ isDark, accent, textColor }: Props) {
  const spin = veilSpin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLabel="جاري تجهيز الصفحة"
      style={[
        styles.veil,
        { backgroundColor: isDark ? '#191309' : '#fffdf7', opacity: veilOpacity },
      ]}>
      <View style={styles.icon}>
        <Animated.View style={{ transform: [{ rotate: spin }] }}>
          <Ionicons name="phone-portrait-outline" size={68} color={accent} />
        </Animated.View>
      </View>
      <Text style={[styles.label, { color: textColor }]}>بنجهّز الصفحة…</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  veil: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    zIndex: 200,
  },
  icon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 19,
    fontWeight: '600',
  },
});
