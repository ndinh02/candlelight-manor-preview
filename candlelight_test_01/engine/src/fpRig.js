import * as THREE from 'three';
import { createGrip, sampleContact } from 'threejs-skills/contact';
import { patchManorPhysicalMaterial, createPackedORMFromMaps } from './shaders.js';
import { hasModel } from './loaders.js';

/**
 * First-person hands (bible 02 §2.1): one 25-bone gloved hand, used twice. Until Blender's fp_hand_rig.glb is in
 * assets/, the glove, cuff and sleeve are lofted here on the same skeleton, and the clips are written as key poses with
 * the names the Blender file will use, so both go through the same AnimationMixer.
 *
 * Rig space: the wrist is the origin, fingers point to -Z, the right palm faces -X, up is +Y. The left hand is its mirror.
 */

const RIG_URL = './assets/models/viewmodel/fp_hand_rig.glb';
const LEFT_RIG_URL = './assets/models/viewmodel/fp_hand_left.glb';
export const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const LENGTHS = { index: [0.044, 0.027, 0.024], middle: [0.048, 0.030, 0.025], ring: [0.044, 0.028, 0.024], pinky: [0.034, 0.021, 0.020], thumb: [0.040, 0.034, 0.029] };
const RADII = { index: 0.0107, middle: 0.0111, ring: 0.0106, pinky: 0.0093, thumb: 0.0125 };
const THUMB_DIR = new THREE.Vector3(-0.42, 0.50, -0.76).normalize();
const THUMB_Q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), THUMB_DIR);

/** [name, parent, bind position relative to the parent] */
const BONES = [
  ['rig_root', null, [0, 0, 0]],
  ['sleeve_upper', 'rig_root', [0, -0.035, 0.30]],
  ['forearm_twist', 'sleeve_upper', [0, 0.017, -0.15]],
  ['cuff_linen', 'forearm_twist', [0, 0.013, -0.10]],
  ['hand_wrist', 'forearm_twist', [0, 0.018, -0.15]],
  ['thumb_01', 'hand_wrist', [-0.012, 0.020, -0.024]],
  ['index_01', 'hand_wrist', [-0.003, 0.031, -0.090]],
  ['middle_01', 'hand_wrist', [0, 0.0105, -0.095]],
  ['ring_01', 'hand_wrist', [0, -0.010, -0.091]],
  ['pinky_01', 'hand_wrist', [-0.003, -0.029, -0.082]],
  ['socket_prop', 'hand_wrist', [-0.031, 0.002, -0.078]],
  ['prop_part_a', 'socket_prop', [0, 0, 0]],
  ['prop_part_b', 'socket_prop', [0, 0, 0]],
  ['prop_hammer', 'socket_prop', [0, 0, 0]],
  ['socket_fx', 'socket_prop', [0, 0.05, -0.20]],
];
for (const f of [...FINGERS, 'thumb']) for (const k of [2, 3]) BONES.push([`${f}_0${k}`, `${f}_0${k - 1}`, [0, 0, -LENGTHS[f][k - 2]]]);

const D = Math.PI / 180;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------------------------------------------------
// Poses. Fingers: degrees of curl at the three joints. Thumb: [swing across the palm, lift, joint 2, joint 3].
// ---------------------------------------------------------------------------------------------------------------------
const POSES = {
  open:    { index: [6, 10, 6], middle: [8, 12, 8], ring: [12, 14, 10], pinky: [16, 18, 12], thumb: [0, 0, 8, 6] },
  rest:    { index: [22, 30, 18], middle: [30, 36, 22], ring: [36, 40, 24], pinky: [40, 44, 26], thumb: [10, -8, 16, 12] },
  grip:    { index: [72, 88, 48], middle: [76, 92, 50], ring: [76, 92, 50], pinky: [76, 92, 50], thumb: [26, -30, 30, 26] },
  // The gun: three fingers round the butt, the first along the frame or on the trigger.
  gun:     { index: [8, 14, 8], middle: [80, 92, 50], ring: [80, 94, 50], pinky: [80, 94, 52], thumb: [12, -16, -20, -14] },
  trigger: { index: [34, 52, 26], middle: [80, 92, 50], ring: [80, 94, 50], pinky: [80, 94, 52], thumb: [12, -16, -20, -14] },
  pull:    { index: [38, 68, 34], middle: [81, 94, 52], ring: [81, 96, 52], pinky: [81, 96, 54], thumb: [12, -16, -20, -14] },
  hook:    { index: [66, 92, 50], middle: [70, 94, 52], ring: [70, 94, 52], pinky: [68, 90, 50], thumb: [24, -34, 34, 30] },
  pinch:   { index: [54, 62, 26], middle: [62, 74, 36], ring: [68, 82, 42], pinky: [72, 86, 46], thumb: [20, -16, 14, 8] },
  palm:    { index: [-10, 6, 4], middle: [-12, 6, 4], ring: [-12, 6, 4], pinky: [-10, 8, 6], thumb: [-14, 12, 4, 2] },
  feed:    { index: [36, 48, 22], middle: [44, 54, 26], ring: [58, 70, 36], pinky: [64, 76, 40], thumb: [16, -14, 18, 14] },
};

/**
 * Placeholder clips: name -> [seconds, loop, keys]. A key is { t, pose, arm: { p, r }, a, h } where `arm` moves the
 * sleeve (metres, degrees) and `a` / `h` turn prop_part_a and the hammer (degrees about X). Missing parts hold.
 */
