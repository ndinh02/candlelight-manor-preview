import * as THREE from 'three';
import {
  buildFloorTorchere, buildCarvedFrame, buildHearthTools, buildBookStack,
  buildAntiqueUrn, buildTerracottaPot, buildCandelabra,
} from './antiqueDressing.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildLantern, LANTERN_FLAME_Y } from './items.js';
import { batchStatic } from './batch.js';
import { makeReliefTexture } from './portraitMask.js';

/**
 * Wing 2 (bible 01 §2): the Portrait Cloister (zone_d), the Steward's Hearth (zone_e, the safe room) and the Mason's
 * Atelier (zone_f), with the oak doors between them. Geometry only: what things do is in wing2.js.
 * Every measurement that another system also needs (rooms, doorways, lights) comes from scene_spec.json.
 */

export function boxGeo(w, h, d, u = 0.55) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const { uv, position: pos, normal: n } = geo.attributes;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + w / 2, y = pos.getY(i) + h / 2, z = pos.getZ(i) + d / 2;
    if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, x * u, z * u);
    else if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, z * u, y * u);
    else uv.setXY(i, x * u, y * u);
  }
  return geo;
}
export function projectBoxUV(geo, w, h, d, u = 0.55) {
  const { uv, position: pos, normal: n } = geo.attributes;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + w / 2, y = pos.getY(i) + h / 2, z = pos.getZ(i) + d / 2;
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, x * u, z * u);
    else if (ax >= az) uv.setXY(i, z * u, y * u);
    else uv.setXY(i, x * u, y * u);
  }
  return geo;
}
/** Chamfered solid box whose exact outer dimensions are w × h × d, centered at origin with crisp bevel highlights. */
export function beveledBoxGeo(w, h, d, bevel = 0.008, u = 0.55) {
  const b = Math.max(0.001, Math.min(bevel, w * 0.22, h * 0.22, d * 0.22));
  const hw = Math.max(0.001, w / 2 - b), hh = Math.max(0.001, h / 2 - b), hd = Math.max(0.001, d - 2 * b);
  const s = new THREE.Shape();
  s.moveTo(-hw, -hh); s.lineTo(hw, -hh); s.lineTo(hw, hh); s.lineTo(-hw, hh); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: hd, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 1, curveSegments: 1 });
  geo.translate(0, 0, -hd / 2);
  geo.computeVertexNormals();
  return projectBoxUV(geo, w, h, d, u);
}
export function beveledBox(parent, w, h, d, pos, mat, rot = null, bevel = 0.008, u = 0.55) {
  const m = new THREE.Mesh(beveledBoxGeo(w, h, d, bevel, u), mat);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}
/** Mitered hollow rectangular frame in XZ plane (height along Y), exact outer w × h × d with beveled edges and zero overlapping corners. */
export function chamferedFrameGeo(w, h, d, thick, bevel = 0.012, u = 0.55) {
  const b = Math.max(0.001, Math.min(bevel, thick * 0.25, h * 0.28));
  const hw = w / 2 - b, hd = d / 2 - b, iw = Math.max(0.01, w / 2 - thick + b), id = Math.max(0.01, d / 2 - thick + b);
  const s = new THREE.Shape();
  s.moveTo(-hw, -hd); s.lineTo(hw, -hd); s.lineTo(hw, hd); s.lineTo(-hw, hd); s.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-iw, -id); hole.lineTo(-iw, id); hole.lineTo(iw, id); hole.lineTo(iw, -id); hole.closePath();
  s.holes.push(hole);
  const depth = Math.max(0.001, h - 2 * b);
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return projectBoxUV(geo, w, h, d, u);
}
export function box(parent, w, h, d, pos, mat, rot = null, u = 0.55) {
  const m = new THREE.Mesh(boxGeo(w, h, d, u), mat);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}
export function cyl(parent, r0, r1, h, pos, mat, rot = null, seg = 18) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}
export function ball(parent, r, scale, pos, mat, rot = [0, 0, 0], seg = 20) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), mat);
  m.scale.set(...scale); m.position.set(...pos); m.rotation.set(...rot);
  parent.add(m);
  return m;
}
export function lathe(parent, pts, pos, mat, seg = 28) {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), mat);
  m.position.set(...pos);
  parent.add(m);
  return m;
}
export function group(parent, name, pos = [0, 0, 0], rotY = 0) {
  const g = new THREE.Group();
  g.name = name; g.position.set(...pos); g.rotation.y = rotY;
  parent.add(g);
  return g;
}
/** Marks an object as something to look at. Non-enumerable: Object3D.clone() JSON-copies userData. */
export function tag(root, def) {
  Object.defineProperty(root.userData, 'examine', { value: def, configurable: true, writable: true });
  return root;
}

/** A flat panel in the plane `axis = at`, facing `face` (+1 or -1) along that axis. `metres`: size of one texture tile. */
function panelGeo(axis, at, a0, a1, y0, y1, face, metres) {
  const g = new THREE.BufferGeometry();
  const P = [[a0, y0], [a1, y0], [a1, y1], [a0, y1]];
  const flip = axis === 'x' ? face > 0 : face < 0;
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap(([a, y]) => (axis === 'x' ? [at, y, a] : [a, y, at])), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(P.flatMap(() => (axis === 'x' ? [face, 0, 0] : [0, 0, face])), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(P.flatMap(([a, y]) => [(flip ? -a : a) / metres, y / metres]), 2));
  g.setIndex(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
  return g;
}
/** A wall with its doorways cut out. `doors`: [{ lo, hi, height }]. */
export function wall(parent, mat, axis, at, a0, a1, height, face, doors = [], metres = 1.8) {
  const parts = [];
  let from = a0;
  for (const d of [...doors].sort((p, q) => p.lo - q.lo)) {
    parts.push(panelGeo(axis, at, from, d.lo, 0, height, face, metres), panelGeo(axis, at, d.lo, d.hi, d.height, height, face, metres));
    from = d.hi;
  }
  parts.push(panelGeo(axis, at, from, a1, 0, height, face, metres));
  const m = new THREE.Mesh(mergeGeometries(parts), mat);
  parent.add(m);
  return m;
}
export function flat(parent, mat, [x0, x1], [z0, z1], y, up, metres) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (x1 - x0) / metres, uv.getY(i) * (z1 - z0) / metres);
  g.rotateX(up ? -Math.PI / 2 : Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  parent.add(m);
  return m;
}

export function flame(parent, pos, m, s = 1) {
  const f = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 12), m.warmEmitter);
  f.scale.set(0.62 * s, 1.75 * s, 0.62 * s);
  f.position.set(...pos);
  parent.add(f);
  return f;
}

// =====================================================================================================================
// DOORS
// =====================================================================================================================
const SWING = 1.75; // radians: a hundred degrees, back against the wall
/** Which way each leaf turns, so that it swings into the room beyond. */
const TURN = { portal_ad: -1, portal_de: -1, portal_df: -1, portal_ef: 1, portal_dg: 1, portal_fh: 1 };

/**
 * An oak door hung in the thickness of the wall, with its frame. The hinge is on the doorway's low edge.
 * Returns { group, pivot, leaf, setOpen(0..1), setRattle(metres, turn), setBolt(0..1) }.
 */
