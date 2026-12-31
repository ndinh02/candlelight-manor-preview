import * as THREE from 'three';
import { projectBoxUV } from './wing2Builder.js';

/**
 * Reusable sculpted 18th/19th-century European palazzo antique prop builders.
 * Every prop strictly reuses the caller's existing shared `materials.*` so `batchStatic()`
 * merges all room dressing into existing per-room/per-material batches at +0 extra draw calls!
 * All builders place their feet cleanly at local y = 0.
 */

function box(parent, w, h, d, [x, y, z], mat, ry = 0, rx = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  projectBoxUV(m.geometry, w, h, d, 1); // in metres: one whole picture per face squashed the carving on thin strips
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function lathe(parent, pts, [x, y, z], mat, seg = 18) {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, yy]) => new THREE.Vector2(r, yy)), seg), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function tube(parent, pts, r, mat, seg = 14, sides = 8) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, sides, false), mat);
  parent.add(m);
  return m;
}

/** Carved cabriole-leg console table with limestone slab top and brass mounts. */
export function buildConsoleTable(m, { w = 1.24, d = 0.44, h = 0.82 } = {}) {
  const g = new THREE.Group();
  // Molded marble/limestone slab top
  box(g, w, 0.036, d, [0, h - 0.018, 0], m.carvedStone);
  box(g, w + 0.025, 0.018, d + 0.025, [0, h - 0.044, 0], m.carvedStone);
  // Carved walnut apron with central brass escutcheon
  box(g, w - 0.08, 0.095, d - 0.08, [0, h - 0.098, 0], m.agedOak);
  const esc = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), m.ormoluGold);
  esc.scale.set(1.8, 0.85, 0.45);
  esc.position.set(0, h - 0.098, (d - 0.08) * 0.5 + 0.008);
  g.add(esc);
  // Four graceful curved cabriole legs + lower stretcher rail
  const lx = w * 0.5 - 0.11, lz = d * 0.5 - 0.08;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      tube(g, [
        [sx * lx, h - 0.09, sz * lz],
        [sx * (lx + 0.028), h * 0.62, sz * (lz + 0.022)],
        [sx * (lx - 0.012), h * 0.28, sz * (lz - 0.008)],
        [sx * lx, 0.025, sz * lz],
      ], 0.022, m.darkWood, 10, 7);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), m.antiqueBrass);
      foot.scale.set(1, 0.72, 1.15);
      foot.position.set(sx * lx, 0.018, sz * lz);
      g.add(foot);
    }
  }
  tube(g, [[-lx, 0.22, 0], [-lx * 0.35, 0.20, 0.03], [0, 0.25, 0], [lx * 0.35, 0.20, 0.03], [lx, 0.22, 0]], 0.015, m.darkWood, 12, 6);
  for (const sx of [-1, 1]) tube(g, [[sx * lx, 0.22, -lz], [sx * lx, 0.22, lz]], 0.013, m.darkWood, 4, 6);
  return g;
}

/** Baroque domed mantel bracket clock with ormolu feet, dialFace, and urn finial. */
export function buildMantelClock(m) {
  const g = new THREE.Group();
  for (const sx of [-0.115, 0.115]) for (const sz of [-0.06, 0.06]) {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), m.ormoluGold);
    foot.position.set(sx, 0.014, sz);
    g.add(foot);
  }
  box(g, 0.27, 0.03, 0.15, [0, 0.034, 0], m.darkWood);
  box(g, 0.23, 0.27, 0.125, [0, 0.184, 0], m.agedOak);
  // Domed bell roof
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), m.darkWood);
  dome.scale.set(1.05, 0.65, 0.62);
  dome.position.set(0, 0.315, 0);
  g.add(dome);
  // Brass finial + corner mounts
  lathe(g, [[0, 0], [0.014, 0.008], [0.007, 0.02], [0.016, 0.038], [0.006, 0.056], [0, 0.066]], [0, 0.382, 0], m.ormoluGold, 12);
  for (const sx of [-0.112, 0.112]) {
    box(g, 0.014, 0.25, 0.016, [sx, 0.185, 0.064], m.antiqueBrass);
  }
  // Dial bezel & face
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.008, 8, 22), m.ormoluGold);
  bezel.position.set(0, 0.205, 0.065);
  g.add(bezel);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.074, 22), m.dialFace ?? m.parchment);
  face.position.set(0, 0.205, 0.066);
  g.add(face);
  // Frozen 11:47 hands
  box(g, 0.004, 0.044, 0.003, [-0.005, 0.222, 0.069], m.wroughtIron, 0, 0, 0.22);
  box(g, 0.003, 0.058, 0.003, [-0.018, 0.214, 0.070], m.wroughtIron, 0, 0, 1.32);
  return g;
}

