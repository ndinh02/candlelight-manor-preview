import * as THREE from 'three';
import { buildLeaningBust } from './bustClue.js';
import {
  buildConsoleTable, buildMantelClock, buildCandelabra, buildCarvedFrame,
  buildAntiqueUrn, buildBookStack, buildDecanterTray, buildHearthTools,
  buildHighBackChair, buildBrassTelescope, buildArmillarySphere,
} from './antiqueDressing.js';

/**
 * Phase 3 (Polished) Procedural 3D Builder for:
 *   - Zone B: Dark Mahogany Library Study (X: 4.04..9.84, Z: -11.40..-5.20, Y: 0..3.70)
 *   - Zone C: Walnut-Paneled Parlor Alcove (X: 4.04..9.24, Z: -5.20..0.00, Y: 0..3.65)
 *
 * Features:
 *   - True 3D recessed bookcases with drawers, brass pulls, varied 3D books, brass globes,
 *     apothecary jars & classical busts (no flat wall-carved books).
 *   - Soft sculpted pillow cushions, curved cabriole legs & scrolled arms on all chairs.
 *   - Lathe-turned porcelain teapot, teacups with handles & saucers.
 *   - Anatomically sculpted patinated bronze leaping hare on fluted limestone pedestal.
 *   - Arching Kentia parlor palm with tapered lanceolate leaflets.
 *   - Static glowing ember coal bed + rising hearth flame tongues (no wobbling box).
 *   - Continuous subdivided flowy velvet curtain with interactive camera-proximity spring rig.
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

/**
 * Creates a soft, pillowed/rounded upholstery cushion with subtle 3D tuft dimples
 * (eliminates sharp box edges on chairs & seats).
 */
function makePlumpCushion(w, h, d, tuftRows = 2, tuftCols = 3) {
  const geo = new THREE.BoxGeometry(w, h, d, 14, 6, 14);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / (w * 0.5);
    const ny = y / (h * 0.5);
    const nz = z / (d * 0.5);

    // Smooth super-ellipsoid rounding at corners & edges
    const r2 = Math.min(1.0, (nx * nx + nz * nz) * 0.5);
    const crown = Math.cos(nx * Math.PI * 0.44) * Math.cos(nz * Math.PI * 0.44);
    const edgePinch = 1.0 - 0.36 * Math.pow(Math.max(Math.abs(nx), Math.abs(nz)), 3.2);
    y *= edgePinch;
    y += Math.sign(ny) * crown * h * 0.22 * Math.abs(ny);

    // Subtle diamond-tuft dimpling on top/front face
    if (ny > 0.25 && tuftRows > 0 && tuftCols > 0) {
      const tx = Math.sin((nx * 0.5 + 0.5) * tuftCols * Math.PI);
      const tz = Math.sin((nz * 0.5 + 0.5) * tuftRows * Math.PI);
      const dimple = Math.pow(Math.max(0, 1.0 - Math.hypot(tx, tz)), 2.2);
      y -= dimple * h * 0.14;
    }

    // Softly round perimeter corners in XZ
    const cornerPull = 1.0 - 0.08 * r2;
    x *= cornerPull;
    z *= cornerPull;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a swept cabriole furniture leg using CatmullRomCurve3.
 */
function makeCabrioleLeg(height = 0.42, radius = 0.026) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.00, height, 0.00),
    new THREE.Vector3(0.028, height * 0.72, 0.028),
    new THREE.Vector3(-0.012, height * 0.34, -0.012),
    new THREE.Vector3(0.016, 0.02, 0.016),
    new THREE.Vector3(0.018, 0.00, 0.018),
  ]);
  return new THREE.TubeGeometry(curve, 14, radius, 8, false);
}

