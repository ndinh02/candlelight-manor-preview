import * as THREE from 'three';

/**
 * Rooms and the doorways between them (bible 01 §2.4), all from scene_spec.json.
 *   locate(x, z)       which room a point is in; the current room holds on for 5 cm past its threshold
 *   update(camera)     which rooms can be seen: from the camera's room, through each open doorway that is in view
 *   setState(id, s)    'open' | 'closed' | 'locked' | 'bolted'. A shut door stops sight, light and sound.
 * A doorway's `open` (0..1) follows its leaf as it swings; the shaders get it through `uniforms`, so light
 * widens across the floor as the door does.
 */

const WALL = 0.24, HOLD = 0.05, MAX_DEPTH = 3, FRAME = 0.22;
const STATES = new Set(['open', 'closed', 'locked', 'bolted']);
/** Order of uPortalRect / uPortalOpen in shaders.js (doorwayVisibility). */
const LIT = ['portal_ab', 'portal_ad', 'portal_de', 'portal_df', 'portal_ef', 'portal_dg', 'portal_ag', 'portal_gh', 'portal_gi', 'portal_fh', 'portal_bi'];

export function createPortals(spec) {
  const rooms = new Map(spec.rooms.filter((r) => r.enabled).map((r) => [r.id, r]));
  const portals = new Map(spec.portals.map((p) => [p.id, { ...p, open: p.state === 'open' ? 1 : 0, hingeAt: 'lo' }]));
  const visible = new Set();
  const depthOf = new Map();
  const listeners = [];
  let current = 'zone_a';
  let version = 0;

  const uniforms = {
    uRegionCuts: { value: new THREE.Vector4(
      portals.get('portal_ab').wall, portals.get('portal_ad').wall, portals.get('portal_de').wall, portals.get('portal_ef').wall) },
    uNorthCut: { value: portals.get('portal_dg').wall },
    uPortalRect: { value: LIT.map((id) => { const p = portals.get(id); return new THREE.Vector4(p.wall, p.lo, p.hi, p.height); }) },
    uPortalOpen: { value: LIT.map((id) => portals.get(id).open) },
  };

  /** Metres outside a room's plan (negative inside). */
  function outside(room, x, z) {
    return Math.max(room.min[0] - x, x - room.max[0], room.min[2] - z, z - room.max[2]);
  }
  /** The room at (x, z), or the nearest one (a point inside a wall belongs to the closer side). */
  function locate(x, z, previous = null) {
    const prev = previous && rooms.get(previous);
    if (prev && outside(prev, x, z) <= WALL / 2 + HOLD) return previous;
    let best = 'zone_a', bestD = Infinity;
    for (const r of rooms.values()) { const d = outside(r, x, z); if (d < bestD) { bestD = d; best = r.id; } }
    return best;
  }

  const other = (p, id) => (p.rooms[0] === id ? p.rooms[1] : p.rooms[0]);
  const doorsOf = (id) => [...portals.values()].filter((p) => p.rooms.includes(id) && rooms.has(other(p, id)));

  // ---- seeing through doorways ----
  const viewProj = new THREE.Matrix4();
  const corners = [0, 1, 2, 3].map(() => new THREE.Vector4());
  const cut = new THREE.Vector4();
  /** The doorway (with its frame) on screen as [x0, y0, x1, y1] in -1..1, cut to `view`; null when it is out of sight. */
  function onScreen(p, view) {
    const lo = p.lo - FRAME, hi = p.hi + FRAME, top = p.height + FRAME;
    [[lo, 0], [hi, 0], [hi, top], [lo, top]].forEach(([a, y], i) => {
      if (p.axis === 'x') corners[i].set(p.wall, y, a, 1); else corners[i].set(a, y, p.wall, 1);
      corners[i].applyMatrix4(viewProj);
    });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (c) => { const x = c.x / c.w, y = c.y / c.w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    const near = 0.01;
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4];
      if (a.w > near) add(a);
      if ((a.w > near) !== (b.w > near)) add(cut.copy(a).lerp(b, (near - a.w) / (b.w - a.w)));
    }
    x0 = Math.max(x0, view[0]); y0 = Math.max(y0, view[1]); x1 = Math.min(x1, view[2]); y1 = Math.min(y1, view[3]);
    return x0 < x1 && y0 < y1 ? [x0, y0, x1, y1] : null;
  }

  function look(id, view, depth, path, x, z) {
    visible.add(id);
    depthOf.set(id, Math.min(depth, depthOf.get(id) ?? Infinity));
    if (depth >= MAX_DEPTH) return;
    for (const p of doorsOf(id)) {
      const next = other(p, id);
      if (p.open < 0.02 || path.includes(next)) continue;
      // Standing in the doorway, the opening has no size on screen that means anything.
      const off = Math.abs((p.axis === 'x' ? x : z) - p.wall), along = p.axis === 'x' ? z : x;
      const inIt = off < 0.45 && along > p.lo - 0.3 && along < p.hi + 0.3;
      const seen = inIt ? view : onScreen(p, view);
      if (seen) look(next, seen, depth + 1, [...path, next], x, z);
    }
  }

  /** Works out the visible rooms. Returns true when the set, or the room the camera is in, changed. */
  function update(camera) {
    const { x, z } = camera.position;
    const was = current, before = [...visible].join();
    current = locate(x, z, current);
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    visible.clear();
    depthOf.clear();
    look(current, [-1, -1, 1, 1], 0, [current], x, z);
    const changed = was !== current || before !== [...visible].join();
    if (changed) version++;
    return changed;
  }

  // ---- doors ----
  function setOpen(id, amount) {
    const p = portals.get(id);
    p.open = amount;
    const i = LIT.indexOf(id);
    if (i >= 0) uniforms.uPortalOpen.value[i] = amount;
  }
  function setState(id, state) {
    const p = portals.get(id);
    if (!p || !STATES.has(state)) return false;
    if (p.state === state) return true;
    const from = p.state;
    p.state = state;
    if (p.leaf === false) setOpen(id, state === 'open' ? 1 : 0); // no door hangs here
    for (const fn of listeners) fn(p, from);
    return true;
  }

  /** How sound gets from one room to another: 0 same room · 1 open doorway · 2 door ajar · 3 shut door · 4 further off. */
  function muffle(from, to) {
    if (from === to) return 0;
    let best = 4;
    for (const p of doorsOf(from)) {
      const next = other(p, from);
      if (next === to) best = Math.min(best, p.open > 0.6 ? 1 : p.open > 0.02 ? 2 : 3);
      else if (p.open > 0.6) for (const q of doorsOf(next)) if (other(q, next) === to && q.open > 0.02) best = Math.min(best, 2);
    }
    return best;
  }

  /** Rooms within `hops` doorways of `id`, nearest first, shut doors included. */
  function around(id, hops) {
    const seen = new Map([[id, 0]]);
    for (const [r, d] of seen) if (d < hops) for (const p of doorsOf(r)) if (!seen.has(other(p, r))) seen.set(other(p, r), d + 1);
    return [...seen.keys()];
  }

  return {
    rooms, portals, visible, uniforms, locate, update, setState, setOpen, muffle, around, depthOf,
    room: () => current,
    version: () => version,
    state: () => Object.fromEntries([...portals].map(([id, p]) => [id, p.state])),
    onChange: (fn) => listeners.push(fn),
  };
}

