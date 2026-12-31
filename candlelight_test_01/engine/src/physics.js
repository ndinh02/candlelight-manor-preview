import { HIDDEN_LAYER } from './portals.js';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { getFloorMaterial } from './walk.js';

/**
 * Exact-triangle queries against the room: sliding a body, lines of sight and bullets. One bounding volume hierarchy
 * over every static triangle, no WASM. Things that move (the hall door, the drawer, pickups) are tested on their own.
 *
 * walk.js stays: its distance field is what steers the AI and answers "where is the nearest place to stand".
 */

const STEP_OVER = 0.15;   // anything lower than this is stepped over without lifting the body: flat debris, hearth lip
const STEP_UP = 0.28;     // tallest walkable tread
const HEADROOM = 0.02;
const WALKABLE = new Set(['diamondFloor', 'hardwoodFloor', 'persianRug', 'diamondRunner', 'slabFloor']);

const SURFACE = {
  wood: ['side_chair', 'pedestal_desk', 'tea_table', 'console_table', 'longcase_clock', 'bookcase_bay', 'oak_settle', 'door_leaf', 'hall_leaf', 'door_casing', 'shutteredWood', 'darkWood', 'walnutBoiserie', 'hardwoodFloor', 'bookSpines', 'agedOak'],
  metal: ['spunBrass', 'gunSteel', 'silverBronze', 'servantIron', 'wardenBronze', 'antiqueBrass', 'darkBronze', 'ormoluGold', 'ormoluMetal', 'wroughtIron', 'patinated_dark_bronze'],
  cloth: ['tufted_armchair', 'damask_armchair', 'sageDamask', 'persianRug', 'greenLeather', 'oxbloodLeather', 'damaskFabric', 'velvetDrape', 'oilPortrait', 'palmFrond', 'meltedBeeswax', 'dustSheet', 'canvasBack', 'sawdust', 'ledgerPage', 'servantLivery', 'servantLinen', 'servantLeather', 'servantWax', 'vesperRobe', 'vesperVeil', 'wardenCoat'],
};
const surfaceByMaterial = new Map(Object.entries(SURFACE).flatMap(([s, names]) => names.map((n) => [n, s])));
/** What a bullet or a boot finds: 'stone' | 'wood' | 'metal' | 'cloth'. Anything not listed is stone. */
export const surfaceOf = (mesh) => surfaceByMaterial.get([].concat(mesh?.material)[0]?.name) ?? 'stone';

/** What a bullet hole in it looks like: one of MATTER in decals.js. */
export function matterOf(mesh, materialIndex = 0) {
  const name = [].concat(mesh?.material)[materialIndex]?.name ?? '', surface = surfaceByMaterial.get(name) ?? 'stone';
  if (/wax/i.test(name)) return 'wax';
  if (/glass|crystal|nightSky/i.test(name)) return 'glass';
  if (/skin|eye$/i.test(name)) return 'flesh';
  return surface === 'metal' ? (/iron/i.test(name) ? 'metal_iron' : 'metal_brass') : surface;
}

const belongsTo = (o, root) => {
  for (; o; o = o.parent) if (o === root) return true;
  return false;
};

/** All triangles under `roots` in world space, with the mesh (and instance) each run of them came from. */
function merge(roots, skip) {
  const parts = [];
  let verts = 0, tris = 0;
  const visit = (o) => {
    if (!o.visible || skip(o)) return;
    if (o.isMesh && o.geometry.getAttribute('position')) {
      const pos = o.geometry.getAttribute('position');
      const n = (o.geometry.index ? o.geometry.index.count : pos.count) / 3;
      for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
        parts.push({ mesh: o, instanceId: o.isInstancedMesh ? i : undefined, firstTri: tris, walkable: WALKABLE.has([].concat(o.material)[0].name) });
        verts += pos.count;
        tris += n;
      }
    }
    o.children.forEach(visit);
  };
  roots.forEach(visit);

  const position = new Float32Array(verts * 3);
  const index = new Uint32Array(tris * 3);
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  let vo = 0, io = 0;
  for (const p of parts) {
    const pos = p.mesh.geometry.getAttribute('position'), idx = p.mesh.geometry.index;
    if (p.instanceId === undefined) m.copy(p.mesh.matrixWorld);
    else { p.mesh.getMatrixAt(p.instanceId, m); m.premultiply(p.mesh.matrixWorld); }
    for (let i = 0; i < pos.count; i++) v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray(position, (vo + i) * 3);
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i++) index[io++] = vo + (idx ? idx.getX(i) : i);
    vo += pos.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return { geometry, parts, tris };
}

