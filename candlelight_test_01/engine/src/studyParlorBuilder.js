import * as THREE from '../vendor/three.module.min.js';

/**
 * Phase 3 Procedural 3D Builder for:
 *   - Zone B: Dark Mahogany Library Study (X: 4.04..9.84, Z: -11.40..-5.20, Y: 0..3.70)
 *   - Zone C: Walnut-Paneled Parlor Alcove (X: 4.04..9.24, Z: -5.20..0.00, Y: 0..3.65)
 *
 * Matches ref_02_manor_library_study.png and ref_03_manor_parlor_corner.png.
 * Returns { opaqueGroup, flameGroup } so animated hearth fire, 6-arm brass chandelier bulbs,
 * banker lamp diffuser, beaded parlor pendant, and parlor candle render cleanly in the HDR pass.
 */

function makeBox(w, h, d, uvU = 1, uvV = 1) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny > 0.5) uv.setXY(i, (x + w * 0.5) * uvU, (z + d * 0.5) * uvV);
    else if (nx > 0.5) uv.setXY(i, (z + d * 0.5) * uvU, (y + h * 0.5) * uvV);
    else uv.setXY(i, (x + w * 0.5) * uvU, (y + h * 0.5) * uvV);
  }
  return geo;
}

function addBox(parent, w, h, d, pos, mat, uvU = 0.5, uvV = 0.5, rot = null) {
  const m = new THREE.Mesh(makeBox(w, h, d, uvU, uvV), mat);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}

// =============================================================================
// OBJ_07: BUILT-IN FLOOR-TO-CEILING MAHOGANY BOOKCASE UNIT
// =============================================================================
function buildBookcaseRun(parent, length, height, depth, bays, pos, rotY, materials) {
  const g = new THREE.Group();
  g.position.set(...pos);
  g.rotation.y = rotY;

  const baseH = 0.82;
  const topH = 0.16;
  const shelfSpace = (height - baseH - topH) / 6.0;

  // Base wainscot cabinet
  addBox(g, length, baseH, depth + 0.04, [0, baseH * 0.5, 0.02], materials.walnutBoiserie, 0.5, 0.5);
  // Base molding ledge
  addBox(g, length + 0.04, 0.05, depth + 0.08, [0, baseH + 0.025, 0.04], materials.darkWood, 0.5, 0.5);
  // Top crown cornice
  addBox(g, length + 0.06, topH, depth + 0.10, [0, height - topH * 0.5, 0.05], materials.darkWood, 0.5, 0.5);

  // Textured antique book spines backing plane recessed inside shelves
  const spineGeo = new THREE.PlaneGeometry(length - 0.12, height - baseH - topH - 0.08);
  const sUv = spineGeo.attributes.uv;
  for (let i = 0; i < sUv.count; i++) {
    sUv.setXY(i, sUv.getX(i) * (length / 1.45), sUv.getY(i) * 1.9);
  }
  const spineMesh = new THREE.Mesh(spineGeo, materials.bookSpines);
  spineMesh.position.set(0, baseH + (height - baseH - topH) * 0.5, depth * 0.42);
  g.add(spineMesh);

  // Horizontal shelves
  for (let s = 0; s <= 6; s++) {
    const sy = baseH + s * shelfSpace;
    addBox(g, length - 0.04, 0.035, depth + 0.03, [0, sy, 0.015], materials.darkWood, 0.6, 0.6);
  }

  // Vertical fluted pilasters dividing bays
  for (let b = 0; b <= bays; b++) {
    const px = -length * 0.5 + (b / bays) * length;
    addBox(g, 0.11, height - baseH - topH, depth + 0.06, [px, baseH + (height - baseH - topH) * 0.5, 0.03], materials.walnutBoiserie, 0.5, 0.4);
    // Brass Corinthian capital accent
    addBox(g, 0.14, 0.08, depth + 0.08, [px, height - topH - 0.04, 0.035], materials.antiqueBrass, 1.0, 1.0);
  }

  parent.add(g);
}

