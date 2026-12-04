/**
 * Transcribes one recitation recording and hands back the text.
 *
 * This Worker exists for one reason: the app must never carry a key that can
 * be pulled out of an update bundle. The speech model is reached through this
 * account's own Workers AI binding, so there is no API key at all - not in the
 * app, not in this repository, not in the environment.
 *
 * It also keeps the app's own limits in one place: a recording that is too long
 * is refused here rather than burning the free daily allowance on one upload.
 *
 * Two ways in:
 *
 *   POST /        one finished recording, base64 JSON or a raw body. The
 *                 fallback, and what the app uses when the live socket cannot
 *                 be opened.
 *   WS   /ws      the live one. The app sends the microphone as it arrives, in
 *                 mu-law (half the bytes of raw samples), and asks for the last
 *                 N samples to be transcribed when he pauses. The audio is
 *                 therefore already here before the phrase has ended, and the
 *                 only wait left is the model.
 */

/** Largest recording accepted, in bytes. A page of recitation is well under it. */
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
/** Largest live session accepted, in samples (mu-law bytes). Ten minutes. */
const MAX_SESSION_BYTES = 16000 * 10 * 60;
/** Model used for the transcript; Quranic Arabic, whisper large v3 turbo. */
const MODEL = '@cf/openai/whisper-large-v3-turbo';
/** A short prompt that tells the model the domain, never the expected text. */
const PROMPT = 'تلاوة القرآن الكريم برواية حفص عن عاصم';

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

/** mu-law byte to a signed 16-bit sample. The standard G.711 expansion. */
function decodeMulaw(byte) {
  const value = ~byte & 0xff;
  const sign = value & 0x80;
  const exponent = (value >> 4) & 0x07;
  const mantissa = value & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  return sign ? -sample : sample;
}

function mulawToPcm(bytes) {
  const samples = new Int16Array(bytes.length);
  for (let index = 0; index < bytes.length; index += 1) {
    samples[index] = decodeMulaw(bytes[index]);
  }
  return samples;
}

/** A mono 16-bit WAV file around the given samples. */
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

async function transcribe(env, bytes) {
  if (bytes.length === 0) {
    return { error: 'empty recording', status: 400 };
  }
  if (bytes.length > MAX_AUDIO_BYTES) {
    return { error: 'recording too long', status: 413 };
  }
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
    // The free daily allowance (10,000 neurons) runs out before anything else
    // can go wrong; the app turns this into one plain Arabic line.
    const message = error instanceof Error ? error.message : String(error);
    const exhausted = /neuron|quota|limit|429/i.test(message);
    return {
      error: exhausted ? 'daily allowance reached' : 'transcription failed',
      detail: message,
      status: exhausted ? 429 : 502,
    };
  }
}

/**
 * The live socket: microphone bytes in, one transcript per phrase out.
 *
 * The buffer holds the whole session in mu-law, which is 16 KB a second; the
 * app tells this side how many samples the phrase it just finished was, and the
 * tail of the buffer is exactly that phrase, because the connection delivers in
 * order. Nothing needs to be numbered and nothing needs to be stored.
 */
function liveSession(env, request) {
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  /** mu-law bytes of the whole session, in order. */
  let chunks = [];
  let length = 0;
  let sampleRate = 16000;
  let busy = false;

  const append = (bytes) => {
    chunks.push(bytes);
    length += bytes.length;
    if (length > MAX_SESSION_BYTES) {
      // Ten minutes of one session is plenty; drop the oldest rather than
      // refusing, so a long sitting never breaks mid-page.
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
        return;
      }
      if (message?.type === 'audio' && typeof message.pcm === 'string') {
        // The text path for a build whose binary frames are refused.
        const binary = atob(message.pcm);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
        append(bytes);
        return;
      }
      if (message?.type !== 'end') return;
      if (busy) {
        server.send(JSON.stringify({ type: 'error', error: 'busy' }));
        return;
      }
      const samples = Number(message.samples) || 0;
      const phrase = tail(samples);
      if (phrase.length < sampleRate * 0.4) {
        server.send(JSON.stringify({ type: 'error', error: 'empty recording' }));
        return;
      }
      busy = true;
      const began = Date.now();
      try {
        const wav = encodeWav(mulawToPcm(phrase), sampleRate);
        const result = await transcribe(env, wav);
        server.send(
          JSON.stringify({
            type: 'text',
            id: message.id ?? null,
            text: result.text ?? '',
            error: result.error ?? null,
            ms: Date.now() - began,
            samples: phrase.length,
          }),
        );
      } catch (error) {
        server.send(
          JSON.stringify({
            type: 'text',
            id: message.id ?? null,
            text: '',
            error: 'transcription failed',
            ms: Date.now() - began,
          }),
        );
      } finally {
        busy = false;
      }
      return;
    }
    // Binary frames are mu-law bytes, one per sample.
    append(new Uint8Array(data));
  });

  server.addEventListener('close', () => {
    chunks = [];
    length = 0;
  });

  return new Response(null, { status: 101, webSocket: client });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    const url = new URL(request.url);
    if (url.pathname.endsWith('/ws')) {
      if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
        return json({ error: 'expected a websocket' }, 426);
      }
      return liveSession(env, request);
    }
    if (request.method === 'GET' && url.pathname.endsWith('/health')) {
      return json({ ok: true, model: MODEL, live: true });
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
        // The app sends the segment as base64 JSON: React Native's multipart
        // file parts depend on the XHR bridge, and a failure there looks
        // exactly like a dead network. Plain JSON has no such dependency.
        const payload = await request.json();
        const base64 = typeof payload?.audio === 'string' ? payload.audio : '';
        if (!base64) {
          return json({ error: 'no audio in the request' }, 400);
        }
        const binary = atob(base64);
        bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
      } else if (contentType.includes('multipart/form-data')) {
        const form = await request.formData();
        const file = form.get('audio');
        if (!file || typeof file === 'string') {
          return json({ error: 'no audio in the request' }, 400);
        }
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        bytes = new Uint8Array(await request.arrayBuffer());
      }
    } catch (error) {
      return json({ error: 'could not read the recording' }, 400);
    }

    const result = await transcribe(env, bytes);
    if (result.error) {
      return json({ error: result.error, detail: result.detail }, result.status);
    }
    return json({ text: result.text, model: result.model });
  },
};
