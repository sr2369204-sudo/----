import { Directory, File, Paths } from 'expo-file-system';

import { SHUBA_SUBSET_FONT_SRC } from '@/features/reader/assets/shuba-subset-font-base64';

import { base64ToBytes } from './shuba-diff-font';

/**
 * The Shuba font as a file in the app cache.
 *
 * Handing 183 KB of base64 to the page in one injection is what left the card
 * with empty boxes on the phone: the font never reached the document. Writing
 * it once and pointing a `@font-face` at the file is the same route the page
 * font takes, so the card's font is there before the card is ever opened.
 */

const FONT_DIRECTORY_NAME = 'mushaf-fonts';
const FONT_FILE_NAME = 'shuba-subset.ttf';

let resolvedUri: string | null = null;
let attempted = false;

/** The font's `file://` address, written once per run; null if it failed. */
export function shubaSubsetFontUri(): string | null {
  if (attempted) {
    return resolvedUri;
  }
  attempted = true;
  try {
    const directory = new Directory(Paths.cache, FONT_DIRECTORY_NAME);
    if (!directory.exists) {
      directory.create({ intermediates: true, idempotent: true });
    }
    const bytes = base64ToBytes(SHUBA_SUBSET_FONT_SRC);
    const file = new File(directory, FONT_FILE_NAME);
    if (!file.exists || file.size !== bytes.byteLength) {
      file.create({ overwrite: true, intermediates: true });
      file.write(bytes);
    }
    resolvedUri = file.uri;
  } catch {
    resolvedUri = null;
  }
  return resolvedUri;
}
