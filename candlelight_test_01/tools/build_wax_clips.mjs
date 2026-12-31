#!/usr/bin/env node
/**
 * Writes the wax servant's 12 clips into one GLB that attach_enemy_clips.mjs takes as --donor.
 *
 *   node tools/build_wax_clips.mjs --rig <baked.glb> --mocap <folder with 100STYLE .bvh files> --out <clips.glb>
 *
 * Walking, chasing and waiting are recorded motion (100STYLE by Ian Mason, CC BY 4.0). Actions the recordings lack are posed here:
 * every bone has its own delay, so the hips start a movement and the hand ends it, and feet stay where they were put down.
 * The coat is not in the clips. engine/src/ai/coatSim.js moves it in the game.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readGlbSkeleton, retargetBvhToClip } from './retarget_bvh.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const THREE = await import(pathToFileURL(createRequire(path.join(HERE, '../engine/package.json')).resolve('three')).href);
const arg = (k) => { const i = process.argv.indexOf(k); return i < 0 ? null : process.argv[i + 1]; };
const rigFile = arg('--rig'), mocap = arg('--mocap'), outFile = arg('--out');
if (!rigFile || !mocap || !outFile) { console.error('Usage: node build_wax_clips.mjs --rig <baked.glb> --mocap <folder> --out <clips.glb>'); process.exit(2); }

const FPS = 30, D = Math.PI / 180;
const rig = readGlbSkeleton(rigFile);
const NAMES = rig.order.filter((n) => !n.startsWith('coat_'));
const V = (a) => new THREE.Vector3(...a);
const REST = Object.fromEntries(NAMES.map((n) => [n, V(rig.bones[n].worldPos)]));
const LOCAL = Object.fromEntries(NAMES.map((n) => [n, V(rig.bones[n].localPos)]));

// ------------------------------------------------------------------------------------------------------------ recorded
/**
 * Straight stretches whose first and last frame match, found by comparing poses and speeds over the whole recording.
 * `look` turns the head on top of a recording: [seconds, degrees to his left, degrees down].
 */
const RECORDED = JSON.parse(fs.readFileSync(path.join(HERE, 'wax_mocap.json'), 'utf8'));

function recorded(name, { file, from, length, stoop = 0, speed = 0, mirror = false, look = null }) {
  const { clip, stats } = retargetBvhToClip({
    bvhText: fs.readFileSync(path.join(mocap, file), 'utf8'), glb: rig, name: `wax_${name}`,
    fromSec: from, toSec: from + length, fps: 60, loop: true, exact: true, inPlace: speed > 0, stoopDeg: stoop, mirror, feet: false, rotTolDeg: 0, posTolM: 0,
  });
  // One row per frame again, played at the speed at which he moves through the house.
  const n = Math.round(clip.duration * 60), faster = speed ? speed / stats.meanSpeed : 1, seconds = clip.duration / faster;
  const track = (bone, kind) => {
    const t = clip.tracks.find((k) => k.bone === bone && k.path === kind);
    if (!t) return null;
    const make = kind === 'rotation' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    return new make('x', t.times, t.values).createInterpolant();
  };
  const turns = Object.fromEntries(NAMES.map((bone) => [bone, track(bone, 'rotation')])), hips = track('hips', 'translation');
  const frames = Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * clip.duration;
    return { t: t / faster, at: V(hips.evaluate(t)).sub(LOCAL.hips), local: Object.fromEntries(NAMES.map((bone) => [bone, turns[bone] ? new THREE.Quaternion().fromArray(turns[bone].evaluate(t)).normalize() : new THREE.Quaternion()])) };
  });
  // Standing still he drifts a little; spread over the clip, the end meets the start.
  const drift = frames[n].at.clone().sub(frames[0].at);
  frames.forEach((f, i) => f.at.addScaledVector(drift, -i / n));
  frames[n] = { ...frames[0], t: seconds };
  if (look) for (const f of frames.slice(0, n)) for (const [bone, share, late] of [['spine', 0.12, 0.16], ['chest', 0.22, 0.10], ['neck', 0.28, 0.04], ['head', 0.38, 0]]) {
    // The eyes find it first and the shoulders follow.
    const t = (f.t - late + seconds) % seconds, [yaw, pitch] = [1, 2].map((k) => curve(look.map((l) => l[0]), look.map((l) => l[k]), t));
    f.local[bone].multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * share * D, yaw * share * D, 0, 'YXZ')));
  }
  const held = plant(frames, seconds, speed);
  if (speed) console.log(`  wax_${name}: recorded at ${stats.meanSpeed.toFixed(2)} m/s, played ${faster.toFixed(2)} times as fast, cycle ${seconds.toFixed(2)} s, step ${(speed * seconds / 2).toFixed(2)} m, on the floor left ${held.l} right ${held.r}`);
  return toClip(`wax_${name}`, seconds, frames);
}

