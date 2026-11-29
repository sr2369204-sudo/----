import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Global ayah number (1..6236, Al-Fatihah 1 is 1) of the first ayah that starts
 * on each Mushaf page, index 0 is page 1. Taken from the `page_number` of every
 * verse in the Quran.com verses API. Used to turn "I stopped at this ayah" into
 * a part of a page, so a daily portion can be less than a page.
 */
const PAGE_FIRST_AYAH: readonly number[] = [
  1, 8, 13, 24, 32, 37, 45, 56, 65, 69, 77, 84, 91, 96, 101, 109, 113, 120, 127, 134, 142, 149,
  153, 161, 171, 177, 184, 189, 194, 198, 204, 210, 218, 223, 227, 232, 238, 241, 245, 253, 256, 260, 264, 267,
  272, 277, 282, 289, 290, 294, 303, 309, 316, 323, 331, 339, 346, 355, 364, 371, 377, 385, 394, 402, 409, 415,
  426, 434, 442, 447, 451, 459, 467, 474, 480, 488, 494, 500, 505, 508, 513, 517, 520, 527, 531, 538, 545, 553,
  559, 568, 573, 580, 585, 588, 595, 599, 607, 615, 621, 628, 634, 641, 648, 656, 664, 669, 672, 675, 679, 683,
  687, 693, 701, 706, 711, 715, 720, 727, 734, 740, 746, 752, 759, 765, 773, 778, 783, 790, 798, 808, 817, 825,
  834, 842, 849, 858, 863, 871, 880, 884, 891, 900, 908, 914, 921, 927, 932, 936, 941, 947, 955, 966, 977, 985,
  992, 998, 1006, 1012, 1022, 1028, 1036, 1042, 1050, 1059, 1075, 1085, 1092, 1098, 1104, 1110, 1114, 1118, 1125, 1133, 1142, 1150,
  1161, 1169, 1177, 1186, 1194, 1201, 1206, 1213, 1222, 1230, 1236, 1242, 1249, 1256, 1262, 1267, 1272, 1276, 1283, 1290, 1297, 1304,
  1308, 1315, 1322, 1329, 1335, 1342, 1347, 1353, 1358, 1365, 1371, 1379, 1385, 1390, 1398, 1407, 1418, 1426, 1435, 1443, 1453, 1462,
  1471, 1479, 1486, 1493, 1502, 1511, 1519, 1527, 1536, 1545, 1555, 1562, 1571, 1582, 1591, 1601, 1611, 1619, 1627, 1634, 1640, 1649,
  1660, 1666, 1675, 1683, 1692, 1700, 1708, 1713, 1721, 1726, 1736, 1742, 1750, 1756, 1761, 1769, 1775, 1784, 1793, 1803, 1818, 1834,
  1854, 1873, 1893, 1908, 1916, 1928, 1936, 1944, 1956, 1966, 1974, 1981, 1989, 1995, 2004, 2012, 2020, 2030, 2037, 2047, 2057, 2068,
  2079, 2088, 2096, 2105, 2116, 2126, 2134, 2145, 2156, 2161, 2168, 2175, 2186, 2194, 2202, 2215, 2224, 2238, 2251, 2262, 2276, 2289,
  2302, 2315, 2327, 2346, 2361, 2386, 2400, 2413, 2425, 2436, 2447, 2462, 2474, 2484, 2494, 2508, 2519, 2528, 2541, 2556, 2565, 2574,
  2585, 2596, 2601, 2611, 2619, 2626, 2634, 2642, 2651, 2660, 2668, 2674, 2691, 2701, 2716, 2733, 2748, 2763, 2778, 2792, 2802, 2812,
  2819, 2823, 2828, 2835, 2845, 2850, 2853, 2858, 2867, 2876, 2888, 2899, 2911, 2923, 2933, 2952, 2972, 2993, 3016, 3044, 3069, 3092,
  3116, 3139, 3160, 3173, 3182, 3195, 3204, 3215, 3223, 3236, 3248, 3258, 3266, 3274, 3281, 3288, 3296, 3303, 3312, 3323, 3330, 3337,
  3347, 3355, 3364, 3371, 3379, 3386, 3393, 3404, 3415, 3425, 3434, 3442, 3451, 3460, 3470, 3481, 3489, 3498, 3504, 3515, 3524, 3534,
  3540, 3549, 3556, 3564, 3569, 3577, 3584, 3588, 3596, 3607, 3614, 3621, 3629, 3638, 3646, 3655, 3664, 3672, 3679, 3691, 3699, 3705,
  3718, 3733, 3746, 3760, 3776, 3789, 3813, 3840, 3865, 3891, 3915, 3942, 3971, 3987, 3997, 4013, 4032, 4054, 4064, 4069, 4080, 4090,
  4099, 4106, 4115, 4126, 4133, 4141, 4150, 4159, 4167, 4174, 4183, 4192, 4200, 4211, 4219, 4230, 4239, 4248, 4257, 4265, 4273, 4283,
  4288, 4295, 4304, 4317, 4324, 4336, 4348, 4359, 4373, 4386, 4399, 4415, 4433, 4454, 4474, 4487, 4496, 4506, 4516, 4525, 4531, 4539,
  4546, 4557, 4565, 4575, 4584, 4593, 4599, 4607, 4612, 4617, 4624, 4631, 4646, 4666, 4682, 4706, 4727, 4750, 4767, 4785, 4811, 4829,
  4853, 4874, 4896, 4918, 4942, 4969, 4996, 5030, 5056, 5079, 5087, 5094, 5100, 5105, 5111, 5116, 5126, 5130, 5136, 5143, 5151, 5156,
  5162, 5169, 5178, 5186, 5193, 5200, 5209, 5218, 5223, 5230, 5237, 5242, 5254, 5268, 5287, 5314, 5332, 5358, 5386, 5415, 5430, 5448,
  5461, 5476, 5495, 5513, 5543, 5571, 5597, 5617, 5642, 5673, 5703, 5728, 5759, 5801, 5830, 5855, 5883, 5910, 5932, 5964, 5994, 6017,
  6044, 6073, 6099, 6126, 6138, 6156, 6177, 6194, 6208, 6222,
];

