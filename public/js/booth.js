// p5.js sketch for the camera screen (Figma frames "05 Camera" and "06 Countdown").
// - Selfie video inside the gold frame
// - Stickers that a hand can grab with a clenched fist and drop by opening it
// - Camera button: hover a hand over it for 3 s to start the countdown
// The mouse works too (drag stickers, hover the button), which is handy for testing.
import { CONFIG, slotAspect } from './config.js';
import { initHands, detectHands, handsReady, resetHands } from './hands.js';

const W = 1512, H = 982;
const FRAME = { x: 39, y: 33, w: 1435, h: 727, border: 5 };
const INNER = { x: 44, y: 38, w: 1425, h: 717 };
const BUTTON = { cx: 757, cy: 760, r: 76 };
const ICON = { x: 710.85, y: 722.19, w: 91.3, h: 74.618, src: 'icon-camera', c: [141.64, 173.31, -21.1, -37.26] };
const ARROW = { x: 757, y: 9, w: 97, h: 76, src: 'arrow-curved', c: [193.6, 133.19, -44.32, -20.36] };

// Starting positions in the tray below the frame, sizes and crops from Figma.
const STICKERS = [
  { name: 'sticker-antlers', x: 57, y: 769, w: 343, h: 176, c: [144.09, 163.38, -22.05, -4.25] },
  { name: 'sticker-santa-hat', x: 405, y: 769, w: 259, h: 206, c: [119.19, 147.49, -13.11, -28.32] },
  { name: 'sticker-gift-glasses', x: 829, y: 772, w: 326, h: 190, c: [123.15, 145.99, -11.58, -23.36] },
  { name: 'sticker-present-glasses', x: 1155, y: 760, w: 319, h: 202, c: [119.9, 131.41, -9.95, -11.04] },
];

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
  const holds = new Map(); // inputId -> { sticker, dx, dy }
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
    stickers = STICKERS.map((s) => ({ ...s }));
    holds.clear();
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
    for (let i = stickers.length - 1; i >= 0; i--) {
      const s = stickers[i];
      if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s;
    }
    return null;
  }
  const isHeld = (s) => [...holds.values()].some((h) => h.sticker === s);

  function updateInputs(inputs) {
    const ids = new Set(inputs.map((i) => i.id));
    for (const id of [...holds.keys()]) if (!ids.has(id)) holds.delete(id); // hand lost: drop in place

    for (const inp of inputs) {
      const hold = holds.get(inp.id);
      if (hold) {
        if (inp.fist) {
          hold.sticker.x = inp.x - hold.dx;
          hold.sticker.y = inp.y - hold.dy;
        } else {
          holds.delete(inp.id); // hand opened: sticker stays where it is
        }
      } else if (inp.fist) {
        const s = stickerAt(inp.x, inp.y);
        if (s && !isHeld(s)) {
          holds.set(inp.id, { sticker: s, dx: inp.x - s.x, dy: inp.y - s.y });
          stickers.splice(stickers.indexOf(s), 1);
          stickers.push(s); // bring to front
        }
      }
    }

    // Camera button dwell (a hand that's carrying a sticker doesn't count).
    if (countdownStart !== null) return;
    const onButton = inputs.some((i) => !holds.has(i.id)
      && Math.hypot(i.x - BUTTON.cx, i.y - BUTTON.cy) <= BUTTON.r + 18);
    if (onButton) {
      dwellStart ??= performance.now();
      if (performance.now() - dwellStart >= CONFIG.dwellSeconds * 1000) {
        dwellStart = null;
        countdownStart = performance.now();
        holds.clear();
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
        const overlaps = s.x < INNER.x + INNER.w && s.x + s.w > INNER.x && s.y < INNER.y + INNER.h && s.y + s.h > INNER.y;
        if (!overlaps) continue;
      }
      const lifted = isHeld(s) || hovered.has(s);
      ctx.save();
      if (lifted) {
        const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
        const k = isHeld(s) ? 1.08 : 1.04;
        ctx.translate(cx, cy);
        ctx.scale(k, k);
        ctx.translate(-cx, -cy);
        ctx.shadowColor = 'rgba(0,0,0,0.25)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
      }
      drawCropped(ctx, s, s.name, s.c);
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

  function drawCursor(ctx, inp) {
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
      p.noLoop();
    };

    p.draw = () => {
      const ctx = p.drawingContext;
      const now = performance.now();
      const counting = countdownStart !== null;

      const hands = video ? detectHands(video, toStage) : [];
      const inputs = [...hands];
      if (mouse) inputs.push(mouse);
      if (!counting) updateInputs(inputs);

      // Hover highlight for open hands over a sticker.
      const hovered = new Set();
      for (const i of inputs) if (!i.fist) { const s = stickerAt(i.x, i.y); if (s) hovered.add(s); }

      p.background('#faf1e1');
      ctx.fillStyle = '#bb9858';
      ctx.fillRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
      drawVideo(ctx);
      drawCropGuide(ctx);

      if (!counting) {
        drawCropped(ctx, ARROW, ARROW.src, ARROW.c);
        ctx.fillStyle = '#292929';
        ctx.font = "32px 'Shantell Sans'";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Look at the camera!', 1025.5, 83.5);
        drawButton(ctx, now);
        drawStickers(ctx, hovered);
        for (const i of inputs) if (i.id !== 'mouse') drawCursor(ctx, i);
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
      holds.clear();
      resetHands();
      if (!p5inst) p5inst = new window.p5(sketch, holder);
      p5inst.loop();
      startCamera();
    },
    exit() {
      active = false;
      p5inst?.noLoop();
    },
    resetStickers,
    get active() { return active; },
  };
}
