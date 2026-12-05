/**
 * Wires the live microphone to the recitation session.
 *
 * expo-audio's `useAudioStream` hands over PCM buffers while the microphone
 * keeps running - nothing is stopped or restarted to obtain a phrase - and the
 * session cuts phrases out of that stream by listening for the pauses. This hook
 * is the only place that touches the microphone.
 *
 * The model is on the device, so there is no upload and no server. The one thing
 * that can stand between him and a session is the model files not being there
 * yet: that is a state with its own line and its own button, never a silent
 * await.
 */
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  useAudioStream,
} from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getBundledAyahText, getSurahAyahCount } from '@/features/offline-data';

import { buildCorpus, type RecitationCorpus } from './corpus';
import { createRecitationEngine, type RecitationEngine } from './engine';
import { createWorkerEngine } from './worker-engine';
import { createWorkerStream, type WorkerStream } from './worker-stream';
import { createQuranLabStream, type QuranLabStream } from './quranlab-stream';
import { createWindowStream, type WindowStream } from './window-stream';
import { SHORT_PHRASE_POLICY } from './phrase';
import {
  downloadModel,
  loadModelFromDisk,
  modelIsReady,
  type ModelProgress,
} from './model-assets';
import { marksFromUpdate, mergeMarks, statesFrom, type WordMark } from './paint';
import { RecitationSession, type RecitationSnapshot } from './session';
import { toArabicDigits } from './status-line';
import type { RecitationAnchor } from './position';

/**
 * The spike: Tilawa v2 running in a WebView instead of the Worker, so the words
 * come from the phone itself. It is a separate switch because it replaces the
 * engine, not the page: everything the screen draws stays exactly as it is.
 */
export const TILAWA_SPIKE = true;

export type PermissionState = 'unknown' | 'granted' | 'denied';

export type LiveRecitation = {
  snapshot: RecitationSnapshot;
  /** The Tilawa engine in its WebView, when a spike session is running. The
   * screen renders it so the engine has somewhere to run; it draws nothing. */
  spike: { stream: QuranLabStream; surah: number; fromAyah: number; toAyah: number } | null;
  /** The engine page needs its key typed once on this device. */
  keyPrompt: boolean;
  /** The spike's own line: what the engine page is doing, then what it measured.
   * It replaces the phrase-engine line, which has nothing to say here. */
  spikeLine: string | null;
  /** A line the screen must show: why the session did not start, or why nothing
   * is being heard. Null when there is nothing to say. */
  notice: string | null;
  /** Word states for the page: `[surah, ayah, position, wrong]`. */
  states: Array<[number, number, number, number]>;
  /** True while a session is running: the page hides its words. Only the hook
   * sets this, and only a session it started can set it, so the screen can
   * never show a session state the reader did not start. */
  running: boolean;
  /** The snapshot's own listening flag, kept for the session's internal use. */
  listening: boolean;
  permission: PermissionState;
  /** The mushaf index is being built before the first phrase can be placed. */
  preparing: boolean;
  /** The tap landed and the session is being set up: the button spins and
   * cannot be tapped again, and the line says what is happening. */
  starting: boolean;
  /** What the engine is running on, for the readout at the start of a session. */
  readout: string | null;
  /**
   * What the socket is doing and what the server last sent back, verbatim and
   * short. It exists to be photographed: if the text is not Quran the server is
   * not hearing him, and if it is Quran the page has a different problem.
   */
  diag: string | null;
  /** Where the model files are: ready, missing, downloading or failed. */
  model: ModelProgress | null;
  start: () => Promise<void>;
  stop: () => void;
  /** Fetches the model, reporting progress. Safe to call twice. */
  download: () => Promise<void>;
  /** The page on screen, so a phrase that fits two places settles on this one. */
  setAnchor: (anchor: RecitationAnchor | null) => void;
};

