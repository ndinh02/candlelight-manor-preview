import * as THREE from 'three';
import {
  buildConsoleTable, buildCandelabra, buildCarvedFrame, buildAntiqueUrn,
  buildBookStack, buildHighBackChair, buildLongcaseClock, buildFloorTorchere, buildCassoneChest,
} from './antiqueDressing.js';

/**
 * Builds the Grand Baroque Frescoed Hall (Zone A — matching IMG_2034.JPG)
 * Metric dimensions: X in [-3.80, +3.80], Z in [-11.40, 0.00], Y in [0, 4.60..5.85].
 * Uses pure Three.js BufferGeometry + custom ShaderMaterials supplied by caller.
 */

function makeBox(w, h, d, uvScaleU = 1, uvScaleV = 1) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny > 0.5) {
      uv.setXY(i, (x + w * 0.5) * uvScaleU, (z + d * 0.5) * uvScaleV);
    } else if (nx > 0.5) {
      uv.setXY(i, (z + d * 0.5) * uvScaleU, (y + h * 0.5) * uvScaleV);
    } else {
      uv.setXY(i, (x + w * 0.5) * uvScaleU, (y + h * 0.5) * uvScaleV);
    }
  }
  geo.computeTangents?.();
  return geo;
}

/**
 * Creates a sculpted Baroque gilded pedestal urn matching IMG_2034.JPG side niches.
 */
