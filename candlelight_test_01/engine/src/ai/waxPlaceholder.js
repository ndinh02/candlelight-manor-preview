import * as THREE from 'three';

/**
 * The wax-bound servant, built from code: after sheets/08_wax_servant_enemy_turnaround.jpg: a stooped
 * footman in green livery and an iron collar, whose head, hands and shoulders have run like candles, with stubs still burning on
 * him. One skinned mesh (cloth, wax, linen, leather, iron), 17 bones, and the clips the AI asks
 * for by name. When assets/models/enemies/wax_servant.glb exists (same clip and bone names), that is used instead.
 * Metres; he stands on y = 0 and faces +z.
 */
const D = Math.PI / 180;

/** name: [parent, x, y, z] in the bind pose, world space. */
const BONES = {
  hips: [null, 0, 0.92, 0],
  spine: ['hips', 0, 1.08, -0.01],
  chest: ['spine', 0, 1.28, 0.00],
  neck: ['chest', 0, 1.46, 0.055],
  head: ['neck', 0, 1.535, 0.105],
  upper_arm_l: ['chest', 0.185, 1.405, 0.015], forearm_l: ['upper_arm_l', 0.235, 1.135, 0.010], hand_l: ['forearm_l', 0.250, 0.885, 0.050],
  upper_arm_r: ['chest', -0.185, 1.405, 0.015], forearm_r: ['upper_arm_r', -0.235, 1.135, 0.010], hand_r: ['forearm_r', -0.250, 0.885, 0.050],
  thigh_l: ['hips', 0.092, 0.90, 0], shin_l: ['thigh_l', 0.100, 0.485, 0.012], foot_l: ['shin_l', 0.104, 0.085, -0.010],
  thigh_r: ['hips', -0.092, 0.90, 0], shin_r: ['thigh_r', -0.100, 0.485, 0.012], foot_r: ['shin_r', -0.104, 0.085, -0.010],
};
const NAMES = Object.keys(BONES), INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const at = (n) => BONES[n].slice(1);

const noise = (x, y, z) => (Math.sin(x * 1.7 + y * 2.3 + 0.7) * Math.cos(z * 1.9 - x * 0.8) + 0.5 * Math.sin(x * 3.9 - z * 3.1 + y * 4.7 + 1.9) + 0.25 * Math.cos(y * 9.1 + x * 7.3 - z * 6.7)) / 1.75;

