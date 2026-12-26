#!/usr/bin/env node
/**
 * Zero-dependency binary glTF 2.0 (.glb) PoC fixture generator for Prompt 2.
 * Produces:
 *   1. candlelight_test_01/assets/models/props/obj_09_leaping_hare.glb
 *   2. candlelight_test_01/assets/models/viewmodel/test_skinned_hand.glb
 *
 * Includes: smooth normals, UVs, Gram-Schmidt orthonormalized MikkTSpace-compatible
 * VEC4 TANGENT attributes (handedness w = ±1), embedded procedural PNG PBR/ORM
 * maps (R=AO, G=Roughness, B=Metalness), 4-byte aligned BIN chunks, skinning
 * weights/inverseBindMatrices, animation clip, and strict post-write self-check.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_HARE = path.join(ROOT, 'assets/models/props/obj_09_leaping_hare.glb');
const OUT_HAND = path.join(ROOT, 'assets/models/viewmodel/test_skinned_hand.glb');

// ============================================================================
// 1. ZERO-DEPENDENCY PNG ENCODER + DETERMINISTIC NOISE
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
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0; // filter: None
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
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
    const xi = ((Math.floor(x) % grid) + grid) % grid;
    const yi = ((Math.floor(y) % grid) + grid) % grid;
    const x1 = (xi + 1) % grid;
    const y1 = (yi + 1) % grid;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    return lerp(
      lerp(g[yi * grid + xi], g[yi * grid + x1], u),
      lerp(g[y1 * grid + xi], g[y1 * grid + x1], u),
      v,
    );
  };
}

function makeNormalPNG(size, heights, strength) {
  const buf = Buffer.alloc(size * size * 4);
  const hAt = (x, y) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      // OpenGL tangent-space normal (+Y up)
      const i = (y * size + x) * 4;
      buf[i] = Math.round(clamp((-dx * inv * 0.5 + 0.5) * 255, 0, 255));
      buf[i + 1] = Math.round(clamp((dy * inv * 0.5 + 0.5) * 255, 0, 255));
      buf[i + 2] = Math.round(clamp((inv * 0.5 + 0.5) * 255, 0, 255));
      buf[i + 3] = 255;
    }
  }
  return encodePNG(size, size, buf);
}

function generatePBRTextures(kind, size = 64) {
  const alb = Buffer.alloc(size * size * 4);
  const orm = Buffer.alloc(size * size * 4); // R=AO, G=Roughness, B=Metalness
  const h = new Float32Array(size * size);
  const n1 = makeNoise2D(kind === 'bronze' ? 11 : kind === 'limestone' ? 23 : 37, 8);
  const n2 = makeNoise2D(kind === 'bronze' ? 41 : kind === 'limestone' ? 53 : 67, 16);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      const lo = n1(u * 8, v * 8);
      const hi = n2(u * 16, v * 16);
      const g = lo * 0.65 + hi * 0.35;

      if (kind === 'bronze') {
        const patina = clamp((0.52 - g) * 2.2, 0, 1);
        const brush = Math.sin(v * Math.PI * 24 + lo * 2.0) * 0.05;
        alb[i] = Math.round(clamp(lerp(132, 62, patina) + brush * 120, 0, 255));
        alb[i + 1] = Math.round(clamp(lerp(100, 74, patina) + brush * 100, 0, 255));
        alb[i + 2] = Math.round(clamp(lerp(60, 52, patina) + brush * 60, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(lerp(245, 195, patina), 0, 255));      // AO
        orm[i + 1] = Math.round(clamp(lerp(215, 255, patina), 0, 255));  // Roughness mult (~1.0 -> factor 0.34)
        orm[i + 2] = 255;                                                 // Metalness mult (1.0 -> factor 0.88)
        h[y * size + x] = 0.5 + (g - 0.5) * 0.35 + brush;
      } else if (kind === 'limestone') {
        const mortar = Math.abs(((v * 4) % 1) - 0.5) > 0.47 ? 0.35 : 0;
        const lum = 0.78 + (g - 0.5) * 0.16 - mortar * 0.25;
        alb[i] = Math.round(clamp(lum * 228, 0, 255));
        alb[i + 1] = Math.round(clamp(lum * 212, 0, 255));
        alb[i + 2] = Math.round(clamp(lum * 184, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(235 - mortar * 90 - (1 - g) * 28, 0, 255)); // AO
        orm[i + 1] = Math.round(clamp(230 + (1 - g) * 25, 0, 255));           // Roughness mult (factor 0.78)
        orm[i + 2] = 0;                                                        // Strictly dielectric!
        h[y * size + x] = 0.5 + (g - 0.5) * 0.45 - mortar * 0.45;
      } else {
        // calfskin_riding_glove
        const pebble = Math.sin(u * Math.PI * 18 + lo * 4) * Math.sin(v * Math.PI * 18 + hi * 4);
        const stitch = Math.abs(v - 0.22) < 0.025 && ((x >> 1) % 2 === 0) ? 1 : 0;
        const base = 0.65 + (g - 0.5) * 0.22 + pebble * 0.08 + stitch * 0.28;
        alb[i] = Math.round(clamp(base * 92, 0, 255));
        alb[i + 1] = Math.round(clamp(base * 58, 0, 255));
        alb[i + 2] = Math.round(clamp(base * 40, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(232 + pebble * 18 - (1 - g) * 24, 0, 255)); // AO
        orm[i + 1] = Math.round(clamp(225 + (1 - g) * 30 - stitch * 35, 0, 255)); // Roughness mult (factor 0.46)
        orm[i + 2] = 0;                                                        // Strictly dielectric!
        h[y * size + x] = 0.5 + pebble * 0.25 + (g - 0.5) * 0.2 + stitch * 0.3;
      }
    }
  }

  return {
    baseColorPNG: encodePNG(size, size, alb),
    ormPNG: encodePNG(size, size, orm),
    normalPNG: makeNormalPNG(size, h, kind === 'limestone' ? 3.2 : kind === 'calfskin' ? 2.6 : 1.8),
  };
}

// ============================================================================
// 2. GEOMETRY BUILDER + MIKKTSPACE-COMPATIBLE VEC4 TANGENT SOLVER
// ============================================================================

class MeshBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
    this.joints = [];
    this.weights = [];
    this.hasSkin = false;
  }

  get vertexCount() {
    return this.positions.length / 3;
  }

  addVertex(px, py, pz, nx, ny, nz, u, v, j = null, w = null) {
    const idx = this.vertexCount;
    this.positions.push(px, py, pz);
    const nl = Math.hypot(nx, ny, nz) || 1;
    this.normals.push(nx / nl, ny / nl, nz / nl);
    this.uvs.push(u, v);
    if (j && w) {
      this.hasSkin = true;
      const ws = w[0] + w[1] + w[2] + w[3] || 1;
      this.joints.push(j[0], j[1], j[2], j[3]);
      this.weights.push(w[0] / ws, w[1] / ws, w[2] / ws, w[3] / ws);
    }
    return idx;
  }

  addTri(a, b, c) {
    this.indices.push(a, b, c);
  }

  /** Lathe surface around Y with optional sinusoidal fluting r(theta, y). */
  addLathe(profile, segments, fluteCount = 0, fluteDepth = 0, fluteYRange = [0, 1], uvScaleV = 1.0) {
    const base = this.vertexCount;
    const rows = profile.length;
    const y0 = profile[0][1];
    const y1 = profile[rows - 1][1];
    const ySpan = Math.max(1e-5, y1 - y0);

    for (let r = 0; r < rows; r++) {
      const [radBase, y] = profile[r];
      const prev = profile[Math.max(0, r - 1)];
      const next = profile[Math.min(rows - 1, r + 1)];
      const dr = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dr, dy) || 1;
      const nyBase = -dr / len;
      const nrBase = dy / len;
      const fluteMask = (y >= fluteYRange[0] && y <= fluteYRange[1])
        ? Math.sin(clamp((y - fluteYRange[0]) / Math.max(1e-4, fluteYRange[1] - fluteYRange[0]), 0, 1) * Math.PI)
        : 0;
      const vCoord = ((y - y0) / ySpan) * uvScaleV;

      for (let s = 0; s <= segments; s++) {
        const u = s / segments;
        const theta = u * Math.PI * 2;
        const flute = fluteCount > 0 ? Math.cos(theta * fluteCount) * fluteDepth * fluteMask : 0;
        const rad = Math.max(0.0008, radBase + flute);
        const cx = Math.cos(theta);
        const sz = Math.sin(theta);
        // Include tangential normal perturbation for crisp flute highlights
        const dfdt = fluteCount > 0 ? -Math.sin(theta * fluteCount) * fluteCount * fluteDepth * fluteMask : 0;
        const tx = -sz * rad + cx * dfdt;
        const tz = cx * rad + sz * dfdt;
        // Outward normal perpendicular to tangent (tx, 0, tz) and slope vector
        const nxRad = cx * nrBase - (dfdt / rad) * (-sz) * 0.7;
        const nzRad = sz * nrBase - (dfdt / rad) * cx * 0.7;
        const nTestDot = nxRad * tx + nzRad * tz;
        void nTestDot;
        this.addVertex(cx * rad, y, sz * rad, nxRad, nyBase, nzRad, u * 2.0, vCoord);
      }
    }

    const stride = segments + 1;
    for (let r = 0; r < rows - 1; r++) {
      for (let s = 0; s < segments; s++) {
        const a = base + r * stride + s;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        this.addTri(a, c, b);
        this.addTri(b, c, d);
      }
    }
  }

  /** Chamfered square prism (real beveled corners/edges, clean box-projected UVs). */
  addBeveledBox(w, h, d, yBottom, bevel = 0.012, skinFn = null) {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const b = Math.min(bevel, hw * 0.25, h * 0.25, hd * 0.25);
    const y0 = yBottom;
    const y1 = yBottom + b;
    const y2 = yBottom + h - b;
    const y3 = yBottom + h;

    // Build 4-ring beveled rectangle profile from bottom cap to top cap
    const levels = [
      { y: y0, s: 1.0 - b / Math.max(hw, hd) },
      { y: y1, s: 1.0 },
      { y: y2, s: 1.0 },
      { y: y3, s: 1.0 - b / Math.max(hw, hd) },
    ];
    const mkCorners = (scale) => {
      const rx = hw * scale;
      const rz = hd * scale;
      const cr = b * 0.9;
      return [
        [rx - cr, rz], [rx, rz - cr],
        [rx, -rz + cr], [rx - cr, -rz],
        [-rx + cr, -rz], [-rx, -rz + cr],
        [-rx, rz - cr], [-rx + cr, rz],
      ];
    };
    const base = this.vertexCount;
    const ringCount = 8;
    for (let li = 0; li < levels.length; li++) {
      const lv = levels[li];
      const pts = mkCorners(lv.s);
      const ny = li === 0 ? -0.65 : li === levels.length - 1 ? 0.65 : 0.0;
      const v = (lv.y - y0) / Math.max(1e-4, h);
      for (let k = 0; k <= ringCount; k++) {
        const [px, pz] = pts[k % ringCount];
        const sw = skinFn ? skinFn(px, lv.y, pz) : null;
        this.addVertex(
          px, lv.y, pz,
          px / hw, ny, pz / hd,
          k / ringCount * 2.0, v,
          sw ? sw.j : null, sw ? sw.w : null,
        );
      }
    }
    const stride = ringCount + 1;
    for (let li = 0; li < levels.length - 1; li++) {
      for (let k = 0; k < ringCount; k++) {
        const a = base + li * stride + k;
        const bIdx = a + 1;
        const c = a + stride;
        const dIdx = c + 1;
        this.addTri(a, bIdx, c);
        this.addTri(bIdx, dIdx, c);
      }
    }
    // Bottom & top caps (outward facing)
    const botPts = mkCorners(levels[0].s);
    const botSw = skinFn ? skinFn(0, y0, 0) : null;
    const botCenter = this.addVertex(0, y0, 0, 0, -1, 0, 0.5, 0.5, botSw?.j || null, botSw?.w || null);
    const botRing = [];
    for (let k = 0; k < ringCount; k++) {
      const [px, pz] = botPts[k];
      const sw = skinFn ? skinFn(px, y0, pz) : null;
      botRing.push(this.addVertex(px, y0, pz, 0, -1, 0, px / w + 0.5, pz / d + 0.5, sw?.j || null, sw?.w || null));
    }
    for (let k = 0; k < ringCount; k++) this.addTri(botCenter, botRing[(k + 1) % ringCount], botRing[k]);

    const topPts = mkCorners(levels[3].s);
    const topSw = skinFn ? skinFn(0, y3, 0) : null;
    const topCenter = this.addVertex(0, y3, 0, 0, 1, 0, 0.5, 0.5, topSw?.j || null, topSw?.w || null);
    const topRing = [];
    for (let k = 0; k < ringCount; k++) {
      const [px, pz] = topPts[k];
      const sw = skinFn ? skinFn(px, y3, pz) : null;
      topRing.push(this.addVertex(px, y3, pz, 0, 1, 0, px / w + 0.5, pz / d + 0.5, sw?.j || null, sw?.w || null));
    }
    for (let k = 0; k < ringCount; k++) this.addTri(topCenter, topRing[k], topRing[(k + 1) % ringCount]);
  }

  /** Lofted smooth organic tube along 3D stations {p:[x,y,z], rx, rz}. */
  addTube(stations, segs = 12, skinFn = null) {
    const base = this.vertexCount;
    const refUp = [0, 1, 0];
    const refSide = [1, 0, 0];

    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (v) => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    const cross = (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];

    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      const pPrev = stations[Math.max(0, i - 1)].p;
      const pNext = stations[Math.min(stations.length - 1, i + 1)].p;
      const tan = norm(sub(pNext, pPrev));
      const useRef = Math.abs(tan[1]) > 0.88 ? refSide : refUp;
      const side = norm(cross(useRef, tan));
      const up = norm(cross(tan, side));
      const vCoord = i / Math.max(1, stations.length - 1);

      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const a = u * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = st.p[0] + side[0] * ca * st.rx + up[0] * sa * st.rz;
        const py = st.p[1] + side[1] * ca * st.rx + up[1] * sa * st.rz;
        const pz = st.p[2] + side[2] * ca * st.rx + up[2] * sa * st.rz;
        const nx = side[0] * ca / Math.max(0.002, st.rx) + up[0] * sa / Math.max(0.002, st.rz);
        const ny = side[1] * ca / Math.max(0.002, st.rx) + up[1] * sa / Math.max(0.002, st.rz);
        const nz = side[2] * ca / Math.max(0.002, st.rx) + up[2] * sa / Math.max(0.002, st.rz);
        const sw = skinFn ? skinFn(px, py, pz) : null;
        this.addVertex(px, py, pz, nx, ny, nz, u, vCoord, sw?.j || null, sw?.w || null);
      }
    }

    const stride = segs + 1;
    for (let i = 0; i < stations.length - 1; i++) {
      for (let s = 0; s < segs; s++) {
        const a = base + i * stride + s;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        this.addTri(a, b, c);
        this.addTri(b, d, c);
      }
    }

    // Close start and end caps smoothly
    const capEnd = (stIdx, flip) => {
      const st = stations[stIdx];
      const pOther = stations[stIdx === 0 ? 1 : stIdx - 1].p;
      const n = norm(sub(st.p, pOther));
      const sw = skinFn ? skinFn(st.p[0], st.p[1], st.p[2]) : null;
      const ci = this.addVertex(st.p[0], st.p[1], st.p[2], n[0], n[1], n[2], 0.5, 0.5, sw?.j || null, sw?.w || null);
      const ringStart = base + stIdx * stride;
      for (let s = 0; s < segs; s++) {
        if (flip) this.addTri(ci, ringStart + s, ringStart + s + 1);
        else this.addTri(ci, ringStart + s + 1, ringStart + s);
      }
    };
    capEnd(0, false);
    capEnd(stations.length - 1, true);
  }

  /** Compute Gram-Schmidt orthonormalized MikkTSpace-compatible VEC4 TANGENTs. */
  finalize() {
    const vc = this.vertexCount;
    const positions = new Float32Array(this.positions);
    const normals = new Float32Array(this.normals);
    const uvs = new Float32Array(this.uvs);
    const indices = vc <= 65535 ? new Uint16Array(this.indices) : new Uint32Array(this.indices);

    const tan1 = new Float32Array(vc * 3);
    const tan2 = new Float32Array(vc * 3);

    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i];
      const i1 = indices[i + 1];
      const i2 = indices[i + 2];

      const x1 = positions[i1 * 3] - positions[i0 * 3];
      const y1 = positions[i1 * 3 + 1] - positions[i0 * 3 + 1];
      const z1 = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
      const x2 = positions[i2 * 3] - positions[i0 * 3];
      const y2 = positions[i2 * 3 + 1] - positions[i0 * 3 + 1];
      const z2 = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];

      const s1 = uvs[i1 * 2] - uvs[i0 * 2];
      const t1 = uvs[i1 * 2 + 1] - uvs[i0 * 2 + 1];
      const s2 = uvs[i2 * 2] - uvs[i0 * 2];
      const t2 = uvs[i2 * 2 + 1] - uvs[i0 * 2 + 1];

      const denom = s1 * t2 - s2 * t1;
      if (Math.abs(denom) < 1e-8) continue;
      const r = 1.0 / denom;

      const sdx = (t2 * x1 - t1 * x2) * r;
      const sdy = (t2 * y1 - t1 * y2) * r;
      const sdz = (t2 * z1 - t1 * z2) * r;
      const tdx = (s1 * x2 - s2 * x1) * r;
      const tdy = (s1 * y2 - s2 * y1) * r;
      const tdz = (s1 * z2 - s2 * z1) * r;

      for (const idx of [i0, i1, i2]) {
        tan1[idx * 3] += sdx;
        tan1[idx * 3 + 1] += sdy;
        tan1[idx * 3 + 2] += sdz;
        tan2[idx * 3] += tdx;
        tan2[idx * 3 + 1] += tdy;
        tan2[idx * 3 + 2] += tdz;
      }
    }

    const tangents = new Float32Array(vc * 4);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];

    for (let i = 0; i < vc; i++) {
      const px = positions[i * 3];
      const py = positions[i * 3 + 1];
      const pz = positions[i * 3 + 2];
      if (px < min[0]) min[0] = px;
      if (py < min[1]) min[1] = py;
      if (pz < min[2]) min[2] = pz;
      if (px > max[0]) max[0] = px;
      if (py > max[1]) max[1] = py;
      if (pz > max[2]) max[2] = pz;

      const nx = normals[i * 3];
      const ny = normals[i * 3 + 1];
      const nz = normals[i * 3 + 2];
      let tx = tan1[i * 3];
      let ty = tan1[i * 3 + 1];
      let tz = tan1[i * 3 + 2];

      // Gram-Schmidt orthonormalize against N; fallback for cap poles/degenerate UVs
      const dotNT = nx * tx + ny * ty + nz * tz;
      tx -= nx * dotNT;
      ty -= ny * dotNT;
      tz -= nz * dotNT;
      let tLen = Math.hypot(tx, ty, tz);
      if (tLen < 1e-6) {
        const ax = Math.abs(ny) < 0.9 ? 0 : 1;
        const ay = Math.abs(ny) < 0.9 ? 1 : 0;
        const az = 0;
        // cross(ref, N)
        tx = ay * nz - az * ny;
        ty = az * nx - ax * nz;
        tz = ax * ny - ay * nx;
        tLen = Math.hypot(tx, ty, tz) || 1;
      }
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      // Handedness w = sign(dot(cross(N, T), B_uv))
      const cx = ny * tz - nz * ty;
      const cy = nz * tx - nx * tz;
      const cz = nx * ty - ny * tx;
      const dotCB = cx * tan2[i * 3] + cy * tan2[i * 3 + 1] + cz * tan2[i * 3 + 2];

      tangents[i * 4] = tx;
      tangents[i * 4 + 1] = ty;
      tangents[i * 4 + 2] = tz;
      tangents[i * 4 + 3] = dotCB < 0 ? -1.0 : 1.0;
    }

    return {
      positions,
      normals,
      uvs,
      tangents,
      indices,
      indexComponentType: indices instanceof Uint16Array ? 5123 : 5125,
      joints: this.hasSkin ? new Uint16Array(this.joints) : null,
      weights: this.hasSkin ? new Float32Array(this.weights) : null,
      min,
      max,
      vertexCount: vc,
      triCount: indices.length / 3,
    };
  }
}