/** Meshes in rooms out of sight wait on this layer: no camera looks at it, but clicks still find what is there. */
export const HIDDEN_LAYER = 30;

/**
 * Hides what is in rooms nobody can see. Every mesh, light sprite and particle cloud under `scenes` is given the room it
 * stands in, or the ones its nearest ancestor lists in `userData.rooms`. It works through layers, so it never fights
 * with code that shows and hides things for its own reasons.
 */
export function createRoomCuller(portals, scenes) {
  const homes = new WeakMap(), masks = new WeakMap(), hidden = new Set();
  const box = new THREE.Box3(), c = new THREE.Vector3();
  function home(o, inherited) {
    if (inherited) return inherited;
    let h = homes.get(o);
    if (!h || o.userData.roams) {
      if (o.isPoints || o.userData.everywhere) h = 'all';
      else {
        (o.isInstancedMesh ? box.setFromObject(o) : box.setFromObject(o, false)).getCenter(c);
        h = [portals.locate(c.x, c.z)];
      }
      homes.set(o, h);
    }
    return h;
  }
  function visit(o, inherited) {
    const rooms = o.userData.rooms ?? inherited;
    if (o.isMesh || o.isPoints || o.isSprite) {
      const h = home(o, rooms);
      const show = h === 'all' || h.some((r) => portals.visible.has(r));
      if (!show && !hidden.has(o)) { masks.set(o, o.layers.mask); o.layers.set(HIDDEN_LAYER); hidden.add(o); }
      else if (show && hidden.has(o)) { o.layers.mask = masks.get(o); hidden.delete(o); }
    }
    for (const k of o.children) visit(k, rooms);
  }
  return {
    apply() { for (const s of scenes) visit(s, null); },
    hidden,
  };
}
