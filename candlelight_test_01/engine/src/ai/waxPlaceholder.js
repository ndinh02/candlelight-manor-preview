import * as THREE from 'three';
import { assemble, clipsFor, fromFile, mix, ramp, reel, reel2, sculptor, sharedVertexColorMaterial, wrap } from './bodyKit.js';
import { wearCandles } from '../shaders.js';

/**
 * The wax-bound servant, built from code: after sheets/08_wax_servant_enemy_turnaround.jpg: a stooped
 * footman in green livery and an iron collar, whose head, hands and shoulders have run like candles, with stubs still burning on
 * him. One skinned mesh (cloth, wax, iron; linen & leather folded into cloth via vertex colors), 17 bones, and the clips the AI asks
 * for by name. When assets/models/enemies/wax_servant.glb exists (same clip and bone names), that is used instead.
 * Metres; he stands on y = 0 and faces +z.
 */

/** name: [parent, x, y, z] in the bind pose, world space. */
const BONES = {
  hips: [null, 0, 0.92, 0],
  spine: ['hips', 0, 1.08, -0.01],
  chest: ['spine', 0, 1.28, 0.00],
  neck: ['chest', 0, 1.46, 0.055],
  head: ['neck', 0, 1.535, 0.105],
  upper_arm_l: ['chest', 0.185, 1.405, 0.015], forearm_l: ['upper_arm_l', 0.235, 1.135, 0.010], hand_l: ['forearm_l', 0.250, 0.885, 0.050],
  upper_arm_r: ['chest', -0.185, 1.405, 0.015], forearm_r: ['upper_arm_r', -0.235, 1.135, 0.010], hand_r: ['forearm_r', -0.250, 0.885, 0.050],
  thigh_l: ['hips', 0.092, 0.90, 0], shin_l: ['thigh_l', 0.100, 0.485, 0.012], foot_l: ['shin_l', 0.104, 0.085, -0.010],
  thigh_r: ['hips', -0.092, 0.90, 0], shin_r: ['thigh_r', -0.100, 0.485, 0.012], foot_r: ['shin_r', -0.104, 0.085, -0.010],
};
const at = (n) => BONES[n].slice(1);

