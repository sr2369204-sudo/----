/**
 * The session flag has to travel from the reader hook, through the page strip,
 * down into the WebView. A component in the middle that forgets to forward it
 * compiles, runs, and leaves every word visible - which is exactly the bug this
 * file exists to catch. It reads the components' own source, because mounting
 * the whole reader needs the database, the router and the network.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const READER = 'src/app/reader.tsx';
const STRIP = 'src/features/reader/components/SwipePageViewer.tsx';

function elementBody(source, tag) {
  const match = source.match(new RegExp('<' + tag + '\\n([\\s\\S]*?)\\n\\s*/>'));
  assert.ok(match, 'expected a <' + tag + '> element in the source');
  return match[1];
}

test('the reader hands the session flag to the page strip', () => {
  const body = elementBody(read(READER), 'SwipePageViewer');
  assert.match(body, /recitationListening=\{live\.listening\}/);
});

test('the strip hands the session flag to every page, and only the current one gets it', () => {
  const body = elementBody(read(STRIP), 'PageSlot');
  assert.match(body, /recitationListening=\{isCurrent \? recitationListening : false\}/);
});

test('the page slot forwards the session flag down to the page itself', () => {
  const body = elementBody(read(STRIP), 'MushafPageViewer');
  assert.match(body, /recitationListening=\{recitationListening\}/,
    'PageSlot must pass recitationListening to MushafPageViewer, otherwise the page always believes no session is running');
});
