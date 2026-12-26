#!/usr/bin/env node
/**
 * Zero-dependency binary glTF 2.0 (.glb) Hero Viewmodel Generator for Candlelight Manor.
 * Generates 4 MikkTSpace-compatible, strictly outward-wound PBR/ORM viewmodel assets:
 *   1. candlelight_test_01/assets/models/viewmodel/bullseye_lantern.glb
 *   2. candlelight_test_01/assets/models/viewmodel/revolver_webley.glb
 *   3. candlelight_test_01/assets/models/viewmodel/coach_gun.glb
 *   4. candlelight_test_01/assets/models/viewmodel/percussion_pistol.glb
 *
 * Node & coordinate contracts match engine/src/items.js, engine/src/weaponModels.js,
 * engine/src/combat.js, and engine/src/fpRig.js:
 *   - bullseye_lantern: stands on y=0, looks +X, lens center (0.086, 0.094, 0),
 *     nodes: shutter (shut at rotY=0), prop_part_b (wick knob), socket_fx (lens center).
 *   - Firearms: palm grips origin, barrel points -Z, +Y up,
 *     nodes: part_a (break-open/fore assembly), part_b (cylinder/cap), hammer, muzzle,
 *     socket_fx (muzzle tip), round_0..n (loaded chambers), plus barrel_group on coach_gun.
 *
 * Every primitive is self-verified from disk for:
 *   - glTF 2.0 header, 4-byte aligned JSON/BIN chunks
 *   - POSITION, NORMAL, TEXCOORD_0, VEC4 TANGENT (unit length, orthogonal to N, w in {-1, +1})
 *   - 0 inward-wound triangles (face normal · sum of vertex normals >= 0)
 *   - Strictly positive signed volume per solid primitive
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets/models/viewmodel');

const PI = Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ============================================================================
// 1. ZERO-DEPENDENCY PNG ENCODER & PROCEDURAL PBR/ORM TEXTURES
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
    raw[y * (1 + width * 4)] = 0;
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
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
      const i = (y * size + x) * 4;
      buf[i] = Math.round(clamp((-dx * inv * 0.5 + 0.5) * 255, 0, 255));
      buf[i + 1] = Math.round(clamp((dy * inv * 0.5 + 0.5) * 255, 0, 255));
      buf[i + 2] = Math.round(clamp((inv * 0.5 + 0.5) * 255, 0, 255));
      buf[i + 3] = 255;
    }
  }
  return encodePNG(size, size, buf);
}

function generateTextureSet(kind, size = 64) {
  const alb = Buffer.alloc(size * size * 4);
  const orm = Buffer.alloc(size * size * 4); // R=AO, G=Roughness, B=Metalness
  const h = new Float32Array(size * size);
  const seed = { blued_steel: 101, brass: 211, walnut: 307, iron: 409, ormolu: 503, oxblood: 607, soot: 709 }[kind] ?? 17;
  const n1 = makeNoise2D(seed, 8);
  const n2 = makeNoise2D(seed + 19, 16);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;
      const lo = n1(u * 8, v * 8);
      const hi = n2(u * 16, v * 16);
      const g = lo * 0.65 + hi * 0.35;

      if (kind === 'blued_steel') {
        const brush = Math.sin(u * PI * 32 + lo * 2.5) * 0.04;
        const wear = clamp((g - 0.62) * 2.6, 0, 1) * 0.25;
        alb[i] = Math.round(clamp(lerp(42, 82, wear) + brush * 80, 0, 255));
        alb[i + 1] = Math.round(clamp(lerp(48, 88, wear) + brush * 80, 0, 255));
        alb[i + 2] = Math.round(clamp(lerp(60, 102, wear) + brush * 90, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(238 - (1 - g) * 28, 0, 255));
        orm[i + 1] = Math.round(clamp(215 + (1 - g) * 35 - wear * 45, 0, 255));
        orm[i + 2] = 255;
        h[y * size + x] = 0.5 + brush * 0.9 + (g - 0.5) * 0.22;
      } else if (kind === 'brass') {
        const tarnish = clamp((0.46 - g) * 2.1, 0, 1);
        const spun = Math.sin(v * PI * 36 + lo * 1.6) * 0.045;
        const scroll = Math.sin(u * PI * 12) * Math.sin(v * PI * 12) * 0.03;
        alb[i] = Math.round(clamp(lerp(196, 108, tarnish) + spun * 120, 0, 255));
        alb[i + 1] = Math.round(clamp(lerp(154, 84, tarnish) + spun * 95, 0, 255));
        alb[i + 2] = Math.round(clamp(lerp(76, 44, tarnish) + spun * 55, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(lerp(248, 198, tarnish), 0, 255));
        orm[i + 1] = Math.round(clamp(lerp(195, 252, tarnish), 0, 255));
        orm[i + 2] = 255;
        h[y * size + x] = 0.5 + spun * 0.8 + scroll + (g - 0.5) * 0.25;
      } else if (kind === 'ormolu') {
        const micro = Math.sin(v * PI * 28) * 0.03;
        alb[i] = Math.round(clamp(224 + (g - 0.5) * 22 + micro * 90, 0, 255));
        alb[i + 1] = Math.round(clamp(182 + (g - 0.5) * 18 + micro * 75, 0, 255));
        alb[i + 2] = Math.round(clamp(90 + (g - 0.5) * 16, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(246 - (1 - g) * 20, 0, 255));
        orm[i + 1] = Math.round(clamp(198 + (1 - g) * 40, 0, 255));
        orm[i + 2] = 255;
        h[y * size + x] = 0.5 + micro + (g - 0.5) * 0.18;
      } else if (kind === 'walnut') {
        const grain = Math.sin((v * 9 + lo * 1.4) * PI * 2) * 0.18;
        const d1 = Math.abs((((u * 14 + v * 14) % 1) + 1) % 1 - 0.5);
        const d2 = Math.abs((((u * 14 - v * 14) % 1) + 1) % 1 - 0.5);
        const checker = clamp(1 - Math.min(d1, d2) * 6.0, 0, 1) * 0.28;
        const k = clamp(0.84 + grain + (g - 0.5) * 0.22 - checker * 0.35, 0.35, 1.15);
        alb[i] = Math.round(clamp(k * 94, 0, 255));
        alb[i + 1] = Math.round(clamp(k * 54, 0, 255));
        alb[i + 2] = Math.round(clamp(k * 31, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(238 - checker * 70 - (1 - g) * 26, 0, 255));
        orm[i + 1] = Math.round(clamp(220 + checker * 35 + (1 - g) * 20, 0, 255));
        orm[i + 2] = 0; // strictly dielectric
        h[y * size + x] = 0.5 + grain * 0.45 - checker * 0.75 + (g - 0.5) * 0.15;
      } else if (kind === 'iron') {
        const hammer = (lo - 0.5) * 0.55 + (hi - 0.5) * 0.28;
        const lum = clamp(0.88 + hammer * 0.35, 0.45, 1.15);
        alb[i] = Math.round(clamp(lum * 50, 0, 255));
        alb[i + 1] = Math.round(clamp(lum * 49, 0, 255));
        alb[i + 2] = Math.round(clamp(lum * 52, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(226 + hammer * 25, 0, 255));
        orm[i + 1] = Math.round(clamp(222 - hammer * 26, 0, 255));
        orm[i + 2] = 255;
        h[y * size + x] = 0.5 + hammer * 0.65;
      } else if (kind === 'oxblood') {
        const fiber = Math.sin(v * PI * 40 + lo * 3) * 0.06;
        alb[i] = Math.round(clamp(108 + (g - 0.5) * 24 + fiber * 80, 0, 255));
        alb[i + 1] = Math.round(clamp(28 + (g - 0.5) * 10, 0, 255));
        alb[i + 2] = Math.round(clamp(25 + (g - 0.5) * 10, 0, 255));
        alb[i + 3] = 255;
        orm[i] = Math.round(clamp(234 - (1 - g) * 22, 0, 255));
        orm[i + 1] = Math.round(clamp(235 + (1 - g) * 18, 0, 255));
        orm[i + 2] = 0; // dielectric paper hull
        h[y * size + x] = 0.5 + fiber + (g - 0.5) * 0.25;
      } else {
        // soot matte bore interior
        alb[i] = Math.round(clamp(14 + g * 8, 0, 255));
        alb[i + 1] = Math.round(clamp(13 + g * 8, 0, 255));
        alb[i + 2] = Math.round(clamp(12 + g * 8, 0, 255));
        alb[i + 3] = 255;
        orm[i] = 160;
        orm[i + 1] = 255;
        orm[i + 2] = 0;
        h[y * size + x] = 0.5 + (g - 0.5) * 0.2;
      }
    }
  }
  const nrmStrength = kind === 'walnut' ? 3.2 : kind === 'iron' ? 2.4 : kind === 'soot' ? 0.6 : 1.7;
  return {
    baseColorPNG: encodePNG(size, size, alb),
    ormPNG: encodePNG(size, size, orm),
    normalPNG: makeNormalPNG(size, h, nrmStrength),
  };
}

// ============================================================================
// 2. OUTWARD-WOUND GEOMETRY BUILDER + MIKKTSPACE VEC4 TANGENTS
// ============================================================================

function signedArea2D(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s * 0.5;
}

function earClip2D(pts) {
  const idx = pts.map((_, i) => i);
  const tris = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = idx.length * idx.length + 10;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length];
      const i1 = idx[k];
      const i2 = idx[(k + 1) % idx.length];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      if (cross(a, b, c) <= 1e-10) continue;
      let ok = true;
      for (let j = 0; j < idx.length; j++) {
        const t = idx[j];
        if (t === i0 || t === i1 || t === i2) continue;
        if (inside(pts[t], a, b, c)) { ok = false; break; }
      }
      if (!ok) continue;
      tris.push([i0, i1, i2]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}

function rotVec(x, y, z, rx, ry, rz) {
  let vx = x, vy = y, vz = z;
  if (rx) { const c = Math.cos(rx), s = Math.sin(rx); const ny = vy * c - vz * s; vz = vy * s + vz * c; vy = ny; }
  if (ry) { const c = Math.cos(ry), s = Math.sin(ry); const nx = vx * c + vz * s; vz = -vx * s + vz * c; vx = nx; }
  if (rz) { const c = Math.cos(rz), s = Math.sin(rz); const nx = vx * c - vy * s; vy = vx * s + vy * c; vx = nx; }
  return [vx, vy, vz];
}

class MeshBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
  }
  get vertexCount() { return this.positions.length / 3; }

  addVertex(px, py, pz, nx, ny, nz, u, v) {
    const idx = this.vertexCount;
    this.positions.push(px, py, pz);
    const nl = Math.hypot(nx, ny, nz) || 1;
    this.normals.push(nx / nl, ny / nl, nz / nl);
    this.uvs.push(u, v);
    return idx;
  }
  addTri(a, b, c) { this.indices.push(a, b, c); }

  /** Add a transformed copy of another MeshBuilder (pure rotation + translation, det = +1). */
  merge(src, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) {
    const base = this.vertexCount;
    const vc = src.vertexCount;
    for (let i = 0; i < vc; i++) {
      const [px, py, pz] = rotVec(src.positions[i * 3], src.positions[i * 3 + 1], src.positions[i * 3 + 2], rx, ry, rz);
      const [nx, ny, nz] = rotVec(src.normals[i * 3], src.normals[i * 3 + 1], src.normals[i * 3 + 2], rx, ry, rz);
      this.addVertex(px + tx, py + ty, pz + tz, nx, ny, nz, src.uvs[i * 2], src.uvs[i * 2 + 1]);
    }
    for (let i = 0; i < src.indices.length; i += 3) {
      this.addTri(base + src.indices[i], base + src.indices[i + 1], base + src.indices[i + 2]);
    }
  }

  /** Lathe surface around +Y. Travels bottom->top on outer wall (right-hand rule outward). */
  addLathe(profile, segments, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, uvU = 2.0, uvV = 1.0) {
    const tmp = new MeshBuilder();
    const rows = profile.length;
    let totalLen = 0;
    const arc = [0];
    for (let r = 1; r < rows; r++) {
      totalLen += Math.hypot(profile[r][0] - profile[r - 1][0], profile[r][1] - profile[r - 1][1]);
      arc.push(totalLen);
    }
    const span = Math.max(1e-5, totalLen);

    for (let r = 0; r < rows; r++) {
      const [radBase, y] = profile[r];
      const prev = profile[Math.max(0, r - 1)];
      const next = profile[Math.min(rows - 1, r + 1)];
      const dr = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dr, dy) || 1;
      const nr = dy / len;
      const ny = -dr / len;
      const rad = Math.max(0.00025, radBase);
      const vc = (arc[r] / span) * uvV;

      for (let s = 0; s <= segments; s++) {
        const u = s / segments;
        const theta = u * PI * 2;
        const cx = Math.cos(theta), sz = Math.sin(theta);
        tmp.addVertex(cx * rad, y, sz * rad, cx * nr, ny, sz * nr, u * uvU, vc);
      }
    }
    const stride = segments + 1;
    for (let r = 0; r < rows - 1; r++) {
      for (let s = 0; s < segments; s++) {
        const a = r * stride + s, b = a + 1, c = a + stride, d = c + 1;
        tmp.addTri(a, c, b);
        tmp.addTri(b, c, d);
      }
    }
    this.merge(tmp, tx, ty, tz, rx, ry, rz);
  }

  /** Closed lathe along +Y, auto-capping open ends cleanly. */
  addClosedLathe(profile, segments, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, uvU = 2.0, uvV = 1.0) {
    const p = profile.map(([r, y]) => [r, y]);
    const pFirst = p[0], pLast = p[p.length - 1];
    if (pFirst[0] > 0.0005) p.unshift([0.0003, pFirst[1]]);
    if (pLast[0] > 0.0005) p.push([0.0003, pLast[1]]);
    this.addLathe(p, segments, tx, ty, tz, rx, ry, rz, uvU, uvV);
  }

  /** Strictly outward-wound chamfered box centered at (tx, ty, tz). */
  addBeveledBox(w, h, d, tx = 0, ty = 0, tz = 0, bevel = 0.002, rx = 0, ry = 0, rz = 0, uvScale = 12) {
    const tmp = new MeshBuilder();
    const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
    const b = Math.max(0.0003, Math.min(bevel, hw * 0.28, hh * 0.28, hd * 0.28));
    const levels = [
      { y: -hh, s: 1.0 - b / Math.max(hw, hd) },
      { y: -hh + b, s: 1.0 },
      { y: hh - b, s: 1.0 },
      { y: hh, s: 1.0 - b / Math.max(hw, hd) },
    ];
    const mkCorners = (scale) => {
      const rx_ = hw * scale, rz_ = hd * scale, cr = b * 0.9;
      return [
        [rx_ - cr, rz_], [rx_, rz_ - cr],
        [rx_, -rz_ + cr], [rx_ - cr, -rz_],
        [-rx_ + cr, -rz_], [-rx_, -rz_ + cr],
        [-rx_, rz_ - cr], [-rx_ + cr, rz_],
      ];
    };
    const ringCount = 8;
    for (let li = 0; li < levels.length; li++) {
      const lv = levels[li];
      const pts = mkCorners(lv.s);
      const ny = li === 0 ? -0.65 : li === 3 ? 0.65 : 0.0;
      const v = (lv.y + hh) * uvScale;
      for (let k = 0; k <= ringCount; k++) {
        const [px, pz] = pts[k % ringCount];
        tmp.addVertex(px, lv.y, pz, px / hw, ny, pz / hd, (k / ringCount) * (w + d) * uvScale, v);
      }
    }
    const stride = ringCount + 1;
    for (let li = 0; li < levels.length - 1; li++) {
      for (let k = 0; k < ringCount; k++) {
        const a = li * stride + k, bIdx = a + 1, c = a + stride, dIdx = c + 1;
        tmp.addTri(a, bIdx, c);
        tmp.addTri(bIdx, dIdx, c);
      }
    }
    const botPts = mkCorners(levels[0].s);
    const botC = tmp.addVertex(0, -hh, 0, 0, -1, 0, 0.5, 0.5);
    const botR = botPts.map(([px, pz]) => tmp.addVertex(px, -hh, pz, 0, -1, 0, px * uvScale + 0.5, pz * uvScale + 0.5));
    for (let k = 0; k < ringCount; k++) tmp.addTri(botC, botR[(k + 1) % ringCount], botR[k]);

    const topPts = mkCorners(levels[3].s);
    const topC = tmp.addVertex(0, hh, 0, 0, 1, 0, 0.5, 0.5);
    const topR = topPts.map(([px, pz]) => tmp.addVertex(px, hh, pz, 0, 1, 0, px * uvScale + 0.5, pz * uvScale + 0.5));
    for (let k = 0; k < ringCount; k++) tmp.addTri(topC, topR[k], topR[(k + 1) % ringCount]);

    this.merge(tmp, tx, ty, tz, rx, ry, rz);
  }

  /**
   * Beveled slab from a 2D gun-profile outline [[zAlongMuzzlePos, yUp], ...].
   * Matches weaponModels.js slab(): positive first coord goes toward -Z muzzle, +y goes +Y up,
   * thickness centered along X with crisp front/back chamfers. Handles concave polygons via ear clipping.
   */
  addBeveledSlab(points, width, bevel = 0.0014, tx = 0, ty = 0, tz = 0, uvScale = 14) {
    let pts = points.map(([u, y]) => [u, y]);
    if (signedArea2D(pts) < 0) pts.reverse();
    const n = pts.length;
    const b = Math.min(bevel, width * 0.34);
    const hw = width * 0.5;
    const iz = hw - b;

    // Outward 2D miter offset per vertex
    const normals2D = pts.map((_, i) => {
      const a = pts[(i + n - 1) % n], c = pts[i], d = pts[(i + 1) % n];
      const e1x = c[0] - a[0], e1y = c[1] - a[1], l1 = Math.hypot(e1x, e1y) || 1;
      const e2x = d[0] - c[0], e2y = d[1] - c[1], l2 = Math.hypot(e2x, e2y) || 1;
      const n1x = e1y / l1, n1y = -e1x / l1;
      const n2x = e2y / l2, n2y = -e2x / l2;
      const sx = n1x + n2x, sy = n1y + n2y, sl = Math.hypot(sx, sy) || 1;
      const nx = sx / sl, ny = sy / sl;
      const dot = clamp(nx * n1x + ny * n1y, 0.55, 1.0);
      return [nx, ny, Math.min(b / dot, b * 1.6)];
    });
    const inset = pts.map(([x, y], i) => [x - normals2D[i][0] * normals2D[i][2] * 0.55, y - normals2D[i][1] * normals2D[i][2] * 0.55]);

    const tris = earClip2D(inset);
    const tmp = new MeshBuilder();
    // Map 2D (u, y) extruded along local Z (-hw..+hw) -> gun space (X = +z_ext, Y = y, Z = -u), det = +1!
    const toGun = (u, y, e) => [e, y, -u];
    const toGunN = (nu, ny, ne) => [ne, ny, -nu];

    // +X cap (e = +hw, normal +1 in e -> +X in gun space)
    const capPos = inset.map(([u, y]) => {
      const p = toGun(u, y, hw), nm = toGunN(0, 0, 1);
      return tmp.addVertex(p[0], p[1], p[2], nm[0], nm[1], nm[2], u * uvScale + 0.5, y * uvScale + 0.5);
    });
    for (const [i0, i1, i2] of tris) tmp.addTri(capPos[i0], capPos[i1], capPos[i2]);

    // -X cap (e = -hw, normal -1 in e -> -X in gun space)
    const capNeg = inset.map(([u, y]) => {
      const p = toGun(u, y, -hw), nm = toGunN(0, 0, -1);
      return tmp.addVertex(p[0], p[1], p[2], nm[0], nm[1], nm[2], -u * uvScale + 0.5, y * uvScale + 0.5);
    });
    for (const [i0, i1, i2] of tris) tmp.addTri(capNeg[i0], capNeg[i2], capNeg[i1]);

    // Perimeter bands: (-hw inset) -> (-iz outer) -> (+iz outer) -> (+hw inset)
    const addBand = (r0, r1, e0, e1, n0e, n1e) => {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a0 = r0[i], a1 = r0[j], b0 = r1[i], b1 = r1[j];
        const ex = a1[0] - a0[0], ey = a1[1] - a0[1], el = Math.hypot(ex, ey) || 1;
        const onu = ey / el, ony = -ex / el;
        const p00 = toGun(a0[0], a0[1], e0), p01 = toGun(a1[0], a1[1], e0);
        const p10 = toGun(b0[0], b0[1], e1), p11 = toGun(b1[0], b1[1], e1);
        const nm0 = toGunN(onu, ony, n0e), nm1 = toGunN(onu, ony, n1e);
        const u0 = i / n * 2, u1 = (i + 1) / n * 2;
        const v0 = (e0 + hw) * uvScale, v1 = (e1 + hw) * uvScale;
        const ia = tmp.addVertex(p00[0], p00[1], p00[2], nm0[0], nm0[1], nm0[2], u0, v0);
        const ib = tmp.addVertex(p01[0], p01[1], p01[2], nm0[0], nm0[1], nm0[2], u1, v0);
        const ic = tmp.addVertex(p10[0], p10[1], p10[2], nm1[0], nm1[1], nm1[2], u0, v1);
        const id = tmp.addVertex(p11[0], p11[1], p11[2], nm1[0], nm1[1], nm1[2], u1, v1);
        tmp.addTri(ia, ib, ic);
        tmp.addTri(ib, id, ic);
      }
    };
    addBand(inset, pts, -hw, -iz, -0.7, -0.2);
    addBand(pts, pts, -iz, iz, 0.0, 0.0);
    addBand(pts, inset, iz, hw, 0.2, 0.7);

    this.merge(tmp, tx, ty, tz);
  }

  /** Outward-wound smooth organic/curved tube along 3D stations {p:[x,y,z], rx, rz}. */
  addTube(stations, segs = 10) {
    const base = this.vertexCount;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      const pPrev = stations[Math.max(0, i - 1)].p;
      const pNext = stations[Math.min(stations.length - 1, i + 1)].p;
      const tan = norm(sub(pNext, pPrev));
      const useRef = Math.abs(tan[1]) > 0.88 ? [1, 0, 0] : [0, 1, 0];
      const side = norm(cross(useRef, tan));
      const up = norm(cross(tan, side));
      const vc = i / Math.max(1, stations.length - 1);
      for (let s = 0; s <= segs; s++) {
        const u = s / segs, a = u * PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const px = st.p[0] + side[0] * ca * st.rx + up[0] * sa * st.rz;
        const py = st.p[1] + side[1] * ca * st.rx + up[1] * sa * st.rz;
        const pz = st.p[2] + side[2] * ca * st.rx + up[2] * sa * st.rz;
        const nx = side[0] * ca / Math.max(0.0005, st.rx) + up[0] * sa / Math.max(0.0005, st.rz);
        const ny = side[1] * ca / Math.max(0.0005, st.rx) + up[1] * sa / Math.max(0.0005, st.rz);
        const nz = side[2] * ca / Math.max(0.0005, st.rx) + up[2] * sa / Math.max(0.0005, st.rz);
        this.addVertex(px, py, pz, nx, ny, nz, u, vc);
      }
    }
    const stride = segs + 1;
    for (let i = 0; i < stations.length - 1; i++) {
      for (let s = 0; s < segs; s++) {
        const a = base + i * stride + s, b = a + 1, c = a + stride, d = c + 1;
        this.addTri(a, b, c);
        this.addTri(b, d, c);
      }
    }
    const capEnd = (stIdx, flip) => {
      const st = stations[stIdx];
      const pOther = stations[stIdx === 0 ? 1 : stIdx - 1].p;
      const n = norm(sub(st.p, pOther));
      const ci = this.addVertex(st.p[0], st.p[1], st.p[2], n[0], n[1], n[2], 0.5, 0.5);
      const ringStart = base + stIdx * stride;
      for (let s = 0; s < segs; s++) {
        if (flip) this.addTri(ci, ringStart + s, ringStart + s + 1);
        else this.addTri(ci, ringStart + s + 1, ringStart + s);
      }
    };
    capEnd(0, false);
    capEnd(stations.length - 1, true);
  }

  /** Manifold curved cylinder shell segment (for bull's-eye lantern shutter hood). Angles follow Three.js (0=+Z, PI/2=+X). */
  addCurvedShell(rIn, rOut, height, aStart, aEnd, segs = 22) {
    const h2 = height * 0.5;
    const tmp = new MeshBuilder();
    const ring = (r, y, nr, ny, v) => {
      const start = tmp.vertexCount;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs, a = lerp(aStart, aEnd, t), sx = Math.sin(a), cz = Math.cos(a);
        tmp.addVertex(sx * r, y, cz * r, sx * nr, ny, cz * nr, t, v);
      }
      return start;
    };
    // Outer wall (+r normal)
    const o0 = ring(rOut, -h2, 1, 0, 0), o1 = ring(rOut, h2, 1, 0, 1);
    for (let i = 0; i < segs; i++) { tmp.addTri(o0 + i, o0 + i + 1, o1 + i); tmp.addTri(o0 + i + 1, o1 + i + 1, o1 + i); }
    // Inner wall (-r normal)
    const n0 = ring(rIn, -h2, -1, 0, 0), n1 = ring(rIn, h2, -1, 0, 1);
    for (let i = 0; i < segs; i++) { tmp.addTri(n0 + i, n1 + i, n0 + i + 1); tmp.addTri(n0 + i + 1, n1 + i, n1 + i + 1); }
    // Top rim (+Y normal)
    const ti = ring(rIn, h2, 0, 1, 0), to = ring(rOut, h2, 0, 1, 1);
    for (let i = 0; i < segs; i++) { tmp.addTri(ti + i, to + i, ti + i + 1); tmp.addTri(ti + i + 1, to + i, to + i + 1); }
    // Bottom rim (-Y normal)
    const bi = ring(rIn, -h2, 0, -1, 0), bo = ring(rOut, -h2, 0, -1, 1);
    for (let i = 0; i < segs; i++) { tmp.addTri(bi + i, bi + i + 1, bo + i); tmp.addTri(bi + i + 1, bo + i + 1, bo + i); }
    // Start & end caps
    for (const [a, flip] of [[aStart, false], [aEnd, true]]) {
      const sx = Math.sin(a), cz = Math.cos(a);
      const tnx = flip ? cz : -cz, tnz = flip ? -sx : sx;
      const v0 = tmp.addVertex(sx * rIn, -h2, cz * rIn, tnx, 0, tnz, 0, 0);
      const v1 = tmp.addVertex(sx * rOut, -h2, cz * rOut, tnx, 0, tnz, 1, 0);
      const v2 = tmp.addVertex(sx * rOut, h2, cz * rOut, tnx, 0, tnz, 1, 1);
      const v3 = tmp.addVertex(sx * rIn, h2, cz * rIn, tnx, 0, tnz, 0, 1);
      if (flip) { tmp.addTri(v0, v2, v1); tmp.addTri(v0, v3, v2); }
      else { tmp.addTri(v0, v1, v2); tmp.addTri(v0, v2, v3); }
    }
    this.merge(tmp);
  }

  /** Fluted revolver cylinder aligned along Z (front=-hl, rear=+hl). */
  addFlutedCylinder(rc, halfLen, flutes = 6, fluteDepth = 0.0036, segs = 72) {
    const tmp = new MeshBuilder();
    const zStops = [
      { z: -halfLen, scale: 0.94, fl: 0 },
      { z: -halfLen + 0.0016, scale: 1.0, fl: 0 },
      { z: -halfLen + 0.004, scale: 1.0, fl: 0.85 },
      { z: halfLen * 0.25, scale: 1.0, fl: 1.0 },
      { z: halfLen * 0.45, scale: 1.0, fl: 0.0 },
      { z: halfLen - 0.0015, scale: 1.0, fl: 0.0 },
      { z: halfLen, scale: 0.94, fl: 0.0 },
    ];
    for (let r = 0; r < zStops.length; r++) {
      const zs = zStops[r];
      const nz = r === 0 ? -0.55 : r === zStops.length - 1 ? 0.55 : 0;
      const v = (zs.z + halfLen) / (2 * halfLen);
      for (let s = 0; s <= segs; s++) {
        const u = s / segs, t = u * PI * 2;
        const f = Math.max(0, Math.cos(t * flutes + PI) - 0.35) * fluteDepth * zs.fl;
        const rad = rc * zs.scale - f;
        const cx = Math.cos(t), sy = Math.sin(t);
        const dfdt = (Math.cos(t * flutes + PI) > 0.35) ? Math.sin(t * flutes + PI) * flutes * fluteDepth * zs.fl : 0;
        const nx = cx - (dfdt / rad) * (-sy) * 0.65;
        const ny = sy - (dfdt / rad) * cx * 0.65;
        tmp.addVertex(cx * rad, sy * rad, zs.z, nx, ny, nz, u * 2.0, v);
      }
    }
    const stride = segs + 1;
    for (let r = 0; r < zStops.length - 1; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * stride + s, b = a + 1, c = a + stride, d = c + 1;
        tmp.addTri(a, b, c);
        tmp.addTri(b, d, c);
      }
    }
    // Front cap (-Z) and Rear cap (+Z)
    const fc = tmp.addVertex(0, 0, -halfLen, 0, 0, -1, 0.5, 0.5);
    const fr = [];
    for (let s = 0; s < segs; s++) { const a = (s / segs) * PI * 2; fr.push(tmp.addVertex(Math.cos(a) * rc * 0.94, Math.sin(a) * rc * 0.94, -halfLen, 0, 0, -1, Math.cos(a) * 0.5 + 0.5, Math.sin(a) * 0.5 + 0.5)); }
    for (let s = 0; s < segs; s++) tmp.addTri(fc, fr[(s + 1) % segs], fr[s]);

    const rcIdx = tmp.addVertex(0, 0, halfLen, 0, 0, 1, 0.5, 0.5);
    const rr = [];
    for (let s = 0; s < segs; s++) { const a = (s / segs) * PI * 2; rr.push(tmp.addVertex(Math.cos(a) * rc * 0.94, Math.sin(a) * rc * 0.94, halfLen, 0, 0, 1, Math.cos(a) * 0.5 + 0.5, Math.sin(a) * 0.5 + 0.5)); }
    for (let s = 0; s < segs; s++) tmp.addTri(rcIdx, rr[s], rr[(s + 1) % segs]);

    this.merge(tmp);
  }

  /** UV sphere/ellipsoid with strictly outward winding. */
  addEllipsoid(rx, ry, rz, tx = 0, ty = 0, tz = 0, segs = 14, rings = 10) {
    const tmp = new MeshBuilder();
    for (let i = 0; i <= rings; i++) {
      const v = i / rings, phi = v * PI, sp = Math.sin(phi), cp = Math.cos(phi);
      for (let j = 0; j <= segs; j++) {
        const u = j / segs, th = u * PI * 2, st = Math.sin(th), ct = Math.cos(th);
        const ux = ct * sp, uy = cp, uz = st * sp;
        tmp.addVertex(ux * rx, uy * ry, uz * rz, ux / Math.max(1e-4, rx), uy / Math.max(1e-4, ry), uz / Math.max(1e-4, rz), u, v);
      }
    }
    const stride = segs + 1;
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        tmp.addTri(a, b, c);
        tmp.addTri(b, d, c);
      }
    }
    this.merge(tmp, tx, ty, tz);
  }

  /** Compute Gram-Schmidt orthonormalized VEC4 TANGENTs. */
  finalize() {
    const vc = this.vertexCount;
    const positions = new Float32Array(this.positions);
    const normals = new Float32Array(this.normals);
    const uvs = new Float32Array(this.uvs);
    const indices = vc <= 65535 ? new Uint16Array(this.indices) : new Uint32Array(this.indices);
    const tan1 = new Float32Array(vc * 3);
    const tan2 = new Float32Array(vc * 3);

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
        len = Math.hypot(tx, ty, tz) || 1;
      }
      tx /= len; ty /= len; tz /= len;
      const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
      const w = cx * tan2[i * 3] + cy * tan2[i * 3 + 1] + cz * tan2[i * 3 + 2] < 0 ? -1 : 1;
      tangents[i * 4] = tx; tangents[i * 4 + 1] = ty; tangents[i * 4 + 2] = tz; tangents[i * 4 + 3] = w;
    }
    return { positions, normals, uvs, tangents, indices, indexComponentType: indices instanceof Uint16Array ? 5123 : 5125, min, max, vertexCount: vc, triCount: indices.length / 3 };
  }
}