export function buildOakDoor(m, portal, { iron = false, bolt = 0 } = {}) {
  const g = new THREE.Group();
  g.name = portal.id === 'portal_ad' ? 'WestDoor' : `Door:${portal.id}`;
  g.userData.rooms = portal.rooms;
  const W = portal.hi - portal.lo, H = portal.height, depth = 0.24;
  if (portal.axis === 'x') g.position.set(portal.wall, 0, portal.lo);
  else { g.position.set(portal.lo, 0, portal.wall); g.rotation.y = Math.PI / 2; }
  // From here on: local z runs along the wall from the hinge, local x is the wall's thickness.
  const frame = group(g, 'Frame');
  for (const [z, w] of [[0.012, 0.024], [W - 0.012, 0.024]]) box(frame, depth + 0.02, H, w, [0, H / 2, z], m.darkWood);
  box(frame, depth + 0.02, 0.024, W, [0, H - 0.012, W / 2], m.darkWood);
  if (portal.id !== 'portal_ad') { // the hall has its own surround
    for (const x of [-1, 1]) {
      for (const z of [-0.06, W + 0.06]) box(frame, 0.05, H + 0.12, 0.13, [x * (depth / 2 + 0.015), (H + 0.12) / 2, z], m.darkWood);
      box(frame, 0.06, 0.14, W + 0.30, [x * (depth / 2 + 0.02), H + 0.09, W / 2], m.darkWood);
    }
  } else {
    for (const z of [-0.06, W + 0.06]) box(frame, 0.05, H + 0.12, 0.13, [-(depth / 2 + 0.015), (H + 0.12) / 2, z], m.darkWood);
    box(frame, 0.06, 0.14, W + 0.30, [-(depth / 2 + 0.02), H + 0.09, W / 2], m.darkWood);
  }
  box(frame, depth, 0.016, W, [0, 0.004, W / 2], m.darkWood);

  const pivot = group(g, 'Pivot', [0.03, 0, 0.026]);
  const leaf = group(pivot, 'Leaf');
  const w = W - 0.056, h = H - 0.045, cz = w / 2, T = 0.036;
  box(leaf, T, h, w, [0, h / 2 + 0.016, cz], m.darkWood, null, 0.4);
  for (const s of [-1, 1]) {
    const px = w * 0.25;
    for (const z of [cz - px, cz + px]) for (const [y, ph] of [[0.20, 0.26], [0.51, 0.29], [0.81, 0.22]]) {
      box(leaf, 0.020, h * ph, w * 0.37, [s * 0.022, h * y, z], m.walnutBoiserie, null, 0.3);
      box(leaf, 0.012, h * ph - 0.09, w * 0.37 - 0.09, [s * 0.034, h * y, z], m.darkWood, null, 0.3);
    }
    for (const y of [0.24, h - 0.16]) box(leaf, 0.008, 0.045, w * 0.8, [s * 0.022, y, w * 0.4], m.wroughtIron);
    box(leaf, 0.007, 0.26, 0.085, [s * 0.0215, 1.10, w - 0.08], iron ? m.wroughtIron : m.antiqueBrass);
    if (iron) { // the wards of a big lock
      for (const [y, a] of [[1.03, 0.03], [1.03, 0.014]]) box(leaf, 0.005, a, 0.006 + (0.03 - a), [s * 0.0265, y, w - 0.08], m.darkVoid);
      box(leaf, 0.012, 0.34, 0.016, [s * 0.026, 1.10, w - 0.135], m.wroughtIron);
    } else if (portal.id === 'portal_ad') { // a double bow, like the key's
      for (const y of [1.015, 1.045]) cyl(leaf, 0.009, 0.009, 0.004, [s * 0.0262, y, w - 0.08], m.darkVoid, [0, 0, Math.PI / 2], 16);
      box(leaf, 0.004, 0.03, 0.005, [s * 0.0262, 1.03, w - 0.08], m.darkVoid);
    } else box(leaf, 0.004, 0.030, 0.009, [s * 0.0262, 1.03, w - 0.08], m.darkVoid);
  }
  const rings = [-1, 1].map((s) => {
    const ring = group(leaf, 'Ring', [s * 0.034, 1.16, w - 0.08]);
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0048, 10, 28), iron ? m.wroughtIron : m.antiqueBrass);
    hoop.rotation.y = Math.PI / 2; hoop.position.y = -0.032;
    ring.add(hoop);
    ball(ring, 0.011, [1, 1, 1], [0, 0, 0], iron ? m.wroughtIron : m.antiqueBrass, undefined, 14);
    batchStatic(ring);
    return ring;
  });

  let slide = null;
  if (bolt) { // a drawn-bar bolt on one side only
    const plate = group(leaf, 'Bolt', [bolt * 0.030, 1.42, w - 0.17]);
    box(plate, 0.008, 0.07, 0.30, [0, 0, 0], m.wroughtIron);
    for (const z of [-0.09, 0.09]) box(plate, 0.034, 0.05, 0.022, [bolt * 0.012, 0, z], m.wroughtIron);
    slide = group(plate, 'Slide');
    cyl(slide, 0.011, 0.011, 0.34, [bolt * 0.016, 0, 0.06], m.wroughtIron, [Math.PI / 2, 0, 0], 12);
    cyl(slide, 0.008, 0.008, 0.07, [bolt * 0.045, 0, -0.03], m.wroughtIron, [0, 0, Math.PI / 2], 10);
    ball(slide, 0.014, [1, 1, 1], [bolt * 0.082, 0, -0.03], m.wroughtIron, undefined, 12);
    batchStatic(slide);
  }
  batchStatic(frame);
  batchStatic(leaf, { skip: (o) => o === rings[0] || o === rings[1] || o === slide });
  leaf.userData.doorLeaf = portal.id;

  const ease = (t) => t * t * (3 - 2 * t);
  return {
    group: g, pivot, leaf, leaves: [leaf], frame,
    setOpen(t) { pivot.rotation.y = ease(Math.min(1, Math.max(0, t))) * SWING * (TURN[portal.id] ?? 1); },
    setRattle(d, turn) { leaf.position.x = d; for (const r of rings) r.rotation.x = turn * 0.9; },
    setBolt(t) { if (slide) slide.position.z = -0.10 * t; },
  };
}

// =====================================================================================================================
// ZONE D: the Portrait & Servants' Cloister
// =====================================================================================================================
const RIB_Z = [-1.95, -5.05, -7.55, -10.98];

