import type { CalculationMethod } from '@/features/prayer/services/prayer-engine';

export type PrayerCity = {
  id: string;
  name: string;
  country: string;
  latitude: number;
  longitude: number;
  method: CalculationMethod;
};

/**
 * Cities the user picks by hand; the phone's GPS is not used, so no location
 * permission is needed. Egypt follows the Egyptian General Authority of
 * Survey angles, the Haramain Umm al-Qura, and everywhere else the Muslim
 * World League angles.
 */
export const PRAYER_CITIES: PrayerCity[] = [
  { id: 'cairo', name: 'القاهرة', country: 'مصر', latitude: 30.0444, longitude: 31.2357, method: 'egypt' },
  { id: 'alexandria', name: 'الإسكندرية', country: 'مصر', latitude: 31.2001, longitude: 29.9187, method: 'egypt' },
  { id: 'giza', name: 'الجيزة', country: 'مصر', latitude: 30.0131, longitude: 31.2089, method: 'egypt' },
  { id: 'tanta', name: 'طنطا', country: 'مصر', latitude: 30.7865, longitude: 31.0004, method: 'egypt' },
  { id: 'mansoura', name: 'المنصورة', country: 'مصر', latitude: 31.0409, longitude: 31.3785, method: 'egypt' },
  { id: 'mahalla', name: 'المحلة الكبرى', country: 'مصر', latitude: 30.9685, longitude: 31.1636, method: 'egypt' },
  { id: 'zagazig', name: 'الزقازيق', country: 'مصر', latitude: 30.5877, longitude: 31.5022, method: 'egypt' },
  { id: 'damietta', name: 'دمياط', country: 'مصر', latitude: 31.4165, longitude: 31.8133, method: 'egypt' },
  { id: 'portsaid', name: 'بورسعيد', country: 'مصر', latitude: 31.2653, longitude: 32.3019, method: 'egypt' },
  { id: 'suez', name: 'السويس', country: 'مصر', latitude: 29.9668, longitude: 32.5498, method: 'egypt' },
  { id: 'ismailia', name: 'الإسماعيلية', country: 'مصر', latitude: 30.5965, longitude: 32.2715, method: 'egypt' },
  { id: 'kafrsheikh', name: 'كفر الشيخ', country: 'مصر', latitude: 31.1107, longitude: 30.9388, method: 'egypt' },
  { id: 'damanhur', name: 'دمنهور', country: 'مصر', latitude: 31.0341, longitude: 30.4682, method: 'egypt' },
  { id: 'benha', name: 'بنها', country: 'مصر', latitude: 30.4667, longitude: 31.1833, method: 'egypt' },
  { id: 'shibin', name: 'شبين الكوم', country: 'مصر', latitude: 30.5526, longitude: 31.0093, method: 'egypt' },
  { id: 'fayoum', name: 'الفيوم', country: 'مصر', latitude: 29.3084, longitude: 30.8428, method: 'egypt' },
  { id: 'banisuef', name: 'بني سويف', country: 'مصر', latitude: 29.0661, longitude: 31.0994, method: 'egypt' },
  { id: 'minya', name: 'المنيا', country: 'مصر', latitude: 28.1099, longitude: 30.7503, method: 'egypt' },
  { id: 'asyut', name: 'أسيوط', country: 'مصر', latitude: 27.1783, longitude: 31.1859, method: 'egypt' },
  { id: 'sohag', name: 'سوهاج', country: 'مصر', latitude: 26.556, longitude: 31.6948, method: 'egypt' },
  { id: 'qena', name: 'قنا', country: 'مصر', latitude: 26.1551, longitude: 32.716, method: 'egypt' },
  { id: 'luxor', name: 'الأقصر', country: 'مصر', latitude: 25.6872, longitude: 32.6396, method: 'egypt' },
  { id: 'aswan', name: 'أسوان', country: 'مصر', latitude: 24.0889, longitude: 32.8998, method: 'egypt' },
  { id: 'hurghada', name: 'الغردقة', country: 'مصر', latitude: 27.2579, longitude: 33.8116, method: 'egypt' },
  { id: 'sharm', name: 'شرم الشيخ', country: 'مصر', latitude: 27.9158, longitude: 34.3299, method: 'egypt' },
  { id: 'marsa', name: 'مرسى مطروح', country: 'مصر', latitude: 31.3543, longitude: 27.2373, method: 'egypt' },
  { id: 'arish', name: 'العريش', country: 'مصر', latitude: 31.1325, longitude: 33.8033, method: 'egypt' },
  { id: 'makkah', name: 'مكة المكرمة', country: 'السعودية', latitude: 21.4225, longitude: 39.8262, method: 'ummalqura' },
  { id: 'madinah', name: 'المدينة المنورة', country: 'السعودية', latitude: 24.4672, longitude: 39.6111, method: 'ummalqura' },
  { id: 'riyadh', name: 'الرياض', country: 'السعودية', latitude: 24.7136, longitude: 46.6753, method: 'ummalqura' },
  { id: 'jeddah', name: 'جدة', country: 'السعودية', latitude: 21.4858, longitude: 39.1925, method: 'ummalqura' },
  { id: 'jerusalem', name: 'القدس', country: 'فلسطين', latitude: 31.7767, longitude: 35.2345, method: 'mwl' },
  { id: 'amman', name: 'عمّان', country: 'الأردن', latitude: 31.9454, longitude: 35.9284, method: 'mwl' },
  { id: 'dubai', name: 'دبي', country: 'الإمارات', latitude: 25.2048, longitude: 55.2708, method: 'mwl' },
  { id: 'doha', name: 'الدوحة', country: 'قطر', latitude: 25.2854, longitude: 51.531, method: 'mwl' },
  { id: 'kuwait', name: 'الكويت', country: 'الكويت', latitude: 29.3759, longitude: 47.9774, method: 'mwl' },
  { id: 'baghdad', name: 'بغداد', country: 'العراق', latitude: 33.3152, longitude: 44.3661, method: 'mwl' },
  { id: 'sanaa', name: 'صنعاء', country: 'اليمن', latitude: 15.3694, longitude: 44.191, method: 'mwl' },
  { id: 'khartoum', name: 'الخرطوم', country: 'السودان', latitude: 15.5007, longitude: 32.5599, method: 'mwl' },
  { id: 'tripoli', name: 'طرابلس', country: 'ليبيا', latitude: 32.8872, longitude: 13.1913, method: 'mwl' },
  { id: 'tunis', name: 'تونس', country: 'تونس', latitude: 36.8065, longitude: 10.1815, method: 'mwl' },
  { id: 'algiers', name: 'الجزائر', country: 'الجزائر', latitude: 36.7538, longitude: 3.0588, method: 'mwl' },
  { id: 'rabat', name: 'الرباط', country: 'المغرب', latitude: 34.0209, longitude: -6.8416, method: 'mwl' },
];

export const DEFAULT_CITY_ID = 'cairo';

export function cityById(id: string): PrayerCity {
  return PRAYER_CITIES.find((city) => city.id === id) ?? PRAYER_CITIES[0];
}