/** Multi-arm antique brass table candelabra with sweeping S-scroll branches & beeswax tapers. */
export function buildCandelabra(m, arms = 3, scale = 1.0) {
  const g = new THREE.Group();
  lathe(g, [
    [0.082, 0], [0.080, 0.016], [0.056, 0.036], [0.022, 0.075], [0.034, 0.125],
    [0.018, 0.175], [0.028, 0.245], [0.016, 0.305], [0.028, 0.345], [0.014, 0.36],
  ], [0, 0, 0], m.antiqueBrass, 14);
  const tapers = [[0, 0.36]];
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 + (arms === 3 ? 0.52 : 0);
    const rx = Math.cos(a) * 0.115, rz = Math.sin(a) * 0.115;
    tube(g, [
      [Math.cos(a) * 0.018, 0.275, Math.sin(a) * 0.018],
      [Math.cos(a) * 0.068, 0.235, Math.sin(a) * 0.068],
      [rx, 0.305, rz],
      [rx, 0.338, rz],
    ], 0.0065, m.antiqueBrass, 10, 6);
    lathe(g, [[0.008, 0], [0.028, 0.008], [0.024, 0.014], [0.012, 0.018]], [rx, 0.336, rz], m.antiqueBrass, 10);
    tapers.push([rx, 0.352, rz]);
  }
  lathe(g, [[0.008, 0], [0.028, 0.008], [0.022, 0.016]], [0, 0.356, 0], m.antiqueBrass, 10);
  for (const [tx, ty, tz = 0] of tapers) {
    const h = tx === 0 && tz === 0 ? 0.13 : 0.105;
    const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.010, h, 8), m.meltedBeeswax);
    wax.position.set(tx, ty + h * 0.5, tz);
    g.add(wax);
  }
  if (scale !== 1.0) g.scale.setScalar(scale);
  return g;
}

/** Deep stepped gilded baroque frame with crest medallion; optional dark reflective glass mirror or oil panel. */
export function buildCarvedFrame(m, w = 1.05, h = 1.48, { mirror = true, matBack = null } = {}) {
  const g = new THREE.Group();
  const fw = 0.095, fd = 0.068;
  box(g, w, fw, fd, [0, h * 0.5 - fw * 0.5, 0], m.ormoluGold);
  box(g, w, fw, fd, [0, -h * 0.5 + fw * 0.5, 0], m.ormoluGold);
  box(g, fw, h - fw * 1.8, fd, [-w * 0.5 + fw * 0.5, 0, 0], m.ormoluGold);
  box(g, fw, h - fw * 1.8, fd, [w * 0.5 - fw * 0.5, 0, 0], m.ormoluGold);
  // Inner recessed step molding
  box(g, w - fw * 1.5, 0.028, fd * 0.72, [0, h * 0.5 - fw * 1.02, -0.008], m.darkWood);
  box(g, w - fw * 1.5, 0.028, fd * 0.72, [0, -h * 0.5 + fw * 1.02, -0.008], m.darkWood);
  // Corner carved bosses
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), m.antiqueBrass);
    boss.scale.set(1.1, 1.1, 0.55);
    boss.position.set(sx * (w * 0.5 - fw * 0.45), sy * (h * 0.5 - fw * 0.45), fd * 0.42);
    g.add(boss);
  }
  // Ornate top crest cartouche
  const crest = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), m.ormoluGold);
  crest.scale.set(1.8, 0.95, 0.42);
  crest.position.set(0, h * 0.5 + 0.035, 0.01);
  g.add(crest);
  // Backing plate (dark antique mirror glass or aged wood/canvas)
  const backMat = matBack ?? (mirror ? m.dirtyGlass ?? m.darkVoid : m.canvasBack);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(w - fw * 1.85, h - fw * 1.85), backMat);
  plate.position.z = -0.012;
  g.add(plate);
  return g;
}

