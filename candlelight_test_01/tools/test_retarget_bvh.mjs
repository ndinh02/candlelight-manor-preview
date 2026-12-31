#!/usr/bin/env node
/**
 * End-to-end tests for retarget_bvh.mjs using synthetic CMU-style and 100STYLE-style BVH files
 * against the shipped meshopt-compressed wax_servant.glb.
 *
 *   node candlelight_test_01/tools/test_retarget_bvh.mjs
 *
 * Exits 0 if all checks pass, 1 on any failure.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readGlbSkeleton, parseBvh, retargetBvhToClip, detectStyle } from './retarget_bvh.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GLB_PATH = path.resolve(__dirname, '../assets/models/enemies/wax_servant.glb');
const CLI_PATH = path.resolve(__dirname, './retarget_bvh.mjs');
const SCRATCH_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'retarget_bvh_'));

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

// ---------------------------------------------------------------------------------------------------- small math helpers
const v3Sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const v3Add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const v3Dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const v3Cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const v3Len = (a) => Math.hypot(a[0], a[1], a[2]);
const v3Lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const v3Norm = (a) => {
  const l = v3Len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const vecAngleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, v3Dot(v3Norm(a), v3Norm(b))))) * RAD;
const qNorm = (q) => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qRot = (q, v) => {
  const ix = q[3] * v[0] + q[1] * v[2] - q[2] * v[1];
  const iy = q[3] * v[1] + q[2] * v[0] - q[0] * v[2];
  const iz = q[3] * v[2] + q[0] * v[1] - q[1] * v[0];
  const iw = -q[0] * v[0] - q[1] * v[1] - q[2] * v[2];
  return [
    ix * q[3] + iw * -q[0] + iy * -q[2] - iz * -q[1],
    iy * q[3] + iw * -q[1] + iz * -q[0] - ix * -q[2],
    iz * q[3] + iw * -q[2] + ix * -q[1] - iy * -q[0],
  ];
};
const qAxisAngle = (ax, rad) => {
  const a = v3Norm(ax), s = Math.sin(rad * 0.5);
  return qNorm([a[0] * s, a[1] * s, a[2] * s, Math.cos(rad * 0.5)]);
};
const qDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const qAngleDeg = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(qDot(qNorm(a), qNorm(b))))) * RAD;
function qSlerp(a, b, t) {
  let [bx, by, bz, bw] = b;
  let d = qDot(a, b);
  if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (d > 0.9995) return qNorm([a[0] + (bx - a[0]) * t, a[1] + (by - a[1]) * t, a[2] + (bz - a[2]) * t, a[3] + (bw - a[3]) * t]);
  const th0 = Math.acos(Math.min(1, d)), th = th0 * t, s = Math.sin(th0);
  const s0 = Math.cos(th) - d * Math.sin(th) / s, s1 = Math.sin(th) / s;
  return qNorm([s0 * a[0] + s1 * bx, s0 * a[1] + s1 * by, s0 * a[2] + s1 * bz, s0 * a[3] + s1 * bw]);
}

// ---------------------------------------------------------------------------------------------------- clip sampling & FK
function sampleTrackQuat(track, t) {
  const ts = track.times, vs = track.values;
  if (t <= ts[0]) return [vs[0], vs[1], vs[2], vs[3]];
  const last = ts.length - 1;
  if (t >= ts[last]) return [vs[last * 4], vs[last * 4 + 1], vs[last * 4 + 2], vs[last * 4 + 3]];
  let i = 0;
  while (i < last - 1 && ts[i + 1] < t) i++;
  const u = (t - ts[i]) / Math.max(1e-9, ts[i + 1] - ts[i]);
  return qSlerp(vs.slice(i * 4, i * 4 + 4), vs.slice((i + 1) * 4, (i + 1) * 4 + 4), u);
}

function sampleTrackVec3(track, t) {
  const ts = track.times, vs = track.values;
  if (t <= ts[0]) return [vs[0], vs[1], vs[2]];
  const last = ts.length - 1;
  if (t >= ts[last]) return [vs[last * 3], vs[last * 3 + 1], vs[last * 3 + 2]];
  let i = 0;
  while (i < last - 1 && ts[i + 1] < t) i++;
  const u = (t - ts[i]) / Math.max(1e-9, ts[i + 1] - ts[i]);
  return v3Lerp(vs.slice(i * 3, i * 3 + 3), vs.slice((i + 1) * 3, (i + 1) * 3 + 3), u);
}

function evalClipWorld(glb, clip, t) {
  const rotTracks = Object.fromEntries(clip.tracks.filter((tr) => tr.path === 'rotation').map((tr) => [tr.bone, tr]));
  const hipPosTrack = clip.tracks.find((tr) => tr.bone === 'hips' && tr.path === 'translation');
  const pos = {};
  const rot = {};
  for (const name of glb.order) {
    const b = glb.bones[name];
    const qLoc = rotTracks[name] ? sampleTrackQuat(rotTracks[name], t) : b.localRot;
    if (!b.parent) {
      const pLoc = hipPosTrack ? sampleTrackVec3(hipPosTrack, t) : b.localPos;
      pos[name] = v3Add(b.parentNodePos, qRot(b.parentNodeRot, pLoc));
      rot[name] = qNorm(qMul(b.parentNodeRot, qLoc));
    } else {
      pos[name] = v3Add(pos[b.parent], qRot(rot[b.parent], b.localPos));
      rot[name] = qNorm(qMul(rot[b.parent], qLoc));
    }
  }
  return { pos, rot };
}

function evalBvhFrameWorld(bvh, frameIdx, yawDeg = 0) {
  const row = bvh.frames[frameIdx];
  const n = bvh.joints.length;
  const pos = new Array(n);
  const rot = new Array(n);
  const qYaw = qAxisAngle([0, 1, 0], yawDeg * DEG);
  for (let i = 0; i < n; i++) {
    const j = bvh.joints[i];
    let lp = [...j.offset];
    let lq = [0, 0, 0, 1];
    let tx = 0, ty = 0, tz = 0, hasPos = false;
    for (let c = 0; c < j.channels.length; c++) {
      const ch = j.channels[c], v = row[j.channelStart + c];
      if (ch === 'Xposition') { tx = v; hasPos = true; }
      else if (ch === 'Yposition') { ty = v; hasPos = true; }
      else if (ch === 'Zposition') { tz = v; hasPos = true; }
      else if (ch === 'Xrotation') lq = qMul(lq, qAxisAngle([1, 0, 0], v * DEG));
      else if (ch === 'Yrotation') lq = qMul(lq, qAxisAngle([0, 1, 0], v * DEG));
      else if (ch === 'Zrotation') lq = qMul(lq, qAxisAngle([0, 0, 1], v * DEG));
    }
    if (hasPos) lp = v3Add(j.offset, [tx, ty, tz]);
    if (j.parent < 0) { pos[i] = lp; rot[i] = qNorm(lq); }
    else { pos[i] = v3Add(pos[j.parent], qRot(rot[j.parent], lp)); rot[i] = qNorm(qMul(rot[j.parent], lq)); }
  }
  return {
    pos: pos.map((p) => qRot(qYaw, p)),
    rot: rot.map((q) => qNorm(qMul(qYaw, q))),
  };
}

// ---------------------------------------------------------------------------------------------------- synthetic BVH builder
const STYLES = {
  cmu: {
    hips: 'Hips', spine: 'LowerBack', spineMid: 'Spine', chest: 'Spine1', neck: 'Neck', head: 'Head',
    collar_l: 'LeftShoulder', upper_arm_l: 'LeftArm', forearm_l: 'LeftForeArm', hand_l: 'LeftHand',
    collar_r: 'RightShoulder', upper_arm_r: 'RightArm', forearm_r: 'RightForeArm', hand_r: 'RightHand',
    thigh_l: 'LeftUpLeg', shin_l: 'LeftLeg', foot_l: 'LeftFoot', toe_l: 'LeftToeBase',
    thigh_r: 'RightUpLeg', shin_r: 'RightLeg', foot_r: 'RightFoot', toe_r: 'RightToeBase',
  },
  '100style': {
    hips: 'Hips', spine: 'Chest', spineMid: 'Chest2', spineMid2: 'Chest3', chest: 'Chest4', neck: 'Neck', head: 'Head',
    collar_l: 'LeftCollar', upper_arm_l: 'LeftShoulder', forearm_l: 'LeftElbow', hand_l: 'LeftWrist',
    collar_r: 'RightCollar', upper_arm_r: 'RightShoulder', forearm_r: 'RightElbow', hand_r: 'RightWrist',
    thigh_l: 'LeftHip', shin_l: 'LeftKnee', foot_l: 'LeftAnkle', toe_l: 'LeftToe',
    thigh_r: 'RightHip', shin_r: 'RightKnee', foot_r: 'RightAnkle', toe_r: 'RightToe',
  },
};

function solvePlanarLegAnglesDeg(hipY, hipZ, footY, footZ, l1, l2) {
  // Returns { thighX, shinX, footX } in right-hand degrees for Y-down legs swinging in YZ (+Z fwd).
  const dy = footY - hipY;
  const dz = footZ - hipZ;
  const maxD = (l1 + l2) * 0.999;
  const d = Math.max(Math.abs(l1 - l2) + 1e-4, Math.min(maxD, Math.hypot(dy, dz)));
  const cosKnee = Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2)));
  const kneeBend = Math.PI - Math.acos(cosKnee); // positive = knee bends forward (shin swings back)
  const cosAlpha = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const alpha = Math.acos(cosAlpha);
  const targetAngle = Math.atan2(dz, -dy); // angle forward from straight down
  const thighFwd = targetAngle + alpha; // positive swings thigh forward (+Z) -> Rx(-thighFwd)
  const thighX = -thighFwd * RAD;
  const shinX = kneeBend * RAD;
  const footX = -(thighX + shinX); // keeps foot level with ground
  return { thighX, shinX, footX };
}

function buildSyntheticBvh({
  style = 'cmu',
  unitScale = 1.0,
  rotOrder = ['Zrotation', 'Xrotation', 'Yrotation'],
  yawDeg = 0,
  mode = 'tpose', // 'tpose' | 'arms_down' | 'walk'
  fps = 60,
  duration = 3.0,
  cyclePeriod = 1.0,
  strideLen = 0.52,
}) {
  const N = STYLES[style];
  const s = (x, y, z) => [x * unitScale, y * unitScale, z * unitScale];
  const L1 = 0.42, L2 = 0.40, ANKLE_H = 0.085, HIP_Y = 0.905;
  const footStepZ = (u) => {
    // u in [0, 1): stance [0, 0.55) fixed at ground; swing [0.55, 1) arcs forward by strideLen.
    if (u < 0.55) return { zRel: 0, y: ANKLE_H, planted: true };
    const w = (u - 0.55) / 0.45;
    const smooth = w * w * (3 - 2 * w);
    return { zRel: smooth, y: ANKLE_H + 0.12 * Math.sin(w * Math.PI) ** 2, planted: false };
  };

  // Build hierarchy tree in DFS order (matching BVH channel order).
  const node = (name, offset, children = [], isRoot = false) => ({ name, offset, children, isRoot });
  const spineTree = style === '100style'
    ? node(N.spine, s(0, 0.12, 0), [
      node(N.spineMid, s(0, 0.10, 0), [
        node(N.spineMid2, s(0, 0.10, 0), [
          node(N.chest, s(0, 0.10, 0), [
            node(N.neck, s(0, 0.12, 0), [node(N.head, s(0, 0.10, 0), [{ end: s(0, 0.16, 0) }])]),
            node(N.collar_l, s(0.06, 0.08, 0), [node(N.upper_arm_l, s(0.14, 0, 0), [node(N.forearm_l, s(0.27, 0, 0), [node(N.hand_l, s(0.25, 0, 0), [{ end: s(0.10, 0, 0) }])])])]),
            node(N.collar_r, s(-0.06, 0.08, 0), [node(N.upper_arm_r, s(-0.14, 0, 0), [node(N.forearm_r, s(-0.27, 0, 0), [node(N.hand_r, s(-0.25, 0, 0), [{ end: s(-0.10, 0, 0) }])])])]),
          ]),
        ]),
      ]),
    ])
    : node(N.spine, s(0, 0.14, 0), [
      node(N.spineMid, s(0, 0.14, 0), [
        node(N.chest, s(0, 0.14, 0), [
          node(N.neck, s(0, 0.12, 0), [node(N.head, s(0, 0.10, 0), [{ end: s(0, 0.16, 0) }])]),
          node(N.collar_l, s(0.06, 0.08, 0), [node(N.upper_arm_l, s(0.14, 0, 0), [node(N.forearm_l, s(0.27, 0, 0), [node(N.hand_l, s(0.25, 0, 0), [{ end: s(0.10, 0, 0) }])])])]),
          node(N.collar_r, s(-0.06, 0.08, 0), [node(N.upper_arm_r, s(-0.14, 0, 0), [node(N.forearm_r, s(-0.27, 0, 0), [node(N.hand_r, s(-0.25, 0, 0), [{ end: s(-0.10, 0, 0) }])])])]),
        ]),
      ]),
    ]);

  const root = node(N.hips, s(0, 0, 0), [
    spineTree,
    node(N.thigh_l, s(0.10, -0.02, 0), [node(N.shin_l, s(0, -L1, 0), [node(N.foot_l, s(0, -L2, 0), [node(N.toe_l, s(0, -0.06, 0.16), [{ end: s(0, 0, 0.06) }])])])]),
    node(N.thigh_r, s(-0.10, -0.02, 0), [node(N.shin_r, s(0, -L1, 0), [node(N.foot_r, s(0, -L2, 0), [node(N.toe_r, s(0, -0.06, 0.16), [{ end: s(0, 0, 0.06) }])])])]),
  ], true);

  const jointOrder = [];
  const lines = ['HIERARCHY'];
  function emit(nd, depth) {
    const pad = '  '.repeat(depth);
    if (nd.end) {
      lines.push(`${pad}End Site`, `${pad}{`, `${pad}  OFFSET ${nd.end.map((v) => v.toFixed(5)).join(' ')}`, `${pad}}`);
      return;
    }
    jointOrder.push(nd);
    lines.push(`${pad}${nd.isRoot ? 'ROOT' : 'JOINT'} ${nd.name}`, `${pad}{`);
    lines.push(`${pad}  OFFSET ${nd.offset.map((v) => v.toFixed(5)).join(' ')}`);
    const ch = nd.isRoot ? ['Xposition', 'Yposition', 'Zposition', ...rotOrder] : rotOrder;
    lines.push(`${pad}  CHANNELS ${ch.length} ${ch.join(' ')}`);
    for (const c of nd.children) emit(c, depth + 1);
    lines.push(`${pad}}`);
  }
  emit(root, 0);

  const numFrames = Math.round(duration * fps) + 1;
  const frameTime = 1 / fps;
  lines.push('MOTION', `Frames: ${numFrames}`, `Frame Time: ${frameTime.toFixed(6)}`);

  const speed = strideLen / cyclePeriod;
  const rotMapVal = (rx, ry, rz) => rotOrder.map((ch) => (ch === 'Xrotation' ? rx : ch === 'Yrotation' ? ry : rz));
  const qYaw = qAxisAngle([0, 1, 0], yawDeg * DEG);

// Track exact world Z for each foot across cycles so stance feet never drift (keep knees slightly bent throughout stance).
  const footPlantPos = (side, t) => {
    const phase = side === 'l' ? 0 : 0.5;
    const cycFloat = t / cyclePeriod + phase;
    const cycIdx = Math.floor(cycFloat);
    const u = cycFloat - cycIdx;
    const baseZ = (cycIdx - phase) * strideLen + strideLen * 0.275;
    const st = footStepZ(u);
    return { z: baseZ + st.zRel * strideLen, y: st.y, planted: st.planted };
  };

  for (let f = 0; f < numFrames; f++) {
    const t = f * frameTime;
    const ph = (t / cyclePeriod) * Math.PI * 2;
    const vals = [];

    let hipPos = [0, HIP_Y, 0];
    let angles = {}; // jointName -> [rx, ry, rz]

    if (mode === 'arms_down') {
      angles[N.upper_arm_l] = [0, 0, -85];
      angles[N.forearm_l] = [0, -35, 0]; // bent forward 35° in T-pose local space
      angles[N.upper_arm_r] = [0, 0, 85];
      angles[N.forearm_r] = [0, 35, 0];
    } else if (mode === 'walk') {
      const swayX = 0.025 * Math.sin(ph);
      const bobY = HIP_Y - 0.06 + 0.018 * Math.cos(ph * 2);
      const travelZ = speed * t;
      hipPos = [swayX, bobY, travelZ];

      const fl = footPlantPos('l', t);
      const fr = footPlantPos('r', t);
      const legL = solvePlanarLegAnglesDeg(bobY - 0.02, travelZ, fl.y, fl.z, L1, L2);
      const legR = solvePlanarLegAnglesDeg(bobY - 0.02, travelZ, fr.y, fr.z, L1, L2);

      // Pitch pelvis only when Y-yaw applies before X-pitch (avoids inverted pitch in XYZ order with yawDeg=180).
      const hipPitch = (yawDeg === 0 || rotOrder.indexOf('Yrotation') < rotOrder.indexOf('Xrotation')) ? 2 : 0;
      angles[N.hips] = [hipPitch, yawDeg, 0];
      angles[N.spine] = [4, 0, 0];
      angles[N.chest] = [3, -6 * Math.sin(ph), 0];
      angles[N.neck] = [-4, 4 * Math.sin(ph), 0];
      angles[N.head] = [-2, 0, 0];

      // Lower arms from T-pose and swing oppositely to legs; bend elbows forward slightly.
      const armSwing = 22 * Math.sin(ph);
      angles[N.upper_arm_l] = [-armSwing, 0, -80];
      angles[N.forearm_l] = [0, -25 - 8 * Math.sin(ph), 0];
      angles[N.upper_arm_r] = [armSwing, 0, 80];
      angles[N.forearm_r] = [0, 25 - 8 * Math.sin(ph), 0];

      angles[N.thigh_l] = [legL.thighX - hipPitch, 0, 0];
      angles[N.shin_l] = [legL.shinX, 0, 0];
      angles[N.foot_l] = [legL.footX, 0, 0];
      angles[N.thigh_r] = [legR.thighX - hipPitch, 0, 0];
      angles[N.shin_r] = [legR.shinX, 0, 0];
      angles[N.foot_r] = [legR.footX, 0, 0];
    }

    if (mode !== 'walk') {
      angles[N.hips] = [0, yawDeg, 0];
    }

    // Rotate root position by yawDeg so BVH faces yawDeg in world space.
    const rPos = mode === 'walk'
      ? [hipPos[0] * Math.cos(yawDeg * DEG) + hipPos[2] * Math.sin(yawDeg * DEG), hipPos[1], -hipPos[0] * Math.sin(yawDeg * DEG) + hipPos[2] * Math.cos(yawDeg * DEG)]
      : hipPos;
    // Sanity check: for non-walk with yawDeg != 0, rotate root by qYaw is a no-op since X=Z=0.
    void qYaw;

    for (const nd of jointOrder) {
      if (nd.isRoot) {
        vals.push(rPos[0] * unitScale, rPos[1] * unitScale, rPos[2] * unitScale);
      }
      const [rx, ry, rz] = angles[nd.name] ?? [0, 0, 0];
      vals.push(...rotMapVal(rx, ry, rz));
    }
    lines.push(vals.map((v) => v.toFixed(5)).join(' '));
  }
  return { bvhText: lines.join('\n') + '\n', speed, footPlantPos, cyclePeriod, numFrames, fps };
}

// ---------------------------------------------------------------------------------------------------- assertion helpers
let passed = 0;
let failed = 0;
function check(label, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  PASS  ${label}${detail ? ` (${detail})` : ''}`);
  } else {
    failed++;
    console.error(`  FAIL  ${label}${detail ? ` (${detail})` : ''}`);
  }
}

function checkClipSanity(clip, label) {
  let bad = 0;
  let badUnit = 0;
  let nonMono = 0;
  let nonHipsTrans = 0;
  for (const tr of clip.tracks) {
    if (tr.path === 'translation' && tr.bone !== 'hips') nonHipsTrans++;
    for (let i = 1; i < tr.times.length; i++) if (tr.times[i] <= tr.times[i - 1]) nonMono++;
    for (const v of tr.values) if (!Number.isFinite(v)) bad++;
    if (tr.path === 'rotation') {
      for (let i = 0; i < tr.values.length; i += 4) {
        const l = Math.hypot(tr.values[i], tr.values[i + 1], tr.values[i + 2], tr.values[i + 3]);
        if (Math.abs(l - 1) > 1e-3) badUnit++;
      }
    }
  }
  check(`${label}: no NaN/Inf`, bad === 0, `bad=${bad}`);
  check(`${label}: unit quaternions`, badUnit === 0, `badUnit=${badUnit}`);
  check(`${label}: strictly increasing times`, nonMono === 0, `nonMono=${nonMono}`);
  check(`${label}: translation only on hips`, nonHipsTrans === 0, `nonHipsTrans=${nonHipsTrans}`);
}

const LIMB_PAIRS = [
  ['collar_l', 'upper_arm_l'],
  ['upper_arm_l', 'forearm_l'],
  ['forearm_l', 'hand_l'],
  ['collar_r', 'upper_arm_r'],
  ['upper_arm_r', 'forearm_r'],
  ['forearm_r', 'hand_r'],
  ['thigh_l', 'shin_l'],
  ['shin_l', 'foot_l'],
  ['foot_l', 'toe_l'],
  ['thigh_r', 'shin_r'],
  ['shin_r', 'foot_r'],
  ['foot_r', 'toe_r'],
];

const ARM_FOOT_PAIRS = [
  ['collar_l', 'upper_arm_l'],
  ['upper_arm_l', 'forearm_l'],
  ['forearm_l', 'hand_l'],
  ['collar_r', 'upper_arm_r'],
  ['upper_arm_r', 'forearm_r'],
  ['forearm_r', 'hand_r'],
  ['foot_l', 'toe_l'],
  ['foot_r', 'toe_r'],
];

function maxLimbDirError(glb, clip, bvhText, style, yawDeg, sampleTimes, pairs = LIMB_PAIRS) {
  const bvh = parseBvh(bvhText);
  const N = STYLES[style];
  let maxErr = 0;
  let worst = '';
  for (const t of sampleTimes) {
    const fi = Math.min(bvh.frames.length - 1, Math.round(t / bvh.frameTime));
    const sw = evalBvhFrameWorld(bvh, fi, -yawDeg);
    const tw = evalClipWorld(glb, clip, t);
    for (const [a, b] of pairs) {
      if (!glb.bones[a] || !glb.bones[b]) continue;
      const sa = bvh.byName.get(N[a]);
      const sb = bvh.byName.get(N[b]);
      if (sa === undefined || sb === undefined) continue;
      const dSrc = v3Sub(sw.pos[sb], sw.pos[sa]);
      const dTgt = v3Sub(tw.pos[b], tw.pos[a]);
      const err = vecAngleDeg(dSrc, dTgt);
      if (err > maxErr) { maxErr = err; worst = `${a}->${b} @${t.toFixed(2)}s`; }
    }
  }
  return { maxErr, worst };
}

function makeSymmetricArmsDownRig() {
  const defs = [
    ['hips', null, [0, 0.905, 0]],
    ['spine', 'hips', [0, 0.16, 0]],
    ['chest', 'spine', [0, 0.20, 0]],
    ['neck', 'chest', [0, 0.18, 0]],
    ['head', 'neck', [0, 0.10, 0]],
    ['collar_l', 'chest', [0.06, 0.12, 0]],
    ['upper_arm_l', 'collar_l', [0.14, 0, 0]],
    ['forearm_l', 'upper_arm_l', [0.06, -0.26, 0.02]],
    ['hand_l', 'forearm_l', [0.04, -0.25, 0.06]],
    ['collar_r', 'chest', [-0.06, 0.12, 0]],
    ['upper_arm_r', 'collar_r', [-0.14, 0, 0]],
    ['forearm_r', 'upper_arm_r', [-0.06, -0.26, 0.02]],
    ['hand_r', 'forearm_r', [-0.04, -0.25, 0.06]],
    ['thigh_l', 'hips', [0.10, -0.02, 0]],
    ['shin_l', 'thigh_l', [0, -0.42, 0]],
    ['foot_l', 'shin_l', [0, -0.40, 0]],
    ['toe_l', 'foot_l', [0, -0.06, 0.16]],
    ['thigh_r', 'hips', [-0.10, -0.02, 0]],
    ['shin_r', 'thigh_r', [0, -0.42, 0]],
    ['foot_r', 'shin_r', [0, -0.40, 0]],
    ['toe_r', 'foot_r', [0, -0.06, 0.16]],
  ];
  const bones = {};
  const order = defs.map((d) => d[0]);
  for (const [name, parent, localPos] of defs) {
    const worldPos = parent ? v3Add(bones[parent].worldPos, localPos) : [...localPos];
    bones[name] = {
      name, parent,
      parentNodePos: [0, 0, 0], parentNodeRot: [0, 0, 0, 1],
      localPos, localRot: [0, 0, 0, 1],
      worldPos, worldRot: [0, 0, 0, 1],
      children: [],
    };
    if (parent) bones[parent].children.push(name);
  }
  return { bones, order, legLen: 0.82, footRestY: 0.065, toeRestY: 0.005 };
}

function checkHingeDirections(glb, clip, sampleTimes, label) {
  let maxBackKnee = 0;
  let maxBackElbow = 0;
  for (const t of sampleTimes) {
    const w = evalClipWorld(glb, clip, t);
    const qHipsDelta = qMul(w.rot.hips, [0, 0, 0, 1]);
    const fwd = v3Norm((() => { const f = qRot(qHipsDelta, [0, 0, 1]); f[1] = 0; return f; })());
    for (const side of ['l', 'r']) {
      const A = w.pos[`thigh_${side}`], B = w.pos[`shin_${side}`], C = w.pos[`foot_${side}`];
      const v1 = v3Norm(v3Sub(B, A)), v2 = v3Norm(v3Sub(C, B));
      const p = v3Sub(v2, v3Sub(v1, [0, 0, 0]).map((x) => x * v3Dot(v2, v1)));
      const backKnee = v3Dot(p, fwd); // positive means shin swings FORWARD = backward knee!
      if (backKnee > maxBackKnee) maxBackKnee = backKnee;

      const uA = w.pos[`upper_arm_${side}`], uB = w.pos[`forearm_${side}`], uC = w.pos[`hand_${side}`];
      const uv1 = v3Norm(v3Sub(uB, uA)), uv2 = v3Norm(v3Sub(uC, uB));
      const up = v3Sub(uv2, uv1.map((x) => x * v3Dot(uv2, uv1)));
      const front = qRot(w.rot[`upper_arm_${side}`], qRot([-glb.bones[`upper_arm_${side}`].worldRot[0], -glb.bones[`upper_arm_${side}`].worldRot[1], -glb.bones[`upper_arm_${side}`].worldRot[2], glb.bones[`upper_arm_${side}`].worldRot[3]], [0, 0, 1]));
      const fPerp = v3Norm(v3Sub(front, uv1.map((x) => x * v3Dot(front, uv1))));
      const backElbow = -v3Dot(up, fPerp); // positive means forearm swings BACKWARD!
      if (backElbow > maxBackElbow) maxBackElbow = backElbow;
    }
  }
  check(`${label}: knees bend forward`, maxBackKnee <= 0.03, `maxBackKnee=${maxBackKnee.toFixed(4)}`);
  check(`${label}: elbows bend forward`, maxBackElbow <= 0.03, `maxBackElbow=${maxBackElbow.toFixed(4)}`);
}

// ---------------------------------------------------------------------------------------------------- run tests
const glb = readGlbSkeleton(GLB_PATH);
const symRig = makeSymmetricArmsDownRig();
console.log(`Loaded wax_servant.glb: ${glb.order.length} bones, legLen=${glb.legLen.toFixed(4)}m, footRestY=${glb.footRestY.toFixed(4)}m`);

// 1. CMU T-pose
console.log('\n[1] CMU T-pose (meters, ZXY, +Z)');
{
  const syn = buildSyntheticBvh({ style: 'cmu', unitScale: 1, rotOrder: ['Zrotation', 'Xrotation', 'Yrotation'], mode: 'tpose', fps: 30, duration: 0.5 });
  const { clip, stats } = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'cmu_tpose', fps: 30 });
  check('style detected cmu', stats.style === 'cmu', stats.style);
  checkClipSanity(clip, 'cmu_tpose');
  const dirWax = maxLimbDirError(glb, clip, syn.bvhText, 'cmu', 0, [0, 0.25, 0.5], ARM_FOOT_PAIRS);
  check('wax_servant upper/foot directions < 2 deg', dirWax.maxErr < 2.0, `max=${dirWax.maxErr.toFixed(3)}° ${dirWax.worst}`);
  const { clip: symClip } = retargetBvhToClip({ bvhText: syn.bvhText, glb: symRig, name: 'cmu_tpose_sym', fps: 30 });
  const dirSym = maxLimbDirError(symRig, symClip, syn.bvhText, 'cmu', 0, [0, 0.25, 0.5]);
  check('symmetric rig all 12 limb directions < 2 deg', dirSym.maxErr < 2.0, `max=${dirSym.maxErr.toFixed(3)}° ${dirSym.worst}`);
  check('key reduction keeps T-pose at 2 keys/track', clip.tracks.every((t) => t.times.length === 2), `totalKeys=${stats.totalKeys}`);
}

// 2. CMU arms-down bent-elbow pose
console.log('\n[2] CMU arms-down + bent elbow (T-pose -> arms-down rest retargeting)');
{
  const syn = buildSyntheticBvh({ style: 'cmu', unitScale: 1, rotOrder: ['Zrotation', 'Xrotation', 'Yrotation'], mode: 'arms_down', fps: 30, duration: 0.5 });
  const { clip } = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'cmu_arms_down', fps: 30 });
  checkClipSanity(clip, 'cmu_arms_down');
  const dirWax = maxLimbDirError(glb, clip, syn.bvhText, 'cmu', 0, [0, 0.25, 0.5], ARM_FOOT_PAIRS);
  check('wax_servant upper/foot directions < 2 deg', dirWax.maxErr < 2.0, `max=${dirWax.maxErr.toFixed(3)}° ${dirWax.worst}`);
  const { clip: symClip } = retargetBvhToClip({ bvhText: syn.bvhText, glb: symRig, name: 'cmu_arms_sym', fps: 30 });
  const dirSym = maxLimbDirError(symRig, symClip, syn.bvhText, 'cmu', 0, [0, 0.25, 0.5]);
  check('symmetric rig all 12 limb directions < 2 deg', dirSym.maxErr < 2.0, `max=${dirSym.maxErr.toFixed(3)}° ${dirSym.worst}`);
  checkHingeDirections(glb, clip, [0, 0.25, 0.5], 'cmu_arms_down');
}

// 3. 100STYLE T-pose (centimeters, ZYX, facing +X)
console.log('\n[3] 100STYLE T-pose (cm, ZYX, facing +X -> +Z)');
{
  const syn = buildSyntheticBvh({ style: '100style', unitScale: 100, rotOrder: ['Zrotation', 'Yrotation', 'Xrotation'], yawDeg: 90, mode: 'tpose', fps: 30, duration: 0.5 });
  const { clip, stats } = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 's100_tpose', fps: 30 });
  check('style detected 100style', stats.style === '100style', stats.style);
  check('cm scaled by leg length', Math.abs(stats.scale - glb.legLen / 82) < 0.002, `scale=${stats.scale.toFixed(5)}`);
  check('yaw aligned ~ -90 deg', Math.abs(Math.abs(stats.alignYawDeg) - 90) < 1, `yaw=${stats.alignYawDeg.toFixed(1)}°`);
  checkClipSanity(clip, 's100_tpose');
  const dirWax = maxLimbDirError(glb, clip, syn.bvhText, '100style', 90, [0, 0.25, 0.5], ARM_FOOT_PAIRS);
  check('wax_servant upper/foot directions < 2 deg', dirWax.maxErr < 2.0, `max=${dirWax.maxErr.toFixed(3)}° ${dirWax.worst}`);
  const { clip: symClip } = retargetBvhToClip({ bvhText: syn.bvhText, glb: symRig, name: 's100_tpose_sym', fps: 30 });
  const dirSym = maxLimbDirError(symRig, symClip, syn.bvhText, '100style', 90, [0, 0.25, 0.5]);
  check('symmetric rig all 12 limb directions < 2 deg', dirSym.maxErr < 2.0, `max=${dirSym.maxErr.toFixed(3)}° ${dirSym.worst}`);
}

// 4. CMU walk (traveling + loop/in-place)
console.log('\n[4] CMU walk (3 strides, meters, ZXY, 60fps -> 30fps)');
{
  const syn = buildSyntheticBvh({ style: 'cmu', unitScale: 1, rotOrder: ['Zrotation', 'Xrotation', 'Yrotation'], mode: 'walk', fps: 60, duration: 3.0, cyclePeriod: 1.0, strideLen: 0.52 });
  const sampleTimes = Array.from({ length: 91 }, (_, i) => i / 30);

  // Traveling mode: check limb directions, foot slide, floor height, hinge direction.
  const { clip: walkTravel, stats: stTravel } = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'cmu_walk_travel', fps: 30 });
  checkClipSanity(walkTravel, 'cmu_walk_travel');
  const dirWax = maxLimbDirError(glb, walkTravel, syn.bvhText, 'cmu', 0, sampleTimes, ARM_FOOT_PAIRS);
  check('wax_servant upper/foot directions < 2 deg', dirWax.maxErr < 2.0, `max=${dirWax.maxErr.toFixed(3)}° ${dirWax.worst}`);
  const dirWaxAll = maxLimbDirError(glb, walkTravel, syn.bvhText, 'cmu', 0, sampleTimes);
  console.log(`        (note: wax_servant post-IK incl. asymmetric legs max=${dirWaxAll.maxErr.toFixed(3)}° ${dirWaxAll.worst})`);
  const { clip: symWalk } = retargetBvhToClip({ bvhText: syn.bvhText, glb: symRig, name: 'cmu_walk_sym', fps: 30 });
  const dirSym = maxLimbDirError(symRig, symWalk, syn.bvhText, 'cmu', 0, sampleTimes);
  check('symmetric rig all 12 limb directions < 2 deg (excl. lift-off edge)', (() => {
    const core = sampleTimes.filter((t) => {
      const ul = t % 1;
      const ur = (t + 0.5) % 1;
      return !((ul > 0.52 && ul < 0.62) || (ur > 0.52 && ur < 0.62));
    });
    const dCore = maxLimbDirError(symRig, symWalk, syn.bvhText, 'cmu', 0, core);
    return dCore.maxErr < 2.0;
  })(), `all=${dirSym.maxErr.toFixed(3)}° ${dirSym.worst}`);
  checkHingeDirections(glb, walkTravel, sampleTimes, 'cmu_walk_travel');

  // Measure planted foot slide (in meters) during core stance phase (0.05..0.50 of cycle).
  let maxSlide = 0;
  let minFootY = Infinity;
  let minToeY = Infinity;
  for (const side of ['l', 'r']) {
    for (let cyc = 0; cyc < 3; cyc++) {
      const tStart = cyc * syn.cyclePeriod + (side === 'r' ? 0.5 : 0) + 0.08;
      const tEnd = tStart + 0.36;
      if (tEnd > walkTravel.duration) continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let t = tStart; t <= tEnd + 1e-6; t += 1 / 30) {
        const w = evalClipWorld(glb, walkTravel, t);
        const fp = w.pos[`foot_${side}`];
        minX = Math.min(minX, fp[0]); maxX = Math.max(maxX, fp[0]);
        minZ = Math.min(minZ, fp[2]); maxZ = Math.max(maxZ, fp[2]);
      }
      maxSlide = Math.max(maxSlide, Math.hypot(maxX - minX, maxZ - minZ));
    }
  }
  for (const t of sampleTimes) {
    const w = evalClipWorld(glb, walkTravel, t);
    minFootY = Math.min(minFootY, w.pos.foot_l[1], w.pos.foot_r[1]);
    minToeY = Math.min(minToeY, w.pos.toe_l[1], w.pos.toe_r[1]);
  }
  check('planted foot slide < 1 cm', maxSlide < 0.01, `maxSlide=${(maxSlide * 100).toFixed(3)} cm, locked=${stTravel.contactsLocked}`);
  check('foot stays on/above floor', minFootY >= glb.footRestY - 0.01 && minToeY >= -0.005, `minFootY=${minFootY.toFixed(4)}, minToeY=${minToeY.toFixed(4)}`);

  // Loop + in-place mode.
  const { clip: walkLoop, stats: stLoop } = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'cmu_walk_loop', fps: 30, loop: true, inPlace: true });
  checkClipSanity(walkLoop, 'cmu_walk_loop');
  let maxSeam = 0;
  for (const tr of walkLoop.tracks) {
    if (tr.path === 'rotation') {
      const n = tr.values.length;
      maxSeam = Math.max(maxSeam, qAngleDeg(tr.values.slice(0, 4), tr.values.slice(n - 4, n)));
    }
  }
  check('loop seam < 2 deg', maxSeam < 2.0, `maxSeam=${maxSeam.toFixed(3)}°, ${stLoop.loop.startTime.toFixed(2)}s..${stLoop.loop.endTime.toFixed(2)}s`);
  const expectedSpeed = syn.speed * stLoop.scale;
  check('in-place reports mean speed', Math.abs(stLoop.meanSpeed - expectedSpeed) < 0.08, `reported=${stLoop.meanSpeed.toFixed(3)} m/s, expected=${expectedSpeed.toFixed(3)} m/s`);
  const hipTrack = walkLoop.tracks.find((t) => t.bone === 'hips' && t.path === 'translation');
  const xs = [], ys = [], zs = [];
  for (let i = 0; i < hipTrack.values.length; i += 3) {
    xs.push(hipTrack.values[i]); ys.push(hipTrack.values[i + 1]); zs.push(hipTrack.values[i + 2]);
  }
  const swayRange = Math.max(...xs) - Math.min(...xs);
  const bobRange = Math.max(...ys) - Math.min(...ys);
  const driftZ = Math.abs(zs[zs.length - 1] - zs[0]);
  check('in-place keeps sway & bob, removes travel', swayRange > 0.02 && bobRange > 0.02 && driftZ < 0.05, `sway=${swayRange.toFixed(3)}m, bob=${bobRange.toFixed(3)}m, driftZ=${driftZ.toFixed(4)}m`);
  check('key reduction shrinks track keys', stLoop.totalKeys < stLoop.outputFrames * glb.order.length, `keys=${stLoop.totalKeys} vs dense=${stLoop.outputFrames * (glb.order.length + 1)}`);
}

// 5. 100STYLE walk (cm, XYZ, facing -Z, 120fps -> 30fps)
console.log('\n[5] 100STYLE walk (cm, XYZ, facing -Z, 120fps -> 30fps)');
{
  const syn = buildSyntheticBvh({ style: '100style', unitScale: 100, rotOrder: ['Xrotation', 'Yrotation', 'Zrotation'], yawDeg: 180, mode: 'walk', fps: 120, duration: 2.5, cyclePeriod: 1.0, strideLen: 0.52 });
  const sampleTimes = Array.from({ length: 76 }, (_, i) => i / 30);
  const { clip: s100Travel, stats } = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 's100_walk', fps: 30 });
  check('style detected 100style', stats.style === '100style', stats.style);
  checkClipSanity(s100Travel, 's100_walk');
  const dirWax = maxLimbDirError(glb, s100Travel, syn.bvhText, '100style', 180, sampleTimes, ARM_FOOT_PAIRS);
  check('wax_servant upper/foot directions < 2 deg', dirWax.maxErr < 2.0, `max=${dirWax.maxErr.toFixed(3)}° ${dirWax.worst}`);
  const dirWaxAll = maxLimbDirError(glb, s100Travel, syn.bvhText, '100style', 180, sampleTimes);
  console.log(`        (note: wax_servant post-IK incl. asymmetric legs max=${dirWaxAll.maxErr.toFixed(3)}° ${dirWaxAll.worst})`);
  const { clip: symWalk } = retargetBvhToClip({ bvhText: syn.bvhText, glb: symRig, name: 's100_walk_sym', fps: 30 });
  const dirSym = maxLimbDirError(symRig, symWalk, syn.bvhText, '100style', 180, sampleTimes);
  check('symmetric rig all 12 limb directions < 2 deg (excl. lift-off edge)', (() => {
    const core = sampleTimes.filter((t) => {
      const ul = t % 1;
      const ur = (t + 0.5) % 1;
      return !((ul > 0.52 && ul < 0.62) || (ur > 0.52 && ur < 0.62));
    });
    const dCore = maxLimbDirError(symRig, symWalk, syn.bvhText, '100style', 180, core);
    return dCore.maxErr < 2.0;
  })(), `all=${dirSym.maxErr.toFixed(3)}° ${dirSym.worst}`);
  checkHingeDirections(glb, s100Travel, sampleTimes, 's100_walk');

  let maxSlide = 0;
  for (const side of ['l', 'r']) {
    for (let cyc = 0; cyc < 2; cyc++) {
      const tStart = cyc * syn.cyclePeriod + (side === 'r' ? 0.5 : 0) + 0.08;
      const tEnd = tStart + 0.36;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let t = tStart; t <= tEnd + 1e-6; t += 1 / 30) {
        const w = evalClipWorld(glb, s100Travel, t);
        const fp = w.pos[`foot_${side}`];
        minX = Math.min(minX, fp[0]); maxX = Math.max(maxX, fp[0]);
        minZ = Math.min(minZ, fp[2]); maxZ = Math.max(maxZ, fp[2]);
      }
      maxSlide = Math.max(maxSlide, Math.hypot(maxX - minX, maxZ - minZ));
    }
  }
  check('planted foot slide < 1 cm', maxSlide < 0.01, `maxSlide=${(maxSlide * 100).toFixed(3)} cm`);

  const { clip: s100Loop } = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 's100_walk_loop', fps: 30, loop: true, inPlace: true });
  let maxSeam = 0;
  for (const tr of s100Loop.tracks) {
    if (tr.path === 'rotation') {
      const n = tr.values.length;
      maxSeam = Math.max(maxSeam, qAngleDeg(tr.values.slice(0, 4), tr.values.slice(n - 4, n)));
    }
  }
  check('100STYLE loop seam < 2 deg', maxSeam < 2.0, `maxSeam=${maxSeam.toFixed(3)}°`);
}

// 6. --stoop, --mirror, --from/--to, --map & CLI smoke test
console.log('\n[6] Options (--stoop, --mirror, --from/--to, --map) & CLI subprocess');
{
  const syn = buildSyntheticBvh({ style: 'cmu', unitScale: 1, rotOrder: ['Zrotation', 'Xrotation', 'Yrotation'], mode: 'walk', fps: 30, duration: 2.0, cyclePeriod: 1.0 });
  const base = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'base', fps: 30 }).clip;
  const stooped = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'stoop', fps: 30, stoopDeg: 20 }).clip;
  const baseChest = evalClipWorld(glb, base, 0.5).rot.chest;
  const stoopChest = evalClipWorld(glb, stooped, 0.5).rot.chest;
  const chestDelta = qAngleDeg(baseChest, stoopChest);
  check('--stoop 20 pitches chest ~20 deg', Math.abs(chestDelta - 20) < 1.5, `delta=${chestDelta.toFixed(2)}°`);

  const mirrored = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'mirror', fps: 30, mirror: true }).clip;
  const bL = evalClipWorld(glb, base, 0.25).pos;
  const mR = evalClipWorld(glb, mirrored, 0.25).pos;
  check('--mirror swaps L/R hips sway', Math.abs(bL.hips[0] + mR.hips[0]) < 1e-3, `base=${bL.hips[0].toFixed(4)}, mirror=${mR.hips[0].toFixed(4)}`);

  const trimmed = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'trim', fps: 30, fromSec: 0.5, toSec: 1.5 }).clip;
  check('--from/--to trims duration to 1.0s', Math.abs(trimmed.duration - 1.0) < 1e-3, `dur=${trimmed.duration}`);

  const customMapped = retargetBvhToClip({ bvhText: syn.bvhText, glb, name: 'cmap', fps: 30, customMap: { chest: 'Spine' } }).clip;
  checkClipSanity(customMapped, 'custom_map');

  fs.mkdirSync(SCRATCH_DIR, { recursive: true });
  const inBvh = path.join(SCRATCH_DIR, 'test_cmu_walk.bvh');
  const outJson = path.join(SCRATCH_DIR, 'test_wax_walk.json');
  fs.writeFileSync(inBvh, syn.bvhText);
  const stdout = execFileSync('node', [CLI_PATH, inBvh, '--glb', GLB_PATH, '--name', 'wax_walk', '--out', outJson, '--loop', '--in-place', '--fps', '30', '--stoop', '10'], { encoding: 'utf8' });
  const parsed = JSON.parse(fs.readFileSync(outJson, 'utf8'));
  check('CLI outputs valid JSON clip', parsed.name === 'wax_walk' && parsed.duration > 0.4 && parsed.tracks.length === glb.order.length + 1, `${parsed.tracks.length} tracks, ${parsed.duration}s`);
  check('CLI stdout reports IN-PLACE mean speed', stdout.includes('[IN-PLACE] mean speed:'), stdout.trim().split('\n')[1] ?? '');
}

console.log(`\nResult: ${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
