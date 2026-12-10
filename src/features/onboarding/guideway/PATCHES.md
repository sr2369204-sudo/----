# guideway 0.4.1, vendored

This is the published source of [guideway](https://github.com/claudiusararu/guideway)
0.4.1 (`src/`, the same files the `react-native` field points Metro at), copied in
so the tour can be fixed on device. The `guideway` package is still listed in
`package.json` but nothing imports it any more.

Only the changes below differ from upstream. Everything else is untouched, so a
future upgrade means diffing this folder against the release and re-applying them.

## 1. No status-bar shift on the spotlight rect (`TourProvider.tsx`, `measure.ts`)

Upstream added `insets.top` to every measured rect on Android, on the theory that
the overlay is edge-to-edge while `measureInWindow` reports from below the status
bar. The overlay renders inside the app's own root view, in the same window space
as the target, so the shift moved every spotlight hole down by the cutout height:
the hole sat below the element it was pointing at, and the tooltip followed it.

Now the rect is used as measured, on every platform.

## 2. Measure until the target holds still (`measure.ts`, `TourProvider.tsx`)

A step measured its target exactly once. That single read raced the screen: a
Stack push, an auto-scroll, or a card laying out one frame late gave a rect that
was missing or about to move, so the spotlight either never appeared (the step
looked frozen, with a tooltip floating over nothing) or landed where the element
used to be.

`measureStable` now reads until the same rect comes back twice, up to 20 times at
70 ms. `SCROLL_SETTLE` drops from 350 ms to 120 ms because the polling loop
follows the scroll to rest instead of guessing when it finished.

## 3. A step change no longer re-renders the app (`context.ts`, `TourProvider.tsx`, `hooks/useTourTarget.ts`)

The registry of tour targets used to live in the main context, whose value
changes on every step and on every spotlight move. Every screen that marks a
view for the tour therefore re-rendered once or twice per step, and on a phone
that is what made the box feel like it was dragging itself into place.

The registry now has its own context that never changes. A second addition,
`getTourStatus` / `subscribeTourStatus` / `startTour` / `stopTour`, lets a
screen react to the tour from an effect instead of subscribing to it, so
starting a chapter or noticing the tour ended costs no render at all.

## 4. A step whose target cannot be measured still shows its card (`TourProvider.tsx`, `overlay/position.ts`)

The tooltip was only rendered when a target rect existed, so a step pointing at
something off-screen, not mounted, or behind a condition left a dim screen with
nothing on it and no way forward. Such a step now falls back to a centred rect:
the card is always there and the buttons always work.

A rect that measures fine but sits **outside the window** (a header above the
fold once the tour has scrolled the page down) is the same dead end, and the
centred fallback never saw it because the measurement was not null. `reveal()`
now treats any rect outside the window as unmeasurable and shows the centred
card, and `resolveTooltipPosition` clamps the card's `top` into the safe area
for the same reason: a card that overlaps its target is still usable, one drawn
above the screen is not.

## 5. Movement is quicker (`TourProvider.tsx`)

`MOVE` 260ms -> 180ms, `ENTER` 200ms -> 140ms.

## 6. A visible target costs one confirm, not a scroll (`TourProvider.tsx`)

Every step scrolled its target to the middle of the screen, even when the target
was already fully visible, then waited 120 ms and polled for two equal reads
70 ms apart. That is ~400 ms of nothing before the card moves, and up to 1.4 s
when the scroll was still running, which is what made pressing التالي feel slow.

Now a step reads its target twice back to back (16 ms apart, enough to know it is
not mid-layout). If the rect is already inside the window, that is the answer and
the card moves immediately. The scroll, the settle and the polling loop are kept
only for a target that is off-screen, missing, or still moving because of a
scroll the tour itself started (`SCROLL_FLIGHT`).
