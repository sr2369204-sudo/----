import { Ionicons } from '@expo/vector-icons';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { friendlyError } from '@/features/errors/friendly-error';
import type { RecitationScope } from '@/features/reader/services/recitation-queue';
import { toArabicNumberString } from '@/features/reader/services/mushaf-page-markup';
import { useTheme } from '@/hooks/use-theme';

import {
  createAligner,
  expectedWords,
  feedAligner,
  isWordJudged,
  isWordWrong,
  lettersOfText,
  lettersOfUnits,
  mapWords,
  heardPath,
  heardWords,
  wordReviewsFor,
  type Aligner,
  type LiveToken,
} from '../feedback/live-compare';
import { analyzeTakeAsync, flaggedSites } from '../feedback/engine';
import type { QuranLabWordReview } from '../feedback/recitation-review';
import { createSessionGate } from '../feedback/scheduling';
import {
  cancelQuranLabTake,
  finishQuranLabTake,
  observeQuranLabChunks,
  observeQuranLabEvents,
  prefetchQuranLabModel,
  quranLabCalibration,
  quranLabReferenceUnits,
  reportQuranLabChecks,
  reportQuranLabRecited,
  startQuranLabTake,
} from '../services/quranlab-native';

type Props = {
  scope: RecitationScope;
  /** The words of the scope, in order, one flat list across its ayat. */
  ayahWords: string[] | null;
  /** How many words each ayah of the scope has, in order. */
  ayahWordCounts: number[] | null;
  /** Clears the previous take's marks before a new one starts. */
  onHide: () => void;
  onReveal: () => void;
  /** How far the recitation has reached, in words of the flat list. */
  onProgress?: (word: number | null) => void;
  /** Reports whether the take is running, so the floating control can follow. */
  onRunningChange?: (running: boolean, stop?: () => void) => void;
  /** Publishes one ayah's word reviews so the reader can paint its words. */
  onAyahFeedback?: (ayahNumber: number, reviews: QuranLabWordReview[]) => void;
};

type Phase = 'idle' | 'starting' | 'listening';

/** The known ayah range of a scope, when the reader picked one. */
function scopeRange(scope: RecitationScope): { surah: number; from: number; to: number } | null {
  if (scope.type === 'ayah') {
    return { surah: scope.surahNumber, from: scope.ayahNumber, to: scope.ayahNumber };
  }
  if (scope.type === 'ayahRange') {
    return { surah: scope.surahNumber, from: scope.fromAyah, to: scope.toAyah };
  }
  return null;
}

/** How long a take may take to open before the screen stops waiting. */
const START_TIMEOUT_MS = 20000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

/**
 * One compact readout of a take, small enough to read in a screenshot and to
 * copy by hand: the page's word list and the reference's, the word boundaries
 * the model sent, and where every verdict landed. It carries no audio and it
 * leaves the device only when the reader copies it.
 */
function diagnosticLines(input: {
  pageCounts: number[] | null;
  refCounts: number[] | null;
  map: number[] | null;
  heard: number[][];
  expected: string[] | null;
  pageLetters: string[] | null;
  judged: { index: number; page: number; wrong: boolean }[];
  settled: number;
  tokens: number;
}): string {
  const sum = (values: number[] | null): number =>
    values ? values.reduce((total, value) => total + value, 0) : 0;
  const list = (values: number[] | null): string =>
    values && values.length > 0 ? values.join(',') : '?';
  const shifted = input.map ? input.map.some((value, index) => value !== index) : false;
  const lines = [
    `p${sum(input.pageCounts)}[${list(input.pageCounts)}] r${sum(input.refCounts)}[${list(input.refCounts)}] m${shifted ? (input.map?.join(',') ?? '?') : '='}`,
    `h${input.heard.length}:${input.heard.map((word) => lettersOfUnits(word)).join('|')}`,
    `v:${input.judged.map((word) => `${word.index}${word.wrong ? '-' : '+'}${word.page}`).join(' ')}`,
    `n:${input.settled}/${input.tokens}`,
  ];
  if (input.expected && input.pageLetters) {
    lines.push(`rL:${input.expected.join('|')}`, `pL:${input.pageLetters.join('|')}`);
  }
  return lines.join('\n');
}

