import * as THREE from 'three';
import { assemble, clipsFor, fromFile, mix, ramp, reel, sculptor, sharedVertexColorMaterial, wrap } from './bodyKit.js';

/**
 * The wing warden, built from code (bible 02 §3.1): the Count's majordomo, seven feet of him in a quilted oxblood surcoat and
 * an iron mask, a cracked hall bell on a rod over his shoulder and an iron staff of office. He does not hurry.
 * Used until assets/models/enemies/wing_warden.glb exists (same clip and bone names). Metres, y = 0, facing +z.
 */
const BONES = {
  hips: [null, 0, 1.12, 0], spine: ['hips', 0, 1.31, -0.010], chest: ['spine', 0, 1.55, -0.005], neck: ['chest', 0, 1.79, 0.020], head: ['neck', 0, 1.87, 0.035],
  upper_arm_l: ['chest', 0.262, 1.705, 0], forearm_l: ['upper_arm_l', 0.320, 1.385, 0], hand_l: ['forearm_l', 0.335, 1.080, 0.040],
  upper_arm_r: ['chest', -0.262, 1.705, 0], forearm_r: ['upper_arm_r', -0.320, 1.385, 0], hand_r: ['forearm_r', -0.335, 1.080, 0.040],
  thigh_l: ['hips', 0.120, 1.10, 0], shin_l: ['thigh_l', 0.132, 0.590, 0.012], foot_l: ['shin_l', 0.138, 0.110, -0.010],
  thigh_r: ['hips', -0.120, 1.10, 0], shin_r: ['thigh_r', -0.132, 0.590, 0.012], foot_r: ['shin_r', -0.138, 0.110, -0.010],
};
const at = (n) => BONES[n].slice(1);

