#!/usr/bin/env node
/**
 * Candlelight Manor — Zero-Dependency Binary glTF 2.0 Asset & Dist Budget Validator
 *
 * Parses raw `.glb` binary JSON chunks directly in plain Node.js 22 (no Blender/toktx needed).
 * Budgets match bible/03_tech_and_asset_pipeline.md §2.6 & §3.2.
 *
 * Usage:
 *   node candlelight_test_01/tools/validate_assets.mjs [--dir <modelsDir>] [--dist <distDir>] [--strict]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_MODELS_DIR = path.join(ROOT, 'assets', 'models');

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"

const MB = 1024 * 1024;
const KB = 1024;

// Budgets from bible/03_tech_and_asset_pipeline.md §3.2
const TIER_BUDGETS = {
  architecture: { maxTris: 4500, maxBytes: 250 * KB, maxBones: 0 },
  props: { maxTris: 25000, maxBytes: 2.2 * MB, maxBones: 0 }, // hero ceiling (std props target <= 5K / 500 KB)
  pickups: { maxTris: 4500, maxBytes: 650 * KB, maxBones: 0 },
  viewmodel: { maxTris: 32000, maxBytes: 2.8 * MB, maxBones: 32 },
  enemies: { maxTris: 24000, maxBytes: 2.4 * MB, maxBones: 32, maxCoatBones: 32 }, // coat_* bones carry simulated cloth and are counted apart
};

const DIST_TOTAL_CAP = 55 * MB;
const DIST_BOOT_TARGET = 12 * MB;
const FORBIDDEN_DIST_DIRS = ['blender_src', 'refs', 'sheets', 'baked'];

function parseArgs(argv) {
  const opts = { dir: DEFAULT_MODELS_DIR, dist: null, strict: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir' && argv[i + 1]) opts.dir = path.resolve(argv[++i]);
    else if (a === '--dist' && argv[i + 1]) opts.dist = path.resolve(argv[++i]);
    else if (a === '--strict') opts.strict = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else {
      console.error(`[ERROR] Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Usage:
  node candlelight_test_01/tools/validate_assets.mjs [options]

Options:
  --dir <path>    Models directory to scan (default: candlelight_test_01/assets/models)
  --dist <path>   Optional built dist/ directory to check <55 MB total & forbidden dev dirs
  --strict        Fail on missing KHR_texture_basisu / EXT_meshopt_compression
  -h, --help      Show this help`);
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error(`File too small (${buf.length} B)`);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLen = buf.readUInt32LE(8);
  if (magic !== GLB_MAGIC) throw new Error(`Invalid glTF magic 0x${magic.toString(16)} (expected 0x46546c67)`);
  if (version !== 2) throw new Error(`Unsupported glTF version ${version} (expected 2)`);
  if (totalLen !== buf.length) throw new Error(`Header length ${totalLen} != file size ${buf.length}`);

  let offset = 12;
  let gltf = null;
  let binLen = 0;
  while (offset < buf.length) {
    if (offset + 8 > buf.length) throw new Error(`Truncated chunk header at byte ${offset}`);
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    offset += 8;
    if (chunkLen % 4 !== 0) throw new Error(`Unaligned chunk length ${chunkLen} at byte ${offset - 8}`);
    if (offset + chunkLen > buf.length) throw new Error(`Truncated chunk body at byte ${offset}`);
    if (chunkType === CHUNK_JSON) {
      const jsonText = buf.subarray(offset, offset + chunkLen).toString('utf8').replace(/\0+$/, '').trim();
      gltf = JSON.parse(jsonText);
    } else if (chunkType === CHUNK_BIN) {
      binLen = chunkLen;
    }
    offset += chunkLen;
  }
  if (!gltf) throw new Error('Missing JSON chunk');
  return { gltf, bytes: buf.length, binLen };
}

function detectTier(filePath, modelsDir) {
  const rel = path.relative(modelsDir, filePath).split(path.sep);
  if (rel.length >= 2 && TIER_BUDGETS[rel[0]]) return rel[0];
  return 'props';
}

function countPrimitiveTris(gltf, prim) {
  const mode = prim.mode ?? 4; // 4 = TRIANGLES
  if (mode !== 4) return 0;
  const accs = gltf.accessors || [];
  if (prim.indices !== undefined && accs[prim.indices]) {
    return Math.floor(accs[prim.indices].count / 3);
  }
  if (prim.attributes?.POSITION !== undefined && accs[prim.attributes.POSITION]) {
    return Math.floor(accs[prim.attributes.POSITION].count / 3);
  }
  return 0;
}

function validateModel(filePath, modelsDir, strict) {
  const relPath = path.relative(ROOT, filePath).replaceAll(path.sep, '/');
  const tier = detectTier(filePath, modelsDir);
  const budget = TIER_BUDGETS[tier];
  const isCollision = filePath.endsWith('_col.glb');
  const errors = [];
  const warnings = [];

  let parsed;
  try {
    parsed = parseGlb(filePath);
  } catch (err) {
    return { relPath, tier, bytes: 0, tris: 0, bones: 0, status: 'FAIL', errors: [err.message], warnings };
  }

  const { gltf, bytes } = parsed;
  const exts = new Set([...(gltf.extensionsUsed || []), ...(gltf.extensionsRequired || [])]);
  const materials = gltf.materials || [];
  let tris = 0;
  let primCount = 0;
  let missingNormal = 0;
  let missingUv = 0;
  let missingTangent = 0;
  let badSkin = 0;

  for (const mesh of gltf.meshes || []) {
    for (const prim of mesh.primitives || []) {
      primCount++;
      tris += countPrimitiveTris(gltf, prim);
      if (isCollision) continue;
      const attrs = prim.attributes || {};
      const mat = prim.material !== undefined ? materials[prim.material] : null;
      const hasPbr = !mat || !!mat.pbrMetallicRoughness || !!mat.normalTexture;
      if (attrs.NORMAL === undefined) missingNormal++;
      if (hasPbr && attrs.TEXCOORD_0 === undefined) missingUv++;
      if (hasPbr && attrs.TANGENT === undefined) missingTangent++;
      if ((attrs.JOINTS_0 === undefined) !== (attrs.WEIGHTS_0 === undefined)) badSkin++;
    }
  }

  const coat = (s) => (s.joints || []).filter((j) => /^coat_/.test(gltf.nodes[j].name ?? '')).length;
  const coatBones = Math.max(0, ...(gltf.skins || []).map(coat));
  const bones = Math.max(0, ...(gltf.skins || []).map((s) => (s.joints || []).length - coat(s)));

  if (!isCollision) {
    if (missingNormal > 0) errors.push(`${missingNormal} prim(s) missing NORMAL`);
    if (missingUv > 0) errors.push(`${missingUv} prim(s) missing TEXCOORD_0`);
    if (missingTangent > 0) errors.push(`${missingTangent} prim(s) missing TANGENT (MikkTSpace required)`);
    if (badSkin > 0) errors.push(`${badSkin} prim(s) mismatched JOINTS_0/WEIGHTS_0`);
    if (primCount === 0) warnings.push('0 mesh primitives');

    if (tris > budget.maxTris) errors.push(`tris ${tris} > ${tier} cap ${budget.maxTris}`);
    if (bytes > budget.maxBytes) errors.push(`size ${(bytes / KB).toFixed(1)} KB > ${tier} cap ${(budget.maxBytes / KB).toFixed(1)} KB`);
    if (budget.maxBones > 0 && bones > budget.maxBones) errors.push(`bones ${bones} > ${tier} cap ${budget.maxBones}`);
    if (coatBones > (budget.maxCoatBones ?? 0)) errors.push(`coat bones ${coatBones} > ${tier} cap ${budget.maxCoatBones ?? 0}`);

    const hasTextures = (gltf.textures || []).length > 0;
    if (hasTextures && !exts.has('KHR_texture_basisu')) {
      (strict ? errors : warnings).push('no KHR_texture_basisu (KTX2)');
    }
    if (!exts.has('EXT_meshopt_compression')) {
      (strict ? errors : warnings).push('no EXT_meshopt_compression');
    }
  }

  const status = errors.length ? 'FAIL' : warnings.length ? 'WARN' : 'OK';
  return { relPath, tier, bytes, tris, bones, status, errors, warnings };
}

function formatSize(bytes) {
  if (bytes >= MB) return `${(bytes / MB).toFixed(2)} MB`;
  return `${(bytes / KB).toFixed(1)} KB`;
}

function checkDist(distDir) {
  const errors = [];
  if (!fs.existsSync(distDir)) {
    return { total: 0, boot: 0, buckets: {}, errors: [`dist directory not found: ${distDir}`] };
  }
  const files = walkFiles(distDir);
  const buckets = { jsWasm: 0, glb: 0, ktx2: 0, audio: 0, giData: 0, other: 0 };
  let total = 0;
  let boot = 0;

  for (const full of files) {
    const rel = path.relative(distDir, full).replaceAll(path.sep, '/');
    const size = fs.statSync(full).size;
    total += size;
    const ext = path.extname(full).toLowerCase();

    for (const forbidden of FORBIDDEN_DIST_DIRS) {
      if (rel === forbidden || rel.startsWith(`${forbidden}/`) || rel.includes(`/${forbidden}/`)) {
        errors.push(`Forbidden dev folder leaked into dist/: ${rel}`);
      }
    }

    if (ext === '.js' || ext === '.mjs' || ext === '.wasm' || ext === '.css') {
      buckets.jsWasm += size;
      if (!rel.includes('basis_transcoder')) boot += size;
    } else if (ext === '.glb') {
      buckets.glb += size;
      if (!/zone_[d-i]|vesper|warden/i.test(rel)) boot += size;
    } else if (ext === '.ktx2') {
      buckets.ktx2 += size;
      if (!/zone_[d-i]|wet_conservatory/i.test(rel)) boot += size;
    } else if (['.webm', '.ogg', '.m4a', '.mp3', '.wav'].includes(ext)) {
      buckets.audio += size;
      if (/hall|study|parlor|footstep|ambience|ir\//i.test(rel)) boot += size;
    } else if (ext === '.bin' || rel.includes('/gi/') || ext === '.json') {
      buckets.giData += size;
      if (!/zone_[d-i]/i.test(rel)) boot += size;
    } else {
      buckets.other += size;
    }
  }

  if (total > DIST_TOTAL_CAP) {
    errors.push(`Total dist/ ${formatSize(total)} exceeds hard cap ${formatSize(DIST_TOTAL_CAP)}`);
  }
  return { total, boot, buckets, errors };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const glbFiles = walkFiles(opts.dir).filter((f) => f.toLowerCase().endsWith('.glb')).sort();
  let exitCode = 0;

  console.log(`\nCandlelight Manor Asset Validator — scanning ${opts.dir} (${opts.strict ? 'STRICT' : 'standard'} mode)`);
  if (glbFiles.length === 0) {
    console.log('  (No .glb files found.)');
  } else {
    const results = glbFiles.map((f) => validateModel(f, opts.dir, opts.strict));
    console.log('');
    console.log('| Status | Tier         | Tris   | Bones | Size     | Asset |');
    console.log('|--------|--------------|--------|-------|----------|-------|');
    for (const r of results) {
      console.log(
        `| ${r.status.padEnd(6)} | ${r.tier.padEnd(12)} | ${String(r.tris).padStart(6)} | ${String(r.bones).padStart(5)} | ${formatSize(r.bytes).padStart(8)} | ${r.relPath} |`
      );
      for (const e of r.errors) console.log(`    [FAIL] ${e}`);
      for (const w of r.warnings) console.log(`    [WARN] ${w}`);
      if (r.status === 'FAIL') exitCode = 1;
    }
  }

  if (opts.dist) {
    const d = checkDist(opts.dist);
    console.log(`\nDist Budget Report (${opts.dist}):`);
    console.log(`  JS/WASM/CSS : ${formatSize(d.buckets.jsWasm || 0)}`);
    console.log(`  GLB models  : ${formatSize(d.buckets.glb || 0)}`);
    console.log(`  KTX2 tex    : ${formatSize(d.buckets.ktx2 || 0)}`);
    console.log(`  Audio       : ${formatSize(d.buckets.audio || 0)}`);
    console.log(`  GI / JSON   : ${formatSize(d.buckets.giData || 0)}`);
    console.log(`  Other       : ${formatSize(d.buckets.other || 0)}`);
    console.log(`  Wing 1 boot : ${formatSize(d.boot)} (target < 12.00 MB)`);
    console.log(`  TOTAL dist/ : ${formatSize(d.total)} (hard cap < ${formatSize(DIST_TOTAL_CAP)})`);
    if (d.boot > DIST_BOOT_TARGET) {
      console.log(`  [WARN] Estimated Wing 1 boot ${formatSize(d.boot)} exceeds 12.00 MB target`);
    }
    for (const e of d.errors) {
      console.log(`  [FAIL] ${e}`);
      exitCode = 1;
    }
  }

  console.log(`\nResult: ${exitCode === 0 ? 'PASS' : 'FAIL'}\n`);
  process.exit(exitCode);
}

main();