// =============================================================================
// OBJ_05: TUDOR-ARCH CARVED LIMESTONE FIREPLACE, LOG GRATE & LIVING HEARTH FIRE
// =============================================================================
function buildTudorFireplace(opaqueParent, flameParent, pos, materials) {
  const g = new THREE.Group();
  g.position.set(...pos);

  // Hearth stone slab on floor
  addBox(g, 2.02, 0.06, 0.72, [0, 0.03, 0.34], materials.limestone, 0.6, 0.6);

  // Left & Right carved limestone piers (opening width 1.12m, height 0.98m)
  addBox(g, 0.32, 1.44, 0.44, [-0.72, 0.72, 0.22], materials.limestone, 0.6, 0.6);
  addBox(g, 0.32, 1.44, 0.44, [ 0.72, 0.72, 0.22], materials.limestone, 0.6, 0.6);
  // Inner stepped stone jambs
  addBox(g, 0.10, 1.02, 0.36, [-0.54, 0.51, 0.20], materials.limestone, 0.6, 0.6);
  addBox(g, 0.10, 1.02, 0.36, [ 0.54, 0.51, 0.20], materials.limestone, 0.6, 0.6);

  // Pointed Tudor-arch spandrels & lintel
  addBox(g, 1.76, 0.38, 0.44, [0, 1.24, 0.22], materials.limestone, 0.5, 0.5);
  // Angled arch haunches
  addBox(g, 0.34, 0.14, 0.34, [-0.42, 0.99, 0.22], materials.limestone, 0.6, 0.6, [0, 0, 0.28]);
  addBox(g, 0.34, 0.14, 0.34, [ 0.42, 0.99, 0.22], materials.limestone, 0.6, 0.6, [0, 0, -0.28]);

  // Stepped carved limestone mantel shelf
  addBox(g, 1.96, 0.09, 0.54, [0, 1.48, 0.26], materials.limestone, 0.5, 0.5);
  addBox(g, 1.84, 0.06, 0.48, [0, 1.41, 0.24], materials.limestone, 0.5, 0.5);

  // Sooty recessed firebrick back & side cheeks
  addBox(g, 1.12, 1.02, 0.08, [0, 0.51, 0.04], materials.darkVoid, 0.8, 0.8);
  addBox(g, 0.08, 1.02, 0.38, [-0.52, 0.51, 0.20], materials.darkVoid, 0.8, 0.8);
  addBox(g, 0.08, 1.02, 0.38, [ 0.52, 0.51, 0.20], materials.darkVoid, 0.8, 0.8);

  // Wrought-iron log grate & andirons
  addBox(g, 0.78, 0.03, 0.30, [0, 0.14, 0.26], materials.wroughtIron, 1, 1);
  for (let k = -3; k <= 3; k++) {
    addBox(g, 0.022, 0.16, 0.022, [k * 0.11, 0.20, 0.40], materials.wroughtIron, 1, 1);
  }
  for (const sx of [-0.39, 0.39]) {
    addBox(g, 0.04, 0.32, 0.04, [sx, 0.18, 0.42], materials.wroughtIron, 1, 1);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), materials.wroughtIron);
    finial.position.set(sx, 0.35, 0.42);
    g.add(finial);
  }

  // Charred oak firewood logs
  const logGeo = new THREE.CylinderGeometry(0.055, 0.062, 0.62, 10);
  logGeo.rotateZ(Math.PI / 2);
  const log1 = new THREE.Mesh(logGeo, materials.darkWood);
  log1.position.set(-0.04, 0.21, 0.24);
  log1.rotation.y = 0.14;
  g.add(log1);
  const log2 = new THREE.Mesh(logGeo, materials.darkWood);
  log2.position.set(0.05, 0.25, 0.31);
  log2.rotation.set(0.08, -0.22, 0.12);
  g.add(log2);
  const log3 = new THREE.Mesh(logGeo, materials.darkWood);
  log3.position.set(-0.02, 0.30, 0.26);
  log3.rotation.set(-0.1, 0.35, -0.18);
  g.add(log3);

  opaqueParent.add(g);

  // Animated Glowing Ember Bed + Living Multi-Tongue Hearth Fire in flameParent
  const fg = new THREE.Group();
  fg.position.set(...pos);

  // Glowing ember coals bed
  const emberGeo = new THREE.BoxGeometry(0.68, 0.07, 0.24);
  const emberMesh = new THREE.Mesh(emberGeo, materials.hearthFire);
  emberMesh.position.set(0, 0.16, 0.27);
  fg.add(emberMesh);

  // 7 overlapping sculpted flame tongues rising organically above the logs
  const tongueConfigs = [
    { x: -0.20, y: 0.36, z: 0.27, sx: 0.14, sy: 0.26, sz: 0.10, ry: 0.2 },
    { x: -0.09, y: 0.44, z: 0.28, sx: 0.17, sy: 0.38, sz: 0.12, ry: -0.3 },
    { x:  0.02, y: 0.48, z: 0.26, sx: 0.19, sy: 0.44, sz: 0.13, ry: 0.5 },
    { x:  0.13, y: 0.41, z: 0.28, sx: 0.15, sy: 0.34, sz: 0.11, ry: -0.6 },
    { x:  0.22, y: 0.34, z: 0.27, sx: 0.12, sy: 0.24, sz: 0.09, ry: 0.4 },
    { x: -0.04, y: 0.38, z: 0.32, sx: 0.15, sy: 0.30, sz: 0.10, ry: 1.1 },
    { x:  0.08, y: 0.36, z: 0.23, sx: 0.14, sy: 0.28, sz: 0.10, ry: -1.0 },
  ];
  const tongueBase = new THREE.ConeGeometry(0.5, 1.0, 10, 8);
  for (const tc of tongueConfigs) {
    const m = new THREE.Mesh(tongueBase, materials.hearthFire);
    m.position.set(tc.x, tc.y, tc.z);
    m.scale.set(tc.sx, tc.sy, tc.sz);
    m.rotation.y = tc.ry;
    fg.add(m);
  }
  flameParent.add(fg);
}

