#!/usr/bin/env node
/**
 * Synthesises the sounds of the house's own events (engine/src/worldEvents.js, introBeat.js) and adds them to both
 * manifests. Same format and method as generate_starter_audio.mjs: 22050 Hz mono WAV, no dependencies, repeatable.
 * An event the manifest already maps to some other file is left alone.
 *
 * Usage: node candlelight_test_01/tools/generate_world_audio.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio');
const SR = 22050, TAU = Math.PI * 2;

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const buf = (s) => new Float32Array(Math.ceil(s * SR));
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Two-pole filter over noise or a signal. `f(t)` and `q` set the band; returns band-pass or low-pass output. */
function svf(input, f, q, type = 'band') {
  const out = new Float32Array(input.length);
  let low = 0, band = 0;
  for (let i = 0; i < input.length; i++) {
    const fc = 2 * Math.sin(Math.PI * Math.min(0.22, (typeof f === 'function' ? f(i / SR) : f) / SR));
    for (let k = 0; k < 2; k++) { const high = input[i] - low - band / q; band += fc * 0.5 * high; low += fc * 0.5 * band; }
    out[i] = type === 'band' ? band : low;
  }
  return out;
}
const noise = (s, seed) => { const r = rng(seed), o = buf(s); for (let i = 0; i < o.length; i++) o[i] = r() * 2 - 1; return o; };
const shape = (b, env) => { for (let i = 0; i < b.length; i++) b[i] *= env(i / SR); return b; };
function add(dst, src, at = 0, gain = 1) { const o = Math.round(at * SR); for (let i = 0; i < src.length && o + i < dst.length; i++) dst[o + i] += src[i] * gain; return dst; }
/** A struck body: decaying partials [frequency, level, decay seconds]. */
function struck(s, partials, attack = 0.001) {
  const o = buf(s);
  for (const [f, g, d] of partials) for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] += Math.sin(TAU * f * t + f) * g * Math.exp(-t / d) * Math.min(1, t / attack); }
  return o;
}
function finish(b, peak) {
  let mean = 0; for (const x of b) mean += x; mean /= b.length;
  let m = 0; for (let i = 0; i < b.length; i++) { b[i] -= mean; m = Math.max(m, Math.abs(b[i])); }
  const fade = Math.min(b.length >> 2, Math.round(0.012 * SR));
  for (let i = 0; i < b.length; i++) b[i] *= (peak / m) * Math.min(1, (b.length - 1 - i) / fade) * Math.min(1, i / 24);
  return b;
}