function buildCloister(g, fg, room, doors, spec, m) {
  const [x0, , z0] = room.min, [x1, apex, z1] = room.max, spring = room.wall_height, cx = (x0 + x1) / 2, R = (x1 - x0) / 2;
  flat(g, m.diamondRunner, [x0, x1], [z0, z1], 0, true, 2.2);
  wall(g, m.cloisterStone, 'x', x0, z0, z1, spring, 1, [doors.portal_de, doors.portal_df]);
  wall(g, m.cloisterStone, 'x', x1, z0, z1, spring, -1, [doors.portal_ad]);
  wall(g, m.cloisterStone, 'z', z0, x0, x1, apex, 1, [doors.portal_dg]);
  wall(g, m.cloisterStone, 'z', z1, x0, x1, apex, -1);

  // Barrel vault, and the ribs that carry it.
  const N = 20, arc = (k, r = 1) => { const a = Math.PI * k / N; return [cx - Math.cos(a) * R * r, spring + Math.sin(a) * (apex - spring) * r]; };
  const vault = new THREE.BufferGeometry(), P = [], U = [], I = [];
  let len = 0;
  for (let k = 0; k <= N; k++) {
    const [x, y] = arc(k);
    if (k) { const [px, py] = arc(k - 1); len += Math.hypot(x - px, y - py); }
    P.push(x, y, z0, x, y, z1);
    U.push(z0 / 1.8, len / 1.8, z1 / 1.8, len / 1.8);
    if (k < N) { const i = k * 2; I.push(i, i + 2, i + 1, i + 1, i + 2, i + 3); }
  }
  vault.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  vault.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  vault.setIndex(I);
  vault.computeVertexNormals();
  g.add(new THREE.Mesh(vault, m.cloisterStone));
  for (const z of RIB_Z) {
    const pts = [];
    for (let k = 0; k <= N; k++) { const [x, y] = arc(k, 0.985); pts.push(new THREE.Vector3(x, y, z)); }
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.085, 8), m.carvedLimestone));
    for (const s of [-1, 1]) {
      const wx = s < 0 ? x0 : x1;
      box(g, 0.13, spring, 0.30, [wx - s * 0.065, spring / 2, z], m.cloisterStone);
      box(g, 0.20, 0.16, 0.38, [wx - s * 0.10, spring - 0.05, z], m.carvedLimestone);
      box(g, 0.18, 0.24, 0.38, [wx - s * 0.09, 0.12, z], m.carvedLimestone);
    }
  }

  // Oak wainscot, broken at the doors.
  const rail = (x, s, a, b) => {
    box(g, 0.028, 0.98, b - a, [x + s * 0.014, 0.49, (a + b) / 2], m.walnutBoiserie, null, 0.42);
    box(g, 0.05, 0.05, b - a, [x + s * 0.025, 1.0, (a + b) / 2], m.darkWood);
    box(g, 0.04, 0.12, b - a, [x + s * 0.020, 0.06, (a + b) / 2], m.darkWood);
  };
  rail(x0, 1, z0, doors.portal_df.lo - 0.13); rail(x0, 1, doors.portal_df.hi + 0.13, doors.portal_de.lo - 0.13); rail(x0, 1, doors.portal_de.hi + 0.13, z1);
  rail(x1, -1, z0, doors.portal_ad.lo - 0.13); rail(x1, -1, doors.portal_ad.hi + 0.13, z1);

  // Sconces: a brass dish on a bracket, a candle burned almost out.
  spec.zone_d_lights.sconces.forEach((s, i) => {
    const [x, y, z] = s.pos, side = x > cx ? 1 : -1, wx = side > 0 ? x1 : x0;
    const c = group(g, `Sconce${i}`);
    cyl(c, 0.055, 0.055, 0.012, [wx - side * 0.008, y - 0.12, z], m.antiqueBrass, [0, 0, Math.PI / 2], 24);
    const arm = new THREE.QuadraticBezierCurve3(new THREE.Vector3(wx, y - 0.12, z), new THREE.Vector3((x + wx) / 2, y - 0.22, z), new THREE.Vector3(x, y - 0.085, z));
    c.add(new THREE.Mesh(new THREE.TubeGeometry(arm, 14, 0.007, 8), m.antiqueBrass));
    lathe(c, [[0, 0], [0.03, 0.002], [0.048, 0.012], [0.052, 0.020], [0.046, 0.016], [0.016, 0.010], [0.016, 0.022], [0, 0.022]], [x, y - 0.088, z], m.antiqueBrass);
    cyl(c, 0.0125, 0.015, 0.055, [x, y - 0.045, z], m.meltedBeeswax, null, 14);
    cyl(c, 0.0012, 0.0012, 0.012, [x, y - 0.013, z], m.charredWick, null, 6);
    if (s.power > 0) flame(fg, [x, y + 0.012, z], m, 0.85);
  });

  // The portraits, all of them turned to the wall.
  const turned = (x, s, y, z, w, h, tilt) => {
    const f = group(g, 'TurnedPortrait', [x + s * 0.028, y, z], s > 0 ? Math.PI / 2 : -Math.PI / 2);
    f.rotation.z = tilt;
    for (const e of [-1, 1]) {
      box(f, 0.05, h, 0.028, [e * (w / 2 - 0.025), 0, 0], m.agedOak);
      box(f, w, 0.05, 0.028, [0, e * (h / 2 - 0.025), 0], m.agedOak);
      for (const q of [-1, 1]) box(f, 0.11, 0.016, 0.012, [e * (w / 2 - 0.05), q * (h / 2 - 0.05), 0.016], m.darkWood, [0, 0, e * q * -0.785]);
    }
    box(f, w - 0.09, h - 0.09, 0.006, [0, 0, -0.004], m.canvasBack, null, 1.4);
    box(f, w - 0.08, 0.035, 0.014, [0, 0.02, 0.006], m.darkWood);
    const wire = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-w * 0.4, h * 0.22, 0.016), new THREE.Vector3(0, h * 0.72, 0.012), new THREE.Vector3(w * 0.4, h * 0.22, 0.016));
    f.add(new THREE.Mesh(new THREE.TubeGeometry(wire, 12, 0.0016, 5), m.wroughtIron));
    return f;
  };
  const rows = [[x1, -1, 1.78, -6.10, 0.62, 0.80, 0.0], [x1, -1, 1.74, -3.90, 0.74, 0.96, 0.02], [x1, -1, 1.80, -8.05, 0.50, 0.66, -0.015], [x0, 1, 1.76, -5.62, 0.56, 0.72, 0.0], [x0, 1, 1.78, -2.55, 0.46, 0.60, -0.02]];
  const portraits = rows.map((r) => turned(...r));

  // The covered statue at the south end.
  const st = group(g, 'SheetedStatue', [cx - 0.1, 0, -1.55]);
  beveledBox(st, 0.66, 0.08, 0.66, [0, 0.04, 0], m.carvedLimestone, null, 0.012);
  beveledBox(st, 0.58, 0.21, 0.58, [0, 0.185, 0], m.carvedLimestone, null, 0.010);
  beveledBox(st, 0.62, 0.05, 0.62, [0, 0.315, 0], m.carvedLimestone, null, 0.010);
  const cloth = new THREE.LatheGeometry([[0.0, 1.98], [0.09, 1.965], [0.135, 1.90], [0.135, 1.80], [0.085, 1.69], [0.10, 1.64], [0.21, 1.58], [0.245, 1.44], [0.235, 1.15], [0.27, 0.80], [0.33, 0.45], [0.385, 0.20], [0.40, 0.10]].reverse().map(([x, y]) => new THREE.Vector2(x, y)), 72);
  const cp = cloth.attributes.position;
  for (let i = 0; i < cp.count; i++) { // the folds deepen as the cloth falls
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), a = Math.atan2(z, x), low = Math.max(0, 1.6 - y);
    const k = 1 + low * (0.055 * Math.sin(a * 9 + y * 1.4) + 0.035 * Math.sin(a * 17 - y * 2.1 + 1)) + (y > 1.4 && y < 1.66 ? 0.16 * Math.cos(2 * a) : 0);
    cp.setXYZ(i, x * k, y + low * 0.02 * Math.sin(a * 5), z * k);
  }
  cloth.computeVertexNormals();
  const sheet = new THREE.Mesh(cloth, m.dustSheet);
  sheet.position.y = 0.16;
  st.add(sheet);
  const cord = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.007, 8, 30), m.wroughtIron);
  cord.rotation.x = Math.PI / 2; cord.position.y = 1.845;
  st.add(cord);

  // The walnut cabinet, its door ajar once it has been opened.
  const cab = group(g, 'WallCabinet', [x0, 0, -6.40]);
  box(cab, 0.02, 0.62, 0.86, [0.011, 1.36, 0], m.darkVoid);
  for (const y of [1.05 - 0.012, 1.67 + 0.012]) box(cab, 0.32, 0.024, 0.90, [0.16, y, 0], m.walnutBoiserie);
  for (const z of [-0.44, 0.44]) box(cab, 0.32, 0.62, 0.022, [0.16, 1.36, z], m.walnutBoiserie);
  beveledBox(cab, 0.36, 0.05, 0.98, [0.18, 1.72, 0], m.darkWood, null, 0.010);
  beveledBox(cab, 0.28, 0.10, 0.80, [0.14, 0.98, 0], m.darkWood, null, 0.010);
  const cabinetDoors = group(cab, 'CabinetDoors');
  const cabDoors = [-1, 1].map((s) => {
    const p = group(cabinetDoors, 'CabinetDoor', [0.322, 1.36, s * 0.43]);
    const d = group(p, 'Panel');
    box(d, 0.022, 0.612, 0.422, [0, 0, -s * 0.213], m.walnutBoiserie, null, 0.5);
    beveledBox(d, 0.012, 0.48, 0.30, [0.014, 0, -s * 0.213], m.darkWood, null, 0.004);
    ball(d, 0.011, [1, 1, 1], [0.026, 0, -s * 0.395], m.antiqueBrass);
    if (s > 0) box(d, 0.010, 0.612, 0.026, [0.012, 0, -0.428], m.walnutBoiserie); // the strip that covers the join
    batchStatic(d);
    return p;
  });
  const setCabinet = (t) => { cabDoors[0].rotation.y = 1.9 * t; cabDoors[1].rotation.y = -1.9 * t; };

  // The requisition slate on its nail.
  const req = group(g, 'RequisitionSlate', [x0 + 0.045, 1.42, -3.02], Math.PI / 2);
  req.rotation.z = 0.03;
  box(req, 0.30, 0.40, 0.012, [0, 0, 0], m.darkWood);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.36), m.requisition);
  face.position.z = 0.0068;
  req.add(face);
  // Flanking wrought-iron floor torchere stands & leaning dusty frame (central corridor kept clear)
  for (const dx of [-0.95, 0.72]) {
    const tor = buildFloorTorchere(m, m.wroughtIron);
    tor.position.set(cx + dx, 0, -1.65);
    g.add(tor);
  }
  const leanFrame = buildCarvedFrame(m, 0.88, 1.18, { mirror: false, matBack: m.canvasBack });
  leanFrame.position.set(x1 - 0.16, 0.59, -1.78);
  leanFrame.rotation.set(0, -Math.PI / 2, -0.14);
  g.add(leanFrame);

  return { portraits, statue: st, cabinet: cab, cabinetDoors, setCabinet, cabinetShelf: [x0 + 0.17, 1.052, -6.40], requisition: req };
}

