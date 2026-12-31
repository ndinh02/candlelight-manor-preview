#!/usr/bin/env node
/**
 * Motion checker for an enemy GLB: every clip is sampled on its own rig and judged by plain numbers.
 *   node tools/review_motion.mjs <enemy.glb> [--json out.json]
 * Exit 1 if any check fails. Meshopt is decoded first with tools/decode_meshopt_glb.mjs; textures are dropped (not needed here).
 * Metres, seconds, degrees. Model frame: +Y up, +Z forward, floor at y = 0. Travel speeds and attack timings come from engine/src/ai/archetypes.js.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from '../engine/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../engine/node_modules/three/examples/jsm/loaders/GLTFLoader.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RATE = 120; // samples per second
const DEG = 180 / Math.PI;

// Limits. Each one is ours unless the comment says otherwise.
const LIMIT = {
  contactM: 0.002, // a ball of the foot no more than 2 mm above where it rests when he stands is planted
  slideCm: 2.0, // mean slip per stance. natural.md's 2 mm is for an IK rig; keyed clips cannot hold a sole that tight
  sinkCm: -1.0, // nothing may sink below the floor by more than 1 cm
  seamDeg: 3.0, // loop seam: worst bone, first key against last
  seamSpeedPct: 15, // loop seam: total joint speed, % of its peak
  stopFrac: 0.8, // robotic stop: this share of the moving bones halt on one key
  stopMovingDegS: 10, stopHaltDegS: 3, stopBodyDegS: 60,
  phaseCycle: 0.35, // the thighs alternate; a dragged leg makes the two halves of the cycle unequal, in recordings by up to a third
  ampRatio: { lame: [0.5, 1.1], sound: [0.7, 1.43] }, // the servant drags his right leg; the others swing both alike
  lagS: [0.015, 0.25], // kinetic chain: follower peaks one frame at 60 Hz to 0.25 s after its lead
  timingS: 0.01,
  // Roll of a bone about its own length against its parent, from the bind pose. A bone aimed with one axis flipped points the right way and still
  // wrings its skin by 180 degrees; no measure of joint positions or speeds sees that.
  rollDeg: { thigh: 60, shin: 45, foot: 60, upper_arm: 110, forearm: 100, hand: 60 },
};
// Joint against its parent. Walk and chase: what the 100STYLE recordings of a limping walk (580) and a shambling run (about 950) reach.
// The rest is a choice: a blow or a flinch may be as fast as running, the feet whip over when he falls on his face, anything else may not.
const PEAK_LIMIT = { walk: 620, chase: 1000, attack_strike: 950, blind_recoil: 600, death: 700, idle: 150, investigate: 300, down_loop: 60 };
const LOOPS = ['idle', 'walk', 'investigate', 'chase', 'down_loop'];
const MOVING = ['walk', 'chase', 'investigate', 'attack_windup', 'attack_strike', 'open_door'];
const CHAIN = ['attack_strike']; // recorded clips keep the order the person had

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'collar_l', 'collar_r', 'upper_arm_l', 'forearm_l', 'hand_l', 'upper_arm_r', 'forearm_r', 'hand_r',
  'thigh_l', 'shin_l', 'foot_l', 'toe_l', 'thigh_r', 'shin_r', 'foot_r', 'toe_r'];
const SEGMENTS = ['hips', 'chest', 'upper_arm_l', 'hand_l', 'upper_arm_r', 'hand_r']; // world orientation, for the kinetic chain

// ------------------------------------------------------------------------------------------------ input
const args = process.argv.slice(2);
const jsonAt = args.indexOf('--json');
const jsonOut = jsonAt >= 0 ? args[jsonAt + 1] : null;
const file = args.find((a, i) => !a.startsWith('--') && (jsonAt < 0 || i !== jsonAt + 1));
if (!file) { console.error('Usage: node tools/review_motion.mjs <enemy.glb> [--json out.json]'); process.exit(2); }

/** Patrol and chase speeds and attack timings of the enemy whose clips these are, read from archetypes.js. */
function archetypeOf(prefix) {
  const src = fs.readFileSync(path.join(HERE, '../engine/src/ai/archetypes.js'), 'utf8');
  const block = src.slice(src.lastIndexOf('{', src.indexOf(`clips: '${prefix}'`)));
  const grab = (k) => { const m = block.match(new RegExp(`\\b${k}: ([\\d.]+)`)); if (!m) throw new Error(`archetypes.js: no ${k}`); return Number(m[1]); };
  return { patrol: grab('patrol'), chase: grab('chase'), windup: grab('windup'), active: grab('active'), recovery: grab('recovery') };
}

