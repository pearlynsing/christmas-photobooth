// Draws the photostrips: background, hand-drawn borders, photo windows and the illustrated decor
// for each design. The same renderer makes the final strip, the design-picker previews and the
// little strips on the format cards, so they always match. Everything is in strip px (see STRIPS).
import { CONFIG, DESIGNS, STRIPS } from './config.js';

const ASSETS = [
  'green-bells', 'green-holly', 'green-tree', 'green-merry',
  'red-bauble-round', 'red-bauble-drop', 'red-candy-heart', 'red-gifts', 'red-joy',
  'winter-lights', 'winter-snowman', 'winter-flake-big', 'winter-flake-small', 'winter-drift', 'winter-snow-text',
];
const images = {};
let ready = null;

/** Load the decor images once (resolves even if one fails, so a strip is always produced). */
export function loadStripAssets() {
  ready ??= Promise.all(ASSETS.map((name) => new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => resolve();
    img.src = `assets/strip/${name}.png`;
    images[name] = img;
  })));
  return ready;
}

// ---------- small helpers ----------

/** Seeded random numbers, so a design always comes out the same (preview = final strip). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Draw an image centred at (cx, cy), `w` wide, rotated by `deg`. */
function place(ctx, name, cx, cy, w, deg = 0) {
  const img = images[name];
  if (!img?.naturalWidth) return;
  const h = (w * img.naturalHeight) / img.naturalWidth;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
}
/** Image height for a given width. */
function heightOf(name, w) {
  const img = images[name];
  return img?.naturalWidth ? (w * img.naturalHeight) / img.naturalWidth : 0;
}

/** Stroke a list of points like a coloured pencil: a main line plus a lighter, offset pass. */
function pencil(ctx, pts, color, width, closed = false) {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
    if (closed) ctx.closePath();
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.globalAlpha = 0.92;
  path();
  ctx.stroke();
  ctx.translate(0.35, 0.3);
  ctx.lineWidth = width * 0.55;
  ctx.globalAlpha = 0.35;
  path();
  ctx.stroke();
  ctx.restore();
}

/** Points along a slightly wobbly rectangle. */
function wobblyRect(r, x, y, w, h, wob = 0.6) {
  const pts = [];
  const edge = (x0, y0, x1, y1) => {
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.round(len / 7));
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    for (let i = 0; i < n; i++) {
      const t = i / n, j = (r() - 0.5) * 2 * wob;
      pts.push([x0 + (x1 - x0) * t + nx * j, y0 + (y1 - y0) * t + ny * j]);
    }
  };
  edge(x, y, x + w, y);
  edge(x + w, y, x + w, y + h);
  edge(x + w, y + h, x, y + h);
  edge(x, y + h, x, y);
  pts.push(pts[0]);
  return pts;
}

/** Dashed hand-drawn squiggles along a straight line (green design). */
function squiggles(ctx, r, x0, y0, x1, y1, color) {
  const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
  let s = r() * 10;
  while (s < len - 10) {
    const seg = Math.min(len - s, 26 + r() * 34), phase = r() * Math.PI * 2, amp = 2 + r() * 1.1;
    const pts = [];
    for (let t = 0; t <= seg; t += 1.5) {
      const off = amp * Math.sin(phase + (t / 13) * Math.PI * 2) + (r() - 0.5) * 0.5;
      pts.push([x0 + ux * (s + t) - uy * off, y0 + uy * (s + t) + ux * off]);
    }
    if (pts.length > 2) pencil(ctx, pts, color, 1.7);
    s += seg + 7 + r() * 8;
  }
}

/** A continuous chain of little cursive loops along a straight line (presents design). */
function loops(ctx, r, x0, y0, x1, y1, color) {
  const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
  const R = 1.35; // advance per radian -> about 8.5 px per loop
  const pts = [];
  let d = 3.1;
  for (let th = 0; R * th - d * Math.sin(th) < len - 4; th += 0.18) {
    if (th % (Math.PI * 2) < 0.18) d = 2.7 + r() * 0.9; // each loop a little different
    const a = 4 + R * th - d * Math.sin(th);
    const b = -d * Math.cos(th) + (r() - 0.5) * 0.25;
    pts.push([x0 + ux * a - uy * b, y0 + uy * a + ux * b]);
  }
  pencil(ctx, pts, color, 1.5);
}

/** Tiny four-pointed star. */
function twinkle(ctx, x, y, s, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x, y, x + s, y);
  ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y);
  ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fill();
  ctx.restore();
}

/** Crayon-paper grain over the background. */
function grain(ctx, r, w, h, light, dark) {
  ctx.save();
  for (let i = 0; i < (w * h) / 14; i++) {
    ctx.fillStyle = r() < 0.5 ? light : dark;
    ctx.fillRect(r() * w, r() * h, 0.6 + r() * 0.9, 0.6 + r() * 0.9);
  }
  ctx.restore();
}