/**
 * Holds the ball of each foot to the floor for as long as it carries weight. The floor runs backwards at `speed`, since the clip walks on
 * the spot. What has to be corrected at the end of one step turns gradually into what the next step needs, so no joint jumps.
 */
function plant(frames, seconds, speed) {
  const n = frames.length - 1, dt = seconds / n, held = {};
  const at = (i) => ((i % n) + n) % n;
  const rows = frames.slice(0, n).map((f) => pose(f.local, f.at));
  const fix = {};
  for (const s of ['l', 'r']) {
    const low = REST[`toe_${s}`].y, ball = rows.map((r) => r.pos[`toe_${s}`]);
    const floor = [...ball.map((p) => p.y)].sort((a, b) => a - b)[Math.floor(n * 0.08)];
    const down = ball.map((p, i) => {
      const a = ball[at(i - 2)], b = ball[at(i + 2)], slip = Math.hypot(b.x - a.x, b.z - a.z + speed * 4 * dt) / (4 * dt);
      return p.y - floor < 0.035 && slip < 0.22 + speed * 0.3;
    });
    // Gaps and touches shorter than 0.07 s are noise.
    const short = Math.round(0.07 / dt);
    for (const want of [true, false]) for (let i = 0; i < n; i++) {
      if (down[i] === want || down[at(i - 1)] !== want) continue;
      let k = 0;
      while (k < n && down[at(i + k)] !== want) k++;
      if (k <= short) for (let j = 0; j < k; j++) down[at(i + j)] = want;
    }
    held[s] = `${Math.round((down.filter(Boolean).length / n) * 100)} %`;
    const off = new Array(n).fill(null);
    if (down.every(Boolean)) {
      const mean = ball.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(n);
      ball.forEach((p, i) => { off[i] = new THREE.Vector3(mean.x - p.x, low - p.y, mean.z - p.z); });
    } else {
      for (let i = 0; i < n; i++) {
        if (!down[i] || down[at(i - 1)]) continue;
        let k = 0;
        while (down[at(i + k)]) k++;
        const c = new THREE.Vector3();
        for (let j = 0; j < k; j++) { const p = ball[at(i + j)]; c.x += p.x / k; c.z += (p.z + speed * j * dt) / k; }
        for (let j = 0; j < k; j++) { const p = ball[at(i + j)]; off[at(i + j)] = new THREE.Vector3(c.x - p.x, low - p.y, c.z - speed * j * dt - p.z); }
      }
      for (let i = 0; i < n; i++) {
        if (off[i] || !off[at(i - 1)] || !down[at(i - 1)]) continue;
        let k = 0;
        while (!down[at(i + k)]) k++;
        const a = off[at(i - 1)], b = off[at(i + k)];
        for (let j = 0; j < k; j++) {
          const u = (j + 1) / (k + 1), o = a.clone().lerp(b, u * u * (3 - 2 * u));
          o.y = Math.max(o.y, low + 0.022 * Math.sin(Math.PI * u) - ball[at(i + j)].y);
          off[at(i + j)] = o;
        }
      }
    }
    fix[s] = off;
  }
  for (let i = 0; i < n; i++) {
    const { local } = frames[i], { world, pos } = rows[i];
    for (const s of ['l', 'r']) {
      const knee = pos[`shin_${s}`].clone().sub(pos[`thigh_${s}`]), foot = world[`foot_${s}`].clone();
      const goal = pos[`foot_${s}`].clone().add(fix[s][i]);
      leg(s, goal, local, world, pos, knee);
      local[`foot_${s}`] = world[`shin_${s}`].clone().invert().multiply(foot);
    }
  }
  frames[n].local = frames[0].local;
  return held;
}

