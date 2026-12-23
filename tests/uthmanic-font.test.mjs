import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// The native reader's Uthmani font is licensed only unmodified
// (docs/uthmanic-font.md): pin the exact bytes so a subset, rename or
// format conversion cannot slip in unnoticed.
const FONT_SHA256 = 'a0636e68e375af9552470d67773936f54d536e6586ce2608311b2fe7f9cbec3a';

test('bundled Uthmani font is the documented KFGQPC v0.18 file, byte for byte', () => {
  const bytes = readFileSync(new URL('../assets/fonts/UthmanicHafs1Ver18.ttf', import.meta.url));
  assert.equal(bytes.length, 242368);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), FONT_SHA256);
});

test('the licence accompanies the font and the source is documented', () => {
  const licence = readFileSync(
    new URL('../assets/fonts/UthmanicHafs-LICENSE.txt', import.meta.url),
    'utf8',
  );
  assert.match(licence, /King Fahd Glorious Quran Printing Complex/);
  assert.match(licence, /rights to Use, Copy, Distribute/);
  assert.match(licence, /cannot be Sold, Modified/);
  const doc = readFileSync(new URL('../docs/uthmanic-font.md', import.meta.url), 'utf8');
  assert.match(doc, /UthmanicHafs1Ver18\.ttf/);
  assert.ok(doc.includes(FONT_SHA256), 'docs record the pinned hash');
});

test('native page loads the font via expo-font and keeps the system fallback', () => {
  const source = readFileSync(
    new URL('../src/features/reader/components/NativeMushafPage.tsx', import.meta.url),
    'utf8',
  );
  assert.match(source, /from 'expo-font'/);
  assert.match(source, /useFonts\(UTHMANIC_FONT_MAP\)/);
  assert.match(source, /assets\/fonts\/UthmanicHafs1Ver18\.ttf/);
  // Fallback: system Arabic serif until loaded or if loading fails.
  assert.match(source, /uthmanicLoaded && !uthmanicError/);
  assert.match(source, /SYSTEM_ARABIC_FONT/);
  // Ayah marker: digits alone in the Uthmani font (they draw inside the
  // medallion), ۝-prefixed only for the system fallback.
  assert.match(source, /uthmanicReady\s*\n?\s*\? toArabicNumberString/);
  assert.match(source, /`۝\$\{toArabicNumberString/);
});
