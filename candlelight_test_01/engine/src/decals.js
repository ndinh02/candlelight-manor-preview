import * as THREE from 'three';
import { createBallisticDecalMaterial } from './shaders.js';

/**
 * What bullets do to the house. Every hole is one instance of one mesh: a small grid that bends to the surface under it, cut by a
 * height map (parallax, its own shadow under the held light) and lit by the same lights as the wall round it. 96 of them; the
 * oldest makes room for the newest and nothing is allocated for a shot. A hole in something that moves goes with it.
 * The dust and sparks are one set of 128 points.
 */

export const MATTER = ['metal_brass', 'metal_iron', 'stone', 'wood', 'wax', 'cloth', 'glass', 'flesh'];
const ROW = [0, 0, 1, 2, 3, 3, 3, 3], ALT = { cloth: 2, glass: 3 }; // row in the atlas; the last two cells of row 3 are a tear and a star
/** Width of the whole mark in metres for a .455, and how deep its hole is as a share of that. */
const SIZE = [0.046, 0.044, 0.070, 0.054, 0.060, 0.062, 0.110, 0.044];
const GRAZE = 0.309; // cosine of 72 degrees off the normal
const CELL = 128, GRID = 4;

// ------------------------------------------------------------------------------------------------------------- the atlas
const fract = (x) => x - Math.floor(x);
const hash = (x, y, s) => fract(Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453);
function noise(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j, s) * (1 - a) + hash(i + 1, j, s) * a) * (1 - b) + (hash(i, j + 1, s) * (1 - a) + hash(i + 1, j + 1, s) * a) * b;
}
const fbm = (x, y, s) => noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 3) * 0.3 + noise(x * 4.3, y * 4.3, s + 7) * 0.15;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const FLAT = 0.80; // the untouched surface; a burr stands up to 1, the bottom of a hole is 0

