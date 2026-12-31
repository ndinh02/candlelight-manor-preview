#!/usr/bin/env node
/**
 * Finds how a gloved hand closes on an object. Reads the surface points grip_lab.mjs wrote (object space, metres), tries
 * palm positions around a sensible start, and closes the fingers from an open hand: when a link touches, it and the joints
 * before it stop and the ones after it go on. Prints the numbers for GRIPS (combat.js) and POSES (fpRig.js).
 *
 *   node tools/solve_grip.mjs <points folder> [kind ...]
 *
 * It only finds contact. Which grasp to use, and which way the forearm comes, is decided in SPEC, from how people hold it.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../engine/node_modules/three/build/three.module.js';

const D = Math.PI / 180, F = ['index', 'middle', 'ring', 'pinky'];
const LEN = { index: [0.044, 0.027, 0.017], middle: [0.048, 0.030, 0.018], ring: [0.044, 0.028, 0.017], pinky: [0.034, 0.021, 0.014], thumb: [0.040, 0.034, 0.020] };
const RAD = { index: 0.0107, middle: 0.0111, ring: 0.0106, pinky: 0.0093, thumb: 0.0125 };
const KNUCKLE = { index: [-0.003, 0.031, -0.090], middle: [0, 0.0105, -0.095], ring: [0, -0.010, -0.091], pinky: [-0.003, -0.029, -0.082], thumb: [-0.012, 0.020, -0.024] };
const SOCKET = new THREE.Vector3(-0.031, 0.002, -0.078);
const THUMB_Q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-0.42, 0.50, -0.76).normalize());

/**
 * pos/rot: where the palm socket starts, in the object's space (rot in degrees, order YXZ). search: how far it may move.
 * through: or start with a point this far along a finger. pre: the hand before it closes (a finger enters a ring bent).
 * wrap: fingers that have to hold. bent: how far their middle joint has to bend before it counts as holding. fixed: angles that are chosen, not found (a finger along a frame). thumb: where to begin.
 * trigger: the front of the trigger blade: the first finger's last joint is laid on it, resting and pulled 4 mm back.
 */
const SPEC = {
  // Index through the ring, thumb pressed on the rest above it, the others rolled in under the pan.
  candle: { through: ['index', [0.096, 0.0230, 0], 0.030], rot: [-8, 20, -14], turn: [5, 6, 5], search: [0.006, 0.004, 0.012], wrap: ['index', 'middle'], bent: 40, spread: { index: 6, middle: -5, ring: -5, pinky: -6 }, pre: { index: [0, 30, 20], middle: [4, 20, 12], ring: [16, 34, 22], pinky: [30, 44, 28] }, thumb: [-8, 0, 0, 20], thumbAt: [0.094, 0.0630, 0.002] },
  // A fist over the grip, back of the hand to the eye; the lantern hangs in front of the forearm.
  lantern: { pos: [0, 0.300, 0.008], rot: [42, 0, 90], search: [0, 0.022, 0.022], wrap: F, thumb: [30, -20, 25, 25] },
  // Three fingers through both wire handles from the right, index along the drum, thumb on the other side.
  flashlight: { pos: [-0.142, 0.100, 0.006], rot: [20, -90, 0], turn: [6, 0, 0], search: [0.012, 0.010, 0.008], wrap: ['middle', 'ring', 'pinky'], bent: 60, pre: { middle: [0, 78, 20], ring: [0, 78, 20], pinky: [0, 78, 20] }, along: [0, 10, 6], thumb: [0, 10, 10, 10] },
  // Web high on the back of the butt, three fingers round it, the first straight along the frame.
  revolver_webley: { pos: [0, -0.012, 0.012], rot: [-4, 0, 0], search: [0.010, 0.012, 0.016], bent: 60, wrap: ['middle', 'ring', 'pinky'], thumb: [20, -20, 10, 10], along: [6, 12, 8], trigger: [0, 0.0190, -0.0360], frame: true },
  percussion_pistol: { pos: [0, -0.016, 0.014], rot: [-4, 0, 0], search: [0.010, 0.012, 0.018], bent: 60, wrap: ['middle', 'ring', 'pinky'], thumb: [20, -20, 10, 10], along: [6, 12, 8], trigger: [0, 0.0180, -0.0450], frame: true },
  coach_gun: { pos: [0, -0.004, 0.028], rot: [-12, 0, 0], turn: [6, 0, 0], search: [0.010, 0.016, 0.008], bent: 55, wrap: ['middle', 'ring', 'pinky'], thumb: [30, -10, 20, 20], along: [6, 12, 8], trigger: [0, 0.0180, -0.0400], frame: true },
  // The left hand, solved as a right one on the mirrored gun: fore-end lying in the palm, fingers up its far side.
  coach_gun_left: { mirror: true, of: 'coach_gun', pos: [0, -0.004, -0.215], rot: [0, 18, -78], search: [0.014, 0.018, 0.02], wrap: F, thumb: [-10, 0, 20, 10] },
};

