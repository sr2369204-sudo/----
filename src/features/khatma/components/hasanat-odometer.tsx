import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { odometerColumns } from '@/features/khatma/services/khatma';

const DIGIT_HEIGHT = 34;
const DIGIT_WIDTH = 17;
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * A rolling counter (like a car odometer). Every column is a strip of digits that slides up under
 * a fixed window, all driven by one native value, so the number never changes width and the
 * motion stays smooth. The low columns roll the most and the high ones the least.
 */
export function HasanatOdometer({
  value,
  delay = 0,
  duration = 1900,
  color,
  onDone,
}: {
  value: number;
  delay?: number;
  duration?: number;
  color: string;
  onDone?: () => void;
}) {
  const columns = useMemo(() => odometerColumns(value), [value]);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const run = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(progress, {
        toValue: 1,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    run.start(({ finished }) => {
      if (finished) {
        onDone?.();
      }
    });
    return () => run.stop();
  }, [delay, duration, onDone, progress]);

  return (
    <View style={styles.row} accessible accessibilityLabel={String(Math.round(value))}>
      {columns.map((column, index) => {
        if (column.kind === 'separator') {
          return (
            <Text key={index} style={[styles.separator, { color }]}>
              ٬
            </Text>
          );
        }
        const cells = Array.from({ length: column.steps + 1 }, (_, i) => ARABIC_DIGITS[i % 10]);
        return (
          <View key={index} style={styles.window}>
            <Animated.View
              style={{
                transform: [
                  {
                    translateY: progress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -column.steps * DIGIT_HEIGHT],
                    }),
                  },
                ],
              }}
            >
              {cells.map((digit, i) => (
                <Text key={i} style={[styles.digit, { color }]}>
                  {digit}
                </Text>
              ))}
            </Animated.View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', direction: 'ltr', height: DIGIT_HEIGHT },
  window: { width: DIGIT_WIDTH, height: DIGIT_HEIGHT, overflow: 'hidden' },
  digit: {
    height: DIGIT_HEIGHT,
    lineHeight: DIGIT_HEIGHT,
    width: DIGIT_WIDTH,
    fontSize: 26,
    fontWeight: '900',
    textAlign: 'center',
    includeFontPadding: false,
  },
  separator: { width: 8, fontSize: 22, fontWeight: '900', textAlign: 'center', lineHeight: DIGIT_HEIGHT },
});