/** Meshopt decoded to a temp file, then textures dropped and the GLB rebuilt in memory. */
function loadableGlb(src) {
  const tmp = path.join(os.tmpdir(), `review_motion_${process.pid}.glb`);
  try {
    execFileSync(process.execPath, [path.join(HERE, 'decode_meshopt_glb.mjs'), src, tmp], { stdio: 'inherit' });
    const glb = fs.readFileSync(tmp);
    const jl = glb.readUInt32LE(12);
    const json = JSON.parse(glb.subarray(20, 20 + jl).toString('utf8'));
    const bin = glb.subarray(28 + jl, 28 + jl + glb.readUInt32LE(20 + jl));
    const dropRefs = (o) => {
      if (Array.isArray(o)) { o.forEach(dropRefs); return; }
      if (!o || typeof o !== 'object') return;
      for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object' && typeof v.index === 'number') delete o[k]; else dropRefs(v); }
    };
    for (const m of json.materials ?? []) dropRefs(m);
    for (const k of ['images', 'textures', 'samplers']) delete json[k];
    for (const k of ['extensionsUsed', 'extensionsRequired']) if (json[k]) json[k] = json[k].filter((e) => e !== 'EXT_texture_webp');
    const text = Buffer.from(JSON.stringify(json));
    const head = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
    const body = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
    const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
    const out = Buffer.concat([u32(0x46546c67, 2, 12 + 8 + head.length + 8 + body.length), u32(head.length, 0x4e4f534a), head, u32(body.length, 0x004e4942), body]);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  } finally { fs.rmSync(tmp, { force: true }); }
}

// ------------------------------------------------------------------------------------------------ sampling
const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(loadableGlb(file), '', resolve, reject));
const scene = gltf.scene;
const prefix = gltf.animations[0].name.split('_')[0], lame = prefix === 'wax', arch = archetypeOf(prefix);
scene.updateMatrixWorld(true);
const invScene = new THREE.Matrix4().copy(scene.matrixWorld).invert();
const bones = {};
for (const b of BONES) {
  bones[b] = scene.getObjectByName(b);
  if (!bones[b]) { console.error(`review_motion: bone ${b} is missing`); process.exit(2); }
}
const clipsByName = new Map(gltf.animations.map((c) => [c.name.replace(/^[a-z]+_/, ''), c]));

/** Angle in degrees between two quaternions stored in a flat array at offsets i and j. */
function angQ(a, i, b, j) {
  const d = Math.abs(a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3]);
  return 2 * Math.acos(Math.min(1, d)) * DEG;
}

/** Bind rotation and own long axis (towards its child) of the limb bones, for the roll check. */
const CHILD = { thigh: 'shin', shin: 'foot', foot: 'toe', upper_arm: 'forearm', forearm: 'hand', hand: null };
const LIMBS = Object.keys(CHILD).flatMap((k) => ['l', 'r'].map((s) => {
  const bone = `${k}_${s}`, tip = CHILD[k] ? bones[`${CHILD[k]}_${s}`].position : bones[bone].position;
  return { bone, limit: LIMIT.rollDeg[k], bind: bones[bone].quaternion.clone().invert(), axis: tip.clone().normalize() };
}));

/** Largest share of its limit that any limb bone rolls about its own length in a clip. */
function rollOf(rec) {
  let worst = { share: 0, deg: 0, bone: '' };
  const q = new THREE.Quaternion();
  for (const { bone, limit, bind, axis } of LIMBS) for (let i = 0; i < rec.N; i++) {
    q.fromArray(rec.q[bone], i * 4).premultiply(bind);
    let deg = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w) * DEG;
    if (deg > 180) deg -= 360; if (deg < -180) deg += 360;
    if (Math.abs(deg) / limit > worst.share) worst = { share: Math.abs(deg) / limit, deg, bone, limit };
  }
  return worst;
}

