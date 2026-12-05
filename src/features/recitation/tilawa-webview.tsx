/**
 * The off-screen page the Tilawa engine runs in.
 *
 * It is one pixel and out of the way: it draws nothing, and the mushaf page is
 * untouched. The microphone audio goes in through `injectJavaScript`, the words
 * come back through the WebView's own message channel.
 */
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { TILAWA_PAGE_HTML } from './tilawa-page';
import type { TilawaStream } from './tilawa-stream';

export function TilawaWebView({
  stream,
  surah,
  fromAyah,
  toAyah,
}: {
  stream: TilawaStream;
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

  return (
    <View style={styles.holder} pointerEvents="none">
      <WebView
        ref={ref}
        source={{ html: TILAWA_PAGE_HTML, baseUrl: 'https://tilawa.local/' }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess
        mixedContentMode="always"
        onLoadEnd={() => stream.boot({ surah, fromAyah, toAyah })}
        onMessage={(event) => stream.handleMessage(event.nativeEvent.data)}
        style={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  holder: { position: 'absolute', width: 1, height: 1, left: -10, top: -10, opacity: 0 },
  web: { width: 1, height: 1, backgroundColor: 'transparent' },
});
