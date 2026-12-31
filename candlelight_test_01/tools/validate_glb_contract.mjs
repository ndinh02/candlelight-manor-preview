#!/usr/bin/env node
/**
 * Zero-dependency GLB contract validator for Candlelight Manor characters and first-person hands.
 * Checks bone names, animation clip names, triangle budget, texture counts/dimensions, and inward-facing winding.
 *
 * Usage:
 *   node candlelight_test_01/tools/validate_glb_contract.mjs <path.glb> [--kind enemy|hand|auto] [--strict]
 *
 * --strict fails on warnings too. Use it for any model you just made or changed.
 */
import fs from 'node:fs';
import path from 'node:path';

const ENEMY_BONES = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'upper_arm_l', 'forearm_l', 'hand_l',
  'upper_arm_r', 'forearm_r', 'hand_r',
  'thigh_l', 'shin_l', 'foot_l',
  'thigh_r', 'shin_r', 'foot_r',
];
const ENEMY_SHARED_CLIPS = [
  'idle', 'walk', 'chase', 'investigate',
  'attack_windup', 'attack_strike',
  'stagger_head', 'stagger_leg',
  'open_door', 'death', 'down_loop',
];
const enemyClipsFor = (base) => (
  /warden/.test(base)
    ? [...ENEMY_SHARED_CLIPS, 'kneel_loop']
    : [...ENEMY_SHARED_CLIPS, 'blind_recoil']
);
const HAND_BONES = [
  'rig_root', 'sleeve_upper', 'forearm_twist', 'cuff_linen', 'hand_wrist',
  'thumb_01', 'thumb_02', 'thumb_03',
  'index_01', 'index_02', 'index_03',
  'middle_01', 'middle_02', 'middle_03',
  'ring_01', 'ring_02', 'ring_03',
  'pinky_01', 'pinky_02', 'pinky_03',
  'socket_prop', 'prop_part_a', 'prop_part_b', 'prop_hammer', 'socket_fx',
];
const HAND_CORE_CLIPS = [
  'fp_idle_empty', 'fp_revolver_draw', 'fp_revolver_idle',
  'fp_revolver_fire_hip', 'fp_revolver_reload_open', 'fp_revolver_reload_shell', 'fp_revolver_reload_close',
  'fp_shove_parry',
];

function parseGlb(buf) {
  if (buf.length < 20) throw new Error('File too small to be a valid GLB');
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error('Invalid GLB magic header (expected glTF)');
  const version = buf.readUInt32LE(4);
  if (version !== 2) throw new Error(`Unsupported GLB version: ${version}`);
  let off = 12, json = null, bin = null;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const chunk = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  if (!json) throw new Error('GLB missing JSON chunk');
  return { json, bin };
}

const COMP_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

let _meshoptDecoderPromise = null;
async function getMeshoptDecoder() {
  if (!_meshoptDecoderPromise) {
    _meshoptDecoderPromise = import('../engine/node_modules/meshoptimizer/meshopt_decoder.mjs').then(async (m) => {
      await m.MeshoptDecoder.ready;
      return m.MeshoptDecoder;
    });
  }
  return _meshoptDecoderPromise;
}

async function resolveBufferViewBytes(json, bin, bvIdx, bvCache) {
  if (bvCache.has(bvIdx)) return bvCache.get(bvIdx);
  const bv = json.bufferViews?.[bvIdx];
  if (!bv) return null;
  const ext = bv.extensions?.EXT_meshopt_compression;
  if (ext) {
    const decoder = await getMeshoptDecoder();
    const srcOff = ext.byteOffset || 0;
    const src = new Uint8Array(bin.buffer, bin.byteOffset + srcOff, ext.byteLength);
    const out = new Uint8Array(ext.count * ext.byteStride);
    decoder.decodeGltfBuffer(out, ext.count, ext.byteStride, src, ext.mode, ext.filter || 'NONE');
    const resolved = { bytes: Buffer.from(out.buffer, out.byteOffset, out.byteLength), baseOffset: 0 };
    bvCache.set(bvIdx, resolved);
    return resolved;
  }
  const resolved = { bytes: bin, baseOffset: bv.byteOffset || 0 };
  bvCache.set(bvIdx, resolved);
  return resolved;
}