/** One cell: [height, zone] at (x, y) in -1..1. Zone: under .38 what lies round the hole, to .65 its torn edge, above that the fresh inside. */
function shape(row, col, x, y) {
  const s = row * 17 + col * 5 + 1, ang = Math.atan2(y, x);
  const ragged = (k, n) => 1 + k * (noise(Math.cos(ang) * n + 9, Math.sin(ang) * n + 9, s) * 2 - 1);
  let r = Math.hypot(x, y), h = FLAT, zone = 0;
  if (row === 0 && col === 3) { // the furrow of a bullet that did not go in; the mark itself is stretched along x
    const w = 0.16 * ragged(0.25, 5) * (0.55 + 0.45 * ss(-0.95, -0.2, x)), d = Math.abs(y + 0.03 * Math.sin(x * 5)) / w, ends = ss(-0.92, -0.45, x) * (1 - ss(0.55, 0.92, x));
    const line = 0.10 * (noise(x * 1.5, y * 60, s) - 0.5);
    h = FLAT + ends * (-0.42 * (1 - ss(0.2, 1, d)) + 0.18 * ss(0.85, 1.1, d) * (1 - ss(1.15, 1.7, d)) + line * (1 - ss(0.9, 1.3, d)));
    zone = ends * Math.max(0.95 * (1 - ss(0.75, 1.05, d)), 0.55 * (1 - ss(1.1, 1.75, d)));
  } else if (row === 0) {
    if (col === 1) { x += 0.05; y -= 0.03; r = Math.hypot(x, y * 1.12); }
    const R = [0.27, 0.24, 0.29][col] * ragged(0.07, 3), d = r / R;
    const petal = 0.5 + 0.5 * Math.sin(ang * (5 + col) + s) * 0.6;
    h = d < 1 ? FLAT * (0.02 + 0.98 * d ** 2.6) : FLAT + 0.20 * petal * (1 - ss(1.05, 1.55, d)) * ss(0.96, 1.08, d);
    if (col === 2 && d < 1) h = Math.min(h, FLAT * ss(-0.5, 1.2, (x * 0.8 + y * 0.6) / R + 0.4));
    zone = d < 0.98 ? 1 - 0.22 * d : d < 1.5 ? 0.62 - 0.22 * ss(1.0, 1.5, d) : 0.36 * (1 - ss(0.40, 0.96, r * ragged(0.18, 2.5)));
  } else if (row === 1) {
    // Broken stone comes away in flakes: a wide shallow scar with steps in it, and a deep middle.
    const facet = 1 + 0.26 * (noise(ang * 1.9 + 20, col * 3.1, s) * 2 - 1) + 0.13 * Math.abs(fract(ang * (2.1 + col * 0.4) + s * 0.37) * 2 - 1);
    const d = r / (0.46 * facet), step = Math.floor(fbm(x * 3 + 5, y * 3 + 5, s) * 4) / 4;
    const deep = 1 - ss(0.10, 0.34, r * ragged(0.2, 4));
    h = d < 1 ? FLAT * (0.40 + 0.26 * step + 0.34 * d ** 3) - 0.38 * deep + 0.10 * (fbm(x * 9, y * 9, s) - 0.5) : FLAT;
    const crack = Math.abs(fract((ang / Math.PI) * (2.5 + col) + 0.25 * noise(r * 6, ang, s)) - 0.5) < 0.022 / Math.max(0.2, r) && d > 1 && r < 0.62 + 0.3 * noise(Math.floor(ang * 3), 1, s);
    if (crack) h = FLAT - 0.35;
    zone = d < 1 ? 0.78 + 0.2 * (1 - d) : crack ? 0.5 : 0.36 * (1 - ss(0.45, 0.98, r)) * (0.4 + 0.9 * fbm(x * 7, y * 7, s + 2));
  } else if (row === 2) {
    // The grain runs along y: it splits further that way, and the fibres stand up along the split.
    const fibre = noise(x * 26, y * 2.2, s), d = Math.hypot(x / 0.21, y / (0.44 + 0.28 * noise(x * 14, col, s))) * ragged(0.10, 5);
    const hole = 1 - ss(0.12, 0.21, Math.hypot(x, y * 0.85));
    h = d < 1 ? FLAT * (0.42 + 0.50 * fibre * d + 0.10 * d) - 0.42 * hole : FLAT + 0.20 * (1 - ss(1, 1.35, d)) * ss(0.45, 0.8, fibre);
    const split = Math.abs(x - 0.05 * Math.sin(y * 4 + s)) < 0.020 * (1 - Math.abs(y)) && Math.abs(y) < 0.9;
    if (split) h = Math.min(h, 0.30);
    zone = d < 1 ? 0.72 + 0.26 * (1 - d) : split ? 0.60 : d < 1.35 ? 0.58 - 0.18 * ss(1, 1.35, d) : 0.34 * (1 - ss(0.30, 0.80, Math.hypot(x, y * 0.7) * ragged(0.15, 3)));
  } else if (col < 2) { // wax: pushed, not broken; a thick soft lip
    const d = Math.hypot(x, y * (1 + 0.15 * col)) / (0.36 * ragged(0.08, 1.7));
    h = d < 1 ? FLAT * (0.05 + 0.95 * ss(0, 1.05, d)) : FLAT + 0.20 * Math.exp(-(((d - 1.18) / 0.20) ** 2));
    zone = d < 1 ? 0.70 + 0.28 * (1 - d) : 0.60 * (1 - ss(1.05, 1.95, d));
  } else if (col === 2) { // cloth: a small frayed tear
    const d = Math.hypot(x / 0.30, y / 0.46) * ragged(0.32, 9);
    h = d < 1 ? FLAT * 0.12 : FLAT + 0.12 * (1 - ss(1, 1.6, d)) * noise(ang * 9, r * 7, s);
    zone = d < 1 ? 0.95 : d < 1.5 ? 0.50 : 0.34 * (1 - ss(0.50, 0.95, r));
  } else { // glass: a star, and rings between its rays
    const rays = 11, a = (ang / (2 * Math.PI) + 0.5) * rays + 0.35 * noise(r * 5, Math.floor(ang * 2), s), k = Math.floor(a), long = 0.45 + 0.5 * hash(k, 2, s);
    const ray = Math.abs(fract(a) - 0.5) * 2 * Math.PI * r / rays < 0.010 && r < long, ring = [0.24, 0.42, 0.66].some((q) => Math.abs(r - q * (0.9 + 0.22 * hash(k, q, s))) < 0.008) && r < long;
    const hole = r < 0.075;
    h = hole ? 0 : ray || ring ? 0.35 : FLAT;
    zone = hole ? 0.96 : ray || ring ? 0.55 : 0.10 * (1 - ss(0.1, 0.6, r));
  }
  const edge = 1 - ss(0.90, 0.985, Math.max(Math.abs(x), Math.abs(y))); // nothing reaches the cell's border
  return [Math.min(1, Math.max(0, FLAT + (h - FLAT) * edge)), Math.min(1, Math.max(0, zone * edge))];
}

