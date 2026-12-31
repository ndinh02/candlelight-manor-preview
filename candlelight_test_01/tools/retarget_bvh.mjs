#!/usr/bin/env node
/**
 * Retargets a mocap BVH file into a GLB-ready animation clip JSON for our enemy rigs.
 *
 *   node retarget_bvh.mjs <in.bvh> --glb <enemy.glb> --name wax_walk --out clip.json \
 *     [--from s] [--to s] [--loop] [--exact] [--in-place] [--fps 30] [--stoop degrees] [--map map.json] [--mirror]
 *
 * --exact loops the given range as it is and turns its direction of travel to +Z; without it the best cycle in the range is searched.
 * Output JSON: { name, duration, tracks: [{ bone, path: "rotation"|"translation", times, values }] }
 * Local rotations are xyzw quaternions; translation is emitted only for hips (LINEAR samplers).
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const EPS = 1e-8;

// ---------------------------------------------------------------------------------------------------- math (pure JS)
const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
const v3Add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const v3Sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const v3Scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const v3Dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const v3Cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const v3LenSq = (a) => a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
const v3Len = (a) => Math.sqrt(v3LenSq(a));
const v3Dist = (a, b) => v3Len(v3Sub(a, b));
const v3Lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function v3Norm(a, fallback = [0, 1, 0]) {
  const l = v3Len(a);
  return l > EPS ? [a[0] / l, a[1] / l, a[2] / l] : [...fallback];
}

const qId = () => [0, 0, 0, 1];
const qConj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
function qNorm(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l > EPS ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
}
function qMul(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}
function qRotV3(q, v) {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}
function qFromAxisAngle(axis, rad) {
  const a = v3Norm(axis);
  const h = rad * 0.5;
  const s = Math.sin(h);
  return qNorm([a[0] * s, a[1] * s, a[2] * s, Math.cos(h)]);
}
function qFromUnitVectors(from, to) {
  const f = v3Norm(from);
  const t = v3Norm(to);
  const d = v3Dot(f, t);
  if (d >= 1 - 1e-7) return [0, 0, 0, 1];
  if (d <= -1 + 1e-7) {
    let ortho = v3Cross([1, 0, 0], f);
    if (v3LenSq(ortho) < 1e-6) ortho = v3Cross([0, 1, 0], f);
    return qFromAxisAngle(ortho, Math.PI);
  }
  const c = v3Cross(f, t);
  return qNorm([c[0], c[1], c[2], 1 + d]);
}
function qSlerp(a, b, t) {
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];
  let d = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (d > 0.9995) {
    return qNorm([
      a[0] + (bx - a[0]) * t,
      a[1] + (by - a[1]) * t,
      a[2] + (bz - a[2]) * t,
      a[3] + (bw - a[3]) * t,
    ]);
  }
  const theta0 = Math.acos(Math.min(1, Math.max(-1, d)));
  const theta = theta0 * t;
  const s0 = Math.cos(theta) - d * Math.sin(theta) / Math.sin(theta0);
  const s1 = Math.sin(theta) / Math.sin(theta0);
  return qNorm([
    s0 * a[0] + s1 * bx,
    s0 * a[1] + s1 * by,
    s0 * a[2] + s1 * bz,
    s0 * a[3] + s1 * bw,
  ]);
}
function qAngleDeg(a, b) {
  const d = Math.min(1, Math.abs(qDot(qNorm(a), qNorm(b))));
  return 2 * Math.acos(d) * RAD;
}
function qFromMat3(m) {
  // Column-major 3x3: col0=(m[0],m[1],m[2]), col1=(m[3],m[4],m[5]), col2=(m[6],m[7],m[8])
  const m00 = m[0], m10 = m[1], m20 = m[2];
  const m01 = m[3], m11 = m[4], m21 = m[5];
  const m02 = m[6], m12 = m[7], m22 = m[8];
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    w = 0.25 / s; x = (m21 - m12) * s; y = (m02 - m20) * s; z = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
  }
  return qNorm([x, y, z, w]);
}
function basisMat3(aim, refHint) {
  const x = v3Norm(aim);
  let ref = refHint;
  let y = v3Sub(ref, v3Scale(x, v3Dot(ref, x)));
  if (v3LenSq(y) < 1e-6) {
    ref = Math.abs(x[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    y = v3Sub(ref, v3Scale(x, v3Dot(ref, x)));
  }
  y = v3Norm(y);
  const z = v3Norm(v3Cross(x, y));
  return [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]];
}
function mat3MulABt(a, b) {
  // Computes A * B^T for column-major 3x3 matrices.
  const out = new Array(9);
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[k * 3 + row] * b[k * 3 + col];
      out[col * 3 + row] = s;
    }
  }
  return out;
}
function mat4Mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}
function mat4FromNode(node) {
  if (node.matrix) return node.matrix.slice();
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = qNorm(node.rotation ?? [0, 0, 0, 1]);
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * sx, (2 * (xy + wz)) * sx, (2 * (xz - wy)) * sx, 0,
    (2 * (xy - wz)) * sy, (1 - 2 * (xx + zz)) * sy, (2 * (yz + wx)) * sy, 0,
    (2 * (xz + wy)) * sz, (2 * (yz - wx)) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
function mat4DecomposePosRot(m) {
  const pos = [m[12], m[13], m[14]];
  const c0 = v3Norm([m[0], m[1], m[2]]);
  const c1 = v3Norm([m[4], m[5], m[6]]);
  const c2 = v3Norm([m[8], m[9], m[10]]);
  const rot = qFromMat3([c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]]);
  return { pos, rot };
}
const mat4Id = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// ---------------------------------------------------------------------------------------------------- reflect across YZ
const mirrorPos = (p) => [-p[0], p[1], p[2]];
const mirrorRot = (q) => [q[0], -q[1], -q[2], q[3]]; // S * R * S for S = diag(-1, 1, 1)

// ---------------------------------------------------------------------------------------------------- GLB reader
/** Reads skeleton node transforms from a GLB JSON chunk (works with meshopt-compressed files). */
export function readGlbSkeleton(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) {
    throw new Error(`Not a valid GLB file: ${filePath}`);
  }
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const nodes = json.nodes ?? [];
  const parentOf = new Map();
  nodes.forEach((n, idx) => (n.children ?? []).forEach((c) => parentOf.set(c, idx)));

  const worldMat = new Array(nodes.length);
  function getWorldMat(idx) {
    if (worldMat[idx]) return worldMat[idx];
    const local = mat4FromNode(nodes[idx]);
    const pIdx = parentOf.get(idx);
    worldMat[idx] = pIdx !== undefined ? mat4Mul(getWorldMat(pIdx), local) : local;
    return worldMat[idx];
  }
  for (let i = 0; i < nodes.length; i++) getWorldMat(i);

  const jointSet = new Set(json.skins?.[0]?.joints ?? []);
  const byName = new Map();
  nodes.forEach((n, idx) => {
    if (!n.name) return;
    if (jointSet.size && !jointSet.has(idx)) return;
    byName.set(n.name, idx);
  });

  // Fallback if a GLB has no skin array.
  if (!byName.size) {
    nodes.forEach((n, idx) => { if (n.name) byName.set(n.name, idx); });
  }

  const bones = {};
  const nameByIdx = new Map();
  for (const [name, idx] of byName.entries()) nameByIdx.set(idx, name);

  for (const [name, idx] of byName.entries()) {
    const pIdx = parentOf.get(idx);
    const parentBone = pIdx !== undefined ? (nameByIdx.get(pIdx) ?? null) : null;
    const parentNodeWorld = pIdx !== undefined ? mat4DecomposePosRot(worldMat[pIdx]) : { pos: [0, 0, 0], rot: qId() };
    const local = mat4DecomposePosRot(mat4FromNode(nodes[idx]));
    const world = mat4DecomposePosRot(worldMat[idx]);
    bones[name] = {
      name,
      parent: parentBone,
      parentNodePos: parentNodeWorld.pos,
      parentNodeRot: parentNodeWorld.rot,
      localPos: local.pos,
      localRot: local.rot,
      worldPos: world.pos,
      worldRot: world.rot,
      children: [],
    };
  }
  for (const b of Object.values(bones)) {
    if (b.parent && bones[b.parent]) bones[b.parent].children.push(b.name);
  }

  // Topological order (parents before children).
  const order = [];
  const visited = new Set();
  function visit(name) {
    if (visited.has(name)) return;
    const b = bones[name];
    if (!b) return;
    if (b.parent && bones[b.parent]) visit(b.parent);
    visited.add(name);
    order.push(name);
  }
  for (const name of Object.keys(bones)) visit(name);

  const legLen = computeLegLen(bones, (k) => bones[k]?.worldPos);
  const footRestY = avgPresent([bones.foot_l?.worldPos[1], bones.foot_r?.worldPos[1]], 0.085);
  const toeRestY = avgPresent([bones.toe_l?.worldPos[1], bones.toe_r?.worldPos[1]], 0.024);

  return { bones, order, legLen, footRestY, toeRestY };
}