// ============================================================================
// 3. GLB BINARY WRITER + MATERIAL LIBRARY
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
    this.materials = [];
    this.meshes = [];
    this.nodes = [];
    this._texCache = new Map();
    this._matCache = new Map();
  }
  _append(buf, target = undefined) {
    const pad = (4 - (this.byteLength % 4)) % 4;
    if (pad) { this.chunks.push(Buffer.alloc(pad)); this.byteLength += pad; }
    const offset = this.byteLength;
    this.chunks.push(buf); this.byteLength += buf.length;
    const bv = { buffer: 0, byteOffset: offset, byteLength: buf.length };
    if (target !== undefined) bv.target = target;
    this.bufferViews.push(bv);
    return this.bufferViews.length - 1;
  }
  addAccessor(ta, ct, type, count, target, min = null, max = null) {
    const raw = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength);
    const bvIdx = this._append(raw, target);
    const acc = { bufferView: bvIdx, componentType: ct, count, type };
    if (min) acc.min = min;
    if (max) acc.max = max;
    this.accessors.push(acc);
    return this.accessors.length - 1;
  }
  addPNGTexture(pngBuf, name) {
    const bvIdx = this._append(pngBuf);
    this.images.push({ bufferView: bvIdx, mimeType: 'image/png', name });
    this.textures.push({ sampler: 0, source: this.images.length - 1, name });
    return this.textures.length - 1;
  }
  getMaterial(key, texLib) {
    if (this._matCache.has(key)) return this._matCache.get(key);
    let mat;
    if (key === 'lens_glass') {
      mat = {
        name: 'bullseye_glass',
        alphaMode: 'BLEND',
        pbrMetallicRoughness: { baseColorFactor: [1.0, 0.90, 0.72, 0.44], metallicFactor: 0.0, roughnessFactor: 0.08 },
        emissiveFactor: [0.42, 0.25, 0.08],
      };
    } else {
      const spec = {
        blued_steel: { name: 'heat_blued_steel', metal: 0.92, rough: 0.30, nScale: 0.65, ao: 0.60 },
        brass: { name: 'antique_spun_brass', metal: 0.90, rough: 0.28, nScale: 0.75, ao: 0.65 },
        ormolu: { name: 'chased_ormolu_gold', metal: 0.96, rough: 0.20, nScale: 0.60, ao: 0.55 },
        walnut: { name: 'checkered_dark_walnut', metal: 0.0, rough: 0.56, nScale: 0.95, ao: 0.72 },
        iron: { name: 'blackened_wrought_iron', metal: 0.85, rough: 0.52, nScale: 0.85, ao: 0.70 },
        oxblood: { name: 'oxblood_shell_hull', metal: 0.0, rough: 0.62, nScale: 0.60, ao: 0.60 },
        soot: { name: 'matte_bore_soot', metal: 0.0, rough: 0.96, nScale: 0.25, ao: 0.80 },
      }[key];
      const tex = texLib[key];
      const alb = this.addPNGTexture(tex.baseColorPNG, `${key}_alb`);
      const orm = this.addPNGTexture(tex.ormPNG, `${key}_orm`);
      const nrm = this.addPNGTexture(tex.normalPNG, `${key}_nrm`);
      mat = {
        name: spec.name,
        pbrMetallicRoughness: {
          baseColorTexture: { index: alb },
          metallicRoughnessTexture: { index: orm },
          metallicFactor: spec.metal,
          roughnessFactor: spec.rough,
        },
        normalTexture: { index: nrm, scale: spec.nScale },
        occlusionTexture: { index: orm, strength: spec.ao },
      };
    }
    const idx = this.materials.length;
    this.materials.push(mat);
    this._matCache.set(key, idx);
    return idx;
  }
  addMesh(name, buildersByMat, texLib) {
    const primitives = [];
    for (const [matKey, mb] of Object.entries(buildersByMat)) {
      if (!mb || mb.indices.length === 0) continue;
      const geo = mb.finalize();
      primitives.push({
        attributes: {
          POSITION: this.addAccessor(geo.positions, 5126, 'VEC3', geo.vertexCount, 34962, geo.min, geo.max),
          NORMAL: this.addAccessor(geo.normals, 5126, 'VEC3', geo.vertexCount, 34962),
          TEXCOORD_0: this.addAccessor(geo.uvs, 5126, 'VEC2', geo.vertexCount, 34962),
          TANGENT: this.addAccessor(geo.tangents, 5126, 'VEC4', geo.vertexCount, 34962),
        },
        indices: this.addAccessor(geo.indices, geo.indexComponentType, 'SCALAR', geo.indices.length, 34963),
        material: this.getMaterial(matKey, texLib),
        mode: 4,
      });
    }
    this.meshes.push({ name, primitives });
    return this.meshes.length - 1;
  }
  addNode(node) {
    this.nodes.push(node);
    return this.nodes.length - 1;
  }
  build(sceneName, rootIdx, extras = {}) {
    const binPad = (4 - (this.byteLength % 4)) % 4;
    if (binPad) { this.chunks.push(Buffer.alloc(binPad)); this.byteLength += binPad; }
    const binBuf = Buffer.concat(this.chunks);
    const gltfDoc = {
      asset: { version: '2.0', generator: 'candlelight-manor/generate_hero_glbs.mjs' },
      scene: 0,
      scenes: [{ name: sceneName, nodes: [rootIdx] }],
      nodes: this.nodes,
      materials: this.materials,
      meshes: this.meshes,
      buffers: [{ byteLength: binBuf.length }],
      bufferViews: this.bufferViews,
      accessors: this.accessors,
      samplers: this.samplers,
      images: this.images,
      textures: this.textures,
      extras,
    };
    let jsonBuf = Buffer.from(JSON.stringify(gltfDoc), 'utf8');
    const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
    if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
    const jHead = Buffer.alloc(8);
    jHead.writeUInt32LE(jsonBuf.length, 0); jHead.writeUInt32LE(0x4e4f534a, 4);
    const bHead = Buffer.alloc(8);
    bHead.writeUInt32LE(binBuf.length, 0); bHead.writeUInt32LE(0x004e4942, 4);
    return Buffer.concat([header, jHead, jsonBuf, bHead, binBuf]);
  }
}

