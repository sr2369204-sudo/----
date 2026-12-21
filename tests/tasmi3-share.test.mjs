import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildTasmi3ShareIntent,
  recordingExportName,
  recordingMimeType,
} from '../src/features/reader/services/tasmi3-share.ts';

test('m4a recordings share as audio/mp4, not a wildcard', () => {
  assert.equal(recordingMimeType('file:///docs/recordings/tasmi3-abc.m4a'), 'audio/mp4');
  assert.equal(recordingMimeType('file:///docs/take.MP3'), 'audio/mpeg');
  assert.equal(recordingMimeType('file:///docs/take.unknown'), 'audio/*');
  assert.equal(recordingMimeType('file:///docs/no-extension'), 'audio/*');
});

test('fallback intent carries the content Uri in data with a read grant', () => {
  const intent = buildTasmi3ShareIntent(
    'content://com.mohamedsaeed7.mushaf.provider/recordings/tasmi3-abc.m4a',
    'file:///docs/recordings/tasmi3-abc.m4a',
  );
  assert.equal(intent.action, 'android.intent.action.SEND');
  assert.equal(
    intent.data,
    'content://com.mohamedsaeed7.mushaf.provider/recordings/tasmi3-abc.m4a',
  );
  assert.equal(intent.type, 'audio/mp4');
  assert.equal(intent.flags, 1);
  assert.equal(intent.extra['android.intent.extra.STREAM'], intent.data);
});

test('export name is extensionless and dated, as SAF createFileAsync expects', () => {
  const name = recordingExportName(new Date(2026, 11, 21, 23, 51).toISOString());
  assert.equal(name, 'tasmi3-20261221-2351');
  assert.equal(recordingExportName('not-a-date'), 'tasmi3-recording');
});