/** RG: normal, B: height, A: zone. 512 x 512, made once in about a twentieth of a second. */
export function buildImpactAtlas() {
  const W = CELL * GRID, data = new Uint8Array(W * W * 4), H = new Float32Array(CELL * CELL);
  for (let row = 0; row < GRID; row++) for (let col = 0; col < GRID; col++) {
    const at = (i, j) => ((row * CELL + j) * W + col * CELL + i) * 4;
    for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) {
      const [h, zone] = shape(row, col, (i + 0.5) / CELL * 2 - 1, (j + 0.5) / CELL * 2 - 1);
      H[j * CELL + i] = h;
      const o = at(i, j); data[o + 2] = h * 255; data[o + 3] = zone * 255;
    }
    const g = (i, j) => H[Math.min(CELL - 1, Math.max(0, j)) * CELL + Math.min(CELL - 1, Math.max(0, i))];
    for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) {
      const dx = (g(i - 1, j) - g(i + 1, j)) * 13, dy = (g(i, j - 1) - g(i, j + 1)) * 13, l = 1 / Math.hypot(dx, dy, 1), o = at(i, j);
      data[o] = (dx * l * 0.5 + 0.5) * 255; data[o + 1] = (dy * l * 0.5 + 0.5) * 255;
    }
  }
  const t = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  t.name = 'impact_atlas';
  t.magFilter = t.minFilter = THREE.LinearFilter; // no mips: they would run the cells together
  t.needsUpdate = true;
  return t;
}

