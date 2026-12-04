/**
 * Wires the live microphone to the recitation session.
 *
 * expo-audio's `useAudioStream` hands over PCM buffers while the microphone
 * keeps running - nothing is stopped or restarted to obtain a phrase - and the
 * session cuts phrases out of that stream by listening for the pauses. This hook
 * is the only place that touches the microphone; everything it feeds is plain
 * arrays, so the rest can be tested without a device.
 *
 * It also keeps the numbers the self-test screen shows: how many buffers
 * arrived, how loud they were, how big the phrases are. When the microphone
 * fails on a phone, those numbers say whether the stream never started, arrived
 * silent, or arrived fine and the fault is elsewhere.
 */
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getBundledAyahText, getSurahAyahCount } from '@/features/offline-data';

import { buildCorpus, type RecitationCorpus } from './corpus';
import { marksFromUpdate, mergeMarks, statesFrom, type WordMark } from './paint';
import { LiveTranscriber } from './live';
import type { RecitationAnchor } from './position';
import { RecitationRecogniser } from './recogniser';
import { RecitationSession, type RecitationSnapshot } from './session';

export type StreamDiagnostics = {
  buffers: number;
  samples: number;
  sampleRate: number;
  channels: number;
  /** RMS of the last buffer, 0-1 of full scale. */
  lastRms: number;
  /** Loudest buffer seen since the start. */
  maxRms: number;
  /** Loudest single sample since the start. */
  peak: number;
  /** The first samples of the first buffer, so a scaling bug is visible. */
  firstSamples: number[];
  /** Longest buffer seen, in seconds. */
  longestBuffer: number;
  phraseState: 'quiet' | 'speech';
  bufferedSeconds: number;
  roomLevel: number;
  /** Phrases thrown away for being silence. */
  droppedPhrases: number;
};

const EMPTY_DIAGNOSTICS: StreamDiagnostics = {
  buffers: 0,
  samples: 0,
  sampleRate: 0,
  channels: 0,
  lastRms: 0,
  maxRms: 0,
  peak: 0,
  firstSamples: [],
  longestBuffer: 0,
  phraseState: 'quiet',
  bufferedSeconds: 0,
  roomLevel: 0,
  droppedPhrases: 0,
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
  timing: { closeMs: 0, encodeMs: 0, waitMs: 0, readMs: 0, matchMs: 0, totalMs: 0 },
};

export type PermissionState = 'unknown' | 'granted' | 'denied';

export type LiveRecitation = {
  snapshot: RecitationSnapshot;
  /**
   * A line the screen must show: why the session did not start, or why nothing
   * is being heard. Null when there is nothing to say.
   */
  notice: string | null;
  /** Word states for the page: `[surah, ayah, position, wrong]`. */
  states: Array<[number, number, number, number]>;
  diagnostics: StreamDiagnostics;
  isStreaming: boolean;
  permission: PermissionState;
  /** The mushaf index is being built before the first phrase can be placed. */
  preparing: boolean;
  start: () => Promise<void>;
  stop: () => void;
  /** The page on screen, so a phrase that fits two places settles on this one. */
  setAnchor: (anchor: RecitationAnchor | null) => void;
  /** True when the Worker answers, false when it does not, null while asking. */
  checkWorker: () => Promise<boolean>;
};

/** Builds the whole-mushaf word list and its index once, on first use. */
function createCorpus(): RecitationCorpus {
  const counts = Array.from({ length: 114 }, (_, index) => getSurahAyahCount(index + 1));
  return buildCorpus(getBundledAyahText, counts);
}

