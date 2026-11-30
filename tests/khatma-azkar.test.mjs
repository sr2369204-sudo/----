import assert from 'node:assert/strict';
import test from 'node:test';

import {
  markReached,
  juzOfPage,
  khatmaTotal,
  juzRange,
  khatmaCoversPage,
  khatmaStatus,
  parseKhatma,
  restartKhatma,
  serializeKhatma,
  startKhatma,
} from '../src/features/khatma/services/khatma.ts';
import { SURAH_START_PAGES, surahEndPage, surahStartPage } from '../src/features/khatma/data/surah-start-pages.ts';
import {
  parseAzkarProgress,
  serializeAzkarProgress,
  tapAzkarItem,
  azkarSetSummary,
} from '../src/features/azkar/services/azkar-progress.ts';
import { AZKAR_SETS } from '../src/features/azkar/data/azkar.ts';
import { DAILY_DHIKR, pickDailyDhikr } from '../src/features/daily-dhikr/daily-dhikr.ts';

test('khatma marks the reached page and tracks today', () => {
  let k = startKhatma('2026-11-25', 30);
  let r = markReached(k, 10, '2026-11-25');
  assert.equal(r.kind, 'advanced');
  k = r.khatma;
  assert.equal(k.done, 10);
  const s = khatmaStatus(k, '2026-11-25');
  assert.equal(s.done, 10);
  assert.equal(s.todayDone, 10);
  assert.equal(s.perDay, 21); // ceil((594 + 10) / 30)
  assert.equal(s.nextPage, 11);
  assert.equal(s.reachedPage, 10);
  const earlier = markReached(k, 5, '2026-11-25');
  assert.equal(earlier.kind, 'unchanged');
  assert.equal(earlier.reason, 'earlier');
  // Pressing the button again on the page that is already the mark does nothing.
  const same = markReached(k, 10, '2026-11-25');
  assert.equal(same.kind, 'unchanged');
  assert.equal(same.reason, 'same');
  assert.equal(same.khatma.done, 10);
});

test('khatma can start from a surah, wrap past the last page and have a kind', () => {
  // Al-Baqarah starts on page 2; reaching page 50 means 49 pages done.
  let k = startKhatma('2026-11-25', 30, { kind: 'memorization', startPage: surahStartPage(2), endPage: 1 });
  assert.equal(k.startPage, 2);
  assert.equal(k.kind, 'memorization');
  k = markReached(k, 50, '2026-11-25').khatma;
  assert.equal(k.done, 49);
  assert.equal(khatmaCoversPage(k, 30), true);
  assert.equal(khatmaCoversPage(k, 51), false);
  assert.equal(khatmaStatus(k, '2026-11-25').nextPage, 51);
  // reaching page 604 and then page 1 wraps around; page 1 is the last page of this khatma
  k = markReached(k, 604, '2026-11-25').khatma;
  assert.equal(k.done, 603);
  const end = markReached(k, 1, '2026-11-25');
  assert.equal(end.khatma.done, 604);
  assert.equal(khatmaStatus(end.khatma, '2026-11-25').finished, true);
  assert.equal(surahStartPage(114), 604);
  assert.equal(SURAH_START_PAGES.length, 114);
});

test('khatma can cover a range of pages, a juz or a single surah', () => {
  // Surah Al-Mulk to the end: pages 562..604 is 43 pages.
  let k = startKhatma('2026-11-25', 10, { startPage: surahStartPage(67), endPage: 604 });
  assert.equal(khatmaStatus(k, '2026-11-25').total, 43);
  assert.equal(markReached(k, 100, '2026-11-25').reason, 'outside');
  assert.equal(khatmaCoversPage(k, 100), false);
  k = markReached(k, 570, '2026-11-25').khatma;
  assert.equal(k.done, 9);
  assert.equal(khatmaStatus(k, '2026-11-25').percent, Math.round((9 / 43) * 100));
  k = markReached(k, 604, '2026-11-25').khatma;
  assert.equal(khatmaStatus(k, '2026-11-25').finished, true);
  assert.equal(restartKhatma(k, '2026-11-26').endPage, 604);
  // Al-Baqarah alone: pages 2..49.
  assert.equal(khatmaTotal({ startPage: surahStartPage(2), endPage: surahEndPage(2) }), 48);
  assert.deepEqual(juzRange(1), { startPage: 1, endPage: 21 });
  assert.deepEqual(juzRange(30), { startPage: 582, endPage: 604 });
  assert.equal(khatmaTotal({ startPage: 2, endPage: 1 }), 604);
});

