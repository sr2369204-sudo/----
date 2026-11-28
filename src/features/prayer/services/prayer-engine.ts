/**
 * Prayer-time calculation, fully on-device: no network, no native modules.
 *
 * The astronomy follows the public-domain PrayTimes.org method: the sun's
 * declination and equation of time for the day, then the hour angle for each
 * prayer's solar angle. Everything runs in the phone's own timezone, so
 * daylight-saving changes (Egypt included) come out right by themselves.
 */

export type CalculationMethod = 'egypt' | 'ummalqura' | 'mwl' | 'karachi' | 'isna';

/** Fajr/Isha solar angles in degrees; Umm al-Qura fixes Isha 90 min after Maghrib. */
const METHODS: Record<CalculationMethod, { fajr: number; isha: number; ishaMinutes: number }> = {
  egypt: { fajr: 19.5, isha: 17.5, ishaMinutes: 0 },
  ummalqura: { fajr: 18.5, isha: 0, ishaMinutes: 90 },
  mwl: { fajr: 18, isha: 17, ishaMinutes: 0 },
  karachi: { fajr: 18, isha: 18, ishaMinutes: 0 },
  isna: { fajr: 15, isha: 15, ishaMinutes: 0 },
};

export type PrayerId = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export type DayPrayerTimes = Record<PrayerId, Date>;

const DEG = Math.PI / 180;

function julianDay(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + b - 1524.5;
}

/** Sun declination and equation of time at a fraction of a day from midnight. */
function sunPosition(jd: number): { declination: number; equation: number } {
  const d = jd - 2451545.0;
  const g = (357.529 + 0.98560028 * d) % 360;
  const q = (280.459 + 0.98564736 * d) % 360;
  const l = (q + 1.915 * Math.sin(g * DEG) + 0.02 * Math.sin(2 * g * DEG)) % 360;
  const e = 23.439 - 0.00000036 * d;
  const ra = Math.atan2(Math.cos(e * DEG) * Math.sin(l * DEG), Math.cos(l * DEG)) / DEG / 15;
  return {
    declination: Math.asin(Math.sin(e * DEG) * Math.sin(l * DEG)) / DEG,
    equation: q / 15 - (ra < -12 ? ra + 24 : ra > 12 ? ra - 24 : ra),
  };
}

/** Local time in hours for one prayer, returned as hours from local midnight. */
function computeTimes(
  date: Date,
  latitude: number,
  longitude: number,
  method: CalculationMethod,
): Record<PrayerId, number> {
  const params = METHODS[method];
  const jd = julianDay(date.getFullYear(), date.getMonth() + 1, date.getDate()) - longitude / (15 * 24);
  const timezone = -date.getTimezoneOffset() / 60;

  const midDay = (t: number) => {
    const { equation } = sunPosition(jd + t);
    return 12 - equation;
  };
  const angleTime = (angle: number, t: number, direction: 1 | -1) => {
    const { declination, equation } = sunPosition(jd + t);
    const noon = 12 - equation;
    const cos =
      (-Math.sin(angle * DEG) - Math.sin(declination * DEG) * Math.sin(latitude * DEG)) /
      (Math.cos(declination * DEG) * Math.cos(latitude * DEG));
    const clamped = Math.min(1, Math.max(-1, cos));
    const hourAngle = Math.acos(clamped) / DEG / 15;
    return noon + direction * hourAngle;
  };
  const asrTime = (factor: number, t: number) => {
    const { declination, equation } = sunPosition(jd + t);
    const noon = 12 - equation;
    const angle = -Math.atan(1 / (factor + Math.tan(Math.abs(latitude - declination) * DEG))) / DEG;
    const cos =
      (-Math.sin(angle * DEG) - Math.sin(declination * DEG) * Math.sin(latitude * DEG)) /
      (Math.cos(declination * DEG) * Math.cos(latitude * DEG));
    const clamped = Math.min(1, Math.max(-1, cos));
    return noon + Math.acos(clamped) / DEG / 15;
  };

  // One refinement pass, starting from rough guesses, like the reference code.
  let times = { fajr: 5, sunrise: 6, dhuhr: 12, asr: 13, maghrib: 18, isha: 18 };
  for (let pass = 0; pass < 2; pass += 1) {
    times = {
      fajr: angleTime(params.fajr, times.fajr / 24, -1),
      sunrise: angleTime(0.833, times.sunrise / 24, -1),
      dhuhr: midDay(times.dhuhr / 24),
      asr: asrTime(1, times.asr / 24),
      maghrib: angleTime(0.833, times.maghrib / 24, 1),
      isha:
        params.ishaMinutes > 0
          ? angleTime(0.833, times.maghrib / 24, 1) + params.ishaMinutes / 60
          : angleTime(params.isha, times.isha / 24, 1),
    };
  }

  const result = { ...times };
  (Object.keys(result) as PrayerId[]).forEach((key) => {
    result[key] = (result[key] + timezone - longitude / 15 + 24) % 24;
  });
  return result;
}

/** Clock times for one local day at one spot. */
export function prayerTimesForDay(
  date: Date,
  latitude: number,
  longitude: number,
  method: CalculationMethod,
): DayPrayerTimes {
  const hours = computeTimes(date, latitude, longitude, method);
  const at = (h: number) => {
    const result = new Date(date);
    result.setHours(0, 0, 0, 0);
    result.setMinutes(Math.round(h * 60));
    return result;
  };
  return {
    fajr: at(hours.fajr),
    sunrise: at(hours.sunrise),
    dhuhr: at(hours.dhuhr),
    asr: at(hours.asr),
    maghrib: at(hours.maghrib),
    isha: at(hours.isha),
  };
}

export type NextPrayer = {
  id: PrayerId;
  at: Date;
  /** The marker before it on the day timeline, for the progress ring. */
  previousAt: Date;
};

/** The first prayer or sunrise still ahead, looking into tomorrow when needed. */
export function nextPrayer(
  now: Date,
  today: DayPrayerTimes,
  tomorrow: DayPrayerTimes,
): NextPrayer {
  const order: PrayerId[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
  for (const id of order) {
    if (today[id] > now) {
      const index = order.indexOf(id);
      const previousAt =
        index === 0
          ? prayerTimesYesterdayFallback(today)
          : today[order[index - 1]];
      return { id, at: today[id], previousAt };
    }
  }
  return { id: 'fajr', at: tomorrow.fajr, previousAt: today.isha };
}

/** Yesterday's isha would be exact; today's isha shifted back a day is close enough for the ring. */
function prayerTimesYesterdayFallback(today: DayPrayerTimes): Date {
  const shifted = new Date(today.isha);
  shifted.setDate(shifted.getDate() - 1);
  return shifted;
}

/** Night markers derived from Maghrib and the next Fajr. */
export function nightTimes(today: DayPrayerTimes, tomorrow: DayPrayerTimes): {
  midnight: Date;
  lastThird: Date;
} {
  const nightLength = tomorrow.fajr.getTime() - today.maghrib.getTime();
  return {
    midnight: new Date(today.maghrib.getTime() + nightLength / 2),
    lastThird: new Date(today.maghrib.getTime() + (nightLength * 2) / 3),
  };
}
