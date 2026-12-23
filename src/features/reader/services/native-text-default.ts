/**
 * Which display a reader gets when he never touched the switch.
 *
 * On the 1.4.0 binary the native-text page had no Uthmanic font (system
 * serif) and its first open paid for parsing the bundled layout/tajweed
 * JSON, so it looked bad and opened slowly. The old WebView display stays
 * the default there. From the 1.5.0 binary — which embeds the Madinah
 * Uthmanic font — native text becomes the default again. An explicit
 * choice in settings always wins, on either binary.
 */
export function resolveNativeTextPreference(
  saved: string | null | undefined,
  nativeApplicationVersion: string | null | undefined,
): boolean {
  if (saved === 'true') return true;
  if (saved === 'false') return false;
  const parts = (nativeApplicationVersion ?? '')
    .split('.')
    .map((part) => Number.parseInt(part, 10));
  const [major = 0, minor = 0] = parts;
  return major > 1 || (major === 1 && minor >= 5);
}