/** A soft, bumpy pile of snow resting on a ledge from x0 to x1 at height y. */
function snowCap(ctx, r, x0, x1, y, depth) {
  const pts = [[x0, y + depth * 0.6]];
  for (let x = x0; x <= x1; x += 5 + r() * 7) pts.push([x, y - depth * (0.35 + r() * 0.65)]);
  pts.push([x1, y - depth * 0.3], [x1, y + depth * 0.6]);
  // drippy underside
  for (let x = x1; x >= x0; x -= 9 + r() * 10) pts.push([x, y + depth * (0.45 + r() * 0.55)]);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  }
  ctx.closePath();
  ctx.fillStyle = '#fbfdff';
  ctx.shadowColor = 'rgba(70, 100, 170, 0.35)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 1;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(140, 170, 225, 0.8)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

// ---------- layout ----------

function layoutOf(format) {
  const s = STRIPS[format];
  const last = s.slots[s.slots.length - 1];
  const first = s.slots[0];
  return {
    ...s,
    m: first.x / 2, // middle of the outer margin
    left: first.x, right: first.x + first.w,
    bottom: last.y + last.h, // top of the lettering area
    // where the side decorations sit: between the photos, or halfway down a single photo
    midY: s.slots.length > 1 ? (s.slots[0].y + s.slots[0].h + s.slots[1].y) / 2 : first.y + first.h / 2,
  };
}

function drawPhotos(ctx, L, photos) {
  L.slots.forEach((slot, i) => {
    const photo = photos[i];
    if (photo) {
      // Cover-fit the whole slot; the hand-drawn frame is then drawn over the outer few px,
      // so what shows is (almost exactly) what the camera's crop guide showed.
      const sc = Math.max(slot.w / photo.width, slot.h / photo.height);
      const sw = slot.w / sc, sh = slot.h / sc;
      ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, slot.x, slot.y, slot.w, slot.h);
    } else {
      ctx.fillStyle = '#d9d9d9';
      ctx.fillRect(slot.x, slot.y, slot.w, slot.h);
    }
  });
}

// ---------- the three designs ----------