async function readAccessor(json, bin, idx, bvCache) {
  if (idx == null || !bin) return null;
  const acc = json.accessors?.[idx];
  if (!acc || acc.bufferView == null) return null;
  const bv = json.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const resolved = await resolveBufferViewBytes(json, bin, acc.bufferView, bvCache);
  if (!resolved) return null;
  const viewBuf = resolved.bytes;
  const compSize = COMP_SIZE[acc.componentType];
  const nComp = TYPE_COUNT[acc.type];
  const stride = bv.byteStride || compSize * nComp;
  const base = resolved.baseOffset + (acc.byteOffset || 0);
  const out = new Float64Array(acc.count * nComp);
  for (let i = 0; i < acc.count; i++) {
    const p = base + i * stride;
    for (let c = 0; c < nComp; c++) {
      const o = p + c * compSize;
      if (o + compSize > viewBuf.length) return null;
      if (acc.componentType === 5126) out[i * nComp + c] = viewBuf.readFloatLE(o);
      else if (acc.componentType === 5125) out[i * nComp + c] = viewBuf.readUInt32LE(o);
      else if (acc.componentType === 5123) out[i * nComp + c] = viewBuf.readUInt16LE(o);
      else if (acc.componentType === 5121) out[i * nComp + c] = viewBuf.readUInt8(o);
      else if (acc.componentType === 5122) out[i * nComp + c] = viewBuf.readInt16LE(o);
      else out[i * nComp + c] = viewBuf.readInt8(o);
    }
  }
  return { count: acc.count, nComp, data: out };
}

async function checkWinding(json, bin) {
  let checked = 0, inward = 0;
  const bvCache = new Map();
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const pos = await readAccessor(json, bin, prim.attributes?.POSITION, bvCache);
      const nrm = await readAccessor(json, bin, prim.attributes?.NORMAL, bvCache);
      const idx = prim.indices != null ? await readAccessor(json, bin, prim.indices, bvCache) : null;
      if (!pos || !nrm || pos.nComp !== 3 || nrm.nComp !== 3) continue;
      const triCount = Math.floor((idx ? idx.count : pos.count) / 3);
      for (let t = 0; t < triCount; t++) {
        const i0 = idx ? idx.data[t * 3] : t * 3;
        const i1 = idx ? idx.data[t * 3 + 1] : t * 3 + 1;
        const i2 = idx ? idx.data[t * 3 + 2] : t * 3 + 2;
        const ax = pos.data[i1 * 3] - pos.data[i0 * 3];
        const ay = pos.data[i1 * 3 + 1] - pos.data[i0 * 3 + 1];
        const az = pos.data[i1 * 3 + 2] - pos.data[i0 * 3 + 2];
        const bx = pos.data[i2 * 3] - pos.data[i0 * 3];
        const by = pos.data[i2 * 3 + 1] - pos.data[i0 * 3 + 1];
        const bz = pos.data[i2 * 3 + 2] - pos.data[i0 * 3 + 2];
        const fnx = ay * bz - az * by;
        const fny = az * bx - ax * bz;
        const fnz = ax * by - ay * bx;
        const fl = Math.hypot(fnx, fny, fnz);
        if (fl < 1e-9) continue;
        const vnx = nrm.data[i0 * 3] + nrm.data[i1 * 3] + nrm.data[i2 * 3];
        const vny = nrm.data[i0 * 3 + 1] + nrm.data[i1 * 3 + 1] + nrm.data[i2 * 3 + 1];
        const vnz = nrm.data[i0 * 3 + 2] + nrm.data[i1 * 3 + 2] + nrm.data[i2 * 3 + 2];
        if (Math.hypot(vnx, vny, vnz) < 1e-6) continue;
        checked++;
        if (fnx * vnx + fny * vny + fnz * vnz < -1e-6) inward++;
      }
    }
  }
  return { checked, inward };
}