const geoCache = new WeakMap();
function bodyGeometry(m) {
  let shared = geoCache.get(m.wardenCoat);
  if (shared) return shared;
  const s = sculptor(), [COAT, IRON, HIDE, BRONZE, DARK] = [0, 1, 2, 3, 4];
  const torso = (x, y) => (y < 1.31 ? mix('hips', 'spine', ramp(1.12, 1.31, y)) : y < 1.58 ? mix('spine', 'chest', ramp(1.33, 1.55, y)) : mix('chest', 'neck', ramp(1.76, 1.84, y)));
  /** Quilting: the outline swells between its rows of stitches. */
  const quilt = (keys, rows, puff) => {
    const out = [], n = rows * 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n * (keys.length - 1), k = Math.min(keys.length - 2, Math.floor(t)), f = t - k, a = keys[k], b = keys[k + 1], L = (u, v) => u + (v - u) * f, w = puff * Math.abs(Math.sin(Math.PI * i / 3));
      out.push({ p: [0, L(a[0], b[0]), L(a[3], b[3])], rx: L(a[1], b[1]) + w, rz: L(a[2], b[2]) + w, fold: 0.018 });
    }
    return out;
  };
  s.tube(COAT, [...quilt([[1.06, 0.212, 0.162, -0.006], [1.24, 0.200, 0.156, -0.010], [1.44, 0.232, 0.176, -0.012], [1.62, 0.248, 0.176, -0.006], [1.74, 0.226, 0.146, 0.002]], 9, 0.012), { p: [0, 1.80, 0.014], rx: 0.128, rz: 0.112 }, { p: [0, 1.83, 0.018], rx: 0.098, rz: 0.094 }], torso, { seg: 42, folds: 14, flat: true });
  const skirt = (x, y) => { const k = ramp(1.06, 0.60, y) * 0.62, l = ramp(-0.11, 0.11, x); return { hips: 1 - k, thigh_l: k * l, thigh_r: k * (1 - l) }; };
  s.tube(COAT, [...quilt([[1.16, 0.200, 0.156, -0.010], [1.02, 0.226, 0.182, -0.012], [0.80, 0.262, 0.226, -0.020], [0.58, 0.292, 0.262, -0.030], [0.40, 0.312, 0.286, -0.036]], 9, 0.011).map((r, i) => ({ ...r, fold: 0.02 + i * 0.0016 })), { p: [0, 0.395, -0.036], rx: 0.300, rz: 0.274, fold: 0.07 }, { p: [0, 0.80, -0.020], rx: 0.250, rz: 0.214, fold: 0.04 }], skirt, { seg: 52, folds: 11, cap: false, flat: true, gap: 0.24 });
  // Belt, keys, and a breastplate with a ridge.
  s.tube(HIDE, [{ p: [0, 1.150, -0.010], rx: 0.214, rz: 0.170 }, { p: [0, 1.155, -0.010], rx: 0.224, rz: 0.180 }, { p: [0, 1.215, -0.010], rx: 0.222, rz: 0.178 }, { p: [0, 1.220, -0.010], rx: 0.210, rz: 0.166 }], torso, { seg: 40, cap: false, flat: true });
  s.lump(BRONZE, 'hips', [0, 1.185, 0.172], [0.046, 0.042, 0.012], 0, 18);
  for (let i = 0; i < 5; i++) { const x = 0.135 + i * 0.014; s.tube(IRON, [{ p: [x, 1.150, 0.125 - i * 0.012], rx: 0.0045 }, { p: [x + 0.004, 1.030 - (i % 3) * 0.022, 0.150 - i * 0.012], rx: 0.0045 }, { p: [x + 0.004, 1.012 - (i % 3) * 0.022, 0.150 - i * 0.012], rx: 0.012, rz: 0.004 }, { p: [x + 0.004, 0.990 - (i % 3) * 0.022, 0.150 - i * 0.012], rx: 0.010, rz: 0.004 }], 'hips', { seg: 7 }); }
  s.lump(IRON, 'chest', [0, 1.565, 0.092], [0.194, 0.182, 0.128], 0.015, 28, (v) => { v.z += 0.026 * Math.exp(-((v.x / 0.030) ** 2)) * (v.z > 0 ? 1 : 0); if (v.z < 0) v.z *= 0.2; if (v.y < -0.08) v.x *= 0.88; });
  for (const y of [1.44, 1.69]) for (const x of [-0.115, 0.115]) s.lump(BRONZE, 'chest', [x, y, 0.170 + (y > 1.6 ? -0.012 : 0.004)], [0.012, 0.012, 0.009], 0, 9);

  for (const [k, sx] of [['l', 1], ['r', -1]]) {
    const [ua, fa, ha] = [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`], [th, sh, ft] = [`thigh_${k}`, `shin_${k}`, `foot_${k}`];
    const A = at(ua), F = at(fa), H = at(ha), lerp = (P, Q, t) => P.map((v, i) => v + (Q[i] - v) * t);
    s.tube(COAT, [0, 0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88, 1].flatMap((t, i) => [{ p: lerp(A, F, t), rx: 0.080 - t * 0.012 + (i % 2 ? 0.008 : 0), rz: 0.086 - t * 0.012 + (i % 2 ? 0.008 : 0) }]).concat([{ p: lerp(F, H, 0.2), rx: 0.064, rz: 0.068 }]), (x, y) => (y > F[1] + 0.07 ? mix(ua, 'chest', ramp(A[1] - 0.02, A[1] + 0.06, y) * 0.6) : mix(ua, fa, ramp(F[1] + 0.07, F[1] - 0.06, y))), { seg: 20 });
    // Three lames over the shoulder, a cop at the elbow, a gauntlet with a flared cuff.
    for (const [i, r] of [[0, 1.0], [1, 0.93], [2, 0.86]]) s.lump(IRON, i ? ua : (x, y) => mix(ua, 'chest', 0.45), [A[0] + sx * (0.012 + i * 0.016), A[1] + 0.030 - i * 0.052, A[2]], [0.112 * r, 0.074, 0.122 * r], 0.012, 18, (v) => { if (v.y < -0.012) v.y = -0.012 + (v.y + 0.012) * 0.15; });
    s.lump(IRON, fa, [F[0] + sx * 0.018, F[1], F[2] - 0.012], [0.066, 0.062, 0.078], 0.02, 13);
    s.tube(IRON, [{ p: lerp(F, H, 0.36), rx: 0.082, rz: 0.086 }, { p: lerp(F, H, 0.40), rx: 0.080, rz: 0.084 }, { p: lerp(F, H, 0.72), rx: 0.056, rz: 0.062 }, { p: lerp(F, H, 0.98), rx: 0.048, rz: 0.056 }], fa, { seg: 20 });
    s.lump(IRON, ha, [H[0], H[1] - 0.052, H[2] + 0.006], [0.040, 0.066, 0.056], 0.04, 13);
    for (let i = 0; i < 4; i++) { // curled as if round the staff
      const z = 0.040 - i * 0.026, y = H[1] - 0.100;
      s.tube(IRON, [{ p: [H[0] + sx * 0.010, y + 0.02, H[2] + z], rx: 0.0145 }, { p: [H[0] + sx * 0.004, y - 0.034, H[2] + z], rx: 0.0145 }, { p: [H[0] - sx * 0.030, y - 0.052, H[2] + z], rx: 0.0130 }, { p: [H[0] - sx * 0.052, y - 0.026, H[2] + z], rx: 0.0110 }], ha, { seg: 7 });
    }
    s.tube(IRON, [{ p: [H[0] - sx * 0.010, H[1] - 0.040, H[2] + 0.044], rx: 0.0150 }, { p: [H[0] - sx * 0.036, H[1] - 0.080, H[2] + 0.060], rx: 0.0130 }, { p: [H[0] - sx * 0.056, H[1] - 0.112, H[2] + 0.050], rx: 0.0100 }], ha, { seg: 7 });

    const T = at(th), S = at(sh), O = at(ft);
    s.tube(HIDE, [{ p: [T[0], T[1] + 0.02, 0], rx: 0.112, rz: 0.120 }, { p: lerp(T, S, 0.5), rx: 0.096, rz: 0.104 }, { p: lerp(T, S, 1.05), rx: 0.074, rz: 0.080 }, { p: lerp(S, O, 0.2), rx: 0.070, rz: 0.076 }], (x, y) => (y > 0.9 ? mix(th, 'hips', ramp(1.00, 1.14, y) * 0.5) : mix(th, sh, ramp(0.66, 0.52, y))), { seg: 18 });
    s.lump(IRON, sh, [S[0], S[1] - 0.005, S[2] + 0.042], [0.068, 0.076, 0.058], 0.02, 13);
    s.tube(IRON, [{ p: lerp(S, O, 0.08), rx: 0.084, rz: 0.090 }, { p: lerp(S, O, 0.35), rx: 0.080, rz: 0.088 }, { p: lerp(S, O, 0.75), rx: 0.060, rz: 0.068 }, { p: [O[0], 0.060, 0.0], rx: 0.064, rz: 0.076 }], sh, { seg: 20 });
    s.lump(IRON, ft, [O[0], 0.056, 0.060], [0.066, 0.058, 0.165], 0.02, 15, (v) => { if (v.y < -0.050) v.y = -0.054; if (v.z > 0.08) v.x *= 0.85; });
  }

  // The mask: a pot of iron, closed but for one slot and a grid of breathing holes, and a seam of rivets down the front.
  s.tube(HIDE, [{ p: [0, 1.760, 0.012], rx: 0.110, rz: 0.104 }, { p: [0, 1.840, 0.026], rx: 0.092, rz: 0.092 }, { p: [0, 1.880, 0.034], rx: 0.090, rz: 0.090 }], (x, y) => mix('neck', 'head', ramp(1.80, 1.87, y)), { seg: 22 });
  s.tube(IRON, [
    { p: [0, 1.848, 0.040], rx: 0.112, rz: 0.120 }, { p: [0, 1.846, 0.040], rx: 0.124, rz: 0.134 }, { p: [0, 1.868, 0.040], rx: 0.124, rz: 0.134 }, { p: [0, 1.872, 0.040], rx: 0.117, rz: 0.128 }, { p: [0, 1.960, 0.038], rx: 0.118, rz: 0.130 },
    { p: [0, 2.050, 0.034], rx: 0.114, rz: 0.126 }, { p: [0, 2.054, 0.034], rx: 0.119, rz: 0.131 }, { p: [0, 2.070, 0.033], rx: 0.119, rz: 0.131 }, { p: [0, 2.075, 0.033], rx: 0.111, rz: 0.122 }, { p: [0, 2.120, 0.028], rx: 0.090, rz: 0.100 }, { p: [0, 2.150, 0.024], rx: 0.050, rz: 0.056 }, { p: [0, 2.160, 0.022], rx: 0.012, rz: 0.012 },
  ], 'head', { seg: 36, flat: true });
  // Below the slot the plate stands forward like a jaw.
  s.lump(IRON, 'head', [0, 1.930, 0.094], [0.094, 0.070, 0.090], 0.01, 22, (v) => { if (v.z < 0) v.z *= 0.3; v.z -= Math.abs(v.x) * 0.25; if (v.y > 0.050) v.y = 0.050; });
  s.tube(DARK, [{ p: [-0.090, 2.008, 0.118], rx: 0.0105, rz: 0.010 }, { p: [-0.045, 2.008, 0.153], rx: 0.0115, rz: 0.010 }, { p: [0, 2.008, 0.166], rx: 0.0080, rz: 0.010 }, { p: [0.045, 2.008, 0.153], rx: 0.0115, rz: 0.010 }, { p: [0.090, 2.008, 0.118], rx: 0.0105, rz: 0.010 }], 'head', { seg: 10 });
  s.tube(IRON, [{ p: [0, 2.075, 0.150], rx: 0.010, rz: 0.010 }, { p: [0, 2.008, 0.172], rx: 0.010, rz: 0.010 }, { p: [0, 1.930, 0.186], rx: 0.010, rz: 0.010 }, { p: [0, 1.872, 0.172], rx: 0.010, rz: 0.010 }], 'head', { seg: 10 });
  for (const sx of [-1, 1]) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) s.lump(DARK, 'head', [sx * (0.026 + c * 0.017), 1.960 - r * 0.020, 0.1735 - c * 0.0062 - r * -0.001], [0.0044, 0.0044, 0.006], 0, 7);

  // The hall bell, hung from a rod that is strapped up his back.
  s.tube(IRON, [{ p: [-0.150, 1.30, -0.190], rx: 0.014 }, { p: [-0.165, 1.75, -0.205], rx: 0.014 }, { p: [-0.190, 2.12, -0.190], rx: 0.013 }, { p: [-0.250, 2.235, -0.120], rx: 0.012 }, { p: [-0.330, 2.240, -0.030], rx: 0.011 }, { p: [-0.385, 2.200, 0.030], rx: 0.010 }], 'chest', { seg: 10 });
  for (const y of [1.42, 1.66]) s.tube(HIDE, [{ p: [-0.110, y, -0.172], rx: 0.016, rz: 0.010 }, { p: [-0.155, y, -0.222], rx: 0.016, rz: 0.010 }, { p: [-0.205, y, -0.168], rx: 0.016, rz: 0.010 }], 'chest', { seg: 8 });
  s.tube(BRONZE, [[2.185, 0.012], [2.165, 0.016], [2.160, 0.036], [2.145, 0.056], [2.090, 0.066], [2.030, 0.078], [1.990, 0.098], [1.972, 0.112], [1.964, 0.112], [1.972, 0.100], [2.030, 0.070], [2.130, 0.050]].map(([y, r]) => ({ p: [-0.392, y, 0.036], rx: r })), 'chest', { seg: 30, flat: true, cap: false });
  s.tube(IRON, [{ p: [-0.392, 2.12, 0.036], rx: 0.006 }, { p: [-0.392, 1.99, 0.036], rx: 0.007 }, { p: [-0.392, 1.965, 0.036], rx: 0.020 }, { p: [-0.392, 1.940, 0.036], rx: 0.012 }], 'chest', { seg: 9 });

  // The staff: iron, taller than a door is wide, with a bronze ferrule and a beaked head.
  const [hx, hy, hz] = at('hand_r'), X = hx + 0.026, Z = hz + 0.006, y0 = hy - 0.085;
  s.tube(IRON, [{ p: [X, y0 - 0.90, Z], rx: 0.010 }, { p: [X, y0 - 0.86, Z], rx: 0.020 }, { p: [X, y0 - 0.70, Z], rx: 0.017 }, { p: [X, y0 + 0.70, Z], rx: 0.017 }, { p: [X, y0 + 0.74, Z], rx: 0.028 }, { p: [X, y0 + 0.78, Z], rx: 0.028 }, { p: [X, y0 + 0.82, Z], rx: 0.018 }, { p: [X, y0 + 1.06, Z], rx: 0.013 }, { p: [X, y0 + 1.22, Z], rx: 0.002 }], 'hand_r', { seg: 12 });
  s.tube(IRON, [{ p: [X, y0 + 0.86, Z - 0.10], rx: 0.030, rz: 0.006 }, { p: [X, y0 + 0.88, Z - 0.02], rx: 0.026, rz: 0.012 }, { p: [X, y0 + 0.88, Z + 0.05], rx: 0.028, rz: 0.012 }, { p: [X, y0 + 0.86, Z + 0.13], rx: 0.026, rz: 0.009 }, { p: [X, y0 + 0.80, Z + 0.21], rx: 0.003, rz: 0.003 }], 'hand_r', { seg: 12 });
  s.tube(BRONZE, [{ p: [X, y0 - 0.90, Z], rx: 0.021 }, { p: [X, y0 - 0.82, Z], rx: 0.024 }, { p: [X, y0 - 0.81, Z], rx: 0.019 }], 'hand_r', { seg: 14 });
  shared = s.build([
    [[COAT, m.wardenCoat.color], [HIDE, m.servantLeather.color], [DARK, m.darkVoid.color]],
    [[IRON, null]],
    [[BRONZE, null]],
  ]);
  geoCache.set(m.wardenCoat, shared);
  return shared;
}

// Upright, unhurried, the staff planted beside him.
const STAND = {
  hips: [0, 0, 0], spine: [3, 0, 0], chest: [3, 0, 0], neck: [2, 0, 0], head: [2, 0, 0], at: [0, -0.012, 0], upper_arm_l: [4, 0, 7], forearm_l: [-16, 0, 0], hand_l: [0, 0, 0],
  upper_arm_r: [-14, 0, -9], forearm_r: [-46, 0, 0], hand_r: [58, 0, 9], thigh_l: [-3, 0, 3], shin_l: [7, 0, 0], foot_l: [-4, 0, 0], thigh_r: [-3, 0, -3], shin_r: [7, 0, 0], foot_r: [-4, 0, 0],
};
const PRESS = { ...STAND, spine: [8, 0, 0], chest: [8, 0, 0], neck: [-6, 0, 0], head: [-6, 0, 0], upper_arm_l: [-26, 0, 14], forearm_l: [-52, 0, 0], upper_arm_r: [-30, 0, -14], forearm_r: [-62, 0, 0], hand_r: [58, 0, 10] };

let clips = null;
function makeClips() {
  if (clips) return clips;
  const { clip, stride } = clipsFor('warden', at('hips')), S = STAND, P = PRESS;
  const back = { ...P, at: [0, -0.04, -0.05], spine: [-6, 30, 0], chest: [-6, 32, 0], neck: [4, -28, 0], head: [2, -30, 0], upper_arm_r: [-138, 0, -34], forearm_r: [-66, 0, 0], hand_r: [34, 0, 0], upper_arm_l: [-70, 0, 6], forearm_l: [-64, 0, 0], thigh_l: [-20, 0, 4], shin_l: [18, 0, 0], thigh_r: [14, 0, -5], shin_r: [16, 0, 0] };
  const through = { ...P, at: [0, -0.10, 0.10], spine: [24, -30, 0], chest: [20, -30, 0], neck: [-14, 26, 0], head: [-10, 26, 0], upper_arm_r: [-64, 0, 34], forearm_r: [-10, 0, 0], hand_r: [66, 0, 0], upper_arm_l: [10, 0, 22], forearm_l: [-40, 0, 0], thigh_l: [-36, 0, 4], shin_l: [34, 0, 0], thigh_r: [22, 0, -5], shin_r: [20, 0, 0] };
  const hit = { ...S, at: [0, -0.02, -0.05], spine: [-8, 8, 4], chest: [-10, 10, 3], neck: [-10, 12, 6], head: [-14, 16, 8], upper_arm_l: [10, 0, 26], forearm_l: [-40, 0, 0] };
  const kneel = { ...S, at: [0, -0.515, 0.02], hips: [4, 0, 3], spine: [18, 0, 3], chest: [16, 0, 0], neck: [16, 0, 0], head: [16, 0, 4], thigh_l: [-88, 0, 7], shin_l: [90, 0, 0], foot_l: [-4, 0, 0], thigh_r: [4, 0, -6], shin_r: [98, 0, 0], foot_r: [46, 0, 0], upper_arm_l: [-34, 0, 8], forearm_l: [-46, 0, 0], upper_arm_r: [-96, 0, -10], forearm_r: [-38, 0, 0], hand_r: [96, 0, 8] };
  const down = { at: [0, -0.935, 0.30], hips: [84, 0, 4], spine: [2, 0, 2], chest: [-2, 0, 3], neck: [-6, 24, 0], head: [-4, 26, 0], upper_arm_l: [-40, 0, 36], forearm_l: [-40, 0, 0], hand_l: [0, 0, 0], upper_arm_r: [-150, 0, -34], forearm_r: [-10, 0, 0], hand_r: [-8, 0, 0], thigh_l: [-10, 0, 9], shin_l: [18, 0, 0], foot_l: [52, 0, 0], thigh_r: [2, 0, -8], shin_r: [10, 0, 0], foot_r: [58, 0, 0] };
  const tilt = (a) => ({ neck: [2, a, 0], head: [0, a * 1.2, 0], chest: [3, a * 0.5, 0] });
  clips = Object.fromEntries([
    clip('idle', S, [[0, {}], [1.9, { chest: [5, 0, 0], at: [0.004, -0.018, 0] }], [3.8, { chest: [3, 0, 0], head: [2, 8, 0] }], [5.4, {}]]),
    stride('walk', S, 1.36, 20, 30, 0.9, 0.9),
    clip('investigate', S, [[0, {}], [1.2, tilt(24)], [2.6, tilt(26)], [3.8, tilt(-24)], [5.2, tilt(-26)], [6.2, {}]]),
    stride('chase', P, 0.88, 28, 40, 0.95, 1.1),
    clip('attack_windup', P, [[0, {}], [0.46, back], [0.78, { ...back, chest: [-8, 36, 0], at: [0, -0.05, -0.07] }]]),
    clip('attack_strike', P, [[0, back], [0.15, through], [0.55, reel(P, through, 0.94)], [1.15, {}]]),
    clip('stagger_head', S, [[0, {}], [0.12, hit], [0.5, reel(S, hit, 0.6)], [1.3, {}]]),
    clip('stagger_leg', S, [[0, {}], [0.4, kneel], [1.7, kneel], [2.4, {}]]),
    clip('kneel_loop', kneel, [[0, S], [0.45, {}], [1.8, { chest: [20, 0, 0], head: [20, 0, 4] }], [3.2, {}], [4.6, { chest: [19, 0, 0], head: [18, 4, 4] }], [5.2, {}], [6.0, S]]),
    clip('down_loop', down, [[0, {}], [2, {}]]),
    clip('death', S, [[0, {}], [0.5, kneel], [1.6, { ...kneel, spine: [26, 0, 4], chest: [24, 0, 0], head: [26, 0, 6] }], [2.2, down], [2.32, { ...down, at: [0, -0.925, 0.30] }], [2.6, down]]),
    clip('open_door', S, [[0, {}], [0.4, { upper_arm_l: [-84, 0, 2], forearm_l: [-12, 0, 0], hand_l: [30, 0, 0], spine: [8, 0, 0] }], [0.8, { upper_arm_l: [-88, 0, 2], forearm_l: [-6, 0, 0], hand_l: [30, 0, 0], spine: [12, 0, 0], at: [0, -0.02, 0.05] }], [1.2, {}]]),
  ].map((c) => [c.name.replace('warden_', ''), c]));
  return clips;
}

const _v = new THREE.Vector3(), _q = new THREE.Quaternion();
/** The slot in the mask: narrower than the head, and in front of it, so only a shot from ahead finds it. */
const visorOf = (bone) => (P) => {
  bone('head').getWorldQuaternion(_q);
  return [{ zone: 'visor', center: P.head.clone().add(_v.set(0, 0.135, 0.105).applyQuaternion(_q)), radius: 0.058 }];
};

export function buildWarden(m, sharedUniforms, assets) {
  const file = fromFile(assets?.wing_warden, 'warden', { girth: 1.35, meshName: 'wing_warden', extraZonesFactory: visorOf });
  if (file) return file;
  const fabric = sharedVertexColorMaterial(m.wardenCoat, 'wardenCoat');
  const { root, bones } = assemble(BONES, bodyGeometry(m), [fabric, m.servantIron, m.wardenBronze], 'wing_warden');
  const bone = (n) => bones[n];
  return wrap({ root, bone, animations: makeClips(), prefix: 'warden', girth: 1.35, extraZones: visorOf(bone) });
}
