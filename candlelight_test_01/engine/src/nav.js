import { DEFAULT_QUERY_FILTER, findPath } from 'navcat';
import { generateSoloNavMesh } from 'navcat/blocks';

/**
 * How the household gets about.
 *   1. findRoomPath(): which doorways to take, over the room graph in portals.js. Runs again only when a door or the goal room changes.
 *   2. planPath(): queries a solo polygon NavMesh built by `navcat` from the walk map's clearance field, returning
 *      string-pulled funnel waypoints verified against `walkMap`. Falls back to coarse 2D A* only for edge/isolated cells.
 *   3. steerCrowd(): predictive tangent / reciprocal-velocity avoidance so multiple enemies pass smoothly without jitter.
 */
const CELL = 0.12;
const NAV_CLEARANCE = 0.24; // matches enemy radius clearance without double-eroding doorways

/** What sound and servants make of a doorway. */
export const DOOR_SOUND = { open: 1.0, closed: 0.58, locked: 0.32, bolted: 0.32 };

export function createNav({ portals, walkMap }) {
  const { rooms } = portals;
  const all = [...portals.portals.values()];
  const midOf = (p) => { const m = (p.lo + p.hi) / 2; return p.axis === 'x' ? [p.wall, m] : [m, p.wall]; };
  const doorsOf = (room) => all.filter((p) => p.rooms.includes(room) && p.rooms.every((r) => rooms.has(r) && rooms.get(r).enabled !== false));
  const otherSide = (p, room) => p.rooms[p.rooms[0] === room ? 1 : 0];

  /** May the household use this door? The safe room's never, whatever its state. */
  const passable = (p, into) => !p.safe_seal && !rooms.get(into)?.safe_room && (p.state === 'open' || p.state === 'closed');

  /** Cheapest chain of doors from `from` (room) to `to`. { cost: Infinity } when there is none. */
  function findRoomPath(from, to, start = null) {
    if (from === to) return { cost: 0, portals: [], rooms: [from] };
    const best = new Map([[from, { cost: 0, at: start, via: [], rooms: [from] }]]), open = new Set([from]);
    while (open.size) {
      let id = null;
      for (const r of open) if (id === null || best.get(r).cost < best.get(id).cost) id = r;
      open.delete(id);
      const here = best.get(id);
      if (id === to) return { cost: here.cost, portals: here.via, rooms: here.rooms };
      for (const p of doorsOf(id)) {
        const next = otherSide(p, id);
        if (!passable(p, next)) continue;
        const mid = midOf(p);
        const cost = here.cost + (here.at ? Math.hypot(mid[0] - here.at[0], mid[1] - here.at[1]) : 4) + (p.state === 'closed' ? 1.5 : 0);
        if (cost >= (best.get(next)?.cost ?? Infinity)) continue;
        best.set(next, { cost, at: mid, via: [...here.via, p.id], rooms: [...here.rooms, next] });
        open.add(next);
      }
    }
    return { cost: Infinity, portals: [], rooms: [] };
  }

  // ------------------------------------------------------------------------------------------- clearance grid + fallback A*
  const B = walkMap.bounds, NX = Math.floor((B.x1 - B.x0) / CELL), NZ = Math.floor((B.z1 - B.z0) / CELL);
  const px = (i) => B.x0 + (i % NX + 0.5) * CELL, pz = (i) => B.z0 + (Math.floor(i / NX) + 0.5) * CELL;
  const cellAt = (x, z) => Math.min(NZ - 1, Math.max(0, Math.floor((z - B.z0) / CELL))) * NX + Math.min(NX - 1, Math.max(0, Math.floor((x - B.x0) / CELL)));
  const room = new Float32Array(NX * NZ); // clearance
  for (let i = 0; i < room.length; i++) room[i] = walkMap.sample(px(i), pz(i));
  const g = new Float32Array(NX * NZ), from = new Int32Array(NX * NZ), seen = new Int32Array(NX * NZ);
  let stamp = 0;

  // ------------------------------------------------------------------------------------------- navcat solo polygon NavMesh
  let navMesh = null;
  let navInfo = { backend: 'fallback-astar', polys: 0, tiles: 0, buildMs: 0 };
  const halfExtents = [1.5, 1.5, 1.5];
  try {
    const t0 = performance.now();
    // Synthesize shared-vertex CCW upward quads over cells cleared for enemy radius.
    const NAV_STEP = 0.24; // coarse cell step keeps solo navmesh build well under 100 ms across 9 rooms
    const mNX = Math.floor((B.x1 - B.x0) / NAV_STEP);
    const mNZ = Math.floor((B.z1 - B.z0) / NAV_STEP);
    const vIdx = new Int32Array((mNX + 1) * (mNZ + 1)).fill(-1);
    const pos = [];
    const idx = [];
    const vert = (gx, gz) => {
      const k = gz * (mNX + 1) + gx;
      let id = vIdx[k];
      if (id < 0) {
        id = pos.length / 3;
        vIdx[k] = id;
        pos.push(B.x0 + gx * NAV_STEP, 0, B.z0 + gz * NAV_STEP);
      }
      return id;
    };
    for (let gz = 0; gz < mNZ; gz++) {
      for (let gx = 0; gx < mNX; gx++) {
        const cx = B.x0 + (gx + 0.5) * NAV_STEP;
        const cz = B.z0 + (gz + 0.5) * NAV_STEP;
        if (walkMap.sample(cx, cz) < NAV_CLEARANCE) continue;
        // Right-handed Y-up CCW winding: (gx,gz) -> (gx,gz+1) -> (gx+1,gz+1) -> (gx+1,gz)
        const a = vert(gx, gz);
        const b = vert(gx, gz + 1);
        const c = vert(gx + 1, gz + 1);
        const d = vert(gx + 1, gz);
        idx.push(a, b, c, a, c, d);
      }
    }
    if (idx.length > 0) {
      const cellSize = 0.20;
      const cellHeight = 0.10;
      const res = generateSoloNavMesh(
        { positions: new Float32Array(pos), indices: new Uint32Array(idx) },
        {
          cellSize,
          cellHeight,
          walkableRadiusVoxels: 0,
          walkableRadiusWorld: 0,
          walkableClimbVoxels: 2,
          walkableClimbWorld: 0.2,
          walkableHeightVoxels: 10,
          walkableHeightWorld: 1.0,
          walkableSlopeAngleDegrees: 45,
          borderSize: 0,
          minRegionArea: 2,
          mergeRegionArea: 12,
          maxSimplificationError: 1.0,
          maxEdgeLength: 16,
          maxVerticesPerPoly: 6,
          detailSampleDistance: cellSize * 6,
          detailSampleMaxError: cellHeight,
        },
      );
      navMesh = res.navMesh;
      const polys = Object.values(navMesh.tiles).reduce((sum, tile) => sum + (tile.polys?.length ?? 0), 0);
      navInfo = {
        backend: 'navcat',
        polys,
        tiles: Object.keys(navMesh.tiles).length,
        buildMs: +(performance.now() - t0).toFixed(2),
      };
    }
  } catch (err) {
    console.warn('[nav] navcat solo NavMesh build fell back to grid A*:', err?.message ?? err);
    navMesh = null;
  }

  /** Straight line with at least `clear` metres on both sides. */
  function clearLine(x0, z0, x1, z1, clear) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.08);
    for (let i = 0; i <= n; i++) if (walkMap.sample(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n) < clear) return false;
    return true;
  }

  /** Nudges a waypoint away from furniture if a funnel corner hugs closer than `clear`. */
  function nudgeClear(x, z, clear) {
    let nx = x, nz = z;
    for (let k = 0; k < 4; k++) {
      const d = walkMap.sample(nx, nz);
      if (d >= clear) break;
      const gx = walkMap.sample(nx + 0.04, nz) - walkMap.sample(nx - 0.04, nz);
      const gz = walkMap.sample(nx, nz + 0.04) - walkMap.sample(nx, nz - 0.04);
      const gl = Math.hypot(gx, gz);
      if (gl < 1e-5) break;
      nx += (gx / gl) * (clear - d + 0.02);
      nz += (gz / gl) * (clear - d + 0.02);
    }
    return [nx, nz];
  }

  /** Nearest cell a body of `radius` fits in, within a metre and a half. */
  function freeCell(x, z, radius) {
    const c = cellAt(x, z);
    if (room[c] >= radius) return c;
    const cx = c % NX, cz = Math.floor(c / NX);
    let best = -1, bestD = Infinity;
    for (let dz = -12; dz <= 12; dz++) for (let dx = -12; dx <= 12; dx++) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nx >= NX || nz < 0 || nz >= NZ) continue;
      const i = nz * NX + nx;
      if (room[i] < radius) continue;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function planPathGrid(x0, z0, x1, z1, radius, box = null) {
    const a = freeCell(x0, z0, radius), b = freeCell(x1, z1, radius);
    if (a < 0 || b < 0) return null;
    stamp++;
    const bx = b % NX, bz = Math.floor(b / NX);
    const h = (i) => { const dx = Math.abs(i % NX - bx), dz = Math.abs(Math.floor(i / NX) - bz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    const heap = [[h(a), a]];
    const push = (e) => { let i = heap.push(e) - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[i][0] <= heap[k][0]) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; }
      }
      return top[1];
    };
    g[a] = 0; from[a] = -1; seen[a] = stamp;
    while (heap.length) {
      const i = pop();
      if (i === b) {
        const cells = [];
        for (let k = i; k >= 0; k = from[k]) cells.push([px(k), pz(k)]);
        cells.reverse();
        const out = [];
        let at = [x0, z0], k = 0;
        while (k < cells.length) {
          let far = k;
          for (let j = Math.min(cells.length - 1, k + 40); j > k; j--) if (clearLine(at[0], at[1], cells[j][0], cells[j][1], radius + 0.06)) { far = j; break; }
          at = cells[far]; out.push(at); k = far + 1;
        }
        if (room[cellAt(x1, z1)] >= radius) out[out.length - 1] = [x1, z1];
        return out;
      }
      const ix = i % NX;
      for (const [dx, dz, step] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]) {
        const j = i + dx + dz * NX;
        if (ix + dx < 0 || ix + dx >= NX || j < 0 || j >= room.length || room[j] < radius) continue;
        if (box && (px(j) < box[0] || px(j) > box[1] || pz(j) < box[2] || pz(j) > box[3])) continue;
        const cost = g[i] + step * (1 + Math.max(0, 0.55 - room[j]) * 3);
        if (seen[j] === stamp && cost >= g[j]) continue;
        seen[j] = stamp; g[j] = cost; from[j] = i;
        push([cost + h(j), j]);
      }
    }
    return null;
  }

  /** [[x, z], ...] from here to there for a body of `radius`, or null. Stays within `box` ([x0, x1, z0, z1]) when given. */
  function planPath(x0, z0, x1, z1, radius, box = null) {
    if (clearLine(x0, z0, x1, z1, radius + 0.06)) return [[x1, z1]];
    if (navMesh) {
      const res = findPath(navMesh, [x0, 0, z0], [x1, 0, z1], halfExtents, DEFAULT_QUERY_FILTER);
      if (res.success && res.path.length >= 2) {
        const pts = [];
        let valid = true;
        let prevX = x0, prevZ = z0;
        const endDist = Math.hypot(res.endPosition[0] - x1, res.endPosition[2] - z1);
        if (endDist > 0.75) valid = false;
        for (let i = 1; valid && i < res.path.length; i++) {
          const [wx, , wz] = res.path[i].position;
          if (box && (wx < box[0] || wx > box[1] || wz < box[2] || wz > box[3])) { valid = false; break; }
          const [cx, cz] = nudgeClear(wx, wz, radius + 0.04);
          if (!clearLine(prevX, prevZ, cx, cz, Math.max(0.18, radius - 0.02))) { valid = false; break; }
          if (Math.hypot(cx - prevX, cz - prevZ) > 0.08 || i === res.path.length - 1) {
            pts.push([cx, cz]);
            prevX = cx;
            prevZ = cz;
          }
        }
        if (valid && pts.length) {
          if (room[cellAt(x1, z1)] >= radius) pts[pts.length - 1] = [x1, z1];
          return pts;
        }
      }
    }
    return planPathGrid(x0, z0, x1, z1, radius, box);
  }

  /** The room's box, a little larger so that its doorways are inside. */
  const boxOf = (id) => { const r = rooms.get(id); return [r.min[0] - 0.9, r.max[0] + 0.9, r.min[2] - 0.9, r.max[2] + 0.9]; };

  /** Which way to go from (x, z) toward (tx, tz): a unit vector bent away from what is too close. */
  function steer(x, z, tx, tz, radius, out) {
    let dx = tx - x, dz = tz - z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const d = walkMap.sample(x, z), margin = radius + 0.10;
    if (d < margin) {
      const gx = walkMap.sample(x + 0.05, z) - walkMap.sample(x - 0.05, z), gz = walkMap.sample(x, z + 0.05) - walkMap.sample(x, z - 0.05);
      const gl = Math.hypot(gx, gz);
      if (gl > 1e-5) { const k = (margin - d) / 0.10 * 0.9; dx += gx / gl * k; dz += gz / gl * k; }
    }
    const n = Math.hypot(dx, dz) || 1;
    out[0] = dx / n; out[1] = dz / n;
    return out;
  }

  /**
   * Predictive reciprocal velocity-obstacle / tangent crowd steering so enemies slide past
   * one another smoothly in narrow palazzo corridors without jittering.
   */
  function steerCrowd(self, others, targetX, targetZ, out) {
    const r = self.arch.radius;
    steer(self.x, self.z, targetX, targetZ, r, out);
    const speed = Math.max(0.25, self.want || self.arch.patrol || 0.8);
    const prefVx = out[0] * speed;
    const prefVz = out[1] * speed;
    let avoidX = 0, avoidZ = 0;

    for (const o of others) {
      if (o === self || o.state === 'downed' || !o.model) continue;
      const rx = o.x - self.x;
      const rz = o.z - self.z;
      const dist = Math.hypot(rx, rz);
      const minSep = r + o.arch.radius + 0.36;
      if (dist < 1e-3 || dist > minSep + 1.45) continue;

      const ovx = Math.sin(o.yaw) * (o.speed ?? 0);
      const ovz = Math.cos(o.yaw) * (o.speed ?? 0);
      const rvx = prefVx - ovx;
      const rvz = prefVz - ovz;
      const rvSq = rvx * rvx + rvz * rvz;

      // Time-to-closest-approach along relative velocity (clamped to 1.4 s horizon).
      const tca = rvSq > 1e-4 ? Math.max(0, Math.min(1.4, (rx * rvx + rz * rvz) / rvSq)) : 0;
      const cx = rx - rvx * tca;
      const cz = rz - rvz * tca;
      const cDist = Math.hypot(cx, cz);

      if (cDist < minSep) {
        // Predictive side-step tangent (deterministic tie-break using entity id ordering).
        const nx = rx / dist;
        const nz = rz / dist;
        const cross = out[0] * nz - out[1] * nx;
        const side = Math.abs(cross) > 0.08 ? Math.sign(cross) : (String(self.id) < String(o.id) ? 1 : -1);
        const weight = ((minSep - cDist) / minSep) * (1 - Math.min(1, tca / 1.4) * 0.45);
        avoidX += (-nz * side * 0.85 - nx * 0.55) * weight;
        avoidZ += (nx * side * 0.85 - nz * 0.55) * weight;
      }
      // Hard personal-space separation if already overlapping tightly.
      if (dist < minSep) {
        const push = (minSep - dist) / minSep * 1.15;
        avoidX -= (rx / dist) * push;
        avoidZ -= (rz / dist) * push;
      }
    }

    const dx = out[0] + avoidX;
    const dz = out[1] + avoidZ;
    const l = Math.hypot(dx, dz) || 1;
    out[0] = dx / l;
    out[1] = dz / l;
    return out;
  }

  /** Moves a body and keeps it out of the furniture. */
  function slide(x, z, dx, dz, radius) {
    let nx = x + dx, nz = z + dz;
    for (let k = 0; k < 4; k++) {
      const d = walkMap.sample(nx, nz);
      if (d >= radius) break;
      const gx = walkMap.sample(nx + 0.03, nz) - walkMap.sample(nx - 0.03, nz), gz = walkMap.sample(nx, nz + 0.03) - walkMap.sample(nx, nz - 0.03);
      const gl = Math.hypot(gx, gz);
      if (gl < 1e-6) return [x, z];
      nx += gx / gl * (radius - d); nz += gz / gl * (radius - d);
    }
    return walkMap.sample(nx, nz) < radius - 0.03 && walkMap.sample(nx, nz) < walkMap.sample(x, z) ? [x, z] : [nx, nz];
  }

  /**
   * How far a sound at (x0, z0) is from an ear at (x1, z1), along the doorways it has to pass: shut doors make it
   * further, solid wall much further. Compare with the sound's radius.
   */
  function soundDistance(x0, z0, x1, z1) {
    const a = portals.locate(x0, z0), b = portals.locate(x1, z1);
    const straight = Math.hypot(x1 - x0, z1 - z0);
    if (a === b) return straight;
    let best = straight / DOOR_SOUND.locked;
    const walk = (id, at, dist, damp, been) => {
      if (dist / damp >= best) return;
      if (id === b) { best = Math.min(best, (dist + Math.hypot(x1 - at[0], z1 - at[1])) / damp); return; }
      for (const p of doorsOf(id)) {
        const next = otherSide(p, id);
        if (been.includes(next)) continue;
        const mid = midOf(p);
        walk(next, mid, dist + Math.hypot(mid[0] - at[0], mid[1] - at[1]), damp * DOOR_SOUND[p.state], [...been, next]);
      }
    };
    walk(a, [x0, z0], 0, 1, [a]);
    return best;
  }

  return {
    findRoomPath, planPath, boxOf, steer, steerCrowd, slide, soundDistance, clearLine, midOf,
    portal: (id) => portals.portals.get(id),
    locate: portals.locate,
    navMeshInfo: () => ({ ...navInfo }),
  };
}
