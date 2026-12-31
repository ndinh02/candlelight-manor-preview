#!/usr/bin/env node
/**
 * Writes a plain copy of a GLB with EXT_meshopt_compression removed, so Blender can import it.
 *   node decode_meshopt_glb.mjs <in.glb> <out.glb>
 * A GLB without meshopt is copied unchanged. Needs `npm ci` in engine/ for compressed files.
 */
import fs from 'node:fs';
import path from 'node:path';

const [src, dst] = process.argv.slice(2);
if (!src || !dst) { console.error('Usage: node decode_meshopt_glb.mjs <in.glb> <out.glb>'); process.exit(2); }
if (path.resolve(src) === path.resolve(dst)) { console.error('Refusing to overwrite the input'); process.exit(2); }

const EXT = 'EXT_meshopt_compression';
const buf = fs.readFileSync(src);
const jl = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
if (!(json.extensionsUsed ?? []).includes(EXT)) { fs.copyFileSync(src, dst); process.exit(0); }

const { MeshoptDecoder } = await import('../engine/node_modules/meshoptimizer/meshopt_decoder.mjs').catch(() => {
  console.error('meshoptimizer is missing: run `npm ci` in candlelight_test_01/engine');
  process.exit(2);
});
await MeshoptDecoder.ready;
const bin = buf.subarray(28 + jl, 28 + jl + buf.readUInt32LE(20 + jl));
const parts = [];
let at = 0;
for (const bv of json.bufferViews) {
  const ext = bv.extensions?.[EXT];
  let bytes;
  if (ext) {
    bytes = new Uint8Array(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(bytes, ext.count, ext.byteStride, bin.subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength), ext.mode, ext.filter ?? 'NONE');
    delete bv.extensions[EXT];
    if (!Object.keys(bv.extensions).length) delete bv.extensions;
  } else {
    bytes = bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
  }
  Object.assign(bv, { buffer: 0, byteOffset: at, byteLength: bytes.length });
  const pad = (4 - (bytes.length % 4)) % 4;
  parts.push(Buffer.from(bytes), Buffer.alloc(pad));
  at += bytes.length + pad;
}
json.buffers = [{ byteLength: at }];
for (const key of ['extensionsUsed', 'extensionsRequired']) {
  if (json[key]) json[key] = json[key].filter((e) => e !== EXT);
  if (json[key]?.length === 0) delete json[key];
}
let head = Buffer.from(JSON.stringify(json));
head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 0x20)]);
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
fs.writeFileSync(dst, Buffer.concat([u32(0x46546c67, 2, 28 + head.length + at, head.length, 0x4e4f534a), head, u32(at, 0x004e4942), ...parts]));
