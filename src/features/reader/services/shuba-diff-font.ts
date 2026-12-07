/**
 * The fonts the difference card draws with.
 *
 * Both lines of the card must read like the page behind it, so the حفص line is
 * drawn with the very font the page draws its words with, and the شعبة line
 * with the Uthmanic Shuba font. The card is a popup outside the page grid, so
 * it inherits nothing: each line names its font explicitly.
 */

/** The per-page QCF font the mushaf itself is drawn with. */
export const MUSHAF_PAGE_FONT = 'QcfTajweedPage';

/** The Uthmanic Shuba font, bundled as a subset of the words this app marks. */
export const SHUBA_TEXT_FONT = 'ShubaSubset';

/**
 * The `@font-face` that makes the Shuba font available to the card. `source`
 * is a `file://` address in the app cache, the same way the page font is
 * handed over, so the document carries a short rule instead of the font bytes.
 */
export function shubaSubsetFontFace(source: string): string {
  return `@font-face {
  font-family: "${SHUBA_TEXT_FONT}";
  src: url("${source}") format("truetype");
  font-display: block;
}`;
}

/**
 * The font rules of the card. The page font is a colour font, so the palette
 * follows the page's own light and dark palettes.
 */
export function shubaDiffFontRules(isDark: boolean): string {
  return `#shuba-diff-pop .shuba-diff-text {
  font-family: "${MUSHAF_PAGE_FONT}", "Noto Naskh Arabic", serif;
  font-palette: ${isDark ? '--QcfDark' : '--QcfLight'};
  font-size: 21px;
  line-height: 1.85;
  flex: 1 1 auto;
  min-width: 0;
  color: ${isDark ? '#f2ead8' : '#12211c'};
}
#shuba-diff-pop .shuba-diff-text[data-reading="shuba"] {
  font-family: "${SHUBA_TEXT_FONT}", "${MUSHAF_PAGE_FONT}", "Noto Naskh Arabic", serif;
  font-palette: ${isDark ? '--QcfDark' : '--QcfLight'};
}`;
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Decodes base64 into the bytes it stands for; padding is not needed. A
 * `data:` address is accepted too, and only the part after its comma is read.
 */
export function base64ToBytes(source: string): Uint8Array {
  const comma = source.indexOf(',');
  const body = source.startsWith('data:') && comma >= 0 ? source.slice(comma + 1) : source;
  const clean = body.replace(/[^A-Za-z0-9+/]/g, '');
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let index = 0;
  let buffer = 0;
  let bits = 0;
  for (let position = 0; position < clean.length; position += 1) {
    const value = BASE64_ALPHABET.indexOf(clean[position]);
    if (value < 0) {
      continue;
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[index] = (buffer >> bits) & 0xff;
      index += 1;
    }
  }
  return index === bytes.length ? bytes : bytes.subarray(0, index);
}