// ------------------------------------------------------------------------------------------------------------ mesh
/** Collects geometry with bone weights, by material slot. */
function sculptor() {
  const slots = [[], [], [], [], []]; // cloth, wax, linen, leather, iron
  /** `weigh(x, y, z)` returns { bone: weight }; `shape(v)` moves a vertex first. */
  function add(slot, geo, weigh, shape = null) {
    const g = geo.index ? geo : (() => { throw new Error('indexed geometry only'); })();
    const p = g.attributes.position, v = new THREE.Vector3();
    if (shape) { for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); shape(v); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); weld(g); }
    const si = new Uint16Array(p.count * 4), sw = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const w = Object.entries(typeof weigh === 'string' ? { [weigh]: 1 } : weigh(p.getX(i), p.getY(i), p.getZ(i))).filter(([, k]) => k > 1e-3).slice(0, 4);
      const sum = w.reduce((s, [, k]) => s + k, 0);
      w.forEach(([n, k], j) => { si[i * 4 + j] = INDEX[n]; sw[i * 4 + j] = k / sum; });
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    slots[slot].push(g);
  }
  /** Normals of vertices that share a place (seams, poles) are averaged. */
  function weld(g) {
    const p = g.attributes.position, n = g.attributes.normal, seen = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
      if (!seen.has(k)) seen.set(k, []);
      seen.get(k).push(i);
    }
    for (const ids of seen.values()) {
      if (ids.length < 2) continue;
      let x = 0, y = 0, z = 0;
      for (const i of ids) { x += n.getX(i); y += n.getY(i); z += n.getZ(i); }
      const l = Math.hypot(x, y, z) || 1;
      for (const i of ids) n.setXYZ(i, x / l, y / l, z / l);
    }
  }
  /** A tube through `rings` [{ p: [x,y,z], rx, rz, fold }], round in the plane across its own direction. */
  function tube(slot, rings, weigh, { seg = 20, folds = 0, cap = true, flat = false, gap = 0, uv = [2, 3] } = {}) {
    const P = [], U = [], I = [], pts = rings.map((r) => new THREE.Vector3(...r.p));
    const x = new THREE.Vector3(), z = new THREE.Vector3(), t = new THREE.Vector3(), v = new THREE.Vector3();
    let len = 0;
    const ring = (i, scale) => {
      const r = rings[i];
      t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
      if (flat) t.set(0, Math.sign(t.y) || 1, 0);
      z.set(0, 0, 1).addScaledVector(t, -t.z);
      if (z.lengthSq() < 0.05) z.set(0, 1, 0).addScaledVector(t, -t.y);
      z.normalize(); x.crossVectors(z, t).normalize();
      for (let s = 0; s <= seg; s++) {
        const a = Math.PI / 2 + gap + s / seg * (Math.PI * 2 - gap * 2), f = 1 + (r.fold ?? 0) * Math.sin(a * folds + i * 0.35);
        v.copy(pts[i]).addScaledVector(x, Math.cos(a) * r.rx * f * scale).addScaledVector(z, Math.sin(a) * (r.rz ?? r.rx) * f * scale);
        P.push(v.x, v.y, v.z); U.push(s / seg * uv[0] * 0.35, len * uv[1] * 0.45);
      }
    };
    const order = [];
    if (cap) order.push([0, 0.001]);
    for (let i = 0; i < rings.length; i++) order.push([i, 1]);
    if (cap) order.push([rings.length - 1, 0.001]);
    order.forEach(([i, s], k) => { if (k && order[k - 1][0] !== i) len += pts[i].distanceTo(pts[order[k - 1][0]]); ring(i, s); });
    const w = seg + 1;
    for (let k = 0; k < order.length - 1; k++) for (let s = 0; s < seg; s++) { const a = k * w + s, b = a + w; I.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    orient(g, pts);
    g.computeVertexNormals(); weld(g);
    add(slot, g, weigh);
  }
  /** Makes the triangles face away from the tube's middle. */
  function orient(g, pts) {
    const p = g.attributes.position, ix = g.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
    let vote = 0;
    for (let i = 0; i < ix.count; i += 3) {
      a.fromBufferAttribute(p, ix.getX(i)); b.fromBufferAttribute(p, ix.getX(i + 1)); c.fromBufferAttribute(p, ix.getX(i + 2));
      n.subVectors(b, a).cross(m.subVectors(c, a));
      const near = pts.reduce((q, r) => (r.distanceToSquared(a) < q.distanceToSquared(a) ? r : q));
      vote += n.dot(m.subVectors(a, near));
    }
    if (vote < 0) for (let i = 0; i < ix.count; i += 3) { const k = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, k); }
  }
  const lump = (slot, bone, [x, y, z], [rx, ry, rz], bump = 0.12, seg = 18, shape = null) => add(slot, new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)), bone, (v) => {
    const k = 1 + bump * noise(v.x * 2.2 + x * 30, v.y * 2.2 + y * 30, v.z * 2.2 + z * 30);
    v.set(v.x * rx * k, v.y * ry * k, v.z * rz * k);
    shape?.(v);
    v.x += x; v.y += y; v.z += z;
  });
  /** A run of wax: thin at the top, a bead at the end. */
  const drip = (bone, [x, y, z], length, r = 0.009, lean = [0, 0]) => tube(1, [0, 0.12, 0.45, 0.76, 0.91, 1].map((k, i) => ({
    p: [x + lean[0] * k, y - length * k, z + lean[1] * k], rx: r * [0.9, 0.75, 0.50, 0.44, 0.72, 0.30][i],
  })), bone, { seg: 8 });
  /** The same, lying on the outside of a coat ring list: `side` 1 is the front, -1 the back. */
  const runOn = (bone, rings, side, x, y, length, r = 0.009) => {
    const zAt = (yy, xx) => {
      let i = 0;
      while (i < rings.length - 2 && (rings[i + 1].p[1] - yy) * (rings[1].p[1] - rings[0].p[1]) < 0) i++;
      const a = rings[i], b = rings[i + 1], t = Math.min(1, Math.max(0, (yy - a.p[1]) / (b.p[1] - a.p[1]))), k = (u, v) => u + (v - u) * t;
      return k(a.p[2], b.p[2]) + side * k(a.rz, b.rz) * Math.sqrt(Math.max(0.02, 1 - (xx / k(a.rx, b.rx)) ** 2));
    };
    tube(1, [0, 0.10, 0.28, 0.5, 0.72, 0.88, 0.96, 1].map((k, i) => {
      const yy = y - length * k, xx = x + 0.006 * Math.sin(k * 5 + x * 60);
      return { p: [xx, yy, zAt(yy, xx) + side * r * 0.05], rx: r * [0.4, 0.8, 0.70, 0.55, 0.52, 0.80, 0.86, 0.25][i], rz: r * [0.2, 0.5, 0.55, 0.5, 0.5, 0.8, 0.9, 0.3][i] };
    }), bone, { seg: 8, flat: true });
  };
  function build() {
    const all = slots.flat(), geo = new THREE.BufferGeometry();
    let verts = 0, idx = 0;
    for (const g of all) { verts += g.attributes.position.count; idx += g.index.count; }
    for (const [name, size, Type] of [['position', 3, Float32Array], ['normal', 3, Float32Array], ['uv', 2, Float32Array], ['skinIndex', 4, Uint16Array], ['skinWeight', 4, Float32Array]]) {
      const out = new Type(verts * size);
      let o = 0;
      for (const g of all) { out.set(g.attributes[name].array.subarray(0, g.attributes[name].count * size), o); o += g.attributes[name].count * size; }
      geo.setAttribute(name, new THREE.BufferAttribute(out, size));
    }
    const I = new Uint32Array(idx);
    let vo = 0, io = 0;
    slots.forEach((list, m) => {
      const first = io;
      for (const g of list) { for (let i = 0; i < g.index.count; i++) I[io++] = vo + g.index.getX(i); vo += g.attributes.position.count; g.dispose(); }
      geo.addGroup(first, io - first, m);
    });
    geo.setIndex(new THREE.BufferAttribute(I, 1));
    return geo;
  }
  return { add, tube, lump, drip, runOn, build };
}

const mix = (a, b, k) => ({ [a]: 1 - k, [b]: k });
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

