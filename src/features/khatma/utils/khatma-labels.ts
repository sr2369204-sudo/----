import { toArabicNumbers } from '@/features/home/utils/format';
import { SURAH_END_PAGES, SURAH_START_PAGES } from '@/features/khatma/data/surah-start-pages';
import { abbreviateCount, ayahsForPages, fractionWord, khatmaTotal, MUSHAF_PAGES, roundPagesForDisplay, type Khatma } from '@/features/khatma/services/khatma';
import { BUNDLED_SURAH_DIRECTORY } from '@/features/quran/data/bundled-surah-directory';

function surahName(number: number): string {
  return BUNDLED_SURAH_DIRECTORY.surahs[number - 1]?.nameArabic ?? '';
}

/** The surah that starts on `page`, if any (the last one when two start on the same page). */
function surahStartingOn(page: number): number | null {
  const index = SURAH_START_PAGES.lastIndexOf(page);
  return index === -1 ? null : index + 1;
}

function surahEndingOn(page: number): number | null {
  const index = SURAH_END_PAGES.indexOf(page);
  return index === -1 ? null : index + 1;
}

/** A short Arabic description of the khatma's range, e.g. "من سورة البقرة إلى سورة الناس". Reversed khatmas end with "(عكسي)". */
export function khatmaRangeLabel(khatma: Pick<Khatma, 'startPage' | 'endPage' | 'reverse'>): string {
  const { startPage, endPage } = khatma;
  const reverse = khatma.reverse === true;
  const suffix = reverse ? ' (عكسي)' : '';
  // Going forward a khatma starts where a surah starts; going backward it starts where a surah ends.
  const startSurah = reverse ? surahEndingOn(startPage) : surahStartingOn(startPage);
  const endSurah = reverse ? surahStartingOn(endPage) : surahEndingOn(endPage);
  const total = khatmaTotal(khatma);
  const wholeStart = reverse ? MUSHAF_PAGES : 1;
  if (total === MUSHAF_PAGES) {
    return startPage === wholeStart
      ? `المصحف كله${suffix}`
      : `المصحف كله من ${startSurah ? `سورة ${surahName(startSurah)}` : `صفحة ${toArabicNumbers(startPage)}`}${suffix}`;
  }
  if (startSurah && endSurah && startSurah === endSurah) {
    return `سورة ${surahName(startSurah)}${suffix}`;
  }
  const from = startSurah ? `سورة ${surahName(startSurah)}` : `صفحة ${toArabicNumbers(startPage)}`;
  const to = endSurah ? `سورة ${surahName(endSurah)}` : `صفحة ${toArabicNumbers(endPage)}`;
  return `من ${from} إلى ${to}${suffix}`;
}

/** "سورة البقرة" for a surah number. */
export function surahLabel(number: number): string {
  return `سورة ${surahName(number)}`;
}

const WEEKDAYS = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

/** Short weekday name for a YYYY-MM-DD key. */
export function weekdayName(key: string): string {
  return WEEKDAYS[new Date(`${key}T00:00:00Z`).getUTCDay()];
}

/** "٢٥ نوفمبر" for a YYYY-MM-DD key. */
export function dayMonthLabel(key: string): string {
  const [, month, day] = key.split('-').map(Number);
  return `${toArabicNumbers(day)} ${MONTHS[month - 1]}`;
}

/** A page count in Arabic digits, with a decimal mark when it is a part of a page: ٤٫٥ or ١٢. */
export function formatPagesAr(pages: number): string {
  return String(roundPagesForDisplay(pages))
    .replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)])
    .replace('.', '٫');
}

/**
 * Today's portion in a few words. A page or more: "٣ صفحة". Under a page: the number of ayahs
 * ("٤ آيات") and under it, when it fits, the part of a page ("≈ ثلث صفحة" or "≈ صفحة كل ٣ أيام").
 */
export function perDayParts(perDay: number): { main: string; sub: string | null } {
  if (perDay >= 1) {
    return { main: `${formatPagesAr(perDay)} صفحة`, sub: null };
  }
  const ayahs = ayahsForPages(perDay);
  const main = ayahs === 1 ? 'آية' : ayahs <= 10 ? `${toArabicNumbers(ayahs)} آيات` : `${toArabicNumbers(ayahs)} آية`;
  const word = fractionWord(perDay);
  if (word) {
    return { main, sub: `≈ ${word} صفحة` };
  }
  const everyDays = Math.round(1 / perDay);
  return { main, sub: perDay < 0.25 && everyDays >= 2 ? `≈ صفحة كل ${toArabicNumbers(everyDays)} أيام` : null };
}

/** The daily share as a number and its unit, for the setup summary: 21 pages over 60 days gives ٤ and "آيات كل يوم". */
export function dailyShareParts(totalPages: number, days: number): { value: string; unit: string } {
  const raw = totalPages / Math.max(1, days);
  if (raw >= 1) {
    return { value: toArabicNumbers(Math.ceil(raw - 1e-9)), unit: 'صفحة كل يوم' };
  }
  const ayahs = ayahsForPages(raw);
  return { value: toArabicNumbers(ayahs), unit: ayahs === 1 ? 'آية كل يوم تقريبًا' : 'آيات كل يوم تقريبًا' };
}

/** "N صفحة", or for less than a page a number of ayahs: "حوالي ٥ آيات (نص صفحة)". */
export function perDayLabel(perDay: number): string {
  if (perDay >= 1) {
    return `${formatPagesAr(perDay)} صفحة`;
  }
  const ayahs = ayahsForPages(perDay);
  const ayahText = ayahs === 1 ? 'آية' : ayahs <= 10 ? `${toArabicNumbers(ayahs)} آيات` : `${toArabicNumbers(ayahs)} آية`;
  const everyDays = Math.round(1 / perDay);
  return everyDays >= 2 ? `حوالي ${ayahText} (صفحة كل ${toArabicNumbers(everyDays)} أيام)` : `حوالي ${ayahText}`;
}

/** "٨٥٠ حسنة", "٢ ألف حسنة", "١٫٦ مليون حسنة". */
export function hasanatLabel(count: number): string {
  const { value, unit } = abbreviateCount(count);
  const digits = String(value)
    .replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)])
    .replace('.', '٫');
  return unit ? `${digits} ${unit} حسنة` : `${digits} حسنة`;
}
