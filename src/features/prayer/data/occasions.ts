/**
 * Islamic occasions of the Hijri year. Dates come from the bundled Umm
 * al-Qura table, so the whole screen works offline; like any printed
 * calendar, a month can shift by a day with moon sighting.
 */
export type IslamicOccasion = {
  id: string;
  name: string;
  /** Hijri month (1-12) and day. */
  month: number;
  day: number;
};

export const ISLAMIC_OCCASIONS: IslamicOccasion[] = [
  { id: 'new-year', name: 'بداية العام الهجري', month: 1, day: 1 },
  { id: 'ashura', name: 'يوم عاشوراء', month: 1, day: 10 },
  { id: 'mawlid', name: 'المولد النبوي الشريف', month: 3, day: 12 },
  { id: 'isra', name: 'الإسراء والمعراج', month: 7, day: 27 },
  { id: 'mid-shaban', name: 'ليلة النصف من شعبان', month: 8, day: 15 },
  { id: 'ramadan', name: 'بداية شهر رمضان', month: 9, day: 1 },
  { id: 'last-ten', name: 'العشر الأواخر من رمضان', month: 9, day: 21 },
  { id: 'qadr', name: 'ليلة القدر', month: 9, day: 27 },
  { id: 'eid-fitr', name: 'عيد الفطر المبارك', month: 10, day: 1 },
  { id: 'six-shawwal', name: 'صيام الست من شوال', month: 10, day: 2 },
  { id: 'hajj-start', name: 'أول أيام الحج', month: 12, day: 1 },
  { id: 'arafa', name: 'يوم عرفة', month: 12, day: 9 },
  { id: 'eid-adha', name: 'عيد الأضحى المبارك', month: 12, day: 10 },
];
