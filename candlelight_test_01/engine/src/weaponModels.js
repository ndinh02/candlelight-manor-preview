import * as THREE from 'three';

/**
 * Built-in models for the guns and what feeds them. Gun space: the palm grips the origin, the barrel points to -Z, up is
 * +Y. A Blender model that replaces one needs the same origin and these node names: part_a (what breaks open), part_b
 * (the cylinder, inside part_a), hammer, muzzle, and round_0..n.
 */

const mesh = (geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => { const o = new THREE.Mesh(geo, mat); o.position.set(...p); o.rotation.set(...r); return o; };
const node = (name, p = [0, 0, 0]) => { const g = new THREE.Group(); g.name = name; g.position.set(...p); return g; };
const lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
/** Lathe profile [radius, distance towards the muzzle], muzzle end first, turned along the barrel. */
const turned = (pts, seg) => lathe(pts.map(([r, z]) => [r, -z]), seg).rotateX(Math.PI / 2);

/** A flat outline in the (z, y) plane, given a width and soft edges. */
function slab(points, width, bevel = 0.0014) {
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  return g.rotateY(Math.PI / 2);
}

/** Webley-pattern break-top .455, about 26 cm over all. */
export function buildRevolver(m) {
  const root = node('revolver_webley');
  const steel = m.gunSteel ?? m.darkBronze, brass = m.antiqueBrass, wood = m.gripWalnut ?? m.darkWood;
  const AXIS = 0.060;          // height of the bore's line over the palm
  const HINGE = [0, 0.040, -0.090];

  // Frame: standing breech, floor and grip strap, in one piece.
  root.add(mesh(slab([[-0.092, 0.034], [-0.092, 0.045], [-0.080, 0.0385], [-0.036, 0.0385], [-0.028, 0.044], [-0.026, 0.078], [-0.016, 0.081], [-0.004, 0.070], [0.004, 0.056], [0.010, 0.042],
    [0.020, 0.006], [0.030, -0.030], [0.030, -0.044], [0.006, -0.046], [0.000, -0.020], [-0.010, 0.010], [-0.016, 0.026], [-0.030, 0.0315], [-0.078, 0.0315]], 0.0165), steel));
  // Bird's-head walnut grips either side of the strap.
  for (const s of [-1, 1]) {
    const g = slab([[-0.008, 0.026], [0.006, 0.030], [0.016, 0.006], [0.027, -0.030], [0.029, -0.047], [0.016, -0.053], [0.004, -0.047], [-0.001, -0.020], [-0.010, 0.008]], 0.011, 0.0035);
    root.add(mesh(g, wood, [s * 0.0105, 0, 0]));
    root.add(mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.002, 12), brass, [s * 0.0168, -0.012, 0.010], [0, 0, Math.PI / 2]));
  }
  root.add(mesh(new THREE.TorusGeometry(0.0068, 0.0014, 8, 18), steel, [0, -0.058, 0.018], [0, Math.PI / 2, 0]));
  // Trigger guard and trigger.
  const guard = new THREE.CatmullRomCurve3([[0, 0.033, -0.066], [0, 0.020, -0.064], [0, 0.008, -0.050], [0, 0.006, -0.034], [0, 0.012, -0.020], [0, 0.020, -0.013]].map((p) => new THREE.Vector3(...p)));
  root.add(mesh(new THREE.TubeGeometry(guard, 24, 0.0022, 8), steel));
  const trigger = new THREE.CatmullRomCurve3([[0, 0.034, -0.040], [0, 0.024, -0.043], [0, 0.015, -0.040], [0, 0.011, -0.043]].map((p) => new THREE.Vector3(...p)));
  root.add(mesh(new THREE.TubeGeometry(trigger, 12, 0.0021, 8), steel));

  // Hammer, hinged low at the back of the frame.
  const hammer = node('hammer', [0, 0.050, -0.002]);
  hammer.add(mesh(slab([[-0.004, -0.006], [-0.007, 0.016], [-0.016, 0.022], [-0.016, 0.027], [-0.004, 0.028], [0.008, 0.034], [0.012, 0.031], [0.006, 0.022], [0.006, -0.006]], 0.0072, 0.001), steel));
  root.add(hammer);

  // part_a: barrel, top strap, stirrup latch and cylinder. Tips muzzle-down about the hinge.
  const a = node('part_a', HINGE);
  root.add(a);
  const local = (x, y, z) => [x - HINGE[0], y - HINGE[1], z - HINGE[2]];
  a.add(mesh(new THREE.CylinderGeometry(0.0056, 0.0056, 0.0205, 16), steel, [0, 0, 0], [0, 0, Math.PI / 2]));
  a.add(mesh(slab([[-0.100, -0.006], [-0.100, 0.034], [-0.086, 0.040], [-0.020, 0.0405], [-0.018, 0.0465], [-0.090, 0.047], [-0.206, 0.0415], [-0.208, 0.034], [-0.112, 0.030]].map(([z, y]) => [z - HINGE[2], y]), 0.0125), steel));
  a.add(mesh(turned([[0.0055, 0.206], [0.0088, 0.206], [0.0095, 0.203], [0.0098, 0.150], [0.0112, 0.112], [0.0130, 0.092]], 24), steel, local(0, AXIS, 0)));
  a.add(mesh(turned([[0.0058, 0.2058], [0.0056, 0.170]], 18), m.darkVoid, local(0, AXIS, 0)));
  a.add(mesh(new THREE.CircleGeometry(0.0057, 18).rotateY(Math.PI), m.darkVoid, local(0, AXIS, -0.196)));
  a.add(mesh(slab([[-0.206, 0.040], [-0.204, 0.0475], [-0.199, 0.0480], [-0.186, 0.041]].map(([z, y]) => [z - HINGE[2], y]), 0.0030, 0.0006), steel)); // front sight
  a.add(mesh(new THREE.SphereGeometry(0.0013, 8, 6), brass, local(0, 0.0868, -0.2025)));
  for (const s of [-1, 1]) a.add(mesh(new THREE.BoxGeometry(0.0028, 0.0060, 0.0060), steel, local(s * 0.0034, 0.0875, -0.021))); // rear notch
  a.add(mesh(slab([[-0.034, 0.012], [-0.034, 0.042], [-0.028, 0.042], [-0.028, 0.012]].map(([z, y]) => [z - HINGE[2], y]), 0.0030, 0.0006), steel, [0.0118, 0, 0])); // latch lever

  // part_b: the cylinder, fluted, with a round in each chamber.
  const b = node('part_b', local(0, AXIS, -0.055));
  a.add(b);
  const HL = 0.0195, RC = 0.0205;
  const outline = new THREE.Shape();
  const N = 96;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2, f = Math.cos(t * 6 + Math.PI) ; // flutes between the chambers
    const r = RC - Math.max(0, f - 0.35) * 0.0036;
    if (i) outline.lineTo(Math.cos(t) * r, Math.sin(t) * r); else outline.moveTo(Math.cos(t) * r, Math.sin(t) * r);
  }
  b.add(mesh(new THREE.ExtrudeGeometry(outline, { depth: HL * 1.35, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0006, bevelSegments: 1 }), steel, [0, 0, -HL]));
  b.add(mesh(turned([[0.004, HL * -0.36], [RC, HL * -0.36], [RC, HL * -0.95], [RC - 0.001, -HL], [0.003, -HL]], 36), steel));
  b.add(mesh(new THREE.CylinderGeometry(0.0036, 0.0036, 0.0415, 12).rotateX(Math.PI / 2), brass));
  const rounds = [];
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * Math.PI * 2 + Math.PI / 2, x = Math.cos(t) * 0.0132, y = Math.sin(t) * 0.0132;
    b.add(mesh(new THREE.CircleGeometry(0.0058, 16), m.darkVoid, [x, y, HL + 0.0002]));
    b.add(mesh(new THREE.CircleGeometry(0.0056, 16).rotateY(Math.PI), m.darkVoid, [x, y, -HL - 0.0008]));
    const r = node(`round_${i}`, [x, y, HL]);
    r.add(mesh(turned([[0.0064, 0], [0.0064, -0.0010], [0.0060, -0.0016], [0, -0.0016]], 18), brass));
    r.add(mesh(new THREE.CircleGeometry(0.0021, 12), m.ormoluGold, [0, 0, 0.00165]));
    b.add(r);
    rounds.push(r);
  }

  const muzzle = node('muzzle', local(0, AXIS, -0.210));
  a.add(muzzle);
  return { root, parts: { a, b, hammer, muzzle, rounds }, sight: 0.0893 };
}