/** World turns and places of every bone. */
function pose(local, at) {
  const world = {}, pos = {};
  for (const bone of NAMES) {
    const p = rig.bones[bone].parent;
    if (!p) { world[bone] = local[bone].clone(); pos[bone] = REST[bone].clone().add(at); continue; }
    world[bone] = world[p].clone().multiply(local[bone]);
    pos[bone] = LOCAL[bone].clone().applyQuaternion(world[p]).add(pos[p]);
  }
  return { world, pos };
}

// --------------------------------------------------------------------------------------------------------------- posed
/** Seconds a bone comes after the hips when he moves by his own will. A blow runs the other way, from the head down. */
const WILL = { hips: 0, spine: 0.02, chest: 0.04, neck: 0.07, head: 0.09, collar_l: 0.05, collar_r: 0.05, upper_arm_l: 0.07, upper_arm_r: 0.07, forearm_l: 0.11, forearm_r: 0.11, hand_l: 0.15, hand_r: 0.15 };
const BLOW = { head: 0, neck: 0.015, chest: 0.05, spine: 0.08, hips: 0.11, collar_l: 0.06, collar_r: 0.06, upper_arm_l: 0.08, upper_arm_r: 0.10, forearm_l: 0.14, forearm_r: 0.16, hand_l: 0.19, hand_r: 0.21 };

/** Smooth curve through keys, level at peaks so that nothing overshoots into a joint limit. */
function curve(times, values, t) {
  const n = times.length;
  if (t <= times[0]) return values[0];
  if (t >= times[n - 1]) return values[n - 1];
  let i = 0;
  while (t > times[i + 1]) i++;
  const slope = (k) => {
    if (k <= 0 || k >= n - 1) return 0;
    const a = (values[k] - values[k - 1]) / (times[k] - times[k - 1]), b = (values[k + 1] - values[k]) / (times[k + 1] - times[k]);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = times[i + 1] - times[i], u = (t - times[i]) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * values[i] + (u3 - 2 * u2 + u) * h * slope(i) + (3 * u2 - 2 * u3) * values[i + 1] + (u3 - u2) * h * slope(i + 1);
}

/**
 * keys: [[time, { bone: [x, y, z] degrees, at: [x, y, z] metres added to the hips, foot_l / foot_r: [x, y, z, pitch, yaw] }]].
 * Feet are places on the floor: metres from where they stand at rest, toes-down pitch and outward yaw in degrees.
 */
function posed(name, seconds, base, keys, { order = WILL, loop = false, breath = 1 } = {}) {
  const n = Math.round(seconds * FPS), frames = [];
  const track = (what, size, t) => {
    const ts = [], vs = [];
    for (const [time, pose] of keys) { ts.push(time); vs.push(pose[what] ?? base[what] ?? new Array(size).fill(0)); }
    return Array.from({ length: size }, (_, k) => curve(ts, vs.map((v) => v[k] ?? 0), t));
  };
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * seconds, local = {};
    const b = breath * Math.sin((2 * Math.PI * t) / (loop ? seconds / Math.max(1, Math.round(seconds / 2.6)) : 2.6));
    for (const bone of NAMES) {
      const late = order[bone] ?? 0;
      // The delay fades at the end, so the clip still ends in its last pose.
      const edge = Math.min(1, (seconds - t) / 0.35);
      const [x, y, z] = track(bone, 3, t - late * Math.max(0, edge));
      const add = bone === 'chest' ? 1.1 * b : bone === 'head' ? -0.8 * b : bone.startsWith('upper_arm') ? 0.7 * b : 0;
      local[bone] = new THREE.Quaternion().setFromEuler(new THREE.Euler((x + add) * D, y * D, z * D, 'YXZ'));
    }
    const at = track('at', 3, t);
    for (let pass = 0; pass < 4; pass++) {
      const { world, pos } = pose(local, V(at));
      for (const s of ['l', 'r']) {
        const [x, y, z, pitch = 0, yaw = 0] = track(`foot_${s}`, 5, t), side = s === 'l' ? 1 : -1;
        const goal = REST[`foot_${s}`].clone().add(new THREE.Vector3(x, y, z));
        const foot = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * D, yaw * side * D, 0, 'YXZ'));
        // Tipping the foot raises the heel, never pushes the ball into the floor.
        const ball = LOCAL[`toe_${s}`].clone().applyQuaternion(foot);
        goal.y = Math.max(goal.y, 0.045, REST[`toe_${s}`].y - ball.y);
        leg(s, goal, local, world, pos);
        local[`foot_${s}`] = world[`shin_${s}`].clone().invert().multiply(foot);
        local[`toe_${s}`] = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.max(0, Math.min(pitch, 45, (130 - pitch) * 0.6)) * 0.8 * D, 0, 0));
      }
      // Knees and toes rest on the floor and carry the hips, however far down the keys put them.
      const now = pose(local, V(at)).pos;
      const under = Math.max(...['l', 'r'].flatMap((s) => [0.055 - now[`shin_${s}`].y, 0.012 - now[`toe_${s}`].y]));
      if (under < 0.001) break;
      at[1] += under;
    }
    handsUp(local, at);
    frames.push({ t, local, at });
  }
  if (loop) { frames[n].local = frames[0].local; frames[n].at = frames[0].at; }
  return toClip(`wax_${name}`, seconds, frames);
}

