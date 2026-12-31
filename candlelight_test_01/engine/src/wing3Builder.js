import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ball, beveledBox, box, chamferedFrameGeo, cyl, flame, flat, group, lathe, upright, wall } from './wing2Builder.js';
import { batchStatic } from './batch.js';
import { buildKentiaPalm } from './studyParlorBuilder.js';
import {
  buildAntiqueUrn, buildArmillarySphere, buildTerracottaPot,
  buildConsoleTable, buildCandelabra, buildBookStack,
} from './antiqueDressing.js';

/**
 * Wing 3 (bible 01 §2): the Clockwork Rotunda (zone_g), the Conservatory with its cistern (zone_h) and the Horologist's
 * Reliquary (zone_i), and the doors that lead to them. Geometry only: what things do is in wing3Puzzles.js.
 * Rooms, doorways and lights come from scene_spec.json.
 */
const PI = Math.PI;
const v3 = (...a) => new THREE.Vector3(...a);

function tube(parent, pts, r, mat, seg = 24, sides = 8, closed = false) {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => v3(...p)), closed), seg, r, sides, closed), mat);
  parent.add(m);
  return m;
}
function torus(parent, R, r, pos, mat, rot = [0, 0, 0], seg = 40, sides = 8) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, r, sides, seg), mat);
  m.position.set(...pos); m.rotation.set(...rot);
  parent.add(m);
  return m;
}
/** A toothed wheel with spokes, facing +z. */
export function gear(parent, R, teeth, thick, pos, mat, { spokes = 6, rim = 0.16, hole = 0.10 } = {}) {
  const s = new THREE.Shape(), pitch = (2 * PI) / teeth, tooth = Math.min(0.09 * R, (PI * R) / teeth * 0.95);
  for (let i = 0; i < teeth; i++) {
    for (const [k, r] of [[-0.27, R - tooth], [-0.15, R], [0.15, R], [0.27, R - tooth]]) {
      const a = (i + k) * pitch;
      if (i || k > -0.27) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  s.closePath();
  const inner = (R - tooth) * (1 - rim), hub = R * hole * 1.9;
  if (spokes) for (let i = 0; i < spokes; i++) {
    const w0 = 0.032 * R / hub, w1 = 0.032 * R / inner, a0 = (i / spokes) * 2 * PI, a1 = ((i + 1) / spokes) * 2 * PI, h = new THREE.Path();
    h.absarc(0, 0, inner, a0 + w1, a1 - w1, false);
    h.absarc(0, 0, hub, a1 - w0, a0 + w0, true);
    h.closePath();
    s.holes.push(h);
  }
  const bore = new THREE.Path();
  bore.absarc(0, 0, R * hole * 0.7, 0, 2 * PI, true);
  s.holes.push(bore);
  const geo = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: thick * 0.10, bevelThickness: thick * 0.10, bevelSegments: 1, curveSegments: 10 });
  geo.translate(0, 0, -thick / 2);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.6, uv.getY(i) * 1.6);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  parent.add(m);
  return m;
}
const BELL = [[0, 1.00], [0.10, 1.00], [0.22, 0.97], [0.31, 0.89], [0.345, 0.76], [0.37, 0.55], [0.42, 0.34], [0.52, 0.14], [0.62, 0.02], [0.60, 0], [0.55, 0.03], [0.46, 0.17], [0.37, 0.36], [0.32, 0.56], [0.29, 0.76], [0.24, 0.87], [0, 0.92]];
/** A bell hanging from its crown: origin at the crown, mouth `h` below. */
function bell(parent, h, pos, mat) {
  const g = group(parent, 'Bell', pos);
  lathe(g, BELL.map(([x, y]) => [x * h * 0.88, (y - 1) * h]), [0, 0, 0], mat, 36);
  for (const [y, r] of [[-0.90, 0.565], [-0.80, 0.50], [-0.22, 0.325]]) torus(g, r * h * 0.88, h * 0.010, [0, y * h, 0], mat, [PI / 2, 0, 0], 36, 6);
  torus(g, h * 0.07, h * 0.022, [0, h * 0.05, 0], mat, [0, 0, 0], 18, 6);
  return g;
}
/** A paving of ring sectors about `c`: `rings` = [r0, r1, count, which]. Returns one mesh per material. */
function paving(parent, c, rings, mats, y, gap = 0.008) {
  const parts = mats.map(() => []);
  rings.forEach(([r0, r1, n, pick], ri) => {
    for (let i = 0; i < n; i++) {
      const ga = gap / ((r0 + r1) / 2), a0 = ((i + (ri % 2) * 0.5) / n) * 2 * PI + ga, a1 = ((i + 1 + (ri % 2) * 0.5) / n) * 2 * PI - ga, seg = Math.max(2, Math.ceil((a1 - a0) * 6));
      const P = [], U = [], I = [], N = [], ox = (i * 0.37 + ri * 0.61) % 1, turn = (i * 7 + ri) % 4;
      for (let k = 0; k <= seg; k++) {
        const a = a0 + ((a1 - a0) * k) / seg;
        for (const r of [r0 + gap / 2, r1 - gap / 2]) {
          const x = Math.cos(a) * r, z = Math.sin(a) * r;
          P.push(c[0] + x, y, c[1] + z); N.push(0, 1, 0);
          U.push(...(turn % 2 ? [x / 2.2 + ox, z / 2.2] : [z / 2.2, x / 2.2 + ox]));
        }
        if (k < seg) { const j = k * 2; I.push(j, j + 2, j + 1, j + 1, j + 2, j + 3); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setIndex(I);
      parts[pick(i)].push(g);
    }
  });
  parts.forEach((p, i) => { if (p.length) parent.add(new THREE.Mesh(mergeGeometries(p), mats[i])); });
}

// =====================================================================================================================
// DOORS
// =====================================================================================================================
const ease = (t) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/** Two leaves hung on either side of a tall doorway. `way`: which side they swing to, +1 or -1 along the wall's thickness. */
function doubleDoor(m, portal, { way, swing = 1.72, face, name, frameMat = m.carvedLimestone, hallSide = 0 }) {
  const g = new THREE.Group();
  g.name = name; g.userData.rooms = portal.rooms;
  const W = portal.hi - portal.lo, H = portal.height;
  if (portal.axis === 'x') g.position.set(portal.wall, 0, portal.lo);
  else { g.position.set(portal.lo, 0, portal.wall); g.rotation.y = PI / 2; }
  // Local z runs along the wall, local x is its thickness (+x is -z in the world for a wall across z).
  const frame = group(g, 'Frame');
  for (const z of [0.015, W - 0.015]) box(frame, 0.26, H, 0.03, [0, H / 2, z], m.darkWood);
  box(frame, 0.26, 0.03, W, [0, H - 0.015, W / 2], m.darkWood);
  box(frame, 0.24, 0.012, W, [0, 0.005, W / 2], frameMat);
  for (const s of [-1, 1]) {
    if (s === hallSide) continue; // the hall has its own surround
    for (const z of [-0.10, W + 0.10]) box(frame, 0.08, H + 0.20, 0.20, [s * 0.155, (H + 0.20) / 2, z], frameMat);
    box(frame, 0.10, 0.22, W + 0.44, [s * 0.16, H + 0.13, W / 2], frameMat);
  }
  const leaf = group(g, 'Leaf'), w = W / 2 - 0.034, h = H - 0.045;
  const pivots = [0, 1].map((i) => {
    const p = group(leaf, 'Pivot', [way * 0.06, 0, i ? W - 0.032 : 0.032]);
    const l = group(p, 'HalfLeaf');
    const inner = group(l, 'Side', [0, 0.018, 0]);
    if (i) inner.scale.z = -1; // the far leaf is the mirror of the near one
    face(inner, w, h, i);
    batchStatic(l);
    l.userData.doorLeaf = portal.id;
    return p;
  });
  batchStatic(frame);
  return {
    group: g, frame, leaf, leaves: pivots.map((p) => p.children[0]), pivot: pivots[0],
    setOpen(t) { const a = ease(t) * swing * way; pivots[0].rotation.y = a; pivots[1].rotation.y = -a; },
    setRattle(d) { leaf.position.x = d; },
    setBolt() {},
  };
}

/** The hall's tall shuttered doors, seen from both sides, and the iron bar that holds them on the rotunda's. */
function hallDoors(m, portal) {
  const door = doubleDoor(m, portal, {
    way: 1, name: 'HallDoors', hallSide: -1,
    face(l, w, h) {
      upright(box(l, 0.09, h, w, [-0.03, h / 2, w / 2], m.agedOak, null, 0.45));
      for (const y of [0.65, 1.65, 2.65]) for (const s of [-1, 1]) upright(box(l, 0.03, 0.72, w - 0.24, [-0.03 + s * 0.055, y, w / 2], m.agedOak, null, 0.5));
      for (const y of [0.16, 1.16, 2.16, 3.05]) box(l, 0.012, 0.06, w * 0.86, [0.02, y, w * 0.43], m.wroughtIron);
      box(l, 0.05, 0.05, 0.07, [0.045, 1.32, w - 0.18], m.wroughtIron);
      box(l, 0.012, 0.16, 0.07, [0.074, 1.33, w - 0.18], m.wroughtIron);
    },
  });
  const W = portal.hi - portal.lo, bar = group(door.group, 'DropBar', [0.155, 1.33, 0]);
  box(bar, 0.055, 0.085, W + 0.34, [0, 0, W / 2], m.wroughtIron);
  for (const z of [W / 2 - 0.26, W / 2 + 0.26]) torus(bar, 0.045, 0.009, [0.034, -0.05, z], m.wroughtIron, [0, PI / 2, 0], 20, 6);
  for (const z of [-0.12, W + 0.12]) { box(door.frame, 0.05, 0.18, 0.06, [0.225, 1.31, z], m.wroughtIron); }
  door.bar = bar;
  // Lifted out of its cradles, then stood against the wall beside the door.
  door.setBolt = (t) => {
    const up = ease(t * 2), down = ease(t * 2 - 1);
    bar.position.set(0.155 + 0.10 * up - 0.03 * down, 1.33 + 0.16 * up - 1.315 * down, -0.62 * down);
    bar.rotation.x = -1.50 * down;
    bar.position.z = down * -0.60;
  };
  return door;
}

/** Iron and dirty glass between the rotunda and the conservatory. */
function glazedDoors(m, portal) {
  return doubleDoor(m, portal, {
    way: -1, name: 'GlazedDoors',
    face(l, w, h) {
      for (const z of [0.03, w - 0.03]) box(l, 0.045, h, 0.06, [0, h / 2, z], m.wroughtIron);
      for (const y of [0.04, 0.86, h - 0.04]) box(l, 0.045, 0.08, w, [0, y, w / 2], m.wroughtIron);
      box(l, 0.02, 0.76, w - 0.10, [0, 0.45, w / 2], m.wroughtIron);
      for (const s of [-1, 1]) torus(l, 0.20, 0.010, [s * 0.016, 0.45, w / 2], m.antiqueBrass, [0, PI / 2, 0], 28, 6);
      const y0 = 0.90, y1 = h - 0.08;
      for (let i = 1; i < 3; i++) box(l, 0.026, y1 - y0, 0.018, [0, (y0 + y1) / 2, 0.06 + (w - 0.12) * i / 3], m.wroughtIron);
      for (let i = 1; i < 5; i++) box(l, 0.026, 0.018, w - 0.10, [0, y0 + (y1 - y0) * i / 5, w / 2], m.wroughtIron);
      box(l, 0.006, y1 - y0, w - 0.10, [0, (y0 + y1) / 2, w / 2], m.moonlitGlass, null, 0.9);
      for (const s of [-1, 1]) { cyl(l, 0.007, 0.007, 0.12, [s * 0.06, 1.12, w - 0.06], m.antiqueBrass, [0, 0, 0], 10); for (const y of [1.06, 1.18]) cyl(l, 0.006, 0.006, 0.04, [s * 0.04, y, w - 0.06], m.antiqueBrass, [0, 0, PI / 2], 8); }
    },
  });
}

/** The relic door: bronze, with a socket in each leaf. `relics`: the wheel and the clapper, shown once they are set. */
function relicDoor(m, portal) {
  const W = portal.hi - portal.lo;
  const door = doubleDoor(m, portal, {
    way: 1, name: 'RelicDoor',
    face(l, w, h) {
      box(l, 0.07, h, w, [0, h / 2, w / 2], m.doorBronze, null, 0.7);
      for (const s of [-1, 1]) {
        for (const z of [0.05, w - 0.05]) box(l, 0.018, h - 0.06, 0.05, [s * 0.042, h / 2, z], m.antiqueBrass, null, 1);
        for (const y of [0.06, 0.95, 1.72, h - 0.06]) box(l, 0.018, 0.05, w - 0.06, [s * 0.042, y, w / 2], m.antiqueBrass, null, 1);
        for (const y of [0.50, 2.12]) { torus(l, 0.17, 0.012, [s * 0.042, y, w / 2], m.antiqueBrass, [0, PI / 2, 0], 32, 6); torus(l, 0.10, 0.008, [s * 0.042, y, w / 2], m.antiqueBrass, [0, PI / 2, 0], 24, 6); }
      }
      cyl(l, 0.165, 0.165, 0.012, [-0.044, 1.335, w / 2], m.antiqueBrass, [0, 0, PI / 2], 36);
      cyl(l, 0.140, 0.140, 0.014, [-0.045, 1.335, w / 2], m.darkVoid, [0, 0, PI / 2], 36);
    },
  });
  const socket = (z) => { const s = group(door.leaves[z < W / 2 ? 0 : 1], 'Socket', [-0.056, 1.353, z < W / 2 ? W / 4 - 0.017 : -(W / 4 - 0.017)]); s.rotation.y = -PI / 2; return s; };
  door.wheel = buildEscapementWheel(m); door.clapper = buildClapper(m);
  door.wheel.scale.setScalar(1.35);
  const a = socket(W / 4), b = socket(W * 3 / 4);
  a.add(door.wheel); b.add(door.clapper);
  door.clapper.position.y = 0.10;
  door.wheel.visible = door.clapper.visible = false;
  return door;
}

/** The bay of the study's north bookcase that is also a door. It hangs on its east edge and comes out into the study. */
function bookcaseDoor(m, portal, bay) {
  const g = new THREE.Group();
  g.name = 'BookcaseDoor'; g.userData.rooms = portal.rooms;
  const hinge = [9.46, 0, -11.04], leaf = group(g, 'Pivot', hinge), swing = group(leaf, 'Leaf');
  bay.position.x -= hinge[0]; bay.position.z -= hinge[2];
  swing.add(bay);
  // Its back, which only the reliquary sees.
  // It has to lie past the middle of the wall (z -11.52), or it takes the study's light and stays black; so it fits inside the opening.
  const cx = 8.82 - hinge[0], back = -0.51;
  for (let i = 0; i < 5; i++) upright(box(swing, 0.184, 2.19, 0.158, [cx - 0.376 + i * 0.188, 1.115, back + 0.069], m.agedOak, null, 0.8));
  for (const y of [0.26, 1.12, 1.98]) box(swing, 0.93, 0.11, 0.03, [cx, y, back - 0.022], m.darkWood);
  box(swing, 1.02, 0.10, 0.04, [cx, 1.12, back - 0.024], m.darkWood, [0, 0, 1.07]);
  for (const y of [0.26, 1.98]) box(swing, 0.46, 0.05, 0.012, [cx + 0.23, y, back - 0.044], m.wroughtIron);
  const frame = group(g, 'Frame'), mid = (portal.lo + portal.hi) / 2, W = portal.hi - portal.lo, H = portal.height;
  for (const x of [portal.lo + 0.012, portal.hi - 0.012]) box(frame, 0.024, H, 0.24, [x, H / 2, portal.wall], m.darkWood);
  box(frame, W, 0.024, 0.24, [mid, H - 0.012, portal.wall], m.darkWood);
  box(frame, W, 0.010, 0.24, [mid, 0.004, portal.wall], m.darkWood);
  for (const x of [portal.lo - 0.09, portal.hi + 0.09]) box(frame, 0.18, H + 0.16, 0.08, [x, (H + 0.16) / 2, portal.wall - 0.155], m.carvedLimestone);
  box(frame, W + 0.40, 0.20, 0.10, [mid, H + 0.12, portal.wall - 0.16], m.carvedLimestone);
  batchStatic(frame);
  batchStatic(swing);
  swing.userData.doorLeaf = portal.id;
  return {
    group: g, frame, pivot: leaf, leaf: swing, leaves: [swing],
    setOpen(t) { leaf.rotation.y = -ease(t) * 1.56; },
    setRattle() {}, setBolt() {},
  };
}

export function buildWing3Doors(spec, m, { secretBay }) {
  const p = Object.fromEntries(spec.portals.map((q) => [q.id, q]));
  return new Map([
    ['portal_ag', hallDoors(m, p.portal_ag)], ['portal_gh', glazedDoors(m, p.portal_gh)],
    ['portal_gi', relicDoor(m, p.portal_gi)], ['portal_bi', bookcaseDoor(m, p.portal_bi, secretBay)],
  ]);
}

// =====================================================================================================================
// RELICS AND TOOLS (item models too: origin at what the hand would hold)
// =====================================================================================================================
export function buildEscapementWheel(m) {
  const g = new THREE.Group();
  g.name = 'EscapementWheel';
  const s = new THREE.Shape(), n = 24, R = 0.075; // raked club teeth
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * PI, d = (2 * PI) / n;
    const pt = (k, r) => [Math.cos(a + d * k) * r, Math.sin(a + d * k) * r];
    if (i) s.lineTo(...pt(0, R * 0.84)); else s.moveTo(...pt(0, R * 0.84));
    s.lineTo(...pt(0.62, R)); s.lineTo(...pt(0.74, R * 0.99)); s.lineTo(...pt(0.70, R * 0.84));
  }
  s.closePath();
  const hole = new THREE.Path(); hole.absarc(0, 0, R * 0.70, 0, 2 * PI, true); s.holes.push(hole);
  const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: false }), m.antiqueBrass);
  rim.position.z = -0.003;
  g.add(rim);
  // The web is a running hare: her body the spokes, her ears and feet reaching the rim.
  ball(g, 0.020, [1.55, 0.72, 0.16], [0.002, 0, 0], m.antiqueBrass, [0, 0, 0.12], 18);
  ball(g, 0.011, [1.15, 0.85, 0.26], [0.032, 0.014, 0], m.antiqueBrass, [0, 0, 0.3], 14);
  for (const [a, b, r] of [[[0.036, 0.020, 0], [0.014, 0.050, 0], 0.0032], [[0.030, 0.021, 0], [0.000, 0.052, 0], 0.0030], [[0.024, -0.004, 0], [0.051, -0.012, 0], 0.0032], [[0.020, -0.008, 0], [0.043, -0.030, 0], 0.0030], [[-0.024, -0.004, 0], [-0.052, -0.008, 0], 0.0040], [[-0.020, -0.008, 0], [-0.044, -0.030, 0], 0.0036]]) tube(g, [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.003, 0], b], r, m.antiqueBrass, 8, 6);
  cyl(g, 0.007, 0.007, 0.016, [0, 0, 0], m.gunSteel, [PI / 2, 0, 0], 16);
  return g;
}
export function buildClapper(m) {
  const g = new THREE.Group();
  g.name = 'ChimeClapper';
  torus(g, 0.013, 0.0038, [0, 0, 0], m.darkBronze, [0, 0, 0], 20, 7);
  cyl(g, 0.0055, 0.0085, 0.13, [0, -0.077, 0], m.silverBronze, null, 14);
  ball(g, 0.027, [1, 1.18, 1], [0, -0.160, 0], m.ormoluGold, undefined, 22);
  cyl(g, 0.007, 0.009, 0.030, [0, -0.200, 0], m.silverBronze, null, 14);
  torus(g, 0.0105, 0.003, [0, -0.128, 0], m.antiqueBrass, [PI / 2, 0, 0], 20, 6);
  return g;
}
export function buildCrank(m) {
  const g = new THREE.Group();
  g.name = 'WinchCrank';
  cyl(g, 0.013, 0.013, 0.09, [0, 0, 0.045], m.wroughtIron, [PI / 2, 0, 0], 4); // the square end that goes in the winch
  box(g, 0.036, 0.30, 0.016, [0, 0.135, 0], m.wroughtIron);
  ball(g, 0.024, [1, 1, 0.55], [0, 0, 0], m.wroughtIron, undefined, 14);
  cyl(g, 0.009, 0.009, 0.14, [0, 0.27, -0.07], m.wroughtIron, [PI / 2, 0, 0], 10);
  cyl(g, 0.017, 0.020, 0.11, [0, 0.27, -0.082], m.agedOak, [PI / 2, 0, 0], 16);
  return g;
}
export function buildPrism(m) {
  const g = new THREE.Group();
  g.name = 'CrystalPrism';
  const drop = new THREE.LatheGeometry([[0, -0.062], [0.018, -0.040], [0.030, -0.012], [0.026, 0.014], [0.012, 0.036], [0, 0.044]].map(([x, y]) => new THREE.Vector2(x, y)), 8).toNonIndexed();
  drop.computeVertexNormals(); // flat facets
  g.add(new THREE.Mesh(drop, m.cutCrystal));
  torus(g, 0.007, 0.0018, [0, 0.050, 0], m.antiqueBrass, [0, 0, 0], 16, 6);
  cyl(g, 0.006, 0.010, 0.010, [0, 0.042, 0], m.antiqueBrass, null, 12);
  return g;
}
export function buildSignetKey(m) {
  const g = new THREE.Group();
  g.name = 'HareSignetKey';
  cyl(g, 0.0065, 0.0065, 0.115, [0, -0.010, 0], m.ormoluGold, null, 14);
  for (const y of [0.040, 0.028, -0.052]) torus(g, 0.0082, 0.0022, [0, y, 0], m.ormoluGold, [PI / 2, 0, 0], 16, 6);
  for (const [x, y, w, h] of [[0.013, -0.060, 0.022, 0.009], [0.011, -0.046, 0.018, 0.006], [0.023, -0.053, 0.005, 0.021]]) box(g, w, h, 0.006, [x, y, 0], m.ormoluGold);
  // The bow: a signet with a hare lying in it, ears back.
  torus(g, 0.026, 0.0052, [0, 0.072, 0], m.ormoluGold, [0, 0, 0], 32, 9);
  cyl(g, 0.024, 0.024, 0.005, [0, 0.072, 0], m.ormoluGold, [PI / 2, 0, 0], 30);
  for (const s of [-1, 1]) {
    ball(g, 0.010, [1.35, 0.78, 0.4], [-0.002, 0.068, s * 0.004], m.ormoluGold, [0, 0, 0.2], 14);
    ball(g, 0.0056, [1.1, 0.9, 0.6], [0.011, 0.077, s * 0.004], m.ormoluGold, undefined, 12);
    for (const k of [0, 1]) ball(g, 0.0034, [2.7, 0.7, 0.6], [0.001 - k * 0.001, 0.0845 - k * 0.003, s * 0.0035], m.ormoluGold, [0, 0, -0.2], 10);
  }
  return g;
}