/** Lathed classical amphora/vase with sweeping curved handles and lidded finial. */
export function buildAntiqueUrn(m, mat, scale = 1.0, lidded = true) {
  const g = new THREE.Group();
  const prof = [
    [0.068, 0], [0.070, 0.018], [0.040, 0.042], [0.032, 0.075], [0.092, 0.145],
    [0.106, 0.215], [0.088, 0.275], [0.046, 0.320], [0.058, 0.352], [0.046, 0.362],
  ];
  if (lidded) prof.push([0.042, 0.382], [0.014, 0.415], [0.020, 0.432], [0.003, 0.452]);
  lathe(g, prof, [0, 0, 0], mat, 16);
  const hMat = mat === m.porcelain ? m.antiqueBrass : mat;
  for (const sx of [-1, 1]) {
    tube(g, [
      [sx * 0.096, 0.220, 0], [sx * 0.142, 0.270, 0], [sx * 0.125, 0.330, 0], [sx * 0.054, 0.338, 0],
    ], 0.0085, hMat, 10, 6);
  }
  if (scale !== 1.0) g.scale.setScalar(scale);
  return g;
}

/** Skewed stack of vintage leather-bound books with recessed parchment page blocks. */
export function buildBookStack(m, count = 4) {
  const g = new THREE.Group();
  const covers = [m.oxbloodLeather, m.greenLeather, m.darkWood, m.bookSpines];
  let y = 0;
  for (let i = 0; i < count; i++) {
    const w = 0.22 - i * 0.012, d = 0.155 - i * 0.008, h = 0.032 + (i % 2) * 0.006;
    const ry = ((i * 0.37) % 0.5) - 0.22;
    const dx = ((i % 2 ? 1 : -1) * 0.008);
    box(g, w, h, d, [dx, y + h * 0.5, 0], covers[i % covers.length], ry);
    box(g, w - 0.012, h - 0.008, d - 0.012, [dx + 0.005, y + h * 0.5, 0.004], m.parchment, ry);
    y += h;
  }
  return g;
}

/** Brass salver tray with cut-crystal decanter and two stemmed goblets. */
export function buildDecanterTray(m) {
  const g = new THREE.Group();
  lathe(g, [[0.145, 0], [0.165, 0.012], [0.158, 0.016], [0.142, 0.005], [0, 0.005]], [0, 0, 0], m.antiqueBrass, 18);
  // Crystal decanter
  lathe(g, [[0.044, 0], [0.052, 0.03], [0.054, 0.085], [0.022, 0.135], [0.019, 0.185], [0.028, 0.198], [0.016, 0.215], [0.022, 0.238], [0, 0.246]], [-0.035, 0.005, -0.02], m.cutCrystal, 12);
  // Two goblets
  for (const [gx, gz] of [[0.068, 0.032], [0.032, -0.068]]) {
    lathe(g, [[0.024, 0], [0.006, 0.012], [0.005, 0.052], [0.022, 0.072], [0.026, 0.106], [0.022, 0.106]], [gx, 0.005, gz], m.cutCrystal, 10);
  }
  return g;
}

/** Wrought-iron fireplace tool stand + log cradle filled with aged split oak firewood. */
export function buildHearthTools(m, { withLogs = true } = {}) {
  const g = new THREE.Group();
  // Tool stand
  lathe(g, [[0.095, 0], [0.092, 0.018], [0.028, 0.045], [0.012, 0.08], [0.010, 0.72], [0.024, 0.745], [0.012, 0.77]], [0, 0, 0], m.wroughtIron, 10);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.006, 6, 16), m.antiqueBrass);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.66;
  g.add(ring);
  for (let i = 0; i < 3; i++) {
    const a = i * (Math.PI * 2 / 3);
    const tx = Math.cos(a) * 0.058, tz = Math.sin(a) * 0.058;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.56, 6), m.wroughtIron);
    rod.position.set(tx, 0.36, tz);
    g.add(rod);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.013, 7, 5), m.antiqueBrass);
    knob.position.set(tx, 0.65, tz);
    g.add(knob);
  }
  // Firewood log cradle beside stand
  if (withLogs) {
    const cg = new THREE.Group();
    cg.position.set(0.36, 0, 0.02);
    for (const sz of [-0.14, 0.14]) {
      tube(cg, [[-0.22, 0.24, sz], [-0.16, 0.06, sz], [0, 0.03, sz], [0.16, 0.06, sz], [0.22, 0.24, sz]], 0.010, m.wroughtIron, 10, 6);
    }
    for (const [x, y, ry] of [[-0.08, 0.09, 0.08], [0.04, 0.09, -0.05], [0.12, 0.12, 0.04], [-0.03, 0.16, -0.06], [0.06, 0.18, 0.09]]) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.054, 0.36, 8), m.agedOak ?? m.darkWood);
      log.rotation.x = Math.PI / 2;
      log.rotation.z = ry;
      log.position.set(x, y, 0);
      cg.add(log);
    }
    g.add(cg);
  }
  return g;
}

