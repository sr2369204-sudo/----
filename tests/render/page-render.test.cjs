/**
 * The page is a WebView: the words are buttons inside a document the reader
 * builds, and "hide the words" means a class on that document's body. These
 * tests render the real component and run the real document, so a broken link
 * between the session flag and that class fails here instead of on a phone.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const { JSDOM } = require('jsdom');
const { build } = require('./build.cjs');

const built = build();
const { MushafPageViewer } = require(path.join(built, 'MushafPageViewer.cjs'));

function buildPage() {
  const words = [];
  for (let line = 1; line <= 15; line++) {
    words.push({ id: `1:${line}:1`, surahNumber: 1, ayahNumber: line, position: 1, charType: 'word', codeV2: `GLYPH_${line}`, textUthmani: `TOKEN_${line}`, lineNumber: line });
    words.push({ id: `1:${line}:2`, surahNumber: 1, ayahNumber: line, position: 2, charType: 'end', codeV2: `END_${line}`, textUthmani: '', lineNumber: line });
  }
  const lines = Array.from({ length: 15 }, (_, index) => ({ lineNumber: index + 1, words: words.filter((word) => word.lineNumber === index + 1) }));
  return {
    pageNumber: 1, juzNumber: 1, hizbNumber: 1, surahs: [], lines,
    ayahs: lines.map((line) => ({ surahNumber: 1, ayahNumber: line.lineNumber, words: line.words })),
  };
}

const FONTS = { fontUri: 'file:///cache/f.woff2', basmalaFontUri: 'file:///cache/b.woff2', fontBase64: '', basmalaFontBase64: '' };

function props(extra) {
  return Object.assign({
    page: buildPage(), fonts: FONTS, fontSize: 28, markerScale: 1.1, showTajweed: true,
    isDark: false, highlights: [], selectedElementIds: null,
    onWordPress() {}, onAyahPress() {}, onInteractionError() {},
  }, extra || {});
}

function mount(extra) {
  globalThis.__webViews = [];
  let renderer;
  TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(MushafPageViewer, props(extra))); });
  return { renderer, webView: globalThis.__webViews[0] };
}

test('the page is told to hide its words when a session starts', () => {
  const { renderer, webView } = mount({ recitationListening: false });
  assert.ok(webView, 'the WebView is mounted');
  assert.ok(!webView.injected.some((script) => script.includes('setRecitationListening?.(true)')), 'nothing hides the words before a session starts');
  TestRenderer.act(() => {
    renderer.update(React.createElement(MushafPageViewer, props({ recitationListening: true })));
  });
  assert.ok(webView.injected.some((script) => script.includes('setRecitationListening?.(true)')), `expected setRecitationListening(true), got ${JSON.stringify(webView.injected)}`);
});

test('a reloaded document is told again while the session is still running', () => {
  const { webView } = mount({ recitationListening: true });
  const before = webView.injected.length;
  TestRenderer.act(() => {
    webView.props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'ready' }) } });
  });
  const after = webView.injected.slice(before);
  assert.ok(after.some((script) => script.includes('setRecitationListening?.(true)')), `a page that reloads must be told the session is running, got ${JSON.stringify(after)}`);
});

test('the real document hides every word while listening, and shows them again after', () => {
  const { webView } = mount({ recitationListening: true });
  const html = webView.props.source.html;
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) { window.ReactNativeWebView = { postMessage() {} }; },
  });
  const { window } = dom;
  const words = window.document.querySelectorAll('.word');
  assert.ok(words.length > 0, 'the page renders word buttons');
  window.setRecitationListening(true);
  assert.equal(window.document.body.classList.contains('tasmi3-listening'), true);
  assert.ok(words[0].matches('body.tasmi3-listening .word'), 'the hiding rule matches the words');
  assert.equal(window.getComputedStyle(words[0]).opacity, '0', 'every word is invisible while listening');
  window.setRecitationListening(false);
  assert.equal(window.document.body.classList.contains('tasmi3-listening'), false);
  assert.notEqual(window.getComputedStyle(words[0]).opacity, '0', 'the words come back when the session stops');
});
