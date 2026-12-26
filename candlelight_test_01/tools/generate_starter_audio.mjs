#!/usr/bin/env node
/**
 * Procedural Starter Audio Synthesizer for Candlelight Manor
 * Zero external dependencies — pure Node.js 22 Float32Array DSP -> 16-bit PCM WAV.
 *
 * Outputs:
 *   - candlelight_test_01/audio/starter/*.wav       (22050 Hz mono)
 *   - candlelight_test_01/audio/starter/ir/*.wav    (22050 Hz stereo)
 *   - candlelight_test_01/audio/sounds.starter.json
 *
 * Usage:
 *   node candlelight_test_01/tools/generate_starter_audio.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(ROOT, 'audio');
const STARTER_DIR = path.join(AUDIO_DIR, 'starter');
const IR_DIR = path.join(STARTER_DIR, 'ir');
const MANIFEST_PATH = path.join(AUDIO_DIR, 'sounds.starter.json');

const SR = 22050;
const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------------------
// Deterministic PRNG (FNV-1a string hash -> Mulberry32)
// ---------------------------------------------------------------------------
function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let a = (typeof seed === 'string' ? hashString(seed) : seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng, min, max) {
  return min + (max - min) * rng();
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// ---------------------------------------------------------------------------
// Noise & Filter DSP Primitives
// ---------------------------------------------------------------------------
function createPinkGen(rng) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    const w = rng() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    const out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    return out * 0.16;
  };
}

function createBrownGen(rng) {
  let last = 0;
  return () => {
    const w = rng() * 2 - 1;
    last = (last + 0.045 * w) / 1.045;
    return clamp(last * 3.5, -1, 1);
  };
}

class Biquad {
  constructor(type = 'lowpass', freq = 1000, q = 0.707, gainDb = 0) {
    this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0;
    this.z1 = 0; this.z2 = 0;
    this.set(type, freq, q, gainDb);
  }

  set(type, freq, q = 0.707, gainDb = 0) {
    const fc = clamp(freq, 18, SR * 0.46);
    const Q = Math.max(0.1, q);
    const w0 = (TWO_PI * fc) / SR;
    const cosw = Math.cos(w0);
    const sinw = Math.sin(w0);
    const alpha = sinw / (2 * Q);
    let b0, b1, b2, a0, a1, a2;

    if (type === 'lowpass') {
      b0 = (1 - cosw) * 0.5;
      b1 = 1 - cosw;
      b2 = (1 - cosw) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else if (type === 'highpass') {
      b0 = (1 + cosw) * 0.5;
      b1 = -(1 + cosw);
      b2 = (1 + cosw) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else if (type === 'bandpass') {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else if (type === 'notch') {
      b0 = 1;
      b1 = -2 * cosw;
      b2 = 1;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else if (type === 'peaking') {
      const A = Math.pow(10, gainDb / 40);
      b0 = 1 + alpha * A;
      b1 = -2 * cosw;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosw;
      a2 = 1 - alpha / A;
    } else if (type === 'lowshelf') {
      const A = Math.pow(10, gainDb / 40);
      const sqrtA = Math.sqrt(A);
      const twoSqrtAAlpha = 2 * sqrtA * alpha;
      b0 = A * ((A + 1) - (A - 1) * cosw + twoSqrtAAlpha);
      b1 = 2 * A * ((A - 1) - (A + 1) * cosw);
      b2 = A * ((A + 1) - (A - 1) * cosw - twoSqrtAAlpha);
      a0 = (A + 1) + (A - 1) * cosw + twoSqrtAAlpha;
      a1 = -2 * ((A - 1) + (A + 1) * cosw);
      a2 = (A + 1) + (A - 1) * cosw - twoSqrtAAlpha;
    } else {
      // highshelf
      const A = Math.pow(10, gainDb / 40);
      const sqrtA = Math.sqrt(A);
      const twoSqrtAAlpha = 2 * sqrtA * alpha;
      b0 = A * ((A + 1) + (A - 1) * cosw + twoSqrtAAlpha);
      b1 = -2 * A * ((A - 1) + (A + 1) * cosw);
      b2 = A * ((A + 1) + (A - 1) * cosw - twoSqrtAAlpha);
      a0 = (A + 1) - (A - 1) * cosw + twoSqrtAAlpha;
      a1 = 2 * ((A - 1) - (A + 1) * cosw);
      a2 = (A + 1) - (A - 1) * cosw - twoSqrtAAlpha;
    }

    const inv = 1 / a0;
    this.b0 = b0 * inv;
    this.b1 = b1 * inv;
    this.b2 = b2 * inv;
    this.a1 = a1 * inv;
    this.a2 = a2 * inv;
    return this;
  }

  process(x) {
    const out = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * out + this.z2;
    this.z2 = this.b2 * x - this.a2 * out;
    return out;
  }

  reset() {
    this.z1 = 0;
    this.z2 = 0;
  }
}

function filterInPlace(buf, type, freq, q = 0.707, gainDb = 0) {
  const f = new Biquad(type, freq, q, gainDb);
  for (let i = 0; i < buf.length; i++) buf[i] = f.process(buf[i]);
  return buf;
}

function removeMean(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  const mean = sum / buf.length;
  for (let i = 0; i < buf.length; i++) buf[i] -= mean;
  return buf;
}

function dcBlock(buf, r = 0.995) {
  let x1 = 0, y1 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    const y = x - x1 + r * y1;
    x1 = x;
    y1 = y;
    buf[i] = y;
  }
  return buf;
}

function softClip(buf, drive = 1.6) {
  const norm = Math.tanh(drive);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = Math.tanh(buf[i] * drive) / norm;
  }
  return buf;
}

function applyEdgeFades(buf, fadeInSec = 0.002, fadeOutSec = 0.012) {
  const fi = Math.min(buf.length, Math.max(1, Math.round(fadeInSec * SR)));
  const fo = Math.min(buf.length, Math.max(1, Math.round(fadeOutSec * SR)));
  for (let i = 0; i < fi; i++) buf[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fi);
  for (let i = 0; i < fo; i++) {
    const idx = buf.length - 1 - i;
    buf[idx] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fo);
  }
  return buf;
}

function normalizePeak(buf, target = 0.8) {
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (!Number.isFinite(a)) throw new Error(`Non-finite sample at index ${i}`);
    if (a > peak) peak = a;
  }
  if (peak < 1e-6) throw new Error('Generated silent buffer');
  const g = target / peak;
  for (let i = 0; i < buf.length; i++) buf[i] *= g;
  return buf;
}

function makeBuf(sec) {
  return new Float32Array(Math.max(64, Math.round(sec * SR)));
}

function addModal(buf, modes, startSec = 0, gain = 1) {
  const start = Math.round(startSec * SR);
  for (const m of modes) {
    const f0 = m.f;
    const f1 = m.fEnd ?? f0;
    const amp = (m.amp ?? 1) * gain;
    const dec = m.decay ?? 0.05;
    const len = Math.min(buf.length - start, Math.round(dec * 6.5 * SR));
    if (len <= 0) continue;
    const phase0 = m.phase ?? 0;
    const attack = Math.max(1, Math.round((m.attack ?? 0.0012) * SR));
    let phase = phase0;
    for (let i = 0; i < len; i++) {
      const idx = start + i;
      if (idx < 0 || idx >= buf.length) continue;
      const t = i / SR;
      const env = (i < attack ? i / attack : 1) * Math.exp(-t / dec);
      const frac = Math.min(1, t / (dec * 2.5));
      const f = f0 + (f1 - f0) * frac;
      phase += (TWO_PI * f) / SR;
      buf[idx] += Math.sin(phase) * env * amp;
    }
  }
}

function addNoiseBurst(buf, rng, opts) {
  const {
    startSec = 0,
    durSec = 0.05,
    amp = 1,
    noise = 'white',
    filterType = 'bandpass',
    f0 = 1500,
    f1 = f0,
    q = 1.2,
    attackSec = 0.002,
    decayPow = 2.0,
    wrap = false,
  } = opts;
  const start = Math.round(startSec * SR);
  const len = Math.max(8, Math.round(durSec * SR));
  const atk = Math.max(1, Math.round(attackSec * SR));
  const pink = noise === 'pink' ? createPinkGen(rng) : null;
  const brown = noise === 'brown' ? createBrownGen(rng) : null;
  const filt = filterType ? new Biquad(filterType, f0, q) : null;

  for (let i = 0; i < len; i++) {
    const rawIdx = start + i;
    const idx = wrap ? ((rawIdx % buf.length) + buf.length) % buf.length : rawIdx;
    if (idx < 0 || idx >= buf.length) continue;
    const u = i / len;
    const env = i < atk ? i / atk : Math.pow(Math.max(0, 1 - (i - atk) / Math.max(1, len - atk)), decayPow);
    let n = pink ? pink() : brown ? brown() : rng() * 2 - 1;
    if (filt) {
      if (f1 !== f0 && (i & 7) === 0) filt.set(filterType, lerp(f0, f1, u), q);
      n = filt.process(n);
    }
    buf[idx] += n * env * amp;
  }
}

function addEchoes(buf, taps) {
  const dry = new Float32Array(buf);
  for (const [delaySec, gain, lpHz = 2800] of taps) {
    const d = Math.round(delaySec * SR);
    const lp = new Biquad('lowpass', lpHz, 0.7);
    for (let i = d; i < buf.length; i++) {
      buf[i] += lp.process(dry[i - d]) * gain;
    }
  }
}

/**
 * Generates seamless looped mono buffer by generating duration + fadeSec
 * and applying an equal-power tail->head crossfade.
 */
function makeSeamlessLoop(durSec, fadeSec, fillFn) {
  const N = Math.round(durSec * SR);
  const F = Math.round(fadeSec * SR);
  const raw = new Float32Array(N + F);
  fillFn(raw, N + F);
  const out = new Float32Array(N);
  for (let i = 0; i < F; i++) {
    const u = i / F;
    const wHead = Math.sin(u * Math.PI * 0.5);
    const wTail = Math.cos(u * Math.PI * 0.5);
    out[i] = raw[i] * wHead + raw[N + i] * wTail;
  }
  for (let i = F; i < N; i++) {
    out[i] = raw[i];
  }
  return out;
}

// ---------------------------------------------------------------------------
// 16-bit PCM WAV Encoder
// ---------------------------------------------------------------------------
function writeWav(filePath, channels, sampleRate = SR) {
  const numChannels = channels.length;
  const numFrames = channels[0].length;
  const bytesPerSample = 2;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buf.writeUInt16LE(numChannels * bytesPerSample, 32);
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  let off = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = clamp(channels[ch][i], -1, 1);
      buf.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), off);
      off += 2;
    }
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
  return buf.length;
}

// ---------------------------------------------------------------------------
// Synthesis Recipes
// ---------------------------------------------------------------------------