const SOUNDS = {
  // Iron under load: links slip and stick, each slip exciting the low body of the chain.
  'chain-groan'() {
    const o = buf(3.2), r = rng(11);
    let phase = 0;
    for (let i = 0; i < o.length; i++) {
      const t = i / SR, f = 74 + 16 * Math.sin(t * 5.2) + 9 * Math.sin(t * 13.1);
      phase += f / SR;
      const slip = (phase % 1) < 0.10 ? 1 : 0;
      o[i] = slip * (r() * 0.8 + 0.4) * smooth(0, 0.35, t) * (1 - smooth(1.7, 2.9, t));
    }
    const body = add(add(svf(o, 210, 7), svf(o, 530, 11), 0, 0.7), svf(o, 1240, 14), 0, 0.35);
    for (let k = 0; k < 9; k++) add(body, struck(0.5, [[1310 + r() * 900, 0.5, 0.07], [2790 + r() * 800, 0.3, 0.04], [640 + r() * 80, 0.4, 0.09]]), 0.1 + k * 0.27 + r() * 0.12, 0.05 + r() * 0.06);
    return finish(body, 0.7);
  },
  // The chimney draws: a soft roar that is sucked away, then a low breath.
  'hearth-flare'() {
    const n = noise(3.8, 21), o = svf(n, (t) => 260 + 700 * smooth(0, 0.25, t) * (1 - smooth(0.5, 0.95, t)), 0.9, 'low');
    shape(o, (t) => smooth(0, 0.14, t) * (1 - 0.86 * smooth(0.5, 0.95, t)) * (1 - smooth(2.6, 3.7, t)) * (1 + 0.25 * Math.sin(t * 47) * Math.sin(t * 19)));
    const r = rng(22);
    for (let k = 0; k < 26; k++) add(o, shape(noise(0.02, 300 + k), (t) => Math.exp(-t / 0.003)), r() ** 1.6 * 2.6, 0.05 + 0.15 * r());
    return finish(o, 0.75);
  },
  // A wet, heavy tread on stone: a dull heel, then water pressed out from under the sole.
  'door-footstep-wet'(v) {
    const o = buf(0.62), r = rng(31 + v);
    add(o, struck(0.3, [[62 + v * 5, 1, 0.055], [118 + v * 7, 0.5, 0.035], [205, 0.2, 0.02]], 0.003));
    add(o, shape(svf(noise(0.34, 32 + v), (t) => 1700 - 2600 * t, 1.6), (t) => smooth(0, 0.03, t) * Math.exp(-t / 0.075)), 0.045, 0.55);
    for (let k = 0; k < 6; k++) { const f0 = 500 + r() * 700, b = buf(0.05); let p = 0; for (let i = 0; i < b.length; i++) { const t = i / SR; p += (f0 + 5200 * t) / SR; b[i] = Math.sin(TAU * p) * Math.exp(-t / 0.011); } add(o, b, 0.09 + r() * 0.3, 0.10); }
    return finish(o, 0.8);
  },
  // Silk drawn along plaster, with half a breath in it.
  'portrait-whisper'() {
    const o = svf(noise(2.2, 41), (t) => 3000 + 900 * Math.sin(t * 4.1), 1.2);
    shape(o, (t) => smooth(0, 0.35, t) * (1 - smooth(0.9, 1.7, t)) * (0.6 + 0.4 * Math.sin(t * 31 + 3 * Math.sin(t * 7))));
    const breath = add(svf(noise(2.2, 42), 620, 5), svf(noise(2.2, 43), 1450, 7), 0, 0.6);
    return finish(add(o, shape(breath, (t) => smooth(0.35, 0.8, t) * (1 - smooth(1.05, 1.9, t))), 0, 1.4), 0.38);
  },
  // Wind round iron and glass, and a few drops into standing water.
  'moonlight-wind'() {
    const n = noise(6.5, 51), o = add(svf(n, (t) => 330 + 120 * Math.sin(t * 0.9) + 50 * Math.sin(t * 2.3), 9), svf(n, 180, 1, 'low'), 0, 0.5);
    shape(o, (t) => smooth(0, 1.4, t) * (1 - smooth(4.6, 6.4, t)) * (0.7 + 0.3 * Math.sin(t * 1.7)));
    let m = 0; for (const x of o) m = Math.max(m, Math.abs(x));
    [1.9, 3.35, 4.1].forEach((at, k) => { const b = buf(0.35); let p = 0; for (let i = 0; i < b.length; i++) { const t = i / SR; p += (880 + k * 170 + 900 * (1 - Math.exp(-t * 60))) / SR; b[i] = Math.sin(TAU * p) * Math.exp(-t / 0.05); } add(o, b, at, m * 0.35); });
    return finish(o, 0.6);
  },
  'watch-tick'() {
    const o = buf(0.26);
    for (const [at, g] of [[0, 1], [0.016, 0.45], [0.125, 0.75], [0.140, 0.3]]) add(o, struck(0.05, [[4200, 0.6, 0.004], [6900, 0.5, 0.0025], [2350, 0.4, 0.006]], 0.0002), at, g);
    return finish(o, 0.3);
  },
  // A long iron bolt run home into stone.
  'door-bolt'() {
    const o = buf(1.3);
    add(o, shape(svf(noise(0.3, 71), 900, 3), (t) => smooth(0, 0.05, t) * (1 - smooth(0.2, 0.28, t)) * (0.6 + 0.4 * Math.sin(t * 260))), 0, 0.30);
    add(o, struck(1.0, [[71, 1, 0.13], [128, 0.6, 0.09], [342, 0.35, 0.06], [810, 0.22, 0.045], [1530, 0.12, 0.03]], 0.0015), 0.27);
    add(o, struck(0.3, [[960, 0.3, 0.03], [2210, 0.2, 0.02]]), 0.40, 0.35);
    return finish(o, 0.85);
  },
  // Three turns of an iron winch: a pawl falling over its teeth, the drum complaining, a chain paying out.
  'winch-ratchet'() {
    const o = buf(2.7), r = rng(81);
    for (let k = 0; k < 14; k++) {
      const at = 0.06 + k * 0.165 + r() * 0.012, g = 0.65 + r() * 0.35;
      add(o, struck(0.22, [[410, 0.8, 0.028], [1130, 0.7, 0.020], [2380, 0.45, 0.012], [118, 0.9, 0.045]], 0.0004), at, g);
      add(o, struck(0.10, [[1740 + r() * 500, 0.35, 0.02], [3010, 0.2, 0.012]], 0.0004), at + 0.05 + r() * 0.03, 0.5);
    }
    add(o, shape(svf(noise(2.7, 82), (t) => 260 + 60 * Math.sin(t * 9), 12), (t) => smooth(0, 0.3, t) * (1 - smooth(2.2, 2.6, t)) * (0.6 + 0.4 * Math.sin(t * 38))), 0, 0.8);
    return finish(o, 0.8);
  },
  // A great clock's hour bell heard from under it: hammer, strike note, and a hum that outlasts both.
  'clock-toll'() {
    const f = 98, o = struck(4.6, [[f * 0.5, 0.75, 2.6], [f, 0.9, 1.9], [f * 1.193, 0.5, 1.3], [f * 1.506, 0.34, 0.9], [f * 2.0, 0.55, 0.8], [f * 2.52, 0.24, 0.45], [f * 3.01, 0.22, 0.35], [f * 4.17, 0.16, 0.20], [f * 5.43, 0.12, 0.13]], 0.002);
    for (let i = 0; i < o.length; i++) o[i] *= 1 + 0.10 * Math.sin(TAU * 1.3 * i / SR);
    add(o, shape(noise(0.03, 91), (t) => Math.exp(-t / 0.005)), 0, 0.25);
    return finish(o, 0.85);
  },
  // A hand bell of bronze, struck once and left alone.
  'bell-bronze'() {
    const f = 620, o = struck(3.4, [[f * 0.502, 0.45, 1.5], [f, 0.9, 1.05], [f * 1.003, 0.4, 1.2], [f * 1.19, 0.4, 0.8], [f * 1.505, 0.25, 0.6], [f * 2.0, 0.5, 0.55], [f * 2.67, 0.22, 0.3], [f * 3.02, 0.2, 0.2], [f * 4.1, 0.12, 0.1]], 0.0008);
    return finish(o, 0.6);
  },
  // The same bell with a hand laid on it.
  'bell-dull'() {
    const o = struck(0.5, [[311, 0.7, 0.06], [620, 0.6, 0.045], [738, 0.4, 0.035], [1240, 0.35, 0.02], [150, 0.5, 0.05]], 0.001);
    return finish(add(o, shape(svf(noise(0.2, 95), 500, 2), (t) => Math.exp(-t / 0.03)), 0, 0.5), 0.55);
  },
  // An iron gate lifts somewhere below, and a basin empties itself.
  'sluice-drain'() {
    const o = buf(5.4), r = rng(101);
    add(o, struck(0.9, [[88, 1, 0.16], [207, 0.6, 0.10], [530, 0.3, 0.06], [1210, 0.15, 0.03]], 0.002), 0.05, 0.6);
    const w = add(svf(noise(5.4, 102), (t) => 520 + 180 * Math.sin(t * 3.1) + 260 * t / 5, 1.4), svf(noise(5.4, 103), 1900, 1.1), 0, 0.35);
    add(o, shape(w, (t) => smooth(0.25, 1.1, t) * (1 - smooth(4.2, 5.3, t)) * (0.8 + 0.2 * Math.sin(t * 7.3))), 0, 0.9);
    for (let k = 0; k < 46; k++) {
      const at = 0.6 + r() * 4.4, f0 = 160 + r() * 420 + at * 40, b = buf(0.14); let p = 0;
      for (let i = 0; i < b.length; i++) { const t = i / SR; p += f0 * (1 + 3.2 * t) / SR; b[i] = Math.sin(TAU * p) * Math.exp(-t / 0.035) * Math.min(1, t / 0.004); }
      add(o, b, at, 0.10 + 0.22 * r() * smooth(2.5, 4.8, at));
    }
    return finish(o, 0.7);
  },
};
const VARIANTS = { 'door-footstep-wet': 3 };