// =====================================================================================================================
// ZONE G: the Clockwork & Bell Rotunda
// =====================================================================================================================
export const WINCH = { x: -1.80, y: 1.10, z: -17.40, weightTop: 3.35, weightDown: 0.72, weightX: -0.62, weightZ: -17.32 };

function brazier(g, fg, { pos: [x, y, z], power }, m) {
  const b = group(g, 'Brazier', [x, 0, z]);
  lathe(b, [[0.10, 0.62], [0.24, 0.66], [0.31, 0.76], [0.33, 0.86], [0.345, 0.87], [0.345, 0.89], [0.31, 0.885], [0.28, 0.79], [0.18, 0.72], [0, 0.71]], [0, 0, 0], m.wroughtIron, 28);
  for (let i = 0; i < 3; i++) { const a = i * 2 * PI / 3 + 0.4; tube(b, [[Math.cos(a) * 0.20, 0.66, Math.sin(a) * 0.20], [Math.cos(a) * 0.13, 0.36, Math.sin(a) * 0.13], [Math.cos(a) * 0.30, 0.03, Math.sin(a) * 0.30], [Math.cos(a) * 0.36, 0.02, Math.sin(a) * 0.36]], 0.016, m.wroughtIron, 14, 7); }
  torus(b, 0.15, 0.010, [0, 0.36, 0], m.wroughtIron, [PI / 2, 0, 0], 28, 6);
  const coals = group(b, 'Coals');
  for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.26 * Math.sqrt(i / 26); ball(coals, 0.045 + (i % 4) * 0.007, [1, 0.72, 0.9], [Math.cos(a) * r, 0.80 + 0.04 * (1 - r / 0.26), Math.sin(a) * r], power > 0 && i % 3 ? m.emberBed : m.darkVoid, [i, i * 2, 0], 5); }
  if (power > 0) for (const [dx, dz, s] of [[0, 0, 2.4], [0.11, 0.05, 1.8], [-0.10, 0.07, 2.0], [0.03, -0.13, 1.6], [-0.15, -0.06, 1.4], [0.06, 0.15, 1.7], [0.16, -0.05, 1.5]]) flame(fg, [x + dx, y - 0.02 + s * 0.012, z + dz], m, s);
}