function avgPresent(vals, fallback) {
  const ok = vals.filter((v) => typeof v === 'number' && Number.isFinite(v));
  return ok.length ? ok.reduce((s, v) => s + v, 0) / ok.length : fallback;
}

function computeLegLen(map, getPos) {
  const lengths = [];
  for (const side of ['l', 'r']) {
    const t = getPos(`thigh_${side}`);
    const s = getPos(`shin_${side}`);
    const f = getPos(`foot_${side}`);
    if (t && s && f) lengths.push(v3Dist(t, s) + v3Dist(s, f));
  }
  if (!lengths.length) throw new Error('Cannot compute leg length: missing thigh/shin/foot joints');
  return lengths.reduce((a, b) => a + b, 0) / lengths.length;
}

// ---------------------------------------------------------------------------------------------------- BVH parser
/** Parses a standard BVH file with arbitrary rotation orders and End Site nodes. */
export function parseBvh(text) {
  const tokens = text.replace(/^\uFEFF/, '').trim().split(/\s+/);
  let ptr = 0;
  const next = () => tokens[ptr++];
  const peek = () => tokens[ptr];
  const expect = (word) => {
    const tok = next();
    if (tok !== word) throw new Error(`BVH parse error: expected "${word}", got "${tok}"`);
  };

  expect('HIERARCHY');
  const joints = [];
  const byName = new Map();

  function parseNode(parentIdx, isEndSite = false) {
    const name = isEndSite ? `${joints[parentIdx].name}_EndSite` : next();
    expect('{');
    const node = {
      name,
      parent: parentIdx,
      isEndSite,
      offset: [0, 0, 0],
      channels: [],
      channelStart: 0,
      children: [],
    };
    const idx = joints.length;
    joints.push(node);
    if (!isEndSite) byName.set(name, idx);
    if (parentIdx >= 0) joints[parentIdx].children.push(idx);

    while (ptr < tokens.length) {
      const kw = next();
      if (kw === '}') break;
      if (kw === 'OFFSET') {
        node.offset = [parseFloat(next()), parseFloat(next()), parseFloat(next())];
      } else if (kw === 'CHANNELS') {
        const count = parseInt(next(), 10);
        for (let i = 0; i < count; i++) node.channels.push(next());
      } else if (kw === 'JOINT') {
        parseNode(idx, false);
      } else if (kw === 'End') {
        expect('Site');
        parseNode(idx, true);
      } else {
        throw new Error(`BVH parse error: unexpected keyword "${kw}" in node "${name}"`);
      }
    }
    return idx;
  }

  expect('ROOT');
  const rootIdx = parseNode(-1, false);

  let channelCursor = 0;
  for (const j of joints) {
    j.channelStart = channelCursor;
    channelCursor += j.channels.length;
  }

  expect('MOTION');
  expect('Frames:');
  const numFrames = parseInt(next(), 10);
  expect('Frame');
  expect('Time:');
  const frameTime = parseFloat(next());
  if (!Number.isFinite(numFrames) || numFrames < 1) throw new Error(`Invalid BVH frame count: ${numFrames}`);
  if (!Number.isFinite(frameTime) || frameTime <= 0) throw new Error(`Invalid BVH frame time: ${frameTime}`);

  const frames = new Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const row = new Float64Array(channelCursor);
    for (let c = 0; c < channelCursor; c++) {
      const val = parseFloat(next());
      if (!Number.isFinite(val)) throw new Error(`Non-finite value in BVH frame ${f} channel ${c}`);
      row[c] = val;
    }
    frames[f] = row;
  }
  if (peek() !== undefined) {
    // Trailing blank tokens are already stripped; ignore extra non-numeric footers if any.
  }

  return { joints, byName, rootIdx, channelCount: channelCursor, frameTime, frames };
}

function evalBvhChannels(channels, row, start) {
  let tx = 0, ty = 0, tz = 0;
  let hasPos = false;
  let q = qId();
  for (let i = 0; i < channels.length; i++) {
    const val = row[start + i];
    const ch = channels[i];
    if (ch === 'Xposition') { tx = val; hasPos = true; }
    else if (ch === 'Yposition') { ty = val; hasPos = true; }
    else if (ch === 'Zposition') { tz = val; hasPos = true; }
    else if (ch === 'Xrotation') q = qMul(q, qFromAxisAngle([1, 0, 0], val * DEG));
    else if (ch === 'Yrotation') q = qMul(q, qFromAxisAngle([0, 1, 0], val * DEG));
    else if (ch === 'Zrotation') q = qMul(q, qFromAxisAngle([0, 0, 1], val * DEG));
  }
  return { pos: hasPos ? [tx, ty, tz] : null, rot: qNorm(q) };
}

/** Computes world positions and rotations for all BVH joints (row = null yields the OFFSET bind pose). */
export function evalBvhWorld(bvh, row = null) {
  const n = bvh.joints.length;
  const pos = new Array(n);
  const rot = new Array(n);
  for (let i = 0; i < n; i++) {
    const j = bvh.joints[i];
    let localPos = j.offset;
    let localRot = qId();
    if (row && j.channels.length) {
      const ev = evalBvhChannels(j.channels, row, j.channelStart);
      if (ev.pos) localPos = j.parent < 0 ? v3Add(j.offset, ev.pos) : v3Add(j.offset, ev.pos);
      localRot = ev.rot;
    }
    if (j.parent < 0) {
      pos[i] = [...localPos];
      rot[i] = localRot;
    } else {
      pos[i] = v3Add(pos[j.parent], qRotV3(rot[j.parent], localPos));
      rot[i] = qNorm(qMul(rot[j.parent], localRot));
    }
  }
  return { pos, rot };
}

// ---------------------------------------------------------------------------------------------------- joint mapping
const CMU_CANDIDATES = {
  hips: ['Hips', 'hip', 'pelvis'],
  spine: ['LowerBack', 'Spine', 'abdomen'],
  chest: ['Spine1', 'Spine2', 'UpperChest', 'Spine', 'chest'],
  neck: ['Neck', 'Neck1'],
  head: ['Head'],
  collar_l: ['LeftShoulder', 'LeftCollar', 'LCollar', 'LShoulder'],
  upper_arm_l: ['LeftArm', 'LeftUpArm', 'LArm'],
  forearm_l: ['LeftForeArm', 'LeftLowArm', 'LForeArm'],
  hand_l: ['LeftHand', 'LHand'],
  collar_r: ['RightShoulder', 'RightCollar', 'RCollar', 'RShoulder'],
  upper_arm_r: ['RightArm', 'RightUpArm', 'RArm'],
  forearm_r: ['RightForeArm', 'RightLowArm', 'RForeArm'],
  hand_r: ['RightHand', 'RHand'],
  thigh_l: ['LeftUpLeg', 'LeftThigh', 'LUpLeg'],
  shin_l: ['LeftLeg', 'LeftShin', 'LLeg'],
  foot_l: ['LeftFoot', 'LFoot'],
  toe_l: ['LeftToeBase', 'LeftToe', 'LToeBase'],
  thigh_r: ['RightUpLeg', 'RightThigh', 'RUpLeg'],
  shin_r: ['RightLeg', 'RightShin', 'RLeg'],
  foot_r: ['RightFoot', 'RFoot'],
  toe_r: ['RightToeBase', 'RightToe', 'RToeBase'],
};