const dir = process.argv[2], kinds = process.argv.length > 3 ? process.argv.slice(3) : Object.keys(SPEC);
if (!dir) { console.error('Usage: node tools/solve_grip.mjs <points folder> [kind ...]'); process.exit(2); }

function segGap(P, a, b, r) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = dx * dx + dy * dy + dz * dz || 1e-9;
  let best = 9;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i] - a[0], y = P[i + 1] - a[1], z = P[i + 2] - a[2], t = Math.max(0, Math.min(1, (x * dx + y * dy + z * dz) / L));
    const d = (x - dx * t) ** 2 + (y - dy * t) ** 2 + (z - dz * t) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best) - r;
}
function fingerLinks(f, a) { // a finger bends in a plane of constant y
  const p = [KNUCKLE[f]]; let t = 0;
  for (let j = 0; j < 3; j++) { t += a[j] * D; const q = p[j], l = LEN[f][j]; p.push([q[0] - Math.sin(t) * l, q[1], q[2] - Math.cos(t) * l]); }
  return p;
}
function thumbLinks([swing, lift, c2, c3]) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(lift * D, swing * D, 0, 'YXZ')).premultiply(THUMB_Q), p = [new THREE.Vector3(...KNUCKLE.thumb)];
  for (let j = 0; j < 3; j++) {
    if (j) { const c = (j === 1 ? c2 : c3) * D; q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35 * c, c, 0, 'YXZ'))); }
    p.push(new THREE.Vector3(0, 0, -LEN.thumb[j]).applyQuaternion(q).add(p[j]));
  }
  return p.map((v) => v.toArray());
}
const gaps = (P, f, links) => [0, 1, 2].map((j) => segGap(P, links[j], links[j + 1], RAD[f] * (j === 2 ? 0.92 : 1)));

/** Points near one finger's plane only: everything else can never touch it. */
let spread = {};
const slab = (P, f) => {
  const [, y, z] = KNUCKLE[f], r = RAD[f] + 0.004, c = Math.cos((spread[f] ?? 0) * D), n = Math.sin((spread[f] ?? 0) * D), o = [];
  // A finger spread to the side is measured in its own plane: the points are turned back by the same angle.
  for (let i = 0; i < P.length; i += 3) { const b = P[i + 1] - y, d = P[i + 2] - z, v = b * c + d * n; if (Math.abs(v) < r) o.push(P[i], y + v, z - b * n + d * c); }
  return o;
};

function close(P, f, step = 3, pre = null) {
  const S = slab(P, f), a = [...(pre ?? [-4, 6, 4])], RATE = [1, 1.2, 0.84], MAX = [88, 104, 66], stop = [false, false, false];
  if (!S.length) return { a: f === 'pinky' ? [70, 80, 45] : [60, 75, 45], g: [0.05, 0.05, 0.05] };
  let g = gaps(S, f, fingerLinks(f, a));
  if (Math.min(...g) < -0.0015) return { a, g, blocked: true };
  for (let k = 0; k < 140 && stop.includes(false); k++) {
    const b = a.map((v, j) => (stop[j] ? v : Math.min(MAX[j], v + RATE[j] * step)));
    const h = gaps(S, f, fingerLinks(f, b));
    let hit = -1;
    for (let j = 0; j < 3; j++) if (h[j] < 0) hit = j;
    if (hit >= 0) { for (let j = 0; j <= hit; j++) stop[j] = true; continue; }
    b.forEach((v, j) => { if (v >= MAX[j]) stop[j] = true; a[j] = v; });
    g = h;
  }
  return { a, g };
}
/** The palm is a row of bones: how far it is from the object. */
const palmGap = (P) => Math.min(...F.map((f) => segGap(P, [KNUCKLE[f][0] + 0.002, KNUCKLE[f][1] * 0.85, -0.030], KNUCKLE[f], 0.0135)));

