// Tweak the booth's behaviour here.
export const CONFIG = {
  /** Seconds a hand must hover over the camera button before the countdown starts. */
  dwellSeconds: 2,
  /** Countdown numbers shown before the photo is taken. */
  countdownFrom: 3,
  /** How many hands can be tracked at once (each can carry a sticker). */
  maxHands: 2,
  /** 0–1: higher follows the hand faster, lower is smoother. */
  cursorSmoothing: 0.45,
  /**
   * Part of the camera picture (as a fraction from each edge) that maps to the screen edges.
   * Hands near the edge of a webcam's view are tracked poorly, so a small margin lets people
   * reach the stickers and the camera button at the bottom without stretching.
   */
  handMarginX: 0.12,
  handMarginY: 0.1,
  /** Pixel scale of the saved photostrip relative to the on-screen design (3 ≈ 1400 × 2200 px). */
  stripExportScale: 3,
  /** Also open the browser's print dialog after saving the strip. */
  printAfterSave: false,
};

// Photostrip designs, colours taken from the Figma file.
export const DESIGNS = {
  green: { label: 'Green Christmas', bg: '#19431e', border: '#efc331' },
  red: { label: 'Red Joy', bg: '#9c191c', border: '#efc331' },
  winter: { label: 'Winter Wonderland', bg: '#bad8ff', border: '#2d6834' },
};

// Strip geometry from the final screens (design px). Slot rects include their 4px border.
export const STRIPS = {
  1: { w: 468.968, h: 738, border: 4, slots: [{ x: 17.64, y: 17.64, w: 434.42, h: 555.705 }] },
  2: {
    w: 473, h: 744.345, border: 4,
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