// =============================================================================
// OBJ_02: VICTORIAN 6-ARM ANTIQUE BRASS CHANDELIER (Zone B Study)
// =============================================================================
function buildVictorianBrassChandelier(opaqueParent, flameParent, spec, materials) {
  const center = spec.zone_b_lights.chandelier_center;
  const g = new THREE.Group();
  const fg = new THREE.Group();

  // Ceiling medallion & wrought-brass suspension chain from Y=3.70 down to baluster top
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.04, 20), materials.antiqueBrass);
  rose.position.set(center[0], 3.68, center[2]);
  g.add(rose);

  const chainGeo = new THREE.TorusGeometry(0.016, 0.0045, 6, 12);
  for (let i = 0; i < 16; i++) {
    const link = new THREE.Mesh(chainGeo, materials.antiqueBrass);
    link.position.set(center[0], 3.65 - i * 0.028, center[2]);
    link.rotation.y = (i % 2) * (Math.PI / 2);
    g.add(link);
  }

  // Turned central brass baluster (LatheGeometry)
  const balPts = [
    new THREE.Vector2(0.00, 0.00),
    new THREE.Vector2(0.025, 0.03),
    new THREE.Vector2(0.016, 0.07),
    new THREE.Vector2(0.105, 0.15),
    new THREE.Vector2(0.115, 0.21),
    new THREE.Vector2(0.055, 0.28),
    new THREE.Vector2(0.032, 0.42),
    new THREE.Vector2(0.052, 0.48),
    new THREE.Vector2(0.028, 0.56),
    new THREE.Vector2(0.042, 0.64),
    new THREE.Vector2(0.018, 0.70),
    new THREE.Vector2(0.00, 0.72),
  ];
  const baluster = new THREE.Mesh(new THREE.LatheGeometry(balPts, 24), materials.antiqueBrass);
  baluster.position.set(center[0], center[1] - 0.34, center[2]);
  g.add(baluster);

  // 6 radial S-curve brass arms + catenary chains + bobeches + wax sleeves + glowing flames
  const bobPts = [
    new THREE.Vector2(0.00, 0.00),
    new THREE.Vector2(0.026, 0.01),
    new THREE.Vector2(0.058, 0.026),
    new THREE.Vector2(0.052, 0.034),
    new THREE.Vector2(0.018, 0.018),
  ];
  const bobGeo = new THREE.LatheGeometry(bobPts, 18);
  const sleeveGeo = new THREE.CylinderGeometry(0.013, 0.014, 0.078, 12);
  const bulbGeo = new THREE.SphereGeometry(0.019, 10, 10);
  bulbGeo.scale(0.72, 1.55, 0.72);

  for (const c of spec.zone_b_lights.chandelier_candles) {
    const fx = c.flame_pos[0], fy = c.flame_pos[1], fz = c.flame_pos[2];
    const dx = fx - center[0], dz = fz - center[2];
    const r = Math.hypot(dx, dz);
    const ux = dx / r, uz = dz / r;

    // Swept cubic Bézier S-scroll brass arm from central urn to bobeche
    const p0 = new THREE.Vector3(center[0] + ux * 0.09, center[1] - 0.16, center[2] + uz * 0.09);
    const p1 = new THREE.Vector3(center[0] + ux * 0.24, center[1] - 0.30, center[2] + uz * 0.24);
    const p2 = new THREE.Vector3(center[0] + ux * 0.44, center[1] - 0.22, center[2] + uz * 0.44);
    const p3 = new THREE.Vector3(fx, fy - 0.105, fz);
    const armCurve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 18, 0.009, 8, false), materials.antiqueBrass));

    // Decorative catenary brass chain from upper collar down to arm mid-point
    const c0 = new THREE.Vector3(center[0] + ux * 0.04, center[1] + 0.16, center[2] + uz * 0.04);
    const c1 = new THREE.Vector3(center[0] + ux * 0.19, center[1] - 0.04, center[2] + uz * 0.19);
    const c2 = new THREE.Vector3(center[0] + ux * 0.31, center[1] - 0.16, center[2] + uz * 0.31);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(c0, c1, c2), 12, 0.004, 6, false), materials.antiqueBrass));

    // Bobeche saucer + wax sleeve
    const bob = new THREE.Mesh(bobGeo, materials.antiqueBrass);
    bob.position.set(fx, fy - 0.115, fz);
    g.add(bob);

    const sleeve = new THREE.Mesh(sleeveGeo, materials.meltedBeeswax);
    sleeve.position.set(fx, fy - 0.055, fz);
    g.add(sleeve);

    // Emissive warm candle flame bulb
    const flame = new THREE.Mesh(bulbGeo, materials.warmEmitter);
    flame.position.set(fx, fy, fz);
    fg.add(flame);
  }

  opaqueParent.add(g);
  flameParent.add(fg);
}