test('khatma is not late on day one, only after a day has ended, and remembers the ayah', () => {
  const fresh = startKhatma('2026-11-25', 30);
  assert.equal(khatmaStatus(fresh, '2026-11-25').behindBy, 0);
  // Day 2 with nothing read: yesterday's share (21 pages) is missed.
  assert.equal(khatmaStatus(fresh, '2026-11-26').behindBy, 21);
  // Reading today's share on day 1 is on plan, not "ahead".
  let k = markReached(fresh, 20, '2026-11-25', { surahNumber: 2, ayahNumber: 40 }).khatma;
  assert.equal(khatmaStatus(k, '2026-11-25').behindBy, 0);
  assert.deepEqual(k.lastAyah, { surahNumber: 2, ayahNumber: 40 });
  assert.equal(khatmaStatus(k, '2026-11-25').streak, 1);
  assert.equal(khatmaStatus(k, '2026-11-25').last7[6].pages, 20);
  k = parseKhatma(serializeKhatma(k));
  assert.deepEqual(k.lastAyah, { surahNumber: 2, ayahNumber: 40 });
  assert.equal(k.log['2026-11-25'], 20);
  assert.equal(juzOfPage(1), 1);
  assert.equal(juzOfPage(604), 30);
});

test('khatma rolls the day and reports behind and ahead of plan', () => {
  const k = markReached(startKhatma('2026-11-01', 30), 40, '2026-11-01').khatma;
  assert.equal(khatmaStatus(k, '2026-11-02').todayDone, 0);
  assert.ok(khatmaStatus(startKhatma('2026-11-01', 30), '2026-11-11').behindBy > 0);
  assert.ok(khatmaStatus(startKhatma('2026-11-01', 30, { done: 300 }), '2026-11-02').behindBy < 0);
});

test('khatma round-trips, reads the older format and restarts with the count', () => {
  const full = startKhatma('2026-11-01', 7, { kind: 'review', startPage: 50, done: 604 });
  assert.equal(khatmaStatus(full, '2026-11-03').finished, true);
  assert.deepEqual(parseKhatma(serializeKhatma(full)), full);
  const restarted = restartKhatma(full, '2026-11-04');
  assert.equal(restarted.completed, 1);
  assert.equal(restarted.done, 0);
  assert.equal(restarted.kind, 'review');
  assert.equal(restarted.startPage, 50);
  const old = parseKhatma(JSON.stringify({ startDate: '2026-11-01', targetDays: 30, reachedPage: 12 }));
  assert.equal(old.done, 12);
  assert.equal(old.startPage, 1);
  assert.equal(old.kind, 'reading');
  assert.equal(parseKhatma('garbage'), null);
});

test('azkar counts stop at the target and reset each day', () => {
  const set = AZKAR_SETS[2];
  const item = set.items[0];
  let p = parseAzkarProgress(null, '2026-11-25');
  for (let i = 0; i < item.count + 2; i += 1) p = tapAzkarItem(p, set.id, item);
  assert.equal(p.counts[`${set.id}:${item.id}`], item.count);
  assert.equal(azkarSetSummary(p, set.id, set.items).done, 1);
  assert.deepEqual(parseAzkarProgress(serializeAzkarProgress(p), '2026-11-25'), p);
  assert.deepEqual(parseAzkarProgress(serializeAzkarProgress(p), '2026-11-26').counts, {});
});

