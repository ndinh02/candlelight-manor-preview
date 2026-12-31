import * as THREE from 'three';

/**
 * Real-time world-space XPBD cloth simulation for a multi-chain frock coat skirt.
 * Drives `coat_<c>_<j>` bone chains (any number of chains and joints) with heavy
 * wax-soaked wool dynamics, capsule collision against pelvis/thighs/shins, a floor
 * plane at y = 0, and shortest-arc + parent-twist bone fitting. Zero per-frame
 * allocations; intended to run after all clips, IK, and ragdoll pose updates.
 */

const FIXED_DT = 1 / 120;
const MAX_SUBSTEPS = 6;
const SOLVER_ITERS = 4;
const GRAVITY = -9.81;
const FLOOR_Y = 0.008;
const TELEPORT_SQ = 0.6 * 0.6;
const SLIT_TOP_Y = 0.80;

// Heavy wax-soaked wool tuning: strong internal damping, light air drag, soft hem bend.
const DAMP_INTERNAL = 5.4;
const DAMP_AIR = 1.5;
const DAMP_SEG = 2.6;
const FLOOR_FRICTION = 18.0;
const K_BEND_WAIST = 42.0;
const K_BEND_HEM = 2.6;
const SIDE_STRETCH_ALPHA = 2e-6;
const SIDE_COLLAPSE_RATIO = 0.25;
const SIDE_COLLAPSE_ALPHA = 2e-4;
const MAX_PARTICLE_SPEED = 6.5;
const MAX_SPEED_SQ = MAX_PARTICLE_SPEED * MAX_PARTICLE_SPEED;

// Precomputed per-substep constants for FIXED_DT = 1/120.
const INV_FIXED_DT = 1 / FIXED_DT;
const SIDE_STRETCH_TILDE = SIDE_STRETCH_ALPHA / (FIXED_DT * FIXED_DT);
const SIDE_COLLAPSE_TILDE = SIDE_COLLAPSE_ALPHA / (FIXED_DT * FIXED_DT);
const DAMP_INT_MUL = Math.exp(-DAMP_INTERNAL * FIXED_DT);
const DAMP_AIR_MUL = Math.exp(-DAMP_AIR * FIXED_DT);
const FLOOR_FRIC_MUL = Math.exp(-FLOOR_FRICTION * FIXED_DT);
const SEG_DAMP_FAC = Math.min(0.35, DAMP_SEG * FIXED_DT);

const LEG_SIDE_M = 0.085; // a little more than the radius of a thigh

const COAT_RE = /^coat_(\d+)_(\d+)$/;

/** Shortest distance from point P to segment AB, written into nothing (returns distance). */
function pointSegDist(px, py, pz, ax, ay, az, bx, by, bz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-10) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const dx = px - (ax + abx * t);
  const dy = py - (ay + aby * t);
  const dz = pz - (az + abz * t);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Transforms local point (lx, ly, lz) by a Three.js Matrix4 elements array into out[off..off+2]. */
function mulMat4Point(e, lx, ly, lz, out, off) {
  out[off] = e[0] * lx + e[4] * ly + e[8] * lz + e[12];
  out[off + 1] = e[1] * lx + e[5] * ly + e[9] * lz + e[13];
  out[off + 2] = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
}

/** Discovers `coat_<c>_<j>` bones under `root`, sorted by chain c then joint j. */
function findCoatChains(root, bone) {
  const byChain = new Map();
  root.traverse((obj) => {
    const m = COAT_RE.exec(obj.name);
    if (!m) return;
    const c = Number(m[1]);
    const j = Number(m[2]);
    let list = byChain.get(c);
    if (!list) { list = []; byChain.set(c, list); }
    list.push({ j, bone: bone ? (bone(obj.name) ?? obj) : obj });
  });
  if (byChain.size === 0) return [];
  const chainKeys = [...byChain.keys()].sort((a, b) => a - b);
  return chainKeys.map((c) => {
    const items = byChain.get(c).sort((a, b) => a.j - b.j);
    return items.map((it) => it.bone);
  }).filter((bones) => bones.length >= 1);
}

/**
 * Creates a coat cloth simulation bound to `root` and `bone(name)`, or returns null
 * if no `coat_<c>_<j>` bones are present.
 */
