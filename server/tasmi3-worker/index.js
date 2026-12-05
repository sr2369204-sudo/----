/**
 * The tasmi3 transcriber: Quranic Arabic speech to text, on Workers AI.
 *
 * Two ways in, one model:
 *   POST /        one recording, one answer, with serverMs.
 *   WS   /ws      a live session: 8-bit mu-law chunks in, a partial transcript
 *                 of the last few seconds out as the audio arrives, so the app
 *                 can judge words while he is still reciting, and one final
 *                 transcript of the whole utterance at the end.
 *
 * The model is reached through this account's own Workers AI binding, so no key
 * exists anywhere in the app or in this repository.
 */

/** Largest single recording accepted, in bytes. */
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
/** Largest session kept in memory, in bytes (ten minutes of 16 kHz mu-law). */
const MAX_SESSION_BYTES = 16000 * 10 * 60;
/** Model used for the transcript. */
const MODEL = '@cf/openai/whisper-large-v3-turbo';
/** A short prompt that tells the model the domain, never the expected text. */
const PROMPT = 'تلاوة القرآن الكريم برواية حفص عن عاصم';
/**
 * Lines the model invents when a short window holds more silence than speech -
 * it falls back to the only Arabic it has heard a lot of, which is not Quran.
 * A window whose transcript is one of these is not a verdict about his reciting.
 */
const NOT_QURAN = [
  'اشتركوا في القناة',
  'المترجم',
  'ترجمة',
  'شكرا للمشاهدة',
  'شكراً للمشاهدة',
  'subscribe',
  'موسيقى',
  'الموسيقى',
  'music',
];
function isInvented(text) {
  const folded = String(text || '').replace(/\s+/g, ' ').trim();
  if (!folded) return true;
  return NOT_QURAN.some((line) => folded.includes(line));
}
/** How much audio each streaming verdict looks at, in seconds. */
const WINDOW_SECONDS = 5;
/** How much new audio is needed before the next streaming verdict, in seconds. */
const STEP_SECONDS = 2;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'content-type, x-tasmi3-key',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS },
  });
}

function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

/** mu-law byte to 16-bit sample. */
function mulawToPcm(bytes) {
  const out = new Int16Array(bytes.length);
  for (let index = 0; index < bytes.length; index += 1) {
    const value = ~bytes[index] & 0xff;
    const sign = value & 0x80 ? -1 : 1;
    const exponent = (value >> 4) & 0x07;
    const mantissa = value & 0x0f;
    const magnitude = ((mantissa << 3) + 0x84) << exponent;
    out[index] = sign * (magnitude - 0x84);
  }
  return out;
}

/** 16-bit mono PCM as a WAV file the model can read. */
function encodeWav(samples, sampleRate) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset, text) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    view.setInt16(44 + index * 2, samples[index], true);
  }
  return bytes;
}

/**
 * Groq's speech-to-text, when the account has a key.
 *
 * The same audio in, the same answer shape out, so the app never knows which
 * model answered. A missing key, a refused request or a slow answer falls back
 * to the Cloudflare model: the page must keep working whatever the network does.
 * The key lives only as a Worker secret - never in the repo, the APK or a file.
 */
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_MODEL = 'whisper-large-v3-turbo';
const GROQ_TIMEOUT_MS = 6000;

async function transcribeWithGroq(env, bytes) {
  const key = env.GROQ_API_KEY;
  if (!key) return null;
  const form = new FormData();
  form.append('file', new File([bytes], 'recitation.wav', { type: 'audio/wav' }));
  form.append('model', GROQ_MODEL);
  form.append('language', 'ar');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GROQ_TIMEOUT_MS);
  try {
    const response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: form,
      signal: controller.signal,
    });
    if (!response.ok) {
      return { error: 'groq refused', detail: String(response.status), status: 502 };
    }
    const data = await response.json();
    return { text: String(data?.text ?? '').trim(), model: `groq/${GROQ_MODEL}` };
  } catch (error) {
    return { error: 'groq failed', detail: String(error?.message ?? error).slice(0, 120), status: 502 };
  } finally {
    clearTimeout(timer);
  }
}

async function transcribe(env, bytes) {
  if (bytes.length === 0) return { error: 'empty recording', status: 400 };
  if (bytes.length > MAX_AUDIO_BYTES) return { error: 'recording too long', status: 413 };
  const groq = await transcribeWithGroq(env, bytes);
  if (groq && !groq.error) return groq;
  try {
    const result = await env.AI.run(MODEL, {
      audio: toBase64(bytes),
      language: 'ar',
      task: 'transcribe',
      vad_filter: true,
      condition_on_previous_text: false,
      initial_prompt: PROMPT,
    });
    const text = typeof result?.text === 'string' ? result.text : '';
    return { text, model: MODEL };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const exhausted = /neuron|quota|limit|429/i.test(message);
    return {
      error: exhausted ? 'daily allowance reached' : 'transcription failed',
      detail: message,
      status: exhausted ? 429 : 502,
    };
  }
}