test('daily dhikr is stable within a day and varies across days', () => {
  assert.equal(pickDailyDhikr('2026-11-25'), pickDailyDhikr('2026-11-25'));
  const seen = new Set(Array.from({ length: DAILY_DHIKR.length }, (_, i) => pickDailyDhikr(`2026-12-${String(i + 1).padStart(2, '0')}`).text));
  assert.equal(seen.size, DAILY_DHIKR.length);
});

test('azkar sets have unique ids and respect morning/evening-only items', () => {
  for (const set of AZKAR_SETS) {
    const ids = set.items.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length, set.id);
    assert.ok(set.items.every((item) => item.count >= 1 && item.text.length > 0));
  }
  const morning = AZKAR_SETS[0].items.map((i) => i.id);
  const evening = AZKAR_SETS[1].items.map((i) => i.id);
  assert.ok(morning.includes('adadkhalqihi') && !evening.includes('adadkhalqihi'));
  assert.ok(evening.includes('kalimat') && !morning.includes('kalimat'));
});

test('every azkar set has unique ids, counts and sourced text', () => {
  assert.ok(AZKAR_SETS.length >= 9);
  for (const set of AZKAR_SETS) {
    const ids = new Set(set.items.map((item) => item.id));
    assert.equal(ids.size, set.items.length, `duplicate ids in ${set.id}`);
    for (const item of set.items) {
      assert.ok(item.text.trim().length > 0, `${set.id}/${item.id} empty`);
      assert.ok(Number.isInteger(item.count) && item.count >= 1, `${set.id}/${item.id} count`);
    }
  }
  const extra = ['sleep', 'wakeUp', 'daily', 'hardship', 'beforeSalam', 'virtue'];
  for (const id of extra) {
    const set = AZKAR_SETS.find((entry) => entry.id === id);
    assert.ok(set && set.items.every((item) => item.source), `${id} items need a source`);
  }
});

import { friendlyError } from '../src/features/errors/friendly-error.ts';

test('technical errors become plain Arabic', () => {
  assert.match(friendlyError(new Error('fetch failed'), 'فشل'), /الإنترنت/);
  assert.match(friendlyError(new TypeError('Network request failed'), 'فشل'), /الإنترنت/);
  assert.equal(friendlyError(new Error('Bookmarks require a valid surah'), 'تعذر الحفظ.'), 'تعذر الحفظ.');
  assert.equal(friendlyError(new Error('لا يتوفر تسجيل للسورة.'), 'فشل'), 'لا يتوفر تسجيل للسورة.');
  assert.doesNotMatch(friendlyError(new Error('Quran.com API returned HTTP 500.'), 'فشل'), /HTTP/);
});

test('multi khatma: legacy migration shape, range check, mark and undo', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  const juz1 = k.startKhatma('2026-01-01', 10, { startPage: 1, endPage: 21, kind: 'review' });
  const full = k.startKhatma('2026-01-01', 30, { kind: 'memorization' });
  let list = k.addKhatmaToList(k.EMPTY_KHATMA_LIST, juz1);
  list = k.addKhatmaToList(list, full);
  assert.equal(list.items.length, 2);
  assert.equal(k.khatmaRangeHasPage(juz1, 21), true);
  assert.equal(k.khatmaRangeHasPage(juz1, 22), false);
  assert.equal(k.khatmaRangeHasPage(full, 300), true);
  const id = list.items[1].id;
  const result = k.markReached(full, 10, '2026-01-02');
  assert.equal(result.kind, 'advanced');
  list = k.replaceKhatmaInList(list, id, result.khatma, full);
  const round = k.parseKhatmaList(k.serializeKhatmaList(list));
  assert.equal(round.items[1].khatma.done, 10);
  assert.equal(round.items[1].undo.done, 0);
  const undone = k.undoKhatmaMark(round, id);
  assert.equal(undone.items[1].khatma.done, 0);
  assert.equal(undone.items[1].undo, undefined);
  assert.equal(undone.items[0].khatma.done, 0);
  for (let i = 0; i < 6; i += 1) list = k.addKhatmaToList(list, juz1);
  assert.equal(list.items.length, k.MAX_KHATMAS);
});

