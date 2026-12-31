import * as THREE from 'three';
import { createManorSurfaceMaterial } from './shaders.js';
import { buildSlenderFlameGeometry } from './chandelierBuilder.js';
import { buildCrank, buildPrism, buildEscapementWheel, buildClapper, buildSignetKey } from './wing3Builder.js';
import { ITEM, CLUE, announceClue } from './puzzleConfig.js';
import { buildPick } from './pickModel.js';
import { STACKS } from './weapons.js';
import { buildRevolver, buildCoachGun, buildPercussionPistol, buildCartridges, buildTonic, buildShells, buildPaperCartridge, buildOilFlask } from './weaponModels.js';

const clueSeen = new Set();
function clueOnce(id, title, text) {
  if (clueSeen.has(id)) return;
  clueSeen.add(id);
  announceClue(id, title, text);
}

/**
 * Props the player can pick up. All geometry is built here from primitives; each build function
 * returns a Group standing on y = 0, centred on x/z.
 */

function mesh(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  return m;
}

function flatTexture(r, g, b) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

function buildWatchFaceMaterial(sharedUniforms) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e9dfc6';
  g.fillRect(0, 0, 256, 256);
  g.translate(128, 128);
  g.strokeStyle = g.fillStyle = '#2a1c10';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(0, 0, 118, 0, Math.PI * 2);
  g.stroke();
  const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.font = '600 23px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  numerals.forEach((n, i) => {
    const a = (i / 12) * Math.PI * 2;
    g.fillText(n, Math.sin(a) * 94, -Math.cos(a) * 94);
  });
  const blank = g.getImageData(0, 0, 256, 256);
  const hand = (turn, length, width) => {
    g.save();
    g.rotate(turn * Math.PI * 2);
    g.lineWidth = width;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, 14);
    g.lineTo(0, -length);
    g.stroke();
    g.restore();
  };
  /** 0: thirteen minutes to midnight, where every clock in the house stands. 1: midnight. */
  const setHands = (t) => {
    const m = 47 + 13 * t;
    g.putImageData(blank, 0, 0);
    hand((11 + m / 60) / 12, 56, 7);
    hand(m / 60, 80, 4);
    g.beginPath();
    g.arc(0, 0, 8, 0, Math.PI * 2);
    g.fill();
    if (mat) albedo.needsUpdate = true;
  };
  let mat = null;
  setHands(0);

  const albedo = new THREE.CanvasTexture(c);
  albedo.colorSpace = THREE.NoColorSpace;
  mat = createManorSurfaceMaterial(sharedUniforms, {
    albedo,
    normal: flatTexture(128, 128, 255),
    roughness: flatTexture(150, 150, 150),
    ao: flatTexture(255, 255, 255),
    normalStrength: 0,
  });
  mat.setHands = setHands;
  return mat;
}

function buildKey(m) {
  const g = new THREE.Group();
  const flat = [Math.PI / 2, 0, 0];
  g.add(mesh(new THREE.TorusGeometry(0.019, 0.0048, 10, 32), m.ormoluMetal, [-0.058, 0.0052, 0], flat));
  g.add(mesh(new THREE.TorusGeometry(0.009, 0.003, 8, 24), m.ormoluMetal, [-0.058, 0.0052, 0], flat));
  const along = [0, 0, Math.PI / 2];
  g.add(mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.096, 16), m.ormoluMetal, [0.009, 0.0052, 0], along));
  g.add(mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.007, 16), m.ormoluMetal, [-0.033, 0.0072, 0], along));
  g.add(mesh(new THREE.BoxGeometry(0.009, 0.006, 0.026), m.ormoluMetal, [0.050, 0.0045, 0.015]));
  g.add(mesh(new THREE.BoxGeometry(0.009, 0.006, 0.018), m.ormoluMetal, [0.034, 0.0045, 0.011]));
  return g;
}