/** Lifts elbows and hands that would reach through the floor. */
function handsUp(local, at) {
  for (const s of ['l', 'r']) for (const [bone, end, low] of [[`upper_arm_${s}`, `forearm_${s}`, 0.06], [`forearm_${s}`, `hand_${s}`, 0.045], [`hand_${s}`, null, 0.03]]) {
    const { world, pos } = pose(local, V(at)), reach = end ? LOCAL[end] : new THREE.Vector3(0, -0.15, 0);
    const dir = reach.clone().applyQuaternion(world[bone]), lift = low - pos[bone].y - dir.y;
    if (lift <= 0) continue;
    const l = dir.length(), y = Math.min(l * 0.98, low - pos[bone].y), flat = Math.hypot(dir.x, dir.z) || 1e-6, k = Math.sqrt(l * l - y * y) / flat;
    const turn = new THREE.Quaternion().setFromUnitVectors(dir.clone().normalize(), new THREE.Vector3(dir.x * k, y, dir.z * k).normalize());
    const parent = world[rig.bones[bone].parent];
    local[bone] = parent.clone().invert().multiply(turn.multiply(world[bone]));
  }
}

/** Bends hip and knee so that the ankle reaches `goal`: knee towards the front, or as near as that allows to where it was `recorded`. */
function leg(s, goal, local, world, pos, recorded = null) {
  const hip = pos[`thigh_${s}`], up = world.hips, a = LOCAL[`shin_${s}`].length(), b = LOCAL[`foot_${s}`].length();
  const to = goal.clone().sub(hip), d = Math.min(Math.max(to.length(), 0.12), (a + b) * 0.998);
  to.normalize();
  const front = new THREE.Vector3(s === 'l' ? 0.12 : -0.12, 0, 1).applyQuaternion(up);
  // A nearly straight leg says little about where its knee points, so the hips decide more the straighter it is.
  if (recorded) front.multiplyScalar(0.06).add(recorded.clone().addScaledVector(to, -recorded.dot(to)));
  front.addScaledVector(to, -front.dot(to));
  if (front.lengthSq() < 1e-4) front.set(0, -1, 0).applyQuaternion(up).addScaledVector(to, -new THREE.Vector3(0, -1, 0).applyQuaternion(up).dot(to));
  front.normalize();
  const c = (a * a + d * d - b * b) / (2 * a * d), knee = hip.clone().addScaledVector(to, a * c).addScaledVector(front, a * Math.sqrt(Math.max(0, 1 - c * c)));
  const end = hip.clone().addScaledVector(to, d), aim = (rest, dir) => {
    const x = new THREE.Vector3().crossVectors(front, dir).normalize(), basis = (y, r) => { const z = new THREE.Vector3().crossVectors(r, y).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z)); };
    return basis(dir.clone().negate(), x).multiply(basis(rest.clone().normalize().negate(), new THREE.Vector3(1, 0, 0)).invert());
  };
  world[`thigh_${s}`] = aim(LOCAL[`shin_${s}`], knee.clone().sub(hip).normalize());
  world[`shin_${s}`] = aim(LOCAL[`foot_${s}`], end.clone().sub(knee).normalize());
  local[`thigh_${s}`] = world.hips.clone().invert().multiply(world[`thigh_${s}`]);
  local[`shin_${s}`] = world[`thigh_${s}`].clone().invert().multiply(world[`shin_${s}`]);
}

