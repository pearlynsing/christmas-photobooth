// Tweak the booth's behaviour here.
export const CONFIG = {
  /** Seconds a hand must hover over the camera button before the countdown starts. */
  dwellSeconds: 2,
  /** Countdown numbers shown before the photo is taken. */
  countdownFrom: 3,
  /** How many hands can be tracked at once (each can carry a sticker). */
  maxHands: 2,
  /**
   * Hand cursor smoothing (One Euro filter). Lower minCutoff = steadier when the hand is still;
   * higher beta = less lag when it moves quickly.
   */
  cursorFilter: { minCutoff: 1.0, beta: 0.02 },
  /** Seconds a hand must show an open palm before it can use the controls (one person at a time). */
  palmSeconds: 2,
  /** Seconds the controlling person's hands can be out of view before someone else can take over. */
  releaseSeconds: 3,
  /**
   * Part of the camera picture (as a fraction from each edge) that maps to the screen edges.
   * Hands near the edge of a webcam's view are tracked poorly, so a small margin lets people
   * reach the stickers and the camera button at the bottom without stretching.
   */
  handMarginX: 0.12,
  handMarginY: 0.1,
  /** Printed size of a photostrip and the resolution it is saved at (54 × 85 mm at 600 dpi = 1276 × 2008 px). */
  stripPrint: { widthMm: 54, heightMm: 85, dpi: 600 },
  /** Also open the browser's print dialog after saving the strip. */
  printAfterSave: false,
};

// Photostrip designs. The decor for each one is drawn in strip.js; `bg` is the strip's background.
export const DESIGNS = {
  green: { label: 'Green Christmas', bg: '#2b4a2c' },
  red: { label: 'Red Joy', bg: '#7d2722' },
  winter: { label: 'Winter Wonderland', bg: '#c6d6f6' },
};

// Strip geometry from the final screens (design px). Slot rects include their 4px border.
// Strips are exactly 54 × 85 mm in shape, so the height follows from the width.
const STRIP_RATIO = 85 / 54;
export const STRIPS = {
  1: { w: 468.968, h: 468.968 * STRIP_RATIO, border: 4, slots: [{ x: 17.64, y: 17.64, w: 434.42, h: 555.705 }] },
  2: {
    w: 473, h: 473 * STRIP_RATIO, border: 4,
    slots: [
      { x: 17.79, y: 17.79, w: 437.822, h: 271.45 },
      { x: 17.79, y: 306.93, w: 437.822, h: 271.45 },
    ],
  },
};

/** Width / height of the photo area inside a slot (what the camera crop must match). */
export function slotAspect(format) {
  const s = STRIPS[format];
  const slot = s.slots[0];
  return (slot.w - 2 * s.border) / (slot.h - 2 * s.border);
}