const still = (pose) => [3.0, true, [{ t: 0, pose, arm: { p: [0, 0, 0] } }, { t: 1.5, pose, arm: { p: [0, -0.0012, 0], r: [0.35, 0, 0.2] } }, { t: 3, pose, arm: { p: [0, 0, 0] } }]];
const draw = (pose, sec) => [sec, false, [{ t: 0, pose, arm: { p: [0.02, -0.22, 0.05], r: [-34, 0, 8] } }, { t: sec * 0.7, pose, arm: { p: [0, 0.008, 0], r: [3, 0, 0] } }, { t: sec, pose, arm: {} }]];
const holster = (pose, sec) => [sec, false, [{ t: 0, pose, arm: {} }, { t: sec, pose, arm: { p: [0.02, -0.24, 0.06], r: [-34, 0, 8] } }]];
const fire = (sec) => [sec, false, [
  { t: 0, pose: 'pull', h: 0, arm: {} },
  { t: 0.032, pose: 'pull', h: 0, arm: { p: [0, 0.016, 0.026], r: [9.5, -1.2, -3.5] } },
  { t: 0.14, pose: 'trigger', h: 0, arm: { p: [0, 0.004, 0.008], r: [2.2, 0, -0.8] } },
  { t: sec, pose: 'gun', h: 0, arm: {} }]];