function buildBaroqueUrnGeometry() {
  const pts = [
    new THREE.Vector2(0.00, 0.00),
    new THREE.Vector2(0.18, 0.00),
    new THREE.Vector2(0.17, 0.06),
    new THREE.Vector2(0.11, 0.11),
    new THREE.Vector2(0.075, 0.19),
    new THREE.Vector2(0.095, 0.25),
    new THREE.Vector2(0.21, 0.36),
    new THREE.Vector2(0.26, 0.50),
    new THREE.Vector2(0.24, 0.64),
    new THREE.Vector2(0.15, 0.72),
    new THREE.Vector2(0.19, 0.78),
    new THREE.Vector2(0.25, 0.84),
    new THREE.Vector2(0.23, 0.87),
    new THREE.Vector2(0.14, 0.84),
    new THREE.Vector2(0.00, 0.76),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  // Subtle baroque gadrooning (fluted ribs on belly)
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (y > 0.30 && y < 0.68 && r > 0.05) {
      const ang = Math.atan2(z, x);
      const flute = 1.0 + 0.045 * Math.sin(ang * 16.0) * Math.sin(((y - 0.30) / 0.38) * Math.PI);
      pos.setX(i, x * flute);
      pos.setZ(i, z * flute);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the vaulted coved baroque fresco ceiling (curving from Y=4.60 at |X|=3.80 up to Y=5.85 at X=0).
 */
function buildVaultedCeilingGeometry(W, L, H, HApex) {
  const segX = 28;
  const segZ = 24;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const vz = iz / segZ;
    const z = -L * vz;
    for (let ix = 0; ix <= segX; ix++) {
      const ux = ix / segX;
      const x = -W + 2 * W * ux;
      const y = H + (HApex - H) * Math.sin(ux * Math.PI);
      positions.push(x, y, z);
      uvs.push(ux * 2.0, vz * 2.8);
    }
  }
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * (segX + 1) + ix;
      const b = a + 1;
      const c = (iz + 1) * (segX + 1) + ix;
      const d = c + 1;
      // Winding so normals point downward into the chamber (-Y)
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds North and South arched lunette end-walls closing the vaulted ceiling.
 */
function buildVaultLunette(W, H, HApex, zPos, flipNormal) {
  const segX = 28;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let ix = 0; ix <= segX; ix++) {
    const ux = ix / segX;
    const x = -W + 2 * W * ux;
    const yTop = H + (HApex - H) * Math.sin(ux * Math.PI);
    positions.push(x, H, zPos);
    uvs.push(ux * 2.0, 0.0);
    positions.push(x, yTop, zPos);
    uvs.push(ux * 2.0, (yTop - H) / 2.5);
  }
  for (let ix = 0; ix < segX; ix++) {
    const a = ix * 2, b = a + 1, c = a + 2, d = a + 3;
    if (!flipNormal) {
      indices.push(a, c, b, b, c, d);
    } else {
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the entire Grand Baroque Frescoed Hall scene group and returns collision/VPL surfaces.
 */
export function buildGrandChamber(materials, { northDoor = null } = {}) { // `northDoor`: portal_ag, when there is a room behind the tall doors
  const group = new THREE.Group();
  group.name = 'GrandBaroqueHall';

  const W = 3.80;
  const L = 11.40;
  const H = 4.60;
  const HApex = 5.85;

  // 1. DIAMOND STONE FLOOR (subdivided plane with subtle antique unevenness + custom rubble-edge blending in GLSL)
  const floorGeo = new THREE.PlaneGeometry(W * 2, L, 48, 72);
  floorGeo.rotateX(-Math.PI / 2);
  floorGeo.translate(0, 0, -L * 0.5);
  // World-space UV so floor_caustic_ao (0..1) and tile repeat match C++ baker 1:1!
  const fPos = floorGeo.attributes.position;
  const fUv = floorGeo.attributes.uv;
  for (let i = 0; i < fPos.count; i++) {
    const wx = fPos.getX(i);
    const wz = fPos.getZ(i);
    fUv.setXY(i, (wx + W) / (W * 2), -wz / L);
  }
  floorGeo.computeVertexNormals();
  const floorMesh = new THREE.Mesh(floorGeo, materials.diamondFloor);
  floorMesh.name = 'DiamondStoneFloor';
  group.add(floorMesh);

  // 2. FOUR FRESCOED WALLS (3 architectural bays along East/West matching IMG_2034.JPG)
  const makeWall = (width, height, repeatX, repeatY, pos, rotY) => {
    const g = new THREE.PlaneGeometry(width, height, 24, 12);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * repeatX, uv.getY(i) * repeatY);
    }
    const m = new THREE.Mesh(g, materials.frescoWall);
    m.position.set(...pos);
    m.rotation.y = rotY;
    group.add(m);
    return m;
  };
  // West Wall (X = -3.80, facing +X) and East Wall (X = +3.80, facing -X), each split around its doorway
  // at Z in [-9.80, -8.60], Y in [0, 2.58]: the open one to the study, and the oak door to the cloister (portal_ad).
  const makeSideWallPanel = (side, zStart, zEnd, yStart, yEnd) => {
    const pw = Math.abs(zEnd - zStart);
    const ph = yEnd - yStart;
    const g = new THREE.PlaneGeometry(pw, ph, Math.max(4, Math.round(pw * 2)), Math.max(4, Math.round(ph * 2)));
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const uLoc = uv.getX(i);
      const vLoc = uv.getY(i);
      // Continuous UV matching full L=11.40, repeatX=3.0, H=4.60
      const zWorld = side > 0 ? zEnd + uLoc * pw : zStart - uLoc * pw; // +localX runs toward +Z on the east wall, -Z on the west
      const uFull = (side > 0 ? (zWorld + L) / L : -zWorld / L) * 3.0;
      const vFull = (yStart + vLoc * ph) / H;
      uv.setXY(i, uFull, vFull);
    }
    const m = new THREE.Mesh(g, materials.frescoWall);
    m.position.set(side * W, (yStart + yEnd) * 0.5, (zStart + zEnd) * 0.5);
    m.rotation.y = -side * Math.PI / 2;
    group.add(m);
  };
  for (const side of [-1, 1]) {
    makeSideWallPanel(side, 0.0, -8.60, 0.0, H);     // South of doorway
    makeSideWallPanel(side, -9.80, -L, 0.0, H);      // North of doorway
    makeSideWallPanel(side, -8.60, -9.80, 2.58, H);  // Transom above doorway
  }
  // North Wall (Z = -11.40, facing +Z)
  if (!northDoor) makeWall(W * 2, H, 2.0, 1.0, [0, H * 0.5, -L], 0);
  else for (const [x0, x1, y0] of [[-W, northDoor.lo, 0], [northDoor.lo, northDoor.hi, northDoor.height], [northDoor.hi, W, 0]]) {
    const uv = makeWall(x1 - x0, H - y0, 1, 1, [(x0 + x1) / 2, (y0 + H) / 2, -L], 0).geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 + W + uv.getX(i) * (x1 - x0)) / W, (y0 + uv.getY(i) * (H - y0)) / H);
  }
  // South Wall (Z = 0, facing -Z)
  makeWall(W * 2, H, 2.0, 1.0, [0, H * 0.5, 0], Math.PI);

  // 3. VAULTED BAROQUE FRESCO CEILING + LUNETTE END CAPS
  const vaultMesh = new THREE.Mesh(buildVaultedCeilingGeometry(W, L, H, HApex), materials.vaultCeiling);
  group.add(vaultMesh);
  group.add(new THREE.Mesh(buildVaultLunette(W, H, HApex, -L, false), materials.vaultCeiling));
  group.add(new THREE.Mesh(buildVaultLunette(W, H, HApex, 0, true), materials.vaultCeiling));

  // Vaulted transverse stucco ceiling ribs (adds crisp 3D shadow relief to multi-bounce GI!)
  for (const rz of [-0.60, -4.15, -7.70, -10.85]) {
    const pts = [];
    for (let s = 0; s <= 24; s++) {
      const u = s / 24;
      const x = -W + 2 * W * u;
      const y = H + (HApex - H) * Math.sin(u * Math.PI) - 0.05;
      pts.push(new THREE.Vector3(x, y, rz));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const rib = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.10, 8, false), materials.stuccoTrim);
    group.add(rib);
  }

  // 4. PROTRUDING CLASSICAL PILASTERS, DADO BASES & CORNICE ENTABLATURE
  const pilZ = [-0.60, -4.15, -7.70, -10.85];
  for (const pz of pilZ) {
    for (const side of [-1, 1]) {
      const xBase = side * (W - 0.13);
      // Pilaster shaft
      const shaft = new THREE.Mesh(makeBox(0.26, H - 0.20, 0.54, 0.35, 0.25), materials.stuccoTrim);
      shaft.position.set(xBase, (H - 0.20) * 0.5, pz);
      group.add(shaft);
      // Plinth base
      const plinth = new THREE.Mesh(makeBox(0.34, 0.62, 0.64, 0.4, 0.4), materials.stuccoTrim);
      plinth.position.set(side * (W - 0.17), 0.31, pz);
      group.add(plinth);
      // Gilded Corinthian capital block
      const cap = new THREE.Mesh(makeBox(0.36, 0.34, 0.68, 0.9, 0.9), materials.ormoluGold);
      cap.position.set(side * (W - 0.18), H - 0.32, pz);
      group.add(cap);
    }
  }
  // North wall pilasters flanking rear tall shuttered double doors
  for (const sx of [-1.24, 1.24]) {
    const np = new THREE.Mesh(makeBox(0.44, H - 0.18, 0.26, 0.35, 0.25), materials.stuccoTrim);
    np.position.set(sx, (H - 0.18) * 0.5, -L + 0.13);
    group.add(np);
    const ncap = new THREE.Mesh(makeBox(0.54, 0.32, 0.34, 0.9, 0.9), materials.ormoluGold);
    ncap.position.set(sx, H - 0.32, -L + 0.17);
    group.add(ncap);
  }

  // Continuous stepped Cornice & Dado Rail around walls
  const addCorniceBar = (w, h, d, pos) => {
    const m = new THREE.Mesh(makeBox(w, h, d, 0.4, 0.4), materials.stuccoTrim);
    m.position.set(...pos);
    group.add(m);
  };
  // Upper Cornice (Y = 4.46..4.68)
  addCorniceBar(0.34, 0.24, L, [-W + 0.17, 4.54, -L * 0.5]);
  addCorniceBar(0.34, 0.24, L, [W - 0.17, 4.54, -L * 0.5]);
  addCorniceBar(W * 2, 0.24, 0.34, [0, 4.54, -L + 0.17]);
  addCorniceBar(W * 2, 0.24, 0.34, [0, 4.54, -0.17]);
  // Lower Dado wainscoting rail (Y = 1.24) — broken cleanly around hearths (Z=-3.4..-1.6) and side doorways (Z=-9.9..-8.5)!
  for (const side of [-1, 1]) {
    const xPos = side * (W - 0.08);
    addCorniceBar(0.16, 0.12, 1.58, [xPos, 1.24, -0.79]);   // South wall to hearth
    addCorniceBar(0.16, 0.12, 5.10, [xPos, 1.24, -5.95]);   // Hearth to doorway
    addCorniceBar(0.16, 0.12, 1.48, [xPos, 1.24, -10.66]);  // Doorway to North wall
  }

  // 5. REAR TALL SHUTTERED DOUBLE DOORS (Z = -11.40, matching IMG_2034.JPG center background)
  const doorFrameTop = new THREE.Mesh(makeBox(2.24, 0.24, 0.22, 0.5, 0.5), materials.stuccoTrim);
  doorFrameTop.position.set(0, 3.36, -L + 0.11);
  group.add(doorFrameTop);
  if (!northDoor) for (const sx of [-0.46, 0.46]) {
    const leaf = new THREE.Mesh(makeBox(0.88, 3.24, 0.10, 0.45, 0.35), materials.shutteredWood);
    leaf.position.set(sx, 1.62, -L + 0.06);
    group.add(leaf);
    for (const py of [0.65, 1.65, 2.65]) {
      const panel = new THREE.Mesh(makeBox(0.64, 0.72, 0.14, 0.5, 0.5), materials.shutteredWood);
      panel.position.set(sx, py, -L + 0.07);
      group.add(panel);
    }
  }

  // 6. SIDE DOORWAYS: the west one has a door in it (wing2Builder.js), the east one stands open to the library study
  {
    const xW = -W;
    for (const dz of [-0.65, 0.65]) {
      const jamb = new THREE.Mesh(makeBox(0.22, 2.74, 0.14, 0.5, 0.5), materials.darkWood);
      jamb.position.set(xW + 0.10, 1.37, -9.20 + dz);
      group.add(jamb);
    }
    const lintel = new THREE.Mesh(makeBox(0.24, 0.18, 1.46, 0.5, 0.5), materials.darkWood);
    lintel.position.set(xW + 0.11, 2.68, -9.20);
    group.add(lintel);
  }
  // East Open Portal Architrave & Deep Mahogany Reveal (X = 3.74..4.10, Z = -9.80..-8.60, Y = 0..2.58)
  {
    const revealW = 0.36;
    const xMid = W + 0.12;
    for (const dz of [-0.66, 0.66]) {
      const jamb = new THREE.Mesh(makeBox(revealW, 2.74, 0.14, 0.5, 0.5), materials.darkWood);
      jamb.position.set(xMid, 1.37, -9.20 + dz);
      group.add(jamb);
    }
    const lintel = new THREE.Mesh(makeBox(revealW + 0.04, 0.18, 1.48, 0.5, 0.5), materials.darkWood);
    lintel.position.set(xMid, 2.66, -9.20);
    group.add(lintel);
    const threshold = new THREE.Mesh(makeBox(0.28, 0.02, 1.24, 0.5, 0.5), materials.darkWood);
    threshold.position.set(xMid, 0.01, -9.20);
    group.add(threshold);
  }

  // 7. BOARDED SIDE HEARTH RECESSES + GILDED BAROQUE URNS IN FRONT BAYS (matching IMG_2034.JPG)
  const urnGeo = buildBaroqueUrnGeometry();
  for (const side of [-1, 1]) {
    const xW = side * W;
    const hearthBack = new THREE.Mesh(makeBox(0.12, 1.18, 1.48, 0.5, 0.5), materials.darkVoid);
    hearthBack.position.set(xW - side * 0.05, 0.59, -2.50);
    group.add(hearthBack);
    const board = new THREE.Mesh(makeBox(0.08, 1.06, 1.28, 0.6, 0.6), materials.darkWood);
    board.position.set(xW - side * 0.13, 0.53, -2.50);
    board.rotation.z = side * 0.10;
    group.add(board);
    for (const dz of [-0.82, 0.82]) {
      const hJamb = new THREE.Mesh(makeBox(0.22, 1.28, 0.18, 0.5, 0.5), materials.stuccoTrim);
      hJamb.position.set(xW - side * 0.11, 0.64, -2.50 + dz);
      group.add(hJamb);
    }
    const hMantel = new THREE.Mesh(makeBox(0.46, 0.18, 1.88, 0.5, 0.5), materials.stuccoTrim);
    hMantel.position.set(xW - side * 0.23, 1.32, -2.50);
    group.add(hMantel);

    const corbel = new THREE.Mesh(makeBox(0.46, 0.16, 0.50, 0.5, 0.5), materials.stuccoTrim);
    corbel.position.set(xW - side * 0.23, 1.36, -5.92);
    group.add(corbel);

    for (const uz of [-2.50, -5.92]) {
      const urn = new THREE.Mesh(urnGeo, materials.ormoluGold);
      urn.position.set(xW - side * 0.26, uz === -2.50 ? 1.411 : 1.441, uz);
      urn.scale.setScalar(uz === -2.50 ? 1.02 : 0.82);
      urn.userData.examine = {
        name: 'Gilded urn',
        mode: 'closeup',
        focusDist: 0.95,
        text: 'A baroque urn, gilt over bronze. It is heavier than it looks and does not appear to open.',
      };
      group.add(urn);
    }
  }

  // 8. SUBTLE FLAT PLASTER FLAKES & DUSTY MASONRY DEBRIS TUCKED ALONG WALL EDGES (matching IMG_2034.JPG!)
  const rubbleBase = new THREE.DodecahedronGeometry(1.0, 0);
  const rubbleCount = 160;
  const rubbleInst = new THREE.InstancedMesh(rubbleBase, materials.rubbleChunk, rubbleCount);
  const dummy = new THREE.Object3D();
  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < rubbleCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    // Concentrate debris near the dusty side wall aprons (X in 2.35..3.68), leaving central diamond runway crisp!
    const wx = side * (2.38 + Math.pow(rand(), 0.7) * 1.32);
    const wz = -0.5 - rand() * 10.5;
    const sx = 0.025 + rand() * 0.068;
    const sy = 0.005 + rand() * 0.015; // Flat fallen plaster flakes, NOT chunky boulders!
    const sz = 0.025 + rand() * 0.068;
    dummy.position.set(wx, sy * 0.45, wz);
    dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rubbleInst.setMatrixAt(i, dummy.matrix);
  }
  rubbleInst.instanceMatrix.needsUpdate = true;
  group.add(rubbleInst);

  // 9. 18th/19th-CENTURY PALAZZO ANTIQUE DRESSING (reuses existing shared materials -> +0 draw calls)
  // Aisle runner rug along central nave (y=0.006, stepped over cleanly by walk.js)
  const runnerGeo = new THREE.PlaneGeometry(1.92, 9.6);
  runnerGeo.rotateX(-Math.PI / 2);
  const runner = new THREE.Mesh(runnerGeo, materials.persianRug);
  runner.position.set(0, 0.006, -5.6);
  group.add(runner);

  // Carved cabriole console tables, candelabras, porcelain urns, book stacks & tall gilt mirrors in side bays
  for (const side of [-1, 1]) {
    const wallX = side * W;
    const faceRot = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    for (const cz of [-4.25, -7.45]) {
      const bayTag = `${side < 0 ? 'L' : 'R'}_${cz === -4.25 ? '1' : '2'}`;
      const con = buildConsoleTable(materials, { w: 1.24, d: 0.42, h: 0.82 });
      con.name = `PH_Console_Hall_${bayTag}`;
      con.userData.rooms = ['zone_a'];
      con.position.set(wallX - side * 0.25, 0, cz);
      con.rotation.y = faceRot;
      group.add(con);

      const cand = buildCandelabra(materials, 3, 0.95);
      cand.name = `PH_Candleholders_Hall_${bayTag}`;
      cand.userData.rooms = ['zone_a'];
      cand.position.set(wallX - side * 0.25, 0.82, cz - 0.34);
      group.add(cand);

      const vase = buildAntiqueUrn(materials, materials.porcelain, 0.85, true);
      vase.name = `PH_Vase_Hall_${bayTag}`;
      vase.userData.rooms = ['zone_a'];
      vase.position.set(wallX - side * 0.25, 0.82, cz + 0.34);
      group.add(vase);

      const books = buildBookStack(materials, 4);
      books.name = `PH_Books_Hall_${bayTag}`;
      books.userData.rooms = ['zone_a'];
      books.position.set(wallX - side * 0.24, 0.82, cz + 0.02);
      books.rotation.y = faceRot + 0.14 * side;
      group.add(books);

      const mirror = buildCarvedFrame(materials, 1.06, 1.54, { mirror: true });
      mirror.position.set(wallX - side * 0.05, 2.38, cz);
      mirror.rotation.y = faceRot;
      group.add(mirror);
    }

    // Tall gilded overmantel mirrors above both boarded side hearths
    const hm = buildCarvedFrame(materials, 1.32, 1.62, { mirror: true });
    hm.position.set(wallX - side * 0.05, 2.74, -2.50);
    hm.rotation.y = faceRot;
    group.add(hm);
  }

  // Grandfather longcase clock in north-east corner (cleanly outside north door & east portal)
  const hallClock = buildLongcaseClock(materials);
  hallClock.position.set(3.14, 0, -11.02);
  hallClock.rotation.y = -0.35;
  group.add(hallClock);

  // Carved baroque cassone chest / gothic commode in south-west bay
  const chest = buildCassoneChest(materials);
  chest.name = 'PH_Commode_Hall_SW';
  chest.userData.rooms = ['zone_a'];
  chest.position.set(-3.24, 0, -0.82);
  chest.rotation.y = Math.PI / 2;
  group.add(chest);

  // Pair of high-back velvet chairs framing far bays
  const chairNE = buildHighBackChair(materials, materials.velvetDrape);
  chairNE.name = 'PH_Armchair_Hall_NE';
  chairNE.userData.rooms = ['zone_a'];
  chairNE.position.set(3.18, 0, -0.82);
  chairNE.rotation.y = -Math.PI * 0.72;
  group.add(chairNE);
  const chairNW = buildHighBackChair(materials, materials.velvetDrape);
  chairNW.name = 'PH_Armchair_Hall_NW';
  chairNW.userData.rooms = ['zone_a'];
  chairNW.position.set(-3.16, 0, -10.92);
  chairNW.rotation.y = Math.PI * 0.25;
  group.add(chairNW);

  // Pair of wrought-iron floor torchere stands framing the tall north double doors
  for (const sx of [-1.72, 1.72]) {
    const tor = buildFloorTorchere(materials, materials.wroughtIron);
    tor.position.set(sx, 0, -10.96);
    group.add(tor);
  }

  return group;
}