function buildRotunda(g, fg, room, doors, spec, m) {
  const [x0, , z0] = room.min, [x1, apex, z1] = room.max, h = room.wall_height, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, R = 2.1;
  flat(g, m.slabFloor, [x0, x1], [z0, z1], 0, true, 2.4);
  // Rings of dark and pale stone about the middle, numbered like a dial by twelve brass lozenges.
  paving(g, [cx, cz], [[0.36, 0.95, 12, (i) => i % 2], [0.95, 1.55, 24, (i) => (i + 1) % 2], [1.55, 2.02, 24, () => 0], [2.02, 2.32, 12, () => 1], [2.32, 3.10, 36, (i) => (i % 3 ? 0 : 1)]], [m.paleSlab, m.basaltSlab], 0.004);
  const boss = new THREE.Mesh(new THREE.CircleGeometry(0.34, 40).rotateX(-PI / 2), m.antiqueBrass); boss.position.set(cx, 0.005, cz); g.add(boss);
  for (let i = 0; i < 12; i++) { const a = i * PI / 6; const q = new THREE.Mesh(new THREE.CircleGeometry(i % 3 ? 0.05 : 0.08, 4).rotateX(-PI / 2), m.antiqueBrass); q.position.set(cx + Math.cos(a) * 2.17, 0.0065, cz + Math.sin(a) * 2.17); q.rotation.y = -a; g.add(q); }

  wall(g, m.cloisterStone, 'x', x0, z0, z1, h, 1, [doors.portal_gh]);
  wall(g, m.cloisterStone, 'x', x1, z0, z1, h, -1, [doors.portal_gi]);
  wall(g, m.cloisterStone, 'z', z0, x0, x1, h, 1);
  wall(g, m.cloisterStone, 'z', z1, x0, x1, h, -1, [doors.portal_dg, doors.portal_ag]);

  // The ceiling: flat, with a round hole in the middle for the cupola.
  const lid = new THREE.Shape([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector2(x, z)));
  const eye = new THREE.Path(); eye.absarc(cx, cz, R, 0, 2 * PI, true); lid.holes.push(eye);
  const lg = new THREE.ShapeGeometry(lid, 40).rotateX(PI / 2), uv = lg.attributes.uv; // rotateX sends the shape's y to world z, face down
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.4, uv.getY(i) / 2.4);
  const ceiling = new THREE.Mesh(lg, m.limewash); ceiling.position.y = h; g.add(ceiling);
  const dome = [[R, 0], [R, 0.55]]; for (let i = 1; i <= 10; i++) { const a = i / 10 * PI / 2; dome.push([Math.cos(a) * R, 0.55 + Math.sin(a) * (apex - h - 0.55)]); }
  const dg = new THREE.LatheGeometry(dome.map(([x, y]) => new THREE.Vector2(Math.max(0.001, x), y)), 48), du = dg.attributes.uv;
  for (let i = 0; i < du.count; i++) du.setXY(i, du.getX(i) * 6, du.getY(i) * 1.6);
  dg.scale(1, 1, 1); { const idx = dg.index; for (let i = 0; i < idx.count; i += 3) { const t = idx.getX(i); idx.setX(i, idx.getX(i + 1)); idx.setX(i + 1, t); } dg.computeVertexNormals(); } // seen from inside
  const cup = new THREE.Mesh(dg, m.limewash); cup.position.set(cx, h, cz); g.add(cup);
  for (const [r, y, t] of [[R - 0.02, h + 0.02, 0.09], [R - 0.05, h + 0.55, 0.055]]) torus(g, r, t, [cx, y, cz], m.carvedLimestone, [PI / 2, 0, 0], 56, 8);
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) * PI / 4, pts = []; for (let k = 0; k <= 8; k++) { const b = k / 8 * PI / 2 * 0.94; pts.push([cx + Math.cos(a) * Math.cos(b) * (R - 0.04), h + 0.55 + Math.sin(b) * (apex - h - 0.60), cz + Math.sin(a) * Math.cos(b) * (R - 0.04)]); } tube(g, pts, 0.05, m.carvedLimestone, 14, 6); }

  // Four piers carry it, with arches between them and to the walls.
  const px = 2.55, pz = 2.20;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = cx + sx * px, z = cz + sz * pz;
    box(g, 0.44, h, 0.44, [x, h / 2, z], m.cloisterStone);
    for (const [y, s, hh] of [[0.16, 0.62, 0.32], [0.37, 0.54, 0.10], [3.30, 0.56, 0.14], [3.42, 0.62, 0.10]]) box(g, s, hh, s, [x, y, z], m.carvedLimestone);
  }
  const arch = (a, b, y0, rise) => { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push([a[0] + (b[0] - a[0]) * t, y0 + Math.sin(t * PI) * rise, a[1] + (b[1] - a[1]) * t]); } tube(g, pts, 0.15, m.cloisterStone, 22, 4); };
  for (const s of [-1, 1]) {
    arch([cx - px, cz + s * pz], [cx + px, cz + s * pz], 3.5, 1.45); arch([cx + s * px, cz - pz], [cx + s * px, cz + pz], 3.5, 1.45);
    for (const t of [-1, 1]) {
      const wx = s < 0 ? x0 : x1, wz = t < 0 ? z0 : z1;
      arch([cx + s * px, cz + t * pz], [wx, cz + t * pz], 3.5, 1.05); arch([cx + s * px, cz + t * pz], [cx + s * px, wz], 3.5, 0.75);
      // Carved limestone wall corbels receiving the side arches cleanly.
      beveledBox(g, 0.24, 0.22, 0.34, [wx - s * 0.12, 3.41, cz + t * pz], m.carvedLimestone, null, 0.014);
      beveledBox(g, 0.16, 0.22, 0.24, [wx - s * 0.08, 3.19, cz + t * pz], m.carvedLimestone, null, 0.012);
      beveledBox(g, 0.34, 0.22, 0.24, [cx + s * px, 3.41, wz - t * 0.12], m.carvedLimestone, null, 0.014);
      beveledBox(g, 0.24, 0.22, 0.16, [cx + s * px, 3.19, wz - t * 0.08], m.carvedLimestone, null, 0.012);
    }
  }
  for (const [a, b, z] of [[x0, x1, z0 + 0.06], [x0, doors.portal_dg.lo - 0.22, z1 - 0.06], [doors.portal_dg.hi + 0.22, doors.portal_ag.lo - 0.24, z1 - 0.06], [doors.portal_ag.hi + 0.24, x1, z1 - 0.06]]) beveledBox(g, b - a, 0.22, 0.12, [(a + b) / 2, 0.11, z], m.carvedLimestone, null, 0.012);
  for (const [z] of [[z0 + 0.10], [z1 - 0.10]]) box(g, x1 - x0, 0.20, 0.20, [cx, h - 0.10, z], m.carvedLimestone);
  for (const x of [x0 + 0.10, x1 - 0.10]) box(g, 0.20, 0.20, z1 - z0, [x, h - 0.10, cz], m.carvedLimestone);

  // The great bell in the cupola, on an oak cross, with its rope cut short.
  box(g, 2 * R - 0.1, 0.20, 0.20, [cx, 6.35, cz], m.darkWood); box(g, 0.18, 0.18, 2 * R - 0.1, [cx, 6.17, cz], m.darkWood);
  const great = bell(g, 0.92, [cx, 6.02, cz], m.darkBronze); great.name = 'GreatBell';
  cyl(g, 0.014, 0.014, 1.5, [cx + 0.02, 4.35, cz], m.canvasBack, [0.02, 0, 0.02], 8);

  // The movement: a beveled iron frame against the north wall, ornate spoked wheels, escapement cradle, pendulum & winch.
  const fz = z0 + 0.36, mv = group(g, 'Movement', [WINCH.x, 0, fz]);
  for (const x of [-1.30, 1.30]) for (const z of [-0.20, 0.20]) {
    beveledBox(mv, 0.09, 3.0, 0.09, [x, 1.5, z], m.wroughtIron, null, 0.008);
    beveledBox(mv, 0.17, 0.075, 0.17, [x, 0.0375, z], m.wroughtIron, null, 0.009);
  }
  for (const y of [0.10, 1.62, 2.96]) for (const z of [-0.20, 0.20]) beveledBox(mv, 2.70, 0.09, 0.075, [0, y, z], m.wroughtIron, null, 0.007);
  for (const x of [-1.30, 1.30]) for (const y of [0.10, 1.62, 2.96]) beveledBox(mv, 0.075, 0.09, 0.42, [x, y, 0], m.wroughtIron, null, 0.007);
  // Corner iron gusset brackets & antique brass fastener studs.
  for (const x of [-1.30, 1.30]) {
    const sx = x < 0 ? 1 : -1;
    for (const y of [0.10, 1.62, 2.96]) {
      ball(mv, 0.014, [1, 1, 0.6], [x, y, 0.242], m.antiqueBrass, undefined, 8);
      if (y > 0.5) beveledBox(mv, 0.22, 0.045, 0.045, [x + sx * 0.11, y - 0.11, 0.20], m.wroughtIron, [0, 0, sx * PI / 4], 0.004);
    }
    lathe(mv, [[0, 0], [0.072, 0], [0.072, 0.025], [0.042, 0.055], [0.068, 0.11], [0.052, 0.17], [0.018, 0.215], [0, 0.24]], [x, 3.005, 0.20], m.antiqueBrass, 18);
  }
  // Beveled escapement cradle bridging top rail above the great wheel with anchor pallet arms & brass pivots.
  beveledBox(mv, 0.72, 0.065, 0.26, [-0.30, 3.035, 0.06], m.wroughtIron, null, 0.008);
  for (const sx of [-1, 1]) {
    beveledBox(mv, 0.055, 0.24, 0.16, [-0.30 + sx * 0.28, 3.12, 0.06], m.antiqueBrass, null, 0.007);
    ball(mv, 0.020, [1, 1.3, 1], [-0.30 + sx * 0.28, 3.26, 0.06], m.antiqueBrass, undefined, 10);
  }
  beveledBox(mv, 0.64, 0.052, 0.09, [-0.30, 3.16, 0.06], m.antiqueBrass, null, 0.006);
  cyl(mv, 0.036, 0.036, 0.14, [-0.30, 3.04, 0.06], m.antiqueBrass, [PI / 2, 0, 0], 18);
  tube(mv, [[-0.64, 2.74, 0.02], [-0.52, 2.94, 0.03], [-0.30, 3.04, 0.04], [-0.08, 2.94, 0.03], [0.04, 2.74, 0.02]], 0.018, m.antiqueBrass, 18, 8);
  // Horizontal crutch arm linking escapement arbor to motionless pendulum suspension bracket in the right-hand bay.
  beveledBox(mv, 1.12, 0.032, 0.042, [0.24, 3.04, -0.10], m.wroughtIron, null, 0.004);
  beveledBox(mv, 0.14, 0.12, 0.12, [0.78, 3.04, -0.10], m.antiqueBrass, null, 0.008);
  // Turned brass lenticular pendulum bob suspended straight down at rest (behind wheels, bob gleaming in right bay).
  cyl(mv, 0.010, 0.010, 2.40, [0.78, 1.82, -0.10], m.gunSteel, null, 10);
  cyl(mv, 0.010, 0.010, 0.12, [0.78, 0.68, -0.04], m.gunSteel, [PI / 2, 0, 0], 10);
  const bob = lathe(mv, [[0, -0.065], [0.08, -0.060], [0.155, -0.042], [0.195, -0.018], [0.205, 0], [0.195, 0.018], [0.155, 0.042], [0.08, 0.060], [0, 0.065]], [0.78, 0.68, 0.02], m.antiqueBrass, 32);
  bob.rotation.x = PI / 2;
  torus(mv, 0.205, 0.009, [0.78, 0.68, 0.02], m.darkBronze, [0, 0, 0], 36, 7);
  lathe(mv, [[0, 0], [0.032, 0], [0.024, 0.035], [0.030, 0.055], [0.012, 0.08], [0, 0.09]], [0.78, 0.485, 0.02], m.antiqueBrass, 14).rotation.z = PI;

  const wheels = group(g, 'Wheels', [WINCH.x, 0, fz]);
  const spin = [];
  const train = [[-0.52, 2.10, 0.74, 60, 1, m.antiqueBrass], [0.42, 1.76, 0.33, 27, -60 / 27, m.antiqueBrass], [0.86, 2.36, 0.46, 38, 60 / 38, m.darkBronze], [-0.10, 0.92, 0.46, 38, -60 / 38, m.darkBronze]];
  train.forEach(([x, y, r, n, k, mat], i) => { // each on an arbor through the frame with turned hub & chapter ring
    const w = group(wheels, `Wheel${i}`, [x, y, (i % 2) * 0.07]);
    gear(w, r, n, 0.045, [0, 0, 0], mat, { spokes: 5 + (i % 2) });
    torus(w, r * 0.76, Math.max(0.010, r * 0.022), [0, 0, 0.022], m.antiqueBrass, [0, 0, 0], 40, 6);
    torus(w, r * 0.76, Math.max(0.010, r * 0.022), [0, 0, -0.022], m.antiqueBrass, [0, 0, 0], 40, 6);
    const hubBoss = lathe(w, [[0, -0.052], [r * 0.16, -0.048], [r * 0.18, -0.032], [r * 0.14, 0], [r * 0.18, 0.032], [r * 0.16, 0.048], [0, 0.052]], [0, 0, 0], m.antiqueBrass, 22);
    hubBoss.rotation.x = PI / 2;
    for (let b = 0; b < 6; b++) {
      const ba = (b / 6) * 2 * PI;
      ball(w, Math.max(0.008, r * 0.018), [1, 1, 0.7], [Math.cos(ba) * r * 0.13, Math.sin(ba) * r * 0.13, 0.040], m.darkBronze, undefined, 7);
    }
    cyl(w, 0.028, 0.028, 0.44, [0, 0, 0], m.gunSteel, [PI / 2, 0, 0], 12);
    spin.push([w, k]);
  });
  batchStatic(wheels, { skip: (o) => o !== wheels && o.name.startsWith('Wheel') });
  for (const [w] of spin) batchStatic(w);
  // A dial with no hands.
  const dial = group(g, 'Dial', [WINCH.x, 3.98, z0 + 0.12]);
  cyl(dial, 0.86, 0.86, 0.06, [0, 0, 0], m.darkBronze, [PI / 2, 0, 0], 48); const face = new THREE.Mesh(new THREE.CircleGeometry(0.80, 48), m.dialFace); face.position.z = 0.034; dial.add(face);
  torus(dial, 0.83, 0.035, [0, 0, 0.035], m.antiqueBrass, [0, 0, 0], 56, 8); cyl(dial, 0.035, 0.035, 0.05, [0, 0, 0.05], m.antiqueBrass, [PI / 2, 0, 0], 16);

  const winch = group(g, 'Winch', [WINCH.x, WINCH.y, WINCH.z]);
  for (const x of [-0.30, 0.30]) { box(winch, 0.07, 1.15, 0.30, [x, -0.525, -0.25], m.wroughtIron); box(winch, 0.09, 0.05, 0.60, [x, -1.075, -0.20], m.wroughtIron); }
  const drum = group(winch, 'Drum', [0, 0, -0.25]);
  cyl(drum, 0.125, 0.125, 0.50, [0, 0, 0], m.agedOak, [0, 0, PI / 2], 24);
  for (const x of [-0.25, 0.25]) cyl(drum, 0.18, 0.18, 0.025, [x, 0, 0], m.wroughtIron, [0, 0, PI / 2], 28);
  for (let i = 0; i < 9; i++) torus(drum, 0.134, 0.011, [-0.19 + i * 0.045, 0, 0], m.wroughtIron, [0, PI / 2, 0], 24, 6);
  const plate = box(winch, 0.34, 0.34, 0.035, [0, 0, -0.03], m.wroughtIron); plate.name = 'WinchPlate';
  const sock = cyl(winch, 0.036, 0.040, 0.05, [0, 0, 0.0], m.antiqueBrass, [PI / 2, 0, 0], 20); sock.name = 'WinchSocket';
  const hole = box(winch, 0.022, 0.022, 0.012, [0, 0, 0.022], m.darkVoid); hole.name = 'WinchHole';
  const crank = buildCrank(m); crank.position.set(0, 0, 0.085); crank.rotation.x = 0; crank.rotation.y = Math.PI; crank.visible = false; crank.name = 'MountedCrank'; winch.add(crank);

  // The weight, on two chains from a pulley under the ceiling.
  const chains = group(g, 'WeightChains', [WINCH.weightX, 0, WINCH.weightZ]);
  cyl(chains, 0.12, 0.12, 0.05, [0, 4.95, 0], m.wroughtIron, [PI / 2, 0, 0], 24);
  const chain = group(chains, 'Chain', [0, 4.95, 0]);
  const links = 26, link = new THREE.TorusGeometry(0.017, 0.0045, 6, 12), im = new THREE.InstancedMesh(link, m.wroughtIron, links * 2), M = new THREE.Matrix4(), Q = new THREE.Quaternion();
  for (let i = 0; i < links; i++) for (const s of [0, 1]) im.setMatrixAt(i * 2 + s, M.compose(v3(s ? 0.09 : -0.09, -(i + 0.5) / links, 0), Q.setFromEuler(new THREE.Euler(0, (i % 2) * PI / 2, 0)), v3(1, 1.0, 1)));
  im.frustumCulled = false;
  chain.add(im);
  const weight = group(g, 'ClockWeight', [WINCH.weightX, WINCH.weightTop, WINCH.weightZ]);
  lathe(weight, [[0, -0.36], [0.13, -0.36], [0.165, -0.33], [0.165, 0.30], [0.14, 0.34], [0.05, 0.37], [0.03, 0.42], [0, 0.42]], [0, 0, 0], m.leadGrey, 28);
  for (const y of [-0.28, 0.27]) torus(weight, 0.166, 0.010, [0, y, 0], m.antiqueBrass, [PI / 2, 0, 0], 32, 6);
  box(weight, 0.24, 0.02, 0.05, [0, 0.42, 0], m.wroughtIron);
  const hatch = group(weight, 'Hatch', [0, 0.0, 0.160]);
  box(hatch, 0.19, 0.24, 0.018, [0, 0, 0.006], m.darkBronze); for (const [x, y] of [[-0.07, 0.095], [0.07, 0.095], [-0.07, -0.095], [0.07, -0.095]]) ball(hatch, 0.007, [1, 1, 0.6], [x, y, 0.017], m.antiqueBrass, undefined, 8);
  const niche = group(weight, 'Niche', [0, 0, 0.150]); box(niche, 0.17, 0.21, 0.012, [0, 0, 0.010], m.darkVoid);

  for (const b of spec.zone_g_lights.braziers) brazier(g, fg, b, m);
  const [lx, ly, lz] = spec.zone_g_lights.winch_lantern.pos; // an open lantern on a bracket
  const lan = group(g, 'WinchLantern', [lx, ly, lz]);
  tube(lan, [[0, 0.21, z0 + 0.02 - lz], [0, 0.42, z0 + 0.35 - lz], [0, 0.34, 0], [0, 0.22, 0]], 0.012, m.wroughtIron, 20, 7);
  for (const y of [-0.075, 0.19]) cyl(lan, 0.085, 0.085, 0.012, [0, y, 0], m.wroughtIron, null, 20); lathe(lan, [[0.085, 0.196], [0.03, 0.25], [0, 0.26]], [0, 0, 0], m.wroughtIron, 20);
  for (let i = 0; i < 6; i++) { const a = i * PI / 3; cyl(lan, 0.004, 0.004, 0.26, [Math.cos(a) * 0.078, 0.058, Math.sin(a) * 0.078], m.wroughtIron, null, 6); }
  cyl(lan, 0.022, 0.024, 0.055, [0, -0.045, 0], m.meltedBeeswax, null, 14); flame(fg, [lx, ly, lz], m, 1.3);

  // The horologist's desk and his open log.
  const desk = group(g, 'LogDesk', [2.85, 0, -17.15], -0.62);
  for (const [x, z] of [[-0.30, -0.20], [0.30, -0.20], [-0.30, 0.20], [0.30, 0.20]]) box(desk, 0.05, 0.98, 0.05, [x, 0.49, z], m.darkWood);
  box(desk, 0.74, 0.12, 0.50, [0, 0.96, 0], m.agedOak); box(desk, 0.78, 0.03, 0.56, [0, 1.055, 0.0], m.darkWood, [0.24, 0, 0]);
  const log = group(g, 'HorologistsLog', [2.85, 1.082, -17.15], -0.62); const lt = group(log, 'Tilt'); lt.rotation.x = 0.24;
  box(lt, 0.46, 0.022, 0.32, [0, 0.008, 0], m.oxbloodLeather); for (const s of [-1, 1]) { box(lt, 0.215, 0.018, 0.30, [s * 0.109, 0.026, 0], m.parchment, [0, 0, s * 0.03]); const pg = new THREE.Mesh(new THREE.PlaneGeometry(0.205, 0.285).rotateX(-PI / 2), s < 0 ? m.logPageA : m.logPageB); pg.position.set(s * 0.109, 0.0358, 0); pg.rotation.z = s * 0.03; lt.add(pg); }
  // Spare wheels leaning by the wall, crates, a ladder: the work stopped in the middle.
  for (const [r, n, x, z, ry, mat] of [[0.52, 44, -4.55, z0 + 0.135, 0, m.darkBronze], [0.33, 28, -3.66, z0 + 0.095, 0, m.antiqueBrass], [0.40, 34, 3.69, -12.75, -PI / 2, m.darkBronze]]) { const q = group(g, 'SpareWheel', [x, r - 0.01, z], ry); const t = group(q, 'Lean'); t.rotation.x = -0.20; gear(t, r, n, 0.05, [0, 0, 0], mat); }
  const lad = group(g, 'Ladder', [1.35, 0, z0 + 0.50]); lad.rotation.x = -0.13; for (const x of [-0.22, 0.22]) box(lad, 0.05, 3.5, 0.035, [x, 1.75, 0], m.agedOak); for (let i = 0; i < 10; i++) cyl(lad, 0.014, 0.014, 0.44, [0, 0.3 + i * 0.33, 0], m.agedOak, [0, 0, PI / 2], 8);
  for (const [x, z, w, r] of [[-6.62, -12.35, 0.62, 0.15], [-6.55, -12.95, 0.46, -0.3]]) { box(g, w, w * 0.72, w * 0.85, [x, w * 0.36, z], m.agedOak, [0, r, 0], 0.8); for (const y of [0.12, 0.58]) box(g, w + 0.02, 0.05, w * 0.85 + 0.02, [x, w * y, z], m.darkWood, [0, r, 0]); }
  // Antique urns (reuses shared materials -> +0 draw calls)
  for (const [ux, uz] of [[-6.45, -17.55], [3.15, -12.35]]) {
    const u = buildAntiqueUrn(m, m.darkBronze, 1.05, true);
    u.position.set(ux, 0, uz);
    g.add(u);
  }
  return { winch, crank, drum, wheels: spin, weight, chain, hatch, log, great, dial };
}

