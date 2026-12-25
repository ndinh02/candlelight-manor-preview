import * as THREE from 'three';

/**
 * Walking physics. At load time every triangle between shin and head height is projected onto a
 * top-down grid, so walls and furniture become solid without hand-placed colliders (new props
 * block the player automatically). The player is a circle that moves over the grid's distance field.
 */

const CELL = 0.03;
const BOUNDS = { x0: -13.6, x1: 10.0, z0: -18.6, z1: 0.1 };
const BAND_LO = 0.15; // lower than this is stepped over: rugs, hearth slab, flat debris
const BAND_HI = 1.75; // higher than this is walked under: lintels, ceilings, hanging lamps
export const BODY_RADIUS = 0.22;

const NX = Math.ceil((BOUNDS.x1 - BOUNDS.x0) / CELL);
const NZ = Math.ceil((BOUNDS.z1 - BOUNDS.z0) / CELL);

// Floor zones (bible 02 §4.1). Zone A (the hall) ends at the dividing wall; the study is the
// east wing north of z = -5.20 and the parlor alcove is the part south of it.
const WING_X = 3.92;
const WEST_X = -3.92, CLOISTER_X = -7.36, ATELIER_Z = -5.72; // Wing 2: cloister, then the safe room (south) and the atelier (north)
const NORTH_Z = -11.52; // Wing 3 lies beyond it: glasshouse, rotunda, reliquary
const SAFE_RUG = { x0: -10.95, x1: -8.75, z0: -4.05, z1: -2.55 }, SAFE_HEARTH = { x1: -10.89, z0: -4.23, z1: -2.37 };
const STUDY_PARLOR_Z = -5.20;
const STUDY_RUG = { x0: 5.25, x1: 8.65, z0: -10.50, z1: -6.00 };           // 3.40 x 4.50 m, centred (6.95, -8.25)
const HEARTH_APRON = { x0: 4.94, x1: 6.98, z0: -11.40, z1: -10.68 };       // 2.04 x 0.74 m slab, studyParlorBuilder.js:280,1042
const PARLOR_RUG = { cx: 6.64, cz: -2.55, r2: 1.82 * 1.82 };               // round rug, r = 1.82 m

/** What the floor is made of at (x, z). */
export function getFloorMaterial(x, z) {
  if (z < NORTH_Z) return 'stone';
  if (x < CLOISTER_X && z > ATELIER_Z) {
    if (x >= SAFE_RUG.x0 && x <= SAFE_RUG.x1 && z >= SAFE_RUG.z0 && z <= SAFE_RUG.z1) return 'rug';
    return x <= SAFE_HEARTH.x1 && z >= SAFE_HEARTH.z0 && z <= SAFE_HEARTH.z1 ? 'stone' : 'wood';
  }
  if (x < WING_X) return 'stone';
  if (z < STUDY_PARLOR_Z) {
    if (x >= STUDY_RUG.x0 && x <= STUDY_RUG.x1 && z >= STUDY_RUG.z0 && z <= STUDY_RUG.z1) return 'rug';
    if (x >= HEARTH_APRON.x0 && x <= HEARTH_APRON.x1 && z >= HEARTH_APRON.z0 && z <= HEARTH_APRON.z1) return 'stone';
    return 'wood';
  }
  const dx = x - PARLOR_RUG.cx, dz = z - PARLOR_RUG.cz;
  return dx * dx + dz * dz <= PARLOR_RUG.r2 ? 'rug' : 'wood';
}

/** Which acoustic room a point is in: 'hall' | 'study' | 'parlor' | 'cloister' | 'safe_room' | 'atelier' | 'conservatory' | 'rotunda' | 'reliquary'. */
export function getRoomAt(x, z) {
  if (z < NORTH_Z) return x < CLOISTER_X ? 'conservatory' : x < WING_X ? 'rotunda' : 'reliquary';
  if (x < CLOISTER_X) return z > ATELIER_Z ? 'safe_room' : 'atelier';
  if (x < WEST_X) return 'cloister';
  if (x < WING_X) return 'hall';
  return z < STUDY_PARLOR_Z ? 'study' : 'parlor';
}