/** The mason's: plain iron, a single ring, a bit cut with wards. */
function buildMasonKey(m) {
  const g = new THREE.Group(), iron = m.wroughtIron;
  g.add(mesh(new THREE.TorusGeometry(0.022, 0.0052, 10, 32), iron, [-0.062, 0.0056, 0], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.104, 16), iron, [0.010, 0.0056, 0], [0, 0, Math.PI / 2]));
  g.add(mesh(new THREE.CylinderGeometry(0.0082, 0.0082, 0.009, 16), iron, [-0.034, 0.0082, 0], [0, 0, Math.PI / 2]));
  for (const [x, w, d] of [[0.041, 0.006, 0.030], [0.049, 0.006, 0.022], [0.057, 0.006, 0.030]]) g.add(mesh(new THREE.BoxGeometry(w, 0.006, d), iron, [x, 0.0050, d / 2 + 0.003]));
  g.add(mesh(new THREE.BoxGeometry(0.022, 0.006, 0.007), iron, [0.049, 0.0050, 0.012]));
  return g;
}

function buildLetter(m) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.19, 0.005, 0.125), m.parchment, [0, 0.0025, 0]));
  // Envelope flap: a shallow triangle folded down onto the front.
  const flap = new THREE.Shape();
  flap.moveTo(-0.095, -0.0625);
  flap.lineTo(0.095, -0.0625);
  flap.lineTo(0, 0.012);
  flap.closePath();
  const flapGeo = new THREE.ExtrudeGeometry(flap, { depth: 0.0018, bevelEnabled: false });
  flapGeo.rotateX(Math.PI / 2);
  g.add(mesh(flapGeo, m.parchment, [0, 0.0068, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.006, 28), m.oxbloodLeather, [0, 0.0095, 0.008]));
  g.add(mesh(new THREE.TorusGeometry(0.011, 0.0018, 6, 28), m.oxbloodLeather, [0, 0.0126, 0.008], [Math.PI / 2, 0, 0]));
  return g;
}

function buildWatch(m, faceMat) {
  const g = new THREE.Group();
  const caseProfile = [
    [0, 0], [0.020, 0], [0.028, 0.003], [0.031, 0.008], [0.030, 0.013], [0.027, 0.016], [0.0255, 0.0135], [0, 0.0135],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(caseProfile, 48), m.ormoluMetal));
  const face = new THREE.CircleGeometry(0.0255, 48);
  face.rotateX(-Math.PI / 2);
  g.add(mesh(face, faceMat, [0, 0.0142, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.010, 14), m.ormoluMetal, [0, 0.008, -0.035], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.010, 0.0022, 8, 24), m.ormoluMetal, [0, 0.008, -0.048], [Math.PI / 2, 0, 0]));
  const chain = new THREE.TorusGeometry(0.0062, 0.0016, 6, 16);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    g.add(mesh(chain, m.ormoluMetal,
      [Math.sin(t * 2.6) * 0.038, 0.004, -0.060 - t * 0.066],
      [i % 2 ? 0.25 : Math.PI / 2, Math.cos(t * 2.6) * 0.7, i % 2 ? Math.PI / 2 : 0]));
  }
  return g;
}

/** Where the light leaves the bull's-eye, from the middle of its foot. The beam runs along +X. */
export const BULLSEYE_LENS = new THREE.Vector3(0.086, 0.094, 0);
/** The two wire handles at its back, where the fingers go. */

/**
 * Brass bull's-eye lantern, 1880s police pattern: a drum on an oil font with one thick lens. Stands on y = 0, looks
 * along +X. `userData.shutterPivot` turns the hood: 0 is shut, SHUTTER_OPEN is swung round to the side.
 */
