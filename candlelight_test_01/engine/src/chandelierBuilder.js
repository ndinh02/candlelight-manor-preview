import * as THREE from 'three';

/**
 * Hero Monumental Collapsed Baroque Crystal Chandelier + Handheld Candle Builder.
 *
 * Specifically engineered from the user's 8 close-up references (image5..image_11):
 *   1. 8 DISTINCT SCULPTED MELTED AGED BEESWAX CANDLE ARCHETYPES:
 *      - Asymmetric scooped melt-pool craters at the top rim
 *      - Dramatic height variation (3.5 cm burned stubs to 18.5 cm tall tapers)
 *      - Sculpted 3D frozen wax drip rivulets, bulbous teardrop beads & overflowing wax skirts
 *      - Curved charred cotton wicks with glowing 1100K red-orange ember tips
 *   2. BAROQUE ORMOLU GILDED BRONZE METALWORK WITH SCULPTED RIM DETAIL:
 *      - Scalloped 12-flute tulip candle cups + beaded wide bobeche drip saucers
 *      - Ribbed S-scroll cast bronze arms + acanthus curl volutes + corona bands
 *      - Real interlocking-link forged suspension chain hanging from the vaulted ceiling
 *   3. GENUINELY FACETED CUT LEAD-CRYSTAL PRISMS & BEAD SWAGS (~1,600+ instances):
 *      - Sharp flat-faceted briolette teardrop pendeloques (matching image_8.png & image_9.png)
 *      - Cut octagonal crystal beads draped along catenary swags cascading onto the diamond floor
 *      - Flat facet normals per triangle so each crystal face catches razor-sharp refraction & glints!
 *   4. VOLUMETRIC MULTI-SHELL ANIMATED FIRE FLAMES:
 *      - Slender tall teardrop silhouette (matching image_5.png & image_6.png), NEVER fat cones!
 */

