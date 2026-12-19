/**
 * Adhan recordings, the words shown while they play, and the photos behind
 * them. Everything here is a real recording or a real photo; nothing is drawn.
 */

import adhanAlafasy from '../../../../assets/adhan/adhan_alafasy.ogg';
import adhanCalm from '../../../../assets/adhan/adhan_calm.ogg';
import adhanFajrAlafasy from '../../../../assets/adhan/adhan_fajr_alafasy.ogg';
import adhanMadinah from '../../../../assets/adhan/adhan_madinah.ogg';
import adhanMakkah from '../../../../assets/adhan/adhan_makkah.ogg';
import { DOWNLOADABLE_VOICES } from '@/features/prayer/data/adhan-voices';
import { downloadedVoicePath } from '@/features/prayer/services/adhan-voice-files';

/** A bundled voice (calm, madinah, makkah, alafasy) or a downloadable one (v01...). */
export type MuezzinId = string;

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
    audio: adhanCalm,
    rawSound: 'adhan_calm.ogg',
    phraseStarts: [0.9, 18.0, 32.2, 43.7, 58.6, 70.0, 82.8, 92.0, 102.4, 112.6, 123.4, 138.4],
    credit: '',
  },
  {
    id: 'madinah',
    name: 'المسجد النبوي، المدينة المنورة',
    note: 'تسجيل من المسجد النبوي',
    audio: adhanMadinah,
    rawSound: 'adhan_madinah.ogg',
    phraseStarts: [1.0, 20.4, 38.4, 53.1, 72.3, 86.6, 107.7, 119.1, 134.3, 145.9, 161.4, 177.1],
    credit: 'تسجيل ejaz215 على Freesound (CC BY 3.0)',
  },
  {
    id: 'makkah',
    name: 'المسجد الحرام، مكة المكرمة',
    note: 'تسجيل ٢٠١٣ من المسجد الحرام',
    audio: adhanMakkah,
    rawSound: 'adhan_makkah.ogg',
    phraseStarts: [0, 8.1, 18.0, 35.2, 55.8, 77.9, 99.5, 118.6, 134.0, 156.8, 177.1, 188.0],
    credit: 'تسجيل Seyfula Islam على Wikimedia Commons (CC BY 3.0)',
  },
  {
    id: 'alafasy',
    name: 'مشاري راشد العفاسي',
    note: 'تسجيل من أرشيف الإنترنت، على مسؤولية المستخدم',
    audio: adhanAlafasy,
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
  audio: number | { uri: string };
  rawSound: string;
  /** Plain path of a downloaded file the Android service can play; empty for bundled sounds. */
  soundPath: string;
  phraseStarts: number[];
  phrases: string[];
};

/** Used for the Fajr prayer whatever muezzin is chosen: the other recordings have no Fajr version. */
export const FAJR_ADHAN: AdhanVariant = {
  name: 'أذان الفجر، مشاري راشد العفاسي',
  audio: adhanFajrAlafasy,
  rawSound: 'adhan_fajr_alafasy.ogg',
  soundPath: '',
  phraseStarts: [1.3, 6.9, 24.9, 40.7, 60.1, 70.8, 94.6, 104.9, 130.3, 141.8, 165.9, 181.8, 202.6, 207.8],
  phrases: FAJR_PHRASES,
};

/** The recording and words for a prayer: Fajr has its own adhan, the others use the chosen muezzin. */
export function adhanFor(muezzinId: string | null | undefined, prayer: string | null | undefined): AdhanVariant {
  if (prayer === 'fajr') {
    return FAJR_ADHAN;
  }
  const voice = DOWNLOADABLE_VOICES.find((entry) => entry.id === muezzinId);
  const path = voice ? downloadedVoicePath(voice.id) : null;
  if (voice && path) {
    // Without a matching timing check the voice plays with no changing phrase text.
    return {
      name: voice.name,
      audio: { uri: `file://${path}` },
      rawSound: 'adhan_calm.ogg',
      soundPath: path,
      phraseStarts: voice.phraseStarts,
      phrases: voice.phraseStarts.length === ADHAN_PHRASES.length ? ADHAN_PHRASES : [],
    };
  }
  const muezzin = muezzinById(muezzinId);
  return {
    name: muezzin.name,
    audio: muezzin.audio,
    rawSound: muezzin.rawSound,
    soundPath: '',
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

/** The first eight are public-domain (CC0) photographs from Wikimedia Commons; `user_*` are photos the user picked himself. */
export const ADHAN_IMAGES: AdhanImage[] = [
  { id: 'haram', place: 'المسجد الحرام، مكة', source: require('../../../../assets/adhan/images/haram.jpg') },
  { id: 'nabawi_wide', place: 'المسجد النبوي، المدينة', source: require('../../../../assets/adhan/images/nabawi_wide.jpg') },
  { id: 'nabawi_medium', place: 'المسجد النبوي، المدينة', source: require('../../../../assets/adhan/images/nabawi_medium.jpg') },
  { id: 'aqsa_11', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_11.jpg') },
  { id: 'aqsa_2', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_2.jpg') },
  { id: 'aqsa_4', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_4.jpg') },
  { id: 'aqsa_9', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_9.jpg') },
  { id: 'aqsa_10', place: 'قبة الصخرة، القدس', source: require('../../../../assets/adhan/images/aqsa_10.jpg') },
  { id: 'user_01', place: '', source: require('../../../../assets/adhan/images/user_01.jpg') },
  { id: 'user_02', place: '', source: require('../../../../assets/adhan/images/user_02.jpg') },
  { id: 'user_03', place: '', source: require('../../../../assets/adhan/images/user_03.jpg') },
  { id: 'user_04', place: '', source: require('../../../../assets/adhan/images/user_04.jpg') },
  { id: 'user_05', place: '', source: require('../../../../assets/adhan/images/user_05.jpg') },
  { id: 'user_06', place: '', source: require('../../../../assets/adhan/images/user_06.jpg') },
  { id: 'user_07', place: '', source: require('../../../../assets/adhan/images/user_07.jpg') },
  { id: 'user_08', place: '', source: require('../../../../assets/adhan/images/user_08.jpg') },
  { id: 'user_09', place: '', source: require('../../../../assets/adhan/images/user_09.jpg') },
  { id: 'user_10', place: '', source: require('../../../../assets/adhan/images/user_10.jpg') },
  { id: 'user_11', place: '', source: require('../../../../assets/adhan/images/user_11.jpg') },
  { id: 'user_12', place: '', source: require('../../../../assets/adhan/images/user_12.jpg') },
  { id: 'user_13', place: '', source: require('../../../../assets/adhan/images/user_13.jpg') },
  { id: 'user_14', place: '', source: require('../../../../assets/adhan/images/user_14.jpg') },
];

/** Display name of any voice, bundled or downloadable. */
export function voiceName(id: string | null | undefined): string {
  return DOWNLOADABLE_VOICES.find((entry) => entry.id === id)?.name ?? muezzinById(id).name;
}