/** The same handles on a Blender revolver (see the node names at the top), or null if the file lacks one. */
export function revolverFromModel(scene) {
  const get = (n) => scene.getObjectByName(n);
  const parts = { a: get('part_a'), b: get('part_b'), hammer: get('hammer'), muzzle: get('muzzle'), rounds: Array.from({ length: 6 }, (_, i) => get(`round_${i}`)) };
  const missing = [...Object.entries(parts).filter(([, o]) => !o).map(([k]) => k), ...parts.rounds.flatMap((o, i) => (o ? [] : [`round_${i}`]))];
  if (missing.length) { console.warn(`[weapons] the revolver model lacks: ${missing.join(', ')}. Using the built-in one.`); return null; }
  return { root: scene, parts, sight: scene.userData.sight ?? 0.0893 };
}

/** One .455 cartridge, standing. `spent` leaves the bullet off. */
export function cartridgeGeometry() {
  return lathe([[0, 0], [0.0064, 0], [0.0064, 0.0012], [0.0056, 0.0016], [0.0058, 0.0025], [0.0058, 0.0190], [0.0053, 0.0190], [0, 0.0185]], 14);
}

export function buildCartridges(m) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.066, 0.030, 0.044), m.parchment, [0, 0.015, 0]));
  g.add(mesh(new THREE.BoxGeometry(0.0665, 0.010, 0.0445), m.oxbloodLeather, [0, 0.012, 0]));
  const brass = cartridgeGeometry(), lead = lathe([[0.0055, 0.0185], [0.0055, 0.0215], [0.0046, 0.0265], [0.0026, 0.0295], [0, 0.0300]], 14);
  for (const [x, z, lie] of [[-0.018, 0.040, 1], [0.010, 0.046, 1], [0.044, 0.010, 0], [0.050, -0.010, 0]]) {
    const c = new THREE.Group();
    c.add(mesh(brass, m.antiqueBrass), mesh(lead, m.wroughtIron));
    c.position.set(x, lie ? 0.0064 : 0, z);
    if (lie) c.rotation.set(Math.PI / 2, 0, x * 30);
    g.add(c);
  }
  return g;
}

