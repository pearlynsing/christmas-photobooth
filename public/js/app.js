// Screen flow: home → format → design → have fun → camera ⇄ preview → final
import { CONFIG, DESIGNS } from './config.js';
import { createBooth } from './booth.js';
import { composeStrip, stripPreview, loadStripAssets } from './strip.js';
import { saveStrip as saveToFolder, chooseFolder, canPickFolder, savedFolderName } from './save.js';

const stage = document.getElementById('stage');
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  screen: 'home',
  format: null, // 1 | 2
  design: null, // 'green' | 'red' | 'winter'
  photos: [], // HTMLCanvasElement per slot
  index: 0, // which photo is being taken
  stripCanvas: null,
  stripReady: null, // promise of the strip being drawn
};

// ---------- Fit the 1512×982 artboard to the window ----------
function fitStage() {
  const s = Math.min(window.innerWidth / 1512, window.innerHeight / 982);
  stage.style.transform = `scale(${s}) translate(-50%, -50%)`;
}
window.addEventListener('resize', fitStage);
fitStage();

// ---------- Figma-style cropped images ----------
for (const el of $$('.crop[data-src]')) {
  const [w, h, l, t] = el.dataset.c.split(',').map(Number);
  const img = new Image();
  img.alt = '';
  img.src = `assets/${el.dataset.src}.png`;
  Object.assign(img.style, { width: `${w}%`, height: `${h}%`, left: `${l}%`, top: `${t}%` });
  el.appendChild(img);
}

// ---------- Format cards: tilted mini strips (positions from Figma, relative to each card) ----------
const MINI = {
  1: {
    origin: [203.65, 332],
    strips: [
      { c: [407.56, 561.33], s: [219.188, 327.233], r: -5.31, d: 'green', photos: [{ c: [404.38, 528.9], s: [203.041, 246.403] }] },
      { c: [459.17, 559.21], s: [219.265, 327.105], r: 2.79, d: 'red', photos: [{ c: [461.1, 526.69], s: [203.112, 246.306] }] },
      { c: [507.46, 561.03], s: [218.771, 327.923], r: 11.86, d: 'winter', photos: [{ c: [515.06, 529.25], s: [202.655, 246.922] }] },
    ],
  },
  2: {
    origin: [823, 331],
    strips: [
      { c: [1027.77, 565.04], s: [211.651, 315.246], r: -11.51, d: 'green', photos: [{ c: [1007.13, 474.77], s: [195.91, 114.965] }, { c: [1034.55, 594.12], s: [195.91, 114.965] }] },
      { c: [1077.11, 565.74], s: [212.183, 314.36], r: -1.44, d: 'red', photos: [{ c: [1074.59, 473.43], s: [196.402, 114.642] }, { c: [1078.04, 595.49], s: [196.402, 114.642] }] },
      { c: [1117.98, 565.88], s: [212.021, 314.629], r: 6.41, d: 'winter', photos: [{ c: [1129.7, 474.21], s: [196.253, 114.74] }, { c: [1114.32, 595.45], s: [196.253, 114.74] }] },
    ],
  },
};
for (const holder of $$('.mini-strips')) {
  const spec = MINI[holder.dataset.kind];
  const [ox, oy] = spec.origin;
  const place = (el, [cx, cy], [w, h], r) => Object.assign(el.style, {
    left: `${cx - ox}px`, top: `${cy - oy}px`, width: `${w}px`, height: `${h}px`, rotate: `${r}deg`,
  });
  for (const st of spec.strips) {
    // The real strip design, scaled to the Figma card width (height follows the strip's shape).
    const strip = document.createElement('img');
    strip.className = 'mini';
    strip.alt = '';
    strip.style.background = DESIGNS[st.d].bg;
    place(strip, st.c, st.s, st.r);
    strip.style.height = 'auto';
    stripPreview(Number(holder.dataset.kind), st.d).then((url) => { strip.src = url; });
    holder.appendChild(strip);
  }
}
loadStripAssets();

// ---------- Design options (built for the chosen format) ----------
const DESIGN_LAYOUT = {
  1: { labelsX: [299.5, 756.5, 1212.5], stripsX: [299.5, 756.35, 1212.35], top: 391, grow: 1.0915,
       slots: [{ x: 9.97, y: 10.18, w: 250.763, h: 320.773 }] },
  2: { labelsX: [307.5, 756.5, 1203.5], stripsX: [308.35, 756.35, 1204.35], top: 385, grow: 1.1056,
       slots: [{ x: 10.07, y: 10.18, w: 250.573, h: 155.355 }, { x: 10.07, y: 175.66, w: 250.573, h: 155.355 }] },
};
function buildDesignOptions() {
  const root = $('#design-options');
  root.innerHTML = '';
  const L = DESIGN_LAYOUT[state.format];
  Object.entries(DESIGNS).forEach(([key, d], i) => {
    const opt = document.createElement('div');
    opt.className = 'design-opt' + (state.design === key ? ' selected' : '');
    opt.dataset.design = key;

    const label = document.createElement('span');
    label.className = 'design-label';
    label.style.left = `${L.labelsX[i]}px`;
    label.textContent = d.label;

    const btn = document.createElement('button');
    btn.className = 'design-strip';
    btn.setAttribute('aria-label', d.label);
    btn.style.cssText = `left:${L.stripsX[i] - 270.705 / 2}px;top:${L.top}px;background:${d.bg};--grow:${L.grow}`;
    const img = document.createElement('img');
    img.alt = '';
    stripPreview(state.format, key, 2.5).then((url) => { img.src = url; });
    btn.appendChild(img);
    btn.addEventListener('click', () => {
      state.design = key;
      $$('.design-opt').forEach((o) => o.classList.toggle('selected', o.dataset.design === key));
      $('[data-action="design-next"]').hidden = false;
    });

    opt.append(btn, label);
    root.appendChild(opt);
  });
  $('[data-action="design-next"]').hidden = !state.design;
}