export function createCoatSim({ root, bone } = {}) {
  if (!root) return null;
  const getBone = typeof bone === 'function' ? bone : (n) => root.getObjectByName(n);
  const rawChains = findCoatChains(root, getBone);
  if (rawChains.length === 0) return null;

  root.updateMatrixWorld(true);

  const hipsBone = getBone('hips') ?? rawChains[0][0].parent ?? root;
  const thighL = getBone('thigh_l');
  const shinL = getBone('shin_l');
  const footL = getBone('foot_l');
  const thighR = getBone('thigh_r');
  const shinR = getBone('shin_r');
  const footR = getBone('foot_r');

  const invRootMat = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const invParentMat = new THREE.Matrix4();
  const invBoneMat = new THREE.Matrix4();
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const tmpV3 = new THREE.Vector3();

  // Build chain metadata and count total particles (each chain has bones.length + 1 particles, including virtual tip).
  const chains = [];
  let totalParticles = 0;
  let totalBones = 0;

  for (let c = 0; c < rawChains.length; c++) {
    const bones = rawChains[c];
    const parent = bones[0].parent ?? hipsBone;
    const count = bones.length + 1; // joints 0..J-1 plus tip J
    chains.push({
      bones,
      parent,
      count,
      offset: totalParticles,
      bindLocalQ: bones.map((b) => b.quaternion.clone()),
      bindDirInParent: bones.map(() => new THREE.Vector3()),
      bindInParent: new Float32Array(count * 3),
      bindInRoot: new Float32Array(count * 3),
      segLen: new Float32Array(bones.length),
    });
    totalParticles += count;
    totalBones += bones.length;
  }

  // Flat particle buffers (zero allocation per frame).
  const pos = new Float32Array(totalParticles * 3);
  const prevPos = new Float32Array(totalParticles * 3);
  const vel = new Float32Array(totalParticles * 3);
  const pinPrev = new Float32Array(chains.length * 3);
  const pinCurr = new Float32Array(chains.length * 3);
  const targetPrev = new Float32Array(totalParticles * 3);
  const targetCurr = new Float32Array(totalParticles * 3);
  const invMass = new Float32Array(totalParticles);
  const bendK = new Float32Array(totalParticles);
  const onFloor = new Uint8Array(totalParticles);

  // Capture bind pose in parent space, root space, and bone-local rest directions.
  for (let c = 0; c < chains.length; c++) {
    const ch = chains[c];
    const { bones, parent, count, offset } = ch;
    invParentMat.copy(parent.matrixWorld).invert();

    for (let j = 0; j < bones.length; j++) {
      const m = bones[j].matrixWorld.elements;
      const wx = m[12], wy = m[13], wz = m[14];
      const pi = (offset + j) * 3;
      pos[pi] = wx; pos[pi + 1] = wy; pos[pi + 2] = wz;

      tmpV.set(wx, wy, wz).applyMatrix4(invParentMat);
      ch.bindInParent[j * 3] = tmpV.x;
      ch.bindInParent[j * 3 + 1] = tmpV.y;
      ch.bindInParent[j * 3 + 2] = tmpV.z;

      tmpV.set(wx, wy, wz).applyMatrix4(invRootMat);
      ch.bindInRoot[j * 3] = tmpV.x;
      ch.bindInRoot[j * 3 + 1] = tmpV.y;
      ch.bindInRoot[j * 3 + 2] = tmpV.z;
    }

    // Virtual tip particle: extend the last segment (clamped to avoid starting underground on short rigs).
    const lastIdx = bones.length - 1;
    const lastOff = (offset + lastIdx) * 3;
    const tipOff = (offset + bones.length) * 3;
    let dx = 0, dy = -0.15, dz = 0;
    if (bones.length >= 2) {
      const prevOff = (offset + lastIdx - 1) * 3;
      dx = pos[lastOff] - pos[prevOff];
      dy = pos[lastOff + 1] - pos[prevOff + 1];
      dz = pos[lastOff + 2] - pos[prevOff + 2];
      const len = Math.hypot(dx, dy, dz);
      if (len > 1e-5) {
        const tipLen = Math.min(len, 0.18);
        const s = tipLen / len;
        dx *= s; dy *= s; dz *= s;
      } else {
        dx = 0; dy = -0.15; dz = 0;
      }
    }
    let tipWx = pos[lastOff] + dx;
    let tipWy = pos[lastOff + 1] + dy;
    let tipWz = pos[lastOff + 2] + dz;

    // Keep bind tip safely above root floor y = 0.04 if a 2-joint rig extends too far.
    tmpV.set(tipWx, tipWy, tipWz).applyMatrix4(invRootMat);
    if (tmpV.y < 0.04) {
      tmpV2.set(pos[lastOff], pos[lastOff + 1], pos[lastOff + 2]).applyMatrix4(invRootMat);
      const drop = tmpV2.y - tmpV.y;
      if (drop > 1e-4) {
        const frac = Math.max(0.2, (tmpV2.y - 0.04) / drop);
        tipWx = pos[lastOff] + dx * frac;
        tipWy = pos[lastOff + 1] + dy * frac;
        tipWz = pos[lastOff + 2] + dz * frac;
      }
    }
    pos[tipOff] = tipWx; pos[tipOff + 1] = tipWy; pos[tipOff + 2] = tipWz;

    tmpV.set(tipWx, tipWy, tipWz).applyMatrix4(invParentMat);
    ch.bindInParent[bones.length * 3] = tmpV.x;
    ch.bindInParent[bones.length * 3 + 1] = tmpV.y;
    ch.bindInParent[bones.length * 3 + 2] = tmpV.z;

    tmpV.set(tipWx, tipWy, tipWz).applyMatrix4(invRootMat);
    ch.bindInRoot[bones.length * 3] = tmpV.x;
    ch.bindInRoot[bones.length * 3 + 1] = tmpV.y;
    ch.bindInRoot[bones.length * 3 + 2] = tmpV.z;

    // Segment rest lengths, inverse masses, tapered bend stiffness, and bind directions in each bone's parent frame.
    const freeCount = Math.max(1, count - 1);
    for (let j = 0; j < count; j++) {
      const idx = offset + j;
      if (j === 0) {
        invMass[idx] = 0;
        bendK[idx] = 0;
      } else {
        invMass[idx] = 1;
        const u = freeCount > 1 ? (j - 1) / (freeCount - 1) : 1;
        bendK[idx] = K_BEND_WAIST * Math.pow(K_BEND_HEM / K_BEND_WAIST, u);
      }
    }

    for (let j = 0; j < bones.length; j++) {
      const a = (offset + j) * 3;
      const b = (offset + j + 1) * 3;
      ch.segLen[j] = Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]) || 0.1;

      // Rest direction from bone j to bone j+1 expressed in bone j's parent local space.
      const boneParent = bones[j].parent ?? parent;
      invBoneMat.copy(boneParent.matrixWorld).invert();
      tmpV.set(pos[a], pos[a + 1], pos[a + 2]).applyMatrix4(invBoneMat);
      tmpV2.set(pos[b], pos[b + 1], pos[b + 2]).applyMatrix4(invBoneMat);
      ch.bindDirInParent[j].subVectors(tmpV2, tmpV);
      if (ch.bindDirInParent[j].lengthSq() > 1e-10) ch.bindDirInParent[j].normalize();
      else ch.bindDirInParent[j].set(0, -1, 0);
    }
  }

  // Build sideways neighbor links between adjacent chains (c, c+1).
  // No link wraps from last chain back to 0 (front opening), and back centerline pair skips below SLIT_TOP_Y.
  const sideA = [];
  const sideB = [];
  const sideRest = [];
  for (let c = 0; c < chains.length - 1; c++) {
    const chA = chains[c];
    const chB = chains[c + 1];
    const ax0 = chA.bindInRoot[0], az0 = chA.bindInRoot[2];
    const bx0 = chB.bindInRoot[0], bz0 = chB.bindInRoot[2];
    const isBackSeam = (ax0 * bx0 <= 1e-6) && ((az0 + bz0) < 0);

    const n = Math.min(chA.count, chB.count);
    for (let j = 1; j < n; j++) {
      if (isBackSeam) {
        const avgY = 0.5 * (chA.bindInRoot[j * 3 + 1] + chB.bindInRoot[j * 3 + 1]);
        if (avgY < SLIT_TOP_Y) continue;
      }
      const ia = chA.offset + j;
      const ib = chB.offset + j;
      const d = Math.hypot(
        pos[ib * 3] - pos[ia * 3],
        pos[ib * 3 + 1] - pos[ia * 3 + 1],
        pos[ib * 3 + 2] - pos[ia * 3 + 2],
      );
      if (d > 1e-4) {
        sideA.push(ia);
        sideB.push(ib);
        sideRest.push(d);
      }
    }
  }
  const sideCount = sideA.length;
  const sideIdxA = new Uint16Array(sideA);
  const sideIdxB = new Uint16Array(sideB);
  const sideLen = new Float32Array(sideRest);

  // Build capsule colliders: pelvis, left/right thighs, left/right shins.
  // Each capsule has mode: 0 = two local points on one bone (pelvis), 1 = two bones with lerp trim (thigh/shin),
  // 2 = one bone plus local offset (shin without foot).
  const capsules = [];
  invParentMat.copy(hipsBone.matrixWorld).invert();

  // Pelvis capsule spans between left and right hip sockets below the waist seam (hips/glutes).
  const pelvA = new THREE.Vector3(-0.06, -0.065, 0);
  const pelvB = new THREE.Vector3(0.06, -0.065, 0);
  if (thighL && thighR) {
    const ml = thighL.matrixWorld.elements;
    const mr = thighR.matrixWorld.elements;
    tmpV.set(ml[12], ml[13], ml[14]).applyMatrix4(invParentMat);
    tmpV2.set(mr[12], mr[13], mr[14]).applyMatrix4(invParentMat);
    pelvA.copy(tmpV).multiplyScalar(0.70);
    pelvB.copy(tmpV2).multiplyScalar(0.70);
    pelvA.y -= 0.055;
    pelvB.y -= 0.055;
  }
  capsules.push({
    mode: 0,
    boneA: hipsBone,
    boneB: null,
    localA: [pelvA.x, pelvA.y, pelvA.z],
    localB: [pelvB.x, pelvB.y, pelvB.z],
    trimA: 0,
    radius: 0.088,
  });

  const addLimbCapsule = (bA, bB, trimA, radius, fallbackLen) => {
    if (!bA) return;
    if (bB) {
      capsules.push({ mode: 1, boneA: bA, boneB: bB, localA: null, localB: null, trimA, radius });
    } else {
      // Extrapolate downward in bA local space when child bone (e.g. foot) is absent.
      invBoneMat.copy(bA.matrixWorld).invert();
      const m = bA.matrixWorld.elements;
      tmpV.set(m[12], m[13] - fallbackLen, m[14]).applyMatrix4(invBoneMat);
      capsules.push({ mode: 2, boneA: bA, boneB: null, localA: [0, 0, 0], localB: [tmpV.x, tmpV.y, tmpV.z], trimA: 0, radius });
    }
  };
  addLimbCapsule(thighL, shinL, 0.08, 0.082, 0.42);
  addLimbCapsule(thighR, shinR, 0.08, 0.082, 0.42);
  addLimbCapsule(shinL, footL, 0.0, 0.062, 0.40);
  addLimbCapsule(shinR, footR, 0.0, 0.062, 0.40);

  const capCount = capsules.length;
  const capAPrev = new Float32Array(capCount * 3);
  const capBPrev = new Float32Array(capCount * 3);
  const capACurr = new Float32Array(capCount * 3);
  const capBCurr = new Float32Array(capCount * 3);
  const capAX = new Float32Array(capCount * 3);
  const capBX = new Float32Array(capCount * 3);
  const capR = new Float32Array(capCount);

  function sampleCapsules(outA, outB) {
    for (let k = 0; k < capCount; k++) {
      const cap = capsules[k];
      const o = k * 3;
      const eA = cap.boneA.matrixWorld.elements;
      if (cap.mode === 0) {
        mulMat4Point(eA, cap.localA[0], cap.localA[1], cap.localA[2], outA, o);
        mulMat4Point(eA, cap.localB[0], cap.localB[1], cap.localB[2], outB, o);
      } else if (cap.mode === 1) {
        const eB = cap.boneB.matrixWorld.elements;
        const ax = eA[12], ay = eA[13], az = eA[14];
        const bx = eB[12], by = eB[13], bz = eB[14];
        const t = cap.trimA;
        outA[o] = ax + (bx - ax) * t;
        outA[o + 1] = ay + (by - ay) * t;
        outA[o + 2] = az + (bz - az) * t;
        outB[o] = bx;
        outB[o + 1] = by;
        outB[o + 2] = bz;
      } else {
        outA[o] = eA[12]; outA[o + 1] = eA[13]; outA[o + 2] = eA[14];
        mulMat4Point(eA, cap.localB[0], cap.localB[1], cap.localB[2], outB, o);
      }
    }
  }

  // Fit capsule radii so no free coat particle starts inside a capsule in bind pose.
  sampleCapsules(capACurr, capBCurr);
  for (let k = 0; k < capCount; k++) {
    const o = k * 3;
    let minD = Infinity;
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c];
      for (let j = 1; j < ch.count; j++) {
        const pi = (ch.offset + j) * 3;
        const d = pointSegDist(
          pos[pi], pos[pi + 1], pos[pi + 2],
          capACurr[o], capACurr[o + 1], capACurr[o + 2],
          capBCurr[o], capBCurr[o + 1], capBCurr[o + 2],
        );
        if (d < minD) minD = d;
      }
    }
    const targetR = capsules[k].radius;
    capR[k] = minD < targetR + 0.004 ? Math.max(0.04, Math.min(targetR, minD - 0.004)) : targetR;
  }

  // Front panels stay in front of their own leg, tails behind it and side panels outside it. Cloth is wider than its chains, so without
  // this a panel slips through between the thighs when he lies on his face. Per chain: a plane along the thigh, before and now.
  const legSide = chains.map((ch) => {
    const x = ch.bindInRoot[0], z = ch.bindInRoot[2], left = x > 0;
    const thigh = left ? thighL : thighR, shin = left ? shinL : shinR;
    if (!thigh || !shin) return null;
    const across = Math.abs(z) > 0.7 * Math.hypot(x, z);
    return { thigh, shin, across, sign: (across ? z : x) > 0 ? 1 : -1, keep: new Float32Array(ch.count), now: new Float32Array(6), was: new Float32Array(6), at: new Float32Array(6) };
  });
  /** Unit normal and a point of each plane, into `l.now`. */
  function sampleLegSides() {
    const h = hipsBone.matrixWorld.elements;
    for (const l of legSide) {
      if (!l) continue;
      const a = l.thigh.matrixWorld.elements, b = l.shin.matrixWorld.elements, o = l.now;
      const dx = b[12] - a[12], dy = b[13] - a[13], dz = b[14] - a[14];
      let nx = dy * h[2] - dz * h[1], ny = dz * h[0] - dx * h[2], nz = dx * h[1] - dy * h[0]; // down the leg x his left = forward
      if (!l.across) { // forward x down the leg = his left
        const fx = nx, fy = ny, fz = nz;
        nx = dy * fz - dz * fy; ny = dz * fx - dx * fz; nz = dx * fy - dy * fx;
        nx = -nx; ny = -ny; nz = -nz;
      }
      const k = l.sign / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      o[0] = nx * k; o[1] = ny * k; o[2] = nz * k; o[3] = a[12]; o[4] = a[13]; o[5] = a[14];
    }
  }
  sampleLegSides();
  legSide.forEach((l, c) => {
    if (!l) return;
    l.was.set(l.now);
    for (let j = 1; j < chains[c].count; j++) {
      const i = (chains[c].offset + j) * 3, n = l.now;
      l.keep[j] = Math.min(LEG_SIDE_M, (pos[i] - n[3]) * n[0] + (pos[i + 1] - n[4]) * n[1] + (pos[i + 2] - n[5]) * n[2] - 0.01);
    }
  });

  // Scratch state (pre-allocated once).
  const hipsPosPrev = new Float32Array(3);
  const hipsPosCurr = new Float32Array(3);
  const hipsUpPrev = new Float32Array(3);
  const hipsUpCurr = new Float32Array(3);
  const _qParent = new THREE.Quaternion();
  const _qRootParent = new THREE.Quaternion();
  const _qInvParent = new THREE.Quaternion();
  const _qSwing = new THREE.Quaternion();
  const _tmpP = new THREE.Vector3();
  const _tmpS = new THREE.Vector3();
  const _dirWorld = new THREE.Vector3();
  const _dirInParent = new THREE.Vector3();

  let accum = 0;
  let lastSubsteps = 0;
  let resets = 0;

  function sampleHips(outPos, outUp) {
    const e = hipsBone.matrixWorld.elements;
    outPos[0] = e[12]; outPos[1] = e[13]; outPos[2] = e[14];
    const ux = e[4], uy = e[5], uz = e[6];
    const ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
    outUp[0] = ux / ul; outUp[1] = uy / ul; outUp[2] = uz / ul;
  }

  function sampleTargets(outPin, outTarget) {
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c];
      const e = ch.parent.matrixWorld.elements;
      const bp = ch.bindInParent;
      mulMat4Point(e, bp[0], bp[1], bp[2], outPin, c * 3);
      for (let j = 0; j < ch.count; j++) {
        mulMat4Point(e, bp[j * 3], bp[j * 3 + 1], bp[j * 3 + 2], outTarget, (ch.offset + j) * 3);
      }
    }
  }

  /** Converts current particle positions back into local bone quaternions (shortest arc + parent twist). */
  function applyToBones() {
    const hux = hipsUpCurr[0], huy = hipsUpCurr[1], huz = hipsUpCurr[2];
    const hx = hipsPosCurr[0], hz = hipsPosCurr[2];
    let lastParent = null;
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c];
      const { bones, parent, offset, bindLocalQ, bindDirInParent, segLen } = ch;
      if (parent !== lastParent) {
        parent.matrixWorld.decompose(_tmpP, _qRootParent, _tmpS);
        lastParent = parent;
      }
      _qParent.copy(_qRootParent);

      const px0 = pos[offset * 3];
      const py0 = pos[offset * 3 + 1];
      const pz0 = pos[offset * 3 + 2];
      let bx = px0, by = py0, bz = pz0;

      for (let j = 0; j < bones.length; j++) {
        const nextOff = (offset + j + 1) * 3;
        const sl = segLen[j];
        let dx = pos[nextOff] - bx;
        let dy = pos[nextOff + 1] - by;
        let dz = pos[nextOff + 2] - bz;
        let len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 1e-5) {
          const curOff = (offset + j) * 3;
          dx = pos[nextOff] - pos[curOff];
          dy = pos[nextOff + 1] - pos[curOff + 1];
          dz = pos[nextOff + 2] - pos[curOff + 2];
          len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        }
        if (len > 1e-5) {
          const invL = 1 / len;
          let ux = dx * invL, uy = dy * invL, uz = dz * invL;

          // Keep child bone strictly below waist plane along hips-up axis.
          const curProj = (bx - px0) * hux + (by - py0) * huy + (bz - pz0) * huz;
          const uDotH = ux * hux + uy * huy + uz * huz;
          if (curProj + uDotH * sl > 0) {
            const maxU = Math.max(-1, Math.min(1, -curProj / sl));
            const tangNeed = Math.sqrt(Math.max(0, 1 - maxU * maxU));
            const tx = ux - hux * uDotH;
            const ty = uy - huy * uDotH;
            const tz = uz - huz * uDotH;
            const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
            if (tl > 1e-5) {
              const ts = tangNeed / tl;
              ux = tx * ts + hux * maxU;
              uy = ty * ts + huy * maxU;
              uz = tz * ts + huz * maxU;
            } else {
              ux = hux * maxU; uy = huy * maxU; uz = huz * maxU;
            }
          }

          // Keep child bone strictly above the floor y = FLOOR_Y even when a segment slightly compresses.
          if (by + uy * sl < FLOOR_Y) {
            const minUy = Math.max(-1, Math.min(1, (FLOOR_Y - by) / sl));
            const horizNeed = Math.sqrt(Math.max(0, 1 - minUy * minUy));
            const hlen = Math.sqrt(ux * ux + uz * uz);
            if (hlen > 1e-5) {
              const hs = horizNeed / hlen;
              ux *= hs; uz *= hs;
            } else {
              const rx = bx - hx, rz = bz - hz;
              const rl = Math.sqrt(rx * rx + rz * rz);
              if (rl > 1e-5) { ux = (rx / rl) * horizNeed; uz = (rz / rl) * horizNeed; }
              else { ux = horizNeed; uz = 0; }
            }
            uy = minUy;
          }

          _dirWorld.set(ux, uy, uz);
          _qInvParent.copy(_qParent).invert();
          _dirInParent.copy(_dirWorld).applyQuaternion(_qInvParent);
          _qSwing.setFromUnitVectors(bindDirInParent[j], _dirInParent);
          bones[j].quaternion.multiplyQuaternions(_qSwing, bindLocalQ[j]);
          bx += ux * sl;
          by += uy * sl;
          bz += uz * sl;
        } else {
          bones[j].quaternion.copy(bindLocalQ[j]);
        }
        _qParent.multiply(bones[j].quaternion).normalize();
        bones[j].updateMatrix();
        bones[j].matrixWorld.multiplyMatrices(bones[j].parent.matrixWorld, bones[j].matrix);
      }
    }
  }

  /** Snaps all particles to the current animated bind pose and zeroes velocities. */
  function reset() {
    root.updateMatrixWorld(false);
    sampleHips(hipsPosCurr, hipsUpCurr);
    hipsPosPrev.set(hipsPosCurr);
    hipsUpPrev.set(hipsUpCurr);
    sampleTargets(pinCurr, targetCurr);
    pinPrev.set(pinCurr);
    targetPrev.set(targetCurr);
    sampleCapsules(capACurr, capBCurr);
    sampleLegSides();
    capAPrev.set(capACurr);
    capBPrev.set(capBCurr);
    for (const l of legSide) l?.was.set(l.now);

    pos.set(targetCurr);
    prevPos.set(targetCurr);
    vel.fill(0);
    onFloor.fill(0);
    accum = 0;
    lastSubsteps = 0;
    resets++;

    // Restore exact bind rotations and update coat bone matrices.
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c];
      for (let j = 0; j < ch.bones.length; j++) {
        ch.bones[j].quaternion.copy(ch.bindLocalQ[j]);
        ch.bones[j].updateMatrix();
        ch.bones[j].matrixWorld.multiplyMatrices(ch.bones[j].parent.matrixWorld, ch.bones[j].matrix);
      }
    }
  }

  /** Runs a single fixed-timestep XPBD substep at interpolation fraction alpha in (0, 1]. */
  function step(alpha, hipsVx, hipsVy, hipsVz) {
    const h = FIXED_DT;

    // Interpolate hips up axis and capsule endpoints for this substep.
    let hux = hipsUpPrev[0] + (hipsUpCurr[0] - hipsUpPrev[0]) * alpha;
    let huy = hipsUpPrev[1] + (hipsUpCurr[1] - hipsUpPrev[1]) * alpha;
    let huz = hipsUpPrev[2] + (hipsUpCurr[2] - hipsUpPrev[2]) * alpha;
    const hul = Math.sqrt(hux * hux + huy * huy + huz * huz) || 1;
    hux /= hul; huy /= hul; huz /= hul;

    for (let k = 0; k < capCount; k++) {
      const o = k * 3;
      capAX[o] = capAPrev[o] + (capACurr[o] - capAPrev[o]) * alpha;
      capAX[o + 1] = capAPrev[o + 1] + (capACurr[o + 1] - capAPrev[o + 1]) * alpha;
      capAX[o + 2] = capAPrev[o + 2] + (capACurr[o + 2] - capAPrev[o + 2]) * alpha;
      capBX[o] = capBPrev[o] + (capBCurr[o] - capBPrev[o]) * alpha;
      capBX[o + 1] = capBPrev[o + 1] + (capBCurr[o + 1] - capBPrev[o + 1]) * alpha;
      capBX[o + 2] = capBPrev[o + 2] + (capBCurr[o + 2] - capBPrev[o + 2]) * alpha;
    }

    for (const l of legSide) if (l) for (let i = 0; i < 6; i++) l.at[i] = l.was[i] + (l.now[i] - l.was[i]) * alpha;

    // 1. Predict particle positions under gravity and weak bind-shape bending spring.
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c];
      const po = c * 3;
      const p0 = ch.offset * 3;
      const px0 = pinPrev[po] + (pinCurr[po] - pinPrev[po]) * alpha;
      const py0 = pinPrev[po + 1] + (pinCurr[po + 1] - pinPrev[po + 1]) * alpha;
      const pz0 = pinPrev[po + 2] + (pinCurr[po + 2] - pinPrev[po + 2]) * alpha;
      prevPos[p0] = pos[p0]; prevPos[p0 + 1] = pos[p0 + 1]; prevPos[p0 + 2] = pos[p0 + 2];
      pos[p0] = px0; pos[p0 + 1] = py0; pos[p0 + 2] = pz0;

      for (let j = 1; j < ch.count; j++) {
        const idx = ch.offset + j;
        const i3 = idx * 3;
        const px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
        prevPos[i3] = px; prevPos[i3 + 1] = py; prevPos[i3 + 2] = pz;

        const tx = targetPrev[i3] + (targetCurr[i3] - targetPrev[i3]) * alpha;
        const ty = targetPrev[i3 + 1] + (targetCurr[i3 + 1] - targetPrev[i3 + 1]) * alpha;
        const tz = targetPrev[i3 + 2] + (targetCurr[i3 + 2] - targetPrev[i3 + 2]) * alpha;
        const kb = bendK[idx];

        const vx = vel[i3] + (tx - px) * kb * h;
        const vy = vel[i3 + 1] + (GRAVITY + (ty - py) * kb) * h;
        const vz = vel[i3 + 2] + (tz - pz) * kb * h;
        vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;

        pos[i3] = px + vx * h;
        pos[i3 + 1] = py + vy * h;
        pos[i3 + 2] = pz + vz * h;
        onFloor[idx] = 0;
      }
    }

    // 2. Constraint projection loop.
    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      // 2a. Segment length along each chain (hard constraint).
      for (let c = 0; c < chains.length; c++) {
        const ch = chains[c];
        const segLen = ch.segLen;
        for (let j = 0; j < ch.bones.length; j++) {
          const ia = ch.offset + j;
          const ib = ia + 1;
          const a3 = ia * 3, b3 = ib * 3;
          const dx = pos[b3] - pos[a3];
          const dy = pos[b3 + 1] - pos[a3 + 1];
          const dz = pos[b3 + 2] - pos[a3 + 2];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d > 1e-6) {
            const wA = invMass[ia];
            const wB = invMass[ib];
            const corr = (d - segLen[j]) / (d * (wA + wB));
            if (wA > 0) {
              const sA = corr * wA;
              pos[a3] += dx * sA; pos[a3 + 1] += dy * sA; pos[a3 + 2] += dz * sA;
            }
            const sB = corr * wB;
            pos[b3] -= dx * sB; pos[b3 + 1] -= dy * sB; pos[b3 + 2] -= dz * sB;
          }
        }
      }

      // 2b. Sideways neighbor distance (limits stretch, allows folding; open at front and back slit).
      for (let s = 0; s < sideCount; s++) {
        const a3 = sideIdxA[s] * 3;
        const b3 = sideIdxB[s] * 3;
        const rest = sideLen[s];
        const dx = pos[b3] - pos[a3];
        const dy = pos[b3 + 1] - pos[a3 + 1];
        const dz = pos[b3 + 2] - pos[a3 + 2];
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq > rest * rest) {
          const d = Math.sqrt(dSq);
          const corr = (d - rest) / (d * (2 + SIDE_STRETCH_TILDE));
          pos[a3] += dx * corr; pos[a3 + 1] += dy * corr; pos[a3 + 2] += dz * corr;
          pos[b3] -= dx * corr; pos[b3 + 1] -= dy * corr; pos[b3 + 2] -= dz * corr;
        } else {
          const minR = rest * SIDE_COLLAPSE_RATIO;
          if (dSq > 1e-12 && dSq < minR * minR) {
            const d = Math.sqrt(dSq);
            const corr = (d - minR) / (d * (2 + SIDE_COLLAPSE_TILDE));
            pos[a3] += dx * corr; pos[a3 + 1] += dy * corr; pos[a3 + 2] += dz * corr;
            pos[b3] -= dx * corr; pos[b3 + 1] -= dy * corr; pos[b3 + 2] -= dz * corr;
          }
        }
      }

      // 2c. Waist flip clamp: keep skirt below waist plane along hips-up axis so it never inverts.
      for (let c = 0; c < chains.length; c++) {
        const ch = chains[c];
        const p0 = ch.offset * 3;
        const px0 = pos[p0], py0 = pos[p0 + 1], pz0 = pos[p0 + 2];
        for (let j = 1; j < ch.count; j++) {
          const i3 = (ch.offset + j) * 3;
          const rx = pos[i3] - px0;
          const ry = pos[i3 + 1] - py0;
          const rz = pos[i3 + 2] - pz0;
          const proj = rx * hux + ry * huy + rz * huz;
          const limit = -0.01;
          if (proj > limit) {
            const push = proj - limit;
            pos[i3] -= hux * push;
            pos[i3 + 1] -= huy * push;
            pos[i3 + 2] -= huz * push;
          }
        }
      }

      // 2c'. Panels stay on their own side of the leg.
      for (let c = 0; c < chains.length; c++) {
        const l = legSide[c];
        if (!l) continue;
        const n = l.at;
        for (let j = 1; j < chains[c].count; j++) {
          const i3 = (chains[c].offset + j) * 3;
          const under = l.keep[j] - ((pos[i3] - n[3]) * n[0] + (pos[i3 + 1] - n[4]) * n[1] + (pos[i3 + 2] - n[5]) * n[2]);
          if (under > 0) { pos[i3] += n[0] * under; pos[i3 + 1] += n[1] * under; pos[i3 + 2] += n[2] * under; }
        }
      }

      // 2d. Capsule collisions (pelvis, thighs, shins) and hard floor plane at y = 0.
      for (let c = 0; c < chains.length; c++) {
        const ch = chains[c];
        for (let j = 1; j < ch.count; j++) {
          const i3 = (ch.offset + j) * 3;
          let px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
          for (let k = 0; k < capCount; k++) {
            const o = k * 3;
            const ax = capAX[o], ay = capAX[o + 1], az = capAX[o + 2];
            const abx = capBX[o] - ax, aby = capBX[o + 1] - ay, abz = capBX[o + 2] - az;
            const lenSq = abx * abx + aby * aby + abz * abz;
            let t = 0;
            if (lenSq > 1e-10) {
              t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
              if (t < 0) t = 0;
              else if (t > 1) t = 1;
            }
            const dx = px - (ax + abx * t);
            const dy = py - (ay + aby * t);
            const dz = pz - (az + abz * t);
            const dSq = dx * dx + dy * dy + dz * dz;
            const r = capR[k];
            if (dSq < r * r) {
              if (dSq > 1e-10) {
                const d = Math.sqrt(dSq);
                const push = (r - d) / d;
                px += dx * push;
                py += dy * push;
                pz += dz * push;
              } else {
                px += r;
              }
            }
          }
          if (py < FLOOR_Y) {
            py = FLOOR_Y;
            onFloor[ch.offset + j] = 1;
          }
          pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
        }
      }
    }

    // 3. Derive velocities from position deltas and apply heavy wool damping + floor friction.
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c];
      for (let j = 1; j < ch.count; j++) {
        const idx = ch.offset + j;
        const i3 = idx * 3;
        let vx = (pos[i3] - prevPos[i3]) * INV_FIXED_DT;
        let vy = (pos[i3 + 1] - prevPos[i3 + 1]) * INV_FIXED_DT;
        let vz = (pos[i3 + 2] - prevPos[i3 + 2]) * INV_FIXED_DT;

        // Damp velocity relative to hips (internal fabric stiffness) plus light world air drag.
        vx = (hipsVx + (vx - hipsVx) * DAMP_INT_MUL) * DAMP_AIR_MUL;
        vy = (hipsVy + (vy - hipsVy) * DAMP_INT_MUL) * DAMP_AIR_MUL;
        vz = (hipsVz + (vz - hipsVz) * DAMP_INT_MUL) * DAMP_AIR_MUL;

        if (onFloor[idx]) {
          vx *= FLOOR_FRIC_MUL;
          vz *= FLOOR_FRIC_MUL;
          if (vy < 0) vy = 0;
        }

        const spdSq = vx * vx + vy * vy + vz * vz;
        if (spdSq > MAX_SPEED_SQ) {
          const s = MAX_PARTICLE_SPEED / Math.sqrt(spdSq);
          vx *= s; vy *= s; vz *= s;
        }
        vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;
      }

      // Mild relative velocity damping between adjacent chain nodes suppresses high-frequency hem flutter.
      for (let j = 1; j < ch.count - 1; j++) {
        const a3 = (ch.offset + j) * 3;
        const b3 = (ch.offset + j + 1) * 3;
        const dvx = (vel[b3] - vel[a3]) * SEG_DAMP_FAC;
        const dvy = (vel[b3 + 1] - vel[a3 + 1]) * SEG_DAMP_FAC;
        const dvz = (vel[b3 + 2] - vel[a3 + 2]) * SEG_DAMP_FAC;
        vel[a3] += dvx; vel[a3 + 1] += dvy; vel[a3 + 2] += dvz;
        vel[b3] -= dvx; vel[b3 + 1] -= dvy; vel[b3 + 2] -= dvz;
      }
    }
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    root.updateMatrixWorld(false);

    sampleHips(hipsPosCurr, hipsUpCurr);
    const hdx = hipsPosCurr[0] - hipsPosPrev[0];
    const hdy = hipsPosCurr[1] - hipsPosPrev[1];
    const hdz = hipsPosCurr[2] - hipsPosPrev[2];
    if (hdx * hdx + hdy * hdy + hdz * hdz > TELEPORT_SQ) {
      reset();
      return;
    }

    sampleTargets(pinCurr, targetCurr);
    sampleCapsules(capACurr, capBCurr);
    sampleLegSides();

    accum = Math.min(accum + dt, MAX_SUBSTEPS * FIXED_DT);
    const nSteps = Math.min(MAX_SUBSTEPS, Math.floor((accum + 1e-9) / FIXED_DT));
    lastSubsteps = nSteps;

    if (nSteps > 0) {
      accum = Math.max(0, accum - nSteps * FIXED_DT);
      const stepSpan = nSteps * FIXED_DT;
      const hipsVx = hdx / stepSpan;
      const hipsVy = hdy / stepSpan;
      const hipsVz = hdz / stepSpan;

      for (let s = 0; s < nSteps; s++) {
        step((s + 1) / nSteps, hipsVx, hipsVy, hipsVz);
      }

      hipsPosPrev.set(hipsPosCurr);
      hipsUpPrev.set(hipsUpCurr);
      pinPrev.set(pinCurr);
      targetPrev.set(targetCurr);
      capAPrev.set(capACurr);
      capBPrev.set(capBCurr);
      for (const l of legSide) l?.was.set(l.now);
    }

    applyToBones();
  }

  function stats() {
    let maxSpeed = 0;
    let minY = Infinity;
    let maxPenetration = 0;
    let hemDisp = 0;
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c];
      for (let j = 0; j < ch.count; j++) {
        const idx = ch.offset + j;
        const i3 = idx * 3;
        const px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
        if (py < minY) minY = py;
        if (j === 0) continue;
        const spd = Math.hypot(vel[i3], vel[i3 + 1], vel[i3 + 2]);
        if (spd > maxSpeed) maxSpeed = spd;
        for (let k = 0; k < capCount; k++) {
          const o = k * 3;
          const d = pointSegDist(
            px, py, pz,
            capACurr[o], capACurr[o + 1], capACurr[o + 2],
            capBCurr[o], capBCurr[o + 1], capBCurr[o + 2],
          );
          const pen = capR[k] - d;
          if (pen > maxPenetration) maxPenetration = pen;
        }
        if (j === ch.count - 1) {
          const disp = Math.hypot(px - targetCurr[i3], py - targetCurr[i3 + 1], pz - targetCurr[i3 + 2]);
          if (disp > hemDisp) hemDisp = disp;
        }
      }
    }
    return {
      chains: chains.length,
      joints: chains[0].bones.length,
      bones: totalBones,
      particles: totalParticles,
      capsules: capCount,
      substeps: lastSubsteps,
      resets,
      maxSpeed,
      minY,
      maxPenetration,
      hemDisp,
    };
  }

  // Initialize cleanly into current bind pose.
  reset();
  resets = 0;

  return { update, reset, stats };
}