/** Frames to tracks, dropping every key that a straight line between its neighbours gives within half a degree or a millimetre. */
function toClip(name, duration, frames) {
  const tracks = [], times = frames.map((f) => f.t);
  const thin = (err) => {
    const keep = new Set([0, frames.length - 1]), split = (a, b) => {
      let worst = 0, k = -1;
      for (let i = a + 1; i < b; i++) { const e = err(a, b, i, (times[i] - times[a]) / (times[b] - times[a])); if (e > worst) { worst = e; k = i; } }
      if (worst > 1) { keep.add(k); split(a, k); split(k, b); }
    };
    split(0, frames.length - 1);
    return [...keep].sort((a, b) => a - b);
  };
  const q = new THREE.Quaternion(), v = new THREE.Vector3();
  for (const bone of NAMES) {
    const qs = frames.map((f) => f.local[bone].clone().normalize());
    for (let i = 1; i < qs.length; i++) if (qs[i].dot(qs[i - 1]) < 0) qs[i].set(-qs[i].x, -qs[i].y, -qs[i].z, -qs[i].w);
    const limit = (/thigh|shin|hips/.test(bone) ? 0.2 : 0.5) * D;
    const ids = thin((a, b, i, u) => q.slerpQuaternions(qs[a], qs[b], u).angleTo(qs[i]) / limit);
    tracks.push({ bone, path: 'rotation', times: ids.map((i) => times[i]), values: ids.flatMap((i) => qs[i].toArray()) });
  }
  const ps = frames.map((f) => LOCAL.hips.clone().add(V(f.at)));
  const ids = thin((a, b, i, u) => v.lerpVectors(ps[a], ps[b], u).distanceTo(ps[i]) / 0.001);
  tracks.push({ bone: 'hips', path: 'translation', times: ids.map((i) => times[i]), values: ids.flatMap((i) => ps[i].toArray()) });
  return { name, duration, tracks };
}

// ------------------------------------------------------------------------------------------------------------- the acting
const STOOP = {
  at: [-0.012, -0.022, 0.01], hips: [4, 0, 1.5], spine: [8, 0, 1], chest: [10, 0, -3], neck: [6, 0, 4], head: [-8, -3, 7],
  upper_arm_l: [-6, 0, 7], forearm_l: [-20, 0, 0], hand_l: [-6, 0, 0], upper_arm_r: [-10, 0, -9], forearm_r: [-32, 0, 0], hand_r: [-12, 0, 0],
  foot_l: [0.01, 0, 0.05, 0, 8], foot_r: [-0.015, 0, -0.07, 0, 16],
};
const s = (o) => ({ ...STOOP, ...o });