const bucket = () => ({});
const getB = (map, k) => (map[k] ??= new MeshBuilder());

// ============================================================================
// 4. ASSET 1: bullseye_lantern.glb (0.108 m Ø × ~0.188 m H, looks +X)
// ============================================================================

function buildBullseyeLanternGLB(texLib) {
  const w = new GLBWriter();
  const Y = 0.094, R = 0.054;
  const body = bucket();

  // Spun brass oil font, rolled drum seams, shoulder, and dome cowl.
  getB(body, 'brass').addClosedLathe([
    [0.050, 0.000], [0.055, 0.003], [0.0555, 0.028], [0.051, 0.033],
    [0.051, 0.038], [R + 0.003, 0.041], [R + 0.003, 0.046], [R - 0.001, 0.048],
    [R - 0.001, 0.136], [R + 0.003, 0.139], [R + 0.003, 0.144], [0.048, 0.148],
    [0.037, 0.157], [0.029, 0.160],
  ], 40);
  // Vented iron chimney collar & brass mushroom cap cowl.
  getB(body, 'iron').addClosedLathe([[0.0265, 0.156], [0.0265, 0.171], [0.022, 0.172]], 24);
  getB(body, 'brass').addClosedLathe([
    [0.028, 0.167], [0.0355, 0.170], [0.035, 0.175], [0.025, 0.183], [0.011, 0.188],
  ], 32);
  // 12 recessed vent slots around shoulder.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    getB(body, 'soot').addBeveledBox(0.005, 0.009, 0.0022, Math.cos(a) * 0.0415, 0.154, Math.sin(a) * 0.0415, 0.0004, 0, -a + PI / 2, 0);
  }
  // Stepped lens tube & beveled bezel along +X (center at y=0.094, lens face at x=0.086).
  getB(body, 'brass').addLathe([
    [0.031, 0.040], [0.031, 0.064], [0.036, 0.067], [0.0375, 0.074],
    [0.0355, 0.079], [0.0315, 0.0795], [0.030, 0.074], [0.030, 0.040],
  ], 36, 0, Y, 0, 0, 0, -PI / 2);
  // Darkened reflector backing behind the lens.
  getB(body, 'soot').addClosedLathe([[0.0295, 0.055], [0.0295, 0.058]], 24, 0, Y, 0, 0, 0, -PI / 2);
  // Convex bull's-eye glass meniscus lens (solid closed double-convex profile, apex x=0.079 clearing shutter rIn=0.0815).
  const glass = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * 1.05; glass.push([Math.sin(a) * 0.032, 0.056 + Math.cos(a) * 0.023]); }
  for (let i = 8; i >= 0; i--) { const a = (i / 8) * 0.85; glass.push([Math.sin(a) * 0.029, 0.060 + Math.cos(a) * 0.008]); }
  getB(body, 'lens_glass').addClosedLathe(glass.reverse(), 28, 0, Y, 0, 0, 0, -PI / 2);
  // Folding rear wire handles + belt loop clasp.
  for (const s of [-1, 1]) {
    getB(body, 'iron').addTube([
      { p: [-0.046, Y + 0.030, s * 0.016], rx: 0.0028, rz: 0.0028 },
      { p: [-0.068, Y + 0.031, s * 0.020], rx: 0.0028, rz: 0.0028 },
      { p: [-0.085, Y + 0.018, s * 0.021], rx: 0.0028, rz: 0.0028 },
      { p: [-0.088, Y, s * 0.021], rx: 0.0028, rz: 0.0028 },
      { p: [-0.085, Y - 0.018, s * 0.021], rx: 0.0028, rz: 0.0028 },
      { p: [-0.068, Y - 0.031, s * 0.020], rx: 0.0028, rz: 0.0028 },
      { p: [-0.046, Y - 0.030, s * 0.016], rx: 0.0028, rz: 0.0028 },
    ], 8);
  }
  getB(body, 'iron').addBeveledBox(0.012, 0.056, 0.018, -0.058, Y, 0, 0.002);

  // Hinged curved iron dark shutter (node `shutter`: covers +X lens at rotY=0, swings aside at SHUTTER_OPEN=1.95).
  const shutter = bucket();
  getB(shutter, 'iron').addCurvedShell(0.0815, 0.0850, 0.076, PI / 2 - 0.45, PI / 2 + 0.45, 22);
  for (const sy of [-0.036, 0.036]) getB(shutter, 'iron').addBeveledBox(0.080, 0.004, 0.011, 0.043, sy, 0, 0.001);
  getB(shutter, 'brass').addEllipsoid(0.006, 0.006, 0.006, 0.062, 0.041, 0, 10, 8);

  // Brass wick-adjuster knob (`prop_part_b`).
  const knob = bucket();
  getB(knob, 'brass').addClosedLathe([[0.004, -0.003], [0.004, 0.003], [0.0085, 0.004], [0.0085, 0.009], [0.007, 0.010]], 16, 0, 0, 0, PI / 2, 0, 0);

  const shutterIdx = w.addNode({ name: 'shutter', translation: [0, Y, 0], mesh: w.addMesh('LanternShutter', shutter, texLib) });
  const knobIdx = w.addNode({ name: 'prop_part_b', translation: [0.020, 0.020, 0.053], mesh: w.addMesh('WickKnob', knob, texLib) });
  const fxIdx = w.addNode({ name: 'socket_fx', translation: [0.086, Y, 0] });
  const rootIdx = w.addNode({
    name: 'bullseye_lantern',
    mesh: w.addMesh('BullseyeLanternBody', body, texLib),
    children: [shutterIdx, knobIdx, fxIdx],
    extras: { assetId: 'bullseye_lantern', tier: 'viewmodel' },
  });
  return { buf: w.build('BullseyeLanternScene', rootIdx, { assetId: 'bullseye_lantern', tier: 'viewmodel' }) };
}