// =============================================================================
// OBJ_03, OBJ_04, OBJ_06, OBJ_14: MAHOGANY DESK, BANKER LAMP, CHAIR & PROPS
// =============================================================================
function buildStudyDeskEnsemble(opaqueParent, flameParent, pos, materials) {
  const g = new THREE.Group();
  g.position.set(...pos);

  // Twin pedestals (W=0.46, H=0.72, D=0.86)
  for (const sx of [-0.66, 0.66]) {
    addBox(g, 0.48, 0.07, 0.90, [sx, 0.035, 0], materials.darkWood, 0.6, 0.6); // plinth
    addBox(g, 0.44, 0.65, 0.84, [sx, 0.39, 0], materials.walnutBoiserie, 0.5, 0.5);
    // 4 drawer fronts + brass pulls on front (+Z) side
    for (let d = 0; d < 4; d++) {
      const dy = 0.16 + d * 0.145;
      addBox(g, 0.36, 0.12, 0.02, [sx, dy, 0.425], materials.darkWood, 0.5, 0.5);
      const pull = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.004, 6, 12), materials.antiqueBrass);
      pull.position.set(sx, dy, 0.442);
      g.add(pull);
    }
  }
  // Center knee-hole frieze drawer & back modesty panel
  addBox(g, 0.88, 0.13, 0.82, [0, 0.65, 0], materials.walnutBoiserie, 0.5, 0.5);
  addBox(g, 0.88, 0.52, 0.05, [0, 0.33, -0.36], materials.darkWood, 0.5, 0.5);
  // Molded mahogany desktop & inlaid forest-green leather blotter
  addBox(g, 1.88, 0.055, 0.94, [0, 0.752, 0], materials.darkWood, 0.5, 0.5);
  addBox(g, 1.64, 0.008, 0.74, [0, 0.782, 0], materials.greenLeather, 0.6, 0.6);

  // OBJ_14: Desk Props — stacked leather books, unfurled parchment scroll, crystal inkwell
  addBox(g, 0.24, 0.042, 0.17, [-0.62, 0.805, 0.18], materials.bookSpines, 1, 1, [0, 0.18, 0]);
  addBox(g, 0.22, 0.036, 0.16, [-0.61, 0.844, 0.17], materials.bookSpines, 1, 1, [0, 0.04, 0]);
  addBox(g, 0.23, 0.038, 0.17, [ 0.44, 0.803, -0.22], materials.bookSpines, 1, 1, [0, -0.14, 0]);
  // Warm parchment scroll (high-albedo GI bounce!)
  addBox(g, 0.42, 0.006, 0.28, [0.06, 0.789, 0.04], materials.parchment, 1, 1, [0, 0.08, 0]);
  const scrollRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.30, 12), materials.parchment);
  scrollRoll.rotation.x = Math.PI / 2;
  scrollRoll.position.set(-0.14, 0.804, 0.04);
  g.add(scrollRoll);
  // Inkwell
  const inkwell = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.045, 8), materials.antiqueBrass);
  inkwell.position.set(-0.30, 0.808, 0.18);
  g.add(inkwell);

  // OBJ_04: Spun Antique Brass Dome Banker Lamp (at local [+0.77, 0.78, -0.15] -> world [7.72, 1.12, -8.40])
  const lx = 0.77, lz = -0.15;
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.078, 0.03, 20), materials.antiqueBrass);
  lampBase.position.set(lx, 0.795, lz);
  g.add(lampBase);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.013, 0.36, 12), materials.antiqueBrass);
  lampStem.position.set(lx, 0.98, lz);
  g.add(lampStem);
  const domePts = [
    new THREE.Vector2(0.00, 0.14),
    new THREE.Vector2(0.05, 0.135),
    new THREE.Vector2(0.11, 0.105),
    new THREE.Vector2(0.145, 0.045),
    new THREE.Vector2(0.15, 0.00),
  ];
  const lampDome = new THREE.Mesh(new THREE.LatheGeometry(domePts, 24), materials.antiqueBrass);
  lampDome.position.set(lx, 1.11, lz);
  g.add(lampDome);

  // Emissive warm bulb diffuser tucked under brass dome
  const lampGlow = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), materials.warmEmitter);
  lampGlow.position.set(pos[0] + lx, pos[1] + 1.12, pos[2] + lz);
  flameParent.add(lampGlow);

  // OBJ_06: Carved Damask Study Armchair behind desk (offset right so hearth fire is unobstructed)
  const ch = new THREE.Group();
  ch.position.set(0.28, 0, -0.82);
  ch.rotation.y = -0.22;
  for (const [cx, cz] of [[-0.28, -0.26], [0.28, -0.26], [-0.28, 0.26], [0.28, 0.26]]) {
    addBox(ch, 0.05, 0.44, 0.05, [cx, 0.22, cz], materials.darkWood, 0.8, 0.8);
  }
  addBox(ch, 0.62, 0.11, 0.58, [0, 0.46, 0], materials.damaskFabric, 1, 1);
  addBox(ch, 0.62, 0.62, 0.10, [0, 0.79, -0.25], materials.damaskFabric, 1, 1);
  addBox(ch, 0.07, 0.24, 0.52, [-0.30, 0.60, 0], materials.darkWood, 0.8, 0.8);
  addBox(ch, 0.07, 0.24, 0.52, [ 0.30, 0.60, 0], materials.darkWood, 0.8, 0.8);
  g.add(ch);

  opaqueParent.add(g);
}

