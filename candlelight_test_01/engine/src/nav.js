/**
 * How the household gets about. Two steps, no library:
 *   1. findRoomPath(): which doorways to take, over the room graph in portals.js. Runs again only when a door or the goal room changes.
 *   2. planPath(): the walk inside one room, A* over a coarse copy of the walk map's distance field, then pulled straight.
 *      Cells near furniture cost more, so paths keep to the middle of a doorway without a separate funnel.
 * steer() then follows that line, leaning away from anything closer than its margin.
 */
const CELL = 0.12;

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

  // ------------------------------------------------------------------------------------------- inside one room
  const B = walkMap.bounds, NX = Math.floor((B.x1 - B.x0) / CELL), NZ = Math.floor((B.z1 - B.z0) / CELL);
  const px = (i) => B.x0 + (i % NX + 0.5) * CELL, pz = (i) => B.z0 + (Math.floor(i / NX) + 0.5) * CELL;
  const cellAt = (x, z) => Math.min(NZ - 1, Math.max(0, Math.floor((z - B.z0) / CELL))) * NX + Math.min(NX - 1, Math.max(0, Math.floor((x - B.x0) / CELL)));
  const room = new Float32Array(NX * NZ); // clearance
  for (let i = 0; i < room.length; i++) room[i] = walkMap.sample(px(i), pz(i));
  const g = new Float32Array(NX * NZ), from = new Int32Array(NX * NZ), seen = new Int32Array(NX * NZ);
  let stamp = 0;

  /** Straight line with at least `clear` metres on both sides. */
  function clearLine(x0, z0, x1, z1, clear) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.08);
    for (let i = 0; i <= n; i++) if (walkMap.sample(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n) < clear) return false;
    return true;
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

  /** [[x, z], ...] from here to there for a body of `radius`, or null. Stays within `box` ([x0, x1, z0, z1]) when given. */
  function planPath(x0, z0, x1, z1, radius, box = null) {
    if (clearLine(x0, z0, x1, z1, radius + 0.06)) return [[x1, z1]];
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
        // Pull the staircase straight.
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

  return { findRoomPath, planPath, boxOf, steer, slide, soundDistance, clearLine, midOf, portal: (id) => portals.portals.get(id), locate: portals.locate };
}