// In 100STYLE, Shoulder is the upper arm and Collar is the clavicle; Chest..Chest4 is the spine.
const STYLE100_CANDIDATES = {
  hips: ['Hips'],
  spine: ['Chest'],
  chest: ['Chest4', 'Chest3', 'Chest2'],
  neck: ['Neck'],
  head: ['Head'],
  collar_l: ['LeftCollar'],
  upper_arm_l: ['LeftShoulder'],
  forearm_l: ['LeftElbow'],
  hand_l: ['LeftWrist'],
  collar_r: ['RightCollar'],
  upper_arm_r: ['RightShoulder'],
  forearm_r: ['RightElbow'],
  hand_r: ['RightWrist'],
  thigh_l: ['LeftHip'],
  shin_l: ['LeftKnee'],
  foot_l: ['LeftAnkle'],
  toe_l: ['LeftToe'],
  thigh_r: ['RightHip'],
  shin_r: ['RightKnee'],
  foot_r: ['RightAnkle'],
  toe_r: ['RightToe'],
};

export function detectStyle(bvh) {
  const names = bvh.byName;
  const score100 = ['Chest2', 'Chest3', 'Chest4', 'RightCollar', 'LeftCollar', 'RightElbow', 'LeftElbow', 'RightKnee', 'LeftKnee', 'RightAnkle', 'LeftAnkle']
    .filter((n) => names.has(n)).length;
  const scoreCmu = ['LowerBack', 'Spine', 'Spine1', 'RightUpLeg', 'LeftUpLeg', 'RightForeArm', 'LeftForeArm', 'LeftToeBase', 'RightToeBase']
    .filter((n) => names.has(n)).length;
  return score100 > scoreCmu ? '100style' : 'cmu';
}

function swapSide(bone) {
  if (bone.endsWith('_l')) return `${bone.slice(0, -2)}_r`;
  if (bone.endsWith('_r')) return `${bone.slice(0, -2)}_l`;
  return bone;
}

export function buildBoneMap(bvh, glbBones, customMap = null, mirror = false) {
  const style = detectStyle(bvh);
  const candidates = style === '100style' ? STYLE100_CANDIDATES : CMU_CANDIDATES;
  const lowerLookup = new Map();
  for (const name of bvh.byName.keys()) lowerLookup.set(name.toLowerCase(), name);

  const rawMap = {};
  for (const [tgt, srcList] of Object.entries(candidates)) {
    if (!glbBones[tgt]) continue;
    for (const s of srcList) {
      const hit = bvh.byName.has(s) ? s : lowerLookup.get(s.toLowerCase());
      if (hit) { rawMap[tgt] = hit; break; }
    }
  }

  // Allow custom overrides: { targetBone: sourceJointName }.
  if (customMap) {
    for (const [tgt, src] of Object.entries(customMap)) {
      if (!glbBones[tgt]) continue;
      if (src === null) { delete rawMap[tgt]; continue; }
      if (!bvh.byName.has(src)) throw new Error(`Custom map joint "${src}" for "${tgt}" not found in BVH`);
      rawMap[tgt] = src;
    }
  }

  // Avoid mapping spine and chest to the exact same BVH joint.
  if (rawMap.spine && rawMap.chest && rawMap.spine === rawMap.chest) {
    delete rawMap.spine;
  }

  if (!mirror) return { style, map: rawMap };
  const mirrored = {};
  for (const [tgt, src] of Object.entries(rawMap)) {
    const sw = swapSide(tgt);
    if (glbBones[sw]) mirrored[sw] = src;
  }
  return { style, map: mirrored };
}

// ---------------------------------------------------------------------------------------------------- primary child helpers
const PRIMARY_CHILD = {
  collar_l: 'upper_arm_l',
  upper_arm_l: 'forearm_l',
  forearm_l: 'hand_l',
  collar_r: 'upper_arm_r',
  upper_arm_r: 'forearm_r',
  forearm_r: 'hand_r',
  thigh_l: 'shin_l',
  shin_l: 'foot_l',
  foot_l: 'toe_l',
  thigh_r: 'shin_r',
  shin_r: 'foot_r',
  foot_r: 'toe_r',
};
const REF_HINT = {
  foot_l: [0, 1, 0],
  foot_r: [0, 1, 0],
};
const LIMB_BONES = new Set(Object.keys(PRIMARY_CHILD));
const FALLBACK_AIM_PARENT = {
  hand_l: 'forearm_l',
  hand_r: 'forearm_r',
  toe_l: 'foot_l',
  toe_r: 'foot_r',
};

function findEndSiteChild(bvh, jointIdx) {
  const j = bvh.joints[jointIdx];
  const end = j.children.find((c) => bvh.joints[c].isEndSite && v3LenSq(bvh.joints[c].offset) > 1e-10);
  if (end !== undefined) return end;
  return j.children.find((c) => v3LenSq(bvh.joints[c].offset) > 1e-10) ?? -1;
}

// ---------------------------------------------------------------------------------------------------- facing alignment
function computeFacingXZ(positions, leftIdx, rightIdx, leftToeIdx, rightToeIdx, fallback = [0, 0, 1]) {
  const up = [0, 1, 0];
  if (leftIdx >= 0 && rightIdx >= 0) {
    const lr = v3Sub(positions[leftIdx], positions[rightIdx]);
    const fwd = v3Cross(lr, up);
    fwd[1] = 0;
    if (v3LenSq(fwd) > 1e-6) return v3Norm(fwd);
  }
  const footFwd = [];
  if (leftIdx >= 0 && leftToeIdx >= 0) footFwd.push(v3Sub(positions[leftToeIdx], positions[leftIdx]));
  if (rightIdx >= 0 && rightToeIdx >= 0) footFwd.push(v3Sub(positions[rightToeIdx], positions[rightIdx]));
  if (footFwd.length) {
    const avg = footFwd.reduce((s, v) => v3Add(s, v), [0, 0, 0]);
    avg[1] = 0;
    if (v3LenSq(avg) > 1e-6) return v3Norm(avg);
  }
  return [...fallback];
}

function yawAlignToPosZ(fwdXZ) {
  const yaw = -Math.atan2(fwdXZ[0], fwdXZ[2]);
  return { yaw, q: qFromAxisAngle([0, 1, 0], yaw) };
}

function percentile(values, p) {
  if (!values.length) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(s.length - 1, Math.floor(p * (s.length - 1))));
  return s[idx];
}

// ---------------------------------------------------------------------------------------------------- resampling
function sampleBvhRows(bvh, fromSec, toSec, fps) {
  const maxTime = (bvh.frames.length - 1) * bvh.frameTime;
  const t0 = Math.max(0, Math.min(maxTime, fromSec));
  const t1 = Math.max(t0, Math.min(maxTime, toSec));
  const dur = t1 - t0;
  const count = dur < 1e-6 ? 1 : Math.max(2, Math.round(dur * fps) + 1);
  const dt = count > 1 ? dur / (count - 1) : 0;

  const times = new Array(count);
  const worldFrames = new Array(count);
  const frameCache = new Map();
  const getFrameWorld = (fi) => {
    let w = frameCache.get(fi);
    if (!w) { w = evalBvhWorld(bvh, bvh.frames[fi]); frameCache.set(fi, w); }
    return w;
  };

  for (let i = 0; i < count; i++) {
    const t = i === count - 1 ? t1 : t0 + i * dt;
    times[i] = t - t0;
    const fExact = t / bvh.frameTime;
    const f0 = Math.max(0, Math.min(bvh.frames.length - 1, Math.floor(fExact)));
    const f1 = Math.min(bvh.frames.length - 1, f0 + 1);
    const alpha = f1 > f0 ? (fExact - f0) : 0;
    if (alpha < 1e-6 || f0 === f1) {
      const w = getFrameWorld(f0);
      worldFrames[i] = { pos: w.pos.map((p) => [...p]), rot: w.rot.map((q) => [...q]) };
    } else {
      const a = getFrameWorld(f0);
      const b = getFrameWorld(f1);
      worldFrames[i] = {
        pos: a.pos.map((p, k) => v3Lerp(p, b.pos[k], alpha)),
        rot: a.rot.map((q, k) => qSlerp(q, b.rot[k], alpha)),
      };
    }
  }
  return { times, worldFrames, duration: dur };
}

