// MediaPipe Hand Landmarker wrapper: turns raw landmarks into simple "hand cursors"
// with a smoothed position, a debounced fist (clenched) state and a debounced pinch
// (thumb tip touching index tip) state with its own smoothed pinch point.
import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { CONFIG } from './config.js';

const WRIST = 0;
// [tip, pip, mcp] for index, middle, ring, pinky
const FINGERS = [[8, 6, 5], [12, 10, 9], [16, 14, 13], [20, 18, 17]];
const PALM = [0, 5, 9, 13, 17];
const THUMB_TIP = 4, INDEX_TIP = 8, MIDDLE_MCP = 9;
// Thumb–index gap relative to the hand's size (wrist to middle knuckle). Two thresholds
// so the pinch doesn't flicker when the fingers hover around the limit.
const PINCH_ON = 0.3, PINCH_OFF = 0.45;

let landmarker = null;
let lastVideoTime = -1;
const tracks = []; // persistent per-hand state, matched by proximity

export async function initHands() {
  const fileset = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe/wasm', import.meta.url).href);
  const make = (delegate) => HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: new URL('../vendor/models/hand_landmarker.task', import.meta.url).href, delegate },
    runningMode: 'VIDEO',
    numHands: CONFIG.maxHands,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    landmarker = await make('GPU');
  } catch (err) {
    console.warn('GPU delegate unavailable, falling back to CPU', err);
    landmarker = await make('CPU');
  }
}

export const handsReady = () => landmarker !== null;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function isFistPose(lm) {
  const wrist = lm[WRIST];
  let folded = 0;
  for (const [tip, pip] of FINGERS) {
    // A curled finger's tip ends up closer to the wrist than its middle joint.
    if (dist(lm[tip], wrist) < dist(lm[pip], wrist) * 1.05) folded++;
  }
  return folded >= 3;
}

/** Thumb–index gap divided by hand size (small = pinched). */
function pinchRatio(lm) {
  return dist(lm[THUMB_TIP], lm[INDEX_TIP]) / Math.max(1e-6, dist(lm[WRIST], lm[MIDDLE_MCP]));
}

// ---------- One Euro filter ----------
// Smooths a lot while the hand is still (no jitter) and little while it moves (no lag).
// About 25% less jitter and 70% less lag than the plain smoothing used before (see README).
class LowPass {
  constructor() { this.y = null; }
  run(x, a) { this.y = this.y === null ? x : this.y + a * (x - this.y); return this.y; }
}
class OneEuro {
  constructor() { this.x = new LowPass(); this.dx = new LowPass(); this.t = null; }
  static alpha(cutoff, dt) { return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt)); }
  run(v, t) {
    const { minCutoff, beta } = CONFIG.cursorFilter;
    const dt = this.t === null ? 1 / 30 : Math.max(1e-3, t - this.t);
    this.t = t;
    const prev = this.x.y;
    const speed = this.dx.run(prev === null ? 0 : (v - prev) / dt, OneEuro.alpha(1, dt));
    return this.x.run(v, OneEuro.alpha(minCutoff + beta * Math.abs(speed), dt));
  }
}
const filters = () => ({ x: new OneEuro(), y: new OneEuro(), px: new OneEuro(), py: new OneEuro() });

/** All four fingers stretched out and the thumb away from the index: an open palm. */
function isOpenPose(lm) {
  const wrist = lm[WRIST];
  for (const [tip, pip] of FINGERS) if (dist(lm[tip], wrist) < dist(lm[pip], wrist) * 1.12) return false;
  return pinchRatio(lm) > 0.55;
}

const vote = (t, key, now) => {
  const votes = key + 'Votes';
  t[votes] = Math.max(-3, Math.min(3, t[votes] + (now ? 1 : -1)));
  if (t[votes] >= 2) t[key] = true;
  if (t[votes] <= -2) t[key] = false;
};

/**
 * Detect hands in the current video frame.
 * @param {HTMLVideoElement} video
 * @param {(nx:number, ny:number) => {x:number,y:number}} toStage maps mirrored-normalised coords to stage px
 * @returns {Array<{id:number, x:number, y:number, fist:boolean, open:boolean, pinch:boolean,
 *   px:number, py:number, hand:string, size:number}>} `size` is the hand's size in stage px
 */
export function detectHands(video, toStage) {
  if (!landmarker || video.readyState < 2) return activeTracks();
  if (video.currentTime === lastVideoTime) return activeTracks();
  lastVideoTime = video.currentTime;

  const now = performance.now();
  const result = landmarker.detectForVideo(video, now);
  const seen = new Set();
  const t = now / 1000;

  (result.landmarks || []).forEach((lm, i) => {
    const hand = result.handednesses?.[i]?.[0]?.categoryName || result.handedness?.[i]?.[0]?.categoryName || '?';
    // Palm centre stays steady while the fingers curl, so it makes a good cursor.
    let nx = 0, ny = 0;
    for (const k of PALM) { nx += lm[k].x; ny += lm[k].y; }
    nx /= PALM.length; ny /= PALM.length;
    const p = toStage(1 - nx, ny); // mirror: selfie view
    const fistNow = isFistPose(lm);
    const ratio = pinchRatio(lm);
    const pp = toStage(1 - (lm[THUMB_TIP].x + lm[INDEX_TIP].x) / 2, (lm[THUMB_TIP].y + lm[INDEX_TIP].y) / 2);
    const size = (dist(lm[WRIST], lm[MIDDLE_MCP]) * 1512) / (1 - 2 * CONFIG.handMarginX);

    // Match to the nearest existing track, preferring the same hand (left/right).
    let best = null, bestD = 250;
    for (const tr of tracks) {
      if (seen.has(tr)) continue;
      const d = Math.hypot(tr.x - p.x, tr.y - p.y) + (tr.hand === hand ? 0 : 120);
      if (d < bestD) { best = tr; bestD = d; }
    }
    if (!best) {
      best = { id: Math.random(), hand, x: p.x, y: p.y, px: pp.x, py: pp.y, size, f: filters(),
        fist: false, fistVotes: 0, open: false, openVotes: 0, pinch: false, pinchVotes: 0, lost: 0 };
      tracks.push(best);
    }
    best.hand = hand;
    best.x = best.f.x.run(p.x, t);
    best.y = best.f.y.run(p.y, t);
    best.px = best.f.px.run(pp.x, t);
    best.py = best.f.py.run(pp.y, t);
    best.size += (size - best.size) * 0.3;
    // Debounce the poses so a single noisy frame doesn't drop a sticker.
    vote(best, 'fist', fistNow);
    vote(best, 'open', !fistNow && isOpenPose(lm));
    // A clenched fist also brings thumb and index together, so it never counts as a pinch.
    vote(best, 'pinch', !fistNow && (best.pinch ? ratio < PINCH_OFF : ratio < PINCH_ON));
    if (best.fist) best.pinch = false;
    best.lost = 0;
    seen.add(best);
  });

  for (let i = tracks.length - 1; i >= 0; i--) {
    const tr = tracks[i];
    if (!seen.has(tr) && ++tr.lost > 8) tracks.splice(i, 1); // ~quarter second grace
  }
  return activeTracks();
}

function activeTracks() {
  return tracks.filter((tr) => tr.lost === 0);
}

export function resetHands() {
  tracks.length = 0;
}