// =====================================================================================================================
// ZONE E: the Steward's Hearth (safe room)
// =====================================================================================================================
function buildSafeRoom(g, fg, room, doors, spec, m) {
  const [x0, , z0] = room.min, [x1, h, z1] = room.max;
  flat(g, m.hardwoodFloor, [x0, x1], [z0, z1], 0, true, 1.7);
  flat(g, m.agedOak, [x0, x1], [z0, z1], h, false, 1.5);
  wall(g, m.limewash, 'x', x0, z0, z1, h, 1);
  wall(g, m.limewash, 'x', x1, z0, z1, h, -1, [doors.portal_de]);
  wall(g, m.limewash, 'z', z0, x0, x1, h, 1, [doors.portal_ef]);
  wall(g, m.limewash, 'z', z1, x0, x1, h, -1);
  for (const z of [-1.75, -2.90, -4.05, -5.10]) box(g, x1 - x0, 0.17, 0.15, [(x0 + x1) / 2, h - 0.085, z], m.darkWood);
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) box(g, 0.20, h, 0.20, [x, h / 2, z], m.darkWood);
  const skirt = (axis, at, s, a, b) => (axis === 'x' ? box(g, 0.03, 0.16, b - a, [at + s * 0.015, 0.08, (a + b) / 2], m.darkWood) : box(g, b - a, 0.16, 0.03, [(a + b) / 2, 0.08, at + s * 0.015], m.darkWood));
  skirt('x', x0, 1, z0, z1); skirt('z', z1, -1, x0, x1); skirt('z', z0, 1, x0, doors.portal_ef.lo - 0.13); skirt('z', z0, 1, doors.portal_ef.hi + 0.13, x1);
  skirt('x', x1, -1, z0, doors.portal_de.lo - 0.13); skirt('x', x1, -1, doors.portal_de.hi + 0.13, z1);

  // Chimney breast and the iron brazier that stands in it.
  const hz = -3.30;
  for (const s of [-1, 1]) {
    box(g, 0.42, 1.55, 0.30, [x0 + 0.21, 0.775, hz + s * 0.78], m.carvedLimestone);
    beveledBox(g, 0.46, 0.10, 0.34, [x0 + 0.23, 0.05, hz + s * 0.78], m.carvedLimestone, null, 0.012);
    beveledBox(g, 0.47, 0.09, 0.35, [x0 + 0.235, 1.495, hz + s * 0.78], m.carvedLimestone, null, 0.010);
  }
  beveledBox(g, 0.50, 0.24, 1.98, [x0 + 0.25, 1.66, hz], m.carvedLimestone, null, 0.014);
  beveledBox(g, 0.56, 0.06, 2.10, [x0 + 0.28, 1.81, hz], m.darkWood, null, 0.012);
  box(g, 0.34, h - 1.84, 1.60, [x0 + 0.17, (h + 1.84) / 2, hz], m.limewash);
  box(g, 0.04, 1.54, 1.28, [x0 + 0.02, 0.77, hz], m.darkVoid);
  beveledBox(g, 1.15, 0.04, 1.86, [x0 + 0.575, 0.02, hz], m.cloisterStone, null, 0.009);
  const bx = -11.31, br = group(g, 'Brazier', [bx, 0.04, hz]);
  lathe(br, [[0.0, 0.40], [0.10, 0.405], [0.20, 0.44], [0.265, 0.52], [0.275, 0.56], [0.262, 0.56], [0.25, 0.525], [0.19, 0.465], [0.0, 0.445]], [0, 0, 0], m.wroughtIron, 32);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.270, 0.011, 8, 40), m.wroughtIron);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.56;
  br.add(rim);
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI * 2 / 3 + 0.4, c = Math.cos(a), s = Math.sin(a);
    const leg = new THREE.QuadraticBezierCurve3(new THREE.Vector3(c * 0.22, 0.46, s * 0.22), new THREE.Vector3(c * 0.15, 0.22, s * 0.15), new THREE.Vector3(c * 0.27, 0.01, s * 0.27));
    br.add(new THREE.Mesh(new THREE.TubeGeometry(leg, 12, 0.013, 8), m.wroughtIron));
  }
  const coal = new THREE.DodecahedronGeometry(0.05, 0);
  for (let k = 0; k < 26; k++) {
    const a = k * 2.4, r = 0.043 * Math.sqrt(k), c = new THREE.Mesh(coal, k % 4 ? m.emberBed : m.darkVoid);
    c.position.set(Math.cos(a) * r, 0.505 + 0.018 * ((k * 7) % 3), Math.sin(a) * r);
    c.rotation.set(k, k * 2, 0); c.scale.setScalar(0.75 + ((k * 13) % 5) * 0.1);
    br.add(c);
  }
  const cone = new THREE.ConeGeometry(0.5, 1, 10, 8);
  for (const [x, z, w, t, r] of [[-0.09, -0.05, 0.12, 0.26, 0.2], [0.03, 0.07, 0.15, 0.36, -0.3], [0.09, -0.07, 0.12, 0.28, 0.6], [-0.05, 0.11, 0.10, 0.22, 1.1], [0.0, -0.01, 0.17, 0.42, -0.8]]) {
    const f = new THREE.Mesh(cone, m.hearthFire);
    f.position.set(bx + x, 0.56 + t / 2, hz + z); f.scale.set(w, t, w); f.rotation.y = r;
    fg.add(f);
  }
  // Kettle on the mantel shelf, and the row of keys nobody has collected.
  lathe(g, [[0, 0], [0.075, 0], [0.095, 0.03], [0.09, 0.09], [0.05, 0.13], [0.03, 0.135], [0.03, 0.15], [0, 0.155]], [x0 + 0.24, 1.84, hz + 0.70], m.darkBronze);
  for (const [dz, k] of [[-0.70, 0.13], [-0.52, 0.10], [-0.36, 0.115]]) lathe(g, [[0, 0], [0.045, 0], [0.048, k * 0.8], [0.03, k], [0.035, k + 0.012], [0, k + 0.012]], [x0 + 0.24, 1.84, hz + dz], m.porcelain);
  const keys = group(g, 'KeyBoard', [x0 + 0.02, 1.62, -1.62], Math.PI / 2);
  beveledBox(keys, 0.62, 0.20, 0.022, [0, 0, 0], m.agedOak, null, 0.006);
  for (const sx of [-0.28, 0.28]) for (const sy of [-0.075, 0.075]) ball(keys, 0.0055, [1, 1, 0.6], [sx, sy, 0.012], m.antiqueBrass, undefined, 8);
  for (let k = 0; k < 7; k++) {
    const x = -0.26 + k * 0.087;
    cyl(keys, 0.003, 0.003, 0.03, [x, 0.03, 0.02], m.wroughtIron, [Math.PI / 2, 0, 0], 8);
    if (k === 2 || k === 5) continue; // two are missing
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0024, 8, 18), m.wroughtIron);
    ring.position.set(x, 0.014, 0.028); keys.add(ring);
    cyl(keys, 0.0026, 0.0026, 0.06, [x, -0.03, 0.028], m.wroughtIron, null, 8);
    box(keys, 0.014, 0.010, 0.003, [x + 0.006, -0.054, 0.028], m.wroughtIron);
  }

  // Desk against the south wall, with the ledger, its wax and a tallow lamp.
  const desk = group(g, 'LedgerDesk', [-9.60, 0, -1.40]);
  beveledBox(desk, 1.90, 0.045, 0.70, [0, 0.76, 0], m.agedOak, null, 0.010, 0.7);
  beveledBox(desk, 1.76, 0.12, 0.60, [0, 0.68, 0], m.darkWood, null, 0.006);
  // Two drawer fronts and brass bail pulls on the chair-facing (-Z) apron.
  for (const sx of [-0.46, 0.46]) {
    beveledBox(desk, 0.72, 0.088, 0.014, [sx, 0.68, -0.304], m.walnutBoiserie, null, 0.004, 0.4);
    for (const bx of [-0.04, 0.04]) ball(desk, 0.007, [1, 1, 0.7], [sx + bx, 0.68, -0.314], m.antiqueBrass, undefined, 8);
    const pull = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.004, 6, 16, Math.PI), m.antiqueBrass);
    pull.position.set(sx, 0.68, -0.316); pull.rotation.set(0.3, 0, Math.PI); desk.add(pull);
  }
  // Turned oak legs with antique brass sabots seated flush at y = 0.00.
  const legProfile = [[0, 0], [0.026, 0], [0.028, 0.06], [0.033, 0.18], [0.028, 0.30], [0.038, 0.40], [0.030, 0.50], [0.038, 0.62], [0.038, 0.74], [0, 0.74]];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const lx = sx * 0.86, lz = sz * 0.27;
    lathe(desk, legProfile, [lx, 0, lz], m.darkWood, 16);
    lathe(desk, [[0.025, 0], [0.029, 0], [0.030, 0.055], [0.027, 0.058]], [lx, 0, lz], m.antiqueBrass, 16);
    beveledBox(desk, 0.076, 0.125, 0.076, [lx, 0.678, lz], m.darkWood, null, 0.006);
  }
  const L = group(desk, 'SaveLedger', [-0.12, 0.7825, 0.02], Math.PI - 0.06);
  beveledBox(L, 0.564, 0.014, 0.384, [0, 0.007, 0], m.oxbloodLeather, null, 0.004);
  // Spine ridge with raised leather binding ribs along the centerfold.
  beveledBox(L, 0.032, 0.016, 0.388, [0, 0.008, 0], m.oxbloodLeather, null, 0.005);
  for (let i = -2; i <= 2; i++) beveledBox(L, 0.040, 0.008, 0.012, [0, 0.015, i * 0.068], m.oxbloodLeather, null, 0.002);
  // Brass corner protectors with domed rivets on all four outer corners + fore-edge clasp lips.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    beveledBox(L, 0.052, 0.017, 0.012, [sx * 0.258, 0.0085, sz * 0.188], m.antiqueBrass, null, 0.002);
    beveledBox(L, 0.012, 0.017, 0.052, [sx * 0.278, 0.0085, sz * 0.168], m.antiqueBrass, null, 0.002);
    beveledBox(L, 0.046, 0.005, 0.046, [sx * 0.259, 0.0155, sz * 0.169], m.antiqueBrass, null, 0.0015);
    ball(L, 0.0042, [1, 0.55, 1], [sx * 0.246, 0.0185, sz * 0.156], m.antiqueBrass, undefined, 8);
  }
  for (const sx of [-1, 1]) beveledBox(L, 0.010, 0.018, 0.046, [sx * 0.282, 0.010, 0], m.antiqueBrass, null, 0.002);
  for (const s of [-1, 1]) {
    const pages = new THREE.PlaneGeometry(0.262, 0.352, 12, 1);
    const pp = pages.attributes.position;
    for (let i = 0; i < pp.count; i++) { const u = (pp.getX(i) + 0.131) / 0.262, t = s > 0 ? u : 1 - u; pp.setZ(i, 0.018 + 0.016 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.8) - 0.006 * t); }
    pages.computeVertexNormals();
    const pg = new THREE.Mesh(pages, m.ledgerPage);
    pg.rotation.x = -Math.PI / 2; pg.position.set(s * 0.134, 0.004, 0);
    L.add(pg);
    beveledBox(L, 0.262, 0.012, 0.352, [s * 0.134, 0.013, 0], m.parchment, null, 0.002);
  }
  const seal = ball(L, 0.021, [1, 0.32, 1], [0.20, 0.033, 0.11], m.waxSeal);
  seal.visible = false;
  cyl(desk, 0.008, 0.008, 0.11, [0.30, 0.7905, 0.10], m.waxSeal, [Math.PI / 2, 0, 0.5], 12);
  cyl(desk, 0.014, 0.010, 0.05, [0.24, 0.7955, 0.20], m.antiqueBrass, [Math.PI / 2, 0, -0.4], 14);
  const [lx, ly, lz] = spec.zone_e_lights.desk_lamp.pos;
  lathe(g, [[0, 0], [0.075, 0], [0.08, 0.008], [0.05, 0.016], [0.018, 0.03], [0.018, 0.09], [0.05, 0.10], [0.056, 0.118], [0.05, 0.122], [0, 0.118]], [lx, 0.7825, lz], m.antiqueBrass);
  cyl(g, 0.019, 0.022, 0.095, [lx, 0.7825 + 0.165, lz], m.meltedBeeswax, null, 18);
  cyl(g, 0.0014, 0.0014, 0.014, [lx, ly - 0.018, lz], m.charredWick, null, 6);
  flame(fg, [lx, ly + 0.012, lz], m, 1.1);
  const chair = group(g, 'LadderChair', [-9.70, 0, -2.18], 0.2);
  beveledBox(chair, 0.44, 0.03, 0.40, [0, 0.45, 0], m.agedOak, null, 0.007);
  for (const sx of [-1, 1]) {
    box(chair, 0.038, 0.45, 0.038, [sx * 0.19, 0.225, 0.17], m.agedOak);
    box(chair, 0.038, 1.02, 0.038, [sx * 0.19, 0.51, -0.18], m.agedOak);
    ball(chair, 0.022, [1, 1.25, 1], [sx * 0.19, 1.045, -0.18], m.agedOak, undefined, 10);
  }
  for (const y of [0.62, 0.78, 0.94]) beveledBox(chair, 0.36, 0.06, 0.018, [0, y, -0.18], m.agedOak, null, 0.004);

  // The brass-bound iron travelling trunk by the door, grounded solidly on a beveled plinth.
  const trunk = group(g, 'ItemTrunk', [x1 - 0.36, 0, -1.84]);
  beveledBox(trunk, 0.60, 0.042, 1.04, [0, 0.021, 0], m.darkWood, null, 0.007, 0.8);
  beveledBox(trunk, 0.58, 0.34, 1.02, [0, 0.21, 0], m.agedOak, null, 0.010, 0.8);
  // Proper arched barrel lid extruded along Z (no overlapping/squashed cylinder rotations).
  const lidShape = new THREE.Shape();
  for (let i = 0; i <= 18; i++) { const a = (i / 18) * Math.PI, px = Math.cos(a) * 0.29, py = Math.sin(a) * 0.155; if (i) lidShape.lineTo(px, py); else lidShape.moveTo(px, py); }
  lidShape.closePath();
  const lidGeo = new THREE.ExtrudeGeometry(lidShape, { depth: 1.008, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 });
  lidGeo.translate(0, 0.38, -0.504); lidGeo.computeVertexNormals();
  trunk.add(new THREE.Mesh(projectBoxUV(lidGeo, 0.59, 0.17, 1.02, 0.8), m.agedOak));
  // Arched wrought-iron barrel bands with brass edge trim & domed rivet studs.
  const strapShape = new THREE.Shape();
  for (let i = 0; i <= 18; i++) { const a = (i / 18) * Math.PI; const px = Math.cos(a) * 0.304, py = Math.sin(a) * 0.168; if (i) strapShape.lineTo(px, py); else strapShape.moveTo(px, py); }
  for (let i = 18; i >= 0; i--) { const a = (i / 18) * Math.PI; strapShape.lineTo(Math.cos(a) * 0.288, Math.sin(a) * 0.153); }
  strapShape.closePath();
  const strapGeo = new THREE.ExtrudeGeometry(strapShape, { depth: 0.048, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 });
  strapGeo.translate(0, 0.38, -0.024); strapGeo.computeVertexNormals();
  for (const z of [-0.38, 0, 0.38]) {
    const sBand = new THREE.Mesh(projectBoxUV(strapGeo, 0.61, 0.17, 0.06, 0.9), m.wroughtIron);
    sBand.position.z = z; trunk.add(sBand);
    beveledBox(trunk, 0.60, 0.355, 0.052, [0, 0.205, z], m.wroughtIron, null, 0.004);
    for (const s of [-1, 1]) {
      for (const y of [0.10, 0.22, 0.34]) ball(trunk, 0.006, [0.55, 1, 1], [s * 0.302, y, z], m.antiqueBrass, undefined, 8);
      for (const t of [0.22, 0.50, 0.78]) { const a = (s > 0 ? t : 1 - t) * Math.PI; ball(trunk, 0.0055, [1, 1, 1], [Math.cos(a) * 0.306, 0.38 + Math.sin(a) * 0.170, z], m.antiqueBrass, undefined, 8); }
    }
    if (z !== 0) { // flank molded brass clasp buckles on the room-facing (-X) side
      beveledBox(trunk, 0.022, 0.072, 0.048, [-0.304, 0.375, z], m.antiqueBrass, null, 0.003);
      beveledBox(trunk, 0.012, 0.032, 0.028, [-0.315, 0.365, z], m.darkBronze, null, 0.002);
    }
  }
  // Center lock escutcheon, hinged brass clasp hasp, staple & heavy brass body banding.
  beveledBox(trunk, 0.024, 0.11, 0.095, [-0.300, 0.345, 0], m.antiqueBrass, null, 0.004);
  beveledBox(trunk, 0.018, 0.088, 0.044, [-0.312, 0.372, 0], m.antiqueBrass, [0, 0, -0.08], 0.003);
  box(trunk, 0.006, 0.022, 0.008, [-0.315, 0.328, 0], m.darkVoid);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0.06, 0.36]) {
    beveledBox(trunk, 0.056, 0.044, 0.056, [sx * 0.270, y, sz * 0.490], m.antiqueBrass, null, 0.003);
  }
  for (const sz of [-1, 1]) {
    beveledBox(trunk, 0.14, 0.04, 0.016, [0, 0.28, sz * 0.514], m.wroughtIron, null, 0.003);
    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.006, 6, 18, Math.PI), m.wroughtIron);
    bail.position.set(0, 0.265, sz * 0.526); bail.rotation.set(sz * 0.25, 0, Math.PI); trunk.add(bail);
  }
  // A settle to sit out the night on, grounded cleanly at y = 0, and a rug worn thin before the fire.
  const settle = group(g, 'Settle', [-11.05, 0, -5.22]);
  beveledBox(settle, 1.30, 0.05, 0.46, [0, 0.45, 0.04], m.agedOak, null, 0.009);
  beveledBox(settle, 1.24, 0.425, 0.40, [0, 0.2125, 0.03], m.darkWood, null, 0.006);
  beveledBox(settle, 1.30, 0.95, 0.04, [0, 0.95, -0.19], m.agedOak, null, 0.007);
  beveledBox(settle, 1.34, 0.05, 0.08, [0, 1.43, -0.19], m.darkWood, null, 0.009);
  for (const s of [-1, 1]) {
    beveledBox(settle, 0.048, 1.10, 0.48, [s * 0.64, 0.55, 0.02], m.agedOak, null, 0.007);
    beveledBox(settle, 0.068, 0.036, 0.51, [s * 0.64, 1.11, 0.02], m.darkWood, null, 0.008);
  }
  beveledBox(settle, 1.10, 0.072, 0.40, [0, 0.506, 0.05], m.oxbloodLeather, null, 0.016);
  flat(g, m.persianRug, [-10.95, -8.75], [-4.05, -2.55], 0.012, true, 2.2);
  const sTools = buildHearthTools(m, { withLogs: true });
  sTools.position.set(x0 + 0.56, 0, hz - 0.88);
  sTools.rotation.y = Math.PI / 2;
  g.add(sTools);
  const sBooks = buildBookStack(m, 4);
  sBooks.name = 'PH_Books_Safe';
  sBooks.userData.rooms = ['zone_e'];
  sBooks.position.set(-10.55, 0.542, -5.22);
  g.add(sBooks);
  const sCand = buildCandelabra(m, 3, 0.82);
  sCand.name = 'PH_Candleholders_Safe';
  sCand.userData.rooms = ['zone_e'];
  sCand.position.set(x0 + 0.25, 1.54, hz + 0.78);
  g.add(sCand);

  return { ledger: L, seal, trunk, keys, settle };
}