// ---------------------------------------------------------------------------------------------------- canonicalize source
function canonicalizeSource(bvh, boneMap, worldFrames, mirror, alongTravel = false) {
  const restRaw = evalBvhWorld(bvh, null);
  // Pre-mirror joint indices reflect which physical side is left/right before swapping.
  const idxOf = (tgt) => (boneMap[tgt] !== undefined ? bvh.byName.get(boneMap[tgt]) : -1);
  const rawLeftHip = mirror ? idxOf('thigh_r') : idxOf('thigh_l');
  const rawRightHip = mirror ? idxOf('thigh_l') : idxOf('thigh_r');
  const rawLeftFoot = mirror ? idxOf('foot_r') : idxOf('foot_l');
  const rawRightFoot = mirror ? idxOf('foot_l') : idxOf('foot_r');
  const rawLeftToe = mirror ? idxOf('toe_r') : idxOf('toe_l');
  const rawRightToe = mirror ? idxOf('toe_l') : idxOf('toe_r');

  const bindLeft = rawLeftHip >= 0 ? rawLeftHip : rawLeftFoot;
  const bindRight = rawRightHip >= 0 ? rawRightHip : rawRightFoot;
  const bindFwd = computeFacingXZ(restRaw.pos, bindLeft, bindRight, rawLeftToe, rawRightToe);
  const frame0Fwd = computeFacingXZ(worldFrames[0].pos, bindLeft, bindRight, rawLeftToe, rawRightToe, bindFwd);

  const restAlign = yawAlignToPosZ(bindFwd);
  // A walk goes along +Z in the game, wherever the hips happen to point in its first frame.
  const h = idxOf('hips'), from = worldFrames[0].pos[h], to = worldFrames.at(-1).pos[h];
  const travel = [to[0] - from[0], 0, to[2] - from[2]];
  const motionAlign = yawAlignToPosZ(alongTravel && v3Len(travel) > 1e-3 ? v3Norm(travel) : frame0Fwd);

  const transformFrame = (f, qAlign) => {
    const pos = f.pos.map((p) => {
      const r = qRotV3(qAlign, p);
      return mirror ? mirrorPos(r) : r;
    });
    const rot = f.rot.map((q) => {
      const r = qNorm(qMul(qAlign, q));
      return mirror ? mirrorRot(r) : r;
    });
    return { pos, rot };
  };

  const rest = transformFrame(restRaw, restAlign.q);
  const frames = worldFrames.map((f) => transformFrame(f, motionAlign.q));

  // Source leg length and floor heights (unit-agnostic).
  const srcLegLen = computeLegLen(boneMap, (k) => {
    const idx = idxOf(k);
    return idx >= 0 ? rest.pos[idx] : null;
  });

  const footYs = [];
  const toeYs = [];
  for (const f of frames) {
    const fl = idxOf('foot_l'), fr = idxOf('foot_r');
    const tl = idxOf('toe_l'), tr = idxOf('toe_r');
    if (fl >= 0 && fr >= 0) footYs.push(Math.min(f.pos[fl][1], f.pos[fr][1]));
    else if (fl >= 0) footYs.push(f.pos[fl][1]);
    else if (fr >= 0) footYs.push(f.pos[fr][1]);
    if (tl >= 0 && tr >= 0) toeYs.push(Math.min(f.pos[tl][1], f.pos[tr][1]));
    else if (tl >= 0) toeYs.push(f.pos[tl][1]);
    else if (tr >= 0) toeYs.push(f.pos[tr][1]);
  }
  const srcFootFloorY = percentile(footYs, 0.05);
  const srcToeFloorY = toeYs.length ? percentile(toeYs, 0.05) : srcFootFloorY;

  return { rest, frames, srcLegLen, srcFootFloorY, srcToeFloorY, alignYawDeg: motionAlign.yaw * RAD };
}

// ---------------------------------------------------------------------------------------------------- FK for target pose
function computeTargetFk(glb, hipsWorldPos, worldRot) {
  const pos = {};
  for (const name of glb.order) {
    const b = glb.bones[name];
    if (name === 'hips' || !b.parent || !worldRot[b.parent]) {
      pos[name] = [...hipsWorldPos];
    } else {
      pos[name] = v3Add(pos[b.parent], qRotV3(worldRot[b.parent], b.localPos));
    }
  }
  return pos;
}

function worldToLocalRot(glb, worldRot) {
  const local = {};
  for (const name of glb.order) {
    const b = glb.bones[name];
    const pRot = (b.parent && worldRot[b.parent]) ? worldRot[b.parent] : b.parentNodeRot;
    local[name] = qNorm(qMul(qConj(pRot), worldRot[name]));
  }
  return local;
}

// ---------------------------------------------------------------------------------------------------- retargeting
function retargetFrames(bvh, glb, boneMap, canon, stoopDeg = 0) {
  const idxOf = (tgt) => (boneMap[tgt] !== undefined ? bvh.byName.get(boneMap[tgt]) : -1);
  const scale = glb.legLen / canon.srcLegLen;

  // Build static world-direction alignment quaternions (Q_map: target rest basis -> source rest basis).
  const qMap = {};
  for (const name of glb.order) {
    if (!LIMB_BONES.has(name)) continue;
    const childName = PRIMARY_CHILD[name];
    const sIdx = idxOf(name);
    const scIdx = idxOf(childName);
    if (sIdx < 0 || !glb.bones[childName]) continue;
    const dTgt = v3Norm(v3Sub(glb.bones[childName].worldPos, glb.bones[name].worldPos));
    let dSrc = null;
    if (scIdx >= 0) {
      dSrc = v3Norm(v3Sub(canon.rest.pos[scIdx], canon.rest.pos[sIdx]));
    } else {
      const endIdx = findEndSiteChild(bvh, sIdx);
      if (endIdx >= 0) dSrc = v3Norm(v3Sub(canon.rest.pos[endIdx], canon.rest.pos[sIdx]));
    }
    if (!dSrc) continue;
    const ref = REF_HINT[name] ?? [0, 0, 1];
    const bSrc = basisMat3(dSrc, ref);
    const bTgt = basisMat3(dTgt, ref);
    qMap[name] = qFromMat3(mat3MulABt(bSrc, bTgt));
  }

  // Leaf bones inherit their parent limb's Q_map so wrists/toes stay aligned when moving out of T-pose.
  for (const [leaf, parent] of Object.entries(FALLBACK_AIM_PARENT)) {
    if (!qMap[leaf] && qMap[parent]) qMap[leaf] = qMap[parent];
  }

  // Precompute source root horizontal origin so clip begins at X=0, Z=0.
  const hipsIdx = idxOf('hips');
  const hips0 = hipsIdx >= 0 ? canon.frames[0].pos[hipsIdx] : [0, 0, 0];

  // Stoop adds progressive world forward pitch (+X) so chest reaches the full stoop angle while head stays level-ish.
  const stoopRad = stoopDeg * DEG;
  const stoopShares = {
    spine: stoopRad * 0.45,
    chest: stoopRad * 1.0,
    neck: stoopRad * 0.55,
    head: stoopRad * 0.20,
  };

  const outFrames = new Array(canon.frames.length);
  for (let i = 0; i < canon.frames.length; i++) {
    const sf = canon.frames[i];
    const worldRot = {};

    for (const name of glb.order) {
      const tb = glb.bones[name];
      const sIdx = idxOf(name);
      if (sIdx < 0) {
        // Unmapped bone keeps its rest rotation relative to its parent's delta.
        if (tb.parent && worldRot[tb.parent]) {
          const pDelta = qMul(worldRot[tb.parent], qConj(glb.bones[tb.parent].worldRot));
          worldRot[name] = qNorm(qMul(pDelta, tb.worldRot));
        } else {
          worldRot[name] = [...tb.worldRot];
        }
        continue;
      }

      const qSrcDelta = qNorm(qMul(sf.rot[sIdx], qConj(canon.rest.rot[sIdx])));
      let qWorld;
      if (qMap[name]) {
        qWorld = qNorm(qMul(qMul(qSrcDelta, qMap[name]), tb.worldRot));
      } else {
        qWorld = qNorm(qMul(qSrcDelta, tb.worldRot));
      }

      const pitch = stoopShares[name];
      if (pitch) {
        const qPitch = qFromAxisAngle([1, 0, 0], pitch);
        qWorld = qNorm(qMul(qPitch, qWorld));
      }
      worldRot[name] = qWorld;
    }

    const sp = hipsIdx >= 0 ? sf.pos[hipsIdx] : [0, 0, 0];
    const hipsPos = [
      (sp[0] - hips0[0]) * scale,
      glb.footRestY + (sp[1] - canon.srcFootFloorY) * scale,
      (sp[2] - hips0[2]) * scale,
    ];
    outFrames[i] = { hipsPos, worldRot };
  }

  return { outFrames, scale, qMap };
}