test('reverse khatma: surahs go down, ayahs inside a surah go forward', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  const r = k.startKhatma('2026-01-01', 30, { kind: 'memorization', startPage: surahEndPage(41), endPage: 1, reverse: true });
  assert.equal(k.khatmaTotal(r), 482);
  const seq = k.reverseSequence(r.startPage, r.endPage);
  // starts at Fussilat 41:1, ends at Al-Fatiha 1:7, surah 41 then 40 then 39
  assert.deepEqual(k.ayahPosition({ surahNumber: 41, ayahNumber: 1 }).page, 477);
  assert.equal(seq.ids[0], 4219);
  assert.equal(seq.ids.at(-1), 7);
  assert.equal(seq.ids[1], 4220);
  assert.equal(seq.cum.at(-1), 482);
  assert.equal(seq.ids.length, 4272);
  assert.equal(k.khatmaStatus(r, '2026-01-01').nextPage, 477);
  assert.equal(k.khatmaStatus(r, '2026-01-01').perDay, 17);
  // A page-only mark means nothing here: it needs an ayah. An ayah outside the range is refused.
  assert.equal(k.markReached(r, 477, '2026-01-01').reason, 'needs-ayah');
  assert.equal(k.markReached(r, 483, '2026-01-01', { surahNumber: 42, ayahNumber: 1 }).reason, 'outside');
  // finishing Fussilat (54 ayahs) is about 6 pages; the next ayah is 40:1
  const a = k.markReached(r, 477, '2026-01-01', { surahNumber: 41, ayahNumber: 54 });
  assert.equal(a.kind, 'advanced');
  assert.ok(a.khatma.done > 5.5 && a.khatma.done < 6.5);
  const sa = k.khatmaStatus(a.khatma, '2026-01-01');
  assert.equal(sa.reachedPage, 482);
  assert.equal(sa.nextPage, 467);
  assert.equal(k.khatmaCoversPage(a.khatma, 480), true);
  assert.equal(k.khatmaCoversPage(a.khatma, 470), false);
  // Ghafir (40) from its first ayah: counts forward, an earlier ayah or the same one changes nothing
  const b = k.markReached(a.khatma, 467, '2026-01-01', { surahNumber: 40, ayahNumber: 20 });
  assert.equal(b.kind, 'advanced');
  assert.ok(b.khatma.done > a.khatma.done);
  assert.equal(k.markReached(b.khatma, 467, '2026-01-01', { surahNumber: 40, ayahNumber: 20 }).reason, 'same');
  assert.equal(k.markReached(b.khatma, 467, '2026-01-01', { surahNumber: 40, ayahNumber: 5 }).reason, 'earlier');
  assert.equal(k.markReached(b.khatma, 477, '2026-01-01', { surahNumber: 41, ayahNumber: 3 }).reason, 'earlier');
  // undo goes back exactly
  let list = k.addKhatmaToList(k.EMPTY_KHATMA_LIST, r);
  const id = list.items[0].id;
  list = k.replaceKhatmaInList(list, id, a.khatma, r);
  assert.equal(k.undoKhatmaMark(list, id).items[0].khatma.done, 0);
  // the page range check stays by page
  assert.equal(k.khatmaRangeHasPage(r, 482), true);
  assert.equal(k.khatmaRangeHasPage(r, 483), false);
  // save/load and restart keep the direction
  const back = k.parseKhatma(k.serializeKhatma(b.khatma));
  assert.equal(back.reverse, true);
  assert.equal(back.done, b.khatma.done);
  assert.equal(k.restartKhatma(back, '2026-02-01').reverse, true);
  // an older reverse khatma (page counts) loads and keeps its amount
  const old = k.parseKhatma(JSON.stringify({ startDate: '2026-01-01', targetDays: 10, startPage: 482, endPage: 1, reverse: true, done: 11 }));
  assert.equal(old.done, 11);
  // whole mushaf reversed: 114 down to 1, 604 pages, ends at 1:7
  const full = k.startKhatma('2026-01-01', 30, { startPage: 604, endPage: 1, reverse: true });
  assert.equal(k.khatmaTotal(full), 604);
  const fs = k.reverseSequence(604, 1);
  assert.equal(fs.ids.length, 6236);
  assert.equal(fs.ids[0], 6231); // 114:1
  assert.equal(fs.ids.at(-1), 7);
  // a juz: Juz 30 (pages 582-604) is 78 to 114 in descending surah order, whole surahs
  const juz30 = k.reverseSequence(604, 582);
  assert.equal(juz30.ids.length, 564);
  assert.equal(juz30.total, 23);
  // a range that cuts a surah in the middle: pages 186..177 start inside surah 8 (ends 186) and stop at its start
  const cut = k.reverseSequence(176, 151);
  assert.ok(cut.ids.length > 0);
  // two surahs sharing a page: 9 ends on 187 where 10 starts; the range that ends at surah 9 leaves 10 out
  const nine = k.reverseSequence(surahEndPage(9), surahStartPage(9));
  assert.equal(nine.ids[0], 1 + 0 + [7, 286, 200, 176, 120, 165, 206, 75].reduce((a, b) => a + b, 0));
  assert.equal(nine.ids.length, 129);
  // forward khatmas are unchanged
  assert.equal(k.pageToDone(5, 7), 3);
  assert.equal(k.doneToPage(5, 3), 7);
});

