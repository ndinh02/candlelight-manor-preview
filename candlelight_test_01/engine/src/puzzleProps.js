import * as THREE from 'three';

/**
 * Props of the escape puzzle, all from primitives and the room's own materials:
 *   buildDoor    the hall's locked door (south wall): frame, swinging leaf, lock plate, hare knocker
 *   buildDrawer  the desk's centre drawer, with the brass box lying in it
 * Everything here is geometry only. Rules, state and UI live in puzzle.js.
 */

/** Box with room-style world UVs, so wood grain keeps a sensible scale. */
function boxGeo(w, h, d, u = 0.5, v = 0.5) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny > 0.5) uv.setXY(i, (x + w * 0.5) * u, (z + d * 0.5) * v);
    else if (nx > 0.5) uv.setXY(i, (z + d * 0.5) * u, (y + h * 0.5) * v);
    else uv.setXY(i, (x + w * 0.5) * u, (y + h * 0.5) * v);
  }
  return geo;
}

function addBox(parent, w, h, d, pos, mat, rot = null, uv = [0.5, 0.5]) {
  const m = new THREE.Mesh(boxGeo(w, h, d, uv[0], uv[1]), mat);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}

/** Cylinder whose axis runs along z (a disc facing the room). */
function addDisc(parent, r, len, pos, mat, seg = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(...pos);
  parent.add(m);
  return m;
}

function addBlob(parent, r, scale, pos, mat, rot = [0, 0, 0]) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
  m.scale.set(...scale);
  m.position.set(...pos);
  m.rotation.set(...rot);
  parent.add(m);
  return m;
}

/** A group that holds `userData.examine` so it can become an interaction target. */
function tagged(name) {
  const g = new THREE.Group();
  g.name = name;
  return g;
}

// =============================================================================
// THE DOOR
// =============================================================================

export const DOOR = {
  x: 0,            // centre of the hall's south wall
  leafW: 1.04,
  leafH: 2.28,
  leafT: 0.055,
  hingeZ: -0.092, // leaf centre plane, just proud of the wall at z = 0 (the room is at negative z)
};

/** Hare knocker hanging by its ears from a pin, ears rubbed bright. Origin at the pin, hare hangs down -y. */
function buildHareKnocker(m) {
  const g = tagged('HareKnocker');
  const brass = m.antiqueBrass;
  // Backplate, bracket and the pin.
  addDisc(g, 0.052, 0.010, [0, 0, -0.005], brass, 28);
  addDisc(g, 0.036, 0.008, [0, 0, -0.013], brass, 24);
  addBox(g, 0.028, 0.02, 0.026, [0, 0.004, -0.026], brass);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.04, 8), brass);
  pin.rotation.z = Math.PI / 2;
  pin.position.set(0, -0.004, -0.036);
  g.add(pin);
  // Strike plate below, where the hare lands.
  addDisc(g, 0.028, 0.008, [0, -0.45, -0.006], brass, 20);

  // The hare hangs from the pin. Front is -z (toward the player); local y runs down from the pin.
  const hare = new THREE.Group();
  hare.position.set(0, -0.006, -0.045);
  g.add(hare);
  // Two long ears meet at the pin and open out toward the head. They are the bright part: rubbed by every hand.
  for (const sx of [-1, 1]) {
    addBlob(hare, 0.0118, [0.95, 7.4, 0.5], [sx * 0.0145, -0.088, 0.004], m.ormoluGold, [0, 0, sx * 0.12]);
  }
  addBlob(hare, 0.027, [0.95, 1.12, 0.95], [0, -0.19, 0.004], brass);                // head
  addBlob(hare, 0.010, [1.0, 0.85, 1.2], [0, -0.206, -0.025], brass);                // muzzle
  addBlob(hare, 0.0045, [1, 1, 1], [0, -0.2, -0.0355], m.darkBronze);                // nose
  for (const sx of [-1, 1]) addBlob(hare, 0.0036, [1, 1, 1], [sx * 0.0145, -0.18, -0.018], m.darkBronze); // eyes
  addBlob(hare, 0.036, [0.84, 1.6, 0.8], [0, -0.275, 0.006], brass, [0.1, 0, 0]);     // body
  for (const sx of [-1, 1]) {
    addBlob(hare, 0.022, [0.72, 1.7, 0.85], [sx * 0.03, -0.345, -0.002], brass);      // hind legs
    const paw = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0048, 0.06, 8), brass);
    paw.position.set(sx * 0.017, -0.262, -0.03);                                      // forepaws
    paw.rotation.x = 0.3;
    hare.add(paw);
  }
  addBlob(hare, 0.013, [1, 1, 1], [0, -0.33, 0.036], brass);                          // tail
  return g;
}

