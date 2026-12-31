#!/usr/bin/env node
/**
 * Offline SDF base mesh extractor for Candlelight Manor.
 * Uses threejs-skills/people (implicit.js, anatomy.js, face.js, hand.js) in pure Node.js
 * to extract seamless single-volume anatomical meshes with zero runtime browser stall:
 *   - fp_hand_sdf_right.obj        (wrist -> palm -> thumb ball -> knuckles -> 5 fingers, aligned to fpRig.js)
 *   - enemy_sdf_wax_body.obj / _head.obj
 *   - enemy_sdf_vesper_body.obj / _head.obj
 *   - enemy_sdf_warden_body.obj / _head.obj
 *
 * Output goes to SCRATCH/sdf_bases/ (override with --out <dir>).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Matrix4, Vector3, Quaternion, Euler } from '../engine/node_modules/three/build/three.module.js';

const PEOPLE = '../engine/node_modules/threejs-skills/skills/threejs-character-animation/assets/people';
const { Volume, skinOf, frame, soft } = await import(`${PEOPLE}/implicit.js`);
const { anatomy, on } = await import(`${PEOPLE}/anatomy.js`);
const { skull, join } = await import(`${PEOPLE}/face.js`);
const { createRig } = await import('../engine/node_modules/threejs-skills/skills/threejs-character-animation/assets/locomotion/index.js');

const SCRATCH = process.env.MANOR_SCRATCH ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.scratch');
const DEFAULT_OUT = path.join(SCRATCH, 'sdf_bases');
const outIdx = process.argv.indexOf('--out');
const OUT_DIR = outIdx >= 0 && process.argv[outIdx + 1] ? path.resolve(process.argv[outIdx + 1]) : DEFAULT_OUT;
fs.mkdirSync(OUT_DIR, { recursive: true });

function writeObj(filePath, mesh, { transform = null, flipWinding = false } = {}) {
  const { position, normal, index } = mesh;
  const nVerts = position.length / 3;
  const lines = [`# Extracted from threejs-skills/people implicit SDF (${nVerts} verts, ${index.length / 3} tris)`];
  const v = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < nVerts; i++) {
    v.set(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
    if (transform) transform(v, false);
    lines.push(`v ${v.x.toFixed(6)} ${v.y.toFixed(6)} ${v.z.toFixed(6)}`);
  }
  for (let i = 0; i < nVerts; i++) {
    n.set(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]);
    if (transform) transform(n, true);
    n.normalize();
    lines.push(`vn ${n.x.toFixed(5)} ${n.y.toFixed(5)} ${n.z.toFixed(5)}`);
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] + 1;
    const b = index[i + 1] + 1;
    const c = index[i + 2] + 1;
    if (flipWinding) lines.push(`f ${a}//${a} ${c}//${c} ${b}//${b}`);
    else lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
  }
  fs.writeFileSync(filePath, lines.join('\n') + '\n');
  console.log(`[SDF] Wrote ${path.basename(filePath)}: ${nVerts} verts, ${index.length / 3} tris`);
}

function buildRestFpHandRight() {
  // Rig space of fpRig.js (right hand, side=+1):
  //   wrist = (0, 0, 0), fingers point -Z, thumb at +Y, right palm faces -X, dorsal faces +X.
  // Built as a SINGLE continuous SDF volume (zero seam between forearm, wrist, palm, thumb ball, knuckles & 5 fingers).
  const vol = new Volume();
  const addEll = (o, r, k = 0.012, up = [0, 1, 0], front = [0, 0, 1], op = 'add') => {
    vol.ellipsoid(frame(o, up, front), r, k, op);
  };
  const addCone = (a, b, r1, r2, k = 0.008, flat = 1, front = [1, 0, 0], op = 'add') => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(...d);
    vol.cone(frame(a, d, front), len, r1, r2, k, op, flat);
  };

  // Forearm & wrist transition (flat oval cross-section, wider vertically in Y than X thickness).
  addCone([0.006, 0.004, 0.235], [0.003, 0.001, 0.088], 0.036, 0.0285, 0.018, 0.86, [0, 1, 0]);
  addCone([0.003, 0.001, 0.088], [0.000, 0.000, 0.006], 0.0285, 0.0245, 0.015, 0.72, [0, 1, 0]);
  // Ulnar styloid bump (wrist bone on pinky-dorsal side) & radial wrist tendon ridge.
  addEll([0.013, -0.021, 0.014], [0.009, 0.009, 0.012], 0.009);
  addEll([0.010, 0.018, 0.018], [0.008, 0.009, 0.013], 0.009);

  // Palm core: slightly cupped anatomical metacarpal block (dorsal slightly arched toward +X, palm hollow at -X).
  addEll([0.000, 0.012, -0.044], [0.0145, 0.028, 0.048], 0.013);
  addEll([0.001, -0.012, -0.042], [0.0138, 0.024, 0.045], 0.013);
  // Subtle palmar hollow carve so gloved palm isn't puffy.
  addEll([-0.024, 0.000, -0.046], [0.014, 0.020, 0.026], 0.012, [0, 1, 0], [0, 0, 1], 'cut');
  // Metacarpal knuckle bridge spanning index -> pinky roots.
  addCone([-0.002, 0.031, -0.084], [-0.002, -0.029, -0.077], 0.0118, 0.0108, 0.008, 1.0, [1, 0, 0]);
  // Thenar eminence (muscular ball of the thumb) and hypothenar heel pad (below pinky).
  addEll([-0.010, 0.022, -0.027], [0.014, 0.019, 0.027], 0.012, [0, 0.85, -0.52], [1, 0, 0]);
  addEll([-0.009, -0.020, -0.034], [0.012, 0.014, 0.032], 0.011, [0, -0.98, -0.18], [1, 0, 0]);

  // Exact fpRig.js bone origins & lengths so Blender rigging matches 1:1.
  const FINGER_SPECS = [
    { root: [-0.003, 0.031, -0.090], lengths: [0.044, 0.027, 0.024], r: [0.0106, 0.0094, 0.0085, 0.0074] }, // index
    { root: [0.000, 0.0105, -0.095], lengths: [0.048, 0.030, 0.025], r: [0.0110, 0.0098, 0.0089, 0.0078] }, // middle
    { root: [0.000, -0.010, -0.091], lengths: [0.044, 0.028, 0.024], r: [0.0104, 0.0092, 0.0083, 0.0072] }, // ring
    { root: [-0.003, -0.029, -0.082], lengths: [0.034, 0.021, 0.020], r: [0.0091, 0.0080, 0.0072, 0.0063] }, // pinky
  ];
  for (const f of FINGER_SPECS) {
    // Raised dorsal MCP knuckle dome
    addEll([f.root[0] + 0.0075, f.root[1], f.root[2] + 0.006], [0.0065, 0.0085, 0.0085], 0.0065);
    // Subtle extensor tendon ridge from wrist to knuckle
    addCone([0.012, f.root[1] * 0.42, -0.006], [0.011, f.root[1], f.root[2] + 0.010], 0.0034, 0.0032, 0.005);
    let z = f.root[2];
    for (let j = 0; j < 3; j++) {
      const zNext = z - f.lengths[j];
      addCone([f.root[0], f.root[1], z], [f.root[0], f.root[1], zNext + (j === 2 ? f.r[3] * 0.45 : 0)], f.r[j], f.r[j + 1], 0.0042, 1, [1, 0, 0]);
      // Fleshy palmar pad under each phalanx + dorsal PIP/DIP knuckle crest
      const zm = (z + zNext) * 0.5;
      addEll([f.root[0] - f.r[j] * 0.25, f.root[1], zm], [f.r[j] * 0.85, f.r[j + 1] * 0.90, f.lengths[j] * 0.44], 0.0045);
      if (j < 2) {
        addEll([f.root[0] + f.r[j + 1] * 0.42, f.root[1], zNext], [f.r[j + 1] * 0.65, f.r[j + 1] * 0.88, 0.0055], 0.0045);
      } else {
        // Fingertip pad & subtle nail bevel ridge
        addEll([f.root[0] - 0.001, f.root[1], zNext + 0.005], [f.r[3] * 0.95, f.r[3] * 0.96, 0.0095], 0.004);
      }
      z = zNext;
    }
    // Soft anatomical interdigital web at finger base
    addEll([f.root[0] - 0.002, f.root[1], f.root[2] + 0.005], [0.008, 0.011, 0.010], 0.006);
  }

  // Thumb aligned to fpRig.js THUMB_DIR = (-0.42, 0.50, -0.76).normalized()
  const tDir = new Vector3(-0.42, 0.50, -0.76).normalize();
  const tRoot = new Vector3(-0.012, 0.020, -0.024);
  const tLens = [0.040, 0.034, 0.029];
  const tR = [0.0138, 0.0122, 0.0106, 0.0090];
  let tp = tRoot.clone();
  for (let j = 0; j < 3; j++) {
    const tn = tp.clone().addScaledVector(tDir, tLens[j] - (j === 2 ? tR[3] * 0.45 : 0));
    addCone(tp.toArray(), tn.toArray(), tR[j], tR[j + 1], j === 0 ? 0.011 : 0.0048, 1, [1, 0, 0]);
    const tm = tp.clone().lerp(tn, 0.5);
    addEll([tm.x, tm.y, tm.z], [tR[j + 1] * 0.94, tR[j + 1] * 0.96, tLens[j] * 0.42], 0.005, tDir.toArray(), [1, 0, 0]);
    tp = tp.clone().addScaledVector(tDir, tLens[j]);
  }
  // Thumb web fold blending cleanly into index metacarpal
  addCone([-0.010, 0.026, -0.038], [-0.018, 0.036, -0.056], 0.009, 0.006, 0.009);

  // Extract single continuous surface at fine resolution (3.0 mm cells -> ~10K–13K tris, zero seams).
  const mesh = skinOf(vol, {
    min: [-0.095, -0.068, -0.225],
    max: [0.065, 0.115, 0.235],
    cell: 0.0031,
    relax: 3,
    grain: 0.0007,
  });
  writeObj(path.join(OUT_DIR, 'fp_hand_sdf_right.obj'), mesh);
}

function buildEnemySkeletonPose(profile, targetHeight) {
  // Build a neutral standing skeleton with slight A-pose separation so arms never weld to torso.
  const rig = createRig({ legs: profile.legs, build: profile.build, shoulder: 0.19 - 0.014 * profile.figure, name: profile.name });
  const rad = Math.PI / 180;
  const poseTurns = {
    upperL: [0, 0, 22],
    upperR: [0, 0, -22],
    lowerL: [-6, 0, 0],
    lowerR: [-6, 0, 0],
    thighL: [0, 0, 4],
    thighR: [0, 0, -4],
  };
  for (const [n, b] of Object.entries(rig.bones)) {
    const e = poseTurns[n];
    if (e) b.quaternion.setFromEuler(new Euler(e[0] * rad, e[1] * rad, e[2] * rad));
  }
  rig.root.updateMatrixWorld(true);
  const inv = rig.root.matrixWorld.clone().invert();
  const world = Object.fromEntries(
    Object.entries(rig.bones).map(([n, b]) => [n, new Matrix4().multiplyMatrices(inv, b.matrixWorld)]),
  );
  // Compute vertical scale so crown of head matches enemy archetype height cleanly.
  const headPos = new Vector3().setFromMatrixPosition(world.head);
  const approxCrownY = headPos.y + 0.19;
  const heightScale = targetHeight / approxCrownY;
  return { world, headPos, heightScale };
}

function buildEnemySdf(name, profile, targetHeight, { bodyCell = 0.012, headCell = 0.0036 } = {}) {
  const { world, headPos, heightScale } = buildEnemySkeletonPose(profile, targetHeight);
  const body = anatomy(world, profile);
  const head = skull(world, profile);
  const all = join(body, head, headPos.y);

  // Feet on y = 0, facing +Z. Scale uniformly to exact targetHeight.
  const scaleAndGround = (v, isNormal) => {
    if (isNormal) return;
    v.multiplyScalar(heightScale);
  };
  const bodyClip = (x, y, z) => {
    // Keep torso, arms, hands, thighs, shins up to neck seam (head exported separately at finer resolution).
    const aboveNeck = y - headPos.y + 0.048 + 0.10 * (z - headPos.z);
    return 0.012 - aboveNeck;
  };
  const bodyMesh = skinOf(all, {
    min: [-0.82, 0.015, -0.28],
    max: [0.82, headPos.y + 0.04, 0.30],
    cell: bodyCell,
    clip: bodyClip,
    relax: 2,
    grain: 0.0012,
  });
  writeObj(path.join(OUT_DIR, `enemy_sdf_${name}_body.obj`), bodyMesh, { transform: scaleAndGround });

  // High-detail seamless skull/face/ears/jaw/neck collar (overlap slightly into body neck for watertight join).
  const headClip = (x, y, z) => y - headPos.y + 0.068 + 0.10 * (z - headPos.z);
  const headMesh = skinOf(all, {
    min: [headPos.x - 0.125, headPos.y - 0.105, headPos.z - 0.125],
    max: [headPos.x + 0.125, headPos.y + 0.215, headPos.z + 0.140],
    cell: headCell,
    clip: headClip,
    relax: 2,
    grain: 0.0006,
  });
  writeObj(path.join(OUT_DIR, `enemy_sdf_${name}_head.obj`), headMesh, { transform: scaleAndGround });
}

console.log('[SDF] Extracting seamless SDF meshes into', OUT_DIR);
buildRestFpHandRight();
buildEnemySdf('wax', { name: 'WaxServant', figure: 0.25, muscle: 0.80, weight: 0.88, build: 0.96, legs: 0.98, faceWidth: 0.96, jawWidth: 0.94, noseScale: 1.0, lips: 0.95 }, 1.72, { bodyCell: 0.014, headCell: 0.0042 });
buildEnemySdf('vesper', { name: 'VesperStalker', figure: 0.70, muscle: 0.74, weight: 0.74, build: 0.88, legs: 1.12, faceWidth: 0.90, jawWidth: 0.82, noseScale: 1.06, lips: 0.90 }, 1.90, { bodyCell: 0.014, headCell: 0.0042 });
buildEnemySdf('warden', { name: 'WingWarden', figure: 0.0, muscle: 1.32, weight: 1.16, build: 1.18, legs: 1.08, faceWidth: 1.06, jawWidth: 1.12, noseScale: 1.05, lips: 0.95 }, 2.18, { bodyCell: 0.016, headCell: 0.0050 });
console.log('[SDF] Done.');
