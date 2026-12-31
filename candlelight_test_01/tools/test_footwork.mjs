#!/usr/bin/env node
/** Tests for engine/src/ai/footwork.js on a plain leg-and-spine skeleton in Node. Exits 1 on failure. */
import * as THREE from '../engine/node_modules/three/build/three.module.js';
import { createFootwork } from '../engine/src/ai/footwork.js';

let failed = 0;
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!ok) failed++; };
const DEG = 180 / Math.PI;

/** `odd`: bones with twisted rest axes, as Blender writes them. */
function rig(odd) {
  const root = new THREE.Group(), bones = {}, rest = {};
  const add = (n, parent, x, y, z, k) => {
    const b = new THREE.Bone(); root.updateMatrixWorld(true);
    (parent ? bones[parent] : root).add(b);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(odd ? k : 0, odd ? k * 0.7 : 0, odd ? 2 * k : 0)), new THREE.Vector3(1, 1, 1));
    m.premultiply(b.parent.matrixWorld.clone().invert()).decompose(b.position, b.quaternion, b.scale);
    bones[n] = b; rest[n] = b.quaternion.clone(); root.updateMatrixWorld(true);
  };
  add('hips', null, 0, 0.92, 0, 0.1); add('spine', 'hips', 0, 1.08, 0, 0.3); add('chest', 'spine', 0, 1.28, 0, -0.4); add('neck', 'chest', 0, 1.5, 0, 0.5); add('head', 'neck', 0, 1.58, 0, 0.2);
  for (const [s, x] of [['l', 0.11], ['r', -0.11]]) { add(`thigh_${s}`, 'hips', x, 0.9, 0, 2.8); add(`shin_${s}`, `thigh_${s}`, x, 0.485, 0.03, 0.3); add(`foot_${s}`, `shin_${s}`, x, 0.085, -0.02, -1.1); }
  const feet = createFootwork({ root, bone: (n) => bones[n] ?? null }), at = (n) => bones[n].getWorldPosition(new THREE.Vector3());
  return { root, at, feet, frame(dt, clip, free) { for (const n in rest) bones[n].quaternion.copy(rest[n]); feet.update(dt, clip, free); root.updateMatrixWorld(true); } };
}

/** Moves the body by `drive(t)` = [m/s, rad/s] and records what the feet did. */
function run(seconds, fps, drive, odd = false) {
  const r = rig(odd), dt = 1 / fps, out = { slip: 0, steps: 0, both: 0, knee: 0, lean: [], side: [], still: 0 };
  let before = null, was = [false, false], kneeWas = null;
  for (let i = 0; i < seconds * fps; i++) {
    const [v, w, clip] = drive(i * dt); r.root.rotation.y += w * dt;
    r.root.position.x += Math.sin(r.root.rotation.y) * v * dt; r.root.position.z += Math.cos(r.root.rotation.y) * v * dt;
    r.frame(dt, clip);
    const now = [r.at('foot_l'), r.at('foot_r')], st = r.feet.state();
    const knee = ['l', 'r'].map((s) => r.at(`thigh_${s}`).sub(r.at(`shin_${s}`)).angleTo(r.at(`foot_${s}`).sub(r.at(`shin_${s}`))) * DEG);
    if (before && st.stand > 0.97) now.forEach((p, k) => { if (!st.stepping[k] && !was[k]) out.slip = Math.max(out.slip, Math.hypot(p.x - before[k].x, p.z - before[k].z) * 100); });
    if (kneeWas) knee.forEach((a, k) => { out.knee = Math.max(out.knee, Math.abs(a - kneeWas[k]) / dt); });
    st.stepping.forEach((s, k) => { if (s && !was[k]) out.steps++; });
    if (st.stepping.every(Boolean)) out.both++;
    const c = r.at('neck').sub(r.at('hips')).applyAxisAngle(new THREE.Vector3(0, 1, 0), -r.root.rotation.y);
    out.lean.push(Math.atan2(c.z, c.y) * DEG); out.side.push(Math.atan2(c.x, c.y) * DEG);
    before = now; was = st.stepping; kneeWas = knee;
  }
  out.twist = r.feet.state(); out.r = r;
  return out;
}

for (const odd of [false, true]) {
  const tag = odd ? ' (twisted bone axes)' : '';
  const turn = run(3, 60, (t) => [0, t > 0.5 && t < 1.93 ? 2.2 : 0, 'idle'], odd); // 180 degrees on the spot
  check(`turn on the spot: a resting sole moves${tag}`, turn.slip < 0.1, `${turn.slip.toFixed(3)} cm a frame`);
  check(`turn on the spot: steps for 180 degrees${tag}`, turn.steps >= 4 && turn.steps <= 9, turn.steps);
  check(`turn on the spot: frames with both feet up${tag}`, turn.both === 0, turn.both);
  check(`turn on the spot: knee speed${tag}`, turn.knee < 620, `${turn.knee.toFixed(0)} deg/s`);
  const speed = (t) => (t < 0.5 ? 0 : t < 2 ? 1.65 * (1 - Math.exp(-(t - 0.5) * 6)) : 1.65 * Math.exp(-(t - 2) * 6));
  const go = run(4, 60, (t) => [speed(t), 0, speed(t) > 0.12 ? 'chase' : 'idle'], odd), at = (a, b) => go.lean.slice(a * 60, b * 60);
  check(`leans into a start${tag}`, Math.max(...at(0.5, 1.2)) > 5, `${Math.max(...at(0.5, 1.2)).toFixed(1)} deg`);
  check(`rocks back on a stop${tag}`, Math.min(...at(2, 2.7)) < -5, `${Math.min(...at(2, 2.7)).toFixed(1)} deg`);
  check(`upright again${tag}`, Math.abs(go.lean.at(-1)) < 0.3 + 0.01 && Math.max(...go.side.map(Math.abs)) < 0.3, `${go.lean.at(-1).toFixed(2)} deg`);
  const left = run(2, 60, (t) => [1.65, t > 1 ? 2 : 0, 'chase'], odd);
  check(`a left turn leans left${tag}`, left.side.at(-1) > 3, `${left.side.at(-1).toFixed(1)} deg`);
}
const quiet = run(10, 60, () => [0, 0, 'idle']);
check('standing still: steps in 10 s', quiet.steps === 0, quiet.steps);
const slow = run(3, 20, (t) => [0, t > 0.5 && t < 1.93 ? 2.2 : 0, 'idle']), quick = run(3, 120, (t) => [0, t > 0.5 && t < 1.93 ? 2.2 : 0, 'idle']);
check('20 and 120 frames a second agree on the steps', Math.abs(slow.steps - quick.steps) <= 1, `${slow.steps} and ${quick.steps}`);
const jump = rig(false); jump.frame(1 / 60, 'idle'); jump.root.position.x = 5; jump.frame(1 / 60, 'idle');
check('moved to another room: feet come along', Math.abs(jump.at('foot_l').x - 5.11) < 0.01 && Math.abs(jump.feet.state().lean.x) < 1e-6, jump.at('foot_l').x.toFixed(3));
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