test('khatma surah page tables match the surah data file', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  assert.deepEqual([...k.KHATMA_SURAH_PAGES.first], [...SURAH_START_PAGES]);
  for (let s = 1; s <= 114; s += 1) {
    assert.equal(k.KHATMA_SURAH_PAGES.last[s - 1], surahEndPage(s));
  }
});

test('adhan photo groups: defaults, per-prayer images, reorder, add/remove, migration', async () => {
  const g = await import('../src/features/prayer/services/adhan-image-groups.ts');
  const all = [...g.defaultImageGroups().imageGroups.flatMap((x) => x.images)];
  let s = g.defaultImageGroups();
  assert.deepEqual(g.imageIdsForPrayer(s, 'fajr', all).slice(0, 2), ['user_01', 'user_03']);
  assert.equal(g.imageIdsForPrayer(s, 'asr', all)[0], 'user_02');
  assert.equal(g.imageIdsForPrayer(s, null, all)[0], 'user_01');
  s = g.moveImage(s, 'night', 'user_03', -1);
  assert.deepEqual(g.imageIdsForPrayer(s, 'isha', all).slice(0, 2), ['user_03', 'user_01']);
  assert.deepEqual(g.moveImage(s, 'night', 'user_03', -1).imageGroups[0].images, s.imageGroups[0].images);
  s = g.assignPrayer(s, 'day', 'fajr');
  assert.equal(g.groupOfPrayer(s, 'fajr'), 'day');
  // a group never goes empty
  let one = { ...s, imageGroups: [{ id: 'a', name: 'a', images: ['x'] }], prayerGroup: {} };
  assert.deepEqual(g.toggleImage(one, 'a', 'x').imageGroups[0].images, ['x']);
  assert.deepEqual(g.toggleImage(one, 'a', 'y').imageGroups[0].images, ['x', 'y']);
  // new group copies the photos; removing moves its prayers to the first group
  const added = g.addGroup(s, 'night', 5);
  assert.equal(added.imageGroups.length, 3);
  const withPrayer = g.assignPrayer(added, added.imageGroups[2].id, 'dhuhr');
  assert.equal(g.groupOfPrayer(g.removeGroup(withPrayer, added.imageGroups[2].id), 'dhuhr'), 'night');
  assert.equal(g.removeGroup(one, 'a').imageGroups.length, 1);
  // old settings (hidden photos, no groups) migrate: hidden photos stay out
  const migrated = g.parseImageGroups({ hiddenImages: ['user_01', 'haram'] }, all);
  assert.equal(migrated.imageGroups[0].images.includes('user_01'), false);
  assert.equal(migrated.imageGroups[1].images.includes('haram'), false);
  assert.equal(migrated.prayerGroup.fajr, 'night');
  // saved groups: unknown ids dropped, junk falls back to defaults
  const kept = g.parseImageGroups({ imageGroups: [{ id: 'n', name: 'N', images: ['user_05', 'nope'] }], prayerGroup: { fajr: 'n', asr: 'zzz' } }, all);
  assert.deepEqual(kept.imageGroups[0].images, ['user_05']);
  assert.equal(kept.prayerGroup.fajr, 'n');
  assert.equal(kept.prayerGroup.asr, undefined);
  assert.equal(g.parseImageGroups({ imageGroups: [] }, all).imageGroups.length, 2);
});