// ============================================================================
// 5. ASSET 2: revolver_webley.glb (Webley .455 top-break, barrel -Z, palm origin)
// ============================================================================

function buildWebleyGLB(texLib) {
  const w = new GLBWriter();
  const AXIS = 0.060, HINGE = [0, 0.040, -0.090];
  const lx = (x, y, z) => [x - HINGE[0], y - HINGE[1], z - HINGE[2]];

  const frame = bucket();
  getB(frame, 'blued_steel').addBeveledSlab([
    [0.092, 0.034], [0.092, 0.045], [0.080, 0.0385], [0.036, 0.0385], [0.028, 0.044], [0.026, 0.078],
    [0.016, 0.081], [0.004, 0.070], [-0.004, 0.056], [-0.010, 0.042], [-0.020, 0.006], [-0.030, -0.030],
    [-0.030, -0.044], [-0.006, -0.046], [0.000, -0.020], [0.010, 0.010], [0.016, 0.026], [0.030, 0.0315], [0.078, 0.0315],
  ], 0.017, 0.0014);
  for (const s of [-1, 1]) {
    getB(frame, 'walnut').addBeveledSlab([
      [0.008, 0.026], [-0.006, 0.030], [-0.016, 0.006], [-0.027, -0.030], [-0.029, -0.047],
      [-0.016, -0.053], [-0.004, -0.047], [0.001, -0.020], [0.010, 0.008],
    ], 0.011, 0.0032, s * 0.0105, 0, 0);
    getB(frame, 'brass').addClosedLathe([[0.0034, -0.0015], [0.0034, 0.0015]], 12, s * 0.0162, -0.012, 0.010, 0, 0, PI / 2);
  }
  // Lanyard ring at butt.
  getB(frame, 'blued_steel').addTube([
    { p: [0, -0.052, 0.018], rx: 0.0016, rz: 0.0016 },
    { p: [0, -0.058, 0.024], rx: 0.0016, rz: 0.0016 },
    { p: [0, -0.064, 0.018], rx: 0.0016, rz: 0.0016 },
    { p: [0, -0.058, 0.012], rx: 0.0016, rz: 0.0016 },
    { p: [0, -0.052, 0.018], rx: 0.0016, rz: 0.0016 },
  ], 8);
  // Trigger guard & trigger blade.
  getB(frame, 'blued_steel').addTube([
    { p: [0, 0.033, -0.066], rx: 0.0024, rz: 0.0024 },
    { p: [0, 0.020, -0.064], rx: 0.0024, rz: 0.0024 },
    { p: [0, 0.008, -0.050], rx: 0.0024, rz: 0.0024 },
    { p: [0, 0.006, -0.034], rx: 0.0024, rz: 0.0024 },
    { p: [0, 0.012, -0.020], rx: 0.0024, rz: 0.0024 },
    { p: [0, 0.022, -0.013], rx: 0.0024, rz: 0.0024 },
  ], 8);
  getB(frame, 'blued_steel').addTube([
    { p: [0, 0.034, -0.040], rx: 0.0022, rz: 0.0022 },
    { p: [0, 0.024, -0.043], rx: 0.0022, rz: 0.0022 },
    { p: [0, 0.012, -0.041], rx: 0.0022, rz: 0.0022 },
  ], 8);

  // Hammer hinged at [0, 0.050, -0.002].
  const hammer = bucket();
  getB(hammer, 'blued_steel').addBeveledSlab([
    [0.004, -0.006], [0.007, 0.016], [0.016, 0.022], [0.016, 0.027],
    [0.004, 0.028], [-0.008, 0.034], [-0.012, 0.031], [-0.006, 0.022], [-0.006, -0.006],
  ], 0.0074, 0.0011);

  // part_a: hinged top strap, stirrup latch, octagonal-to-round barrel, sights.
  const partA = bucket();
  getB(partA, 'blued_steel').addClosedLathe([[0.0058, -0.011], [0.0058, 0.011]], 16, 0, 0, 0, 0, 0, PI / 2);
  getB(partA, 'blued_steel').addBeveledSlab([
    [0.010, -0.006], [0.010, 0.034], [-0.004, 0.040], [-0.070, 0.0405], [-0.072, 0.0465],
    [0.000, 0.047], [0.116, 0.0415], [0.118, 0.034], [0.022, 0.030],
  ], 0.0128, 0.0014);
  // Barrel outer profile (octagonal rear 8-seg + rounded taper + bore recess).
  const bPos = lx(0, AXIS, 0);
  getB(partA, 'blued_steel').addClosedLathe([[0.0132, 0.092], [0.0128, 0.130], [0.0112, 0.132]], 8, bPos[0], bPos[1], bPos[2], -PI / 2, 0, 0);
  getB(partA, 'blued_steel').addLathe([
    [0.0112, 0.128], [0.0102, 0.165], [0.0098, 0.203], [0.0090, 0.206],
    [0.0058, 0.206], [0.0056, 0.195],
  ], 22, bPos[0], bPos[1], bPos[2], -PI / 2, 0, 0);
  getB(partA, 'soot').addClosedLathe([[0.0057, 0.195], [0.0057, 0.204]], 16, bPos[0], bPos[1], bPos[2], -PI / 2, 0, 0);
  // Front blade sight + brass bead + rear notch wings + latch lever.
  getB(partA, 'blued_steel').addBeveledSlab([[0.116, 0.040], [0.114, 0.0475], [0.109, 0.048], [0.096, 0.041]], 0.0032, 0.0006);
  getB(partA, 'brass').addEllipsoid(0.0015, 0.0015, 0.0015, ...lx(0, 0.087, -0.202), 8, 6);
  for (const s of [-1, 1]) getB(partA, 'blued_steel').addBeveledBox(0.0028, 0.006, 0.006, ...lx(s * 0.0034, 0.0875, -0.021), 0.0005);
  getB(partA, 'blued_steel').addBeveledSlab([[-0.056, 0.012], [-0.056, 0.042], [-0.062, 0.042], [-0.062, 0.012]], 0.0032, 0.0006, 0.0118, 0, 0);

  // part_b: fluted 6-chamber cylinder + brass arbor.
  const HL = 0.0195;
  const partB = bucket();
  getB(partB, 'blued_steel').addFlutedCylinder(0.0205, HL, 6, 0.0036, 72);
  getB(partB, 'brass').addClosedLathe([[0.0036, -HL - 0.001], [0.0036, HL + 0.001]], 12, 0, 0, 0, PI / 2, 0, 0);
  const roundNodes = [];
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * PI * 2 + PI / 2, rx = Math.cos(t) * 0.0132, ry = Math.sin(t) * 0.0132;
    getB(partB, 'soot').addClosedLathe([[0.0056, -HL - 0.0006], [0.0056, -HL + 0.002]], 12, rx, ry, 0, PI / 2, 0, 0);
    getB(partB, 'soot').addClosedLathe([[0.0056, HL - 0.002], [0.0056, HL + 0.0005]], 12, rx, ry, 0, PI / 2, 0, 0);
    const rMesh = bucket();
    getB(rMesh, 'brass').addClosedLathe([[0.0063, -0.0002], [0.0063, 0.0014], [0.0058, 0.002]], 16, 0, 0, 0, PI / 2, 0, 0);
    getB(rMesh, 'ormolu').addClosedLathe([[0.0021, 0.0016], [0.0021, 0.0023]], 10, 0, 0, 0, PI / 2, 0, 0);
    roundNodes.push(w.addNode({ name: `round_${i}`, translation: [rx, ry, HL], mesh: w.addMesh(`Round${i}`, rMesh, texLib) }));
  }

  const cylIdx = w.addNode({ name: 'part_b', translation: lx(0, AXIS, -0.055), mesh: w.addMesh('WebleyCylinder', partB, texLib), children: roundNodes });
  const muzzleIdx = w.addNode({ name: 'muzzle', translation: lx(0, AXIS, -0.210) });
  const fxIdx = w.addNode({ name: 'socket_fx', translation: lx(0, AXIS, -0.210) });
  const partAIdx = w.addNode({ name: 'part_a', translation: HINGE, mesh: w.addMesh('WebleyBarrelFrame', partA, texLib), children: [cylIdx, muzzleIdx, fxIdx] });
  const hammerIdx = w.addNode({ name: 'hammer', translation: [0, 0.050, -0.002], mesh: w.addMesh('WebleyHammer', hammer, texLib) });
  const rootIdx = w.addNode({
    name: 'revolver_webley',
    mesh: w.addMesh('WebleyFrame', frame, texLib),
    children: [partAIdx, hammerIdx],
    extras: { assetId: 'revolver_webley', tier: 'viewmodel', sight: 0.0893 },
  });
  return { buf: w.build('WebleyRevolverScene', rootIdx, { assetId: 'revolver_webley', tier: 'viewmodel', sight: 0.0893 }) };
}