// =====================================================================================================================
// ZONE H: the Moonlit Conservatory & Cistern
// =====================================================================================================================
export const POOL = { x0: -11.90, x1: -9.02, z0: -17.05, z1: -15.50, rim: 0.40, water: 0.32, drop: 0.35 };
export const HELIOSTAT = [-10.46, 1.12, -15.04];
export const PLAQUES = [{ mark: 'VII', x: -11.35, y: 0.055 }, { mark: 'IV', x: -10.46, y: 0.115 }, { mark: 'XI', x: -9.57, y: 0.175 }]; // the lowest step first
export const BELLS = [{ id: 'bell_low', mark: 'VII', h: 0.50, x: -11.55 }, { id: 'bell_mid', mark: 'IV', h: 0.38, x: -10.46 }, { id: 'bell_high', mark: 'XI', h: 0.28, x: -9.45 }];

function markTexture(text, ground, ink) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = ground; g.fillRect(0, 0, 256, 128);
  g.fillStyle = g.strokeStyle = ink; g.lineWidth = 5; g.strokeRect(12, 12, 232, 104);
  g.font = '700 82px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  return t;
}

function buildConservatory(g, fg, room, doors, spec, m, make) {
  const [x0, , z0] = room.min, [x1, h, z1] = room.max, sill = spec.zone_h_lights.moon_glass.sill, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  flat(g, m.wetBasalt, [x0, x1], [z0, z1], 0, true, 2.0);
  wall(g, m.cloisterStone, 'x', x1, z0, z1, h, -1, [doors.portal_gh]);
  wall(g, m.cloisterStone, 'z', z0, x0, x1, h, 1);
  wall(g, m.cloisterStone, 'z', z1, x0, x1, h, -1, [doors.portal_fh]);
  wall(g, m.cloisterStone, 'x', x0, z0, z1, sill, 1);
  beveledBox(g, 0.26, 0.07, z1 - z0, [x0 + 0.08, sill + 0.01, cz], m.carvedLimestone, null, 0.012);
  // The night, seen through old glass: one skin on the west side and one overhead.
  const skin = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0, h - sill).rotateY(PI / 2), m.nightSky); skin.position.set(x0 - 0.02, (sill + h) / 2, cz); skin.name = 'NightWest'; g.add(skin);
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(PI / 2), m.nightSky); roof.position.set(cx, h + 0.02, cz); roof.name = 'NightRoof'; g.add(roof);
  // Beveled iron mullions and arched spandrel ribs every 0.68 m, preserving shader shadow grid spacing.
  const nz = Math.round((z1 - z0) / 0.68);
  for (let i = 0; i <= nz; i++) {
    const z = z0 + i * 0.68, big = i % 2 === 0, t = big ? 0.056 : 0.028;
    beveledBox(g, t, h - sill, t, [x0 + t / 2, (h + sill) / 2, z], m.wroughtIron, null, 0.005);
    beveledBox(g, x1 - x0, t, t, [cx, h - t / 2, z], m.wroughtIron, null, 0.005);
    if (big && i && i < nz) {
      tube(g, [[x0 + 0.03, 3.85, z], [x0 + 0.16, 4.55, z], [x0 + 0.55, 4.98, z], [x0 + 1.25, h - 0.04, z]], 0.022, m.wroughtIron, 18, 6);
      beveledBox(g, 0.088, 0.068, 0.088, [x0 + 0.044, 3.85, z], m.wroughtIron, null, 0.008);
      beveledBox(g, 0.10, 0.065, 0.082, [x0 + 1.25, h - 0.045, z], m.wroughtIron, null, 0.008);
      torus(g, 0.13, 0.011, [x0 + 0.21, 4.91, z], m.wroughtIron, [0, 0, 0], 18, 6);
    }
  }
  for (let i = 1; i < 4; i++) beveledBox(g, 0.036, 0.036, z1 - z0, [x0 + 0.018, sill + i * (h - sill) / 4, cz], m.wroughtIron, null, 0.005);
  for (let i = 1; i < 5; i++) beveledBox(g, 0.036, 0.036, z1 - z0, [x0 + i * 1.192, h - 0.018, cz], m.wroughtIron, null, 0.005);
  // Two slim columns under the roof's main bar.
  for (const z of [-13.0, -17.42]) { cyl(g, 0.042, 0.052, h, [-8.35, h / 2, z], m.wroughtIron, null, 14); for (const y of [0, 3.9]) lathe(g, [[0, 0], [0.10, 0], [0.085, 0.05], [0.055, 0.10], [0, 0.10]], [-8.35, y, z], m.wroughtIron, 16); }

  // The cistern: a raised basalt basin with a continuous mitered beveled limestone coping rim (no corner z-overlap).
  const P = POOL, pw = P.x1 - P.x0, pd = P.z1 - P.z0, px = (P.x0 + P.x1) / 2, pz = (P.z0 + P.z1) / 2, T = 0.16;
  for (const [w, d, x, z] of [[pw, T, px, P.z0 + T / 2], [pw, T, px, P.z1 - T / 2], [T, pd - 2 * T, P.x0 + T / 2, pz], [T, pd - 2 * T, P.x1 - T / 2, pz]]) {
    box(g, w, P.rim - 0.05, d, [x, (P.rim - 0.05) / 2, z], m.wetBasalt, null, 0.5);
  }
  const curb = new THREE.Mesh(chamferedFrameGeo(pw + 0.09, 0.065, pd + 0.09, T + 0.06, 0.012, 0.5), m.wetBasalt);
  curb.position.set(px, 0.0325, pz); g.add(curb);
  const coping = new THREE.Mesh(chamferedFrameGeo(pw + 0.08, 0.068, pd + 0.08, T + 0.06, 0.015, 0.5), m.carvedLimestone);
  coping.position.set(px, P.rim - 0.034, pz); g.add(coping);
  // Classical turned limestone urns on beveled square plinths flanking the north corners of the cistern.
  const urnProfile = [[0, 0], [0.135, 0], [0.135, 0.032], [0.085, 0.065], [0.060, 0.125], [0.078, 0.175], [0.155, 0.255], [0.175, 0.345], [0.145, 0.425], [0.115, 0.465], [0.155, 0.505], [0.168, 0.528], [0.142, 0.535], [0.095, 0.495], [0, 0.465]];
  for (const [ux, uz] of [[-12.35, -16.85], [-8.55, -16.85]]) {
    const u = group(g, 'StoneUrn', [ux, 0, uz]);
    beveledBox(u, 0.35, 0.065, 0.35, [0, 0.0325, 0], m.carvedStone, null, 0.010);
    beveledBox(u, 0.28, 0.24, 0.28, [0, 0.185, 0], m.carvedStone, null, 0.010);
    beveledBox(u, 0.32, 0.048, 0.32, [0, 0.329, 0], m.carvedStone, null, 0.010);
    lathe(u, urnProfile, [0, 0.353, 0], m.carvedStone, 24);
  }
  box(g, pw - 0.2, 0.02, pd - 0.2, [px, 0.01, pz], m.wetBasalt);
  PLAQUES.forEach((q) => { box(g, 0.84, q.y - 0.012, 0.95, [q.x, (q.y - 0.012) / 2, pz], m.wetBasalt); const f = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.28).rotateX(-PI / 2), make.marble(markTexture(q.mark, '#b9b4aa', '#2c2a28'))); f.position.set(q.x, q.y + 0.004, pz + 0.18); g.add(f); beveledBox(g, 0.62, 0.012, 0.34, [q.x, q.y - 0.004, pz + 0.18], m.carvedLimestone, null, 0.003); });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(pw - 2 * T, pd - 2 * T, 1, 1).rotateX(-PI / 2), m.blackWater); water.position.set(px, P.water, pz); water.name = 'Water'; { const u = water.geometry.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, u.getX(i) * 1.3, u.getY(i) * 0.7); } g.add(water);
  const step = group(g, 'VelvetStep', [-10.46, 0.115, pz - 0.36]); beveledBox(step, 0.42, 0.05, 0.20, [0, 0.025, 0], m.carvedLimestone, null, 0.008); beveledBox(step, 0.36, 0.014, 0.15, [0, 0.054, 0], m.oxbloodLeather, null, 0.004);
  const spout = group(g, 'Spout', [P.x0 + 0.10, P.rim, pz]); tube(spout, [[0, 0, 0], [0, 0.42, 0], [0.10, 0.56, 0], [0.28, 0.50, 0], [0.33, 0.40, 0]], 0.022, m.antiqueBrass, 22, 9); lathe(spout, [[0.088, 0], [0.082, 0.018], [0.052, 0.036], [0.030, 0.062], [0, 0.062]], [0, 0, 0], m.antiqueBrass, 20);

  // The heliostat: a brass arm on a stone post, with an empty claw where its glass was.
  const [hx, hy, hz] = HELIOSTAT, hs = group(g, 'Heliostat', [hx, 0, hz]);
  lathe(hs, [[0, 0], [0.17, 0], [0.17, 0.05], [0.10, 0.10], [0.075, 0.18], [0.065, 0.70], [0.095, 0.76], [0.12, 0.80], [0.12, 0.83], [0, 0.83]], [0, 0, 0], m.carvedLimestone, 24);
  torus(hs, 0.118, 0.009, [0, 0.830, 0], m.antiqueBrass, [PI / 2, 0, 0], 36, 7);
  const ring = cyl(hs, 0.115, 0.115, 0.03, [0, 0.845, 0], m.antiqueBrass, null, 36); ring.name = 'DetentRing';
  for (let i = 0; i < 12; i++) box(hs, 0.004, 0.034, 0.014, [Math.sin(i * PI / 6) * 0.115, 0.845, Math.cos(i * PI / 6) * 0.115], m.darkVoid, [0, i * PI / 6, 0]);
  const arm = group(hs, 'Arm', [0, 0.86, 0]);
  cyl(arm, 0.018, 0.024, 0.16, [0, 0.08, 0], m.antiqueBrass, null, 16);
  torus(arm, 0.105, 0.0065, [0, hy - 0.86, 0], m.antiqueBrass, [0, 0, 0], 40, 8); torus(arm, 0.118, 0.004, [0, hy - 0.86, 0], m.antiqueBrass, [0, 0, 0], 40, 8);
  for (const a of [0.6, PI - 0.6, -PI / 2]) tube(arm, [[Math.cos(a) * 0.105, hy - 0.86 + Math.sin(a) * 0.105, 0], [Math.cos(a) * 0.055, hy - 0.86 + Math.sin(a) * 0.055, 0.012], [Math.cos(a) * 0.030, hy - 0.86 + Math.sin(a) * 0.030, 0]], 0.0035, m.antiqueBrass, 8, 6);
  tube(arm, [[0, 0.05, 0], [0, 0.05, 0.12], [0, 0.07, 0.20]], 0.009, m.antiqueBrass, 12, 8); ball(arm, 0.018, [1, 1, 1.2], [0, 0.072, 0.215], m.agedOak, undefined, 14); // the pointer, which is also its handle
  const prism = buildPrism(m); prism.position.set(0, hy - 0.86, 0); prism.scale.setScalar(1.25); prism.visible = false; prism.name = 'SetPrism'; arm.add(prism);
  batchStatic(hs, { skip: (o) => o === arm }); batchStatic(arm, { skip: (o) => o === prism });

  // Three bells on an iron rail along the north wall, each with its number on a plate.
  const railZ = z0 + 0.62; tube(g, [[-12.25, 2.42, z0], [-12.25, 2.52, railZ - 0.1], [-12.1, 2.52, railZ], [-10.46, 2.52, railZ], [-8.85, 2.52, railZ], [-8.7, 2.52, railZ - 0.1], [-8.7, 2.42, z0]], 0.022, m.wroughtIron, 60, 8);
  const bells = BELLS.map((b, i) => {
    const q = group(g, `ResonanceBell:${b.id}`, [b.x, 2.52, railZ]);
    cyl(q, 0.008, 0.008, 0.16 + b.h * 0.05, [0, -0.08, 0], m.wroughtIron, null, 8);
    const s = bell(q, b.h, [0, -0.19 - b.h * 0.05, 0], [m.darkBronze, m.silverBronze, m.antiqueBrass][i]);
    cyl(s, 0.006, 0.006, b.h * 0.95, [0, -b.h * 0.55, 0], m.wroughtIron, null, 8); ball(s, 0.030 * b.h / 0.38, [1, 1, 1], [0, -b.h * 1.02, 0], m.wroughtIron, undefined, 12);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11), make.brassPlate(markTexture(b.mark, '#7b5f2e', '#120c05'))); plate.position.set(b.x, 1.36, z0 + 0.026); beveledBox(g, 0.25, 0.14, 0.02, [b.x, 1.36, z0 + 0.012], m.antiqueBrass, null, 0.004); g.add(plate);
    batchStatic(s);
    return { ...b, group: q, swing: s };
  });

  // The potting bench in the south-west corner, and the tool rack by the east wall.
  const bench = group(g, 'PottingBench', [-12.62, 0, -12.90]);
  beveledBox(bench, 1.10, 0.06, 1.15, [0, 0.85, 0], m.agedOak, null, 0.010, 0.7); beveledBox(bench, 1.0, 0.04, 1.0, [0, 0.30, 0], m.agedOak, null, 0.007); for (const [x, z] of [[-0.48, -0.5], [0.48, -0.5], [-0.48, 0.5], [0.48, 0.5]]) beveledBox(bench, 0.07, 0.82, 0.07, [x, 0.41, z], m.darkWood, null, 0.006);
  for (const [x, z, s, y] of [[-0.34, 0.30, 1.0, 0.88], [-0.36, 0.02, 0.8, 0.88], [-0.10, 0.36, 0.7, 0.88], [-0.25, 0.1, 1.2, 0.32], [0.2, -0.2, 1.0, 0.32]]) lathe(bench, [[0, 0], [0.065 * s, 0], [0.090 * s, 0.15 * s], [0.098 * s, 0.15 * s], [0.098 * s, 0.18 * s], [0.085 * s, 0.18 * s], [0.080 * s, 0.14 * s], [0, 0.14 * s]], [x, y, z], m.terracotta, 20);
  const rack = group(g, 'ToolRack', [-8.10, 0, -11.90]);
  for (const x of [-0.42, 0.42]) { cyl(rack, 0.018, 0.018, 1.55, [x, 0.775, 0], m.wroughtIron, null, 10); box(rack, 0.05, 0.03, 0.34, [x, 0.015, 0], m.wroughtIron); } for (const y of [0.45, 1.36, 1.50]) cyl(rack, 0.014, 0.014, 0.84, [0, y, 0], m.wroughtIron, [0, 0, PI / 2], 10);
  for (const x of [-0.30, -0.10, 0.10, 0.30]) tube(rack, [[x, 1.36, 0], [x, 1.35, -0.05], [x, 1.38, -0.08]], 0.006, m.wroughtIron, 8, 6);
  for (const [x, l] of [[-0.30, 0.85], [0.28, 0.95]]) { cyl(rack, 0.013, 0.015, l, [x, 1.36 - l / 2, -0.06], m.agedOak, [0.03, 0, 0], 10); box(rack, 0.13, 0.17, 0.012, [x, 1.36 - l - 0.06, -0.075], m.wroughtIron); }

  // What is still green, and what is not.
  for (const [x, z, s, r] of [[-12.85, -17.80, 1.15, 0.4], [-12.95, -15.2, 0.9, 1.7], [-7.95, -13.7 + 0.0, 0.62, 2.9]]) { const q = new THREE.Group(); buildKentiaPalm(q, [0, 0, 0], m); q.position.set(x, 0, z); q.rotation.y = r; q.scale.setScalar(s); batchStatic(q); q.name = ''; g.add(q); }
  const vine = (pts, r) => { tube(g, pts, r, m.deadVine, 40, 5); for (let i = 1; i < pts.length - 1; i++) for (const k of [0, 1]) { const [a, b, c] = pts[i]; tube(g, [[a, b, c], [a + 0.05, b - 0.10 - k * 0.05, c + (k ? 0.12 : -0.14)], [a + 0.04, b - 0.30, c + (k ? 0.17 : -0.19)]], 0.0035, m.deadVine, 8, 4); } };
  vine([[x0 + 0.10, 0.2, -13.9], [x0 + 0.09, 1.4, -13.75], [x0 + 0.08, 2.6, -13.95], [x0 + 0.10, 3.8, -13.70], [x0 + 0.4, 4.9, -13.85], [x0 + 1.4, h - 0.07, -13.9], [x0 + 2.6, h - 0.08, -13.6]], 0.012);
  vine([[x0 + 0.10, 0.1, -16.4], [x0 + 0.09, 1.3, -16.55], [x0 + 0.08, 2.9, -16.35], [x0 + 0.12, 4.2, -16.50], [x0 + 0.6, 5.0, -16.4], [x0 + 1.9, h - 0.07, -16.3]], 0.010);

  for (const [i, s] of spec.zone_h_lights.sconces.entries()) {
    const [x, y, z] = s.pos, c = group(g, 'Sconce'), onSouth = i === 0, wx = onSouth ? x : x1, wz = onSouth ? z1 : z;
    cyl(c, 0.055, 0.055, 0.012, [onSouth ? x : x1 - 0.008, y - 0.12, onSouth ? z1 - 0.008 : z], m.wroughtIron, onSouth ? [PI / 2, 0, 0] : [0, 0, PI / 2], 20);
    tube(c, [[wx, y - 0.12, wz], [(x + wx) / 2, y - 0.20, (z + wz) / 2], [x, y - 0.085, z]], 0.007, m.wroughtIron, 14, 7);
    lathe(c, [[0, 0], [0.03, 0.002], [0.048, 0.012], [0.052, 0.020], [0.016, 0.010], [0, 0.010]], [x, y - 0.088, z], m.wroughtIron); cyl(c, 0.0125, 0.015, 0.055, [x, y - 0.045, z], m.meltedBeeswax, null, 14); if (s.power > 0) flame(fg, [x, y + 0.012, z], m, 0.9);
  }
  // Clusters of aged terracotta pots along the west sill & south-east corner
  for (const [px, pz, r, hh] of [[-12.85, -16.40, 0.20, 0.38], [-12.75, -13.95, 0.17, 0.30], [-12.48, -14.22, 0.13, 0.24], [-7.80, -18.10, 0.20, 0.40]]) {
    const pot = buildTerracottaPot(m, r, hh);
    pot.position.set(px, 0, pz);
    g.add(pot);
  }
  return { water, step, arm, prism, heliostat: hs, bells, bench, rack };
}