const EMPTY_SNAPSHOT: RecitationSnapshot = {
  listening: false,
  working: false,
  phrases: 0,
  transcriptions: 0,
  secondsHeard: 0,
  lastPhraseSeconds: 0,
  lastText: '',
  lastRoundTripMs: 0,
  position: null,
  status: 'searching',
  matched: 0,
  heard: 0,
  differences: 0,
  error: null,
};

export function useLiveRecitation(): LiveRecitation {
  const [snapshot, setSnapshot] = useState<RecitationSnapshot>(EMPTY_SNAPSHOT);
  const [notice, setNotice] = useState<string | null>(null);
  const [states, setStates] = useState<Array<[number, number, number, number]>>([]);
  const [permission, setPermission] = useState<PermissionState>('unknown');
  const [preparing, setPreparing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [readout, setReadout] = useState<string | null>(null);
  const [diag, setDiag] = useState<string | null>(null);
  const lastTextRef = useRef('');
  const bytesRef = useRef(0);
  const diagAtRef = useRef(0);
  /** Set before the first await, so a second tap in the same instant does nothing. */
  const startingRef = useRef(false);
  const [model, setModel] = useState<ModelProgress | null>(null);
  // The one truth about whether a session is running. It is owned here, not by
  // the session object, so a late answer from a stopped session cannot turn the
  // button back into a stop button or keep the counts on screen.
  const [running, setRunning] = useState(false);

  const sessionRef = useRef<RecitationSession | null>(null);
  const corpusRef = useRef<RecitationCorpus | null>(null);
  const marksRef = useRef<WordMark[]>([]);
  const runningRef = useRef(false);
  const anchorRef = useRef<RecitationAnchor | null>(null);
  /** Bumped on every start and every stop; anything from an older session is ignored. */
  const generationRef = useRef(0);
  /** When the last phrase was cut, so a session nobody is reciting into ends itself. */
  const lastPhraseAtRef = useRef(0);
  const phrasesSeenRef = useRef(0);

  // The model runs on the Worker, with the engine in his hand behind it: no
  // connection, a refused request or a timeout falls back to the phone, and a
  // session never dies because the network did.
  const engine: RecitationEngine = useMemo(
    () =>
      createWorkerEngine(
        createRecitationEngine(async () => {
          const assets = await loadModelFromDisk();
          if (!assets) throw new Error('model missing');
          return assets;
        }),
      ),
    [],
  );

  /** The window stream to the Worker, alive only while a session runs. */
  const streamRef = useRef<WindowStream | null>(null);
  /** The Tilawa engine in its WebView, alive only while a spike session runs. */
  const tilawaRef = useRef<QuranLabStream | null>(null);
  const [spikeLine, setSpikeLine] = useState<string | null>(null);
  const [keyPrompt, setKeyPrompt] = useState(false);
  const [spike, setSpike] = useState<{
    stream: QuranLabStream;
    surah: number;
    fromAyah: number;
    toAyah: number;
  } | null>(null);
  /** The native stream, so a buffer can be labelled with the rate it really has. */
  const audioStreamRef = useRef<{ sampleRate?: number } | null>(null);

  const onBuffer = useCallback((buffer: { data: ArrayBuffer }) => {
    // The microphone does not always deliver the rate that was asked for. The
    // phrase cutter and the socket both have to be told the rate the samples
    // really are, or the words arrive at the wrong speed and mean nothing.
    const rate = audioStreamRef.current?.sampleRate || 16000;
    sessionRef.current?.setSampleRate(rate);
    // In the spike the phone's own engine is not used at all: the words come
    // from the WebView. Feeding the session its audio as well would cut phrases
    // for the old engine, and its half-heard transcriptions would fight the
    // words Tilawa is painting.
    if (!TILAWA_SPIKE) sessionRef.current?.pushBuffer(buffer.data, 'int16');
    // The same audio goes to the server as it is spoken, so words can be judged
    // while he is still reciting instead of after a phrase is cut.
    streamRef.current?.push(new Int16Array(buffer.data), rate);
    // The spike's line is the engine page's own: its download progress, then the
    // measured latency. The server readout must not overwrite it.
    if (TILAWA_SPIKE) return;
    const now = Date.now();
    if (now - diagAtRef.current > 400) {
      diagAtRef.current = now;
      const stream = streamRef.current;
      const text = lastTextRef.current;
      setDiag(
        `${stream?.live ? 'سيرفر ✓' : 'سيرفر ✗'} · ${toArabicDigits(stream?.windows ?? 0)} نافذة · ${stream?.lastMs ?? 0} مللي${text ? ` · «${text.slice(0, 20)}»` : ''}`,
      );
    }
  }, []);

  const { stream } = useAudioStream({
    sampleRate: 16000,
    channels: 1,
    encoding: 'int16',
    onBuffer,
  });

  useEffect(() => {
    audioStreamRef.current = stream as unknown as { sampleRate?: number };
  }, [stream]);

  // A model that is already on disk is prepared quietly in the background; a
  // missing one is a line on screen, not a hidden wait.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (TILAWA_SPIKE) {
        // The spike brings its own engine; the phone's model files have nothing
        // to do with it, so the button must never wait on them.
        setModel({ phase: 'ready', fraction: 1, written: 0, total: 0, file: '', line: 'المحرك جاهز' });
      } else if (await modelIsReady()) {
        setModel({
          phase: 'ready',
          fraction: 1,
          written: 0,
          total: 0,
          file: '',
          line: 'المحرك جاهز',
        });
        void engine.prepare();
      } else if (!cancelled) {
        setModel(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [engine]);

  useEffect(() => {
    void getRecordingPermissionsAsync().then((result) => {
      setPermission(result.granted ? 'granted' : 'unknown');
    });
    return () => {
      try {
        stream.stop();
      } catch {
        // Nothing to release.
      }
      sessionRef.current = null;
    };
  }, [stream]);

  const download = useCallback(async () => {
    if (model?.phase === 'downloading') return;
    const assets = await downloadModel({ onProgress: setModel });
    if (assets) {
      await engine.prepare();
      setNotice(null);
    } else {
      setNotice('تعذر تنزيل ملفات المحرك، جرب تاني لما يكون النت شغال');
    }
  }, [engine, model?.phase]);

  const start = useCallback(async () => {
    // The button is asked to do something the moment it is tapped: it spins from
    // here on, before the permission check, the model check or the engine load,
    // so there is never a gap where it looks like the tap did nothing.
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setNotice(null);
    // A permission that was refused for good is not offered again, and the
    // screen has to say so instead of starting a session that can only ever
    // hear silence.
    const current = await getRecordingPermissionsAsync();
    const granted = current.granted ? current : await requestRecordingPermissionsAsync();
    setPermission(granted.granted ? 'granted' : 'denied');
    if (!granted.granted) {
      setNotice('إذن المايك ممنوع، افتح إعدادات الموبايل واسمح للمايك');
      return;
    }

    // The model is the one thing that can make a session pointless. Say so and
    // offer the download; never start and wait in silence.
    if (!TILAWA_SPIKE && !(await modelIsReady())) {
      setNotice('محرك التسميع مش موجود، نزّله الأول (حوالي ١٠٤ ميجا)');
      return;
    }

    // From here the session is committed, so the page hides its words now -
    // before a single sound is heard. Loading the model into the engine takes a
    // moment, and the learner must not be left looking at the page wondering
    // whether the tap worked.
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setPreparing(true);
    setRunning(true);
    runningRef.current = true;
    setSnapshot({ ...EMPTY_SNAPSHOT, listening: true });
    try {
      if (!corpusRef.current) corpusRef.current = createCorpus();
      if (!TILAWA_SPIKE) await engine.prepare();
      // The one-time check the readout shows at the start of a session: what the
      // session was actually created with, not what was asked for.
      const runtime = engine.runtime;
      setReadout(
        TILAWA_SPIKE
          ? 'تلاوة · على الموبايل'
          : runtime
          ? runtime.provider === 'worker'
            ? 'سيرفر'
            : `${toArabicDigits(runtime.threads)} خيوط · ${runtime.provider === 'nnapi' ? 'NNAPI' : 'CPU'}`
          : null,
      );
      // The model load can take a moment; a stop or a second start meanwhile
      // makes this session pointless, so it never begins.
      if (generationRef.current !== generation) return;
      marksRef.current = [];
      phrasesSeenRef.current = 0;
      lastPhraseAtRef.current = Date.now();
      setStates([]);
      const session = new RecitationSession({
        corpus: corpusRef.current,
        engine,
        // Two seconds is the longest phrase the Worker is asked to judge: short
        // enough that the verdict lands while he is still on the same ayah,
        // long enough to carry the words that place him.
        cutter: SHORT_PHRASE_POLICY,
        onUpdate: (snapshot) => {
          if (generationRef.current !== generation) return;
          const said = (snapshot.lastText ?? '').trim();
          setDiag(said ? `«${said.slice(0, 20)}»` : null);
          if (snapshot.phrases !== phrasesSeenRef.current) {
            phrasesSeenRef.current = snapshot.phrases;
            lastPhraseAtRef.current = Date.now();
          }
          setSnapshot(snapshot);
        },
        onJudged: (update) => {
          if (generationRef.current !== generation) return;
          marksRef.current = mergeMarks(marksRef.current, marksFromUpdate(update));
          setStates(statesFrom(marksRef.current));
        },
      });
      sessionRef.current = session;
      session.setAnchor(anchorRef.current);
      session.start();
      if (TILAWA_SPIKE) {
        // The engine in the WebView: the words come back as positions, and each
        // position is handed to the session as the words just heard, so the
        // page paints them through the path it already has.
        const quranlab = createQuranLabStream({
          onWords: (heard) => {
            if (generationRef.current !== generation) return;
            sessionRef.current?.feedWords(heard, 0);
          },
          onStatus: (line) => {
            if (generationRef.current !== generation) return;
            setSpikeLine(line);
          },
          onMarks: (marks) => {
            // A mark is kept for the whole recitation, not for one take. The
            // model ends its own take on a breath, and dropping the words of a
            // take that has just ended is what emptied the page mid-ayah. Only
            // stopping the session clears the page.
            if (!runningRef.current) return;
            // The comparison runs in the engine page; the page paints through
            // the same marks the phrase path uses, so nothing on the page moves.
            const next: WordMark[] = marks.map((mark) => ({
              surahNumber: mark.surahNumber,
              ayahNumber: mark.ayahNumber,
              position: mark.position,
              state: mark.ok ? 'ok' : 'wrong',
            }));
            marksRef.current = mergeMarks(marksRef.current, next);
            setStates(statesFrom(marksRef.current));
          },
          onKeyNeeded: () => {
            if (generationRef.current !== generation) return;
            setKeyPrompt(true);
          },
          onKeySaved: () => {
            if (generationRef.current !== generation) return;
            setKeyPrompt(false);
            setSpikeLine('بنكلم Quran Lab');
            const passageNow = anchorRef.current ?? { surahNumber: 1, fromAyah: 1, toAyah: 7 };
            tilawaRef.current?.boot({
              surah: passageNow.surahNumber,
              fromAyah: passageNow.fromAyah,
              toAyah: passageNow.toAyah,
            });
          },
        });
        tilawaRef.current = quranlab;
        setSpikeLine('بفتح صفحة المحرك');
        const passage = anchorRef.current ?? { surahNumber: 1, fromAyah: 1, toAyah: 7 };
        setSpike({
          stream: quranlab,
          surah: passage.surahNumber,
          fromAyah: passage.fromAyah,
          toAyah: passage.toAyah,
        });
        await stream.start();
        return;
      }
      await stream.start();


        // Overlapping windows over POST: every second of new audio the last few
        // seconds go to the Worker, which answers in a few hundred milliseconds.
        // Phrases are not sent while the windows answer; if the server stops
        // answering, the phrase path takes over with the engine in his hand.
        const liveStream = createWindowStream({
          onText: (text) => {
            lastTextRef.current = text.trim();
          },
          onWords: (heard) => {
            if (generationRef.current !== generation) return;
            sessionRef.current?.feedWords(heard, 0);
          },
          onClose: () => {
            if (generationRef.current !== generation) return;
            sessionRef.current?.setStreaming(false);
          },
        });
        streamRef.current = liveStream;
        session.setStreaming(true);
        setDiag(null);
        return;
      
    } catch (error) {
      // A session that could not start must leave nothing behind: no hidden
      // words, no stop button, no counts.
      if (generationRef.current === generation) {
        generationRef.current += 1;
        sessionRef.current = null;
        marksRef.current = [];
        setStates([]);
        setSnapshot(EMPTY_SNAPSHOT);
        setRunning(false);
        runningRef.current = false;
        setNotice('تعذر تشغيل المحرك، جرب تاني');
      }
    } finally {
      setPreparing(false);
      startingRef.current = false;
      setStarting(false);
    }
  }, [engine, stream]);

  const stop = useCallback(() => {
    // Anything the session still publishes is from a session that is over.
    const spikeEngine = tilawaRef.current;
    generationRef.current += 1;
    streamRef.current?.close();
    streamRef.current = null;
    tilawaRef.current?.close();
    tilawaRef.current = null;
    setSpike(null);
    setSpikeLine(null);
    setKeyPrompt(false);
    try {
      stream.stop();
    } catch {
      // Nothing to release.
    }
    sessionRef.current?.stop();
    sessionRef.current = null;
    // The spike's number, left on screen after the session: the words it painted
    // and how long each took from the audio arriving to the word being known.
    if (TILAWA_SPIKE && spikeEngine && spikeEngine.words > 0) {
      setNotice(`Quran Lab · ${toArabicDigits(spikeEngine.words)} كلمة · ${toArabicDigits(spikeEngine.windows)} مقطع`);
    }
    // Stopping does not take his marks away. The page finishes the take that is
    // still open and sends its verdict right after this call, and that verdict
    // is the one he is waiting for, so the marks stay on the page until he
    // starts reciting again. The page itself goes back to how it draws itself
    // when the next recitation begins.
    setSnapshot(EMPTY_SNAPSHOT);
    setRunning(false);
    // The verdict of the last take is still on its way; the marks it carries
    // are his, so they are accepted for a moment after the stop.
    const stopGeneration = generationRef.current;
    setTimeout(() => {
      if (generationRef.current === stopGeneration) runningRef.current = false;
    }, 4000);
    setReadout(null);
    setDiag(null);
    lastTextRef.current = '';
  }, [stream]);

  // A session nobody is reciting into ends itself: leaving the microphone open
  // with a stop button and the last counts on screen is exactly the state that
  // reads as broken. Two minutes without a single phrase is long enough that no
  // one reciting slowly is cut off.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      if (Date.now() - lastPhraseAtRef.current > 120_000) stop();
    }, 5_000);
    return () => clearInterval(timer);
  }, [running, stop]);

  const setAnchor = useCallback((anchor: RecitationAnchor | null) => {
    anchorRef.current = anchor;
    sessionRef.current?.setAnchor(anchor);
  }, []);

  return {
    snapshot,
    notice,
    spike,
    states,
    running,
    listening: running,
    permission,
    preparing,
    starting,
    readout,
    diag,
    spikeLine,
    keyPrompt,
    model,
    start,
    stop,
    download,
    setAnchor,
  };
}

/** The mushaf as a flat word list, built once per launch. */
function createCorpus(): RecitationCorpus {
  const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
  return buildCorpus(getBundledAyahText, counts);
}