// ---------------------------------------------------------------------------------------------------- contact detection
function detectContacts(bvh, boneMap, canon, times, scale, legLen) {
  const idxOf = (tgt) => (boneMap[tgt] !== undefined ? bvh.byName.get(boneMap[tgt]) : -1);
  const n = canon.frames.length;
  const hEnter = Math.max(0.022, legLen * 0.030);
  const hExit = Math.max(0.032, legLen * 0.045);
  const vEnter = Math.max(0.18, legLen * 0.26);
  const vExit = Math.max(0.28, legLen * 0.40);

  const contacts = { l: new Uint8Array(n), r: new Uint8Array(n) };
  for (const side of ['l', 'r']) {
    const fIdx = idxOf(`foot_${side}`);
    const tIdx = idxOf(`toe_${side}`);
    if (fIdx < 0) continue;

    // Height & horizontal speed in target-scaled metres.
    const heights = new Float64Array(n);
    const speeds = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const fp = canon.frames[i].pos[fIdx];
      const tp = tIdx >= 0 ? canon.frames[i].pos[tIdx] : null;
      const hf = (fp[1] - canon.srcFootFloorY) * scale;
      const ht = tp ? (tp[1] - canon.srcToeFloorY) * scale : hf;
      heights[i] = Math.min(hf, ht);

      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(n - 1, i + 1);
      const dt = times[i1] - times[i0];
      if (dt > EPS) {
        const pf0 = canon.frames[i0].pos[fIdx];
        const pf1 = canon.frames[i1].pos[fIdx];
        const sf = Math.hypot(pf1[0] - pf0[0], pf1[2] - pf0[2]) * scale / dt;
        if (tp) {
          const pt0 = canon.frames[i0].pos[tIdx];
          const pt1 = canon.frames[i1].pos[tIdx];
          const st = Math.hypot(pt1[0] - pt0[0], pt1[2] - pt0[2]) * scale / dt;
          speeds[i] = Math.min(sf, st);
        } else {
          speeds[i] = sf;
        }
      }
    }

    // Schmitt trigger hysteresis.
    let active = heights[0] < hEnter && speeds[0] < vEnter;
    const raw = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (active) {
        if (heights[i] > hExit || speeds[i] > vExit) active = false;
      } else {
        if (heights[i] < hEnter && speeds[i] < vEnter) active = true;
      }
      raw[i] = active ? 1 : 0;
    }

    // Bridge 1-frame gaps and remove isolated 1-2 frame blips.
    for (let i = 1; i < n - 1; i++) {
      if (!raw[i] && raw[i - 1] && raw[i + 1]) raw[i] = 1;
    }
    let start = 0;
    while (start < n) {
      if (!raw[start]) { start++; continue; }
      let end = start;
      while (end < n && raw[end]) end++;
      if (end - start < 3 && n >= 6) {
        for (let k = start; k < end; k++) raw[k] = 0;
      }
      start = end;
    }
    contacts[side] = raw;
  }
  return contacts;
}

// ---------------------------------------------------------------------------------------------------- two-bone IK + guards
function solveTwoBoneLegIk(glb, frame, side, targetPos, weight, charFwdXZ, minFootY = -Infinity) {
  if (weight <= 1e-4) return;
  const thighN = `thigh_${side}`;
  const shinN = `shin_${side}`;
  const footN = `foot_${side}`;
  if (!glb.bones[thighN] || !glb.bones[shinN] || !glb.bones[footN]) return;

  const fk = computeTargetFk(glb, frame.hipsPos, frame.worldRot);
  const A = fk[thighN];
  const B = fk[shinN];
  const C = fk[footN];
  const T = weight >= 0.999 ? [...targetPos] : v3Lerp(C, targetPos, weight);
  if (T[1] < minFootY) T[1] = minFootY;

  const l1 = v3Dist(A, B);
  const l2 = v3Dist(B, C);
  if (l1 < EPS || l2 < EPS) return;

  const toT = v3Sub(T, A);
  const rawD = v3Len(toT);
  const minD = Math.abs(l1 - l2) + 0.01;
  const maxD = (l1 + l2) * 0.9995;
  const d = Math.max(minD, Math.min(maxD, rawD));
  const dir = rawD > EPS ? v3Scale(toT, 1 / rawD) : [0, -1, 0];

  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Choose forward knee pole so knees never flip backward.
  const perpToDir = (v) => v3Sub(v, v3Scale(dir, v3Dot(v, dir)));
  let fwdPole = perpToDir(charFwdXZ);
  if (v3LenSq(fwdPole) < 1e-6) fwdPole = perpToDir([0, 0, 1]);
  if (v3LenSq(fwdPole) < 1e-6) fwdPole = perpToDir([1, 0, 0]);
  fwdPole = v3Norm(fwdPole);

  const fkBend = perpToDir(v3Sub(B, A));
  let pole = fwdPole;
  if (v3Len(fkBend) > 0.01) {
    const fkUnit = v3Norm(fkBend);
    if (v3Dot(fkUnit, fwdPole) > 0.15) {
      pole = v3Norm(v3Lerp(fwdPole, fkUnit, 0.45));
    }
  }

  const Bnew = v3Add(A, v3Add(v3Scale(dir, l1 * cosA), v3Scale(pole, l1 * sinA)));
  const Cnew = v3Add(A, v3Scale(dir, d));

  // Preserve foot world orientation so planted feet stay level.
  const savedFootWorld = [...frame.worldRot[footN]];

  const qThighFix = qFromUnitVectors(v3Sub(B, A), v3Sub(Bnew, A));
  frame.worldRot[thighN] = qNorm(qMul(qThighFix, frame.worldRot[thighN]));
  frame.worldRot[shinN] = qNorm(qMul(qThighFix, frame.worldRot[shinN]));

  const Cmid = v3Add(Bnew, qRotV3(frame.worldRot[shinN], glb.bones[footN].localPos));
  const qShinFix = qFromUnitVectors(v3Sub(Cmid, Bnew), v3Sub(Cnew, Bnew));
  frame.worldRot[shinN] = qNorm(qMul(qShinFix, frame.worldRot[shinN]));

  frame.worldRot[footN] = savedFootWorld;
  const toeN = `toe_${side}`;
  if (glb.bones[toeN]) {
    // Keep toe relative to foot unchanged when foot orientation is preserved.
  }
}

