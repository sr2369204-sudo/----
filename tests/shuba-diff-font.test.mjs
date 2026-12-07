import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { SHUBA_SUBSET_FONT_SRC } from '../src/features/reader/assets/shuba-subset-font-base64.ts';
import {
  MUSHAF_PAGE_FONT,
  SHUBA_TEXT_FONT,
  base64ToBytes,
  shubaDiffFontRules,
  shubaSubsetFontFace,
} from '../src/features/reader/services/shuba-diff-font.ts';

const FONT_BYTES = readFileSync(
  new URL('../assets/shuba/uthmanic-shuba-subset.ttf', import.meta.url),
);

test('the bundled font decodes to the font asset byte for byte', () => {
  const bytes = base64ToBytes(SHUBA_SUBSET_FONT_SRC);
  assert.equal(bytes.length, FONT_BYTES.length, 'the copy carries every byte of the font');
  assert.ok(Buffer.from(bytes).equals(FONT_BYTES), 'the copy is the font itself');
  assert.equal(bytes[0], 0x00);
  assert.equal(bytes[1], 0x01, 'a TrueType sfnt header');
});

test('the card takes the font from a file, not from the document', () => {
  const face = shubaSubsetFontFace('file:///cache/mushaf-fonts/shuba-subset.ttf');
  assert.match(face, /@font-face\s*\{/);
  assert.match(face, /font-family: "ShubaSubset";/);
  assert.match(face, /src: url\("file:\/\/\/cache\/mushaf-fonts\/shuba-subset\.ttf"\) format\("truetype"\);/);
});

test('both card lines are drawn with the fonts the page is drawn with', () => {
  const light = shubaDiffFontRules(false);
  const dark = shubaDiffFontRules(true);
  for (const rules of [light, dark]) {
    assert.match(
      rules,
      new RegExp(`font-family: "${MUSHAF_PAGE_FONT}"`),
      'the حفص line names the page font',
    );
    assert.match(
      rules,
      new RegExp(`\\[data-reading="shuba"\\][^}]*font-family: "${SHUBA_TEXT_FONT}", "${MUSHAF_PAGE_FONT}"`),
      'the شعبة line names the Shuba font and falls back to the page font',
    );
    assert.doesNotMatch(rules, /system-ui/, 'no line falls back to the system font');
  }
  assert.match(light, /font-palette: --QcfLight;/);
  assert.match(dark, /font-palette: --QcfDark;/);
});
