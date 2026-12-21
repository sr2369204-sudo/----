import assert from 'node:assert/strict';
import test from 'node:test';

import { tasmi3Blurred, tasmi3Transition } from '../src/features/reader/services/tasmi3-session.ts';

test('starting a take blurs the page, stopping reveals it for review', () => {
  let phase = 'idle';
  assert.equal(tasmi3Blurred(phase), false);
  phase = tasmi3Transition(phase, 'start');
  assert.equal(phase, 'recording');
  assert.equal(tasmi3Blurred(phase), true);
  phase = tasmi3Transition(phase, 'stop');
  assert.equal(phase, 'reviewing');
  assert.equal(tasmi3Blurred(phase), false);
});

test('re-recording from review blurs again', () => {
  assert.equal(tasmi3Transition('reviewing', 'start'), 'recording');
});

test('cancel and exit never leave the page blurred', () => {
  assert.equal(tasmi3Transition('recording', 'cancel'), 'idle');
  assert.equal(tasmi3Transition('recording', 'exit'), 'idle');
  assert.equal(tasmi3Transition('reviewing', 'exit'), 'idle');
});

test('backgrounding mid-take ends it like a stop, keeping the recording', () => {
  assert.equal(tasmi3Transition('recording', 'background'), 'reviewing');
  assert.equal(tasmi3Transition('idle', 'background'), 'idle');
});

test('stray events do not open the microphone', () => {
  assert.equal(tasmi3Transition('idle', 'stop'), 'idle');
  assert.equal(tasmi3Transition('recording', 'start'), 'recording');
});
