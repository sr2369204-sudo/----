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
import {
  downloadModel,
  loadModelFromDisk,
  modelIsReady,
  type ModelProgress,
} from './model-assets';
import { marksFromUpdate, mergeMarks, statesFrom, type WordMark } from './paint';
import { RecitationSession, type RecitationSnapshot } from './session';
import type { RecitationAnchor } from './position';

export type PermissionState = 'unknown' | 'granted' | 'denied';

export type LiveRecitation = {
  snapshot: RecitationSnapshot;
  /** A line the screen must show: why the session did not start, or why nothing
   * is being heard. Null when there is nothing to say. */
  notice: string | null;
  /** Word states for the page: `[surah, ayah, position, wrong]`. */
  states: Array<[number, number, number, number]>;
  /** True while a session is running: the page hides its words. */
  listening: boolean;
  permission: PermissionState;
  /** The mushaf index is being built before the first phrase can be placed. */
  preparing: boolean;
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
  const [model, setModel] = useState<ModelProgress | null>(null);

  const sessionRef = useRef<RecitationSession | null>(null);
  const corpusRef = useRef<RecitationCorpus | null>(null);
  const marksRef = useRef<WordMark[]>([]);
  const anchorRef = useRef<RecitationAnchor | null>(null);

  const engine: RecitationEngine = useMemo(
    () =>
      createRecitationEngine(async () => {
        const assets = await loadModelFromDisk();
        if (!assets) throw new Error('model missing');
        return assets;
      }),
    [],
  );

  const onBuffer = useCallback((buffer: { data: ArrayBuffer }) => {
    sessionRef.current?.pushBuffer(buffer.data, 'int16');
  }, []);

  const { stream } = useAudioStream({
    sampleRate: 16000,
    channels: 1,
    encoding: 'int16',
    onBuffer,
  });

  // A model that is already on disk is prepared quietly in the background; a
  // missing one is a line on screen, not a hidden wait.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (await modelIsReady()) {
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
    if (!(await modelIsReady())) {
      setNotice('محرك التسميع مش موجود، نزّله الأول (حوالي ١١٠ ميجا)');
      return;
    }

    setPreparing(true);
    try {
      if (!corpusRef.current) corpusRef.current = createCorpus();
      await engine.prepare();
      marksRef.current = [];
      setStates([]);
      const session = new RecitationSession({
        corpus: corpusRef.current,
        engine,
        onUpdate: setSnapshot,
        onJudged: (update) => {
          marksRef.current = mergeMarks(marksRef.current, marksFromUpdate(update));
          setStates(statesFrom(marksRef.current));
        },
      });
      sessionRef.current = session;
      session.setAnchor(anchorRef.current);
      session.start();
      await stream.start();
    } finally {
      setPreparing(false);
    }
  }, [engine, stream]);

  const stop = useCallback(() => {
    stream.stop();
    sessionRef.current?.stop();
    sessionRef.current = null;
    // The page goes back to how it draws itself: no word is left hidden or
    // coloured.
    marksRef.current = [];
    setStates([]);
    setSnapshot((previous) => ({ ...previous, listening: false }));
  }, [stream]);

  const setAnchor = useCallback((anchor: RecitationAnchor | null) => {
    anchorRef.current = anchor;
    sessionRef.current?.setAnchor(anchor);
  }, []);

  return {
    snapshot,
    notice,
    states,
    listening: snapshot.listening,
    permission,
    preparing,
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