export const SHUTTER_OPEN = 1.95;
export function buildFlashlight(m, sharedUniforms, lit = false) {
  const g = new THREE.Group();
  const lathe = (pts, mat, seg = 40) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), mat);
  const R = 0.054, Y = BULLSEYE_LENS.y;
  // Font, drum with rolled seams, then the vented dome and its cowl.
  g.add(lathe([[0, 0], [0.050, 0], [0.055, 0.003], [0.055, 0.030], [0.051, 0.034], [0.051, 0.038], [R + 0.002, 0.040], [R + 0.002, 0.045],
    [R - 0.001, 0.047], [R - 0.001, 0.138], [R + 0.002, 0.140], [R + 0.002, 0.145], [0.047, 0.149], [0.036, 0.158], [0.029, 0.161]], (m.spunBrass ?? m.antiqueBrass), 48));
  g.add(lathe([[0.026, 0.160], [0.026, 0.171]], m.wroughtIron, 24));
  g.add(lathe([[0.029, 0.169], [0.035, 0.171], [0.034, 0.176], [0.024, 0.184], [0.010, 0.189], [0, 0.190]], (m.spunBrass ?? m.antiqueBrass), 32));
  const slot = new THREE.BoxGeometry(0.004, 0.009, 0.0016);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.add(mesh(slot, m.darkVoid, [Math.cos(a) * 0.0385, 0.1575, Math.sin(a) * 0.0385], [0, -a + Math.PI / 2, 0]));
  }
  // Lens tube and bezel, lying along +X.
  const along = (geo) => geo.rotateZ(-Math.PI / 2);
  const tube = [[0.030, 0.040], [0.030, 0.064], [0.034, 0.066], [0.035, 0.072], [0.034, 0.077], [0.030, 0.078], [0.029, 0.074], [0.029, 0.050]].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(along(new THREE.LatheGeometry(tube, 40)), m.antiqueBrass, [0, Y, 0]));
  g.add(mesh(new THREE.CircleGeometry(0.029, 28).rotateY(Math.PI / 2), m.darkVoid, [0.056, Y, 0]));
  const flame = new THREE.Mesh(buildSlenderFlameGeometry(), createLanternFlameMaterial(sharedUniforms));
  flame.position.set(0.058, Y - 0.014, 0);
  flame.scale.set(0.8, 0.75, 0.8);
  flame.visible = lit; // the examine view shows every part, so the close-up is always alight
  g.add(flame);
  const dome = Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * 0.95; return new THREE.Vector2(Math.sin(a) * 0.0357, 0.0555 + Math.cos(a) * 0.0357); }).reverse();
  const lens = mesh(along(new THREE.LatheGeometry(dome, 32)), createLanternGlassMaterial(sharedUniforms, lit), [0, Y, 0]);
  lens.renderOrder = 1;
  g.add(lens);
  // Two folding wire handles behind, and the belt hook between them.
  for (const s of [-1, 1]) {
    const pts = [[-0.044, 0.030, s * 0.016], [-0.072, 0.037, s * 0.020], [-0.100, 0.024, s * 0.021], [-0.102, 0, s * 0.021], [-0.100, -0.024, s * 0.021], [-0.072, -0.037, s * 0.020], [-0.044, -0.030, s * 0.016]];
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y + Y, z)));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.0026, 8), m.wroughtIron));
  }
  g.add(mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.006, 14), m.antiqueBrass, [0.020, 0.020, 0.054], [Math.PI / 2, 0, 0])); // wick winder
  // The dark hood: a curved iron plate that slides round the drum to cover the lens, with a thumb tab.
  const pivot = new THREE.Group();
  const HALF = 0.62;
  const plate = new THREE.CylinderGeometry(0.0805, 0.0805, 0.076, 24, 1, true, Math.PI / 2 - HALF * 0.72, HALF * 1.44);
  const iron = m.wroughtIron;
  pivot.add(mesh(plate, iron), mesh(new THREE.CylinderGeometry(0.0790, 0.0790, 0.076, 24, 1, true, Math.PI / 2 - HALF * 0.72, HALF * 1.44).scale(-1, 1, 1).rotateY(Math.PI), iron));
  for (const y of [-0.036, 0.036]) pivot.add(mesh(new THREE.BoxGeometry(0.076, 0.0035, 0.010), iron, [0.041, y, 0]));
  pivot.add(mesh(new THREE.SphereGeometry(0.0055, 10, 8), m.antiqueBrass, [0.060, 0.041, 0]));
  pivot.position.set(0, Y, 0);
  pivot.rotation.y = SHUTTER_OPEN;
  g.add(pivot);
  // Not enumerable: Object3D.clone() turns userData into JSON.
  Object.defineProperty(g.userData, 'shutterPivot', { value: pivot });
  return g;
}

/**
 * A Blender lantern in place of the built-in one, in the hand only. Same origin and axes, with the hood on a node named
 * `shutter` that is shut at no rotation about Y. Returns null if that node is missing.
 */