/**
 * @param roots  static scenery
 * @param dynamic  objects that move or vanish; left out of the merged mesh and tested where they are now
 */
export function createPhysics({ roots, dynamic = [], exclude = [] }) {
  for (const r of roots) r.updateMatrixWorld(true);
  const moving = new Set(dynamic);
  const { geometry, parts, tris } = merge(roots, (o) => moving.has(o) || exclude.includes(o));
  // `indirect` leaves the triangle order alone, so an index still says which mesh it came from.
  const bvh = new MeshBVH(geometry, { indirect: true });
  const partOf = (tri) => {
    let lo = 0, hi = parts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (parts[mid].firstTri <= tri) lo = mid; else hi = mid - 1; }
    return parts[lo];
  };

  const ray = new THREE.Ray();
  const caster = new THREE.Raycaster();
  caster.layers.enable(HIDDEN_LAYER);
  const dir = new THREE.Vector3(), nrm = new THREE.Vector3(), a3 = new THREE.Vector3();

  /** Nearest static hit whose part passes `accept`. Rejected surfaces are stepped through. */
  function castStatic(origin, d, maxDist, accept) {
    ray.origin.copy(origin); ray.direction.copy(d);
    let travelled = 0;
    for (let k = 0; k < 64; k++) {
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, maxDist - travelled);
      if (!hit) return null;
      const part = partOf(hit.faceIndex);
      if (!accept || accept(part)) {
        nrm.copy(hit.face.normal);
        if (nrm.dot(d) > 0) nrm.negate();
        return { point: hit.point.clone(), normal: nrm.clone(), distance: travelled + hit.distance, mesh: part.mesh, instanceId: part.instanceId };
      }
      const skip = hit.distance + 1e-4;
      travelled += skip;
      ray.origin.addScaledVector(d, skip);
    }
    return null;
  }

  const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  const inScene = (o) => { while (o.parent) o = o.parent; return roots.includes(o); };
  function castMoving(origin, d, maxDist, ignore) {
    let best = null;
    caster.set(origin, d);
    caster.far = maxDist;
    for (const obj of moving) {
      if (ignore?.(obj) || !shown(obj) || !inScene(obj)) continue;
      for (const h of caster.intersectObject(obj, true)) {
        if (best && h.distance >= best.distance) break;
        if (ignore?.(h.object) || !shown(h.object) || !h.face) continue;
        nrm.copy(h.face.normal).transformDirection(h.object.matrixWorld);
        if (nrm.dot(d) > 0) nrm.negate();
        best = { point: h.point.clone(), normal: nrm.clone(), distance: h.distance, mesh: h.object, instanceId: h.instanceId, moving: true };
        break;
      }
    }
    return best;
  }

  /** `ignore`: objects (with everything under them) the ray passes through. */
  function raycastWorld(origin, direction, maxDist = 40, { ignore = [], ignoreIds } = {}) {
    dir.copy(direction).normalize();
    const names = ignoreIds && new Set(ignoreIds);
    const out = (o) => ignore.some((r) => belongsTo(o, r)) || (!!names && names.has(o.name));
    const still = castStatic(origin, dir, maxDist, ignore.length || names ? (p) => !out(p.mesh) : null);
    const hit = castMoving(origin, dir, still ? still.distance : maxDist, ignore.length || names ? out : null) ?? still;
    if (!hit) return null;
    hit.surface = surfaceOf(hit.mesh);
    hit.floorMaterial = hit.normal.y > 0.7 ? getFloorMaterial(hit.point.x, hit.point.z) : null;
    return hit;
  }

  /**
   * True when nothing solid stands between two points. `closedDoorPlanes` ([{ min, max }] world boxes) are doors the
   * caller knows to be shut but that have no mesh in the loaded rooms.
   */
  function hasLineOfSight(a, b, { closedDoorPlanes, ignore = [] } = {}) {
    a3.subVectors(b, a);
    const dist = a3.length();
    if (dist < 0.03) return true;
    const d = a3.clone().divideScalar(dist);
    if (closedDoorPlanes?.length) {
      const seg = new THREE.Ray(a, d), p = new THREE.Vector3();
      for (const box of closedDoorPlanes) if (seg.intersectBox(box, p) && p.distanceTo(a) < dist) return false;
    }
    const skip = ignore.length ? (o) => ignore.some((r) => belongsTo(o, r)) : null;
    const far = dist - 0.03;
    return !castStatic(a, d, far, skip && ((p) => !skip(p.mesh))) && !castMoving(a, d, far, skip);
  }

  /**
   * A bullet. `enemyHitZones` are bone-attached proxies: { id, zone, enemy, center: Vector3, radius, tip?: Vector3 }
   * in world space; with a `tip` the zone is a capsule from `center` to `tip`.
   */
  function raycastShot(origin, direction, maxDist = 40, enemyHitZones = []) {
    const d = direction.clone().normalize();
    const world = raycastWorld(origin, d, maxDist);
    const limit = world ? world.distance : maxDist;
    const shot = new THREE.Ray(origin.clone(), d), end = origin.clone().addScaledVector(d, limit);
    const onRay = new THREE.Vector3(), onSeg = new THREE.Vector3();
    let best = null;
    for (const z of enemyHitZones) {
      const sq = shot.distanceSqToSegment(z.center, z.tip ?? a3.copy(z.center).addScaledVector(d, 1e-4), onRay, onSeg);
      if (sq > z.radius * z.radius) continue;
      const along = onRay.sub(origin).dot(d);
      const t = Math.max(0, along - Math.sqrt(z.radius * z.radius - sq));
      if (along <= 0 || t > limit || (best && t >= best.distance)) continue;
      const point = origin.clone().addScaledVector(d, t);
      best = { kind: 'enemy', distance: t, point, normal: point.clone().sub(onSeg).normalize(), zone: z.zone, enemy: z.enemy, id: z.id };
    }
    if (best) return best;
    return world ? { kind: 'world', ...world } : { kind: 'miss', point: end, distance: maxDist };
  }

  // ---- the body ----
  const seg = new THREE.Line3(), bounds = new THREE.Box3(), triPt = new THREE.Vector3(), capPt = new THREE.Vector3();
  const triBox = new THREE.Box3();
  let feet = 0, rad = 0, pushX = 0, pushZ = 0, deepest = 0;

  function contact(tri, triIndex) {
    const top = Math.max(tri.a.y, tri.b.y, tri.c.y);
    if (top <= feet + STEP_OVER) return false;
    if (top <= feet + STEP_UP && partOf(triIndex).walkable) return false;
    const dist = tri.closestPointToSegment(seg, triPt, capPt);
    if (dist >= rad) return false;
    // Contacts below the step height do not count, even on a tall triangle's lower edge.
    if (triPt.y <= feet + STEP_OVER) return false;
    let dx = capPt.x - triPt.x, dz = capPt.z - triPt.z;
    let len = Math.hypot(dx, dz);
    if (len < 1e-5) { tri.getNormal(nrm); dx = nrm.x; dz = nrm.z; len = Math.hypot(dx, dz); if (len < 1e-5) return false; }
    const depth = rad - dist;
    if (depth > deepest) { deepest = depth; pushX = dx / len * depth; pushZ = dz / len * depth; }
    return false;
  }
  const moverBox = new THREE.Box3();
  /** Deepest overlap of the body at (x, y, z); leaves the horizontal way out in pushX/pushZ. */
  function overlap(x, y, z, radius, height) {
    feet = y; rad = radius; deepest = 0; pushX = pushZ = 0;
    seg.start.set(x, y + radius, z);
    seg.end.set(x, y + height - radius, z);
    bounds.min.set(x - radius, y, z - radius);
    bounds.max.set(x + radius, y + height, z + radius);
    bvh.shapecast({ intersectsBounds: (box) => box.intersectsBox(bounds), intersectsTriangle: contact });
    for (const [box, inv, m] of solidMovers()) {
      // A moving solid is an oriented box: find the closest point on it to the body's axis, in its own space.
      triBox.copy(box);
      const p = capPt.set(x, y + height * 0.5, z).applyMatrix4(inv);
      triBox.clampPoint(p, triPt).applyMatrix4(m);
      const dx = x - triPt.x, dz = z - triPt.z, dist = Math.hypot(dx, dz);
      if (dist < radius && dist > 1e-5 && radius - dist > deepest) { deepest = radius - dist; pushX = dx / dist * deepest; pushZ = dz / dist * deepest; }
    }
    return deepest;
  }

  const solids = [];
  function* solidMovers() {
    for (const s of solids) {
      if (!shown(s.object)) continue;
      s.object.updateWorldMatrix(true, false);
      s.inv.copy(s.object.matrixWorld).invert();
      yield [s.box, s.inv, s.object.matrixWorld];
    }
  }
  /** A moving object that also stops the body (a door leaf). Its shape is its bounding box in its own space. */
  function addSolidMover(object) {
    object.updateWorldMatrix(true, true);
    const inv = object.matrixWorld.clone().invert(), m = new THREE.Matrix4();
    const box = new THREE.Box3();
    object.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(moverBox.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld)));
    });
    solids.push({ object, box, inv });
    moving.add(object);
  }

  const down = new THREE.Vector3(0, -1, 0), probe = new THREE.Vector3();
  /** Height of the walkable surface under (x, z), looking from a step above `y`; null over nothing. */
  function groundHeight(x, y, z) {
    const hit = castStatic(probe.set(x, y + STEP_UP + 0.001, z), down, STEP_UP + 1.2, (p) => p.walkable);
    return hit ? hit.point.y : null;
  }

  /** Room to stand up to `height` here? */
  function canStand(pos, radius, height) {
    const ok = (part) => !part.walkable;
    const d = new THREE.Vector3(0, 1, 0);
    const reach = height - radius + HEADROOM;
    for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      probe.set(pos.x + ox * radius * 0.7, pos.y + radius, pos.z + oz * radius * 0.7);
      if (castStatic(probe, d, reach, ok)) return false;
    }
    return true;
  }

  /**
   * Slides an upright capsule standing at `pos` by vel·dt. Returns { pos, vel, grounded, crouching }: `vel` is what the
   * scenery let through, `crouching` stays true under something too low to stand up beneath.
   */
  function moveCapsule({ pos, vel, dt, radius = 0.22, height = 1.68, crouchHeight = 1.08, crouching = false }) {
    let low = crouching;
    if (!low && !canStand(pos, radius, height)) low = true;
    const h = low ? crouchHeight : height;
    let { x, y, z } = pos;
    const mx = vel.x * dt, mz = vel.z * dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(mx, mz) / 0.04));
    for (let s = 0; s < steps; s++) {
      let nx = x + mx / steps, nz = z + mz / steps;
      let left = 0;
      for (let k = 0; k < 6; k++) {
        left = overlap(nx, y, nz, radius, h);
        if (left < 1e-4) break;
        nx += pushX; nz += pushZ;
      }
      if (left > 0.012 && overlap(nx, y, nz, radius, h) > 0.012) break; // wedged: keep the last good place
      x = nx; z = nz;
      y = groundHeight(nx, y, nz) ?? y; // the floors leave a gap under the doorways; walls, not floors, bound the house
    }
    const inv = dt > 1e-5 ? 1 / dt : 0;
    return { pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3((x - pos.x) * inv, 0, (z - pos.z) * inv), grounded: true, crouching: low };
  }

  return {
    moveCapsule, raycastWorld, hasLineOfSight, raycastShot, groundHeight, canStand, addSolidMover, bvh,
    getStaticMeshData: () => ({
      vertices: geometry.getAttribute('position').array,
      indices: geometry.index.array,
    }),
    overlapAt: (x, y, z, radius = 0.22, height = 1.68) => overlap(x, y, z, radius, height),
    addMover: (o) => moving.add(o),
    removeMover: (o) => moving.delete(o),
    stats: { triangles: tris, parts: parts.length },
  };
}
