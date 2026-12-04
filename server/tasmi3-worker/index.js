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
 */

/** Largest recording accepted, in bytes. A page of recitation is well under it. */
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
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

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname.endsWith('/health')) {
      return json({ ok: true, model: MODEL });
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

    if (bytes.length === 0) {
      return json({ error: 'empty recording' }, 400);
    }
    if (bytes.length > MAX_AUDIO_BYTES) {
      return json({ error: 'recording too long' }, 413);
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
      return json({ text, model: MODEL });
    } catch (error) {
      // The free daily allowance (10,000 neurons) runs out before anything else
      // can go wrong; the app turns this into one plain Arabic line.
      const message = error instanceof Error ? error.message : String(error);
      const exhausted = /neuron|quota|limit|429/i.test(message);
      return json(
        { error: exhausted ? 'daily allowance reached' : 'transcription failed', detail: message },
        exhausted ? 429 : 502,
      );
    }
  },
};
