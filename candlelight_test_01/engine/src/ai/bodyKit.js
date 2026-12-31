import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { adopt, Locomotion } from 'threejs-skills/locomotion';
import { createCoatSim } from './coatSim.js';
import { createFootwork } from './footwork.js';

/**
 * What the built-in enemy bodies share: a small sculpting kit that makes one skinned mesh with material slots, clips written as
 * poses in degrees, and the wrapper through which the enemy manager talks to a body, built in or loaded.
 * Built-in placeholders have 17 bones; Blender SDF enemy GLBs add collar_l/r and toe_l/r (21 bones) for adopt() IK foot planting.
 */
const MANOR_BONES = Object.freeze({
  hips: 'hips', spine: 'spine', chest: 'chest', neck: 'neck', head: 'head',
  collarL: 'collar_l', collarR: 'collar_r',
  upperL: 'upper_arm_l', lowerL: 'forearm_l', handL: 'hand_l',
  upperR: 'upper_arm_r', lowerR: 'forearm_r', handR: 'hand_r',
  thighL: 'thigh_l', shinL: 'shin_l', footL: 'foot_l', toeL: 'toe_l',
  thighR: 'thigh_r', shinR: 'shin_r', footR: 'foot_r', toeR: 'toe_r',
});
/** Bodies that walk by calculation. The wax servant is not here: it walks and runs on recorded motion (tools/build_wax_clips.mjs). */
const GAIT_STYLES = Object.freeze({
  vesper: { bounce: 0.85, arms: 0.90, lean: 0.22, width: -0.015, hips: 1.05, cadence: 1.08, elbow: 0.55 },
  warden: { bounce: 0.55, arms: 0.55, lean: 0.04, width: 0.045, hips: 0.72, cadence: 0.78, elbow: 0.42 },
});
const D = Math.PI / 180;