// ============================================================================
// 3. GLB BINARY WRITER
// ============================================================================

class GLBWriter {
  constructor() {
    this.chunks = [];
    this.byteLength = 0;
    this.bufferViews = [];
    this.accessors = [];
    this.images = [];
    this.textures = [];
    this.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  }

  _append(buf, target = undefined) {
    const pad = (4 - (this.byteLength % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(Buffer.alloc(pad));
      this.byteLength += pad;
    }
    const offset = this.byteLength;
    this.chunks.push(buf);
    this.byteLength += buf.length;
    const bv = { buffer: 0, byteOffset: offset, byteLength: buf.length };
    if (target !== undefined) bv.target = target;
    const idx = this.bufferViews.length;
    this.bufferViews.push(bv);
    return idx;
  }

  addAccessor(typedArray, componentType, type, count, target = undefined, min = null, max = null) {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const bvIdx = this._append(raw, target);
    const acc = { bufferView: bvIdx, componentType, count, type };
    if (min) acc.min = min;
    if (max) acc.max = max;
    const idx = this.accessors.length;
    this.accessors.push(acc);
    return idx;
  }

  addPNGTexture(pngBuf, name) {
    const bvIdx = this._append(pngBuf);
    const imgIdx = this.images.length;
    this.images.push({ bufferView: bvIdx, mimeType: 'image/png', name });
    const texIdx = this.textures.length;
    this.textures.push({ sampler: 0, source: imgIdx, name });
    return texIdx;
  }

  build(gltfDoc) {
    const binPad = (4 - (this.byteLength % 4)) % 4;
    if (binPad > 0) {
      this.chunks.push(Buffer.alloc(binPad));
      this.byteLength += binPad;
    }
    const binBuf = Buffer.concat(this.chunks);

    gltfDoc.asset = { version: '2.0', generator: 'candlelight-manor/generate_poc_glbs.mjs' };
    gltfDoc.buffers = [{ byteLength: binBuf.length }];
    gltfDoc.bufferViews = this.bufferViews;
    gltfDoc.accessors = this.accessors;
    if (this.images.length) {
      gltfDoc.samplers = this.samplers;
      gltfDoc.images = this.images;
      gltfDoc.textures = this.textures;
    }

    let jsonBuf = Buffer.from(JSON.stringify(gltfDoc), 'utf8');
    const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
    if (jsonPad > 0) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

    const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0); // 'glTF'
    header.writeUInt32LE(2, 4);          // version 2
    header.writeUInt32LE(totalLen, 8);

    const jHead = Buffer.alloc(8);
    jHead.writeUInt32LE(jsonBuf.length, 0);
    jHead.writeUInt32LE(0x4e4f534a, 4);  // 'JSON'

    const bHead = Buffer.alloc(8);
    bHead.writeUInt32LE(binBuf.length, 0);
    bHead.writeUInt32LE(0x004e4942, 4);  // 'BIN\0'

    return Buffer.concat([header, jHead, jsonBuf, bHead, binBuf]);
  }
}