/**
 * One continuous take for the whole scope.
 *
 * There are no ayah steps and no silences: he presses start and recites the page
 * in his own flow. While he recites, the words of the page are only revealed as
 * his voice reaches them; nothing is coloured, because a live colour would be a
 * judgement and the model's thresholds were fitted on whole takes. When he stops,
 * the take's heads are read once by the feedback engine (`feedback/engine`), and
 * the words it flags are tinted from that result alone.
 */
export function QuranLabTake({
  scope,
  ayahWords,
  ayahWordCounts,
  onHide,
  onReveal,
  onProgress,
  onRunningChange,
  onAyahFeedback,
}: Props) {
  const colors = useTheme();
  const [phase, setPhase] = useState<Phase>('idle');
  const [busy, setBusy] = useState(false);
  const [heardCount, setHeardCount] = useState(0);
  const [markedCount, setMarkedCount] = useState(0);
  const [settledCount, setSettledCount] = useState(0);
  const [soundCount, setSoundCount] = useState(0);
  const [refReady, setRefReady] = useState(false);
  const [heardText, setHeardText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [modelPct, setModelPct] = useState<number | null>(null);
  const [diag, setDiag] = useState('');

  const phaseRef = useRef<Phase>('idle');
  const gateRef = useRef(createSessionGate());
  const runIdRef = useRef(0);
  const onProgressRef = useRef(onProgress);
  const onRunningChangeRef = useRef(onRunningChange);
  const onAyahFeedbackRef = useRef(onAyahFeedback);
  useEffect(() => {
    onProgressRef.current = onProgress;
    onRunningChangeRef.current = onRunningChange;
    onAyahFeedbackRef.current = onAyahFeedback;
  });

  const range = scopeRange(scope);
  const wordCount = ayahWords?.length ?? 0;

  // The scope's words, split per ayah, so a flat index can be painted on the
  // right ayah of the page.
  const slices = useMemo(() => {
    if (!ayahWordCounts || ayahWordCounts.length === 0) {
      return null;
    }
    let start = 0;
    return ayahWordCounts.map((count, index) => {
      const slice = { ayahNumber: index + 1, start, count };
      start += count;
      return slice;
    });
  }, [ayahWordCounts]);

  // The expected units of the whole scope, and the aligner built from them.
  const refUnitsRef = useRef<number[] | null>(null);
  const refCountsRef = useRef<number[] | null>(null);
  const refAyahsRef = useRef<number[][] | null>(null);
  /** The page word of every reference word of the scope. */
  const pageMapRef = useRef<number[] | null>(null);
  const alignerRef = useRef<Aligner | null>(null);
  const tokensRef = useRef<LiveToken[] | null>(null);
  const settledRef = useRef(0);
  const heardWordsRef = useRef(0);
  const progressRef = useRef(0);
  const stallRef = useRef(0);
  const lastSettledRef = useRef(-1);

  const canAnalyze = !!range && wordCount > 0 && !!slices;

  // The model is fetched while he is choosing the scope, so the first start
  // does not wait for it.
  useEffect(() => {
    let live = true;
    void prefetchQuranLabModel((done, total) => {
      if (!live || !Number.isFinite(done) || !Number.isFinite(total) || total <= 0) {
        return;
      }
      setModelPct(Math.min(100, Math.round((done / total) * 100)));
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // The reference words of the whole scope, fetched in the background: every
  // ayah of the range, in order, joined into one flat list. The load belongs to
  // the scope, not to a take: starting a take must not cancel it.
  const refGenRef = useRef(0);
  useEffect(() => {
    refUnitsRef.current = null;
    alignerRef.current = null;
    if (!range) {
      return;
    }
    const surah = range.surah;
    const from = range.from;
    const to = range.to;
    refGenRef.current += 1;
    const gen = refGenRef.current;
    const load = async () => {
      const all: number[] = [];
      const counts: number[] = [];
      const perAyah: number[][] = [];
      for (let ayah = from; ayah <= to; ayah += 1) {
        const units = await quranLabReferenceUnits(surah, ayah);
        if (gen !== refGenRef.current) {
          return;
        }
        if (ayah === from) {
          setRefReady(false);
        }
        if (!units?.length) {
          return;
        }
        // The reference carries the word boundary between words, so the words
        // of the scope come from it and never from the heard stream.
        all.push(...units);
        perAyah.push(units);
        counts.push(expectedWords(units).length);
      }
      if (gen !== refGenRef.current) {
        return;
      }
      refUnitsRef.current = all;
      refCountsRef.current = counts;
      refAyahsRef.current = perAyah;
      alignerRef.current = createAligner(all, counts);
      setRefReady(alignerRef.current !== null);
    };
    void load().catch(() => undefined);
    return () => {
      refGenRef.current += 1;
    };
  }, [range?.surah, range?.from, range?.to]);

  // The page's words and the reference's words are not always the same list: a
  // pause mark or a sajdah sign counts as a word on the page. Every reference
  // word is given the page word it belongs to, so a mark never lands on its
  // neighbour.
  useEffect(() => {
    const perAyah = refAyahsRef.current;
    const counts = refCountsRef.current;
    if (!perAyah || !counts || !ayahWords || !ayahWordCounts) {
      pageMapRef.current = null;
      return;
    }
    const flat: number[] = [];
    let pageStart = 0;
    for (let a = 0; a < perAyah.length; a += 1) {
      const pageCount = ayahWordCounts[a] ?? 0;
      const pageWords = ayahWords.slice(pageStart, pageStart + pageCount).map(lettersOfText);
      const expected = expectedWords(perAyah[a]).map(lettersOfUnits);
      const mapped = mapWords(expected, pageWords);
      for (const index of mapped) flat.push(index < 0 ? -1 : pageStart + index);
      pageStart += pageCount;
    }
    pageMapRef.current = flat.length > 0 ? flat : null;
  }, [ayahWords, ayahWordCounts, refReady]);

  /**
   * The take is over: the heads of the whole take are read once, by the engine
   * of `feedback/engine`, and the words it flags are the only ones tinted. A
   * flag is turned into a word verdict from the letters alone (`cons_sub`,
   * `cons_del`); vowels, lengthening, qalqalah and shadda are not shown.
   */
  async function analyze(): Promise<void> {
    const startedAt = Date.now();
    const take = await finishQuranLabTake().catch(() => null);
    if (!take || !take.heads || Object.keys(take.heads).length === 0) {
      setNote('لم يُرجع النموذج تحليل التسميع، لذلك لا تُلوّن الكلمات. أعِد التسميع.');
      return;
    }
    const units = refUnitsRef.current;
    if (!units || units.length === 0) {
      setNote('نصّ الآيات غير متاح للتحليل الآن، لذلك لا تُلوّن الكلمات.');
      return;
    }
    const calibration = await quranLabCalibration().catch(() => null);
    if (!calibration || !calibration.json) {
      setNote('هذا النموذج بلا معايرة على الجهاز، فلا يُحكم على التسميع: يُعرض ما سمعه فقط.');
      return;
    }
    const result = await analyzeTakeAsync({
      heads: take.heads,
      calibrationJson: calibration.json,
      context: calibration.defaultContext,
      units,
    }).catch(() => null);
    if (!result) {
      setNote('تعذّر تحليل التسميع. أعِد المحاولة.');
      return;
    }
    const elapsed = Date.now() - startedAt;
    const flags = flaggedSites(result, 'strict');
    const letterFlags = flags.filter(
      (flag) => flag.siteClass === 'cons_sub' || flag.siteClass === 'cons_del',
    );
    // One verdict per word: the first letter flag on it decides its reason.
    const wrongWords = new Map<number, string>();
    for (const flag of letterFlags) {
      const word = result.pathWord[flag.index];
      if (typeof word !== 'number' || word < 0 || wrongWords.has(word)) continue;
      wrongWords.set(
        word,
        flag.siteClass === 'cons_del' ? 'حرف ناقص في هذه الكلمة' : 'حرف مختلف في هذه الكلمة',
      );
    }
    reportQuranLabChecks('cons_sub', result.sites.length, flags.filter((f) => f.siteClass === 'cons_sub').length);
    reportQuranLabChecks('cons_del', result.sites.length, flags.filter((f) => f.siteClass === 'cons_del').length);
    paintFromWords(wrongWords);
    setMarkedCount(wrongWords.size);
    setNote(
      wrongWords.size > 0
        ? 'انتهى التحليل. الكلمات المعلّمة بالأحمر كلمة مختلفة أو حرف ناقص فيها. لا يُفحص المدّ ولا الغنّة ولا القلقلة في هذا الإصدار.'
        : 'انتهى التحليل: لم يجد الفحص خطأً في الحروف. لا يُفحص المدّ ولا الغنّة ولا القلقلة في هذا الإصدار.',
    );
    setDiag(
      (previous) =>
        `${previous}\ne:${elapsed}ms w${wrongWords.size}/${result.words.length || '?'} s${result.sites.length} c${calibration.sha256.slice(0, 8)}`,
    );
  }

  /** Tints the words he reached: flagged from the engine, the rest plain. */
  function paintFromWords(wrongWords: Map<number, string>): void {
    const current = slices;
    if (!current) {
      return;
    }
    const map = pageMapRef.current;
    const reached = heardWordsRef.current;
    const perAyah = new Map<number, { index: number; flagged: boolean; reasons: string[] }[]>();
    for (let word = 0; word < reached; word += 1) {
      const pageWord = map && word < map.length ? map[word] : word;
      if (pageWord < 0) continue;
      const slice = current.find((s) => pageWord >= s.start && pageWord < s.start + s.count);
      if (!slice) continue;
      const reason = wrongWords.get(word);
      const list = perAyah.get(slice.ayahNumber) ?? [];
      list.push({
        index: pageWord - slice.start,
        flagged: reason !== undefined,
        reasons: reason !== undefined ? [reason] : [],
      });
      perAyah.set(slice.ayahNumber, list);
    }
    for (const [ayahNumber, reviews] of perAyah) {
      onAyahFeedbackRef.current?.(ayahNumber, reviews);
    }
  }

  useEffect(() => {
    const offChunks = observeQuranLabChunks((chunk) => {
      if (phaseRef.current !== 'listening' || !gateRef.current.isLive()) {
        return;
      }
      // Parsing the token list is the only cost here, so it is done only when
      // the take has moved on. The settled token count is the field every build
      // of the native module sends; `wordCount` only exists in newer ones, so it
      // can never be the key here.
      const settledNow = Number.isInteger(chunk.settled)
        ? chunk.settled
        : typeof chunk.tokens === 'string'
          ? chunk.tokens.length
          : -1;
      if (settledNow === lastSettledRef.current) {
        return;
      }
      lastSettledRef.current = settledNow;
      let tokens: LiveToken[] | null = null;
      try {
        const parsed = typeof chunk.tokens === 'string' ? JSON.parse(chunk.tokens) : null;
        tokens = Array.isArray(parsed) ? (parsed as LiveToken[]) : null;
      } catch {
        tokens = null;
      }
      if (!tokens) {
        return;
      }
      tokensRef.current = tokens;
      // What the model itself says it heard, as it hears it.
      if (typeof chunk.text === 'string' && chunk.text !== '') {
        setHeardText(chunk.text);
      }
      settledRef.current = Number.isInteger(chunk.settled) ? chunk.settled : 0;
      setSettledCount(settledRef.current);
      // The settled sounds, consonants only: what the comparison reads. The
      // decoded stream has no word boundary in it, so words come from the
      // reference and the sounds are lined up against it.
      const sounds = heardPath(tokens, settledRef.current);
      if (!sounds) {
        return;
      }
      setSoundCount(sounds.length);
      const aligner = alignerRef.current;
      if (!aligner) {
        return;
      }
      // The sounds only ever grow, so a shorter list than what is already lined
      // up carries nothing new: the place never moves back.
      feedAligner(aligner, sounds);
      const reached = aligner.reached;
      if (reached > heardWordsRef.current) {
        heardWordsRef.current = reached;
        setHeardCount(reached);
        stallRef.current = 0;
      } else {
        stallRef.current += 1;
      }
      // The diagnostic readout: what the two word lists are, where the model
      // put its word boundaries, and where each verdict landed. Nothing here
      // leaves the phone by itself.
      const heardWordList = heardWords(tokens, settledRef.current, false) ?? [];
      const pageMap = pageMapRef.current;
      const judged: { index: number; page: number; wrong: boolean }[] = [];
      for (let word = 0; word < aligner.reached; word += 1) {
        if (!isWordJudged(aligner, word)) continue;
        judged.push({
          index: word,
          page: pageMap && word < pageMap.length ? pageMap[word] : word,
          wrong: isWordWrong(aligner, word),
        });
      }
      const firstRef = refAyahsRef.current?.[0] ?? null;
      const firstPageCount = ayahWordCounts?.[0] ?? 0;
      setDiag(
        diagnosticLines({
          pageCounts: ayahWordCounts ?? null,
          refCounts: refCountsRef.current,
          map: pageMap,
          heard: heardWordList,
          expected: firstRef ? expectedWords(firstRef).map(lettersOfUnits) : null,
          pageLetters: ayahWords ? ayahWords.slice(0, firstPageCount).map(lettersOfText) : null,
          judged,
          settled: settledRef.current,
          tokens: tokens.length,
        }),
      );
      // A word appears only once the place has passed it, and the page is only
      // ever asked to move forward. If the place has not moved for a while the
      // page still moves on by one word, so a take can never leave it blank.
      const map = pageMapRef.current;
      const lastWord = reached - 1;
      const pageLast = map && lastWord >= 0 && lastWord < map.length ? map[lastWord] : lastWord;
      let next = Math.min(pageLast + 1, wordCount);
      if (next <= progressRef.current && stallRef.current >= 6) {
        next = Math.min(progressRef.current + 1, wordCount);
        stallRef.current = 0;
      }
      if (next > progressRef.current) {
        progressRef.current = next;
        onProgressRef.current?.(next);
      }
    });
    const offEvents = observeQuranLabEvents((event) => {
      if (event.type === 'error') {
        const message = friendlyError(
          event.message || event.error || event.fix,
          'تعذّر الاستماع. تحقق من إذن الميكروفون واتصال الإنترنت ثم أعد المحاولة.',
        );
        setNote(message);
        return;
      }
      if (event.type === 'ended' && phaseRef.current === 'listening') {
        // The SDK closed the take by itself. Nothing restarts silently.
        gateRef.current.close();
        phaseRef.current = 'idle';
        setPhase('idle');
        onRunningChangeRef.current?.(false);
        onReveal();
        setNote('انتهى الاستماع من جانب النموذج. اضغط للبدء من جديد.');
      }
    });
    return () => {
      offChunks();
      offEvents();
    };
  }, [wordCount]);

  async function start(): Promise<void> {
    if (!canAnalyze) {
      setNote(
        range
          ? 'نص المقطع غير متاح للمقارنة الآن.'
          : 'اختر آية أو مقطعًا من الآيات لبدء الاستماع.',
      );
      return;
    }
    setBusy(true);
    setNote(null);
    setDiag('');
    runIdRef.current += 1;
    const runId = runIdRef.current;
    heardWordsRef.current = 0;
    progressRef.current = 0;
    stallRef.current = 0;
    lastSettledRef.current = -1;
    tokensRef.current = null;
    settledRef.current = 0;
    setHeardCount(0);
    setMarkedCount(0);
    setSoundCount(0);
    setHeardText('');
    const units = refUnitsRef.current;
    if (units) {
      alignerRef.current = createAligner(units, refCountsRef.current ?? undefined);
      setRefReady(alignerRef.current !== null);
    } else {
      alignerRef.current = null;
    }
    let granted = false;
    try {
      const permission = await requestRecordingPermissionsAsync();
      granted = permission.granted;
    } catch {
      granted = false;
    }
    if (!granted) {
      setBusy(false);
      setNote('لم يتم منح إذن الميكروفون. اسمح به من إعدادات التطبيق ثم أعد المحاولة.');
      return;
    }
    if (runId !== runIdRef.current) {
      return;
    }
    // A tasmi3 take hides the page: a word appears only once the place has
    // passed it, then it is tinted green or red.
    onHide();
    phaseRef.current = 'starting';
    setPhase('starting');
    const sessionId = gateRef.current.begin();
    const started = await withTimeout(startQuranLabTake(), START_TIMEOUT_MS);
    if (runId !== runIdRef.current) {
      return;
    }
    setBusy(false);
    if (started === null) {
      cancelQuranLabTake();
    }
    if (!started || !gateRef.current.open(sessionId)) {
      gateRef.current.close();
      phaseRef.current = 'idle';
      setPhase('idle');
      onRunningChangeRef.current?.(false);
      setNote('تعذّر بدء الاستماع. تحقق من إذن الميكروفون واتصال الإنترنت أو جاهزية النموذج.');
      return;
    }
    phaseRef.current = 'listening';
    setPhase('listening');
    onRunningChangeRef.current?.(true, stop);
  }

  function stop(): void {
    if (phaseRef.current === 'idle') {
      return;
    }
    gateRef.current.close();
    phaseRef.current = 'idle';
    setPhase('idle');
    onRunningChangeRef.current?.(false);
    // The place he reached decides what the page shows; it never decides a
    // colour. The colours come from the engine, below.
    const aligner = alignerRef.current;
    const tokens = tokensRef.current;
    if (aligner && tokens) {
      const sounds = heardPath(tokens, tokens.length);
      if (sounds) {
        feedAligner(aligner, sounds);
      }
      const map = pageMapRef.current;
      const lastWord = aligner.reached - 1;
      const pageLast = map && lastWord >= 0 && lastWord < map.length ? map[lastWord] : lastWord;
      const next = Math.min(pageLast + 1, wordCount);
      if (next > progressRef.current) {
        progressRef.current = next;
        onProgressRef.current?.(next);
      }
    }
    if (range) {
      reportQuranLabRecited(range.surah, range.from, range.to);
    }
    onReveal();
    setNote('انتهى التسميع. جارٍ تحليل الصوت…');
    void analyze();
  }

  // Leaving the screen closes the take.
  useEffect(() => {
    const gate = gateRef.current;
    return () => {
      gate.close();
      runIdRef.current += 1;
      cancelQuranLabTake();
    };
  }, []);

  const running = phase === 'listening';
  const phaseLabel = busy
    ? 'جارٍ تجهيز التسميع…'
    : phase === 'starting'
      ? modelPct !== null && modelPct < 100
        ? `جارٍ تنزيل النموذج ${toArabicNumberString(modelPct)}٪…`
        : 'جارٍ تجهيز الاستماع…'
      : running
        ? heardCount >= 1
          ? `جارٍ الاستماع… سمع ${toArabicNumberString(heardCount)} من ${toArabicNumberString(wordCount)} كلمة`
          : `جارٍ الاستماع… لم يبلغ كلمة بعد (رموز ${toArabicNumberString(settledCount)}، حروف ${toArabicNumberString(soundCount)}، نص ${refReady ? '✓' : '✗'})`
        : 'اضغط لبدء التسميع';

  return (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.text }]}>الاستماع والتحليل (Quran Lab)</Text>
      <View style={[styles.ring, { borderColor: running ? 'rgba(198,40,40,0.32)' : 'rgba(201,151,60,0.38)' }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={running ? 'إيقاف التسميع' : 'بدء التسميع'}
          disabled={busy || (!running && !canAnalyze)}
          onPress={() => void (running ? stop() : start())}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: running ? '#C62828' : colors.primary },
            pressed && styles.pressed,
            (busy || (!running && !canAnalyze)) && styles.disabled,
          ]}>
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Ionicons name={running ? 'stop' : 'mic'} size={30} color="#FFFFFF" />
          )}
        </Pressable>
      </View>
      <Text style={[styles.timer, { color: running ? '#C62828' : colors.textSecondary }]}>
        {phaseLabel}
      </Text>

      {!ayahWords?.length && (
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          نص المقطع غير متاح حاليًا، لذلك لن يبدأ التحليل.
        </Text>
      )}

      {running && (
        <View style={[styles.live, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            {heardCount >= 1
              ? `سمع النموذج ${toArabicNumberString(heardCount)} من ${toArabicNumberString(wordCount)} كلمة.`
              : 'جارٍ الاستماع...'}
          </Text>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            اقرأ الصفحة كاملة كما تحب؛ الأخضر كلمة صحيحة، والأحمر كلمة مختلفة أو لم تُسمع.
          </Text>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            ثبّت النموذج {toArabicNumberString(settledCount)} صوتًا، منها{' '}
            {toArabicNumberString(soundCount)} حرفًا.
          </Text>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            ما سمعه النظام منك حتى الآن:
          </Text>
          <ScrollView
            style={[styles.heardBox, { borderColor: colors.border }]}
            contentContainerStyle={styles.heardInner}
            nestedScrollEnabled>
            <Text
              selectable
              style={[styles.heardText, { color: colors.text }]}
              accessibilityLabel="ما سمعه النظام منك حتى الآن">
              {heardText || 'لم يسمع شيئًا بعد.'}
            </Text>
          </ScrollView>
          {markedCount > 0 && (
            <Text style={[styles.liveLabel, { color: '#C62828' }]}>
              {toArabicNumberString(markedCount)} كلمة بحاجة إلى مراجعة.
            </Text>
          )}
        </View>
      )}

      {diag !== '' && (
        <View style={[styles.diagBox, { borderColor: colors.border }]}>
          <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>
            تشخيص التسميع، انسخه وأرسله كما هو:
          </Text>
          <Text selectable style={[styles.diag, { color: colors.textSecondary }]}>
            {diag}
          </Text>
        </View>
      )}

      {note && (
        <Text accessibilityRole="alert" style={[styles.note, { color: colors.textSecondary }]}>
          {note}
        </Text>
      )}
      <Text style={[styles.disclaimer, { color: colors.textSecondary }]}>
        لا يُحكم على التجويد هنا؛ المقارنة على الكلمة نفسها.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
  title: { fontSize: 13, fontWeight: '800', textAlign: 'right' },
  ring: { alignSelf: 'center', borderWidth: 2, borderRadius: 999, padding: 6 },
  button: { width: 58, height: 58, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.5 },
  timer: { fontSize: 12, textAlign: 'center' },
  live: { borderRadius: 12, padding: 12, gap: 6 },
  liveLabel: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  heardBox: {
    maxHeight: 96,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  heardInner: { paddingVertical: 6 },
  heardText: { fontSize: 13, lineHeight: 22, textAlign: 'right', writingDirection: 'rtl' },
  diagBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 8, gap: 4 },
  diag: { fontSize: 11, lineHeight: 16, textAlign: 'left', writingDirection: 'ltr' },
  note: { fontSize: 12, lineHeight: 20, textAlign: 'center' },
  disclaimer: { fontSize: 10, lineHeight: 16, textAlign: 'center' },
});