const ARMS_LEGS = ['l', 'r'].flatMap((k) => [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`]).concat(['l', 'r'].flatMap((k) => [`thigh_${k}`, `shin_${k}`, `foot_${k}`]));
export const NAMES = ['hips', 'spine', 'chest', 'neck', 'head', ...ARMS_LEGS];
const INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));

const noise = (x, y, z) => (Math.sin(x * 1.7 + y * 2.3 + 0.7) * Math.cos(z * 1.9 - x * 0.8) + 0.5 * Math.sin(x * 3.9 - z * 3.1 + y * 4.7 + 1.9) + 0.25 * Math.cos(y * 9.1 + x * 7.3 - z * 6.7)) / 1.75;

// ------------------------------------------------------------------------------------------------------------ mesh
/** Collects geometry with bone weights, by material slot. */
export function sculptor() {
  const slots = [[], [], [], [], []]; // five materials, in the order the mesh is given them
  /** `weigh(x, y, z)` returns { bone: weight }; `shape(v)` moves a vertex first. */
  function add(slot, geo, weigh, shape = null) {
    const g = geo.index ? geo : (() => { throw new Error('indexed geometry only'); })();
    const p = g.attributes.position, v = new THREE.Vector3();
    if (shape) { for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); shape(v); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); weld(g); }
    const si = new Uint16Array(p.count * 4), sw = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const w = Object.entries(typeof weigh === 'string' ? { [weigh]: 1 } : weigh(p.getX(i), p.getY(i), p.getZ(i))).filter(([, k]) => k > 1e-3).slice(0, 4);
      const sum = w.reduce((s, [, k]) => s + k, 0);
      w.forEach(([n, k], j) => { si[i * 4 + j] = INDEX[n]; sw[i * 4 + j] = k / sum; });
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    slots[slot].push(g);
  }
  /** Normals of vertices that share a place (seams, poles) are averaged. */
  function weld(g) {
    const p = g.attributes.position, n = g.attributes.normal, seen = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
      if (!seen.has(k)) seen.set(k, []);
      seen.get(k).push(i);
    }
    for (const ids of seen.values()) {
      if (ids.length < 2) continue;
      let x = 0, y = 0, z = 0;
      for (const i of ids) { x += n.getX(i); y += n.getY(i); z += n.getZ(i); }
      const l = Math.hypot(x, y, z) || 1;
      for (const i of ids) n.setXYZ(i, x / l, y / l, z / l);
    }
  }
  /** A tube through `rings` [{ p: [x,y,z], rx, rz, fold }], round in the plane across its own direction. */
  function tube(slot, rings, weigh, { seg = 20, folds = 0, cap = true, flat = false, gap = 0, uv = [2, 3] } = {}) {
    const P = [], U = [], I = [], pts = rings.map((r) => new THREE.Vector3(...r.p));
    const x = new THREE.Vector3(), z = new THREE.Vector3(), t = new THREE.Vector3(), v = new THREE.Vector3();
    let len = 0;
    const ring = (i, scale) => {
      const r = rings[i];
      t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
      if (flat) t.set(0, Math.sign(t.y) || 1, 0);
      z.set(0, 0, 1).addScaledVector(t, -t.z);
      if (z.lengthSq() < 0.05) z.set(0, 1, 0).addScaledVector(t, -t.y);
      z.normalize(); x.crossVectors(z, t).normalize();
      for (let s = 0; s <= seg; s++) {
        const a = Math.PI / 2 + gap + s / seg * (Math.PI * 2 - gap * 2), f = 1 + (r.fold ?? 0) * Math.sin(a * folds + i * 0.35);
        v.copy(pts[i]).addScaledVector(x, Math.cos(a) * r.rx * f * scale).addScaledVector(z, Math.sin(a) * (r.rz ?? r.rx) * f * scale);
        P.push(v.x, v.y, v.z); U.push(s / seg * uv[0] * 0.35, len * uv[1] * 0.45);
      }
    };
    const order = [];
    if (cap) order.push([0, 0.001]);
    for (let i = 0; i < rings.length; i++) order.push([i, 1]);
    if (cap) order.push([rings.length - 1, 0.001]);
    order.forEach(([i, s], k) => { if (k && order[k - 1][0] !== i) len += pts[i].distanceTo(pts[order[k - 1][0]]); ring(i, s); });
    const w = seg + 1;
    for (let k = 0; k < order.length - 1; k++) for (let s = 0; s < seg; s++) { const a = k * w + s, b = a + w; I.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    orient(g, pts);
    g.computeVertexNormals(); weld(g);
    add(slot, g, weigh);
  }
  /** Makes the triangles face away from the tube's middle. */
  function orient(g, pts) {
    const p = g.attributes.position, ix = g.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
    let vote = 0;
    for (let i = 0; i < ix.count; i += 3) {
      a.fromBufferAttribute(p, ix.getX(i)); b.fromBufferAttribute(p, ix.getX(i + 1)); c.fromBufferAttribute(p, ix.getX(i + 2));
      n.subVectors(b, a).cross(m.subVectors(c, a));
      const near = pts.reduce((q, r) => (r.distanceToSquared(a) < q.distanceToSquared(a) ? r : q));
      vote += n.dot(m.subVectors(a, near));
    }
    if (vote < 0) for (let i = 0; i < ix.count; i += 3) { const k = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, k); }
  }
  const lump = (slot, bone, [x, y, z], [rx, ry, rz], bump = 0.12, seg = 18, shape = null) => add(slot, new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)), bone, (v) => {
    const k = 1 + bump * noise(v.x * 2.2 + x * 30, v.y * 2.2 + y * 30, v.z * 2.2 + z * 30);
    v.set(v.x * rx * k, v.y * ry * k, v.z * rz * k);
    shape?.(v);
    v.x += x; v.y += y; v.z += z;
  });
  /** A run of wax: thin at the top, a bead at the end. */
  const drip = (bone, [x, y, z], length, r = 0.009, lean = [0, 0]) => tube(1, [0, 0.12, 0.45, 0.76, 0.91, 1].map((k, i) => ({
    p: [x + lean[0] * k, y - length * k, z + lean[1] * k], rx: r * [0.9, 0.75, 0.50, 0.44, 0.72, 0.30][i],
  })), bone, { seg: 8 });
  /** The same, lying on the outside of a coat ring list: `side` 1 is the front, -1 the back. */
  const runOn = (bone, rings, side, x, y, length, r = 0.009) => {
    const zAt = (yy, xx) => {
      let i = 0;
      while (i < rings.length - 2 && (rings[i + 1].p[1] - yy) * (rings[1].p[1] - rings[0].p[1]) < 0) i++;
      const a = rings[i], b = rings[i + 1], t = Math.min(1, Math.max(0, (yy - a.p[1]) / (b.p[1] - a.p[1]))), k = (u, v) => u + (v - u) * t;
      return k(a.p[2], b.p[2]) + side * k(a.rz, b.rz) * Math.sqrt(Math.max(0.02, 1 - (xx / k(a.rx, b.rx)) ** 2));
    };
    tube(1, [0, 0.10, 0.28, 0.5, 0.72, 0.88, 0.96, 1].map((k, i) => {
      const yy = y - length * k, xx = x + 0.006 * Math.sin(k * 5 + x * 60);
      return { p: [xx, yy, zAt(yy, xx) + side * r * 0.05], rx: r * [0.4, 0.8, 0.70, 0.55, 0.52, 0.80, 0.86, 0.25][i], rz: r * [0.2, 0.5, 0.55, 0.5, 0.5, 0.8, 0.9, 0.3][i] };
    }), bone, { seg: 8, flat: true });
  };
  function build(slotPlan = null) {
    if (slotPlan) {
      const targetGeos = [];
      for (const entries of slotPlan) {
        const parts = [];
        for (const [srcSlot, tint] of entries) {
          for (const g of slots[srcSlot]) {
            const count = g.attributes.position.count;
            const col = new Float32Array(count * 3);
            const r = tint ? tint.r : 1, gr = tint ? tint.g : 1, b = tint ? tint.b : 1;
            for (let i = 0; i < count; i++) { col[i * 3] = r; col[i * 3 + 1] = gr; col[i * 3 + 2] = b; }
            g.setAttribute('color', new THREE.BufferAttribute(col, 3));
            parts.push(g);
          }
        }
        const mergedSlot = mergeGeometries(parts, false);
        for (const g of parts) g.dispose();
        if (!mergedSlot) throw new Error('bodyKit: mergeGeometries failed for consolidated slot');
        targetGeos.push(mergedSlot);
      }
      const geo = mergeGeometries(targetGeos, true);
      for (const g of targetGeos) g.dispose();
      if (!geo) throw new Error('bodyKit: mergeGeometries failed across slots');
      return geo;
    }
    const all = slots.flat(), geo = new THREE.BufferGeometry();
    let verts = 0, idx = 0;
    for (const g of all) { verts += g.attributes.position.count; idx += g.index.count; }
    for (const [name, size, Type] of [['position', 3, Float32Array], ['normal', 3, Float32Array], ['uv', 2, Float32Array], ['skinIndex', 4, Uint16Array], ['skinWeight', 4, Float32Array]]) {
      const out = new Type(verts * size);
      let o = 0;
      for (const g of all) { out.set(g.attributes[name].array.subarray(0, g.attributes[name].count * size), o); o += g.attributes[name].count * size; }
      geo.setAttribute(name, new THREE.BufferAttribute(out, size));
    }
    const I = new Uint32Array(idx);
    let vo = 0, io = 0;
    slots.forEach((list, m) => {
      const first = io;
      for (const g of list) { for (let i = 0; i < g.index.count; i++) I[io++] = vo + g.index.getX(i); vo += g.attributes.position.count; g.dispose(); }
      geo.addGroup(first, io - first, m);
    });
    geo.setIndex(new THREE.BufferAttribute(I, 1));
    return geo;
  }
  return { add, tube, lump, drip, runOn, build };
}

const vcMaterialCache = new WeakMap();
/**
 * Clones a patched manor physical material with `vertexColors: true` and white base color,
 * cached per source material so instances share one material and compiled shader program.
 */
export function sharedVertexColorMaterial(base, name = base.name) {
  let cached = vcMaterialCache.get(base);
  if (cached) return cached;
  const mat = base.clone();
  mat.color.setRGB(1, 1, 1);
  mat.vertexColors = true;
  mat.name = name;
  mat.defines = { ...base.defines };
  mat.onBeforeCompile = base.onBeforeCompile;
  mat.customProgramCacheKey = base.customProgramCacheKey;
  Object.defineProperties(mat, {
    uniforms: { value: base.uniforms, configurable: true },
    isManorPhysical: { value: base.isManorPhysical, configurable: true },
  });
  mat.needsUpdate = true;
  vcMaterialCache.set(base, mat);
  return mat;
}

export const mix = (a, b, k) => ({ [a]: 1 - k, [b]: k });
export const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ----------------------------------------------------------------------------------------------------------- clips
/**
 * A clip from poses: `poses` = [[time, { bone: [x, y, z] in degrees, at: [x, y, z] metres added to the hips }], ...].
 * A bone that a pose leaves out keeps the clip's `base`.
 */
function clip(prefix, rest, name, base, poses) {
  const bones = new Set([...Object.keys(base), ...poses.flatMap(([, p]) => Object.keys(p))]);
  bones.delete('at');
  const times = poses.map(([t]) => t), tracks = [], e = new THREE.Euler(), q = new THREE.Quaternion();
  for (const b of bones) {
    const v = [];
    for (const [, p] of poses) { const r = p[b] ?? base[b] ?? [0, 0, 0]; q.setFromEuler(e.set(r[0] * D, r[1] * D, r[2] * D, 'YXZ')).toArray(v, v.length); }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, v));
  }
  tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, poses.flatMap(([, p]) => rest.map((r, i) => r + (p.at ?? base.at ?? [0, 0, 0])[i])), THREE.InterpolateSmooth));
  return new THREE.AnimationClip(`${prefix}_${name}`, times.at(-1), tracks);
}

/** The clip makers for one body: `rest` is where its hips are in the bind pose. */
export function clipsFor(prefix, rest) {
  const make = (name, base, poses) => clip(prefix, rest, name, base, poses);
  return { clip: make, stride: (...a) => stride(make, ...a) };
}
/** `bend`, `low`: knees kept bent by so many degrees, hips so many metres down. One stride: left foot forward, passing, right foot forward (dragged), passing. */
function stride(clip, name, base, seconds, reach, lift, drag, sway, { bend = 0, low = 0 } = {}) {
  const leg = (t, s, d) => ({ [`thigh_${s}`]: [-t - bend, 0, s === 'l' ? 2 : -2], [`shin_${s}`]: [d + bend * 1.9, 0, 0], [`foot_${s}`]: [t - d * 0.55 - bend * 0.9, 0, 0] });
  const pose = (l, ls, r, rs, y, roll, twist) => ({
    ...leg(l, 'l', ls), ...leg(r, 'r', rs), at: [roll * 0.004 * sway, y - low, 0], hips: [0, twist, roll * 0.9 * sway],
    chest: [base.chest[0], -twist * 1.6, -roll * 1.2 * sway], head: [base.head[0], twist * 0.8, base.head[2] + roll * 1.5],
    upper_arm_l: [base.upper_arm_l[0] + twist * 1.5, 0, base.upper_arm_l[2]], upper_arm_r: [base.upper_arm_r[0] - twist * 1.1, 0, base.upper_arm_r[2]],
  });
  const a = pose(reach, 6, -reach * 0.8, 14, -0.030, 1.5, -5), b = pose(2, 8, 4, lift * drag, -0.008, 3.4, 0);
  const c = pose(-reach, 16, reach * drag, 9, -0.036, -1, 5), d = pose(6, lift, -1, 7, -0.006, -3.2, 0);
  return clip(name, base, [[0, a], [seconds * 0.27, b], [seconds * 0.5, c], [seconds * 0.77, d], [seconds, a]]);
}

/** A pose with every angle scaled. */
export const reel2 = (p, k) => Object.fromEntries(Object.entries(p).map(([b, r]) => [b, r.map((v) => v * k)]));

/** A pose between `base` (0) and `p` (1). */
export const reel = (base, p, k) => Object.fromEntries(Object.entries(p).map(([b, r]) => [b, r.map((v, i) => (base[b]?.[i] ?? 0) + (v - (base[b]?.[i] ?? 0)) * k)]));

// ----------------------------------------------------------------------------------------------------------- model
/** Everything the manager needs from a body, whichever file it came from. */
export function wrap({ root, bone, animations, prefix, tapers, onUpdate = null, dispose, girth = 1, extraZones = null, lit = false, footwork = false }) {
  const mixer = new THREE.AnimationMixer(root), actions = {};
  let now = null, name = null, next = null;
  mixer.addEventListener('finished', () => { if (next) { const n = next; next = null; play(n, { fade: 0.2 }); } });
  function play(which, { fade = 0.2, once = false, rate = 1, then = null } = {}) {
    if (which === name) { if (now && !once) now.timeScale = rate; return; }
    const c = animations[which] ?? animations[`${prefix}_${which}`];
    if (!c) return;
    const a = (actions[which] ??= mixer.clipAction(c));
    a.reset(); a.timeScale = rate; a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    if (now && fade > 0) { a.play(); now.crossFadeTo(a, fade, false); } else { now?.stop(); a.setEffectiveWeight(1).play(); }
    now = a; name = which; next = then;
  }

  // Simple shapes that stand in for the body in the hand light's shadow map.
  const caps = [['hips', 'chest', 0.155], ['head', 'head', 0.10], ['upper_arm_l', 'hand_l', 0.05], ['upper_arm_r', 'hand_r', 0.05], ['thigh_l', 'foot_l', 0.075], ['thigh_r', 'foot_r', 0.075]].map(([a, b, r]) => [a, b, r * girth]);
  const P = Object.fromEntries(['hips', 'chest', 'neck', 'head', ...['l', 'r'].flatMap((k) => [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`, `thigh_${k}`, `shin_${k}`, `foot_${k}`])].map((n) => [n, new THREE.Vector3()]));
  const read = () => { for (const n of Object.keys(P)) bone(n)?.getWorldPosition(P[n]); };
  const tip = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), mid = new THREE.Vector3(), q = new THREE.Quaternion(), size = new THREE.Vector3();
  const shadow = {
    parts: caps.map(([, , r]) => r),
    mesh: null,
    root,
    /** Matrices for unit spheres/cylinders, one per part. */
    pose(i, m) {
      const [a, b, r] = caps[i];
      if (i === 0) read();
      if (a === b) return m.compose(mid.copy(P[a]).addScaledVector(up, 0.07), q.identity(), size.setScalar(r));
      tip.subVectors(P[b], P[a]);
      const l = tip.length() || 1e-3;
      return m.compose(mid.addVectors(P[a], P[b]).multiplyScalar(0.5), q.setFromUnitVectors(up, tip.divideScalar(l)), size.set(r, l * 0.5 + r * 0.7, r));
    },
  };

  // ---- procedural secondary animation: hit flinch springs, head look-at, door reach, ragdoll drive ----
  const flinchBones = ['hips', 'spine', 'chest', 'neck', 'head', 'upper_arm_l', 'upper_arm_r', 'thigh_l', 'thigh_r'];
  const flinch = Object.fromEntries(flinchBones.map((n) => [n, { rx: 0, ry: 0, rz: 0, vx: 0, vy: 0, vz: 0 }]));
  let lookTarget = null, lookBlend = 0, lookYaw = 0, lookPitch = 0, lookYawV = 0, lookPitchV = 0;
  // Which way the face points when the head bone is at rest, so a look can start from where the clip has bowed the head to.
  root.updateMatrixWorld(true);
  const faceAxis = bone('head') ? new THREE.Vector3(0, 0, 1).applyQuaternion(bone('head').getWorldQuaternion(new THREE.Quaternion()).invert().multiply(root.getWorldQuaternion(new THREE.Quaternion()))) : null;
  const _face = new THREE.Vector3(), _axis = new THREE.Vector3(), _parQ = new THREE.Quaternion();
  /** Turns a bone by yaw then pitch about the body's own upright and sideways axes, whichever way the bone's axes lie. */
  function turnInBody(b, pitch, yaw, side) {
    _deltaQ.setFromAxisAngle(_axis.set(0, 1, 0), yaw).multiply(_parQ.setFromAxisAngle(side, pitch));
    b.parent.getWorldQuaternion(_parQ);
    b.quaternion.premultiply(_parQ).premultiply(_deltaQ).premultiply(_parQ.invert());
    b.updateMatrixWorld(true);
  }
  let doorReach = 0, doorTarget = null;
  let ragdollFn = null, ragdollBlend = 0;
  const _invRootQ = new THREE.Quaternion(), _localDir = new THREE.Vector3(), _deltaQ = new THREE.Quaternion();
  const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _headPos = new THREE.Vector3(), _to = new THREE.Vector3();
  const _boneMap = new Map();
  const getBone = (n) => {
    let b = _boneMap.get(n);
    if (b === undefined) { b = bone(n) ?? null; _boneMap.set(n, b); }
    return b;
  };
  let lastFlinchMag = 0;

  // ---- adopt() IK foot-planting locomotion (when 21-bone Blender SDF rig is present) ----
  let adopted = null, loco = null, locoWeight = 0, wasLocoActive = false;
  const locoState = { active: false, x: 0, z: 0, yaw: 0, vx: 0, vz: 0, speed: 0, chasing: false, limp: false };
  const locoBoneList = [];
  const locoSnapQ = new Map();
  const locoSnapHipsPos = new THREE.Vector3();
  const locoInvYaw = new THREE.Quaternion();
  const locoLocalPose = { position: new THREE.Vector3(), world: {} };
  const allManorBones = Object.values(MANOR_BONES);
  if (allManorBones.every((bn) => !!bone(bn))) {
    try {
      root.updateMatrixWorld(true);
      adopted = adopt(root, MANOR_BONES, { curl: 22, broad: 2, floor: 0 });
      if (GAIT_STYLES[prefix]) loco = new Locomotion(adopted.body, { x: 0, z: 0, yaw: 0, style: GAIT_STYLES[prefix] });
      if (loco) for (const k of Object.keys(loco.pose.world)) locoLocalPose.world[k] = new THREE.Quaternion();
      for (const bn of allManorBones) {
        const b = bone(bn);
        if (b) { locoBoneList.push(b); locoSnapQ.set(b, new THREE.Quaternion()); }
      }
    } catch (err) {
      console.warn(`[bodyKit] adopt() skipped for ${prefix}:`, err.message);
      adopted = null;
      loco = null;
    }
  }
  // Coat tails with bones of their own swing free, after everything else has posed the body.
  const coat = createCoatSim({ root, bone });
  const feet = footwork ? createFootwork({ root, bone }) : null;
  function resetLocomotion(x = 0, z = 0, yaw = 0) {
    locoState.x = x; locoState.z = z; locoState.yaw = yaw; locoState.vx = 0; locoState.vz = 0;
    wasLocoActive = false;
    locoWeight = 0;
    loco?.reset(x, z, yaw);
    feet?.reset();
  }
  function setLocomotion(st) {
    if (!st) return;
    if (st.active && !wasLocoActive && loco) loco.reset(st.x, st.z, st.yaw);
    wasLocoActive = !!st.active;
    Object.assign(locoState, st);
  }

  function applyHitImpulse(zone = 'torso', worldDir = null, strength = 1.0) {
    _invRootQ.copy(root.quaternion).invert();
    if (worldDir) {
      if (typeof worldDir.x === 'number') _localDir.set(worldDir.x, worldDir.y, worldDir.z);
      else _localDir.set(worldDir[0] ?? 0, worldDir[1] ?? 0, worldDir[2] ?? 1);
      if (_localDir.lengthSq() > 1e-6) _localDir.normalize().applyQuaternion(_invRootQ);
      else _localDir.set(0, 0, -1);
    } else {
      _localDir.set(0, 0, -1);
    }
    // Kick backward along local bullet direction (pitch around X, twist around Y, roll around Z).
    const s = Math.min(2.2, Math.max(0.35, strength));
    const pushX = -_localDir.z; // positive when bullet travels -Z (front hit pitches torso back)
    const pushZ = _localDir.x;
    const kick = (bn, dx, dy, dz) => {
      const st = flinch[bn];
      if (!st) return;
      st.vx += dx * s; st.vy += dy * s; st.vz += dz * s;
    };
    if (zone === 'head' || zone === 'visor') {
      kick('head', pushX * 8.2, pushZ * 3.8, -pushZ * 2.8);
      kick('neck', pushX * 5.0, pushZ * 2.0, -pushZ * 1.4);
      kick('chest', pushX * 2.6, pushZ * 1.2, 0);
    } else if (zone === 'arm' || zone === 'arm_l' || zone === 'arm_r') {
      const side = zone === 'arm_l' ? 1 : -1;
      kick(zone === 'arm_l' ? 'upper_arm_l' : 'upper_arm_r', pushX * 6.5, side * 3.5, -pushZ * 3.2);
      kick('chest', pushX * 2.4, side * 3.2, -pushZ * 1.2);
      kick('spine', pushX * 1.2, side * 1.5, 0);
    } else if (zone === 'leg' || zone === 'leg_l' || zone === 'leg_r') {
      const side = zone === 'leg_l' ? 'thigh_l' : 'thigh_r';
      kick(side, pushX * 5.5, 0, -pushZ * 1.8);
      kick('hips', pushX * 2.2, (zone === 'leg_l' ? 1 : -1) * 1.8, -pushZ * 1.0);
    } else {
      kick('chest', pushX * 5.8, pushZ * 2.4, -pushZ * 2.0);
      kick('spine', pushX * 3.4, pushZ * 1.2, -pushZ * 1.0);
      kick('head', pushX * 2.8, 0, 0);
    }
  }

  return {
    root, shadow, play, clip: () => name, glow: lit ? 1 : 0,
    applyHitImpulse,
    hasIkLocomotion: () => !!adopted,
    setLocomotion,
    resetLocomotion,
    setLookTarget(target) { lookTarget = target; },
    setDoorReach(active, target = null) { doorTarget = active ? (target ?? doorTarget) : null; doorReach = active ? Math.min(1, doorReach + 0.16) : Math.max(0, doorReach - 0.12); },
    setRagdollDrive(fn) { ragdollFn = fn; if (!fn) ragdollBlend = 0; },
    hasRagdoll: () => !!ragdollFn,
    flinchMagnitude: () => lastFlinchMag,
    update(dt, time) {
      mixer.update(dt);
      const h = Math.min(0.05, Math.max(0, dt));

      // Blend smoothly into world-space foot-planted IK locomotion during patrol/investigate/chase.
      if (adopted && loco) {
        const wantLoco = locoState.active && name !== 'death' && name !== 'down_loop' && !ragdollFn;
        const rate = 1 - Math.exp(-h / 0.16);
        locoWeight += ((wantLoco ? 1 : 0) - locoWeight) * rate;
        if (locoWeight < 0.002 && !wantLoco) locoWeight = 0;
        if (locoWeight > 0.001) {
          const hipsB = getBone('hips');
          for (const b of locoBoneList) locoSnapQ.get(b).copy(b.quaternion);
          if (hipsB) locoSnapHipsPos.copy(hipsB.position);

          const baseStyle = GAIT_STYLES[prefix];
          loco.style.lean = baseStyle.lean + (locoState.chasing ? 0.08 : 0);
          loco.style.cadence = baseStyle.cadence * (locoState.limp ? 0.72 : 1.0);
          const pose = loco.update(h, {
            x: locoState.x, z: locoState.z, yaw: locoState.yaw,
            vx: locoState.vx, vz: locoState.vz,
          });
          // Convert world-space IK pose into root-local space to prevent double translation/rotation.
          locoInvYaw.setFromAxisAngle(up, -locoState.yaw);
          locoLocalPose.position
            .set(pose.position.x - locoState.x, pose.position.y, pose.position.z - locoState.z)
            .applyQuaternion(locoInvYaw);
          for (const k of Object.keys(pose.world)) {
            locoLocalPose.world[k].copy(locoInvYaw).multiply(pose.world[k]);
          }
          adopted.apply(locoLocalPose);
          if (locoWeight < 0.999) {
            for (const b of locoBoneList) b.quaternion.slerpQuaternions(locoSnapQ.get(b), b.quaternion, locoWeight);
            if (hipsB) hipsB.position.lerpVectors(locoSnapHipsPos, hipsB.position, locoWeight);
          }
        }
      }

      const lying = name === 'down_loop' || name === 'death';
      if (lit) this.glow = Math.max(0, this.glow + (lying ? -dt * 0.8 : (1 - this.glow) * dt * 2)); // he goes out when he falls
      if (tapers?.length) {
        const f = this.glow * (0.86 + 0.09 * Math.sin(time * 9.3) + 0.06 * Math.sin(time * 23.1 + 1.3));
        tapers.forEach((t, i) => { t.visible = this.glow > 0.05; t.scale.set(1, f * (1 + 0.12 * Math.sin(time * 14 + i * 2)), 1); });
      }

      feet?.update(h, name, !!ragdollFn);

      // Apply damped procedural hit-flinch springs on top of animated/IK clip.
      let mag = 0;
      for (const bn of flinchBones) {
        const st = flinch[bn];
        if (h > 0) {
          const k = bn === 'head' || bn === 'neck' ? 120 : 95;
          const damp = 14.5;
          st.vx += (-k * st.rx - damp * st.vx) * h;
          st.vy += (-k * st.ry - damp * st.vy) * h;
          st.vz += (-k * st.rz - damp * st.vz) * h;
          st.rx = Math.max(-0.55, Math.min(0.55, st.rx + st.vx * h));
          st.ry = Math.max(-0.55, Math.min(0.55, st.ry + st.vy * h));
          st.rz = Math.max(-0.45, Math.min(0.45, st.rz + st.vz * h));
        }
        const m = Math.abs(st.rx) + Math.abs(st.ry) + Math.abs(st.rz);
        if (m > 0.002) {
          mag += m;
          const b = getBone(bn);
          if (b) {
            _deltaQ.setFromEuler(_e.set(st.rx, st.ry, st.rz, 'YXZ'));
            b.quaternion.multiply(_deltaQ);
          }
        }
      }
      lastFlinchMag = mag;

      // Head & neck look-at tracking toward player/noise (fades out when staggered or downed).
      const wantLook = lookTarget && !lying && !name?.startsWith('stagger') && name !== 'blind_recoil' && name !== 'kneel_loop';
      lookBlend += ((wantLook ? 1 : 0) - lookBlend) * (1 - Math.exp(-h * 7));
      if (lookBlend > 0.01 && lookTarget) {
        const headB = getBone('head');
        const neckB = getBone('neck');
        if (headB) {
          root.updateMatrixWorld(false);
          headB.getWorldPosition(_headPos);
          _invRootQ.copy(root.quaternion).invert();
          _to.set((lookTarget.x ?? lookTarget[0]) - _headPos.x, (lookTarget.y ?? lookTarget[1] ?? _headPos.y) - _headPos.y, (lookTarget.z ?? lookTarget[2]) - _headPos.z);
          if (_to.lengthSq() > 0.04) {
            _to.applyQuaternion(_invRootQ).normalize();
            // What is left to turn after the clip: a bowed head has to come up to look at you.
            _face.copy(faceAxis).applyQuaternion(headB.getWorldQuaternion(_deltaQ)).applyQuaternion(_invRootQ);
            const cy = Math.atan2(_face.x, Math.max(_face.z, 0.05)), cp = -Math.asin(Math.max(-1, Math.min(1, _face.y)));
            const ty = Math.max(-0.96, Math.min(0.96, Math.atan2(_to.x, _to.z))); // ±55° yaw
            const tp = Math.max(-0.44, Math.min(0.44, -Math.asin(Math.max(-0.95, Math.min(0.95, _to.y))))); // ±25° pitch
            // A head has weight: it gathers speed and slows down. A wide turn is quick, a small one creeps.
            const w = 5.5 + 5 * Math.min(1, Math.hypot(ty - lookYaw, tp - lookPitch) / 0.35), d = 1 + w * h, e2 = d * d;
            lookYawV = (lookYawV + w * w * h * (ty - lookYaw)) / e2; lookYaw += lookYawV * h;
            lookPitchV = (lookPitchV + w * w * h * (tp - lookPitch)) / e2; lookPitch += lookPitchV * h;
            const dy = Math.max(-1, Math.min(1, lookYaw - cy)) * lookBlend, dp = Math.max(-1, Math.min(1, lookPitch - cp)) * lookBlend;
            _to.set(Math.cos(root.rotation.y + cy), 0, -Math.sin(root.rotation.y + cy)); // the axis a nod turns about, as he faces now
            if (neckB) turnInBody(neckB, dp * 0.4, dy * 0.4, _to);
            turnInBody(headB, dp * 0.6, dy * 0.6, _to);
          }
        }
      }

      // Subtle door-reach arm pose while opening a closed door.
      if (doorReach > 0.01 && !lying) {
        const ua = getBone('upper_arm_r'), fa = getBone('forearm_r');
        if (ua) { _deltaQ.setFromEuler(_e.set(-0.95 * doorReach, 0.12 * doorReach, -0.15 * doorReach, 'YXZ')); ua.quaternion.multiply(_deltaQ); }
        if (fa) { _deltaQ.setFromEuler(_e.set(-0.45 * doorReach, 0, 0, 'YXZ')); fa.quaternion.multiply(_deltaQ); }
      }

      // Blend smoothly into Rapier physics ragdoll once killed.
      if (ragdollFn) {
        ragdollBlend = Math.min(1, ragdollBlend + h / 0.12);
        ragdollFn(ragdollBlend, getBone);
      }
      if (coat && h > 0) {
        root.updateMatrixWorld(true);
        coat.update(h);
      }

      onUpdate?.(this.glow, time);
    },
    lightAt(out) { (bone('chest') ?? bone('hips') ?? root).getWorldPosition(out); out.y += 0.36; return out; },
    zones() {
      read();
      const cap = (zone, a, b, radius) => ({ zone, center: P[a].clone(), tip: P[b].clone(), radius: radius * girth });
      return [
        ...(extraZones?.(P, root) ?? []),
        { zone: 'head', center: P.head.clone().lerp(P.neck, -0.8), radius: 0.125 * girth },
        cap('torso', 'hips', 'chest', 0.185), { zone: 'torso', center: P.chest.clone(), tip: P.chest.clone().lerp(P.neck, 0.55), radius: 0.15 * girth }, // stops short of the head, which hangs forward
        ...['l', 'r'].flatMap((k) => [cap(`arm_${k}`, `upper_arm_${k}`, `forearm_${k}`, 0.07), cap(`arm_${k}`, `forearm_${k}`, `hand_${k}`, 0.075), cap(`leg_${k}`, `thigh_${k}`, `shin_${k}`, 0.095), cap(`leg_${k}`, `shin_${k}`, `foot_${k}`, 0.08)]),
      ];
    },
    dispose() {
      ragdollFn = null;
      mixer.stopAllAction();
      root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton?.dispose(); });
      dispose?.();
    },
  };
}