// ============================================================================
// 4. FIXTURE 1: obj_09_leaping_hare.glb (~0.42 x 0.42 x 1.54 m)
// ============================================================================

function buildLeapingHareGLB() {
  const ped = new MeshBuilder();
  // Stepped beveled square plinth base (0.42 x 0.42 m, y = 0.00..0.11 m)
  ped.addBeveledBox(0.42, 0.065, 0.42, 0.0, 0.012);
  ped.addBeveledBox(0.36, 0.048, 0.36, 0.062, 0.012);

  // 16-flute classical limestone column shaft with subtle entasis (y = 0.10..0.92 m)
  const colProfile = [
    [0.168, 0.102], [0.172, 0.125], [0.145, 0.155], [0.132, 0.185],
    [0.134, 0.28], [0.131, 0.44], [0.124, 0.62], [0.118, 0.78],
    [0.122, 0.82], [0.146, 0.855], [0.162, 0.89], [0.158, 0.915],
  ];
  ped.addLathe(colProfile, 48, 16, 0.0095, [0.19, 0.79], 2.2);

  // Stepped beveled abacus cap tablet (0.38 x 0.38 m, y = 0.91..1.02 m)
  ped.addBeveledBox(0.35, 0.045, 0.35, 0.912, 0.010);
  ped.addBeveledBox(0.38, 0.065, 0.38, 0.955, 0.012);

  // Sculpted bronze leaping hare (y = 1.018..1.540 m)
  const hare = new MeshBuilder();
  // Oval bronze base plate seated flush on limestone cap
  hare.addLathe([
    [0.142, 1.016], [0.145, 1.028], [0.132, 1.042], [0.004, 1.046],
  ], 32);

  // Decorative wave/tussock crest pushing off under rear paws
  hare.addTube([
    { p: [0.0, 1.032, -0.095], rx: 0.055, rz: 0.025 },
    { p: [0.0, 1.085, -0.075], rx: 0.046, rz: 0.040 },
    { p: [0.0, 1.135, -0.048], rx: 0.032, rz: 0.028 },
  ], 10);

  // Core muscular torso leaping dynamically forward (+Z) and upward (+Y)
  hare.addTube([
    { p: [0.0, 1.160, -0.115], rx: 0.032, rz: 0.034 }, // rump base
    { p: [0.0, 1.185, -0.072], rx: 0.062, rz: 0.068 }, // muscular haunches
    { p: [0.0, 1.242, -0.005], rx: 0.048, rz: 0.054 }, // narrow tucked waist
    { p: [0.0, 1.305, 0.060],  rx: 0.056, rz: 0.062 }, // broad ribcage
    { p: [0.0, 1.348, 0.115],  rx: 0.036, rz: 0.040 }, // neck base
    { p: [0.0, 1.392, 0.145],  rx: 0.030, rz: 0.034 }, // upper neck
    { p: [0.0, 1.426, 0.168],  rx: 0.036, rz: 0.038 }, // cranium
    { p: [0.0, 1.420, 0.205],  rx: 0.022, rz: 0.024 }, // muzzle / nose
  ], 14);

  // Short fluffy scut tail
  hare.addTube([
    { p: [0.0, 1.175, -0.125], rx: 0.026, rz: 0.024 },
    { p: [0.0, 1.196, -0.158], rx: 0.028, rz: 0.026 },
    { p: [0.0, 1.210, -0.178], rx: 0.012, rz: 0.012 },
  ], 10);

  // Swept-back iconic long hare ears reaching y = 1.54 m exact
  for (const s of [-1, 1]) {
    hare.addTube([
      { p: [s * 0.019, 1.448, 0.158], rx: 0.012, rz: 0.016 },
      { p: [s * 0.027, 1.495, 0.124], rx: 0.014, rz: 0.019 },
      { p: [s * 0.031, 1.530, 0.088], rx: 0.009, rz: 0.013 },
      { p: [s * 0.032, 1.540, 0.072], rx: 0.003, rz: 0.005 },
    ], 10);
  }

  // Extended leaping forelegs reaching forward
  for (const s of [-1, 1]) {
    hare.addTube([
      { p: [s * 0.042, 1.298, 0.068], rx: 0.024, rz: 0.026 },
      { p: [s * 0.046, 1.270, 0.122], rx: 0.017, rz: 0.018 },
      { p: [s * 0.042, 1.258, 0.180], rx: 0.013, rz: 0.013 },
      { p: [s * 0.040, 1.244, 0.206], rx: 0.014, rz: 0.010 },
    ], 8);
  }

  // Powerful hind legs pushing downward/back off tussock
  for (const s of [-1, 1]) {
    hare.addTube([
      { p: [s * 0.056, 1.190, -0.068], rx: 0.034, rz: 0.044 },
      { p: [s * 0.058, 1.125, -0.082], rx: 0.022, rz: 0.026 },
      { p: [s * 0.048, 1.072, -0.058], rx: 0.016, rz: 0.018 },
      { p: [s * 0.044, 1.044, -0.022], rx: 0.016, rz: 0.012 },
    ], 8);
  }

  const pedData = ped.finalize();
  const hareData = hare.finalize();

  const stoneTex = generatePBRTextures('limestone', 64);
  const bronzeTex = generatePBRTextures('bronze', 64);

  const w = new GLBWriter();
  const stoneAlb = w.addPNGTexture(stoneTex.baseColorPNG, 'limestone_albedo');
  const stoneORM = w.addPNGTexture(stoneTex.ormPNG, 'limestone_orm');
  const stoneNrm = w.addPNGTexture(stoneTex.normalPNG, 'limestone_normal');
  const bronzeAlb = w.addPNGTexture(bronzeTex.baseColorPNG, 'bronze_albedo');
  const bronzeORM = w.addPNGTexture(bronzeTex.ormPNG, 'bronze_orm');
  const bronzeNrm = w.addPNGTexture(bronzeTex.normalPNG, 'bronze_normal');

  const pushPrim = (geo, material) => ({
    attributes: {
      POSITION: w.addAccessor(geo.positions, 5126, 'VEC3', geo.vertexCount, 34962, geo.min, geo.max),
      NORMAL: w.addAccessor(geo.normals, 5126, 'VEC3', geo.vertexCount, 34962),
      TEXCOORD_0: w.addAccessor(geo.uvs, 5126, 'VEC2', geo.vertexCount, 34962),
      TANGENT: w.addAccessor(geo.tangents, 5126, 'VEC4', geo.vertexCount, 34962),
    },
    indices: w.addAccessor(geo.indices, geo.indexComponentType, 'SCALAR', geo.indices.length, 34963),
    material,
    mode: 4,
  });

  const gltf = {
    scene: 0,
    scenes: [{ name: 'OBJ_09_Scene', nodes: [0] }],
    nodes: [{
      name: 'OBJ_09_Leaping_Hare',
      mesh: 0,
      extras: { propId: 'OBJ_09', floorMaterial: 'stone', tier: 'hero_prop' },
    }],
    materials: [
      {
        name: 'carved_limestone_ashlar',
        pbrMetallicRoughness: {
          baseColorTexture: { index: stoneAlb },
          metallicRoughnessTexture: { index: stoneORM },
          metallicFactor: 0.0,
          roughnessFactor: 0.78,
        },
        normalTexture: { index: stoneNrm, scale: 0.85 },
        occlusionTexture: { index: stoneORM, strength: 0.65 },
      },
      {
        name: 'patinated_dark_bronze',
        pbrMetallicRoughness: {
          baseColorTexture: { index: bronzeAlb },
          metallicRoughnessTexture: { index: bronzeORM },
          metallicFactor: 0.88,
          roughnessFactor: 0.34,
        },
        normalTexture: { index: bronzeNrm, scale: 0.75 },
        occlusionTexture: { index: bronzeORM, strength: 0.60 },
      },
    ],
    meshes: [{
      name: 'OBJ_09_Leaping_Hare_Mesh',
      primitives: [pushPrim(pedData, 0), pushPrim(hareData, 1)],
    }],
    extras: { propId: 'OBJ_09', floorMaterial: 'stone' },
  };

  return {
    buf: w.build(gltf),
    stats: {
      tris: pedData.triCount + hareData.triCount,
      bones: 0,
      minY: Math.min(pedData.min[1], hareData.min[1]),
      maxY: Math.max(pedData.max[1], hareData.max[1]),
      minX: Math.min(pedData.min[0], hareData.min[0]),
      maxX: Math.max(pedData.max[0], hareData.max[0]),
      minZ: Math.min(pedData.min[2], hareData.min[2]),
      maxZ: Math.max(pedData.max[2], hareData.max[2]),
    },
  };
}

