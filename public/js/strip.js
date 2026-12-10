// Builds the finished photostrip (design colours + photos fitted into the slots).
import { CONFIG, DESIGNS, STRIPS } from './config.js';

/**
 * @param {1|2} format
 * @param {keyof DESIGNS} designKey
 * @param {HTMLCanvasElement[]} photos
 * @returns {HTMLCanvasElement}
 */
export function composeStrip(format, designKey, photos) {
  const strip = STRIPS[format];
  const design = DESIGNS[designKey];
  const S = CONFIG.stripExportScale;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(strip.w * S);
  canvas.height = Math.round(strip.h * S);
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);
  ctx.imageSmoothingQuality = 'high';

  ctx.fillStyle = design.bg;
  ctx.fillRect(0, 0, strip.w, strip.h);

  strip.slots.forEach((slot, i) => {
    const b = strip.border;
    const ix = slot.x + b, iy = slot.y + b, iw = slot.w - 2 * b, ih = slot.h - 2 * b;
    ctx.fillStyle = design.border;
    ctx.fillRect(slot.x, slot.y, slot.w, slot.h);
    ctx.fillStyle = '#d9d9d9';
    ctx.fillRect(ix, iy, iw, ih);

    const photo = photos[i];
    if (photo) {
      // Cover-fit (the camera already crops to this shape, so this is normally exact).
      const sc = Math.max(iw / photo.width, ih / photo.height);
      const sw = iw / sc, sh = ih / sc;
      ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, ix, iy, iw, ih);
    }
  });

  return canvas;
}