// The game throws him 0.19 m forward in the last quarter of the windup and 0.17 m in the first 0.14 s of the strike, so a foot that
// stands still slides back by as much here. The left foot takes the step, the lame right one is dragged after.
const LOADED = s({
  at: [-0.045, -0.075, -0.06], hips: [2, -16, 3], spine: [-2, -14, -3], chest: [-4, -20, -5], neck: [8, 24, 2], head: [0, 22, 4],
  collar_r: [0, 0, -12], upper_arm_r: [-122, 6, -34], forearm_r: [-78, 0, 0], hand_r: [-26, 0, 0],
  upper_arm_l: [-48, 0, 14], forearm_l: [-42, 0, 0], hand_l: [12, 0, 0], foot_l: [0.02, 0.05, 0.10, 14, 4], foot_r: [-0.02, 0, -0.26, 10, 22],
});
// The hips are already on their way while the arm is still going back.
const DRIVE = { ...LOADED, at: [-0.02, -0.085, -0.02], hips: [6, -4, 1], spine: [2, -9, -2] };
const HIT = s({
  at: [0.03, -0.125, 0.10], hips: [12, 14, -2], spine: [18, 14, 2], chest: [18, 20, 3], neck: [-10, -18, 0], head: [-16, -16, 3],
  collar_r: [0, 14, 4], upper_arm_r: [-66, 0, 20], forearm_r: [-14, 0, 0], hand_r: [22, 0, 0],
  upper_arm_l: [12, 0, 24], forearm_l: [-46, 0, 0], foot_l: [0.02, 0, 0.27, 0, 6], foot_r: [-0.02, 0.02, -0.42, 24, 20],
});
const SPENT = s({
  at: [0.04, -0.14, 0.11], hips: [16, 22, -4], spine: [24, 16, 6], chest: [22, 18, 6], neck: [-4, -14, 0], head: [-8, -14, 6],
  upper_arm_r: [-34, 0, 32], forearm_r: [-24, 0, 0], hand_r: [10, 0, 0], upper_arm_l: [16, 0, 20], forearm_l: [-34, 0, 0],
  foot_l: [0.02, 0, 0.27, 0, 6], foot_r: [-0.02, 0.02, -0.40, 34, 20],
});
const HEAD_HIT = s({
  at: [-0.02, -0.03, -0.09], hips: [-5, 6, 2], spine: [-10, 8, 5], chest: [-13, 10, 6], neck: [-18, 14, 8], head: [-24, 18, 14],
  upper_arm_l: [-26, 0, 30], forearm_l: [-52, 0, 0], upper_arm_r: [-14, 0, -34], forearm_r: [-58, 0, 0], foot_r: [-0.05, 0, -0.24, 6, 20],
});
const KNEEL = s({
  at: [-0.02, -0.425, 0.03], hips: [10, 0, 5], spine: [20, 0, 4], chest: [16, 0, 0], neck: [10, 0, 4], head: [6, 0, 6],
  upper_arm_l: [-46, 0, 8], forearm_l: [-40, 0, 0], hand_l: [20, 0, 0], upper_arm_r: [-16, 0, -20], forearm_r: [-20, 0, 0],
  foot_l: [0.02, 0, 0.32, 0, 8], foot_r: [-0.02, 0.025, -0.36, 62, 6],
});
const SHIELD = s({
  at: [-0.02, -0.055, -0.08], hips: [0, -10, 2], spine: [2, -14, 0], chest: [4, -18, 0], neck: [12, -18, 0], head: [16, -24, 8],
  upper_arm_r: [-104, 0, 24], forearm_r: [-104, 0, 0], hand_r: [-22, 0, 0], upper_arm_l: [-74, 0, -6], forearm_l: [-88, 0, 0], foot_r: [-0.04, 0, -0.20, 4, 22],
});
const DOWN = {
  at: [0.02, -0.775, 0.30], hips: [84, 0, 6], spine: [2, 0, 4], chest: [-4, 0, 6], neck: [-14, 30, 0], head: [-6, 38, 0],
  upper_arm_l: [-122, 0, 34], forearm_l: [-30, 0, 0], hand_l: [20, 0, 0], upper_arm_r: [-14, 0, -30], forearm_r: [-20, 0, 0],
  foot_l: [0.10, -0.02, -0.50, 158, 14], foot_r: [-0.06, -0.02, -0.54, 162, 24],
};
const FOLD = s({
  at: [0.01, -0.50, 0.10], hips: [34, 4, 8], spine: [30, 2, 8], chest: [22, 0, 6], neck: [16, 8, 4], head: [14, 12, 8],
  upper_arm_l: [-84, 0, 14], forearm_l: [-30, 0, 0], hand_l: [40, 0, 0], upper_arm_r: [-34, 0, -22], forearm_r: [-26, 0, 0],
  foot_l: [0.02, 0.02, -0.26, 60, 4], foot_r: [-0.02, 0.025, -0.34, 62, 6],
});
const PUSH = s({ at: [0, -0.04, 0.05], hips: [10, 0, 1], spine: [14, 0, 0], chest: [12, 0, 0], neck: [-6, 0, 2], head: [-8, 0, 4], upper_arm_l: [-74, 0, 2], forearm_l: [-30, 0, 0], hand_l: [-34, 0, 0], upper_arm_r: [-62, 0, 0], forearm_r: [-44, 0, 0], hand_r: [-30, 0, 0], foot_l: [0.01, 0, 0.16, 0, 6] });

