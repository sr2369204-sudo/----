/**
 * Adhan recordings, the words shown while they play, and the photos behind
 * them. Everything here is a real recording or a real photo; nothing is drawn.
 */

export type MuezzinId = 'calm' | 'madinah' | 'makkah' | 'alafasy';

export type Muezzin = {
  id: MuezzinId;
  name: string;
  note: string;
  audio: number;
  /** File name copied into the Android notification sounds (lower case, in res/raw). */
  rawSound: string;
  /** Seconds at which each of the 12 phrases starts being sung. */
  phraseStarts: number[];
  /** Licence line shown in settings, empty when the licence asks for none. */
  credit: string;
};

export const ADHAN_PHRASES: string[] = [
  'الله أكبر الله أكبر',
  'الله أكبر الله أكبر',
  'أشهد أن لا إله إلا الله',
  'أشهد أن لا إله إلا الله',
  'أشهد أن محمدًا رسول الله',
  'أشهد أن محمدًا رسول الله',
  'حيّ على الصلاة',
  'حيّ على الصلاة',
  'حيّ على الفلاح',
  'حيّ على الفلاح',
  'الله أكبر الله أكبر',
  'لا إله إلا الله',
];

export const MUEZZINS: Muezzin[] = [
  {
    id: 'calm',
    name: 'الأذان الهادئ',
    note: 'تسجيل مجاني الاستخدام',
    audio: require('../../../../assets/adhan/adhan_calm.ogg'),
    rawSound: 'adhan_calm.ogg',
    phraseStarts: [0.9, 18.0, 32.2, 43.7, 58.6, 70.0, 82.8, 92.0, 102.4, 112.6, 123.4, 138.4],
    credit: '',
  },
  {
    id: 'madinah',
    name: 'المسجد النبوي، المدينة المنورة',
    note: 'تسجيل من المسجد النبوي',
    audio: require('../../../../assets/adhan/adhan_madinah.ogg'),
    rawSound: 'adhan_madinah.ogg',
    phraseStarts: [1.0, 20.4, 38.4, 53.1, 72.3, 86.6, 107.7, 119.1, 134.3, 145.9, 161.4, 177.1],
    credit: 'تسجيل ejaz215 على Freesound (CC BY 3.0)',
  },
  {
    id: 'makkah',
    name: 'المسجد الحرام، مكة المكرمة',
    note: 'تسجيل ٢٠١٣ من المسجد الحرام',
    audio: require('../../../../assets/adhan/adhan_makkah.ogg'),
    rawSound: 'adhan_makkah.ogg',
    phraseStarts: [0, 8.1, 18.0, 35.2, 55.8, 77.9, 99.5, 118.6, 134.0, 156.8, 177.1, 188.0],
    credit: 'تسجيل Seyfula Islam على Wikimedia Commons (CC BY 3.0)',
  },
  {
    id: 'alafasy',
    name: 'مشاري راشد العفاسي',
    note: 'تسجيل من أرشيف الإنترنت، على مسؤولية المستخدم',
    audio: require('../../../../assets/adhan/adhan_alafasy.ogg'),
    rawSound: 'adhan_alafasy.ogg',
    phraseStarts: [5.4, 27.6, 52.5, 76.0, 98.0, 118.5, 139.5, 158.8, 179.6, 197.7, 217.9, 233.7],
    credit: '',
  },
];

/** The Fajr adhan adds "الصلاة خير من النوم" twice, after حيّ على الفلاح. */
export const FAJR_PHRASES: string[] = [
  'الله أكبر الله أكبر',
  'الله أكبر الله أكبر',
  'أشهد أن لا إله إلا الله',
  'أشهد أن لا إله إلا الله',
  'أشهد أن محمدًا رسول الله',
  'أشهد أن محمدًا رسول الله',
  'حيّ على الصلاة',
  'حيّ على الصلاة',
  'حيّ على الفلاح',
  'حيّ على الفلاح',
  'الصلاة خير من النوم',
  'الصلاة خير من النوم',
  'الله أكبر الله أكبر',
  'لا إله إلا الله',
];

export type AdhanVariant = {
  name: string;
  audio: number;
  rawSound: string;
  phraseStarts: number[];
  phrases: string[];
};

/** Used for the Fajr prayer whatever muezzin is chosen: the other recordings have no Fajr version. */
export const FAJR_ADHAN: AdhanVariant = {
  name: 'أذان الفجر، مشاري راشد العفاسي',
  audio: require('../../../../assets/adhan/adhan_fajr_alafasy.ogg'),
  rawSound: 'adhan_fajr_alafasy.ogg',
  phraseStarts: [1.3, 6.9, 24.9, 40.7, 60.1, 70.8, 94.6, 104.9, 130.3, 141.8, 165.9, 181.8, 202.6, 207.8],
  phrases: FAJR_PHRASES,
};

/** The recording and words for a prayer: Fajr has its own adhan, the others use the chosen muezzin. */
export function adhanFor(muezzinId: string | null | undefined, prayer: string | null | undefined): AdhanVariant {
  if (prayer === 'fajr') {
    return FAJR_ADHAN;
  }
  const muezzin = muezzinById(muezzinId);
  return {
    name: muezzin.name,
    audio: muezzin.audio,
    rawSound: muezzin.rawSound,
    phraseStarts: muezzin.phraseStarts,
    phrases: ADHAN_PHRASES,
  };
}

export const DEFAULT_MUEZZIN: MuezzinId = 'calm';

export function muezzinById(id: string | null | undefined): Muezzin {
  return MUEZZINS.find((entry) => entry.id === id) ?? MUEZZINS[0];
}

/** Index of the phrase being sung at `seconds` into the recording. */
export function phraseIndexAt(starts: number[], seconds: number): number {
  let index = 0;
  for (let i = 0; i < starts.length; i += 1) {
    if (seconds >= starts[i]) {
      index = i;
    }
  }
  return index;
}

export type AdhanImage = { id: string; place: string; source: number };

/** Public-domain (CC0) photographs from Wikimedia Commons. */
export const ADHAN_IMAGES: AdhanImage[] = [
  { id: 'haram', place: 'المسجد الحرام، مكة', source: require('../../../../assets/adhan/images/haram.jpg') },
  { id: 'nabawi_wide', place: 'المسجد النبوي، المدينة', source: require('../../../../assets/adhan/images/nabawi_wide.jpg') },
  { id: 'nabawi_medium', place: 'المسجد النبوي، المدينة', source: require('../../../../assets/adhan/images/nabawi_medium.jpg') },
  { id: 'aqsa_11', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_11.jpg') },
  { id: 'aqsa_2', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_2.jpg') },
  { id: 'aqsa_4', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_4.jpg') },
  { id: 'aqsa_9', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_9.jpg') },
  { id: 'aqsa_10', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_10.jpg') },
];