const OPEN = -58;
const CLIPS = {
  fp_idle_empty: still('rest'),
  fp_candle_draw: draw('pinch', 0.93), fp_candle_idle: still('pinch'), fp_candle_holster: holster('pinch', 0.6),
  fp_lantern_draw: draw('hook', 1.0), fp_lantern_idle: still('hook'), fp_lantern_holster: holster('hook', 0.67),
  fp_bullseye_draw: draw('grip', 0.8), fp_bullseye_idle: still('grip'), fp_bullseye_holster: holster('grip', 0.6),
  fp_revolver_draw: draw('gun', 0.8), fp_revolver_idle: still('gun'), fp_revolver_ads_loop: still('trigger'), fp_revolver_holster: holster('gun', 0.6),
  fp_revolver_fire_hip: fire(0.5), fp_revolver_fire_ads: fire(0.5),
  fp_revolver_trigger: [0.08, false, [
    { t: 0, pose: 'trigger', h: 0, arm: { p: [0, -0.002, 0.004], r: [-1.2, 0, 0] } },
    { t: 0.06, pose: 'pull', h: -46, arm: { p: [0, -0.001, 0.002], r: [-0.4, 0, 0] } },
    { t: 0.08, pose: 'pull', h: -46, arm: {} }]],
  fp_revolver_fire_dry: [0.33, false, [{ t: 0, pose: 'trigger', h: 0 }, { t: 0.09, pose: 'pull', h: -42 }, { t: 0.11, pose: 'pull', h: 0, arm: { r: [-2.4, 0, 0.8] } }, { t: 0.33, pose: 'gun', h: 0, arm: {} }]],
  fp_revolver_reload_open: [0.73, false, [
    { t: 0, pose: 'gun', a: 0, arm: {} }, { t: 0.25, pose: 'gun', a: 0, arm: { p: [-0.038, -0.02, 0], r: [12, 12, 12] } },
    { t: 0.45, pose: 'gun', a: OPEN, arm: { p: [-0.055, -0.048, -0.012], r: [18, 19, 18] } }, { t: 0.53, pose: 'gun', a: OPEN + 6, arm: { p: [-0.055, -0.054, -0.012], r: [20, 19, 18] } },
    { t: 0.73, pose: 'gun', a: OPEN, arm: { p: [-0.055, -0.048, -0.012], r: [18, 19, 18] } }]],
  fp_revolver_reload_shell: [0.52, true, [
    { t: 0, pose: 'gun', a: OPEN, arm: { p: [-0.055, -0.048, -0.012], r: [18, 19, 18] } }, { t: 0.28, pose: 'gun', a: OPEN - 2.5, arm: { p: [-0.055, -0.054, -0.014], r: [16.5, 19.5, 18] } },
    { t: 0.52, pose: 'gun', a: OPEN, arm: { p: [-0.055, -0.048, -0.012], r: [18, 19, 18] } }]],
  fp_revolver_reload_close: [0.55, false, [
    { t: 0, pose: 'gun', a: OPEN, arm: { p: [-0.055, -0.048, -0.012], r: [18, 19, 18] } }, { t: 0.22, pose: 'gun', a: 0, arm: { p: [-0.032, -0.008, 0.008], r: [11, 10, 8] } },
    { t: 0.55, pose: 'gun', a: 0, arm: {} }]],
  fp_revolver_inspect: [1.8, false, [
    { t: 0, pose: 'gun', arm: {} }, { t: 0.45, pose: 'gun', arm: { p: [-0.05, -0.02, 0], r: [14, 26, 26] } },
    { t: 1.25, pose: 'gun', arm: { p: [-0.05, -0.018, 0], r: [15, 30, 30] } }, { t: 1.8, pose: 'gun', arm: {} }]],
  // Left hand
  fp_guard_loop: still('palm'), fp_floor_brace: still('palm'),
  fp_shove_parry: [0.65, false, [
    { t: 0, pose: 'rest', arm: { p: [-0.02, -0.22, 0.22], r: [-12, 0, -8] } }, { t: 0.10, pose: 'palm', arm: { p: [0, -0.01, 0.10], r: [10, 0, 0] } },
    { t: 0.18, pose: 'palm', arm: { p: [0, 0.025, -0.13], r: [-6, 4, 0] } }, { t: 0.26, pose: 'palm', arm: { p: [0, 0.025, -0.14], r: [-6, 4, 0] } },
    { t: 0.65, pose: 'rest', arm: { p: [-0.02, -0.24, 0.22], r: [-10, 0, -6] } }]],
  fp_shove_connect: [0.53, false, [
    { t: 0, pose: 'palm', arm: { p: [0, 0.02, -0.11] } }, { t: 0.05, pose: 'palm', arm: { p: [0, 0.035, -0.04], r: [10, 0, 0] } },
    { t: 0.16, pose: 'palm', arm: { p: [0, 0.02, -0.07] } }, { t: 0.53, pose: 'rest', arm: { p: [-0.02, -0.24, 0.22] } }]],
  fp_revolver_feed: [0.52, true, [
    { t: 0, pose: 'pinch', arm: { p: [-0.03, -0.12, 0.07], r: [8, 0, 12] } }, { t: 0.22, pose: 'pinch', arm: { p: [0.008, 0.006, -0.004], r: [-2, 0, 4] } },
    { t: 0.30, pose: 'feed', arm: { p: [0.012, -0.002, -0.018], r: [-5, 0, 0] } }, { t: 0.52, pose: 'pinch', arm: { p: [-0.03, -0.12, 0.07], r: [8, 0, 12] } }]],
  // Coach gun: heavier draw/fire, deep break-open twin-barrel reload (1.05 + 0.68x2 + 0.49 s).
  fp_coach_draw: draw('gun', 0.93), fp_coach_holster: holster('gun', 0.73),
  fp_coach_fire_hip: fire(0.67), fp_coach_fire_ads: fire(0.67),
  fp_coach_trigger: [0.03, false, [{ t: 0, pose: 'trigger', h: 0 }, { t: 0.03, pose: 'pull', h: -48 }]],
  fp_coach_reload_open: [1.05, false, [
    { t: 0, pose: 'gun', a: 0, arm: {} }, { t: 0.35, pose: 'gun', a: 0, arm: { p: [-0.045, -0.03, 0], r: [12, 10, 8] } },
    { t: 0.62, pose: 'gun', a: -46, arm: { p: [-0.06, -0.055, -0.01], r: [18, 14, 12] } },
    { t: 1.05, pose: 'gun', a: -46, arm: { p: [-0.06, -0.055, -0.01], r: [18, 14, 12] } }]],
  fp_coach_reload_shell: [0.68, true, [
    { t: 0, pose: 'gun', a: -46, arm: { p: [-0.06, -0.055, -0.01], r: [18, 14, 12] } },
    { t: 0.38, pose: 'gun', a: -48, arm: { p: [-0.06, -0.062, -0.01], r: [17, 14, 12] } },
    { t: 0.68, pose: 'gun', a: -46, arm: { p: [-0.06, -0.055, -0.01], r: [18, 14, 12] } }]],
  fp_coach_reload_close: [0.49, false, [
    { t: 0, pose: 'gun', a: -46, arm: { p: [-0.06, -0.055, -0.01], r: [18, 14, 12] } },
    { t: 0.18, pose: 'gun', a: 0, arm: { p: [-0.025, -0.008, 0], r: [6, 6, 4] } },
    { t: 0.49, pose: 'gun', a: 0, arm: {} }]],
  // Percussion pistol: 0.11 s cap-lock lag and slow muzzle-loading ramrod cycle (1.3 + 2.2 + 0.7 s).
  fp_percussion_draw: draw('gun', 0.87), fp_percussion_holster: holster('gun', 0.60),
  fp_percussion_fire_hip: fire(0.80), fp_percussion_fire_ads: fire(0.80),
  fp_percussion_trigger: [0.11, false, [{ t: 0, pose: 'trigger', h: -40 }, { t: 0.08, pose: 'pull', h: -40 }, { t: 0.11, pose: 'pull', h: 0 }]],
  fp_percussion_reload_open: [1.3, false, [
    { t: 0, pose: 'gun', h: 0, arm: {} }, { t: 0.45, pose: 'gun', h: -24, arm: { p: [-0.05, -0.06, 0.02], r: [38, 10, 12] } },
    { t: 1.3, pose: 'gun', h: -24, arm: { p: [-0.055, -0.075, 0.02], r: [48, 8, 10] } }]],
  fp_percussion_reload_shell: [2.2, true, [
    { t: 0, pose: 'gun', h: -24, arm: { p: [-0.055, -0.075, 0.02], r: [48, 8, 10] } },
    { t: 1.1, pose: 'gun', h: -24, arm: { p: [-0.05, -0.06, 0.01], r: [44, 10, 10] } },
    { t: 2.2, pose: 'gun', h: -24, arm: { p: [-0.055, -0.075, 0.02], r: [48, 8, 10] } }]],
  fp_percussion_reload_close: [0.7, false, [
    { t: 0, pose: 'gun', h: -24, arm: { p: [-0.055, -0.075, 0.02], r: [48, 8, 10] } },
    { t: 0.35, pose: 'gun', h: -44, arm: { p: [-0.02, -0.02, 0], r: [10, 8, 6] } },
    { t: 0.7, pose: 'gun', h: -44, arm: {} }]],
};
// Remaining clips (idle, ads_loop, fire_dry, inspect, feed) share the revolver's poses.
for (const [name, def] of Object.entries(CLIPS)) {
  if (!name.startsWith('fp_revolver_')) continue;
  for (const other of ['fp_coach', 'fp_percussion']) CLIPS[name.replace('fp_revolver', other)] ??= def;
}

const _e = new THREE.Euler(), _q = new THREE.Quaternion();
const mirrorQ = (q, side) => (side < 0 ? q.set(q.x, -q.y, -q.z, q.w) : q);
const fingerQ = (deg, side) => mirrorQ(_q.setFromEuler(_e.set(0, deg * D, 0)), side).clone();
function thumbQ(pose, joint, side) {
  const [swing, lift, c2, c3] = pose.thumb;
  if (joint === 1) _q.setFromEuler(_e.set(lift * D, swing * D, 0, 'YXZ')).premultiply(THUMB_Q);
  else _q.setFromEuler(_e.set(-0.35 * (joint === 2 ? c2 : c3) * D, (joint === 2 ? c2 : c3) * D, 0));
  return mirrorQ(_q, side).clone();
}

