#!/usr/bin/env node
/**
 * Unit, physical behavior, determinism, and performance tests for engine/src/ai/coatSim.js.
 * Builds synthetic wax_servant skeletons in Node (no browser, no Blender) and exits 1 on failure.
 */
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import * as THREE from '../engine/node_modules/three/build/three.module.js';
import { createCoatSim } from '../engine/src/ai/coatSim.js';

/**
 * Builds a synthetic wax_servant skeleton matching the 1.78 m rig (+Y up, +Z forward, +X left):
 * hips, spine, chest, thighs, shins, feet, plus `nChains` coat chains of `nJoints` bones
 * arranged round the skirt from front-left over the back to front-right.
 */
function buildRig({ nChains = 8, nJoints = 4, blenderBindAxes = false } = {}) {
  const root = new THREE.Group();
  const bones = new Map();

  const makeBone = (name, parent, wx, wy, wz, localQ = null) => {
    const b = new THREE.Bone();
    b.name = name;
    if (parent) {
      root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
      const lp = new THREE.Vector3(wx, wy, wz).applyMatrix4(inv);
      b.position.copy(lp);
      parent.add(b);
    } else {
      b.position.set(wx, wy, wz);
      root.add(b);
    }
    if (localQ) b.quaternion.copy(localQ);
    bones.set(name, b);
    return b;
  };

  const hips = makeBone('hips', null, 0, 0.92, 0);
  const spine = makeBone('spine', hips, 0, 1.08, -0.01);
  makeBone('chest', spine, 0, 1.28, 0);

  for (const [s, sx] of [['l', 1], ['r', -1]]) {
    const thigh = makeBone(`thigh_${s}`, hips, sx * 0.105, 0.90, 0);
    const shin = makeBone(`shin_${s}`, thigh, sx * 0.110, 0.485, 0.01);
    makeBone(`foot_${s}`, shin, sx * 0.112, 0.085, -0.01);
  }

  // Coat chains: front-left (+X, +Z) over left, back (-Z), right to front-right (-X, +Z).
  // Angle 0 = +Z (front), sweeping clockwise around +Y from +gap to 2*pi - gap.
  const gap = 0.48; // front cutaway opening (~27.5 deg each side)
  const yTop = 0.93;
  const yBot = 0.42;
  const qDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);

  for (let c = 0; c < nChains; c++) {
    const u = nChains > 1 ? c / (nChains - 1) : 0.5;
    const ang = gap + u * (Math.PI * 2 - 2 * gap);
    const sx = Math.sin(ang);
    const cz = Math.cos(ang);
    let parent = hips;

    for (let j = 0; j < nJoints; j++) {
      const f = nJoints > 1 ? j / (nJoints - 1) : 0;
      const y = yTop + (yBot - yTop) * f;
      const rx = 0.175 + 0.075 * f;
      const rz = 0.145 + 0.075 * f;
      const wx = sx * rx;
      const wz = cz * rz - 0.015 * f;
      const q = blenderBindAxes ? (j === 0 ? qDown : new THREE.Quaternion()) : null;
      parent = makeBone(`coat_${c}_${j}`, parent, wx, y, wz, q);
    }
  }

  root.updateMatrixWorld(true);
  const bone = (n) => bones.get(n) ?? null;
  return { root, bone, bones, nChains, nJoints };
}

/** Poses a walking stride on the synthetic rig at time `t` with blend `amp` in [0, 1]. */
function poseWalk(rig, t, amp = 1) {
  const { bone } = rig;
  const freq = 4.6;
  const phase = t * freq;
  const swing = Math.sin(phase) * 0.62 * amp; // ~35.5 deg thigh swing at full speed
  const bob = Math.abs(Math.sin(phase)) * 0.025 * amp;

  bone('hips').position.set(0, 0.92 + bob, 0);
  bone('hips').rotation.set(0.05 * amp, Math.sin(phase) * 0.08 * amp, Math.cos(phase) * 0.04 * amp);

  bone('thigh_l').rotation.set(-swing, 0, 0);
  bone('shin_l').rotation.set(Math.max(0, Math.sin(phase + 0.7)) * 0.85 * amp, 0, 0);

  bone('thigh_r').rotation.set(swing, 0, 0);
  bone('shin_r').rotation.set(Math.max(0, Math.sin(phase + Math.PI + 0.7)) * 0.85 * amp, 0, 0);
}

