import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { toArabicNumbers } from '@/features/home/utils/format';
import { adhanFor, phraseIndexAt } from '@/features/prayer/data/adhan-media';
import {
  recordNativeAdhanScreen,
  setNativeShowOverLockScreen,
  takeOverNativeAdhan,
} from '@/features/prayer/services/adhan-native';
import { PRAYER_LABELS } from '@/features/prayer/services/adhan-scheduler';
import {
  DEFAULT_ADHAN_SETTINGS,
  loadAdhanSettings,
  muezzinIdFor,
  visibleImages,
  type AdhanPrayerId,
  type AdhanSettings,
} from '@/features/prayer/services/adhan-settings';
import { loadPrayerCity } from '@/features/prayer/services/prayer-settings';

/**
 * Full-screen adhan: a photo behind, one phrase at a time centred in calligraphy,
 * replaced by the next phrase as the muezzin sings it. Only a close button.
 */
export default function AdhanScreen() {
  const database = useSQLiteContext();
  const [fontsReady] = useFonts({ ArefRuqaa: require('../../assets/fonts/ArefRuqaa-Regular.ttf') });
  const calligraphy = fontsReady ? 'ArefRuqaa' : undefined;
  const params = useLocalSearchParams<{ prayer?: string; via?: string }>();
  const [settings, setSettings] = useState<AdhanSettings>(DEFAULT_ADHAN_SETTINGS);
  const [place, setPlace] = useState('');
  const [settingsReady, setSettingsReady] = useState(false);
  const muezzin = adhanFor(muezzinIdFor(settings, params.prayer), params.prayer);
  const player = useAudioPlayer(muezzin.audio);
  const status = useAudioPlayerStatus(player);
  const prayerLabel =
    params.prayer && params.prayer in PRAYER_LABELS
      ? PRAYER_LABELS[params.prayer as AdhanPrayerId]
      : null;

  useEffect(() => {
    void loadAdhanSettings(database).then((loaded) => {
      setSettings(loaded);
      setSettingsReady(true);
    });
    void loadPrayerCity(database).then((city) => setPlace(city.name));
  }, [database]);

  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(
      () => undefined,
    );
    // The reader's own mode is restored on the way out: the adhan screen only
    // needs the foreground while it is open.
    return () => {
      void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true }).catch(
        () => undefined,
      );
    };
  }, []);

  useEffect(() => {
    recordNativeAdhanScreen(params.via ?? 'app', params.prayer ?? '');
  }, [params.via, params.prayer]);

  // The adhan screen is the one screen allowed over the lock screen, and only
  // while it is open: the manifest no longer asks for it, so the mushaf never
  // covers the lock screen when the phone wakes.
  useEffect(() => {
    setNativeShowOverLockScreen(true);
    return () => {
      setNativeShowOverLockScreen(false);
    };
  }, []);

  // Start once, as soon as the chosen recording has loaded. If the background
  // service was already playing it, carry on from where it was.
  const started = useRef(false);
  useEffect(() => {
    if (settingsReady && status.isLoaded && !started.current) {
      started.current = true;
      const resumeAt = takeOverNativeAdhan(muezzin.soundPath || muezzin.rawSound);
      if (resumeAt && resumeAt > 0.5) {
        void Promise.resolve(player.seekTo(resumeAt + 0.2))
          .catch(() => undefined)
          .then(() => player.play());
      } else {
        player.play();
      }
    }
  }, [player, settingsReady, status.isLoaded, muezzin.rawSound, muezzin.soundPath]);

  const images = useMemo(() => visibleImages(settings, params.prayer), [settings, params.prayer]);
  const phraseIndex = phraseIndexAt(muezzin.phraseStarts, status.currentTime);
  const image = images[phraseIndex % images.length];
  const finished = status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.3);

  const close = () => {
    setNativeShowOverLockScreen(false);
    try {
      player.pause();
    } catch {
      // Already released.
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <Image
        source={image.source}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={900}
      />
      <LinearGradient
        colors={['rgba(5,30,24,0.6)', 'rgba(5,30,24,0.4)', 'rgba(5,30,24,0.4)', 'rgba(5,30,24,0.82)']}
        locations={[0, 0.3, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
      <SafeAreaView style={styles.safe}>
        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="إغلاق"
            onPress={close}
            hitSlop={12}
            style={({ pressed }) => [styles.close, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
          <View style={styles.headings}>
            <Text style={styles.kicker}>{prayerLabel ? 'حان الآن وقت أذان' : 'الأذان'}</Text>
            {prayerLabel ? <Text style={[styles.title, { fontFamily: calligraphy }]}>{prayerLabel}</Text> : null}
            {place ? <Text style={styles.place}>{place}</Text> : null}
          </View>
          <View style={styles.closeSpacer} />
        </View>

        <View style={styles.center}>
          <View style={styles.goldLine} />
          <Text style={[styles.phrase, { fontFamily: calligraphy }]}>
            {finished ? 'تقبّل الله صلاتكم' : (muezzin.phrases[phraseIndex] ?? muezzin.name)}
          </Text>
          <View style={styles.goldLine} />
        </View>

        <View style={styles.bottom}>
          <View style={styles.dots}>
            {muezzin.phrases.map((_, index) => (
              <View
                key={index}
                style={[styles.dot, index === phraseIndex && !finished && styles.dotActive]}
              />
            ))}
          </View>
          <Text style={styles.muezzin}>
            {muezzin.phrases.length > 0
              ? `${muezzin.name} · ${toArabicNumbers(phraseIndex + 1)} من ${toArabicNumbers(muezzin.phrases.length)}`
              : muezzin.name}
          </Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07281F' },
  safe: { flex: 1, justifyContent: 'space-between' },
  top: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
  },
  closeSpacer: { width: 44 },
  headings: { flex: 1, alignItems: 'center' },
  kicker: { color: '#fff', fontSize: 15 },
  title: {
    color: '#F0D79A',
    fontSize: 44,
    lineHeight: 70,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowRadius: 12,
  },
  place: { color: 'rgba(255,255,255,0.9)', fontSize: 14 },
  bottom: { paddingHorizontal: 18, paddingBottom: 26, gap: 14 },
  center: { alignItems: 'center', paddingHorizontal: 24, gap: 16 },
  goldLine: { width: 90, height: 1, backgroundColor: 'rgba(230,196,110,0.8)' },
  phrase: {
    color: '#fff',
    fontSize: 38,
    lineHeight: 66,
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowRadius: 12,
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.45)' },
  dotActive: { width: 18, backgroundColor: '#E6C46E' },
  muezzin: { color: 'rgba(255,255,255,0.85)', fontSize: 12, textAlign: 'center' },
});