// ---------- Camera ----------
const booth = createBooth({
  holder: $('#p5-holder'),
  statusEl: $('#camera-status'),
  onCapture(canvas) {
    state.photos[state.index] = canvas;
    show('preview');
  },
});

// ---------- Screens ----------
function show(name) {
  state.screen = name;
  for (const s of $$('.screen')) s.classList.toggle('active', s.dataset.screen === name);

  if (name === 'camera') booth.enter(state.format);
  else booth.exit();

  if (name === 'format') {
    $$('.card').forEach((c) => c.classList.toggle('selected', Number(c.dataset.format) === state.format));
    $('[data-action="format-next"]').hidden = !state.format;
  }
  if (name === 'design') buildDesignOptions();
  if (name === 'preview') renderPreview();
  if (name === 'final') renderFinal();
}

function renderPreview() {
  const photo = state.photos[state.index];
  $('#preview-img').src = photo.toDataURL('image/jpeg', 0.92);
  const n = state.format;
  $('#preview-count').textContent = `${state.index + 1}/${n} Photo${n > 1 ? 's' : ''}`;
  const last = state.index + 1 >= n;
  const next = $('#preview-next');
  next.textContent = last ? 'Finish' : 'Next';
  next.style.right = last ? '68px' : '51px';
}

async function renderFinal() {
  const screen = $('[data-screen="final"]');
  screen.classList.toggle('two', state.format === 2);
  const img = $('#final-strip');
  img.removeAttribute('src');
  state.stripCanvas = null;
  const job = composeStrip(state.format, state.design, state.photos);
  state.stripReady = job;
  const canvas = await job;
  if (state.stripReady !== job) return; // a newer session started meanwhile
  state.stripCanvas = canvas;
  img.src = canvas.toDataURL('image/png');
  $('#toast').hidden = true;
  $('#orn-save').classList.remove('busy');
  updateFolderLink();
}

function resetSession() {
  state.format = null;
  state.design = null;
  state.photos = [];
  state.index = 0;
  state.stripCanvas = null;
  state.stripReady = null;
  booth.resetStickers();
  booth.resetControl(); // a new person can take the controls
}

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

async function saveStrip() {
  const btn = $('#orn-save');
  if (btn.classList.contains('busy')) return;
  btn.classList.add('busy');
  try {
    const canvas = state.stripCanvas || await state.stripReady;
    const out = await saveToFolder(canvas, { format: state.format, design: state.design });
    if (out.method === 'download') {
      toast('The strip was downloaded to your Downloads folder.', !canPickFolder());
    } else {
      toast(`Saved! 🎄 ${out.where}`);
    }
    if (CONFIG.printAfterSave) printStrip(canvas.toDataURL('image/png'));
    updateFolderLink();
  } catch (err) {
    console.error(err);
    toast('Sorry, the strip couldn’t be saved. Please try again.', true);
  } finally {
    btn.classList.remove('busy');
  }
}

async function updateFolderLink() {
  const link = $('#change-folder');
  const name = await savedFolderName();
  link.hidden = !name;
  if (name) link.textContent = `Saving to “${name}” · change folder`;
}

function printStrip(dataUrl) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!DOCTYPE html><title>Photostrip</title>
    <style>@page{margin:0}html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center}
    img{width:${CONFIG.stripPrint.widthMm}mm;height:${CONFIG.stripPrint.heightMm}mm}</style>
    <img src="${dataUrl}" onload="setTimeout(()=>{print();close()},200)">`);
  w.document.close();
}

// ---------- Actions ----------
document.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (card) {
    state.format = Number(card.dataset.format);
    if (state.photos.length > state.format) state.photos.length = state.format;
    $$('.card').forEach((c) => c.classList.toggle('selected', c === card));
    $('[data-action="format-next"]').hidden = false;
    return;
  }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  switch (el.dataset.action) {
    case 'start': resetSession(); show('format'); break;
    case 'go':
      if (el.dataset.to === 'camera') { state.photos = []; state.index = 0; }
      show(el.dataset.to);
      break;
    case 'format-next': show('design'); break;
    case 'design-next': show('havefun'); break;
    case 'retake': show('camera'); break;
    case 'preview-next':
      if (state.index + 1 < state.format) { state.index++; show('camera'); } else show('final');
      break;
    case 'save': saveStrip(); break;
    case 'change-folder':
      chooseFolder().then(() => { updateFolderLink(); toast('Save folder updated.'); }).catch(() => {});
      break;
    case 'new': resetSession(); show('home'); break;
  }
});

// Esc on the camera screen goes back to the "Have fun" screen.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.screen === 'camera') show('havefun');
});

show('home');