// =====================================================================================================================
// ZONE F: the Mason's Atelier
// =====================================================================================================================
export const SLATE = { pos: [-9.0, 1.20, -8.20], w: 0.92, h: 0.64 };
const SHELF_X = -13.22, SHELF_Y = [0.45, 0.95, 1.45, 1.95];
export const MOLD_POS = [SHELF_X + 0.02, SHELF_Y[2], -8.62];

function drawSlate(g, w, h) {
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineCap = 'round'; g.lineJoin = 'round';
  const line = (pts, width) => { g.lineWidth = width; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h))); g.stroke(); };
  // Four shelves, the third from the floor struck twice, and an arrow to it.
  for (const [i, y] of [0.80, 0.62, 0.44, 0.26].entries()) line([[0.07, y], [0.43, y + (i % 2 ? 0.006 : -0.004)]], i === 2 ? 11 : 6);
  line([[0.07, 0.86], [0.07, 0.18]], 6); line([[0.43, 0.86], [0.43, 0.18]], 6);
  line([[0.08, 0.465], [0.42, 0.458]], 7);
  line([[0.50, 0.60], [0.46, 0.50], [0.33, 0.40]], 8); line([[0.385, 0.375], [0.325, 0.395], [0.355, 0.455]], 8);
  // A leaping hare in a ring, and two arrows that pull it apart.
  const cx = 0.72 * w, cy = 0.45 * h;
  g.lineWidth = 7; g.beginPath(); g.arc(cx, cy, 0.225 * h, 0, Math.PI * 2); g.stroke();
  g.save(); g.translate(cx, cy); g.rotate(-0.22);
  const e = (x, y, rx, ry, a) => { g.beginPath(); g.ellipse(x * h, y * h, rx * h, ry * h, a, 0, Math.PI * 2); g.fill(); };
  e(0, 0.01, 0.10, 0.048, 0); e(0.115, -0.045, 0.038, 0.030, 0.2); e(0.075, -0.115, 0.014, 0.058, -0.5); e(0.105, -0.120, 0.013, 0.055, -0.25);
  e(-0.105, 0.045, 0.060, 0.018, 0.65); e(0.105, 0.065, 0.055, 0.013, 0.6); e(-0.115, -0.015, 0.018, 0.016, 0);
  g.restore();
  line([[0.72, 0.13], [0.72, 0.76]], 4);
  line([[0.66, 0.86], [0.53, 0.86]], 9); line([[0.565, 0.82], [0.525, 0.86], [0.565, 0.90]], 9);
  line([[0.78, 0.86], [0.91, 0.86]], 9); line([[0.875, 0.82], [0.915, 0.86], [0.875, 0.90]], 9);
}
export const makeSlateTexture = () => makeReliefTexture(920, 640, drawSlate);