// ============================================================================
// 6. ASSET 3: coach_gun.glb (12-ga side-by-side double-barrel break-action)
// ============================================================================

function buildCoachGunGLB(texLib) {
  const w = new GLBWriter();
  const HINGE = [0, 0.040, -0.085];
  const lx = (x, y, z) => [x - HINGE[0], y - HINGE[1], z - HINGE[2]];
  const BORE_X = 0.0135, BORE_Y = 0.062;

  const frame = bucket();
  // Engraved antique-brass boxlock receiver & tang.
  getB(frame, 'brass').addBeveledSlab([
    [0.086, 0.032], [0.086, 0.056], [0.055, 0.072], [0.018, 0.072], [-0.002, 0.052],
    [-0.014, 0.036], [0.032, 0.028], [0.078, 0.028],
  ], 0.044, 0.0028);
  // Checkered dark walnut wrist & curved stub buttstock.
  getB(frame, 'walnut').addBeveledSlab([
    [0.014, 0.048], [-0.018, 0.036], [-0.078, 0.016], [-0.140, -0.006],
    [-0.148, -0.062], [-0.130, -0.070], [-0.068, -0.032], [-0.012, 0.004], [0.026, 0.028],
  ], 0.032, 0.0055);
  // Brass buttplate cap on stub stock.
  getB(frame, 'brass').addBeveledSlab([
    [-0.140, -0.006], [-0.148, -0.062], [-0.154, -0.060], [-0.146, -0.004],
  ], 0.034, 0.0022);
  // Top break lever.
  getB(frame, 'blued_steel').addBeveledBox(0.007, 0.006, 0.036, 0, 0.074, -0.012, 0.0012, -0.08, 0, 0);
  // Wide iron trigger guard & twin triggers.
  getB(frame, 'iron').addTube([
    { p: [0, 0.030, -0.068], rx: 0.0032, rz: 0.0025 },
    { p: [0, 0.012, -0.064], rx: 0.0032, rz: 0.0025 },
    { p: [0, 0.004, -0.042], rx: 0.0032, rz: 0.0025 },
    { p: [0, 0.008, -0.018], rx: 0.0032, rz: 0.0025 },
    { p: [0, 0.024, -0.002], rx: 0.0032, rz: 0.0025 },
  ], 8);
  for (const sx of [-0.0045, 0.0045]) {
    getB(frame, 'blued_steel').addTube([
      { p: [sx, 0.030, -0.034 - sx * 0.6], rx: 0.002, rz: 0.002 },
      { p: [sx, 0.014, -0.038 - sx * 0.6], rx: 0.002, rz: 0.002 },
    ], 6);
  }

  // Twin exposed curved hammers (grouped under `hammer` node so fpRig/combat drives recoil/cock cleanly).
  const hammer = bucket();
  for (const s of [-1, 1]) {
    getB(hammer, 'blued_steel').addBeveledSlab([
      [0.004, -0.006], [0.006, 0.020], [0.018, 0.030], [0.014, 0.036],
      [0.002, 0.030], [-0.012, 0.034], [-0.018, 0.028], [-0.008, 0.020], [-0.006, -0.006],
    ], 0.0068, 0.001, s * 0.0185, 0, 0);
  }

  // part_a (hinge pivot) -> barrel_group holding twin 12-ga blued-steel barrels, rib, bead sight, walnut forend, & shells.
  const partA = bucket();
  const hingePin = getB(partA, 'iron');
  hingePin.addClosedLathe([[0.007, -0.023], [0.007, 0.023]], 14, 0, 0, 0, 0, 0, PI / 2);

  const barrels = bucket();
  for (const s of [-1, 1]) {
    const bp = lx(s * BORE_X, BORE_Y, 0);
    getB(barrels, 'blued_steel').addLathe([
      [0.0138, 0.056], [0.0138, 0.140], [0.0124, 0.250], [0.0118, 0.425],
      [0.0094, 0.425], [0.0092, 0.395],
    ], 22, bp[0], bp[1], bp[2], -PI / 2, 0, 0);
    getB(barrels, 'soot').addClosedLathe([[0.0093, 0.392], [0.0093, 0.423]], 16, bp[0], bp[1], bp[2], -PI / 2, 0, 0);
  }
  // Solid ventilated center top & bottom ribs + brass bead sight.
  const rc = lx(0, BORE_Y + 0.0125, -0.240);
  getB(barrels, 'blued_steel').addBeveledBox(0.011, 0.005, 0.368, rc[0], rc[1], rc[2], 0.001);
  getB(barrels, 'blued_steel').addBeveledBox(0.010, 0.005, 0.360, rc[0], BORE_Y - HINGE[1] - 0.012, rc[2], 0.001);
  getB(barrels, 'brass').addEllipsoid(0.0024, 0.0026, 0.0024, ...lx(0, BORE_Y + 0.0172, -0.418), 10, 8);
  // Checkered walnut splinter forend under barrels + brass end cap.
  const fc = lx(0, 0.039, -0.175);
  getB(barrels, 'walnut').addBeveledBox(0.044, 0.026, 0.165, fc[0], fc[1], fc[2], 0.006);
  getB(barrels, 'brass').addBeveledBox(0.042, 0.022, 0.016, fc[0], fc[1] + 0.001, fc[2] - 0.088, 0.003);

  // Two 12-ga oxblood/brass shells seated in breech (`round_0`, `round_1`).
  const roundNodes = [-1, 1].map((s, i) => {
    const rMesh = bucket();
    getB(rMesh, 'oxblood').addClosedLathe([[0.0102, 0.014], [0.0102, 0.056], [0.009, 0.057]], 16, 0, 0, 0, -PI / 2, 0, 0);
    getB(rMesh, 'brass').addClosedLathe([[0.0113, -0.002], [0.0113, 0.0002], [0.0105, 0.0008], [0.0105, 0.014]], 16, 0, 0, 0, -PI / 2, 0, 0);
    getB(rMesh, 'ormolu').addClosedLathe([[0.0030, -0.0025], [0.0030, -0.0018]], 10, 0, 0, 0, -PI / 2, 0, 0);
    return w.addNode({ name: `round_${i}`, translation: lx(s * BORE_X, BORE_Y, -0.056), mesh: w.addMesh(`Shell${i}`, rMesh, texLib) });
  });

  const muzzleIdx = w.addNode({ name: 'muzzle', translation: lx(0, BORE_Y, -0.432) });
  const fxIdx = w.addNode({ name: 'socket_fx', translation: lx(0, BORE_Y, -0.432) });
  const barrelGroupIdx = w.addNode({ name: 'barrel_group', mesh: w.addMesh('CoachGunBarrels', barrels, texLib), children: [...roundNodes, muzzleIdx, fxIdx] });
  const partAIdx = w.addNode({ name: 'part_a', translation: HINGE, mesh: w.addMesh('CoachGunHinge', partA, texLib), children: [barrelGroupIdx] });
  const hammerIdx = w.addNode({ name: 'hammer', translation: [0, 0.052, -0.018], mesh: w.addMesh('CoachGunHammers', hammer, texLib) });
  const rootIdx = w.addNode({
    name: 'coach_gun',
    mesh: w.addMesh('CoachGunFrame', frame, texLib),
    children: [partAIdx, hammerIdx],
    extras: { assetId: 'coach_gun', tier: 'viewmodel', sight: 0.0815 },
  });
  return { buf: w.build('CoachGunScene', rootIdx, { assetId: 'coach_gun', tier: 'viewmodel', sight: 0.0815 }) };
}