export function buildTonic(m) {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.024, 0], [0.026, 0.003], [0.026, 0.062], [0.022, 0.072], [0.0105, 0.080], [0.0095, 0.096], [0.0125, 0.098], [0.0125, 0.103], [0.0085, 0.104]], 32), m.tonicGlass ?? m.oxbloodLeather));
  g.add(mesh(new THREE.CylinderGeometry(0.0084, 0.0076, 0.014, 16), m.parchment, [0, 0.107, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.02625, 0.02625, 0.034, 32, 1, true, -1.1, 2.2), m.parchment, [0, 0.034, 0]));
  return g;
}

export function buildShells(m) {
  const g = new THREE.Group();
  const paper = lathe([[0.0102, 0.014], [0.0102, 0.058], [0.0086, 0.0585], [0, 0.0575]], 18), base = lathe([[0, 0], [0.0114, 0], [0.0114, 0.0016], [0.0104, 0.002], [0.0104, 0.015]], 18);
  for (const [x, lie] of [[-0.016, 0], [0.018, 1]]) {
    const s = new THREE.Group();
    s.add(mesh(paper, m.oxbloodLeather), mesh(base, m.antiqueBrass));
    s.position.set(x, lie ? 0.0104 : 0, lie ? 0.02 : 0);
    if (lie) s.rotation.set(Math.PI / 2, 0, 0.7);
    g.add(s);
  }
  return g;
}

export function buildPaperCartridge(m) {
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.0078, 0.001], [0.0082, 0.040], [0.0060, 0.050], [0.0022, 0.054], [0.0050, 0.064], [0, 0.064]], 14), m.parchment, [0, 0.0082, -0.03], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.SphereGeometry(0.0074, 16, 12), m.wroughtIron, [0.022, 0.0074, 0.004]));
  return g;
}

export function buildOilFlask(m) {
  const g = new THREE.Group();
  const body = lathe([[0, 0], [0.034, 0], [0.036, 0.004], [0.036, 0.070], [0.030, 0.084], [0.011, 0.094], [0.010, 0.108], [0.013, 0.110], [0.013, 0.114], [0, 0.114]], 28);
  body.scale(1, 1, 0.55);
  g.add(mesh(body, m.antiqueBrass), mesh(new THREE.CylinderGeometry(0.0095, 0.0085, 0.012, 14), m.parchment, [0, 0.119, 0]));
  return g;
}

/** Muzzle flash: crossed star cards, drawn additively. `userData.set(k)` fades it (1 at the shot, 0 off). */
export function buildMuzzleFlash() {
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uK: { value: 0 }, uSeed: { value: 0 } },
    vertexShader: 'out vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uK, uSeed;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        float r = length(vUv), a = atan(vUv.y, vUv.x);
        float ray = 0.55 + 0.45 * sin(a * 5.0 + uSeed) * sin(a * 3.0 - uSeed * 1.7);
        float edge = 0.30 + 0.62 * ray * uK;
        float body = smoothstep(edge, 0.0, r);
        vec3 col = mix(vec3(9.0, 2.6, 0.45), vec3(22.0, 15.0, 7.0), smoothstep(0.35, 0.0, r));
        fragColor = vec4(col * body * uK, 1.0);
      }`,
  });
  const g = new THREE.Group();
  g.add(mesh(new THREE.PlaneGeometry(0.34, 0.34), mat));
  for (const r of [0, Math.PI / 2]) g.add(mesh(new THREE.PlaneGeometry(0.075, 0.24).rotateX(Math.PI / 2).translate(0, 0, -0.10), mat, [0, 0, 0], [0, 0, r]));
  g.visible = false;
  Object.defineProperty(g.userData, 'set', { value: (k) => { g.visible = k > 0.02; mat.uniforms.uK.value = k; } });
  Object.defineProperty(g.userData, 'reseed', { value: () => { mat.uniforms.uSeed.value = Math.random() * 9; g.rotation.z = Math.random() * 6.28; } });
  return g;
}
