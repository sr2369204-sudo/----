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

const snap = (value: number, step: number) => Math.round(value / step) * step;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * A sheet shaped like the device it will be read on, chosen once.
 *
 * One fixed 380×830 sheet left visible empty bands on tall phones (above
 * and below) and wide empty margins on tablets (left and right), because
 * fitting it whole into a differently-shaped slot can only centre it. So
 * the sheet's free dimension is derived from the slot's aspect — portrait
 * keeps the 380 width readers' font size is tuned to and takes the height
 * the slot's shape implies; sideways keeps the 380 height and takes the
 * implied width — snapped to a coarse bucket and clamped to sane sheets.
 * The result is still one fixed sheet: it is picked when the reader opens
 * (and re-picked only when the device turns or the shape class truly
 * changes, behind the veil), then never changes while reading, so the
 * no-relayout guarantee that killed the flash is untouched. Filling the
 * slot is then exact by construction, on phone and tablet alike.
 */
export function pageCanvasForSlot(
  scrollMode: boolean,
  slotWidth: number,
  slotHeight: number,
  insetX: number,
  insetY: number,
): PageCanvas {
  if (slotWidth <= 0 || slotHeight <= 0) {
    return pageCanvasForMode(scrollMode);
  }
  if (scrollMode) {
    const frameHeight = SCROLL_PAGE_CANVAS.height + insetY * 2;
    const width = clamp(snap((frameHeight * slotWidth) / slotHeight - insetX * 2, 10), 520, 1120);
    return { width, height: SCROLL_PAGE_CANVAS.height, scrollMode: true };
  }
  const frameWidth = PORTRAIT_PAGE_CANVAS.width + insetX * 2;
  const height = clamp(snap((frameWidth * slotHeight) / slotWidth - insetY * 2, 10), 480, 920);
  return { width: PORTRAIT_PAGE_CANVAS.width, height, scrollMode: false };
}

/**
 * Whether a newly measured slot shape should re-pick the sheet. Only a
 * mode swap (turning the phone, veiled) or a shape-class change (split
 * screen, folding) qualifies; panels opening, pager settle, and pixel
 * wobbles keep the sheet the pages were built on, so nothing rebuilds —
 * and nothing can flash — during ordinary reading.
 */
export function shouldRepickCanvas(
  current: PageCanvas,
  candidate: PageCanvas,
): boolean {
  if (current.scrollMode !== candidate.scrollMode) {
    return true;
  }
  const currentAspect = current.width / current.height;
  const candidateAspect = candidate.width / candidate.height;
  return Math.abs(candidateAspect / currentAspect - 1) > 0.3;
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

export type SlotSize = { width: number; height: number };

/**
 * The slot size the reader is locked to, given a newly measured one.
 *
 * The container's measured size is not stable on a real phone: swiping
 * summons and dismisses the system bars, and each appearance or
 * disappearance re-measures the container a few dozen pixels taller or
 * shorter. Re-fitting the sheet to every such measurement made the page
 * visibly grow, shrink, and shift its margins back and forth while
 * reading and turning — the sheet was fixed, but its scale was not.
 *
 * So the first real measurement locks the slot for the whole reading
 * session in that orientation. Later measurements are ignored entirely
 * (the locked object itself is returned, so no state changes and nothing
 * re-renders) unless the device truly turns, the shape class changes
 * (split screen, folding — the same 30% aspect rule that re-picks the
 * sheet), or the whole slot scales by more than 30% (unfolding). During
 * the brief settle after such a change the caller passes `refining`, so
 * transient mid-rotation measurements can still converge on the final
 * size before the lock closes again behind the veil.
 */
export function resolveStableSlotSize(
  locked: SlotSize,
  next: SlotSize,
  refining = false,
): SlotSize {
  if (next.width <= 0 || next.height <= 0) {
    return locked;
  }
  if (locked.width <= 0 || locked.height <= 0 || refining) {
    return next;
  }
  const turned = locked.width > locked.height !== next.width > next.height;
  if (turned) {
    return next;
  }
  const lockedAspect = locked.width / locked.height;
  const nextAspect = next.width / next.height;
  if (Math.abs(nextAspect / lockedAspect - 1) > 0.3) {
    return next;
  }
  const widthRatio = next.width / locked.width;
  const heightRatio = next.height / locked.height;
  if (
    (widthRatio > 1.3 && heightRatio > 1.3) ||
    (widthRatio < 0.77 && heightRatio < 0.77)
  ) {
    return next;
  }
  return locked;
}