function mergeGeometries(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const hasLocalY = geos.every((g) => !!g.attributes.aLocalY);
  const localY = hasLocalY ? new Float32Array(totalVerts) : null;
  const idx = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    pos.set(p.array, vOff * 3);
    nrm.set(n.array, vOff * 3);
    if (u) uv.set(u.array, vOff * 2);
    if (hasLocalY) localY.set(g.attributes.aLocalY.array, vOff);

    if (g.index) {
      const gi = g.index.array;
      for (let k = 0; k < gi.length; k++) idx[iOff + k] = gi[k] + vOff;
      iOff += gi.length;
    } else {
      for (let k = 0; k < p.count; k++) idx[iOff + k] = vOff + k;
      iOff += p.count;
    }
    vOff += p.count;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (hasLocalY) out.setAttribute('aLocalY', new THREE.BufferAttribute(localY, 1));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/**
 * Builds ONE sculpted aged melting beeswax candle archetype (unit height = 1.0, radius = 1.0,
 * scaled per candle instance to authentic varied burned heights!).
 * Includes:
 *   - Rough organically lumpy beeswax shaft with scalloped eroded top rim
 *   - Deep concave scooped melt pool crater descending around the wick
 *   - 4 to 7 sculpted 3D vertical wax drip trails terminating in bulbous wax beads
 *   - Organic pooling wax collar overflowing onto the bobeche cup
 *   - Custom `aLocalY` attribute (0 at base -> 1 at melted top rim) driving Beeswax SSS!
 */
export function buildSculptedCandleArchetype(seedIndex) {
  let s = (seedIndex + 1) * 48271 + 1337;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  const parts = [];
  const segR = 22;
  const segH = 22;

  // Deterministic drip ridge parameters for this archetype
  const numDrips = 5 + (seedIndex % 3);
  const drips = [];
  for (let d = 0; d < numDrips; d++) {
    drips.push({
      ang: (d / numDrips) * Math.PI * 2 + rand() * 0.55,
      len: 0.25 + rand() * 0.68, // how far down from rim the drip runs
      amp: 0.14 + rand() * 0.22,
      width: 0.20 + rand() * 0.16,
      beadY: 0,
    });
    drips[d].beadY = Math.max(0.08, 1.0 - drips[d].len);
  }

  // Main candle shaft + scalloped eroded top + concave melt pool crater
  const positions = [];
  const uvs = [];
  const localYs = [];
  const indices = [];

  // Rows 0..segH: outer shaft from y=0 to y=1;
  // Rows segH+1..segH+4: beveled rim rolling inward & downward into the scooped melt crater!
  const totalRings = segH + 5;
  const rimDipPhase = rand() * Math.PI * 2;

  for (let iy = 0; iy <= totalRings; iy++) {
    for (let ir = 0; ir <= segR; ir++) {
      const u = ir / segR;
      const ang = u * Math.PI * 2;

      // Asymmetric eroded top rim height (one side melted lower like ref_04 / ref_05!)
      const rimWave =
        0.065 * Math.sin(ang + rimDipPhase) +
        0.035 * Math.sin(ang * 3.0 - rimDipPhase * 1.7) +
        0.020 * Math.cos(ang * 5.0 + seedIndex);

      let y = 0;
      let r = 1.0;
      let ly = 0;

      if (iy <= segH) {
        const t = iy / segH;
        y = t * (1.0 + rimWave * Math.pow(t, 1.6));
        ly = t;

        // Subtle organic taper + wax lumpiness
        r = 1.04 - 0.08 * t + 0.04 * Math.sin(t * 9.0 + ang * 2.0 + seedIndex);
        // Melted wax pooling skirt flaring outward at bottom base (t < 0.16)
        if (t < 0.18) {
          const skirt = Math.pow(1.0 - t / 0.18, 2.0);
          r += skirt * (0.34 + 0.18 * Math.sin(ang * 4.0 + seedIndex * 2.1));
        }

        // Sculpted 3D vertical frozen wax drip rivulets & bulbous teardrop beads!
        for (const dr of drips) {
          let da = Math.abs(ang - dr.ang);
          if (da > Math.PI) da = Math.PI * 2 - da;
          if (da < dr.width * 1.6 && t >= dr.beadY - 0.06) {
            const angMask = Math.exp(-(da * da) / (dr.width * dr.width * 0.45));
            // Rivulet ridge
            const along = (t - dr.beadY) / Math.max(0.05, 1.0 - dr.beadY);
            const rivulet = along > 0 ? 0.55 + 0.45 * Math.sin(along * Math.PI * 2.5) : 0;
            // Thick bulbous wax bead at the bottom tip of the drip!
            const distBead = Math.abs(t - dr.beadY);
            const bead = Math.exp(-(distBead * distBead) / 0.0028) * 1.65;
            r += dr.amp * angMask * Math.max(rivulet * 0.72, bead);
          }
        }
      } else {
        // Concave melt-pool crater descending inside the top rim around the wick
        const ct = (iy - segH) / 5.0; // 0.2 -> 1.0
        const rimH = 1.0 + rimWave;
        r = Math.max(0.02, (1.0 - ct) * 0.94);
        y = rimH - Math.sin(ct * Math.PI * 0.5) * 0.14;
        ly = 0.98 + 0.02 * (1.0 - ct); // Maximum SSS transmission right inside the melt pool!
      }

      positions.push(Math.cos(ang) * r, y, Math.sin(ang) * r);
      uvs.push(u * 1.5, ly * 1.2);
      localYs.push(ly);
    }
  }

  for (let iy = 0; iy < totalRings; iy++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = iy * (segR + 1) + ir;
      const b = a + 1;
      const c = (iy + 1) * (segR + 1) + ir;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  body.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  body.setAttribute('aLocalY', new THREE.Float32BufferAttribute(localYs, 1));
  body.setIndex(indices);
  body.computeVertexNormals();
  parts.push(body);

  // Add 3 detached hanging wax drip globules clinging to outer shaft (for ultra-crisp close-up silhouette!)
  for (let k = 0; k < 3; k++) {
    const dr = drips[k % drips.length];
    const glob = new THREE.SphereGeometry(0.18 + rand() * 0.09, 8, 7);
    glob.scale(0.85, 1.85, 0.85);
    const gx = Math.cos(dr.ang) * 1.02;
    const gz = Math.sin(dr.ang) * 1.02;
    const gy = dr.beadY + 0.02;
    glob.translate(gx, gy, gz);
    const cnt = glob.attributes.position.count;
    const lyArr = new Float32Array(cnt).fill(Math.min(1.0, gy));
    glob.setAttribute('aLocalY', new THREE.BufferAttribute(lyArr, 1));
    parts.push(glob);
  }

  return mergeGeometries(parts);
}

/**
 * Builds the baroque gilded bronze/ormolu scalloped fluted candle cup + beaded bobeche drip saucer
 * (matching image_6.png & image_9.png rim craftsmanship!).
 */
export function buildOrnateBobecheGeometry() {
  const pts = [
    new THREE.Vector2(0.000, -0.024),
    new THREE.Vector2(0.011, -0.022), // stem collar beneath saucer
    new THREE.Vector2(0.016, -0.014),
    new THREE.Vector2(0.026, -0.008),
    new THREE.Vector2(0.044, -0.004), // wide sculpted bobeche saucer underside
    new THREE.Vector2(0.056,  0.003), // raised outer beaded saucer rim!
    new THREE.Vector2(0.058,  0.007), // crisp outer rim lip catching firelight!
    new THREE.Vector2(0.053,  0.009),
    new THREE.Vector2(0.036,  0.004), // concave drip dish
    new THREE.Vector2(0.022,  0.006), // tulip candle cup waist
    new THREE.Vector2(0.026,  0.016),
    new THREE.Vector2(0.031,  0.025), // flared fluted candle cup rim!
    new THREE.Vector2(0.028,  0.028), // rolled beaded top lip
    new THREE.Vector2(0.020,  0.025),
    new THREE.Vector2(0.016,  0.010), // inner candle socket
  ];
  const geo = new THREE.LatheGeometry(pts, 24);

  // Add baroque 12-petal scalloped radial fluting along the saucer & tulip rim!
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.020) {
      const ang = Math.atan2(z, x);
      const scallop = 1.0 + 0.075 * Math.cos(ang * 12.0);
      const waveY = 0.0022 * Math.cos(ang * 12.0) * (r / 0.055);
      pos.setXYZ(i, x * scallop, y + waveY, z * scallop);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sharp flat-faceted lead-crystal teardrop pendeloque (briolette cut, matching image_8.png & image_9.png!).
 * Converted to NON-INDEXED with flat per-triangle normals so every cut facet acts as a razor-sharp prism!
 */
export function buildFacetedCrystalPendeloque() {
  const rings = [
    { y:  0.034, r: 0.000 }, // top brass-pin apex
    { y:  0.024, r: 0.0075 },
    { y:  0.008, r: 0.0155 },
    { y: -0.010, r: 0.0210 }, // widest faceted belly
    { y: -0.024, r: 0.0160 },
    { y: -0.036, r: 0.000 },  // sharp bottom crystal point
  ];
  const sides = 8;
  const pos = [];
  const uv = [];

  for (let r = 0; r < rings.length - 1; r++) {
    const r0 = rings[r], r1 = rings[r + 1];
    const twist0 = (r % 2) * (Math.PI / sides);
    const twist1 = ((r + 1) % 2) * (Math.PI / sides);
    for (let s = 0; s < sides; s++) {
      const a0 = (s / sides) * Math.PI * 2 + twist0;
      const a1 = ((s + 1) / sides) * Math.PI * 2 + twist0;
      const b0 = (s / sides) * Math.PI * 2 + twist1;
      const b1 = ((s + 1) / sides) * Math.PI * 2 + twist1;

      const p00 = [Math.cos(a0) * r0.r, r0.y, Math.sin(a0) * r0.r];
      const p10 = [Math.cos(a1) * r0.r, r0.y, Math.sin(a1) * r0.r];
      const p01 = [Math.cos(b0) * r1.r, r1.y, Math.sin(b0) * r1.r];
      const p11 = [Math.cos(b1) * r1.r, r1.y, Math.sin(b1) * r1.r];

      if (r0.r > 0.0001) {
        pos.push(...p00, ...p01, ...p10);
        uv.push(0, 0, 0, 1, 1, 0);
      }
      if (r1.r > 0.0001) {
        pos.push(...p10, ...p01, ...p11);
        uv.push(1, 0, 0, 1, 1, 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals(); // Flat facet normals because non-indexed!
  return geo;
}

/**
 * Builds a sharp flat-faceted octagonal lead-crystal bead for chandelier festoon swags.
 */
export function buildFacetedCrystalBead() {
  const geo = new THREE.OctahedronGeometry(0.0095, 1);
  geo.scale(1.0, 0.82, 1.0);
  geo.computeVertexNormals(); // Flat crystal facets!
  return geo;
}

/**
 * Builds a slender volumetric teardrop candle flame mesh (matching image_5.png & image_6.png).
 * Tall elegant taper: width = 0.011m, height = 0.044m.
 * `uv.y` = 0 at wick combustion collar -> 1 at flickering flame tip.
 */
export function buildSlenderFlameGeometry() {
  const pts = [
    new THREE.Vector2(0.0001, 0.000),
    new THREE.Vector2(0.0042, 0.004),
    new THREE.Vector2(0.0066, 0.011), // fullest warm lower belly
    new THREE.Vector2(0.0062, 0.019),
    new THREE.Vector2(0.0046, 0.028),
    new THREE.Vector2(0.0024, 0.036),
    new THREE.Vector2(0.0001, 0.044), // fine slender flame tip
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  // Normalize UV.y strictly 0..1 along flame height for exact blackbody color stratification
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setY(i, Math.max(0, Math.min(1, pos.getY(i) / 0.044)));
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a charred curved cotton wick mesh (sits inside the candle melt pool crater).
 */
export function buildCurvedWickGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.005, 0),
    new THREE.Vector3(0.0006, 0.003, 0.0002),
    new THREE.Vector3(0.0022, 0.010, 0.0005),
    new THREE.Vector3(0.0038, 0.0135, 0.0008),
  ]);
  const geo = new THREE.TubeGeometry(curve, 8, 0.0011, 5, false);
  return geo;
}

/**
 * Builds the ENTIRE collapsed monumental baroque crystal chandelier in world space from scene_spec.json!
 * Returns:
 *   - opaqueGroup: Ormolu gilded bronze frame, chain, bobeches, 8 sculpted candle archetypes, curved wicks
 *   - flameGroup:  Animated volumetric candle flames (rendered in HDR additive/emissive pass)
 *   - crystalGroup: ~1,600+ instanced cut lead-crystal pendeloques & bead swags (rendered in Two-Pass Refraction!)
 */
export function buildCollapsedChandelier(spec, materials) {
  const opaqueGroup = new THREE.Group();
  const flameGroup = new THREE.Group();
  const crystalGroup = new THREE.Group();

  const ch = spec.chandelier;
  const dummy = new THREE.Object3D();
  const qUp = new THREE.Vector3(0, 1, 0);

  // =========================================================================
  // 1. HEAVY WROUGHT-IRON & GILT SUSPENSION CHAIN FROM VAULTED CEILING TO CROWN
  // =========================================================================
  const anchor = new THREE.Vector3(...ch.chain_anchor);
  const crownTop = new THREE.Vector3(...ch.crown_top);
  const chainPts = [];
  const chainLinks = 54;
  for (let i = 0; i <= chainLinks; i++) {
    const t = i / chainLinks;
    const p = new THREE.Vector3().lerpVectors(anchor, crownTop, t);
    // Natural catenary sag matching IMG_2034.JPG's diagonal suspended chain
    p.y -= Math.sin(t * Math.PI) * 0.22;
    p.x += Math.sin(t * Math.PI) * 0.14;
    chainPts.push(p);
  }
  const linkGeo = new THREE.TorusGeometry(0.022, 0.0055, 6, 12);
  linkGeo.scale(0.65, 1.35, 1.0);
  const chainInst = new THREE.InstancedMesh(linkGeo, materials.wroughtIron, chainLinks);
  const chainPivot = new THREE.Group();
  chainPivot.name = 'chainPivot';
  chainPivot.add(chainInst);
  opaqueGroup.add(chainPivot);
  const link0 = new THREE.Vector3(), link1 = new THREE.Vector3(), linkDir = new THREE.Vector3();
  const LEAN = 0.02;                                                       // how far the crown shifts, metres
  const BOW = Math.tan(1.8 * Math.PI / 180) * anchor.distanceTo(crownTop) / Math.PI; // 1.8 degrees at the anchor
  const crownBase = new THREE.Vector3(crownTop.x + 0.3, 0, crownTop.z + 0.4);
  /** The chain bows sideways between its two fixed ends (`sway` -1..1) and follows the crown's shift (`lean` 0..1). */
  function layChain(sway, lean) {
    const at = (i, out) => {
      const t = i / chainLinks;
      out.copy(chainPts[i]);
      out.z += Math.sin(t * Math.PI) * BOW * sway;
      out.x += LEAN * lean * t;
      return out;
    };
    for (let i = 0; i < chainLinks; i++) {
      at(i, link0); at(i + 1, link1);
      dummy.position.addVectors(link0, link1).multiplyScalar(0.5);
      dummy.quaternion.setFromUnitVectors(qUp, linkDir.subVectors(link1, link0).normalize());
      if (i % 2 === 1) dummy.rotateY(Math.PI * 0.5);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      chainInst.setMatrixAt(i, dummy.matrix);
    }
    chainInst.instanceMatrix.needsUpdate = true;
  }
  layChain(0, 0);

  // Ceiling wrought-iron rose medallion
  const ceilingMedallion = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.06, 18), materials.ormoluMetal);
  ceilingMedallion.position.copy(anchor);
  chainPivot.add(ceilingMedallion);

  // =========================================================================
  // 2. CENTRAL BAROQUE ORMOLU SPINE, DELICATE CORONA RINGS & 98 SCROLLED ARMS
  // =========================================================================
  const spineVecs = ch.spine_samples.map((p) => new THREE.Vector3(...p));
  const spineCurve = new THREE.CatmullRomCurve3(spineVecs);
  const spineTube = new THREE.Mesh(new THREE.TubeGeometry(spineCurve, 36, 0.018, 10, false), materials.ormoluMetal);
  opaqueGroup.add(spineTube);

  // Turned baroque fluted baluster hubs along the collapsed spine (replaces giant plain spheres!)
  const hubPts = [
    new THREE.Vector2(0.000, -0.065),
    new THREE.Vector2(0.022, -0.055),
    new THREE.Vector2(0.048, -0.032),
    new THREE.Vector2(0.062,  0.000),
    new THREE.Vector2(0.046,  0.032),
    new THREE.Vector2(0.024,  0.052),
    new THREE.Vector2(0.000,  0.068),
  ];
  const hubGeo = new THREE.LatheGeometry(hubPts, 18);
  for (const ring of ch.rings) {
    const hub = new THREE.Mesh(hubGeo, materials.ormoluMetal);
    hub.position.set(...ring.center);
    const hs = 0.72 + ring.tier * 0.11;
    hub.scale.set(hs, hs, hs);
    opaqueGroup.add(hub);

    // Delicate wrought gilded corona ring tube
    const rPts = ring.points.map((p) => new THREE.Vector3(...p));
    const rCurve = new THREE.CatmullRomCurve3(rPts, true);
    const rMesh = new THREE.Mesh(
      new THREE.TubeGeometry(rCurve, 44, 0.0085 + ring.tier * 0.001, 7, true),
      materials.ormoluMetal
    );
    opaqueGroup.add(rMesh);

    // Fine decorative upper beaded gallery rim ring
    const rPts2 = rPts.map((p) => p.clone().add(new THREE.Vector3(0, 0.024, 0)));
    const rCurve2 = new THREE.CatmullRomCurve3(rPts2, true);
    const rMesh2 = new THREE.Mesh(
      new THREE.TubeGeometry(rCurve2, 36, 0.0045, 6, true),
      materials.ormoluMetal
    );
    opaqueGroup.add(rMesh2);
  }

  // Delicate swept S-scroll cast ormolu candle arms (fine baroque metalwork proportions!)
  const armGeos = [];
  for (const arm of ch.arms) {
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(...arm.p0),
      new THREE.Vector3(...arm.p1),
      new THREE.Vector3(...arm.p2),
      new THREE.Vector3(...arm.p3)
    );
    const radius = 0.0048 + (arm.tier >= 3 ? 0.0016 : 0.0);
    armGeos.push(new THREE.TubeGeometry(curve, 14, radius, 6, false));

    // Delicate lower acanthus volute C-scroll brace under outer arms
    const pMid = curve.getPoint(0.45);
    const pEnd = curve.getPoint(0.85);
    const brace = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...arm.p0).add(new THREE.Vector3(0, -0.045, 0)),
      pMid.clone().add(new THREE.Vector3(0, -0.072, 0)),
      pEnd.clone().add(new THREE.Vector3(0, -0.032, 0))
    );
    armGeos.push(new THREE.TubeGeometry(brace, 8, radius * 0.62, 5, false));
  }
  const mergedArms = new THREE.Mesh(mergeGeometries(armGeos), materials.ormoluMetal);
  opaqueGroup.add(mergedArms);

  // =========================================================================
  // 3. ORNATE SCALLOPED BOBECHES + 8 SCULPTED MELTED BEESWAX CANDLE ARCHETYPES + WICKS + FLAMES
  // =========================================================================
  const candles = ch.candles;
  const bobecheGeo = buildOrnateBobecheGeometry();
  const bobecheInst = new THREE.InstancedMesh(bobecheGeo, materials.ormoluMetal, candles.length);

  const wickGeo = buildCurvedWickGeometry();
  const wickInst = new THREE.InstancedMesh(wickGeo, materials.charredWick, candles.length);

  // Group candles by their 8 sculpted archetypes so every archetype uses instanced rendering!
  const buckets = Array.from({ length: 8 }, () => []);
  candles.forEach((c) => buckets[c.archetype % 8].push(c));

  for (let a = 0; a < 8; a++) {
    const list = buckets[a];
    if (list.length === 0) continue;
    const candleGeo = buildSculptedCandleArchetype(a);
    const inst = new THREE.InstancedMesh(candleGeo, materials.meltedBeeswax, list.length);
    const phases = new Float32Array(list.length);
    const heights = new Float32Array(list.length);
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const up = new THREE.Vector3(...c.up_dir).normalize();
      dummy.position.set(...c.candle_base);
      dummy.quaternion.setFromUnitVectors(qUp, up);
      dummy.rotateY(c.rot_y);
      dummy.scale.set(c.radius, c.height, c.radius);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      phases[i] = c.phase;
      heights[i] = c.height;
    }
    inst.instanceMatrix.needsUpdate = true;
    candleGeo.setAttribute('aInstancePhase', new THREE.InstancedBufferAttribute(phases, 1));
    candleGeo.setAttribute('aInstanceHeight', new THREE.InstancedBufferAttribute(heights, 1));
    opaqueGroup.add(inst);
  }

  // Populate bobeches, wicks, and instanced volumetric flames!
  const flameGeo = buildSlenderFlameGeometry();
  const flameInst = new THREE.InstancedMesh(flameGeo, materials.candleFlame, candles.length);
  const flamePhases = new Float32Array(candles.length);
  const flamePowers = new Float32Array(candles.length);

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const up = new THREE.Vector3(...c.up_dir).normalize();

    // Ornate scalloped bobeche saucer
    dummy.position.set(...c.bobeche_pos);
    dummy.quaternion.setFromUnitVectors(qUp, up);
    dummy.rotateY(c.rot_y);
    dummy.scale.setScalar(c.floor_spill ? 0.85 : 1.08);
    dummy.updateMatrix();
    bobecheInst.setMatrixAt(i, dummy.matrix);

    // Curved charred cotton wick inside the melt crater
    dummy.position.set(c.candle_top[0], c.candle_top[1] - 0.004, c.candle_top[2]);
    dummy.quaternion.identity();
    dummy.rotateY(c.rot_y);
    dummy.scale.setScalar(1.0);
    dummy.updateMatrix();
    wickInst.setMatrixAt(i, dummy.matrix);

    // Volumetric slender flame ALWAYS rises vertically (+Y) due to gravity convection even on tilted candles!
    dummy.position.set(c.candle_top[0], c.candle_top[1] + 0.005, c.candle_top[2]);
    dummy.quaternion.identity();
    const fScale = 0.85 + 0.35 * (c.power - 0.8);
    dummy.scale.set(fScale, fScale * (0.95 + 0.22 * ((i * 7) % 5) / 5), fScale);
    dummy.updateMatrix();
    flameInst.setMatrixAt(i, dummy.matrix);
    flamePhases[i] = c.phase;
    flamePowers[i] = c.power;
  }
  bobecheInst.instanceMatrix.needsUpdate = true;
  wickInst.instanceMatrix.needsUpdate = true;
  flameInst.instanceMatrix.needsUpdate = true;
  flameGeo.setAttribute('aFlamePhase', new THREE.InstancedBufferAttribute(flamePhases, 1));
  flameGeo.setAttribute('aFlamePower', new THREE.InstancedBufferAttribute(flamePowers, 1));

  opaqueGroup.add(bobecheInst);
  opaqueGroup.add(wickInst);
  flameGroup.add(flameInst);

  // =========================================================================
  // 4. ~1,650 INSTANCED TRANSPARENT CUT LEAD-CRYSTAL PENDELOQUES & BEAD SWAGS
  // =========================================================================
  let rngState = 7772034;
  const rand = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  const pendeloqueMatrices = [];
  const beadMatrices = [];
  const wireGeos = [];

  // 4A. Hanging faceted crystal pendeloque drops beneath EVERY bobeche saucer (linked by fine brass pin wire!)
  for (const c of candles) {
    if (c.bobeche_pos[1] < 0.08) continue;
    const count = c.tier >= 2 ? 4 : 3;
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + c.rot_y;
      const px = c.bobeche_pos[0] + Math.cos(ang) * 0.048;
      const pz = c.bobeche_pos[2] + Math.sin(ang) * 0.048;
      const topY = c.bobeche_pos[1] - 0.002;
      const py = Math.max(0.036, c.bobeche_pos[1] - 0.042 - rand() * 0.018);
      dummy.position.set(px, py, pz);
      dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
      const sc = 0.85 + rand() * 0.40;
      dummy.scale.set(sc, sc * (1.05 + rand() * 0.25), sc);
      dummy.updateMatrix();
      pendeloqueMatrices.push(dummy.matrix.clone());

      // Fine gilded brass pin wire attaching pendeloque to bobeche rim
      const pinCurve = new THREE.LineCurve3(new THREE.Vector3(px, topY, pz), new THREE.Vector3(px, py + 0.026 * sc, pz));
      wireGeos.push(new THREE.TubeGeometry(pinCurve, 2, 0.0011, 4, false));
    }
  }

  // 4B. Large faceted teardrop pendeloques hanging along every corona ring skirt (attached by fine brass pins!)
  for (const ring of ch.rings) {
    const pts = ring.points;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p[1] < 0.06) continue;
      const py = Math.max(0.04, p[1] - 0.068);
      dummy.position.set(p[0], py, p[2]);
      dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
      const sc = 1.10 + rand() * 0.45;
      dummy.scale.set(sc, sc * 1.25, sc);
      dummy.updateMatrix();
      pendeloqueMatrices.push(dummy.matrix.clone());

      const pinCurve = new THREE.LineCurve3(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Vector3(p[0], py + 0.03 * sc, p[2]));
      wireGeos.push(new THREE.TubeGeometry(pinCurve, 2, 0.0012, 4, false));
    }
  }

  // 4C. Tightly strung catenary crystal bead festoon swags WITH fine brass chain wire connecting every bead (image_8.png!)
  for (let ti = 0; ti < ch.rings.length - 1; ti++) {
    const rA = ch.rings[ti].points;
    const rB = ch.rings[ti + 1].points;
    const swags = 18;
    for (let s = 0; s < swags; s++) {
      const iA = Math.floor((s / swags) * rA.length);
      const iB = Math.floor(((s + 1) / swags) * rB.length) % rB.length;
      const pA = new THREE.Vector3(...rA[iA]);
      const pB = new THREE.Vector3(...rB[iB]);
      const dist = pA.distanceTo(pB);
      const beadsPerSwag = Math.max(10, Math.min(24, Math.floor(dist / 0.032)));
      const swagPts = [];
      for (let b = 0; b <= beadsPerSwag; b++) {
        const u = b / beadsPerSwag;
        const pos = new THREE.Vector3().lerpVectors(pA, pB, u);
        pos.y -= Math.sin(u * Math.PI) * (0.12 + ti * 0.030);
        pos.y = Math.max(0.015, pos.y);
        swagPts.push(pos);
        if (b > 0 && b < beadsPerSwag) {
          dummy.position.copy(pos);
          dummy.rotation.set(rand() * 3.14, rand() * 3.14, rand() * 3.14);
          const sc = 0.95 + rand() * 0.32;
          dummy.scale.setScalar(sc);
          dummy.updateMatrix();
          beadMatrices.push(dummy.matrix.clone());
        }
      }
      const swagCurve = new THREE.CatmullRomCurve3(swagPts);
      wireGeos.push(new THREE.TubeGeometry(swagCurve, 10, 0.0012, 4, false));
    }
  }

  // 4D. Cascading vertical crystal bead curtains strung on fine brass wires down to the floor!
  const outerRings = [ch.rings[3], ch.rings[4], ch.rings[5]];
  for (const ring of outerRings) {
    for (let i = 0; i < ring.points.length; i += 2) {
      const p = ring.points[i];
      if (p[1] < 0.14) continue;
      const dropH = Math.min(p[1] - 0.03, 0.48 + rand() * 0.48);
      const count = Math.max(6, Math.floor(dropH / 0.030));
      const strandPts = [new THREE.Vector3(p[0], p[1], p[2])];
      for (let k = 0; k < count; k++) {
        const y = p[1] - (k + 1) * (dropH / count);
        const pt = new THREE.Vector3(p[0] + Math.sin(k * 0.45) * 0.005, Math.max(0.018, y), p[2]);
        strandPts.push(pt);
        dummy.position.copy(pt);
        dummy.rotation.set(rand() * 3.14, rand() * 3.14, rand() * 3.14);
        dummy.scale.setScalar(0.95 + rand() * 0.28);
        dummy.updateMatrix();
        beadMatrices.push(dummy.matrix.clone());
      }
      wireGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strandPts), 8, 0.0011, 4, false));

      // Teardrop crystal finial at the bottom of each curtain strand
      const finY = Math.max(0.032, p[1] - dropH - 0.022);
      dummy.position.set(p[0], finY, p[2]);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(1.15, 1.40, 1.15);
      dummy.updateMatrix();
      pendeloqueMatrices.push(dummy.matrix.clone());
    }
  }

  if (wireGeos.length > 0) {
    opaqueGroup.add(new THREE.Mesh(mergeGeometries(wireGeos), materials.ormoluMetal));
  }

  const pendGeo = buildFacetedCrystalPendeloque();
  const pendInst = new THREE.InstancedMesh(pendGeo, materials.refractCrystal, pendeloqueMatrices.length);
  pendeloqueMatrices.forEach((m, i) => pendInst.setMatrixAt(i, m));
  pendInst.instanceMatrix.needsUpdate = true;

  const beadGeo = buildFacetedCrystalBead();
  const beadInst = new THREE.InstancedMesh(beadGeo, materials.refractCrystal, beadMatrices.length);
  beadMatrices.forEach((m, i) => beadInst.setMatrixAt(i, m));
  beadInst.instanceMatrix.needsUpdate = true;

  crystalGroup.add(pendInst);
  crystalGroup.add(beadInst);

  console.log(
    `[ChandelierBuilder] Built ${candles.length} sculpted varied-height candles, ` +
    `${pendeloqueMatrices.length} cut crystal pendeloques, ${beadMatrices.length} crystal swag beads.`
  );

  // The wreck itself, apart from the chain, so it can shift on its base.
  const wreck = new THREE.Group();
  for (const o of [...opaqueGroup.children]) if (o !== chainPivot) wreck.add(o);
  opaqueGroup.add(wreck);
  const tilt = new THREE.Matrix4(), back = new THREE.Matrix4().makeTranslation(crownBase.clone().negate());
  function setSway(sway, lean) {
    layChain(sway, lean);
    tilt.makeRotationZ(-LEAN / crownTop.y * lean).premultiply(new THREE.Matrix4().makeTranslation(crownBase)).multiply(back);
    for (const g of [wreck, flameGroup, crystalGroup]) tilt.decompose(g.position, g.quaternion, g.scale);
  }

  return { opaqueGroup, flameGroup, crystalGroup, setSway };
}