/** Ayahs in each surah (sum 6236). Same numbers as the surah directory, kept here so this file has no imports to resolve. */
const SURAH_AYAH_COUNTS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98,
  135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88,
  75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29,
  22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31,
  50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8,
  19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

/**
 * A khatma (one full reading of the Mushaf) with a goal in days. The reader
 * marks the page they reached with the "reached here" button in the reader,
 * and everything before it counts as read. Everything stays on the phone.
 */
export const KHATMA_KEY = 'khatma.plan';
const FORMAT = 'mushaf-khatma';
export const MUSHAF_PAGES = 604;
export const KHATMA_PRESETS = [7, 10, 15, 30, 60] as const;

export type KhatmaKind = 'reading' | 'memorization' | 'review';

/** Wording for each kind of khatma. */
export const KHATMA_KIND_TEXT: Record<
  KhatmaKind,
  {
    title: string;
    chip: string;
    markLabel: string;
    reachedVerb: string;
    headline: (page: string) => string;
  }
> = {
  reading: {
    title: 'ختمة قراءة',
    chip: 'قراءة',
    markLabel: 'وصلت هنا (الختمة)',
    reachedVerb: 'وصلت',
    headline: (page) => `بارك الله فيك، وصلت صفحة ${page}`,
  },
  memorization: {
    title: 'ختمة حفظ',
    chip: 'حفظ',
    markLabel: 'حفظت لهنا (الختمة)',
    reachedVerb: 'حفظت',
    headline: (page) => `ما شاء الله، حفظت لحد صفحة ${page}`,
  },
  review: {
    title: 'ختمة مراجعة',
    chip: 'مراجعة',
    markLabel: 'راجعت لهنا (الختمة)',
    reachedVerb: 'راجعت',
    headline: (page) => `بارك الله فيك، راجعت لحد صفحة ${page}`,
  },
};

export type Khatma = {
  kind: KhatmaKind;
  startDate: string;
  targetDays: number;
  /** Mushaf page where the khatma starts, e.g. 2 for Al-Baqarah. It wraps past page 604 back to 1. */
  startPage: number;
  /** Last Mushaf page of the khatma. 604 for a full khatma (1 for a reversed one). */
  endPage: number;
  /**
   * True when the khatma goes backwards, e.g. memorising from Fussilat down to Al-Fatiha.
   * Then `startPage` is the highest page, pages count down, and it wraps from 1 to 604.
   */
  reverse?: boolean;
  /** Pages done so far counted from `startPage`, 0..total. */
  done: number;
  /** Day the `todayBase` below belongs to. */
  todayDate: string;
  /** `done` when `todayDate` began. */
  todayBase: number;
  /** Finished khatmas so far. */
  completed: number;
  /** The ayah the reader last marked, so the khatma can say exactly where they stopped. */
  lastAyah: KhatmaAyah | null;
  /** Pages done per day (YYYY-MM-DD), the last 90 days. Feeds the week chart and the streak. */
  log: Record<string, number>;
};

export type KhatmaAyah = { surahNumber: number; ayahNumber: number };

export type KhatmaStatus = {
  /** Pages per day for the 7 days ending today, oldest first. */
  last7: { date: string; pages: number }[];
  /** Days in a row (ending today, or yesterday if today is still empty) with at least one page. */
  streak: number;
  /** Day the khatma finishes at the current pace, or null when it can't be told yet. */
  projectedFinish: string | null;
  /** True when the current pace finishes on or before the goal day. */
  onPace: boolean;
  /** Juz (1..30) of the last page reached. */
  juz: number | null;
  /** Pages in this khatma. */
  total: number;
  done: number;
  remaining: number;
  percent: number;
  daysElapsed: number;
  daysLeft: number;
  /** Pages to read each day from now to finish on time. */
  perDay: number;
  todayDone: number;
  todayLeft: number;
  /** Pages the plan expected by the end of today, minus pages done. Negative means ahead. */
  behindBy: number;
  finished: boolean;
  /** Mushaf page to continue from. */
  nextPage: number;
  /** Last Mushaf page reached, null before the first mark. */
  reachedPage: number | null;
};

function isDateKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Longest plan allowed, in days. 100 years: effectively no limit, but it keeps date maths safe. */
export const MAX_TARGET_DAYS = 36_500;

/** Pages are counted in thousandths, so a part of a page (an ayah) can be saved. */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clampDone(value: number): number {
  return Math.max(0, Math.min(MUSHAF_PAGES, round3(value)));
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** First and last Mushaf page of each surah. Same numbers as data/surah-start-pages.ts (a test keeps them equal); copied here so this file has no imports to resolve. */
const SURAH_FIRST_PAGE: readonly number[] = [
  1, 2, 50, 77, 106, 128, 151, 177, 187, 208, 221, 235, 249, 255, 262, 267, 282, 293, 305, 312, 322, 332,
  342, 350, 359, 367, 377, 385, 396, 404, 411, 415, 418, 428, 434, 440, 446, 453, 458, 467, 477, 483, 489, 496,
  499, 502, 507, 511, 515, 518, 520, 523, 526, 528, 531, 534, 537, 542, 545, 549, 551, 553, 554, 556, 558, 560,
  562, 564, 566, 568, 570, 572, 574, 575, 577, 578, 580, 582, 583, 585, 586, 587, 587, 589, 590, 591, 591, 592,
  593, 594, 595, 595, 596, 596, 597, 597, 598, 598, 599, 599, 600, 600, 601, 601, 601, 602, 602, 602, 603, 603,
  603, 604, 604, 604,
];
const SURAH_LAST_PAGE: readonly number[] = [
  1, 49, 76, 106, 127, 150, 176, 186, 207, 221, 235, 248, 255, 261, 267, 281, 293, 304, 312, 321, 331, 341,
  349, 359, 366, 376, 385, 396, 404, 410, 414, 417, 427, 434, 440, 445, 452, 458, 467, 476, 482, 489, 495, 498,
  502, 506, 510, 515, 517, 520, 523, 525, 528, 531, 534, 537, 541, 545, 548, 551, 552, 554, 555, 557, 559, 561,
  564, 566, 568, 570, 571, 573, 575, 577, 578, 580, 581, 583, 584, 585, 586, 587, 589, 589, 590, 591, 592, 592,
  594, 594, 595, 596, 596, 596, 597, 597, 598, 599, 599, 600, 600, 600, 601, 601, 601, 602, 602, 602, 603, 603,
  603, 604, 604, 604,
];
export const KHATMA_SURAH_PAGES = { first: SURAH_FIRST_PAGE, last: SURAH_LAST_PAGE };

const AYAH_STARTS: readonly number[] = (() => {
  const starts: number[] = [];
  let total = 0;
  for (const count of SURAH_AYAH_COUNTS) {
    starts.push(total);
    total += count;
  }
  return starts;
})();

/** Page each ayah starts on, by global ayah number (index 0 unused), and the share of its page each ayah is worth. */
type AyahTables = { pageOf: Uint16Array; weight: Float64Array };
let ayahTables: AyahTables | null = null;

function getAyahTables(): AyahTables {
  if (ayahTables) {
    return ayahTables;
  }
  const pageOf = new Uint16Array(6238);
  const onPage = new Uint16Array(MUSHAF_PAGES + 2);
  for (let page = 1; page <= MUSHAF_PAGES; page += 1) {
    const first = PAGE_FIRST_AYAH[page - 1];
    const next = page < MUSHAF_PAGES ? PAGE_FIRST_AYAH[page] : 6237;
    for (let id = first; id < next; id += 1) {
      pageOf[id] = page;
    }
    onPage[page] = next - first;
  }
  // Every ayah is worth an equal part of its page. A page where no ayah starts (one long ayah
  // runs through it) is added to the ayah that runs through it, so all pages add up to 604.
  const weight = new Float64Array(6238);
  for (let id = 1; id <= 6236; id += 1) {
    weight[id] = 1 / onPage[pageOf[id]];
  }
  for (let page = 1; page <= MUSHAF_PAGES; page += 1) {
    if (onPage[page] === 0 && PAGE_FIRST_AYAH[page - 1] > 1) {
      weight[PAGE_FIRST_AYAH[page - 1] - 1] += 1;
    }
  }
  ayahTables = { pageOf, weight };
  return ayahTables;
}

function ayahId(ayah: KhatmaAyah): number | null {
  const count = SURAH_AYAH_COUNTS[ayah.surahNumber - 1];
  if (count === undefined || ayah.ayahNumber < 1 || ayah.ayahNumber > count) {
    return null;
  }
  return AYAH_STARTS[ayah.surahNumber - 1] + ayah.ayahNumber;
}

function surahOfId(id: number): number {
  let surah = 1;
  for (let i = 0; i < AYAH_STARTS.length; i += 1) {
    if (AYAH_STARTS[i] < id) {
      surah = i + 1;
    }
  }
  return surah;
}

/**
 * Where an ayah sits on its Mushaf page: the page it starts on and the part of
 * that page that is finished once the ayah is read (0..1, 1 for the last ayah
 * that starts on the page). Null for an ayah that does not exist.
 */
export function ayahPosition(ayah: KhatmaAyah): { page: number; fraction: number } | null {
  const id = ayahId(ayah);
  if (id === null) {
    return null;
  }
  const page = getAyahTables().pageOf[id];
  const first = PAGE_FIRST_AYAH[page - 1];
  const next = page < MUSHAF_PAGES ? PAGE_FIRST_AYAH[page] : 6237;
  const onPage = next - first;
  return { page, fraction: onPage <= 0 ? 1 : Math.min(1, (id - first + 1) / onPage) };
}

/**
 * The order of a reversed khatma: surahs from the highest down, and inside each surah
 * the ayahs from the first to the last. `cum[i]` is how many pages are done once
 * `ids[i]` is finished (an ayah is worth its share of its page, scaled so the whole
 * khatma adds up to `total`, a whole number of pages).
 */
export type ReverseSequence = { ids: number[]; cum: number[]; total: number; index: Map<number, number> };

const sequenceCache = new Map<string, ReverseSequence>();

export function reverseSequence(startPage: number, endPage: number): ReverseSequence {
  const key = `${startPage}-${endPage}`;
  const cached = sequenceCache.get(key);
  if (cached) {
    return cached;
  }
  const { pageOf, weight } = getAyahTables();
  const wraps = endPage > startPage;
  let top = 114;
  let inRange: (id: number) => boolean;
  if (!wraps) {
    // The top surah is the one that ends on the start page. When none ends there the khatma
    // starts in the middle of a surah: everything up to the last ayah that starts on that page.
    let highId = 6236;
    let ends = 0;
    for (let s = 1; s <= 114; s += 1) {
      if (SURAH_LAST_PAGE[s - 1] === startPage) {
        ends = s;
      }
    }
    if (ends > 0) {
      highId = AYAH_STARTS[ends - 1] + SURAH_AYAH_COUNTS[ends - 1];
    } else {
      const next = startPage < MUSHAF_PAGES ? PAGE_FIRST_AYAH[startPage] : 6237;
      highId = next - 1;
    }
    // The bottom surah is the first one that starts on the end page, otherwise the first ayah on that page.
    let lowId = PAGE_FIRST_AYAH[endPage - 1];
    for (let s = 114; s >= 1; s -= 1) {
      if (SURAH_FIRST_PAGE[s - 1] === endPage) {
        lowId = AYAH_STARTS[s - 1] + 1;
      }
    }
    top = surahOfId(highId);
    inRange = (id) => id >= lowId && id <= highId;
  } else {
    // A range that wraps past page 604 (rare): the pages from the start page going down, then round.
    const span = pageToDone(startPage, endPage, true);
    const last = PAGE_FIRST_AYAH[startPage - 1];
    const next = startPage < MUSHAF_PAGES ? PAGE_FIRST_AYAH[startPage] : 6237;
    top = surahOfId(Math.max(last, next - 1));
    inRange = (id) => pageToDone(startPage, pageOf[id], true) <= span;
  }
  const order: number[] = [];
  for (let i = 0; i < 114; i += 1) {
    order.push(((top - 1 - i + 114) % 114) + 1);
  }
  const ids: number[] = [];
  for (const surah of order) {
    for (let a = 1; a <= SURAH_AYAH_COUNTS[surah - 1]; a += 1) {
      const id = AYAH_STARTS[surah - 1] + a;
      if (inRange(id)) {
        ids.push(id);
      }
    }
  }
  let raw = 0;
  for (const id of ids) {
    raw += weight[id];
  }
  const total = Math.max(1, Math.round(raw));
  const scale = raw > 0 ? total / raw : 1;
  const cum: number[] = [];
  let run = 0;
  ids.forEach((id, i) => {
    run += weight[id] * scale;
    cum.push(i === ids.length - 1 ? total : round3(run));
  });
  const index = new Map<number, number>();
  ids.forEach((id, i) => index.set(id, i));
  const sequence = { ids, cum, total, index };
  if (sequenceCache.size > 40) {
    sequenceCache.clear();
  }
  sequenceCache.set(key, sequence);
  return sequence;
}

/** How many ayahs of a reversed khatma are done when `done` pages are. */
function reverseDoneCount(sequence: ReverseSequence, done: number): number {
  let lo = 0;
  let hi = sequence.cum.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sequence.cum[mid] <= done + 0.0005) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** Rounds a page count to one decimal for showing (4.5, 12). Never shows a part of a page as a whole page. */
export function roundPagesForDisplay(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Average ayahs per page, to say a part of a page as a number of ayahs. */
export const AYAHS_PER_PAGE = 6236 / MUSHAF_PAGES;

/** A part of a page as a number of ayahs, at least 1 (0.35 page is about 4 ayahs). */
export function ayahsForPages(pages: number): number {
  return Math.max(1, Math.round(pages * AYAHS_PER_PAGE));
}

function clampPage(value: number): number {
  return Math.max(1, Math.min(MUSHAF_PAGES, Math.round(value)));
}

function dayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** How many pages are done once `page` is reached, counting from `startPage` and wrapping. */
export function pageToDone(startPage: number, page: number, reverse = false): number {
  const gap = reverse ? startPage - page : page - startPage;
  return (((gap % MUSHAF_PAGES) + MUSHAF_PAGES) % MUSHAF_PAGES) + 1;
}

/** The Mushaf page that is `done` pages after the start (done >= 1). */
export function doneToPage(startPage: number, done: number, reverse = false): number {
  const index = reverse ? startPage - 1 - (done - 1) : startPage - 1 + done - 1;
  return ((((index % MUSHAF_PAGES) + MUSHAF_PAGES) % MUSHAF_PAGES)) + 1;
}

/** True when `page` is already inside the part of the khatma that is done. */
export function khatmaCoversPage(khatma: Khatma, page: number): boolean {
  if (khatma.reverse) {
    // Reversed: the page is covered when every ayah that starts on it (and is in the khatma) is done.
    const sequence = reverseSequence(khatma.startPage, khatma.endPage);
    const doneCount = reverseDoneCount(sequence, khatma.done);
    const first = PAGE_FIRST_AYAH[page - 1];
    const next = page < MUSHAF_PAGES ? PAGE_FIRST_AYAH[page] : 6237;
    let any = false;
    for (let id = first; id < next; id += 1) {
      const at = sequence.index.get(id);
      if (at !== undefined) {
        any = true;
        if (at >= doneCount) {
          return false;
        }
      }
    }
    return any;
  }
  const target = pageToDone(khatma.startPage, page, khatma.reverse);
  return target <= khatmaTotal(khatma) && khatma.done >= target;
}

/** Pages in the khatma. A range that ends before it starts wraps past page 604. */
export function khatmaTotal(khatma: Pick<Khatma, 'startPage' | 'endPage' | 'reverse'>): number {
  if (khatma.reverse) {
    return reverseSequence(khatma.startPage, khatma.endPage).total;
  }
  return pageToDone(khatma.startPage, khatma.endPage, khatma.reverse);
}

/** Page where each juz (1..30) starts on the Madani Mushaf. Some juz begin mid-page (7, 11, 26); the page they begin on is listed. */
export const JUZ_START_PAGES: readonly number[] = [
  1, 22, 42, 62, 82, 102, 121, 142, 162, 182, 201, 222, 242, 262, 282, 302, 322, 342, 362, 382, 402, 422, 442,
  462, 482, 502, 522, 542, 562, 582,
];

export function juzRange(juz: number): { startPage: number; endPage: number } {
  const startPage = JUZ_START_PAGES[juz - 1] ?? 1;
  const next = JUZ_START_PAGES[juz];
  return { startPage, endPage: next === undefined ? MUSHAF_PAGES : next - 1 };
}

function parseAyah(value: unknown): KhatmaAyah | null {
  const v = value as Partial<KhatmaAyah> | null | undefined;
  return v &&
    Number.isInteger(v.surahNumber) &&
    Number.isInteger(v.ayahNumber) &&
    (v.surahNumber as number) >= 1 &&
    (v.surahNumber as number) <= 114 &&
    (v.ayahNumber as number) >= 1
    ? { surahNumber: v.surahNumber as number, ayahNumber: v.ayahNumber as number }
    : null;
}

function parseLog(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (value && typeof value === 'object') {
    for (const [key, pages] of Object.entries(value as Record<string, unknown>)) {
      if (isDateKey(key) && typeof pages === 'number' && pages > 0) {
        out[key] = round3(pages);
      }
    }
  }
  return out;
}

/** `key` moved by `days` (negative for earlier). */
export function addDays(key: string, days: number): string {
  const date = new Date((dayNumber(key) + days) * 86_400_000);
  return date.toISOString().slice(0, 10);
}

/** Juz (1..30) a Mushaf page falls in. */
export function juzOfPage(page: number): number {
  let juz = 1;
  for (let i = 0; i < JUZ_START_PAGES.length; i += 1) {
    if (page >= JUZ_START_PAGES[i]) {
      juz = i + 1;
    }
  }
  return juz;
}

export function startKhatma(
  today: string,
  targetDays: number,
  options: {
    kind?: KhatmaKind;
    reverse?: boolean;
    startPage?: number;
    endPage?: number;
    done?: number;
    completed?: number;
  } = {},
): Khatma {
  const startPage = clampPage(options.startPage ?? 1);
  const endPage = clampPage(options.endPage ?? MUSHAF_PAGES);
  const reverse = options.reverse === true;
  const done = Math.min(clampDone(options.done ?? 0), khatmaTotal({ startPage, endPage, reverse }));
  return {
    kind: options.kind ?? 'reading',
    ...(reverse ? { reverse } : {}),
    startDate: today,
    targetDays: Math.max(1, Math.min(MAX_TARGET_DAYS, Math.round(targetDays))),
    startPage,
    endPage,
    done,
    todayDate: today,
    todayBase: done,
    completed: options.completed ?? 0,
    lastAyah: null,
    log: {},
  };
}

export function parseKhatma(value: string | null): Khatma | null {
  if (value === null) {
    return null;
  }
  try {
    const p = JSON.parse(value) as Partial<Khatma> & { reachedPage?: number };
    if (!isDateKey(p.startDate) || !Number.isInteger(p.targetDays) || (p.targetDays as number) < 1) {
      return null;
    }
    // Version 2 stored the page reached; with the start at page 1 that is the same number.
    const rawDone = isCount(p.done) ? p.done : p.reachedPage;
    const kind: KhatmaKind = p.kind === 'memorization' || p.kind === 'review' ? p.kind : 'reading';
    const startPage = Number.isInteger(p.startPage) ? clampPage(p.startPage as number) : 1;
    const endPage = Number.isInteger(p.endPage) ? clampPage(p.endPage as number) : MUSHAF_PAGES;
    const reverse = p.reverse === true;
    const total = khatmaTotal({ startPage, endPage, reverse });
    const done = Math.min(isCount(rawDone) ? clampDone(rawDone) : 0, total);
    return {
      kind,
      ...(reverse ? { reverse } : {}),
      startDate: p.startDate,
      targetDays: p.targetDays as number,
      startPage,
      endPage,
      done,
      todayDate: isDateKey(p.todayDate) ? p.todayDate : p.startDate,
      todayBase: isCount(p.todayBase) ? Math.min(clampDone(p.todayBase), done) : 0,
      completed: Number.isInteger(p.completed) && (p.completed as number) >= 0 ? (p.completed as number) : 0,
      lastAyah: parseAyah(p.lastAyah),
      log: parseLog(p.log),
    };
  } catch {
    return null;
  }
}

export function serializeKhatma(khatma: Khatma): string {
  return JSON.stringify({ format: FORMAT, version: 5, ...khatma });
}

/** Rolls the "start of today" marker forward when a new day began. */
function pruneLog(log: Record<string, number>, today: string): Record<string, number> {
  const cutoff = addDays(today, -90);
  return Object.fromEntries(Object.entries(log).filter(([key]) => key >= cutoff));
}

function rollDay(khatma: Khatma, today: string): Khatma {
  return khatma.todayDate === today ? khatma : { ...khatma, todayDate: today, todayBase: khatma.done };
}

export type ReachResult =
  | { kind: 'advanced'; khatma: Khatma; from: number; to: number; page: number }
  | { kind: 'unchanged'; khatma: Khatma; reason: 'same' | 'earlier' | 'outside' | 'needs-ayah' };

/**
 * The reader taps "reached here" on a Mushaf page. Everything from the start
 * up to that page counts as done. A later page moves the mark forward. The
 * same page or an earlier one changes nothing, so progress is never lost by
 * accident, and neither does a page outside the khatma's range. `from` and
 * `to` are page counts, `page` is the Mushaf page now reached.
 */
export function markReached(
  khatma: Khatma,
  pageNumber: number,
  today: string,
  ayah: KhatmaAyah | null = null,
): ReachResult {
  const rolled = rollDay(khatma, today);
  if (rolled.reverse) {
    // Reversed khatma: surahs go down, ayahs inside a surah go forward, so only an ayah says where
    // the reader is. The ayah decides, the page shown does not.
    if (ayah === null) {
      return { kind: 'unchanged', khatma: rolled, reason: 'needs-ayah' };
    }
    const id = ayahId(ayah);
    const sequence = reverseSequence(rolled.startPage, rolled.endPage);
    const at = id === null ? undefined : sequence.index.get(id);
    if (id === null || at === undefined) {
      return { kind: 'unchanged', khatma: rolled, reason: 'outside' };
    }
    const reached = sequence.cum[at];
    if (reached > rolled.done + 0.0005) {
      return {
        kind: 'advanced',
        khatma: {
          ...rolled,
          done: reached,
          lastAyah: ayah,
          log: pruneLog({ ...rolled.log, [today]: round3((rolled.log[today] ?? 0) + (reached - rolled.done)) }, today),
        },
        from: rolled.done,
        to: reached,
        page: getAyahTables().pageOf[id],
      };
    }
    return { kind: 'unchanged', khatma: rolled, reason: Math.abs(reached - rolled.done) <= 0.0005 ? 'same' : 'earlier' };
  }
  const wholePage = pageToDone(rolled.startPage, clampPage(pageNumber), rolled.reverse);
  if (wholePage > khatmaTotal(rolled)) {
    return { kind: 'unchanged', khatma: rolled, reason: 'outside' };
  }
  // An ayah on this page counts only the part of the page up to it. A missing ayah or an
  // ayah of another page counts the whole page, as before.
  const position = ayah ? ayahPosition(ayah) : null;
  const partial = position !== null && position.page === clampPage(pageNumber) ? position.fraction : 1;
  const target = round3(wholePage - 1 + partial);
  if (target > rolled.done) {
    return {
      kind: 'advanced',
      khatma: {
        ...rolled,
        done: target,
        lastAyah: ayah,
        log: pruneLog({ ...rolled.log, [today]: round3((rolled.log[today] ?? 0) + (target - rolled.done)) }, today),
      },
      from: rolled.done,
      to: target,
      page: clampPage(pageNumber),
    };
  }
  return { kind: 'unchanged', khatma: rolled, reason: target === rolled.done ? 'same' : 'earlier' };
}

/** A share of pages rounded up: whole pages from one page up, tenths of a page below that. */
export function ceilShare(pages: number): number {
  return pages >= 1 ? Math.ceil(pages - 1e-9) : Math.ceil(pages * 10 - 1e-9) / 10;
}

export function khatmaStatus(khatma: Khatma, today: string): KhatmaStatus {
  const rolled = rollDay(khatma, today);
  const done = rolled.done;
  const total = khatmaTotal(rolled);
  const remaining = Math.max(0, round3(total - done));
  const daysElapsed = Math.max(0, daysBetween(khatma.startDate, today));
  // Day 1 is the start day: with a 30-day goal the last day is day 30.
  const daysLeft = Math.max(1, khatma.targetDays - daysElapsed);
  const todayDone = Math.max(0, done - rolled.todayBase);
  // Today's share: what was left this morning spread over the days left.
  const perDay = ceilShare((remaining + todayDone) / daysLeft);
  // Lateness only counts once a day has ended: what the plan wanted by the end of
  // yesterday is the baseline, and today's own share is shown separately.
  const expectedBeforeToday = Math.min(
    total,
    ceilShare((total * Math.min(khatma.targetDays, daysElapsed)) / khatma.targetDays),
  );
  const expectedByEndOfToday = Math.min(
    total,
    ceilShare((total * Math.min(khatma.targetDays, daysElapsed + 1)) / khatma.targetDays),
  );
  const behindBy = roundPagesForDisplay(
    done < expectedBeforeToday
      ? expectedBeforeToday - done
      : done > expectedByEndOfToday
        ? expectedByEndOfToday - done
        : 0,
  );
  const log = rolled.log;
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    return { date, pages: log[date] ?? 0 };
  });
  let streak = 0;
  for (let i = log[today] ? 0 : 1; i < 90 && log[addDays(today, -i)]; i += 1) {
    streak += 1;
  }
  const pace = done / (daysElapsed + 1);
  const projectedDays = remaining === 0 ? 0 : pace > 0 ? Math.ceil(remaining / pace) : null;
  const projectedFinish = projectedDays === null ? null : addDays(today, projectedDays);
  const goalDay = addDays(khatma.startDate, khatma.targetDays - 1);
  let reachedPage: number | null;
  let nextPage: number;
  if (rolled.reverse) {
    const sequence = reverseSequence(rolled.startPage, rolled.endPage);
    const doneCount = reverseDoneCount(sequence, done);
    const { pageOf } = getAyahTables();
    reachedPage = doneCount > 0 ? pageOf[sequence.ids[doneCount - 1]] : null;
    nextPage = pageOf[sequence.ids[Math.min(doneCount, sequence.ids.length - 1)]];
  } else {
    reachedPage = done > 0 ? doneToPage(rolled.startPage, Math.ceil(done), false) : null;
    nextPage = doneToPage(rolled.startPage, Math.min(total, Math.floor(done) + 1), false);
  }
  return {
    total,
    done,
    remaining,
    percent: remaining === 0 ? 100 : Math.min(99, Math.round((done / total) * 100)),
    daysElapsed,
    daysLeft,
    perDay,
    todayDone: roundPagesForDisplay(todayDone),
    todayLeft: Math.max(0, roundPagesForDisplay(perDay - todayDone)),
    behindBy,
    last7,
    streak,
    projectedFinish,
    onPace: projectedFinish !== null && projectedFinish <= goalDay,
    juz: reachedPage === null ? null : juzOfPage(reachedPage),
    finished: remaining === 0,
    // Inside a page (part of it read) the next page to open is that same page.
    nextPage,
    reachedPage,
  };
}