function clampHingeForward(glb, frame, upperN, lowerN, endN, frontRefWorld, minBend = -0.015) {
  if (!glb.bones[upperN] || !glb.bones[lowerN] || !glb.bones[endN]) return;
  const fk = computeTargetFk(glb, frame.hipsPos, frame.worldRot);
  const A = fk[upperN];
  const B = fk[lowerN];
  const C = fk[endN];
  const v1 = v3Norm(v3Sub(B, A));
  const v2 = v3Norm(v3Sub(C, B));
  const perp = v3Sub(v2, v3Scale(v1, v3Dot(v2, v1)));
  if (v3Len(perp) < 1e-4) return;
  const refPerp = v3Sub(frontRefWorld, v3Scale(v1, v3Dot(frontRefWorld, v1)));
  if (v3LenSq(refPerp) < 1e-6) return;
  const rUnit = v3Norm(refPerp);
  const bend = v3Dot(perp, rUnit);
  // For knees: lower swings BACK (-fwd). For elbows: lower swings FORWARD (+front).
  if (bend < minBend) {
    const along = v3Dot(v2, v1);
    const fixedPerp = v3Sub(perp, v3Scale(rUnit, bend));
    const v2Fixed = v3Norm(v3Add(v3Scale(v1, along), fixedPerp));
    const qFix = qFromUnitVectors(v2, v2Fixed);
    frame.worldRot[lowerN] = qNorm(qMul(qFix, frame.worldRot[lowerN]));
  }
}

/** `feet` false leaves the legs as recorded, for callers that plant the feet themselves. */
function applyFootIkAndGuards(glb, outFrames, contacts, feet = true) {
  const n = outFrames.length;
  const maxLegReach = {};
  for (const side of ['l', 'r']) {
    const t = glb.bones[`thigh_${side}`];
    const s = glb.bones[`shin_${side}`];
    const f = glb.bones[`foot_${side}`];
    if (t && s && f) {
      maxLegReach[side] = (v3Dist(t.worldPos, s.worldPos) + v3Dist(s.worldPos, f.worldPos)) * 0.9995;
    }
  }

  // Build smoothed anchor targets per contiguous contact segment.
  const sides = feet ? ['l', 'r'] : [];
  const anchors = { l: new Array(n).fill(null), r: new Array(n).fill(null) };
  const weights = { l: new Float64Array(n), r: new Float64Array(n) };
  const fadeFrames = 1;

  for (const side of sides) {
    const footN = `foot_${side}`;
    if (!glb.bones[footN]) continue;
    const cArr = contacts[side];
    let s = 0;
    while (s < n) {
      if (!cArr[s]) { s++; continue; }
      let e = s;
      while (e < n && cArr[e]) e++;
      // Use median/mean XZ of the target FK ankle during contact so the foot sits naturally with zero slide.
      let sx = 0, sz = 0;
      for (let i = s; i < e; i++) {
        const fk = computeTargetFk(glb, outFrames[i].hipsPos, outFrames[i].worldRot);
        sx += fk[footN][0];
        sz += fk[footN][2];
      }
      const anchor = [sx / (e - s), glb.footRestY, sz / (e - s)];
      for (let i = s; i < e; i++) {
        anchors[side][i] = anchor;
        weights[side][i] = 1.0;
      }
      // Feather one frame in/out only when the foot is still close to the floor (never pull an airborne foot back).
      for (let k = 1; k <= fadeFrames; k++) {
        const w = 1 - k / (fadeFrames + 1);
        if (s - k >= 0 && !cArr[s - k] && weights[side][s - k] < w) {
          const fkEdge = computeTargetFk(glb, outFrames[s - k].hipsPos, outFrames[s - k].worldRot);
          if (fkEdge[footN][1] - glb.footRestY < 0.018) {
            weights[side][s - k] = w;
            anchors[side][s - k] = anchor;
          }
        }
        if (e - 1 + k < n && !cArr[e - 1 + k] && weights[side][e - 1 + k] < w) {
          const fkEdge = computeTargetFk(glb, outFrames[e - 1 + k].hipsPos, outFrames[e - 1 + k].worldRot);
          if (fkEdge[footN][1] - glb.footRestY < 0.018) {
            weights[side][e - 1 + k] = w;
            anchors[side][e - 1 + k] = anchor;
          }
        }
      }
      s = e;
    }
  }

  // Solve IK per frame with hip reachability drop and swing-foot floor clearance.
  let contactsLocked = 0;
  for (let i = 0; i < n; i++) {
    const frame = outFrames[i];
    const qHipsDelta = glb.bones.hips ? qNorm(qMul(frame.worldRot.hips, qConj(glb.bones.hips.worldRot))) : qId();
    const fwdXZ = v3Norm((() => {
      const f = qRotV3(qHipsDelta, [0, 0, 1]);
      f[1] = 0;
      return f;
    })(), [0, 0, 1]);

    // Lower hips just enough if any planted anchor exceeds leg reach.
    let dropY = 0;
    const fkPre = computeTargetFk(glb, frame.hipsPos, frame.worldRot);
    for (const side of sides) {
      if (weights[side][i] < 0.99 || !anchors[side][i] || !maxLegReach[side]) continue;
      const th = fkPre[`thigh_${side}`];
      const an = anchors[side][i];
      const reach = maxLegReach[side];
      const horizSq = (an[0] - th[0]) ** 2 + (an[2] - th[2]) ** 2;
      const dy = th[1] - an[1];
      if (horizSq + dy * dy > reach * reach && horizSq < reach * reach) {
        const neededY = an[1] + Math.sqrt(reach * reach - horizSq);
        dropY = Math.min(dropY, neededY - th[1]);
      }
    }
    if (dropY < -1e-4) frame.hipsPos[1] += dropY;

    // Foot IK for planted feet, and floor lift for any foot dipping underground.
    for (const side of sides) {
      const footN = `foot_${side}`;
      const toeN = `toe_${side}`;
      if (!glb.bones[footN]) continue;
      if (anchors[side][i] && weights[side][i] > 1e-4) {
        solveTwoBoneLegIk(glb, frame, side, anchors[side][i], weights[side][i], fwdXZ, glb.footRestY);
        if (weights[side][i] >= 0.99) contactsLocked++;
      } else {
        const fk = computeTargetFk(glb, frame.hipsPos, frame.worldRot);
        const fMinY = glb.footRestY;
        const toeDip = glb.bones[toeN] ? (glb.toeRestY - fk[toeN][1]) : 0;
        const footDip = fMinY - fk[footN][1];
        const lift = Math.max(footDip, toeDip);
        if (lift > 0.002) {
          const target = [fk[footN][0], fk[footN][1] + lift, fk[footN][2]];
          solveTwoBoneLegIk(glb, frame, side, target, 1.0, fwdXZ, glb.footRestY);
        }
      }

      // Guard against knee hyperextension (knee bends forward, so shin swings backward: -fwdXZ).
      clampHingeForward(glb, frame, `thigh_${side}`, `shin_${side}`, footN, v3Scale(fwdXZ, -1), -0.02);

      // Keep toe from sinking underground on planted feet by tilting foot slightly up if needed.
      if (glb.bones[toeN]) {
        const fkPost = computeTargetFk(glb, frame.hipsPos, frame.worldRot);
        const toeDip = glb.toeRestY * 0.25 - fkPost[toeN][1];
        if (toeDip > 0.002) {
          const ankle = fkPost[footN];
          const toe = fkPost[toeN];
          const cur = v3Sub(toe, ankle);
          const wanted = [cur[0], cur[1] + toeDip, cur[2]];
          const qLift = qFromUnitVectors(cur, wanted);
          frame.worldRot[footN] = qNorm(qMul(qLift, frame.worldRot[footN]));
        }
      }
    }

    // Guard against elbow backward hyperextension using the upper arm's anatomical front axis.
    for (const side of ['l', 'r']) {
      const ua = `upper_arm_${side}`;
      const fa = `forearm_${side}`;
      const ha = `hand_${side}`;
      if (!glb.bones[ua] || !glb.bones[fa] || !glb.bones[ha]) continue;
      const uLocalFront = qRotV3(qConj(glb.bones[ua].worldRot), [0, 0, 1]);
      const uWorldFront = qRotV3(frame.worldRot[ua], uLocalFront);
      clampHingeForward(glb, frame, ua, fa, ha, uWorldFront, -0.025);
    }
  }
  return { contactsLocked };
}