/**
 * How a surface changes a footstep: `impulse` scales the heel-strike dip of the camera, `gain` the loudness of the sample.
 * A rug muffles both (bible 02 §4.1).
 */
export const FLOOR_STEP = {
  stone: { impulse: 1.0, gain: 1.0 },
  wood: { impulse: 0.9, gain: 1.1 },
  rug: { impulse: 0.62, gain: 0.55 },
};

function clipY(poly, limit, keepAbove) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const aIn = keepAbove ? a[1] >= limit : a[1] <= limit;
    const bIn = keepAbove ? b[1] >= limit : b[1] <= limit;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (limit - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * t, limit, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

function rasterize(solid, poly) {
  const pts = poly.map((p) => [(p[0] - BOUNDS.x0) / CELL, (p[2] - BOUNDS.z0) / CELL]);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  // Edges first: a vertical wall projects to a line with no interior.
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) * 2));
    for (let s = 0; s <= steps; s++) {
      const x = Math.floor(ax + (bx - ax) * s / steps), z = Math.floor(az + (bz - az) * s / steps);
      if (x >= 0 && x < NX && z >= 0 && z < NZ) solid[z * NX + x] = 1;
    }
    minX = Math.min(minX, ax); maxX = Math.max(maxX, ax);
    minZ = Math.min(minZ, az); maxZ = Math.max(maxZ, az);
  }
  for (let z = Math.max(0, Math.floor(minZ)); z <= Math.min(NZ - 1, Math.floor(maxZ)); z++) {
    const cz = z + 0.5;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
      if ((az <= cz) === (bz <= cz)) continue;
      const x = ax + (bx - ax) * (cz - az) / (bz - az);
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    for (let x = Math.max(0, Math.ceil(lo - 0.5)); x <= Math.min(NX - 1, Math.floor(hi - 0.5)); x++) {
      solid[z * NX + x] = 1;
    }
  }
}

function addMesh(solid, mesh) {
  const pos = mesh.geometry.getAttribute('position');
  const index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const world = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const instances = mesh.isInstancedMesh ? mesh.count : 1;
  for (let n = 0; n < instances; n++) {
    if (mesh.isInstancedMesh) {
      mesh.getMatrixAt(n, m);
      m.premultiply(mesh.matrixWorld);
    } else {
      m.copy(mesh.matrixWorld);
    }
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      world[i * 3] = v.x; world[i * 3 + 1] = v.y; world[i * 3 + 2] = v.z;
      minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
    }
    if (maxY < BAND_LO || minY > BAND_HI) continue;
    for (let i = 0; i + 2 < count; i += 3) {
      let poly = [0, 1, 2].map((k) => {
        const j = (index ? index.getX(i + k) : i + k) * 3;
        return [world[j], world[j + 1], world[j + 2]];
      });
      const lo = Math.min(poly[0][1], poly[1][1], poly[2][1]);
      const hi = Math.max(poly[0][1], poly[1][1], poly[2][1]);
      if (hi < BAND_LO || lo > BAND_HI) continue;
      if (lo < BAND_LO) poly = clipY(poly, BAND_LO, true);
      if (hi > BAND_HI) poly = clipY(poly, BAND_HI, false);
      if (poly.length) rasterize(solid, poly);
    }
  }
}

// Exact Euclidean distance transform (Felzenszwalb & Huttenlocher), one axis at a time.
function distanceField(solid) {
  const INF = 1e12;
  const d = new Float64Array(NX * NZ);
  for (let i = 0; i < d.length; i++) d[i] = solid[i] ? 0 : INF;
  const size = Math.max(NX, NZ);
  const f = new Float64Array(size), v = new Int32Array(size), z = new Float64Array(size + 1);
  const pass = (n, at) => {
    for (let q = 0; q < n; q++) f[q] = d[at(q)];
    let k = 0;
    v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s;
      for (;;) {
        s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
        if (s > z[k] || k === 0) break;
        k--;
      }
      if (s <= z[k]) { v[k] = q; z[k + 1] = INF; continue; }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      d[at(q)] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let x = 0; x < NX; x++) pass(NZ, (q) => q * NX + x);
  for (let row = 0; row < NZ; row++) pass(NX, (q) => row * NX + q);
  const out = new Float32Array(NX * NZ);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(d[i]) * CELL;
  return out;
}