test('no day limit, a share under one page, and marking by ayah', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  // plans longer than a year
  const long = k.startKhatma('2026-01-01', 2000, { kind: 'memorization' });
  assert.equal(long.targetDays, 2000);
  assert.equal(k.startKhatma('2026-01-01', 99999999).targetDays, k.MAX_TARGET_DAYS);
  const st = k.khatmaStatus(long, '2026-01-01');
  assert.equal(st.perDay, 0.4); // 604 / 2000 = 0.302 -> 0.4 rounded up to a tenth
  assert.ok(st.perDay < 1 && st.todayLeft > 0);
  // ayah positions
  assert.deepEqual(k.ayahPosition({ surahNumber: 1, ayahNumber: 7 }), { page: 1, fraction: 1 });
  const baqara = k.ayahPosition({ surahNumber: 2, ayahNumber: 1 });
  assert.equal(baqara.page, 2);
  assert.ok(baqara.fraction > 0 && baqara.fraction < 0.5);
  assert.equal(k.ayahPosition({ surahNumber: 114, ayahNumber: 6 }).page, 604);
  assert.equal(k.ayahPosition({ surahNumber: 2, ayahNumber: 287 }), null);
  assert.equal(k.ayahPosition({ surahNumber: 115, ayahNumber: 1 }), null);
  // marking an ayah in the middle of page 2 counts part of the page
  const mid = k.markReached(long, 2, '2026-01-01', { surahNumber: 2, ayahNumber: 3 });
  assert.equal(mid.kind, 'advanced');
  assert.ok(mid.khatma.done > 1 && mid.khatma.done < 2);
  const ms = k.khatmaStatus(mid.khatma, '2026-01-01');
  assert.equal(ms.reachedPage, 2);
  assert.equal(ms.nextPage, 2);
  assert.ok(ms.todayDone > 0 && ms.todayDone < 2);
  // the same ayah again does nothing, an earlier ayah does nothing, a later one moves on
  assert.equal(k.markReached(mid.khatma, 2, '2026-01-01', { surahNumber: 2, ayahNumber: 3 }).reason, 'same');
  assert.equal(k.markReached(mid.khatma, 2, '2026-01-01', { surahNumber: 2, ayahNumber: 1 }).reason, 'earlier');
  const later = k.markReached(mid.khatma, 2, '2026-01-01', { surahNumber: 2, ayahNumber: 5 });
  assert.equal(later.kind, 'advanced');
  assert.ok(later.khatma.done > mid.khatma.done);
  // last ayah of the page = the whole page, no ayah = the whole page (as before)
  assert.equal(k.markReached(long, 1, '2026-01-01', { surahNumber: 1, ayahNumber: 7 }).khatma.done, 1);
  assert.equal(k.markReached(long, 5, '2026-01-01').khatma.done, 5);
  // an ayah that belongs to another page than the one shown counts the whole shown page
  assert.equal(k.markReached(long, 5, '2026-01-01', { surahNumber: 1, ayahNumber: 1 }).khatma.done, 5);
  // a part of a page survives save and load, and old whole numbers still load
  const back = k.parseKhatma(k.serializeKhatma(mid.khatma));
  assert.equal(back.done, mid.khatma.done);
  assert.equal(k.parseKhatma(JSON.stringify({ startDate: '2026-01-01', targetDays: 30, done: 12 })).done, 12);
  // undo of an ayah mark goes back to the exact earlier value
  let list = k.addKhatmaToList(k.EMPTY_KHATMA_LIST, long);
  const id = list.items[0].id;
  list = k.replaceKhatmaInList(list, id, mid.khatma, long);
  assert.equal(k.undoKhatmaMark(list, id).items[0].khatma.done, 0);
  // a daily share of a page or more is still a whole number of pages
  assert.equal(k.khatmaStatus(k.startKhatma('2026-01-01', 30), '2026-01-01').perDay, 21);
  assert.equal(k.khatmaStatus(k.startKhatma('2026-01-01', 365), '2026-01-01').perDay, 2);
});

