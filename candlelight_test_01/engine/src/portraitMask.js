import * as THREE from 'three';
import { CODE } from './puzzleConfig.js';

/**
 * The numerals that are painted into the portrait's skirt. They are drawn here, in code, into a small data
 * texture (R = the glaze mask, G = the impasto height). The portrait shader only shows them under a torch beam
 * that skims the canvas, see createManorSurfaceMaterial (opts.reveal) and portraitClue.js.
 */
export const MASK_W = 768;
export const MASK_H = 1008;

// Where the numerals sit, in canvas pixels (origin top left). A slightly rising row across the pale skirt.
const ROW = { x0: 96, pitch: 112, y: 800, rise: -14, size: 196 };

/** Centres of the four numerals in canvas uv (u to the viewer's right, v up). */
export const DIGIT_UVS = [...CODE].map((_, i) => {
  const px = ROW.x0 + ROW.pitch * (i + 0.5);
  const py = ROW.y + ROW.rise * (i / 3);
  return [px / MASK_W, 1 - py / MASK_H];
});

function hash(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    const row = y * w;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * k;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc * k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** Value noise in 0..1, a few cycles across the canvas, so edges and relief are not machine-clean. */
function noiseAt(x, y, cell, seed) {
  const gx = x / cell, gy = y / cell;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const v = (a, b) => hash(a * 57 + b * 131 + seed);
  return (v(ix, iy) * (1 - sx) + v(ix + 1, iy) * sx) * (1 - sy) + (v(ix, iy + 1) * (1 - sx) + v(ix + 1, iy + 1) * sx) * sy;
}

/**
 * What `draw(g, w, h)` paints white on black, as a reveal texture for createManorSurfaceMaterial (opts.reveal):
 * R = how much of the hidden surface shows, with a ragged edge, G = its height.
 */
export function makeReliefTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  draw(g, w, h);
  const img = g.getImageData(0, 0, w, h).data;
  const n = w * h;
  const base = new Float32Array(n);
  for (let i = 0; i < n; i++) base[i] = img[i * 4] / 255;

  // Ragged edge for the glaze, soft shoulders for the relief.
  const edge = boxBlur(base, w, h, 1);
  const relief = boxBlur(boxBlur(base, w, h, 3), w, h, 3);
  const data = new Uint8Array(n * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const nz = noiseAt(x, y, 9, 1) * 0.6 + noiseAt(x, y, 23, 7) * 0.4;
      const glaze = Math.min(1, Math.max(0, (edge[i] - 0.5) * 2.4 + (nz - 0.5) * 0.7 + 0.5)) * (edge[i] > 0.02 ? 1 : 0);
      const height = relief[i] * (0.72 + 0.5 * nz);
      const o = (h - 1 - y) * w + x; // data textures are not flipped on upload: store v-up rows
      data[o * 4] = Math.round(glaze * 255);
      data[o * 4 + 1] = Math.round(Math.min(1, height) * 255);
      data[o * 4 + 2] = 0;
      data[o * 4 + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export const makeRevealTexture = () => makeReliefTexture(MASK_W, MASK_H, (g) => {
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  [...CODE].forEach((ch, i) => {
    // Each numeral is a little different: size, tilt and baseline wander the way a hand would.
    const size = ROW.size * (0.95 + 0.1 * hash(i + 3));
    g.save();
    g.translate(ROW.x0 + ROW.pitch * (i + 0.5) + (hash(i + 9) - 0.5) * 8, ROW.y + ROW.rise * (i / 3) + (hash(i + 21) - 0.5) * 10);
    g.rotate((hash(i + 40) - 0.5) * 0.12 - 0.035);
    g.font = `bold ${size}px "Times New Roman", Times, Georgia, serif`;
    // Cap height is roughly 0.66 em: put the vertical middle of the figure on the row.
    g.fillText(ch, 0, size * 0.33);
    g.restore();
  });
});