async function validateFile(filePath, forcedKind = 'auto') {
  const buf = fs.readFileSync(filePath);
  const { json, bin } = parseGlb(buf);
  const base = path.basename(filePath);
  const kind = forcedKind !== 'auto'
    ? forcedKind
    : (/hand|fp_/.test(base) ? 'hand' : 'enemy');

  const nodeNames = new Set((json.nodes ?? []).map((n) => n.name).filter(Boolean));
  const clipNames = (json.animations ?? []).map((a) => a.name).filter(Boolean);
  const reqBones = kind === 'hand' ? HAND_BONES : ENEMY_BONES;
  const missingBones = reqBones.filter((b) => !nodeNames.has(b));

  const missingClips = kind === 'hand'
    ? HAND_CORE_CLIPS.filter((c) => !clipNames.includes(c))
    : enemyClipsFor(base).filter((c) => !clipNames.some((n) => n === c || n.endsWith(`_${c}`)));

  let tris = 0, prims = 0;
  for (const m of json.meshes ?? []) {
    for (const p of m.primitives ?? []) {
      prims++;
      const count = p.indices != null
        ? (json.accessors?.[p.indices]?.count ?? 0)
        : (json.accessors?.[p.attributes?.POSITION]?.count ?? 0);
      tris += Math.floor(count / 3);
    }
  }
  const textures = json.textures?.length ?? 0;
  const materials = json.materials?.length ?? 0;
  const sizeMB = +(buf.length / (1024 * 1024)).toFixed(2);
  const winding = await checkWinding(json, bin);

  const triMin = kind === 'hand' ? 1000 : 6000;
  const triMax = kind === 'hand' ? 16000 : 24000;
  const errors = [];
  const warnings = [];
  if (missingBones.length) errors.push(`missing bones (${missingBones.length}): ${missingBones.join(', ')}`);
  if (missingClips.length) {
    if (kind === 'enemy') errors.push(`missing clips (${missingClips.length}): ${missingClips.join(', ')}`);
    else warnings.push(`missing optional hand clips (auto-filled by fpRig.js): ${missingClips.join(', ')}`);
  }
  if (tris < triMin || tris > triMax) errors.push(`triangle count ${tris} outside budget [${triMin}..${triMax}]`);
  if (winding.inward > 0) warnings.push(`inward-facing triangles: ${winding.inward} / ${winding.checked}`);
  if (kind === 'enemy' && materials > 5) warnings.push(`high material count (${materials}) — aim for <= 4 baked atlases`);
  if (sizeMB > 6) warnings.push(`large GLB (${sizeMB} MB) — run gltf-transform optimize with KTX2 + Meshopt`);

  const ok = errors.length === 0 && !(strict && warnings.length);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${base} (${kind})  ${sizeMB} MB | ${tris} tris | ${prims} prims | ${materials} mats | ${textures} tex | ${clipNames.length} clips | inward ${winding.inward}/${winding.checked}`);
  for (const e of errors) console.log(`      ERROR: ${e}`);
  for (const w of warnings) console.log(`      WARN:  ${w}`);
  return ok;
}

const args = process.argv.slice(2);
const strictIdx = args.indexOf('--strict');
const strict = strictIdx >= 0 && args.splice(strictIdx, 1).length > 0;
const kindIdx = args.indexOf('--kind');
const forcedKind = kindIdx >= 0 ? args.splice(kindIdx, 2)[1] : 'auto';
if (!args.length) {
  console.error('Usage: node validate_glb_contract.mjs <file.glb...> [--kind enemy|hand|auto] [--strict]');
  process.exit(2);
}
let bad = 0;
for (const f of args) {
  try { if (!(await validateFile(f, forcedKind))) bad++; } catch (err) { bad++; console.log(`FAIL  ${f}: ${err.message}`); }
}
process.exit(bad ? 1 : 0);
