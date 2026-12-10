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

/**
 * Detect hands in the current video frame.
 * @param {HTMLVideoElement} video
 * @param {(nx:number, ny:number) => {x:number,y:number}} toStage maps mirrored-normalised coords to stage px
 * @returns {Array<{id:number,x:number,y:number,fist:boolean,pinch:boolean,px:number,py:number}>}
 */
export function detectHands(video, toStage) {
  if (!landmarker || video.readyState < 2) return activeTracks();
  if (video.currentTime === lastVideoTime) return activeTracks();
  lastVideoTime = video.currentTime;

  const result = landmarker.detectForVideo(video, performance.now());
  const seen = new Set();

  for (const lm of result.landmarks || []) {
    // Palm centre stays steady while the fingers curl, so it makes a good cursor.
    let nx = 0, ny = 0;
    for (const i of PALM) { nx += lm[i].x; ny += lm[i].y; }
    nx /= PALM.length; ny /= PALM.length;
    const p = toStage(1 - nx, ny); // mirror: selfie view
    const fistNow = isFistPose(lm);
    const ratio = pinchRatio(lm);
    const pp = toStage(1 - (lm[THUMB_TIP].x + lm[INDEX_TIP].x) / 2, (lm[THUMB_TIP].y + lm[INDEX_TIP].y) / 2);

    // Match to the nearest existing track.
    let best = null, bestD = 250;
    for (const t of tracks) {
      if (seen.has(t)) continue;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d < bestD) { best = t; bestD = d; }
    }
    if (!best) {
      best = { id: Math.random(), x: p.x, y: p.y, fist: false, fistVotes: 0,
        pinch: false, pinchVotes: 0, px: pp.x, py: pp.y, lost: 0 };
      tracks.push(best);
    }
    const a = CONFIG.cursorSmoothing;
    best.x += (p.x - best.x) * a;
    best.y += (p.y - best.y) * a;
    // Debounce the fist state so a single noisy frame doesn't drop a sticker.
    best.fistVotes = Math.max(-3, Math.min(3, best.fistVotes + (fistNow ? 1 : -1)));
    if (best.fistVotes >= 2) best.fist = true;
    if (best.fistVotes <= -2) best.fist = false;
    // A clenched fist also brings thumb and index together, so it never counts as a pinch.
    const pinchNow = !fistNow && (best.pinch ? ratio < PINCH_OFF : ratio < PINCH_ON);
    best.pinchVotes = Math.max(-3, Math.min(3, best.pinchVotes + (pinchNow ? 1 : -1)));
    if (best.pinchVotes >= 2) best.pinch = true;
    if (best.pinchVotes <= -2 || best.fist) best.pinch = false;
    best.px += (pp.x - best.px) * a;
    best.py += (pp.y - best.py) * a;
    best.lost = 0;
    seen.add(best);
  }

  for (let i = tracks.length - 1; i >= 0; i--) {
    const t = tracks[i];
    if (!seen.has(t) && ++t.lost > 8) tracks.splice(i, 1); // ~quarter second grace
  }
  return activeTracks();
}

function activeTracks() {
  return tracks.filter((t) => t.lost === 0);
}

export function resetHands() {
  tracks.length = 0;
}