// ============================================================================
// 5. FIXTURE 2: test_skinned_hand.glb (2-bone SkinnedMesh + fp_test_idle)
// ============================================================================

function buildSkinnedHandGLB() {
  const m = new MeshBuilder();

  // Smooth wrist transition weights: bone 0 (forearm) -> bone 1 (hand) across y in [0.19, 0.29]
  const wristSkin = (_x, y, _z) => {
    const t = clamp((y - 0.19) / 0.10, 0, 1);
    const s = t * t * (3 - 2 * t);
    return { j: [0, 1, 0, 0], w: [1 - s, s, 0, 0] };
  };

  // Forearm sleeve -> cuffed wrist -> gloved palm
  m.addTube([
    { p: [0, 0.00, 0], rx: 0.044, rz: 0.038 },
    { p: [0, 0.10, 0], rx: 0.040, rz: 0.035 },
    { p: [0, 0.20, 0], rx: 0.037, rz: 0.031 }, // cuff lip
    { p: [0, 0.24, 0], rx: 0.033, rz: 0.025 }, // wrist pivot (bone_hand origin!)
    { p: [0, 0.29, 0], rx: 0.044, rz: 0.019 }, // palm base
    { p: [0, 0.35, 0], rx: 0.047, rz: 0.018 }, // knuckles
    { p: [0, 0.365, 0], rx: 0.038, rz: 0.014 },
  ], 16, wristSkin);

  // Sculpted beveled cuff ring sitting at forearm/wrist seam
  m.addBeveledBox(0.088, 0.026, 0.072, 0.195, 0.006, wristSkin);

  // 4 articulated gloved fingers (100% bound to bone_hand = 1)
  const handOnly = () => ({ j: [1, 0, 0, 0], w: [1, 0, 0, 0] });
  const fingers = [
    { x: -0.031, len: 0.080, r: 0.0095 },
    { x: -0.010, len: 0.090, r: 0.0100 },
    { x:  0.011, len: 0.085, r: 0.0096 },
    { x:  0.031, len: 0.068, r: 0.0086 },
  ];
  for (const f of fingers) {
    m.addTube([
      { p: [f.x, 0.345, 0.000], rx: f.r * 1.10, rz: f.r * 1.05 },
      { p: [f.x, 0.345 + f.len * 0.55, 0.008], rx: f.r, rz: f.r },
      { p: [f.x, 0.345 + f.len, 0.022], rx: f.r * 0.72, rz: f.r * 0.72 },
    ], 8, handOnly);
  }

  // Gloved thumb
  m.addTube([
    { p: [-0.040, 0.275, 0.006], rx: 0.014, rz: 0.013 },
    { p: [-0.064, 0.305, 0.018], rx: 0.012, rz: 0.011 },
    { p: [-0.068, 0.338, 0.028], rx: 0.009, rz: 0.009 },
  ], 8, handOnly);

  const geo = m.finalize();
  const leatherTex = generatePBRTextures('calfskin', 64);

  const w = new GLBWriter();
  const albIdx = w.addPNGTexture(leatherTex.baseColorPNG, 'calfskin_albedo');
  const ormIdx = w.addPNGTexture(leatherTex.ormPNG, 'calfskin_orm');
  const nrmIdx = w.addPNGTexture(leatherTex.normalPNG, 'calfskin_normal');

  // Column-major inverseBindMatrices for [bone_forearm @ (0,0,0), bone_hand @ (0,0.24,0)]
  const ibm = new Float32Array([
    1, 0, 0, 0,   0, 1, 0, 0,   0, 0, 1, 0,   0, 0, 0, 1,
    1, 0, 0, 0,   0, 1, 0, 0,   0, 0, 1, 0,   0, -0.24, 0, 1,
  ]);

  // Smooth 1.0 s wrist idle animation (21 keyframes, periodic loop)
  const keyCount = 21;
  const times = new Float32Array(keyCount);
  const quats = new Float32Array(keyCount * 4);
  for (let i = 0; i < keyCount; i++) {
    const t = i / (keyCount - 1);
    times[i] = t;
    const rx = Math.sin(t * Math.PI * 2) * (10 * Math.PI / 180);
    const rz = Math.sin(t * Math.PI * 2 + 0.6) * (4 * Math.PI / 180) - Math.sin(0.6) * (4 * Math.PI / 180);
    const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
    const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
    // q = qx * qz
    const qx = sx * cz;
    const qy = -sx * sz;
    const qz = cx * sz;
    const qw = cx * cz;
    const qLen = Math.hypot(qx, qy, qz, qw) || 1;
    quats[i * 4] = qx / qLen;
    quats[i * 4 + 1] = qy / qLen;
    quats[i * 4 + 2] = qz / qLen;
    quats[i * 4 + 3] = qw / qLen;
  }

  const ibmAcc = w.addAccessor(ibm, 5126, 'MAT4', 2);
  const timeAcc = w.addAccessor(times, 5126, 'SCALAR', keyCount, undefined, [0.0], [1.0]);
  const quatAcc = w.addAccessor(quats, 5126, 'VEC4', keyCount);

  const gltf = {
    scene: 0,
    scenes: [{ name: 'Test_Skinned_Hand_Scene', nodes: [0, 2] }],
    nodes: [
      { name: 'bone_forearm', translation: [0, 0, 0], children: [1] },
      { name: 'bone_hand', translation: [0, 0.24, 0] },
      {
        name: 'Test_Skinned_Hand_Mesh',
        mesh: 0,
        skin: 0,
        extras: { assetId: 'test_skinned_hand', tier: 'viewmodel', clip: 'fp_test_idle' },
      },
    ],
    skins: [{
      name: 'FP_Test_Armature',
      skeleton: 0,
      joints: [0, 1],
      inverseBindMatrices: ibmAcc,
    }],
    animations: [{
      name: 'fp_test_idle',
      samplers: [{ input: timeAcc, interpolation: 'LINEAR', output: quatAcc }],
      channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }],
    }],
    materials: [{
      name: 'calfskin_riding_glove',
      pbrMetallicRoughness: {
        baseColorTexture: { index: albIdx },
        metallicRoughnessTexture: { index: ormIdx },
        metallicFactor: 0.0,
        roughnessFactor: 0.46,
      },
      normalTexture: { index: nrmIdx, scale: 0.90 },
      occlusionTexture: { index: ormIdx, strength: 0.65 },
    }],
    meshes: [{
      name: 'Test_Skinned_Hand',
      primitives: [{
        attributes: {
          POSITION: w.addAccessor(geo.positions, 5126, 'VEC3', geo.vertexCount, 34962, geo.min, geo.max),
          NORMAL: w.addAccessor(geo.normals, 5126, 'VEC3', geo.vertexCount, 34962),
          TEXCOORD_0: w.addAccessor(geo.uvs, 5126, 'VEC2', geo.vertexCount, 34962),
          TANGENT: w.addAccessor(geo.tangents, 5126, 'VEC4', geo.vertexCount, 34962),
          JOINTS_0: w.addAccessor(geo.joints, 5123, 'VEC4', geo.vertexCount, 34962),
          WEIGHTS_0: w.addAccessor(geo.weights, 5126, 'VEC4', geo.vertexCount, 34962),
        },
        indices: w.addAccessor(geo.indices, geo.indexComponentType, 'SCALAR', geo.indices.length, 34963),
        material: 0,
        mode: 4,
      }],
    }],
    extras: { assetId: 'test_skinned_hand', tier: 'viewmodel' },
  };

  return {
    buf: w.build(gltf),
    stats: {
      tris: geo.triCount,
      bones: 2,
      minY: geo.min[1],
      maxY: geo.max[1],
    },
  };
}

