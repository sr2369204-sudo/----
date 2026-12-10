import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveTooltipPosition } from '../src/features/onboarding/guideway/overlay/position.ts';

const screen = { width: 400, height: 800 };
const tooltip = { width: 320, height: 200 };
const insets = { top: 24, right: 0, bottom: 16, left: 0 };

test('a card under a visible target sits below it', () => {
  const pos = resolveTooltipPosition({
    target: { x: 40, y: 200, width: 320, height: 60 },
    tooltip,
    screen,
    insets,
    preferred: 'bottom',
  });
  assert.equal(pos.placement, 'bottom');
  assert.equal(pos.top, 200 + 60 + 12 + 8);
});

test('a target above the fold still puts the card on the screen', () => {
  // The streak row after the tour scrolled the page down: the rect is off the
  // top of the window. The card used to be painted at a negative top, which on
  // device is a dim screen with nothing on it.
  const pos = resolveTooltipPosition({
    target: { x: 40, y: -300, width: 200, height: 40 },
    tooltip,
    screen,
    insets,
    preferred: 'bottom',
  });
  assert.ok(pos.top >= insets.top, `top ${pos.top} is inside the safe area`);
  assert.ok(pos.top + tooltip.height <= screen.height - insets.bottom);
});

test('a target below the fold still puts the card on the screen', () => {
  const pos = resolveTooltipPosition({
    target: { x: 40, y: 1400, width: 320, height: 60 },
    tooltip,
    screen,
    insets,
    preferred: 'bottom',
  });
  assert.ok(pos.top >= insets.top, `top ${pos.top} is inside the safe area`);
  assert.ok(pos.top + tooltip.height <= screen.height - insets.bottom);
});

test('a card taller than the window pins to the top margin instead of going negative', () => {
  const pos = resolveTooltipPosition({
    target: { x: 40, y: 300, width: 320, height: 60 },
    tooltip: { width: 320, height: 1200 },
    screen,
    insets,
    preferred: 'top',
  });
  // minTop is the top inset plus the 12px edge margin.
  assert.equal(pos.top, insets.top + 12);
});