const mixed = (a, b, k) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((n) => {
  const p = a[n] ?? b[n], q = b[n] ?? a[n];
  return [n, Array.isArray(p) ? Array.from({ length: Math.max(p.length, q.length) }, (_, i) => (p[i] ?? 0) + ((q[i] ?? 0) - (p[i] ?? 0)) * k) : p + (q - p) * k];
}));

const clips = [
  ...Object.entries(RECORDED).map(([name, r]) => recorded(name, r)),
  posed('attack_windup', 0.62, STOOP, [
    [0, s({ upper_arm_r: [-46, 0, -6], upper_arm_l: [-34, 0, 8] })],
    [0.16, s({ at: [-0.03, -0.05, 0.0], hips: [6, -6, 2], spine: [10, -4, 0], upper_arm_r: [-30, 0, -20], forearm_r: [-60, 0, 0], foot_r: [-0.02, 0, -0.07, 0, 20] })],
    [0.46, mixed(STOOP, { ...LOADED, foot_l: [0.02, 0.0, 0.05, 0, 6], foot_r: [-0.02, 0, -0.07, 0, 22] }, 0.92)],
    [0.62, DRIVE],
  ]),
  posed('attack_strike', 0.99, STOOP, [
    [0, DRIVE], [0.11, HIT], [0.30, SPENT],
    [0.52, mixed(SPENT, STOOP, 0.25)],
    [0.74, mixed(SPENT, { ...STOOP, foot_l: [0.01, 0.03, 0.14, 4, 8], foot_r: [-0.02, 0.005, -0.18, 14, 18] }, 0.78)],
    [0.99, STOOP],
  ], { order: { ...WILL, spine: 0.01, chest: 0.035, neck: 0.02, head: 0.02, collar_r: 0.045, upper_arm_r: 0.05, forearm_r: 0.075, hand_r: 0.10 } }),
  posed('stagger_head', 1.9, STOOP, [
    [0, STOOP], [0.16, HEAD_HIT], [0.42, mixed(HEAD_HIT, s({ at: [-0.05, -0.06, -0.10], head: [14, 10, 10], neck: [14, 8, 6] }), 0.7)],
    [0.85, s({ at: [0.02, -0.055, -0.03], spine: [16, -4, -3], chest: [16, -4, -4], neck: [16, 0, -2], head: [16, -6, -8], upper_arm_l: [-30, 0, 16], forearm_l: [-60, 0, 0], upper_arm_r: [-8, 0, -18], foot_r: [-0.04, 0, -0.24, 4, 20] })],
    [1.3, s({ at: [0.01, -0.04, 0], spine: [12, 2, 0], neck: [12, 2, 2], head: [4, -2, 4], foot_r: [-0.03, 0.012, -0.15, 8, 18] })],
    [1.9, STOOP],
  ], { order: BLOW }),
  posed('stagger_leg', 2.4, STOOP, [
    [0, STOOP], [0.14, s({ at: [-0.05, -0.13, 0.02], hips: [8, 6, 8], spine: [14, 0, -4], upper_arm_l: [-24, 0, 34], upper_arm_r: [-20, 0, -40], foot_l: [0.02, 0.02, 0.16, 0, 8], foot_r: [-0.02, 0.02, -0.18, 26, 12] })],
    [0.36, KNEEL], [0.62, { ...KNEEL, at: [-0.03, -0.44, 0.05], spine: [27, 0, 5], chest: [22, 0, 0], head: [16, 0, 8] }],
    [1.35, { ...KNEEL, at: [-0.01, -0.425, 0.04], spine: [22, 0, 3], head: [-4, 0, 5] }],
    [1.62, { ...KNEEL, at: [0.03, -0.39, 0.11], hips: [22, 0, 2], spine: [28, 0, 0], upper_arm_l: [-58, 0, 6], foot_r: [-0.02, 0.03, -0.32, 62, 8] }],
    [2.05, s({ at: [0.02, -0.12, 0.06], hips: [16, 0, 0], spine: [20, 0, 0], chest: [12, 0, 0], foot_l: [0.02, 0, 0.20, 0, 8], foot_r: [-0.02, 0.03, -0.18, 26, 14] })],
    [2.4, STOOP],
  ]),
  posed('blind_recoil', 0.8, STOOP, [[0, STOOP], [0.28, SHIELD], [0.52, { ...SHIELD, at: [-0.03, -0.07, -0.09], head: [20, -28, 8] }], [0.8, mixed(SHIELD, STOOP, 0.55)]], { order: { head: 0, neck: 0.01, chest: 0.03, spine: 0.04, hips: 0.05, upper_arm_r: 0.02, forearm_r: 0.04, hand_r: 0.06, upper_arm_l: 0.06, forearm_l: 0.08, hand_l: 0.10 } }),
  posed('down_loop', 2.0, DOWN, [[0, DOWN], [2, DOWN]], { loop: true, breath: 0.25 }),
  posed('death', 1.8, STOOP, [
    [0, STOOP], [0.17, mixed(STOOP, HEAD_HIT, 0.75)], [0.55, { ...KNEEL, at: [-0.01, -0.40, -0.02], spine: [6, 0, 4], neck: [18, 0, 2], head: [18, 0, 4], foot_l: [0.02, 0.025, -0.28, 58, 6] }],
    [0.86, FOLD], [1.32, DOWN], [1.44, { ...DOWN, at: [0.02, -0.762, 0.30], neck: [-10, 30, 0] }], [1.8, DOWN],
  ], { order: BLOW }),
  posed('open_door', 1.2, STOOP, [[0, STOOP], [0.40, PUSH], [0.78, { ...PUSH, at: [0, -0.05, 0.10], hips: [14, 0, 1], spine: [18, 0, 0], forearm_l: [-10, 0, 0], forearm_r: [-20, 0, 0] }], [1.2, STOOP]]),
];