// =============================================================================
// OBJ_07: DEEP 3D RECESSED MAHOGANY BOOKCASE WITH DRAWERS & VINTAGE CURIOSITIES
// =============================================================================
function buildBookcaseRun(parent, length, height, depth, bays, pos, rotY, materials, leaningBust = null) {
  const g = new THREE.Group();
  g.position.set(...pos);
  g.rotation.y = rotY;

  const baseH = 0.84;
  const topH = 0.18;
  const usableH = height - baseH - topH;
  const shelfSpace = usableH / 5.0; // 5 spacious tiers so shelves & curiosities breathe!
  const bayW = length / bays;

  // 1. Lower Wainscot Cabinet with Recessed Doors & Drawers + Brass Pulls
  addBox(g, length, baseH, depth, [0, baseH * 0.5, 0], materials.walnutBoiserie, 0.5, 0.5);
  addBox(g, length + 0.04, 0.055, depth + 0.06, [0, baseH + 0.025, 0.02], materials.darkWood, 0.5, 0.5);
  addBox(g, length + 0.04, 0.07, depth + 0.03, [0, 0.035, 0.01], materials.darkWood, 0.5, 0.5);

  for (let b = 0; b < bays; b++) {
    const bx = -length * 0.5 + (b + 0.5) * bayW;
    if (b === Math.floor(bays / 2)) {
      // Center bay: 3 tiers of molded drawers with twin antique brass bail pulls!
      for (let d = 0; d < 3; d++) {
        const dy = 0.18 + d * 0.21;
        addBox(g, bayW - 0.16, 0.17, 0.025, [bx, dy, depth * 0.5 + 0.012], materials.darkWood, 0.5, 0.5);
        for (const px of [-0.16, 0.16]) {
          const pull = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.004, 6, 12, Math.PI), materials.antiqueBrass);
          pull.rotation.x = Math.PI;
          pull.position.set(bx + px, dy, depth * 0.5 + 0.030);
          g.add(pull);
        }
      }
    } else {
      // Outer bays: raised beveled cabinet door panels with brass knob
      addBox(g, bayW - 0.16, baseH - 0.18, 0.024, [bx, baseH * 0.5, depth * 0.5 + 0.012], materials.darkWood, 0.5, 0.5);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), materials.antiqueBrass);
      knob.position.set(bx + bayW * 0.30, baseH * 0.54, depth * 0.5 + 0.032);
      g.add(knob);
    }
  }

  // 2. Deep Recessed Upper Alcove Backboard + Crown Cornice + End Stiles
  addBox(g, length, usableH, 0.03, [0, baseH + usableH * 0.5, -depth * 0.5 + 0.015], materials.darkWood, 0.5, 0.5);
  addBox(g, length + 0.08, topH, depth + 0.10, [0, height - topH * 0.5, 0.04], materials.darkWood, 0.5, 0.5);

  // Horizontal 3D Shelves with overhanging front lip
  for (let s = 0; s <= 5; s++) {
    const sy = baseH + s * shelfSpace;
    addBox(g, length - 0.02, 0.036, depth + 0.02, [0, sy, 0.01], materials.darkWood, 0.6, 0.6);
  }

  // Vertical Fluted Pilasters dividing bays
  for (let b = 0; b <= bays; b++) {
    const px = -length * 0.5 + b * bayW;
    addBox(g, 0.11, usableH, depth + 0.04, [px, baseH + usableH * 0.5, 0.02], materials.walnutBoiserie, 0.5, 0.4);
    addBox(g, 0.14, 0.08, depth + 0.06, [px, height - topH - 0.04, 0.03], materials.antiqueBrass, 1.0, 1.0);
  }

  // 3. Populate Shelves with Varied 3D Books + Vintage Curiosities (Globes, Jars, Busts)
  let seed = Math.round(Math.abs(pos[0] * 131 + pos[2] * 53)) + 41;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const bookMats = [materials.bookSpines, materials.oxbloodLeather, materials.greenLeather, materials.darkWood];
  const globeGeo = new THREE.SphereGeometry(0.105, 16, 12);
  const jarGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.14, 12);
  const bustPts = [
    new THREE.Vector2(0.00, 0.00), new THREE.Vector2(0.065, 0.00), new THREE.Vector2(0.042, 0.035),
    new THREE.Vector2(0.088, 0.11), new THREE.Vector2(0.042, 0.17), new THREE.Vector2(0.056, 0.22),
    new THREE.Vector2(0.048, 0.27), new THREE.Vector2(0.00, 0.285),
  ];
  const bustGeo = new THREE.LatheGeometry(bustPts, 16);

  for (let b = 0; b < bays; b++) {
    const cx = -length * 0.5 + (b + 0.5) * bayW;
    const innerW = bayW - 0.16;
    for (let s = 0; s < 5; s++) {
      const sy = baseH + s * shelfSpace + 0.018;
      let cursor = -innerW * 0.5 + 0.03;
      const endX = innerW * 0.5 - 0.03;

      while (cursor < endX - 0.08) {
        const roll = rand();
        if (roll < 0.22 && endX - cursor > 0.24) {
          // Open curiosity niche: brass globe, marble bust, or apothecary jars
          const itemX = cx + cursor + 0.12;
          const kind = rand();
          if (kind < 0.34) {
            // Brass terrestrial globe on turned stand
            const globeSet = new THREE.Group();
            globeSet.userData.examine = {
              name: 'Desk globe',
              text: 'A parchment globe on a turned brass stand. The coastlines have faded to nothing.',
            };
            g.add(globeSet);
            const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.055, 0.09, 12), materials.antiqueBrass);
            stand.position.set(itemX, sy + 0.045, 0.02);
            globeSet.add(stand);
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.008, 6, 18), materials.antiqueBrass);
            ring.position.set(itemX, sy + 0.18, 0.02);
            ring.rotation.y = rand() * Math.PI;
            globeSet.add(ring);
            const globe = new THREE.Mesh(globeGeo, materials.parchment);
            globe.position.set(itemX, sy + 0.18, 0.02);
            globeSet.add(globe);
          } else if (kind < 0.66) {
            // Classical cream limestone bust
            const bust = new THREE.Mesh(bustGeo, materials.carvedLimestone);
            bust.position.set(itemX, sy, 0.02);
            bust.userData.examine = {
              name: 'Limestone bust',
              text: 'A small classical bust. Whoever it was meant to be, the face was never finished.',
            };
            g.add(bust);
          } else {
            // Pair of vintage apothecary jars
            for (const dx of [-0.048, 0.048]) {
              const jar = new THREE.Mesh(jarGeo, materials.greenLeather);
              jar.position.set(itemX + dx, sy + 0.07, 0.03);
              g.add(jar);
              const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.025, 10), materials.antiqueBrass);
              cap.position.set(itemX + dx, sy + 0.152, 0.03);
              g.add(cap);
            }
          }
          cursor += 0.28 + rand() * 0.10;
        } else if (roll < 0.34 && endX - cursor > 0.22) {
          // Horizontal stack of 3 large folio books
          const sw = 0.20, sd = 0.24;
          for (let k = 0; k < 3; k++) {
            const sh = 0.032 + rand() * 0.012;
            const mat = bookMats[(b + s + k) % bookMats.length];
            addBox(g, sw, sh, sd, [cx + cursor + sw * 0.5, sy + k * 0.036 + sh * 0.5, 0.02], mat, 1.0, 1.0, [0, (rand() - 0.5) * 0.12, 0]);
          }
          cursor += sw + 0.06;
        } else {
          // Upright cluster of 4-7 varied 3D books
          const count = 4 + Math.floor(rand() * 4);
          for (let k = 0; k < count && cursor < endX - 0.04; k++) {
            const bw = 0.024 + rand() * 0.022;
            const bh = shelfSpace * (0.50 + rand() * 0.24);
            const bd = 0.19 + rand() * 0.05;
            const mat = bookMats[Math.floor(rand() * bookMats.length)];
            const tilt = (k === count - 1 && rand() < 0.35) ? 0.14 : 0.0;
            addBox(g, bw, bh, bd, [cx + cursor + bw * 0.5 + tilt * 0.04, sy + bh * 0.5, 0.03 - rand() * 0.02], mat, 1.4, 1.4, [0, 0, -tilt]);
            cursor += bw + 0.003;
          }
          cursor += 0.05 + rand() * 0.08;
        }
      }
    }
  }

  if (leaningBust) {
    // The puzzle's leaning bust takes the place of whatever stood in its slot. Placed after the shelf loop and
    // without drawing from rand(), so every other item on every shelf is exactly where it was.
    const sy = baseH + leaningBust.shelf * shelfSpace + 0.018;
    const sx = -length * 0.5 + (leaningBust.bay + 0.5) * bayW + leaningBust.dx;
    g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert();
    const bb = new THREE.Box3();
    for (const child of [...g.children]) {
      bb.setFromObject(child).applyMatrix4(inv);
      if (bb.min.y > sy - 0.005 && bb.min.y < sy + 0.05 && bb.min.x < sx + 0.15 && bb.max.x > sx - 0.15) g.remove(child);
    }
    const { lean, shim } = buildLeaningBust(materials, bustGeo);
    lean.position.set(sx - 0.065, sy, 0.02);
    shim.position.add(new THREE.Vector3(sx - 0.065, sy, 0.02));
    g.add(shim, lean);
  }

  parent.add(g);
  return g;
}