// --- FOOTSTEPS ---
function synthFootstep(surface, pace, variant) {
  const rng = makeRng(`footstep-${surface}-${pace}-${variant}`);
  const isJog = pace === 'jog';
  const isCrouch = pace === 'crouch';

  const dur = surface === 'wood'
    ? (isCrouch ? 0.31 : isJog ? 0.27 : 0.29)
    : surface === 'stone'
      ? (isCrouch ? 0.29 : isJog ? 0.25 : 0.27)
      : (isCrouch ? 0.24 : isJog ? 0.23 : 0.25);
  const buf = makeBuf(dur);

  const pitchMult = [0.93, 1.0, 1.09][variant - 1] * randRange(rng, 0.97, 1.03);
  const gainScale = isCrouch ? 0.38 : isJog ? 0.85 : 0.68;
  const toeDelay = isCrouch ? randRange(rng, 0.085, 0.115) : isJog ? randRange(rng, 0.048, 0.068) : randRange(rng, 0.068, 0.095);

  if (surface === 'stone') {
    // Crisp limestone heel strike + hard boot sole resonance + grit scrape
    const heelAmp = isCrouch ? 0.45 : isJog ? 1.15 : 0.9;
    addModal(buf, [
      { f: 155 * pitchMult, fEnd: 68 * pitchMult, amp: 0.72 * heelAmp, decay: isJog ? 0.036 : 0.028 },
      { f: 520 * pitchMult, amp: 0.24 * heelAmp, decay: 0.022 },
      { f: 960 * pitchMult, amp: 0.20 * heelAmp, decay: 0.017 },
      { f: 1540 * pitchMult, amp: 0.14 * heelAmp, decay: 0.013 },
    ], 0.008);
    // Sharp hard heel click
    addNoiseBurst(buf, rng, {
      startSec: 0.007,
      durSec: isCrouch ? 0.022 : 0.018,
      amp: isCrouch ? 0.28 : isJog ? 1.1 : 0.78,
      noise: 'white',
      filterType: 'bandpass',
      f0: randRange(rng, 2200, 3200) * pitchMult,
      q: 1.1,
      attackSec: 0.0008,
      decayPow: 2.8,
    });
    // Limestone mineral grit / micro-scrape
    addNoiseBurst(buf, rng, {
      startSec: 0.012,
      durSec: isCrouch ? 0.095 : 0.075,
      amp: isCrouch ? 0.22 : isJog ? 0.62 : 0.36,
      noise: 'white',
      filterType: 'bandpass',
      f0: randRange(rng, 2600, 3900) * pitchMult,
      f1: 1850 * pitchMult,
      q: 1.4,
      attackSec: 0.006,
      decayPow: 2.2,
    });
    // Toe roll tap
    addModal(buf, [
      { f: 240 * pitchMult, fEnd: 115 * pitchMult, amp: 0.35 * heelAmp, decay: 0.024 },
      { f: 780 * pitchMult, amp: 0.14 * heelAmp, decay: 0.014 },
    ], 0.008 + toeDelay);
    addNoiseBurst(buf, rng, {
      startSec: 0.008 + toeDelay,
      durSec: 0.045,
      amp: isCrouch ? 0.18 : 0.38,
      noise: 'pink',
      filterType: 'bandpass',
      f0: randRange(rng, 1600, 2400) * pitchMult,
      q: 1.0,
      attackSec: 0.003,
      decayPow: 2.2,
    });
    // Subtle vaulted hall stone micro-reflection
    addEchoes(buf, [[0.032, 0.14, 2400], [0.068, 0.08, 1700]]);
  } else if (surface === 'wood') {
    // Warm hollow plank thump + resonant cavity + subtle creak (walk/jog only)
    const hitAmp = isCrouch ? 0.5 : isJog ? 1.15 : 0.88;
    addModal(buf, [
      { f: 118 * pitchMult, fEnd: 54 * pitchMult, amp: 0.92 * hitAmp, decay: isJog ? 0.062 : 0.048 },
      { f: 215 * pitchMult, fEnd: 175 * pitchMult, amp: 0.44 * hitAmp, decay: 0.055 },
      { f: 345 * pitchMult, amp: 0.25 * hitAmp, decay: 0.040 },
      { f: 525 * pitchMult, amp: 0.12 * hitAmp, decay: 0.028 },
    ], 0.009);
    // Leather boot knock
    addNoiseBurst(buf, rng, {
      startSec: 0.008,
      durSec: 0.028,
      amp: isCrouch ? 0.20 : 0.55,
      noise: 'pink',
      filterType: 'bandpass',
      f0: randRange(rng, 700, 1250) * pitchMult,
      q: 1.0,
      attackSec: 0.001,
      decayPow: 2.5,
    });
    // Toe hollow knock
    addModal(buf, [
      { f: 148 * pitchMult, fEnd: 82 * pitchMult, amp: 0.45 * hitAmp, decay: 0.042 },
      { f: 280 * pitchMult, amp: 0.20 * hitAmp, decay: 0.032 },
    ], 0.010 + toeDelay);
    // Subtle hardwood creak on walk (variants 1,3) and jog (all) — crouch stays creak-free
    if ((pace === 'walk' && variant !== 2) || isJog) {
      const creakStart = randRange(rng, 0.055, 0.115);
      const creakDur = randRange(rng, 0.065, 0.11);
      const creakFreq = randRange(rng, 420, 740) * pitchMult;
      const start = Math.round(creakStart * SR);
      const len = Math.round(creakDur * SR);
      const bp = new Biquad('bandpass', creakFreq * 1.4, 3.8);
      let nextPulse = 0;
      for (let i = 0; i < len && start + i < buf.length; i++) {
        const u = i / len;
        let imp = 0;
        if (i >= nextPulse) {
          imp = 1.0;
          const rate = lerp(32, 68, Math.sin(u * Math.PI)) * randRange(rng, 0.8, 1.25);
          nextPulse = i + Math.max(4, Math.round(SR / rate));
        }
        const env = Math.sin(u * Math.PI) * (isJog ? 0.34 : 0.24);
        buf[start + i] += bp.process(imp) * env;
      }
    }
    addEchoes(buf, [[0.024, 0.12, 1600]]);
  } else {
    // Rug: muffled wool-damped thump + soft cloth brush
    const thumpAmp = isCrouch ? 0.48 : isJog ? 1.05 : 0.78;
    addModal(buf, [
      { f: 88 * pitchMult, fEnd: 46 * pitchMult, amp: 0.85 * thumpAmp, decay: 0.044 },
      { f: 142 * pitchMult, fEnd: 92 * pitchMult, amp: 0.32 * thumpAmp, decay: 0.036 },
    ], 0.014);
    addNoiseBurst(buf, rng, {
      startSec: 0.008,
      durSec: isCrouch ? 0.095 : 0.075,
      amp: isCrouch ? 0.45 : isJog ? 1.0 : 0.72,
      noise: 'brown',
      filterType: 'lowpass',
      f0: isCrouch ? 420 : isJog ? 720 : 540,
      f1: 310,
      q: 0.7,
      attackSec: 0.014,
      decayPow: 1.9,
    });
    addNoiseBurst(buf, rng, {
      startSec: 0.020 + toeDelay * 0.8,
      durSec: 0.085,
      amp: isCrouch ? 0.28 : 0.50,
      noise: 'pink',
      filterType: 'bandpass',
      f0: randRange(rng, 580, 960) * pitchMult,
      f1: 420,
      q: 0.9,
      attackSec: 0.012,
      decayPow: 2.0,
    });
  }

  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.022);
  return normalizePeak(buf, gainScale);
}

function synthLandSoft() {
  const rng = makeRng('land-soft');
  const buf = makeBuf(0.30);
  // Dual slightly staggered boot drop + weight absorption
  for (const [off, a] of [[0.008, 1.0], [0.024, 0.78]]) {
    addModal(buf, [
      { f: 112, fEnd: 42, amp: 0.9 * a, decay: 0.068 },
      { f: 225, fEnd: 120, amp: 0.35 * a, decay: 0.045 },
      { f: 640, amp: 0.14 * a, decay: 0.018 },
    ], off);
    addNoiseBurst(buf, rng, {
      startSec: off,
      durSec: 0.065,
      amp: 0.55 * a,
      noise: 'pink',
      filterType: 'lowpass',
      f0: 1500,
      f1: 500,
      attackSec: 0.002,
      decayPow: 2.3,
    });
  }
  addNoiseBurst(buf, rng, {
    startSec: 0.045,
    durSec: 0.16,
    amp: 0.26,
    noise: 'white',
    filterType: 'bandpass',
    f0: 1200,
    f1: 650,
    q: 1.0,
    attackSec: 0.018,
    decayPow: 1.8,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.025);
  return normalizePeak(buf, 0.74);
}

function synthCrouchCloth() {
  const rng = makeRng('crouch-cloth');
  const buf = makeBuf(0.38);
  addNoiseBurst(buf, rng, {
    startSec: 0.01,
    durSec: 0.20,
    amp: 0.75,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 680,
    f1: 1550,
    q: 1.15,
    attackSec: 0.045,
    decayPow: 1.6,
  });
  addNoiseBurst(buf, rng, {
    startSec: 0.14,
    durSec: 0.21,
    amp: 0.58,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 1450,
    f1: 620,
    q: 1.05,
    attackSec: 0.035,
    decayPow: 1.8,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.008, 0.035);
  return normalizePeak(buf, 0.44);
}

// --- SEAMLESS ROOM AMBIENCES (8.0 s mono) ---
function synthAmbience(kind) {
  const rng = makeRng(`ambience-${kind}`);
  const dur = 8.0;
  const fade = 1.4;

  const buf = makeSeamlessLoop(dur, fade, (out, N) => {
    const brown = createBrownGen(rng);
    const pink = createPinkGen(rng);

    const lpAir = new Biquad('lowpass', kind === 'hall' ? 210 : kind === 'parlor' ? 260 : 340, 0.7);
    const bpMid = new Biquad('bandpass', kind === 'hall' ? 145 : kind === 'study' ? 420 : kind === 'safe-room' ? 280 : 320, kind === 'hall' ? 2.4 : 0.9);
    const bpDraft = new Biquad('bandpass', kind === 'hall' ? 380 : 620, 3.2);

    for (let i = 0; i < N; i++) {
      const t = i / SR;
      const slowA = 0.5 + 0.5 * Math.sin(TWO_PI * 0.23 * t + 0.4);
      const slowB = 0.5 + 0.5 * Math.sin(TWO_PI * 0.41 * t + 1.9);
      const flick = 0.5 + 0.5 * Math.sin(TWO_PI * 3.1 * t + Math.sin(TWO_PI * 0.73 * t) * 1.4);

      const b = brown();
      const p = pink();

      if (kind === 'hall') {
        const air = lpAir.process(b) * (0.68 + 0.24 * slowA);
        const vault = bpMid.process(p) * (0.34 + 0.16 * slowB);
        if ((i & 31) === 0) bpDraft.set('bandpass', 320 + 140 * slowA, 3.6);
        const draft = bpDraft.process(p) * (0.09 + 0.09 * slowB);
        out[i] = air + vault + draft;
      } else if (kind === 'study') {
        const hearthLow = lpAir.process(b) * (0.62 + 0.28 * slowA * flick);
        const flame = bpMid.process(p) * (0.45 + 0.40 * flick * slowB);
        const room = bpDraft.process(p) * 0.08;
        out[i] = hearthLow + flame + room;
      } else if (kind === 'parlor') {
        const hush = lpAir.process(b) * (0.52 + 0.14 * slowA);
        const drape = bpMid.process(p) * (0.18 + 0.08 * slowB);
        out[i] = hush + drape;
      } else if (kind === 'safe-room') {
        const stove = lpAir.process(b) * (0.65 + 0.20 * slowA);
        const glow = bpMid.process(p) * (0.34 + 0.18 * flick);
        // Subtle comforting warm fifth woven ultra-softly beneath the stove air
        const warmDrone = (Math.sin(TWO_PI * 110 * t) * 0.012 + Math.sin(TWO_PI * 164.81 * t) * 0.008) * (0.7 + 0.3 * slowB);
        out[i] = stove + glow + warmDrone;
      } else {
        // default 'ambience' (fire + warm room)
        const roomLow = lpAir.process(b) * (0.64 + 0.22 * slowA);
        const flame = bpMid.process(p) * (0.36 + 0.28 * flick);
        const draft = bpDraft.process(p) * (0.06 + 0.05 * slowB);
        out[i] = roomLow + flame + draft;
      }
    }

    // Add realistic fireplace embers, crackles, pops, and room ticks
    if (kind === 'study' || kind === 'default' || kind === 'safe-room') {
      const crackleCount = kind === 'study' ? 115 : kind === 'default' ? 68 : 42;
      const popCount = kind === 'study' ? 14 : kind === 'default' ? 7 : 3;
      for (let k = 0; k < crackleCount; k++) {
        addNoiseBurst(out, rng, {
          startSec: randRange(rng, 0.05, (N / SR) - 0.1),
          durSec: randRange(rng, 0.004, 0.016),
          amp: randRange(rng, 0.12, kind === 'safe-room' ? 0.28 : 0.42),
          noise: 'white',
          filterType: 'bandpass',
          f0: randRange(rng, 1800, 5600),
          q: randRange(rng, 1.5, 3.6),
          attackSec: 0.0005,
          decayPow: 2.6,
        });
      }
      for (let k = 0; k < popCount; k++) {
        const ps = randRange(rng, 0.1, (N / SR) - 0.15);
        addModal(out, [
          { f: randRange(rng, 850, 1850), amp: randRange(rng, 0.18, 0.36), decay: 0.010 },
          { f: randRange(rng, 2200, 4100), amp: randRange(rng, 0.14, 0.28), decay: 0.006 },
        ], ps);
        addNoiseBurst(out, rng, {
          startSec: ps,
          durSec: 0.022,
          amp: randRange(rng, 0.26, kind === 'safe-room' ? 0.36 : 0.56),
          noise: 'white',
          filterType: 'highpass',
          f0: randRange(rng, 1600, 3200),
          attackSec: 0.0004,
          decayPow: 3.0,
        });
      }
    }

    if (kind === 'study') {
      // Very subtle distant clock escapement ticks (1 per second)
      for (let s = 0; s < Math.floor(N / SR); s++) {
        const tickPos = s + 0.25;
        const hi = s % 2 === 0 ? 1180 : 1040;
        addModal(out, [
          { f: hi, amp: 0.032, decay: 0.011 },
          { f: 420, amp: 0.022, decay: 0.018 },
        ], tickPos);
      }
    }

    if (kind === 'hall') {
      // Sparse far candle taper flicks + deep air swell resonance
      for (let k = 0; k < 18; k++) {
        addNoiseBurst(out, rng, {
          startSec: randRange(rng, 0.1, (N / SR) - 0.2),
          durSec: randRange(rng, 0.005, 0.014),
          amp: randRange(rng, 0.06, 0.16),
          noise: 'white',
          filterType: 'bandpass',
          f0: randRange(rng, 2200, 4800),
          q: 2.2,
          attackSec: 0.0006,
          decayPow: 2.5,
        });
      }
    }

    if (kind === 'parlor') {
      // Two tiny distant old-timber settling ticks
      for (const ts of [2.1, 5.8]) {
        addModal(out, [
          { f: randRange(rng, 520, 820), amp: 0.10, decay: 0.018 },
          { f: randRange(rng, 210, 340), amp: 0.08, decay: 0.028 },
        ], ts);
      }
    }
  });

  removeMean(buf);
  const target = kind === 'parlor' ? 0.34 : kind === 'hall' ? 0.42 : kind === 'safe-room' ? 0.40 : 0.48;
  return normalizePeak(buf, target);
}

// --- UI EVENTS ---
function synthPickup() {
  const rng = makeRng('pickup');
  const buf = makeBuf(0.40);
  // Crisp hand brush + warm tactile brass/glass glint chime
  addNoiseBurst(buf, rng, {
    startSec: 0.005,
    durSec: 0.095,
    amp: 0.38,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 1100,
    f1: 2200,
    q: 1.1,
    attackSec: 0.012,
    decayPow: 1.9,
  });
  addModal(buf, [
    { f: 659.25, amp: 0.32, decay: 0.12 },
    { f: 987.77, amp: 0.24, decay: 0.16 },
    { f: 1318.51, amp: 0.16, decay: 0.19 },
  ], 0.025);
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.03);
  return normalizePeak(buf, 0.62);
}

function synthExamineOpen() {
  const rng = makeRng('examine-open');
  const buf = makeBuf(0.32);
  addNoiseBurst(buf, rng, {
    startSec: 0.008,
    durSec: 0.22,
    amp: 0.72,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 850,
    f1: 2650,
    q: 1.25,
    attackSec: 0.032,
    decayPow: 1.7,
  });
  addModal(buf, [{ f: 340, amp: 0.16, decay: 0.055 }, { f: 510, amp: 0.12, decay: 0.07 }], 0.02);
  dcBlock(buf);
  applyEdgeFades(buf, 0.004, 0.028);
  return normalizePeak(buf, 0.56);
}

function synthExamineClose() {
  const rng = makeRng('examine-close');
  const buf = makeBuf(0.28);
  addNoiseBurst(buf, rng, {
    startSec: 0.006,
    durSec: 0.17,
    amp: 0.65,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 2100,
    f1: 680,
    q: 1.2,
    attackSec: 0.02,
    decayPow: 1.8,
  });
  addModal(buf, [{ f: 220, fEnd: 150, amp: 0.28, decay: 0.042 }], 0.085);
  dcBlock(buf);
  applyEdgeFades(buf, 0.004, 0.025);
  return normalizePeak(buf, 0.54);
}

function synthBagOpen() {
  const rng = makeRng('bag-open');
  const buf = makeBuf(0.44);
  // Leather flap rub + tiny brass clasp unclip
  addModal(buf, [
    { f: 2450, amp: 0.22, decay: 0.024 },
    { f: 3920, amp: 0.16, decay: 0.018 },
  ], 0.015);
  addNoiseBurst(buf, rng, {
    startSec: 0.035,
    durSec: 0.30,
    amp: 0.78,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 540,
    f1: 1280,
    q: 1.0,
    attackSec: 0.04,
    decayPow: 1.6,
  });
  addNoiseBurst(buf, rng, {
    startSec: 0.12,
    durSec: 0.18,
    amp: 0.32,
    noise: 'white',
    filterType: 'bandpass',
    f0: 1900,
    f1: 1200,
    q: 1.5,
    attackSec: 0.02,
    decayPow: 2.0,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.005, 0.035);
  return normalizePeak(buf, 0.62);
}

function synthBagClose() {
  const rng = makeRng('bag-close');
  const buf = makeBuf(0.36);
  addNoiseBurst(buf, rng, {
    startSec: 0.008,
    durSec: 0.20,
    amp: 0.70,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 1200,
    f1: 520,
    q: 1.05,
    attackSec: 0.025,
    decayPow: 1.7,
  });
  addModal(buf, [
    { f: 165, fEnd: 92, amp: 0.45, decay: 0.045 },
    { f: 2150, amp: 0.26, decay: 0.018 },
    { f: 3480, amp: 0.20, decay: 0.015 },
  ], 0.185);
  dcBlock(buf);
  applyEdgeFades(buf, 0.004, 0.03);
  return normalizePeak(buf, 0.64);
}

function synthNoteAdded() {
  const rng = makeRng('note-added');
  const buf = makeBuf(0.58);
  // 3 rapid fountain-pen nib scratches across cotton rag paper
  for (const [s, d, f] of [[0.015, 0.075, 3600], [0.105, 0.06, 4200], [0.18, 0.085, 3300]]) {
    addNoiseBurst(buf, rng, {
      startSec: s,
      durSec: d,
      amp: 0.34,
      noise: 'white',
      filterType: 'bandpass',
      f0: f,
      f1: f * 0.8,
      q: 2.0,
      attackSec: 0.006,
      decayPow: 1.8,
    });
  }
  // Delicate warm ink chime
  addModal(buf, [
    { f: 523.25, amp: 0.24, decay: 0.18, attack: 0.015 },
    { f: 783.99, amp: 0.20, decay: 0.22, attack: 0.020 },
    { f: 1046.5, amp: 0.11, decay: 0.20, attack: 0.025 },
  ], 0.14);
  dcBlock(buf);
  applyEdgeFades(buf, 0.004, 0.04);
  return normalizePeak(buf, 0.60);
}

// --- LIGHTS & TOOLS ---
function synthEquipCandle() {
  const rng = makeRng('equip-candle');
  const buf = makeBuf(0.78);
  // Matchbox striker scrape
  addNoiseBurst(buf, rng, {
    startSec: 0.03,
    durSec: 0.15,
    amp: 0.65,
    noise: 'white',
    filterType: 'bandpass',
    f0: 2100,
    f1: 4400,
    q: 1.4,
    attackSec: 0.025,
    decayPow: 1.3,
  });
  // Phosphorus flare pop
  addNoiseBurst(buf, rng, {
    startSec: 0.17,
    durSec: 0.18,
    amp: 1.0,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 2900,
    f1: 920,
    q: 0.9,
    attackSec: 0.008,
    decayPow: 1.8,
  });
  // Warm candle ignition whoosh & tiny wick hiss
  addNoiseBurst(buf, rng, {
    startSec: 0.19,
    durSec: 0.48,
    amp: 0.58,
    noise: 'brown',
    filterType: 'bandpass',
    f0: 540,
    f1: 280,
    q: 0.85,
    attackSec: 0.045,
    decayPow: 2.0,
  });
  // Tiny brass chamberstick clink
  addModal(buf, [
    { f: 1680, amp: 0.14, decay: 0.055 },
    { f: 2890, amp: 0.10, decay: 0.040 },
  ], 0.015);
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.045);
  return normalizePeak(buf, 0.72);
}

function synthEquipBullseye() {
  const rng = makeRng('equip-bullseye_lantern');
  const buf = makeBuf(0.42);
  // Brass handle clink
  addModal(buf, [
    { f: 1920, amp: 0.34, decay: 0.065 },
    { f: 3260, amp: 0.22, decay: 0.048 },
    { f: 4720, amp: 0.14, decay: 0.032 },
  ], 0.02);
  // Curved shutter slide scrape
  addNoiseBurst(buf, rng, {
    startSec: 0.10,
    durSec: 0.11,
    amp: 0.50,
    noise: 'white',
    filterType: 'bandpass',
    f0: 2100,
    f1: 3800,
    q: 2.4,
    attackSec: 0.012,
    decayPow: 1.5,
  });
  // Crisp brass shutter detent click
  addModal(buf, [
    { f: 2480, amp: 0.48, decay: 0.026 },
    { f: 4120, amp: 0.34, decay: 0.018 },
    { f: 680, amp: 0.28, decay: 0.020 },
  ], 0.205);
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.025);
  return normalizePeak(buf, 0.72);
}