/** Returns world positions of all coat bones in a flat array of Vector3. */
function coatBoneWorldPositions(rig) {
  rig.root.updateMatrixWorld(true);
  const out = [];
  for (let c = 0; c < rig.nChains; c++) {
    for (let j = 0; j < rig.nJoints; j++) {
      out.push(rig.bone(`coat_${c}_${j}`).getWorldPosition(new THREE.Vector3()));
    }
  }
  return out;
}

/** Average hem (last joint) Z relative to hips Z across all chains. */
function meanHemRelZ(rig) {
  rig.root.updateMatrixWorld(true);
  const hipsZ = rig.bone('hips').getWorldPosition(new THREE.Vector3()).z;
  const v = new THREE.Vector3();
  let sum = 0;
  for (let c = 0; c < rig.nChains; c++) {
    rig.bone(`coat_${c}_${rig.nJoints - 1}`).getWorldPosition(v);
    sum += v.z - hipsZ;
  }
  return sum / rig.nChains;
}

/** Independently checks coat bone world positions against simple leg/pelvis capsules. */
function maxBoneCapsulePenetration(rig) {
  rig.root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const p = (n) => rig.bone(n).getWorldPosition(new THREE.Vector3());
  const thL = p('thigh_l'), shL = p('shin_l'), ftL = p('foot_l');
  const thR = p('thigh_r'), shR = p('shin_r'), ftR = p('foot_r');
  const caps = [
    [thL.clone().lerp(shL, 0.08), shL, 0.075],
    [thR.clone().lerp(shR, 0.08), shR, 0.075],
    [shL, ftL, 0.058],
    [shR, ftR, 0.058],
  ];
  const ab = new THREE.Vector3(), ap = new THREE.Vector3(), closest = new THREE.Vector3();
  let maxPen = 0;
  for (let c = 0; c < rig.nChains; c++) {
    for (let j = 1; j < rig.nJoints; j++) {
      rig.bone(`coat_${c}_${j}`).getWorldPosition(v);
      for (const [a, b, r] of caps) {
        ab.subVectors(b, a);
        ap.subVectors(v, a);
        const t = Math.max(0, Math.min(1, ap.dot(ab) / (ab.lengthSq() || 1)));
        closest.copy(a).addScaledVector(ab, t);
        const pen = r - v.distanceTo(closest);
        if (pen > maxPen) maxPen = pen;
      }
    }
  }
  return maxPen;
}

const results = [];
let failed = 0;

function test(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    failed++;
    results.push({ name, ok: false, detail: err.message });
    console.error(`FAIL  ${name} — ${err.message}`);
  }
}

// 1. Missing coat bones -> null
test('returns null when coat bones are missing', () => {
  const rig = buildRig({ nChains: 0, nJoints: 0 });
  const sim = createCoatSim({ root: rig.root, bone: rig.bone });
  assert.equal(sim, null);
  return 'returned null';
});

// 2. Arbitrary chain and joint counts
test('supports arbitrary chain and joint counts', () => {
  const rig = buildRig({ nChains: 5, nJoints: 3 });
  const sim = createCoatSim({ root: rig.root, bone: rig.bone });
  assert.ok(sim);
  for (let i = 0; i < 60; i++) sim.update(1 / 60);
  const st = sim.stats();
  assert.equal(st.chains, 5);
  assert.equal(st.joints, 3);
  assert.equal(st.particles, 20);
  assert.ok(Number.isFinite(st.maxSpeed));
  return `${st.chains}x${st.joints} (${st.particles} particles, speed ${(st.maxSpeed * 1000).toFixed(3)} mm/s)`;
});

// 3. At rest stays still (< 1 mm/s after 2 s)
test('at rest stays still (< 1 mm/s after 2 s)', () => {
  const rig = buildRig();
  const sim = createCoatSim({ root: rig.root, bone: rig.bone });
  assert.ok(sim);
  const dt = 1 / 60;
  for (let i = 0; i < 120; i++) sim.update(dt);
  const st = sim.stats();
  assert.ok(st.maxSpeed < 0.001, `expected maxSpeed < 0.001 m/s, got ${st.maxSpeed.toFixed(6)} m/s`);

  // Verify no jitter over an extra 0.5 s at rest.
  const snapA = coatBoneWorldPositions(rig);
  for (let i = 0; i < 30; i++) sim.update(dt);
  const snapB = coatBoneWorldPositions(rig);
  let maxDrift = 0;
  for (let i = 0; i < snapA.length; i++) maxDrift = Math.max(maxDrift, snapA[i].distanceTo(snapB[i]));
  assert.ok(maxDrift < 0.0005, `expected rest drift < 0.5 mm, got ${(maxDrift * 1000).toFixed(3)} mm`);
  return `maxSpeed=${(st.maxSpeed * 1000).toFixed(4)} mm/s, drift=${(maxDrift * 1000).toFixed(4)} mm`;
});