for (const kind of kinds) {
  const s = SPEC[kind];
  spread = s.spread ?? {};
  const raw = JSON.parse(fs.readFileSync(path.join(dir, `${s.of ?? kind}.points.json`)));
  // One point per 2.5 mm is plenty for a glove.
  const seen = new Set(), obj = [];
  for (let i = 0; i < raw.length; i += 3) { const x = s.mirror ? -raw[i] : raw[i], k = `${Math.round(x * 400)},${Math.round(raw[i + 1] * 400)},${Math.round(raw[i + 2] * 400)}`; if (!seen.has(k)) { seen.add(k); obj.push(new THREE.Vector3(x, raw[i + 1], raw[i + 2])); } }
  // How the hand is turned is tried too, in a few steps round the start, as far as `turn` allows.
  const turned = (dx, dy, dz) => {
    const rot = [s.rot[0] + dx, s.rot[1] + dy, s.rot[2] + dz], q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot.map((d) => d * D), 'YXZ'));
    let pos = s.pos;
    if (s.through) { const [f, at, along] = s.through, k = KNUCKLE[f]; pos = new THREE.Vector3(...at).sub(new THREE.Vector3(k[0], k[1], k[2] - along).sub(SOCKET).applyQuaternion(q)).toArray(); }
    return { rot, iq: q.invert(), pos };
  };
  const inHand = (pos, iq) => { const o = [], v = new THREE.Vector3(); for (const p of obj) { v.copy(p).sub(pos).applyQuaternion(iq).add(SOCKET); if (v.x > -0.13 && v.x < 0.05 && Math.abs(v.y) < 0.09 && v.z > -0.22 && v.z < 0.04) o.push(v.x, v.y, v.z); } return o; };
  let overall = null;
  const T = s.turn ?? [0, 0, 0], steps = (m) => (m ? [-m, 0, m] : [0]);
  for (const dx of steps(T[0])) for (const dy of steps(T[1])) for (const dz of steps(T[2])) {
  const { rot, iq, pos: from } = turned(dx, dy, dz);
  let best = null;
  const n = [-1, -0.5, 0, 0.5, 1];
  for (let round = 0, c = new THREE.Vector3(...from), r = new THREE.Vector3(...s.search); round < 3; round++, c = best.pos.clone(), r = r.multiplyScalar(0.4)) {
    for (const i of n) for (const j of n) for (const k of n) {
      if ((!r.x && i) || (!r.y && j) || (!r.z && k)) continue;
      const pos = new THREE.Vector3(c.x + i * r.x, c.y + j * r.y, c.z + k * r.z), P = inHand(pos, iq), palm = palmGap(P);
      let cost = palm < -0.002 ? 60 + -palm * 9000 : Math.max(0, palm - 0.003) * 500;
      const fingers = {};
      for (const f of s.wrap) {
        const o = close(P, f, 4, s.pre?.[f]); fingers[f] = o;
        if (o.blocked) cost += 40;
        cost += (Math.max(0, o.g[1]) + Math.max(0, o.g[2]) * 1.5 + Math.max(0, o.g[0]) * 0.5) * 700;
        cost += Math.max(0, (s.bent ?? 35) - o.a[1]) * 1.2 + Math.max(0, o.a[0] - 80) * 0.3; // a finger that stopped before it bent holds nothing
      }
      if (s.frame) cost += Math.abs(pos.y - s.pos[1]) * -120 * Math.sign(pos.y - s.pos[1]); // high on the butt
      if (!best || cost < best.cost) best = { cost, pos, palm, rot, iq };
    }
  }
  if (!overall || best.cost < overall.cost) overall = best;
  }
  const best = overall, iq = best.iq;
  const P = inHand(best.pos, iq), out = {}, g = {};
  for (const f of F) {
    if (s.along && f === 'index') { // straight along the frame, moved out until it is beside it, not in it
      const S = slab(P, f), a = [...s.along]; let h;
      while ((h = gaps(S, f, fingerLinks(f, a))) && Math.min(...h) < 0 && a[0] > -20) a[0] -= 1;
      while (Math.min(...(h = gaps(S, f, fingerLinks(f, a)))) > 0.0005 && a[0] < 30) a[0] += 1;
      out[f] = a; g[f] = h;
    } else { const o = close(P, f, 1, s.pre?.[f]); out[f] = o.a.map(Math.round); g[f] = o.g; }
  }
  let tb = null;
  const TP = P, at = s.thumbAt && new THREE.Vector3(...s.thumbAt).sub(best.pos).applyQuaternion(iq).add(SOCKET);
  for (let sw = -20; sw <= 60; sw += 8) for (let li = -56; li <= 32; li += 8) for (const c2 of [-10, 8, 26, 44]) for (const c3 of [0, 20, 40]) {
    const t = [sw, li, c2, c3], L = thumbLinks(t), h = gaps(TP, 'thumb', L), tip = L[3];
    let cost = h.reduce((x, v) => x + (v < -0.001 ? -v * 6000 : 0), 0) + Math.abs(h[2]) * 900 + t.reduce((x, v, i) => x + Math.abs(v - s.thumb[i]) * 0.05, 0);
    if (at) cost += Math.hypot(tip[0] - at.x, tip[1] - at.y, tip[2] - at.z) * 500;
    // Not through the fingers.
    for (const f of ['index', 'middle']) { const fl = fingerLinks(f, out[f]); for (let i = 0; i < 3; i++) for (let u = 0; u <= 1; u += 0.5) { const m = fl[i].map((v, k) => v + (fl[i + 1][k] - v) * u); for (let j = 1; j < 3; j++) { const d = segGap(m, L[j], L[j + 1], RAD.thumb + RAD[f]); if (d < -0.003) cost += -d * 1500; } } }
    if (!tb || cost < tb.cost) tb = { cost, t, h };
  }
  out.thumb = tb.t; g.thumb = tb.h;
  const mm = (a) => a.map((v) => +(v * 1000).toFixed(1)).join('/');
  console.log(`${kind}: pos [${best.pos.toArray().map((v) => v.toFixed(4))}] rot [${best.rot}] palm ${(best.palm * 1000).toFixed(1)} mm`);
  console.log(`  { ${[...F, 'thumb'].map((f) => `${f}: [${[...out[f], ...(spread[f] ? [spread[f]] : [])].join(', ')}]`).join(', ')} }`);
  if (s.trigger) for (const [name, back] of [['trigger', 0], ['pull', 0.004]]) {
    const at = new THREE.Vector3(s.trigger[0], s.trigger[1], s.trigger[2] - RAD.index * 0.92 + back).sub(best.pos).applyQuaternion(iq).add(SOCKET);
    let t = null;
    for (let sp = -16; sp <= 16; sp += 4) {
      spread = { index: sp }; const S = slab(P, 'index'), c = Math.cos(sp * D), n = Math.sin(sp * D), b = at.y - KNUCKLE.index[1], d = at.z - KNUCKLE.index[2];
      const m = [at.x, KNUCKLE.index[1] + b * c + d * n, KNUCKLE.index[2] - b * n + d * c];
      for (let a = -20; a <= 50; a += 5) for (let e = 10; e <= 100; e += 6) for (let f = 5; f <= 60; f += 9) {
        const L = fingerLinks('index', [a, e, f]), mid = L[2].map((v, k) => v * 0.45 + L[3][k] * 0.55), off = Math.hypot(mid[0] - m[0], mid[1] - m[1], mid[2] - m[2]);
        if (off > 0.012) continue;
        const h = gaps(S, 'index', L), cost = off * 1000 + h.reduce((x, v) => x + Math.max(0, -v - 0.001) * 900, 0) + Math.abs(f - e * 0.6) * 0.03;
        if (!t || cost < t.cost) t = { cost, a: [a, e, f, sp], h, off };
      }
    }
    console.log(t ? `  ${name}: index [${t.a}] off ${(t.off * 1000).toFixed(1)} gaps ${mm(t.h)}` : `  ${name}: out of reach`);
  }
  console.log(`  gaps mm  ${[...F, 'thumb'].map((f) => `${f} ${mm(g[f])}`).join('  ')}`);
}
