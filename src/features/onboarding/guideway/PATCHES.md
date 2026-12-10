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