function liveSession(env, request) {
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  let chunks = [];
  let length = 0;
  let sampleRate = 16000;
  let busy = false;
  /** Bytes of audio already looked at by a streaming verdict. */
  let judged = 0;

  const append = (bytes) => {
    chunks.push(bytes);
    length += bytes.length;
    if (length > MAX_SESSION_BYTES) {
      let excess = length - MAX_SESSION_BYTES;
      while (excess > 0 && chunks.length > 0) {
        const first = chunks[0];
        if (first.length <= excess) {
          chunks.shift();
          excess -= first.length;
          length -= first.length;
        } else {
          chunks[0] = first.subarray(excess);
          length -= excess;
          excess = 0;
        }
      }
    }
  };

  const tail = (samples) => {
    const wanted = Math.max(0, Math.min(length, samples));
    const out = new Uint8Array(wanted);
    let offset = wanted;
    for (let index = chunks.length - 1; index >= 0 && offset > 0; index -= 1) {
      const chunk = chunks[index];
      const take = Math.min(chunk.length, offset);
      out.set(chunk.subarray(chunk.length - take), offset - take);
      offset -= take;
    }
    return out;
  };

  const judgeWindow = async (id) => {
    if (busy) return;
    busy = true;
    const began = Date.now();
    const window = tail(sampleRate * WINDOW_SECONDS);
    judged = length;
    try {
      const wav = encodeWav(mulawToPcm(window), sampleRate);
      const result = await transcribe(env, wav);
      if (isInvented(result.text)) return;
      server.send(
        JSON.stringify({
          type: 'text',
          id: id ?? null,
          partial: true,
          text: result.text ?? '',
          error: result.error ?? null,
          serverMs: Date.now() - began,
          samples: window.length,
        }),
      );
    } catch (error) {
      server.send(
        JSON.stringify({ type: 'text', id: id ?? null, partial: true, text: '', error: 'transcription failed', serverMs: Date.now() - began }),
      );
    } finally {
      busy = false;
    }
  };

  server.addEventListener('message', async (event) => {
    const data = event.data;
    if (typeof data === 'string') {
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (message?.type === 'start') {
        if (typeof message.sampleRate === 'number') sampleRate = message.sampleRate;
        return;
      }
      if (message?.type === 'reset') {
        chunks = [];
        length = 0;
        judged = 0;
        return;
      }
      if (message?.type === 'audio' && typeof message.pcm === 'string') {
        const binary = atob(message.pcm);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
        append(bytes);
        return;
      }
      if (message?.type !== 'end') return;
      const samples = Number(message.samples) || 0;
      const phrase = tail(samples);
      if (phrase.length < sampleRate * 0.4) {
        server.send(JSON.stringify({ type: 'error', error: 'empty recording' }));
        return;
      }
      const began = Date.now();
      try {
        const wav = encodeWav(mulawToPcm(phrase), sampleRate);
        const result = await transcribe(env, wav);
        server.send(
          JSON.stringify({
            type: 'text',
            id: message.id ?? null,
            partial: false,
            text: result.text ?? '',
            error: result.error ?? null,
            serverMs: Date.now() - began,
            samples: phrase.length,
          }),
        );
      } catch (error) {
        server.send(
          JSON.stringify({ type: 'text', id: message.id ?? null, partial: false, text: '', error: 'transcription failed', serverMs: Date.now() - began }),
        );
      }
      return;
    }

    append(new Uint8Array(data));
    // A verdict while he is still reciting: look at the last few seconds as soon
    // as there is enough new audio, and never queue a second one behind a slow
    // answer - the newest audio is the only audio worth judging.
    if (!busy && length - judged >= sampleRate * STEP_SECONDS) {
      await judgeWindow(null);
    }
  });

  server.addEventListener('close', () => {
    chunks = [];
    length = 0;
    judged = 0;
  });

  return new Response(null, { status: 101, webSocket: client });
}

export { mulawToPcm, isInvented };

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname.endsWith('/health')) {
      return json({ ok: true, model: MODEL, groq: Boolean(env.GROQ_API_KEY), live: true, streaming: true });
    }
    if (url.pathname.endsWith('/ws')) {
      const upgrade = request.headers.get('upgrade') || '';
      if (upgrade.toLowerCase() !== 'websocket') {
        return json({ error: 'expected a websocket upgrade' }, 426);
      }
      return liveSession(env, request);
    }
    if (request.method !== 'POST') {
      return json({ error: 'method not allowed' }, 405);
    }
    if (env.APP_KEY && request.headers.get('x-tasmi3-key') !== env.APP_KEY) {
      return json({ error: 'unauthorized' }, 401);
    }

    let bytes;
    try {
      const contentType = request.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const payload = await request.json();
        const base64 = typeof payload?.audio === 'string' ? payload.audio : '';
        if (!base64) return json({ error: 'no audio in the request' }, 400);
        const binary = atob(base64);
        bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
      } else if (contentType.includes('multipart/form-data')) {
        const form = await request.formData();
        const file = form.get('audio');
        if (!file || typeof file === 'string') return json({ error: 'no audio in the request' }, 400);
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        bytes = new Uint8Array(await request.arrayBuffer());
      }
    } catch (error) {
      return json({ error: 'could not read the recording' }, 400);
    }

    const began = Date.now();
    const result = await transcribe(env, bytes);
    if (result.error) {
      return json({ error: result.error, detail: result.detail ?? null, serverMs: Date.now() - began }, result.status ?? 502);
    }
    return json({ text: result.text, model: result.model, serverMs: Date.now() - began });
  },
};