test('a daily share under a page is shown as ayahs, never rounded up to a page', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  assert.equal(k.ayahsForPages(21 / 60), 4); // 0.35 page is about 4 ayahs
  assert.equal(k.ayahsForPages(0.001), 1);
  assert.equal(k.ayahsForPages(0.5), 5);
});

test('hasanat: letters per ayah, ten per letter, Instagram-style counts', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  // whole mushaf: about 334 thousand letters
  const full = k.startKhatma('2026-01-01', 30, { done: 604 });
  const letters = k.khatmaLetters(full);
  assert.ok(letters > 320_000 && letters < 345_000, String(letters));
  assert.equal(k.khatmaHasanat(full), letters * 10);
  // nothing read, nothing counted; page 1 only is the Fatiha (about 140 letters)
  assert.equal(k.khatmaLetters(k.startKhatma('2026-01-01', 30)), 0);
  const first = k.khatmaLetters(k.startKhatma('2026-01-01', 30, { done: 1 }));
  assert.ok(first > 120 && first < 160, String(first));
  // part of a page counts part of its letters; more done never means fewer letters
  const part = k.markReached(k.startKhatma('2026-01-01', 30), 2, '2026-01-01', { surahNumber: 2, ayahNumber: 3 }).khatma;
  const a = k.khatmaLetters(part);
  assert.ok(a > first && a < k.khatmaLetters(k.startKhatma('2026-01-01', 30, { done: 2 })));
  // a khatma that starts mid-mushaf counts from its own start
  assert.ok(k.khatmaLetters(k.startKhatma('2026-01-01', 30, { startPage: 604, endPage: 1, done: 2 })) > 0);
  // reverse khatma: Fussilat finished = the letters of surah 41 and nothing else
  const rev = k.startKhatma('2026-01-01', 30, { startPage: 482, endPage: 1, reverse: true });
  const done41 = k.markReached(rev, 477, '2026-01-01', { surahNumber: 41, ayahNumber: 54 }).khatma;
  const l41 = k.khatmaLetters(done41);
  assert.ok(l41 > 3000 && l41 < 4500, String(l41));
  // counts
  assert.deepEqual(k.abbreviateCount(850), { value: 850, unit: '' });
  assert.deepEqual(k.abbreviateCount(2000), { value: 2, unit: 'ألف' });
  assert.deepEqual(k.abbreviateCount(2599), { value: 2.5, unit: 'ألف' });
  assert.deepEqual(k.abbreviateCount(10_000), { value: 10, unit: 'ألف' });
  assert.deepEqual(k.abbreviateCount(900_000), { value: 900, unit: 'ألف' });
  assert.deepEqual(k.abbreviateCount(999_999), { value: 999, unit: 'ألف' });
  assert.deepEqual(k.abbreviateCount(1_000_000), { value: 1, unit: 'مليون' });
  assert.deepEqual(k.abbreviateCount(1_670_000), { value: 1.6, unit: 'مليون' });
  assert.deepEqual(k.abbreviateCount(12_300_000), { value: 12, unit: 'مليون' });
});