/** Brass lock plate with a double-bow keyhole (two round bows joined by a slit). Origin at the plate's centre. */
function buildLockPlate(m) {
  const g = tagged('LockPlate');
  const brass = m.antiqueBrass;
  addBox(g, 0.078, 0.145, 0.012, [0, 0, -0.006], brass);
  for (const sy of [-1, 1]) addDisc(g, 0.039, 0.012, [0, sy * 0.0725, -0.006], brass, 28);
  for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) addDisc(g, 0.0042, 0.004, [sx * 0.026, sy * 0.082, -0.013], m.wroughtIron, 10);
  // Keyhole: two bows and the slit between them.
  addDisc(g, 0.0098, 0.004, [0, 0.019, -0.0125], m.darkVoid, 20);
  addDisc(g, 0.0098, 0.004, [0, -0.019, -0.0125], m.darkVoid, 20);
  addBox(g, 0.0042, 0.04, 0.004, [0, 0, -0.0125], m.darkVoid);
  return g;
}

/**
 * The hall's locked door on the south wall. Origin is the wall plane at x = 0, the room is toward -z.
 * Returns { group, pivot, leaf, lock, knocker, glow, setOpen(t), height }.
 * `setOpen(0..1)` swings the leaf and shows the light behind it.
 */
export function buildDoor(m, x = DOOR.x) {
  const g = new THREE.Group();
  g.name = 'HallDoor';
  g.position.set(x, 0, 0);
  const { leafW, leafH, leafT, hingeZ } = DOOR;

  // Frame: two jambs, a lintel and a small cornice, with a stone sill.
  const frameD = 0.17;
  for (const sx of [-1, 1]) addBox(g, 0.15, leafH + 0.22, frameD, [sx * (leafW / 2 + 0.075), (leafH + 0.22) / 2, -frameD / 2], m.darkWood);
  addBox(g, leafW + 0.30, 0.20, frameD + 0.02, [0, leafH + 0.12, -(frameD + 0.02) / 2], m.darkWood);
  addBox(g, leafW + 0.44, 0.07, frameD + 0.08, [0, leafH + 0.265, -(frameD + 0.08) / 2], m.walnutBoiserie);
  addBox(g, leafW + 0.30, 0.03, 0.22, [0, 0.015, -0.11], m.walnutBoiserie);
  // Inner reveal strip (a thin darker stop the leaf closes against).
  addBox(g, leafW + 0.02, 0.03, 0.05, [0, leafH + 0.005, -0.05], m.darkVoid);

  // The light behind the door, revealed when it opens. A plain emissive plane just proud of the wall.
  // Warm at the edges, nearly white in the middle and a little brighter toward the top, like a doorway onto daylight.
  const glowMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        vec2 c = (vUv - vec2(0.5, 0.58)) * vec2(1.7, 1.0);
        float d = clamp(length(c) * 1.5, 0.0, 1.0);
        vec3 edge = vec3(3.4, 2.1, 0.95);
        vec3 core = vec3(5.0, 4.4, 3.4);
        fragColor = vec4(mix(core, edge, smoothstep(0.1, 1.0, d)), 1.0);
      }
    `,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(leafW, leafH), glowMat);
  glow.position.set(0, leafH / 2 + 0.02, -0.012);
  glow.rotation.y = Math.PI; // faces the room (-z)
  glow.visible = false;
  g.add(glow);

  // Leaf, hinged on the left jamb (as seen from the room) and swinging into the hall.
  const pivot = new THREE.Group();
  pivot.position.set(-leafW / 2, 0, hingeZ);
  g.add(pivot);
  // `swing` carries everything that moves with the door; `leaf` is the door itself, a sibling of lock and knocker
  // so each one can be its own interaction target.
  const swing = new THREE.Group();
  swing.position.set(leafW / 2, 0.02, 0);
  pivot.add(swing);
  const leaf = tagged('DoorLeaf');
  swing.add(leaf);
  addBox(leaf, leafW, leafH, leafT, [0, leafH / 2, 0], m.walnutBoiserie, null, [0.3, 0.3]);
  // Raised panels, two columns by three rows. Their face is toward -z.
  for (const sx of [-1, 1]) {
    for (const [py, ph] of [[0.46, 0.60], [1.20, 0.74], [1.86, 0.52]]) {
      addBox(leaf, 0.34, ph, 0.022, [sx * 0.235, py, -leafT / 2 - 0.007], m.darkWood, null, [0.3, 0.3]);
      addBox(leaf, 0.27, ph - 0.07, 0.012, [sx * 0.235, py, -leafT / 2 - 0.0165], m.walnutBoiserie, null, [0.3, 0.3]);
    }
  }
  // Brass studs down both stiles.
  const stud = new THREE.SphereGeometry(0.0105, 10, 8);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 11; k++) {
      const st = new THREE.Mesh(stud, m.ormoluGold);
      st.position.set(sx * 0.488, 0.16 + k * 0.196, -leafT / 2 - 0.002);
      st.scale.z = 0.7;
      leaf.add(st);
    }
  }
  // Brass knob and rose above the lock.
  const knobY = 1.19, knobX = 0.365;
  addDisc(leaf, 0.034, 0.010, [knobX, knobY, -0.055], m.antiqueBrass, 24);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 10), m.antiqueBrass);
  stem.rotation.x = Math.PI / 2;
  stem.position.set(knobX, knobY, -0.078);
  leaf.add(stem);
  addBlob(leaf, 0.029, [1, 1, 0.9], [knobX, knobY, -0.106], m.antiqueBrass);
  // Hinges: three brass straps on the hinge edge.
  for (const hy of [0.3, 1.14, 1.98]) addBox(leaf, 0.11, 0.07, 0.008, [-leafW / 2 + 0.06, hy, -leafT / 2 - 0.004], m.antiqueBrass);

  const lock = buildLockPlate(m);
  lock.position.set(knobX, 0.98, -0.050);
  swing.add(lock);
  const knocker = buildHareKnocker(m);
  knocker.position.set(0, 1.86, -leafT / 2);
  swing.add(knocker);

  const ease = (t) => t * t * (3 - 2 * t);
  /** t = 0 closed .. 1 open (about 100 degrees into the hall). */
  function setOpen(t) {
    pivot.rotation.y = ease(Math.min(1, Math.max(0, t))) * 1.75;
    glow.visible = t > 0.001;
  }
  return { group: g, pivot, leaf, lock, knocker, glow, setOpen, height: leafH + 0.3 };
}

// =============================================================================
// THE DESK DRAWER AND THE BRASS BOX
// =============================================================================

/** Where the desk stands (studyParlorBuilder.js buildStudyDeskEnsemble) and where the centre drawer sits in it. */
export const DESK = { pos: [6.95, 0, -8.25], drawerY: 0.65, apronFrontZ: 0.41, travel: 0.30 };

/** Brass box with four digit wheels on the lid and a lid hinged at the back. Origin: bottom centre; front is +z. */
function buildBrassBox(m) {
  const g = tagged('BrassBox');
  const W = 0.19, H = 0.048, D = 0.12, T = 0.008;
  addBox(g, W, T, D, [0, T / 2, 0], m.antiqueBrass);
  addBox(g, W, H, T, [0, H / 2, D / 2 - T / 2], m.antiqueBrass);
  addBox(g, W, H, T, [0, H / 2, -D / 2 + T / 2], m.antiqueBrass);
  for (const sx of [-1, 1]) addBox(g, T, H, D - 2 * T, [sx * (W / 2 - T / 2), H / 2, 0], m.antiqueBrass);
  // A leather cushion inside, so the opened box is not hollow brass and the key lies near the rim.
  addBox(g, W - 2 * T, 0.024, D - 2 * T, [0, T + 0.012, 0], m.oxbloodLeather);
  // Corner studs.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBlob(g, 0.0065, [1, 1, 1], [sx * (W / 2), H - 0.004, sz * (D / 2)], m.ormoluGold);

  // Lid on a back hinge.
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, H, -D / 2);
  g.add(lidPivot);
  addBox(lidPivot, W + 0.008, 0.012, D + 0.008, [0, 0.006, D / 2], m.antiqueBrass);
  addBox(lidPivot, W - 0.03, 0.006, D - 0.03, [0, 0.0135, D / 2], m.ormoluGold);
  addBlob(lidPivot, 0.007, [1, 1, 1], [0, 0.017, D / 2], m.ormoluGold);
  addBox(lidPivot, 0.03, 0.018, 0.008, [0, -0.003, D + 0.003], m.antiqueBrass); // hasp

  // Four digit wheels set across the front of the lid, axes along x, so they read from above.
  const dials = [];
  for (let i = 0; i < 4; i++) {
    const dx = (i - 1.5) * 0.04;
    const dial = new THREE.Group();
    dial.position.set(dx, 0.0185, D * 0.76);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0155, 0.034, 24), m.ormoluGold);
    wheel.rotation.z = Math.PI / 2;
    dial.add(wheel);
    for (let k = 0; k < 10; k++) { // one raised bar per digit
      const a = (k / 10) * Math.PI * 2;
      const bar = new THREE.Mesh(boxGeo(0.034, 0.0045, 0.0034), m.antiqueBrass);
      bar.position.set(0, Math.cos(a) * 0.0157, Math.sin(a) * 0.0157);
      bar.rotation.x = a;
      dial.add(bar);
    }
    addBox(dial, 0.01, 0.003, 0.006, [0, 0.0158, 0], m.darkVoid); // the mark that shows the digit
    lidPivot.add(dial);
    dials.push(dial);
  }
  // Brass bar the wheels sit in.
  addBox(lidPivot, W - 0.05, 0.005, 0.012, [0, 0.0135, D * 0.76 + 0.019], m.antiqueBrass);
  addBox(lidPivot, W - 0.05, 0.005, 0.012, [0, 0.0135, D * 0.76 - 0.019], m.antiqueBrass);
  /** Turn the wheels to show `digits` (array of four numbers). */
  function setDigits(digits) {
    digits.forEach((d, i) => { dials[i].rotation.x = (d / 10) * Math.PI * 2; });
  }
  setDigits([0, 0, 0, 0]);
  /** t = 0 closed .. 1 open. */
  function setLid(t) {
    const e = t * t * (3 - 2 * t);
    lidPivot.rotation.x = -e * 1.85;
  }
  return { group: g, setDigits, setLid, size: { W, H, D } };
}

/**
 * The desk's centre drawer: a front matching the pedestal drawers, a tray that slides out of the apron,
 * and the brass box lying in the tray. Origin at the desk's origin, so add it at DESK.pos.
 * `slide` moves the whole drawer; `body` is the interaction target for the drawer itself, `box.group` for the box.
 */
export function buildDrawer(m) {
  const g = new THREE.Group();
  g.name = 'DeskDrawer';
  g.position.set(...DESK.pos);
  const slide = new THREE.Group();
  g.add(slide);
  const y = DESK.drawerY;
  const fz = DESK.apronFrontZ;

  const body = tagged('DrawerBody');
  slide.add(body);
  // Front, in the same darkwood and brass as the pedestal drawers.
  addBox(body, 0.78, 0.098, 0.022, [0, y, fz + 0.011], m.darkWood);
  addBox(body, 0.70, 0.066, 0.008, [0, y, fz + 0.026], m.walnutBoiserie);
  for (const sx of [-1, 1]) {
    const pull = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.004, 6, 12), m.antiqueBrass);
    pull.position.set(sx * 0.25, y, fz + 0.042);
    body.add(pull);
  }
  // A small, plain lock in the middle: round brass escutcheon and a keyhole.
  addDisc(body, 0.0155, 0.006, [0, y + 0.004, fz + 0.033], m.antiqueBrass, 24);
  addDisc(body, 0.0048, 0.004, [0, y + 0.0065, fz + 0.0365], m.darkVoid, 14);
  addBox(body, 0.0026, 0.011, 0.004, [0, y - 0.003, fz + 0.0365], m.darkVoid);
  // Tray: a floor and two sides running back into the apron. Hidden inside the solid apron until it slides out.
  const trayLen = 0.38;
  const tray = new THREE.Group();
  tray.visible = false;
  body.add(tray);
  addBox(tray, 0.76, 0.012, trayLen, [0, y - 0.044, fz - trayLen / 2], m.walnutBoiserie);
  for (const sx of [-1, 1]) addBox(tray, 0.012, 0.075, trayLen, [sx * 0.374, y - 0.0065, fz - trayLen / 2], m.darkWood);
  addBox(tray, 0.76, 0.012, 0.006, [0, y - 0.044, fz + 0.006], m.darkWood);
  addBox(tray, 0.74, 0.003, trayLen - 0.02, [0, y - 0.0365, fz - trayLen / 2], m.greenLeather);

  // The dark opening the tray slides out of.
  const opening = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.098), m.darkVoid);
  opening.position.set(0, y, fz + 0.0015);
  opening.visible = false;
  g.add(opening);

  const box = buildBrassBox(m);
  box.group.position.set(0.01, y - 0.0385, fz - 0.11);
  box.group.rotation.y = 0.05;
  box.group.visible = false;
  slide.add(box.group);

  /** t = 0 closed .. 1 fully out. */
  function setSlide(t) {
    const e = 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
    slide.position.z = e * DESK.travel;
    const open = t > 0.001;
    tray.visible = open;
    opening.visible = open;
  }
  return { group: g, slide, body, box, setSlide };
}

/** The closed oak door in the hall's west recess, facing +x. `setRattle(metres, turn)` shakes the leaf and works the latch ring. */
export function buildWestDoor(m) {
  const g = new THREE.Group();
  g.name = 'WestDoor';
  g.position.set(-3.70, 0, -9.20);
  const leaf = new THREE.Group();
  g.add(leaf);
  addBox(leaf, 0.036, 2.50, 1.14, [0, 1.27, 0], m.darkWood, null, [0.45, 0.35]);
  for (const z of [-0.285, 0.285]) for (const [y, h] of [[0.50, 0.66], [1.30, 0.74], [2.05, 0.56]]) {
    addBox(leaf, 0.020, h, 0.42, [0.022, y, z], m.walnutBoiserie, null, [0.3, 0.3]);
    addBox(leaf, 0.012, h - 0.09, 0.33, [0.034, y, z], m.darkWood, null, [0.3, 0.3]);
  }
  for (const y of [0.24, 2.36]) addBox(leaf, 0.008, 0.045, 0.92, [0.022, y, -0.09], m.wroughtIron); // strap hinges
  addBox(leaf, 0.007, 0.26, 0.085, [0.0215, 1.10, 0.49], m.antiqueBrass);
  addBox(leaf, 0.004, 0.030, 0.009, [0.0262, 1.03, 0.49], m.darkVoid);
  const ring = new THREE.Group();
  ring.position.set(0.034, 1.16, 0.49);
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0048, 10, 28), m.antiqueBrass);
  hoop.rotation.y = Math.PI / 2;
  hoop.position.y = -0.032;
  ring.add(hoop, new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 10), m.antiqueBrass));
  leaf.add(ring);
  return { group: g, leaf, setRattle(d, turn) { leaf.position.x = d; ring.rotation.x = turn * 0.9; } };
}
