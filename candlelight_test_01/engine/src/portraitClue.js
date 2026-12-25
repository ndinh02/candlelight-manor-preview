import { CLUE, CODE, announceClue } from './puzzleConfig.js';
import { DIGIT_UVS } from './portraitMask.js';

/**
 * CPU twin of the portrait shader's reveal amount (createManorSurfaceMaterial, opts.reveal). When the torch has
 * kept the four numerals revealed for a moment, the clue is written to the notes once.
 */
// Canvas: 0.96 x 1.26 m, centre (6.65, 2.18, -0.095), facing -z, its u axis running towards -x.
const CX = 6.65, CY = 2.18, CZ = -0.095, W = 0.96, H = 1.26;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** World position of a canvas uv. */
export function canvasPoint(u, v, out = [0, 0, 0]) {
  out[0] = CX - (u - 0.5) * W; out[1] = CY + (v - 0.5) * H; out[2] = CZ;
  return out;
}

/** 0..1 for one point on the canvas lit by a torch at (tx,ty,tz) aimed along unit (ax,ay,az). */
export function revealAt(p, tx, ty, tz, ax, ay, az) {
  const dx = tx - p[0], dy = ty - p[1], dz = tz - p[2];
  const d = Math.hypot(dx, dy, dz) || 1e-4;
  const graze = Math.max(-dz / d, 0); // L . n with n = (0, 0, -1): the torch must be in front of the canvas
  const rake = (1 - smooth(0.36, 0.60, graze)) * smooth(0.02, 0.08, graze);
  const beam = smooth(0.885, 0.975, -(dx * ax + dy * ay + dz * az) / d);
  return rake * beam * (1 - smooth(1.7, 2.4, d));
}

/** Mean reveal over the four numerals. */
export function revealAmount(torchPos, aim) {
  const p = [0, 0, 0];
  let sum = 0;
  for (const [u, v] of DIGIT_UVS) {
    canvasPoint(u, v, p);
    sum += revealAt(p, torchPos.x, torchPos.y, torchPos.z, aim.x, aim.y, aim.z);
  }
  return sum / DIGIT_UVS.length;
}

const HOLD = 0.7, LEVEL = 0.6;
let held_t = 0, done = false, last = 0;

export function updatePortraitClue({ held, torchPos, aim, dt, shutterClosed = false }) {
  const beam = (held === 'flashlight' || held === 'bullseye_lantern') && !shutterClosed;
  last = beam ? revealAmount(torchPos, aim) : 0;
  if (done) return;
  held_t = last > LEVEL ? held_t + dt : 0;
  if (held_t >= HOLD) {
    done = true;
    announceClue(
      CLUE.portrait,
      'Under the glaze',
      `Four numerals, painted over in the skirt, rise out of the canvas when light skims it: ${[...CODE].join(' ')}.`,
    );
  }
}

/** For tests. */
export function portraitClueState() { return { reveal: last, holdSeconds: held_t, announced: done }; }
