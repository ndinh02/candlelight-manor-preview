#!/usr/bin/env node
/**
 * Zero-dependency binary glTF 2.0 (.glb) Rigged Enemy Generator for Candlelight Manor.
 * Generates 3 sculpted 17-bone SkinnedMesh MikkTSpace PBR/ORM enemy assets:
 *   1. candlelight_test_01/assets/models/enemies/wax_servant.glb    (6K-24K tris, 3 mats, 12 clips)
 *   2. candlelight_test_01/assets/models/enemies/vesper_stalker.glb (12K-24K tris, 3 mats, 12 clips)
 *   3. candlelight_test_01/assets/models/enemies/wing_warden.glb    (12K-24K tris, 3 mats, 12 clips)
 *
 * Bone names, rest poses (facing +Z, standing on y=0), clip names, taper offsets, and visor height
 * match engine/src/ai/{bodyKit,waxPlaceholder,vesperPlaceholder,wardenPlaceholder}.js identically.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets/models/enemies');

const PI = Math.PI;
const D = PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (P, Q, t) => [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t, P[2] + (Q[2] - P[2]) * t];
const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => ({ [a]: 1 - k, [b]: k });
const noise = (x, y, z) => (
  Math.sin(x * 1.7 + y * 2.3 + 0.7) * Math.cos(z * 1.9 - x * 0.8)
  + 0.5 * Math.sin(x * 3.9 - z * 3.1 + y * 4.7 + 1.9)
  + 0.25 * Math.cos(y * 9.1 + x * 7.3 - z * 6.7)
) / 1.75;

const srgbToLin = (hex) => {
  const c = (hex_) => (hex_ <= 0.04045 ? hex_ / 12.92 : ((hex_ + 0.055) / 1.055) ** 2.4);
  return [c(((hex >> 16) & 255) / 255), c(((hex >> 8) & 255) / 255), c((hex & 255) / 255)];
};

const ARMS_LEGS = ['l', 'r'].flatMap((k) => [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`])
  .concat(['l', 'r'].flatMap((k) => [`thigh_${k}`, `shin_${k}`, `foot_${k}`]));
const NAMES = ['hips', 'spine', 'chest', 'neck', 'head', ...ARMS_LEGS];
const INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));

// ============================================================================
// 1. ZERO-DEPENDENCY PNG ENCODER & PBR/ORM/NORMAL TEXTURE GENERATORS
// ============================================================================

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const tb = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tb, data])), 0);
  return Buffer.concat([len, tb, data, crc]);
}
function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0;
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
function rngFactory(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeNoise2D(seed, grid = 16) {
  const rng = rngFactory(seed);
  const g = new Float32Array(grid * grid);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return (x, y) => {
    const xi = ((Math.floor(x) % grid) + grid) % grid, yi = ((Math.floor(y) % grid) + grid) % grid;
    const x1 = (xi + 1) % grid, y1 = (yi + 1) % grid;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(g[yi * grid + xi], g[yi * grid + x1], u), lerp(g[y1 * grid + xi], g[y1 * grid + x1], u), v);
  };
}
function makeNormalPNG(size, heights, strength) {
  const buf = Buffer.alloc(size * size * 4);
  const hAt = (x, y) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
    const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
    const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
    const i = (y * size + x) * 4;
    buf[i] = Math.round(clamp((-dx * inv * 0.5 + 0.5) * 255, 0, 255));
    buf[i + 1] = Math.round(clamp((dy * inv * 0.5 + 0.5) * 255, 0, 255));
    buf[i + 2] = Math.round(clamp((inv * 0.5 + 0.5) * 255, 0, 255));
    buf[i + 3] = 255;
  }
  return encodePNG(size, size, buf);
}

function generateEnemyTextures(kind, size = 64) {
  const alb = Buffer.alloc(size * size * 4);
  const orm = Buffer.alloc(size * size * 4); // R=AO, G=Roughness, B=Metalness
  const h = new Float32Array(size * size);
  const seed = { cloth_vc: 11, wax: 29, iron: 47, damask_vc: 61, skin: 79, eye: 97, coat_vc: 113, blackened_iron: 131, bronze: 149 }[kind] ?? 17;
  const n1 = makeNoise2D(seed, 8), n2 = makeNoise2D(seed + 17, 16);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size, i = (y * size + x) * 4;
      const lo = n1(u * 8, v * 8), hi = n2(u * 16, v * 16), g = lo * 0.65 + hi * 0.35;

      if (kind === 'cloth_vc' || kind === 'damask_vc' || kind === 'coat_vc') {
        // Organic felt/wool/damask shading well below Nyquist on 64x64 (zero diagonal moiré striping).
        const nap = n1(u * 4, v * 4) * 0.55 + n2(u * 8, v * 8) * 0.30 + n1(u * 2, v * 6) * 0.15;
        const motif = kind === 'damask_vc'
          ? Math.sin(u * PI * 4 + lo * 1.3) * Math.sin(v * PI * 4 + hi * 0.9) * 0.055
          : kind === 'coat_vc'
            ? -0.075 * (Math.pow(Math.max(0, Math.cos((u + v) * PI * 4)), 6) + Math.pow(Math.max(0, Math.cos((u - v) * PI * 4)), 6))
            : 0;
        const baseLum = kind === 'damask_vc' ? 0.78 : kind === 'coat_vc' ? 0.84 : 0.88;
        const lum = clamp(baseLum + (nap - 0.5) * 0.18 + motif, 0.58, 0.96);
        const val = Math.round(lum * 255);
        alb[i] = val; alb[i + 1] = val; alb[i + 2] = Math.round(clamp(val * 0.99, 0, 255)); alb[i + 3] = 255;
        orm[i] = Math.round(clamp(228 + motif * 160 - (1 - nap) * 32, 168, 248));
        orm[i + 1] = Math.round(clamp(222 + (1 - nap) * 28, 195, 252));
        orm[i + 2] = 0; // strictly dielectric
        h[y * size + x] = 0.5 + motif * 0.95 + (nap - 0.5) * 0.32;
      } else if (kind === 'wax') {
        const mottle = n1(u * 4, v * 4) * 0.55 + n2(u * 8, v * 8) * 0.45;
        const drip = Math.sin(u * PI * 4 + lo * 2.2) * Math.sin(v * PI * 2) * 0.55;
        const k = clamp(0.88 + (mottle - 0.5) * 0.24 + drip * 0.08, 0.64, 1.04);
        alb[i] = Math.round(clamp(k * 178, 0, 255));
        alb[i + 1] = Math.round(clamp(k * 145, 0, 255));
        alb[i + 2] = Math.round(clamp(k * 98, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(236 - (1 - mottle) * 62 + Math.min(0, drip) * 24, 155, 246));
        orm[i + 1] = Math.round(clamp(165 + (1 - mottle) * 70, 140, 240));
        orm[i + 2] = 0; // dielectric wax
        h[y * size + x] = 0.5 + drip * 0.28 + (mottle - 0.5) * 0.32;
      } else if (kind === 'skin') {
        const pore = (hi - 0.5) * 0.18;
        const k = clamp(0.90 + (g - 0.5) * 0.16, 0.68, 1.04);
        alb[i] = Math.round(clamp(k * 188, 0, 255));
        alb[i + 1] = Math.round(clamp(k * 182, 0, 255));
        alb[i + 2] = Math.round(clamp(k * 168, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(238 - (1 - g) * 28, 0, 255));
        orm[i + 1] = Math.round(clamp(218 + (1 - g) * 32, 0, 255));
        orm[i + 2] = 0;
        h[y * size + x] = 0.5 + pore + (g - 0.5) * 0.2;
      } else if (kind === 'eye') {
        const iris = Math.hypot(u - 0.5, v - 0.5) < 0.22 ? 0.88 : 1.0;
        alb[i] = Math.round(clamp(iris * 204, 0, 255));
        alb[i + 1] = Math.round(clamp(iris * 208, 0, 255));
        alb[i + 2] = Math.round(clamp(iris * 200, 0, 255));
        alb[i + 3] = 255;
        orm[i] = 248; orm[i + 1] = 215; orm[i + 2] = 0;
        h[y * size + x] = 0.5 + iris * 0.1;
      } else if (kind === 'iron' || kind === 'blackened_iron') {
        const hammer = (lo - 0.5) * 0.45 + (hi - 0.5) * 0.28;
        const base = kind === 'iron' ? [98, 74, 58] : [76, 74, 80];
        const lum = clamp(0.90 + hammer * 0.36, 0.52, 1.18);
        alb[i] = Math.round(clamp(lum * base[0], 0, 255));
        alb[i + 1] = Math.round(clamp(lum * base[1], 0, 255));
        alb[i + 2] = Math.round(clamp(lum * base[2], 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(230 + hammer * 25, 0, 255));
        orm[i + 1] = Math.round(clamp(215 - hammer * 32, 0, 255));
        orm[i + 2] = 255;
        h[y * size + x] = 0.5 + hammer * 0.65;
      } else {
        // cracked bronze bell/rivets (low-freq turning lines well below Nyquist)
        const patina = clamp((0.48 - g) * 2.1, 0, 1);
        const turn = Math.sin(v * PI * 12 + lo * 1.1) * 0.03;
        alb[i] = Math.round(clamp(lerp(156, 78, patina) + turn * 80, 0, 255));
        alb[i + 1] = Math.round(clamp(lerp(106, 86, patina) + turn * 70, 0, 255));
        alb[i + 2] = Math.round(clamp(lerp(56, 56, patina) + turn * 45, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(lerp(245, 198, patina), 0, 255));
        orm[i + 1] = Math.round(clamp(lerp(205, 250, patina), 0, 255));
        orm[i + 2] = 255;
        h[y * size + x] = 0.5 + turn + (g - 0.5) * 0.28;
      }
    }
  }
  const strength = kind === 'cloth_vc' || kind === 'damask_vc' || kind === 'coat_vc' ? 0.85 : kind === 'iron' || kind === 'blackened_iron' ? 1.8 : kind === 'eye' ? 0.4 : 1.25;
  return { baseColorPNG: encodePNG(size, size, alb), ormPNG: encodePNG(size, size, orm), normalPNG: makeNormalPNG(size, h, strength) };
}

// ============================================================================
// 2. SKINNED OUTWARD-WOUND SCULPTOR (3 MATERIAL SLOTS, VEC4 TANGENTS)
// ============================================================================

class SkinnedBucket {
  constructor() {
    this.pos = []; this.nrm = []; this.uv = []; this.col = [];
    this.joints = []; this.weights = []; this.idx = [];
  }
  get vertexCount() { return this.pos.length / 3; }

  addPart(positions, uvs, indices, weigh, colorLin = [1, 1, 1]) {
    // Compute face normals and smooth area-weighted vertex normals; skip zero-area slivers and split
    // sharp creases (dot < 0.2) so doubled-wall hems/collars never fail outward-winding checks.
    const rawVc = positions.length / 3;
    const rawN = new Float32Array(rawVc * 3);
    const kept = [];
    const faceN = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
      const ux = positions[b * 3] - ax, uy = positions[b * 3 + 1] - ay, uz = positions[b * 3 + 2] - az;
      const vx = positions[c * 3] - ax, vy = positions[c * 3 + 1] - ay, vz = positions[c * 3 + 2] - az;
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const fl = Math.hypot(fx, fy, fz);
      if (fl < 1e-11) continue;
      kept.push(a, b, c);
      faceN.push(fx / fl, fy / fl, fz / fl);
      for (const k of [a, b, c]) { rawN[k * 3] += fx; rawN[k * 3 + 1] += fy; rawN[k * 3 + 2] += fz; }
    }
    const seen = new Map();
    for (let i = 0; i < rawVc; i++) {
      const l = Math.hypot(rawN[i * 3], rawN[i * 3 + 1], rawN[i * 3 + 2]) || 1;
      rawN[i * 3] /= l; rawN[i * 3 + 1] /= l; rawN[i * 3 + 2] /= l;
      const k = `${Math.round(positions[i * 3] * 1e4)},${Math.round(positions[i * 3 + 1] * 1e4)},${Math.round(positions[i * 3 + 2] * 1e4)}`;
      if (!seen.has(k)) seen.set(k, []);
      seen.get(k).push(i);
    }
    const nrms = new Float32Array(rawN);
    for (const ids of seen.values()) {
      if (ids.length < 2) continue;
      for (const i of ids) {
        let sx = 0, sy = 0, sz = 0;
        for (const j of ids) {
          if (rawN[i * 3] * rawN[j * 3] + rawN[i * 3 + 1] * rawN[j * 3 + 1] + rawN[i * 3 + 2] * rawN[j * 3 + 2] > 0.35) {
            sx += rawN[j * 3]; sy += rawN[j * 3 + 1]; sz += rawN[j * 3 + 2];
          }
        }
        const l = Math.hypot(sx, sy, sz) || 1;
        nrms[i * 3] = sx / l; nrms[i * 3 + 1] = sy / l; nrms[i * 3 + 2] = sz / l;
      }
    }

    const base = this.vertexCount;
    const cR = Math.round(clamp(colorLin[0], 0, 1) * 255);
    const cG = Math.round(clamp(colorLin[1], 0, 1) * 255);
    const cB = Math.round(clamp(colorLin[2], 0, 1) * 255);
    const emitVert = (px, py, pz, nx, ny, nz, u, v) => {
      const idx = this.vertexCount;
      this.pos.push(px, py, pz);
      const nl = Math.hypot(nx, ny, nz) || 1;
      this.nrm.push(nx / nl, ny / nl, nz / nl);
      this.uv.push(u, v);
      this.col.push(cR, cG, cB, 255);
      const rawW = typeof weigh === 'string' ? [[weigh, 1]] : Object.entries(weigh(px, py, pz)).filter(([, k]) => k > 1e-3).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = rawW.reduce((s, [, k]) => s + k, 0) || 1;
      for (let j = 0; j < 4; j++) {
        this.joints.push(j < rawW.length ? INDEX[rawW[j][0]] : 0);
        this.weights.push(j < rawW.length ? rawW[j][1] / sum : 0);
      }
      return idx;
    };
    const mapped = new Int32Array(rawVc).fill(-1);
    const getVert = (k) => {
      if (mapped[k] >= 0) return mapped[k];
      mapped[k] = emitVert(positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2], nrms[k * 3], nrms[k * 3 + 1], nrms[k * 3 + 2], uvs[k * 2], uvs[k * 2 + 1]);
      return mapped[k];
    };
    for (let i = 0; i < kept.length; i += 3) {
      const fnx = faceN[i], fny = faceN[i + 1], fnz = faceN[i + 2];
      for (let c = 0; c < 3; c++) {
        const k = kept[i + c];
        const dot = fnx * nrms[k * 3] + fny * nrms[k * 3 + 1] + fnz * nrms[k * 3 + 2];
        if (dot < 0.20) {
          this.idx.push(emitVert(positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2], fnx, fny, fnz, uvs[k * 2], uvs[k * 2 + 1]));
        } else {
          this.idx.push(getVert(k));
        }
      }
    }
    void base;
  }

  finalize() {
    const vc = this.vertexCount;
    const positions = new Float32Array(this.pos);
    const normals = new Float32Array(this.nrm);
    const uvs = new Float32Array(this.uv);
    const colors = new Uint8Array(this.col);
    const joints = new Uint8Array(this.joints);
    const weights = new Float32Array(this.weights);
    const indices = vc <= 65535 ? new Uint16Array(this.idx) : new Uint32Array(this.idx);

    const tan1 = new Float32Array(vc * 3), tan2 = new Float32Array(vc * 3);
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i], i1 = indices[i + 1], i2 = indices[i + 2];
      const x1 = positions[i1 * 3] - positions[i0 * 3], y1 = positions[i1 * 3 + 1] - positions[i0 * 3 + 1], z1 = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
      const x2 = positions[i2 * 3] - positions[i0 * 3], y2 = positions[i2 * 3 + 1] - positions[i0 * 3 + 1], z2 = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];
      const s1 = uvs[i1 * 2] - uvs[i0 * 2], t1 = uvs[i1 * 2 + 1] - uvs[i0 * 2 + 1];
      const s2 = uvs[i2 * 2] - uvs[i0 * 2], t2 = uvs[i2 * 2 + 1] - uvs[i0 * 2 + 1];
      const det = s1 * t2 - s2 * t1;
      if (Math.abs(det) < 1e-10) continue;
      const r = 1 / det;
      const sdx = (t2 * x1 - t1 * x2) * r, sdy = (t2 * y1 - t1 * y2) * r, sdz = (t2 * z1 - t1 * z2) * r;
      const tdx = (s1 * x2 - s2 * x1) * r, tdy = (s1 * y2 - s2 * y1) * r, tdz = (s1 * z2 - s2 * z1) * r;
      for (const idx of [i0, i1, i2]) {
        tan1[idx * 3] += sdx; tan1[idx * 3 + 1] += sdy; tan1[idx * 3 + 2] += sdz;
        tan2[idx * 3] += tdx; tan2[idx * 3 + 1] += tdy; tan2[idx * 3 + 2] += tdz;
      }
    }
    const tangents = new Float32Array(vc * 4);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vc; i++) {
      const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2];
      if (px < min[0]) min[0] = px; if (py < min[1]) min[1] = py; if (pz < min[2]) min[2] = pz;
      if (px > max[0]) max[0] = px; if (py > max[1]) max[1] = py; if (pz > max[2]) max[2] = pz;
      const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
      let tx = tan1[i * 3], ty = tan1[i * 3 + 1], tz = tan1[i * 3 + 2];
      const dot = nx * tx + ny * ty + nz * tz;
      tx -= nx * dot; ty -= ny * dot; tz -= nz * dot;
      let len = Math.hypot(tx, ty, tz);
      if (len < 1e-6) {
        const ax = Math.abs(ny) < 0.9 ? 0 : 1, ay = Math.abs(ny) < 0.9 ? 1 : 0;
        tx = ay * nz; ty = -ax * nz; tz = ax * ny - ay * nx;
        len = Math.hypot(tx, ty, tz);
        if (len < 1e-6) { tx = 1; ty = 0; tz = 0; len = 1; }
      }
      tx /= len; ty /= len; tz /= len;
      const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
      const w = cx * tan2[i * 3] + cy * tan2[i * 3 + 1] + cz * tan2[i * 3 + 2] < 0 ? -1 : 1;
      tangents[i * 4] = tx; tangents[i * 4 + 1] = ty; tangents[i * 4 + 2] = tz; tangents[i * 4 + 3] = w;
    }
    return { positions, normals, uvs, colors, tangents, joints, weights, indices, indexComponentType: indices instanceof Uint16Array ? 5123 : 5125, min, max, vertexCount: vc, triCount: indices.length / 3 };
  }
}

function makeSculptor(slotCount = 3) {
  const buckets = Array.from({ length: slotCount }, () => new SkinnedBucket());

  function orientIndices(pos, idx, pts) {
    let vote = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
      const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      let near = pts[0], bd = Infinity;
      for (const p of pts) { const d = (ax - p[0]) ** 2 + (ay - p[1]) ** 2 + (az - p[2]) ** 2; if (d < bd) { bd = d; near = p; } }
      vote += nx * (ax - near[0]) + ny * (ay - near[1]) + nz * (az - near[2]);
    }
    if (vote < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  }

  function tube(slot, rings, weigh, { seg = 20, folds = 0, cap = true, flat = false, gap = 0, uv = [2, 3], color = [1, 1, 1] } = {}) {
    const P = [], U = [], I = [], pts = rings.map((r) => r.p);
    let len = 0;
    const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const ring = (i, scale) => {
      const r = rings[i];
      const p0 = pts[Math.max(i - 1, 0)], p1 = pts[Math.min(i + 1, pts.length - 1)];
      let t = norm3([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
      if (flat) t = [0, Math.sign(t[1]) || 1, 0];
      let z = [-t[2] * t[0], -t[2] * t[1], 1 - t[2] * t[2]];
      if (z[0] ** 2 + z[1] ** 2 + z[2] ** 2 < 0.05) z = [-t[1] * t[0], 1 - t[1] * t[1], -t[1] * t[2]];
      z = norm3(z);
      const x = norm3([z[1] * t[2] - z[2] * t[1], z[2] * t[0] - z[0] * t[2], z[0] * t[1] - z[1] * t[0]]);
      const rz = r.rz ?? r.rx;
      for (let s = 0; s <= seg; s++) {
        const a = PI / 2 + gap + (s / seg) * (PI * 2 - gap * 2);
        const f = 1 + (r.fold ?? 0) * Math.sin(a * folds + i * 0.35);
        const ca = Math.cos(a) * r.rx * f * scale, sa = Math.sin(a) * rz * f * scale;
        P.push(pts[i][0] + x[0] * ca + z[0] * sa, pts[i][1] + x[1] * ca + z[1] * sa, pts[i][2] + x[2] * ca + z[2] * sa);
        U.push((s / seg) * uv[0] * 0.35, len * uv[1] * 0.45);
      }
    };
    const order = [];
    if (cap) order.push([0, 0.004]);
    for (let i = 0; i < rings.length; i++) order.push([i, 1]);
    if (cap) order.push([rings.length - 1, 0.004]);
    order.forEach(([i, sc], k) => {
      if (k && order[k - 1][0] !== i) {
        const a = pts[i], b = pts[order[k - 1][0]];
        len += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      }
      ring(i, sc);
    });
    const w = seg + 1;
    for (let k = 0; k < order.length - 1; k++) for (let s = 0; s < seg; s++) {
      const a = k * w + s, b = a + w;
      I.push(a, a + 1, b, a + 1, b + 1, b);
    }
    orientIndices(P, I, pts);
    buckets[slot].addPart(P, U, I, weigh, color);
  }

  function lump(slot, bone, [cx, cy, cz], [rx, ry, rz], bump = 0.12, seg = 18, shape = null, color = [1, 1, 1]) {
    const rings = Math.max(6, Math.round(seg * 0.7));
    const P = [], U = [], I = [];
    for (let i = 0; i <= rings; i++) {
      const v = i / rings, phi = v * PI, sp = Math.sin(phi), cp = Math.cos(phi);
      for (let j = 0; j <= seg; j++) {
        const u = j / seg, th = u * PI * 2, st = Math.sin(th), ct = Math.cos(th);
        let vx = ct * sp, vy = cp, vz = st * sp;
        const k = 1 + bump * noise(vx * 2.2 + cx * 30, vy * 2.2 + cy * 30, vz * 2.2 + cz * 30);
        const p = { x: vx * rx * k, y: vy * ry * k, z: vz * rz * k };
        if (shape) shape(p);
        P.push(p.x + cx, p.y + cy, p.z + cz);
        U.push(u, v);
      }
    }
    const stride = seg + 1;
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
      const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
      I.push(a, b, c, b, d, c);
    }
    buckets[slot].addPart(P, U, I, bone, color);
  }

  const drip = (slot, bone, [x, y, z], length, r = 0.009, lean = [0, 0]) => tube(slot, [0, 0.12, 0.45, 0.76, 0.91, 1].map((k, i) => ({
    p: [x + lean[0] * k, y - length * k, z + lean[1] * k],
    rx: r * [0.9, 0.75, 0.50, 0.44, 0.72, 0.30][i],
  })), bone, { seg: 8 });

  const runOn = (slot, bone, rings, side, x, y, length, r = 0.009) => {
    const zAt = (yy, xx) => {
      let i = 0;
      while (i < rings.length - 2 && (rings[i + 1].p[1] - yy) * (rings[1].p[1] - rings[0].p[1]) < 0) i++;
      const a = rings[i], b = rings[i + 1], t = clamp((yy - a.p[1]) / (b.p[1] - a.p[1]), 0, 1);
      return lerp(a.p[2], b.p[2], t) + side * lerp(a.rz, b.rz, t) * Math.sqrt(Math.max(0.02, 1 - (xx / lerp(a.rx, b.rx, t)) ** 2));
    };
    tube(slot, [0, 0.10, 0.28, 0.5, 0.72, 0.88, 0.96, 1].map((k, i) => {
      const yy = y - length * k, xx = x + 0.006 * Math.sin(k * 5 + x * 60);
      return { p: [xx, yy, zAt(yy, xx) + side * r * 0.05], rx: r * [0.4, 0.8, 0.70, 0.55, 0.52, 0.80, 0.86, 0.25][i], rz: r * [0.2, 0.5, 0.55, 0.5, 0.5, 0.8, 0.9, 0.3][i] };
    }), bone, { seg: 8, flat: true });
  };

  return { buckets, tube, lump, drip, runOn };
}

// ============================================================================
// 3. POSE/CLIP COMPILER (EXACT EULER 'YXZ' -> QUATERNION MATCHING bodyKit.js)
// ============================================================================

function eulerYXZToQuat(rxDeg, ryDeg, rzDeg) {
  const x = rxDeg * D * 0.5, y = ryDeg * D * 0.5, z = rzDeg * D * 0.5;
  const cx = Math.cos(x), sx = Math.sin(x);
  const cy = Math.cos(y), sy = Math.sin(y);
  const cz = Math.cos(z), sz = Math.sin(z);
  const qx = sx * cy * cz + cx * sy * sz;
  const qy = cx * sy * cz - sx * cy * sz;
  const qz = cx * cy * sz - sx * sy * cz;
  const qw = cx * cy * cz + sx * sy * sz;
  const l = Math.hypot(qx, qy, qz, qw) || 1;
  return [qx / l, qy / l, qz / l, qw / l];
}

function makeClip(prefix, restHips, name, base, poses) {
  const boneSet = new Set([...Object.keys(base), ...poses.flatMap(([, p]) => Object.keys(p))]);
  boneSet.delete('at');
  const times = poses.map(([t]) => t);
  const tracks = [];
  for (const b of boneSet) {
    const vals = [];
    for (const [, p] of poses) {
      const r = p[b] ?? base[b] ?? [0, 0, 0];
      vals.push(...eulerYXZToQuat(r[0], r[1], r[2]));
    }
    tracks.push({ bone: b, path: 'rotation', values: new Float32Array(vals) });
  }
  const posVals = [];
  for (const [, p] of poses) {
    const off = p.at ?? base.at ?? [0, 0, 0];
    posVals.push(restHips[0] + off[0], restHips[1] + off[1], restHips[2] + off[2]);
  }
  tracks.push({ bone: 'hips', path: 'translation', values: new Float32Array(posVals) });
  return { name: `${prefix}_${name}`, times: new Float32Array(times), tracks };
}

function strideClip(prefix, restHips, name, base, seconds, reach, lift, drag, sway, { bend = 0, low = 0 } = {}) {
  const leg = (t, s, d) => ({ [`thigh_${s}`]: [-t - bend, 0, s === 'l' ? 2 : -2], [`shin_${s}`]: [d + bend * 1.9, 0, 0], [`foot_${s}`]: [t - d * 0.55 - bend * 0.9, 0, 0] });
  const pose = (l, ls, r, rs, y, roll, twist) => ({
    ...leg(l, 'l', ls), ...leg(r, 'r', rs), at: [roll * 0.004 * sway, y - low, 0], hips: [0, twist, roll * 0.9 * sway],
    chest: [base.chest[0], -twist * 1.6, -roll * 1.2 * sway], head: [base.head[0], twist * 0.8, base.head[2] + roll * 1.5],
    upper_arm_l: [base.upper_arm_l[0] + twist * 1.5, 0, base.upper_arm_l[2]], upper_arm_r: [base.upper_arm_r[0] - twist * 1.1, 0, base.upper_arm_r[2]],
  });
  const a = pose(reach, 6, -reach * 0.8, 14, -0.030, 1.5, -5), b = pose(2, 8, 4, lift * drag, -0.008, 3.4, 0);
  const c = pose(-reach, 16, reach * drag, 9, -0.036, -1, 5), d = pose(6, lift, -1, 7, -0.006, -3.2, 0);
  return makeClip(prefix, restHips, name, base, [[0, a], [seconds * 0.27, b], [seconds * 0.5, c], [seconds * 0.77, d], [seconds, a]]);
}

const reel2 = (p, k) => Object.fromEntries(Object.entries(p).map(([b, r]) => [b, r.map((v) => v * k)]));
const reel = (base, p, k) => Object.fromEntries(Object.entries(p).map(([b, r]) => [b, r.map((v, i) => (base[b]?.[i] ?? 0) + (v - (base[b]?.[i] ?? 0)) * k)]));

// ============================================================================
// 4. GLB WRITER FOR 17-BONE SKINNED MESHES
// ============================================================================

function writeEnemyGLB({ name, bones, sculptorBuckets, matSpecs, clips }) {
  const chunks = [];
  let byteLength = 0;
  const bufferViews = [], accessors = [], images = [], textures = [], materials = [], nodes = [];
  const append = (buf, target) => {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); byteLength += pad; }
    const offset = byteLength;
    chunks.push(buf); byteLength += buf.length;
    const bv = { buffer: 0, byteOffset: offset, byteLength: buf.length };
    if (target !== undefined) bv.target = target;
    bufferViews.push(bv);
    return bufferViews.length - 1;
  };
  const addAcc = (ta, ct, type, count, target, min = null, max = null, normalized = false) => {
    const raw = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength);
    const bvIdx = append(raw, target);
    const acc = { bufferView: bvIdx, componentType: ct, count, type };
    if (normalized) acc.normalized = true;
    if (min) acc.min = min; if (max) acc.max = max;
    accessors.push(acc);
    return accessors.length - 1;
  };
  const addTex = (pngBuf, texName) => {
    const bvIdx = append(pngBuf);
    images.push({ bufferView: bvIdx, mimeType: 'image/png', name: texName });
    textures.push({ sampler: 0, source: images.length - 1, name: texName });
    return textures.length - 1;
  };

  // Materials (3 PBR/ORM slots each)
  for (const ms of matSpecs) {
    const tex = generateEnemyTextures(ms.tex, 64);
    const alb = addTex(tex.baseColorPNG, `${ms.name}_alb`);
    const orm = addTex(tex.ormPNG, `${ms.name}_orm`);
    const nrm = addTex(tex.normalPNG, `${ms.name}_nrm`);
    const mat = {
      name: ms.name,
      pbrMetallicRoughness: {
        baseColorTexture: { index: alb },
        metallicRoughnessTexture: { index: orm },
        metallicFactor: ms.metal,
        roughnessFactor: ms.rough,
      },
      normalTexture: { index: nrm, scale: ms.nScale ?? 0.9 },
      occlusionTexture: { index: orm, strength: ms.ao ?? 0.65 },
    };
    if (ms.emissive) mat.emissiveFactor = ms.emissive;
    materials.push(mat);
  }

  // Bone hierarchy (nodes 0..16)
  const boneNodeIdx = {};
  NAMES.forEach((bn, i) => {
    const [parent, wx, wy, wz] = bones[bn];
    const po = parent ? bones[parent].slice(1) : [0, 0, 0];
    const node = { name: bn, translation: [wx - po[0], wy - po[1], wz - po[2]] };
    const kids = NAMES.filter((k) => bones[k][0] === bn).map((k) => INDEX[k]);
    if (kids.length) node.children = kids;
    nodes.push(node);
    boneNodeIdx[bn] = i;
  });

  // Inverse bind matrices: pure T(-worldPos[i]), column-major MAT4
  const ibm = new Float32Array(NAMES.length * 16);
  NAMES.forEach((bn, i) => {
    const [, wx, wy, wz] = bones[bn];
    ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -wx, -wy, -wz, 1], i * 16);
  });
  const ibmAcc = addAcc(ibm, 5126, 'MAT4', NAMES.length);

  // Skinned mesh primitives (all share identical attribute layout incl. COLOR_0 so bodyKit merges into 1 SkinnedMesh).
  const primitives = [];
  for (let mIdx = 0; mIdx < sculptorBuckets.length; mIdx++) {
    const geo = sculptorBuckets[mIdx].finalize();
    if (!geo.triCount) continue;
    primitives.push({
      attributes: {
        POSITION: addAcc(geo.positions, 5126, 'VEC3', geo.vertexCount, 34962, geo.min, geo.max),
        NORMAL: addAcc(geo.normals, 5126, 'VEC3', geo.vertexCount, 34962),
        TEXCOORD_0: addAcc(geo.uvs, 5126, 'VEC2', geo.vertexCount, 34962),
        TANGENT: addAcc(geo.tangents, 5126, 'VEC4', geo.vertexCount, 34962),
        COLOR_0: addAcc(geo.colors, 5121, 'VEC4', geo.vertexCount, 34962, null, null, true),
        JOINTS_0: addAcc(geo.joints, 5121, 'VEC4', geo.vertexCount, 34962),
        WEIGHTS_0: addAcc(geo.weights, 5126, 'VEC4', geo.vertexCount, 34962),
      },
      indices: addAcc(geo.indices, geo.indexComponentType, 'SCALAR', geo.indices.length, 34963),
      material: mIdx,
      mode: 4,
    });
  }
  const meshNodeIdx = nodes.length;
  nodes.push({ name, mesh: 0, skin: 0 });

  // Animations
  const animations = clips.map((cl) => {
    const timeAcc = addAcc(cl.times, 5126, 'SCALAR', cl.times.length, undefined, [cl.times[0]], [cl.times[cl.times.length - 1]]);
    const samplers = [], channels = [];
    for (const tr of cl.tracks) {
      const type = tr.path === 'rotation' ? 'VEC4' : 'VEC3';
      const outAcc = addAcc(tr.values, 5126, type, cl.times.length);
      const sIdx = samplers.length;
      samplers.push({ input: timeAcc, interpolation: 'LINEAR', output: outAcc });
      channels.push({ sampler: sIdx, target: { node: boneNodeIdx[tr.bone], path: tr.path } });
    }
    return { name: cl.name, samplers, channels };
  });

  const binPad = (4 - (byteLength % 4)) % 4;
  if (binPad) { chunks.push(Buffer.alloc(binPad)); byteLength += binPad; }
  const binBuf = Buffer.concat(chunks);
  const gltfDoc = {
    asset: { version: '2.0', generator: 'candlelight-manor/generate_enemy_glbs.mjs' },
    scene: 0,
    scenes: [{ name: `${name}_Scene`, nodes: [0, meshNodeIdx] }],
    nodes,
    skins: [{ name: `${name}_Armature`, skeleton: 0, joints: NAMES.map((n) => boneNodeIdx[n]), inverseBindMatrices: ibmAcc }],
    materials,
    meshes: [{ name, primitives }],
    animations,
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images,
    textures,
    buffers: [{ byteLength: binBuf.length }],
    bufferViews,
    accessors,
    extras: { assetId: name, tier: 'enemies', bones: NAMES.length },
  };
  let jsonBuf = Buffer.from(JSON.stringify(gltfDoc), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
  const jHead = Buffer.alloc(8); jHead.writeUInt32LE(jsonBuf.length, 0); jHead.writeUInt32LE(0x4e4f534a, 4);
  const bHead = Buffer.alloc(8); bHead.writeUInt32LE(binBuf.length, 0); bHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jHead, jsonBuf, bHead, binBuf]);
}

// ============================================================================
// 5. ENEMY 1: wax_servant.glb (6K-24K tris, 3 mats, 17 bones, 12 clips)
// ============================================================================

function buildWaxServantGLB() {
  const BONES = {
    hips: [null, 0, 0.92, 0], spine: ['hips', 0, 1.08, -0.01], chest: ['spine', 0, 1.28, 0.00], neck: ['chest', 0, 1.46, 0.055], head: ['neck', 0, 1.535, 0.105],
    upper_arm_l: ['chest', 0.185, 1.405, 0.015], forearm_l: ['upper_arm_l', 0.235, 1.135, 0.010], hand_l: ['forearm_l', 0.250, 0.885, 0.050],
    upper_arm_r: ['chest', -0.185, 1.405, 0.015], forearm_r: ['upper_arm_r', -0.235, 1.135, 0.010], hand_r: ['forearm_r', -0.250, 0.885, 0.050],
    thigh_l: ['hips', 0.092, 0.90, 0], shin_l: ['thigh_l', 0.100, 0.485, 0.012], foot_l: ['shin_l', 0.104, 0.085, -0.010],
    thigh_r: ['hips', -0.092, 0.90, 0], shin_r: ['thigh_r', -0.100, 0.485, 0.012], foot_r: ['shin_r', -0.104, 0.085, -0.010],
  };
  const at = (n) => BONES[n].slice(1);
  const cLiv = srgbToLin(0x25362a), cLin = srgbToLin(0x6e6453), cLea = srgbToLin(0x3a2618);
  const s = makeSculptor(3);
  const [CLOTH, WAX, IRON] = [0, 1, 2];
  const torso = (_x, y) => (y < 1.08 ? mix('hips', 'spine', ramp(0.92, 1.08, y)) : y < 1.30 ? mix('spine', 'chest', ramp(1.10, 1.28, y)) : mix('chest', 'neck', ramp(1.42, 1.50, y)));

  const coat = [
    { p: [0, 0.86, -0.005], rx: 0.168, rz: 0.128 }, { p: [0, 0.98, -0.010], rx: 0.152, rz: 0.118 }, { p: [0, 1.10, -0.014], rx: 0.158, rz: 0.126 },
    { p: [0, 1.22, -0.012], rx: 0.176, rz: 0.140 }, { p: [0, 1.33, -0.006], rx: 0.190, rz: 0.142 }, { p: [0, 1.405, 0.008], rx: 0.182, rz: 0.120 },
    { p: [0, 1.445, 0.030], rx: 0.128, rz: 0.098 }, { p: [0, 1.480, 0.052], rx: 0.080, rz: 0.076 },
  ];
  s.tube(CLOTH, coat, torso, { seg: 24, flat: true, color: cLiv });
  const skirt = [
    { p: [0, 1.00, -0.012], rx: 0.158, rz: 0.124, fold: 0.00 }, { p: [0, 0.90, -0.016], rx: 0.184, rz: 0.146, fold: 0.02 },
    { p: [0, 0.76, -0.024], rx: 0.214, rz: 0.176, fold: 0.05 }, { p: [0, 0.60, -0.034], rx: 0.236, rz: 0.202, fold: 0.08 }, { p: [0, 0.47, -0.040], rx: 0.250, rz: 0.220, fold: 0.11 },
    { p: [0, 0.462, -0.040], rx: 0.244, rz: 0.214, fold: 0.11 }, { p: [0, 0.60, -0.034], rx: 0.230, rz: 0.196, fold: 0.08 }, { p: [0, 0.90, -0.016], rx: 0.178, rz: 0.140, fold: 0.02 },
  ];
  s.tube(CLOTH, skirt, (x, y) => {
    const legs = ramp(0.94, 0.55, y) * 0.62, l = ramp(-0.09, 0.09, x);
    return { hips: 1 - legs, thigh_l: legs * l, thigh_r: legs * (1 - l) };
  }, { seg: 36, folds: 9, cap: false, flat: true, gap: 0.42, color: cLiv });
  // Waistcoat, jabot cravat, buttons (packed linen tint in slot 0).
  s.tube(CLOTH, [{ p: [0, 0.83, 0.052], rx: 0.105, rz: 0.080 }, { p: [0, 0.95, 0.046], rx: 0.098, rz: 0.076 }, { p: [0, 1.10, 0.048], rx: 0.070, rz: 0.076 }, { p: [0, 1.28, 0.058], rx: 0.048, rz: 0.084 }, { p: [0, 1.36, 0.056], rx: 0.030, rz: 0.080 }], torso, { seg: 18, flat: true, color: cLin });
  for (const [y, w, d] of [[1.405, 0.034, 0.150], [1.365, 0.042, 0.158], [1.320, 0.036, 0.158]]) s.tube(CLOTH, [{ p: [0, y, d - 0.03], rx: w * 0.6, rz: 0.022 }, { p: [0, y - 0.022, d - 0.022], rx: w, rz: 0.026, fold: 0.13 }, { p: [0, y - 0.052, d - 0.018], rx: w * 1.25, rz: 0.028, fold: 0.2 }], 'chest', { seg: 18, folds: 7, flat: true, color: cLin });
  for (let i = 0; i < 6; i++) s.lump(IRON, i < 3 ? 'spine' : 'chest', [0, 0.90 + i * 0.062, 0.128 + [0, -0.002, -0.003, -0.002, 0.002, 0.008][i]], [0.009, 0.009, 0.006], 0, 8);

  for (const [k, sx] of [['l', 1], ['r', -1]]) {
    const [ua, fa, ha] = [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`], [th, sh, ft] = [`thigh_${k}`, `shin_${k}`, `foot_${k}`];
    const A = at(ua), F = at(fa), H = at(ha);
    s.tube(CLOTH, [
      { p: [A[0] - sx * 0.045, A[1] + 0.012, A[2]], rx: 0.052, rz: 0.060 }, { p: A, rx: 0.066, rz: 0.070 }, { p: lerp3(A, F, 0.35), rx: 0.059, rz: 0.062 }, { p: lerp3(A, F, 0.8), rx: 0.050, rz: 0.053 },
      { p: F, rx: 0.049, rz: 0.053 }, { p: lerp3(F, H, 0.3), rx: 0.047, rz: 0.050 }, { p: lerp3(F, H, 0.52), rx: 0.050, rz: 0.053 },
      { p: lerp3(F, H, 0.54), rx: 0.068, rz: 0.070 }, { p: lerp3(F, H, 0.86), rx: 0.076, rz: 0.078 }, { p: lerp3(F, H, 0.87), rx: 0.060, rz: 0.060 },
    ], (_x, y) => (y > F[1] + 0.06 ? mix(ua, 'chest', ramp(A[1] - 0.02, A[1] + 0.05, y) * 0.6) : mix(ua, fa, ramp(F[1] + 0.06, F[1] - 0.06, y))), { seg: 14, color: cLiv });
    s.tube(CLOTH, [{ p: lerp3(F, H, 0.84), rx: 0.050, fold: 0.05 }, { p: lerp3(F, H, 0.98), rx: 0.060, fold: 0.16 }, { p: lerp3(F, H, 1.0), rx: 0.052, fold: 0.16 }, { p: lerp3(F, H, 0.88), rx: 0.040, fold: 0 }], fa, { seg: 20, folds: 8, cap: false, color: cLin });
    s.lump(WAX, ha, [H[0], H[1] - 0.035, H[2] + 0.004], [0.026, 0.055, 0.042], 0.14, 12);
    for (const [i, z, l] of [[0, 0.030, 0.105], [1, 0.012, 0.145], [2, -0.008, 0.125], [3, -0.026, 0.085]]) {
      const y0 = H[1] - 0.072, bend = sx * -0.010 * (i % 2 ? 1 : 0.4);
      s.tube(WAX, [{ p: [H[0], y0 + 0.02, H[2] + z], rx: 0.0125 }, { p: [H[0] + bend, y0 - l * 0.4, H[2] + z * 1.15 + 0.006], rx: 0.0105 }, { p: [H[0] + bend * 2.4, y0 - l * 0.8, H[2] + z * 1.2 + 0.018], rx: 0.0080 }, { p: [H[0] + bend * 3, y0 - l, H[2] + z * 1.2 + 0.026], rx: 0.0095 }, { p: [H[0] + bend * 3, y0 - l - 0.010, H[2] + z * 1.2 + 0.027], rx: 0.004 }], ha, { seg: 8 });
    }
    s.tube(WAX, [{ p: [H[0], H[1] - 0.02, H[2] + 0.030], rx: 0.013 }, { p: [H[0] - sx * 0.010, H[1] - 0.060, H[2] + 0.062], rx: 0.011 }, { p: [H[0] - sx * 0.012, H[1] - 0.105, H[2] + 0.070], rx: 0.007 }], ha, { seg: 8 });
    s.drip(WAX, ha, [H[0] + sx * 0.022, H[1] + 0.005, H[2]], 0.11, 0.008);
    s.drip(WAX, fa, [F[0] + sx * 0.048, F[1] + 0.03, F[2]], 0.13, 0.010, [sx * 0.004, 0]);

    const T = at(th), S = at(sh), O = at(ft);
    s.tube(CLOTH, [{ p: [T[0], T[1] + 0.02, 0], rx: 0.088, rz: 0.098 }, { p: lerp3(T, S, 0.35), rx: 0.082, rz: 0.090 }, { p: lerp3(T, S, 0.8), rx: 0.064, rz: 0.070 }, { p: lerp3(T, S, 1.05), rx: 0.056, rz: 0.062 }, { p: lerp3(S, O, 0.12), rx: 0.054, rz: 0.058 }], (_x, y) => (y > 0.75 ? mix(th, 'hips', ramp(0.84, 0.94, y) * 0.5) : mix(th, sh, ramp(0.54, 0.43, y))), { seg: 14, color: cLea });
    s.tube(CLOTH, [{ p: lerp3(S, O, 0.10), rx: 0.070, rz: 0.076 }, { p: lerp3(S, O, 0.34), rx: 0.063, rz: 0.069 }, { p: lerp3(S, O, 0.35), rx: 0.052, rz: 0.058 }, { p: [S[0], 0.26, -0.010], rx: 0.049, rz: 0.055 }, { p: [O[0], 0.14, -0.006], rx: 0.043, rz: 0.049 }, { p: [O[0], 0.05, 0.002], rx: 0.045, rz: 0.055 }], sh, { seg: 14, color: cLea });
    s.lump(CLOTH, ft, [O[0], 0.042, 0.038], [0.048, 0.044, 0.132], 0.03, 12, (v) => { if (v.y < -0.038) v.y = -0.040; }, cLea);
    s.lump(WAX, ft, [O[0] + sx * 0.008, 0.030, 0.075], [0.056, 0.034, 0.085], 0.28, 12, (v) => { if (v.y < -0.026) v.y = -0.028; });
    s.drip(WAX, sh, [O[0] + sx * 0.048, 0.26, 0.012], 0.15, 0.011);
  }

  // Head: melted slid wax visage w/ eyeless sockets, eroded nose, drooping jaw, pooled crown.
  s.lump(WAX, 'head', [0, 1.605, 0.125], [0.079, 0.112, 0.096], 0.05, 28, (v) => {
    const front = ramp(0.02, 0.09, v.z);
    for (const sx of [-1, 1]) {
      const d = Math.hypot((v.x - sx * 0.032) / 0.021, (v.y - 0.014 + (sx > 0 ? 0.008 : 0)) / 0.024);
      v.z -= front * 0.040 * Math.exp(-d * d);
    }
    v.z += front * 0.018 * Math.exp(-((v.x / 0.012) ** 2) - (((v.y + 0.006) / 0.032) ** 2));
    const m = Math.hypot((v.x - 0.006) / 0.026, (v.y + 0.062) / 0.030); v.z -= front * 0.030 * Math.exp(-m * m);
    if (v.y < -0.05) { v.y -= (-0.05 - v.y) * 0.75; v.x *= 0.88; }
  });
  s.tube(WAX, [{ p: [0, 1.44, 0.050], rx: 0.062, rz: 0.058 }, { p: [0, 1.50, 0.078], rx: 0.050, rz: 0.050 }, { p: [0, 1.56, 0.105], rx: 0.052, rz: 0.054 }], (_x, y) => mix('neck', 'head', ramp(1.50, 1.56, y)), { seg: 14 });
  for (const [x, y, z, l, r] of [[-0.030, 1.52, 0.205, 0.10, 0.009], [0.008, 1.505, 0.205, 0.15, 0.011], [0.036, 1.525, 0.190, 0.075, 0.008], [-0.052, 1.56, 0.170, 0.09, 0.008], [0.062, 1.57, 0.150, 0.12, 0.009]]) s.drip(WAX, 'head', [x, y + 0.012, z - 0.012], l * 0.8, r * 1.15);
  s.lump(WAX, 'head', [0, 1.668, 0.098], [0.084, 0.066, 0.096], 0.07, 24, (v) => {
    if (v.z > 0.03) v.y += (v.z - 0.03) * 0.55;
    if (v.y < 0) { const k = 1 + 0.05 * Math.sin(Math.atan2(v.x, v.z) * 9); v.x *= k; v.y *= k; v.z *= k; }
  });
  for (const [x, y, z, l, r] of [[-0.062, 1.690, 0.165, 0.085, 0.011], [-0.030, 1.700, 0.190, 0.050, 0.010], [0.022, 1.702, 0.192, 0.095, 0.011], [0.056, 1.692, 0.170, 0.060, 0.010], [-0.084, 1.655, 0.085, 0.12, 0.012], [0.085, 1.655, 0.080, 0.10, 0.012], [-0.050, 1.640, 0.012, 0.13, 0.012], [0.0, 1.640, 0.002, 0.10, 0.012], [0.045, 1.640, 0.010, 0.14, 0.012]]) s.drip(WAX, 'head', [x * 0.92, y, 0.098 + (z - 0.098) * 0.90], l, r);

  // Iron candlestick gorget collar & locking bolts.
  const hang = () => mix('chest', 'neck', 0.35);
  s.tube(IRON, [{ p: [0, 1.478, 0.050], rx: 0.096, rz: 0.096 }, { p: [0, 1.482, 0.050], rx: 0.106, rz: 0.106 }, { p: [0, 1.520, 0.056], rx: 0.106, rz: 0.106 }, { p: [0, 1.524, 0.056], rx: 0.096, rz: 0.096 }, { p: [0, 1.480, 0.050], rx: 0.094, rz: 0.094 }], hang, { seg: 24, cap: false, flat: true });
  s.tube(IRON, [{ p: [0, 1.486, 0.050], rx: 0.100, rz: 0.100 }, { p: [0, 1.462, 0.050], rx: 0.132, rz: 0.128 }, { p: [0, 1.418, 0.044], rx: 0.158, rz: 0.142 }, { p: [0, 1.412, 0.044], rx: 0.150, rz: 0.134 }], hang, { seg: 24, cap: false, flat: true });
  for (let k = 0; k < 6; k++) { const a = k / 6 * PI * 2; s.lump(IRON, hang, [Math.sin(a) * 0.110, 1.502, 0.054 + Math.cos(a) * 0.110], [0.010, 0.010, 0.010], 0, 8); }
  for (const sx of [-1, 1]) s.tube(IRON, [{ p: [sx * 0.100, 1.506, 0.055], rx: 0.008 }, { p: [sx * 0.158, 1.510, 0.055], rx: 0.008 }, { p: [sx * 0.162, 1.510, 0.055], rx: 0.011 }, { p: [sx * 0.170, 1.510, 0.055], rx: 0.011 }], hang, { seg: 8 });

  // Shoulder wax mounds, runs, and exact 5 TAPERS matching waxPlaceholder.js flame offsets.
  s.lump(WAX, 'chest', [-0.128, 1.432, 0.038], [0.086, 0.056, 0.098], 0.10, 18);
  s.lump(WAX, 'chest', [0.124, 1.430, 0.030], [0.078, 0.048, 0.092], 0.11, 18);
  s.lump(WAX, 'chest', [-0.02, 1.40, -0.110], [0.118, 0.075, 0.046], 0.11, 18);
  for (const [b, x, y, z, l, r] of [['upper_arm_r', -0.245, 1.41, 0.025, 0.21, 0.014], ['upper_arm_r', -0.225, 1.41, 0.055, 0.13, 0.012], ['upper_arm_l', 0.240, 1.405, 0.010, 0.17, 0.013]]) s.drip(WAX, b, [x, y, z], l, r);
  for (const [side, x, y, l, r] of [
    [1, -0.168, 1.41, 0.20, 0.013], [1, -0.146, 1.42, 0.30, 0.015], [1, -0.124, 1.42, 0.16, 0.012], [1, -0.100, 1.425, 0.24, 0.013], [1, -0.082, 1.425, 0.10, 0.011],
    [1, 0.092, 1.425, 0.13, 0.012], [1, 0.115, 1.42, 0.22, 0.014], [1, 0.140, 1.41, 0.12, 0.012], [1, 0.160, 1.40, 0.18, 0.012],
    [-1, -0.11, 1.38, 0.20, 0.013], [-1, -0.08, 1.37, 0.34, 0.016], [-1, -0.045, 1.36, 0.18, 0.012], [-1, -0.012, 1.36, 0.27, 0.015], [-1, 0.03, 1.36, 0.14, 0.012], [-1, 0.06, 1.37, 0.30, 0.013],
  ]) s.runOn(WAX, 'chest', coat, side, x, y + (side > 0 ? 0.004 : 0.01), l, r);
  const TAPERS = [
    ['chest', -0.165, 1.476, 0.012, 0.082, 0.0125], ['chest', -0.122, 1.480, -0.030, 0.052, 0.0115], ['chest', 0.150, 1.470, 0.006, 0.064, 0.0120],
    ['head', -0.036, 1.728, 0.075, 0.040, 0.0110], ['head', 0.044, 1.726, 0.062, 0.030, 0.0115],
  ];
  for (const [b, x, y, z, h, r] of TAPERS) s.tube(WAX, [{ p: [x, y - 0.03, z], rx: r * 1.5 }, { p: [x, y + 0.01, z], rx: r * 1.05 }, { p: [x, y + h - 0.006, z], rx: r * 0.95 }, { p: [x, y + h, z], rx: r * 1.12 }, { p: [x, y + h - 0.003, z], rx: r * 0.6 }], b, { seg: 10 });

  const S = {
    spine: [9, 0, 2], chest: [10, 0, -3], neck: [4, 0, 6], head: [-4, -4, 9], upper_arm_l: [-4, 0, 5], forearm_l: [-14, 0, 0], hand_l: [-6, 0, 0],
    upper_arm_r: [-10, 0, -8], forearm_r: [-30, 0, 0], hand_r: [-14, 0, 0], thigh_l: [-4, 0, 2], shin_l: [9, 0, 0], foot_l: [-4, 0, 0], thigh_r: [-5, 0, -2], shin_r: [12, 0, 0], foot_r: [-6, 0, 0], at: [0, -0.012, 0],
  };
  const R = { ...S, spine: [15, 0, 0], chest: [10, 0, 0], neck: [-4, 0, 0], head: [-8, 0, 7], upper_arm_l: [-58, 0, 8], forearm_l: [-28, 0, 0], hand_l: [16, 0, 0], upper_arm_r: [-72, 0, -6], forearm_r: [-22, 0, 0], hand_r: [18, 0, 0] };
  const kneel = { ...S, at: [0, -0.425, 0.02], hips: [6, 0, 5], spine: [20, 0, 6], chest: [16, 0, 0], neck: [18, 0, 4], thigh_l: [-88, 0, 6], shin_l: [92, 0, 0], foot_l: [-6, 0, 0], thigh_r: [4, 0, -5], shin_r: [98, 0, 0], foot_r: [46, 0, 0], upper_arm_l: [-32, 0, 10], forearm_l: [-52, 0, 0], upper_arm_r: [-6, 0, -22], forearm_r: [-18, 0, 0] };
  const down = { at: [0, -0.775, 0.30], hips: [84, 0, 6], spine: [2, 0, 4], chest: [-4, 0, 6], neck: [-14, 30, 0], head: [-6, 38, 0], upper_arm_l: [-138, 0, 26], forearm_l: [-34, 0, 0], hand_l: [0, 0, 0], upper_arm_r: [-28, 0, -34], forearm_r: [-46, 0, 0], hand_r: [0, 0, 0], thigh_l: [-14, 0, 9], shin_l: [22, 0, 0], foot_l: [52, 0, 0], thigh_r: [2, 0, -8], shin_r: [10, 0, 0], foot_r: [62, 0, 0] };
  const hit = { ...S, at: [0, -0.02, -0.06], spine: [-12, 10, 6], chest: [-16, 12, 4], neck: [-20, 14, 10], head: [-26, 20, 16], upper_arm_l: [18, 0, 30], forearm_l: [-46, 0, 0], upper_arm_r: [22, 0, -34], forearm_r: [-40, 0, 0], thigh_l: [10, 0, 3], shin_l: [14, 0, 0], thigh_r: [-16, 0, -4], shin_r: [22, 0, 0] };
  const shield = { ...S, at: [0, -0.03, -0.05], spine: [-2, -14, 0], chest: [2, -16, 0], neck: [10, -18, 0], head: [16, -24, 8], upper_arm_r: [-112, 0, 26], forearm_r: [-92, 0, 0], hand_r: [-20, 0, 0], upper_arm_l: [-62, 0, 14], forearm_l: [-78, 0, 0] };
  const back = { ...R, at: [0, -0.03, -0.05], spine: [-6, 24, 0], chest: [-4, 26, 0], neck: [6, -20, 0], head: [-4, -26, 8], upper_arm_r: [-128, 0, -42], forearm_r: [-62, 0, 0], hand_r: [-22, 0, 0], upper_arm_l: [-54, 0, 16], thigh_l: [-22, 0, 3], shin_l: [16, 0, 0], thigh_r: [14, 0, -4], shin_r: [18, 0, 0] };
  const through = { ...R, at: [0, -0.07, 0.09], spine: [28, -26, 0], chest: [22, -26, 0], neck: [-14, 22, 0], head: [-14, 20, 4], upper_arm_r: [-46, 0, 34], forearm_r: [-12, 0, 0], hand_r: [24, 0, 0], upper_arm_l: [-20, 0, 24], thigh_l: [-34, 0, 3], shin_l: [30, 0, 0], thigh_r: [22, 0, -4], shin_r: [20, 0, 0] };
  const push = { ...S, upper_arm_l: [-78, 0, 4], forearm_l: [-16, 0, 0], hand_l: [40, 0, 0], spine: [14, 0, 0] };
  const rh = at('hips');
  const clips = [
    makeClip('wax', rh, 'idle', S, [[0, {}], [1.6, { chest: [12.5, 1, -2], neck: [16, 0, 9], at: [0.006, -0.016, 0] }], [3.1, { chest: [9, -1, -4], head: [8, -10, 12], at: [-0.004, -0.010, 0] }], [4.6, {}]]),
    strideClip('wax', rh, 'walk', S, 1.23, 17, 34, 0.62, 1),
    makeClip('wax', rh, 'investigate', S, [[0, {}], [1.3, { neck: [2, 24, 4], head: [-8, 26, 14], chest: [6, 10, 0] }], [2.4, { neck: [2, 22, 4], head: [-10, 30, 18], chest: [6, 10, 0] }], [3.6, { neck: [2, -24, 4], head: [-8, -28, -4], chest: [6, -10, 0] }], [4.8, { neck: [2, -22, 2], head: [-10, -30, -8], chest: [6, -10, 0] }], [5.8, {}]]),
    strideClip('wax', rh, 'chase', R, 0.75, 26, 46, 0.85, 1.6),
    makeClip('wax', rh, 'attack_windup', R, [[0, {}], [0.34, back], [0.62, reel2(back, 1.06)]]),
    makeClip('wax', rh, 'attack_strike', R, [[0, back], [0.13, through], [0.42, reel2(through, 0.92)], [0.99, {}]]),
    makeClip('wax', rh, 'stagger_head', S, [[0, {}], [0.10, hit], [0.55, reel(S, hit, 0.75)], [1.1, reel(S, hit, 0.45)], [1.9, {}]]),
    makeClip('wax', rh, 'stagger_leg', S, [[0, {}], [0.30, kneel], [0.9, { ...kneel, at: [0, -0.44, 0.02], chest: [22, 0, 0] }], [1.7, kneel], [2.4, {}]]),
    makeClip('wax', rh, 'blind_recoil', S, [[0, {}], [0.12, shield], [0.60, reel(S, shield, 0.95)], [0.8, reel(S, shield, 0.5)]]),
    makeClip('wax', rh, 'down_loop', down, [[0, {}], [2, {}]]),
    makeClip('wax', rh, 'death', S, [[0, {}], [0.16, reel(S, hit, 0.7)], [0.62, kneel], [0.95, { ...kneel, spine: [30, 0, 6], chest: [24, 0, 0] }], [1.45, down], [1.58, { ...down, at: [0, -0.765, 0.30] }], [1.8, down]]),
    makeClip('wax', rh, 'open_door', S, [[0, {}], [0.35, push], [0.75, { ...push, spine: [20, 0, 0], at: [0, -0.02, 0.05] }], [1.2, {}]]),
  ];

  return writeEnemyGLB({
    name: 'wax_servant',
    bones: BONES,
    sculptorBuckets: s.buckets,
    matSpecs: [
      { name: 'servantLivery', tex: 'cloth_vc', metal: 0.0, rough: 0.86, nScale: 0.55, ao: 0.72 },
      { name: 'servantWax', tex: 'wax', metal: 0.0, rough: 0.36, nScale: 0.75, ao: 0.78, emissive: [0.020, 0.011, 0.003] },
      { name: 'servantIron', tex: 'iron', metal: 0.86, rough: 0.52, nScale: 0.75, ao: 0.72 },
    ],
    clips,
  });
}

// ============================================================================
// 6. ENEMY 2: vesper_stalker.glb (12K-24K tris, 3 mats, 17 bones, 12 clips)
// ============================================================================

function buildVesperStalkerGLB() {
  const BONES = {
    hips: [null, 0, 1.00, 0], spine: ['hips', 0, 1.18, -0.010], chest: ['spine', 0, 1.40, -0.005], neck: ['chest', 0, 1.60, 0.030], head: ['neck', 0, 1.69, 0.055],
    upper_arm_l: ['chest', 0.160, 1.530, 0], forearm_l: ['upper_arm_l', 0.200, 1.205, 0], hand_l: ['forearm_l', 0.212, 0.885, 0.030],
    upper_arm_r: ['chest', -0.160, 1.530, 0], forearm_r: ['upper_arm_r', -0.200, 1.205, 0], hand_r: ['forearm_r', -0.212, 0.885, 0.030],
    thigh_l: ['hips', 0.080, 0.98, 0], shin_l: ['thigh_l', 0.086, 0.53, 0.010], foot_l: ['shin_l', 0.090, 0.085, -0.008],
    thigh_r: ['hips', -0.080, 0.98, 0], shin_r: ['thigh_r', -0.086, 0.53, 0.010], foot_r: ['shin_r', -0.090, 0.085, -0.008],
  };
  const at = (n) => BONES[n].slice(1);
  const cRobe = srgbToLin(0x33202a), cVeil = srgbToLin(0x2b2a2c);
  const s = makeSculptor(3);
  const [FABRIC, SKIN, EYE] = [0, 1, 2];
  const torso = (_x, y) => (y < 1.18 ? mix('hips', 'spine', ramp(1.00, 1.18, y)) : y < 1.42 ? mix('spine', 'chest', ramp(1.20, 1.40, y)) : mix('chest', 'neck', ramp(1.55, 1.64, y)));

  s.tube(FABRIC, [
    { p: [0, 1.03, -0.010], rx: 0.090, rz: 0.070, fold: 0.05 }, { p: [0, 1.075, -0.010], rx: 0.118, rz: 0.096, fold: 0.07 }, { p: [0, 1.18, -0.012], rx: 0.126, rz: 0.104, fold: 0.05 }, { p: [0, 1.32, -0.012], rx: 0.150, rz: 0.120, fold: 0.03 },
    { p: [0, 1.45, -0.006], rx: 0.166, rz: 0.122, fold: 0.02 }, { p: [0, 1.545, 0.002], rx: 0.152, rz: 0.098, fold: 0.03 }, { p: [0, 1.590, 0.016], rx: 0.088, rz: 0.076, fold: 0.05 }, { p: [0, 1.605, 0.020], rx: 0.064, rz: 0.062, fold: 0.05 },
  ], torso, { seg: 48, folds: 13, flat: true, color: cRobe });
  s.tube(SKIN, [{ p: [0, 1.26, 0.052], rx: 0.026, rz: 0.066 }, { p: [0, 1.38, 0.058], rx: 0.040, rz: 0.066 }, { p: [0, 1.50, 0.050], rx: 0.052, rz: 0.066 }, { p: [0, 1.57, 0.040], rx: 0.052, rz: 0.052 }], torso, { seg: 18, flat: true });
  for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) s.tube(SKIN, [{ p: [sx * 0.004, 1.340 + i * 0.040, 0.124 - i * 0.002], rx: 0.005 }, { p: [sx * 0.024, 1.346 + i * 0.040, 0.119 - i * 0.002], rx: 0.0062 }, { p: [sx * 0.044, 1.336 + i * 0.040, 0.100 - i * 0.002], rx: 0.004 }], 'chest', { seg: 8 });
  for (const sx of [-1, 1]) s.tube(SKIN, [{ p: [sx * 0.010, 1.556, 0.096], rx: 0.008 }, { p: [sx * 0.060, 1.575, 0.080], rx: 0.008 }, { p: [sx * 0.105, 1.580, 0.045], rx: 0.007 }], 'chest', { seg: 8 });
  s.tube(FABRIC, [{ p: [0, 1.055, -0.010], rx: 0.126, rz: 0.104 }, { p: [0, 1.070, -0.010], rx: 0.132, rz: 0.110 }, { p: [0, 1.085, -0.010], rx: 0.124, rz: 0.102 }], torso, { seg: 28, cap: false, flat: true, color: cVeil });
  for (const [x, l] of [[0.040, 0.42], [0.055, 0.34]]) s.tube(FABRIC, [{ p: [x, 1.065, 0.100], rx: 0.007 }, { p: [x + 0.004, 1.065 - l * 0.5, 0.150], rx: 0.006 }, { p: [x, 1.065 - l, 0.178], rx: 0.006 }, { p: [x, 1.045 - l, 0.178], rx: 0.013 }, { p: [x, 1.020 - l, 0.178], rx: 0.004 }], (_X, y) => ({ hips: 1 - ramp(0.98, 0.6, y) * 0.6, thigh_l: ramp(0.98, 0.6, y) * 0.6 }), { seg: 8, color: cVeil });
  const legs = (x, y) => { const k = ramp(0.98, 0.45, y) * 0.70, l = ramp(-0.24, 0.24, x), low = ramp(0.45, 0.05, y) * 0.40; return { hips: 1 - k, thigh_l: k * l * (1 - low), thigh_r: k * (1 - l) * (1 - low), [x > 0 ? 'shin_l' : 'shin_r']: k * low }; };
  s.tube(FABRIC, [
    { p: [0, 1.075, -0.010], rx: 0.121, rz: 0.099, fold: 0.05 }, { p: [0, 0.94, -0.012], rx: 0.150, rz: 0.124, fold: 0.06 }, { p: [0, 0.76, -0.020], rx: 0.178, rz: 0.158, fold: 0.09 }, { p: [0, 0.52, -0.034], rx: 0.212, rz: 0.200, fold: 0.12 },
    { p: [0, 0.28, -0.052], rx: 0.246, rz: 0.244, fold: 0.15 }, { p: [0, 0.10, -0.070], rx: 0.276, rz: 0.284, fold: 0.18 }, { p: [0, 0.035, -0.080], rx: 0.292, rz: 0.304, fold: 0.20 }, { p: [0, 0.045, -0.078], rx: 0.280, rz: 0.292, fold: 0.20 }, { p: [0, 0.30, -0.052], rx: 0.236, rz: 0.234, fold: 0.15 },
  ], legs, { seg: 80, folds: 12, cap: false, flat: true, color: cRobe });

  for (const [k, sx] of [['l', 1], ['r', -1]]) {
    const [ua, fa, ha] = [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`], [sh, ft] = [`shin_${k}`, `foot_${k}`];
    const A = at(ua), F = at(fa), H = at(ha);
    s.tube(FABRIC, [
      { p: [A[0] - sx * 0.055, A[1] + 0.010, A[2]], rx: 0.046, rz: 0.056, fold: 0.03 }, { p: A, rx: 0.054, rz: 0.060, fold: 0.04 }, { p: lerp3(A, F, 0.4), rx: 0.046, rz: 0.054, fold: 0.07 }, { p: lerp3(A, F, 0.85), rx: 0.044, rz: 0.054, fold: 0.08 },
      { p: lerp3(F, H, 0.15), rx: 0.050, rz: 0.064, fold: 0.10 }, { p: lerp3(F, H, 0.42), rx: 0.064, rz: 0.086, fold: 0.13 }, { p: lerp3(F, H, 0.62), rx: 0.080, rz: 0.110, fold: 0.16 }, { p: lerp3(F, H, 0.60), rx: 0.072, rz: 0.100, fold: 0.16 }, { p: lerp3(F, H, 0.25), rx: 0.044, rz: 0.054, fold: 0.05 },
    ], (_x, y) => (y > F[1] + 0.06 ? mix(ua, 'chest', ramp(A[1] - 0.02, A[1] + 0.05, y) * 0.6) : mix(ua, fa, ramp(F[1] + 0.06, F[1] - 0.06, y))), { seg: 36, folds: 7, cap: false, color: cRobe });
    s.tube(SKIN, [{ p: lerp3(F, H, 0.10), rx: 0.030, rz: 0.034 }, { p: lerp3(F, H, 0.55), rx: 0.021, rz: 0.026 }, { p: lerp3(F, H, 0.95), rx: 0.017, rz: 0.024 }, { p: H, rx: 0.018, rz: 0.027 }], fa, { seg: 14 });
    s.lump(SKIN, ha, [H[0], H[1] - 0.045, H[2] + 0.004], [0.017, 0.060, 0.040], 0.10, 14);
    for (const [, z, l] of [[0, 0.032, 0.185], [1, 0.012, 0.225], [2, -0.010, 0.210], [3, -0.030, 0.165]]) {
      const y0 = H[1] - 0.085, b = -sx * 0.012;
      s.tube(SKIN, [
        { p: [H[0], y0 + 0.02, H[2] + z * 0.9], rx: 0.0088 }, { p: [H[0] + sx * 0.006, y0 - l * 0.30, H[2] + z * 1.15 + 0.010], rx: 0.0064 }, { p: [H[0] + sx * 0.008, y0 - l * 0.36, H[2] + z * 1.2 + 0.012], rx: 0.0086 }, { p: [H[0] + sx * 0.004, y0 - l * 0.44, H[2] + z * 1.25 + 0.014], rx: 0.0060 },
        { p: [H[0] + b * 0.6, y0 - l * 0.68, H[2] + z * 1.35 + 0.018], rx: 0.0072 }, { p: [H[0] + b * 1.6, y0 - l * 0.88, H[2] + z * 1.4 + 0.022], rx: 0.0048 }, { p: [H[0] + b * 2.8, y0 - l, H[2] + z * 1.4 + 0.026], rx: 0.0020 },
      ], ha, { seg: 8 });
    }
    s.tube(SKIN, [{ p: [H[0], H[1] - 0.030, H[2] + 0.026], rx: 0.0092 }, { p: [H[0] - sx * 0.014, H[1] - 0.080, H[2] + 0.064], rx: 0.0068 }, { p: [H[0] - sx * 0.022, H[1] - 0.130, H[2] + 0.076], rx: 0.0066 }, { p: [H[0] - sx * 0.034, H[1] - 0.176, H[2] + 0.080], rx: 0.0020 }], ha, { seg: 8 });
    const S = at(sh), O = at(ft);
    s.tube(SKIN, [{ p: lerp3(S, O, 0.2), rx: 0.034, rz: 0.040 }, { p: [O[0], 0.05, 0.0], rx: 0.026, rz: 0.034 }], sh, { seg: 12 });
    s.lump(SKIN, ft, [O[0], 0.030, 0.050], [0.034, 0.030, 0.108], 0.10, 14, (v) => { if (v.y < -0.026) v.y = -0.028; });
  }

  s.lump(SKIN, 'head', [0, 1.775, 0.072], [0.066, 0.104, 0.086], 0.035, 44, (v) => {
    const front = ramp(0.015, 0.075, v.z);
    for (const sx of [-1, 1]) {
      const d = Math.hypot((v.x - sx * 0.027) / 0.018, (v.y - 0.016) / 0.017); v.z -= front * 0.026 * Math.exp(-d * d);
      const c = Math.hypot((v.x - sx * 0.040) / 0.017, (v.y + 0.034) / 0.028); v.z -= front * 0.020 * Math.exp(-c * c);
      v.z += front * 0.008 * Math.exp(-(((v.x - sx * 0.036) / 0.016) ** 2) - (((v.y + 0.006) / 0.009) ** 2));
    }
    v.z += front * 0.017 * Math.exp(-((v.x / 0.008) ** 2) - (((v.y + 0.006) / 0.026) ** 2));
    const m = Math.hypot(v.x / 0.017, (v.y + 0.062) / 0.027); v.z -= front * 0.045 * Math.exp(-m * m * m);
    if (v.y < -0.04) { v.y -= (-0.04 - v.y) * 0.42; v.x *= 0.86; }
  });
  for (const sx of [-1, 1]) s.lump(EYE, 'head', [sx * 0.0268, 1.791, 0.1295], [0.0125, 0.0125, 0.0100], 0, 14);
  s.tube(SKIN, [{ p: [0, 1.560, 0.018], rx: 0.044, rz: 0.044 }, { p: [0, 1.630, 0.034], rx: 0.033, rz: 0.036 }, { p: [0, 1.700, 0.055], rx: 0.036, rz: 0.040 }], (_x, y) => mix('neck', 'head', ramp(1.62, 1.70, y)), { seg: 16 });
  for (const sx of [-1, 1]) s.tube(SKIN, [{ p: [sx * 0.014, 1.565, 0.062], rx: 0.006 }, { p: [sx * 0.024, 1.635, 0.066], rx: 0.007 }, { p: [sx * 0.036, 1.710, 0.062], rx: 0.005 }], (_x, y) => mix('neck', 'head', ramp(1.62, 1.70, y)), { seg: 8 });
  s.tube(FABRIC, [
    { p: [0, 1.895, 0.045], rx: 0.030, rz: 0.034 }, { p: [0, 1.880, 0.050], rx: 0.058, rz: 0.066, fold: 0.01 }, { p: [0, 1.835, 0.055], rx: 0.080, rz: 0.094, fold: 0.02 }, { p: [0, 1.770, 0.052], rx: 0.089, rz: 0.100, fold: 0.04 },
    { p: [0, 1.690, 0.040], rx: 0.096, rz: 0.100, fold: 0.07 }, { p: [0, 1.610, 0.016], rx: 0.128, rz: 0.110, fold: 0.09 }, { p: [0, 1.545, 0.000], rx: 0.176, rz: 0.122, fold: 0.09 }, { p: [0, 1.440, -0.020], rx: 0.196, rz: 0.142, fold: 0.11 },
    { p: [0, 1.425, -0.020], rx: 0.190, rz: 0.136, fold: 0.11 },
    { p: [0, 1.690, 0.042], rx: 0.091, rz: 0.095, fold: 0.07 }, { p: [0, 1.835, 0.056], rx: 0.076, rz: 0.090, fold: 0.02 },
  ], (_x, y) => (y > 1.70 ? { head: 1 } : y > 1.56 ? mix('head', 'chest', ramp(1.70, 1.56, y)) : { chest: 1 }), { seg: 64, folds: 10, cap: false, flat: true, gap: 0.62, color: cVeil });
  s.tube(FABRIC, [
    { p: [0, 1.560, -0.004], rx: 0.150, rz: 0.116, fold: 0.06 }, { p: [0, 1.440, -0.026], rx: 0.186, rz: 0.146, fold: 0.11 }, { p: [0, 1.280, -0.046], rx: 0.190, rz: 0.160, fold: 0.15 }, { p: [0, 1.100, -0.066], rx: 0.186, rz: 0.176, fold: 0.20 }, { p: [0, 0.960, -0.082], rx: 0.170, rz: 0.180, fold: 0.26 },
    { p: [0, 0.970, -0.080], rx: 0.164, rz: 0.172, fold: 0.26 }, { p: [0, 1.280, -0.044], rx: 0.182, rz: 0.152, fold: 0.15 }, { p: [0, 1.550, -0.004], rx: 0.144, rz: 0.110, fold: 0.06 },
  ], (_x, y) => mix('chest', 'spine', ramp(1.36, 1.02, y)), { seg: 48, folds: 9, cap: false, flat: true, gap: 1.75, color: cVeil });
  s.tube(FABRIC, [{ p: [0, 1.822, 0.066], rx: 0.069, rz: 0.090 }, { p: [0, 1.840, 0.066], rx: 0.072, rz: 0.093 }, { p: [0, 1.858, 0.064], rx: 0.064, rz: 0.086 }], 'head', { seg: 30, cap: false, flat: true, color: cVeil });

  const C = {
    hips: [16, 0, 0], spine: [30, 0, 3], chest: [26, 4, -4], neck: [-20, 0, 6], head: [-34, 6, 12], at: [0, -0.27, -0.10],
    upper_arm_l: [-52, 0, 26], forearm_l: [-34, 0, 0], hand_l: [34, 0, 10], upper_arm_r: [-34, 0, -10], forearm_r: [-62, 0, 0], hand_r: [18, 0, 0],
    thigh_l: [-64, 0, 4], shin_l: [92, 0, 0], foot_l: [-30, 0, 0], thigh_r: [-60, 0, -4], shin_r: [88, 0, 0], foot_r: [-28, 0, 0],
  };
  const H = {
    hips: [6, 0, 0], spine: [16, 0, 0], chest: [14, 0, 0], neck: [-10, 0, 0], head: [-16, 0, -10], at: [0, -0.05, 0], upper_arm_l: [-66, 0, 16], forearm_l: [-48, 0, 0], hand_l: [40, 0, 0], upper_arm_r: [-78, 0, -14], forearm_r: [-40, 0, 0], hand_r: [44, 0, 0],
    thigh_l: [-18, 0, 2], shin_l: [26, 0, 0], foot_l: [-8, 0, 0], thigh_r: [-10, 0, -2], shin_r: [24, 0, 0], foot_r: [-12, 0, 0],
  };
  const up = { ...H, hips: [2, 0, 0], spine: [4, 0, 0], chest: [2, 0, 0], neck: [6, 20, 8], head: [-6, 26, 22], at: [0, -0.02, 0], upper_arm_l: [-20, 0, 12], forearm_l: [-74, 0, 0], upper_arm_r: [-14, 0, -12], forearm_r: [-66, 0, 0], thigh_l: [-6, 0, 2], shin_l: [8, 0, 0], foot_l: [-2, 0, 0], thigh_r: [-4, 0, -2], shin_r: [8, 0, 0], foot_r: [-4, 0, 0] };
  const back = { ...H, spine: [-8, 0, 0], chest: [-12, 0, 0], neck: [6, 0, 0], head: [2, 0, 0], at: [0, -0.10, -0.12], upper_arm_l: [-158, 0, 22], forearm_l: [-42, 0, 0], hand_l: [-26, 0, 0], upper_arm_r: [-164, 0, -22], forearm_r: [-36, 0, 0], hand_r: [-26, 0, 0], thigh_l: [-34, 0, 3], shin_l: [44, 0, 0], thigh_r: [6, 0, -4], shin_r: [34, 0, 0] };
  const down1 = { ...H, hips: [20, 0, 0], spine: [32, 0, 0], chest: [30, 0, 0], neck: [-26, 0, 0], head: [-30, 0, 0], at: [0, -0.22, 0.12], upper_arm_l: [-62, 0, 4], forearm_l: [-10, 0, 0], hand_l: [30, 0, 0], upper_arm_r: [-54, 0, -4], forearm_r: [-12, 0, 0], hand_r: [30, 0, 0], thigh_l: [-66, 0, 3], shin_l: [70, 0, 0], thigh_r: [16, 0, -4], shin_r: [36, 0, 0] };
  const hit = { ...H, at: [0, -0.06, -0.08], hips: [-6, 0, 0], spine: [-14, 12, 6], chest: [-20, 14, 6], neck: [-22, 16, 12], head: [-30, 22, 20], upper_arm_l: [16, 0, 46], forearm_l: [-60, 0, 0], upper_arm_r: [20, 0, -52], forearm_r: [-54, 0, 0] };
  const kneel = { ...C, at: [0, -0.485, 0.02], hips: [6, 0, 5], spine: [26, 0, 6], chest: [22, 0, 0], thigh_l: [-88, 0, 6], shin_l: [92, 0, 0], foot_l: [-6, 0, 0], thigh_r: [4, 0, -5], shin_r: [98, 0, 0], foot_r: [46, 0, 0], upper_arm_l: [-40, 0, 10], forearm_l: [-60, 0, 0], upper_arm_r: [-6, 0, -26], forearm_r: [-20, 0, 0] };
  const burn = { ...H, at: [0, -0.24, -0.16], hips: [10, 0, 0], spine: [24, -20, 0], chest: [20, -22, 0], neck: [18, -20, 0], head: [22, -26, 10], upper_arm_l: [-104, 0, -26], forearm_l: [-118, 0, 0], hand_l: [-20, 0, 0], upper_arm_r: [-112, 0, 28], forearm_r: [-112, 0, 0], hand_r: [-20, 0, 0], thigh_l: [-50, 0, 4], shin_l: [76, 0, 0], foot_l: [-26, 0, 0], thigh_r: [-20, 0, -4], shin_r: [70, 0, 0], foot_r: [-30, 0, 0] };
  const down = { at: [0, -0.875, 0.30], hips: [84, 0, -8], spine: [6, 0, -4], chest: [-2, 0, -8], neck: [-10, -34, 0], head: [-4, -40, 0], upper_arm_l: [-150, 0, 30], forearm_l: [-20, 0, 0], hand_l: [10, 0, 0], upper_arm_r: [-120, 0, -20], forearm_r: [-70, 0, 0], hand_r: [0, 0, 0], thigh_l: [-30, 0, 9], shin_l: [48, 0, 0], foot_l: [50, 0, 0], thigh_r: [2, 0, -8], shin_r: [10, 0, 0], foot_r: [62, 0, 0] };
  const rh = at('hips');
  const clips = [
    makeClip('vesper', rh, 'idle', C, [[0, {}], [0.9, { head: [-30, -22, 18], neck: [-18, -8, 6] }], [1.1, { head: [-36, -26, 22], neck: [-18, -10, 6] }], [2.4, { head: [-34, 20, -6], chest: [28, 8, -4], hand_l: [22, 0, 4] }], [3.8, {}]]),
    strideClip('vesper', rh, 'walk', { ...C }, 1.35, 14, 20, 0.8, 1.2, { bend: 46, low: 0.25 }),
    makeClip('vesper', rh, 'investigate', up, [[0, {}], [0.8, { neck: [6, -24, -6], head: [-8, -30, -20] }], [1.7, { neck: [8, -22, -6], head: [-4, -34, -24] }], [2.1, { neck: [4, 26, 8], head: [-10, 30, 24] }], [3.4, {}]]),
    strideClip('vesper', rh, 'chase', H, 0.56, 34, 58, 0.95, 1.2, { bend: 10, low: 0.03 }),
    makeClip('vesper', rh, 'attack_windup', H, [[0, {}], [0.30, back], [0.48, { ...back, at: [0, -0.14, -0.16] }]]),
    makeClip('vesper', rh, 'attack_strike', H, [[0, back], [0.12, down1], [0.45, reel(H, down1, 0.9)], [0.95, {}]]),
    makeClip('vesper', rh, 'stagger_head', H, [[0, {}], [0.09, hit], [0.55, reel(H, hit, 0.75)], [1.1, reel(H, hit, 0.4)], [1.9, {}]]),
    makeClip('vesper', rh, 'stagger_leg', C, [[0, {}], [0.26, kneel], [0.9, { ...kneel, at: [0, -0.50, 0.02] }], [1.7, kneel], [2.4, {}]]),
    makeClip('vesper', rh, 'blind_recoil', burn, [[0, H], [0.14, {}], [0.7, { chest: [24, -26, 6], head: [26, -30, 16] }], [1.2, { chest: [16, -10, -6], head: [20, -10, 2], at: [0.03, -0.27, -0.18] }], [1.9, { chest: [24, -28, 6], head: [26, -32, 14], at: [-0.02, -0.25, -0.16] }], [2.7, {}], [3.2, reel(H, burn, 0.3)]]),
    makeClip('vesper', rh, 'down_loop', down, [[0, {}], [2, {}]]),
    makeClip('vesper', rh, 'death', H, [[0, {}], [0.14, hit], [0.60, kneel], [1.0, { ...kneel, spine: [36, 0, 6], chest: [30, 0, 0] }], [1.45, down], [1.7, down]]),
    makeClip('vesper', rh, 'open_door', C, [[0, {}], [0.4, { upper_arm_l: [-86, 0, 6], forearm_l: [-10, 0, 0], hand_l: [50, 0, 0] }], [1.2, {}]]),
  ];

  return writeEnemyGLB({
    name: 'vesper_stalker',
    bones: BONES,
    sculptorBuckets: s.buckets,
    matSpecs: [
      { name: 'vesperRobe', tex: 'damask_vc', metal: 0.0, rough: 0.88, nScale: 0.60, ao: 0.74 },
      { name: 'vesperSkin', tex: 'skin', metal: 0.0, rough: 0.56, nScale: 0.55, ao: 0.65 },
      { name: 'vesperEye', tex: 'eye', metal: 0.0, rough: 0.12, nScale: 0.25, ao: 0.40, emissive: [0.09, 0.10, 0.11] },
    ],
    clips,
  });
}

// ============================================================================
// 7. ENEMY 3: wing_warden.glb (12K-24K tris, 3 mats, 17 bones, 12 clips)
// ============================================================================

function buildWingWardenGLB() {
  const BONES = {
    hips: [null, 0, 1.12, 0], spine: ['hips', 0, 1.31, -0.010], chest: ['spine', 0, 1.55, -0.005], neck: ['chest', 0, 1.79, 0.020], head: ['neck', 0, 1.87, 0.035],
    upper_arm_l: ['chest', 0.262, 1.705, 0], forearm_l: ['upper_arm_l', 0.320, 1.385, 0], hand_l: ['forearm_l', 0.335, 1.080, 0.040],
    upper_arm_r: ['chest', -0.262, 1.705, 0], forearm_r: ['upper_arm_r', -0.320, 1.385, 0], hand_r: ['forearm_r', -0.335, 1.080, 0.040],
    thigh_l: ['hips', 0.120, 1.10, 0], shin_l: ['thigh_l', 0.132, 0.590, 0.012], foot_l: ['shin_l', 0.138, 0.110, -0.010],
    thigh_r: ['hips', -0.120, 1.10, 0], shin_r: ['thigh_r', -0.132, 0.590, 0.012], foot_r: ['shin_r', -0.138, 0.110, -0.010],
  };
  const at = (n) => BONES[n].slice(1);
  const cCoat = srgbToLin(0x3a100f), cHide = srgbToLin(0x3a2618), cDark = srgbToLin(0x0d0b0a);
  const s = makeSculptor(3);
  const [COAT, IRON, BRONZE] = [0, 1, 2];
  const torso = (_x, y) => (y < 1.31 ? mix('hips', 'spine', ramp(1.12, 1.31, y)) : y < 1.58 ? mix('spine', 'chest', ramp(1.33, 1.55, y)) : mix('chest', 'neck', ramp(1.76, 1.84, y)));
  const quilt = (keys, rows, puff) => {
    const out = [], n = rows * 3;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * (keys.length - 1), k = Math.min(keys.length - 2, Math.floor(t)), f = t - k, a = keys[k], b = keys[k + 1], w = puff * Math.abs(Math.sin(PI * i / 3));
      out.push({ p: [0, lerp(a[0], b[0], f), lerp(a[3], b[3], f)], rx: lerp(a[1], b[1], f) + w, rz: lerp(a[2], b[2], f) + w, fold: 0.018 });
    }
    return out;
  };
  s.tube(COAT, [...quilt([[1.06, 0.212, 0.162, -0.006], [1.24, 0.200, 0.156, -0.010], [1.44, 0.232, 0.176, -0.012], [1.62, 0.248, 0.176, -0.006], [1.74, 0.226, 0.146, 0.002]], 9, 0.012), { p: [0, 1.80, 0.014], rx: 0.128, rz: 0.112 }, { p: [0, 1.83, 0.018], rx: 0.098, rz: 0.094 }], torso, { seg: 36, folds: 14, flat: true, color: cCoat });
  const skirt = (x, y) => { const k = ramp(1.06, 0.60, y) * 0.62, l = ramp(-0.11, 0.11, x); return { hips: 1 - k, thigh_l: k * l, thigh_r: k * (1 - l) }; };
  s.tube(COAT, [...quilt([[1.16, 0.200, 0.156, -0.010], [1.02, 0.226, 0.182, -0.012], [0.80, 0.262, 0.226, -0.020], [0.58, 0.292, 0.262, -0.030], [0.40, 0.312, 0.286, -0.036]], 9, 0.011).map((r, i) => ({ ...r, fold: 0.02 + i * 0.0016 })), { p: [0, 0.395, -0.036], rx: 0.300, rz: 0.274, fold: 0.07 }, { p: [0, 0.80, -0.020], rx: 0.250, rz: 0.214, fold: 0.04 }], skirt, { seg: 48, folds: 11, cap: false, flat: true, gap: 0.24, color: cCoat });
  // Leather belt, bronze buckle, iron ring keys, fluted breastplate w/ bronze studs.
  s.tube(COAT, [{ p: [0, 1.150, -0.010], rx: 0.214, rz: 0.170 }, { p: [0, 1.155, -0.010], rx: 0.224, rz: 0.180 }, { p: [0, 1.215, -0.010], rx: 0.222, rz: 0.178 }, { p: [0, 1.220, -0.010], rx: 0.210, rz: 0.166 }], torso, { seg: 36, cap: false, flat: true, color: cHide });
  s.lump(BRONZE, 'hips', [0, 1.185, 0.172], [0.046, 0.042, 0.012], 0, 16);
  for (let i = 0; i < 5; i++) { const x = 0.135 + i * 0.014; s.tube(IRON, [{ p: [x, 1.150, 0.125 - i * 0.012], rx: 0.0045 }, { p: [x + 0.004, 1.030 - (i % 3) * 0.022, 0.150 - i * 0.012], rx: 0.0045 }, { p: [x + 0.004, 1.012 - (i % 3) * 0.022, 0.150 - i * 0.012], rx: 0.012, rz: 0.004 }, { p: [x + 0.004, 0.990 - (i % 3) * 0.022, 0.150 - i * 0.012], rx: 0.010, rz: 0.004 }], 'hips', { seg: 7 }); }
  s.lump(IRON, 'chest', [0, 1.565, 0.092], [0.194, 0.182, 0.128], 0.015, 28, (v) => { v.z += 0.026 * Math.exp(-((v.x / 0.030) ** 2)) * (v.z > 0 ? 1 : 0); if (v.z < 0) v.z *= 0.2; if (v.y < -0.08) v.x *= 0.88; });
  for (const y of [1.44, 1.69]) for (const x of [-0.115, 0.115]) s.lump(BRONZE, 'chest', [x, y, 0.170 + (y > 1.6 ? -0.012 : 0.004)], [0.012, 0.012, 0.009], 0, 9);

  for (const [k, sx] of [['l', 1], ['r', -1]]) {
    const [ua, fa, ha] = [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`], [th, sh, ft] = [`thigh_${k}`, `shin_${k}`, `foot_${k}`];
    const A = at(ua), F = at(fa), H = at(ha);
    s.tube(COAT, [0, 0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88, 1].map((t, i) => ({ p: lerp3(A, F, t), rx: 0.080 - t * 0.012 + (i % 2 ? 0.008 : 0), rz: 0.086 - t * 0.012 + (i % 2 ? 0.008 : 0) })).concat([{ p: lerp3(F, H, 0.2), rx: 0.064, rz: 0.068 }]), (_x, y) => (y > F[1] + 0.07 ? mix(ua, 'chest', ramp(A[1] - 0.02, A[1] + 0.06, y) * 0.6) : mix(ua, fa, ramp(F[1] + 0.07, F[1] - 0.06, y))), { seg: 18, color: cCoat });
    for (const [i, r] of [[0, 1.0], [1, 0.93], [2, 0.86]]) s.lump(IRON, i ? ua : () => mix(ua, 'chest', 0.45), [A[0] + sx * (0.012 + i * 0.016), A[1] + 0.030 - i * 0.052, A[2]], [0.112 * r, 0.074, 0.122 * r], 0.012, 18, (v) => { if (v.y < -0.012) v.y = -0.012 + (v.y + 0.012) * 0.15; });
    s.lump(IRON, fa, [F[0] + sx * 0.018, F[1], F[2] - 0.012], [0.066, 0.062, 0.078], 0.02, 13);
    s.tube(IRON, [{ p: lerp3(F, H, 0.36), rx: 0.082, rz: 0.086 }, { p: lerp3(F, H, 0.40), rx: 0.080, rz: 0.084 }, { p: lerp3(F, H, 0.72), rx: 0.056, rz: 0.062 }, { p: lerp3(F, H, 0.98), rx: 0.048, rz: 0.056 }], fa, { seg: 18 });
    s.lump(IRON, ha, [H[0], H[1] - 0.052, H[2] + 0.006], [0.040, 0.066, 0.056], 0.04, 13);
    for (let i = 0; i < 4; i++) {
      const z = 0.040 - i * 0.026, y = H[1] - 0.100;
      s.tube(IRON, [{ p: [H[0] + sx * 0.010, y + 0.02, H[2] + z], rx: 0.0145 }, { p: [H[0] + sx * 0.004, y - 0.034, H[2] + z], rx: 0.0145 }, { p: [H[0] - sx * 0.030, y - 0.052, H[2] + z], rx: 0.0130 }, { p: [H[0] - sx * 0.052, y - 0.026, H[2] + z], rx: 0.0110 }], ha, { seg: 7 });
    }
    s.tube(IRON, [{ p: [H[0] - sx * 0.010, H[1] - 0.040, H[2] + 0.044], rx: 0.0150 }, { p: [H[0] - sx * 0.036, H[1] - 0.080, H[2] + 0.060], rx: 0.0130 }, { p: [H[0] - sx * 0.056, H[1] - 0.112, H[2] + 0.050], rx: 0.0100 }], ha, { seg: 7 });
    const T = at(th), S = at(sh), O = at(ft);
    s.tube(COAT, [{ p: [T[0], T[1] + 0.02, 0], rx: 0.112, rz: 0.120 }, { p: lerp3(T, S, 0.5), rx: 0.096, rz: 0.104 }, { p: lerp3(T, S, 1.05), rx: 0.074, rz: 0.080 }, { p: lerp3(S, O, 0.2), rx: 0.070, rz: 0.076 }], (_x, y) => (y > 0.9 ? mix(th, 'hips', ramp(1.00, 1.14, y) * 0.5) : mix(th, sh, ramp(0.66, 0.52, y))), { seg: 16, color: cHide });
    s.lump(IRON, sh, [S[0], S[1] - 0.005, S[2] + 0.042], [0.068, 0.076, 0.058], 0.02, 13);
    s.tube(IRON, [{ p: lerp3(S, O, 0.08), rx: 0.084, rz: 0.090 }, { p: lerp3(S, O, 0.35), rx: 0.080, rz: 0.088 }, { p: lerp3(S, O, 0.75), rx: 0.060, rz: 0.068 }, { p: [O[0], 0.060, 0.0], rx: 0.064, rz: 0.076 }], sh, { seg: 18 });
    s.lump(IRON, ft, [O[0], 0.056, 0.060], [0.066, 0.058, 0.165], 0.02, 14, (v) => { if (v.y < -0.050) v.y = -0.054; if (v.z > 0.08) v.x *= 0.85; });
  }

  // Pot-helm visor mask w/ brow flange, riveted nasal bar, dark visor slot & breath holes.
  s.tube(COAT, [{ p: [0, 1.760, 0.012], rx: 0.110, rz: 0.104 }, { p: [0, 1.840, 0.026], rx: 0.092, rz: 0.092 }, { p: [0, 1.880, 0.034], rx: 0.090, rz: 0.090 }], (_x, y) => mix('neck', 'head', ramp(1.80, 1.87, y)), { seg: 20, color: cHide });
  s.tube(IRON, [
    { p: [0, 1.848, 0.040], rx: 0.112, rz: 0.120 }, { p: [0, 1.846, 0.040], rx: 0.124, rz: 0.134 }, { p: [0, 1.868, 0.040], rx: 0.124, rz: 0.134 }, { p: [0, 1.872, 0.040], rx: 0.117, rz: 0.128 }, { p: [0, 1.960, 0.038], rx: 0.118, rz: 0.130 },
    { p: [0, 2.050, 0.034], rx: 0.114, rz: 0.126 }, { p: [0, 2.054, 0.034], rx: 0.119, rz: 0.131 }, { p: [0, 2.070, 0.033], rx: 0.119, rz: 0.131 }, { p: [0, 2.075, 0.033], rx: 0.111, rz: 0.122 }, { p: [0, 2.120, 0.028], rx: 0.090, rz: 0.100 }, { p: [0, 2.150, 0.024], rx: 0.050, rz: 0.056 }, { p: [0, 2.160, 0.022], rx: 0.012, rz: 0.012 },
  ], 'head', { seg: 32, flat: true });
  s.lump(IRON, 'head', [0, 1.930, 0.094], [0.094, 0.070, 0.090], 0.01, 20, (v) => { if (v.z < 0) v.z *= 0.3; v.z -= Math.abs(v.x) * 0.25; if (v.y > 0.050) v.y = 0.050; });
  s.tube(COAT, [{ p: [-0.090, 2.008, 0.118], rx: 0.0105, rz: 0.010 }, { p: [-0.045, 2.008, 0.153], rx: 0.0115, rz: 0.010 }, { p: [0, 2.008, 0.166], rx: 0.0080, rz: 0.010 }, { p: [0.045, 2.008, 0.153], rx: 0.0115, rz: 0.010 }, { p: [0.090, 2.008, 0.118], rx: 0.0105, rz: 0.010 }], 'head', { seg: 10, color: cDark });
  s.tube(IRON, [{ p: [0, 2.075, 0.150], rx: 0.010, rz: 0.010 }, { p: [0, 2.008, 0.172], rx: 0.010, rz: 0.010 }, { p: [0, 1.930, 0.186], rx: 0.010, rz: 0.010 }, { p: [0, 1.872, 0.172], rx: 0.010, rz: 0.010 }], 'head', { seg: 10 });
  for (const sx of [-1, 1]) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) s.lump(COAT, 'head', [sx * (0.026 + c * 0.017), 1.960 - r * 0.020, 0.1735 - c * 0.0062 + r * 0.001], [0.0044, 0.0044, 0.006], 0, 6, null, cDark);

  // Cracked bronze hall bell suspended over shoulder via strapped iron yoke rod.
  s.tube(IRON, [{ p: [-0.150, 1.30, -0.190], rx: 0.014 }, { p: [-0.165, 1.75, -0.205], rx: 0.014 }, { p: [-0.190, 2.12, -0.190], rx: 0.013 }, { p: [-0.250, 2.235, -0.120], rx: 0.012 }, { p: [-0.330, 2.240, -0.030], rx: 0.011 }, { p: [-0.385, 2.200, 0.030], rx: 0.010 }], 'chest', { seg: 10 });
  for (const y of [1.42, 1.66]) s.tube(COAT, [{ p: [-0.110, y, -0.172], rx: 0.016, rz: 0.010 }, { p: [-0.155, y, -0.222], rx: 0.016, rz: 0.010 }, { p: [-0.205, y, -0.168], rx: 0.016, rz: 0.010 }], 'chest', { seg: 8, color: cHide });
  s.tube(BRONZE, [[2.185, 0.012], [2.165, 0.016], [2.160, 0.036], [2.145, 0.056], [2.090, 0.066], [2.030, 0.078], [1.990, 0.098], [1.972, 0.112], [1.964, 0.112], [1.972, 0.100], [2.030, 0.070], [2.130, 0.050]].map(([y, r]) => ({ p: [-0.392, y, 0.036], rx: r })), 'chest', { seg: 28, flat: true, cap: false });
  s.tube(IRON, [{ p: [-0.392, 2.12, 0.036], rx: 0.006 }, { p: [-0.392, 1.99, 0.036], rx: 0.007 }, { p: [-0.392, 1.965, 0.036], rx: 0.020 }, { p: [-0.392, 1.940, 0.036], rx: 0.012 }], 'chest', { seg: 9 });

  // Tall beaked iron staff of office with bronze butt ferrule.
  const [hx, hy, hz] = at('hand_r'), X = hx + 0.026, Z = hz + 0.006, y0 = hy - 0.085;
  s.tube(IRON, [{ p: [X, y0 - 0.90, Z], rx: 0.010 }, { p: [X, y0 - 0.86, Z], rx: 0.020 }, { p: [X, y0 - 0.70, Z], rx: 0.017 }, { p: [X, y0 + 0.70, Z], rx: 0.017 }, { p: [X, y0 + 0.74, Z], rx: 0.028 }, { p: [X, y0 + 0.78, Z], rx: 0.028 }, { p: [X, y0 + 0.82, Z], rx: 0.018 }, { p: [X, y0 + 1.06, Z], rx: 0.013 }, { p: [X, y0 + 1.22, Z], rx: 0.002 }], 'hand_r', { seg: 12 });
  s.tube(IRON, [{ p: [X, y0 + 0.86, Z - 0.10], rx: 0.030, rz: 0.006 }, { p: [X, y0 + 0.88, Z - 0.02], rx: 0.026, rz: 0.012 }, { p: [X, y0 + 0.88, Z + 0.05], rx: 0.028, rz: 0.012 }, { p: [X, y0 + 0.86, Z + 0.13], rx: 0.026, rz: 0.009 }, { p: [X, y0 + 0.80, Z + 0.21], rx: 0.003, rz: 0.003 }], 'hand_r', { seg: 12 });
  s.tube(BRONZE, [{ p: [X, y0 - 0.90, Z], rx: 0.021 }, { p: [X, y0 - 0.82, Z], rx: 0.024 }, { p: [X, y0 - 0.81, Z], rx: 0.019 }], 'hand_r', { seg: 14 });

  const S = {
    hips: [0, 0, 0], spine: [3, 0, 0], chest: [3, 0, 0], neck: [2, 0, 0], head: [2, 0, 0], at: [0, -0.012, 0], upper_arm_l: [4, 0, 7], forearm_l: [-16, 0, 0], hand_l: [0, 0, 0],
    upper_arm_r: [-14, 0, -9], forearm_r: [-46, 0, 0], hand_r: [58, 0, 9], thigh_l: [-3, 0, 3], shin_l: [7, 0, 0], foot_l: [-4, 0, 0], thigh_r: [-3, 0, -3], shin_r: [7, 0, 0], foot_r: [-4, 0, 0],
  };
  const P = { ...S, spine: [8, 0, 0], chest: [8, 0, 0], neck: [-6, 0, 0], head: [-6, 0, 0], upper_arm_l: [-26, 0, 14], forearm_l: [-52, 0, 0], upper_arm_r: [-30, 0, -14], forearm_r: [-62, 0, 0], hand_r: [58, 0, 10] };
  const back = { ...P, at: [0, -0.04, -0.05], spine: [-6, 30, 0], chest: [-6, 32, 0], neck: [4, -28, 0], head: [2, -30, 0], upper_arm_r: [-138, 0, -34], forearm_r: [-66, 0, 0], hand_r: [34, 0, 0], upper_arm_l: [-70, 0, 6], forearm_l: [-64, 0, 0], thigh_l: [-20, 0, 4], shin_l: [18, 0, 0], thigh_r: [14, 0, -5], shin_r: [16, 0, 0] };
  const through = { ...P, at: [0, -0.10, 0.10], spine: [24, -30, 0], chest: [20, -30, 0], neck: [-14, 26, 0], head: [-10, 26, 0], upper_arm_r: [-64, 0, 34], forearm_r: [-10, 0, 0], hand_r: [66, 0, 0], upper_arm_l: [10, 0, 22], forearm_l: [-40, 0, 0], thigh_l: [-36, 0, 4], shin_l: [34, 0, 0], thigh_r: [22, 0, -5], shin_r: [20, 0, 0] };
  const hit = { ...S, at: [0, -0.02, -0.05], spine: [-8, 8, 4], chest: [-10, 10, 3], neck: [-10, 12, 6], head: [-14, 16, 8], upper_arm_l: [10, 0, 26], forearm_l: [-40, 0, 0] };
  const kneel = { ...S, at: [0, -0.515, 0.02], hips: [4, 0, 3], spine: [18, 0, 3], chest: [16, 0, 0], neck: [16, 0, 0], head: [16, 0, 4], thigh_l: [-88, 0, 7], shin_l: [90, 0, 0], foot_l: [-4, 0, 0], thigh_r: [4, 0, -6], shin_r: [98, 0, 0], foot_r: [46, 0, 0], upper_arm_l: [-34, 0, 8], forearm_l: [-46, 0, 0], upper_arm_r: [-96, 0, -10], forearm_r: [-38, 0, 0], hand_r: [96, 0, 8] };
  const down = { at: [0, -0.935, 0.30], hips: [84, 0, 4], spine: [2, 0, 2], chest: [-2, 0, 3], neck: [-6, 24, 0], head: [-4, 26, 0], upper_arm_l: [-40, 0, 36], forearm_l: [-40, 0, 0], hand_l: [0, 0, 0], upper_arm_r: [-150, 0, -34], forearm_r: [-10, 0, 0], hand_r: [-8, 0, 0], thigh_l: [-10, 0, 9], shin_l: [18, 0, 0], foot_l: [52, 0, 0], thigh_r: [2, 0, -8], shin_r: [10, 0, 0], foot_r: [58, 0, 0] };
  const tilt = (a) => ({ neck: [2, a, 0], head: [0, a * 1.2, 0], chest: [3, a * 0.5, 0] });
  const rh = at('hips');
  const clips = [
    makeClip('warden', rh, 'idle', S, [[0, {}], [1.9, { chest: [5, 0, 0], at: [0.004, -0.018, 0] }], [3.8, { chest: [3, 0, 0], head: [2, 8, 0] }], [5.4, {}]]),
    strideClip('warden', rh, 'walk', S, 1.36, 20, 30, 0.9, 0.9),
    makeClip('warden', rh, 'investigate', S, [[0, {}], [1.2, tilt(24)], [2.6, tilt(26)], [3.8, tilt(-24)], [5.2, tilt(-26)], [6.2, {}]]),
    strideClip('warden', rh, 'chase', P, 0.88, 28, 40, 0.95, 1.1),
    makeClip('warden', rh, 'attack_windup', P, [[0, {}], [0.46, back], [0.78, { ...back, chest: [-8, 36, 0], at: [0, -0.05, -0.07] }]]),
    makeClip('warden', rh, 'attack_strike', P, [[0, back], [0.15, through], [0.55, reel(P, through, 0.94)], [1.15, {}]]),
    makeClip('warden', rh, 'stagger_head', S, [[0, {}], [0.12, hit], [0.5, reel(S, hit, 0.6)], [1.3, {}]]),
    makeClip('warden', rh, 'stagger_leg', S, [[0, {}], [0.4, kneel], [1.7, kneel], [2.4, {}]]),
    makeClip('warden', rh, 'kneel_loop', kneel, [[0, S], [0.45, {}], [1.8, { chest: [20, 0, 0], head: [20, 0, 4] }], [3.2, {}], [4.6, { chest: [19, 0, 0], head: [18, 4, 4] }], [5.2, {}], [6.0, S]]),
    makeClip('warden', rh, 'down_loop', down, [[0, {}], [2, {}]]),
    makeClip('warden', rh, 'death', S, [[0, {}], [0.5, kneel], [1.6, { ...kneel, spine: [26, 0, 4], chest: [24, 0, 0], head: [26, 0, 6] }], [2.2, down], [2.32, { ...down, at: [0, -0.925, 0.30] }], [2.6, down]]),
    makeClip('warden', rh, 'open_door', S, [[0, {}], [0.4, { upper_arm_l: [-84, 0, 2], forearm_l: [-12, 0, 0], hand_l: [30, 0, 0], spine: [8, 0, 0] }], [0.8, { upper_arm_l: [-88, 0, 2], forearm_l: [-6, 0, 0], hand_l: [30, 0, 0], spine: [12, 0, 0], at: [0, -0.02, 0.05] }], [1.2, {}]]),
  ];

  return writeEnemyGLB({
    name: 'wing_warden',
    bones: BONES,
    sculptorBuckets: s.buckets,
    matSpecs: [
      { name: 'wardenCoat', tex: 'coat_vc', metal: 0.0, rough: 0.84, nScale: 0.60, ao: 0.74 },
      { name: 'servantIron', tex: 'blackened_iron', metal: 0.88, rough: 0.44, nScale: 0.85, ao: 0.70 },
      { name: 'wardenBronze', tex: 'bronze', metal: 0.90, rough: 0.36, nScale: 0.80, ao: 0.65 },
    ],
    clips,
  });
}

// ============================================================================
// 8. STRICT DISK VERIFIER (HEADER, 17 BONES, TANGENTS, WEIGHTS, INWARD TRIS)
// ============================================================================

function verifyEnemyGLB(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2 || buf.readUInt32LE(8) !== buf.length) throw new Error(`${filePath}: bad GLB header`);
  const jl = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const binStart = 20 + jl, bl = buf.readUInt32LE(binStart);
  const bin = buf.subarray(binStart + 8, binStart + 8 + bl);
  for (const bv of gltf.bufferViews) if (bv.byteOffset % 4 !== 0 || bv.byteOffset + bv.byteLength > bin.length) throw new Error(`${filePath}: bad bufferView`);

  const readF = (i, d) => { const a = gltf.accessors[i], bv = gltf.bufferViews[a.bufferView], o = []; for (let k = 0; k < a.count * d; k++) o.push(bin.readFloatLE(bv.byteOffset + k * 4)); return o; };
  const readU8 = (i, d) => { const a = gltf.accessors[i], bv = gltf.bufferViews[a.bufferView], o = []; for (let k = 0; k < a.count * d; k++) o.push(bin.readUInt8(bv.byteOffset + k)); return o; };
  const readI = (i) => { const a = gltf.accessors[i], bv = gltf.bufferViews[a.bufferView], o = [], is16 = a.componentType === 5123; for (let k = 0; k < a.count; k++) o.push(is16 ? bin.readUInt16LE(bv.byteOffset + k * 2) : bin.readUInt32LE(bv.byteOffset + k * 4)); return o; };

  let tris = 0, inward = 0, maxOrtho = 0, maxLen = 0, maxWt = 0;
  const boneCount = gltf.skins[0].joints.length;
  for (const mesh of gltf.meshes) for (const pr of mesh.primitives) {
    for (const req of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TANGENT', 'COLOR_0', 'JOINTS_0', 'WEIGHTS_0']) {
      if (pr.attributes[req] === undefined) throw new Error(`${filePath}: missing ${req}`);
    }
    const pos = readF(pr.attributes.POSITION, 3), nrm = readF(pr.attributes.NORMAL, 3), tan = readF(pr.attributes.TANGENT, 4);
    const j = readU8(pr.attributes.JOINTS_0, 4), wt = readF(pr.attributes.WEIGHTS_0, 4), idx = readI(pr.indices);
    const vc = gltf.accessors[pr.attributes.POSITION].count;
    for (let i = 0; i < vc; i++) {
      const tx = tan[i * 4], ty = tan[i * 4 + 1], tz = tan[i * 4 + 2], tw = tan[i * 4 + 3];
      maxLen = Math.max(maxLen, Math.abs(Math.hypot(tx, ty, tz) - 1));
      maxOrtho = Math.max(maxOrtho, Math.abs(tx * nrm[i * 3] + ty * nrm[i * 3 + 1] + tz * nrm[i * 3 + 2]));
      if (tw !== 1 && tw !== -1) throw new Error(`${filePath}: bad tangent w=${tw}`);
      let ws = 0;
      for (let k = 0; k < 4; k++) { if (j[i * 4 + k] >= boneCount) throw new Error(`${filePath}: bad joint`); ws += wt[i * 4 + k]; }
      maxWt = Math.max(maxWt, Math.abs(ws - 1));
    }
    let vol = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
      const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const nx = nrm[a * 3] + nrm[b * 3] + nrm[c * 3], ny = nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1], nz = nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2];
      if (fx * nx + fy * ny + fz * nz < 0) inward++;
      vol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    }
    if (vol <= 0) console.warn(`[WARN] ${filePath}: primitive vol=${vol.toExponential(3)} (check open shells)`);
    tris += idx.length / 3;
  }
  if (inward > 0) throw new Error(`${filePath}: ${inward} inward-wound triangle(s)`);
  if (maxOrtho > 1e-3 || maxLen > 1e-3 || maxWt > 1e-4) throw new Error(`${filePath}: tol fail ortho=${maxOrtho} len=${maxLen} wt=${maxWt}`);
  return { bytes: buf.length, tris, inward, bones: boneCount, mats: gltf.materials.length, clips: gltf.animations.length, maxOrtho, maxLen, maxWt };
}

// ============================================================================
// 9. RUN
// ============================================================================

fs.mkdirSync(OUT_DIR, { recursive: true });
const out = [
  ['wax_servant.glb', buildWaxServantGLB()],
  ['vesper_stalker.glb', buildVesperStalkerGLB()],
  ['wing_warden.glb', buildWingWardenGLB()],
];
let total = 0;
console.log('=== Enemy Rigged GLB Self-Check ===');
for (const [fn, buf] of out) {
  const full = path.join(OUT_DIR, fn);
  fs.writeFileSync(full, buf);
  const v = verifyEnemyGLB(full);
  total += v.bytes;
  console.log(`${fn.padEnd(20)} ${String(v.bytes).padStart(7)} B (${(v.bytes / 1024).toFixed(1).padStart(6)} KB) | ${String(v.tris).padStart(5)} tris | inward=${v.inward} | bones=${v.bones} | mats=${v.mats} | clips=${v.clips} | ortho=${v.maxOrtho.toExponential(1)} len=${v.maxLen.toExponential(1)} wt=${v.maxWt.toExponential(1)}`);
}
console.log(`Total 3 enemy GLBs: ${total} B (${(total / 1024).toFixed(1)} KB = ${(total / (1024 * 1024)).toFixed(2)} MB)`);
