/**
 * The page that runs Tilawa v2 on the phone.
 *
 * The model is ONNX and runs on WASM, so it needs a JavaScript runtime with a
 * real WebAssembly engine - the phone's own JS runtime has none. A WebView has
 * one, and it is already in the app for the mushaf page itself, so the engine
 * lives there: this page loads `@tilawa/core/web` from a CDN, takes the
 * microphone audio the app hands it, and posts back the word it heard.
 *
 * Nothing of the mushaf page is involved: this page has no DOM to show. It is
 * one by one pixels, off screen, and every word it reports is painted by the
 * app through the same CSS the page already has.
 *
 * The audio is handed over as base64 int16 (the microphone's own format) and
 * kept in a queue until the model is loaded, so the first seconds of a session
 * are not lost while the engine warms up. Every word it reports carries the
 * time it took from the audio arriving here to the word being known, which is
 * the number this spike exists to measure.
 */
export const TILAWA_PAGE_HTML = `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body>
<script type="module">
var post = function (m) {
  try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {}
};
var tilawa = null;
var session = null;
var queue = [];
var arrivals = [];
var queuedMs = 0;
var draining = false;
var ready = false;
var stopped = false;
var lastSign = Date.now();

function b64ToFloat32(b64) {
  var bin = atob(b64);
  var n = bin.length >> 1;
  var out = new Float32Array(n);
  for (var i = 0; i < n; i++) {
    var v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
    if (v >= 32768) v -= 65536;
    out[i] = v / 32768;
  }
  return out;
}

function wallForAudio(timeMs) {
  for (var i = 0; i < arrivals.length; i++) {
    if (arrivals[i].endMs >= timeMs) return arrivals[i].wallMs;
  }
  return arrivals.length ? arrivals[arrivals.length - 1].wallMs : performance.now();
}

// Two ways to the same module: a CDN that is down or blocked must not be the
// end of a session, so the second one is tried before the page gives up.
async function importEngine() {
  // The runtime version is pinned on purpose: the engine builds the address of
  // its WebAssembly files from the version of onnxruntime it was given, and
  // Tilawa only publishes them for 1.30.0. Left alone, the CDN hands over the
  // newest one, the engine asks for wasm that is not there, and it dies right
  // after the model has finished downloading.
  var urls = [
    'https://esm.sh/@tilawa/core@2.1.0/web?deps=onnxruntime-web@1.30.0',
    'https://cdn.jsdelivr.net/npm/@tilawa/core@2.1.0/web/+esm',
  ];
  var lastError = null;
  for (var i = 0; i < urls.length; i++) {
    try {
      return await import(urls[i]);
    } catch (err) {
      lastError = err;
      post({ t: 'status', line: 'مصدر المحرك ' + (i + 1) + ' فشل' });
    }
  }
  throw lastError;
}

// A page that has gone quiet for twenty seconds is worth saying out loud: a
// stalled network and a slow download look the same on the line otherwise.
setInterval(function () {
  if (ready || stopped) return;
  if (Date.now() - lastSign > 20000) {
    lastSign = Date.now();
    post({ t: 'status', line: 'الشبكة بطيئة… مستني المحرك' });
  }
}, 5000);

// The engine's files come from our own Worker, not from tilawa.dev: that host
// does not answer on his connection at all. Same account, same workers.dev
// address that already answers for him. Each file is fetched here first, in one
// streamed download with three tries, and left in the cache the engine reads,
// so a connection that drops at 46% costs a retry instead of the session.
var ASSET_BASE = 'https://tilawa-assets.mohamed-saeed.workers.dev/v2/';
var ASSETS = [
  {
    stage: 'model',
    label: 'المحرك',
    key: 'tilawa-v2-lite-c16-l128-int8@1',
    url: ASSET_BASE + 'models/tilawa-v2-lite-c16-l128-int8/1/model.onnx',
    bytes: 24684101,
  },
  {
    stage: 'reference',
    label: 'الفهرس',
    key: 'reference/ref-v3.json',
    url: ASSET_BASE + 'reference/ref-v3.json',
    bytes: 8517218,
  },
];

async function downloadWithProgress(url, total, stage) {
  var res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  var reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) {
    var whole = new Uint8Array(await res.arrayBuffer());
    post({ t: 'progress', fraction: 1, stage: stage });
    return whole;
  }
  var chunks = [];
  var got = 0;
  for (;;) {
    var step = await reader.read();
    if (step.done) break;
    chunks.push(step.value);
    got += step.value.length;
    lastSign = Date.now();
    post({ t: 'progress', fraction: Math.min(1, got / total), stage: stage });
  }
  var out = new Uint8Array(got);
  var at = 0;
  for (var i = 0; i < chunks.length; i++) {
    out.set(chunks[i], at);
    at += chunks[i].length;
  }
  return out;
}

async function warmAssets() {
  if (typeof caches === 'undefined') return;
  var cache = null;
  try {
    cache = await caches.open('tilawa-models');
  } catch (err) {
    return;
  }
  for (var a = 0; a < ASSETS.length; a++) {
    var asset = ASSETS[a];
    var cacheKey = 'https://tilawa.models/' + asset.key;
    try {
      var hit = await cache.match(cacheKey);
      if (hit) {
        var have = await hit.arrayBuffer();
        if (have.byteLength === asset.bytes) {
          post({ t: 'progress', fraction: 1, stage: asset.stage });
          continue;
        }
        await cache.delete(cacheKey);
      }
      var done = false;
      for (var attempt = 1; attempt <= 3 && !done; attempt++) {
        try {
          post({ t: 'status', line: 'تنزيل ' + asset.label + ' · محاولة ' + attempt });
          var bytes = await downloadWithProgress(asset.url, asset.bytes, asset.stage);
          if (bytes.length !== asset.bytes) throw new Error('ناقص ' + bytes.length);
          await cache.put(
            cacheKey,
            new Response(bytes, { headers: { 'content-length': String(bytes.length) } }),
          );
          done = true;
        } catch (err) {
          post({
            t: 'status',
            line: asset.label + ' فشل: ' + String((err && err.message) || err).slice(0, 40),
          });
        }
      }
      if (!done) return;
    } catch (err) {
      return;
    }
  }
}

async function boot(opts) {
  try {
    post({ t: 'status', line: 'تحميل المحرك' });
    var mod = await importEngine();
    await warmAssets();
    var sawCache = false;
    tilawa = await mod.createTilawa({
      // The engine's own files, from our Worker: the model, the reference and
      // the WebAssembly runtime all under one address that answers for him.
      assetBase: ASSET_BASE,
      wasmPaths: ASSET_BASE + 'runtime/ort/1.30.0/',
      onProgress: function (p) {
        if (p.fromCache) sawCache = true;
        lastSign = Date.now();
        post({ t: 'progress', fraction: p.fraction, stage: p.stage });
      },
    });
    post({ t: 'status', line: 'تشغيل المحرك' });
    session = tilawa.startMemorization({
      surah: opts.surah,
      fromAyah: opts.fromAyah,
      toAyah: opts.toAyah,
    });
    session.subscribe(function (e) {
      if (e.type === 'position' && e.observed && e.observed[0]) {
        var w = e.observed[0].word;
        post({
          t: 'pos',
          s: w.surah,
          a: w.ayah,
          w: w.word,
          state: e.state,
          lat: Math.max(0, performance.now() - wallForAudio(e.timeMs)),
        });
      } else if (e.type === 'checker' && e.state === 'confirmed') {
        post({ t: 'mistake' });
      }
    });
    ready = true;
    // Whether the model came off the phone's cache or had to be fetched: the
    // difference between a one-time download and a download every session.
    post({ t: 'ready', cached: sawCache });
    void drain();
  } catch (err) {
    post({ t: 'err', message: String((err && err.message) || err) });
  }
}

async function drain() {
  if (draining) return;
  draining = true;
  while (ready && !stopped && queue.length > 0) {
    var chunk = queue.shift();
    try {
      await session.pushAudio(chunk, 16000);
    } catch (err) {
      post({ t: 'err', message: String((err && err.message) || err) });
      break;
    }
  }
  draining = false;
}

window.__tilawaBoot = boot;
window.__tilawaPush = function (b64) {
  if (stopped) return;
  var samples = b64ToFloat32(b64);
  queuedMs += samples.length / 16;
  arrivals.push({ endMs: queuedMs, wallMs: performance.now() });
  while (arrivals.length > 400) arrivals.shift();
  queue.push(samples);
  void drain();
};
window.__tilawaStop = async function () {
  stopped = true;
  ready = false;
  queue = [];
  try { if (session && session.end) await session.end(); } catch (e) {}
  post({ t: 'stopped' });
};
post({ t: 'page' });
</script>
</body>
</html>`;