function synthEquipLantern() {
  const rng = makeRng('equip-lantern');
  const buf = makeBuf(0.72);
  // Glass hurricane globe clink
  addModal(buf, [
    { f: 1840, amp: 0.30, decay: 0.11 },
    { f: 2980, amp: 0.22, decay: 0.085 },
    { f: 4360, amp: 0.14, decay: 0.06 },
  ], 0.025);
  // Brass wick-winder quick stick-slip squeak
  const start = Math.round(0.14 * SR);
  const len = Math.round(0.22 * SR);
  const bp = new Biquad('bandpass', 2450, 5.2);
  let nextP = 0;
  for (let i = 0; i < len; i++) {
    const u = i / len;
    let imp = 0;
    if (i >= nextP) {
      imp = 1;
      nextP = i + Math.round(SR / lerp(75, 130, Math.sin(u * Math.PI)));
    }
    buf[start + i] += bp.process(imp) * Math.sin(u * Math.PI) * 0.22;
  }
  // Soft oil-flame puff
  addNoiseBurst(buf, rng, {
    startSec: 0.33,
    durSec: 0.32,
    amp: 0.62,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 620,
    f1: 260,
    q: 0.9,
    attackSec: 0.04,
    decayPow: 1.9,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.04);
  return normalizePeak(buf, 0.70);
}

function synthShutter(open) {
  const rng = makeRng(open ? 'shutter-open' : 'shutter-close');
  const buf = makeBuf(0.20);
  addNoiseBurst(buf, rng, {
    startSec: 0.008,
    durSec: 0.095,
    amp: 0.56,
    noise: 'white',
    filterType: 'bandpass',
    f0: open ? 1850 : 3650,
    f1: open ? 3950 : 1650,
    q: 2.8,
    attackSec: 0.008,
    decayPow: 1.5,
  });
  addModal(buf, open
    ? [{ f: 2620, amp: 0.45, decay: 0.024 }, { f: 4280, amp: 0.32, decay: 0.017 }, { f: 740, amp: 0.24, decay: 0.018 }]
    : [{ f: 1980, amp: 0.52, decay: 0.018 }, { f: 3440, amp: 0.34, decay: 0.014 }, { f: 490, fEnd: 280, amp: 0.44, decay: 0.024 }],
  open ? 0.092 : 0.072);
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.018);
  return normalizePeak(buf, open ? 0.70 : 0.74);
}

function synthLanternCreak() {
  const rng = makeRng('lantern-creak');
  const buf = makeBuf(0.34);
  const start = Math.round(0.03 * SR);
  const len = Math.round(0.24 * SR);
  const bp = new Biquad('bandpass', 2180, 6.5);
  let nextP = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const u = i / len;
    if ((i & 15) === 0) bp.set('bandpass', lerp(1950, 2650, Math.sin(u * Math.PI)), 6.5);
    let imp = 0;
    if (i >= nextP) {
      imp = 1;
      nextP = i + Math.max(4, Math.round(SR / (lerp(95, 165, u) * randRange(rng, 0.85, 1.15))));
    }
    buf[start + i] += bp.process(imp) * Math.pow(Math.sin(u * Math.PI), 0.9) * 0.42;
  }
  addModal(buf, [{ f: 2120, amp: 0.14, decay: 0.06 }, { f: 3380, amp: 0.10, decay: 0.04 }], 0.11);
  dcBlock(buf);
  applyEdgeFades(buf, 0.004, 0.03);
  return normalizePeak(buf, 0.56);
}

// --- WING 1 PUZZLE ---
function synthDoorLocked() {
  const rng = makeRng('door-locked');
  const buf = makeBuf(0.62);
  for (const [t, a] of [[0.02, 1.0], [0.22, 0.82]]) {
    // Heavy oak panel thud
    addModal(buf, [
      { f: 96, fEnd: 48, amp: 0.78 * a, decay: 0.065 },
      { f: 185, amp: 0.38 * a, decay: 0.048 },
    ], t);
    // Brass latch rattle bursts
    for (let j = 0; j < 3; j++) {
      const rt = t + 0.015 + j * randRange(rng, 0.026, 0.042);
      addModal(buf, [
        { f: randRange(rng, 1320, 1780), amp: 0.38 * a, decay: 0.025 },
        { f: randRange(rng, 2550, 3450), amp: 0.28 * a, decay: 0.018 },
        { f: randRange(rng, 4100, 5200), amp: 0.16 * a, decay: 0.012 },
      ], rt);
    }
    addNoiseBurst(buf, rng, {
      startSec: t,
      durSec: 0.08,
      amp: 0.34 * a,
      noise: 'pink',
      filterType: 'bandpass',
      f0: 1400,
      q: 1.3,
      attackSec: 0.002,
      decayPow: 2.2,
    });
  }
  addEchoes(buf, [[0.055, 0.16, 1600]]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.035);
  return normalizePeak(buf, 0.80);
}