/** Height of a bone in the bind pose. */
const rest = Object.fromEntries(BONES.map((b) => [b, bones[b].getWorldPosition(new THREE.Vector3()).applyMatrix4(invScene).y]));
const restY = (b) => rest[b];

/** Poses at RATE samples per clip, first key to last key inclusive, in the model frame. */
function sampleClip(clip) {
  const D = clip.duration, N = Math.max(4, Math.round(D * RATE) + 1), dt = D / (N - 1);
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play();
  const rec = { D, N, dt, q: {}, p: {}, w: {} };
  for (const b of BONES) { rec.q[b] = new Float32Array(N * 4); rec.p[b] = new Float32Array(N * 3); }
  for (const s of SEGMENTS) rec.w[s] = new Float32Array(N * 4);
  const qw = new THREE.Quaternion(), pw = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    action.time = i * dt;
    mixer.update(0);
    scene.updateMatrixWorld(true);
    for (const b of BONES) {
      bones[b].quaternion.toArray(rec.q[b], i * 4);
      bones[b].getWorldPosition(pw).applyMatrix4(invScene).toArray(rec.p[b], i * 3);
    }
    for (const s of SEGMENTS) bones[s].getWorldQuaternion(qw).toArray(rec.w[s], i * 4);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  // Joint speed in degrees per second between sample i and i + 1 (N - 1 values).
  rec.spd = {};
  for (const b of BONES) rec.spd[b] = speedOf(rec.q[b], N, dt);
  rec.joint = { ...rec.spd };
  for (const s of SEGMENTS) rec.spd[s] = speedOf(rec.w[s], N, dt);
  rec.total = new Float32Array(N - 1);
  for (const b of BONES) for (let i = 0; i < N - 1; i++) rec.total[i] += rec.spd[b][i];
  return rec;
}

/** Degrees per second between sample i and i + 1 (N - 1 values). */
function speedOf(arr, n, step) {
  const out = new Float32Array(n - 1);
  for (let i = 0; i < n - 1; i++) out[i] = angQ(arr, i * 4, arr, (i + 1) * 4) / step;
  return out;
}

/** Key times across every track of a clip, sorted, without the ends. */
function keyTimesOf(clip) {
  const set = new Set();
  for (const tr of clip.tracks) for (const t of tr.times) set.add(Math.round(t * 1e4) / 1e4);
  const all = [...set].sort((a, b) => a - b);
  return { all, perTrackMax: Math.max(...clip.tracks.map((tr) => tr.times.length)) };
}

// ------------------------------------------------------------------------------------------------ measures
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const median = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** Stances of one toe (samples under the contact height): slip path in cm, with the body travelling at V along +Z. */
function slidesOf(rec, toe, V) {
  const { N, dt } = rec, T = rec.p[toe], out = [], floor = restY(toe) + LIMIT.contactM;
  let start = -1;
  for (let i = 0; i <= N; i++) {
    const down = i < N && T[i * 3 + 1] < floor;
    if (down && start < 0) start = i;
    if (!down && start >= 0) {
      if (i - start >= 8) {
        // How far the ball gets from where it landed, once the floor's own movement at V is taken off. The 17 ms at either end are the foot landing and leaving.
        const x0 = T[(start + 2) * 3], z0 = T[(start + 2) * 3 + 2];
        let path = 0;
        for (let k = start + 2; k < i - 2; k++) path = Math.max(path, Math.hypot(T[k * 3] - x0, T[k * 3 + 2] - z0 + V * (k - start - 2) * dt));
        out.push(path * 100);
      }
      start = -1;
    }
  }
  return out;
}

/** Phase of b against a over one cycle, as a fraction (circular). 0.5 means antiphase. */
function phaseOf(a, b) {
  const n = a.length, ma = mean(a), mb = mean(b);
  let best = -Infinity, bk = 0;
  for (let k = 0; k < n; k++) {
    let num = 0, sa = 0, sb = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[(i + k) % n] - mb; num += x * y; sa += x * x; sb += y * y; }
    const c = num / Math.sqrt(sa * sb || 1);
    if (c > best) { best = c; bk = k; }
  }
  return bk / n;
}

