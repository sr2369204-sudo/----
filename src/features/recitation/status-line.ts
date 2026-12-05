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
): string {
  // The engine is loading, the index is building, or the microphone is opening:
  // the tap has landed and this is what it is waiting for.
  if (preparing) return 'بجهز المحرك…';
  if (snapshot.error === 'busy') return 'المحرك مشغول… استنى لحظة';
  if (snapshot.error === 'engine') return 'تعذر تشغيل المحرك';
  if (snapshot.error === 'empty' || snapshot.error === 'no-speech') {
    return 'مسمعتش صوت… اقرب من المايك';
  }
  if (snapshot.working) return 'جارٍ التصحيح…';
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

function toArabicDigits(value: number): string {
  return String(value).replace(/[0-9]/g, (digit) => ARABIC_DIGITS[Number(digit)]);
}