const DRAW = {
  green(ctx, L, photos, r) {
    const { w, h } = L;
    const cream = '#f4e6c1';
    ctx.fillStyle = DESIGNS.green.bg;
    ctx.fillRect(0, 0, w, h);
    grain(ctx, r, w, h, 'rgba(255,255,255,0.05)', 'rgba(0,0,0,0.07)');

    // cream squiggles round the photos
    squiggles(ctx, r, L.m, L.m + 4, L.m, L.bottom, cream);
    squiggles(ctx, r, w - L.m, L.m + 4, w - L.m, L.bottom, cream);
    squiggles(ctx, r, L.m + 8, L.m, w - L.m - 8, L.m, cream);
    if (L.slots.length > 1) squiggles(ctx, r, L.left + 6, L.midY, L.right - 6, L.midY, cream);

    drawPhotos(ctx, L, photos);
    for (const s of L.slots) pencil(ctx, wobblyRect(r, s.x + 1.6, s.y + 1.6, s.w - 3.2, s.h - 3.2), '#e2bf55', 3, true);

    place(ctx, 'green-holly', L.left + 22, L.midY - 2, 78, -14);
    place(ctx, 'green-bells', w - 52, 34, 104, 8);
    const treeW = 108, treeH = heightOf('green-tree', treeW);
    place(ctx, 'green-tree', w - 72, h - 10 - treeH / 2, treeW, 2);
    const textW = 268;
    place(ctx, 'green-merry', 24 + textW / 2, (L.bottom + h) / 2 + 2, textW, -4);
  },

  red(ctx, L, photos, r) {
    const { w, h } = L;
    const cream = '#f6e4c4';
    ctx.fillStyle = DESIGNS.red.bg;
    ctx.fillRect(0, 0, w, h);
    grain(ctx, r, w, h, 'rgba(255,255,255,0.05)', 'rgba(0,0,0,0.08)');

    // cursive loops round the photos
    loops(ctx, r, L.m, L.bottom + L.m, L.m, L.m, cream);
    loops(ctx, r, L.m, L.m, w - L.m, L.m, cream);
    loops(ctx, r, w - L.m, L.m, w - L.m, L.bottom + L.m, cream);
    loops(ctx, r, w - L.m, L.bottom + L.m, L.m, L.bottom + L.m, cream);
    if (L.slots.length > 1) loops(ctx, r, L.left + 4, L.midY, L.right - 4, L.midY, cream);

    drawPhotos(ctx, L, photos);
    for (const s of L.slots) pencil(ctx, wobblyRect(r, s.x + 1.4, s.y + 1.4, s.w - 2.8, s.h - 2.8), '#efd9ad', 2.6, true);

    // baubles hanging from the top edge
    const round = 36, drop = 40;
    place(ctx, 'red-bauble-round', w - 88, heightOf('red-bauble-round', round) / 2 - 1, round, 0);
    place(ctx, 'red-bauble-drop', w - 46, heightOf('red-bauble-drop', drop) / 2 - 1, drop, 0);
    place(ctx, 'red-candy-heart', L.left + 20, L.midY - 4, 66, -12);
    const giftW = 160, giftH = heightOf('red-gifts', giftW);
    place(ctx, 'red-gifts', 20 + giftW / 2, h - 12 - giftH / 2, giftW, -2);
    place(ctx, 'red-joy', w - 26 - 112, (L.bottom + h) / 2 + 6, 224, 3);
  },

  winter(ctx, L, photos, r) {
    const { w, h } = L;
    ctx.fillStyle = DESIGNS.winter.bg;
    ctx.fillRect(0, 0, w, h);
    grain(ctx, r, w, h, 'rgba(255,255,255,0.12)', 'rgba(60,90,160,0.05)');
    // light falling snow
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.55 + r() * 0.4})`;
      ctx.beginPath();
      ctx.arc(r() * w, r() * h, 0.8 + r() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // frosty band with little white stars round each photo
    const band = 7;
    for (const s of L.slots) {
      ctx.fillStyle = '#a6bdee';
      ctx.fillRect(s.x - band, s.y - band, s.w + 2 * band, s.h + 2 * band);
      pencil(ctx, wobblyRect(r, s.x - band, s.y - band, s.w + 2 * band, s.h + 2 * band, 0.5), '#8ea8e3', 1.2, true);
      const per = 2 * (s.w + s.h) + 8 * band, step = 11;
      for (let d = r() * step; d < per; d += step) {
        const o = s.x - band / 2, t = s.y - band / 2, W = s.w + band, H = s.h + band;
        let x, y;
        if (d < W) { x = o + d; y = t; }
        else if (d < W + H) { x = o + W; y = t + d - W; }
        else if (d < 2 * W + H) { x = o + W - (d - W - H); y = t + H; }
        else if (d < 2 * (W + H)) { x = o; y = t + H - (d - 2 * W - H); }
        else continue;
        twinkle(ctx, x, y, 1.6 + r() * 0.8, 'rgba(255,255,255,0.95)');
      }
    }
    drawPhotos(ctx, L, photos);
    for (const s of L.slots) pencil(ctx, wobblyRect(r, s.x + 1.2, s.y + 1.2, s.w - 2.4, s.h - 2.4), '#5b7666', 1.6, true);

    // snow resting on the ledge under each photo
    for (const s of L.slots) snowCap(ctx, r, s.x - band + 2, s.x + s.w + band - 2, s.y + s.h + band / 2, 7.5);

    // fairy lights draped across the top-left corner
    place(ctx, 'winter-lights', 112, 50, 236, -9);
    place(ctx, 'winter-flake-big', w - 36, L.midY + 8, 52, 12);
    place(ctx, 'winter-flake-small', w - 66, L.midY - 22, 30, -10);

    // ground snow, snowman and lettering
    const driftW = 230, driftH = heightOf('winter-drift', driftW);
    place(ctx, 'winter-drift', w - driftW / 2 + 20, h - driftH / 2 + 10, driftW, 0);
    const manW = 100, manH = heightOf('winter-snowman', manW);
    place(ctx, 'winter-snowman', w - 74, h - 18 - manH / 2, manW, 3);
    place(ctx, 'winter-snow-text', 26 + 122, (L.bottom + h) / 2 + 2, 244, -4);
  },
};

/**
 * Draw a strip into `ctx` at strip-px scale (caller scales the context).
 * Photos that are missing show the grey placeholder.
 */
export function drawStrip(ctx, format, designKey, photos = []) {
  const L = layoutOf(format);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, L.w, L.h);
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  DRAW[designKey](ctx, L, photos, rng(designKey.length * 7919 + format * 104729));
  ctx.restore();
}

/** Render a strip to a new canvas at `scale` × strip px. */
export async function renderStrip(format, designKey, photos = [], scale = CONFIG.stripExportScale) {
  await loadStripAssets();
  const L = STRIPS[format];
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(L.w * scale);
  canvas.height = Math.round(L.h * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  drawStrip(ctx, format, designKey, photos);
  return canvas;
}

/** The finished photostrip for saving and the final screen. */
export function composeStrip(format, designKey, photos) {
  return renderStrip(format, designKey, photos);
}

/** Small preview image (data URL) of an empty strip, for the format cards and design picker. */
const previewCache = new Map();
export async function stripPreview(format, designKey, scale = 2) {
  const key = `${format}-${designKey}-${scale}`;
  if (!previewCache.has(key)) {
    previewCache.set(key, renderStrip(format, designKey, [], scale).then((c) => c.toDataURL('image/png')));
  }
  return previewCache.get(key);
}
