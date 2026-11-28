/**
 * Umm al-Qura Hijri calendar data and conversions, fully offline.
 *
 * The packed table below is the month-length data the .NET BCL ships (via the
 * public @umalqura/core package): for every Hijri year from 1400 to 1501 it
 * stores the 12 month-length bits followed by the Gregorian start date
 * (1 Muharram) as [year, month, day]. Bit m of the flags (bit 0 = Muharram)
 * is 1 for a 30-day month and 0 for a 29-day month. Checked against published
 * Umm al-Qura dates (1 Ramadan 1446 = 2025-03-01, 1 Muharram 1448 = 2026-06-16).
 */

// [monthLengthFlags, gregorianYear, gregorianMonth, gregorianDay] per Hijri year.
const TABLE = [1685,1979,11,20,1323,1980,11,8,2647,1981,10,28,1198,1982,10,18,2422,1983,10,7,1388,1984,9,26,2901,1985,9,15,2730,1986,9,5,2645,1987,8,25,1197,1988,8,13,2397,1989,8,2,730,1990,7,23,1497,1991,7,12,3506,1992,7,1,2980,1993,6,21,2890,1994,6,10,2645,1995,5,30,693,1996,5,18,1397,1997,5,7,2922,1998,4,27,3026,1999,4,17,3012,2000,4,6,2953,2001,3,26,2709,2002,3,15,1325,2003,3,4,1453,2004,2,21,2922,2005,2,10,1748,2006,1,31,3529,2007,1,20,3474,2008,1,10,2726,2008,12,29,2390,2009,12,18,686,2010,12,7,1389,2011,11,26,874,2012,11,15,2901,2013,11,4,2730,2014,10,25,2381,2015,10,14,1181,2016,10,2,2397,2017,9,21,698,2018,9,11,1461,2019,8,31,1450,2020,8,20,3413,2021,8,9,2714,2022,7,30,2350,2023,7,19,622,2024,7,7,1373,2025,6,26,2778,2026,6,16,1748,2027,6,6,1701,2028,5,25,1355,2029,5,14,2711,2030,5,3,1358,2031,4,23,2734,2032,4,11,1452,2033,4,1,2985,2034,3,21,3474,2035,3,11,2853,2036,2,28,1611,2037,2,16,3243,2038,2,5,1370,2039,1,26,2901,2040,1,15,1746,2041,1,4,3749,2041,12,24,3658,2042,12,14,2709,2043,12,3,1325,2044,11,21,2733,2045,11,10,876,2046,10,31,1881,2047,10,20,1746,2048,10,9,1685,2049,9,28,1325,2050,9,17,2651,2051,9,6,1210,2052,8,26,2490,2053,8,15,948,2054,8,5,2921,2055,7,25,2898,2056,7,14,2726,2057,7,3,1206,2058,6,22,2413,2059,6,11,748,2060,5,31,1753,2061,5,20,3762,2062,5,10,3412,2063,4,30,3370,2064,4,18,2646,2065,4,7,1198,2066,3,27,2413,2067,3,16,3434,2068,3,5,2900,2069,2,23,2857,2070,2,12,2707,2071,2,1,1323,2072,1,21,2647,2073,1,9,1334,2073,12,30,2741,2074,12,19,1706,2075,12,9,3731,2076,11,27,0,2077,11,17];

const FIRST_YEAR = 1400;
const YEAR_COUNT = TABLE.length / 4;

export type HijriDate = { year: number; month: number; day: number };

export const HIJRI_MONTH_NAMES = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
] as const;

export const WEEKDAY_NAMES = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

/** Length in days of a Hijri month, from the packed bits (bit 0 = Muharram). */
export function hijriMonthLength(year: number, month: number): number {
  const flags = TABLE[(year - FIRST_YEAR) * 4];
  return 29 + ((flags >> (month - 1)) & 1);
}

function yearStartGregorian(year: number): { y: number; m: number; d: number } {
  const base = (year - FIRST_YEAR) * 4;
  return { y: TABLE[base + 1], m: TABLE[base + 2], d: TABLE[base + 3] };
}

/** Whole days between two local dates, ignoring the clock. */
function dayDiff(a: Date, b: Date): number {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / 86_400_000);
}

/** Gregorian date of 1 Muharram of a supported Hijri year, as a local Date. */
export function hijriYearStart(year: number): Date {
  const start = yearStartGregorian(year);
  return new Date(start.y, start.m - 1, start.d);
}

/** Local Date for a Hijri day inside the supported range (1400–1501). */
export function hijriToGregorian(year: number, month: number, day: number): Date {
  const start = hijriYearStart(year);
  let offset = day - 1;
  for (let m = 1; m < month; m += 1) {
    offset += hijriMonthLength(year, m);
  }
  const result = new Date(start);
  result.setDate(result.getDate() + offset);
  return result;
}

/** Hijri date for a Gregorian day. Assumes a date inside the supported range. */
export function gregorianToHijri(date: Date): HijriDate {
  let year = FIRST_YEAR;
  for (let y = FIRST_YEAR; y < FIRST_YEAR + YEAR_COUNT; y += 1) {
    if (dayDiff(date, hijriYearStart(y)) >= 0) {
      year = y;
    } else {
      break;
    }
  }
  let remaining = dayDiff(date, hijriYearStart(year));
  let month = 1;
  while (month < 12 && remaining >= hijriMonthLength(year, month)) {
    remaining -= hijriMonthLength(year, month);
    month += 1;
  }
  return { year, month, day: remaining + 1 };
}

/** «السبت، ١٨ جمادى الآخرة ١٤٤٨هـ» with Arabic-Indic digits. */
export function formatHijriDate(date: Date, toDigits: (n: number) => string): string {
  const hijri = gregorianToHijri(date);
  const weekday = WEEKDAY_NAMES[date.getDay()];
  return `${weekday}، ${toDigits(hijri.day)} ${HIJRI_MONTH_NAMES[hijri.month - 1]} ${toDigits(hijri.year)}هـ`;
}