// =============================================================================
// ZONE C HERO OBJECTS: ARMCHAIR (OBJ_08), BRONZE HARE (OBJ_09), TEA TABLE (OBJ_10),
// PORTRAIT (OBJ_11), FRINGED PENDANT (OBJ_12), PARLOR PALM (OBJ_13), VELVET DRAPES
// =============================================================================
function buildParlorHeroObjects(opaqueParent, flameParent, spec, materials) {
  const g = new THREE.Group();

  // OBJ_11: Gilded Baroque Portrait Frame + Oil Canvas on South Wall (X=6.65, Y=2.15, Z=-0.06)
  const pf = new THREE.Group();
  pf.position.set(6.65, 2.18, -0.07);
  // Oil portrait canvas facing -Z (into the Parlor)
  const canvasGeo = new THREE.PlaneGeometry(0.96, 1.26);
  const canvasMesh = new THREE.Mesh(canvasGeo, materials.oilPortrait);
  canvasMesh.rotation.y = Math.PI;
  canvasMesh.position.z = -0.025;
  pf.add(canvasMesh);
  // Stepped gilded baroque frame bars
  addBox(pf, 1.18, 0.11, 0.09, [0,  0.68, 0], materials.ormoluGold, 1.2, 0.6);
  addBox(pf, 1.18, 0.11, 0.09, [0, -0.68, 0], materials.ormoluGold, 1.2, 0.6);
  addBox(pf, 0.11, 1.44, 0.09, [-0.535, 0, 0], materials.ormoluGold, 0.6, 1.4);
  addBox(pf, 0.11, 1.44, 0.09, [ 0.535, 0, 0], materials.ormoluGold, 0.6, 1.4);
  g.add(pf);

  // OBJ_08: Baroque Gilded-Crest Tufted Leather Armchair (X=6.65, Z=-1.18, facing -Z)
  const chair = new THREE.Group();
  chair.position.set(6.65, 0, -1.18);
  chair.rotation.y = Math.PI + 0.06;
  for (const [cx, cz] of [[-0.31, -0.29], [0.31, -0.29], [-0.31, 0.29], [0.31, 0.29]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.020, 0.42, 10), materials.darkWood);
    leg.position.set(cx, 0.21, cz);
    chair.add(leg);
  }
  addBox(chair, 0.68, 0.14, 0.64, [0, 0.44, 0.02], materials.espressoLeather, 1, 1);
  addBox(chair, 0.66, 0.66, 0.13, [0, 0.80, -0.26], materials.espressoLeather, 1, 1);
  // Carved walnut & gilded baroque crest crowning the backrest
  const crest = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.032, 8, 18, Math.PI), materials.ormoluGold);
  crest.position.set(0, 1.10, -0.25);
  chair.add(crest);
  // Rolled leather & walnut arms
  for (const sx of [-0.34, 0.34]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.56, 10), materials.espressoLeather);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(sx, 0.62, 0.02);
    chair.add(arm);
  }
  g.add(chair);

  // OBJ_09: Bronze Leaping Hare on Fluted Stone Pedestal (X=5.42, Z=-1.08)
  const ped = new THREE.Group();
  ped.position.set(5.42, 0, -1.08);
  addBox(ped, 0.42, 0.14, 0.42, [0, 0.07, 0], materials.limestone, 0.8, 0.8);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.86, 16), materials.limestone);
  col.position.set(0, 0.57, 0);
  ped.add(col);
  addBox(ped, 0.38, 0.10, 0.38, [0, 1.05, 0], materials.limestone, 0.8, 0.8);
  // Sculpted leaping patinated bronze hare
  const hare = new THREE.Group();
  hare.position.set(0, 1.12, 0);
  hare.rotation.y = 0.65;
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), materials.darkBronze);
  torso.scale.set(0.75, 1.55, 0.85);
  torso.position.set(0, 0.17, 0);
  torso.rotation.x = -0.35;
  hare.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), materials.darkBronze);
  head.scale.set(0.85, 0.95, 1.25);
  head.position.set(0, 0.32, -0.06);
  hare.add(head);
  for (const ex of [-0.022, 0.022]) {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.014, 0.13, 8), materials.darkBronze);
    ear.position.set(ex, 0.41, -0.03);
    ear.rotation.x = 0.25;
    hare.add(ear);
  }
  for (const lx of [-0.045, 0.045]) {
    const hind = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.014, 0.16, 8), materials.darkBronze);
    hind.position.set(lx, 0.07, 0.04);
    hare.add(hind);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.010, 0.15, 8), materials.darkBronze);
    fore.position.set(lx, 0.26, -0.11);
    fore.rotation.x = -0.9;
    hare.add(fore);
  }
  ped.add(hare);
  g.add(ped);

  // OBJ_10: Ornate Round Mahogany Tea Table + Glazed Porcelain Teacups (X=7.42, Z=-1.92)
  const buildTeaTable = (tx, tz, withCups) => {
    const tt = new THREE.Group();
    tt.position.set(tx, 0, tz);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.29, 0.035, 24), materials.walnutBoiserie);
    top.position.y = 0.65;
    tt.add(top);
    const shelf = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.025, 20), materials.darkWood);
    shelf.position.y = 0.20;
    tt.add(shelf);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.013, 0.64, 10), materials.darkWood);
      leg.position.set(Math.cos(a) * 0.21, 0.32, Math.sin(a) * 0.21);
      tt.add(leg);
    }
    if (withCups) {
      for (const [cx, cz] of [[-0.08, 0.04], [0.09, -0.04]]) {
        const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.042, 0.012, 16), materials.porcelain);
        saucer.position.set(cx, 0.674, cz);
        tt.add(saucer);
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.026, 0.055, 16), materials.porcelain);
        cup.position.set(cx, 0.706, cz);
        tt.add(cup);
      }
    }
    g.add(tt);
  };
  buildTeaTable(7.42, -1.92, true);
  // Left parlor side table with open book & intimate glowing accent candle
  buildTeaTable(5.25, -1.85, false);
  const cHolder = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.055, 0.04, 16), materials.antiqueBrass);
  cHolder.position.set(5.25, 0.69, -1.85);
  g.add(cHolder);
  const cStick = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.16, 12), materials.meltedBeeswax);
  cStick.position.set(5.25, 0.79, -1.85);
  g.add(cStick);
  const cFlame = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), materials.warmEmitter);
  cFlame.scale.set(0.65, 1.6, 0.65);
  cFlame.position.set(...spec.zone_c_lights.accent_lamp.pos);
  flameParent.add(cFlame);

  // OBJ_13: Potted Parlor Palm in Carved Stone Urn (X=8.16, Z=-1.08)
  const palm = new THREE.Group();
  palm.position.set(8.16, 0, -1.08);
  const urnPts = [
    new THREE.Vector2(0.00, 0.00), new THREE.Vector2(0.20, 0.00), new THREE.Vector2(0.14, 0.12),
    new THREE.Vector2(0.12, 0.24), new THREE.Vector2(0.26, 0.44), new THREE.Vector2(0.29, 0.64),
    new THREE.Vector2(0.25, 0.68), new THREE.Vector2(0.00, 0.60),
  ];
  palm.add(new THREE.Mesh(new THREE.LatheGeometry(urnPts, 20), materials.limestone));
  for (let f = 0; f < 18; f++) {
    const ang = (f / 18) * Math.PI * 2 + (f % 3) * 0.2;
    const hFrond = 0.95 + (f % 4) * 0.24;
    const reach = 0.42 + (f % 3) * 0.18;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0.62, 0),
      new THREE.Vector3(Math.cos(ang) * reach * 0.55, 0.62 + hFrond, Math.sin(ang) * reach * 0.55),
      new THREE.Vector3(Math.cos(ang) * reach, 0.62 + hFrond * 0.68, Math.sin(ang) * reach)
    );
    palm.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.012, 5, false), materials.palmFrond));
    // Leaf blade fan along upper half of frond
    for (let l = 4; l <= 9; l++) {
      const pt = curve.getPoint(l / 10);
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.026), materials.palmFrond);
      leaf.position.copy(pt);
      leaf.rotation.set(0.35, -ang + Math.PI * 0.5, (l % 2 === 0 ? 0.4 : -0.4));
      palm.add(leaf);
    }
  }
  g.add(palm);

  // Heavy Gathered Champagne Velvet Drapery Bay on East Wall (X=9.14, Z=-2.60, sealing alcove)
  const drapeGroup = new THREE.Group();
  drapeGroup.position.set(9.12, 0, -2.60);
  // Brass curtain rod
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.60, 10), materials.antiqueBrass);
  rod.rotation.x = Math.PI / 2;
  rod.position.set(-0.04, 3.24, 0);
  drapeGroup.add(rod);
  // Sculpted vertical undulating curtain pleats
  const pleatGeo = new THREE.CylinderGeometry(0.068, 0.082, 3.22, 10);
  for (let p = 0; p < 18; p++) {
    const pz = -1.18 + (p / 17) * 2.36;
    const pleat = new THREE.Mesh(pleatGeo, materials.velvetDrape);
    pleat.position.set((p % 2) * 0.035, 1.61, pz);
    pleat.scale.set(0.75, 1.0, 1.15);
    drapeGroup.add(pleat);
  }
  g.add(drapeGroup);

  // OBJ_12: Beaded Fringed Vintage Hanging Pendant Lamp (X=8.25, Y=2.22, Z=-2.35)
  const pPos = spec.zone_c_lights.pendant_lamp.pos;
  const pChain = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 3.65 - (pPos[1] + 0.16), 8), materials.antiqueBrass);
  pChain.position.set(pPos[0], (3.65 + pPos[1] + 0.16) * 0.5, pPos[2]);
  g.add(pChain);
  const pCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.11, 0.09, 16), materials.antiqueBrass);
  pCrown.position.set(pPos[0], pPos[1] + 0.14, pPos[2]);
  g.add(pCrown);
  const pShade = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, 0.16, 20, 1, true), materials.amberGlass);
  pShade.position.set(pPos[0], pPos[1] + 0.02, pPos[2]);
  flameParent.add(pShade);
  const pCore = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), materials.warmEmitter);
  pCore.position.set(pPos[0], pPos[1] + 0.01, pPos[2]);
  flameParent.add(pCore);
  // Silk fringe rim
  const pFringe = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.195, 0.075, 24, 1, true), materials.ormoluGold);
  pFringe.position.set(pPos[0], pPos[1] - 0.095, pPos[2]);
  g.add(pFringe);

  opaqueParent.add(g);
}

