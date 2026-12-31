import { assemble, clipsFor, fromFile, mix, ramp, reel, sculptor, sharedVertexColorMaterial, wrap } from './bodyKit.js';

/**
 * The vesper stalker, built from code (bible 02 §3.1): a starved penitent out of the choir, in a rain-dark damask robe and
 * a veil, blind, all fingers. It goes bent nearly double with one hand on the wall, and stands up when it has heard someone.
 * Used until assets/models/enemies/vesper_stalker.glb exists (same clip and bone names). Metres, y = 0, facing +z.
 */
const BONES = {
  hips: [null, 0, 1.00, 0], spine: ['hips', 0, 1.18, -0.010], chest: ['spine', 0, 1.40, -0.005], neck: ['chest', 0, 1.60, 0.030], head: ['neck', 0, 1.69, 0.055],
  upper_arm_l: ['chest', 0.160, 1.530, 0], forearm_l: ['upper_arm_l', 0.200, 1.205, 0], hand_l: ['forearm_l', 0.212, 0.885, 0.030],
  upper_arm_r: ['chest', -0.160, 1.530, 0], forearm_r: ['upper_arm_r', -0.200, 1.205, 0], hand_r: ['forearm_r', -0.212, 0.885, 0.030],
  thigh_l: ['hips', 0.080, 0.98, 0], shin_l: ['thigh_l', 0.086, 0.53, 0.010], foot_l: ['shin_l', 0.090, 0.085, -0.008],
  thigh_r: ['hips', -0.080, 0.98, 0], shin_r: ['thigh_r', -0.086, 0.53, 0.010], foot_r: ['shin_r', -0.090, 0.085, -0.008],
};
const at = (n) => BONES[n].slice(1);