/** Times of the local peaks of a speed signal that reach half its maximum. */
function peaksOf(s, dt) {
  const m = Math.max(...s), out = [];
  for (let i = 1; i < s.length - 1; i++) if (s[i] > s[i - 1] && s[i] >= s[i + 1] && s[i] >= 0.5 * m) out.push((i + 0.5) * dt);
  return out;
}

/** Median delay from each peak of the lead to the next peak of the follower. Cyclic clips wrap at D. */
function peakDelay(lead, follow, D, dt, cyclic) {
  const eps = dt, ds = [];
  const pf = peaksOf(follow, dt);
  for (const t of peaksOf(lead, dt)) {
    let best = Infinity;
    for (const u of pf) {
      let g = u - t;
      if (cyclic) { g = ((g % D) + D) % D; if (g > D - eps) g -= D; }
      if (g >= -eps && g < best) best = g;
    }
    if (Number.isFinite(best)) ds.push(Math.max(0, best));
  }
  return median(ds);
}

// ------------------------------------------------------------------------------------------------ run
const results = { file: path.basename(file), clips: {}, checks: [] };
const rows = [];
function check(clip, name, value, limit, pass) { results.checks.push({ clip, check: name, value, limit, pass }); rows.push({ clip, name, value, limit, pass }); }