// ============================================================================
// 7. ASSET 4: percussion_pistol.glb (ornate 19th-c. dueling pistol)
// ============================================================================

function buildPercussionPistolGLB(texLib) {
  const w = new GLBWriter();
  const HINGE = [0, 0.048, -0.046];
  const lx = (x, y, z) => [x - HINGE[0], y - HINGE[1], z - HINGE[2]];
  const BORE_Y = 0.064;

  const frame = bucket();
  // Carved walnut dueling stock curving gracefully down into the palm.
  getB(frame, 'walnut').addBeveledSlab([
    [0.145, 0.038], [0.145, 0.054], [0.052, 0.054], [0.024, 0.058], [0.002, 0.044],
    [-0.016, 0.020], [-0.034, -0.024], [-0.036, -0.052], [-0.022, -0.060],
    [-0.004, -0.052], [0.006, -0.022], [0.018, 0.014], [0.040, 0.032], [0.095, 0.034],
  ], 0.024, 0.0052);
  // Inlaid ormolu pommel butt cap & brass lockplate escutcheons.
  getB(frame, 'ormolu').addBeveledSlab([[-0.036, -0.052], [-0.022, -0.060], [-0.004, -0.052], [-0.002, -0.059], [-0.022, -0.068], [-0.040, -0.058]], 0.026, 0.0024);
  getB(frame, 'brass').addBeveledSlab([[0.088, 0.040], [0.088, 0.058], [0.032, 0.062], [0.012, 0.048], [0.038, 0.038]], 0.005, 0.0011, 0.0125, 0, 0);
  getB(frame, 'ormolu').addEllipsoid(0.0032, 0.0065, 0.009, -0.013, 0.048, -0.048, 8, 6);
  // Brass trigger guard w/ Victorian spur finger rest & curved trigger.
  getB(frame, 'brass').addTube([
    { p: [0, 0.036, -0.072], rx: 0.0024, rz: 0.0022 },
    { p: [0, 0.015, -0.064], rx: 0.0024, rz: 0.0022 },
    { p: [0, 0.005, -0.042], rx: 0.0024, rz: 0.0022 },
    { p: [0, 0.014, -0.016], rx: 0.0024, rz: 0.0022 },
    { p: [0, 0.028, -0.004], rx: 0.0024, rz: 0.0022 },
  ], 8);
  getB(frame, 'brass').addTube([{ p: [0, 0.006, -0.038], rx: 0.002, rz: 0.002 }, { p: [0, -0.004, -0.034], rx: 0.0016, rz: 0.0016 }], 6);
  getB(frame, 'blued_steel').addTube([{ p: [0, 0.034, -0.042], rx: 0.0018, rz: 0.0018 }, { p: [0, 0.014, -0.045], rx: 0.0018, rz: 0.0018 }], 6);

  // part_a: tapered octagonal blued-steel barrel, brass breech band, under-rib, ramrod pipes, ramrod, sights.
  const partA = bucket();
  const bp = lx(0, BORE_Y, 0);
  // Breech tang & standing bolster.
  getB(partA, 'blued_steel').addBeveledBox(0.022, 0.020, 0.042, ...lx(0, 0.062, -0.042), 0.0025);
  // Tapered octagonal blued-steel barrel (8-sided lathe, slight muzzle crown flare).
  getB(partA, 'blued_steel').addLathe([
    [0.0128, 0.038], [0.0124, 0.095], [0.0108, 0.195], [0.0098, 0.288],
    [0.0092, 0.294], [0.0062, 0.294], [0.0060, 0.278],
  ], 8, bp[0], bp[1], bp[2], -PI / 2, 0, 0);
  getB(partA, 'soot').addClosedLathe([[0.0061, 0.276], [0.0061, 0.292]], 12, bp[0], bp[1], bp[2], -PI / 2, 0, 0);
  // Inlaid ormolu breech band & brass muzzle crown ring.
  getB(partA, 'ormolu').addClosedLathe([[0.0131, 0.048], [0.0131, 0.056]], 8, bp[0], bp[1], bp[2], -PI / 2, 0, 0);
  getB(partA, 'brass').addBeveledBox(0.026, 0.024, 0.018, ...lx(0, 0.051, -0.145), 0.003);
  // Brass under-rib, two ramrod pipes & hickory/steel ramrod underneath barrel.
  getB(partA, 'brass').addBeveledBox(0.008, 0.006, 0.200, ...lx(0, 0.051, -0.175), 0.0012);
  for (const pz of [-0.170, -0.242]) getB(partA, 'brass').addClosedLathe([[0.0046, -0.008], [0.0046, 0.008]], 14, ...lx(0, 0.045, pz), PI / 2, 0, 0);
  getB(partA, 'walnut').addClosedLathe([[0.0032, 0.050], [0.0032, 0.282]], 10, ...lx(0, 0.045, 0), -PI / 2, 0, 0);
  getB(partA, 'brass').addClosedLathe([[0.0042, 0.274], [0.0046, 0.288]], 12, ...lx(0, 0.045, 0), -PI / 2, 0, 0);
  // Rear notch & crisp brass blade front sight.
  getB(partA, 'blued_steel').addBeveledBox(0.011, 0.0048, 0.008, ...lx(0, 0.077, -0.050), 0.0008);
  getB(partA, 'brass').addBeveledSlab([[0.236, 0.026], [0.239, 0.032], [0.228, 0.032], [0.222, 0.026]], 0.0024, 0.0005);

  // part_b: percussion drum nipple & brass cap seated on right side of breech.
  const partB = bucket();
  getB(partB, 'blued_steel').addClosedLathe([[0.0052, -0.002], [0.0052, 0.007], [0.0036, 0.010]], 12);
  getB(partB, 'ormolu').addClosedLathe([[0.0042, 0.008], [0.0044, 0.013], [0.0035, 0.014]], 12);

  // Curved percussion S-hammer on right lockplate (`hammer`).
  const hammer = bucket();
  getB(hammer, 'blued_steel').addBeveledSlab([
    [0.005, -0.008], [0.006, 0.018], [0.022, 0.026], [0.022, 0.032], [0.008, 0.028],
    [-0.008, 0.034], [-0.015, 0.028], [-0.006, 0.018], [-0.005, -0.008],
  ], 0.0062, 0.001, 0.014, 0, 0);

  const partBIdx = w.addNode({ name: 'part_b', translation: lx(0.014, 0.062, -0.044), mesh: w.addMesh('PercussionCap', partB, texLib) });
  const round0Idx = w.addNode({ name: 'round_0', translation: lx(0.014, 0.072, -0.044) });
  const muzzleIdx = w.addNode({ name: 'muzzle', translation: lx(0, BORE_Y, -0.296) });
  const fxIdx = w.addNode({ name: 'socket_fx', translation: lx(0, BORE_Y, -0.296) });
  const partAIdx = w.addNode({ name: 'part_a', translation: HINGE, mesh: w.addMesh('PercussionBarrel', partA, texLib), children: [partBIdx, round0Idx, muzzleIdx, fxIdx] });
  const hammerIdx = w.addNode({ name: 'hammer', translation: [0.003, 0.056, -0.022], mesh: w.addMesh('PercussionHammer', hammer, texLib) });
  const rootIdx = w.addNode({
    name: 'percussion_pistol',
    mesh: w.addMesh('PercussionStock', frame, texLib),
    children: [partAIdx, hammerIdx],
    extras: { assetId: 'percussion_pistol', tier: 'viewmodel', sight: 0.0805 },
  });
  return { buf: w.build('PercussionPistolScene', rootIdx, { assetId: 'percussion_pistol', tier: 'viewmodel', sight: 0.0805 }) };
}

