import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, AppState, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';

import {
  GENTLE_REMINDER_INTERVAL_MS,
  GENTLE_REMINDER_RETRY_MS,
  GENTLE_REMINDER_VISIBLE_MS,
  gentleReminderPhrase,
} from '../gentle-reminders';
import { useGentleReminderStore } from '../state/gentle-reminder-store';

/**
 * The five-minute gentle reminder: a small card that slides down from the
 * top, rests a few seconds, and leaves on its own. It takes no touches at
 * all (`pointerEvents="none"`), so reading and page flipping underneath it
 * are never interrupted, and it waits quietly while a dialog is open or the
 * app is in the background instead of piling up behind them.
 *
 * `suppressed` is how the layout says "not now" — the intro is still
 * playing, or the update / download dialog is on screen.
 */
export function GentleReminderToast({ suppressed }: { suppressed: boolean }) {
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  const enabled = useGentleReminderStore((state) => state.enabled);
  const hydrated = useGentleReminderStore((state) => state.hydrated);
  const [phrase, setPhrase] = useState<string | null>(null);
  const [progress] = useState(() => new Animated.Value(0));
  const shownCount = useRef(0);
  const suppressedRef = useRef(suppressed);
  useEffect(() => {
    suppressedRef.current = suppressed;
  }, [suppressed]);

  useEffect(() => {
    if (!enabled || !hydrated) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (delay: number) => {
      timer = setTimeout(show, delay);
    };
    const show = () => {
      if (cancelled) {
        return;
      }
      if (suppressedRef.current || AppState.currentState !== 'active') {
        schedule(GENTLE_REMINDER_RETRY_MS);
        return;
      }
      setPhrase(gentleReminderPhrase(shownCount.current));
      shownCount.current += 1;
      Animated.timing(progress, {
        toValue: 1,
        duration: 550,
        useNativeDriver: true,
      }).start();
      timer = setTimeout(hide, GENTLE_REMINDER_VISIBLE_MS);
    };
    const hide = () => {
      Animated.timing(progress, {
        toValue: 0,
        duration: 450,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && !cancelled) {
          setPhrase(null);
        }
      });
      if (!cancelled) {
        schedule(GENTLE_REMINDER_INTERVAL_MS);
      }
    };

    // The first one comes five minutes in, never the moment the app opens.
    schedule(GENTLE_REMINDER_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timer) {
        clearTimeout(timer);
      }
      progress.stopAnimation();
      progress.setValue(0);
    };
  }, [enabled, hydrated, progress]);

  if (phrase === null || !enabled) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.slot, { top: insets.top + 10 }]}>
      <Animated.View
        style={[
          styles.card,
          {
            backgroundColor: colors.glassOverlaySurface,
            borderColor: `${colors.accent}66`,
            opacity: progress,
            transform: [
              {
                translateY: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-26, 0],
                }),
              },
            ],
          },
        ]}>
        <Ionicons name="heart-outline" size={16} color={colors.accent} />
        <Text style={[styles.text, { color: colors.text }]}>{phrase}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 24,
    zIndex: 60,
    elevation: 60,
  },
  card: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 9,
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  text: {
    flexShrink: 1,
    fontSize: 14.5,
    lineHeight: 23,
    fontWeight: '700',
    textAlign: 'center',
  },
});