const geoCache = new WeakMap();
function bodyGeometry(m) {
  let shared = geoCache.get(m.vesperRobe);
  if (shared) return shared;
  const s = sculptor(), [ROBE, SKIN, VEIL, EYE] = [0, 1, 2, 3];
  const torso = (x, y) => (y < 1.18 ? mix('hips', 'spine', ramp(1.00, 1.18, y)) : y < 1.42 ? mix('spine', 'chest', ramp(1.20, 1.40, y)) : mix('chest', 'neck', ramp(1.55, 1.64, y)));
  // A robe that was cut for someone broader; a cord; ribs where it hangs open.
  s.tube(ROBE, [
    { p: [0, 1.03, -0.010], rx: 0.090, rz: 0.070, fold: 0.05 }, { p: [0, 1.075, -0.010], rx: 0.118, rz: 0.096, fold: 0.07 }, { p: [0, 1.18, -0.012], rx: 0.126, rz: 0.104, fold: 0.05 }, { p: [0, 1.32, -0.012], rx: 0.150, rz: 0.120, fold: 0.03 },
    { p: [0, 1.45, -0.006], rx: 0.166, rz: 0.122, fold: 0.02 }, { p: [0, 1.545, 0.002], rx: 0.152, rz: 0.098, fold: 0.03 }, { p: [0, 1.590, 0.016], rx: 0.088, rz: 0.076, fold: 0.05 }, { p: [0, 1.605, 0.020], rx: 0.064, rz: 0.062, fold: 0.05 },
  ], torso, { seg: 48, folds: 13, flat: true });
  s.tube(SKIN, [{ p: [0, 1.26, 0.052], rx: 0.026, rz: 0.066 }, { p: [0, 1.38, 0.058], rx: 0.040, rz: 0.066 }, { p: [0, 1.50, 0.050], rx: 0.052, rz: 0.066 }, { p: [0, 1.57, 0.040], rx: 0.052, rz: 0.052 }], torso, { seg: 18, flat: true });
  for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) s.tube(SKIN, [{ p: [sx * 0.004, 1.340 + i * 0.040, 0.124 - i * 0.002], rx: 0.005 }, { p: [sx * 0.024, 1.346 + i * 0.040, 0.119 - i * 0.002], rx: 0.0062 }, { p: [sx * 0.044, 1.336 + i * 0.040, 0.100 - i * 0.002], rx: 0.004 }], 'chest', { seg: 7 });
  for (const sx of [-1, 1]) s.tube(SKIN, [{ p: [sx * 0.010, 1.556, 0.096], rx: 0.008 }, { p: [sx * 0.060, 1.575, 0.080], rx: 0.008 }, { p: [sx * 0.105, 1.580, 0.045], rx: 0.007 }], 'chest', { seg: 8 });
  s.tube(VEIL, [{ p: [0, 1.055, -0.010], rx: 0.126, rz: 0.104 }, { p: [0, 1.070, -0.010], rx: 0.132, rz: 0.110 }, { p: [0, 1.085, -0.010], rx: 0.124, rz: 0.102 }], torso, { seg: 28, cap: false, flat: true });
  for (const [x, l] of [[0.040, 0.42], [0.055, 0.34]]) s.tube(VEIL, [{ p: [x, 1.065, 0.100], rx: 0.007 }, { p: [x + 0.004, 1.065 - l * 0.5, 0.150], rx: 0.006 }, { p: [x, 1.065 - l, 0.178], rx: 0.006 }, { p: [x, 1.045 - l, 0.178], rx: 0.013 }, { p: [x, 1.020 - l, 0.178], rx: 0.004 }], (X, y) => ({ hips: 1 - ramp(0.98, 0.6, y) * 0.6, thigh_l: ramp(0.98, 0.6, y) * 0.6 }), { seg: 8 });
  // Down to the floor, and torn there.
  const legs = (x, y) => { const k = ramp(0.98, 0.45, y) * 0.70, l = ramp(-0.24, 0.24, x), low = ramp(0.45, 0.05, y) * 0.40; return { hips: 1 - k, thigh_l: k * l * (1 - low), thigh_r: k * (1 - l) * (1 - low), [x > 0 ? 'shin_l' : 'shin_r']: k * low }; };
  s.tube(ROBE, [
    { p: [0, 1.075, -0.010], rx: 0.121, rz: 0.099, fold: 0.05 }, { p: [0, 0.94, -0.012], rx: 0.150, rz: 0.124, fold: 0.06 }, { p: [0, 0.76, -0.020], rx: 0.178, rz: 0.158, fold: 0.09 }, { p: [0, 0.52, -0.034], rx: 0.212, rz: 0.200, fold: 0.12 },
    { p: [0, 0.28, -0.052], rx: 0.246, rz: 0.244, fold: 0.15 }, { p: [0, 0.10, -0.070], rx: 0.276, rz: 0.284, fold: 0.18 }, { p: [0, 0.035, -0.080], rx: 0.292, rz: 0.304, fold: 0.20 }, { p: [0, 0.045, -0.078], rx: 0.280, rz: 0.292, fold: 0.20 }, { p: [0, 0.30, -0.052], rx: 0.236, rz: 0.234, fold: 0.15 },
  ], legs, { seg: 84, folds: 12, cap: false, flat: true });

  for (const [k, sx] of [['l', 1], ['r', -1]]) {
    const [ua, fa, ha] = [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`], [sh, ft] = [`shin_${k}`, `foot_${k}`];
    const A = at(ua), F = at(fa), H = at(ha), lerp = (P, Q, t) => P.map((v, i) => v + (Q[i] - v) * t);
    // A sleeve that widens to a bell and hangs, ragged at the lip.
    s.tube(ROBE, [
      { p: [A[0] - sx * 0.055, A[1] + 0.010, A[2]], rx: 0.046, rz: 0.056, fold: 0.03 }, { p: A, rx: 0.054, rz: 0.060, fold: 0.04 }, { p: lerp(A, F, 0.4), rx: 0.046, rz: 0.054, fold: 0.07 }, { p: lerp(A, F, 0.85), rx: 0.044, rz: 0.054, fold: 0.08 },
      { p: lerp(F, H, 0.15), rx: 0.050, rz: 0.064, fold: 0.10 }, { p: lerp(F, H, 0.42), rx: 0.064, rz: 0.086, fold: 0.13 }, { p: lerp(F, H, 0.62), rx: 0.080, rz: 0.110, fold: 0.16 }, { p: lerp(F, H, 0.60), rx: 0.072, rz: 0.100, fold: 0.16 }, { p: lerp(F, H, 0.25), rx: 0.044, rz: 0.054, fold: 0.05 },
    ], (x, y) => (y > F[1] + 0.06 ? mix(ua, 'chest', ramp(A[1] - 0.02, A[1] + 0.05, y) * 0.6) : mix(ua, fa, ramp(F[1] + 0.06, F[1] - 0.06, y))), { seg: 36, folds: 7, cap: false });
    // Bone and sinew, and then the hand.
    s.tube(SKIN, [{ p: lerp(F, H, 0.10), rx: 0.030, rz: 0.034 }, { p: lerp(F, H, 0.55), rx: 0.021, rz: 0.026 }, { p: lerp(F, H, 0.95), rx: 0.017, rz: 0.024 }, { p: H, rx: 0.018, rz: 0.027 }], fa, { seg: 12 });
    s.lump(SKIN, ha, [H[0], H[1] - 0.045, H[2] + 0.004], [0.017, 0.060, 0.040], 0.10, 14);
    for (const [i, z, l] of [[0, 0.032, 0.185], [1, 0.012, 0.225], [2, -0.010, 0.210], [3, -0.030, 0.165]]) {
      const y0 = H[1] - 0.085, b = -sx * 0.012;
      s.tube(SKIN, [
        { p: [H[0], y0 + 0.02, H[2] + z * 0.9], rx: 0.0088 }, { p: [H[0] + sx * 0.006, y0 - l * 0.30, H[2] + z * 1.15 + 0.010], rx: 0.0064 }, { p: [H[0] + sx * 0.008, y0 - l * 0.36, H[2] + z * 1.2 + 0.012], rx: 0.0086 }, { p: [H[0] + sx * 0.004, y0 - l * 0.44, H[2] + z * 1.25 + 0.014], rx: 0.0060 },
        { p: [H[0] + b * 0.6, y0 - l * 0.68, H[2] + z * 1.35 + 0.018], rx: 0.0072 }, { p: [H[0] + b * 1.6, y0 - l * 0.88, H[2] + z * 1.4 + 0.022], rx: 0.0048 }, { p: [H[0] + b * 2.8, y0 - l, H[2] + z * 1.4 + 0.026], rx: 0.0020 },
      ], ha, { seg: 8 });
    }
    s.tube(SKIN, [{ p: [H[0], H[1] - 0.030, H[2] + 0.026], rx: 0.0092 }, { p: [H[0] - sx * 0.014, H[1] - 0.080, H[2] + 0.064], rx: 0.0068 }, { p: [H[0] - sx * 0.022, H[1] - 0.130, H[2] + 0.076], rx: 0.0066 }, { p: [H[0] - sx * 0.034, H[1] - 0.176, H[2] + 0.080], rx: 0.0020 }], ha, { seg: 8 });
    const S = at(sh), O = at(ft);
    s.tube(SKIN, [{ p: lerp(S, O, 0.2), rx: 0.034, rz: 0.040 }, { p: [O[0], 0.05, 0.0], rx: 0.026, rz: 0.034 }], sh, { seg: 12 });
    s.lump(SKIN, ft, [O[0], 0.030, 0.050], [0.034, 0.030, 0.108], 0.10, 14, (v) => { if (v.y < -0.026) v.y = -0.028; });
  }

  // The head: skin on a skull, the mouth open on a note that has stopped.
  s.lump(SKIN, 'head', [0, 1.775, 0.072], [0.066, 0.104, 0.086], 0.035, 44, (v) => {
    const front = ramp(0.015, 0.075, v.z);
    for (const sx of [-1, 1]) {
      const d = Math.hypot((v.x - sx * 0.027) / 0.018, (v.y - 0.016) / 0.017); v.z -= front * 0.026 * Math.exp(-d * d);
      const c = Math.hypot((v.x - sx * 0.040) / 0.017, (v.y + 0.034) / 0.028); v.z -= front * 0.020 * Math.exp(-c * c); // the cheeks have gone in
      v.z += front * 0.008 * Math.exp(-(((v.x - sx * 0.036) / 0.016) ** 2) - (((v.y + 0.006) / 0.009) ** 2));
    }
    v.z += front * 0.017 * Math.exp(-((v.x / 0.008) ** 2) - (((v.y + 0.006) / 0.026) ** 2));
    const m = Math.hypot(v.x / 0.017, (v.y + 0.062) / 0.027); v.z -= front * 0.045 * Math.exp(-m * m * m);
    if (v.y < -0.04) { v.y -= (-0.04 - v.y) * 0.42; v.x *= 0.86; }
  });
  for (const sx of [-1, 1]) s.lump(EYE, 'head', [sx * 0.0268, 1.791, 0.1295], [0.0125, 0.0125, 0.0100], 0, 14);
  s.tube(SKIN, [{ p: [0, 1.560, 0.018], rx: 0.044, rz: 0.044 }, { p: [0, 1.630, 0.034], rx: 0.033, rz: 0.036 }, { p: [0, 1.700, 0.055], rx: 0.036, rz: 0.040 }], (x, y) => mix('neck', 'head', ramp(1.62, 1.70, y)), { seg: 16 });
  for (const sx of [-1, 1]) s.tube(SKIN, [{ p: [sx * 0.014, 1.565, 0.062], rx: 0.006 }, { p: [sx * 0.024, 1.635, 0.066], rx: 0.007 }, { p: [sx * 0.036, 1.710, 0.062], rx: 0.005 }], (x, y) => mix('neck', 'head', ramp(1.62, 1.70, y)), { seg: 7 });
  // The veil: over the crown, down past the shoulders, longer behind.
  const veil = (x, y) => (y > 1.70 ? 'head' : null);
  s.tube(VEIL, [
    { p: [0, 1.895, 0.045], rx: 0.030, rz: 0.034 }, { p: [0, 1.880, 0.050], rx: 0.058, rz: 0.066, fold: 0.01 }, { p: [0, 1.835, 0.055], rx: 0.080, rz: 0.094, fold: 0.02 }, { p: [0, 1.770, 0.052], rx: 0.089, rz: 0.100, fold: 0.04 },
    { p: [0, 1.690, 0.040], rx: 0.096, rz: 0.100, fold: 0.07 }, { p: [0, 1.610, 0.016], rx: 0.128, rz: 0.110, fold: 0.09 }, { p: [0, 1.545, 0.000], rx: 0.176, rz: 0.122, fold: 0.09 }, { p: [0, 1.440, -0.020], rx: 0.196, rz: 0.142, fold: 0.11 },
    { p: [0, 1.425, -0.020], rx: 0.190, rz: 0.136, fold: 0.11 },
    { p: [0, 1.690, 0.042], rx: 0.091, rz: 0.095, fold: 0.07 }, { p: [0, 1.835, 0.056], rx: 0.076, rz: 0.090, fold: 0.02 },
  ], (x, y) => (veil(x, y) ? { head: 1 } : y > 1.56 ? mix('head', 'chest', ramp(1.70, 1.56, y)) : { chest: 1 }), { seg: 64, folds: 10, cap: false, flat: true, gap: 0.62 });
  // Behind, it goes on down his back in rags.
  s.tube(VEIL, [
    { p: [0, 1.560, -0.004], rx: 0.150, rz: 0.116, fold: 0.06 }, { p: [0, 1.440, -0.026], rx: 0.186, rz: 0.146, fold: 0.11 }, { p: [0, 1.280, -0.046], rx: 0.190, rz: 0.160, fold: 0.15 }, { p: [0, 1.100, -0.066], rx: 0.186, rz: 0.176, fold: 0.20 }, { p: [0, 0.960, -0.082], rx: 0.170, rz: 0.180, fold: 0.26 },
    { p: [0, 0.970, -0.080], rx: 0.164, rz: 0.172, fold: 0.26 }, { p: [0, 1.280, -0.044], rx: 0.182, rz: 0.152, fold: 0.15 }, { p: [0, 1.550, -0.004], rx: 0.144, rz: 0.110, fold: 0.06 },
  ], (x, y) => mix('chest', 'spine', ramp(1.36, 1.02, y)), { seg: 48, folds: 9, cap: false, flat: true, gap: 1.75 });
  // And a strip of it bound over the brow.
  s.tube(VEIL, [{ p: [0, 1.822, 0.066], rx: 0.069, rz: 0.090 }, { p: [0, 1.840, 0.066], rx: 0.072, rz: 0.093 }, { p: [0, 1.858, 0.064], rx: 0.064, rz: 0.086 }], 'head', { seg: 30, cap: false, flat: true });
  shared = s.build([
    [[ROBE, m.vesperRobe.color], [VEIL, m.vesperVeil.color]],
    [[SKIN, null]],
    [[EYE, null]],
  ]);
  geoCache.set(m.vesperRobe, shared);
  return shared;
}

// Bent double, nose to the draught, one hand out for the wall.
const CREEP = {
  hips: [16, 0, 0], spine: [30, 0, 3], chest: [26, 4, -4], neck: [-20, 0, 6], head: [-34, 6, 12], at: [0, -0.27, -0.10],
  upper_arm_l: [-52, 0, 26], forearm_l: [-34, 0, 0], hand_l: [34, 0, 10], upper_arm_r: [-34, 0, -10], forearm_r: [-62, 0, 0], hand_r: [18, 0, 0],
  thigh_l: [-64, 0, 4], shin_l: [92, 0, 0], foot_l: [-30, 0, 0], thigh_r: [-60, 0, -4], shin_r: [88, 0, 0], foot_r: [-28, 0, 0],
};
const HUNT = {
  hips: [6, 0, 0], spine: [16, 0, 0], chest: [14, 0, 0], neck: [-10, 0, 0], head: [-16, 0, -10], at: [0, -0.05, 0], upper_arm_l: [-66, 0, 16], forearm_l: [-48, 0, 0], hand_l: [40, 0, 0], upper_arm_r: [-78, 0, -14], forearm_r: [-40, 0, 0], hand_r: [44, 0, 0],
  thigh_l: [-18, 0, 2], shin_l: [26, 0, 0], foot_l: [-8, 0, 0], thigh_r: [-10, 0, -2], shin_r: [24, 0, 0], foot_r: [-12, 0, 0],
};

let clips = null;
function makeClips() {
  if (clips) return clips;
  const { clip, stride } = clipsFor('vesper', at('hips')), C = CREEP, H = HUNT;
  const up = { ...H, hips: [2, 0, 0], spine: [4, 0, 0], chest: [2, 0, 0], neck: [6, 20, 8], head: [-6, 26, 22], at: [0, -0.02, 0], upper_arm_l: [-20, 0, 12], forearm_l: [-74, 0, 0], upper_arm_r: [-14, 0, -12], forearm_r: [-66, 0, 0], thigh_l: [-6, 0, 2], shin_l: [8, 0, 0], foot_l: [-2, 0, 0], thigh_r: [-4, 0, -2], shin_r: [8, 0, 0], foot_r: [-4, 0, 0] };
  const back = { ...H, spine: [-8, 0, 0], chest: [-12, 0, 0], neck: [6, 0, 0], head: [2, 0, 0], at: [0, -0.10, -0.12], upper_arm_l: [-158, 0, 22], forearm_l: [-42, 0, 0], hand_l: [-26, 0, 0], upper_arm_r: [-164, 0, -22], forearm_r: [-36, 0, 0], hand_r: [-26, 0, 0], thigh_l: [-34, 0, 3], shin_l: [44, 0, 0], thigh_r: [6, 0, -4], shin_r: [34, 0, 0] };
  const down1 = { ...H, hips: [20, 0, 0], spine: [32, 0, 0], chest: [30, 0, 0], neck: [-26, 0, 0], head: [-30, 0, 0], at: [0, -0.22, 0.12], upper_arm_l: [-62, 0, 4], forearm_l: [-10, 0, 0], hand_l: [30, 0, 0], upper_arm_r: [-54, 0, -4], forearm_r: [-12, 0, 0], hand_r: [30, 0, 0], thigh_l: [-66, 0, 3], shin_l: [70, 0, 0], thigh_r: [16, 0, -4], shin_r: [36, 0, 0] };
  const hit = { ...H, at: [0, -0.06, -0.08], hips: [-6, 0, 0], spine: [-14, 12, 6], chest: [-20, 14, 6], neck: [-22, 16, 12], head: [-30, 22, 20], upper_arm_l: [16, 0, 46], forearm_l: [-60, 0, 0], upper_arm_r: [20, 0, -52], forearm_r: [-54, 0, 0] };
  const kneel = { ...C, at: [0, -0.485, 0.02], hips: [6, 0, 5], spine: [26, 0, 6], chest: [22, 0, 0], thigh_l: [-88, 0, 6], shin_l: [92, 0, 0], foot_l: [-6, 0, 0], thigh_r: [4, 0, -5], shin_r: [98, 0, 0], foot_r: [46, 0, 0], upper_arm_l: [-40, 0, 10], forearm_l: [-60, 0, 0], upper_arm_r: [-6, 0, -26], forearm_r: [-20, 0, 0] };
  // Both hands over the eyes that do not see, folded away from it.
  const burn = { ...H, at: [0, -0.24, -0.16], hips: [10, 0, 0], spine: [24, -20, 0], chest: [20, -22, 0], neck: [18, -20, 0], head: [22, -26, 10], upper_arm_l: [-104, 0, -26], forearm_l: [-118, 0, 0], hand_l: [-20, 0, 0], upper_arm_r: [-112, 0, 28], forearm_r: [-112, 0, 0], hand_r: [-20, 0, 0], thigh_l: [-50, 0, 4], shin_l: [76, 0, 0], foot_l: [-26, 0, 0], thigh_r: [-20, 0, -4], shin_r: [70, 0, 0], foot_r: [-30, 0, 0] };
  const down = { at: [0, -0.875, 0.30], hips: [84, 0, -8], spine: [6, 0, -4], chest: [-2, 0, -8], neck: [-10, -34, 0], head: [-4, -40, 0], upper_arm_l: [-150, 0, 30], forearm_l: [-20, 0, 0], hand_l: [10, 0, 0], upper_arm_r: [-120, 0, -20], forearm_r: [-70, 0, 0], hand_r: [0, 0, 0], thigh_l: [-30, 0, 9], shin_l: [48, 0, 0], foot_l: [50, 0, 0], thigh_r: [2, 0, -8], shin_r: [10, 0, 0], foot_r: [62, 0, 0] };
  clips = Object.fromEntries([
    clip('idle', C, [[0, {}], [0.9, { head: [-30, -22, 18], neck: [-18, -8, 6] }], [1.1, { head: [-36, -26, 22], neck: [-18, -10, 6] }], [2.4, { head: [-34, 20, -6], chest: [28, 8, -4], hand_l: [22, 0, 4] }], [3.8, {}]]),
    stride('walk', { ...C }, 1.35, 14, 20, 0.8, 1.2, { bend: 46, low: 0.25 }),
    clip('investigate', up, [[0, {}], [0.8, { neck: [6, -24, -6], head: [-8, -30, -20] }], [1.7, { neck: [8, -22, -6], head: [-4, -34, -24] }], [2.1, { neck: [4, 26, 8], head: [-10, 30, 24] }], [3.4, {}]]),
    stride('chase', H, 0.56, 34, 58, 0.95, 1.2, { bend: 10, low: 0.03 }),
    clip('attack_windup', H, [[0, {}], [0.30, back], [0.48, { ...back, at: [0, -0.14, -0.16] }]]),
    clip('attack_strike', H, [[0, back], [0.12, down1], [0.45, reel(H, down1, 0.9)], [0.95, {}]]),
    clip('stagger_head', H, [[0, {}], [0.09, hit], [0.55, reel(H, hit, 0.75)], [1.1, reel(H, hit, 0.4)], [1.9, {}]]),
    clip('stagger_leg', C, [[0, {}], [0.26, kneel], [0.9, { ...kneel, at: [0, -0.50, 0.02] }], [1.7, kneel], [2.4, {}]]),
    clip('blind_recoil', burn, [[0, H], [0.14, {}], [0.7, { chest: [24, -26, 6], head: [26, -30, 16] }], [1.2, { chest: [16, -10, -6], head: [20, -10, 2], at: [0.03, -0.27, -0.18] }], [1.9, { chest: [24, -28, 6], head: [26, -32, 14], at: [-0.02, -0.25, -0.16] }], [2.7, {}], [3.2, reel(H, burn, 0.3)]]),
    clip('down_loop', down, [[0, {}], [2, {}]]),
    clip('death', H, [[0, {}], [0.14, hit], [0.60, kneel], [1.0, { ...kneel, spine: [36, 0, 6], chest: [30, 0, 0] }], [1.45, down], [1.7, down]]),
    clip('open_door', C, [[0, {}], [0.4, { upper_arm_l: [-86, 0, 6], forearm_l: [-10, 0, 0], hand_l: [50, 0, 0] }], [1.2, {}]]),
  ].map((c) => [c.name.replace('vesper_', ''), c]));
  return clips;
}

export function buildVesper(m, sharedUniforms, assets) {
  const file = fromFile(assets?.vesper_stalker, 'vesper', { girth: 0.9, meshName: 'vesper_stalker', footwork: true });
  if (file) return file;
  const fabric = sharedVertexColorMaterial(m.vesperRobe, 'vesperRobe');
  const { root, bones } = assemble(BONES, bodyGeometry(m), [fabric, m.vesperSkin, m.vesperEye], 'vesper_stalker');
  return wrap({ root, bone: (n) => bones[n], animations: makeClips(), prefix: 'vesper', girth: 0.9 });
}
