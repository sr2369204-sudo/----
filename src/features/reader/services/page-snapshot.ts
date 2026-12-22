import { Directory, File, Paths } from 'expo-file-system';

/**
 * A photographed mushaf page, kept on disk.
 *
 * Other mushaf apps feel instant because they show a picture of the page
 * that was rendered long ago, not a document they build while the reader
 * waits. This app's page is a WebView document with its own colour font,
 * so the equivalent is: the first time a page has painted, photograph it
 * (the document draws itself onto a canvas, see buildSnapshotCaptureScript)
 * and keep the picture. From then on every slot the pager can turn into —
 * mounted or not — already shows the page itself, and the interactive
 * WebView only replaces the picture once it has fully painted, invisibly.
 * Fast flipping can then never land on a white sheet or a spinner: at
 * worst it lands on the picture, which is the page.
 *
 * The picture is keyed by everything that changes how the page looks:
 * page number, night palette, tajweed colours, and the sheet size it was
 * drawn on. A different key simply photographs again.
 */

export type PageSnapshotKey = {
  pageNumber: number;
  isDark: boolean;
  showTajweed: boolean;
  canvasWidth: number;
  canvasHeight: number;
};

const SNAPSHOT_DIRECTORY = 'mushaf-page-snapshots';

/** Bump when the capture drawing changes, so old pictures are retaken. */
const SNAPSHOT_VERSION = 1;

export function pageSnapshotFileName(key: PageSnapshotKey): string {
  return [
    `p${key.pageNumber}`,
    key.isDark ? 'dark' : 'light',
    key.showTajweed ? 'tajweed' : 'plain',
    `${Math.round(key.canvasWidth)}x${Math.round(key.canvasHeight)}`,
    `v${SNAPSHOT_VERSION}`,
  ].join('-') + '.jpg';
}

/** Pictures known to exist this session, so slots never stat the disk twice. */
const knownSnapshots = new Set<string>();
/** Keys whose photograph is already being taken, one page at a time. */
let captureInFlight: string | null = null;

function snapshotFile(key: PageSnapshotKey): File | null {
  try {
    return new File(new Directory(Paths.cache, SNAPSHOT_DIRECTORY), pageSnapshotFileName(key));
  } catch {
    return null;
  }
}

/** The picture's file address when it exists, else null. Synchronous. */
export function pageSnapshotUri(key: PageSnapshotKey): string | null {
  const name = pageSnapshotFileName(key);
  const file = snapshotFile(key);
  if (!file) {
    return null;
  }
  if (knownSnapshots.has(name)) {
    return file.uri;
  }
  try {
    if (file.exists && (file.size ?? 0) > 0) {
      knownSnapshots.add(name);
      return file.uri;
    }
  } catch {
    // A picture that cannot be checked is treated as absent; the page
    // still paints from its WebView exactly as before.
  }
  return null;
}

/**
 * Whether this page should photograph itself now: no picture yet, and no
 * other page is mid-photograph (canvas drawing plus JPEG encoding on
 * several pages at once would steal the very frames flipping needs).
 */
export function claimPageSnapshotCapture(key: PageSnapshotKey): boolean {
  const name = pageSnapshotFileName(key);
  if (captureInFlight !== null || pageSnapshotUri(key) !== null) {
    return false;
  }
  captureInFlight = name;
  return true;
}

export function releasePageSnapshotCapture(key: PageSnapshotKey): void {
  if (captureInFlight === pageSnapshotFileName(key)) {
    captureInFlight = null;
  }
}

/** Stores a photographed page (JPEG base64 from the document). */
export function savePageSnapshot(key: PageSnapshotKey, jpegBase64: string): boolean {
  try {
    const directory = new Directory(Paths.cache, SNAPSHOT_DIRECTORY);
    if (!directory.exists) {
      directory.create({ intermediates: true, idempotent: true });
    }
    const file = snapshotFile(key);
    if (!file) {
      return false;
    }
    file.create({ overwrite: true, intermediates: true });
    file.write(jpegBase64, { encoding: 'base64' });
    knownSnapshots.add(pageSnapshotFileName(key));
    return true;
  } catch {
    return false;
  } finally {
    releasePageSnapshotCapture(key);
  }
}

/**
 * The script injected into a painted page to photograph itself.
 *
 * It redraws the page's own text elements onto a canvas at twice the
 * sheet size: every word, ayah marker and basmala word with the exact
 * font and colour the document computed for it (the per-page colour font
 * carries the tajweed colours in its glyphs), the header and footer
 * labels, and the surah-title art. Overlays (selection, highlights,
 * recitation, memorisation blur) are deliberately not drawn — the
 * picture is the plain printed page, and the live document paints those
 * over it once ready. Any failure posts nothing and the page simply has
 * no picture yet; it is retried on a later visit.
 */
export function buildSnapshotCaptureScript(): string {
  return `(function () {
  try {
    if (window.__mushafSnapshotDone) return true;
    window.__mushafSnapshotDone = true;
    var page = document.querySelector('.page');
    if (!page) return true;
    var scale = 2;
    var width = page.clientWidth;
    var height = page.clientHeight;
    if (!width || !height) return true;
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    var ctx = canvas.getContext('2d');
    if (!ctx) return true;
    ctx.scale(scale, scale);
    var bodyStyle = getComputedStyle(document.body);
    ctx.fillStyle = bodyStyle.backgroundColor || '#fffdf7';
    ctx.fillRect(0, 0, width, height);
    var pageRect = page.getBoundingClientRect();
    function drawText(el) {
      var text = (el.textContent || '').trim();
      if (!text) return;
      var rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var cs = getComputedStyle(el);
      ctx.save();
      var line = el.closest ? el.closest('.line, .opening-basmala') : null;
      if (line) {
        var filter = getComputedStyle(line).filter;
        if (filter && filter !== 'none') ctx.filter = filter;
      }
      ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      ctx.fillStyle = cs.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = 'rtl';
      ctx.fillText(text, rect.left - pageRect.left + rect.width / 2, rect.top - pageRect.top + rect.height / 2);
      ctx.restore();
    }
    function finish() {
      try {
        var dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        var base64 = dataUrl.split(',')[1];
        if (base64 && window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'snapshot', jpegBase64: base64 }));
        }
      } catch (e) {}
    }
    var art = document.querySelector('.st-art');
    var artUrl = null;
    var artRect = null;
    if (art) {
      var bg = getComputedStyle(art).backgroundImage || '';
      var match = bg.match(/url\\("?(data:[^")]+)"?\\)/);
      if (match) {
        artUrl = match[1];
        artRect = art.getBoundingClientRect();
      }
    }
    function drawAll() {
      var texts = document.querySelectorAll('.word, .ayah-marker, .basmala-word, .header-label, .page-number, .st-label, .st-value, .st-name');
      for (var i = 0; i < texts.length; i += 1) drawText(texts[i]);
      finish();
    }
    if (artUrl && artRect) {
      var img = new Image();
      img.onload = function () {
        try {
          ctx.drawImage(img, artRect.left - pageRect.left, artRect.top - pageRect.top, artRect.width, artRect.height);
        } catch (e) {}
        drawAll();
      };
      img.onerror = drawAll;
      img.src = artUrl;
    } else {
      drawAll();
    }
  } catch (e) {}
  return true;
})();`;
}