// =============================================================================
// OBJ_05: TUDOR-ARCH CARVED LIMESTONE FIREPLACE, STATIC EMBER BED & HEARTH FIRE
// =============================================================================
function buildTudorFireplace(opaqueParent, flameParent, pos, materials) {
  const g = new THREE.Group();
  g.position.set(...pos);

  // Hearth stone slab on floor
  addBox(g, 2.04, 0.06, 0.74, [0, 0.03, 0.35], materials.carvedLimestone, 0.8, 0.8);

  // Left & Right carved limestone piers
  addBox(g, 0.32, 1.44, 0.44, [-0.72, 0.72, 0.22], materials.carvedLimestone, 0.7, 0.9);
  addBox(g, 0.32, 1.44, 0.44, [ 0.72, 0.72, 0.22], materials.carvedLimestone, 0.7, 0.9);
  addBox(g, 0.10, 1.02, 0.36, [-0.54, 0.51, 0.20], materials.carvedLimestone, 0.5, 0.8);
  addBox(g, 0.10, 1.02, 0.36, [ 0.54, 0.51, 0.20], materials.carvedLimestone, 0.5, 0.8);

  // Pointed Tudor-arch spandrels & lintel
  addBox(g, 1.76, 0.38, 0.44, [0, 1.24, 0.22], materials.carvedLimestone, 0.9, 0.5);
  addBox(g, 0.34, 0.14, 0.34, [-0.42, 0.99, 0.22], materials.carvedLimestone, 0.5, 0.5, [0, 0, 0.28]);
  addBox(g, 0.34, 0.14, 0.34, [ 0.42, 0.99, 0.22], materials.carvedLimestone, 0.5, 0.5, [0, 0, -0.28]);

  // Stepped carved limestone mantel shelf
  addBox(g, 1.98, 0.09, 0.56, [0, 1.48, 0.27], materials.carvedLimestone, 1.0, 0.4);
  addBox(g, 1.84, 0.06, 0.48, [0, 1.41, 0.24], materials.carvedLimestone, 1.0, 0.4);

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

  // Static sculpted glowing coal/ember bed tucked under logs (NO vertex sway!)
  const coalGeo = new THREE.DodecahedronGeometry(0.065, 1);
  for (let c = 0; c < 11; c++) {
    const cx = -0.26 + (c / 10) * 0.52;
    const cz = 0.23 + ((c % 3) - 1) * 0.05;
    const coal = new THREE.Mesh(coalGeo, materials.emberBed);
    coal.position.set(cx, 0.165, cz);
    coal.scale.set(1.3, 0.55, 1.1);
    coal.rotation.set(c * 0.7, c * 1.1, 0);
    g.add(coal);
  }

  // Charred oak firewood logs
  const logGeo = new THREE.CylinderGeometry(0.052, 0.060, 0.62, 10);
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

  // Antique dressing on Tudor mantel (y = 1.525 m) + hearth flanks (kept clear of piers at x = ±0.72) + gilt overmantel mirror
  const mClock = buildMantelClock(materials);
  mClock.position.set(0, 1.525, 0.25);
  g.add(mClock);
  for (const sx of [-0.66, 0.66]) {
    const mc = buildCandelabra(materials, 3, 0.88);
    mc.position.set(sx, 1.525, 0.26);
    g.add(mc);
    const pv = buildAntiqueUrn(materials, materials.porcelain, 0.72, true);
    pv.position.set(sx * 0.58, 1.525, 0.25);
    g.add(pv);
  }
  const overmantel = buildCarvedFrame(materials, 1.48, 1.38, { mirror: true });
  overmantel.position.set(0, 2.52, 0.055);
  g.add(overmantel);
  const hTools = buildHearthTools(materials, { withLogs: false });
  hTools.position.set(-1.08, 0, 0.40);
  g.add(hTools);

  opaqueParent.add(g);

  // Rising sculpted flame tongues ONLY (no box under fire!)
  const fg = new THREE.Group();
  fg.position.set(...pos);
  const tongueConfigs = [
    { x: -0.20, y: 0.38, z: 0.27, sx: 0.14, sy: 0.28, sz: 0.10, ry: 0.2 },
    { x: -0.09, y: 0.46, z: 0.28, sx: 0.17, sy: 0.40, sz: 0.12, ry: -0.3 },
    { x:  0.02, y: 0.50, z: 0.26, sx: 0.19, sy: 0.46, sz: 0.13, ry: 0.5 },
    { x:  0.13, y: 0.43, z: 0.28, sx: 0.15, sy: 0.36, sz: 0.11, ry: -0.6 },
    { x:  0.22, y: 0.36, z: 0.27, sx: 0.12, sy: 0.26, sz: 0.09, ry: 0.4 },
    { x: -0.04, y: 0.40, z: 0.32, sx: 0.15, sy: 0.32, sz: 0.10, ry: 1.1 },
    { x:  0.08, y: 0.38, z: 0.23, sx: 0.14, sy: 0.30, sz: 0.10, ry: -1.0 },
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

  const balPts = [
    new THREE.Vector2(0.00, 0.00), new THREE.Vector2(0.025, 0.03), new THREE.Vector2(0.016, 0.07),
    new THREE.Vector2(0.105, 0.15), new THREE.Vector2(0.115, 0.21), new THREE.Vector2(0.055, 0.28),
    new THREE.Vector2(0.032, 0.42), new THREE.Vector2(0.052, 0.48), new THREE.Vector2(0.028, 0.56),
    new THREE.Vector2(0.042, 0.64), new THREE.Vector2(0.018, 0.70), new THREE.Vector2(0.00, 0.72),
  ];
  const baluster = new THREE.Mesh(new THREE.LatheGeometry(balPts, 24), materials.antiqueBrass);
  baluster.position.set(center[0], center[1] - 0.34, center[2]);
  g.add(baluster);

  const bobPts = [
    new THREE.Vector2(0.00, 0.00), new THREE.Vector2(0.026, 0.01), new THREE.Vector2(0.058, 0.026),
    new THREE.Vector2(0.052, 0.034), new THREE.Vector2(0.018, 0.018),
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

    const p0 = new THREE.Vector3(center[0] + ux * 0.09, center[1] - 0.16, center[2] + uz * 0.09);
    const p1 = new THREE.Vector3(center[0] + ux * 0.24, center[1] - 0.30, center[2] + uz * 0.24);
    const p2 = new THREE.Vector3(center[0] + ux * 0.44, center[1] - 0.22, center[2] + uz * 0.44);
    const p3 = new THREE.Vector3(fx, fy - 0.105, fz);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CubicBezierCurve3(p0, p1, p2, p3), 18, 0.009, 8, false), materials.antiqueBrass));

    const c0 = new THREE.Vector3(center[0] + ux * 0.04, center[1] + 0.16, center[2] + uz * 0.04);
    const c1 = new THREE.Vector3(center[0] + ux * 0.19, center[1] - 0.04, center[2] + uz * 0.19);
    const c2 = new THREE.Vector3(center[0] + ux * 0.31, center[1] - 0.16, center[2] + uz * 0.31);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(c0, c1, c2), 12, 0.004, 6, false), materials.antiqueBrass));

    const bob = new THREE.Mesh(bobGeo, materials.antiqueBrass);
    bob.position.set(fx, fy - 0.115, fz);
    g.add(bob);

    const sleeve = new THREE.Mesh(sleeveGeo, materials.meltedBeeswax);
    sleeve.position.set(fx, fy - 0.055, fz);
    g.add(sleeve);

    const flame = new THREE.Mesh(bulbGeo, materials.warmEmitter);
    flame.position.set(fx, fy, fz);
    if (c.power > 0) fg.add(flame);
  }

  opaqueParent.add(g);
  flameParent.add(fg);
}

