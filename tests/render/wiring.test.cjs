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

// The tap has to be answered by the button itself. A frozen mic for the second
// between the tap and the first phrase is what made the session look dead.
test('the mic button spins and cannot be tapped again while the tap is being served', () => {
  const source = read(READER);
  assert.match(source, /busy=\{live\.starting\}/, 'the recitation button must be told the tap is in progress');
  assert.match(source, /disabled=\{busy\}/, 'a second tap must do nothing');
  assert.match(source, /\{busy \? \(/, 'the busy button shows a spinner instead of its icon');
});

test('the navbar answers the tap instead of showing the page number', () => {
  const source = read(READER);
  assert.match(source, /\{live\.starting\s*\n?\s*\?\s*'بجهز المحرك…'/,
    'the line must say what the tap is waiting for');
});

test('the status line is a tested module, not a private function in the screen', () => {
  const source = read(READER);
  assert.match(source, /import \{ recitationStatusLine \} from '@\/features\/recitation\/status-line'/);
  assert.doesNotMatch(source, /function recitationStatusLine\(/, 'one definition, in the module that is tested');
});