/** High-back 18th-century carved walnut & velvet/damask side chair. */
export function buildHighBackChair(m, upholsteryMat = null) {
  const g = new THREE.Group();
  const cloth = upholsteryMat ?? m.velvetDrape ?? m.damaskFabric;
  // Curved cabriole legs
  for (const sx of [-0.21, 0.21]) {
    for (const sz of [-0.20, 0.20]) {
      tube(g, [[sx, 0.44, sz], [sx * 1.06, 0.28, sz * 1.06], [sx * 0.96, 0.12, sz * 0.98], [sx, 0, sz]], 0.020, m.darkWood, 8, 6);
    }
  }
  box(g, 0.46, 0.055, 0.45, [0, 0.445, 0], m.agedOak);
  const seat = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 8), cloth);
  seat.scale.set(1.0, 0.24, 0.98);
  seat.position.set(0, 0.485, 0.01);
  g.add(seat);
  // Tall carved backrest stiles + upholstered medallion pad
  for (const sx of [-0.21, 0.21]) {
    tube(g, [[sx, 0.46, -0.20], [sx, 0.85, -0.23], [sx * 0.94, 1.16, -0.26]], 0.019, m.darkWood, 8, 6);
  }
  tube(g, [[-0.20, 1.16, -0.26], [0, 1.24, -0.26], [0.20, 1.16, -0.26]], 0.020, m.darkWood, 8, 6);
  const backPad = new THREE.Mesh(new THREE.SphereGeometry(0.20, 12, 8), cloth);
  backPad.scale.set(0.92, 1.38, 0.18);
  backPad.position.set(0, 0.88, -0.24);
  backPad.rotation.x = -0.08;
  g.add(backPad);
  return g;
}

/** 2.24 m mahogany grandfather longcase clock with broken-arch pediment & brass pendulum. */
export function buildLongcaseClock(m) {
  const g = new THREE.Group();
  box(g, 0.50, 0.10, 0.34, [0, 0.05, 0], m.darkWood);
  box(g, 0.46, 0.56, 0.30, [0, 0.38, 0], m.agedOak);
  box(g, 0.48, 0.04, 0.32, [0, 0.68, 0], m.darkWood);
  // Waist trunk with recessed glass window showing brass pendulum
  box(g, 0.36, 0.96, 0.26, [0, 1.18, 0], m.agedOak);
  box(g, 0.20, 0.62, 0.018, [0, 1.18, 0.128], m.darkVoid);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.48, 6), m.antiqueBrass);
  rod.position.set(0, 1.22, 0.132);
  g.add(rod);
  const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.014, 14), m.ormoluGold);
  bob.rotation.x = Math.PI / 2;
  bob.position.set(0.012, 0.98, 0.134);
  g.add(bob);
  // Clock hood + dial + broken-arch pediment
  box(g, 0.46, 0.46, 0.32, [0, 1.89, 0], m.agedOak);
  box(g, 0.50, 0.04, 0.35, [0, 1.66, 0], m.darkWood);
  for (const sx of [-0.20, 0.20]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.022, 0.44, 10), m.darkWood);
    col.position.set(sx, 1.89, 0.145);
    g.add(col);
  }
  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.145, 22), m.dialFace ?? m.parchment);
  dial.position.set(0, 1.90, 0.163);
  g.add(dial);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.010, 8, 24), m.ormoluGold);
  ring.position.set(0, 1.90, 0.162);
  g.add(ring);
  box(g, 0.006, 0.075, 0.004, [-0.010, 1.930, 0.168], m.wroughtIron, 0, 0, 0.22);
  box(g, 0.005, 0.105, 0.004, [-0.028, 1.915, 0.170], m.wroughtIron, 0, 0, 1.32);
  // Swan-neck pediment
  for (const sx of [-1, 1]) {
    tube(g, [[sx * 0.24, 2.12, 0.12], [sx * 0.15, 2.24, 0.12], [sx * 0.05, 2.18, 0.12]], 0.022, m.darkWood, 8, 6);
  }
  lathe(g, [[0, 0], [0.024, 0.015], [0.014, 0.04], [0.028, 0.07], [0, 0.11]], [0, 2.14, 0.12], m.ormoluGold, 10);
  return g;
}