function buildClips(side) {
  const bindArm = new THREE.Vector3(...BONES.find(([n]) => n === 'sleeve_upper')[2]);
  return Object.entries(CLIPS).map(([name, [seconds, , keys]]) => {
    const tracks = [];
    const quat = (bone, list) => tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, list.map((k) => k[0]), list.flatMap((k) => k[1].toArray())));
    const posed = keys.filter((k) => k.pose);
    for (const f of FINGERS) for (let j = 0; j < 3; j++) quat(`${f}_0${j + 1}`, posed.map((k) => [k.t, fingerQ(POSES[k.pose][f][j], side)]));
    for (let j = 1; j <= 3; j++) quat(`thumb_0${j}`, posed.map((k) => [k.t, thumbQ(POSES[k.pose], j, side)]));
    const arms = keys.filter((k) => k.arm);
    if (!arms.length) arms.push({ t: 0, arm: {} });
    quat('sleeve_upper', arms.map((k) => { const r = k.arm.r ?? [0, 0, 0]; return [k.t, mirrorQ(_q.setFromEuler(_e.set(r[0] * D, r[1] * D, r[2] * D)), side).clone()]; }));
    tracks.push(new THREE.VectorKeyframeTrack('sleeve_upper.position', arms.map((k) => k.t), arms.flatMap((k) => { const p = k.arm.p ?? [0, 0, 0]; return [side * (bindArm.x + p[0]), bindArm.y + p[1], bindArm.z + p[2]]; })));
    for (const [key, bone] of [['a', 'prop_part_a'], ['h', 'prop_hammer']]) {
      const list = keys.filter((k) => k[key] !== undefined);
      if (!list.length) list.push({ t: 0, [key]: 0 });
      quat(bone, list.map((k) => [k.t, _q.setFromEuler(_e.set(k[key] * D, 0, 0)).clone()]));
    }
    return new THREE.AnimationClip(name, seconds, tracks);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Cloth and leather, drawn on small canvases
// ---------------------------------------------------------------------------------------------------------------------
function fabric(kind) {
  const N = 256;
  let seed = kind.length * 977;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const h = new Float32Array(N * N).fill(0.5);
  const at = (x, y) => ((y + N) % N) * N + ((x + N) % N);
  if (kind === 'leather') {
    // Pebbled grain: distance to the nearest of a jittered lattice of points.
    const C = 32, S = N / C, pts = Array.from({ length: C * C }, () => [rnd(), rnd()]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const cx = Math.floor(x / S), cy = Math.floor(y / S);
      let d1 = 9, d2 = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const gx = (cx + i + C) % C, gy = (cy + j + C) % C, [px, py] = pts[gy * C + gx];
        const d = Math.hypot(cx + i + px - x / S, cy + j + py - y / S);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      h[at(x, y)] = smooth(0, 0.35, d2 - d1);
    }
  } else {
    const k = kind === 'wool' ? 32 : 64;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N * k, v = y / N * k;
      const twill = kind === 'wool' ? 0.5 + 0.5 * Math.sin((u + v) * Math.PI * 2) : 0.5 + 0.25 * Math.sin(u * Math.PI * 2) + 0.25 * Math.sin(v * Math.PI * 2) * Math.sign(Math.sin(u * Math.PI));
      h[at(x, y)] = twill * 0.7 + rnd() * 0.3;
    }
  }
  const canvas = (fill) => {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d'), img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { fill(img.data, (y * N + x) * 4, x, y); img.data[(y * N + x) * 4 + 3] = 255; }
    g.putImageData(img, 0, 0);
    return c;
  };
  const K = kind === 'leather' ? 1.6 : 1.2;
  const normal = new THREE.CanvasTexture(canvas((d, o, x, y) => {
    const dx = (h[at(x + 1, y)] - h[at(x - 1, y)]) * K, dy = (h[at(x, y + 1)] - h[at(x, y - 1)]) * K, l = Math.hypot(dx, dy, 1);
    d[o] = (-dx / l * 0.5 + 0.5) * 255; d[o + 1] = (dy / l * 0.5 + 0.5) * 255; d[o + 2] = (0.5 / l + 0.5) * 255;
  }));
  const grey = (f) => { const t = new THREE.CanvasTexture(canvas((d, o, x, y) => { d[o] = d[o + 1] = d[o + 2] = f(h[at(x, y)]) * 255; })); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = 4;
  const rough = kind === 'leather' ? (v) => 0.62 - v * 0.20 : () => 0.92;
  const orm = createPackedORMFromMaps(grey((v) => 0.55 + v * 0.45), grey(rough), 0);
  return { normalMap: normal, aoMap: orm, roughnessMap: orm, metalnessMap: orm };
}

function handMaterials(sharedUniforms) {
  const make = (kind, color, extra) => {
    const mat = new THREE.MeshPhysicalMaterial({ ...fabric(kind), color, roughness: 1, metalness: 1, side: kind === 'leather' ? THREE.FrontSide : THREE.DoubleSide, ...extra });
    mat.name = `glove-${kind}`;
    return patchManorPhysicalMaterial(mat, sharedUniforms, { isViewmodel: true, isMetal: false });
  };
  return [
    make('leather', 0x4b2619, { normalScale: new THREE.Vector2(0.72, 0.72), roughness: 0.96, clearcoat: 0.14, clearcoatRoughness: 0.58 }),
    make('linen', 0x8e816b, { normalScale: new THREE.Vector2(0.45, 0.45), sheen: 0.22, sheenColor: 0xd8cdb8 }),
    make('wool', 0x2d2925, { normalScale: new THREE.Vector2(0.68, 0.68), sheen: 0.30, sheenColor: 0x998e7c }),
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// The glove, cuff and sleeve: tubes with smooth weights over the joints
// ---------------------------------------------------------------------------------------------------------------------
function buildHandGeometry(boneIndex, bindWorld, side) {
  const parts = [[], [], []]; // per material
  /**
   * Rings along local -Z in `frame`. ring: { z, rx, ry, x, y, w: [[bone, weight]...] }. `uv`: repeats per metre.
   */
  function loft(part, frame, rings, { seg = 14, power = 2, uv = 18, capEnd = true, wave } = {}) {
    const pos = [], uvs = [], si = [], sw = [], idx = [];
    const v = new THREE.Vector3();
    rings.forEach((r, k) => {
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const bump = wave ? wave(a, k) : 1;
        v.set((r.x ?? 0) + Math.sign(c) * Math.abs(c) ** (2 / power) * r.rx * bump, (r.y ?? 0) + Math.sign(s) * Math.abs(s) ** (2 / power) * r.ry * bump, r.z).applyMatrix4(frame);
        pos.push(v.x, v.y, v.z);
        uvs.push((i / seg) * Math.max(1, Math.round((r.rx + r.ry) * Math.PI * uv)), r.z * uv);
        const w = r.w.slice(0, 4), total = w.reduce((t, x) => t + x[1], 0);
        for (let q = 0; q < 4; q++) { si.push(w[q] ? boneIndex[w[q][0]] : 0); sw.push(w[q] ? w[q][1] / total : 0); }
      }
    });
    const row = seg + 1;
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < seg; i++) {
      const a = k * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    if (capEnd) {
      const last = (rings.length - 1) * row, r = rings[rings.length - 1], n = pos.length / 3;
      v.set(r.x ?? 0, r.y ?? 0, r.z - Math.min(r.rx, r.ry) * 0.35).applyMatrix4(frame);
      pos.push(v.x, v.y, v.z); uvs.push(0.5, r.z * uv);
      for (let q = 0; q < 4; q++) { si.push(si[last * 4 + q]); sw.push(sw[last * 4 + q]); }
      for (let i = 0; i < seg; i++) idx.push(last + i + 1, last + i, n);
    }
    parts[part].push({ pos, uvs, si, sw, idx, row, rings: rings.length });
  }

  const hand = bindWorld.hand_wrist, joint = 0.009;
  for (const f of [...FINGERS, 'thumb']) {
    const L = LENGTHS[f], R = RADII[f], total = L[0] + L[1] + L[2], b = [`${f}_01`, `${f}_02`, `${f}_03`];
    const zs = [0.016, 0.006, -0.006, -L[0] * 0.4, -L[0] * 0.75, -L[0] + 0.008, -L[0], -L[0] - 0.008, -L[0] - L[1] * 0.5,
      -L[0] - L[1] + 0.007, -L[0] - L[1], -L[0] - L[1] - 0.007, -total + 0.010, -total + 0.004, -total];
    loft(0, bindWorld[b[0]], zs.map((z) => {
      const d = -z;
      const into2 = smooth(L[0] - joint, L[0] + joint, d), into3 = smooth(L[0] + L[1] - joint, L[0] + L[1] + joint, d), base = 1 - smooth(-0.014, 0.012, d);
      const bump = 1 + 0.07 * Math.exp(-(((d - L[0]) / 0.008) ** 2)) + 0.05 * Math.exp(-(((d - L[0] - L[1]) / 0.007) ** 2));
      const tip = d > total - 0.011 ? Math.sqrt(Math.max(0.12, 1 - ((d - total + 0.011) / 0.0125) ** 2)) : 1;
      const r = R * (1.06 - 0.24 * (Math.max(0, d) / total)) * bump * tip;
      const w = [[b[0], (1 - into2) * (1 - base)], [b[1], into2 * (1 - into3)], [b[2], into3], ['hand_wrist', base]].filter((x) => x[1] > 0.001);
      return { z, rx: r * 0.96, ry: r, w };
    }), { seg: 12, uv: 26 });
  }
  const palm = (z, rx, ry, x = 0, y = 0, tw = 0) => ({ z, rx, ry, x, y, w: [['hand_wrist', 1 - tw], ['forearm_twist', tw]].filter((q) => q[1] > 0) });
  const knuckle = (a, k) => {
    const dorsal = Math.max(0, Math.cos(a)) ** 2; // back of hand (+X in local rig frame)
    const ridge = k >= 6 && k <= 8 ? 1 + 0.08 * dorsal * (0.65 + 0.35 * Math.cos(a * 4)) : 1;
    const crease = k === 5 ? 1 - 0.035 * (1 - dorsal) : 1;
    return ridge * crease;
  };
  loft(0, hand, [
    palm(0.060, 0.0240, 0.0280, 0, 0, 1), palm(0.035, 0.0235, 0.0275, 0, 0, 0.95), palm(0.018, 0.0230, 0.0280, 0, 0, 0.6), palm(0.002, 0.0228, 0.0300, 0, 0, 0.25), palm(-0.012, 0.0230, 0.0330),
    palm(-0.035, 0.0225, 0.0390, -0.001), palm(-0.060, 0.0200, 0.0422, 0, 0.0005), palm(-0.082, 0.0172, 0.0418, 0.0005, 0.001), palm(-0.098, 0.0140, 0.0385, 0.0005, 0.0015), palm(-0.106, 0.0080, 0.0330, 0, 0.002),
  ], { seg: 24, power: 2.5, uv: 22, wave: knuckle });
  // The ball of the thumb, and the seam gauntlet at the wrist.
  loft(0, bindWorld.thumb_01, [[0.030, 0.008], [0.018, 0.0155], [0.002, 0.0175], [-0.014, 0.0160], [-0.026, 0.0140]].map(([z, r]) => ({ z, rx: r, ry: r * 1.05, w: [['hand_wrist', smooth(-0.02, 0.02, z)], ['thumb_01', 1 - smooth(-0.02, 0.02, z)]].filter((q) => q[1] > 0) })), { seg: 14, uv: 22 });

  const arm = bindWorld.forearm_twist;
  const ring = (bone, other, mix) => (z, rx, ry, y = 0) => ({ z, rx, ry, y, w: [[bone, 1 - mix], [other, mix]] });
  const cuff = ring('cuff_linen', 'forearm_twist', 0.3);
  const pleat = (a) => 1 + 0.022 * Math.sin(a * 13) + 0.012 * Math.sin(a * 5 + 1);
  loft(1, arm, [cuff(-0.060, 0.0350, 0.0385, 0.008), cuff(-0.085, 0.0355, 0.0395, 0.011), cuff(-0.112, 0.0365, 0.0405, 0.014), cuff(-0.120, 0.0360, 0.0400, 0.0145), cuff(-0.121, 0.0335, 0.0375, 0.0145), cuff(-0.100, 0.0320, 0.0360, 0.012)], { seg: 40, uv: 20, capEnd: false, wave: pleat });
  const wool = (z, rx, ry, y, up) => ({ z, rx, ry, y, w: [['forearm_twist', 1 - up], ['sleeve_upper', up]].filter((q) => q[1] > 0) });
  const crease = (a, k) => 1 + 0.02 * Math.sin(a * 3 + k * 1.7) + 0.012 * Math.sin(a * 7 - k * 2.3);
  loft(2, arm, [
    wool(0.42, 0.0636, 0.0671, -0.047, 1), wool(0.30, 0.0585, 0.0619, -0.034, 1), wool(0.20, 0.0533, 0.0568, -0.023, 1), wool(0.13, 0.0490, 0.0525, -0.015, 0.8), wool(0.07, 0.0456, 0.0490, -0.008, 0.5),
    wool(0.01, 0.0430, 0.0464, -0.001, 0.2), wool(-0.04, 0.0408, 0.0443, 0.005, 0), wool(-0.075, 0.0400, 0.0434, 0.0095, 0), wool(-0.088, 0.0396, 0.0432, 0.011, 0), wool(-0.090, 0.0392, 0.0432, 0.011, 0), wool(-0.060, 0.0392, 0.0432, 0.008, 0),
  ], { seg: 32, uv: 14, capEnd: false, wave: crease });

  const count = parts.flat().reduce((n, p) => n + p.pos.length / 3, 0);
  const geo = new THREE.BufferGeometry();
  const P = new Float32Array(count * 3), U = new Float32Array(count * 2), SI = new Uint16Array(count * 4), SW = new Float32Array(count * 4), index = [], seams = [];
  let vo = 0;
  parts.forEach((list, material) => {
    const start = index.length;
    for (const p of list) {
      for (let i = 0; i < p.pos.length; i += 3) { P[vo * 3 + i] = side * p.pos[i]; P[vo * 3 + i + 1] = p.pos[i + 1]; P[vo * 3 + i + 2] = p.pos[i + 2]; }
      U.set(p.uvs, vo * 2); SI.set(p.si, vo * 4); SW.set(p.sw, vo * 4);
      for (let i = 0; i < p.idx.length; i += 3) index.push(vo + p.idx[i], vo + p.idx[i + (side < 0 ? 2 : 1)], vo + p.idx[i + (side < 0 ? 1 : 2)]);
      for (let k = 0; k < p.rings; k++) seams.push([vo + k * p.row, vo + (k + 1) * p.row - 1]);
      vo += p.pos.length / 3;
    }
    geo.addGroup(start, index.length - start, material);
  });
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // Join the normals where each tube closes on itself.
  const n = geo.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const [i, j] of seams) { a.fromBufferAttribute(n, i).add(b.fromBufferAttribute(n, j)).normalize(); n.setXYZ(i, a.x, a.y, a.z); n.setXYZ(j, a.x, a.y, a.z); }
  return geo;
}

function buildPlaceholder(side, materials) {
  const bones = {}, world = {}, list = [], boneIndex = {};
  for (const [name, parent, p] of BONES) {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(side * p[0], p[1], p[2]);
    if (name === 'thumb_01') b.quaternion.copy(mirrorQ(_q.copy(THUMB_Q), side));
    if (parent) bones[parent].add(b);
    bones[name] = b; boneIndex[name] = list.length; list.push(b);
    // Bind frames for the lofts are always the right hand's; the geometry is mirrored at the end.
    world[name] = new THREE.Matrix4().compose(new THREE.Vector3(...p), name === 'thumb_01' ? THUMB_Q : new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    if (parent) world[name].premultiply(world[parent]);
  }
  const mesh = new THREE.SkinnedMesh(buildHandGeometry(boneIndex, world, side), materials);
  mesh.name = side < 0 ? 'fp_hand_left' : 'fp_hand_right';
  mesh.frustumCulled = false;
  const root = new THREE.Group();
  root.add(bones.rig_root, mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));
  return { root, bones, clips: buildClips(side), palmMesh: mesh };
}

/** Finds the skinned palm vertex closest to socket_prop with dominant hand_wrist weight (>= 0.5). */
function findPalmVertex(root, bones, preferredMesh = null) {
  let mesh = preferredMesh;
  if (!mesh) {
    root.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const mName = o.material?.name ?? '';
      if (/leather|glove/i.test(mName)) mesh = o;
      else if (!mesh) mesh = o;
    });
  }
  if (!mesh?.isSkinnedMesh || !mesh.skeleton) return { palmMesh: null, palmVertex: -1 };
  const wristIdx = mesh.skeleton.bones.indexOf(bones.hand_wrist);
  const posAttr = mesh.geometry.attributes.position;
  const si = mesh.geometry.attributes.skinIndex;
  const sw = mesh.geometry.attributes.skinWeight;
  if (!posAttr || !si || !sw || wristIdx < 0) return { palmMesh: null, palmVertex: -1 };

  root.updateMatrixWorld(true);
  const target = new THREE.Vector3();
  bones.socket_prop.getWorldPosition(target);
  const invMesh = mesh.matrixWorld.clone().invert();
  target.applyMatrix4(invMesh);

  let best = -1, bestD2 = Infinity;
  const v = new THREE.Vector3();
  for (let i = 0; i < posAttr.count; i++) {
    let wristW = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === wristIdx) wristW += sw.getComponent(i, k);
    if (wristW < 0.5) continue;
    v.fromBufferAttribute(posAttr, i);
    const d2 = v.distanceToSquared(target);
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  return { palmMesh: best >= 0 ? mesh : null, palmVertex: best };
}