export function buildWalkMap(roots, { start = [0, -1.2] } = {}) {
  const solid = new Uint8Array(NX * NZ);
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => { if (o.isMesh) addMesh(solid, o); });
  }
  // The edge of the map is solid, so nothing can leak out through a gap in the set.
  for (let x = 0; x < NX; x++) solid[x] = solid[(NZ - 1) * NX + x] = 1;
  for (let z = 0; z < NZ; z++) solid[z * NX] = solid[z * NX + NX - 1] = 1;

  const dist = distanceField(solid);
  const sample = (x, z) => {
    const gx = (x - BOUNDS.x0) / CELL - 0.5, gz = (z - BOUNDS.z0) / CELL - 0.5;
    const ix = Math.floor(gx), iz = Math.floor(gz);
    if (ix < 0 || iz < 0 || ix >= NX - 1 || iz >= NZ - 1) return 0;
    const fx = gx - ix, fz = gz - iz, i = iz * NX + ix;
    return (dist[i] * (1 - fx) + dist[i + 1] * fx) * (1 - fz)
         + (dist[i + NX] * (1 - fx) + dist[i + NX + 1] * fx) * fz;
  };

  // Cells a body can actually get to from the start point (excludes sealed pockets, e.g. under the desk).
  const reachable = new Uint8Array(NX * NZ);
  const queue = new Int32Array(NX * NZ);
  const first = Math.floor((start[1] - BOUNDS.z0) / CELL) * NX + Math.floor((start[0] - BOUNDS.x0) / CELL);
  let head = 0, tail = 0;
  queue[tail++] = first; reachable[first] = 1;
  while (head < tail) {
    const i = queue[head++];
    for (const j of [i - 1, i + 1, i - NX, i + NX]) {
      if (j < 0 || j >= reachable.length || reachable[j] || dist[j] < BODY_RADIUS) continue;
      reachable[j] = 1; queue[tail++] = j;
    }
  }

  function move(x, z, dx, dz) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.015));
    for (let s = 0; s < steps; s++) {
      let nx = x + dx / steps, nz = z + dz / steps;
      // Push out along the distance gradient; what remains of the step is the slide along the surface.
      for (let k = 0; k < 4; k++) {
        const d = sample(nx, nz);
        if (d >= BODY_RADIUS) break;
        const gx = sample(nx + CELL, nz) - sample(nx - CELL, nz);
        const gz = sample(nx, nz + CELL) - sample(nx, nz - CELL);
        const g = Math.hypot(gx, gz);
        if (g < 1e-6) break;
        nx += gx / g * (BODY_RADIUS - d);
        nz += gz / g * (BODY_RADIUS - d);
      }
      if (sample(nx, nz) < BODY_RADIUS - 0.012) break;
      x = nx; z = nz;
    }
    return [x, z];
  }

  function nearestStand(x, z) {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < reachable.length; i++) {
      if (!reachable[i]) continue;
      const cx = BOUNDS.x0 + (i % NX + 0.5) * CELL, cz = BOUNDS.z0 + (Math.floor(i / NX) + 0.5) * CELL;
      const d = (cx - x) * (cx - x) + (cz - z) * (cz - z);
      if (d < bestD) { bestD = d; best = i; }
    }
    return [BOUNDS.x0 + (best % NX + 0.5) * CELL, BOUNDS.z0 + (Math.floor(best / NX) + 0.5) * CELL];
  }

  return { move, nearestStand, sample, solid, reachable, nx: NX, nz: NZ, cell: CELL, bounds: BOUNDS, getFloorMaterial, getRoomAt };
}