function synthPickUse() {
  const rng = makeRng('pick-use');
  const buf = makeBuf(0.95);
  // Delicate steel pick scraping inside brass lock cylinder
  for (const [s, d, f0, f1] of [
    [0.04, 0.18, 2800, 4900],
    [0.29, 0.15, 4200, 2600],
    [0.52, 0.12, 3100, 5400],
  ]) {
    addNoiseBurst(buf, rng, {
      startSec: s,
      durSec: d,
      amp: 0.42,
      noise: 'white',
      filterType: 'bandpass',
      f0,
      f1,
      q: 3.4,
      attackSec: 0.012,
      decayPow: 1.4,
    });
  }
  // Two delicate pin-tumbler spring clicks + lock yield
  addModal(buf, [
    { f: 1850, amp: 0.42, decay: 0.028 },
    { f: 3420, amp: 0.32, decay: 0.020 },
  ], 0.24);
  addModal(buf, [
    { f: 2150, amp: 0.56, decay: 0.034 },
    { f: 3890, amp: 0.42, decay: 0.024 },
    { f: 620, amp: 0.28, decay: 0.038 },
  ], 0.66);
  // Soft brass bolt ease back
  addNoiseBurst(buf, rng, {
    startSec: 0.68,
    durSec: 0.16,
    amp: 0.38,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 950,
    f1: 620,
    q: 1.6,
    attackSec: 0.015,
    decayPow: 1.9,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.04);
  return normalizePeak(buf, 0.72);
}

function synthDrawerOpen() {
  const rng = makeRng('drawer-open');
  const buf = makeBuf(0.92);
  const pink = createPinkGen(rng);
  const bpSlide = new Biquad('bandpass', 620, 1.3);
  const bpWood = new Biquad('bandpass', 240, 2.8);
  const bpSq = new Biquad('bandpass', 1120, 5.5);

  let nextP = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SR;
    const u = i / buf.length;
    const slideEnv = u < 0.08 ? u / 0.08 : u > 0.86 ? Math.max(0, (1 - u) / 0.14) : 0.75 + 0.25 * Math.sin(TWO_PI * 2.1 * t);
    if ((i & 15) === 0) {
      bpSlide.set('bandpass', 520 + 360 * Math.sin(u * Math.PI), 1.3);
    }
    const p = pink();
    let sample = (bpSlide.process(p) * 0.72 + bpWood.process(p) * 0.55) * slideEnv;
    // Slight wooden rail dry squeak mid-travel
    if (u > 0.28 && u < 0.62) {
      let imp = 0;
      if (i >= nextP) {
        imp = 1;
        nextP = i + Math.round(SR / lerp(55, 88, (u - 0.28) / 0.34));
      }
      sample += bpSq.process(imp) * Math.sin(((u - 0.28) / 0.34) * Math.PI) * 0.14;
    }
    buf[i] = sample;
  }
  // Soft drawer stop knock
  addModal(buf, [
    { f: 135, fEnd: 78, amp: 0.52, decay: 0.048 },
    { f: 280, amp: 0.25, decay: 0.036 },
  ], 0.77);
  dcBlock(buf);
  applyEdgeFades(buf, 0.006, 0.045);
  return normalizePeak(buf, 0.70);
}

function synthDialClick() {
  const rng = makeRng('dial-click');
  const buf = makeBuf(0.13);
  addModal(buf, [
    { f: 2420, amp: 0.62, decay: 0.018 },
    { f: 4160, amp: 0.45, decay: 0.013 },
    { f: 6150, amp: 0.24, decay: 0.009 },
    { f: 880, amp: 0.22, decay: 0.014 },
  ], 0.006);
  addNoiseBurst(buf, rng, {
    startSec: 0.005,
    durSec: 0.014,
    amp: 0.46,
    noise: 'white',
    filterType: 'highpass',
    f0: 2600,
    attackSec: 0.0005,
    decayPow: 3.2,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.015);
  return normalizePeak(buf, 0.68);
}

function synthBoxWrong() {
  const rng = makeRng('box-wrong');
  const buf = makeBuf(0.38);
  // Dull jammed mechanical brass/wood clunk
  addModal(buf, [
    { f: 175, fEnd: 112, amp: 0.72, decay: 0.058 },
    { f: 318, amp: 0.42, decay: 0.042 },
    { f: 540, amp: 0.20, decay: 0.028 },
  ], 0.015);
  addModal(buf, [
    { f: 148, fEnd: 96, amp: 0.56, decay: 0.052 },
    { f: 295, amp: 0.30, decay: 0.036 },
  ], 0.145);
  addNoiseBurst(buf, rng, {
    startSec: 0.015,
    durSec: 0.05,
    amp: 0.28,
    noise: 'pink',
    filterType: 'lowpass',
    f0: 800,
    attackSec: 0.002,
    decayPow: 2.2,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.03);
  return normalizePeak(buf, 0.74);
}

function synthBoxOpen() {
  const rng = makeRng('box-open');
  const buf = makeBuf(0.86);
  // Coiled spring catch release ping
  addModal(buf, [
    { f: 680, fEnd: 940, amp: 0.42, decay: 0.075 },
    { f: 1640, amp: 0.34, decay: 0.085 },
    { f: 2980, amp: 0.28, decay: 0.055 },
  ], 0.03);
  // Latch click
  addModal(buf, [{ f: 1920, amp: 0.32, decay: 0.022 }], 0.13);
  // Felt-lined wood lid rising & tiny hinge whisper
  addNoiseBurst(buf, rng, {
    startSec: 0.16,
    durSec: 0.46,
    amp: 0.48,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 560,
    f1: 1240,
    q: 1.15,
    attackSec: 0.06,
    decayPow: 1.7,
  });
  // Soft lid bump at open stop
  addModal(buf, [
    { f: 165, fEnd: 95, amp: 0.38, decay: 0.05 },
    { f: 340, amp: 0.22, decay: 0.038 },
  ], 0.62);
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.04);
  return normalizePeak(buf, 0.74);
}

function synthKeyTurn() {
  const rng = makeRng('key-turn');
  const buf = makeBuf(0.98);
  // Key blade slide into ward
  addNoiseBurst(buf, rng, {
    startSec: 0.02,
    durSec: 0.16,
    amp: 0.46,
    noise: 'white',
    filterType: 'bandpass',
    f0: 1900,
    f1: 3100,
    q: 2.2,
    attackSec: 0.015,
    decayPow: 1.6,
  });
  addModal(buf, [{ f: 1480, amp: 0.30, decay: 0.04 }, { f: 2650, amp: 0.20, decay: 0.028 }], 0.15);
  // Double-bow lock throw: two weighty mechanical clacks
  for (const [t, fBase, a] of [[0.32, 195, 0.88], [0.59, 175, 1.0]]) {
    addModal(buf, [
      { f: fBase, fEnd: fBase * 0.55, amp: 0.72 * a, decay: 0.055 },
      { f: 860, amp: 0.36 * a, decay: 0.042 },
      { f: 1740, amp: 0.34 * a, decay: 0.034 },
      { f: 3120, amp: 0.26 * a, decay: 0.024 },
    ], t);
    addNoiseBurst(buf, rng, {
      startSec: t + 0.015,
      durSec: 0.14,
      amp: 0.36 * a,
      noise: 'pink',
      filterType: 'bandpass',
      f0: 980,
      f1: 580,
      q: 1.4,
      attackSec: 0.01,
      decayPow: 1.8,
    });
  }
  addEchoes(buf, [[0.06, 0.15, 1800]]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.045);
  return normalizePeak(buf, 0.82);
}

function synthDoorOpen() {
  const rng = makeRng('door-open');
  const buf = makeBuf(2.35);
  // Heavy iron latch release
  addModal(buf, [
    { f: 155, fEnd: 80, amp: 0.52, decay: 0.065 },
    { f: 1180, amp: 0.34, decay: 0.045 },
    { f: 2420, amp: 0.24, decay: 0.032 },
  ], 0.04);

  // Slow oxidized iron hinge stick-slip creak (expressive rising & falling moan)
  const creakStart = Math.round(0.18 * SR);
  const creakLen = Math.round(1.52 * SR);
  const bp1 = new Biquad('bandpass', 480, 6.2);
  const bp2 = new Biquad('bandpass', 1080, 5.4);
  const bp3 = new Biquad('bandpass', 1940, 4.8);
  let nextP = 0;
  for (let i = 0; i < creakLen && creakStart + i < buf.length; i++) {
    const u = i / creakLen;
    // Expressive rate curve simulating heavy uneven hinges
    const rate = 26 + 38 * Math.sin(u * Math.PI * 1.15) + 14 * Math.sin(u * Math.PI * 4.5);
    if ((i & 15) === 0) {
      bp1.set('bandpass', 360 + 210 * Math.sin(u * Math.PI * 1.3), 6.2);
      bp2.set('bandpass', 880 + 380 * Math.cos(u * Math.PI * 1.8), 5.4);
    }
    let imp = 0;
    if (i >= nextP) {
      imp = randRange(rng, 0.72, 1.0);
      nextP = i + Math.max(8, Math.round(SR / Math.max(12, rate * randRange(rng, 0.85, 1.18))));
    }
    const env = Math.pow(Math.sin(u * Math.PI), 0.75) * (0.65 + 0.35 * Math.sin(u * Math.PI * 3.0));
    buf[creakStart + i] += (bp1.process(imp) * 0.55 + bp2.process(imp) * 0.35 + bp3.process(imp) * 0.18) * env * 0.72;
  }

  // Deep cold draft air rush swelling open into the wing beyond
  const airStart = Math.round(0.45 * SR);
  const airLen = Math.round(1.85 * SR);
  const brown = createBrownGen(rng);
  const pink = createPinkGen(rng);
  const airLp = new Biquad('lowpass', 320, 0.8);
  const airBp = new Biquad('bandpass', 240, 1.4);
  for (let i = 0; i < airLen && airStart + i < buf.length; i++) {
    const u = i / airLen;
    if ((i & 31) === 0) {
      const cut = lerp(220, 740, Math.sin(u * Math.PI * 0.9));
      airLp.set('lowpass', cut, 0.8);
      airBp.set('bandpass', cut * 0.75, 1.4);
    }
    const env = u < 0.3 ? Math.pow(u / 0.3, 1.5) : Math.pow(Math.max(0, (1 - u) / 0.7), 1.4);
    buf[airStart + i] += (airLp.process(brown()) * 0.65 + airBp.process(pink()) * 0.42) * env * 0.72;
  }

  // Subtle heavy oak settle stop
  addModal(buf, [{ f: 88, fEnd: 46, amp: 0.32, decay: 0.09 }], 1.88);
  addEchoes(buf, [[0.11, 0.18, 1200], [0.24, 0.10, 850]]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.004, 0.09);
  return normalizePeak(buf, 0.84);
}

// --- PERIOD COMBAT ---
function synthEquipRevolver() {
  const rng = makeRng('equip-revolver');
  const buf = makeBuf(0.52);
  // Heavy riding-leather holster slide
  addNoiseBurst(buf, rng, {
    startSec: 0.01,
    durSec: 0.24,
    amp: 0.68,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 580,
    f1: 1620,
    q: 1.15,
    attackSec: 0.035,
    decayPow: 1.5,
  });
  // Blued steel cylinder heft & latch click
  addModal(buf, [
    { f: 1680, amp: 0.42, decay: 0.045 },
    { f: 3120, amp: 0.30, decay: 0.028 },
    { f: 4850, amp: 0.16, decay: 0.018 },
    { f: 420, amp: 0.24, decay: 0.025 },
  ], 0.28);
  addModal(buf, [
    { f: 2240, amp: 0.26, decay: 0.022 },
    { f: 3920, amp: 0.20, decay: 0.015 },
  ], 0.36);
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.03);
  return normalizePeak(buf, 0.72);
}

function synthRevolverFire(variant = 1) {
  const rng = makeRng(`revolver-fire-${variant}`);
  const buf = makeBuf(0.76);
  const p = variant === 1 ? 1.0 : 1.06;

  // 1. Sub-bass chest punch
  addModal(buf, [
    { f: 175 * p, fEnd: 38, amp: 1.35, decay: 0.095, attack: 0.001 },
    { f: 310 * p, fEnd: 78, amp: 0.85, decay: 0.055, attack: 0.0008 },
  ], 0.004);

  // 2. Supersonic black-powder muzzle crack
  addNoiseBurst(buf, rng, {
    startSec: 0.003,
    durSec: 0.036,
    amp: 1.75,
    noise: 'white',
    filterType: 'highpass',
    f0: 520,
    attackSec: 0.0005,
    decayPow: 2.2,
  });

  // 3. Rolling black-powder boom tail (swept LP)
  addNoiseBurst(buf, rng, {
    startSec: 0.005,
    durSec: 0.56,
    amp: 1.25,
    noise: 'pink',
    filterType: 'lowpass',
    f0: 4400 * p,
    f1: 280,
    q: 0.8,
    attackSec: 0.0015,
    decayPow: 2.35,
  });

  // 4. Blued steel frame/cylinder transient ring
  addModal(buf, [
    { f: 1920 * p, amp: 0.24, decay: 0.065 },
    { f: 3280 * p, amp: 0.16, decay: 0.045 },
    { f: 4680 * p, amp: 0.10, decay: 0.030 },
  ], 0.008);

  softClip(buf, 2.2);
  addEchoes(buf, [
    [variant === 1 ? 0.068 : 0.082, 0.34, 2100],
    [variant === 1 ? 0.145 : 0.172, 0.22, 1300],
    [0.29, 0.13, 820],
  ]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.06);
  return normalizePeak(buf, 0.94);
}