// ============================================================================
// 6. STRICT GLB SELF-VERIFIER (RE-PARSES BINARY DIRECTLY FROM DISK)
// ============================================================================

function verifyGLBFile(filePath, expectSkin = false) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLen = buf.readUInt32LE(8);
  if (magic !== 0x46546c67) throw new Error(`${filePath}: bad magic 0x${magic.toString(16)}`);
  if (version !== 2) throw new Error(`${filePath}: bad version ${version}`);
  if (totalLen !== buf.length) throw new Error(`${filePath}: header byteLength ${totalLen} !== ${buf.length}`);

  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a || jsonLen % 4 !== 0) throw new Error(`${filePath}: invalid JSON chunk`);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));

  const binStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binStart);
  const binType = buf.readUInt32LE(binStart + 4);
  if (binType !== 0x004e4942 || binLen % 4 !== 0) throw new Error(`${filePath}: invalid BIN chunk`);
  const bin = buf.subarray(binStart + 8, binStart + 8 + binLen);

  for (const bv of gltf.bufferViews) {
    if (bv.byteOffset % 4 !== 0) throw new Error(`${filePath}: unaligned bufferView ${bv.byteOffset}`);
    if (bv.byteOffset + bv.byteLength > bin.length) throw new Error(`${filePath}: bufferView out of range`);
  }

  const readFloatVec = (accIdx, dim) => {
    const acc = gltf.accessors[accIdx];
    const bv = gltf.bufferViews[acc.bufferView];
    const arr = [];
    for (let i = 0; i < acc.count * dim; i++) arr.push(bin.readFloatLE(bv.byteOffset + i * 4));
    return arr;
  };
  const readU16Vec = (accIdx, dim) => {
    const acc = gltf.accessors[accIdx];
    const bv = gltf.bufferViews[acc.bufferView];
    const arr = [];
    for (let i = 0; i < acc.count * dim; i++) arr.push(bin.readUInt16LE(bv.byteOffset + i * 2));
    return arr;
  };

  const readIndexVec = (accIdx) => {
    const acc = gltf.accessors[accIdx];
    const bv = gltf.bufferViews[acc.bufferView];
    const is16 = acc.componentType === 5123;
    const arr = [];
    for (let i = 0; i < acc.count; i++) {
      arr.push(is16 ? bin.readUInt16LE(bv.byteOffset + i * 2) : bin.readUInt32LE(bv.byteOffset + i * 4));
    }
    return arr;
  };

  let maxOrthoErr = 0;
  let maxTanLenErr = 0;
  let maxWeightErr = 0;
  let totalTris = 0;
  let inwardTris = 0;
  const signedVols = [];

  for (const mesh of gltf.meshes) {
    for (const prim of mesh.primitives) {
      for (const req of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TANGENT']) {
        if (prim.attributes[req] === undefined) throw new Error(`${filePath}: missing ${req}`);
      }
      const pos = readFloatVec(prim.attributes.POSITION, 3);
      const nrm = readFloatVec(prim.attributes.NORMAL, 3);
      const tan = readFloatVec(prim.attributes.TANGENT, 4);
      const idx = readIndexVec(prim.indices);
      const count = gltf.accessors[prim.attributes.POSITION].count;
      for (let i = 0; i < count; i++) {
        const tx = tan[i * 4], ty = tan[i * 4 + 1], tz = tan[i * 4 + 2], tw = tan[i * 4 + 3];
        const lenErr = Math.abs(Math.hypot(tx, ty, tz) - 1);
        const ortho = Math.abs(tx * nrm[i * 3] + ty * nrm[i * 3 + 1] + tz * nrm[i * 3 + 2]);
        if (lenErr > maxTanLenErr) maxTanLenErr = lenErr;
        if (ortho > maxOrthoErr) maxOrthoErr = ortho;
        if (tw !== 1 && tw !== -1) throw new Error(`${filePath}: invalid tangent handedness ${tw}`);
      }
      let primVol = 0;
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i], b = idx[i + 1], c = idx[i + 2];
        const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
        const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
        const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
        const nx = nrm[a * 3] + nrm[b * 3] + nrm[c * 3];
        const ny = nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1];
        const nz = nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2];
        if (fx * nx + fy * ny + fz * nz < 0) inwardTris++;
        primVol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
      }
      if (primVol <= 0) throw new Error(`${filePath}: non-positive primitive signed volume ${primVol.toFixed(6)}`);
      signedVols.push(primVol);
      if (expectSkin) {
        if (prim.attributes.JOINTS_0 === undefined || prim.attributes.WEIGHTS_0 === undefined) {
          throw new Error(`${filePath}: missing skin attributes`);
        }
        const boneCount = gltf.skins[0].joints.length;
        const j = readU16Vec(prim.attributes.JOINTS_0, 4);
        const wt = readFloatVec(prim.attributes.WEIGHTS_0, 4);
        for (let i = 0; i < count; i++) {
          let sum = 0;
          for (let k = 0; k < 4; k++) {
            if (j[i * 4 + k] >= boneCount) throw new Error(`${filePath}: joint index out of bounds`);
            sum += wt[i * 4 + k];
          }
          const err = Math.abs(sum - 1);
          if (err > maxWeightErr) maxWeightErr = err;
        }
      }
      totalTris += idx.length / 3;
    }
  }

  if (inwardTris > 0) {
    throw new Error(`${filePath}: ${inwardTris} inward-wound triangle(s) detected`);
  }
  if (maxOrthoErr > 1e-3 || maxTanLenErr > 1e-3 || maxWeightErr > 1e-4) {
    throw new Error(`${filePath}: math tolerances exceeded (ortho=${maxOrthoErr}, len=${maxTanLenErr}, wt=${maxWeightErr})`);
  }

  return {
    bytes: buf.length,
    tris: totalTris,
    inwardTris,
    signedVols,
    bones: gltf.skins ? gltf.skins[0].joints.length : 0,
    materials: gltf.materials.length,
    animations: gltf.animations ? gltf.animations.map((a) => a.name) : [],
    maxOrthoErr,
    maxTanLenErr,
    maxWeightErr,
  };
}

