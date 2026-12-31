#!/usr/bin/env node
/**
 * Writes an enemy's 12 clips into one GLB that attach_enemy_clips.mjs takes as --donor.
 *
 *   node tools/build_enemy_clips.mjs <wax|vesper> --rig <baked.glb> --mocap <folder with 100STYLE .bvh files> --out <clips.glb>
 *
 * What each one does is in tools/clips/<name>.mjs. Walking, chasing and waiting are recorded motion (100STYLE by Ian Mason, CC BY 4.0).
 * Actions the recordings lack are posed:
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
const prefix = process.argv[2], rigFile = arg('--rig'), mocap = arg('--mocap'), outFile = arg('--out');
const whoFile = path.join(HERE, 'clips', `${prefix}.mjs`);
if (!rigFile || !mocap || !outFile || !fs.existsSync(whoFile)) { console.error('Usage: node build_enemy_clips.mjs <wax|vesper> --rig <baked.glb> --mocap <folder> --out <clips.glb>'); process.exit(2); }
const who = await import(pathToFileURL(whoFile).href);

const FPS = 30, D = Math.PI / 180;
const rig = readGlbSkeleton(rigFile);
const NAMES = rig.order.filter((n) => !n.startsWith('coat_'));
const V = (a) => new THREE.Vector3(...a);
const REST = Object.fromEntries(NAMES.map((n) => [n, V(rig.bones[n].worldPos)]));
const LOCAL = Object.fromEntries(NAMES.map((n) => [n, V(rig.bones[n].localPos)]));

// ------------------------------------------------------------------------------------------------------------ recorded
function recorded(name, { file, from, length, stoop = 0, speed = 0, mirror = false, look = null, hold = null, sink = 0 }) {
  const { clip, stats } = retargetBvhToClip({
    bvhText: fs.readFileSync(path.join(mocap, file), 'utf8'), glb: rig, name: `${prefix}_${name}`,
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
  if (hold) for (const f of frames.slice(0, n)) for (const [bone, [x, y, z, stays]] of Object.entries(hold)) {
    f.local[bone].slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, z * D, 'YXZ')), 1 - stays);
  }
  if (look) for (const f of frames.slice(0, n)) for (const [bone, share, late] of [['spine', 0.12, 0.16], ['chest', 0.22, 0.10], ['neck', 0.28, 0.04], ['head', 0.38, 0]]) {
    // The eyes find it first and the shoulders follow.
    const t = (f.t - late + seconds) % seconds, [yaw, pitch] = [1, 2].map((k) => curve(look.map((l) => l[0]), look.map((l) => l[k]), t));
    f.local[bone].multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * share * D, yaw * share * D, 0, 'YXZ')));
  }
  const held = plant(frames, seconds, speed, sink);
  if (speed) console.log(`  ${prefix}_${name}: recorded at ${stats.meanSpeed.toFixed(2)} m/s, played ${faster.toFixed(2)} times as fast, cycle ${seconds.toFixed(2)} s, step ${(speed * seconds / 2).toFixed(2)} m, on the floor left ${held.l} right ${held.r}`);
  return toClip(`${prefix}_${name}`, seconds, frames);
}

/**
 * Holds the ball of each foot to the floor for as long as it carries weight. The floor runs backwards at `speed`, since the clip walks on
 * the spot. `sink` lowers the hips by so many metres, for longer steps than the legs can make: a leg pulled straight snaps at the knee. What has to be corrected at the end of one step turns gradually into what the next step needs, so no joint jumps.
 */
function plant(frames, seconds, speed, sink) {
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
      pos[`thigh_${s}`].y -= sink;
      leg(s, goal, local, world, pos, knee);
      local[`foot_${s}`] = world[`shin_${s}`].clone().invert().multiply(foot);
    }
  }
  for (const f of frames.slice(0, n)) f.at.y -= sink; // the last frame is the first one again
  frames[n] = { ...frames[0], t: seconds };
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
  return toClip(`${prefix}_${name}`, seconds, frames);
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
const mixed = (a, b, k) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((n) => {
  const p = a[n] ?? b[n], q = b[n] ?? a[n];
  return [n, Array.isArray(p) ? Array.from({ length: Math.max(p.length, q.length) }, (_, i) => (p[i] ?? 0) + ((q[i] ?? 0) - (p[i] ?? 0)) * k) : p + (q - p) * k];
}));

const clips = [...Object.entries(who.recorded).map(([name, r]) => recorded(name, r)), ...who.acted({ posed, mixed, WILL, BLOW })];

// ---------------------------------------------------------------------------------------------------------------- the file
const chunks = [];
let size = 0;
const json = { asset: { version: '2.0', generator: 'build_enemy_clips.mjs' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [], animations: [], accessors: [], bufferViews: [], buffers: [] };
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