function wav(b) {
  const o = Buffer.alloc(44 + b.length * 2);
  o.write('RIFF', 0); o.writeUInt32LE(36 + b.length * 2, 4); o.write('WAVEfmt ', 8); o.writeUInt32LE(16, 16); o.writeUInt16LE(1, 20); o.writeUInt16LE(1, 22);
  o.writeUInt32LE(SR, 24); o.writeUInt32LE(SR * 2, 28); o.writeUInt16LE(2, 32); o.writeUInt16LE(16, 34); o.write('data', 36); o.writeUInt32LE(b.length * 2, 40);
  for (let i = 0; i < b.length; i++) o.writeInt16LE(Math.round(Math.max(-1, Math.min(1, b[i])) * 32767), 44 + i * 2);
  return o;
}

const added = {};
for (const [name, make] of Object.entries(SOUNDS)) {
  const n = VARIANTS[name] ?? 1, files = [];
  for (let v = 0; v < n; v++) {
    const rel = n > 1 ? `starter/${name}-0${v + 1}.wav` : `starter/${name}.wav`, data = make(v);
    if (data.some((x) => !Number.isFinite(x))) throw new Error(`${name}: not a number`);
    fs.writeFileSync(path.join(AUDIO, rel), wav(data));
    files.push(rel);
  }
  added[name] = n > 1 ? files : files[0];
}
for (const file of ['sounds.json', 'sounds.starter.json']) {
  const at = path.join(AUDIO, file), { reverbs, ...events } = JSON.parse(fs.readFileSync(at, 'utf8'));
  fs.writeFileSync(at, `${JSON.stringify({ ...events, ...Object.fromEntries(Object.entries(added).filter(([k]) => !events[k])), ...(reverbs ? { reverbs } : {}) }, null, 2)}\n`);
}
console.log(`${Object.values(added).flat().length} files for ${Object.keys(added).length} events`);