// =============================================================================
// MAIN EXPORT: BUILD CONNECTED ZONE B (LIBRARY STUDY) + ZONE C (PARLOR ALCOVE)
// =============================================================================
export function buildStudyAndParlor(spec, materials) {
  const opaqueGroup = new THREE.Group();
  opaqueGroup.name = 'LibraryStudyAndParlor';
  const flameGroup = new THREE.Group();
  flameGroup.name = 'StudyParlorFlames';

  const makePlane = (w, h, repU, repV, pos, rotX, rotY, mat) => {
    const geo = new THREE.PlaneGeometry(w, h, Math.max(4, Math.round(w * 2)), Math.max(4, Math.round(h * 2)));
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * repU, uv.getY(i) * repV);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.rotation.set(rotX, rotY, 0);
    opaqueGroup.add(m);
    return m;
  };

  // ===========================================================================
  // ZONE B — Dark Mahogany Library Study (X: 4.04..9.84, Z: -11.40..-5.20, Y: 0..3.70)
  // ===========================================================================
  const BX0 = 4.04, BX1 = 9.84, BZ0 = -11.40, BZ1 = -5.20, BH = 3.70;
  const BW = BX1 - BX0; // 5.80
  const BD = BZ1 - BZ0; // 6.20

  // Hardwood floor + Rectangular Crimson Persian Rug + Dark Walnut Ceiling
  makePlane(BW, BD, 3.0, 3.2, [BX0 + BW * 0.5, 0.0, BZ0 + BD * 0.5], -Math.PI / 2, 0, materials.hardwoodFloor);
  makePlane(3.40, 4.50, 1.0, 1.25, [6.95, 0.008, -8.25], -Math.PI / 2, 0, materials.persianRug);
  makePlane(BW, BD, 2.5, 2.5, [BX0 + BW * 0.5, BH, BZ0 + BD * 0.5], Math.PI / 2, 0, materials.walnutBoiserie);

  // Zone B West Wall (X = 4.04, facing +X) split cleanly around open doorway Z in [-9.80, -8.60], Y in [0, 2.58]
  makePlane(3.40, BH, 1.4, 1.0, [BX0, BH * 0.5, -6.90], 0, Math.PI / 2, materials.walnutBoiserie);
  makePlane(1.60, BH, 0.7, 1.0, [BX0, BH * 0.5, -10.60], 0, Math.PI / 2, materials.walnutBoiserie);
  makePlane(1.20, BH - 2.58, 0.5, 0.35, [BX0, 2.58 + (BH - 2.58) * 0.5, -9.20], 0, Math.PI / 2, materials.walnutBoiserie);

  // Zone B North Wall (Z = -11.40, facing +Z) & East Wall (X = 9.84, facing -X)
  makePlane(BW, BH, 2.4, 1.0, [BX0 + BW * 0.5, BH * 0.5, BZ0], 0, 0, materials.walnutBoiserie);
  makePlane(BD, BH, 2.6, 1.0, [BX1, BH * 0.5, BZ0 + BD * 0.5], 0, -Math.PI / 2, materials.walnutBoiserie);

  // Stepped Mahogany Crown Molding around Study ceiling
  addBox(opaqueGroup, BW, 0.16, 0.16, [BX0 + BW * 0.5, BH - 0.08, BZ0 + 0.08], materials.darkWood);
  addBox(opaqueGroup, 0.16, 0.16, BD, [BX0 + 0.08, BH - 0.08, BZ0 + BD * 0.5], materials.darkWood);
  addBox(opaqueGroup, 0.16, 0.16, BD, [BX1 - 0.08, BH - 0.08, BZ0 + BD * 0.5], materials.darkWood);

  // Built-in Floor-to-Ceiling Mahogany Bookcases (OBJ_07)
  buildBookcaseRun(opaqueGroup, 5.70, 3.54, 0.36, 4, [BX1 - 0.18, 0, -8.30], -Math.PI / 2, materials);
  buildBookcaseRun(opaqueGroup, 2.32, 3.54, 0.36, 2, [8.30, 0, BZ0 + 0.18], 0, materials);
  buildBookcaseRun(opaqueGroup, 2.85, 3.54, 0.36, 2, [BX0 + 0.18, 0, -6.95], Math.PI / 2, materials);

  // Tudor Limestone Fireplace + Hearth Fire (OBJ_05)
  buildTudorFireplace(opaqueGroup, flameGroup, [5.96, 0, BZ0], materials);

  // Mahogany Twin-Pedestal Writing Desk, Banker Lamp, Study Armchair & Desk Props (OBJ_03, 04, 06, 14)
  buildStudyDeskEnsemble(opaqueGroup, flameGroup, [6.95, 0, -8.25], materials);

  // Victorian 6-Arm Antique Brass Chandelier (OBJ_02)
  buildVictorianBrassChandelier(opaqueGroup, flameGroup, spec, materials);

  // ===========================================================================
  // GRAND PANELED WALNUT ARCHWAY PORTAL (Z = -5.20, opening X: 4.70..8.60, Y: 0..3.25)
  // ===========================================================================
  addBox(opaqueGroup, 0.68, BH, 0.24, [4.38, BH * 0.5, BZ1], materials.walnutBoiserie, 0.5, 1.0);
  addBox(opaqueGroup, 1.24, BH, 0.24, [9.22, BH * 0.5, BZ1], materials.walnutBoiserie, 0.5, 1.0);
  addBox(opaqueGroup, 3.92, BH - 3.25, 0.26, [6.65, 3.25 + (BH - 3.25) * 0.5, BZ1], materials.walnutBoiserie, 1.5, 0.3);
  // Decorative carved pilaster trim flanking archway
  addBox(opaqueGroup, 0.16, 3.30, 0.32, [4.72, 1.65, BZ1], materials.darkWood, 0.5, 1.0);
  addBox(opaqueGroup, 0.16, 3.30, 0.32, [8.58, 1.65, BZ1], materials.darkWood, 0.5, 1.0);
  addBox(opaqueGroup, 4.08, 0.16, 0.34, [6.65, 3.25, BZ1], materials.darkWood, 1.5, 0.4);

  // ===========================================================================
  // ZONE C — Walnut-Paneled Parlor Alcove (X: 4.04..9.24, Z: -5.20..0.00, Y: 0..3.65)
  // ===========================================================================
  const CX0 = 4.04, CX1 = 9.24, CZ0 = -5.20, CZ1 = 0.00, CH = 3.65;
  const CW = CX1 - CX0; // 5.20
  const CD = CZ1 - CZ0; // 5.20

  // Hardwood floor + Round Crimson Persian Rug (3.60m dia) + Coffered Walnut Ceiling
  makePlane(CW, CD, 2.6, 2.6, [CX0 + CW * 0.5, 0.0, CZ0 + CD * 0.5], -Math.PI / 2, 0, materials.hardwoodFloor);
  const roundRug = new THREE.Mesh(new THREE.CircleGeometry(1.82, 48), materials.persianRug);
  roundRug.rotation.x = -Math.PI / 2;
  roundRug.position.set(6.64, 0.009, -2.55);
  opaqueGroup.add(roundRug);
  makePlane(CW, CD, 2.2, 2.2, [CX0 + CW * 0.5, CH, CZ0 + CD * 0.5], Math.PI / 2, 0, materials.walnutBoiserie);

  // Coffered Dark Walnut Ceiling Beams (0.22m deep grid)
  for (const bx of [4.04, 5.77, 7.50, 9.24]) {
    addBox(opaqueGroup, 0.22, 0.22, CD, [bx, CH - 0.11, CZ0 + CD * 0.5], materials.darkWood, 0.5, 1.2);
  }
  for (const bz of [-5.20, -3.47, -1.73, 0.00]) {
    addBox(opaqueGroup, CW, 0.22, 0.22, [CX0 + CW * 0.5, CH - 0.11, bz], materials.darkWood, 1.2, 0.5);
  }

  // Boiserie Walnut Walls (West X=4.04, East X=9.24, South Z=0.00)
  makePlane(CD, CH, 2.2, 1.0, [CX0, CH * 0.5, CZ0 + CD * 0.5], 0, Math.PI / 2, materials.walnutBoiserie);
  makePlane(CD, CH, 2.2, 1.0, [CX1, CH * 0.5, CZ0 + CD * 0.5], 0, -Math.PI / 2, materials.walnutBoiserie);
  makePlane(CW, CH, 2.2, 1.0, [CX0 + CW * 0.5, CH * 0.5, CZ1], 0, Math.PI, materials.walnutBoiserie);

  // Dado rail & raised boiserie pilasters along South & West Parlor walls
  addBox(opaqueGroup, CW, 0.10, 0.09, [CX0 + CW * 0.5, 0.92, CZ1 - 0.045], materials.darkWood);
  addBox(opaqueGroup, 0.09, 0.10, CD, [CX0 + 0.045, 0.92, CZ0 + CD * 0.5], materials.darkWood);
  for (const px of [4.85, 5.78, 7.52, 8.45]) {
    addBox(opaqueGroup, 0.16, CH - 0.22, 0.12, [px, (CH - 0.22) * 0.5, CZ1 - 0.06], materials.darkWood);
  }

  // Parlor Hero Objects (OBJ_08..13 + velvet drapery bay)
  buildParlorHeroObjects(opaqueGroup, flameGroup, spec, materials);

  return { opaqueGroup, flameGroup };
}