/** A plaster hare's head and shoulders. `m`: the material. Origin at the base, facing +z, about 0.30 m tall. */
function hareBust(parent, m, s = 1) {
  const g = group(parent, 'PlasterHare');
  g.scale.setScalar(s);
  lathe(g, [[0, 0], [0.070, 0], [0.072, 0.012], [0.050, 0.022], [0.046, 0.034], [0, 0.034]], [0, 0, 0], m);
  ball(g, 0.075, [0.95, 1.05, 0.85], [0, 0.090, 0], m); ball(g, 0.050, [0.92, 1.0, 1.2], [0, 0.175, 0.018], m);
  ball(g, 0.027, [0.95, 0.85, 1.15], [0, 0.162, 0.068], m);
  for (const e of [-1, 1]) ball(g, 0.018, [0.75, 3.7, 0.48], [e * 0.022, 0.255, -0.012], m, [-0.22, 0, -e * 0.15]);
  return g;
}

/**
 * The cracked mould: two heavy plaster halves round a hare, held by two brass pins low on the rear left. `half` is the
 * side that comes away, `key` what is inside.
 */
function buildMold(parent, m) {
  const g = group(parent, 'CrackedHareMould', MOLD_POS, 1.35);
  const body = (side) => {
    const h = group(g, side < 0 ? 'NearHalf' : 'FarHalf');
    // Half of a rounded casing: a squashed sphere cut down the middle, with a flat inner face.
    const shell = new THREE.SphereGeometry(0.125, 30, 20, 0, Math.PI);
    shell.rotateY(side < 0 ? -Math.PI / 2 : Math.PI / 2);
    const mk = (geo, pos, scale, rot) => { const q = new THREE.Mesh(geo, m.plasterCast); q.position.set(...pos); q.scale.set(...scale); if (rot) q.rotation.set(...rot); h.add(q); return q; };
    const cut = new THREE.CircleGeometry(0.125, 30).rotateY(-side * Math.PI / 2);
    const rim = new THREE.TorusGeometry(0.1246, 0.0014, 6, 60).rotateY(Math.PI / 2);
    for (const [pos, scale, rot] of [ // haunches, head, ears
      [[side * 0.0016, 0.125, 0], [0.80, 1.0, 1.05]],
      [[side * 0.0016, 0.235, 0.045], [0.52, 0.62, 0.70]],
      [[side * 0.0016, 0.325, 0.005], [0.38, 0.62, 0.34], [-0.2, 0, 0]],
    ]) {
      mk(shell, pos, scale, rot);
      mk(cut, pos, scale, rot).material = m.plasterInner;
      if (side < 0) { const seam = mk(rim, [0, pos[1], pos[2]], scale, rot); seam.material = m.darkWood; } // the parting line, dirty from being handled
    }
    const foot = boxGeo(0.095, 0.034, 0.20); mk(foot, [side * 0.049, 0.017, 0], [1, 1, 1]);
    for (const [y, z] of [[0.045, 0.085], [0.21, -0.08]]) mk(boxGeo(0.018, 0.034, 0.028), [side * 0.012, y, z], [1, 1, 1]); // keying lugs
    return h;
  };
  const near = body(-1), far = body(1);
  // The hollow the hare left, dark, with a key in it.
  const hollow = ball(far, 0.066, [0.10, 0.95, 1.05], [0.0016, 0.125, 0], m.sawdust);
  hollow.renderOrder = 0;
  const key = group(g, 'MasonKeyInMould', [-0.004, 0.125, 0]);
  const iron = m.wroughtIron;
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0044, 10, 24), iron); bow.rotation.y = Math.PI / 2; bow.position.y = 0.045; key.add(bow);
  cyl(key, 0.0044, 0.0044, 0.09, [0, -0.018, 0], iron, null, 12);
  box(key, 0.005, 0.028, 0.024, [0, -0.046, 0.013], iron); box(key, 0.0056, 0.006, 0.010, [0, -0.046, 0.020], m.darkVoid);
  // Two soft brass pins on the rear left haunch.
  const pins = [[0.105, -0.108], [0.152, -0.104]].map(([y, z], i) => {
    const p = group(g, `Pin${i + 1}`, [-0.020, y, z], 0.18);
    cyl(p, 0.0034, 0.0034, 0.05, [0, 0, -0.012], m.antiqueBrass, [Math.PI / 2, 0, 0], 12);
    ball(p, 0.0085, [1, 1, 0.6], [0, 0, -0.038], m.antiqueBrass, undefined, 14);
    return p;
  });
  return { group: g, near, far, key, pins };
}