// =============================================================================
// OBJ_03, OBJ_04, OBJ_06, OBJ_14: MAHOGANY DESK, BANKER LAMP, SCULPTED CHAIR & PROPS
// =============================================================================
function buildStudyDeskEnsemble(opaqueParent, flameParent, pos, materials) {
  const g = new THREE.Group();
  g.position.set(...pos);

  for (const sx of [-0.66, 0.66]) {
    addBox(g, 0.48, 0.07, 0.90, [sx, 0.035, 0], materials.darkWood, 0.6, 0.6);
    addBox(g, 0.44, 0.65, 0.84, [sx, 0.39, 0], materials.walnutBoiserie, 0.5, 0.5);
    for (let d = 0; d < 4; d++) {
      const dy = 0.16 + d * 0.145;
      addBox(g, 0.36, 0.12, 0.02, [sx, dy, 0.425], materials.darkWood, 0.5, 0.5);
      const pull = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.004, 6, 12), materials.antiqueBrass);
      pull.position.set(sx, dy, 0.442);
      g.add(pull);
    }
  }
  addBox(g, 0.88, 0.13, 0.82, [0, 0.65, 0], materials.walnutBoiserie, 0.5, 0.5);
  addBox(g, 0.88, 0.52, 0.05, [0, 0.33, -0.36], materials.darkWood, 0.5, 0.5);
  addBox(g, 1.88, 0.055, 0.94, [0, 0.752, 0], materials.darkWood, 0.5, 0.5);
  addBox(g, 1.64, 0.008, 0.74, [0, 0.782, 0], materials.greenLeather, 0.6, 0.6);

  // Desk Props: varied leather books, parchment scroll, brass inkwell
  addBox(g, 0.24, 0.042, 0.17, [-0.62, 0.805, 0.18], materials.oxbloodLeather, 1, 1, [0, 0.18, 0]);
  addBox(g, 0.22, 0.036, 0.16, [-0.61, 0.844, 0.17], materials.bookSpines, 1, 1, [0, 0.04, 0]);
  addBox(g, 0.23, 0.038, 0.17, [ 0.44, 0.803, -0.22], materials.greenLeather, 1, 1, [0, -0.14, 0]);
  addBox(g, 0.42, 0.006, 0.28, [0.06, 0.789, 0.04], materials.parchment, 1, 1, [0, 0.08, 0]);
  const scrollRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.30, 12), materials.parchment);
  scrollRoll.rotation.x = Math.PI / 2;
  scrollRoll.position.set(-0.14, 0.804, 0.04);
  g.add(scrollRoll);
  const inkwell = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.045, 8), materials.antiqueBrass);
  inkwell.position.set(-0.30, 0.808, 0.18);
  inkwell.userData.examine = {
    name: 'Brass inkwell',
    text: 'An eight-sided brass inkwell. Dry for a long time.',
  };
  g.add(inkwell);

  // OBJ_04: Spun Antique Brass Dome Banker Lamp
  const lx = 0.77, lz = -0.15;
  const lamp = new THREE.Group();
  lamp.userData.examine = {
    name: "Banker's lamp", view: { yaw: 0.5, pitch: 0.15 },
    text: 'A spun brass desk lamp. The shade is angled to light the writing surface and nothing else.',
  };
  g.add(lamp);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.078, 0.03, 20), materials.antiqueBrass);
  lampBase.position.set(lx, 0.795, lz);
  lamp.add(lampBase);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.013, 0.36, 12), materials.antiqueBrass);
  lampStem.position.set(lx, 0.98, lz);
  lamp.add(lampStem);
  const domePts = [
    new THREE.Vector2(0.00, 0.14), new THREE.Vector2(0.05, 0.135),
    new THREE.Vector2(0.11, 0.105), new THREE.Vector2(0.145, 0.045), new THREE.Vector2(0.15, 0.00),
  ];
  const lampDome = new THREE.Mesh(new THREE.LatheGeometry(domePts, 24), materials.antiqueBrass);
  lampDome.position.set(lx, 1.11, lz);
  lamp.add(lampDome);

  const lampGlow = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), materials.warmEmitter);
  lampGlow.position.set(pos[0] + lx, pos[1] + 1.12, pos[2] + lz);
  flameParent.add(lampGlow);
  // The bulb lives in the flame scene; examine brings it along. Non-enumerable: clone() JSON-copies userData.
  Object.defineProperty(lamp.userData, 'examineExtras', { value: [lampGlow] });

  // OBJ_06: Sculpted Soft Damask Study Armchair (curved cabriole legs + plump cushions + scrolled arms)
  const ch = new THREE.Group();
  ch.position.set(0.32, 0, -0.82);
  ch.rotation.y = -0.24;
  const cabGeo = makeCabrioleLeg(0.42, 0.024);
  for (const [cx, cz, ry] of [[-0.27, -0.25, -2.3], [0.27, -0.25, 2.3], [-0.27, 0.25, -0.8], [0.27, 0.25, 0.8]]) {
    const leg = new THREE.Mesh(cabGeo, materials.darkWood);
    leg.position.set(cx, 0, cz);
    leg.rotation.y = ry;
    ch.add(leg);
  }
  const seatMesh = new THREE.Mesh(makePlumpCushion(0.62, 0.14, 0.58, 2, 2), materials.damaskFabric);
  seatMesh.position.set(0, 0.46, 0.02);
  ch.add(seatMesh);
  const backMesh = new THREE.Mesh(makePlumpCushion(0.60, 0.64, 0.13, 3, 2), materials.damaskFabric);
  backMesh.position.set(0, 0.82, -0.24);
  backMesh.rotation.x = -0.10;
  ch.add(backMesh);
  // Swept wooden armrests
  for (const sx of [-0.30, 0.30]) {
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.48, 0.24),
      new THREE.Vector3(sx * 1.04, 0.64, 0.18),
      new THREE.Vector3(sx * 1.02, 0.66, -0.06),
      new THREE.Vector3(sx, 0.64, -0.22),
    ]);
    ch.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 14, 0.028, 8, false), materials.darkWood));
  }
  g.add(ch);

  const armil = buildArmillarySphere(materials, 0.82);
  armil.position.set(-0.74, 0.78, -0.26);
  g.add(armil);
  const deskBooks = buildBookStack(materials, 4);
  deskBooks.position.set(-0.44, 0.78, -0.28);
  deskBooks.rotation.y = 0.26;
  g.add(deskBooks);

  opaqueParent.add(g);
}

// =============================================================================
// SCULPTED ANATOMICAL BRONZE LEAPING HARE (OBJ_09)
// =============================================================================
function buildBronzeHareStatue(parent, pos, materials) {
  const ped = new THREE.Group();
  ped.name = 'OBJ_09'; // main.js may replace this group with assets/models/props/obj_09_leaping_hare.glb
  ped.userData.propId = 'OBJ_09';
  ped.position.set(...pos);

  // Fluted Classical Cream Limestone Pedestal
  addBox(ped, 0.44, 0.12, 0.44, [0, 0.06, 0], materials.carvedLimestone, 0.8, 0.8);
  addBox(ped, 0.36, 0.06, 0.36, [0, 0.15, 0], materials.carvedLimestone, 0.8, 0.8);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.155, 0.82, 20), materials.carvedLimestone);
  col.position.set(0, 0.59, 0);
  ped.add(col);
  addBox(ped, 0.38, 0.07, 0.38, [0, 1.035, 0], materials.carvedLimestone, 0.8, 0.8);
  addBox(ped, 0.42, 0.06, 0.42, [0, 1.10, 0], materials.carvedLimestone, 0.8, 0.8);

  // Bronze plinth + Anatomically sculpted leaping hare
  addBox(ped, 0.28, 0.025, 0.18, [0, 1.142, 0], materials.darkBronze, 1, 1);

  const hare = new THREE.Group();
  hare.userData.examine = {
    name: 'Bronze hare', mode: 'closeup', focusDist: 1.04, focusTargetOffset: [0, 0.08, 0], view: { yaw: 1.2, pitch: 0.2 },
    text: 'A leaping hare in dark bronze. The ears have been rubbed smooth, as if people touched them for luck on the way past.',
  };
  hare.position.set(0, 1.155, 0);
  hare.rotation.y = 0.68;

  // Curved arching spine from rump through ribcage to neck
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.14, 0.15),   // rump
    new THREE.Vector3(0, 0.19, 0.06),   // loin
    new THREE.Vector3(0, 0.22, -0.05),  // chest
    new THREE.Vector3(0, 0.28, -0.14),  // neck
    new THREE.Vector3(0, 0.33, -0.18),  // head base
  ]);
  const spineGeo = new THREE.TubeGeometry(spineCurve, 22, 0.058, 12, false);
  // Taper radius along spine (thick chest/rump, slim waist/neck)
  const spPos = spineGeo.attributes.position;
  for (let i = 0; i < spPos.count; i++) {
    const z = spPos.getZ(i);
    const t = Math.max(0, Math.min(1, (0.15 - z) / 0.33));
    const profile = t < 0.25 ? 0.95 : (t < 0.55 ? 0.72 : (t < 0.8 ? 1.05 : 0.62));
    const c = spineCurve.getPoint(t);
    spPos.setX(i, c.x + (spPos.getX(i) - c.x) * profile * 0.78);
    spPos.setY(i, c.y + (spPos.getY(i) - c.y) * profile * 1.10);
  }
  spineGeo.computeVertexNormals();
  hare.add(new THREE.Mesh(spineGeo, materials.darkBronze));

  // Sculpted head & tapered muzzle
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), materials.darkBronze);
  head.scale.set(0.76, 0.86, 1.35);
  head.position.set(0, 0.34, -0.20);
  head.rotation.x = 0.25;
  hare.add(head);

  // Alert long curved ears
  for (const ex of [-0.018, 0.018]) {
    const earCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ex, 0.37, -0.18),
      new THREE.Vector3(ex * 1.4, 0.44, -0.15),
      new THREE.Vector3(ex * 1.7, 0.50, -0.11),
    ]);
    hare.add(new THREE.Mesh(new THREE.TubeGeometry(earCurve, 10, 0.011, 7, false), materials.darkBronze));
  }

  // Swept hind legs (pushing off plinth) & outstretched forelegs
  for (const side of [-1, 1]) {
    const sx = side * 0.044;
    const hindCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.14, 0.13),
      new THREE.Vector3(sx * 1.15, 0.08, 0.16),
      new THREE.Vector3(sx, 0.02, 0.07),
      new THREE.Vector3(sx, 0.01, 0.03),
    ]);
    hare.add(new THREE.Mesh(new THREE.TubeGeometry(hindCurve, 12, 0.019, 7, false), materials.darkBronze));

    const foreCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.9, 0.21, -0.07),
      new THREE.Vector3(sx * 0.85, 0.18, -0.16),
      new THREE.Vector3(sx * 0.8, 0.20, -0.24),
    ]);
    hare.add(new THREE.Mesh(new THREE.TubeGeometry(foreCurve, 10, 0.014, 7, false), materials.darkBronze));
  }

  // Fluffy bobtail
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), materials.darkBronze);
  tail.position.set(0, 0.16, 0.19);
  hare.add(tail);

  ped.add(hare);
  parent.add(ped);
}

