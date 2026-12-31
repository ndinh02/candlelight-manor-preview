#!/usr/bin/env node
/**
 * Zero-dependency glTF 2.0 animation clip transfer tool.
 * Transfers all animation clips (remapping channel target nodes by bone name) from a donor GLB
 * into a newly baked enemy GLB, then packs and meshopt-compresses the result.
 *
 *   node attach_enemy_clips.mjs <enemy> --raw <baked.glb> [--donor <with-clips.glb>] [--out <final.glb>]
 *
 * --raw-dir and --donor-dir also work: they look for raw_<enemy>.glb and <enemy>.glb in a folder.
 * --donor defaults to the shipped GLB of that enemy, whose clips are what you normally want to keep.
 * --pack leaves the clips out and only packs and compresses: for the player's hands, whose clips are in fpRig.js.
 * --out defaults to the scratch folder, so a shipped model is only replaced when you name it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from '../engine/node_modules/meshoptimizer/meshopt_encoder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SCRATCH = process.env.MANOR_SCRATCH ?? path.join(ROOT, '.scratch');
const SHIPPED = path.join(ROOT, 'assets/models/enemies');

const COMP_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function readGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const binOff = 20 + jl;
  const bl = buf.readUInt32LE(binOff);
  const bin = buf.subarray(binOff + 8, binOff + 8 + bl);
  return { json, bin: Buffer.from(bin) };
}

function pad4(buf, byte = 0) {
  const rem = buf.length % 4;
  return rem === 0 ? buf : Buffer.concat([buf, Buffer.alloc(4 - rem, byte)]);
}

function writeGlb(filePath, json, bin) {
  const jsonBuf = pad4(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
  const binBuf = pad4(bin, 0x00);
  const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(out, 20);
  const bStart = 20 + jsonBuf.length;
  out.writeUInt32LE(binBuf.length, bStart);
  out.writeUInt32LE(0x004e4942, bStart + 4);
  binBuf.copy(out, bStart + 8);
  fs.writeFileSync(filePath, out);
  return total;
}

function readIndexValue(buf, off, compType) {
  if (compType === 5125) return buf.readUInt32LE(off);
  if (compType === 5123) return buf.readUInt16LE(off);
  return buf.readUInt8(off);
}

function compactCoreAttributes(json, bin) {
  let workingBin = pad4(bin, 0);
  let saved = 0;
  const processedAcc = new Set();

  for (const mesh of json.meshes || []) {
    const prims = mesh.primitives || [];

    // Check TEXCOORD_0 across all primitives of this mesh together so mergeGeometries
    // never sees mixed FLOAT vs UNSIGNED_SHORT attributes on multi-material meshes.
    let canCompactAllUv = prims.length > 0;
    for (const prim of prims) {
      const uvIdx = prim.attributes?.TEXCOORD_0;
      if (uvIdx === undefined) continue;
      const acc = json.accessors[uvIdx];
      if (!acc || acc.componentType !== 5126 || acc.type !== 'VEC2') {
        if (!acc || acc.componentType !== 5123 || acc.type !== 'VEC2') {
          canCompactAllUv = false;
          break;
        }
        continue;
      }
      const bv = json.bufferViews[acc.bufferView];
      const stride = bv.byteStride || 8;
      const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      for (let i = 0; i < acc.count; i++) {
        const p = base + i * stride;
        const u = workingBin.readFloatLE(p);
        const v = workingBin.readFloatLE(p + 4);
        if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u > 1 || v < 0 || v > 1) {
          canCompactAllUv = false;
          break;
        }
      }
      if (!canCompactAllUv) break;
    }

    // Normalize index componentType across all primitives of this mesh so mergeGeometries
    // gets consistent UNSIGNED_SHORT or UNSIGNED_INT index arrays.
    let maxMeshIndex = 0;
    let hasIndices = false;
    let mixedIndexType = false;
    let firstIdxType = null;
    for (const prim of prims) {
      if (prim.indices === undefined) continue;
      hasIndices = true;
      const acc = json.accessors[prim.indices];
      if (firstIdxType === null) firstIdxType = acc.componentType;
      else if (acc.componentType !== firstIdxType) mixedIndexType = true;
      const bv = json.bufferViews[acc.bufferView];
      const cs = COMP_SIZE[acc.componentType];
      const stride = bv.byteStride || cs;
      const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      for (let i = 0; i < acc.count; i++) {
        const v = readIndexValue(workingBin, base + i * stride, acc.componentType);
        if (v > maxMeshIndex) maxMeshIndex = v;
      }
    }
    const targetIdxType = maxMeshIndex <= 65534 ? 5123 : 5125;

    for (const prim of prims) {
      const attrs = prim.attributes || {};

      // Indices: unify to UNSIGNED_SHORT (5123) when possible, else UNSIGNED_INT (5125).
      if (hasIndices && prim.indices !== undefined && !processedAcc.has(prim.indices)) {
        const acc = json.accessors[prim.indices];
        if (acc && (mixedIndexType || acc.componentType !== targetIdxType)) {
          processedAcc.add(prim.indices);
          const bv = json.bufferViews[acc.bufferView];
          const oldCs = COMP_SIZE[acc.componentType];
          const newCs = COMP_SIZE[targetIdxType];
          const stride = bv.byteStride || oldCs;
          const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
          const out = Buffer.alloc(acc.count * newCs);
          for (let i = 0; i < acc.count; i++) {
            const v = readIndexValue(workingBin, base + i * stride, acc.componentType);
            if (targetIdxType === 5123) out.writeUInt16LE(v, i * 2);
            else out.writeUInt32LE(v, i * 4);
          }
          const newOff = workingBin.length;
          workingBin = pad4(Buffer.concat([workingBin, out]), 0);
          const newBvIdx = json.bufferViews.length;
          const newBv = { buffer: 0, byteOffset: newOff, byteLength: out.length };
          if (bv.target !== undefined) newBv.target = bv.target;
          json.bufferViews.push(newBv);
          acc.bufferView = newBvIdx;
          acc.byteOffset = 0;
          acc.componentType = targetIdxType;
          saved += acc.count * (oldCs - newCs);
        }
      }

      // WEIGHTS_0: FLOAT VEC4 -> UNSIGNED_BYTE VEC4 normalized (exact sum = 255)
      if (attrs.WEIGHTS_0 !== undefined && !processedAcc.has(attrs.WEIGHTS_0)) {
        const acc = json.accessors[attrs.WEIGHTS_0];
        if (acc && acc.componentType === 5126 && acc.type === 'VEC4') {
          processedAcc.add(attrs.WEIGHTS_0);
          const bv = json.bufferViews[acc.bufferView];
          const stride = bv.byteStride || 16;
          const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
          const out = Buffer.alloc(acc.count * 4);
          for (let i = 0; i < acc.count; i++) {
            const p = base + i * stride;
            const w = [
              Math.max(0, workingBin.readFloatLE(p)),
              Math.max(0, workingBin.readFloatLE(p + 4)),
              Math.max(0, workingBin.readFloatLE(p + 8)),
              Math.max(0, workingBin.readFloatLE(p + 12)),
            ];
            const s = w[0] + w[1] + w[2] + w[3] || 1;
            const q = w.map((v) => Math.round((v / s) * 255));
            let maxIdx = 0;
            for (let j = 1; j < 4; j++) if (q[j] > q[maxIdx]) maxIdx = j;
            const diff = 255 - (q[0] + q[1] + q[2] + q[3]);
            q[maxIdx] = Math.max(0, Math.min(255, q[maxIdx] + diff));
            for (let j = 0; j < 4; j++) out[i * 4 + j] = q[j];
          }
          const newOff = workingBin.length;
          workingBin = pad4(Buffer.concat([workingBin, out]), 0);
          const newBvIdx = json.bufferViews.length;
          const newBv = { buffer: 0, byteOffset: newOff, byteLength: out.length };
          if (bv.target !== undefined) newBv.target = bv.target;
          json.bufferViews.push(newBv);
          acc.bufferView = newBvIdx;
          acc.byteOffset = 0;
          acc.componentType = 5121;
          acc.normalized = true;
          delete acc.min;
          delete acc.max;
          saved += acc.count * 12;
        }
      }

      // TEXCOORD_0: FLOAT VEC2 -> UNSIGNED_SHORT VEC2 normalized (only when all prims in mesh are in [0, 1])
      if (canCompactAllUv && attrs.TEXCOORD_0 !== undefined && !processedAcc.has(attrs.TEXCOORD_0)) {
        const acc = json.accessors[attrs.TEXCOORD_0];
        if (acc && acc.componentType === 5126 && acc.type === 'VEC2') {
          processedAcc.add(attrs.TEXCOORD_0);
          const bv = json.bufferViews[acc.bufferView];
          const stride = bv.byteStride || 8;
          const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
          const out = Buffer.alloc(acc.count * 4);
          for (let i = 0; i < acc.count; i++) {
            const p = base + i * stride;
            const u = Math.round(Math.min(1, Math.max(0, workingBin.readFloatLE(p))) * 65535);
            const v = Math.round(Math.min(1, Math.max(0, workingBin.readFloatLE(p + 4))) * 65535);
            out.writeUInt16LE(u, i * 4);
            out.writeUInt16LE(v, i * 4 + 2);
          }
          const newOff = workingBin.length;
          workingBin = pad4(Buffer.concat([workingBin, out]), 0);
          const newBvIdx = json.bufferViews.length;
          const newBv = { buffer: 0, byteOffset: newOff, byteLength: out.length };
          if (bv.target !== undefined) newBv.target = bv.target;
          json.bufferViews.push(newBv);
          acc.bufferView = newBvIdx;
          acc.byteOffset = 0;
          acc.componentType = 5123;
          acc.normalized = true;
          delete acc.min;
          delete acc.max;
          saved += acc.count * 4;
        }
      }
    }
  }

  // Rebuild buffer keeping only bufferViews still referenced by any accessor or image.
  const used = new Set();
  for (const acc of json.accessors || []) {
    if (acc?.bufferView !== undefined) used.add(acc.bufferView);
    if (acc?.sparse?.indices?.bufferView !== undefined) used.add(acc.sparse.indices.bufferView);
    if (acc?.sparse?.values?.bufferView !== undefined) used.add(acc.sparse.values.bufferView);
  }
  for (const im of json.images || []) {
    if (im?.bufferView !== undefined) used.add(im.bufferView);
  }
  const sortedUsed = [...used].sort((a, b) => a - b);
  const bvRemap = new Map();
  const newBvs = [];
  const chunks = [];
  let cursor = 0;
  for (const oldIdx of sortedUsed) {
    const bv = json.bufferViews[oldIdx];
    const start = bv.byteOffset || 0;
    const rawSlice = workingBin.subarray(start, start + bv.byteLength);
    const padded = pad4(rawSlice, 0);
    bvRemap.set(oldIdx, newBvs.length);
    newBvs.push({ ...bv, byteOffset: cursor });
    chunks.push(padded);
    cursor += padded.length;
  }
  for (const acc of json.accessors || []) {
    if (acc?.bufferView !== undefined) acc.bufferView = bvRemap.get(acc.bufferView);
    if (acc?.sparse?.indices?.bufferView !== undefined) acc.sparse.indices.bufferView = bvRemap.get(acc.sparse.indices.bufferView);
    if (acc?.sparse?.values?.bufferView !== undefined) acc.sparse.values.bufferView = bvRemap.get(acc.sparse.values.bufferView);
  }
  for (const im of json.images || []) {
    if (im?.bufferView !== undefined) im.bufferView = bvRemap.get(im.bufferView);
  }
  json.bufferViews = newBvs;
  const compacted = chunks.length ? Buffer.concat(chunks) : Buffer.alloc(0);
  if (json.buffers?.[0]) json.buffers[0].byteLength = compacted.length;
  console.log(`[PACK] Compacted core attributes: saved ~${(saved / 1024).toFixed(1)} KB (${(bin.length / 1024).toFixed(1)} -> ${(compacted.length / 1024).toFixed(1)} KB bin)`);
  return compacted;
}

function extractTightAccessorBytes(json, bin, acc) {
  const bv = json.bufferViews[acc.bufferView];
  const elemSize = COMP_SIZE[acc.componentType] * TYPE_COUNT[acc.type];
  const stride = bv.byteStride || elemSize;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  if (stride === elemSize) {
    return Uint8Array.from(bin.subarray(base, base + acc.count * elemSize));
  }
  const tight = new Uint8Array(acc.count * elemSize);
  for (let i = 0; i < acc.count; i++) {
    tight.set(bin.subarray(base + i * stride, base + i * stride + elemSize), i * elemSize);
  }
  return tight;
}

async function compressMeshopt(json, bin) {
  await MeshoptEncoder.ready;
  const meshAccTargets = new Map();
  for (const mesh of json.meshes || []) {
    for (const prim of mesh.primitives || []) {
      const attrs = prim.attributes || {};
      for (const accIdx of Object.values(attrs)) {
        if (accIdx !== undefined) meshAccTargets.set(accIdx, 'ATTRIBUTES');
      }
      if (prim.indices !== undefined) {
        meshAccTargets.set(prim.indices, 'TRIANGLES');
      }
    }
  }

  let rawTotal = 0;
  let compTotal = 0;
  const encodedByAcc = new Map();

  for (const [accIdx, mode] of meshAccTargets.entries()) {
    const acc = json.accessors[accIdx];
    if (!acc || acc.bufferView === undefined) continue;
    const elemSize = COMP_SIZE[acc.componentType] * TYPE_COUNT[acc.type];
    if (mode === 'ATTRIBUTES' && (elemSize <= 0 || elemSize > 256 || elemSize % 4 !== 0)) continue;
    if (mode === 'TRIANGLES' && ((elemSize !== 2 && elemSize !== 4) || acc.count % 3 !== 0)) continue;

    const src = extractTightAccessorBytes(json, bin, acc);
    const encoded = MeshoptEncoder.encodeGltfBuffer(src, acc.count, elemSize, mode, 0);
    // Keep compressed encoding whenever it shrinks (or always for uniform EXT_meshopt_compression).
    rawTotal += src.byteLength;
    compTotal += encoded.byteLength;
    encodedByAcc.set(accIdx, {
      mode,
      elemSize,
      count: acc.count,
      rawLen: src.byteLength,
      target: json.bufferViews[acc.bufferView].target,
      bytes: Buffer.from(encoded.buffer, encoded.byteOffset, encoded.byteLength),
    });
  }

  if (!encodedByAcc.size) return bin;

  // Assign each compressed accessor its own tightly-scoped bufferView pointing into
  // the fallback buffer (buffers[1]) with EXT_meshopt_compression payload in buffers[0].
  const fallbackBufIdx = json.buffers.length;
  const newBvs = [];
  const chunks = [];
  let binCursor = 0;
  let fallbackCursor = 0;

  const pushRawBv = (bv) => {
    const start = bv.byteOffset || 0;
    const slice = bin.subarray(start, start + bv.byteLength);
    const padded = pad4(slice, 0);
    const out = { ...bv, byteOffset: binCursor };
    const idx = newBvs.length;
    newBvs.push(out);
    chunks.push(padded);
    binCursor += padded.length;
    return idx;
  };

  // Preserve non-compressed bufferViews (images, skin IBMs, animation clips, etc.)
  const bvRemap = new Map();
  const compressedBvs = new Set();
  for (const accIdx of encodedByAcc.keys()) {
    compressedBvs.add(json.accessors[accIdx].bufferView);
  }
  const referencedElsewhere = new Set();
  json.accessors.forEach((acc, idx) => {
    if (!encodedByAcc.has(idx) && acc?.bufferView !== undefined) referencedElsewhere.add(acc.bufferView);
    if (acc?.sparse?.indices?.bufferView !== undefined) referencedElsewhere.add(acc.sparse.indices.bufferView);
    if (acc?.sparse?.values?.bufferView !== undefined) referencedElsewhere.add(acc.sparse.values.bufferView);
  });
  for (const im of json.images || []) {
    if (im?.bufferView !== undefined) referencedElsewhere.add(im.bufferView);
  }

  for (let oldIdx = 0; oldIdx < json.bufferViews.length; oldIdx++) {
    if (compressedBvs.has(oldIdx) && !referencedElsewhere.has(oldIdx)) continue;
    bvRemap.set(oldIdx, pushRawBv(json.bufferViews[oldIdx]));
  }
  json.accessors.forEach((acc, idx) => {
    if (!encodedByAcc.has(idx) && acc?.bufferView !== undefined) acc.bufferView = bvRemap.get(acc.bufferView);
    if (acc?.sparse?.indices?.bufferView !== undefined) acc.sparse.indices.bufferView = bvRemap.get(acc.sparse.indices.bufferView);
    if (acc?.sparse?.values?.bufferView !== undefined) acc.sparse.values.bufferView = bvRemap.get(acc.sparse.values.bufferView);
  });
  for (const im of json.images || []) {
    if (im?.bufferView !== undefined) im.bufferView = bvRemap.get(im.bufferView);
  }

  for (const [accIdx, info] of encodedByAcc.entries()) {
    const paddedComp = pad4(info.bytes, 0);
    const compOff = binCursor;
    chunks.push(paddedComp);
    binCursor += paddedComp.length;

    const fbOff = fallbackCursor;
    fallbackCursor += Math.ceil(info.rawLen / 4) * 4;

    const bv = {
      buffer: fallbackBufIdx,
      byteOffset: fbOff,
      byteLength: info.rawLen,
      extensions: {
        EXT_meshopt_compression: {
          buffer: 0,
          byteOffset: compOff,
          byteLength: info.bytes.length,
          byteStride: info.elemSize,
          count: info.count,
          mode: info.mode,
          filter: 'NONE',
        },
      },
    };
    if (info.target !== undefined) bv.target = info.target;
    const newBvIdx = newBvs.length;
    newBvs.push(bv);
    json.accessors[accIdx].bufferView = newBvIdx;
    json.accessors[accIdx].byteOffset = 0;
  }

  json.bufferViews = newBvs;
  json.buffers.push({
    byteLength: fallbackCursor,
    extensions: { EXT_meshopt_compression: { fallback: true } },
  });
  json.extensionsUsed = [...new Set([...(json.extensionsUsed || []), 'EXT_meshopt_compression'])];
  json.extensionsRequired = [...new Set([...(json.extensionsRequired || []), 'EXT_meshopt_compression'])];

  const finalBin = chunks.length ? Buffer.concat(chunks) : Buffer.alloc(0);
  json.buffers[0].byteLength = finalBin.length;
  console.log(`[MESHOPT] Compressed ${encodedByAcc.size} mesh bufferViews: ${(rawTotal / 1024).toFixed(1)} -> ${(compTotal / 1024).toFixed(1)} KB (saved ${((rawTotal - compTotal) / 1024).toFixed(1)} KB)`);
  return finalBin;
}

async function pack({ raw, out }) {
  const { json, bin } = readGlb(raw);
  const packed = await compressMeshopt(json, compactCoreAttributes(json, bin));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  console.log(`[OK] ${out}: ${(writeGlb(out, json, packed) / 1024).toFixed(1)} KB, packed without clips.`);
}

async function transfer(name, { raw, donor, out }) {
  const target = readGlb(raw);
  const source = readGlb(donor);
  if (!source.json.animations?.length) throw new Error(`${donor} has no clips to give`);
  const packed = source.json.animations.some((a) => a.samplers.some((s) => [s.input, s.output].some((i) => source.json.bufferViews[source.json.accessors[i].bufferView].extensions)));
  if (packed) throw new Error(`${donor} has compressed clips: run decode_meshopt_glb.mjs on it first`);
  target.bin = compactCoreAttributes(target.json, target.bin);
  target.bin = await compressMeshopt(target.json, target.bin);

  const tgtNodeByName = new Map();
  (target.json.nodes || []).forEach((n, idx) => {
    if (n.name) tgtNodeByName.set(n.name, idx);
  });

  // Append source binary buffer aligned to 4 bytes onto target binary.
  let bin = pad4(target.bin, 0);
  const bvMap = new Map();
  const accMap = new Map();

  function copyAccessor(oldAccIdx) {
    if (accMap.has(oldAccIdx)) return accMap.get(oldAccIdx);
    const oldAcc = source.json.accessors[oldAccIdx];
    const oldBvIdx = oldAcc.bufferView;
    let newBvIdx;
    if (bvMap.has(oldBvIdx)) {
      newBvIdx = bvMap.get(oldBvIdx);
    } else {
      const oldBv = source.json.bufferViews[oldBvIdx];
      const start = oldBv.byteOffset || 0;
      const slice = source.bin.subarray(start, start + oldBv.byteLength);
      const newOffset = bin.length;
      bin = pad4(Buffer.concat([bin, slice]), 0);
      newBvIdx = target.json.bufferViews.length;
      const bv = { buffer: 0, byteOffset: newOffset, byteLength: oldBv.byteLength };
      if (oldBv.byteStride) bv.byteStride = oldBv.byteStride;
      if (oldBv.target) bv.target = oldBv.target;
      target.json.bufferViews.push(bv);
      bvMap.set(oldBvIdx, newBvIdx);
    }
    const newAcc = { ...oldAcc, bufferView: newBvIdx };
    const newAccIdx = target.json.accessors.length;
    target.json.accessors.push(newAcc);
    accMap.set(oldAccIdx, newAccIdx);
    return newAccIdx;
  }

  const missing = new Set();
  target.json.animations = [];
  for (const anim of source.json.animations || []) {
    const newSamplers = anim.samplers.map((s) => ({
      input: copyAccessor(s.input),
      output: copyAccessor(s.output),
      interpolation: s.interpolation || 'LINEAR',
    }));
    const newChannels = [];
    for (const ch of anim.channels) {
      const srcNode = source.json.nodes[ch.target.node];
      const tgtIdx = srcNode?.name ? tgtNodeByName.get(srcNode.name) : undefined;
      if (tgtIdx === undefined) {
        missing.add(srcNode?.name);
        continue;
      }
      newChannels.push({
        sampler: ch.sampler,
        target: { node: tgtIdx, path: ch.target.path },
      });
    }
    target.json.animations.push({ name: anim.name, samplers: newSamplers, channels: newChannels });
  }

  if (missing.size) throw new Error(`${raw} lacks bones the clips move: ${[...missing].join(', ')}`);

  target.json.buffers[0].byteLength = bin.length;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const bytes = writeGlb(out, target.json, bin);
  console.log(`[OK] ${out}: ${(bytes / 1024).toFixed(1)} KB, ${target.json.animations.length} clips transferred.`);
}

const argv = process.argv.slice(2);
const opt = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv.splice(i, 2)[1] : undefined; };
const packOnly = argv.includes('--pack') && argv.splice(argv.indexOf('--pack'), 1).length;
const rawDir = opt('--raw-dir');
const donorDir = opt('--donor-dir');
const rawFile = opt('--raw');
const donorFile = opt('--donor');
const out = opt('--out');
const [name] = argv;
const raw = rawFile ?? (rawDir && path.join(rawDir, `raw_${name}.glb`));
const donor = donorFile ?? (donorDir && path.join(donorDir, `${name}.glb`));
if (!name || !raw || argv.length > 1) {
  console.error('Usage: node attach_enemy_clips.mjs <enemy> --raw <baked.glb> [--donor <with-clips.glb>] [--out <final.glb>] [--pack]');
  process.exit(2);
}
if (packOnly) await pack({ raw, out: out ?? path.join(SCRATCH, 'final_hands', `${name}.glb`) });
else await transfer(name, { raw, donor: donor ?? path.join(SHIPPED, `${name}.glb`), out: out ?? path.join(SCRATCH, 'final_enemies', `${name}.glb`) });