// 4. Walk with swinging thighs: no particle inside a capsule by > 5 mm
test('walk with swinging thighs stays outside leg/pelvis capsules (<= 5 mm)', () => {
  const rig = buildRig();
  const sim = createCoatSim({ root: rig.root, bone: rig.bone });
  const dt = 1 / 60;
  let worstSimPen = 0;
  let worstBonePen = 0;
  let maxDisp = 0;

  for (let i = 0; i < 180; i++) {
    const t = i * dt;
    rig.root.position.z += 1.45 * dt;
    poseWalk(rig, t, 1);
    sim.update(dt);
    const st = sim.stats();
    if (st.maxPenetration > worstSimPen) worstSimPen = st.maxPenetration;
    if (st.hemDisp > maxDisp) maxDisp = st.hemDisp;
    const bp = maxBoneCapsulePenetration(rig);
    if (bp > worstBonePen) worstBonePen = bp;
  }

  assert.ok(worstSimPen <= 0.005, `particle capsule penetration ${(worstSimPen * 1000).toFixed(2)} mm > 5 mm`);
  assert.ok(worstBonePen <= 0.005, `bone capsule penetration ${(worstBonePen * 1000).toFixed(2)} mm > 5 mm`);
  assert.ok(maxDisp > 0.025, `coat barely moved during walk: max hemDisp=${(maxDisp * 1000).toFixed(1)} mm`);
  return `maxParticlePen=${(worstSimPen * 1000).toFixed(2)} mm, maxBonePen=${(worstBonePen * 1000).toFixed(2)} mm, hemSwing=${(maxDisp * 1000).toFixed(1)} mm`;
});

// 5. Sudden stop: hem overshoots then settles in under 1.5 s
test('sudden stop overshoots forward then settles in < 1.5 s', () => {
  const rig = buildRig();
  const sim = createCoatSim({ root: rig.root, bone: rig.bone });
  const dt = 1 / 60;

  // Measure settled resting hem Z relative to hips first.
  for (let i = 0; i < 120; i++) sim.update(dt);
  const restRelZ = meanHemRelZ(rig);

  // Walk briskly forward at 1.9 m/s for 1.5 s.
  for (let i = 0; i < 90; i++) {
    rig.root.position.z += 1.9 * dt;
    poseWalk(rig, i * dt, 1);
    sim.update(dt);
  }
  const walkingRelZ = meanHemRelZ(rig);

  // Sudden stop: hips stop and legs return to neutral stance over 0.1 s.
  rig.bone('hips').position.set(0, 0.92, 0);
  rig.bone('hips').rotation.set(0, 0, 0);
  for (const n of ['thigh_l', 'thigh_r', 'shin_l', 'shin_r']) rig.bone(n).rotation.set(0, 0, 0);

  let peakOvershoot = -Infinity;
  let peakTime = 0;
  let settleTime = null;

  for (let i = 1; i <= 120; i++) { // 2.0 s post-stop
    const t = i * dt;
    sim.update(dt);
    const relZ = meanHemRelZ(rig);
    const overshoot = relZ - restRelZ;
    if (overshoot > peakOvershoot) {
      peakOvershoot = overshoot;
      peakTime = t;
    }
    const st = sim.stats();
    if (settleTime === null && t > peakTime + 0.05 && st.maxSpeed < 0.025 && Math.abs(overshoot) < 0.01) {
      settleTime = t;
    }
  }

  assert.ok(walkingRelZ < restRelZ - 0.01, `coat should lag while walking (walk=${walkingRelZ.toFixed(3)}, rest=${restRelZ.toFixed(3)})`);
  assert.ok(peakOvershoot > 0.015, `expected forward overshoot > 15 mm, got ${(peakOvershoot * 1000).toFixed(1)} mm`);
  assert.ok(settleTime !== null && settleTime < 1.5, `expected settle < 1.5 s, got ${settleTime}`);
  return `lag=${((restRelZ - walkingRelZ) * 1000).toFixed(1)} mm, overshoot=${(peakOvershoot * 1000).toFixed(1)} mm @ ${peakTime.toFixed(2)} s, settled=${settleTime.toFixed(2)} s`;
});