// =====================================================================================================================
// ZONE I: the Horologist's Reliquary & Chime Vault
// =====================================================================================================================
export const PEDESTAL = [7.05, 1.02, -15.04];

function longcase(g, x, z, ry, m, { s = 1, hands = [11, 47], pend = 0 } = {}) {
  const c = group(g, 'LongcaseClock', [x, 0, z], ry); c.scale.setScalar(s);
  beveledBox(c, 0.50, 0.42, 0.28, [0, 0.21, 0], m.agedOak, null, 0.008);
  beveledBox(c, 0.36, 1.05, 0.22, [0, 0.94, -0.02], m.agedOak, null, 0.006);
  beveledBox(c, 0.48, 0.50, 0.27, [0, 1.71, 0], m.agedOak, null, 0.008);
  for (const [w, y] of [[0.56, 0.03], [0.47, 0.44], [0.47, 1.45], [0.58, 1.98]]) beveledBox(c, w, 0.055, 0.33, [0, y, 0], m.darkWood, null, 0.010);
  cyl(c, 0.20, 0.20, 0.26, [0, 1.98, 0], m.darkWood, [PI / 2, 0, 0], 24);
  lathe(c, [[0, 0], [0.032, 0], [0.020, 0.025], [0.034, 0.055], [0.022, 0.09], [0, 0.11]], [0, 2.18, 0], m.antiqueBrass, 14);
  const f = new THREE.Mesh(new THREE.CircleGeometry(0.18, 32), m.dialFace); f.position.set(0, 1.71, 0.137); c.add(f); torus(c, 0.185, 0.010, [0, 1.71, 0.137], m.antiqueBrass, [0, 0, 0], 32, 6);
  const [hh, mm] = hands; for (const [a, l, w] of [[-(hh + mm / 60) * PI / 6, 0.10, 0.010], [-mm * PI / 30, 0.15, 0.006]]) box(c, w, l, 0.004, [-Math.sin(a) * l / 2, 1.71 + Math.cos(a) * l / 2, 0.143], m.darkVoid, [0, 0, a]);
  box(c, 0.24, 0.86, 0.01, [0, 0.95, 0.092], m.darkVoid); cyl(c, 0.004, 0.004, 0.62, [Math.sin(pend) * 0.31, 1.03, 0.10], m.antiqueBrass, [0, 0, pend], 6); cyl(c, 0.062, 0.062, 0.012, [Math.sin(pend) * 0.62, 1.34 - Math.cos(pend) * 0.62, 0.104], m.antiqueBrass, [PI / 2, 0, 0], 24);
  return c;
}

