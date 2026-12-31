import * as THREE from 'three';

/**
 * Instanced Contact Shadow Blob Builder (1 draw call for all props across Zones A, B, and C).
 * Places soft dark grounding ovals & rounded rectangles under furniture legs, pedestals, urns,
 * bookcases, and tabletop props so nothing visibly floats.
 */

function rotateXZ(x, z, rotY) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [x * c + z * s, -x * s + z * c];
}

function onZoneBRug(x, z) {
  return x >= 5.25 && x <= 8.65 && z >= -10.50 && z <= -6.00;
}

function onZoneCRug(x, z) {
  return Math.hypot(x - 6.64, z + 2.55) <= 1.82;
}

export function buildContactShadows(material) {
  const entries = [];
  const pushBlob = (x, y, z, sx, sz, rotY = 0, opacity = 0.85, shape = 0.0) => {
    entries.push({ x, y, z, sx, sz, rotY, opacity, shape });
  };

  // Where the feet of each piece from tools/props stand: [x, z] in the piece, front along +z
  const FEET = {
    side_chair: [[-0.205, 0.205], [0.205, 0.205], [-0.205, -0.267], [0.205, -0.267]],
    tufted_armchair: [[-0.281, 0.298], [0.281, 0.298], [-0.25, -0.32], [0.25, -0.32]],
    damask_armchair: [[-0.281, 0.293], [0.281, 0.293], [-0.227, -0.33], [0.227, -0.33]],
    tea_table: [[-0.184, -0.218], [0.184, 0.218], [-0.218, 0.184], [0.218, -0.184]],
    console_table: [[-0.6, -0.15], [0.6, -0.15], [-0.6, 0.148], [0.6, 0.148]],
  };
  /** A dark spot under each foot and a wide faint one under the whole piece. */
  const pushPiece = (key, x, z, rotY, size, under) => {
    const at = (px, pz, up) => (onZoneBRug(px, pz) || onZoneCRug(px, pz) ? 0.011 + up : 0.004 + up);
    for (const [fx, fz] of FEET[key]) { const [dx, dz] = rotateXZ(fx, fz, rotY); pushBlob(x + dx, at(x + dx, z + dz, 0.001), z + dz, size, size, rotY, 0.88, 0.0); }
    pushBlob(x, at(x, z, 0), z, ...under, rotY, 0.54, 0.0);
  };

  // ===========================================================================
  // ZONE A — Grand Baroque Frescoed Hall
  // ===========================================================================
  for (const side of [-1, 1]) {
    const xW = side * 3.80;
    // 4 Baroque gilded urns seated flush on widened hearth mantels (Y=1.41) & mid-bay corbels (Y=1.44)
    pushBlob(xW - side * 0.26, 1.413, -2.50, 0.44, 0.44, 0, 0.88, 0.0);
    pushBlob(xW - side * 0.26, 1.443, -5.92, 0.38, 0.38, 0, 0.86, 0.0);

    // 8 Classical pilaster plinth floor seams
    for (const pz of [-0.60, -4.15, -7.70, -10.85]) {
      pushBlob(xW - side * 0.18, 0.004, pz, 0.46, 0.78, 0, 0.62, 1.0);
    }

    for (const cz of [-5.15, -6.70]) pushPiece('console_table', xW - side * 0.27, cz, -side * Math.PI / 2, 0.10, [1.34, 0.50]);

    // 2 Boarded hearth jamb floor seams
    pushBlob(xW - side * 0.16, 0.004, -2.50, 0.42, 1.88, 0, 0.64, 1.0);
  }

  pushPiece('damask_armchair', 2.88, -0.82, -Math.PI * 0.72, 0.12, [0.80, 0.82]);
  pushPiece('damask_armchair', -2.88, -10.82, Math.PI * 0.25, 0.12, [0.80, 0.82]);
  pushBlob(3.14, 0.005, -11.02, 0.66, 0.44, -0.35, 0.78, 1.0); // longcase clock

  // ===========================================================================
  // ZONE B — Dark Mahogany Library Study
  // ===========================================================================
  // Twin-pedestal writing desk (center [6.95, 0, -8.25], rug top Y=0.008)
  pushBlob(6.29, 0.011, -8.25, 0.64, 1.06, 0, 0.88, 1.0);
  pushBlob(7.61, 0.011, -8.25, 0.64, 1.06, 0, 0.88, 1.0);
  pushBlob(6.95, 0.010, -8.25, 2.08, 1.18, 0, 0.56, 1.0);

  // The desk's high-back chair (center [7.27, 0, -9.07], rotY = -0.24)
  pushPiece('side_chair', 7.27, -9.07, -0.24, 0.11, [0.66, 0.66]);
  pushPiece('damask_armchair', 4.62, -10.30, 0.85, 0.12, [0.80, 0.82]);

  // Desk tabletop props (green leather blotter top Y = 0.786)
  pushBlob(6.33, 0.788, -8.07, 0.30, 0.24, 0.18, 0.80, 1.0);  // left book stack
  pushBlob(7.39, 0.788, -8.47, 0.28, 0.22, -0.14, 0.80, 1.0); // right book
  pushBlob(6.65, 0.788, -8.07, 0.10, 0.10, 0, 0.82, 0.0);     // brass inkwell
  pushBlob(7.72, 0.788, -8.40, 0.22, 0.22, 0, 0.86, 0.0);     // brass banker lamp base
  pushBlob(6.81, 0.788, -8.21, 0.09, 0.34, 0, 0.55, 1.0);     // scroll roll

  // Tudor limestone fireplace hearth slab perimeter seam
  pushBlob(5.96, 0.004, -11.05, 2.20, 0.90, 0, 0.64, 1.0);

  // Built-in bookcase floor contact strips
  pushBlob(9.62, 0.004, -8.30, 0.50, 5.76, 0, 0.65, 1.0);  // East bookcase
  pushBlob(8.30, 0.004, -11.18, 2.38, 0.50, 0, 0.65, 1.0); // North bookcase
  pushBlob(4.26, 0.004, -6.95, 0.50, 2.90, 0, 0.65, 1.0);  // West bookcase

  // ===========================================================================
  // ZONE C — Walnut-Paneled Parlor Alcove
  // ===========================================================================
  // Tufted oxblood leather armchair (center [6.65, 0, -1.18], rotY = Math.PI + 0.06)
  pushPiece('tufted_armchair', 6.65, -1.18, Math.PI + 0.06, 0.14, [0.90, 0.86]);
  pushPiece('damask_armchair', 8.48, -4.55, -0.65, 0.12, [0.80, 0.82]);
  pushPiece('console_table', 4.32, -2.55, Math.PI / 2, 0.10, [1.40, 0.50]);

  // Fluted limestone pedestal & palm urn kiss/overlap round rug edge (rug Y=0.009) -> seat at Y=0.0115
  pushBlob(5.42, 0.0115, -1.08, 0.64, 0.64, 0, 0.90, 1.0);
  pushBlob(5.42, 1.131, -1.08, 0.34, 0.24, 0, 0.82, 1.0);

  // Potted Kentia parlor palm urn
  pushBlob(8.16, 0.0115, -1.08, 0.62, 0.62, 0, 0.92, 0.0);

  // Right tea table (center [7.42, 0, -1.92]) + tabletop tea service (top Y=0.667)
  pushPiece('tea_table', 7.42, -1.92, 0.4, 0.11, [0.68, 0.68]);
  pushBlob(7.35, 0.669, -1.96, 0.15, 0.15, 0, 0.82, 0.0); // porcelain teapot
  pushBlob(7.51, 0.669, -1.87, 0.14, 0.14, 0, 0.82, 0.0); // teacup saucer 1
  pushBlob(7.44, 0.669, -1.79, 0.14, 0.14, 0, 0.82, 0.0); // teacup saucer 2

  // Left side table (center [5.25, 0, -1.85]) + tabletop brass candle holder (top Y=0.667)
  pushPiece('tea_table', 5.25, -1.85, 0.4, 0.11, [0.68, 0.68]);
  pushBlob(5.25, 0.669, -1.85, 0.14, 0.14, 0, 0.85, 0.0); // brass candlestick base

  // ===========================================================================
  // WING 2 — cloister, safe room, atelier
  // ===========================================================================
  for (const z of [-1.95, -5.05, -7.55, -10.98]) for (const x of [-7.15, -4.13]) pushBlob(x, 0.004, z, 0.42, 0.66, 0, 0.6, 1.0);
  pushBlob(-5.74, 0.004, -1.55, 1.05, 1.05, 0, 0.8, 1.0);            // sheeted statue
  pushBlob(-7.08, 1.052, -6.40, 0.30, 0.80, 0, 0.7, 1.0);            // cabinet shelf
  pushBlob(-9.60, 0.004, -1.40, 2.05, 0.95, 0, 0.62, 1.0);           // ledger desk
  pushBlob(-9.72, 0.784, -1.38, 0.66, 0.48, 0.06, 0.7, 1.0);
  pushBlob(-9.12, 0.784, -1.42, 0.24, 0.24, 0, 0.85, 0.0);
  pushBlob(-9.70, 0.004, -2.18, 0.58, 0.58, 0.2, 0.6, 1.0);          // chair
  pushBlob(-11.31, 0.044, -3.30, 0.74, 0.74, 0, 0.6, 0.0);           // brazier
  pushBlob(-7.84, 0.004, -1.84, 0.74, 1.20, 0, 0.78, 1.0);           // trunk
  pushBlob(-11.05, 0.004, -5.20, 1.46, 0.62, 0, 0.75, 1.0);          // settle
  pushBlob(-12.24, 0.004, -11.0, 2.35, 0.95, 0, 0.66, 1.0);          // bench
  pushBlob(-11.55, 0.902, -10.88, 0.26, 0.26, 0, 0.85, 0.0);         // lantern
  pushBlob(-10.20, 0.902, -11.10, 0.24, 0.24, 0, 0.8, 0.0);
  for (const y of [0.45, 0.95, 1.45, 1.95]) pushBlob(-13.22, y + 0.002, -9.15, 0.40, 2.3, 0, 0.42, 1.0);
  pushBlob(-13.20, 1.453, -8.62, 0.30, 0.34, 0, 0.8, 0.0);           // the mould
  pushBlob(-9.0, 0.004, -8.20, 0.85, 1.50, 0, 0.6, 1.0);             // trestle
  pushBlob(-12.35, 0.004, -6.72, 0.86, 0.86, 0.5, 0.8, 1.0);         // unfinished block
  pushBlob(-8.10, 0.004, -6.62, 0.95, 1.35, 0, 0.75, 1.0);           // crates

  // ===========================================================================
  // WING 3 — rotunda (zone_g), conservatory (zone_h), reliquary (zone_i)
  // ===========================================================================
  // Zone G — Rotunda (y = 0.006 clears inlaid stone paving at 0.004)
  pushBlob(2.45, 0.006, -13.00, 0.86, 0.86, 0, 0.72, 0.0);           // east brazier tripod
  pushBlob(-5.75, 0.006, -17.05, 0.86, 0.86, 0, 0.72, 0.0);          // west brazier tripod
  pushBlob(2.85, 0.006, -17.15, 0.92, 0.68, -0.62, 0.74, 1.0);       // horologist's log desk
  pushBlob(-6.62, 0.006, -12.35, 0.74, 0.66, 0.15, 0.74, 1.0);       // crate 1
  pushBlob(-6.55, 0.006, -12.95, 0.58, 0.52, -0.3, 0.72, 1.0);       // crate 2
  pushBlob(3.15, 0.006, -18.00, 0.68, 0.60, 0.2, 0.74, 1.0);         // crate 3
  pushBlob(-4.55, 0.006, -18.24, 0.95, 0.24, 0.10, 0.62, 1.0);       // spare wheel 1
  pushBlob(-3.92, 0.006, -18.20, 0.68, 0.20, -0.15, 0.60, 1.0);      // spare wheel 2
  pushBlob(3.52, 0.006, -12.75, 0.80, 0.22, -1.45, 0.62, 1.0);       // spare wheel 3

  // Zone H — Moonlit Conservatory & Cistern (y = 0.004)
  pushBlob(-10.46, 0.004, -16.275, 3.16, 1.84, 0, 0.68, 1.0);        // cistern curb perimeter
  pushBlob(-12.35, 0.004, -16.85, 0.48, 0.48, 0, 0.82, 1.0);         // west urn plinth
  pushBlob(-8.55, 0.004, -16.85, 0.48, 0.48, 0, 0.82, 1.0);          // east urn plinth
  pushBlob(-10.46, 0.004, -15.04, 0.46, 0.46, 0, 0.82, 0.0);         // heliostat base
  pushBlob(-12.62, 0.004, -12.90, 1.24, 1.28, 0, 0.72, 1.0);         // potting bench
  pushBlob(-12.96, 0.882, -12.60, 0.19, 0.19, 0, 0.78, 0.0);         // pot 1
  pushBlob(-12.98, 0.882, -12.88, 0.16, 0.16, 0, 0.78, 0.0);         // pot 2
  pushBlob(-12.72, 0.882, -12.54, 0.14, 0.14, 0, 0.76, 0.0);         // pot 3
  pushBlob(-8.10, 0.004, -12.18, 0.98, 0.42, 0, 0.70, 1.0);          // tool rack feet
  pushBlob(-12.85, 0.004, -17.80, 0.68, 0.68, 0, 0.82, 0.0);         // palm 1
  pushBlob(-12.95, 0.004, -15.20, 0.56, 0.56, 0, 0.80, 0.0);         // palm 2
  pushBlob(-7.95, 0.004, -13.70, 0.42, 0.42, 0, 0.78, 0.0);          // palm 3

  // Zone I — Horologist's Reliquary (y = 0.005 clears inlaid brass rings at 0.0035)
  pushBlob(7.05, 0.005, -15.04, 1.06, 1.06, 0, 0.86, 0.0);           // altar pedestal
  pushBlob(5.05, 0.005, -18.32, 0.66, 0.44, 0, 0.78, 1.0);           // longcase clock 1
  pushBlob(6.20, 0.005, -18.32, 0.74, 0.50, 0, 0.78, 1.0);           // longcase clock 2
  pushBlob(4.22, 0.005, -12.75, 0.64, 0.42, Math.PI / 2, 0.78, 1.0); // longcase clock 3
  pushBlob(5.75, 0.005, -11.82, 0.70, 0.46, Math.PI, 0.78, 1.0);     // longcase clock 4
  pushBlob(6.72, 0.005, -11.73, 0.62, 0.40, Math.PI, 0.76, 1.0);     // longcase clock 5
  pushBlob(9.67, 0.005, -14.60, 0.48, 4.16, 0, 0.72, 1.0);           // clock shelves
  pushBlob(8.78, 0.005, -17.55, 0.58, 0.52, -0.75, 0.78, 1.0);       // lectern
  pushBlob(9.34, 0.005, -17.77, 0.46, 0.46, 0, 0.82, 0.0);           // ledger lamp base
  for (const [px, pz] of [[4.16, -18.32], [9.72, -18.32], [4.16, -11.76], [9.72, -11.76]]) {
    pushBlob(px, 0.005, pz, 0.54, 0.54, 0, 0.68, 1.0);               // corner vault piers
  }

  // Build single InstancedMesh
  const quad = new THREE.PlaneGeometry(1, 1);
  quad.rotateX(-Math.PI / 2);

  const GUESTS = 4; // the last few follow whoever walks about
  const own = entries.length;
  for (let i = 0; i < GUESTS; i++) pushBlob(0, -5, 0, 0.01, 0.01, 0, 0, 0);
  const count = entries.length;
  const mesh = new THREE.InstancedMesh(quad, material, count);
  mesh.name = 'ContactShadowBlobs';
  mesh.frustumCulled = false;

  const opacities = new Float32Array(count);
  const shapes = new Float32Array(count);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i++) {
    const e = entries[i];
    dummy.position.set(e.x, e.y, e.z);
    dummy.rotation.set(0, e.rotY, 0);
    dummy.scale.set(e.sx, 1, e.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    opacities[i] = e.opacity;
    shapes[i] = e.shape;
  }
  mesh.instanceMatrix.needsUpdate = true;
  quad.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(opacities, 1));
  quad.setAttribute('aShape', new THREE.InstancedBufferAttribute(shapes, 1));

  /** Puts guest `i`'s shadow at (x, z), `sx` by `sz` metres; without a place it is hidden. */
  mesh.userData.setGuest = (i, x = null, z = 0, sx = 0.6, sz = 0.5, rotY = 0) => {
    if (i >= GUESTS) return;
    dummy.position.set(x ?? 0, x === null ? -5 : 0.013, z);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(sx, 1, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(own + i, dummy.matrix);
    opacities[own + i] = x === null ? 0 : 0.72;
    mesh.instanceMatrix.needsUpdate = true;
    quad.attributes.aOpacity.needsUpdate = true;
  };

  return mesh;
}