// 5b. Face down, legs apart: the cloth lies on the legs instead of slipping through between them
test('lying on his face, tails stay on top of the thighs and side panels outside them', () => {
  const rig = buildRig(), sim = createCoatSim({ root: rig.root, bone: rig.bone });
  for (let i = 0; i < 180; i++) {
    const k = Math.min(1, i / 40);
    rig.bone('hips').position.set(0, 0.92 - 0.77 * k, 0.3 * k);
    rig.bone('hips').rotation.set(1.5 * k, 0, 0);
    rig.bone('thigh_l').rotation.set(0, 0, 0.12 * k);
    rig.bone('thigh_r').rotation.set(0, 0, -0.12 * k);
    sim.update(1 / 60);
  }
  const at = (n) => rig.bone(n).getWorldPosition(new THREE.Vector3());
  let least = Infinity;
  for (const [c, s, k] of [[3, 'l', 1], [4, 'r', 1], [2, 'l', 0], [5, 'r', 0]]) for (const j of [1, 2, 3]) {
    const p = at(`coat_${c}_${j}`), a = at(`thigh_${s}`), b = at(`shin_${s}`);
    const on = a.lerp(b, Math.min(1, Math.max(0, (p.z - a.z) / (b.z - a.z))));
    least = Math.min(least, k ? p.y - on.y : (s === 'l' ? 1 : -1) * (p.x - on.x));
  }
  assert.ok(least > 0.03, `a panel is only ${(least * 1000).toFixed(0)} mm clear of its leg's middle`);
  return `least clearance=${(least * 1000).toFixed(0)} mm`;
});

// 6. Kneel and lie down: nothing under the floor y = 0
test('kneel and lie down keep all particles and bones above floor (y >= 0)', () => {
  const rig = buildRig();
  const sim = createCoatSim({ root: rig.root, bone: rig.bone });
  const dt = 1 / 60;
  let minPartY = Infinity;
  let minBoneY = Infinity;

  const checkFloor = () => {
    const st = sim.stats();
    if (st.minY < minPartY) minPartY = st.minY;
    for (const p of coatBoneWorldPositions(rig)) {
      if (p.y < minBoneY) minBoneY = p.y;
    }
  };

  // Smoothly kneel over 0.6 s, hold 1.4 s.
  for (let i = 0; i < 120; i++) {
    const k = Math.min(1, i / 36);
    rig.bone('hips').position.set(0, 0.92 - 0.46 * k, 0);
    rig.bone('hips').rotation.set(0.28 * k, 0, 0);
    rig.bone('thigh_l').rotation.set(-1.15 * k, 0, 0);
    rig.bone('shin_l').rotation.set(2.15 * k, 0, 0);
    rig.bone('thigh_r').rotation.set(-0.95 * k, 0, 0);
    rig.bone('shin_r').rotation.set(1.95 * k, 0, 0);
    sim.update(dt);
    checkFloor();
  }

  // Smoothly collapse to lying flat on back over 0.5 s, hold 1.5 s.
  for (let i = 0; i < 120; i++) {
    const k = Math.min(1, i / 30);
    rig.bone('hips').position.set(0, 0.46 - 0.32 * k, -0.25 * k);
    rig.bone('hips').rotation.set(0.28 * (1 - k) - 1.52 * k, 0, 0);
    rig.bone('thigh_l').rotation.set(-1.15 * (1 - k) + 0.1 * k, 0, 0.08 * k);
    rig.bone('shin_l').rotation.set(2.15 * (1 - k) + 0.15 * k, 0, 0);
    rig.bone('thigh_r').rotation.set(-0.95 * (1 - k) + 0.05 * k, 0, -0.08 * k);
    rig.bone('shin_r').rotation.set(1.95 * (1 - k) + 0.1 * k, 0, 0);
    sim.update(dt);
    checkFloor();
  }

  assert.ok(minPartY >= 0, `particle dipped below floor: minY=${minPartY.toFixed(5)}`);
  assert.ok(minBoneY >= 0, `bone dipped below floor: minY=${minBoneY.toFixed(5)}`);
  return `minParticleY=${(minPartY * 1000).toFixed(2)} mm, minBoneY=${(minBoneY * 1000).toFixed(2)} mm`;
});