/**
 * Builds the player's interactive Handheld Antique Brass Chamberstick + Sculpted Melted Beeswax Candle
 * (matching image5.png!) with real flickering fire flame & live 1-bounce dynamic VPL!
 */
export function buildHandheldCandle(materials) {
  const root = new THREE.Group();
  const flameHolder = new THREE.Group();

  // Antique turned brass chamberstick saucer & ring handle (matching image5.png)
  const holderPts = [
    new THREE.Vector2(0.000, 0.000),
    new THREE.Vector2(0.068, 0.000),
    new THREE.Vector2(0.074, 0.008),
    new THREE.Vector2(0.066, 0.015), // rolled saucer rim
    new THREE.Vector2(0.044, 0.008),
    new THREE.Vector2(0.022, 0.018),
    new THREE.Vector2(0.014, 0.048), // turned baluster neck
    new THREE.Vector2(0.022, 0.062),
    new THREE.Vector2(0.016, 0.072),
    new THREE.Vector2(0.024, 0.088), // flared brass candle cup
    new THREE.Vector2(0.029, 0.095),
    new THREE.Vector2(0.022, 0.096),
    new THREE.Vector2(0.016, 0.074),
  ];
  const holder = new THREE.Mesh(new THREE.LatheGeometry(holderPts, 28), materials.ormoluMetal);
  root.add(holder);

  // Curved brass thumb-ring handle
  const ringHandle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0024, 10, 36), materials.ormoluMetal);
  ringHandle.position.set(0.096, 0.032, 0); // outside the pan, so that a finger goes through it
  root.add(ringHandle);
  // The flat rest on top of the ring, for the thumb.
  const rest = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10), materials.ormoluMetal);
  rest.scale.set(0.015, 0.0024, 0.011);
  rest.position.set(0.094, 0.0595, 0);
  rest.rotation.z = 0.12;
  root.add(rest);

  // Sculpted melted beeswax candle with dramatic frozen drips (archetype 2)
  const waxGeo = buildSculptedCandleArchetype(2);
  const waxMesh = new THREE.Mesh(waxGeo, materials.meltedBeeswax);
  waxMesh.position.set(0, 0.088, 0);
  waxMesh.scale.set(0.0145, 0.135, 0.0145);
  root.add(waxMesh);

  // Curved charred cotton wick
  const wick = new THREE.Mesh(buildCurvedWickGeometry(), materials.charredWick);
  wick.position.set(0, 0.220, 0);
  root.add(wick);

  // Volumetric real fire flame (attached separately so it renders in HDR flame pass!)
  const flameGeo = buildSlenderFlameGeometry();
  const fCount = flameGeo.attributes.position.count;
  flameGeo.setAttribute('aFlamePhase', new THREE.BufferAttribute(new Float32Array(fCount).fill(1.7), 1));
  flameGeo.setAttribute('aFlamePower', new THREE.BufferAttribute(new Float32Array(fCount).fill(1.25), 1));
  const flameMesh = new THREE.Mesh(flameGeo, materials.candleFlame);
  flameMesh.position.set(0, 0.228, 0);
  flameMesh.scale.set(1.05, 1.12, 1.05);
  flameHolder.add(flameMesh);

  // The flame lives in its own scene (HDR flame pass), so the examine view and bag icon need it named here.
  // Non-enumerable: Object3D.clone() JSON-copies userData. flameHolder shares root's transform every frame.
  Object.defineProperty(root.userData, 'examineExtras', { value: [flameHolder] });

  return { root, flameHolder, localFlameOffset: new THREE.Vector3(0, 0.246, 0) };
}
