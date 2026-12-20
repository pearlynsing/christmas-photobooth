// p5.js sketch for the camera screen (Figma frames "05 Camera" and "06 Countdown").
// - Selfie video inside the gold frame
// - Stickers that a hand can grab with a clenched fist and drop by opening it
// - Two hands pinching (thumb + index) on a sticker resize and rotate it
// - Camera button: hover a hand over it (CONFIG.dwellSeconds) to start the countdown
// The mouse works too (drag stickers, hover the button; wheel resizes, Shift+wheel rotates),
// which is handy for testing.
import { CONFIG, slotAspect } from './config.js';
import { initHands, detectHands, handsReady, resetHands } from './hands.js';

const W = 1512, H = 982;
const FRAME = { x: 39, y: 33, w: 1435, h: 727, border: 5 };
const INNER = { x: 44, y: 38, w: 1425, h: 717 };
const BUTTON = { cx: 757, cy: 760, r: 76 };
const ICON = { x: 710.85, y: 722.19, w: 91.3, h: 74.618, src: 'icon-camera', c: [141.64, 173.31, -21.1, -37.26] };
// "Look at the camera!" hint, 30% bigger and bolder than the Figma design, scaled around the arrow tip.
const HINT_SCALE = 1.3;
const ARROW_FIGMA = { x: 757, y: 9, w: 97, h: 76 };
const ARROW = { x: 757, y: 9, w: 97 * HINT_SCALE, h: 76 * HINT_SCALE, src: 'arrow-curved', c: [193.6, 133.19, -44.32, -20.36] };

// Full sticker sizes (stage px) and Figma crops. `scale` tweaks the size relative to the Figma design.
// Stickers sit in the tray below the frame as thumbnails and grow to full size once grabbed.
const FULL = [100, 100, 0, 0]; // image is already trimmed
const STICKERS = [
  // left of the camera button
  { name: 'sticker-antlers', w: 343, h: 176, scale: 1.5, c: [144.09, 163.38, -22.05, -4.25], side: 'left' },
  { name: 'sticker-santa-hat', w: 259, h: 206, scale: 1.2, c: [119.19, 147.49, -13.11, -28.32], side: 'left' },
  { name: 'sticker-hohoho', w: 270, h: 179, scale: 1, c: FULL, side: 'left' },
  { name: 'sticker-merry-christmas', w: 380, h: 209.5, scale: 1, c: FULL, side: 'left' },
  // right of the camera button
  { name: 'sticker-gift-glasses', w: 326, h: 190, scale: 0.9, c: [123.15, 145.99, -11.58, -23.36], side: 'right' },
  { name: 'sticker-present-glasses', w: 319, h: 202, scale: 0.9, c: [119.9, 131.41, -9.95, -11.04], side: 'right' },
  { name: 'sticker-snowman-glasses', w: 330, h: 163, scale: 1, c: FULL, side: 'right' },
];
const TRAY = { top: 768, bottom: 978, pad: 10, left: [14, 668], right: [846, 1498] };

/** Fresh stickers laid out as thumbnails in the tray. */
function trayStickers() {
  const out = [];
  for (const side of ['left', 'right']) {
    const list = STICKERS.filter((s) => s.side === side);
    const [x0, x1] = TRAY[side];
    const slotW = (x1 - x0) / list.length;
    const slotH = TRAY.bottom - TRAY.top;
    list.forEach((d, i) => {
      const w = d.w * d.scale, h = d.h * d.scale;
      const k = Math.min(1, (slotW - 2 * TRAY.pad) / w, (slotH - 2 * TRAY.pad) / h);
      out.push({ ...d, w, h, k, kTarget: k, size: 1, rot: 0, cx: x0 + slotW * (i + 0.5), cy: (TRAY.top + TRAY.bottom) / 2 });
    });
  }
  return out;
}

// Limits for the two-hand pinch, relative to the sticker's full size.
const SIZE_MIN = 0.35, SIZE_MAX = 2.5;