// 7. Swing clamp & teleport reset
test('swing never flips above waist and teleports (> 0.6 m) reset cleanly', () => {
  const rig = buildRig();
  const sim = createCoatSim({ root: rig.root, bone: rig.bone });
  const dt = 1 / 60;

  // Violent spin + lunge
  let maxAboveWaist = -Infinity;
  const v0 = new THREE.Vector3(), vj = new THREE.Vector3();
  for (let i = 0; i < 60; i++) {
    rig.root.rotation.y += 14 * dt;
    rig.root.position.x += Math.sin(i * 0.5) * 0.15;
    sim.update(dt);
    rig.root.updateMatrixWorld(true);
    for (let c = 0; c < rig.nChains; c++) {
      rig.bone(`coat_${c}_0`).getWorldPosition(v0);
      for (let j = 1; j < rig.nJoints; j++) {
        rig.bone(`coat_${c}_${j}`).getWorldPosition(vj);
        maxAboveWaist = Math.max(maxAboveWaist, vj.y - v0.y);
      }
    }
  }
  assert.ok(maxAboveWaist <= 0.001, `coat flipped above waist: +${(maxAboveWaist * 1000).toFixed(2)} mm`);

  // Teleport 2.0 m in a single frame
  const resetsBefore = sim.stats().resets;
  rig.root.position.set(2.5, 0, -1.5);
  rig.root.rotation.y = 0;
  sim.update(dt);
  const stAfter = sim.stats();
  assert.equal(stAfter.resets, resetsBefore + 1, 'expected teleport reset');
  assert.equal(stAfter.maxSpeed, 0, 'expected zero velocity immediately after teleport reset');
  return `maxAboveWaist=${(maxAboveWaist * 1000).toFixed(1)} mm, teleport resets=${stAfter.resets}`;
});

// 8. Front opening (7-0) and back slit (3-4 below y 0.80) part freely while sewn sides limit stretch
test('front opening and back slit part freely while sewn seams resist stretch', () => {
  const rig = buildRig();
  const sim = createCoatSim({ root: rig.root, bone: rig.bone });
  const dt = 1 / 60;
  const distBetween = (a, b) => rig.bone(a).getWorldPosition(new THREE.Vector3()).distanceTo(rig.bone(b).getWorldPosition(new THREE.Vector3()));
  const restFront = distBetween('coat_0_3', 'coat_7_3');
  const restSlit = distBetween('coat_3_3', 'coat_4_3');
  const restSide = distBetween('coat_1_3', 'coat_2_3');

  // Wide split stride: left leg kicks forward-left, right leg kicks far back-right -> splits front opening and back slit.
  let maxFrontRatio = 1, maxSlitRatio = 1, maxSideRatio = 1;
  for (let i = 0; i < 90; i++) {
    const k = Math.min(1, i / 20);
    rig.bone('thigh_l').rotation.set(-0.95 * k, 0, 0.35 * k);
    rig.bone('shin_l').rotation.set(0.15 * k, 0, 0);
    rig.bone('thigh_r').rotation.set(1.05 * k, 0, -0.35 * k);
    rig.bone('shin_r').rotation.set(0.20 * k, 0, 0);
    sim.update(dt);
    maxFrontRatio = Math.max(maxFrontRatio, distBetween('coat_0_3', 'coat_7_3') / restFront);
    maxSlitRatio = Math.max(maxSlitRatio, distBetween('coat_3_3', 'coat_4_3') / restSlit);
    maxSideRatio = Math.max(maxSideRatio, distBetween('coat_1_3', 'coat_2_3') / restSide);
  }

  assert.ok(maxFrontRatio > 1.25, `front opening did not part freely: ${maxFrontRatio.toFixed(2)}x`);
  assert.ok(maxSlitRatio > 1.25, `back slit did not part freely: ${maxSlitRatio.toFixed(2)}x`);
  assert.ok(maxSideRatio < 1.10, `sewn side panel over-stretched: ${maxSideRatio.toFixed(2)}x`);
  return `front=${maxFrontRatio.toFixed(2)}x, backSlit=${maxSlitRatio.toFixed(2)}x, sewnSide=${maxSideRatio.toFixed(2)}x`;
});

