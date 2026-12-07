import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

type Props = {
  visible: boolean;
  isDark: boolean;
  accent: string;
  textColor: string;
};

/**
 * Covers the page while the phone is turned and the page is being laid out
 * again. It is a layer over the page, never a replacement for it: the page
 * keeps its place underneath, so lifting the veil shows it where it belongs
 * instead of flashing a white sheet.
 */
export function RotationVeil({ visible, isDark, accent, textColor }: Props) {
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      spin.stopAnimation();
      spin.setValue(0);
      return;
    }
    // One slow full turn, repeated: a phone going round says "turn me" without
    // the busy-spinner feel of a page that failed.
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1600,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin, visible]);

  if (!visible) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      accessibilityLabel="جاري تجهيز الصفحة"
      style={[styles.veil, { backgroundColor: isDark ? '#191309' : '#fffdf7' }]}>
      <Animated.View
        style={{
          transform: [
            {
              rotate: spin.interpolate({
                inputRange: [0, 1],
                outputRange: ['0deg', '360deg'],
              }),
            },
          ],
        }}>
        <Ionicons name="phone-portrait-outline" size={68} color={accent} />
      </Animated.View>
      <Text style={[styles.label, { color: textColor }]}>بنجهّز الصفحة…</Text>
    </View>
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
  label: {
    fontSize: 19,
    fontWeight: '600',
  },
});