/** One hand: its scene node, its named bones, contact grip registry and a mixer that knows clips by name. */
function createHand({ root, bones, clips, palmMesh: hintMesh = null }) {
  const mixer = new THREE.AnimationMixer(root);
  const byName = new Map(clips.map((c) => [c.name, c]));
  const { palmMesh, palmVertex } = findPalmVertex(root, bones, hintMesh);
  const grips = new Map();
  let current = null, onEnd = null;
  mixer.addEventListener('finished', (e) => { if (e.action === current?.action && onEnd) { const f = onEnd; onEnd = null; f(); } });
  const restoreContacts = () => { for (const g of grips.values()) g.restore(); };
  const hand = {
    root, bones, mixer, palmMesh, palmVertex, grips,
    restoreContacts,
    playing: () => current?.name ?? null,
    has: (name) => byName.has(name),
    /** Cross-fades to a clip. `then` names the clip that follows a one-shot. */
    play(name, { fade = 0.12, loop = CLIPS[name]?.[1] ?? /(idle|loop|walk)$/.test(name), speed = 1, then = null, restart = false } = {}) {
      const clip = byName.get(name);
      if (!clip || (current?.name === name && !restart)) return !!clip;
      const action = mixer.clipAction(clip);
      const prev = current?.action;
      action.reset().setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = true;
      action.timeScale = speed;
      action.enabled = true;
      action.setEffectiveWeight(1).play();
      if (prev && prev !== action) { if (fade > 0) prev.crossFadeTo(action, fade, false); else prev.stop(); }
      current = { name, action };
      onEnd = then ? () => hand.play(then) : null;
      return true;
    },
    update: (dt) => {
      restoreContacts();
      mixer.update(dt);
    },
  };
  return hand;
}