// 9. 30 fps vs 120 fps end within 2 cm (checked both mid-walk at 1.0 s and at end 2.0 s)
test('30 fps vs 120 fps end within 2 cm', () => {
  const runAt = (fps) => {
    const rig = buildRig();
    const sim = createCoatSim({ root: rig.root, bone: rig.bone });
    const dt = 1 / fps;
    const totalFrames = Math.round(2.0 * fps);
    const midFrame = Math.round(1.0 * fps);
    let mid = null;
    for (let i = 1; i <= totalFrames; i++) {
      const t = i * dt;
      // Smooth continuous walk + turn + deceleration to a stop over 2.0 s (exact analytical z(t)).
      const amp = t < 0.2 ? t / 0.2 : (t < 1.3 ? 1 : Math.max(0, 1 - (t - 1.3) / 0.35));
      let zPos = 0;
      if (t <= 0.2) zPos = 0.5 * (t * t / 0.2);
      else if (t <= 1.3) zPos = 0.1 + (t - 0.2);
      else {
        const u = Math.min(t - 1.3, 0.35);
        zPos = 1.2 + u - 0.5 * (u * u / 0.35);
      }
      rig.root.position.z = 1.5 * zPos;
      rig.root.rotation.y = 0.45 * Math.sin(t * 1.8);
      poseWalk(rig, t, amp);
      sim.update(dt);
      if (i === midFrame) mid = coatBoneWorldPositions(rig);
    }
    return { mid, end: coatBoneWorldPositions(rig) };
  };

  const r30 = runAt(30);
  const r120 = runAt(120);
  const maxDist = (a, b) => a.reduce((m, p, i) => Math.max(m, p.distanceTo(b[i])), 0);
  const midDiff = maxDist(r30.mid, r120.mid);
  const endDiff = maxDist(r30.end, r120.end);
  assert.ok(midDiff < 0.02, `30 fps vs 120 fps diverged mid-walk by ${(midDiff * 1000).toFixed(2)} mm (> 20 mm)`);
  assert.ok(endDiff < 0.02, `30 fps vs 120 fps diverged at end by ${(endDiff * 1000).toFixed(2)} mm (> 20 mm)`);
  return `midWalkDiff=${(midDiff * 1000).toFixed(2)} mm, endDiff=${(endDiff * 1000).toFixed(2)} mm`;
});

// 9. Blender-rotated bind axes match world-axis bind behavior
test('non-identity Blender-style bind bone axes match standard bind axes', () => {
  const runBind = (blenderBindAxes) => {
    const rig = buildRig({ blenderBindAxes });
    const sim = createCoatSim({ root: rig.root, bone: rig.bone });
    const dt = 1 / 60;
    for (let i = 0; i < 60; i++) {
      rig.root.position.z += 1.4 * dt;
      poseWalk(rig, i * dt, 1);
      sim.update(dt);
    }
    return coatBoneWorldPositions(rig);
  };
  const a = runBind(false);
  const b = runBind(true);
  let maxDiff = 0;
  for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, a[i].distanceTo(b[i]));
  assert.ok(maxDiff < 0.002, `bind-axis mismatch ${(maxDiff * 1000).toFixed(2)} mm`);
  return `maxDiff=${(maxDiff * 1000).toFixed(4)} mm`;
});

// 11. Performance budget (< 0.15 ms per update on laptop)
test('performance under 0.15 ms per update', () => {
  const bench = (fps, frames) => {
    const rig = buildRig();
    const sim = createCoatSim({ root: rig.root, bone: rig.bone });
    const dt = 1 / fps;
    for (let i = 0; i < 400; i++) {
      rig.root.position.z += 1.2 * dt;
      poseWalk(rig, i * dt, 1);
      sim.update(dt);
    }
    sim.reset();
    let totalMs = 0;
    for (let i = 0; i < frames; i++) {
      rig.root.position.z += 1.2 * dt;
      poseWalk(rig, i * dt, 1);
      const t0 = performance.now();
      sim.update(dt);
      totalMs += performance.now() - t0;
    }
    return totalMs / frames;
  };

  const ms120 = bench(120, 3000);
  const ms60 = bench(60, 2000);
  const ms30 = bench(30, 1500);
  assert.ok(ms60 < 0.15, `60 fps update ${ms60.toFixed(4)} ms >= 0.15 ms budget`);
  assert.ok(ms30 < 0.15, `30 fps update ${ms30.toFixed(4)} ms >= 0.15 ms budget`);
  return `120fps=${(ms120 * 1000).toFixed(1)} us, 60fps=${(ms60 * 1000).toFixed(1)} us, 30fps=${(ms30 * 1000).toFixed(1)} us`;
});

console.log(`\nSummary: ${results.length - failed}/${results.length} passed`);
if (failed > 0) process.exit(1);