function synthRevolverDry() {
  const rng = makeRng('revolver-dry');
  const buf = makeBuf(0.14);
  addModal(buf, [
    { f: 2850, amp: 0.65, decay: 0.018 },
    { f: 4380, amp: 0.48, decay: 0.013 },
    { f: 6420, amp: 0.26, decay: 0.008 },
    { f: 960, amp: 0.25, decay: 0.012 },
  ], 0.007);
  addNoiseBurst(buf, rng, {
    startSec: 0.006,
    durSec: 0.015,
    amp: 0.55,
    noise: 'white',
    filterType: 'highpass',
    f0: 2800,
    attackSec: 0.0005,
    decayPow: 3.0,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.015);
  return normalizePeak(buf, 0.72);
}

function synthRevolverOpen() {
  const rng = makeRng('revolver-open');
  const buf = makeBuf(0.38);
  // Top-break stirrup latch clack
  addModal(buf, [
    { f: 1620, amp: 0.52, decay: 0.025 },
    { f: 2940, amp: 0.36, decay: 0.019 },
    { f: 520, amp: 0.32, decay: 0.022 },
  ], 0.018);
  // Hinge pivot + spring extractor ping
  addNoiseBurst(buf, rng, {
    startSec: 0.055,
    durSec: 0.14,
    amp: 0.38,
    noise: 'white',
    filterType: 'bandpass',
    f0: 1850,
    f1: 3200,
    q: 2.0,
    attackSec: 0.01,
    decayPow: 1.8,
  });
  addModal(buf, [
    { f: 2680, amp: 0.44, decay: 0.075 },
    { f: 4460, amp: 0.28, decay: 0.052 },
  ], 0.17);
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.03);
  return normalizePeak(buf, 0.74);
}

function synthRevolverShell() {
  const rng = makeRng('revolver-shell');
  const buf = makeBuf(0.24);
  // Brass .455 cartridge sliding into steel chamber
  addNoiseBurst(buf, rng, {
    startSec: 0.01,
    durSec: 0.095,
    amp: 0.42,
    noise: 'white',
    filterType: 'bandpass',
    f0: 2400,
    f1: 4200,
    q: 2.6,
    attackSec: 0.01,
    decayPow: 1.5,
  });
  // Crisp brass rim seat clink
  addModal(buf, [
    { f: 3180, amp: 0.52, decay: 0.042 },
    { f: 4920, amp: 0.38, decay: 0.028 },
    { f: 7150, amp: 0.20, decay: 0.016 },
    { f: 1120, amp: 0.22, decay: 0.018 },
  ], 0.098);
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.02);
  return normalizePeak(buf, 0.70);
}

function synthRevolverClose() {
  const rng = makeRng('revolver-close');
  const buf = makeBuf(0.28);
  // Heavy steel slam + double latch lockup
  addModal(buf, [
    { f: 240, fEnd: 115, amp: 0.65, decay: 0.036 },
    { f: 1420, amp: 0.55, decay: 0.032 },
    { f: 2780, amp: 0.46, decay: 0.024 },
    { f: 4320, amp: 0.30, decay: 0.016 },
  ], 0.028);
  addModal(buf, [
    { f: 2150, amp: 0.38, decay: 0.022 },
    { f: 3680, amp: 0.26, decay: 0.015 },
  ], 0.082);
  addNoiseBurst(buf, rng, {
    startSec: 0.026,
    durSec: 0.035,
    amp: 0.52,
    noise: 'white',
    filterType: 'bandpass',
    f0: 2100,
    q: 1.4,
    attackSec: 0.001,
    decayPow: 2.6,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.024);
  return normalizePeak(buf, 0.78);
}

function synthShoveWhoosh() {
  const rng = makeRng('shove-whoosh');
  const buf = makeBuf(0.26);
  addNoiseBurst(buf, rng, {
    startSec: 0.01,
    durSec: 0.22,
    amp: 0.92,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 320,
    f1: 1480,
    q: 1.15,
    attackSec: 0.055,
    decayPow: 1.9,
  });
  addNoiseBurst(buf, rng, {
    startSec: 0.06,
    durSec: 0.16,
    amp: 0.45,
    noise: 'white',
    filterType: 'bandpass',
    f0: 1550,
    f1: 420,
    q: 1.4,
    attackSec: 0.025,
    decayPow: 2.1,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.005, 0.028);
  return normalizePeak(buf, 0.70);
}

function synthShoveHit() {
  const rng = makeRng('shove-hit');
  const buf = makeBuf(0.28);
  addModal(buf, [
    { f: 142, fEnd: 48, amp: 1.05, decay: 0.062 },
    { f: 280, fEnd: 120, amp: 0.42, decay: 0.036 },
  ], 0.008);
  addNoiseBurst(buf, rng, {
    startSec: 0.007,
    durSec: 0.085,
    amp: 0.85,
    noise: 'pink',
    filterType: 'lowpass',
    f0: 1350,
    f1: 320,
    attackSec: 0.002,
    decayPow: 2.4,
  });
  softClip(buf, 1.5);
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.028);
  return normalizePeak(buf, 0.84);
}

function synthParryClang() {
  const rng = makeRng('parry-clang');
  const buf = makeBuf(0.50);
  // Spark collision transient
  addNoiseBurst(buf, rng, {
    startSec: 0.004,
    durSec: 0.032,
    amp: 0.95,
    noise: 'white',
    filterType: 'highpass',
    f0: 2100,
    attackSec: 0.0005,
    decayPow: 2.8,
  });
  // Forged iron/brass inharmonic ring with beating pairs
  addModal(buf, [
    { f: 785, amp: 0.56, decay: 0.19 },
    { f: 794, amp: 0.34, decay: 0.18 },
    { f: 1340, amp: 0.48, decay: 0.16 },
    { f: 2115, amp: 0.44, decay: 0.13 },
    { f: 2970, amp: 0.32, decay: 0.095 },
    { f: 4180, amp: 0.22, decay: 0.068 },
    { f: 5620, amp: 0.12, decay: 0.042 },
  ], 0.005);
  softClip(buf, 1.45);
  addEchoes(buf, [[0.045, 0.18, 3200]]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.04);
  return normalizePeak(buf, 0.90);
}

function synthBulletImpact(mat) {
  const rng = makeRng(`bullet-impact-${mat}`);
  const buf = makeBuf(mat === 'metal' ? 0.48 : mat === 'stone' ? 0.32 : 0.28);

  if (mat === 'stone') {
    addModal(buf, [
      { f: 260, fEnd: 95, amp: 0.65, decay: 0.035 },
      { f: 1450, amp: 0.34, decay: 0.025 },
      { f: 2850, amp: 0.24, decay: 0.018 },
    ], 0.005);
    addNoiseBurst(buf, rng, {
      startSec: 0.004,
      durSec: 0.10,
      amp: 0.95,
      noise: 'white',
      filterType: 'bandpass',
      f0: 2900,
      f1: 1100,
      q: 0.9,
      attackSec: 0.0008,
      decayPow: 2.3,
    });
    // Scattering limestone pebbles
    for (let i = 0; i < 6; i++) {
      addModal(buf, [{ f: randRange(rng, 1600, 4200), amp: randRange(rng, 0.14, 0.28), decay: 0.009 }], randRange(rng, 0.06, 0.24));
    }
  } else if (mat === 'wood') {
    addModal(buf, [
      { f: 185, fEnd: 82, amp: 0.78, decay: 0.048 },
      { f: 340, amp: 0.45, decay: 0.038 },
      { f: 680, amp: 0.22, decay: 0.024 },
    ], 0.005);
    // Dry mahogany splinter snaps
    for (const [t, f] of [[0.006, 2200], [0.022, 3400], [0.048, 1950]]) {
      addNoiseBurst(buf, rng, {
        startSec: t,
        durSec: 0.032,
        amp: 0.72,
        noise: 'white',
        filterType: 'bandpass',
        f0: f,
        q: 1.8,
        attackSec: 0.0008,
        decayPow: 2.8,
      });
    }
  } else if (mat === 'flesh') {
    addModal(buf, [
      { f: 128, fEnd: 46, amp: 0.95, decay: 0.058 },
      { f: 240, fEnd: 110, amp: 0.38, decay: 0.035 },
    ], 0.005);
    addNoiseBurst(buf, rng, {
      startSec: 0.006,
      durSec: 0.095,
      amp: 0.76,
      noise: 'pink',
      filterType: 'bandpass',
      f0: 880,
      f1: 310,
      q: 1.1,
      attackSec: 0.003,
      decayPow: 2.1,
    });
  } else {
    // metal armor ricochet whine + iron ping
    addNoiseBurst(buf, rng, {
      startSec: 0.004,
      durSec: 0.024,
      amp: 0.85,
      noise: 'white',
      filterType: 'highpass',
      f0: 2400,
      attackSec: 0.0005,
      decayPow: 2.9,
    });
    addModal(buf, [
      { f: 1120, amp: 0.48, decay: 0.14 },
      { f: 2380, amp: 0.44, decay: 0.11 },
      { f: 3820, amp: 0.30, decay: 0.08 },
    ], 0.005);
    // Ricochet Doppler chirp
    const chirpStart = Math.round(0.014 * SR);
    const chirpLen = Math.round(0.28 * SR);
    let ph = 0;
    for (let i = 0; i < chirpLen && chirpStart + i < buf.length; i++) {
      const u = i / chirpLen;
      const f = 3500 * Math.pow(0.28, u) + Math.sin(TWO_PI * 28 * u) * 35;
      ph += (TWO_PI * f) / SR;
      buf[chirpStart + i] += Math.sin(ph) * Math.exp(-u * 3.8) * Math.min(1, u * 18) * 0.48;
    }
  }

  softClip(buf, 1.45);
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.03);
  return normalizePeak(buf, mat === 'metal' ? 0.86 : 0.80);
}

// --- ENEMY: WAX-BOUND SERVANT ---
function synthEnemyWaxStep(variant = 1) {
  const rng = makeRng(`enemy-wax-step-${variant}`);
  const buf = makeBuf(0.35);
  const p = variant === 1 ? 1.0 : 1.08;
  // Heavy uneven shoe thump + drag
  addModal(buf, [
    { f: 102 * p, fEnd: 46 * p, amp: 0.85, decay: 0.056 },
    { f: 195 * p, amp: 0.32, decay: 0.038 },
  ], 0.012);
  addNoiseBurst(buf, rng, {
    startSec: 0.035,
    durSec: 0.18,
    amp: 0.45,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 620 * p,
    f1: 380 * p,
    q: 1.2,
    attackSec: 0.025,
    decayPow: 1.7,
  });
  // Sticky beeswax crackles
  for (let i = 0; i < 6; i++) {
    addNoiseBurst(buf, rng, {
      startSec: randRange(rng, 0.02, 0.21),
      durSec: randRange(rng, 0.008, 0.022),
      amp: randRange(rng, 0.22, 0.46),
      noise: 'white',
      filterType: 'bandpass',
      f0: randRange(rng, 1900, 4600),
      q: 2.2,
      attackSec: 0.001,
      decayPow: 2.6,
    });
  }
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.028);
  return normalizePeak(buf, 0.72);
}

function synthFormantVoice(buf, rng, opts) {
  const { startSec, durSec, f0Start, f0End, f1a, f1b, f2a, f2b, amp = 0.8, breathMix = 0.45, vibHz = 5.2, vibDepth = 0.04 } = opts;
  const start = Math.round(startSec * SR);
  const len = Math.round(durSec * SR);
  const bp1 = new Biquad('bandpass', f1a, 4.2);
  const bp2 = new Biquad('bandpass', f2a, 5.0);
  const bpBreath = new Biquad('bandpass', f2a * 1.15, 2.0);
  let ph = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const u = i / len;
    const t = i / SR;
    const pitch = lerp(f0Start, f0End, u) * (1 + Math.sin(TWO_PI * vibHz * t) * vibDepth);
    ph += pitch / SR;
    ph -= Math.floor(ph);
    // Raspy glottal sawtooth + sub-harmonic growl
    const saw = (ph * 2 - 1) * 0.72 + Math.sin(TWO_PI * ph * 0.5) * 0.28;
    if ((i & 15) === 0) {
      bp1.set('bandpass', lerp(f1a, f1b, u), 4.2);
      bp2.set('bandpass', lerp(f2a, f2b, u), 5.0);
      bpBreath.set('bandpass', lerp(f2a, f2b, u) * 1.25, 2.2);
    }
    const noise = (rng() * 2 - 1) * breathMix;
    const src = saw * (1 - breathMix * 0.4) + noise * 0.5;
    const env = u < 0.14 ? Math.pow(u / 0.14, 1.3) : Math.pow(Math.max(0, (1 - u) / 0.86), 1.4);
    buf[start + i] += (bp1.process(src) * 0.72 + bp2.process(src) * 0.48 + bpBreath.process(noise) * 0.35) * env * amp;
  }
}

function synthEnemyWaxGroan() {
  const rng = makeRng('enemy-wax-groan');
  const buf = makeBuf(1.38);
  synthFormantVoice(buf, rng, {
    startSec: 0.04,
    durSec: 1.24,
    f0Start: 82,
    f0End: 54,
    f1a: 370,
    f1b: 280,
    f2a: 900,
    f2b: 640,
    amp: 1.1,
    breathMix: 0.55,
    vibHz: 4.8,
    vibDepth: 0.055,
  });
  // Subtle dripping tallow hiss layer
  addNoiseBurst(buf, rng, {
    startSec: 0.12,
    durSec: 1.05,
    amp: 0.28,
    noise: 'white',
    filterType: 'bandpass',
    f0: 2900,
    f1: 1800,
    q: 2.0,
    attackSec: 0.18,
    decayPow: 1.5,
  });
  softClip(buf, 1.35);
  dcBlock(buf);
  applyEdgeFades(buf, 0.015, 0.08);
  return normalizePeak(buf, 0.78);
}