/** Current drawn scale of a sticker (tray thumbnail growth × user size). */
const scaleOf = (s) => s.k * s.size;

/** Point (stage px) -> the sticker's own unrotated, unscaled frame, relative to its centre. */
function stickerSpace(s, x, y) {
  const dx = x - s.cx, dy = y - s.cy, c = Math.cos(-s.rot), n = Math.sin(-s.rot), k = scaleOf(s);
  return { x: (dx * c - dy * n) / k, y: (dx * n + dy * c) / k };
}

/** Is a stage point on the sticker (taking rotation and size into account)? */
function hits(s, x, y) {
  const l = stickerSpace(s, x, y);
  return Math.abs(l.x) <= s.w / 2 && Math.abs(l.y) <= s.h / 2;
}

/** Axis-aligned bounds of the (possibly rotated) sticker. */
function boundsOf(s) {
  const k = scaleOf(s), c = Math.abs(Math.cos(s.rot)), n = Math.abs(Math.sin(s.rot));
  const bw = (s.w * c + s.h * n) * k, bh = (s.w * n + s.h * c) * k;
  return { x: s.cx - bw / 2, y: s.cy - bh / 2, w: bw, h: bh };
}

const images = {};
function loadImg(name) {
  if (!images[name]) {
    const img = new Image();
    img.src = `assets/${name}.png`;
    images[name] = img;
  }
  return images[name];
}

/** Source rectangle of a Figma-style crop (img w/h/left/top in % of the box). */
function srcRect(img, box, [wp, hp, lp, tp]) {
  const iw = (box.w * wp) / 100, ih = (box.h * hp) / 100;
  const ox = (box.w * lp) / 100, oy = (box.h * tp) / 100;
  return {
    sx: (-ox / iw) * img.naturalWidth,
    sy: (-oy / ih) * img.naturalHeight,
    sw: (box.w / iw) * img.naturalWidth,
    sh: (box.h / ih) * img.naturalHeight,
  };
}

function drawCropped(ctx, box, name, crop) {
  const img = loadImg(name);
  if (!img.complete || !img.naturalWidth) return;
  const s = srcRect(img, box, crop);
  ctx.drawImage(img, s.sx, s.sy, s.sw, s.sh, box.x, box.y, box.w, box.h);
}