// =============================================================================
// BOTANICAL KENTIA PARLOR PALM (OBJ_13) WITH CURVED LANCEOLATE LEAFLETS
// =============================================================================
function makePalmLeafletGeometry(length = 0.24, width = 0.024) {
  const segs = 6;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = Math.sin(t * Math.PI) * width * (1.0 - t * 0.25);
    const z = t * length;
    const y = -t * t * length * 0.18; // gentle botanical droop
    positions.push(-w, y, z, w, y, z);
    uvs.push(0, t, 1, t);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildKentiaPalm(parent, pos, materials) {
  const palm = new THREE.Group();
  palm.position.set(...pos);

  // Carved Cream Limestone Urn
  const urnPts = [
    new THREE.Vector2(0.00, 0.00), new THREE.Vector2(0.21, 0.00), new THREE.Vector2(0.14, 0.11),
    new THREE.Vector2(0.11, 0.23), new THREE.Vector2(0.27, 0.44), new THREE.Vector2(0.30, 0.63),
    new THREE.Vector2(0.26, 0.67), new THREE.Vector2(0.00, 0.58),
  ];
  palm.add(new THREE.Mesh(new THREE.LatheGeometry(urnPts, 24), materials.carvedLimestone));

  const leafletGeo = makePalmLeafletGeometry(0.26, 0.022);
  const frondCount = 15;
  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2 + (f % 3) * 0.18;
    const hFrond = 0.88 + (f % 4) * 0.26;
    const reach = 0.48 + (f % 3) * 0.20;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0.58, 0),
      new THREE.Vector3(Math.cos(ang) * reach * 0.52, 0.58 + hFrond, Math.sin(ang) * reach * 0.52),
      new THREE.Vector3(Math.cos(ang) * reach, 0.58 + hFrond * 0.58, Math.sin(ang) * reach)
    );
    palm.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.008, 6, false), materials.palmFrond));

    // Pinnate pairs of tapered lanceolate leaflets along upper 70% of each arching rachis
    const pairs = 9;
    for (let p = 0; p < pairs; p++) {
      const t = 0.30 + (p / (pairs - 1)) * 0.66;
      const pt = curve.getPoint(t);
      const tan = curve.getTangent(t).normalize();
      for (const side of [-1, 1]) {
        const leaf = new THREE.Mesh(leafletGeo, materials.palmFrond);
        leaf.position.copy(pt);
        const yaw = Math.atan2(tan.x, tan.z) + side * (0.78 - t * 0.25);
        leaf.rotation.set(0.22 + t * 0.28, yaw, side * 0.18);
        const sc = 0.65 + Math.sin(t * Math.PI) * 0.55;
        leaf.scale.set(sc, sc, sc);
        palm.add(leaf);
      }
    }
  }
  parent.add(palm);
}