function synthEnemyWaxAttack() {
  const rng = makeRng('enemy-wax-attack');
  const buf = makeBuf(0.58);
  synthFormantVoice(buf, rng, {
    startSec: 0.02,
    durSec: 0.46,
    f0Start: 108,
    f0End: 68,
    f1a: 480,
    f1b: 310,
    f2a: 1180,
    f2b: 720,
    amp: 1.2,
    breathMix: 0.48,
    vibHz: 7.5,
    vibDepth: 0.06,
  });
  // Wet lunge swipe whoosh
  addNoiseBurst(buf, rng, {
    startSec: 0.16,
    durSec: 0.28,
    amp: 0.72,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 420,
    f1: 1450,
    q: 1.1,
    attackSec: 0.05,
    decayPow: 1.9,
  });
  softClip(buf, 1.7);
  dcBlock(buf);
  applyEdgeFades(buf, 0.006, 0.04);
  return normalizePeak(buf, 0.86);
}

function synthEnemyWaxStagger() {
  const rng = makeRng('enemy-wax-stagger');
  const buf = makeBuf(0.62);
  synthFormantVoice(buf, rng, {
    startSec: 0.01,
    durSec: 0.34,
    f0Start: 122,
    f0End: 66,
    f1a: 440,
    f1b: 290,
    f2a: 980,
    f2b: 600,
    amp: 0.95,
    breathMix: 0.62,
    vibHz: 8.2,
    vibDepth: 0.05,
  });
  // Heavy stumble thump
  addModal(buf, [
    { f: 115, fEnd: 46, amp: 0.72, decay: 0.065 },
  ], 0.08);
  // Falling shoulder taper clatter
  for (const [t, f] of [[0.29, 780], [0.39, 920], [0.47, 1140]]) {
    addModal(buf, [
      { f, amp: 0.28, decay: 0.025 },
      { f: f * 1.9, amp: 0.16, decay: 0.018 },
    ], t);
  }
  dcBlock(buf);
  applyEdgeFades(buf, 0.005, 0.04);
  return normalizePeak(buf, 0.80);
}

function synthEnemyWaxDown() {
  const rng = makeRng('enemy-wax-down');
  const buf = makeBuf(0.96);
  // Slumped heavy body collapse (knee thud -> torso slam)
  addModal(buf, [
    { f: 112, fEnd: 42, amp: 0.75, decay: 0.075 },
    { f: 220, amp: 0.32, decay: 0.045 },
  ], 0.06);
  addModal(buf, [
    { f: 96, fEnd: 34, amp: 1.20, decay: 0.11 },
    { f: 185, fEnd: 78, amp: 0.55, decay: 0.07 },
  ], 0.26);
  addNoiseBurst(buf, rng, {
    startSec: 0.24,
    durSec: 0.28,
    amp: 0.78,
    noise: 'brown',
    filterType: 'lowpass',
    f0: 950,
    f1: 240,
    attackSec: 0.012,
    decayPow: 2.0,
  });
  // Fading trailing wax-hiss sigh
  synthFormantVoice(buf, rng, {
    startSec: 0.36,
    durSec: 0.48,
    f0Start: 70,
    f0End: 44,
    f1a: 310,
    f1b: 220,
    f2a: 680,
    f2b: 480,
    amp: 0.55,
    breathMix: 0.72,
  });
  // Fallen taper knock
  addModal(buf, [{ f: 680, amp: 0.22, decay: 0.03 }, { f: 920, amp: 0.15, decay: 0.022 }], 0.58);
  softClip(buf, 1.55);
  dcBlock(buf);
  applyEdgeFades(buf, 0.005, 0.06);
  return normalizePeak(buf, 0.84);
}

// --- TENSION LOOPS & STINGS ---
function addHeartbeatPulse(buf, tSec, freq0, freq1, amp, durSec, rng) {
  const start = Math.round(tSec * SR);
  const len = Math.round(durSec * SR);
  let ph = 0;
  const lp = new Biquad('lowpass', 185, 0.85);
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const idx = (start + i) % buf.length;
    const f = lerp(freq0, freq1, Math.pow(u, 0.65));
    ph += (TWO_PI * f) / SR;
    const env = u < 0.14 ? Math.sin((u / 0.14) * Math.PI * 0.5) : Math.exp(-(u - 0.14) * 5.2);
    const thump = Math.sin(ph) * env + (rng() * 2 - 1) * env * 0.09;
    buf[idx] += lp.process(thump) * amp;
  }
}

function synthHeartbeatSlow() {
  // Seamless 2.4 s lub-dub loop (2 slow dread beats @ 1.20 s spacing = 50 BPM)
  const rng = makeRng('heartbeat-slow');
  const buf = makeBuf(2.4);
  for (const [base, a] of [[0.14, 1.0], [1.34, 0.92]]) {
    addHeartbeatPulse(buf, base, 66, 36, 1.0 * a, 0.28, rng);        // lub
    addHeartbeatPulse(buf, base + 0.27, 82, 46, 0.72 * a, 0.22, rng); // dub
  }
  softClip(buf, 1.35);
  dcBlock(buf);
  return normalizePeak(buf, 0.82);
}

function synthHeartbeatFast() {
  // Seamless 1.1 s lub-dub loop (2 urgent panic beats @ 0.55 s spacing = 109 BPM)
  const rng = makeRng('heartbeat-fast');
  const buf = makeBuf(1.1);
  for (const [base, a] of [[0.06, 1.0], [0.61, 0.94]]) {
    addHeartbeatPulse(buf, base, 76, 42, 1.05 * a, 0.20, rng);        // lub
    addHeartbeatPulse(buf, base + 0.17, 94, 52, 0.78 * a, 0.17, rng); // dub
  }
  softClip(buf, 1.45);
  dcBlock(buf);
  return normalizePeak(buf, 0.86);
}

function synthPlayerBreathTense() {
  // Seamless 3.2 s close-mic trembling inhale + ragged exhale
  const rng = makeRng('player-breath-tense');
  const buf = makeBuf(3.2);
  const pink = createPinkGen(rng);
  const bp1 = new Biquad('bandpass', 620, 2.2);
  const bp2 = new Biquad('bandpass', 1480, 2.8);
  const N = buf.length;

  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const trem = 0.82 + 0.18 * Math.sin(TWO_PI * 6.5 * t);
    let env = 0;
    let f1 = 550;
    let f2 = 1300;

    if (t >= 0.12 && t < 1.38) {
      // Shaky inhale
      const u = (t - 0.12) / 1.26;
      env = Math.pow(Math.sin(u * Math.PI), 0.9) * trem * 0.78;
      f1 = lerp(480, 1020, u);
      f2 = lerp(1150, 2150, u);
    } else if (t >= 1.54 && t < 3.02) {
      // Ragged trembling exhale
      const u = (t - 1.54) / 1.48;
      env = Math.pow(Math.sin(u * Math.PI), 0.78) * (0.76 + 0.24 * Math.sin(TWO_PI * 5.2 * t)) * 1.0;
      f1 = lerp(960, 390, u);
      f2 = lerp(1920, 920, u);
    }
    if ((i & 15) === 0) {
      bp1.set('bandpass', f1, 2.2);
      bp2.set('bandpass', f2, 2.8);
    }
    const p = pink();
    buf[i] = (bp1.process(p) * 0.68 + bp2.process(p) * 0.42) * env;
  }
  dcBlock(buf);
  applyEdgeFades(buf, 0.04, 0.04);
  return normalizePeak(buf, 0.56);
}

function synthPlayerHurt() {
  const rng = makeRng('player-hurt');
  const buf = makeBuf(0.50);
  // Blunt impact low punch
  addModal(buf, [
    { f: 118, fEnd: 40, amp: 1.0, decay: 0.085 },
  ], 0.006);
  // Sharp pained breath gasp
  addNoiseBurst(buf, rng, {
    startSec: 0.015,
    durSec: 0.24,
    amp: 0.75,
    noise: 'pink',
    filterType: 'bandpass',
    f0: 560,
    f1: 1280,
    q: 1.6,
    attackSec: 0.018,
    decayPow: 1.8,
  });
  // Brief pulsing inner ear-ring
  const len = Math.round(0.42 * SR);
  const start = Math.round(0.03 * SR);
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const u = i / len;
    const t = i / SR;
    const env = Math.min(1, u * 6) * Math.exp(-u * 3.0);
    buf[start + i] += Math.sin(TWO_PI * 3180 * t) * env * 0.095;
  }
  softClip(buf, 1.4);
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.04);
  return normalizePeak(buf, 0.84);
}

function addBowedTone(buf, freq, startSec, durSec, amp, rng, bright = 1800) {
  const start = Math.round(startSec * SR);
  const len = Math.round(durSec * SR);
  const lp = new Biquad('lowpass', bright, 1.1);
  let ph = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const u = i / len;
    const t = i / SR;
    const vib = 1 + Math.sin(TWO_PI * 4.8 * t + freq) * 0.005;
    ph += (freq * vib) / SR;
    ph -= Math.floor(ph);
    const bow = (ph * 2 - 1) * 0.72 + ((ph * 2) % 1 - 0.5) * 0.22 + (rng() * 2 - 1) * 0.07;
    const env = u < 0.06 ? Math.pow(u / 0.06, 0.9) : Math.exp(-(u - 0.06) * 2.7);
    if ((i & 31) === 0) lp.set('lowpass', lerp(bright * 1.2, bright * 0.35, u), 1.0);
    buf[start + i] += lp.process(bow) * env * amp;
  }
}

function synthStingSpotted() {
  const rng = makeRng('sting-spotted');
  const buf = makeBuf(1.70);
  // Dissonant tritone + minor 2nd bowed cello / iron groan
  addBowedTone(buf, 73.42, 0.01, 1.62, 0.52, rng, 1450);   // D2
  addBowedTone(buf, 77.78, 0.015, 1.56, 0.44, rng, 1550);  // Eb2 (razor grind!)
  addBowedTone(buf, 103.83, 0.02, 1.50, 0.46, rng, 1950);  // Ab2 (tritone)
  addBowedTone(buf, 293.66, 0.03, 1.18, 0.26, rng, 2800);  // D4 bow shriek
  addBowedTone(buf, 311.13, 0.035, 1.10, 0.22, rng, 2900); // Eb4
  // Bow rosin scrape + iron shudder
  addNoiseBurst(buf, rng, {
    startSec: 0.01,
    durSec: 0.28,
    amp: 0.58,
    noise: 'white',
    filterType: 'bandpass',
    f0: 2100,
    f1: 1100,
    q: 2.2,
    attackSec: 0.01,
    decayPow: 1.9,
  });
  addModal(buf, [{ f: 65, fEnd: 36, amp: 0.65, decay: 0.22 }], 0.01);
  softClip(buf, 1.55);
  addEchoes(buf, [[0.14, 0.22, 1600], [0.31, 0.12, 950]]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.005, 0.12);
  return normalizePeak(buf, 0.88);
}