export const KHATMA_LIST_KEY = 'khatma.plans';
export const MAX_KHATMAS = 5;

/** `undo` is the khatma exactly as it was before its last "reached here" mark, so a mistaken tap can be taken back. */
export type KhatmaEntry = { id: string; khatma: Khatma; undo?: Khatma };

/** Every running khatma. `activeId` is the one opened last; the reader's mark button updates it. */
export type KhatmaList = { items: KhatmaEntry[]; activeId: string | null };

export const EMPTY_KHATMA_LIST: KhatmaList = { items: [], activeId: null };

export function activeEntry(list: KhatmaList): KhatmaEntry | null {
  return list.items.find((item) => item.id === list.activeId) ?? list.items[0] ?? null;
}

export function parseKhatmaList(value: string | null): KhatmaList | null {
  if (value === null) {
    return null;
  }
  try {
    const p = JSON.parse(value) as { items?: unknown; activeId?: unknown };
    if (!Array.isArray(p.items)) {
      return null;
    }
    const items: KhatmaEntry[] = [];
    for (const raw of p.items as { id?: unknown; khatma?: unknown }[]) {
      const khatma =
        raw && typeof raw.khatma === 'object' ? parseKhatma(JSON.stringify(raw.khatma)) : null;
      if (khatma && typeof raw.id === 'string' && !items.some((item) => item.id === raw.id)) {
        const rawUndo = (raw as { undo?: unknown }).undo;
        const undo = rawUndo && typeof rawUndo === 'object' ? parseKhatma(JSON.stringify(rawUndo)) : null;
        items.push(undo ? { id: raw.id, khatma, undo } : { id: raw.id, khatma });
      }
    }
    const activeId =
      typeof p.activeId === 'string' && items.some((item) => item.id === p.activeId)
        ? p.activeId
        : (items[0]?.id ?? null);
    return { items: items.slice(0, MAX_KHATMAS), activeId };
  } catch {
    return null;
  }
}