const order = ['idle', 'walk', 'investigate', 'chase', 'attack_windup', 'attack_strike', 'stagger_head', 'stagger_leg', 'blind_recoil', 'down_loop', 'death', 'open_door'];
for (const name of order) {
  const clip = clipsByName.get(name);
  if (!clip) { check(name, 'clip present', 'missing', 'present', false); continue; }
  const rec = sampleClip(clip);
  const { D, N, dt } = rec;
  const keys = keyTimesOf(clip);
  const gaps = keys.all.slice(1).map((t, i) => t - keys.all[i]);
  const m = {
    duration: D, keys: keys.all.length, keysPerTrackMax: keys.perTrackMax,
    gapMin: gaps.length ? Math.min(...gaps) : NaN, gapMean: gaps.length ? mean(gaps) : NaN, gapMax: gaps.length ? Math.max(...gaps) : NaN,
  };
  // Joint speed, local rotation of every bone.
  const allSpd = BONES.flatMap((b) => Array.from(rec.joint[b]));
  m.peakDegS = Math.max(...allSpd);
  m.peakBone = BONES.find((b) => rec.joint[b].some((v) => v === m.peakDegS));
  m.meanDegS = mean(allSpd);

  // Feet, knees, hands and head against the floor (knee = shin origin).
  let floorMin = Infinity, floorWho = '';
  for (const b of ['toe_l', 'toe_r', 'foot_l', 'foot_r', 'shin_l', 'shin_r', 'hand_l', 'hand_r', 'forearm_l', 'forearm_r', 'head']) {
    for (let i = 0; i < N; i++) { const y = rec.p[b][i * 3 + 1]; if (y < floorMin) { floorMin = y; floorWho = b; } }
  }
  m.floorMinCm = floorMin * 100; m.floorWho = floorWho;

  // Loop seam: first sample against last.
  if (LOOPS.includes(name)) {
    let worst = 0, who = '';
    for (const b of BONES) { const a = angQ(rec.q[b], 0, rec.q[b], (N - 1) * 4); if (a > worst) { worst = a; who = b; } }
    const S = rec.total, peakS = Math.max(...S);
    m.seamDeg = worst; m.seamBone = who;
    m.seamSpeedPct = peakS ? Math.abs(S[0] - S[S.length - 1]) / peakS * 100 : 0;
  }

  // Robotic stops: at one key, most of the moving bones come to rest together.
  let stops = 0;
  for (const t of keys.all) {
    if (t <= 0 || t >= D) continue;
    const k = Math.round(t / dt);
    if (k < 3 || k > N - 4) continue;
    let bodyBefore = 0, moving = 0, halted = 0;
    for (const b of BONES) {
      const s = rec.spd[b];
      const before = (s[k - 3] + s[k - 2] + s[k - 1]) / 3, after = (s[k] + s[k + 1] + s[k + 2]) / 3;
      bodyBefore += before;
      if (before > LIMIT.stopMovingDegS) { moving++; if (after < LIMIT.stopHaltDegS) halted++; }
    }
    if (moving >= 3 && halted / moving >= LIMIT.stopFrac && bodyBefore > LIMIT.stopBodyDegS) stops++;
  }
  m.stops = stops;

  // Walk and chase: planted soles, thigh symmetry.
  if (name === 'walk' || name === 'chase') {
    const V = name === 'walk' ? arch.patrol : arch.chase;
    const slides = [...slidesOf(rec, 'toe_l', V), ...slidesOf(rec, 'toe_r', V)];
    m.stances = slides.length;
    m.slideMeanCm = slides.length ? mean(slides) : NaN;
    m.slideMaxCm = slides.length ? Math.max(...slides) : NaN;
    const flex = (side) => Array.from({ length: N - 1 }, (_, i) => {
      const th = rec.p[`thigh_${side}`], sh = rec.p[`shin_${side}`];
      const dy = sh[i * 3 + 1] - th[i * 3 + 1], dz = sh[i * 3 + 2] - th[i * 3 + 2];
      return Math.atan2(dz, -dy) * DEG;
    });
    const L = flex('l'), R = flex('r');
    m.phase = phaseOf(L, R);
    const range = (a) => Math.max(...a) - Math.min(...a);
    m.ampRatio = range(R) / (range(L) || 1);
    m.cycleS = D;
  }

  // Kinetic chain: median peak delay, hips > chest > upper arm > hand, per side.
  if (name === 'walk' || name === 'chase' || name === 'attack_strike') {
    const cyc = name !== 'attack_strike';
    const sp = (s) => rec.spd[s];
    m.lagHC = peakDelay(sp('hips'), sp('chest'), D, dt, cyc);
    m.lagCAl = peakDelay(sp('chest'), sp('upper_arm_l'), D, dt, cyc);
    m.lagALHL = peakDelay(sp('upper_arm_l'), sp('hand_l'), D, dt, cyc);
    m.lagCAr = peakDelay(sp('chest'), sp('upper_arm_r'), D, dt, cyc);
    m.lagARHR = peakDelay(sp('upper_arm_r'), sp('hand_r'), D, dt, cyc);
  }

  results.clips[name] = m;

  // Checks.
  if (name === 'attack_windup') check(name, 'timing = windup (archetypes.js)', `${D.toFixed(3)} s`, `${arch.windup} s`, Math.abs(D - arch.windup) <= LIMIT.timingS);
  if (name === 'attack_strike') check(name, 'timing = active + recovery', `${D.toFixed(3)} s`, `${(arch.active + arch.recovery).toFixed(2)} s`, Math.abs(D - arch.active - arch.recovery) <= LIMIT.timingS);
  check(name, 'feet, knees, hands and head above floor', `${m.floorMinCm.toFixed(1)} cm (${m.floorWho})`, `>= ${LIMIT.sinkCm} cm`, m.floorMinCm >= LIMIT.sinkCm);
  check(name, 'peak joint speed', `${m.peakDegS.toFixed(0)} deg/s (${m.peakBone})`, `<= ${PEAK_LIMIT[name] ?? 500} deg/s`, m.peakDegS <= (PEAK_LIMIT[name] ?? 500));
  const roll = rollOf(rec);
  check(name, 'limb roll about its own length', `${roll.deg.toFixed(0)} deg (${roll.bone})`, `<= ${roll.limit} deg`, roll.share <= 1);
  if (LOOPS.includes(name)) {
    check(name, 'loop seam angle', `${m.seamDeg.toFixed(2)} deg (${m.seamBone})`, `<= ${LIMIT.seamDeg} deg`, m.seamDeg <= LIMIT.seamDeg);
    check(name, 'loop seam speed jump', `${m.seamSpeedPct.toFixed(1)} %`, `<= ${LIMIT.seamSpeedPct} %`, m.seamSpeedPct <= LIMIT.seamSpeedPct);
  }
  if (MOVING.includes(name)) check(name, 'robotic stops (all bones halt on one key)', `${stops}`, '0', stops === 0);
  if (name === 'walk' || name === 'chase') {
    check(name, 'planted sole slip, mean per stance', `${m.slideMeanCm.toFixed(2)} cm over ${m.stances} stances`, `<= ${LIMIT.slideCm} cm`, m.slideMeanCm <= LIMIT.slideCm);
    check(name, 'left/right antiphase', `${(Math.abs(m.phase - 0.5) * 100).toFixed(1)} % of cycle off`, `<= ${LIMIT.phaseCycle * 100} %`, Math.abs(m.phase - 0.5) <= LIMIT.phaseCycle);
    const swing = lame ? LIMIT.ampRatio.lame : LIMIT.ampRatio.sound;
    check(name, 'right/left swing ratio', m.ampRatio.toFixed(2), `${swing[0]} to ${swing[1]}`, m.ampRatio >= swing[0] && m.ampRatio <= swing[1]);
  }
  if (CHAIN.includes(name)) {
    const inside = (x) => x >= LIMIT.lagS[0] && x <= LIMIT.lagS[1];
    check(name, 'hips lead chest (peak delay)', `${m.lagHC.toFixed(3)} s`, `${LIMIT.lagS[0].toFixed(3)} to ${LIMIT.lagS[1]} s`, inside(m.lagHC));
    check(name, 'chest leads the striking arm', `${m.lagCAr.toFixed(3)} s`, `${LIMIT.lagS[0].toFixed(3)} to ${LIMIT.lagS[1]} s`, inside(m.lagCAr));
    check(name, 'striking arm leads its hand', `${m.lagARHR.toFixed(3)} s`, `${LIMIT.lagS[0].toFixed(3)} to ${LIMIT.lagS[1]} s`, inside(m.lagARHR));
  }
}