function synthStingSafeRoom() {
  const rng = makeRng('sting-safe-room');
  const buf = makeBuf(2.85);
  // Warm, comforting hearth-relief D major 9th chord
  const notes = [
    [146.83, 0.44, 2.70, 920],  // D3
    [220.00, 0.36, 2.65, 1100], // A3
    [293.66, 0.26, 2.50, 1250], // D4
    [329.63, 0.22, 2.40, 1300], // E4 (warm add9)
    [369.99, 0.18, 2.35, 1200], // F#4
  ];
  for (let n = 0; n < notes.length; n++) {
    const [f, a, d, br] = notes[n];
    const start = Math.round((0.02 + n * 0.055) * SR);
    const len = Math.round(d * SR);
    const lp = new Biquad('lowpass', br, 0.75);
    let ph1 = 0, ph2 = 0.25;
    for (let i = 0; i < len && start + i < buf.length; i++) {
      const u = i / len;
      ph1 += f / SR;
      ph2 += (f * 1.0022) / SR;
      const w = (Math.sin(TWO_PI * ph1) * 0.65 + Math.sin(TWO_PI * ph2) * 0.35 + Math.sin(TWO_PI * ph1 * 2) * 0.12);
      const env = u < 0.14 ? Math.sin((u / 0.14) * Math.PI * 0.5) : Math.exp(-(u - 0.14) * 2.5);
      buf[start + i] += lp.process(w) * env * a;
    }
  }
  // Tiny distant warm room shimmer
  addNoiseBurst(buf, rng, {
    startSec: 0.05,
    durSec: 1.6,
    amp: 0.07,
    noise: 'pink',
    filterType: 'lowpass',
    f0: 620,
    attackSec: 0.3,
    decayPow: 1.8,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.015, 0.22);
  return normalizePeak(buf, 0.78);
}

function synthDoorSlamFar() {
  const rng = makeRng('door-slam-far');
  const buf = makeBuf(1.28);
  // Massive heavy distant oak palazzo door boom
  addModal(buf, [
    { f: 92, fEnd: 34, amp: 1.30, decay: 0.16, attack: 0.002 },
    { f: 168, fEnd: 68, amp: 0.78, decay: 0.11 },
    { f: 285, amp: 0.38, decay: 0.065 },
  ], 0.018);
  addNoiseBurst(buf, rng, {
    startSec: 0.016,
    durSec: 0.22,
    amp: 1.05,
    noise: 'brown',
    filterType: 'lowpass',
    f0: 780,
    f1: 180,
    attackSec: 0.003,
    decayPow: 2.2,
  });
  // Occluded distant masonry hallway low-pass filter
  filterInPlace(buf, 'lowpass', 620, 0.75);
  softClip(buf, 1.8);
  addEchoes(buf, [
    [0.14, 0.42, 480],
    [0.31, 0.28, 360],
    [0.52, 0.16, 260],
    [0.78, 0.09, 210],
  ]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.004, 0.10);
  return normalizePeak(buf, 0.88);
}

// --- STEREO VELVET-NOISE REVERB IRs (02 §4.2) ---
function synthReverbIR({ name, rt60, preDelayMs, dampHz, duration, density, earlyCount, earlyGain }) {
  const rngL = makeRng(`ir-${name}-L`);
  const rngR = makeRng(`ir-${name}-R`);
  const N = Math.round(duration * SR);
  const pre = Math.round((preDelayMs / 1000) * SR);
  const L = new Float32Array(N);
  const R = new Float32Array(N);

  // Slight factor accounts for high-frequency damping removing energy faster over the tail.
  const decayRate = Math.LN10 * 3.0 / (rt60 * 1.05); // exp(-decayRate * rt60) ≈ -57 dB pre-LP -> ~target RT60 post-LP

  const fillChannel = (ch, rng, earOffsetMs) => {
    // 1. Sparse early reflections (wall / barrel-vault slap)
    for (let e = 0; e < earlyCount; e++) {
      const frac = e / Math.max(1, earlyCount - 1);
      const tMs = preDelayMs + frac * (32 + preDelayMs * 1.4) + randRange(rng, 0, earOffsetMs);
      const idx = Math.round((tMs / 1000) * SR);
      if (idx < pre || idx >= N) continue;
      const sign = rng() < 0.5 ? -1 : 1;
      ch[idx] += sign * earlyGain * Math.exp(-frac * 1.65) * randRange(rng, 0.65, 1.0);
    }

    // 2. Velvet-noise diffuse tail
    const cell = Math.max(2, Math.floor(SR / density));
    for (let pos = pre; pos < N; pos += cell) {
      const idx = Math.min(N - 1, pos + Math.floor(rng() * cell));
      const t = (idx - pre) / SR;
      if (t < 0) continue;
      const env = Math.exp(-decayRate * t);
      // Smooth onset over first 25 ms so diffuse tail blooms cleanly behind early reflections
      const onset = Math.min(1, t / 0.025);
      ch[idx] += (rng() < 0.5 ? -1 : 1) * env * onset;
    }

    // 3. Air-absorption / drapery high-frequency damping (time-varying LP + fixed shelf)
    const lp = new Biquad('lowpass', dampHz, 0.707);
    const shelf = new Biquad('highshelf', dampHz * 0.75, 0.7, -5.0);
    for (let i = pre; i < N; i++) {
      const u = (i - pre) / Math.max(1, N - pre);
      if ((i & 31) === 0) {
        lp.set('lowpass', lerp(dampHz, dampHz * 0.28, Math.pow(u, 0.85)), 0.707);
      }
      ch[i] = shelf.process(lp.process(ch[i]));
    }

    // 4. Clean fade-in after pre-delay and fade-out tail (last 12%)
    const fi = Math.max(4, Math.round(0.002 * SR));
    for (let i = 0; i < fi && pre + i < N; i++) ch[pre + i] *= i / fi;
    const fo = Math.max(16, Math.round(N * 0.12));
    for (let i = 0; i < fo; i++) {
      ch[N - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fo);
    }
    dcBlock(ch, 0.996);
  };

  fillChannel(L, rngL, 6.5);
  fillChannel(R, rngR, 8.2);

  // Joint stereo peak normalize to preserve exact left/right balance
  let peak = 0;
  for (let i = 0; i < N; i++) {
    const aL = Math.abs(L[i]);
    const aR = Math.abs(R[i]);
    if (!Number.isFinite(aL) || !Number.isFinite(aR)) throw new Error(`Non-finite IR sample in ${name}`);
    if (aL > peak) peak = aL;
    if (aR > peak) peak = aR;
  }
  if (peak < 1e-6) throw new Error(`Silent IR ${name}`);
  const g = 0.88 / peak;
  for (let i = 0; i < N; i++) {
    L[i] *= g;
    R[i] *= g;
  }
  return [L, R];
}

// --- MILESTONE 2: PERIOD ARSENAL, HEAL, SAVE & CASING CLINK ---
function synthCoachFire() {
  const rng = makeRng('coach-fire');
  const buf = makeBuf(0.95);
  // Heavy twin-bore 12-ga black-powder blast: deep chest thump + wide roaring transient
  addModal(buf, [
    { f: 118, fEnd: 40, amp: 1.55, decay: 0.16, attack: 0.001 },
    { f: 68, fEnd: 31, amp: 1.25, decay: 0.24, attack: 0.002 },
    { f: 245, fEnd: 92, amp: 0.72, decay: 0.095, attack: 0.001 },
    { f: 980, fEnd: 620, amp: 0.35, decay: 0.045, attack: 0.001 },
  ], 0.004);
  addNoiseBurst(buf, rng, {
    startSec: 0.002, durSec: 0.28, amp: 1.85, noise: 'white',
    filterType: 'bandpass', f0: 2400, f1: 380, q: 0.65, attackSec: 0.001, decayPow: 1.7,
  });
  addNoiseBurst(buf, rng, {
    startSec: 0.004, durSec: 0.42, amp: 1.35, noise: 'brown',
    filterType: 'lowpass', f0: 1100, f1: 160, q: 0.7, attackSec: 0.002, decayPow: 2.0,
  });
  softClip(buf, 2.35);
  addEchoes(buf, [
    [0.09, 0.36, 1500],
    [0.21, 0.24, 980],
    [0.39, 0.14, 620],
    [0.61, 0.08, 420],
  ]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.09);
  return normalizePeak(buf, 0.94);
}

function synthCoachBreak() {
  const rng = makeRng('coach-break');
  const buf = makeBuf(0.42);
  // Stiff top-lever steel latch click
  addModal(buf, [
    { f: 2420, amp: 0.55, decay: 0.018 },
    { f: 1180, amp: 0.45, decay: 0.028 },
    { f: 3860, amp: 0.25, decay: 0.012 },
  ], 0.015);
  addNoiseBurst(buf, rng, {
    startSec: 0.014, durSec: 0.032, amp: 0.5, noise: 'white',
    filterType: 'bandpass', f0: 3200, f1: 1800, q: 2.4, attackSec: 0.001, decayPow: 2.2,
  });
  // Heavy hinge drop & twin-barrel stop clunk
  addModal(buf, [
    { f: 215, fEnd: 112, amp: 0.95, decay: 0.065, attack: 0.002 },
    { f: 640, fEnd: 480, amp: 0.42, decay: 0.042 },
    { f: 1620, amp: 0.22, decay: 0.030 },
  ], 0.16);
  addNoiseBurst(buf, rng, {
    startSec: 0.075, durSec: 0.11, amp: 0.24, noise: 'pink',
    filterType: 'bandpass', f0: 1100, f1: 720, q: 1.6, attackSec: 0.01, decayPow: 1.4,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.04);
  return normalizePeak(buf, 0.80);
}

function synthCoachShell() {
  const rng = makeRng('coach-shell');
  const buf = makeBuf(0.36);
  // Hollow waxed-paper hull + brass head slide into twin breech
  addNoiseBurst(buf, rng, {
    startSec: 0.02, durSec: 0.15, amp: 0.45, noise: 'pink',
    filterType: 'bandpass', f0: 950, f1: 1750, q: 1.8, attackSec: 0.008, decayPow: 1.3,
  });
  addModal(buf, [
    { f: 420, fEnd: 360, amp: 0.55, decay: 0.048, attack: 0.001 },
    { f: 860, amp: 0.32, decay: 0.035 },
    { f: 2880, amp: 0.24, decay: 0.026 },
  ], 0.17);
  addNoiseBurst(buf, rng, {
    startSec: 0.17, durSec: 0.028, amp: 0.35, noise: 'white',
    filterType: 'bandpass', f0: 2100, f1: 1200, q: 2.2, attackSec: 0.001, decayPow: 2.4,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.04);
  return normalizePeak(buf, 0.72);
}

function synthCoachSnap() {
  const rng = makeRng('coach-snap');
  const buf = makeBuf(0.30);
  // Authoritative steel breech lock-up slam
  addModal(buf, [
    { f: 165, fEnd: 78, amp: 1.15, decay: 0.068, attack: 0.001 },
    { f: 740, fEnd: 520, amp: 0.65, decay: 0.042 },
    { f: 1880, amp: 0.48, decay: 0.032 },
    { f: 3420, amp: 0.34, decay: 0.020 },
  ], 0.018);
  addNoiseBurst(buf, rng, {
    startSec: 0.016, durSec: 0.048, amp: 0.72, noise: 'white',
    filterType: 'bandpass', f0: 2900, f1: 900, q: 1.4, attackSec: 0.001, decayPow: 2.3,
  });
  // Secondary locking bolt click
  addModal(buf, [
    { f: 2640, amp: 0.42, decay: 0.016 },
    { f: 4210, amp: 0.22, decay: 0.010 },
  ], 0.068);
  softClip(buf, 1.4);
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.035);
  return normalizePeak(buf, 0.86);
}

function synthPercussionFire() {
  const rng = makeRng('percussion-fire');
  const buf = makeBuf(0.68);
  // Crisp percussion-cap snap followed milliseconds later by sharp black-powder crack
  addModal(buf, [
    { f: 3650, amp: 0.62, decay: 0.014, attack: 0.0005 },
    { f: 1920, amp: 0.44, decay: 0.024, attack: 0.0005 },
  ], 0.002);
  addModal(buf, [
    { f: 182, fEnd: 62, amp: 1.15, decay: 0.11, attack: 0.001 },
    { f: 480, fEnd: 170, amp: 0.65, decay: 0.062, attack: 0.001 },
    { f: 1420, amp: 0.36, decay: 0.045 },
  ], 0.014);
  addNoiseBurst(buf, rng, {
    startSec: 0.012, durSec: 0.19, amp: 1.65, noise: 'white',
    filterType: 'bandpass', f0: 3600, f1: 680, q: 0.8, attackSec: 0.001, decayPow: 2.0,
  });
  addNoiseBurst(buf, rng, {
    startSec: 0.015, durSec: 0.28, amp: 0.82, noise: 'pink',
    filterType: 'lowpass', f0: 1500, f1: 240, q: 0.7, attackSec: 0.002, decayPow: 2.2,
  });
  softClip(buf, 2.05);
  addEchoes(buf, [
    [0.08, 0.30, 2100],
    [0.19, 0.18, 1250],
    [0.34, 0.10, 820],
  ]);
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.07);
  return normalizePeak(buf, 0.92);
}

function synthPercussionReload() {
  const rng = makeRng('percussion-reload');
  const buf = makeBuf(0.78);
  // Metallic ramrod scrape down rifled bore
  addNoiseBurst(buf, rng, {
    startSec: 0.04, durSec: 0.26, amp: 0.42, noise: 'white',
    filterType: 'bandpass', f0: 2100, f1: 4200, q: 3.0, attackSec: 0.018, decayPow: 1.1,
  });
  // Lead ball seating thump
  addModal(buf, [
    { f: 210, fEnd: 130, amp: 0.65, decay: 0.042 },
    { f: 780, amp: 0.25, decay: 0.025 },
  ], 0.32);
  // Ramrod tap return
  addNoiseBurst(buf, rng, {
    startSec: 0.39, durSec: 0.11, amp: 0.28, noise: 'white',
    filterType: 'bandpass', f0: 3400, f1: 1900, q: 2.8, attackSec: 0.01, decayPow: 1.5,
  });
  // Tiny brass percussion cap press & hammer half-cock click
  addModal(buf, [
    { f: 3120, amp: 0.52, decay: 0.020 },
    { f: 4860, amp: 0.28, decay: 0.012 },
    { f: 1480, amp: 0.30, decay: 0.025 },
  ], 0.57);
  addModal(buf, [
    { f: 2240, amp: 0.46, decay: 0.014 },
    { f: 960, amp: 0.28, decay: 0.020 },
  ], 0.65);
  dcBlock(buf);
  applyEdgeFades(buf, 0.002, 0.05);
  return normalizePeak(buf, 0.78);
}

function synthPlayerHeal() {
  const rng = makeRng('player-heal');
  const buf = makeBuf(1.15);
  // Glass stopper uncork pop + subtle vial clink
  addModal(buf, [
    { f: 340, fEnd: 920, amp: 0.78, decay: 0.048, attack: 0.004 },
    { f: 2880, amp: 0.26, decay: 0.095, attack: 0.001 },
    { f: 4410, amp: 0.16, decay: 0.075, attack: 0.001 },
  ], 0.05);
  // Soft liquid swallow / glug
  addNoiseBurst(buf, rng, {
    startSec: 0.26, durSec: 0.18, amp: 0.34, noise: 'pink',
    filterType: 'bandpass', f0: 420, f1: 780, q: 2.6, attackSec: 0.03, decayPow: 1.6,
  });
  addModal(buf, [
    { f: 260, fEnd: 175, amp: 0.38, decay: 0.065, attack: 0.015 },
    { f: 320, fEnd: 210, amp: 0.28, decay: 0.055, attack: 0.012 },
  ], 0.31);
  // Calm, warm relieved exhale
  addNoiseBurst(buf, rng, {
    startSec: 0.50, durSec: 0.56, amp: 0.36, noise: 'pink',
    filterType: 'bandpass', f0: 680, f1: 310, q: 1.2, attackSec: 0.09, decayPow: 1.9,
  });
  dcBlock(buf);
  applyEdgeFades(buf, 0.005, 0.12);
  return normalizePeak(buf, 0.72);
}

function synthSaveQuill() {
  const rng = makeRng('save-quill');
  const buf = makeBuf(0.65);
  // Three delicate fountain/quill nib scratches across heavy rag paper
  const strokes = [
    [0.03, 0.17, 2900, 4200, 0.62],
    [0.24, 0.14, 3400, 2600, 0.52],
    [0.42, 0.18, 2500, 3900, 0.46],
  ];
  for (const [st, dur, f0, f1, amp] of strokes) {
    addNoiseBurst(buf, rng, {
      startSec: st, durSec: dur, amp, noise: 'white',
      filterType: 'bandpass', f0, f1, q: 3.6, attackSec: 0.014, decayPow: 1.25,
    });
    addNoiseBurst(buf, rng, {
      startSec: st + 0.005, durSec: dur * 0.9, amp: amp * 0.28, noise: 'pink',
      filterType: 'highpass', f0: 1800, q: 0.8, attackSec: 0.01, decayPow: 1.3,
    });
  }
  dcBlock(buf);
  applyEdgeFades(buf, 0.003, 0.06);
  return normalizePeak(buf, 0.66);
}

function synthCasingClink() {
  const rng = makeRng('casing-clink');
  const buf = makeBuf(0.22);
  // High-Q brass .455 / hull ping bouncing twice on stone
  const taps = [
    [0.008, 1.0, 1.0],
    [0.095, 0.42, 1.03],
    [0.148, 0.18, 0.98],
  ];
  for (const [t, g, p] of taps) {
    addModal(buf, [
      { f: 3180 * p, amp: 0.65 * g, decay: 0.048 },
      { f: 4720 * p, amp: 0.48 * g, decay: 0.036 },
      { f: 6890 * p, amp: 0.30 * g, decay: 0.022 },
      { f: 1940 * p, amp: 0.22 * g, decay: 0.030 },
    ], t);
    addNoiseBurst(buf, rng, {
      startSec: t, durSec: 0.009, amp: 0.28 * g, noise: 'white',
      filterType: 'highpass', f0: 3600, q: 1.0, attackSec: 0.0005, decayPow: 2.5,
    });
  }
  dcBlock(buf);
  applyEdgeFades(buf, 0.001, 0.025);
  return normalizePeak(buf, 0.62);
}

// ---------------------------------------------------------------------------
// Build All Assets & Emit Manifest
// ---------------------------------------------------------------------------
function mergeManifest(filePath, entries) {
  const existing = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : {};
  const reverbs = existing.reverbs;
  delete existing.reverbs;
  Object.assign(existing, entries);
  if (reverbs !== undefined) existing.reverbs = reverbs;
  fs.writeFileSync(filePath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
}

function main() {
  const onlyM2 = process.argv.includes('--only-m2');
  const SOUNDS_JSON_PATH = path.join(AUDIO_DIR, 'sounds.json');
  fs.mkdirSync(IR_DIR, { recursive: true });

  let fileCount = 0;
  let totalBytes = 0;
  const manifest = {};

  const emit = (relPath, buf) => {
    const full = path.join(AUDIO_DIR, relPath);
    const bytes = writeWav(full, [buf], SR);
    fileCount++;
    totalBytes += bytes;
    return relPath;
  };

  const emitStereo = (relPath, lr) => {
    const full = path.join(AUDIO_DIR, relPath);
    const bytes = writeWav(full, lr, SR);
    fileCount++;
    totalBytes += bytes;
    return relPath;
  };

  const m2Entries = () => ({
    'coach-fire': emit('starter/coach-fire.wav', synthCoachFire()),
    'coach-break': emit('starter/coach-break.wav', synthCoachBreak()),
    'coach-shell': emit('starter/coach-shell.wav', synthCoachShell()),
    'coach-snap': emit('starter/coach-snap.wav', synthCoachSnap()),
    'percussion-fire': emit('starter/percussion-fire.wav', synthPercussionFire()),
    'percussion-reload': emit('starter/percussion-reload.wav', synthPercussionReload()),
    'player-heal': emit('starter/player-heal.wav', synthPlayerHeal()),
    'save-quill': emit('starter/save-quill.wav', synthSaveQuill()),
    'casing-clink': emit('starter/casing-clink.wav', synthCasingClink()),
  });

  if (onlyM2) {
    const entries = m2Entries();
    mergeManifest(MANIFEST_PATH, entries);
    mergeManifest(SOUNDS_JSON_PATH, entries);
    console.log(`Generated ${fileCount} M2 WAV files (${(totalBytes / 1024).toFixed(1)} KB / ${totalBytes} bytes) -> ${STARTER_DIR}`);
    console.log(`Merged into -> ${MANIFEST_PATH} & ${SOUNDS_JSON_PATH}`);
    return;
  }

  // 1. Footsteps (3 variants per surface x pace)
  for (const surface of ['stone', 'wood', 'rug']) {
    for (const pace of ['walk', 'jog', 'crouch']) {
      const key = pace === 'walk' ? `footstep-${surface}` : `footstep-${surface}-${pace}`;
      const list = [];
      for (let v = 1; v <= 3; v++) {
        const rel = `starter/${key}-0${v}.wav`;
        emit(rel, synthFootstep(surface, pace, v));
        list.push(rel);
      }
      manifest[key] = list;
    }
  }
  manifest['footstep'] = [...manifest['footstep-stone']]; // legacy alias
  manifest['land-soft'] = emit('starter/land-soft.wav', synthLandSoft());
  manifest['crouch-cloth'] = emit('starter/crouch-cloth.wav', synthCrouchCloth());

  // 2. Room Ambiences (seamless 8 s mono)
  manifest['ambience'] = emit('starter/ambience.wav', synthAmbience('default'));
  manifest['ambience-hall'] = emit('starter/ambience-hall.wav', synthAmbience('hall'));
  manifest['ambience-study'] = emit('starter/ambience-study.wav', synthAmbience('study'));
  manifest['ambience-parlor'] = emit('starter/ambience-parlor.wav', synthAmbience('parlor'));
  manifest['ambience-safe-room'] = emit('starter/ambience-safe-room.wav', synthAmbience('safe-room'));

  // 3. UI
  manifest['pickup'] = emit('starter/pickup.wav', synthPickup());
  manifest['examine-open'] = emit('starter/examine-open.wav', synthExamineOpen());
  manifest['examine-close'] = emit('starter/examine-close.wav', synthExamineClose());
  manifest['bag-open'] = emit('starter/bag-open.wav', synthBagOpen());
  manifest['bag-close'] = emit('starter/bag-close.wav', synthBagClose());
  manifest['note-added'] = emit('starter/note-added.wav', synthNoteAdded());

  // 4. Lights & Tools
  manifest['equip-candle'] = emit('starter/equip-candle.wav', synthEquipCandle());
  const bullseyeRel = emit('starter/equip-bullseye_lantern.wav', synthEquipBullseye());
  manifest['equip-flashlight'] = bullseyeRel; // legacy alias
  manifest['equip-bullseye_lantern'] = bullseyeRel;
  manifest['equip-lantern'] = emit('starter/equip-lantern.wav', synthEquipLantern());
  manifest['shutter-open'] = emit('starter/shutter-open.wav', synthShutter(true));
  manifest['shutter-close'] = emit('starter/shutter-close.wav', synthShutter(false));
  manifest['lantern-creak'] = emit('starter/lantern-creak.wav', synthLanternCreak());

  // 5. Wing 1 Puzzle
  manifest['door-locked'] = emit('starter/door-locked.wav', synthDoorLocked());
  manifest['pick-use'] = emit('starter/pick-use.wav', synthPickUse());
  manifest['drawer-open'] = emit('starter/drawer-open.wav', synthDrawerOpen());
  manifest['dial-click'] = emit('starter/dial-click.wav', synthDialClick());
  manifest['box-wrong'] = emit('starter/box-wrong.wav', synthBoxWrong());
  manifest['box-open'] = emit('starter/box-open.wav', synthBoxOpen());
  manifest['key-turn'] = emit('starter/key-turn.wav', synthKeyTurn());
  manifest['door-open'] = emit('starter/door-open.wav', synthDoorOpen());

  // 6. Period Combat
  manifest['equip-revolver'] = emit('starter/equip-revolver.wav', synthEquipRevolver());
  manifest['revolver-fire'] = [
    emit('starter/revolver-fire-01.wav', synthRevolverFire(1)),
    emit('starter/revolver-fire-02.wav', synthRevolverFire(2)),
  ];
  manifest['revolver-dry'] = emit('starter/revolver-dry.wav', synthRevolverDry());
  manifest['revolver-open'] = emit('starter/revolver-open.wav', synthRevolverOpen());
  manifest['revolver-shell'] = emit('starter/revolver-shell.wav', synthRevolverShell());
  manifest['revolver-close'] = emit('starter/revolver-close.wav', synthRevolverClose());
  Object.assign(manifest, m2Entries());
  manifest['shove-whoosh'] = emit('starter/shove-whoosh.wav', synthShoveWhoosh());
  manifest['shove-hit'] = emit('starter/shove-hit.wav', synthShoveHit());
  manifest['parry-clang'] = emit('starter/parry-clang.wav', synthParryClang());
  manifest['bullet-impact-stone'] = emit('starter/bullet-impact-stone.wav', synthBulletImpact('stone'));
  manifest['bullet-impact-wood'] = emit('starter/bullet-impact-wood.wav', synthBulletImpact('wood'));
  manifest['bullet-impact-flesh'] = emit('starter/bullet-impact-flesh.wav', synthBulletImpact('flesh'));
  manifest['bullet-impact-metal'] = emit('starter/bullet-impact-metal.wav', synthBulletImpact('metal'));

  // 7. Enemy & Tension
  manifest['enemy-wax-step'] = [
    emit('starter/enemy-wax-step-01.wav', synthEnemyWaxStep(1)),
    emit('starter/enemy-wax-step-02.wav', synthEnemyWaxStep(2)),
  ];
  manifest['enemy-wax-groan'] = emit('starter/enemy-wax-groan.wav', synthEnemyWaxGroan());
  manifest['enemy-wax-attack'] = emit('starter/enemy-wax-attack.wav', synthEnemyWaxAttack());
  manifest['enemy-wax-stagger'] = emit('starter/enemy-wax-stagger.wav', synthEnemyWaxStagger());
  manifest['enemy-wax-down'] = emit('starter/enemy-wax-down.wav', synthEnemyWaxDown());
  manifest['heartbeat-slow'] = emit('starter/heartbeat-slow.wav', synthHeartbeatSlow());
  manifest['heartbeat-fast'] = emit('starter/heartbeat-fast.wav', synthHeartbeatFast());
  manifest['player-breath-tense'] = emit('starter/player-breath-tense.wav', synthPlayerBreathTense());
  manifest['player-hurt'] = emit('starter/player-hurt.wav', synthPlayerHurt());
  manifest['sting-spotted'] = emit('starter/sting-spotted.wav', synthStingSpotted());
  manifest['sting-safe-room'] = emit('starter/sting-safe-room.wav', synthStingSafeRoom());
  manifest['door-slam-far'] = emit('starter/door-slam-far.wav', synthDoorSlamFar());

  // 8. Stereo Room Reverb IRs (02 §4.2)
  const irSpecs = [
    { name: 'hall', rt60: 1.85, preDelayMs: 24, dampHz: 4200, duration: 2.38, density: 1650, earlyCount: 14, earlyGain: 0.72 },
    { name: 'study', rt60: 0.75, preDelayMs: 10, dampHz: 2900, duration: 0.99, density: 2200, earlyCount: 16, earlyGain: 0.60 },
    { name: 'parlor', rt60: 0.62, preDelayMs: 8, dampHz: 2600, duration: 0.82, density: 2400, earlyCount: 14, earlyGain: 0.52 },
    { name: 'safe_room', rt60: 0.48, preDelayMs: 6, dampHz: 2400, duration: 0.66, density: 2600, earlyCount: 12, earlyGain: 0.48 },
  ];
  manifest['reverbs'] = {};
  for (const spec of irSpecs) {
    manifest['reverbs'][spec.name] = emitStereo(`starter/ir/${spec.name}.wav`, synthReverbIR(spec));
  }

  mergeManifest(MANIFEST_PATH, manifest);
  mergeManifest(SOUNDS_JSON_PATH, manifest);

  const totalMB = totalBytes / (1024 * 1024);
  console.log(`Generated ${fileCount} WAV files (${totalMB.toFixed(2)} MB / ${totalBytes} bytes) -> ${STARTER_DIR}`);
  console.log(`Manifests updated -> ${MANIFEST_PATH} & ${SOUNDS_JSON_PATH}`);
}

main();