// ---------------------------------------------------------------------------------------------------- loop finder & seam blend
function buildPoseFeatures(glb, outFrames, times) {
  const keys = ['foot_l', 'foot_r', 'shin_l', 'shin_r', 'hand_l', 'hand_r', 'forearm_l', 'forearm_r', 'head']
    .filter((k) => glb.bones[k]);
  const n = outFrames.length;
  const relPos = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = outFrames[i];
    const fk = computeTargetFk(glb, f.hipsPos, f.worldRot);
    const h = f.hipsPos;
    const feat = [h[1]];
    for (const k of keys) {
      const p = fk[k];
      feat.push(p[0] - h[0], p[1] - h[1], p[2] - h[2]);
    }
    relPos[i] = feat;
  }
  // Append velocity features so matching frames move in the same direction (avoids mirroring gait phases).
  const full = new Array(n);
  const velW = 0.16;
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(n - 1, i + 1);
    const dt = Math.max(1e-4, times[i1] - times[i0]);
    const v = new Float64Array(relPos[i].length * 2);
    for (let k = 0; k < relPos[i].length; k++) {
      v[k] = relPos[i][k];
      v[relPos[i].length + k] = velW * (relPos[i1][k] - relPos[i0][k]) / dt;
    }
    full[i] = v;
  }
  return full;
}

function findBestLoop(glb, outFrames, times, contacts, fps) {
  const n = outFrames.length;
  if (n < 6) return { start: 0, end: n - 1, score: 0 };
  const feats = buildPoseFeatures(glb, outFrames, times);
  const minLen = Math.max(4, Math.min(Math.floor(n * 0.4), Math.round(fps * 0.45)));
  const maxLen = Math.min(n - 1, Math.max(minLen, Math.round(fps * 4.0)));

  let bestStart = 0, bestEnd = n - 1, bestScore = Infinity;
  for (let i = 0; i < n - minLen; i++) {
    const fi = feats[i];
    const jEnd = Math.min(n - 1, i + maxLen);
    for (let j = i + minLen; j <= jEnd; j++) {
      const fj = feats[j];
      let d2 = 0;
      for (let k = 0; k < fi.length; k++) {
        const diff = fi[k] - fj[k];
        d2 += diff * diff;
      }
      // Slight penalty if left/right contact state disagrees at seam.
      const cPen = ((contacts.l[i] !== contacts.l[j]) ? 0.04 : 0) + ((contacts.r[i] !== contacts.r[j]) ? 0.04 : 0);
      const score = Math.sqrt(d2 / fi.length) + cPen;
      if (score < bestScore) {
        bestScore = score;
        bestStart = i;
        bestEnd = j;
      }
    }
  }
  return { start: bestStart, end: bestEnd, score: bestScore };
}

