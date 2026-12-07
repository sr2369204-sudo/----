/**
 * Renders one page of the Shuba mushaf to a standalone HTML file.
 *
 * Used to check the page against the phone without running the app:
 *
 *   npx tsx scripts/render-shuba-page.ts 15
 *   google-chrome --headless=new --window-size=390,844 --force-device-scale-factor=2 \
 *     --screenshot=page15.png file://$PWD/page15.html
 *
 * The page fills itself in when the font is ready, so give the browser a moment
 * (or a --virtual-time-budget) before it takes the screenshot.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildShubaPageHtml } from '../src/features/reader/services/shuba-page';
import { SURAH_HEADER_ART_URI } from '../src/features/reader/assets/surah-header-art';

const root = join(__dirname, '..');
const mushaf = JSON.parse(
  readFileSync(join(root, 'assets/shuba/shuba-mushaf.json'), 'utf8'),
);
const fontSrc = `data:font/ttf;base64,${readFileSync(
  join(root, 'assets/shuba/uthmanic_shuba_v20.ttf'),
).toString('base64')}`;

const pageNumbers = process.argv.slice(2).map(Number);
for (const pageNumber of pageNumbers) {
  const page = mushaf.pages.find((item: { n: number }) => item.n === pageNumber);
  if (!page) throw new Error(`page ${pageNumber} not found`);
  const html = buildShubaPageHtml({
    page,
    fontSrc,
    surahArtUri: SURAH_HEADER_ART_URI,
    isDark: false,
  });
  const out = join(root, `page${pageNumber}.html`);
  writeFileSync(out, html, 'utf8');
  console.log(out, 'ayat:', page.a.length);
}
