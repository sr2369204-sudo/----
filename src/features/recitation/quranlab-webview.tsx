/**
 * The Quran Lab page, on our own origin.
 *
 * It has to be a real page at `quranlab.mohamed-saeed.workers.dev`: the key is
 * bound to that origin, and the SDK opens its own frame on it. While the page
 * has no key yet it is shown, once, so the key can be typed on the phone and
 * kept on the device; after that it collapses to a pixel and only carries audio
 * and answers.
 */
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { QURANLAB_PAGE, type QuranLabStream } from './quranlab-stream';

export function QuranLabWebView({
  stream,
  expanded,
  surah,
  fromAyah,
  toAyah,
}: {
  stream: QuranLabStream;
  expanded: boolean;
  surah: number;
  fromAyah: number;
  toAyah: number;
}) {
  const ref = useRef<WebView<unknown>>(null);

  useEffect(() => {
    stream.attach((js) => {
      ref.current?.injectJavaScript(`${js};true;`);
    });
  }, [stream]);

  // A page that already holds the key starts as soon as it loads; one that does
  // not says so, and the app shows it so the key can be typed.
  useEffect(() => {
    if (expanded) return;
    const timer = setTimeout(() => {
      ref.current?.injectJavaScript(`window.qlStart&&window.qlStart(${JSON.stringify({ surah, fromAyah, toAyah })});true;`);
    }, 300);
    return () => clearTimeout(timer);
  }, [expanded, surah, fromAyah, toAyah]);

  return (
    <View style={expanded ? styles.full : styles.hidden} pointerEvents={expanded ? 'auto' : 'none'}>
      <WebView
        ref={ref}
        source={{ uri: QURANLAB_PAGE }}
        cacheEnabled={false}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback
        onLoadEnd={() => {
          if (!expanded) {
            ref.current?.injectJavaScript(
              `window.qlStart&&window.qlStart(${JSON.stringify({ surah, fromAyah, toAyah })});true;`,
            );
          }
        }}
        onMessage={(event) => stream.handleMessage(event.nativeEvent.data)}
        style={expanded ? styles.fullWeb : styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, left: -10, top: -10, opacity: 0 },
  web: { width: 1, height: 1, backgroundColor: 'transparent' },
  full: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0d1117', zIndex: 50 },
  fullWeb: { flex: 1, backgroundColor: '#0d1117' },
});