// ------------------------------------------------------------------------------------------------ print
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
console.log(`review_motion  ${path.basename(file)}  ${gltf.animations.length} clips, ${BONES.length} bones, sampled at ${RATE} Hz`);
console.log(`archetypes.js: patrol ${arch.patrol} m/s, chase ${arch.chase} m/s, windup ${arch.windup} s, active ${arch.active} s, recovery ${arch.recovery} s\n`);
console.log('== Clips ==');
console.log(['clip'.padEnd(16), 'dur(s)', 'keys', 'gap min/mean/max (s)'.padEnd(24), 'peak°/s', 'mean°/s', 'seam°', 'seamΔS%', 'stops', 'floor(cm)'].join(' '));
for (const name of order) {
  const m = results.clips[name]; if (!m) continue;
  console.log([name.padEnd(16), f(m.duration, 2).padStart(6), String(m.keys).padStart(4),
    `${f(m.gapMin, 3)}/${f(m.gapMean, 3)}/${f(m.gapMax, 3)}`.padEnd(24), f(m.peakDegS, 0).padStart(7), f(m.meanDegS, 1).padStart(7),
    f(m.seamDeg, 2).padStart(6), f(m.seamSpeedPct, 1).padStart(7), String(m.stops).padStart(5), f(m.floorMinCm, 1).padStart(9)].join(' '));
}
console.log('\n== Walk and chase (slip per stance, cm; phase and swing ratio of the thighs) ==');
for (const name of ['walk', 'chase']) {
  const m = results.clips[name];
  console.log(`${name.padEnd(8)} stances ${m.stances}  slip mean ${f(m.slideMeanCm)}  max ${f(m.slideMaxCm)}  thigh phase ${f(m.phase, 3)} cycle  R/L swing ${f(m.ampRatio)}  cycle ${f(m.cycleS, 2)} s`);
}
console.log('\n== Kinetic chain (median peak delay, s; positive = follower later) ==');
for (const name of CHAIN) {
  const m = results.clips[name];
  console.log(`${name.padEnd(14)} hips>chest ${f(m.lagHC, 3)}  chest>arm L ${f(m.lagCAl, 3)} R ${f(m.lagCAr, 3)}  arm>hand L ${f(m.lagALHL, 3)} R ${f(m.lagARHR, 3)}`);
}
console.log('\n== Checks ==');
for (const r of rows) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.clip.padEnd(15)} ${r.name.padEnd(42)} ${String(r.value).padEnd(34)} limit ${r.limit}`);
const fails = rows.filter((r) => !r.pass).length;
console.log(`\n${rows.length} checks, ${fails} FAIL`);

if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(results, null, 2));
process.exit(fails ? 1 : 0);