test('fraction words for a part of a page', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  assert.equal(k.fractionWord(0.35), 'ثلث');
  assert.equal(k.fractionWord(0.3), 'ثلث');
  assert.equal(k.fractionWord(0.5), 'نص');
  assert.equal(k.fractionWord(0.2), null);
  assert.equal(k.fractionWord(0.43), null);
});

test('odometer columns: a separator every three digits, low columns roll the most', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  const cols = k.odometerColumns(1_669_100);
  assert.equal(cols.filter((c) => c.kind === 'digit').length, 7);
  assert.equal(cols.filter((c) => c.kind === 'separator').length, 2);
  const digits = cols.filter((c) => c.kind === 'digit');
  assert.deepEqual(digits.map((c) => c.digit), [1, 6, 6, 9, 1, 0, 0]);
  // every column stops on its digit
  assert.ok(digits.every((c) => c.steps % 10 === c.digit));
  // the units column rolls more than the leading one
  assert.ok(digits.at(-1).steps > digits[0].steps);
  assert.equal(digits[0].steps, 1);
  assert.equal(k.odometerColumns(0).length, 1);
  assert.equal(k.odometerColumns(850).filter((c) => c.kind === 'separator').length, 0);
});

test('portion laps: second and third portions fill outer rings', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  assert.deepEqual(k.portionLaps(0, 4), { completed: 0, partial: 0 });
  assert.deepEqual(k.portionLaps(2, 4), { completed: 0, partial: 0.5 });
  assert.deepEqual(k.portionLaps(4, 4), { completed: 1, partial: 0 });
  const two = k.portionLaps(6, 4);
  assert.equal(two.completed, 1);
  assert.equal(two.partial, 0.5);
  assert.equal(k.portionLaps(8, 4).completed, 2);
  assert.equal(k.portionLaps(5, 0).completed, 0);
  assert.equal(k.portionsDoneText(1), null);
  assert.equal(k.portionsDoneText(2), 'تم إنهاء وردين');
  assert.equal(k.portionsDoneText(3), 'تم إنهاء ٣ أوراد');
});

test('daysForPortion: pages or ayahs a day give the days, rounded up', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  assert.equal(k.daysForPortion(604, 20, 'pages'), 31);
  assert.equal(k.daysForPortion(604, 604, 'pages'), 1);
  assert.equal(k.daysForPortion(604, 0.5, 'pages'), 1208);
  assert.equal(k.daysForPortion(604, 10, 'ayahs'), Math.ceil((604 * k.AYAHS_PER_PAGE) / 10 - 1e-6));
  assert.equal(k.daysForPortion(604, 0, 'pages'), null);
  assert.equal(k.daysForPortion(0, 5, 'pages'), null);
  assert.equal(k.daysForPortion(604, 0.001, 'pages'), k.MAX_TARGET_DAYS);
});

test('fixed daily portion: 20 pages a day on 21 pages gives 20 then 1', async () => {
  const k = await import('../src/features/khatma/services/khatma.ts');
  let kh = k.startKhatma('2026-01-01', 2, { startPage: 1, endPage: 21, portion: 20 });
  assert.equal(k.khatmaStatus(kh, '2026-01-01').perDay, 20);
  assert.equal(k.parseKhatma(k.serializeKhatma(kh)).portion, 20);
  kh = { ...kh, done: 20, todayBase: 0 };
  assert.equal(k.khatmaStatus(kh, '2026-01-02').perDay, 1);
  assert.equal(k.khatmaStatus(kh, '2026-01-02').behindBy, 0);
  // without a portion the share is spread evenly (11 a day)
  const even = k.startKhatma('2026-01-01', 2, { startPage: 1, endPage: 21 });
  assert.equal(k.khatmaStatus(even, '2026-01-01').perDay, 11);
  assert.equal(k.restartKhatma(kh, '2026-02-01').portion, 20);
});
