/**
 * The fixed page canvas: the structural answer to the page-turn flash.
 *
 * A mushaf page is a printed sheet. It does not change shape when the pager
 * settles, when a panel opens, or when the phone's box wobbles by a pixel —
 * yet the old page document was fluid (`width: 100%`, container queries, a
 * JS fit measuring the live box, a ResizeObserver re-fitting after paint).
 * Every size wobble therefore re-laid-out and re-painted the text, and the
 * reader saw that as a flash and a lag on every turn, however the hiding
 * around it was patched.
 *
 * So the page is now built once, at one fixed reference size per mode, and
 * never laid out again. The only thing that adapts to the phone is a visual
 * transform scale on the native container — compositor work that cannot
 * re-flow, re-fit, hide, or re-paint the document. Turning the phone swaps
 * the canvas (portrait sheet ↔ sideways sheet) behind the rotation veil;
 * ordinary reading, in either mode, touches nothing.
 *
 * The portrait sheet is deliberately tall (380×830): the fitted font is
 * capped by row height on real phones, so a tall sheet keeps the text the
 * size readers already have once scaled to the slot width, instead of
 * shrinking it to a printed page's aspect inside a tall screen.
 */
export type PageCanvas = {
  /** Reference width of the page document, in CSS pixels. Never changes. */
  width: number;
  /** Reference height of the page document, in CSS pixels. Never changes. */
  height: number;
  /** Sideways: the sheet is wide and its content scrolls inside it. */
  scrollMode: boolean;
};

export const PORTRAIT_PAGE_CANVAS: PageCanvas = {
  width: 380,
  height: 830,
  scrollMode: false,
};

export const SCROLL_PAGE_CANVAS: PageCanvas = {
  width: 830,
  height: 380,
  scrollMode: true,
};

export function pageCanvasForMode(scrollMode: boolean): PageCanvas {
  return scrollMode ? SCROLL_PAGE_CANVAS : PORTRAIT_PAGE_CANVAS;
}

export type CanvasFit = {
  /** Visual scale from reference pixels to slot pixels. Transform only. */
  scale: number;
  /** Top-left of the scaled frame inside the slot, in slot pixels. */
  offsetX: number;
  offsetY: number;
  /** Frame size including its insets, in reference pixels. */
  frameWidth: number;
  frameHeight: number;
};

/**
 * How a fixed canvas sits inside a slot of a given size: scaled to fit
 * whole (never cropped, never stretched) and centred. This is the entire
 * adaptation to the phone — a scale and an offset, applied as a transform.
 */
export function fitPageCanvas(
  canvas: PageCanvas,
  slotWidth: number,
  slotHeight: number,
  insetX: number,
  insetY: number,
): CanvasFit {
  const frameWidth = canvas.width + insetX * 2;
  const frameHeight = canvas.height + insetY * 2;
  if (slotWidth <= 0 || slotHeight <= 0) {
    return { scale: 1, offsetX: 0, offsetY: 0, frameWidth, frameHeight };
  }
  const scale = Math.min(slotWidth / frameWidth, slotHeight / frameHeight);
  return {
    scale,
    offsetX: (slotWidth - frameWidth * scale) / 2,
    offsetY: (slotHeight - frameHeight * scale) / 2,
    frameWidth,
    frameHeight,
  };
}

export type CanvasRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * A rect reported from inside the document (reference pixels, origin at the
 * page area) expressed in slot pixels, where the host positions its tools.
 * The frame inset is part of the offset: the document starts inside it.
 */
export function canvasRectToSlot(
  rect: CanvasRect,
  fit: CanvasFit,
  insetX: number,
  insetY: number,
): CanvasRect {
  return {
    x: fit.offsetX + (insetX + rect.x) * fit.scale,
    y: fit.offsetY + (insetY + rect.y) * fit.scale,
    width: rect.width * fit.scale,
    height: rect.height * fit.scale,
  };
}

/**
 * Whether a new slot size is only a wobble of the old one. A wobble is
 * ignored entirely — no state change, no re-render, no new transform — so
 * the pager's settle can never reach the page. A real change (rotation,
 * split screen) is larger than this and only ever re-scales the transform.
 */
export function isSlotSizeWobble(
  previous: { width: number; height: number },
  next: { width: number; height: number },
  threshold = 2,
): boolean {
  if (previous.width <= 0 || previous.height <= 0) {
    return false;
  }
  return (
    Math.abs(next.width - previous.width) <= threshold &&
    Math.abs(next.height - previous.height) <= threshold
  );
}