function smoothstep(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function blendLoopSeam(localTracks, hipsPos, blendFrames, inPlace) {
  const n = hipsPos.length;
  if (n < 4) return;
  const w = Math.max(2, Math.min(Math.floor((n - 1) * 0.25), blendFrames));

  for (const bone of Object.keys(localTracks)) {
    const qs = localTracks[bone];
    const qMid = qSlerp(qs[n - 1], qs[0], 0.5);
    const errStart = qNorm(qMul(qMid, qConj(qs[0])));
    const errEnd = qNorm(qMul(qMid, qConj(qs[n - 1])));
    const ident = qId();
    for (let k = 0; k <= w; k++) {
      const ws = smoothstep(1 - k / w);
      qs[k] = qNorm(qMul(qSlerp(ident, errStart, ws), qs[k]));
      const idx = n - 1 - k;
      qs[idx] = qNorm(qMul(qSlerp(ident, errEnd, ws), qs[idx]));
    }
  }

  const axes = inPlace ? [0, 1, 2] : [1];
  for (const ax of axes) {
    const mid = 0.5 * (hipsPos[0][ax] + hipsPos[n - 1][ax]);
    const eStart = mid - hipsPos[0][ax];
    const eEnd = mid - hipsPos[n - 1][ax];
    for (let k = 0; k <= w; k++) {
      const ws = smoothstep(1 - k / w);
      hipsPos[k][ax] += eStart * ws;
      hipsPos[n - 1 - k][ax] += eEnd * ws;
    }
  }
}

// ---------------------------------------------------------------------------------------------------- in-place travel removal
function removeTravelInPlace(hipsPos, times) {
  const n = hipsPos.length;
  if (n < 2) return { meanSpeed: 0, vx: 0, vz: 0 };
  // Linear regression over X(t) and Z(t) removes steady travel while keeping sway, surge, and bob.
  let tMean = 0, xMean = 0, zMean = 0;
  for (let i = 0; i < n; i++) {
    tMean += times[i];
    xMean += hipsPos[i][0];
    zMean += hipsPos[i][2];
  }
  tMean /= n; xMean /= n; zMean /= n;
  let denom = 0, numX = 0, numZ = 0;
  for (let i = 0; i < n; i++) {
    const dt = times[i] - tMean;
    denom += dt * dt;
    numX += dt * (hipsPos[i][0] - xMean);
    numZ += dt * (hipsPos[i][2] - zMean);
  }
  const vx = denom > EPS ? numX / denom : 0;
  const vz = denom > EPS ? numZ / denom : 0;
  for (let i = 0; i < n; i++) {
    const dt = times[i] - tMean;
    hipsPos[i][0] -= xMean + vx * dt;
    hipsPos[i][2] -= zMean + vz * dt;
  }
  return { meanSpeed: Math.hypot(vx, vz), vx, vz };
}

// ---------------------------------------------------------------------------------------------------- key reduction (RDP)
function ensureHemisphere(qs) {
  for (let i = 1; i < qs.length; i++) {
    if (qDot(qs[i - 1], qs[i]) < 0) qs[i] = [-qs[i][0], -qs[i][1], -qs[i][2], -qs[i][3]];
  }
}

function rdpIndices(times, count, errFn, tol) {
  if (count <= 2) return count === 1 ? [0] : [0, count - 1];
  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;
  const stack = [[0, count - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a <= 1) continue;
    const ta = times[a];
    const span = times[b] - ta;
    let maxErr = -1;
    let maxIdx = -1;
    for (let i = a + 1; i < b; i++) {
      const u = span > EPS ? (times[i] - ta) / span : 0;
      const e = errFn(a, b, i, u);
      if (e > maxErr) { maxErr = e; maxIdx = i; }
    }
    if (maxErr > tol && maxIdx >= 0) {
      keep[maxIdx] = 1;
      stack.push([a, maxIdx], [maxIdx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < count; i++) if (keep[i]) out.push(i);
  return out;
}

// ---------------------------------------------------------------------------------------------------- main pipeline
export function retargetBvhToClip({
  bvhText,
  glb,
  name = 'clip',
  fromSec = 0,
  toSec = Infinity,
  fps = 30,
  loop = false,
  inPlace = false,
  stoopDeg = 0,
  customMap = null,
  mirror = false,
  exact = false,
  feet = true,
  rotTolDeg = 0.5,
  posTolM = 0.002,
}) {
  const bvh = parseBvh(bvhText);
  const { style, map: boneMap } = buildBoneMap(bvh, glb.bones, customMap, mirror);
  if (!boneMap.hips) throw new Error('Could not map hips joint from BVH');

  const maxTime = (bvh.frames.length - 1) * bvh.frameTime;
  const tTo = Number.isFinite(toSec) ? toSec : maxTime;
  const { times: fullTimes, worldFrames } = sampleBvhRows(bvh, fromSec, tTo, fps);
  const canon = canonicalizeSource(bvh, boneMap, worldFrames, mirror, inPlace && exact);
  const { outFrames, scale } = retargetFrames(bvh, glb, boneMap, canon, stoopDeg);
  const contacts = detectContacts(bvh, boneMap, canon, fullTimes, scale, glb.legLen);
  const { contactsLocked } = applyFootIkAndGuards(glb, outFrames, contacts, feet);

  let startIdx = 0;
  let endIdx = outFrames.length - 1;
  let loopInfo = null;
  if (loop && !exact && outFrames.length >= 6) {
    loopInfo = findBestLoop(glb, outFrames, fullTimes, contacts, fps);
    startIdx = loopInfo.start;
    endIdx = loopInfo.end;
  }

  const slicedFrames = outFrames.slice(startIdx, endIdx + 1);
  const tOffset = fullTimes[startIdx];
  const times = fullTimes.slice(startIdx, endIdx + 1).map((t) => t - tOffset);
  const duration = times[times.length - 1] ?? 0;

  // Convert world rotations to local quaternions and hips translation to hips' parent node space.
  const localTracks = {};
  for (const bone of glb.order) localTracks[bone] = new Array(slicedFrames.length);
  const hipsPos = new Array(slicedFrames.length);
  const hipsParentPos = glb.bones.hips.parentNodePos;
  const hipsParentInvRot = qConj(glb.bones.hips.parentNodeRot);
  for (let i = 0; i < slicedFrames.length; i++) {
    const f = slicedFrames[i];
    const loc = worldToLocalRot(glb, f.worldRot);
    for (const bone of glb.order) localTracks[bone][i] = loc[bone];
    hipsPos[i] = qRotV3(hipsParentInvRot, v3Sub(f.hipsPos, hipsParentPos));
  }

  let speedInfo = { meanSpeed: 0, vx: 0, vz: 0 };
  if (inPlace) speedInfo = removeTravelInPlace(hipsPos, times);

  if (loop && slicedFrames.length >= 4) {
    const blendFrames = Math.max(3, Math.round(fps * 0.16));
    blendLoopSeam(localTracks, hipsPos, blendFrames, inPlace);
  }

  // Ensure hemisphere continuity and measure worst loop seam error.
  let maxSeamDeg = 0;
  for (const bone of glb.order) {
    ensureHemisphere(localTracks[bone]);
    if (loop && slicedFrames.length >= 2) {
      maxSeamDeg = Math.max(maxSeamDeg, qAngleDeg(localTracks[bone][0], localTracks[bone][slicedFrames.length - 1]));
    }
  }

  // Build reduced GLB-ready tracks (tighter tolerance on hips/thigh/shin keeps planted feet solid).
  const tracks = [];
  const legChain = new Set(['hips', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r']);
  for (const bone of glb.order) {
    const qs = localTracks[bone];
    const tol = legChain.has(bone) ? Math.min(rotTolDeg, 0.2) : rotTolDeg;
    const idxs = rdpIndices(times, qs.length, (a, b, i, u) => qAngleDeg(qs[i], qSlerp(qs[a], qs[b], u)), tol);
    const tOut = idxs.map((i) => Number(times[i].toFixed(6)));
    const vOut = [];
    for (const i of idxs) {
      const q = qNorm(qs[i]);
      for (const c of q) {
        if (!Number.isFinite(c)) throw new Error(`NaN/Inf rotation in bone "${bone}" frame ${i}`);
        vOut.push(Number(c.toFixed(6)));
      }
    }
    tracks.push({ bone, path: 'rotation', times: tOut, values: vOut });
  }

  const hTol = Math.min(posTolM, 0.001);
  const hIdxs = rdpIndices(times, hipsPos.length, (a, b, i, u) => v3Dist(hipsPos[i], v3Lerp(hipsPos[a], hipsPos[b], u)), hTol);
  const hTimes = hIdxs.map((i) => Number(times[i].toFixed(6)));
  const hVals = [];
  for (const i of hIdxs) {
    const p = hipsPos[i];
    for (const c of p) {
      if (!Number.isFinite(c)) throw new Error(`NaN/Inf translation in hips frame ${i}`);
      hVals.push(Number(c.toFixed(6)));
    }
  }
  tracks.push({ bone: 'hips', path: 'translation', times: hTimes, values: hVals });

  const clip = { name, duration: Number(duration.toFixed(6)), tracks };
  const stats = {
    style,
    mappedBones: Object.keys(boneMap).length,
    scale,
    alignYawDeg: canon.alignYawDeg,
    sourceFrames: bvh.frames.length,
    sampledFrames: outFrames.length,
    outputFrames: slicedFrames.length,
    totalKeys: tracks.reduce((s, t) => s + t.times.length, 0),
    contactsLocked,
    meanSpeed: speedInfo.meanSpeed,
    loop: loopInfo ? { startTime: fullTimes[loopInfo.start], endTime: fullTimes[loopInfo.end], score: loopInfo.score, maxSeamDeg } : null,
  };
  return { clip, stats };
}

// ---------------------------------------------------------------------------------------------------- CLI
function parseArgs(argv) {
  const args = { fps: 30, from: 0, to: Infinity, stoop: 0, loop: false, inPlace: false, mirror: false };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--glb') args.glb = argv[++i];
    else if (a === '--name') args.name = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--from') args.from = parseFloat(argv[++i]);
    else if (a === '--to') args.to = parseFloat(argv[++i]);
    else if (a === '--fps') args.fps = parseFloat(argv[++i]);
    else if (a === '--stoop') args.stoop = parseFloat(argv[++i]);
    else if (a === '--map') args.map = argv[++i];
    else if (a === '--loop') args.loop = true;
    else if (a === '--in-place') args.inPlace = true;
    else if (a === '--mirror') args.mirror = true;
    else if (a === '--exact') args.exact = true;
    else if (a.startsWith('-')) throw new Error(`Unknown flag: ${a}`);
    else pos.push(a);
  }
  args.input = pos[0];
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input || !args.glb || !args.out) {
    console.error('Usage: node retarget_bvh.mjs <in.bvh> --glb <enemy.glb> --name <clip> --out <clip.json> [--from s] [--to s] [--loop] [--exact] [--in-place] [--fps 30] [--stoop deg] [--map map.json] [--mirror]');
    process.exit(2);
  }
  const bvhText = fs.readFileSync(args.input, 'utf8');
  const glb = readGlbSkeleton(args.glb);
  const customMap = args.map ? JSON.parse(fs.readFileSync(args.map, 'utf8')) : null;
  const clipName = args.name ?? path.basename(args.input, path.extname(args.input));

  const { clip, stats } = retargetBvhToClip({
    bvhText,
    glb,
    name: clipName,
    fromSec: args.from,
    toSec: args.to,
    fps: args.fps,
    loop: args.loop,
    inPlace: args.inPlace,
    stoopDeg: args.stoop,
    customMap,
    mirror: args.mirror,
    exact: args.exact,
  });

  fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
  fs.writeFileSync(args.out, JSON.stringify(clip, null, 2));

  console.log(`[OK] ${args.out}: "${clip.name}" ${clip.duration.toFixed(3)}s, ${stats.outputFrames} frames -> ${stats.totalKeys} keys (${stats.style}, ${stats.mappedBones} bones, scale=${stats.scale.toFixed(4)}, yawAlign=${stats.alignYawDeg.toFixed(1)}°)`);
  if (args.inPlace) console.log(`[IN-PLACE] mean speed: ${stats.meanSpeed.toFixed(3)} m/s`);
  if (stats.loop) console.log(`[LOOP] ${stats.loop.startTime.toFixed(3)}s..${stats.loop.endTime.toFixed(3)}s (score=${stats.loop.score.toFixed(4)}, maxSeam=${stats.loop.maxSeamDeg.toFixed(3)}°)`);
  console.log(`[IK] locked foot-frame contacts: ${stats.contactsLocked}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