// =============================================================================
// ZONE C HERO OBJECTS: SOFT CHAIR (OBJ_08), TEA SERVICE (OBJ_10), PORTRAIT (OBJ_11),
// PENDANT (OBJ_12), FLOWY INTERACTIVE VELVET CURTAIN RIG
// =============================================================================
function buildParlorHeroObjects(opaqueParent, flameParent, spec, materials) {
  const g = new THREE.Group();

  // OBJ_11: Gilded Baroque Portrait Frame + Oil Canvas on South Wall
  const pf = new THREE.Group();
  pf.position.set(6.65, 2.18, -0.07);
  pf.userData.examine = {
    name: 'Oil portrait', mode: 'closeup', focusDist: 1.25, view: { yaw: Math.PI, pitch: 0 },
    text: 'Oil on canvas in a gilded frame. There is no nameplate, and no screw holes where one would have been.',
  };
  const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 1.26), materials.oilPortrait);
  canvasMesh.rotation.y = Math.PI;
  canvasMesh.position.z = -0.025;
  pf.add(canvasMesh);
  addBox(pf, 1.18, 0.11, 0.09, [0,  0.68, 0], materials.ormoluGold, 1.2, 0.6);
  addBox(pf, 1.18, 0.11, 0.09, [0, -0.68, 0], materials.ormoluGold, 1.2, 0.6);
  addBox(pf, 0.11, 1.44, 0.09, [-0.535, 0, 0], materials.ormoluGold, 0.6, 1.4);
  addBox(pf, 0.11, 1.44, 0.09, [ 0.535, 0, 0], materials.ormoluGold, 0.6, 1.4);
  g.add(pf);

  // OBJ_08: Sculpted Baroque Gilded-Crest Tufted Leather Armchair (soft curves, cabriole legs, rolled arms)
  const chair = new THREE.Group();
  chair.position.set(6.65, 0, -1.18);
  chair.rotation.y = Math.PI + 0.06;
  const cabGeo = makeCabrioleLeg(0.41, 0.026);
  for (const [cx, cz, ry] of [[-0.30, -0.27, -2.3], [0.30, -0.27, 2.3], [-0.30, 0.27, -0.8], [0.30, 0.27, 0.8]]) {
    const leg = new THREE.Mesh(cabGeo, materials.darkWood);
    leg.position.set(cx, 0, cz);
    leg.rotation.y = ry;
    chair.add(leg);
  }
  const seat = new THREE.Mesh(makePlumpCushion(0.68, 0.16, 0.64, 2, 2), materials.oxbloodLeather);
  seat.position.set(0, 0.45, 0.02);
  chair.add(seat);
  const backrest = new THREE.Mesh(makePlumpCushion(0.66, 0.68, 0.14, 3, 3), materials.oxbloodLeather);
  backrest.position.set(0, 0.82, -0.25);
  backrest.rotation.x = -0.10;
  chair.add(backrest);
  // Carved walnut frame & gilded baroque crest crowning the backrest
  const crest = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.030, 8, 20, Math.PI), materials.ormoluGold);
  crest.position.set(0, 1.13, -0.28);
  chair.add(crest);
  // Soft rolled leather & walnut arms
  for (const sx of [-0.33, 0.33]) {
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.47, 0.26),
      new THREE.Vector3(sx * 1.06, 0.64, 0.20),
      new THREE.Vector3(sx * 1.04, 0.67, -0.05),
      new THREE.Vector3(sx, 0.66, -0.24),
    ]);
    chair.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 14, 0.042, 10, false), materials.oxbloodLeather));
  }
  g.add(chair);

  // OBJ_09: Sculpted Bronze Leaping Hare on Fluted Limestone Pedestal
  buildBronzeHareStatue(g, [5.42, 0, -1.08], materials);

  // OBJ_10: Ornate Curved-Leg Mahogany Tea Table + Lathe-Turned Porcelain Teapot & Teacups
  const buildTeaTable = (tx, tz, withTeaSet) => {
    const tt = new THREE.Group();
    tt.position.set(tx, 0, tz);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.295, 0.034, 28), materials.walnutBoiserie);
    top.position.y = 0.65;
    tt.add(top);
    const shelf = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.024, 22), materials.darkWood);
    shelf.position.y = 0.20;
    tt.add(shelf);
    const tLegGeo = makeCabrioleLeg(0.64, 0.016);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      const leg = new THREE.Mesh(tLegGeo, materials.darkWood);
      leg.position.set(Math.cos(a) * 0.20, 0, Math.sin(a) * 0.20);
      leg.rotation.y = a;
      tt.add(leg);
    }
    if (withTeaSet) {
      // Lathe-turned delicate porcelain teapot with curved spout & handle
      const potPts = [
        new THREE.Vector2(0.00, 0.00), new THREE.Vector2(0.042, 0.00), new THREE.Vector2(0.072, 0.045),
        new THREE.Vector2(0.074, 0.085), new THREE.Vector2(0.045, 0.125), new THREE.Vector2(0.048, 0.138),
        new THREE.Vector2(0.018, 0.155), new THREE.Vector2(0.00, 0.165),
      ];
      const potSet = new THREE.Group();
      potSet.userData.examine = {
        name: 'Porcelain teapot', view: { yaw: 0.2, pitch: 0.3 },
        text: 'Thin white porcelain. Set out with two cups, and neither has been used.',
      };
      tt.add(potSet);
      const teapot = new THREE.Mesh(new THREE.LatheGeometry(potPts, 20), materials.porcelain);
      teapot.position.set(-0.07, 0.668, -0.04);
      potSet.add(teapot);
      const spout = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.01, 0.72, -0.04),
          new THREE.Vector3(0.028, 0.75, -0.04),
          new THREE.Vector3(0.042, 0.79, -0.04),
        ]), 10, 0.009, 8, false),
        materials.porcelain
      );
      potSet.add(spout);
      const pHandle = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.13, 0.78, -0.04),
          new THREE.Vector3(-0.175, 0.76, -0.04),
          new THREE.Vector3(-0.165, 0.70, -0.04),
          new THREE.Vector3(-0.13, 0.70, -0.04),
        ]), 12, 0.007, 8, false),
        materials.porcelain
      );
      potSet.add(pHandle);

      // Pair of delicate lathe-turned porcelain teacups + handles + saucers
      const saucerPts = [
        new THREE.Vector2(0.00, 0.00), new THREE.Vector2(0.034, 0.00),
        new THREE.Vector2(0.056, 0.012), new THREE.Vector2(0.058, 0.015),
      ];
      const cupPts = [
        new THREE.Vector2(0.00, 0.00), new THREE.Vector2(0.022, 0.00),
        new THREE.Vector2(0.036, 0.028), new THREE.Vector2(0.040, 0.052),
        new THREE.Vector2(0.037, 0.052), new THREE.Vector2(0.018, 0.008), new THREE.Vector2(0.00, 0.008),
      ];
      const sGeo = new THREE.LatheGeometry(saucerPts, 20);
      const cGeo = new THREE.LatheGeometry(cupPts, 20);
      for (const [cx, cz] of [[0.09, 0.05], [0.02, 0.13]]) {
        const saucer = new THREE.Mesh(sGeo, materials.porcelain);
        saucer.position.set(cx, 0.668, cz);
        tt.add(saucer);
        const cup = new THREE.Mesh(cGeo, materials.porcelain);
        cup.position.set(cx, 0.674, cz);
        tt.add(cup);
        const cHandle = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
            new THREE.Vector3(cx + 0.036, 0.718, cz),
            new THREE.Vector3(cx + 0.056, 0.712, cz),
            new THREE.Vector3(cx + 0.052, 0.688, cz),
            new THREE.Vector3(cx + 0.028, 0.684, cz),
          ]), 8, 0.004, 6, false),
          materials.porcelain
        );
        tt.add(cHandle);
      }
    }
    g.add(tt);
  };
  buildTeaTable(7.42, -1.92, true);

  // Left parlor side table with accent candle
  buildTeaTable(5.25, -1.85, false);
  const cHolder = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.055, 0.04, 16), materials.antiqueBrass);
  cHolder.position.set(5.25, 0.685, -1.85);
  g.add(cHolder);
  const cStick = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.16, 12), materials.meltedBeeswax);
  cStick.position.set(5.25, 0.785, -1.85);
  g.add(cStick);
  const cFlame = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), materials.warmEmitter);
  cFlame.scale.set(0.65, 1.6, 0.65);
  cFlame.position.set(...spec.zone_c_lights.accent_lamp.pos);
  if (spec.zone_c_lights.accent_lamp.power > 0) flameParent.add(cFlame);

  // OBJ_13: Botanical Kentia Parlor Palm
  buildKentiaPalm(g, [8.16, 0, -1.08], materials);

  // =========================================================================
  // FLOWY INTERACTIVE CHAMPAGNE VELVET CURTAIN RIG (responds to camera proximity!)
  // =========================================================================
  const curtainGroup = new THREE.Group();
  curtainGroup.position.set(9.10, 0, -2.60);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.65, 12), materials.antiqueBrass);
  rod.rotation.x = Math.PI / 2;
  rod.position.set(-0.02, 3.24, 0);
  curtainGroup.add(rod);

  const segZ = 44, segY = 24;
  const clothGeo = new THREE.PlaneGeometry(2.48, 3.20, segZ, segY);
  clothGeo.rotateY(-Math.PI / 2); // faces -X into Parlor, spans Z in [-1.24, +1.24], Y in [0, 3.20]
  clothGeo.translate(0, 1.60, 0);
  const clothPos = clothGeo.attributes.position;
  const baseClothPos = new Float32Array(clothPos.array.length);
  for (let i = 0; i < clothPos.count; i++) {
    const y = clothPos.getY(i);
    const z = clothPos.getZ(i);
    // Natural sinusoidal curtain pleats (softly deeper toward bottom)
    const pleat = Math.sin(z * 14.0) * (0.042 + 0.020 * (1.0 - y / 3.20));
    clothPos.setX(i, pleat);
    baseClothPos[i * 3 + 0] = pleat;
    baseClothPos[i * 3 + 1] = y;
    baseClothPos[i * 3 + 2] = z;
  }
  clothGeo.computeVertexNormals();
  const curtainMesh = new THREE.Mesh(clothGeo, materials.velvetDrape);
  curtainMesh.userData.dynamicShadowCaster = true;
  curtainGroup.add(curtainMesh);
  g.add(curtainGroup);

  // Damped spring state per Z-column (segZ + 1 columns)
  const nCols = segZ + 1;
  const colDispX = new Float32Array(nCols);
  const colDispZ = new Float32Array(nCols);
  const colVelX = new Float32Array(nCols);
  const colVelZ = new Float32Array(nCols);

  /** A sudden draught: every fold is pushed into the room and peaks about `metres` out, the middle a little further. */
  const impulseCurtain = (metres) => {
    for (let c = 0; c < nCols; c++) colVelX[c] -= metres * 9.0 * (0.72 + 0.28 * Math.sin((c / segZ) * Math.PI) + 0.10 * Math.sin(c * 1.7));
  };
  const curtainPush = () => Math.min(...colDispX); // most negative = furthest into the room

  const updateCurtain = (camWorldPos, dt, time) => {
    const safeDt = Math.min(0.033, Math.max(0.001, dt));
    const localCamX = camWorldPos.x - 9.10;
    const localCamZ = camWorldPos.z - (-2.60);

    for (let c = 0; c < nCols; c++) {
      const zCol = -1.24 + (c / segZ) * 2.48;
      const dx = localCamX;
      const dz = localCamZ - zCol;
      const dist = Math.hypot(dx, dz);

      // Interactive proximity push: touching/approaching pushes fabric away & stretches laterally
      let targetX = 0.0;
      let targetZ = 0.0;
      if (dist < 1.85) {
        const push = Math.pow(1.0 - dist / 1.85, 1.5);
        const inv = 1.0 / (dist + 0.08);
        targetX = -Math.sign(dx || -1) * push * 0.28;
        targetZ = -(dz * inv) * push * 0.24;
      }

      // Gentle ambient draft ripple
      const breeze = Math.sin(time * 1.6 + c * 0.35) * 0.008;

      // Damped harmonic spring (swings back & settles naturally when camera moves away)
      const k = 28.0;
      const damp = 4.2;
      const ax = (targetX + breeze - colDispX[c]) * k - colVelX[c] * damp;
      const az = (targetZ - colDispZ[c]) * k - colVelZ[c] * damp;
      colVelX[c] += ax * safeDt;
      colVelZ[c] += az * safeDt;
      colDispX[c] += colVelX[c] * safeDt;
      colDispZ[c] += colVelZ[c] * safeDt;
    }

    for (let iy = 0; iy <= segY; iy++) {
      const vy = iy / segY; // PlaneGeometry top row is iy=0 (y=3.20), bottom is iy=segY (y=0)
      const hangWeight = Math.pow(vy, 1.35); // Top pinned to brass rings (0), bottom swings freely (1)!
      for (let ix = 0; ix <= segZ; ix++) {
        const idx = iy * (segZ + 1) + ix;
        const bx = baseClothPos[idx * 3 + 0];
        const by = baseClothPos[idx * 3 + 1];
        const bz = baseClothPos[idx * 3 + 2];
        clothPos.setXYZ(idx, bx + colDispX[ix] * hangWeight, by, bz + colDispZ[ix] * hangWeight);
      }
    }
    clothPos.needsUpdate = true;
    clothGeo.computeVertexNormals();
  };

  // OBJ_12: Beaded Fringed Vintage Hanging Pendant Lamp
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
  const pFringe = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.195, 0.075, 24, 1, true), materials.ormoluGold);
  pFringe.position.set(pPos[0], pPos[1] - 0.095, pPos[2]);
  g.add(pFringe);

  opaqueParent.add(g);
  return { updateCurtain, impulseCurtain, curtainPush };
}