export function serializeKhatmaList(list: KhatmaList): string {
  return JSON.stringify({
    format: 'mushaf-khatmas',
    version: 1,
    activeId: list.activeId,
    items: list.items.map((item) => ({
      id: item.id,
      khatma: { format: FORMAT, version: 5, ...item.khatma },
      ...(item.undo ? { undo: { format: FORMAT, version: 5, ...item.undo } } : {}),
    })),
  });
}

export function addKhatmaToList(list: KhatmaList, khatma: Khatma): KhatmaList {
  if (list.items.length >= MAX_KHATMAS) {
    return list;
  }
  let id = `k${Date.now().toString(36)}`;
  while (list.items.some((item) => item.id === id)) {
    id += 'x';
  }
  return { items: [...list.items, { id, khatma }], activeId: id };
}

export function replaceKhatmaInList(list: KhatmaList, id: string, khatma: Khatma, undo?: Khatma): KhatmaList {
  return {
    ...list,
    items: list.items.map((item) => (item.id === id ? (undo ? { id, khatma, undo } : { id, khatma }) : item)),
  };
}

/** True when `page` lies inside the khatma's page range (done or not yet done). */
export function khatmaRangeHasPage(khatma: Khatma, page: number): boolean {
  return pageToDone(khatma.startPage, page, khatma.reverse) <= pageToDone(khatma.startPage, khatma.endPage, khatma.reverse);
}

