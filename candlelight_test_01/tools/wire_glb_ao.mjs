#!/usr/bin/env node
/**
 * Zero-dependency glTF 2.0 occlusionTexture wirer.
 * Sets mat.occlusionTexture = { index: metallicRoughnessTexture.index, strength: 0.85 }
 * on every material that carries a packed ORM map (R=AO, G=Roughness, B=Metalness),
 * enabling true cavity AO inside shaders.js at zero extra byte cost.
 */
import fs from 'node:fs';

function wireAO(filePath, strength = 0.85) {
  const buf = fs.readFileSync(filePath);
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const binOff = 20 + jl;
  const bl = buf.readUInt32LE(binOff);
  const bin = buf.subarray(binOff + 8, binOff + 8 + bl);

  let wired = 0;
  for (const mat of json.materials || []) {
    const mrTex = mat.pbrMetallicRoughness?.metallicRoughnessTexture;
    if (mrTex && !mat.occlusionTexture) {
      mat.occlusionTexture = { index: mrTex.index, strength };
      if (mrTex.texCoord !== undefined) mat.occlusionTexture.texCoord = mrTex.texCoord;
      wired++;
    }
  }
  if (!wired) {
    console.log(`[SKIP] ${filePath} (0 ORM materials needed AO wiring)`);
    return;
  }

  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const padJ = (4 - (jsonBuf.length % 4)) % 4;
  if (padJ) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(padJ, 0x20)]);
  let binBuf = Buffer.from(bin);
  const padB = (4 - (binBuf.length % 4)) % 4;
  if (padB) binBuf = Buffer.concat([binBuf, Buffer.alloc(padB, 0x00)]);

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
  console.log(`[OK] ${filePath}: wired occlusionTexture on ${wired} material(s) (${(total / 1024).toFixed(1)} KB)`);
}

for (const f of process.argv.slice(2)) wireAO(f);