/**
 * @returns { right, left, group, usingPlaceholder, setSocketWorld, socketWorld, applyContact, restoreContacts, contactMetrics, getFxWorldTransform, setFx }
 */
export async function createFpRig({ assets, sharedUniforms }) {
  const group = new THREE.Group();
  group.name = 'fp_rig';
  const materials = handMaterials(sharedUniforms);
  const sharedRigMats = new Map();
  async function loadRigHand(url, side) {
    if (!hasModel(url)) return null;
    const glb = await assets.loadGLB(url, {
      sharedUniforms,
      materialOpts: (m) => ({
        isViewmodel: true,
        sssWrap: /leather|glove|skin/i.test(m?.name ?? '') ? 0.42 : 0,
      }),
    });
    if (!glb) return null;
    const bones = {};
    glb.scene.traverse((o) => { if (o.isBone || BONES.some(([n]) => n === o.name)) bones[o.name] = o; });
    const missing = BONES.map(([n]) => n).filter((n) => !bones[n]);
    if (missing.length) {
      console.warn(`[fpRig] ${url} lacks bones: ${missing.join(', ')}. Using the built-in hand.`);
      return null;
    }
    glb.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      const m = o.material;
      if (m && m.name) {
        if (side > 0 && (m.map || m.normalMap)) sharedRigMats.set(m.name, m);
        else if (side < 0 && sharedRigMats.has(m.name)) o.material = sharedRigMats.get(m.name);
      }
    });
    const names = new Set(glb.animations.map((c) => c.name));
    return { root: glb.scene, bones, clips: [...glb.animations, ...buildClips(side).filter((c) => !names.has(c.name))] };
  }
  const rightSrc = await loadRigHand(RIG_URL, 1);
  const leftSrc = await loadRigHand(LEFT_RIG_URL, -1);
  const right = createHand(rightSrc ?? buildPlaceholder(1, materials));
  const left = createHand(leftSrc ?? buildPlaceholder(-1, materials));
  group.add(right.root, left.root);
  right.root.visible = left.root.visible = false;

  const latestMetrics = { right: null, left: null };
  function restoreContacts(hand) { hand?.restoreContacts?.(); }
  function applyContact(hand, key, prop, config, weight = 1) {
    if (!hand?.palmMesh || hand.palmVertex < 0 || !prop || !config || weight <= 0.001) return null;
    if (hand.grips.has(`__warn_${key}`)) return null;
    const slotKey = hand === left ? 'left' : 'right';
    try {
      hand.root.updateMatrixWorld(true);
      prop.updateMatrixWorld(true);
      let entry = hand.grips.get(key);
      if (!entry) {
        entry = createGrip([{
          shoulder: hand.bones.sleeve_upper,
          elbow: hand.bones.forearm_twist,
          wrist: hand.bones.hand_wrist,
          mesh: hand.palmMesh,
          vertex: hand.palmVertex,
          point: config.point.clone(),
          normal: config.normal.clone().normalize(),
          orientation: config.orientation.clone().normalize(),
          pole: config.pole.clone().normalize(),
        }]);
        hand.grips.set(key, entry);
      }
      const res = entry.apply(prop, Math.min(1, Math.max(0, weight)));
      const rec = res?.[0] ?? null;
      if (rec) {
        latestMetrics[slotKey] = {
          key,
          offsetMm: +(rec.offset * 1000).toFixed(2),
          gapMm: +(rec.gap * 1000).toFixed(2),
          penetrationMm: +(rec.penetration * 1000).toFixed(2),
          slipMm: +(rec.slip * 1000).toFixed(2),
          clampMm: +(rec.clamp * 1000).toFixed(2),
          weight: +weight.toFixed(3),
        };
      }
      return latestMetrics[slotKey];
    } catch (err) {
      if (!hand.grips.has(`__warn_${key}`)) {
        hand.grips.set(`__warn_${key}`, { restore() {} });
        console.warn(`[fpRig] createGrip(${slotKey}:${key}) skipped:`, err.message);
      }
      return null;
    }
  }
  const contactMetrics = () => ({ right: latestMetrics.right, left: latestMetrics.left });

  const m = new THREE.Matrix4(), inv = new THREE.Matrix4(), fx = { pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) };
  const handQ = new THREE.Quaternion(), bend = new THREE.Quaternion(), back = new THREE.Vector3();
  // Where the palm is when the hand is at rest, so a tool that is already placed can pull the hand to itself.
  const restSocket = new THREE.Matrix4();
  for (const n of ['rig_root', 'sleeve_upper', 'forearm_twist', 'hand_wrist', 'socket_prop']) restSocket.multiply(m.makeTranslation(...BONES.find((b) => b[0] === n)[2]));
  const invRest = restSocket.clone().invert();

  const _toWrist = new THREE.Vector3(), _bendAxis = new THREE.Vector3(), _upperDir = new THREE.Vector3(), _foreDir = new THREE.Vector3();
  const _tPos = new THREE.Vector3(), _aPos = new THREE.Vector3();
  const _armRest = new THREE.Vector3(...BONES.find((b) => b[0] === 'forearm_twist')[2]);
  const _wristRest = new THREE.Vector3(...BONES.find((b) => b[0] === 'hand_wrist')[2]);
  const L1 = Math.max(0.05, _armRest.length());
  const L2 = Math.max(0.05, _wristRest.length());

  return {
    right, left, group, usingPlaceholder: !rightSrc,
    applyContact, restoreContacts, contactMetrics,
    /**
     * Puts the hand so that its palm socket, at rest, sits at `socket` (a world matrix). `forearm` is the world direction
     * from the wrist to the elbow: solved via 2-bone analytic IK (sleeve_upper -> forearm_twist -> hand_wrist) so the
     * elbow bends naturally and the wrist orientation stays locked to the gripped object.
     */
    setSocketWorld(hand, socket, forearm = null) {
      m.multiplyMatrices(socket, hand === left ? inv.copy(invRest).premultiply(MIRROR).multiply(MIRROR) : invRest);
      m.decompose(hand.root.position, hand.root.quaternion, hand.root.scale);
      if (!forearm) return;
      handQ.copy(hand.root.quaternion);
      back.copy(forearm).normalize();

      // Orient the arm chain toward the elbow pole hint, then solve a gentle 2-bone law-of-cosines hinge at forearm_twist.
      const baseBack = _toWrist.set(0, 0, 1).applyQuaternion(handQ);
      hand.root.quaternion.copy(bend.setFromUnitVectors(baseBack, back)).multiply(handQ);

      const dist = Math.min(L1 + L2 - 0.002, Math.max(Math.abs(L1 - L2) + 0.002, (L1 + L2) * 0.94));
      const cosElbow = THREE.MathUtils.clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1);
      const elbowBend = (Math.PI - Math.acos(cosElbow)) * 0.52;
      _upperDir.set(0, 0, -1);
      _foreDir.set(0, -Math.sin(elbowBend), -Math.cos(elbowBend)).normalize();
      _bendAxis.crossVectors(_upperDir, _foreDir);
      if (_bendAxis.lengthSq() > 1e-6) {
        _bendAxis.normalize();
        hand.bones.forearm_twist.quaternion.setFromAxisAngle(_bendAxis, elbowBend * 0.58);
      } else {
        hand.bones.forearm_twist.quaternion.identity();
      }
      // Lock wrist world orientation cleanly to target `handQ`, accounting for sleeve_upper and forearm_twist.
      hand.bones.hand_wrist.quaternion
        .copy(hand.root.quaternion)
        .multiply(hand.bones.sleeve_upper.quaternion)
        .multiply(hand.bones.forearm_twist.quaternion)
        .invert()
        .multiply(handQ);
      // Correct residual socket offset caused by the elbow hinge so socket_prop sits at target `socket` to 0.0 mm.
      hand.root.updateMatrixWorld(true);
      _tPos.setFromMatrixPosition(socket);
      hand.bones.socket_prop.getWorldPosition(_aPos);
      hand.root.position.add(_tPos.sub(_aPos));
    },
    /** World matrix of the palm socket after animation. */
    socketWorld(hand, out) {
      hand.root.updateMatrixWorld(true);
      return out.copy(hand.bones.socket_prop.matrixWorld);
    },
    /** The bright end of whatever is held: flame, lens or muzzle. Set after springs, recoil and animation have run. */
    setFx(pos, dir) { fx.pos.copy(pos); fx.dir.copy(dir); },
    getFxWorldTransform(outPos, outDir) { outPos.copy(fx.pos); outDir.copy(fx.dir); return outPos; },
    update(dt) { if (right.root.visible) right.update(dt); if (left.root.visible) left.update(dt); },
  };
}
const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
export const CLIP_NAMES = Object.keys(CLIPS);