// -------------------------------------------------------------------------------------------------------------- the pool
export function createDecalPool({ scene, sharedUniforms, maxDecals = 96, maxMotes = 128 }) {
  const geo = new THREE.PlaneGeometry(1, 1, 6, 6);
  const info = new THREE.InstancedBufferAttribute(new Float32Array(maxDecals * 4), 4), bend = new THREE.InstancedBufferAttribute(new Float32Array(maxDecals * 4), 4);
  geo.setAttribute('aInfo', info); // matter, cell column, row, time of birth
  geo.setAttribute('aBend', bend); // how far the surface falls away at the ends of x and of y (m), depth of the hole (share of the width), 1 for a ricochet
  const mesh = new THREE.InstancedMesh(geo, createBallisticDecalMaterial(sharedUniforms, buildImpactAtlas()), maxDecals);
  mesh.name = 'bullet_marks';
  mesh.userData.everywhere = true; // the room culler would file all of them under one room
  mesh.frustumCulled = false; mesh.count = 0; mesh.renderOrder = 2;
  scene.add(mesh);

  const slots = Array.from({ length: maxDecals }, () => ({ live: false, owner: null, local: new THREE.Matrix4(), room: null }));
  let next = 0, shots = 0;
  const m = new THREE.Matrix4(), inv = new THREE.Matrix4(), none = new THREE.Matrix4().makeScale(0, 0, 0);
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3(), O = new THREE.Vector3(), D = new THREE.Vector3();

  /**
   * `probe(origin, direction, far)`: distance to the surface or null; it tells a flat wall from a rod. `owner`: what the hole belongs to when
   * that can move. Returns { ricochet, matter } for the sound and the sparks.
   */
  function spawnBulletDecal({ point, normal, rayDir, matter = 'stone', owner = null, room = null, probe = null, scale = 1, round = 0 }, rnd = Math.random) {
    const kind = Math.max(0, MATTER.indexOf(matter)), metal = kind < 2;
    Z.copy(normal).normalize();
    const cos = Math.abs(rayDir.dot(Z)), ricochet = metal && cos < GRAZE;
    let w = SIZE[kind] * scale * (0.92 + rnd() * 0.22), hh = w;
    if (ricochet || matter === 'wood') {
      // Along the shot, or along the grain: upright in a wall, lengthwise on a floor.
      if (ricochet) X.copy(rayDir).addScaledVector(Z, -rayDir.dot(Z)).normalize();
      else { Y.set(0, 1, 0); if (Math.abs(Z.y) > 0.7) Y.set(0, 0, 1); X.crossVectors(Y, Z).normalize(); }
      if (ricochet) w *= 2.8 + rnd();
    } else {
      X.set(Math.abs(Z.y) > 0.9 ? 1 : 0, Math.abs(Z.y) > 0.9 ? 0 : 1, 0).cross(Z).normalize();
      const a = rnd() * Math.PI * 2;
      X.applyAxisAngle(Z, a);
    }
    Y.crossVectors(Z, X).normalize();
    // Feel for the surface a little way out on each side.
    let fallX = round > 0 ? (w * w * 0.25) / (2 * round) : 0, fallY = round > 0 ? (hh * hh * 0.25) / (2 * round) : 0;
    if (probe) {
      const reach = (axis, half) => {
        let most = 0;
        for (const s of [-1, 1]) {
          O.copy(point).addScaledVector(axis, s * half).addScaledVector(Z, 0.03);
          const d = probe(O, D.copy(Z).negate(), 0.075);
          most = Math.max(most, d === null ? 0.045 : d - 0.03);
        }
        return Math.max(0, most);
      };
      fallX = reach(X, w * 0.38) / 0.58; fallY = reach(Y, hh * 0.38) / 0.58; // at 0.76 of the way out, and it falls with the square
      if (fallX > 0.02) { w *= 0.6; fallX = Math.min(0.018, fallX * 0.36); }
      if (fallY > 0.02) { hh *= 0.6; fallY = Math.min(0.018, fallY * 0.36); }
    }
    const i = next; next = (next + 1) % maxDecals; mesh.count = Math.max(mesh.count, i + 1); shots++;
    P.copy(point).addScaledVector(Z, 0.0015);
    m.makeBasis(X.multiplyScalar(w), Y.multiplyScalar(hh), Z).setPosition(P);
    const s = slots[i];
    s.live = true; s.owner = owner; s.room = room;
    if (owner) { owner.updateWorldMatrix(true, false); s.local.multiplyMatrices(inv.copy(owner.matrixWorld).invert(), m); }
    mesh.setMatrixAt(i, m);
    const col = ricochet ? 3 : ALT[matter] ?? Math.floor(rnd() * (ROW[kind] === 3 ? 2 : ROW[kind] === 0 ? 3 : 4));
    info.setXYZW(i, kind, col, ROW[kind], sharedUniforms.uTime.value);
    bend.setXYZW(i, fallX, fallY, [0.16, 0.16, 0.20, 0.17, 0.22, 0.10, 0.05, 0.14][kind] * (ricochet ? 0.18 : 1), ricochet ? 1 : 0);
    info.needsUpdate = bend.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
    burst(point, normal, rayDir, kind, ricochet, rnd);
    return { ricochet, matter };
  }

  // ---- dust and sparks ----
  const motes = Array.from({ length: maxMotes }, () => ({ v: new THREE.Vector3(), age: 1, life: 0, spark: 0, size: 0 }));
  const mPos = new THREE.BufferAttribute(new Float32Array(maxMotes * 3), 3), mCol = new THREE.BufferAttribute(new Float32Array(maxMotes * 4), 4), mSize = new THREE.BufferAttribute(new Float32Array(maxMotes), 1);
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute('position', mPos); mGeo.setAttribute('aCol', mCol); mGeo.setAttribute('aSize', mSize);
  const points = new THREE.Points(mGeo, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uHandPos: sharedUniforms.uHandPos, uHandCol: sharedUniforms.uHandCol, uHandEnabled: sharedUniforms.uHandEnabled, uMuzzlePos: sharedUniforms.uMuzzlePos, uMuzzleCol: sharedUniforms.uMuzzleCol },
    vertexShader: /* glsl */ `
      in vec4 aCol; in float aSize; // rgb, and how much it covers: 0 for a spark, which only adds light
      uniform vec3 uHandPos, uHandCol, uMuzzlePos, uMuzzleCol; uniform float uHandEnabled;
      out vec4 vCol;
      void main() {
        vec4 v = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp(aSize * projectionMatrix[1][1] * 540.0 / max(0.05, -v.z), 1.0, 90.0);
        vec3 h = uHandPos - position, z = uMuzzlePos - position;
        vec3 light = vec3(0.10, 0.065, 0.035) + uHandEnabled * uHandCol * 0.10 / (dot(h, h) + 0.15) + uMuzzleCol * 0.05 / (dot(z, z) + 0.15);
        vCol = vec4(aCol.a > 0.0 ? aCol.rgb * min(light, vec3(1.5)) * aCol.a : aCol.rgb, aCol.a);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec4 vCol; out vec4 fragColor;
      void main() { float r = length(gl_PointCoord * 2.0 - 1.0), k = exp(-r * r * 3.2) * (1.0 - smoothstep(0.8, 1.0, r)); fragColor = vCol * k; }`,
  }), 1);
  points.name = 'impact_motes'; points.frustumCulled = false; points.visible = false; points.renderOrder = 3;
  scene.add(points);
  let nextMote = 0, busy = false;
  const DUST = [null, null, [0.62, 0.57, 0.50], [0.42, 0.29, 0.17], [0.75, 0.58, 0.34], [0.20, 0.16, 0.14], [0.55, 0.62, 0.62], [0.30, 0.10, 0.07]];
  function burst(point, normal, rayDir, kind, ricochet, rnd) {
    const metal = kind < 2, n = metal ? (ricochet ? 14 : 10) : kind === 2 ? 12 : 8;
    // Thrown back off the surface; a ricochet carries on the way it was going.
    X.copy(rayDir).addScaledVector(normal, -2 * rayDir.dot(normal)).normalize();
    D.copy(normal).lerp(X, ricochet ? 0.85 : 0.35).normalize();
    for (let k = 0; k < n; k++) {
      const i = nextMote, q = motes[i]; nextMote = (nextMote + 1) % maxMotes;
      const fast = metal ? 2.2 + rnd() * 4.5 : k % 3 === 0 ? 1.2 + rnd() * 1.8 : 0.15 + rnd() * 0.45, wide = metal ? 0.55 : 0.8;
      q.v.copy(D).addScaledVector(O.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5), wide * 2).normalize().multiplyScalar(fast);
      q.age = 0; q.spark = metal ? 1 : 0; q.grit = !metal && k % 3 === 0;
      q.life = metal ? 0.16 + rnd() * 0.32 : q.grit ? 0.5 : 0.6 + rnd() * 0.5;
      q.size = metal ? 0.0025 + rnd() * 0.0025 : q.grit ? 0.004 + rnd() * 0.005 : 0.05 + rnd() * 0.06;
      q.kind = kind;
      mPos.setXYZ(i, point.x + normal.x * 0.01, point.y + normal.y * 0.01, point.z + normal.z * 0.01);
    }
    busy = true;
  }
  function moveMotes(dt) {
    if (!busy) return;
    busy = false;
    for (let i = 0; i < maxMotes; i++) {
      const q = motes[i];
      if (q.age >= q.life) { mSize.setX(i, 0); mCol.setXYZW(i, 0, 0, 0, 0); continue; }
      busy = true;
      q.age += dt;
      const heavy = q.spark || q.grit, t = Math.min(1, q.age / q.life);
      q.v.y -= (heavy ? 7.5 : 0.10) * dt; q.v.multiplyScalar(Math.exp(-dt * (heavy ? 0.9 : 3.2)));
      mPos.setXYZ(i, mPos.getX(i) + q.v.x * dt, mPos.getY(i) + q.v.y * dt, mPos.getZ(i) + q.v.z * dt);
      if (q.spark) { const k = 9 * (1 - t) ** 1.5; mCol.setXYZW(i, k, k * (0.55 - 0.30 * t), k * (0.18 - 0.14 * t), 0); mSize.setX(i, q.size); }
      else { const c = DUST[q.kind]; mCol.setXYZW(i, c[0], c[1], c[2], (q.grit ? 0.85 : 0.13) * (1 - t) ** 1.3); mSize.setX(i, q.size * (q.grit ? 1 : 1 + 2.2 * t)); }
    }
    mPos.needsUpdate = mCol.needsUpdate = mSize.needsUpdate = true;
    points.visible = busy;
  }

  const shown = (o) => { for (; o; o = o.parent) { if (!o.visible) return false; if (o === scene) return true; } return null; };
  function drop(i) { const s = slots[i]; s.live = false; s.owner = null; mesh.setMatrixAt(i, none); mesh.instanceMatrix.needsUpdate = true; }
  const stats = { active: 0, max: maxDecals, moving: 0, motes: 0, shots: 0 };
  return {
    spawnBulletDecal,
    update(dt) {
      moveMotes(dt);
      for (let i = 0; i < mesh.count; i++) {
        const s = slots[i];
        if (!s.live || !s.owner) continue;
        const there = shown(s.owner);
        if (there === null) { drop(i); continue; } // taken away: picked up, or gone with the body it was in
        mesh.setMatrixAt(i, there ? m.multiplyMatrices(s.owner.matrixWorld, s.local) : none);
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    clearRoom(room) { slots.forEach((s, i) => { if (s.live && s.room === room) drop(i); }); },
    clearAll() { slots.forEach((s, i) => { if (s.live) drop(i); }); mesh.count = 0; next = 0; for (const q of motes) q.age = q.life; },
    getStats() { stats.active = slots.filter((s) => s.live).length; stats.moving = slots.filter((s) => s.live && s.owner).length; stats.motes = motes.filter((q) => q.age < q.life).length; stats.shots = shots; return { ...stats }; },
  };
}