// ============================================================================
// 8. STRICT DISK VERIFIER (HEADER + TANGENTS + WINDING + SIGNED VOLUME)
// ============================================================================

function verifyGLBFile(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2 || buf.readUInt32LE(8) !== buf.length) {
    throw new Error(`${filePath}: invalid GLB header`);
  }
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a || jsonLen % 4 !== 0) throw new Error(`${filePath}: invalid JSON chunk`);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binStart);
  if (buf.readUInt32LE(binStart + 4) !== 0x004e4942 || binLen % 4 !== 0) throw new Error(`${filePath}: invalid BIN chunk`);
  const bin = buf.subarray(binStart + 8, binStart + 8 + binLen);

  for (const bv of gltf.bufferViews) {
    if (bv.byteOffset % 4 !== 0 || bv.byteOffset + bv.byteLength > bin.length) throw new Error(`${filePath}: bad bufferView`);
  }
  const readF = (accIdx, d) => {
    const a = gltf.accessors[accIdx], bv = gltf.bufferViews[a.bufferView], out = [];
    for (let i = 0; i < a.count * d; i++) out.push(bin.readFloatLE(bv.byteOffset + i * 4));
    return out;
  };
  const readI = (accIdx) => {
    const a = gltf.accessors[accIdx], bv = gltf.bufferViews[a.bufferView], out = [], is16 = a.componentType === 5123;
    for (let i = 0; i < a.count; i++) out.push(is16 ? bin.readUInt16LE(bv.byteOffset + i * 2) : bin.readUInt32LE(bv.byteOffset + i * 4));
    return out;
  };

  let tris = 0, inward = 0, maxOrtho = 0, maxLen = 0;
  for (const mesh of gltf.meshes) {
    for (const prim of mesh.primitives) {
      for (const req of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TANGENT']) {
        if (prim.attributes[req] === undefined) throw new Error(`${filePath}: missing ${req}`);
      }
      const pos = readF(prim.attributes.POSITION, 3), nrm = readF(prim.attributes.NORMAL, 3), tan = readF(prim.attributes.TANGENT, 4), idx = readI(prim.indices);
      const count = gltf.accessors[prim.attributes.POSITION].count;
      for (let i = 0; i < count; i++) {
        const tx = tan[i * 4], ty = tan[i * 4 + 1], tz = tan[i * 4 + 2], tw = tan[i * 4 + 3];
        maxLen = Math.max(maxLen, Math.abs(Math.hypot(tx, ty, tz) - 1));
        maxOrtho = Math.max(maxOrtho, Math.abs(tx * nrm[i * 3] + ty * nrm[i * 3 + 1] + tz * nrm[i * 3 + 2]));
        if (tw !== 1 && tw !== -1) throw new Error(`${filePath}: bad tangent w=${tw}`);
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
      if (vol <= 0) throw new Error(`${filePath}: non-positive primitive volume ${vol.toExponential(3)} in ${mesh.name}`);
      tris += idx.length / 3;
    }
  }
  if (inward > 0) throw new Error(`${filePath}: ${inward} inward-wound triangle(s)`);
  if (maxOrtho > 1e-3 || maxLen > 1e-3) throw new Error(`${filePath}: tangent error ortho=${maxOrtho} len=${maxLen}`);
  const nodeNames = gltf.nodes.map((n) => n.name);
  return { bytes: buf.length, tris, inward, mats: gltf.materials.length, nodes: nodeNames, maxOrtho, maxLen };
}