/** Takes back the last "reached here" mark of one khatma. Returns the list unchanged when there is nothing to undo. */
export function undoKhatmaMark(list: KhatmaList, id: string): KhatmaList {
  const entry = list.items.find((item) => item.id === id);
  return entry?.undo ? replaceKhatmaInList(list, id, entry.undo) : list;
}

export async function undoKhatmaMarkSaved(database: SQLiteDatabase, id: string): Promise<KhatmaList> {
  const next = undoKhatmaMark(await loadKhatmaList(database), id);
  await saveKhatmaList(database, next);
  return next;
}

export function removeKhatmaFromList(list: KhatmaList, id: string): KhatmaList {
  const items = list.items.filter((item) => item.id !== id);
  return { items, activeId: items.some((item) => item.id === list.activeId) ? list.activeId : (items[0]?.id ?? null) };
}

export function setActiveKhatma(list: KhatmaList, id: string): KhatmaList {
  return list.items.some((item) => item.id === id) ? { ...list, activeId: id } : list;
}

async function readSetting(database: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await database.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key);
  return row?.value ?? null;
}

/**
 * Loads the list of khatmas. A phone that only has the old single khatma
 * (key `khatma.plan`) gets it as the first item; the old record is left alone.
 */
export async function loadKhatmaList(database: SQLiteDatabase): Promise<KhatmaList> {
  const stored = parseKhatmaList(await readSetting(database, KHATMA_LIST_KEY));
  if (stored) {
    return stored;
  }
  const legacy = parseKhatma(await readSetting(database, KHATMA_KEY));
  return legacy ? { items: [{ id: 'k1', khatma: legacy }], activeId: 'k1' } : EMPTY_KHATMA_LIST;
}