// ---------------------------------------------------------------------------------------------------------------- the file
const chunks = [];
let size = 0;
const json = { asset: { version: '2.0', generator: 'build_wax_clips.mjs' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [], animations: [], accessors: [], bufferViews: [], buffers: [] };
const index = Object.fromEntries(NAMES.map((n, i) => [n, i]));
for (const n of NAMES) {
  const kids = NAMES.filter((k) => rig.bones[k].parent === n).map((k) => index[k]);
  json.nodes.push({ name: n, translation: [...rig.bones[n].localPos], ...(kids.length && { children: kids }) });
}
function accessor(values, type) {
  const data = Buffer.from(new Float32Array(values).buffer), count = values.length / { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
  json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: data.length });
  json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count, type, ...(type === 'SCALAR' && { min: [Math.min(...values)], max: [Math.max(...values)] }) });
  chunks.push(data);
  size += data.length;
  return json.accessors.length - 1;
}
for (const c of clips) {
  const a = { name: c.name, samplers: [], channels: [] };
  for (const t of c.tracks) {
    a.samplers.push({ input: accessor(t.times, 'SCALAR'), output: accessor(t.values, t.path === 'rotation' ? 'VEC4' : 'VEC3'), interpolation: 'LINEAR' });
    a.channels.push({ sampler: a.samplers.length - 1, target: { node: index[t.bone], path: t.path } });
  }
  json.animations.push(a);
}
json.buffers.push({ byteLength: size });
let text = Buffer.from(JSON.stringify(json));
text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(20), mid = Buffer.alloc(8);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + size, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
mid.writeUInt32LE(size, 0); mid.writeUInt32LE(0x004e4942, 4);
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(outFile, Buffer.concat([head, text, mid, ...chunks]));
console.log(`[OK] ${outFile}: ${clips.length} clips, ${(size / 1024).toFixed(0)} KB`);