// ============================================================================
// 7. RUN
// ============================================================================

const onlyHare = process.argv.includes('--only-hare');
fs.mkdirSync(path.dirname(OUT_HARE), { recursive: true });
const hare = buildLeapingHareGLB();
fs.writeFileSync(OUT_HARE, hare.buf);
const vHare = verifyGLBFile(OUT_HARE, false);

console.log('=== PoC GLB Self-Check PASSED ===');
console.log(`obj_09_leaping_hare.glb: ${vHare.bytes} B | ${vHare.tris} tris | inward=${vHare.inwardTris} | vol=[${vHare.signedVols.map((v) => v.toFixed(6)).join(', ')}] | ${vHare.materials} mats | bounds Y=[${hare.stats.minY.toFixed(3)}, ${hare.stats.maxY.toFixed(3)}] X=[${hare.stats.minX.toFixed(3)}, ${hare.stats.maxX.toFixed(3)}] Z=[${hare.stats.minZ.toFixed(3)}, ${hare.stats.maxZ.toFixed(3)}] | maxOrtho=${vHare.maxOrthoErr.toExponential(2)} maxTanLen=${vHare.maxTanLenErr.toExponential(2)}`);

if (!onlyHare) {
  fs.mkdirSync(path.dirname(OUT_HAND), { recursive: true });
  const hand = buildSkinnedHandGLB();
  fs.writeFileSync(OUT_HAND, hand.buf);
  const vHand = verifyGLBFile(OUT_HAND, true);
  const combinedBytes = vHare.bytes + vHand.bytes;
  console.log(`test_skinned_hand.glb:   ${vHand.bytes} B | ${vHand.tris} tris | inward=${vHand.inwardTris} | vol=[${vHand.signedVols.map((v) => v.toFixed(6)).join(', ')}] | ${vHand.bones} bones | ${vHand.materials} mat  | anims=[${vHand.animations.join(', ')}] | maxOrtho=${vHand.maxOrthoErr.toExponential(2)} maxTanLen=${vHand.maxTanLenErr.toExponential(2)} maxWeightErr=${vHand.maxWeightErr.toExponential(2)}`);
  console.log(`Combined size: ${combinedBytes} B (${(combinedBytes / 1024).toFixed(1)} KB) < 350 KB limit`);
  if (combinedBytes >= 350 * 1024) {
    throw new Error(`Combined GLB size ${combinedBytes} exceeds 350 KB limit!`);
  }
}