let shared = null; // the same body for every servant
function bodyGeometry() {
  if (shared) return shared;
  const s = sculptor();
  const torso = (x, y) => (y < 1.08 ? mix('hips', 'spine', ramp(0.92, 1.08, y)) : y < 1.30 ? mix('spine', 'chest', ramp(1.10, 1.28, y)) : mix('chest', 'neck', ramp(1.42, 1.50, y)));

  // Coat: body, then skirts that part over the legs.
  const coat = [
    { p: [0, 0.86, -0.005], rx: 0.168, rz: 0.128 }, { p: [0, 0.98, -0.010], rx: 0.152, rz: 0.118 }, { p: [0, 1.10, -0.014], rx: 0.158, rz: 0.126 },
    { p: [0, 1.22, -0.012], rx: 0.176, rz: 0.140 }, { p: [0, 1.33, -0.006], rx: 0.190, rz: 0.142 }, { p: [0, 1.405, 0.008], rx: 0.182, rz: 0.120 },
    { p: [0, 1.445, 0.030], rx: 0.128, rz: 0.098 }, { p: [0, 1.480, 0.052], rx: 0.080, rz: 0.076 },
  ];
  s.tube(0, coat, torso, { seg: 30, flat: true });
  const skirt = [
    { p: [0, 1.00, -0.012], rx: 0.158, rz: 0.124, fold: 0.00 }, { p: [0, 0.90, -0.016], rx: 0.184, rz: 0.146, fold: 0.02 },
    { p: [0, 0.76, -0.024], rx: 0.214, rz: 0.176, fold: 0.05 }, { p: [0, 0.60, -0.034], rx: 0.236, rz: 0.202, fold: 0.08 }, { p: [0, 0.47, -0.040], rx: 0.250, rz: 0.220, fold: 0.11 },
    { p: [0, 0.462, -0.040], rx: 0.244, rz: 0.214, fold: 0.11 }, { p: [0, 0.60, -0.034], rx: 0.230, rz: 0.196, fold: 0.08 }, { p: [0, 0.90, -0.016], rx: 0.178, rz: 0.140, fold: 0.02 },
  ];
  s.tube(0, skirt, (x, y) => {
    const legs = ramp(0.94, 0.55, y) * 0.62, l = ramp(-0.09, 0.09, x);
    return { hips: 1 - legs, thigh_l: legs * l, thigh_r: legs * (1 - l) };
  }, { seg: 48, folds: 9, cap: false, flat: true, gap: 0.42 });
  // Waistcoat showing between the coat's edges, and a neckcloth that has not been washed.
  s.tube(2, [{ p: [0, 0.83, 0.052], rx: 0.105, rz: 0.080 }, { p: [0, 0.95, 0.046], rx: 0.098, rz: 0.076 }, { p: [0, 1.10, 0.048], rx: 0.070, rz: 0.076 }, { p: [0, 1.28, 0.058], rx: 0.048, rz: 0.084 }, { p: [0, 1.36, 0.056], rx: 0.030, rz: 0.080 }], torso, { seg: 22, flat: true });
  for (const [y, w, d] of [[1.405, 0.034, 0.150], [1.365, 0.042, 0.158], [1.320, 0.036, 0.158]]) s.tube(2, [{ p: [0, y, d - 0.03], rx: w * 0.6, rz: 0.022 }, { p: [0, y - 0.022, d - 0.022], rx: w, rz: 0.026, fold: 0.13 }, { p: [0, y - 0.052, d - 0.018], rx: w * 1.25, rz: 0.028, fold: 0.2 }], 'chest', { seg: 26, folds: 7, flat: true });
  for (let i = 0; i < 6; i++) s.lump(2, i < 3 ? 'spine' : 'chest', [0.0, 0.90 + i * 0.062, 0.126 + [0, -0.002, -0.003, -0.002, 0.002, 0.008][i]], [0.0095, 0.0095, 0.006], 0, 8);

  for (const [k, sx] of [['l', 1], ['r', -1]]) {
    const [ua, fa, ha] = [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`], [th, sh, ft] = [`thigh_${k}`, `shin_${k}`, `foot_${k}`];
    const A = at(ua), F = at(fa), H = at(ha);
    const lerp = (P, Q, t) => P.map((v, i) => v + (Q[i] - v) * t);
    // Sleeve with a turned-back cuff.
    s.tube(0, [
      { p: [A[0] - sx * 0.045, A[1] + 0.012, A[2]], rx: 0.052, rz: 0.060 }, { p: A, rx: 0.066, rz: 0.070 }, { p: lerp(A, F, 0.35), rx: 0.059, rz: 0.062 }, { p: lerp(A, F, 0.8), rx: 0.050, rz: 0.053 },
      { p: F, rx: 0.049, rz: 0.053 }, { p: lerp(F, H, 0.3), rx: 0.047, rz: 0.050 }, { p: lerp(F, H, 0.52), rx: 0.050, rz: 0.053 },
      { p: lerp(F, H, 0.54), rx: 0.068, rz: 0.070 }, { p: lerp(F, H, 0.86), rx: 0.076, rz: 0.078 }, { p: lerp(F, H, 0.87), rx: 0.060, rz: 0.060 },
    ], (x, y) => (y > F[1] + 0.06 ? mix(ua, 'chest', ramp(A[1] - 0.02, A[1] + 0.05, y) * 0.6) : mix(ua, fa, ramp(F[1] + 0.06, F[1] - 0.06, y))), { seg: 16 });
    // A frill of dirty linen at the wrist.
    s.tube(2, [{ p: lerp(F, H, 0.84), rx: 0.050, fold: 0.05 }, { p: lerp(F, H, 0.98), rx: 0.060, fold: 0.16 }, { p: lerp(F, H, 1.0), rx: 0.052, fold: 0.16 }, { p: lerp(F, H, 0.88), rx: 0.040, fold: 0 }], fa, { seg: 28, folds: 8, cap: false });
    // The hand: fingers that have run together and then too far.
    s.lump(1, ha, [H[0], H[1] - 0.035, H[2] + 0.004], [0.026, 0.055, 0.042], 0.14, 16);
    for (const [i, z, l] of [[0, 0.030, 0.105], [1, 0.012, 0.145], [2, -0.008, 0.125], [3, -0.026, 0.085]]) {
      const y0 = H[1] - 0.072, bend = sx * -0.010 * (i % 2 ? 1 : 0.4);
      s.tube(1, [{ p: [H[0], y0 + 0.02, H[2] + z], rx: 0.0125 }, { p: [H[0] + bend, y0 - l * 0.4, H[2] + z * 1.15 + 0.006], rx: 0.0105 }, { p: [H[0] + bend * 2.4, y0 - l * 0.8, H[2] + z * 1.2 + 0.018], rx: 0.0080 }, { p: [H[0] + bend * 3, y0 - l, H[2] + z * 1.2 + 0.026], rx: 0.0095 }, { p: [H[0] + bend * 3, y0 - l - 0.010, H[2] + z * 1.2 + 0.027], rx: 0.004 }], ha, { seg: 9 });
    }
    s.tube(1, [{ p: [H[0], H[1] - 0.02, H[2] + 0.030], rx: 0.013 }, { p: [H[0] - sx * 0.010, H[1] - 0.060, H[2] + 0.062], rx: 0.011 }, { p: [H[0] - sx * 0.012, H[1] - 0.105, H[2] + 0.070], rx: 0.007 }], ha, { seg: 9 });
    s.drip(ha, [H[0] + sx * 0.022, H[1] + 0.005, H[2]], 0.11, 0.008); s.drip(fa, [F[0] + sx * 0.048, F[1] + 0.03, F[2]], 0.13, 0.010, [sx * 0.004, 0]);

    // Breeches, stocking, shoe.
    const T = at(th), S = at(sh), O = at(ft);
    s.tube(3, [{ p: [T[0], T[1] + 0.02, 0], rx: 0.088, rz: 0.098 }, { p: lerp(T, S, 0.35), rx: 0.082, rz: 0.090 }, { p: lerp(T, S, 0.8), rx: 0.064, rz: 0.070 }, { p: lerp(T, S, 1.05), rx: 0.056, rz: 0.062 }, { p: lerp(S, O, 0.12), rx: 0.054, rz: 0.058 }], (x, y) => (y > 0.75 ? mix(th, 'hips', ramp(0.84, 0.94, y) * 0.5) : mix(th, sh, ramp(0.54, 0.43, y))), { seg: 16 });
    s.tube(3, [{ p: lerp(S, O, 0.10), rx: 0.070, rz: 0.076 }, { p: lerp(S, O, 0.34), rx: 0.063, rz: 0.069 }, { p: lerp(S, O, 0.35), rx: 0.052, rz: 0.058 }, { p: [S[0], 0.26, -0.010], rx: 0.049, rz: 0.055 }, { p: [O[0], 0.14, -0.006], rx: 0.043, rz: 0.049 }, { p: [O[0], 0.05, 0.002], rx: 0.045, rz: 0.055 }], sh, { seg: 16 });
    s.lump(3, ft, [O[0], 0.042, 0.038], [0.048, 0.044, 0.132], 0.03, 16, (v) => { if (v.y < -0.038) v.y = -0.040; });
    s.lump(1, ft, [O[0] + sx * 0.008, 0.030, 0.075], [0.056, 0.034, 0.085], 0.30, 14, (v) => { if (v.y < -0.026) v.y = -0.028; });
    s.drip(sh, [O[0] + sx * 0.048, 0.26, 0.012], 0.15, 0.011);
  }

  // Head: a face that has slid. No eyes, only the places for them.
  const H = [0, 1.605, 0.125];
  s.lump(1, 'head', H, [0.079, 0.112, 0.096], 0.05, 40, (v) => {
    const front = ramp(0.02, 0.09, v.z);
    for (const sx of [-1, 1]) {
      const d = Math.hypot((v.x - sx * 0.032) / 0.021, (v.y - 0.014 + (sx > 0 ? 0.008 : 0)) / 0.024);
      v.z -= front * 0.040 * Math.exp(-d * d);
    }
    v.z += front * 0.018 * Math.exp(-((v.x / 0.012) ** 2) - (((v.y + 0.006) / 0.032) ** 2)); // what is left of a nose
    const m = Math.hypot((v.x - 0.006) / 0.026, (v.y + 0.062) / 0.030); v.z -= front * 0.030 * Math.exp(-m * m); // a mouth that hangs open
    if (v.y < -0.05) { v.y -= (-0.05 - v.y) * 0.75; v.x *= 0.88; } // the jaw has run down
  });
  s.tube(1, [{ p: [0, 1.44, 0.050], rx: 0.062, rz: 0.058 }, { p: [0, 1.50, 0.078], rx: 0.050, rz: 0.050 }, { p: [0, 1.56, 0.105], rx: 0.052, rz: 0.054 }], (x, y) => mix('neck', 'head', ramp(1.50, 1.56, y)), { seg: 16 });
  for (const [x, y, z, l, r] of [[-0.030, 1.52, 0.205, 0.10, 0.009], [0.008, 1.505, 0.205, 0.15, 0.011], [0.036, 1.525, 0.190, 0.075, 0.008], [-0.052, 1.56, 0.170, 0.09, 0.008], [0.062, 1.57, 0.150, 0.12, 0.009]]) s.drip('head', [x, y + 0.012, z - 0.012], l * 0.8, r * 1.15);
  // What has set over the crown, thick at the edge where it stopped.
  s.lump(1, 'head', [0, 1.668, 0.098], [0.084, 0.066, 0.096], 0.07, 36, (v) => {
    if (v.z > 0.03) v.y += (v.z - 0.03) * 0.55; // the brow shows
    if (v.y < 0) v.multiplyScalar(1 + 0.05 * Math.sin(Math.atan2(v.x, v.z) * 9));
  });
  for (const [x, y, z, l, r] of [[-0.062, 1.690, 0.165, 0.085, 0.011], [-0.030, 1.700, 0.190, 0.050, 0.010], [0.022, 1.702, 0.192, 0.095, 0.011], [0.056, 1.692, 0.170, 0.060, 0.010],
    [-0.084, 1.655, 0.085, 0.12, 0.012], [0.085, 1.655, 0.080, 0.10, 0.012], [-0.050, 1.640, 0.012, 0.13, 0.012], [0.000, 1.640, 0.002, 0.10, 0.012], [0.045, 1.640, 0.010, 0.14, 0.012]]) s.drip('head', [x * 0.92, y, 0.098 + (z - 0.098) * 0.90], l, r);
  // The iron collar: a hinged band with studs, over a plate that lies on the collarbones.
  const hang = mixed('chest', 'neck', 0.35);
  s.tube(4, [{ p: [0, 1.478, 0.050], rx: 0.096, rz: 0.096 }, { p: [0, 1.482, 0.050], rx: 0.106, rz: 0.106 }, { p: [0, 1.520, 0.056], rx: 0.106, rz: 0.106 }, { p: [0, 1.524, 0.056], rx: 0.096, rz: 0.096 }, { p: [0, 1.480, 0.050], rx: 0.094, rz: 0.094 }], hang, { seg: 28, cap: false, flat: true });
  s.tube(4, [{ p: [0, 1.486, 0.050], rx: 0.100, rz: 0.100 }, { p: [0, 1.462, 0.050], rx: 0.132, rz: 0.128 }, { p: [0, 1.418, 0.044], rx: 0.158, rz: 0.142 }, { p: [0, 1.412, 0.044], rx: 0.150, rz: 0.134 }], hang, { seg: 28, cap: false, flat: true });
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; s.lump(4, hang, [Math.sin(a) * 0.110, 1.502, 0.054 + Math.cos(a) * 0.110], [0.010, 0.010, 0.010], 0, 8); }
  for (const sx of [-1, 1]) s.tube(4, [{ p: [sx * 0.100, 1.506, 0.055], rx: 0.008 }, { p: [sx * 0.158, 1.510, 0.055], rx: 0.008 }, { p: [sx * 0.162, 1.510, 0.055], rx: 0.011 }, { p: [sx * 0.170, 1.510, 0.055], rx: 0.011 }], hang, { seg: 8 });

  // Mounds where the tapers were stood on him, and what has run from them.
  s.lump(1, 'chest', [-0.128, 1.432, 0.038], [0.086, 0.056, 0.098], 0.10, 28);
  s.lump(1, 'chest', [0.124, 1.430, 0.030], [0.078, 0.048, 0.092], 0.11, 26);
  s.lump(1, 'chest', [-0.02, 1.40, -0.110], [0.118, 0.075, 0.046], 0.11, 26);
  for (const [b, x, y, z, l, r] of [
    ['upper_arm_r', -0.245, 1.41, 0.025, 0.21, 0.014], ['upper_arm_r', -0.225, 1.41, 0.055, 0.13, 0.012], ['upper_arm_l', 0.240, 1.405, 0.010, 0.17, 0.013],
  ]) s.drip(b, [x, y, z], l, r);
  for (const [side, x, y, l, r] of [
    [1, -0.168, 1.41, 0.20, 0.013], [1, -0.146, 1.42, 0.30, 0.015], [1, -0.124, 1.42, 0.16, 0.012], [1, -0.100, 1.425, 0.24, 0.013], [1, -0.082, 1.425, 0.10, 0.011],
    [1, 0.092, 1.425, 0.13, 0.012], [1, 0.115, 1.42, 0.22, 0.014], [1, 0.140, 1.41, 0.12, 0.012], [1, 0.160, 1.40, 0.18, 0.012],
    [-1, -0.11, 1.38, 0.20, 0.013], [-1, -0.08, 1.37, 0.34, 0.016], [-1, -0.045, 1.36, 0.18, 0.012], [-1, -0.012, 1.36, 0.27, 0.015], [-1, 0.03, 1.36, 0.14, 0.012], [-1, 0.06, 1.37, 0.30, 0.013],
  ]) s.runOn('chest', coat, side, x, y + (side > 0 ? 0.004 : 0.01), l, r);
  for (const [b, x, y, z, h, r] of TAPERS) s.tube(1, [{ p: [x, y - 0.03, z], rx: r * 1.5 }, { p: [x, y + 0.01, z], rx: r * 1.05 }, { p: [x, y + h - 0.006, z], rx: r * 0.95 }, { p: [x, y + h, z], rx: r * 1.12 }, { p: [x, y + h - 0.003, z], rx: r * 0.6 }], b, { seg: 12 });
  shared = s.build();
  return shared;
}
/** Bone, x, foot y, z, height, radius of the candle stubs. */
const TAPERS = [
  ['chest', -0.165, 1.476, 0.012, 0.082, 0.0125], ['chest', -0.122, 1.480, -0.030, 0.052, 0.0115], ['chest', 0.150, 1.470, 0.006, 0.064, 0.0120],
  ['head', -0.036, 1.728, 0.075, 0.040, 0.0110], ['head', 0.044, 1.726, 0.062, 0.030, 0.0115],
];

function mixed(a, b, k) { return () => mix(a, b, k); }

// ----------------------------------------------------------------------------------------------------------- clips
/**
 * A clip from poses: `poses` = [[time, { bone: [x, y, z] in degrees, at: [x, y, z] metres added to the hips }], ...].
 * A bone that a pose leaves out keeps the clip's `base`.
 */
function clip(name, base, poses) {
  const bones = new Set([...Object.keys(base), ...poses.flatMap(([, p]) => Object.keys(p))]);
  bones.delete('at');
  const times = poses.map(([t]) => t), tracks = [], e = new THREE.Euler(), q = new THREE.Quaternion();
  for (const b of bones) {
    const v = [];
    for (const [, p] of poses) { const r = p[b] ?? base[b] ?? [0, 0, 0]; q.setFromEuler(e.set(r[0] * D, r[1] * D, r[2] * D, 'YXZ')).toArray(v, v.length); }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, v));
  }
  const rest = at('hips');
  tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, poses.flatMap(([, p]) => rest.map((r, i) => r + (p.at ?? base.at ?? [0, 0, 0])[i])), THREE.InterpolateSmooth));
  return new THREE.AnimationClip(`wax_${name}`, times.at(-1), tracks);
}

// Leaning, head hung to one side, arms forgotten.
const STOOP = {
  spine: [9, 0, 2], chest: [10, 0, -3], neck: [4, 0, 6], head: [-4, -4, 9], upper_arm_l: [-4, 0, 5], forearm_l: [-14, 0, 0], hand_l: [-6, 0, 0],
  upper_arm_r: [-10, 0, -8], forearm_r: [-30, 0, 0], hand_r: [-14, 0, 0], thigh_l: [-4, 0, 2], shin_l: [9, 0, 0], foot_l: [-4, 0, 0], thigh_r: [-5, 0, -2], shin_r: [12, 0, 0], foot_r: [-6, 0, 0], at: [0, -0.012, 0],
};
const REACH = { ...STOOP, spine: [15, 0, 0], chest: [10, 0, 0], neck: [-4, 0, 0], head: [-8, 0, 7], upper_arm_l: [-58, 0, 8], forearm_l: [-28, 0, 0], hand_l: [16, 0, 0], upper_arm_r: [-72, 0, -6], forearm_r: [-22, 0, 0], hand_r: [18, 0, 0] };

/** One stride: left foot forward, passing, right foot forward (dragged), passing. */
function stride(name, base, seconds, reach, lift, drag, sway) {
  const leg = (t, s, d) => ({ [`thigh_${s}`]: [-t, 0, s === 'l' ? 2 : -2], [`shin_${s}`]: [d, 0, 0], [`foot_${s}`]: [t - d * 0.55, 0, 0] });
  const pose = (l, ls, r, rs, y, roll, twist) => ({
    ...leg(l, 'l', ls), ...leg(r, 'r', rs), at: [roll * 0.004 * sway, y, 0], hips: [0, twist, roll * 0.9 * sway],
    chest: [base.chest[0], -twist * 1.6, -roll * 1.2 * sway], head: [base.head[0], twist * 0.8, base.head[2] + roll * 1.5],
    upper_arm_l: [base.upper_arm_l[0] + twist * 1.5, 0, base.upper_arm_l[2]], upper_arm_r: [base.upper_arm_r[0] - twist * 1.1, 0, base.upper_arm_r[2]],
  });
  const a = pose(reach, 6, -reach * 0.8, 14, -0.030, 1.5, -5), b = pose(2, 8, 4, lift * drag, -0.008, 3.4, 0);
  const c = pose(-reach, 16, reach * drag, 9, -0.036, -1, 5), d = pose(6, lift, -1, 7, -0.006, -3.2, 0);
  return clip(name, base, [[0, a], [seconds * 0.27, b], [seconds * 0.5, c], [seconds * 0.77, d], [seconds, a]]);
}

let clips = null;
function makeClips() {
  if (clips) return clips;
  const S = STOOP, R = REACH;
  const kneel = { ...S, at: [0, -0.425, 0.02], hips: [6, 0, 5], spine: [20, 0, 6], chest: [16, 0, 0], neck: [18, 0, 4], thigh_l: [-88, 0, 6], shin_l: [92, 0, 0], foot_l: [-6, 0, 0], thigh_r: [4, 0, -5], shin_r: [98, 0, 0], foot_r: [46, 0, 0], upper_arm_l: [-32, 0, 10], forearm_l: [-52, 0, 0], upper_arm_r: [-6, 0, -22], forearm_r: [-18, 0, 0] };
  const down = { at: [0, -0.775, 0.30], hips: [84, 0, 6], spine: [2, 0, 4], chest: [-4, 0, 6], neck: [-14, 30, 0], head: [-6, 38, 0], upper_arm_l: [-138, 0, 26], forearm_l: [-34, 0, 0], hand_l: [0, 0, 0], upper_arm_r: [-28, 0, -34], forearm_r: [-46, 0, 0], hand_r: [0, 0, 0], thigh_l: [-14, 0, 9], shin_l: [22, 0, 0], foot_l: [52, 0, 0], thigh_r: [2, 0, -8], shin_r: [10, 0, 0], foot_r: [62, 0, 0] };
  const hit = { ...S, at: [0, -0.02, -0.06], spine: [-12, 10, 6], chest: [-16, 12, 4], neck: [-20, 14, 10], head: [-26, 20, 16], upper_arm_l: [18, 0, 30], forearm_l: [-46, 0, 0], upper_arm_r: [22, 0, -34], forearm_r: [-40, 0, 0], thigh_l: [10, 0, 3], shin_l: [14, 0, 0], thigh_r: [-16, 0, -4], shin_r: [22, 0, 0] };
  const shield = { ...S, at: [0, -0.03, -0.05], spine: [-2, -14, 0], chest: [2, -16, 0], neck: [10, -18, 0], head: [16, -24, 8], upper_arm_r: [-112, 0, 26], forearm_r: [-92, 0, 0], hand_r: [-20, 0, 0], upper_arm_l: [-62, 0, 14], forearm_l: [-78, 0, 0] };
  const back = { ...R, at: [0, -0.03, -0.05], spine: [-6, 24, 0], chest: [-4, 26, 0], neck: [6, -20, 0], head: [-4, -26, 8], upper_arm_r: [-128, 0, -42], forearm_r: [-62, 0, 0], hand_r: [-22, 0, 0], upper_arm_l: [-54, 0, 16], thigh_l: [-22, 0, 3], shin_l: [16, 0, 0], thigh_r: [14, 0, -4], shin_r: [18, 0, 0] };
  const through = { ...R, at: [0, -0.07, 0.09], spine: [28, -26, 0], chest: [22, -26, 0], neck: [-14, 22, 0], head: [-14, 20, 4], upper_arm_r: [-46, 0, 34], forearm_r: [-12, 0, 0], hand_r: [24, 0, 0], upper_arm_l: [-20, 0, 24], thigh_l: [-34, 0, 3], shin_l: [30, 0, 0], thigh_r: [22, 0, -4], shin_r: [20, 0, 0] };
  const push = { ...S, upper_arm_l: [-78, 0, 4], forearm_l: [-16, 0, 0], hand_l: [40, 0, 0], spine: [14, 0, 0] };
  const reel = (p, k) => Object.fromEntries(Object.entries(p).map(([b, r]) => [b, r.map((v, i) => (S[b]?.[i] ?? 0) + (v - (S[b]?.[i] ?? 0)) * k)]));
  clips = Object.fromEntries([
    clip('idle', S, [[0, {}], [1.6, { chest: [12.5, 1, -2], neck: [16, 0, 9], at: [0.006, -0.016, 0] }], [3.1, { chest: [9, -1, -4], head: [8, -10, 12], at: [-0.004, -0.010, 0] }], [4.6, {}]]),
    stride('walk', S, 1.23, 17, 34, 0.62, 1),
    clip('investigate', S, [[0, {}], [1.3, { neck: [2, 24, 4], head: [-8, 26, 14], chest: [6, 10, 0] }], [2.4, { neck: [2, 22, 4], head: [-10, 30, 18], chest: [6, 10, 0] }], [3.6, { neck: [2, -24, 4], head: [-8, -28, -4], chest: [6, -10, 0] }], [4.8, { neck: [2, -22, 2], head: [-10, -30, -8], chest: [6, -10, 0] }], [5.8, {}]]),
    stride('chase', R, 0.75, 26, 46, 0.85, 1.6),
    clip('attack_windup', R, [[0, {}], [0.34, back], [0.62, reel2(back, 1.06)]]),
    clip('attack_strike', R, [[0, back], [0.13, through], [0.42, reel2(through, 0.92)], [0.99, {}]]),
    clip('stagger_head', S, [[0, {}], [0.10, hit], [0.55, reel(hit, 0.75)], [1.1, reel(hit, 0.45)], [1.9, {}]]),
    clip('stagger_leg', S, [[0, {}], [0.30, kneel], [0.9, { ...kneel, at: [0, -0.44, 0.02], chest: [22, 0, 0] }], [1.7, kneel], [2.4, {}]]),
    clip('blind_recoil', S, [[0, {}], [0.12, shield], [0.60, reel(shield, 0.95)], [0.8, reel(shield, 0.5)]]),
    clip('down_loop', down, [[0, {}], [2, {}]]),
    clip('death', S, [[0, {}], [0.16, reel(hit, 0.7)], [0.62, kneel], [0.95, { ...kneel, spine: [30, 0, 6], chest: [24, 0, 0] }], [1.45, down], [1.58, { ...down, at: [0, -0.765, 0.30] }], [1.8, down]]),
    clip('open_door', S, [[0, {}], [0.35, push], [0.75, { ...push, spine: [20, 0, 0], at: [0, -0.02, 0.05] }], [1.2, {}]]),
  ].map((c) => [c.name.replace('wax_', ''), c]));
  return clips;
}
const reel2 = (p, k) => Object.fromEntries(Object.entries(p).map(([b, r]) => [b, r.map((v) => v * k)]));

// ----------------------------------------------------------------------------------------------------------- model
/** Everything the manager needs from a body, whichever file it came from. */
function wrap({ root, bone, animations, prefix, tapers, dispose }) {
  const mixer = new THREE.AnimationMixer(root), actions = {};
  let now = null, name = null, next = null;
  mixer.addEventListener('finished', () => { if (next) { const n = next; next = null; play(n, { fade: 0.2 }); } });
  function play(which, { fade = 0.2, once = false, rate = 1, then = null } = {}) {
    if (which === name) { if (now && !once) now.timeScale = rate; return; }
    const c = animations[which] ?? animations[`${prefix}_${which}`];
    if (!c) return;
    const a = (actions[which] ??= mixer.clipAction(c));
    a.reset(); a.timeScale = rate; a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    if (now && fade > 0) { a.play(); now.crossFadeTo(a, fade, false); } else { now?.stop(); a.setEffectiveWeight(1).play(); }
    now = a; name = which; next = then;
  }

  // Simple shapes that stand in for the body in the hand light's shadow map.
  const caps = [['hips', 'chest', 0.155], ['head', 'head', 0.10], ['upper_arm_l', 'hand_l', 0.05], ['upper_arm_r', 'hand_r', 0.05], ['thigh_l', 'foot_l', 0.075], ['thigh_r', 'foot_r', 0.075]];
  const P = Object.fromEntries(['hips', 'chest', 'neck', 'head', ...['l', 'r'].flatMap((k) => [`upper_arm_${k}`, `forearm_${k}`, `hand_${k}`, `thigh_${k}`, `shin_${k}`, `foot_${k}`])].map((n) => [n, new THREE.Vector3()]));
  const read = () => { for (const n of Object.keys(P)) bone(n)?.getWorldPosition(P[n]); };
  const tip = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), mid = new THREE.Vector3(), q = new THREE.Quaternion(), size = new THREE.Vector3();
  const shadow = {
    parts: caps.map(([, , r]) => r),
    /** Matrices for unit spheres/cylinders, one per part. */
    pose(i, m) {
      const [a, b, r] = caps[i];
      if (i === 0) read();
      if (a === b) return m.compose(mid.copy(P[a]).addScaledVector(up, 0.07), q.identity(), size.setScalar(r));
      tip.subVectors(P[b], P[a]);
      const l = tip.length() || 1e-3;
      return m.compose(mid.addVectors(P[a], P[b]).multiplyScalar(0.5), q.setFromUnitVectors(up, tip.divideScalar(l)), size.set(r, l * 0.5 + r * 0.7, r));
    },
  };

  return {
    root, shadow, play, clip: () => name, glow: 1,
    update(dt, time) {
      mixer.update(dt);
      const lying = name === 'down_loop' || name === 'death';
      this.glow = Math.max(0, this.glow + (lying ? -dt * 0.8 : (1 - this.glow) * dt * 2)); // he goes out when he falls
      const f = this.glow * (0.86 + 0.09 * Math.sin(time * 9.3) + 0.06 * Math.sin(time * 23.1 + 1.3));
      tapers?.forEach((t, i) => { t.visible = this.glow > 0.05; t.scale.set(1, f * (1 + 0.12 * Math.sin(time * 14 + i * 2)), 1); });
    },
    lightAt(out) { bone('chest').getWorldPosition(out); out.y += 0.36; return out; },
    zones() {
      read();
      const cap = (zone, a, b, radius) => ({ zone, center: P[a].clone(), tip: P[b].clone(), radius });
      return [
        { zone: 'head', center: P.head.clone().lerp(P.neck, -0.8), radius: 0.125 },
        cap('torso', 'hips', 'chest', 0.185), { zone: 'torso', center: P.chest.clone(), tip: P.chest.clone().lerp(P.neck, 0.55), radius: 0.15 }, // stops short of the head, which hangs forward
        ...['l', 'r'].flatMap((k) => [cap(`arm_${k}`, `upper_arm_${k}`, `forearm_${k}`, 0.07), cap(`arm_${k}`, `forearm_${k}`, `hand_${k}`, 0.075), cap(`leg_${k}`, `thigh_${k}`, `shin_${k}`, 0.095), cap(`leg_${k}`, `shin_${k}`, `foot_${k}`, 0.08)]),
      ];
    },
    dispose() { mixer.stopAllAction(); dispose?.(); },
  };
}

/** `assets.waxServant`: what loadGLB returned, or null. */
export function buildWaxServant(m, sharedUniforms, assets) {
  const file = assets?.waxServant;
  if (file && !file.inUse && file.animations.length && file.scene.getObjectByName('head')) {
    file.inUse = true; // one skeleton, one servant; a second one gets the built-in body
    const root = new THREE.Group();
    root.add(file.scene);
    return wrap({ root, bone: (n) => root.getObjectByName(n), animations: Object.fromEntries(file.animations.map((c) => [c.name, c])), prefix: 'wax', dispose: () => { file.inUse = false; } });
  }
  const bones = {};
  for (const n of NAMES) {
    const b = new THREE.Bone(), [parent, ...p] = BONES[n];
    b.name = n;
    const o = parent ? at(parent) : [0, 0, 0];
    b.position.set(p[0] - o[0], p[1] - o[1], p[2] - o[2]);
    if (parent) bones[parent].add(b);
    bones[n] = b;
  }
  const mesh = new THREE.SkinnedMesh(bodyGeometry(), [m.servantLivery, m.servantWax, m.servantLinen, m.servantLeather, m.servantIron]);
  mesh.name = 'wax_servant';
  mesh.frustumCulled = false;
  mesh.add(bones.hips);
  const root = new THREE.Group();
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(NAMES.map((n) => bones[n])));
  const tapers = TAPERS.map(([b, x, y, z, h]) => {
    const o = at(b);
    const f = new THREE.Mesh(flameGeometry(), m.warmEmitter);
    f.name = 'taper-flame';
    f.position.set(x - o[0], y + h + 0.004 - o[1], z - o[2]);
    bones[b].add(f);
    return f;
  });
  return wrap({ root, bone: (n) => bones[n], animations: makeClips(), prefix: 'wax', tapers });
}

let flameGeo = null;
/** A small still flame standing on y = 0. */
function flameGeometry() {
  return flameGeo ??= new THREE.LatheGeometry([[0, 0], [0.0045, 0.004], [0.0062, 0.011], [0.0048, 0.021], [0.0022, 0.031], [0, 0.038]].map((p) => new THREE.Vector2(...p)), 10);
}