export async function saveKhatmaList(database: SQLiteDatabase, list: KhatmaList): Promise<void> {
  await database.runAsync(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    KHATMA_LIST_KEY,
    serializeKhatmaList(list),
    new Date().toISOString(),
  );
}

/** Marks the page reached in the chosen khatma (or the active one). Returns null when none is running. */
export async function markKhatmaReached(
  database: SQLiteDatabase,
  pageNumber: number,
  today: string,
  ayah: KhatmaAyah | null = null,
  khatmaId: string | null = null,
): Promise<(ReachResult & { list: KhatmaList; khatmaId: string }) | null> {
  const loaded = await loadKhatmaList(database);
  const list = khatmaId ? setActiveKhatma(loaded, khatmaId) : loaded;
  const entry = khatmaId ? (list.items.find((item) => item.id === khatmaId) ?? null) : activeEntry(list);
  if (entry === null) {
    return null;
  }
  const result = markReached(entry.khatma, pageNumber, today, ayah);
  const next = replaceKhatmaInList(
    list,
    entry.id,
    result.khatma,
    result.kind === 'advanced' ? entry.khatma : entry.undo,
  );
  await saveKhatmaList(database, next);
  return { ...result, list: next, khatmaId: entry.id };
}

/** After a finished khatma: count it and start a new one with the same goal. */
export function restartKhatma(khatma: Khatma, today: string): Khatma {
  const finished = khatma.done >= khatmaTotal(khatma) ? 1 : 0;
  return startKhatma(today, khatma.targetDays, {
    kind: khatma.kind,
    reverse: khatma.reverse,
    startPage: khatma.startPage,
    endPage: khatma.endPage,
    completed: khatma.completed + finished,
  });
}