export function flashlightFromModel(scene) {
  const pivot = scene.getObjectByName('shutter');
  if (!pivot) { console.warn('[items] the lantern model has no `shutter` node. Using the built-in one.'); return null; }
  Object.defineProperty(scene.userData, 'shutterPivot', { value: pivot });
  // Its wire handles lay so close to the hot drum that no gloved finger fitted through: drawn out by 16 mm, and taller.
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3(), toScene = scene.matrixWorld.clone().invert();
  scene.traverse((o) => {
    if (!o.isMesh || !/iron/.test(o.material?.name ?? '') || o.parent === pivot || o === pivot) return;
    const p = o.geometry.attributes.position, m = toScene.clone().multiply(o.matrixWorld), back = m.clone().invert();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      const out = Math.min(1, (-0.0585 - v.x) / 0.012);
      if (out <= 0 || Math.abs(v.z) < 0.014 || Math.abs(v.z) > 0.03) continue; // the belt clip between them stays
      v.x -= 0.016 * out; v.y = 0.094 + (v.y - 0.094) * (1 + 0.22 * out);
      v.applyMatrix4(back); p.setXYZ(i, v.x, v.y, v.z);
    }
    p.needsUpdate = true;
  });
  return scene;
}

/**
 * Lantern glass: nearly clear, with a pale rim sheen. When `lit` (or while the examine view draws, uStudio)
 * the flame inside warms the glass. Uses the room's own shared uniforms, so nothing new reaches the shaders.
 */
function createLanternGlassMaterial(sharedUniforms, lit) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ...sharedUniforms, uLit: { value: lit ? 1 : 0 } },
    vertexShader: /* glsl */ `
      out vec3 vNormal;
      out vec3 vViewDir;
      out float vH;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        vH = clamp((position.y - 0.062) / 0.145, 0.0, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uStudio;
      uniform float uLit;
      in vec3 vNormal;
      in vec3 vViewDir;
      in float vH;
      out vec4 fragColor;
      void main() {
        float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewDir)));
        float lit = max(uLit, uStudio);
        // Cold glass: a faint cool sheen at grazing angles. Lit glass: warm, brightest around the flame.
        vec3 col = vec3(0.30, 0.34, 0.33) * (0.10 + 0.9 * pow(rim, 3.0));
        float near = exp(-pow((vH - 0.20) * 3.2, 2.0));
        col += lit * vec3(1.0, 0.52, 0.16) * (0.18 + 0.55 * near + 0.35 * rim);
        float a = 0.05 + 0.50 * pow(rim, 3.0) + lit * (0.10 + 0.20 * near);
        if (uStudio > 0.5) col = pow(col / (1.0 + col * 0.30), vec3(1.0 / 2.2));
        fragColor = vec4(col, clamp(a, 0.0, 0.85));
      }
    `,
  });
}

/**
 * Steady lamp flame: soft-edged, blue at the root, orange, then a cream core. Additive. Its own small
 * shader (not the candle's, which needs per-flame vertex attributes and has no examine branch).
 */
function createLanternFlameMaterial(sharedUniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { ...sharedUniforms },
    vertexShader: /* glsl */ `
      uniform float uTime;
      out float vH;
      out float vViewDot;
      void main() {
        float h = uv.y;
        vec3 p = position;
        p.y *= 1.0 + 0.03 * sin(uTime * 4.1) + 0.02 * sin(uTime * 9.7);
        p.x += 0.0008 * sin(uTime * 3.3 + 1.0) * h;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vec3 wn = normalize(mat3(modelMatrix) * normal);
        vViewDot = abs(dot(wn, normalize(cameraPosition - wp.xyz)));
        vH = h;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uStudio;
      in float vH;
      in float vViewDot;
      out vec4 fragColor;
      void main() {
        float radial = pow(clamp(vViewDot, 0.0, 1.0), 0.8);
        float core = smoothstep(0.35, 0.95, vViewDot);
        float blue = (1.0 - smoothstep(0.05, 0.22, vH));
        float orange = smoothstep(0.04, 0.2, vH) * (1.0 - smoothstep(0.8, 1.0, vH));
        float cream = smoothstep(0.2, 0.45, vH) * (1.0 - smoothstep(0.62, 0.9, vH)) * core * core;
        vec3 col = vec3(0.2, 0.4, 3.2) * blue * 0.7
                 + vec3(6.5, 2.0, 0.12) * orange * radial
                 + vec3(11.0, 6.5, 1.6) * cream;
        float a = clamp(orange * radial * 0.85 + blue * 0.5, 0.0, 1.0);
        if (uStudio > 0.5) col = pow(col / (1.0 + col * 0.30), vec3(1.0 / 2.2));
        fragColor = vec4(col, a);
      }
    `,
  });
}