/** 1.54 m tall wrought-iron/brass tripod floor torchere candelabrum stand. */
export function buildFloorTorchere(m, matStand = null) {
  const g = new THREE.Group();
  const sMat = matStand ?? m.wroughtIron;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    tube(g, [
      [Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26],
      [Math.cos(a) * 0.14, 0.16, Math.sin(a) * 0.14],
      [Math.cos(a) * 0.04, 0.34, Math.sin(a) * 0.04],
    ], 0.015, sMat, 8, 6);
  }
  lathe(g, [
    [0.048, 0.28], [0.028, 0.42], [0.042, 0.72], [0.022, 1.05], [0.036, 1.34], [0.095, 1.41], [0.112, 1.44], [0.02, 1.43],
  ], [0, 0, 0], sMat, 14);
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.16, 10), m.meltedBeeswax);
  candle.position.y = 1.51;
  g.add(candle);
  return g;
}

/** 19th-century brass refractor telescope on mahogany tripod. */
export function buildBrassTelescope(m) {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    tube(g, [
      [Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42],
      [Math.cos(a) * 0.05, 1.08, Math.sin(a) * 0.05],
    ], 0.020, m.darkWood, 4, 6);
    const shoe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.014, 0.04, 8), m.antiqueBrass);
    shoe.position.set(Math.cos(a) * 0.42, 0.02, Math.sin(a) * 0.42);
    g.add(shoe);
  }
  lathe(g, [[0.068, 1.06], [0.052, 1.16], [0.028, 1.24]], [0, 0, 0], m.antiqueBrass, 12);
  const barrel = new THREE.Group();
  barrel.position.set(0, 1.26, 0);
  barrel.rotation.set(-0.34, 0.55, 0);
  const tubeM = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.028, 0.88, 16), m.spunBrass ?? m.antiqueBrass);
  tubeM.rotation.x = Math.PI / 2;
  barrel.add(tubeM);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.14, 16), m.antiqueBrass);
  shade.rotation.x = Math.PI / 2;
  shade.position.z = -0.45;
  barrel.add(shade);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 14), m.dirtyGlass ?? m.cutCrystal);
  lens.position.z = -0.51;
  lens.rotation.y = Math.PI;
  barrel.add(lens);
  g.add(barrel);
  return g;
}

/** Nested brass celestial armillary sphere on turned stand. */
export function buildArmillarySphere(m, scale = 1.0) {
  const g = new THREE.Group();
  lathe(g, [[0.072, 0], [0.068, 0.016], [0.032, 0.042], [0.016, 0.092], [0.026, 0.118]], [0, 0, 0], m.antiqueBrass, 12);
  const c = new THREE.Group();
  c.position.y = 0.245;
  for (const [rx, ry, rz, R] of [[0, 0, 0, 0.125], [Math.PI / 2, 0, 0, 0.118], [0.48, 0.65, 0.1, 0.105], [-0.42, 0.2, 0.8, 0.092]]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0055, 6, 22), m.ormoluGold);
    r.rotation.set(rx, ry, rz);
    c.add(r);
  }
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), m.antiqueBrass);
  c.add(core);
  const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.29, 6), m.antiqueBrass);
  axis.rotation.z = 0.41;
  c.add(axis);
  g.add(c);
  if (scale !== 1.0) g.scale.setScalar(scale);
  return g;
}

/** Aged terracotta garden planter/amphora for the Glasshouse and Atelier corners. */
export function buildTerracottaPot(m, rTop = 0.18, h = 0.34) {
  const g = new THREE.Group();
  lathe(g, [
    [rTop * 0.58, 0], [rTop * 0.62, h * 0.08], [rTop * 0.86, h * 0.45],
    [rTop * 0.96, h * 0.84], [rTop * 1.06, h * 0.92], [rTop * 1.06, h], [rTop * 0.88, h], [rTop * 0.84, h * 0.88],
  ], [0, 0, 0], m.terracotta, 28);
  return g;
}

/** Carved baroque oak/walnut storage cassone chest. */
export function buildCassoneChest(m) {
  const g = new THREE.Group();
  for (const sx of [-0.48, 0.48]) for (const sz of [-0.20, 0.20]) {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), m.antiqueBrass);
    foot.scale.set(1.2, 0.72, 1.0);
    foot.position.set(sx, 0.026, sz);
    g.add(foot);
  }
  box(g, 1.08, 0.48, 0.48, [0, 0.28, 0], m.agedOak);
  box(g, 1.14, 0.06, 0.54, [0, 0.54, 0], m.darkWood);
  // Front recessed panel moldings & brass lockplate
  for (const sx of [-0.27, 0.27]) {
    box(g, 0.40, 0.30, 0.022, [sx, 0.29, 0.244], m.darkWood);
  }
  box(g, 0.09, 0.08, 0.018, [0, 0.46, 0.248], m.ormoluGold);
  return g;
}
