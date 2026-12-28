#!/usr/bin/env node
/**
 * Zero-dependency glTF 2.0 animation clip transfer tool.
 * Transfers all animation clips (remapping channel target nodes by bone name) from
 * the backed-up existing enemy GLBs into the newly sculpted Blender raw enemy GLBs,
 * producing final validated GLBs in candlelight_test_01/assets/models/enemies/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SCRATCH = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/2d673fb4-8834-425b-8918-df9ff2bca32d/scratch';
const RAW_DIR = path.join(SCRATCH, 'raw_enemies');
const OLD_DIR = path.join(SCRATCH, 'old_enemies');
const OUT_DIR = path.join(ROOT, 'assets/models/enemies');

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

function transfer(name) {
  const target = readGlb(path.join(RAW_DIR, `raw_${name}.glb`));
  const source = readGlb(path.join(OLD_DIR, `${name}.glb`));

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
        console.warn(`[WARN] ${name}/${anim.name}: missing target node '${srcNode?.name}'`);
        continue;
      }
      newChannels.push({
        sampler: ch.sampler,
        target: { node: tgtIdx, path: ch.target.path },
      });
    }
    target.json.animations.push({ name: anim.name, samplers: newSamplers, channels: newChannels });
  }

  target.json.buffers[0].byteLength = bin.length;
  const outPath = path.join(OUT_DIR, `${name}.glb`);
  const bytes = writeGlb(outPath, target.json, bin);
  console.log(`[OK] ${name}.glb: ${(bytes / 1024).toFixed(1)} KB, ${target.json.animations.length} clips transferred.`);
}

for (const name of ['wax_servant', 'vesper_stalker', 'wing_warden']) {
  transfer(name);
}