/**
 * Brass hurricane oil lantern, standing on y = 0 and about 0.29 m tall. `lit` makes a version for the hand:
 * flame on, warm glass. The placed one is cold; its flame is hidden in the room and the examine view
 * (which shows every part) lights it, so the close-up and the bag icon show the lantern burning.
 * `flameY` is the height of the flame's centre, where the held light sits.
 */
export const LANTERN_FLAME_Y = 0.112;
/** The middle of the grip on its wire handle, where the fist is. */
export const LANTERN_BAIL_Y = 0.322;
export function buildLantern(m, sharedUniforms, lit = false) {
  const g = new THREE.Group();
  const lathe = (pts, mat, seg = 36) =>
    new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), mat);

  // Oil font: flat foot, round belly, shoulder carrying the glass seat.
  g.add(lathe([
    [0, 0], [0.056, 0], [0.060, 0.004], [0.060, 0.010], [0.056, 0.017], [0.057, 0.030], [0.054, 0.042],
    [0.046, 0.051], [0.044, 0.056], [0.044, 0.064], [0.039, 0.066], [0.033, 0.062], [0.0, 0.060],
  ], (m.spunBrass ?? m.antiqueBrass)));
  // Filler cap on the shoulder and the wick-winder knob.
  g.add(mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.006, 12), m.antiqueBrass, [0.036, 0.0525, 0.0], [0, 0, 0.5]));
  g.add(mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.005, 14), m.antiqueBrass, [-0.058, 0.032, 0], [0, 0, Math.PI / 2]));
  // Burner and wick.
  g.add(mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.016, 20), m.ormoluMetal, [0, 0.070, 0]));
  g.add(mesh(new THREE.BoxGeometry(0.016, 0.012, 0.0025), m.wroughtIron, [0, 0.082, 0]));

  // Glass: bulb below, straight chimney above.
  const glass = lathe([
    [0.033, 0.062], [0.038, 0.072], [0.044, 0.088], [0.047, 0.105], [0.043, 0.125], [0.033, 0.145],
    [0.027, 0.165], [0.026, 0.190], [0.028, 0.209],
  ], createLanternGlassMaterial(sharedUniforms, lit), 40);
  glass.renderOrder = 1;
  g.add(glass);

  // Four tapered brass ribs from the font to the cap.
  const bottom = new THREE.Vector3(), top = new THREE.Vector3(), d = new THREE.Vector3();
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const c = Math.cos(a), s = Math.sin(a);
    bottom.set(c * 0.056, 0.058, s * 0.056);
    top.set(c * 0.038, 0.214, s * 0.038);
    d.subVectors(top, bottom);
    const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, d.length(), 8), m.antiqueBrass);
    rib.position.copy(bottom).addScaledVector(d, 0.5);
    rib.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.add(rib);
  }

  // Cap with a vent chimney, and the bail handle.
  g.add(lathe([
    [0.030, 0.208], [0.041, 0.210], [0.041, 0.217], [0.036, 0.222], [0.028, 0.234], [0.018, 0.246],
    [0.013, 0.250], [0.013, 0.258], [0.019, 0.262], [0.0, 0.262],
  ], m.antiqueBrass));
  // It stands high enough for four gloved fingers, with a turned wooden grip so that the wire does not cut the hand.
  const wire = new THREE.CatmullRomCurve3([[-0.040, 0.222], [-0.050, 0.262], [-0.051, 0.300], [-0.046, LANTERN_BAIL_Y], [0.046, LANTERN_BAIL_Y], [0.051, 0.300], [0.050, 0.262], [0.040, 0.222]].map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'catmullrom', 0.2);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(wire, 48, 0.0026, 8), m.wroughtIron));
  g.add(mesh(lathe([[0, -0.042], [0.0065, -0.042], [0.0082, -0.034], [0.0090, 0], [0.0082, 0.034], [0.0065, 0.042], [0, 0.042]], m.agedOak, 16).geometry, m.agedOak, [0, LANTERN_BAIL_Y, 0], [0, 0, Math.PI / 2]));
  for (const sx of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.0062, 8, 6), m.antiqueBrass, [sx * 0.040, 0.222, 0]));

  // Flame. Additive, so it is drawn after the glass.
  const flame = new THREE.Mesh(buildSlenderFlameGeometry(), createLanternFlameMaterial(sharedUniforms));
  flame.position.set(0, 0.090, 0);
  flame.scale.set(1.15, 1.0, 1.15);
  flame.renderOrder = 2;
  flame.visible = lit;
  g.add(flame);
  return g;
}