// =============================================================================
// MAIN EXPORT: BUILD CONNECTED ZONE B (LIBRARY STUDY) + ZONE C (PARLOR ALCOVE)
// =============================================================================
/** `secretDoor`: the doorway behind the north bookcase (portal_bi), when Wing 3 is in the house: the wall is cut and the bay hangs free. */
export function buildStudyAndParlor(spec, materials, { secretDoor = null } = {}) {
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
  const BW = BX1 - BX0;
  const BD = BZ1 - BZ0;

  // Hardwood floor + Rectangular Crimson Persian Rug + Dark Walnut Ceiling
  makePlane(BW, BD, 3.0, 3.2, [BX0 + BW * 0.5, 0.0, BZ0 + BD * 0.5], -Math.PI / 2, 0, materials.hardwoodFloor);
  makePlane(3.40, 4.50, 1.0, 1.25, [6.95, 0.008, -8.25], -Math.PI / 2, 0, materials.persianRug);
  makePlane(BW, BD, 2.5, 2.5, [BX0 + BW * 0.5, BH, BZ0 + BD * 0.5], Math.PI / 2, 0, materials.walnutBoiserie);

  // Lower Walnut Wainscot (Y: 0..0.92) + Low-Key Vintage Sage-Gold Damask Upper Walls (Y: 0.92..3.70)
  // West Wall split around doorway Z in [-9.80, -8.60], Y in [0, 2.58]
  makePlane(3.40, 0.92, 1.4, 0.35, [BX0, 0.46, -6.90], 0, Math.PI / 2, materials.walnutBoiserie);
  makePlane(3.40, BH - 0.92, 2.0, 1.6, [BX0, 0.92 + (BH - 0.92) * 0.5, -6.90], 0, Math.PI / 2, materials.sageDamask);
  makePlane(1.60, 0.92, 0.7, 0.35, [BX0, 0.46, -10.60], 0, Math.PI / 2, materials.walnutBoiserie);
  makePlane(1.60, BH - 0.92, 1.0, 1.6, [BX0, 0.92 + (BH - 0.92) * 0.5, -10.60], 0, Math.PI / 2, materials.sageDamask);
  makePlane(1.20, BH - 2.58, 0.8, 0.6, [BX0, 2.58 + (BH - 2.58) * 0.5, -9.20], 0, Math.PI / 2, materials.sageDamask);

  // North Wall (Z = -11.40) & East Wall (X = 9.84)
  const northWall = (x0, x1, y0, y1, mat, u, v, h0, h) => { // the texture runs on across the pieces
    const m = makePlane(x1 - x0, y1 - y0, 1, 1, [(x0 + x1) / 2, (y0 + y1) / 2, BZ0], 0, 0, mat), uv = m.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 - BX0 + uv.getX(i) * (x1 - x0)) / BW * u, (y0 - h0 + uv.getY(i) * (y1 - y0)) / h * v);
  };
  const cuts = secretDoor ? [[BX0, secretDoor.lo, 0], [secretDoor.lo, secretDoor.hi, secretDoor.height], [secretDoor.hi, BX1, 0]] : [[BX0, BX1, 0]];
  for (const [x0, x1, from] of cuts) {
    if (from < 0.92) northWall(x0, x1, from, 0.92, materials.walnutBoiserie, 2.4, 0.35, 0, 0.92);
    northWall(x0, x1, Math.max(0.92, from), BH, materials.sageDamask, 3.6, 1.6, 0.92, BH - 0.92);
  }
  makePlane(BD, BH, 2.6, 1.0, [BX1, BH * 0.5, BZ0 + BD * 0.5], 0, -Math.PI / 2, materials.walnutBoiserie);

  // Dado rail & Stepped Mahogany Crown Molding
  for (const [x0, x1, from] of cuts) if (from < 0.92) addBox(opaqueGroup, x1 - x0, 0.08, 0.08, [(x0 + x1) / 2, 0.92, BZ0 + 0.04], materials.darkWood);
  addBox(opaqueGroup, BW, 0.16, 0.16, [BX0 + BW * 0.5, BH - 0.08, BZ0 + 0.08], materials.darkWood);
  addBox(opaqueGroup, 0.16, 0.16, BD, [BX0 + 0.08, BH - 0.08, BZ0 + BD * 0.5], materials.darkWood);
  addBox(opaqueGroup, 0.16, 0.16, BD, [BX1 - 0.08, BH - 0.08, BZ0 + BD * 0.5], materials.darkWood);

  // Deep 3D Recessed Mahogany Bookcases (OBJ_07)
  buildBookcaseRun(opaqueGroup, 5.70, 3.54, 0.36, 4, [BX1 - 0.18, 0, -8.30], -Math.PI / 2, materials);
  let secretBay = null;
  if (secretDoor) {
    buildBookcaseRun(opaqueGroup, 1.16, 3.54, 0.36, 1, [7.72, 0, BZ0 + 0.18], 0, materials, { bay: 0, shelf: 1, dx: -0.24 });
    secretBay = buildBookcaseRun(new THREE.Group(), 1.16, 3.54, 0.36, 1, [8.88, 0, BZ0 + 0.18], 0, materials);
  } else buildBookcaseRun(opaqueGroup, 2.32, 3.54, 0.36, 2, [8.30, 0, BZ0 + 0.18], 0, materials, { bay: 0, shelf: 1, dx: -0.24 });
  buildBookcaseRun(opaqueGroup, 2.85, 3.54, 0.36, 2, [BX0 + 0.18, 0, -6.95], Math.PI / 2, materials);

  // Tudor Carved Limestone Fireplace + Static Ember Bed + Hearth Fire (OBJ_05)
  buildTudorFireplace(opaqueGroup, flameGroup, [5.96, 0, BZ0], materials);

  // Mahogany Writing Desk, Banker Lamp, Sculpted Study Armchair & Desk Props
  buildStudyDeskEnsemble(opaqueGroup, flameGroup, [6.95, 0, -8.25], materials);

  // Victorian 6-Arm Antique Brass Chandelier (OBJ_02)
  buildVictorianBrassChandelier(opaqueGroup, flameGroup, spec, materials);

  // ===========================================================================
  // GRAND PANELED WALNUT ARCHWAY PORTAL (Z = -5.20, opening X: 4.70..8.60, Y: 0..3.25)
  // ===========================================================================
  addBox(opaqueGroup, 0.68, BH, 0.24, [4.38, BH * 0.5, BZ1], materials.walnutBoiserie, 0.5, 1.0);
  addBox(opaqueGroup, 1.24, BH, 0.24, [9.22, BH * 0.5, BZ1], materials.walnutBoiserie, 0.5, 1.0);
  addBox(opaqueGroup, 3.92, BH - 3.25, 0.26, [6.65, 3.25 + (BH - 3.25) * 0.5, BZ1], materials.walnutBoiserie, 1.5, 0.3);
  addBox(opaqueGroup, 0.16, 3.30, 0.32, [4.72, 1.65, BZ1], materials.darkWood, 0.5, 1.0);
  addBox(opaqueGroup, 0.16, 3.30, 0.32, [8.58, 1.65, BZ1], materials.darkWood, 0.5, 1.0);
  addBox(opaqueGroup, 4.08, 0.16, 0.34, [6.65, 3.25, BZ1], materials.darkWood, 1.5, 0.4);

  // ===========================================================================
  // ZONE C — Walnut-Paneled Parlor Alcove (X: 4.04..9.24, Z: -5.20..0.00, Y: 0..3.65)
  // ===========================================================================
  const CX0 = 4.04, CX1 = 9.24, CZ0 = -5.20, CZ1 = 0.00, CH = 3.65;
  const CW = CX1 - CX0;
  const CD = CZ1 - CZ0;

  makePlane(CW, CD, 2.6, 2.6, [CX0 + CW * 0.5, 0.0, CZ0 + CD * 0.5], -Math.PI / 2, 0, materials.hardwoodFloor);
  const roundRug = new THREE.Mesh(new THREE.CircleGeometry(1.82, 48), materials.persianRug);
  roundRug.rotation.x = -Math.PI / 2;
  roundRug.position.set(6.64, 0.009, -2.55);
  opaqueGroup.add(roundRug);
  makePlane(CW, CD, 2.2, 2.2, [CX0 + CW * 0.5, CH, CZ0 + CD * 0.5], Math.PI / 2, 0, materials.walnutBoiserie);

  for (const bx of [4.04, 5.77, 7.50, 9.24]) {
    addBox(opaqueGroup, 0.22, 0.22, CD, [bx, CH - 0.11, CZ0 + CD * 0.5], materials.darkWood, 0.5, 1.2);
  }
  for (const bz of [-5.20, -3.47, -1.73, 0.00]) {
    addBox(opaqueGroup, CW, 0.22, 0.22, [CX0 + CW * 0.5, CH - 0.11, bz], materials.darkWood, 1.2, 0.5);
  }

  // Lower Walnut Wainscot + Low-Key Sage Damask Upper Wall Insets on Parlor Walls
  makePlane(CD, 0.92, 2.2, 0.35, [CX0, 0.46, CZ0 + CD * 0.5], 0, Math.PI / 2, materials.walnutBoiserie);
  makePlane(CD, CH - 0.92, 3.2, 1.6, [CX0, 0.92 + (CH - 0.92) * 0.5, CZ0 + CD * 0.5], 0, Math.PI / 2, materials.sageDamask);
  makePlane(CD, CH, 2.2, 1.0, [CX1, CH * 0.5, CZ0 + CD * 0.5], 0, -Math.PI / 2, materials.walnutBoiserie);
  makePlane(CW, 0.92, 2.2, 0.35, [CX0 + CW * 0.5, 0.46, CZ1], 0, Math.PI, materials.walnutBoiserie);
  makePlane(CW, CH - 0.92, 3.2, 1.6, [CX0 + CW * 0.5, 0.92 + (CH - 0.92) * 0.5, CZ1], 0, Math.PI, materials.sageDamask);

  addBox(opaqueGroup, CW, 0.10, 0.09, [CX0 + CW * 0.5, 0.92, CZ1 - 0.045], materials.darkWood);
  addBox(opaqueGroup, 0.09, 0.10, CD, [CX0 + 0.045, 0.92, CZ0 + CD * 0.5], materials.darkWood);
  for (const px of [4.85, 5.78, 7.52, 8.45]) {
    addBox(opaqueGroup, 0.16, CH - 0.22, 0.12, [px, (CH - 0.22) * 0.5, CZ1 - 0.06], materials.darkWood);
  }

  const curtain = buildParlorHeroObjects(opaqueGroup, flameGroup, spec, materials);

  // Study alcove & Parlor antique dressing
  const studySideChair = buildHighBackChair(materials, materials.damaskFabric);
  studySideChair.name = 'PH_Armchair_Study';
  studySideChair.userData.rooms = ['zone_b'];
  studySideChair.position.set(4.56, 0, -10.52);
  studySideChair.rotation.y = 0.85;
  opaqueGroup.add(studySideChair);

  const studySideTable = buildConsoleTable(materials, { w: 0.76, d: 0.42, h: 0.74 });
  studySideTable.name = 'PH_Console_Study';
  studySideTable.userData.rooms = ['zone_b'];
  studySideTable.position.set(4.52, 0, -5.65);
  studySideTable.rotation.y = Math.PI / 2;
  opaqueGroup.add(studySideTable);
  const decanter = buildDecanterTray(materials);
  decanter.name = 'PH_Goblets_Study';
  decanter.userData.rooms = ['zone_b'];
  decanter.position.set(4.52, 0.74, -5.65);
  opaqueGroup.add(decanter);

  // Parlor west-wall console sideboard + 5-arm candelabra + porcelain urn + gilt mirror
  const pConsole = buildConsoleTable(materials, { w: 1.38, d: 0.44, h: 0.82 });
  pConsole.name = 'PH_Console_Parlor';
  pConsole.userData.rooms = ['zone_c'];
  pConsole.position.set(4.32, 0, -2.55);
  pConsole.rotation.y = Math.PI / 2;
  opaqueGroup.add(pConsole);
  const pCand = buildCandelabra(materials, 5, 0.92);
  pCand.name = 'PH_Candleholders_Parlor';
  pCand.userData.rooms = ['zone_c'];
  pCand.position.set(4.32, 0.82, -2.95);
  opaqueGroup.add(pCand);
  const pUrn = buildAntiqueUrn(materials, materials.porcelain, 0.88, true);
  pUrn.name = 'PH_Vase_Parlor';
  pUrn.userData.rooms = ['zone_c'];
  pUrn.position.set(4.32, 0.82, -2.14);
  opaqueGroup.add(pUrn);
  const pBooks = buildBookStack(materials, 3);
  pBooks.name = 'PH_Books_Parlor';
  pBooks.userData.rooms = ['zone_c'];
  pBooks.position.set(4.32, 0.82, -2.55);
  pBooks.rotation.y = 1.42;
  opaqueGroup.add(pBooks);
  const pMirror = buildCarvedFrame(materials, 1.18, 1.56, { mirror: true });
  pMirror.position.set(4.09, 2.38, -2.55);
  pMirror.rotation.y = Math.PI / 2;
  opaqueGroup.add(pMirror);

  // Parlor brass refractor telescope & high-back velvet chair (clear of archway X=4.70..8.10, hare at [5.42,-1.08], palm at [8.16,-1.08])
  const scope = buildBrassTelescope(materials);
  scope.position.set(8.55, 0, -3.72);
  scope.rotation.y = -2.35;
  opaqueGroup.add(scope);
  const pChair = buildHighBackChair(materials, materials.velvetDrape);
  pChair.name = 'PH_Armchair_Parlor';
  pChair.userData.rooms = ['zone_c'];
  pChair.position.set(8.48, 0, -4.55);
  pChair.rotation.y = -0.65;
  opaqueGroup.add(pChair);

  return { opaqueGroup, flameGroup, secretBay, ...curtain };
}
