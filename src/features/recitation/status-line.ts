/**
 * The one line the reader shows while a session is running.
 *
 * It is kept out of the screen so it can be tested without mounting it, and it
 * is written for the person holding the phone: never a silent gap, never a word
 * he does not use. From the tap onwards it always says what is happening - the
 * engine being prepared, the microphone hearing him, the words being judged -
 * and only says it is looking for the place when there really is no place.
 */
import type { RecitationSnapshot } from './session';

export function recitationStatusLine(
  snapshot: RecitationSnapshot,
  preparing: boolean,
  /** What the engine is running on at the start of a session, e.g. «٤ خيوط · CPU». */
  engineInfo: string | null = null,
  /** What the socket is doing and what the server last said, verbatim. */
  diag: string | null = null,
): string {
  const line = stateLine(snapshot, preparing);
  // One readout, always in the same place: the engine at the start of a
  // session, then what the last phrase actually cost on this phone. That is how
  // a change is judged on the device, without device logs.
  const readout = snapshot.lastRoundTripMs > 0 ? seconds(snapshot.lastRoundTripMs) : null;
  const setup = snapshot.transcriptions === 0 ? engineInfo : null;
  const parts = [line, setup, readout, diag].filter((part): part is string => Boolean(part));
  return parts.join(' · ');
}

/** The last phrase's decode time, in seconds, as he reads numbers. */
function seconds(ms: number): string {
  const value = (ms / 1000).toFixed(1);
  return `${toArabicDigits(value).replace('.', '٫')} ث`;
}

function stateLine(snapshot: RecitationSnapshot, preparing: boolean): string {
  // The engine is loading, the index is building, or the microphone is opening:
  // the tap has landed and this is what it is waiting for.
  if (preparing) return 'بجهز المحرك…';
  if (snapshot.error === 'busy') return 'المحرك مشغول… استنى لحظة';
  if (snapshot.error === 'engine') return 'تعذر تشغيل المحرك';
  if (snapshot.error === 'empty' || snapshot.error === 'no-speech') {
    return 'مسمعتش صوت… اقرب من المايك';
  }
  if (snapshot.working) return 'جارٍ التصحيح…';
  if (snapshot.status === 'finished') return 'خلصت الصفحة';
  if (snapshot.status === 'following' || snapshot.status === 'uncertain') {
    // Both states know where he is, so both show the same thing: his place is
    // kept and the differences are counted, never replaced by a warning.
    return `مطابق ${toArabicDigits(snapshot.matched)} · فروق ${toArabicDigits(snapshot.differences)}`;
  }
  if (snapshot.transcriptions === 0) {
    // Audio already flowing is worth saying out loud; before that the engine is
    // still the thing being waited for.
    return snapshot.secondsHeard > 0 ? 'بسمعك…' : 'بجهز المحرك…';
  }
  return 'أبحث عن الموضع…';
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabicDigits(value: number | string): string {
  return String(value).replace(/[0-9]/g, (digit) => ARABIC_DIGITS[Number(digit)]);
}