function buildReliquary(g, fg, room, doors, spec, m) {
  const [x0, , z0] = room.min, [x1, h, z1] = room.max, [cx, py, cz] = PEDESTAL;
  flat(g, m.paleSlab, [x0, x1], [z0, z1], 0, true, 2.2);
  for (const [r, t] of [[0.62, 0.012], [1.42, 0.020], [1.50, 0.010], [2.45, 0.020], [2.53, 0.010]]) { const q = new THREE.Mesh(new THREE.RingGeometry(r, r + t, 72).rotateX(-PI / 2), m.antiqueBrass); q.position.set(cx, 0.003, cz); g.add(q); }
  for (let i = 0; i < 60; i++) { const a = i * PI / 30, big = i % 5 === 0, q = new THREE.Mesh(new THREE.PlaneGeometry(big ? 0.028 : 0.010, big ? 0.40 : 0.16).rotateX(-PI / 2), m.antiqueBrass); q.position.set(cx + Math.sin(a) * (big ? 2.20 : 2.32), 0.0035, cz + Math.cos(a) * (big ? 2.20 : 2.32)); q.rotation.y = a; g.add(q); }
  wall(g, m.cloisterStone, 'x', x0, z0, z1, h, 1, [doors.portal_gi]);
  wall(g, m.cloisterStone, 'x', x1, z0, z1, h, -1);
  wall(g, m.cloisterStone, 'z', z0, x0, x1, h, 1);
  wall(g, m.cloisterStone, 'z', z1, x0, x1, h, -1, [doors.portal_bi]);
  // A groin vault: two barrels crossing, with ribs along the groins.
  const spring = 3.0, rise = h - spring, W2 = (x1 - x0) / 2, D2 = (z1 - z0) / 2, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, N = 24, VP = [], VU = [], VI = [];
  const vy = (u, w) => spring + rise * Math.sqrt(Math.max(0, 1 - Math.min(u * u, w * w)));
  for (let i = 0; i <= N; i++) for (let k = 0; k <= N; k++) { const u = -Math.cos(PI * i / N), w = -Math.cos(PI * k / N); VP.push(mx + u * W2, vy(u, w), mz + w * D2); VU.push(u * W2 / 2, w * D2 / 2); }
  for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) { const a = i * (N + 1) + k, b = a + N + 1; VI.push(...((i < N / 2) === (k < N / 2) ? [a, b, b + 1, a, b + 1, a + 1] : [a, b, a + 1, a + 1, b, b + 1])); }
  let vg = new THREE.BufferGeometry(); vg.setAttribute('position', new THREE.Float32BufferAttribute(VP, 3)); vg.setAttribute('uv', new THREE.Float32BufferAttribute(VU, 2)); vg.setIndex(VI); vg = vg.toNonIndexed(); vg.computeVertexNormals();
  g.add(new THREE.Mesh(vg, m.limewash));
  for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 20; i++) { const u = -Math.cos(PI * i / 20); pts.push([mx + u * W2 * 0.99, vy(u, u) - 0.03, mz + s * u * D2 * 0.99]); } tube(g, pts, 0.075, m.carvedLimestone, 44, 7); }
  ball(g, 0.20, [1, 0.45, 1], [mx, h - 0.06, mz], m.carvedLimestone); ball(g, 0.09, [1, 0.8, 1], [mx, h - 0.17, mz], m.antiqueBrass);
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { const sx = x < mx ? 1 : -1, sz = z < mz ? 1 : -1; cyl(g, 0.13, 0.13, spring, [x + sx * 0.10, spring / 2, z + sz * 0.10], m.carvedLimestone, null, 14); beveledBox(g, 0.40, 0.14, 0.40, [x + sx * 0.12, spring + 0.02, z + sz * 0.12], m.carvedLimestone, null, 0.015); beveledBox(g, 0.42, 0.26, 0.42, [x + sx * 0.12, 0.13, z + sz * 0.12], m.carvedLimestone, null, 0.015); }

  // The altar pedestal: rich 12-sided beveled classical moldings with brass collars (exact top y = 0.975).
  const ped = group(g, 'Pedestal', [cx, 0, cz]);
  lathe(ped, [
    [0, 0], [0.45, 0], [0.45, 0.048], [0.425, 0.072], [0.425, 0.105], [0.355, 0.132], [0.34, 0.155],
    [0.275, 0.205], [0.245, 0.26], [0.228, 0.34], [0.224, 0.72], [0.248, 0.76], [0.236, 0.785],
    [0.275, 0.835], [0.345, 0.885], [0.388, 0.915], [0.392, 0.955], [0.368, 0.975], [0, 0.975],
  ], [0, 0, 0], m.carvedStone, 12);
  torus(ped, 0.345, 0.010, [0, 0.142, 0], m.antiqueBrass, [PI / 2, 0, 0], 48, 6);
  torus(ped, 0.246, 0.009, [0, 0.760, 0], m.antiqueBrass, [PI / 2, 0, 0], 48, 6);
  torus(ped, 0.360, 0.012, [0, 0.974, 0], m.antiqueBrass, [PI / 2, 0, 0], 48, 6);
  torus(ped, 0.30, 0.010, [0, 0.978, 0], m.antiqueBrass, [PI / 2, 0, 0], 48, 6);
  const collar = group(g, 'TensionCollar', [cx, py, cz]);
  cyl(collar, 0.215, 0.235, 0.035, [0, -0.028, 0], m.darkBronze, null, 40); for (let i = 0; i < 12; i++) box(collar, 0.006, 0.006, 0.028, [Math.sin(i * PI / 6) * 0.195, -0.009, Math.cos(i * PI / 6) * 0.195], m.antiqueBrass, [0, i * PI / 6, 0]);
  // Sculpted brass pocket-watch cradle with beveled saddle foot, velvet cushion, bezel rim & 4 scrolled prongs.
  const cradle = group(collar, 'Cradle', [0, 0, 0.115]);
  lathe(cradle, [[0, -0.012], [0.052, -0.012], [0.050, -0.006], [0.040, -0.002], [0.038, 0.005], [0, 0.005]], [0, 0, 0], m.antiqueBrass, 28);
  cyl(cradle, 0.031, 0.031, 0.006, [0, -0.002, 0], m.oxbloodLeather, null, 24);
  torus(cradle, 0.037, 0.0065, [0, 0.005, 0], m.antiqueBrass, [PI / 2, 0, PI], 28, 8);
  for (let p = 0; p < 4; p++) {
    const a = (p + 0.5) * (PI / 2);
    tube(cradle, [[Math.cos(a) * 0.040, -0.002, Math.sin(a) * 0.040], [Math.cos(a) * 0.046, 0.011, Math.sin(a) * 0.046], [Math.cos(a) * 0.037, 0.022, Math.sin(a) * 0.037]], 0.0036, m.antiqueBrass, 8, 6);
    ball(cradle, 0.0046, [1, 1, 1], [Math.cos(a) * 0.037, 0.023, Math.sin(a) * 0.037], m.antiqueBrass, undefined, 8);
  }
  for (let i = 0; i < 9; i++) torus(collar, 0.0065, 0.0016, [-0.10 + i * 0.012 - 0.0, -0.007, 0.105 + Math.sin(i * 0.8) * 0.018], m.antiqueBrass, [PI / 2, 0, 0], 10, 5); // a chain engraved toward it
  const jaws = [-1, 1].map((s) => { const j = group(collar, 'Jaw', [s * 0.012, 0, -0.035]); torus(j, 0.052, 0.013, [s * 0.030, 0.055, 0], m.antiqueBrass, [0, 0, s > 0 ? -PI / 2 : PI / 2], 24, 9).geometry = new THREE.TorusGeometry(0.052, 0.013, 9, 24, PI); beveledBox(j, 0.05, 0.03, 0.045, [s * 0.075, 0.008, 0], m.darkBronze, null, 0.005); cyl(j, 0.010, 0.010, 0.05, [s * 0.10, 0.03, 0], m.gunSteel, null, 10); batchStatic(j); return j; });
  const key = buildSignetKey(m); key.position.set(0, 0.075, -0.035); key.name = 'SignetInCollar'; collar.add(key);

  // Votives in a ring on turned flared brass saucer holders with drip rims & candle cups.
  const votiveProfile = [[0, 0], [0.046, 0], [0.052, 0.007], [0.062, 0.018], [0.066, 0.026], [0.060, 0.030], [0.048, 0.021], [0.040, 0.021], [0.038, 0.038], [0.034, 0.038], [0.033, 0.020], [0, 0.020]];
  const vs = spec.zone_i_lights.votives;
  vs.forEach(({ pos: [x, , z], power }, i) => {
    const a0 = Math.atan2(z - cz, x - cx), R = Math.hypot(x - cx, z - cz);
    for (let k = -3; k <= 3; k++) {
      const a = a0 + k * 0.155, X = cx + Math.cos(a) * (R + (k % 2) * 0.05), Z = cz + Math.sin(a) * (R + (k % 2) * 0.05), hh = 0.09 + ((k * 7 + i * 5 + 30) % 5) * 0.028;
      cyl(g, 0.030, 0.033, hh, [X, 0.02 + hh / 2, Z], m.meltedBeeswax, null, 14);
      lathe(g, votiveProfile, [X, 0, Z], m.antiqueBrass, 20);
      torus(g, 0.026, 0.005, [X, 0.02 + hh, Z], m.meltedBeeswax, [PI / 2, 0, 0], 14, 6); // the lip round the melt, and the wick
      if (!(power > 0)) cyl(g, 0.0016, 0.0016, 0.016, [X, 0.026 + hh, Z], m.charredWick, [0.15, 0, 0.1], 5);
      if (power > 0) flame(fg, [X, hh + 0.052, Z], m, 1.05);
    }
  });

  // Clocks: one long case for each wall that has room, and shelves of small ones. Every one says thirteen minutes to twelve.
  longcase(g, 5.05, z0 + 0.18, 0, m, { pend: 0.08 }); longcase(g, 6.20, z0 + 0.18, 0, m, { s: 1.12, pend: -0.05 }); longcase(g, x0 + 0.18, -12.75, PI / 2, m, { s: 0.95, pend: 0.02 }); longcase(g, 5.75, z1 - 0.18, PI, m, { s: 1.05, pend: 0.1 }); longcase(g, 6.95, z1 - 0.18, PI, m, { s: 0.92 });
  const sh = group(g, 'ClockShelves', [x1 - 0.17, 0, -14.6], -PI / 2);
  for (const y of [0.42, 0.98, 1.54, 2.10]) box(sh, 4.0, 0.035, 0.34, [0, y, 0], m.agedOak, null, 0.7);
  beveledBox(sh, 4.08, 0.055, 0.39, [0, 2.61, 0.015], m.darkWood, null, 0.010, 0.7);
  for (const x of [-2.0, -0.67, 0.67, 2.0]) beveledBox(sh, 0.052, 2.62, 0.34, [x, 1.31, 0], m.darkWood, null, 0.006);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 7; i++) {
    const x = -1.78 + i * 0.585 + ((r * 3 + i) % 3) * 0.02, y = [0.437, 0.997, 1.557, 2.117][r], kind = (r * 5 + i * 3) % 4, s = 0.85 + ((r + i * 2) % 3) * 0.12, q = group(sh, 'ShelfClock', [x, y, 0.02], ((i * 5 + r) % 5 - 2) * 0.05); q.scale.setScalar(s);
    if (kind === 3 && r !== 1) { gear(q, 0.13, 18, 0.018, [0, 0.13, -0.05], m.antiqueBrass, { spokes: 5 }); continue; }
    const cy = kind === 0 ? 0.20 : 0.15;
    if (kind === 0) { lathe(q, [[0, 0], [0.10, 0], [0.10, 0.02], [0.05, 0.05], [0.04, 0.10], [0, 0.10]], [0, 0, 0], m.antiqueBrass, 20); cyl(q, 0.095, 0.095, 0.08, [0, cy, 0], m.antiqueBrass, [PI / 2, 0, 0], 28); }
    else if (kind === 1) { beveledBox(q, 0.24, 0.30, 0.13, [0, 0.15, 0], m.agedOak, null, 0.005); beveledBox(q, 0.28, 0.032, 0.16, [0, 0.315, 0], m.darkWood, null, 0.005); }
    else { beveledBox(q, 0.34, 0.05, 0.14, [0, 0.025, 0], m.carvedLimestone, null, 0.006); cyl(q, 0.105, 0.105, 0.09, [0, cy, 0], m.darkBronze, [PI / 2, 0, 0], 28); }
    const zf = kind === 1 ? 0.067 : kind === 0 ? 0.042 : 0.047, d = new THREE.Mesh(new THREE.CircleGeometry(0.082, 26), m.dialFace); d.position.set(0, cy, zf); q.add(d);
    for (const [a, l, w] of [[-(11 + 47 / 60) * PI / 6, 0.042, 0.006], [-47 * PI / 30, 0.064, 0.004]]) box(q, w, l, 0.002, [-Math.sin(a) * l / 2, cy + Math.cos(a) * l / 2, zf + 0.003], m.darkVoid, [0, 0, a]);
  }

  // The lectern with the Count's confession, and the lamp over it.
  const lec = group(g, 'Lectern', [8.78, 0, -17.55], -0.75);
  beveledBox(lec, 0.44, 0.06, 0.38, [0, 0.03, 0], m.darkWood, null, 0.012);
  beveledBox(lec, 0.11, 0.98, 0.11, [0, 0.52, 0], m.agedOak, null, 0.009);
  beveledBox(lec, 0.56, 0.035, 0.42, [0, 1.06, 0.0], m.agedOak, [0.42, 0, 0], 0.008);
  beveledBox(lec, 0.56, 0.04, 0.032, [0, 0.985, 0.195], m.darkWood, [0.42, 0, 0], 0.006);
  const book = group(g, 'ConfessionLedger', [8.78, 1.085, -17.55], -0.75), bt = group(book, 'Tilt'); bt.rotation.x = 0.42;
  beveledBox(bt, 0.424, 0.020, 0.304, [0, 0.006, 0], m.greenLeather, null, 0.004);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) beveledBox(bt, 0.034, 0.022, 0.034, [sx * 0.198, 0.007, sz * 0.138], m.antiqueBrass, null, 0.002);
  for (const s of [-1, 1]) { beveledBox(bt, 0.198, 0.020, 0.28, [s * 0.100, 0.024, 0], m.parchment, [0, 0, s * 0.03], 0.002); const pg = new THREE.Mesh(new THREE.PlaneGeometry(0.188, 0.265).rotateX(-PI / 2), s < 0 ? m.confessionA : m.confessionB); pg.position.set(s * 0.100, 0.0348, 0); pg.rotation.z = s * 0.03; bt.add(pg); }
  const [lx, ly, lz] = spec.zone_i_lights.ledger_lamp.pos, lamp = group(g, 'LedgerLamp', [lx, ly, lz]);
  cyl(lamp, 0.16, 0.18, 0.03, [0.32, 0.015 - ly, -0.42], m.wroughtIron, null, 20); cyl(lamp, 0.012, 0.012, ly + 0.10, [0.32, (0.10 - ly) / 2, -0.42], m.wroughtIron, null, 10); tube(lamp, [[0.32, 0.08, -0.42], [0.26, 0.22, -0.30], [0.08, 0.10, -0.08], [0, -0.07, 0]], 0.009, m.wroughtIron, 20, 7);
  lathe(lamp, [[0, -0.075], [0.045, -0.070], [0.055, -0.055], [0.02, -0.062], [0, -0.062]], [0, 0, 0], m.antiqueBrass); cyl(lamp, 0.014, 0.016, 0.050, [0, -0.038, 0], m.meltedBeeswax, null, 14); flame(fg, [lx, ly + 0.012, lz], m, 1.1);

  // The lever by the hidden door.
  const lever = group(g, 'BookcaseLever', [7.88, 1.28, -11.655]); beveledBox(lever, 0.11, 0.26, 0.018, [0, 0, 0], m.antiqueBrass, null, 0.004); box(lever, 0.022, 0.17, 0.010, [0, 0, -0.008], m.darkVoid);
  const stick = group(lever, 'Stick', [0, 0, 0.005]); stick.rotation.x = -0.55; cyl(stick, 0.008, 0.008, 0.17, [0, 0, -0.09], m.antiqueBrass, [PI / 2, 0, 0], 10); ball(stick, 0.018, [1, 1, 1], [0, 0, -0.18], m.antiqueBrass, undefined, 14);
  const relConsole = buildConsoleTable(m, { w: 0.96, d: 0.40, h: 0.80 });
  relConsole.position.set(4.26, 0, -17.30);
  relConsole.rotation.y = PI / 2;
  g.add(relConsole);
  const relArmil = buildArmillarySphere(m, 0.90);
  relArmil.position.set(4.26, 0.80, -17.62);
  g.add(relArmil);
  const relCand = buildCandelabra(m, 3, 0.85);
  relCand.position.set(4.26, 0.80, -16.96);
  g.add(relCand);
  const relBooks = buildBookStack(m, 4);
  relBooks.position.set(4.26, 0.80, -17.28);
  relBooks.rotation.y = 0.22;
  g.add(relBooks);
  return { pedestal: ped, collar, jaws, key, cradle, book, lever, stick };
}

/** Everything in Wing 3 except its doors. `make`: the two materials that need a texture of their own per piece. */
export function buildWing3(spec, m, make) {
  const doors = Object.fromEntries(spec.portals.map((p) => [p.id, p]));
  const root = new THREE.Group(), flameGroup = new THREE.Group();
  root.name = 'Wing3'; flameGroup.name = 'Wing3Flames';
  const out = { root, flameGroup };
  for (const [key, id, build] of [['g', 'zone_g', buildRotunda], ['h', 'zone_h', buildConservatory], ['i', 'zone_i', buildReliquary]]) {
    const g = group(root, id), fg = group(flameGroup, `${id}Flames`);
    g.userData.rooms = fg.userData.rooms = [id];
    out[key] = build(g, fg, spec.rooms.find((r) => r.id === id), doors, spec, m, make);
  }
  return out;
}