/** A gun on its side on a table, centred on the spot. */
function lying(gun) {
  gun.rotation.set(0, 0, Math.PI / 2);
  gun.position.set(0.02, 0.0215, 0.09);
  const g = new THREE.Group();
  g.add(gun);
  return g;
}

/** A model turned over and set down: `rot` in its own frame, `y` to bring its lowest point to the table. */
function resting(object, rot, y) {
  object.rotation.set(...rot);
  object.position.y = y;
  const g = new THREE.Group();
  g.add(object);
  return g;
}

/** A weapon laid on its side, bottom grounded exactly at y = 0 via bounding box. */
function restingSide(gun) {
  gun.rotation.set(0, 0, Math.PI / 2);
  gun.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gun);
  gun.position.y -= box.min.y;
  const g = new THREE.Group();
  g.add(gun);
  return g;
}

/** `places`: { id: { pos, rotY } } moves an item from its usual spot. */
export function buildItems(materials, sharedUniforms, candleSource, places = {}) {
  const faceMat = buildWatchFaceMaterial(sharedUniforms);
  const defs = [
    {
      id: 'candle', name: 'Chamberstick', equip: 'candle', startInBag: true,
      text: 'A brass chamberstick with a beeswax candle. Warm light in every direction, and it throws real shadows.',
      object: candleSource, view: { yaw: 0.4, pitch: 0.25 },
    },
    {
      id: 'flashlight', name: 'Bull\'s-eye lantern', equip: 'flashlight', startInBag: true,
      text: 'A squat brass lamp with one thick eye of glass and a hood that slides over it. It throws a narrow beam, much further than a candle.',
      object: buildFlashlight(materials, sharedUniforms),
      view: { yaw: -0.7, pitch: 0.35 },
    },
    {
      id: 'lantern', name: 'Oil lantern', equip: 'lantern',
      text: 'A brass hurricane lantern with a glass globe and a wrought handle. A steady, yellow light that reaches across a room and barely flickers.',
      object: buildLantern(materials, sharedUniforms), place: { pos: [6.55, 0.786, -8.52], rotY: -0.4 },
      view: { yaw: 0.6, pitch: 0.22 },
    },
    {
      // No `place`: the key is the brass box's reward (puzzle.js sets its place when the lid opens).
      id: ITEM.key, name: 'Brass key',
      text: 'A small key with a double bow. The teeth are worn bright, so it was used often.',
      object: buildKey(materials),
      view: { yaw: 0.2, pitch: 1.0 },
    },
    {
      id: 'letter', name: 'Sealed letter',
      text: 'Heavy paper, closed with red wax. Someone has already lifted the seal once and pressed it back down.',
      read: 'To whoever the house shuts in next,\n\nI stood where you stand, and I got out. Take heart: the way opens.\n\nThe night it shut, the chandelier came down in the hall. I left it where it fell. Three times I sent for men to clear it, and three times they would not come back a second day.\n\nThe house will not be forced. It wants to be read.\n\nMy mason signed all he cut, but never where a visitor would look. One bust he left faceless, leaning toward the fire as if to listen. Ask it where he signed.\n\nMy wife, in the gilt frame, keeps a secret in her paint. She gives it to no light that meets her squarely, only to one that comes at her sideways, as the evening used to cross that wall.\n\nThe watch on the mantel stopped the hour the door shut. Leave it be. It is the only honest clock in the house.\n\nGo gently.\n\u2014 the last to leave',
      onRead: () => clueOnce(CLUE.letter, 'What the last one left', 'Someone who got out says the house wants to be read, not forced. They point to a faceless bust leaning toward the fire, whose mason signed where no visitor looks, and to the lady in the gilt frame, who gives her secret only to a light that comes at her sideways.'),
      object: buildLetter(materials), place: { pos: [5.25, 0.668, -2.05], rotY: 0.3 },
      view: { yaw: 0.25, pitch: 1.05 },
    },
    {
      id: 'watch', name: 'Pocket watch',
      text: 'A gilt pocket watch on a short chain. The hands have stopped at thirteen minutes to midnight.',
      onExamine: () => clueOnce(CLUE.watch, 'Stopped at thirteen minutes to midnight', 'The watch on the mantel stopped the hour the door shut. The letter calls it the only honest clock in the house.'),
      setHands: faceMat.setHands,
      object: buildWatch(materials, faceMat), place: { pos: [6.52, 1.526, -11.04], rotY: 0.35 },
      view: { yaw: 0, pitch: 1.25 },
    },
    {
      // Given through the manor:give event (the bust), never lying around.
      id: ITEM.pick, name: 'Brass pick',
      text: 'A slim brass pick with a ring handle and a hooked tip. Made for a small, plain lock.',
      object: buildPick(materials), view: { yaw: 0.3, pitch: 1.0 },
    },
    {
      // Out of the cracked mould in the atelier, through manor:give.
      id: ITEM.masonKey, name: 'Mason\'s iron key',
      text: 'Cold black iron with plaster dust in the wards. The bow is a plain ring; it was made to be used, not shown.',
      object: buildMasonKey(materials), view: { yaw: 0.2, pitch: 1.0 },
    },
    {
      id: 'revolver_webley', name: 'Webley revolver', equip: 'revolver_webley',
      text: 'A break-top service revolver, six chambers, the bluing worn silver at the muzzle. It is heavy, and it is loud.',
      object: lying(buildRevolver(materials).root), place: { pos: [7.52, 0.787, -8.06], rotY: 2.3 },
      view: { yaw: 2.9, pitch: 0.95 },
    },
    {
      id: ITEM.coachGun, name: 'Coach gun', equip: 'coach_gun',
      text: 'A twin-barrelled 12-gauge coach gun, heavy steel and dark walnut. Two shells, wide pattern, and loud enough to wake the whole wing.',
      object: restingSide(buildCoachGun(materials).root),
      view: { yaw: 2.8, pitch: 0.75 },
    },
    {
      id: ITEM.percussionPistol, name: 'Percussion pistol', equip: 'percussion_pistol',
      text: 'An 1840s rifled cap-lock dueling pistol. One heavy lead ball, slow to load, cut for cracking armour.',
      object: restingSide(buildPercussionPistol(materials).root),
      view: { yaw: 2.9, pitch: 0.85 },
    },
    {
      id: 'ammo_revolver_455', name: 'Revolver cartridges', stack: STACKS.ammo_revolver_455,
      text: 'Short brass cartridges with blunt grey noses, in a card box gone soft at the corners.',
      object: buildCartridges(materials), place: { pos: [6.24, 0.787, -8.48], rotY: 0.5 }, view: { yaw: 0.5, pitch: 0.5 },
    },
    {
      id: 'ammo_shells_12g', name: 'Shotgun shells', stack: STACKS.ammo_shells_12g,
      text: 'Red paper shells with brass heads. The paper has swollen a little with the damp.',
      object: buildShells(materials), view: { yaw: 0.5, pitch: 0.4 },
    },
    {
      id: 'ammo_percussion_ball', name: 'Paper cartridge', stack: STACKS.ammo_percussion_ball,
      text: 'Powder and a lead ball, twisted up in paper by someone patient.',
      object: buildPaperCartridge(materials), view: { yaw: 0.5, pitch: 0.7 },
    },
    {
      id: 'lamp_oil_flask', name: 'Lamp oil', stack: STACKS.lamp_oil_flask,
      text: 'A flat brass flask, three parts full. It smells of the kitchen passage.',
      object: buildOilFlask(materials), view: { yaw: 0.4, pitch: 0.25 },
    },
    {
      id: 'laudanum_tonic', name: 'Laudanum tonic', stack: STACKS.laudanum_tonic,
      text: 'Brown glass, a cork, a chemist\'s label. A mouthful steadies the hands and dulls the rest.',
      object: buildTonic(materials), place: { pos: [5.08, 0.668, -1.94], rotY: 0.4 }, view: { yaw: 0.4, pitch: 0.2 },
    },
    // Additional Wing 2/3 pickups (share existing bag stack slots via `stackId`, tracked individually in progress.taken).
    {
      id: 'laudanum_tonic_wing2', stackId: 'laudanum_tonic', name: 'Laudanum tonic', stack: STACKS.laudanum_tonic,
      text: 'Brown glass, a cork, a chemist\'s label. A mouthful steadies the hands and dulls the rest.',
      object: buildTonic(materials), view: { yaw: 0.4, pitch: 0.2 },
    },
    {
      id: 'ammo_shells_12g_wing3', stackId: 'ammo_shells_12g', name: 'Shotgun shells', stack: STACKS.ammo_shells_12g,
      text: 'Red paper shells with brass heads. The paper has swollen a little with the damp.',
      object: buildShells(materials), view: { yaw: 0.5, pitch: 0.4 },
    },
    {
      id: 'ammo_percussion_ball_wing3', stackId: 'ammo_percussion_ball', name: 'Paper cartridge', stack: STACKS.ammo_percussion_ball,
      text: 'Powder and a lead ball, twisted up in paper by someone patient.',
      object: buildPaperCartridge(materials), view: { yaw: 0.5, pitch: 0.7 },
    },
    {
      id: 'laudanum_tonic_wing3', stackId: 'laudanum_tonic', name: 'Laudanum tonic', stack: STACKS.laudanum_tonic,
      text: 'Brown glass, a cork, a chemist\'s label. A mouthful steadies the hands and dulls the rest.',
      object: buildTonic(materials), view: { yaw: 0.4, pitch: 0.2 },
    },
    {
      id: ITEM.winch_crank, name: 'Iron crank',
      text: 'A crank with a square end and a grip worn to the shape of one man\'s hand. It has been carried a long way from whatever it turned.',
      object: buildCrank(materials), view: { yaw: 0.5, pitch: 0.4 },
    },
    {
      id: ITEM.crystal_prism, name: 'Cut crystal',
      text: 'A pear of old crystal, heavy and very clear. Hold it to a window and it hands the light on, bent.',
      object: resting(buildPrism(materials), [0, 0, 1.42], 0.029), view: { yaw: 0.4, pitch: 0.2 },
    },
    {
      id: ITEM.escapement_wheel, name: 'Escapement wheel',
      text: 'The last wheel of a great clock, the one that lets the hours out one at a time. Its teeth are hooked like claws.',
      object: buildEscapementWheel(materials), view: { yaw: 0.3, pitch: 0.2 },
    },
    {
      id: ITEM.chime_clapper, name: 'Bell clapper',
      text: 'An iron tongue out of a bell, bright at the end where it has spoken. It is cold from the water.',
      object: buildClapper(materials), view: { yaw: 0.4, pitch: 0.2 },
    },
    {
      id: ITEM.hare_signet_key, name: 'Hare signet key',
      text: 'A heavy brass key. The bow is a leaping hare, and the house\'s seal is cut into the end of the shaft.',
      object: buildSignetKey(materials), view: { yaw: 0.3, pitch: 0.2 },
    },
  ];
  for (const def of defs) {
    if (places[def.id]) def.place = places[def.id];
    if (!def.place) continue;
    def.object.position.set(...def.place.pos);
    def.object.rotation.y = def.place.rotY;
    // Non-enumerable: Object3D.clone() JSON-serialises userData, and def points back at the object.
    Object.defineProperty(def.object.userData, 'examine', { value: def });
  }
  return defs;
}