export function useLiveRecitation(): LiveRecitation {
  const [snapshot, setSnapshot] = useState<RecitationSnapshot>(EMPTY_SNAPSHOT);
  const [diagnostics, setDiagnostics] = useState<StreamDiagnostics>(EMPTY_DIAGNOSTICS);
  const [permission, setPermission] = useState<PermissionState>('unknown');
  const [preparing, setPreparing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [states, setStates] = useState<Array<[number, number, number, number]>>([]);
  const marksRef = useRef<WordMark[]>([]);

  const sessionRef = useRef<RecitationSession | null>(null);
  const corpusRef = useRef<RecitationCorpus | null>(null);
  /** Diagnostics are for the eye, not for every buffer: five a second is plenty. */
  const lastDiagnosticsAt = useRef(0);
  const counters = useRef({
    buffers: 0,
    samples: 0,
    longestBuffer: 0,
    maxRms: 0,
    peak: 0,
    first: [] as number[],
  });
  const recogniser = useMemo(() => new RecitationRecogniser(), []);
  // The live socket: the microphone goes to the Worker while he recites, so the
  // wait after he pauses is only the model. If it cannot be opened the session
  // falls back to one request per phrase.
  const live = useRef<LiveTranscriber | null>(null);
  // The page on screen, so a phrase that fits two places settles on this one.
  const anchorRef = useRef<RecitationAnchor | null>(null);

  const onBuffer = useCallback((buffer: { data: ArrayBuffer; sampleRate: number; channels: number }) => {
    const session = sessionRef.current;
    if (!session) return;
    if (buffer.sampleRate) session.setSampleRate(buffer.sampleRate);
    const samples = new Int16Array(buffer.data);
    let sum = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const value = samples[i] / 32768;
      sum += value * value;
    }
    const rms = samples.length > 0 ? Math.sqrt(sum / samples.length) : 0;
    let peak = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const value = Math.abs(samples[i]);
      if (value > peak) peak = value;
    }
    const seconds = buffer.sampleRate > 0 ? samples.length / buffer.sampleRate : 0;
    const now = Date.now();
    const counted = counters.current;
    if (counted.buffers === 0) counted.first = Array.from(samples.subarray(0, 6));
    counted.buffers += 1;
    counted.samples += samples.length;
    counted.longestBuffer = Math.max(counted.longestBuffer, seconds);
    counted.maxRms = Math.max(counted.maxRms, rms);
    counted.peak = Math.max(counted.peak, peak / 32768);
    if (now - lastDiagnosticsAt.current >= 200) {
      lastDiagnosticsAt.current = now;
      const cutter = session.cutterState;
      setDiagnostics({
        buffers: counted.buffers,
        samples: counted.samples,
        sampleRate: buffer.sampleRate,
        channels: buffer.channels,
        lastRms: rms,
        maxRms: counted.maxRms,
        peak: counted.peak,
        firstSamples: counted.first,
        longestBuffer: counted.longestBuffer,
        phraseState: cutter.state,
        bufferedSeconds: cutter.buffered / (buffer.sampleRate || 16000),
        roomLevel: cutter.roomLevel,
        droppedPhrases: cutter.dropped,
      });
    }
    session.pushBuffer(buffer.data, 'int16');
  }, []);

  const { stream, isStreaming } = useAudioStream({
    sampleRate: 16000,
    channels: 1,
    encoding: 'int16',
    onBuffer,
  });

  useEffect(() => {
    void getRecordingPermissionsAsync().then((result) => {
      setPermission(result.granted ? 'granted' : 'unknown');
    });
    // Leaving the screen must not leave the microphone open.
    return () => {
      try {
        stream.stop();
      } catch {
        // Nothing to release.
      }
      sessionRef.current = null;
    };
  }, [stream]);

  const start = useCallback(async () => {
    setNotice(null);
    // Asked only when it is not already granted: a permission that was refused
    // for good is not offered again, and the screen has to say so instead of
    // starting a session that can only ever hear silence.
    const current = await getRecordingPermissionsAsync();
    const granted = current.granted ? current : await requestRecordingPermissionsAsync();
    setPermission(granted.granted ? 'granted' : 'denied');
    if (!granted.granted) {
      setNotice('إذن المايك ممنوع، افتح إعدادات الموبايل واسمح للمايك');
      return;
    }

    setPreparing(true);
    try {
      if (!corpusRef.current) {
        corpusRef.current = createCorpus();
      }
      marksRef.current = [];
      setStates([]);
      if (!live.current) live.current = new LiveTranscriber();
      const streamed = live.current;
      streamed.connect();
      const session = new RecitationSession({
        corpus: corpusRef.current,
        recogniser,
        stream: streamed,
        onUpdate: setSnapshot,
        onJudged: (update) => {
          marksRef.current = mergeMarks(marksRef.current, marksFromUpdate(update));
          setStates(statesFrom(marksRef.current));
        },
      });
      sessionRef.current = session;
      session.setAnchor(anchorRef.current);
      session.start();
      // Wakes the Worker while he is still getting ready, so the first phrase
      // does not pay for a cold start.
      void recogniser.warm?.();
      setDiagnostics(EMPTY_DIAGNOSTICS);
      counters.current = { buffers: 0, samples: 0, longestBuffer: 0, maxRms: 0, peak: 0, first: [] };
      await stream.start();
    } finally {
      setPreparing(false);
    }
  }, [recogniser, stream]);

  /** Called by the reader when the page in front of him changes. */
  const setAnchor = useCallback((anchor: RecitationAnchor | null) => {
    anchorRef.current = anchor;
    sessionRef.current?.setAnchor(anchor);
  }, []);

  const stop = useCallback(() => {
    stream.stop();
    sessionRef.current?.stop();
    sessionRef.current = null;
    live.current?.close();
    live.current = null;
    // The page goes back to how it draws itself: no colour is left behind.
    marksRef.current = [];
    setStates([]);
    setSnapshot((previous) => ({ ...previous, listening: false }));
  }, [stream]);

  const checkWorker = useCallback(() => recogniser.reachable(), [recogniser]);

  return {
    snapshot,
    notice,
    states,
    diagnostics,
    isStreaming,
    permission,
    preparing,
    start,
    stop,
    setAnchor,
    checkWorker,
  };
}