const geoCache = new WeakMap(); // the same body for every servant sharing a livery material
function bodyGeometry(m) {
  let shared = geoCache.get(m.servantLivery);
  if (shared) return shared;
  const s = sculptor();
  const torso = (x, y) => (y < 1.08 ? mix('hips', 'spine', ramp(0.92, 1.08, y)) : y < 1.30 ? mix('spine', 'chest', ramp(1.10, 1.28, y)) : mix('chest', 'neck', ramp(1.42, 1.50, y)));

  // Coat: body, then skirts that part over the legs.
  const coat = [
    { p: [0, 0.86, -0.005], rx: 0.168, rz: 0.128 }, { p: [0, 0.98, -0.010], rx: 0.152, rz: 0.118 }, { p: [0, 1.10, -0.014], rx: 0.158, rz: 0.126 },
    { p: [0, 1.22, -0.012], rx: 0.176, rz: 0.140 }, { p: [0, 1.33, -0.006], rx: 0.190, rz: 0.142 }, { p: [0, 1.405, 0.008], rx: 0.182, rz: 0.120 },
    { p: [0, 1.445, 0.030], rx: 0.128, rz: 0.098 }, { p: [0, 1.480, 0.052], rx: 0.080, rz: 0.076 },
  ];
  s.tube(0, coat, torso, { seg: 30, flat: true });
  const skirt = [
    { p: [0, 1.00, -0.012], rx: 0.158, rz: 0.124, fold: 0.00 }, { p: [0, 0.90, -0.016], rx: 0.184, rz: 0.146, fold: 0.02 },
    { p: [0, 0.76, -0.024], rx: 0.214, rz: 0.176, fold: 0.05 }, { p: [0, 0.60, -0.034], rx: 0.236, rz: 0.202, fold: 0.08 }, { p: [0, 0.47, -0.040], rx: 0.250, rz: 0.220, fold: 0.11 },
    { p: [0, 0.462, -0.040], rx: 0.244, rz: 0.214, fold: 0.11 }, { p: [0, 0.60, -0.034], rx: 0.230, rz: 0.196, fold: 0.08 }, { p: [0, 0.90, -0.016], rx: 0.178, rz: 0.140, fold: 0.02 },
  ];
  s.tube(0, skirt, (x, y) => {
    const legs = ramp(0.94, 0.55, y) * 0.62, l = ramp(-0.09, 0.09, x);
    return { hips: 1 - legs, thigh_l: legs * l, thigh_r: legs * (1 - l) };
  }, { seg: 48, folds: 9, cap: false, flat: true, gap: 0.42 });
  // Waistcoat showing between the coat's edges, and a neckcloth that has not been washed.
  s.tube(2, [{ p: [0, 0.83, 0.052], rx: 0.105, rz: 0.080 }, { p: [0, 0.95, 0.046], rx: 0.098, rz: 0.076 }, { p: [0, 1.10, 0.048], rx: 0.070, rz: 0.076 }, { p: [0, 1.28, 0.058], rx: 0.048, rz: 0.084 }, { p: [0, 1.36, 0.056], rx: 0.030, rz: 0.080 }], torso, { seg: 22, flat: true });
  for (const [y, w, d] of [[1.405, 0.034, 0.150], [1.365, 0.042, 0.158], [1.320, 0.036, 0.158]]) s.tube(2, [{ p: [0, y, d - 0.03], rx: w * 0.6, rz: 0.022 }, { p: [0, y - 0.022, d - 0.022], rx: w, rz: 0.026, fold: 0.13 }, { p: [0, y - 0.052, d - 0.018], rx: w * 1.25, rz: 0.028, fold: 0.2 }], 'chest', { seg: 26, folds: 7, flat: true });
  for (let i = 0; i < 6; i++) s.lump(2, i < 3 ? 'spine' : 'chest', [0.0, 0.90 + i * 0.062, 0.126 + [0, -0.002, -0.003, -0.002, 0.002, 0.008][i]], [0.0095, 0.0095, 0.006], 0, 8);

  for (const [k, sx] of [['l', 1], ['r', -1]]) {
    const [ua, fa, ha] = [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`], [th, sh, ft] = [`thigh_${k}`, `shin_${k}`, `foot_${k}`];
    const A = at(ua), F = at(fa), H = at(ha);
    const lerp = (P, Q, t) => P.map((v, i) => v + (Q[i] - v) * t);
    // Sleeve with a turned-back cuff.
    s.tube(0, [
      { p: [A[0] - sx * 0.045, A[1] + 0.012, A[2]], rx: 0.052, rz: 0.060 }, { p: A, rx: 0.066, rz: 0.070 }, { p: lerp(A, F, 0.35), rx: 0.059, rz: 0.062 }, { p: lerp(A, F, 0.8), rx: 0.050, rz: 0.053 },
      { p: F, rx: 0.049, rz: 0.053 }, { p: lerp(F, H, 0.3), rx: 0.047, rz: 0.050 }, { p: lerp(F, H, 0.52), rx: 0.050, rz: 0.053 },
      { p: lerp(F, H, 0.54), rx: 0.068, rz: 0.070 }, { p: lerp(F, H, 0.86), rx: 0.076, rz: 0.078 }, { p: lerp(F, H, 0.87), rx: 0.060, rz: 0.060 },
    ], (x, y) => (y > F[1] + 0.06 ? mix(ua, 'chest', ramp(A[1] - 0.02, A[1] + 0.05, y) * 0.6) : mix(ua, fa, ramp(F[1] + 0.06, F[1] - 0.06, y))), { seg: 16 });
    // A frill of dirty linen at the wrist.
    s.tube(2, [{ p: lerp(F, H, 0.84), rx: 0.050, fold: 0.05 }, { p: lerp(F, H, 0.98), rx: 0.060, fold: 0.16 }, { p: lerp(F, H, 1.0), rx: 0.052, fold: 0.16 }, { p: lerp(F, H, 0.88), rx: 0.040, fold: 0 }], fa, { seg: 28, folds: 8, cap: false });
    // The hand: fingers that have run together and then too far.
    s.lump(1, ha, [H[0], H[1] - 0.035, H[2] + 0.004], [0.026, 0.055, 0.042], 0.14, 16);
    for (const [i, z, l] of [[0, 0.030, 0.105], [1, 0.012, 0.145], [2, -0.008, 0.125], [3, -0.026, 0.085]]) {
      const y0 = H[1] - 0.072, bend = sx * -0.010 * (i % 2 ? 1 : 0.4);
      s.tube(1, [{ p: [H[0], y0 + 0.02, H[2] + z], rx: 0.0125 }, { p: [H[0] + bend, y0 - l * 0.4, H[2] + z * 1.15 + 0.006], rx: 0.0105 }, { p: [H[0] + bend * 2.4, y0 - l * 0.8, H[2] + z * 1.2 + 0.018], rx: 0.0080 }, { p: [H[0] + bend * 3, y0 - l, H[2] + z * 1.2 + 0.026], rx: 0.0095 }, { p: [H[0] + bend * 3, y0 - l - 0.010, H[2] + z * 1.2 + 0.027], rx: 0.004 }], ha, { seg: 9 });
    }
    s.tube(1, [{ p: [H[0], H[1] - 0.02, H[2] + 0.030], rx: 0.013 }, { p: [H[0] - sx * 0.010, H[1] - 0.060, H[2] + 0.062], rx: 0.011 }, { p: [H[0] - sx * 0.012, H[1] - 0.105, H[2] + 0.070], rx: 0.007 }], ha, { seg: 9 });
    s.drip(ha, [H[0] + sx * 0.022, H[1] + 0.005, H[2]], 0.11, 0.008); s.drip(fa, [F[0] + sx * 0.048, F[1] + 0.03, F[2]], 0.13, 0.010, [sx * 0.004, 0]);

    // Breeches, stocking, shoe.
    const T = at(th), S = at(sh), O = at(ft);
    s.tube(3, [{ p: [T[0], T[1] + 0.02, 0], rx: 0.088, rz: 0.098 }, { p: lerp(T, S, 0.35), rx: 0.082, rz: 0.090 }, { p: lerp(T, S, 0.8), rx: 0.064, rz: 0.070 }, { p: lerp(T, S, 1.05), rx: 0.056, rz: 0.062 }, { p: lerp(S, O, 0.12), rx: 0.054, rz: 0.058 }], (x, y) => (y > 0.75 ? mix(th, 'hips', ramp(0.84, 0.94, y) * 0.5) : mix(th, sh, ramp(0.54, 0.43, y))), { seg: 16 });
    s.tube(3, [{ p: lerp(S, O, 0.10), rx: 0.070, rz: 0.076 }, { p: lerp(S, O, 0.34), rx: 0.063, rz: 0.069 }, { p: lerp(S, O, 0.35), rx: 0.052, rz: 0.058 }, { p: [S[0], 0.26, -0.010], rx: 0.049, rz: 0.055 }, { p: [O[0], 0.14, -0.006], rx: 0.043, rz: 0.049 }, { p: [O[0], 0.05, 0.002], rx: 0.045, rz: 0.055 }], sh, { seg: 16 });
    s.lump(3, ft, [O[0], 0.042, 0.038], [0.048, 0.044, 0.132], 0.03, 16, (v) => { if (v.y < -0.038) v.y = -0.040; });
    s.lump(1, ft, [O[0] + sx * 0.008, 0.030, 0.075], [0.056, 0.034, 0.085], 0.30, 14, (v) => { if (v.y < -0.026) v.y = -0.028; });
    s.drip(sh, [O[0] + sx * 0.048, 0.26, 0.012], 0.15, 0.011);
  }

  // Head: a face that has slid. No eyes, only the places for them.
  const H = [0, 1.605, 0.125];
  s.lump(1, 'head', H, [0.079, 0.112, 0.096], 0.05, 40, (v) => {
    const front = ramp(0.02, 0.09, v.z);
    for (const sx of [-1, 1]) {
      const d = Math.hypot((v.x - sx * 0.032) / 0.021, (v.y - 0.014 + (sx > 0 ? 0.008 : 0)) / 0.024);
      v.z -= front * 0.040 * Math.exp(-d * d);
    }
    v.z += front * 0.018 * Math.exp(-((v.x / 0.012) ** 2) - (((v.y + 0.006) / 0.032) ** 2)); // what is left of a nose
    const m = Math.hypot((v.x - 0.006) / 0.026, (v.y + 0.062) / 0.030); v.z -= front * 0.030 * Math.exp(-m * m); // a mouth that hangs open
    if (v.y < -0.05) { v.y -= (-0.05 - v.y) * 0.75; v.x *= 0.88; } // the jaw has run down
  });
  s.tube(1, [{ p: [0, 1.44, 0.050], rx: 0.062, rz: 0.058 }, { p: [0, 1.50, 0.078], rx: 0.050, rz: 0.050 }, { p: [0, 1.56, 0.105], rx: 0.052, rz: 0.054 }], (x, y) => mix('neck', 'head', ramp(1.50, 1.56, y)), { seg: 16 });
  for (const [x, y, z, l, r] of [[-0.030, 1.52, 0.205, 0.10, 0.009], [0.008, 1.505, 0.205, 0.15, 0.011], [0.036, 1.525, 0.190, 0.075, 0.008], [-0.052, 1.56, 0.170, 0.09, 0.008], [0.062, 1.57, 0.150, 0.12, 0.009]]) s.drip('head', [x, y + 0.012, z - 0.012], l * 0.8, r * 1.15);
  // What has set over the crown, thick at the edge where it stopped.
  s.lump(1, 'head', [0, 1.668, 0.098], [0.084, 0.066, 0.096], 0.07, 36, (v) => {
    if (v.z > 0.03) v.y += (v.z - 0.03) * 0.55; // the brow shows
    if (v.y < 0) v.multiplyScalar(1 + 0.05 * Math.sin(Math.atan2(v.x, v.z) * 9));
  });
  for (const [x, y, z, l, r] of [[-0.062, 1.690, 0.165, 0.085, 0.011], [-0.030, 1.700, 0.190, 0.050, 0.010], [0.022, 1.702, 0.192, 0.095, 0.011], [0.056, 1.692, 0.170, 0.060, 0.010],
    [-0.084, 1.655, 0.085, 0.12, 0.012], [0.085, 1.655, 0.080, 0.10, 0.012], [-0.050, 1.640, 0.012, 0.13, 0.012], [0.000, 1.640, 0.002, 0.10, 0.012], [0.045, 1.640, 0.010, 0.14, 0.012]]) s.drip('head', [x * 0.92, y, 0.098 + (z - 0.098) * 0.90], l, r);
  // The iron collar: a hinged band with studs, over a plate that lies on the collarbones.
  const hang = mixed('chest', 'neck', 0.35);
  s.tube(4, [{ p: [0, 1.478, 0.050], rx: 0.096, rz: 0.096 }, { p: [0, 1.482, 0.050], rx: 0.106, rz: 0.106 }, { p: [0, 1.520, 0.056], rx: 0.106, rz: 0.106 }, { p: [0, 1.524, 0.056], rx: 0.096, rz: 0.096 }, { p: [0, 1.480, 0.050], rx: 0.094, rz: 0.094 }], hang, { seg: 28, cap: false, flat: true });
  s.tube(4, [{ p: [0, 1.486, 0.050], rx: 0.100, rz: 0.100 }, { p: [0, 1.462, 0.050], rx: 0.132, rz: 0.128 }, { p: [0, 1.418, 0.044], rx: 0.158, rz: 0.142 }, { p: [0, 1.412, 0.044], rx: 0.150, rz: 0.134 }], hang, { seg: 28, cap: false, flat: true });
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; s.lump(4, hang, [Math.sin(a) * 0.110, 1.502, 0.054 + Math.cos(a) * 0.110], [0.010, 0.010, 0.010], 0, 8); }
  for (const sx of [-1, 1]) s.tube(4, [{ p: [sx * 0.100, 1.506, 0.055], rx: 0.008 }, { p: [sx * 0.158, 1.510, 0.055], rx: 0.008 }, { p: [sx * 0.162, 1.510, 0.055], rx: 0.011 }, { p: [sx * 0.170, 1.510, 0.055], rx: 0.011 }], hang, { seg: 8 });

  // Mounds where the tapers were stood on him, and what has run from them.
  s.lump(1, 'chest', [-0.128, 1.432, 0.038], [0.086, 0.056, 0.098], 0.10, 28);
  s.lump(1, 'chest', [0.124, 1.430, 0.030], [0.078, 0.048, 0.092], 0.11, 26);
  s.lump(1, 'chest', [-0.02, 1.40, -0.110], [0.118, 0.075, 0.046], 0.11, 26);
  for (const [b, x, y, z, l, r] of [
    ['upper_arm_r', -0.245, 1.41, 0.025, 0.21, 0.014], ['upper_arm_r', -0.225, 1.41, 0.055, 0.13, 0.012], ['upper_arm_l', 0.240, 1.405, 0.010, 0.17, 0.013],
  ]) s.drip(b, [x, y, z], l, r);
  for (const [side, x, y, l, r] of [
    [1, -0.168, 1.41, 0.20, 0.013], [1, -0.146, 1.42, 0.30, 0.015], [1, -0.124, 1.42, 0.16, 0.012], [1, -0.100, 1.425, 0.24, 0.013], [1, -0.082, 1.425, 0.10, 0.011],
    [1, 0.092, 1.425, 0.13, 0.012], [1, 0.115, 1.42, 0.22, 0.014], [1, 0.140, 1.41, 0.12, 0.012], [1, 0.160, 1.40, 0.18, 0.012],
    [-1, -0.11, 1.38, 0.20, 0.013], [-1, -0.08, 1.37, 0.34, 0.016], [-1, -0.045, 1.36, 0.18, 0.012], [-1, -0.012, 1.36, 0.27, 0.015], [-1, 0.03, 1.36, 0.14, 0.012], [-1, 0.06, 1.37, 0.30, 0.013],
  ]) s.runOn('chest', coat, side, x, y + (side > 0 ? 0.004 : 0.01), l, r);
  for (const [b, x, y, z, h, r] of TAPERS) s.tube(1, [{ p: [x, y - 0.03, z], rx: r * 1.5 }, { p: [x, y + 0.01, z], rx: r * 1.05 }, { p: [x, y + h - 0.006, z], rx: r * 0.95 }, { p: [x, y + h, z], rx: r * 1.12 }, { p: [x, y + h - 0.003, z], rx: r * 0.6 }], b, { seg: 12 });
  shared = s.build([
    [[0, m.servantLivery.color], [2, m.servantLinen.color], [3, m.servantLeather.color]],
    [[1, null]],
    [[4, null]],
  ]);
  geoCache.set(m.servantLivery, shared);
  return shared;
}
/** Bone, x, foot y, z, height, radius of the candle stubs. */
export const TAPERS = [
  ['chest', -0.165, 1.476, 0.012, 0.082, 0.0125], ['chest', -0.122, 1.480, -0.030, 0.052, 0.0115], ['chest', 0.150, 1.470, 0.006, 0.064, 0.0120],
  ['head', -0.036, 1.728, 0.075, 0.040, 0.0110], ['head', 0.044, 1.726, 0.062, 0.030, 0.0115],
];

const TAPER_OFFSETS = TAPERS.map(([b, x, y, z, h]) => {
  const o = at(b);
  return [b, x - o[0], y + h + 0.004 - o[1], z - o[2]];
});

/** Candle wick-tip offsets for the 2048px WebP TRELLIS.2 wax_servant.glb (chest at (0,1.28,0), head at (0,1.54,0.055)). */
const GLB_TAPER_OFFSETS = [
  ['head', -0.0443, 0.2505, 0.0724], // crown_r
  ['head', 0.0557, 0.2239, 0.0278], // crown_l
  ['chest', -0.1756, 0.2812, 0.0182], // shoulder_r_0
  ['chest', -0.1323, 0.3010, -0.0789], // shoulder_r_1
  ['chest', -0.1296, 0.2694, 0.0788], // shoulder_r_2
  ['chest', 0.1527, 0.2998, -0.0719], // shoulder_l_0
  ['chest', 0.1481, 0.2980, 0.0363], // shoulder_l_1
];
export const MAX_TAPERS = Math.max(TAPERS.length, GLB_TAPER_OFFSETS.length);

function mixed(a, b, k) { return () => mix(a, b, k); }

// ----------------------------------------------------------------------------------------------------------- clips
// Leaning, head hung to one side, arms forgotten.
const STOOP = {
  spine: [9, 0, 2], chest: [10, 0, -3], neck: [4, 0, 6], head: [-4, -4, 9], upper_arm_l: [-4, 0, 5], forearm_l: [-14, 0, 0], hand_l: [-6, 0, 0],
  upper_arm_r: [-10, 0, -8], forearm_r: [-30, 0, 0], hand_r: [-14, 0, 0], thigh_l: [-4, 0, 2], shin_l: [9, 0, 0], foot_l: [-4, 0, 0], thigh_r: [-5, 0, -2], shin_r: [12, 0, 0], foot_r: [-6, 0, 0], at: [0, -0.012, 0],
};
const REACH = { ...STOOP, spine: [15, 0, 0], chest: [10, 0, 0], neck: [-4, 0, 0], head: [-8, 0, 7], upper_arm_l: [-58, 0, 8], forearm_l: [-28, 0, 0], hand_l: [16, 0, 0], upper_arm_r: [-72, 0, -6], forearm_r: [-22, 0, 0], hand_r: [18, 0, 0] };

let clips = null;
function makeClips() {
  if (clips) return clips;
  const S = STOOP, R = REACH, { clip, stride } = clipsFor('wax', at('hips'));
  const kneel = { ...S, at: [0, -0.425, 0.02], hips: [6, 0, 5], spine: [20, 0, 6], chest: [16, 0, 0], neck: [18, 0, 4], thigh_l: [-88, 0, 6], shin_l: [92, 0, 0], foot_l: [-6, 0, 0], thigh_r: [4, 0, -5], shin_r: [98, 0, 0], foot_r: [46, 0, 0], upper_arm_l: [-32, 0, 10], forearm_l: [-52, 0, 0], upper_arm_r: [-6, 0, -22], forearm_r: [-18, 0, 0] };
  const down = { at: [0, -0.775, 0.30], hips: [84, 0, 6], spine: [2, 0, 4], chest: [-4, 0, 6], neck: [-14, 30, 0], head: [-6, 38, 0], upper_arm_l: [-138, 0, 26], forearm_l: [-34, 0, 0], hand_l: [0, 0, 0], upper_arm_r: [-28, 0, -34], forearm_r: [-46, 0, 0], hand_r: [0, 0, 0], thigh_l: [-14, 0, 9], shin_l: [22, 0, 0], foot_l: [52, 0, 0], thigh_r: [2, 0, -8], shin_r: [10, 0, 0], foot_r: [62, 0, 0] };
  const hit = { ...S, at: [0, -0.02, -0.06], spine: [-12, 10, 6], chest: [-16, 12, 4], neck: [-20, 14, 10], head: [-26, 20, 16], upper_arm_l: [18, 0, 30], forearm_l: [-46, 0, 0], upper_arm_r: [22, 0, -34], forearm_r: [-40, 0, 0], thigh_l: [10, 0, 3], shin_l: [14, 0, 0], thigh_r: [-16, 0, -4], shin_r: [22, 0, 0] };
  const shield = { ...S, at: [0, -0.03, -0.05], spine: [-2, -14, 0], chest: [2, -16, 0], neck: [10, -18, 0], head: [16, -24, 8], upper_arm_r: [-112, 0, 26], forearm_r: [-92, 0, 0], hand_r: [-20, 0, 0], upper_arm_l: [-62, 0, 14], forearm_l: [-78, 0, 0] };
  const back = { ...R, at: [0, -0.03, -0.05], spine: [-6, 24, 0], chest: [-4, 26, 0], neck: [6, -20, 0], head: [-4, -26, 8], upper_arm_r: [-128, 0, -42], forearm_r: [-62, 0, 0], hand_r: [-22, 0, 0], upper_arm_l: [-54, 0, 16], thigh_l: [-22, 0, 3], shin_l: [16, 0, 0], thigh_r: [14, 0, -4], shin_r: [18, 0, 0] };
  const through = { ...R, at: [0, -0.07, 0.09], spine: [28, -26, 0], chest: [22, -26, 0], neck: [-14, 22, 0], head: [-14, 20, 4], upper_arm_r: [-46, 0, 34], forearm_r: [-12, 0, 0], hand_r: [24, 0, 0], upper_arm_l: [-20, 0, 24], thigh_l: [-34, 0, 3], shin_l: [30, 0, 0], thigh_r: [22, 0, -4], shin_r: [20, 0, 0] };
  const push = { ...S, upper_arm_l: [-78, 0, 4], forearm_l: [-16, 0, 0], hand_l: [40, 0, 0], spine: [14, 0, 0] };
  clips = Object.fromEntries([
    clip('idle', S, [[0, {}], [1.6, { chest: [12.5, 1, -2], neck: [16, 0, 9], at: [0.006, -0.016, 0] }], [3.1, { chest: [9, -1, -4], head: [8, -10, 12], at: [-0.004, -0.010, 0] }], [4.6, {}]]),
    stride('walk', S, 1.23, 17, 34, 0.62, 1),
    clip('investigate', S, [[0, {}], [1.3, { neck: [2, 24, 4], head: [-8, 26, 14], chest: [6, 10, 0] }], [2.4, { neck: [2, 22, 4], head: [-10, 30, 18], chest: [6, 10, 0] }], [3.6, { neck: [2, -24, 4], head: [-8, -28, -4], chest: [6, -10, 0] }], [4.8, { neck: [2, -22, 2], head: [-10, -30, -8], chest: [6, -10, 0] }], [5.8, {}]]),
    stride('chase', R, 0.75, 26, 46, 0.85, 1.6),
    clip('attack_windup', R, [[0, {}], [0.34, back], [0.62, reel2(back, 1.06)]]),
    clip('attack_strike', R, [[0, back], [0.13, through], [0.42, reel2(through, 0.92)], [0.99, {}]]),
    clip('stagger_head', S, [[0, {}], [0.10, hit], [0.55, reel(S, hit, 0.75)], [1.1, reel(S, hit, 0.45)], [1.9, {}]]),
    clip('stagger_leg', S, [[0, {}], [0.30, kneel], [0.9, { ...kneel, at: [0, -0.44, 0.02], chest: [22, 0, 0] }], [1.7, kneel], [2.4, {}]]),
    clip('blind_recoil', S, [[0, {}], [0.12, shield], [0.60, reel(S, shield, 0.95)], [0.8, reel(S, shield, 0.5)]]),
    clip('down_loop', down, [[0, {}], [2, {}]]),
    clip('death', S, [[0, {}], [0.16, reel(S, hit, 0.7)], [0.62, kneel], [0.95, { ...kneel, spine: [30, 0, 6], chest: [24, 0, 0] }], [1.45, down], [1.58, { ...down, at: [0, -0.765, 0.30] }], [1.8, down]]),
    clip('open_door', S, [[0, {}], [0.35, push], [0.75, { ...push, spine: [20, 0, 0], at: [0, -0.02, 0.05] }], [1.2, {}]]),
  ].map((c) => [c.name.replace('wax_', ''), c]));
  return clips;
}

// ----------------------------------------------------------------------------------------------------------- flames
let flameGeo = null;
/** A small still flame standing on y = 0. */
export function flameGeometry() {
  if (!flameGeo) {
    flameGeo = new THREE.LatheGeometry([[0, 0], [0.0045, 0.004], [0.0062, 0.011], [0.0048, 0.021], [0.0022, 0.031], [0, 0.038]].map((p) => new THREE.Vector2(...p)), 10);
    flameGeo.computeVertexNormals();
  }
  return flameGeo;
}

const _tm = new THREE.Matrix4(), _rootM = new THREE.Matrix4();
const _boneMats = { chest: new THREE.Matrix4(), head: new THREE.Matrix4() };
function localMat(node, stop, out) {
  out.identity();
  for (let p = node; p && p !== stop; p = p.parent) {
    _tm.compose(p.position, p.quaternion, p.scale);
    out.premultiply(_tm);
  }
  return out;
}

/** Creates a dynamic BufferGeometry holding `maxFlames` copies of `flameGeometry()`. */
export function createFlameBatchGeometry(maxFlames) {
  const base = flameGeometry(), bp = base.attributes.position, bi = base.index;
  const vCount = bp.count, iCount = bi.count;
  const pos = new Float32Array(maxFlames * vCount * 3);
  const nrm = new Float32Array(maxFlames * vCount * 3);
  const idx = new Uint16Array(maxFlames * iCount);
  for (let f = 0; f < maxFlames; f++) {
    const vo = f * vCount, io = f * iCount;
    for (let i = 0; i < iCount; i++) idx[io + i] = vo + bi.getX(i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.setDrawRange(0, 0);
  return { geo, vCount, iCount };
}

/** Writes this servant's 5 taper flames into a batched position/normal buffer. Returns number of flames written. */
function writeTapers(bones, root, posArr, nrmArr, flameOffset, glow, time, worldPos = null, worldYaw = 0, taperOffsets = TAPER_OFFSETS) {
  if (glow <= 0.05) return 0;
  const base = flameGeometry(), bp = base.attributes.position, bn = base.attributes.normal;
  const vCount = bp.count;
  const f = glow * (0.86 + 0.09 * Math.sin(time * 9.3) + 0.06 * Math.sin(time * 23.1 + 1.3));
  const useWorld = !!worldPos;
  if (useWorld) _rootM.makeRotationY(worldYaw).setPosition(worldPos[0], 0, worldPos[1]);
  let chestReady = false, headReady = false;
  for (let i = 0; i < taperOffsets.length; i++) {
    const [b, ox, oy, oz] = taperOffsets[i];
    if (b === 'chest' && !chestReady) {
      localMat(bones.chest, root, _boneMats.chest);
      if (useWorld) _boneMats.chest.premultiply(_rootM);
      chestReady = true;
    } else if (b === 'head' && !headReady) {
      localMat(bones.head, root, _boneMats.head);
      if (useWorld) _boneMats.head.premultiply(_rootM);
      headReady = true;
    }
    const M = _boneMats[b].elements;
    const sy = Math.max(0.05, f * (1 + 0.12 * Math.sin(time * 14 + i * 2)));
    const invSy = 1 / sy;
    const oBase = (flameOffset + i) * vCount * 3;
    for (let v = 0; v < vCount; v++) {
      const lx = bp.getX(v) + ox, ly = bp.getY(v) * sy + oy, lz = bp.getZ(v) + oz;
      const o = oBase + v * 3;
      posArr[o] = M[0] * lx + M[4] * ly + M[8] * lz + M[12];
      posArr[o + 1] = M[1] * lx + M[5] * ly + M[9] * lz + M[13];
      posArr[o + 2] = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
      const nx = bn.getX(v), ny = bn.getY(v) * invSy, nz = bn.getZ(v);
      const tx = M[0] * nx + M[4] * ny + M[8] * nz;
      const ty = M[1] * nx + M[5] * ny + M[9] * nz;
      const tz = M[2] * nx + M[6] * ny + M[10] * nz;
      const l = Math.hypot(tx, ty, tz) || 1;
      nrmArr[o] = tx / l; nrmArr[o + 1] = ty / l; nrmArr[o + 2] = tz / l;
    }
  }
  return taperOffsets.length;
}

// ----------------------------------------------------------------------------------------------------------- model
/** `assets.wax_servant`: what loadGLB returned, or null. `opts.batchFlames`: enemyManager draws all servants' flames in 1 call. */
export function buildWaxServant(m, sharedUniforms, assets, opts = {}) {
  const file = fromFile(assets?.wax_servant, 'wax', {
    lit: true,
    footwork: true,
    meshName: 'wax_servant',
    onAttach: ({ root, bone }) => {
      const bones = { chest: bone('chest'), head: bone('head') };
      let flameMesh = null, flameBatch = null;
      if (!opts.batchFlames) {
        flameBatch = createFlameBatchGeometry(GLB_TAPER_OFFSETS.length);
        flameMesh = new THREE.Mesh(flameBatch.geo, m.warmEmitter);
        flameMesh.name = 'taper-flames';
        flameMesh.frustumCulled = false;
        root.add(flameMesh);
      }
      return {
        onUpdate: flameMesh ? (glow, time) => {
          const wrote = writeTapers(bones, root, flameBatch.geo.attributes.position.array, flameBatch.geo.attributes.normal.array, 0, glow, time, null, 0, GLB_TAPER_OFFSETS);
          flameMesh.visible = wrote > 0;
          if (wrote > 0) {
            flameBatch.geo.attributes.position.needsUpdate = true;
            flameBatch.geo.attributes.normal.needsUpdate = true;
            flameBatch.geo.setDrawRange(0, wrote * flameBatch.iCount);
          }
        } : null,
        dispose: flameBatch ? () => flameBatch.geo.dispose() : undefined,
        writeFlames: (wrapped) => (posArr, nrmArr, flameOffset, time, worldPos, worldYaw) =>
          writeTapers(bones, root, posArr, nrmArr, flameOffset, wrapped.glow, time, worldPos, worldYaw, GLB_TAPER_OFFSETS),
      };
    },
  });
  if (file) {
    const flicker = () => 0.9 + 0.09 * Math.sin(sharedUniforms.uTime.value * 9.3) + 0.06 * Math.sin(sharedUniforms.uTime.value * 23.1 + 1.3);
    const snuff = wearCandles(file.shadow.mesh, GLB_TAPER_OFFSETS, () => file.glow * flicker(), sharedUniforms);
    const dispose = file.dispose;
    file.dispose = () => { dispose.call(file); snuff(); };
    return file;
  }
  const cloth = sharedVertexColorMaterial(m.servantLivery, 'servantLivery');
  const { root, bones } = assemble(BONES, bodyGeometry(m), [cloth, m.servantWax, m.servantIron], 'wax_servant');
  let flameMesh = null, flameBatch = null;
  if (!opts.batchFlames) {
    flameBatch = createFlameBatchGeometry(TAPER_OFFSETS.length);
    flameMesh = new THREE.Mesh(flameBatch.geo, m.warmEmitter);
    flameMesh.name = 'taper-flames';
    flameMesh.frustumCulled = false;
    root.add(flameMesh);
  }
  const wrapped = wrap({
    root, bone: (n) => bones[n], animations: makeClips(), prefix: 'wax', lit: true,
    onUpdate: flameMesh ? (glow, time) => {
      const wrote = writeTapers(bones, root, flameBatch.geo.attributes.position.array, flameBatch.geo.attributes.normal.array, 0, glow, time);
      flameMesh.visible = wrote > 0;
      if (wrote > 0) {
        flameBatch.geo.attributes.position.needsUpdate = true;
        flameBatch.geo.attributes.normal.needsUpdate = true;
        flameBatch.geo.setDrawRange(0, wrote * flameBatch.iCount);
      }
    } : null,
    dispose: flameBatch ? () => flameBatch.geo.dispose() : undefined,
  });
  wrapped.writeFlames = (posArr, nrmArr, flameOffset, time, worldPos, worldYaw) =>
    writeTapers(bones, root, posArr, nrmArr, flameOffset, wrapped.glow, time, worldPos, worldYaw);
  return wrapped;
}
