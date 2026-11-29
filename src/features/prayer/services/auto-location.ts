import * as Location from 'expo-location';

import { PRAYER_CITIES, type PrayerCity } from '@/features/prayer/data/cities';
import type { CalculationMethod } from '@/features/prayer/services/prayer-engine';

export type AutoLocationResult =
  | { ok: true; city: PrayerCity }
  | { ok: false; reason: 'denied' | 'unavailable' };

function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = (bLon - aLon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Egypt gets the Egyptian angles, the Arabian peninsula Umm al-Qura, the rest MWL. */
export function methodForPlace(latitude: number, longitude: number): CalculationMethod {
  if (latitude >= 22 && latitude <= 31.8 && longitude >= 24.5 && longitude <= 36.3) {
    return 'egypt';
  }
  if (latitude >= 16 && latitude <= 32 && longitude >= 34.5 && longitude <= 56) {
    return 'ummalqura';
  }
  return 'mwl';
}

/** Name from the nearest listed city when reverse geocoding gives nothing. */
function nearestCityName(latitude: number, longitude: number): string {
  let best = PRAYER_CITIES[0];
  let bestDistance = Infinity;
  for (const city of PRAYER_CITIES) {
    const km = distanceKm(latitude, longitude, city.latitude, city.longitude);
    if (km < bestDistance) {
      best = city;
      bestDistance = km;
    }
  }
  return bestDistance < 60 ? best.name : 'موقعك الحالي';
}

/**
 * One GPS fix, asked only when the user taps «تلقائي». The position stays on
 * the phone and is used only to compute prayer times.
 */
export async function detectCity(): Promise<AutoLocationResult> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      return { ok: false, reason: 'denied' };
    }
    let position = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 });
    if (!position) {
      position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
    }
    const { latitude, longitude } = position.coords;
    let name = nearestCityName(latitude, longitude);
    try {
      const places = await Location.reverseGeocodeAsync({ latitude, longitude });
      const place = places[0];
      const found = place?.city ?? place?.subregion ?? place?.region;
      if (found) {
        name = found;
      }
    } catch {
      // No geocoder on this phone: the nearest listed city's name is enough.
    }
    return {
      ok: true,
      city: {
        id: 'auto',
        name,
        country: '',
        latitude,
        longitude,
        method: methodForPlace(latitude, longitude),
      },
    };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}