/** Bones and skinned mesh of a built-in body, in a group of their own. */
export function assemble(BONES, geometry, materials, name) {
  const bones = {};
  for (const n of NAMES) {
    const b = new THREE.Bone(), [parent, ...p] = BONES[n];
    b.name = n;
    const o = parent ? BONES[parent].slice(1) : [0, 0, 0];
    b.position.set(p[0] - o[0], p[1] - o[1], p[2] - o[2]);
    if (parent) bones[parent].add(b);
    bones[n] = b;
  }
  const mesh = new THREE.SkinnedMesh(geometry, materials);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.add(bones.hips);
  const root = new THREE.Group();
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(NAMES.map((n) => bones[n])));
  return { root, bones, mesh };
}

const glbMergeCache = new WeakMap();

/** A loaded file cloned as an independent animated body sharing geometry and materials, or null. */
export function fromFile(file, prefix, opts = {}) {
  if (!file || !file.animations.length || !file.scene.getObjectByName('head')) return null;
  const { meshName = null, extraZonesFactory = null, onAttach = null, ...wrapOpts } = opts;
  const cloned = cloneSkeleton(file.scene);
  const root = new THREE.Group();
  root.add(cloned);

  // If GLTFLoader split a multi-material mesh into sibling SkinnedMeshes, merge once (cached)
  // into a single multi-material SkinnedMesh named `meshName` so verify/ray checks resolve cleanly.
  const skinned = [];
  let skinnedTarget = null;
  cloned.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  if (skinned.length > 1) {
    let cached = glbMergeCache.get(file);
    if (!cached) {
      const orig = [];
      file.scene.traverse((o) => { if (o.isSkinnedMesh) orig.push(o); });
      const geos = orig.map((m) => m.geometry);
      const merged = mergeGeometries(geos, true);
      if (merged) {
        const refSkel = orig[0].skeleton;
        cached = {
          geo: merged,
          materials: orig.map((m) => m.material),
          jointNames: refSkel.bones.map((b) => b.name),
          inverses: refSkel.boneInverses.map((inv) => inv.clone()),
          parentName: orig[0].parent?.name ?? null,
        };
        glbMergeCache.set(file, cached);
      }
    }
    if (cached) {
      const container = skinned[0].parent;
      for (const m of skinned) m.removeFromParent();
      if (meshName && container && container.name === meshName) container.name = `${meshName}_grp`;
      const combined = new THREE.SkinnedMesh(cached.geo, cached.materials);
      combined.name = meshName ?? skinned[0].name;
      combined.frustumCulled = false;
      root.add(combined);
      root.updateMatrixWorld(true);
      const bones = cached.jointNames.map((n) => cloned.getObjectByName(n));
      combined.bind(new THREE.Skeleton(bones, cached.inverses));
      skinnedTarget = combined;
    } else {
      for (const m of skinned) m.frustumCulled = false;
      skinnedTarget = skinned[0];
    }
  } else if (skinned.length === 1) {
    if (meshName) {
      if (skinned[0].parent?.name === meshName) skinned[0].parent.name = `${meshName}_grp`;
      skinned[0].name = meshName;
    }
    skinned[0].frustumCulled = false;
    skinnedTarget = skinned[0];
  }

  const bone = (n) => root.getObjectByName(n);
  if (extraZonesFactory) wrapOpts.extraZones = extraZonesFactory(bone);
  const hook = onAttach ? onAttach({ root, bone }) : null;
  if (hook?.onUpdate) wrapOpts.onUpdate = hook.onUpdate;
  if (hook?.dispose) wrapOpts.dispose = hook.dispose;
  const wrapped = wrap({ root, bone, animations: Object.fromEntries(file.animations.map((c) => [c.name, c])), prefix, ...wrapOpts });
  if (skinnedTarget) wrapped.shadow.mesh = skinnedTarget;
  if (hook?.writeFlames) wrapped.writeFlames = hook.writeFlames(wrapped);
  return wrapped;
}