export function createBooth({ holder, statusEl, onCapture }) {
  let video = null;
  let cameraError = null;
  let format = 1;
  let active = false;
  let stickers = [];
  const holds = new Map(); // inputId -> { sticker, ox, oy } (grab point in the sticker's own frame)
  let twist = null; // two-hand pinch: { sticker, a, b (input ids), d0, ang0, size0, rot0 }
  // One person at a time: hands get the controls after holding an open palm for CONFIG.palmSeconds.
  // A second hand may join only if it looks like the same person's other hand.
  const control = {
    ids: new Set(), // tracks that have the controls
    last: new Map(), // id -> { hand, x, y, size } last seen
    ghosts: [], // controlling hands that briefly dropped out: { hand, x, y, at }
    lastSeen: -Infinity, // when a controlling hand was last in view
    palm: new Map(), // id -> time the open palm started
  };
  let mouse = null; // { id:'mouse', x, y, fist }
  let dwellStart = null;
  let countdownStart = null;
  let flashUntil = 0;
  let p5inst = null;

  resetStickers();
  for (const s of STICKERS) loadImg(s.name);
  loadImg(ICON.src);
  loadImg(ARROW.src);

  function resetStickers() {
    stickers = trayStickers();
    holds.clear();
    twist = null;
  }

  function cropRect() {
    const w = Math.min(INNER.w, INNER.h * slotAspect(format));
    return { x: INNER.x + (INNER.w - w) / 2, y: INNER.y, w, h: INNER.h };
  }

  function setStatus(text) {
    statusEl.hidden = !text;
    statusEl.textContent = text || '';
  }

  async function startCamera() {
    if (video || cameraError) return;
    setStatus('Starting the camera…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      });
      const v = document.createElement('video');
      v.playsInline = true;
      v.muted = true;
      v.srcObject = stream;
      await v.play();
      video = v;
      setStatus(handsReady() ? '' : 'Getting the hand tracking ready…');
    } catch (err) {
      console.error(err);
      cameraError = err;
      setStatus('We couldn’t open the camera. Please allow camera access in the browser and reload the page.');
      return;
    }
    if (!handsReady()) {
      try {
        await initHands();
        setStatus('');
      } catch (err) {
        console.error(err);
        setStatus('Hand tracking failed to load – you can still use the mouse.');
        setTimeout(() => setStatus(''), 4000);
      }
    }
  }

  // Hand position (mirrored, normalised to the camera picture) -> stage px.
  function toStage(nx, ny) {
    const mx = CONFIG.handMarginX, my = CONFIG.handMarginY;
    const x = ((nx - mx) / (1 - 2 * mx)) * W;
    const y = ((ny - my) / (1 - 2 * my)) * H;
    return { x: Math.max(0, Math.min(W, x)), y: Math.max(0, Math.min(H, y)) };
  }

  function stickerAt(x, y) {
    for (let i = stickers.length - 1; i >= 0; i--) if (hits(stickers[i], x, y)) return stickers[i];
    return null;
  }
  const isHeld = (s) => [...holds.values()].some((h) => h.sticker === s) || twist?.sticker === s;

  function toFront(s) {
    stickers.splice(stickers.indexOf(s), 1);
    stickers.push(s);
  }

  /** Two hands pinching: the gap between the pinch points sets the size, its angle sets the rotation. */
  function updateTwist(inputs) {
    const pinching = inputs.filter((i) => i.pinch && !holds.has(i.id));
    if (twist) {
      const a = pinching.find((i) => i.id === twist.a), b = pinching.find((i) => i.id === twist.b);
      if (!a || !b) { twist = null; return; } // a hand let go: keep the new size and angle
      const s = twist.sticker;
      const d = Math.max(1, Math.hypot(b.px - a.px, b.py - a.py));
      s.size = Math.max(SIZE_MIN, Math.min(SIZE_MAX, twist.size0 * (d / twist.d0)));
      s.rot = twist.rot0 + (Math.atan2(b.py - a.py, b.px - a.px) - twist.ang0);
      return;
    }
    if (pinching.length < 2) return;
    const [a, b] = pinching;
    const mx = (a.px + b.px) / 2, my = (a.py + b.py) / 2;
    const s = stickerAt(mx, my) || stickerAt(a.px, a.py) || stickerAt(b.px, b.py);
    if (!s || isHeld(s)) return;
    const d0 = Math.max(1, Math.hypot(b.px - a.px, b.py - a.py));
    // A tray thumbnail grows to full size first; fold that into the starting size so it doesn't jump.
    s.size *= s.k;
    s.k = s.kTarget = 1;
    twist = { sticker: s, a: a.id, b: b.id, d0, ang0: Math.atan2(b.py - a.py, b.px - a.px), size0: s.size, rot0: s.rot };
    toFront(s);
  }

  function resetControl() {
    control.ids.clear();
    control.last.clear();
    control.ghosts = [];
    control.palm.clear();
    control.lastSeen = -Infinity;
  }

  /** Could `h` be the controlling person's other hand? */
  function samePerson(h) {
    if (control.ids.size !== 1) return false;
    const other = control.last.get([...control.ids][0]);
    if (!other || (other.hand === h.hand && h.hand !== '?')) return false;
    // Someone's two hands stay within a few hand-lengths of each other.
    return Math.hypot(other.x - h.x, other.y - h.y) < 5.5 * Math.max(h.size, other.size, 60);
  }

  /** Decide which hands may use the controls; marks each hand with .control / .claim / .blocked. */
  function gateHands(hands, now) {
    const byId = new Map(hands.map((h) => [h.id, h]));
    const reacquire = CONFIG.releaseSeconds * 1000;
    for (const id of [...control.ids]) {
      if (byId.has(id)) continue;
      const l = control.last.get(id);
      if (l) control.ghosts.push({ ...l, at: now }); // lost: remember where, for a quick comeback
      control.ids.delete(id);
    }
    control.ghosts = control.ghosts.filter((g) => now - g.at < reacquire);
    for (const h of hands) {
      if (control.ids.has(h.id)) continue;
      // The same hand coming back into view (or a new track for it) keeps its controls.
      const gi = control.ghosts.findIndex((g) => (g.hand === h.hand || g.hand === '?')
        && Math.hypot(g.x - h.x, g.y - h.y) < Math.max(220, 2.5 * h.size));
      if (gi >= 0 && control.ids.size < 2) { control.ids.add(h.id); control.ghosts.splice(gi, 1); }
    }
    if (control.ids.size) control.lastSeen = now;
    const taken = control.ids.size > 0 || now - control.lastSeen < reacquire;

    for (const h of hands) {
      h.control = control.ids.has(h.id);
      h.claim = 0;
      h.blocked = false;
      if (h.control) { control.palm.delete(h.id); continue; }
      const joinable = taken ? samePerson(h) : true;
      if (!joinable) { h.blocked = true; control.palm.delete(h.id); continue; }
      if (h.open && !h.fist && !h.pinch) {
        if (!control.palm.has(h.id)) control.palm.set(h.id, now);
        h.claim = Math.min(1, (now - control.palm.get(h.id)) / (CONFIG.palmSeconds * 1000));
        if (h.claim >= 1) {
          control.ids.add(h.id);
          control.palm.delete(h.id);
          h.control = true;
          control.lastSeen = now;
        }
      } else {
        control.palm.delete(h.id);
      }
    }
    for (const id of control.palm.keys()) if (!byId.has(id)) control.palm.delete(id);
    for (const h of hands) if (h.control) control.last.set(h.id, { hand: h.hand, x: h.x, y: h.y, size: h.size });
    for (const id of control.last.keys()) if (!control.ids.has(id)) control.last.delete(id);
    return hands;
  }

  function updateInputs(inputs) {
    const ids = new Set(inputs.map((i) => i.id));
    for (const id of [...holds.keys()]) if (!ids.has(id)) holds.delete(id); // hand lost: drop in place

    for (const inp of inputs) {
      const hold = holds.get(inp.id);
      if (hold) {
        if (inp.fist) {
          // Keep the grabbed point under the hand (with its size and angle) while the sticker grows.
          const s = hold.sticker, k = scaleOf(s), c = Math.cos(s.rot), n = Math.sin(s.rot);
          s.cx = inp.x - (hold.ox * c - hold.oy * n) * k;
          s.cy = inp.y - (hold.ox * n + hold.oy * c) * k;
        } else {
          holds.delete(inp.id); // hand opened: sticker stays where it is
        }
      } else if (inp.fist) {
        const s = stickerAt(inp.x, inp.y);
        if (s && !isHeld(s)) {
          const l = stickerSpace(s, inp.x, inp.y);
          holds.set(inp.id, { sticker: s, ox: l.x, oy: l.y });
          s.kTarget = 1; // grow from tray thumbnail to full size
          toFront(s);
        }
      }
    }

    updateTwist(inputs);

    // Camera button dwell (a hand that's carrying a sticker doesn't count).
    if (countdownStart !== null) return;
    const onButton = inputs.some((i) => !holds.has(i.id) && !i.pinch
      && Math.hypot(i.x - BUTTON.cx, i.y - BUTTON.cy) <= BUTTON.r + 18);
    if (onButton) {
      dwellStart ??= performance.now();
      if (performance.now() - dwellStart >= CONFIG.dwellSeconds * 1000) {
        dwellStart = null;
        countdownStart = performance.now();
        holds.clear();
        twist = null;
      }
    } else {
      dwellStart = null;
    }
  }

  function drawVideo(ctx) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(INNER.x, INNER.y, INNER.w, INNER.h);
    ctx.clip();
    ctx.fillStyle = '#fee9c2';
    ctx.fillRect(INNER.x, INNER.y, INNER.w, INNER.h);
    if (video && video.videoWidth) {
      const sc = Math.max(INNER.w / video.videoWidth, INNER.h / video.videoHeight);
      const dw = video.videoWidth * sc, dh = video.videoHeight * sc;
      const cx = INNER.x + INNER.w / 2;
      ctx.translate(cx, 0);
      ctx.scale(-1, 1); // selfie mirror
      ctx.translate(-cx, 0);
      ctx.drawImage(video, INNER.x + (INNER.w - dw) / 2, INNER.y + (INNER.h - dh) / 2, dw, dh);
    }
    ctx.restore();
  }

  function drawStickers(ctx, hovered, onlyInFrame = false) {
    for (const s of stickers) {
      if (onlyInFrame) {
        const r = boundsOf(s);
        const overlaps = r.x < INNER.x + INNER.w && r.x + r.w > INNER.x && r.y < INNER.y + INNER.h && r.y + r.h > INNER.y;
        if (!overlaps) continue;
      }
      const lifted = isHeld(s) || hovered.has(s);
      const k = scaleOf(s) * (lifted ? (isHeld(s) ? 1.08 : 1.04) : 1);
      ctx.save();
      if (lifted) {
        ctx.shadowColor = 'rgba(0,0,0,0.25)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
      }
      ctx.translate(s.cx, s.cy);
      ctx.rotate(s.rot);
      const w = s.w * k, h = s.h * k;
      drawCropped(ctx, { x: -w / 2, y: -h / 2, w, h }, s.name, s.c);
      ctx.restore();
    }
  }

  function drawCropGuide(ctx) {
    const c = cropRect();
    if (c.w >= INNER.w - 1) return;
    ctx.save();
    ctx.fillStyle = 'rgba(250, 241, 225, 0.6)';
    ctx.fillRect(INNER.x, INNER.y, c.x - INNER.x, INNER.h);
    ctx.fillRect(c.x + c.w, INNER.y, INNER.x + INNER.w - (c.x + c.w), INNER.h);
    ctx.setLineDash([14, 10]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeRect(c.x, c.y + 1.5, c.w, c.h - 3);
    ctx.restore();
  }

  function drawButton(ctx, now) {
    ctx.save();
    ctx.fillStyle = '#2d6834';
    ctx.beginPath();
    ctx.arc(BUTTON.cx, BUTTON.cy, BUTTON.r, 0, Math.PI * 2);
    ctx.fill();
    drawCropped(ctx, ICON, ICON.src, ICON.c);
    if (dwellStart !== null) {
      const t = Math.min(1, (now - dwellStart) / (CONFIG.dwellSeconds * 1000));
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(250,241,225,0.9)';
      ctx.beginPath();
      ctx.arc(BUTTON.cx, BUTTON.cy, BUTTON.r + 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#c73d33';
      ctx.beginPath();
      ctx.arc(BUTTON.cx, BUTTON.cy, BUTTON.r + 12, -Math.PI / 2, -Math.PI / 2 + t * Math.PI * 2);
      ctx.stroke();
      const left = Math.ceil(CONFIG.dwellSeconds - (now - dwellStart) / 1000);
      ctx.fillStyle = '#292929';
      ctx.font = "26px 'Shantell Sans'";
      ctx.textAlign = 'center';
      ctx.fillText(`Hold still… ${left}`, BUTTON.cx, BUTTON.cy - BUTTON.r - 32);
    }
    ctx.restore();
  }

  function drawHint(ctx) {
    const text = 'Look at the camera!';
    ctx.save();
    // Keep the Figma gap between arrow tail and text, scaled with everything else.
    ctx.font = "32px 'Shantell Sans'";
    const figmaLeft = 1025.5 - ctx.measureText(text).width / 2;
    const gap = figmaLeft - (ARROW_FIGMA.x + ARROW_FIGMA.w);
    const y = ARROW.y + (83.5 - ARROW_FIGMA.y) * HINT_SCALE;
    ctx.font = `500 ${32 * HINT_SCALE}px 'Shantell Sans'`;
    ctx.fillStyle = '#292929';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, ARROW.x + ARROW.w + gap * HINT_SCALE, y);
    ctx.restore();
  }

  function drawTwist(ctx, inputs) {
    if (!twist) return;
    const a = inputs.find((i) => i.id === twist.a), b = inputs.find((i) => i.id === twist.b);
    if (!a || !b) return;
    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.moveTo(a.px, a.py);
    ctx.lineTo(b.px, b.py);
    ctx.stroke();
    ctx.restore();
  }

  function drawCursor(ctx, inp) {
    if (inp.blocked) {
      // Someone else has the controls: just a faint dot so people can see they're tracked.
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(inp.x, inp.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    if (!inp.control) {
      // Not yet in control: a ring that fills while the open palm is held.
      ctx.save();
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.arc(inp.x, inp.y, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (inp.claim > 0) {
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#2d6834';
        ctx.beginPath();
        ctx.arc(inp.x, inp.y, 30, -Math.PI / 2, -Math.PI / 2 + inp.claim * Math.PI * 2);
        ctx.stroke();
      }
      ctx.font = "500 22px 'Shantell Sans'";
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(250,241,225,0.9)';
      const msg = inp.claim > 0 ? 'Keep your palm open…' : 'Show an open palm';
      ctx.strokeText(msg, inp.x, inp.y - 46);
      ctx.fillStyle = '#292929';
      ctx.fillText(msg, inp.x, inp.y - 46);
      ctx.restore();
      return;
    }
    if (inp.pinch) {
      // Pinch: a small green dot right at the fingertips.
      ctx.save();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#ffffff';
      ctx.fillStyle = 'rgba(45, 104, 52, 0.9)';
      ctx.shadowColor = 'rgba(0,0,0,0.3)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(inp.px, inp.py, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = inp.fist ? 'rgba(199, 61, 51, 0.9)' : 'rgba(199, 61, 51, 0.25)';
    ctx.shadowColor = 'rgba(0,0,0,0.3)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(inp.x, inp.y, inp.fist ? 18 : 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /** Render the photo exactly as it appears inside the crop guide. */
  function capture() {
    const c = cropRect();
    const S = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(c.w * S);
    canvas.height = Math.round(c.h * S);
    const ctx = canvas.getContext('2d');
    ctx.scale(S, S);
    ctx.translate(-c.x, -c.y);
    drawVideo(ctx);
    drawStickers(ctx, new Set());
    return canvas;
  }

  function sketch(p) {
    p.setup = () => {
      // Canvas text only uses a web font once it's loaded, so load the ones drawn here.
      for (const f of ["32px 'Shantell Sans'", "500 42px 'Shantell Sans'", "96px 'Playball'"]) document.fonts.load(f);
      p.pixelDensity(Math.min(2, window.devicePixelRatio || 1));
      const cnv = p.createCanvas(W, H);
      const el = cnv.elt;
      const toLocal = (e) => {
        const r = el.getBoundingClientRect();
        return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
      };
      el.addEventListener('pointermove', (e) => { mouse = { id: 'mouse', ...toLocal(e), fist: e.buttons === 1 }; });
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); mouse = { id: 'mouse', ...toLocal(e), fist: true }; });
      el.addEventListener('pointerup', (e) => { mouse = { id: 'mouse', ...toLocal(e), fist: false }; });
      el.addEventListener('pointerleave', () => { mouse = null; });
      // Mouse stand-in for the two-hand pinch: wheel resizes, Shift+wheel rotates.
      el.addEventListener('wheel', (e) => {
        const pt = toLocal(e);
        const s = stickerAt(pt.x, pt.y);
        if (!s || countdownStart !== null) return;
        e.preventDefault();
        const delta = e.deltaY || e.deltaX;
        if (e.shiftKey) s.rot += Math.sign(delta) * (Math.PI / 36);
        else s.size = Math.max(SIZE_MIN, Math.min(SIZE_MAX, s.size * Math.exp(-delta * 0.0015)));
        s.kTarget = 1;
      }, { passive: false });
      p.noLoop();
    };

    p.draw = () => {
      const ctx = p.drawingContext;
      const now = performance.now();
      const counting = countdownStart !== null;

      for (const s of stickers) s.k += (s.kTarget - s.k) * 0.2;

      const hands = gateHands(video ? detectHands(video, toStage) : [], now);
      const inputs = hands.filter((h) => h.control); // only the person who has the controls
      // Lets the instructions card shrink once someone has the controls, and hide for the countdown.
      const uiState = counting ? 'countdown' : control.ids.size ? 'control' : 'idle';
      if (holder.dataset.state !== uiState) holder.dataset.state = uiState;
      if (mouse) inputs.push(mouse);
      if (!counting) updateInputs(inputs);

      // Hover highlight for open hands over a sticker.
      const hovered = new Set();
      for (const i of inputs) {
        if (i.fist) continue;
        const s = i.pinch ? stickerAt(i.px, i.py) : stickerAt(i.x, i.y);
        if (s) hovered.add(s);
      }

      p.background('#faf1e1');
      ctx.fillStyle = '#bb9858';
      ctx.fillRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
      drawVideo(ctx);
      drawCropGuide(ctx);

      if (!counting) {
        drawCropped(ctx, ARROW, ARROW.src, ARROW.c);
        drawHint(ctx);
        drawButton(ctx, now);
        drawStickers(ctx, hovered);
        drawTwist(ctx, inputs);
        for (const h of hands) drawCursor(ctx, h);
      } else {
        drawStickers(ctx, hovered, true);
        const elapsed = (now - countdownStart) / 1000;
        const n = CONFIG.countdownFrom - Math.floor(elapsed);
        if (n > 0) {
          const k = 1 + 0.25 * (1 - (elapsed % 1)); // little "pop" on each number
          ctx.save();
          ctx.translate(757, 396.5);
          ctx.scale(k, k);
          ctx.font = "96px 'Playball'";
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 10;
          ctx.strokeStyle = 'rgba(254,233,194,0.85)';
          ctx.strokeText(String(n), 0, 0);
          ctx.fillStyle = '#292929';
          ctx.fillText(String(n), 0, 0);
          ctx.restore();
        } else {
          const shot = capture();
          countdownStart = null;
          flashUntil = now + 350;
          setTimeout(() => onCapture(shot), 350);
        }
      }

      if (now < flashUntil) {
        ctx.fillStyle = `rgba(255,255,255,${(flashUntil - now) / 350})`;
        ctx.fillRect(0, 0, W, H);
      }
    };
  }

  return {
    enter(fmt) {
      format = fmt;
      active = true;
      dwellStart = null;
      countdownStart = null;
      flashUntil = 0;
      resetStickers(); // every photo (and every retake) starts with the stickers back in the tray
      resetHands();
      // The same person usually carries on with the next photo: let their hands pick the
      // controls straight back up when they reappear (see gateHands), without the 2 s palm.
      const t = performance.now();
      for (const id of control.ids) { const l = control.last.get(id); if (l) control.ghosts.push({ ...l, hand: '?', at: t }); }
      control.ghosts = control.ghosts.map((g) => ({ ...g, x: g.x, y: g.y, at: t }));
      control.ids.clear();
      control.lastSeen = control.ghosts.length ? t : control.lastSeen;
      if (!p5inst) p5inst = new window.p5(sketch, holder);
      p5inst.loop();
      startCamera();
    },
    exit() {
      active = false;
      p5inst?.noLoop();
    },
    resetStickers,
    resetControl,
    get active() { return active; },
  };
}