function buildAtelier(g, fg, room, doors, spec, m, sharedUniforms, garden) {
  const [x0, , z0] = room.min, [x1, h, z1] = room.max;
  flat(g, m.slabFloor, [x0, x1], [z0, z1], 0, true, 2.4);
  flat(g, m.agedOak, [x0, x1], [z0, z1], h, false, 1.5);
  wall(g, m.limewash, 'x', x0, z0, z1, h, 1);
  wall(g, m.limewash, 'x', x1, z0, z1, h, -1, [doors.portal_df]);
  wall(g, m.limewash, 'z', z0, x0, x1, h, 1, garden ? [doors.portal_fh] : []);
  wall(g, m.limewash, 'z', z1, x0, x1, h, -1, [doors.portal_ef]);
  for (const x of [-12.3, -10.5, -8.7]) {
    box(g, 0.20, 0.24, z1 - z0, [x, h - 0.12, (z0 + z1) / 2], m.darkWood);
    for (const [z, s] of [[z0, 1], [z1, -1]]) box(g, 0.12, 0.85, 0.12, [x, h - 0.55, z + s * 0.32], m.darkWood, [s * 0.78, 0, 0]);
  }
  for (const [x0_, x1_, z0_, z1_] of [[-12.6, -10.3, -10.55, -9.55], [-10.0, -8.4, -9.4, -7.2], [-13.0, -11.5, -7.7, -6.3]]) { // plaster dust and sawdust, trodden in
    const q = new THREE.CircleGeometry(0.5, 40), p = q.attributes.position;
    for (let i = 1; i < p.count; i++) { const a = Math.atan2(p.getY(i), p.getX(i)), k = 1 + 0.13 * Math.sin(a * 3 + x0_) + 0.08 * Math.sin(a * 7 + z0_); p.setXY(i, p.getX(i) * k, p.getY(i) * k); }
    const d = new THREE.Mesh(q, m.sawdust);
    d.rotation.x = -Math.PI / 2; d.position.set((x0_ + x1_) / 2, 0.004, (z0_ + z1_) / 2); d.scale.set(x1_ - x0_, z1_ - z0_, 1);
    g.add(d);
  }

  // Bench under the north wall, west of where the garden door comes in, with its lantern and the tools as they were put down.
  const bench = group(g, 'MasonsBench', [-12.24, 0, -11.0]);
  beveledBox(bench, 2.20, 0.10, 0.76, [0, 0.85, 0], m.agedOak, null, 0.014, 0.7);
  for (const sx of [-0.97, 0, 0.97]) for (const sz of [-0.28, 0.28]) {
    beveledBox(bench, 0.12, 0.80, 0.12, [sx, 0.40, sz], m.darkWood, null, 0.009);
    beveledBox(bench, 0.145, 0.045, 0.145, [sx, 0.0225, sz], m.darkWood, null, 0.006);
  }
  for (const sz of [-0.28, 0.28]) beveledBox(bench, 1.94, 0.08, 0.055, [0, 0.76, sz], m.darkWood, null, 0.006);
  beveledBox(bench, 2.0, 0.05, 0.55, [0, 0.22, 0], m.darkWood, null, 0.008);
  // Wooden front face vise with iron spindle screw and tommy bar on the west front edge.
  beveledBox(bench, 0.34, 0.14, 0.055, [-0.74, 0.81, 0.408], m.darkWood, null, 0.008);
  cyl(bench, 0.016, 0.016, 0.09, [-0.74, 0.81, 0.445], m.wroughtIron, [Math.PI / 2, 0, 0], 10);
  cyl(bench, 0.028, 0.028, 0.032, [-0.74, 0.81, 0.478], m.wroughtIron, [Math.PI / 2, 0, 0], 12);
  cyl(bench, 0.008, 0.008, 0.24, [-0.74, 0.81, 0.478], m.agedOak, [0, 0, 0.42], 10);
  const lamp = spec.zone_f_lights.bench_lantern.pos, s = 1.25;
  const lantern = buildLantern(m, sharedUniforms, true);
  lantern.scale.setScalar(s); lantern.position.set(lamp[0], lamp[1] - LANTERN_FLAME_Y * s, lamp[2]);
  g.add(lantern);
  // Forged octagonal chisels with turned oak handles, brass ferrules, and beveled flared blades resting flush on y = 0.900.
  const chiselHandle = [[0, 0], [0.009, 0], [0.011, 0.014], [0.014, 0.044], [0.0135, 0.072], [0.010, 0.092], [0.0085, 0.098], [0, 0.098]];
  [[-0.95, 0.10, 0.4], [-0.80, 0.14, 0.2], [-0.62, 0.08, -0.1], [0.36, 0.20, 0.9]].forEach(([x, z, r], i) => {
    const c = group(bench, 'Chisel', [x, 0.900, z], r);
    const bladeW = 0.015 + i * 0.004;
    const hMesh = lathe(c, chiselHandle, [0, 0.014, -0.11], m.agedOak, 14); hMesh.rotation.x = Math.PI / 2;
    cyl(c, 0.0098, 0.0102, 0.014, [0, 0.014, -0.014], m.antiqueBrass, [Math.PI / 2, 0, 0], 14);
    cyl(c, 0.0092, 0.0092, 0.008, [0, 0.014, -0.113], m.wroughtIron, [Math.PI / 2, 0, 0], 12);
    cyl(c, 0.0062, 0.0068, 0.125, [0, 0.014, 0.055], m.wroughtIron, [Math.PI / 2, 0, 0], 8);
    const ws = new THREE.Shape();
    ws.moveTo(-0.006, 0); ws.lineTo(0.006, 0); ws.lineTo(bladeW / 2, 0.036); ws.lineTo(-bladeW / 2, 0.036); ws.closePath();
    const wGeo = new THREE.ExtrudeGeometry(ws, { depth: 0.0038, bevelEnabled: true, bevelSize: 0.0014, bevelThickness: 0.0014, bevelSegments: 1 });
    wGeo.rotateX(Math.PI / 2); wGeo.translate(0, 0.0155, 0.112); wGeo.computeVertexNormals();
    c.add(new THREE.Mesh(projectBoxUV(wGeo, bladeW, 0.006, 0.04, 2.0), m.wroughtIron));
  });
  // Classical turned beechwood mason's round mallet resting solidly on y = 0.900 (handle butt angled onto slab).
  const mal = group(bench, 'Mallet', [0.10, 0.900, 0.02], 0.7);
  const malHead = lathe(mal, [[0, 0], [0.038, 0], [0.044, 0.012], [0.050, 0.042], [0.048, 0.088], [0.041, 0.118], [0.032, 0.132], [0, 0.136]], [0, 0.050, -0.068], m.agedOak, 22);
  malHead.rotation.x = Math.PI / 2;
  const malRing = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.0038, 6, 22), m.antiqueBrass);
  malRing.position.set(0, 0.050, 0.018); mal.add(malRing);
  const malStick = lathe(mal, [[0, 0], [0.013, 0], [0.015, 0.04], [0.013, 0.12], [0.016, 0.195], [0.012, 0.215], [0, 0.218]], [0, 0.048, 0.056], m.darkWood, 14);
  malStick.rotation.x = Math.PI / 2 + 0.148;
  hareBust(bench, m.plasterCast, 1.0).position.set(0.95, 0.90, -0.16);

  // Scattered limestone/marble chips around the shortened bench footprint (strictly west of portal_fh x = -11.0).
  const chipGeo = new THREE.DodecahedronGeometry(0.028, 0);
  const chipGeo2 = new THREE.OctahedronGeometry(0.022, 0);
  for (let i = 0; i < 34; i++) {
    const h1 = Math.sin(i * 12.9898 + 1.3) * 43758.5453, u1 = h1 - Math.floor(h1);
    const h2 = Math.sin(i * 78.233 + 4.1) * 24634.6345, u2 = h2 - Math.floor(h2);
    const h3 = Math.sin(i * 39.425 + 7.7) * 19381.231, u3 = h3 - Math.floor(h3);
    const nearBlock = i >= 24;
    const cx_ = nearBlock ? -12.35 + (u1 - 0.5) * 1.15 : -13.18 + u1 * 1.92; // max -11.26, clear of portal_fh
    const cz_ = nearBlock ? -6.72 + (u2 - 0.5) * 1.15 : -10.56 + u2 * 0.72;
    const sx = 0.65 + u3 * 1.15, sy = 0.26 + (1 - u3) * 0.34, sz = 0.60 + u1 * 0.95;
    const cm = new THREE.Mesh(i % 2 ? chipGeo : chipGeo2, i % 3 === 0 ? m.plasterCast : m.carvedLimestone);
    cm.scale.set(sx, sy, sz);
    cm.position.set(cx_, (i % 2 ? 0.028 : 0.022) * sy * 0.58, cz_);
    cm.rotation.set(u2 * 0.4, u3 * Math.PI * 2, u1 * 0.4);
    g.add(cm);
  }

  // Four plaster shelves along the west wall. The third holds the mould.
  for (const y of SHELF_Y) beveledBox(g, 0.40, 0.035, 2.50, [SHELF_X, y - 0.0175, -9.15], m.agedOak, null, 0.006, 0.7);
  for (const z of [-10.38, -9.15, -7.92]) beveledBox(g, 0.40, 2.05, 0.05, [SHELF_X, 1.025, z], m.darkWood, null, 0.006);
  const put = (y, z, r, make) => { const q = group(g, 'Cast', [SHELF_X, SHELF_Y[y], z], r); make(q); return q; };
  const pc = m.plasterCast;
  const head = (q) => { ball(q, 0.085, [0.82, 1.12, 0.95], [0, 0.20, 0], pc); ball(q, 0.035, [0.6, 0.9, 1], [0, 0.19, 0.075], pc); cyl(q, 0.045, 0.062, 0.12, [0, 0.07, -0.01], pc); box(q, 0.17, 0.025, 0.14, [0, 0.0125, 0], pc); };
  const slab = (w, t) => (q) => box(q, 0.05, t, w, [0, t / 2, 0], pc, [0, 0, 0.12]);
  const hand = (q) => { box(q, 0.07, 0.10, 0.035, [0, 0.05, 0], pc); for (let k = 0; k < 4; k++) cyl(q, 0.0075, 0.0085, 0.075 + (k % 3) * 0.008, [-0.026 + k * 0.0175, 0.135, 0], pc, null, 10); cyl(q, 0.008, 0.01, 0.06, [0.045, 0.075, 0.01], pc, [0, 0, -0.7], 10); };
  put(3, -10.0, 1.4, head); put(3, -9.6, 1.7, (q) => hareBust(q, pc, 0.85)); put(3, -8.7, 1.5, head); put(3, -8.25, 1.2, slab(0.30, 0.34));
  put(2, -10.05, 1.6, slab(0.32, 0.26)); put(2, -9.55, 1.5, hand); put(2, -8.18, 1.8, hand);
  put(1, -10.0, 1.5, (q) => hareBust(q, pc, 1.1)); put(1, -9.5, 1.3, head); put(1, -8.7, 1.6, head); put(1, -8.2, 1.5, (q) => hareBust(q, pc, 0.8));
  put(0, -9.8, 0, (q) => beveledBox(q, 0.30, 0.22, 0.44, [0, 0.11, 0], m.cloisterStone, null, 0.010)); put(0, -8.6, 0.1, (q) => beveledBox(q, 0.28, 0.16, 0.60, [0, 0.08, 0], m.cloisterStone, null, 0.010));
  const mold = buildMold(g, m);

  // The drafting trestle and the blackened slate propped on it, facing west.
  const tr = group(g, 'DraftingTrestle', [-9.0, 0, -8.20]);
  beveledBox(tr, 0.70, 0.045, 1.42, [0, 0.8375, 0], m.agedOak, null, 0.009, 0.7);
  for (const z of [-0.55, 0.55]) for (const sx of [-1, 1]) box(tr, 0.055, 0.86, 0.055, [sx * 0.19, 0.41, z], m.darkWood, [0, 0, sx * 0.20]);
  for (const z of [-0.55, 0.55]) box(tr, 0.52, 0.05, 0.04, [0, 0.40, z], m.darkWood);
  const slate = group(g, 'BlueprintSlate', SLATE.pos, -Math.PI / 2);
  beveledBox(slate, SLATE.w + 0.07, SLATE.h + 0.07, 0.022, [0, 0, -0.012], m.darkWood, null, 0.005);
  const sf = new THREE.Mesh(new THREE.PlaneGeometry(SLATE.w, SLATE.h), m.sootSlate);
  sf.position.z = 0.0006;
  slate.add(sf);
  for (const sx of [-1, 1]) box(tr, 0.34, 0.03, 0.03, [0.17, 0.98, sx * 0.30], m.darkWood, [0, 0, -0.75]);
  box(tr, 0.05, 0.03, 1.0, [-0.03, 0.873, 0], m.darkWood);

  // A block he never finished: a hare coming out of it on a classical turned limestone plinth (exact top y = 0.42).
  const block = group(g, 'UnfinishedBlock', [-12.35, 0, -6.72], 0.5);
  beveledBox(block, 0.62, 0.075, 0.62, [0, 0.0375, 0], m.carvedLimestone, null, 0.012);
  lathe(block, [[0, 0.072], [0.275, 0.072], [0.285, 0.095], [0.235, 0.13], [0.215, 0.16], [0.210, 0.28], [0.235, 0.315], [0.275, 0.345], [0.275, 0.365], [0, 0.365]], [0, 0, 0], m.carvedLimestone, 24);
  beveledBox(block, 0.56, 0.060, 0.56, [0, 0.39, 0], m.carvedLimestone, null, 0.010);
  beveledBox(block, 0.46, 0.52, 0.44, [0, 0.68, 0], m.carvedLimestone, null, 0.016);
  const emerging = hareBust(block, m.carvedLimestone, 1.75); emerging.position.set(0, 0.86, 0.03);
  for (const [x, z, w, hh, r] of [[-8.15, -6.35, 0.62, 0.42, 0.1], [-8.12, -6.42, 0.44, 0.30, 0.5]]) {
    beveledBox(g, w, hh, w * 0.82, [x, (w === 0.44 ? 0.42 : 0) + hh / 2, z], m.agedOak, [0, r, 0], 0.010, 0.8);
  }
  // Turned limestone drum plinth blank resting beside the east wall crates.
  lathe(g, [[0, 0], [0.24, 0], [0.24, 0.055], [0.195, 0.085], [0.185, 0.24], [0.22, 0.275], [0.22, 0.30], [0, 0.30]], [-8.05, 0, -6.95], m.cloisterStone, 20);

  // The clerestory light: a shuttered slot high in the west wall, and the crack in it.
  const moon = spec.zone_f_lights.moon_slit, slot = group(g, 'Clerestory', [x0, moon.pos[1], moon.pos[2]], Math.PI / 2);
  box(slot, 0.92, 1.24, 0.05, [0, 0, 0.005], m.darkWood);
  for (const e of [-1, 1]) { box(slot, 0.36, 1.06, 0.03, [e * 0.215, 0, 0.035], m.agedOak, null, 0.8); box(slot, 0.34, 0.05, 0.012, [e * 0.215, 0.3, 0.055], m.wroughtIron); box(slot, 0.34, 0.05, 0.012, [e * 0.215, -0.3, 0.055], m.wroughtIron); }
  beveledBox(slot, 1.06, 0.07, 0.16, [0, -0.66, 0.06], m.carvedLimestone, null, 0.012);
  const crack = new THREE.Shape([[-0.012, -0.46], [0.022, -0.40], [0.014, -0.18], [0.046, 0.02], [0.030, 0.22], [0.040, 0.46], [0.006, 0.42], [-0.010, 0.20], [-0.034, 0.03], [-0.020, -0.20]].map(([x, y]) => new THREE.Vector2(x, y)));
  const sky = new THREE.Mesh(new THREE.ShapeGeometry(crack), m.moonSky);
  sky.position.z = 0.0515;
  slot.add(sky);
  const aPot1 = buildTerracottaPot(m, 0.19, 0.36);
  aPot1.position.set(-12.55, 0, -6.18);
  g.add(aPot1);
  const aUrn = buildAntiqueUrn(m, m.carvedLimestone, 0.88, false);
  aUrn.name = 'PH_Vase_Atelier';
  aUrn.userData.rooms = ['zone_f'];
  aUrn.position.set(-8.05, 0.30, -6.95);
  g.add(aUrn);
  const aTor = buildFloorTorchere(m, m.wroughtIron);
  aTor.position.set(-8.12, 0, -8.55);
  g.add(aTor);

  return { mold, slate, slateFace: sf, block, bench, trestle: tr };
}

/** Everything in Wing 2 except its doors. Returns { rooms, flameGroup, d, e, f }. */
export function buildWing2(spec, m, sharedUniforms, { garden = false } = {}) { // `garden`: the glasshouse is there, and portal_fh with it
  const doors = Object.fromEntries(spec.portals.map((p) => [p.id, p]));
  const flameGroup = new THREE.Group();
  flameGroup.name = 'Wing2Flames';
  const root = new THREE.Group();
  root.name = 'Wing2';
  const out = { root, flameGroup };
  for (const [key, id, build] of [['d', 'zone_d', buildCloister], ['e', 'zone_e', buildSafeRoom], ['f', 'zone_f', buildAtelier]]) {
    const g = group(root, id), fg = group(flameGroup, `${id}Flames`);
    g.userData.rooms = fg.userData.rooms = [id];
    out[key] = build(g, fg, spec.rooms.find((r) => r.id === id), doors, spec, m, sharedUniforms, garden);
  }
  return out;
}

/** Writing drawn once into a small texture: the requisition slate and the ledger's pages. */
export function makeWritingTexture(w, h, ground, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = ground;
  g.fillRect(0, 0, w, h);
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace; // like every other albedo here: the shader linearises
  return t;
}