// ============================================================================
// 9. RUN
// ============================================================================

fs.mkdirSync(OUT_DIR, { recursive: true });
const texLib = Object.fromEntries(
  ['blued_steel', 'brass', 'walnut', 'iron', 'ormolu', 'oxblood', 'soot'].map((k) => [k, generateTextureSet(k, 64)]),
);

const targets = [
  ['bullseye_lantern.glb', buildBullseyeLanternGLB(texLib)],
  ['revolver_webley.glb', buildWebleyGLB(texLib)],
  ['coach_gun.glb', buildCoachGunGLB(texLib)],
  ['percussion_pistol.glb', buildPercussionPistolGLB(texLib)],
];

let totalBytes = 0;
console.log('=== Hero Viewmodel GLB Self-Check ===');
for (const [name, { buf }] of targets) {
  const full = path.join(OUT_DIR, name);
  fs.writeFileSync(full, buf);
  const v = verifyGLBFile(full);
  totalBytes += v.bytes;
  console.log(`${name.padEnd(22)} ${String(v.bytes).padStart(7)} B (${(v.bytes / 1024).toFixed(1).padStart(5)} KB) | ${String(v.tris).padStart(5)} tris | inward=${v.inward} | ${v.mats} mats | ortho=${v.maxOrtho.toExponential(1)} len=${v.maxLen.toExponential(1)} | nodes=[${v.nodes.join(', ')}]`);
}
console.log(`Total 4 hero GLBs: ${totalBytes} B (${(totalBytes / 1024).toFixed(1)} KB)`);
