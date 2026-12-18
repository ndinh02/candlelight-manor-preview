import * as THREE from '../vendor/three.module.min.js';
import { createManorSurfaceMaterial } from './shaders.js';
import { buildPick } from './pickModel.js';
import { CLUE, ITEM, announceClue, giveItem } from './puzzleConfig.js';

/**
 * The leaning bust on the study bookcase (puzzle step 3).
 *
 * In the room it is one limestone bust, tipped a few degrees toward the hearth and propped on a small
 * shim. Its examine view is an upright proxy that is never in the scene: the same bust mesh (same
 * geometry, same limestone material) plus an etched underside disc, a brass pick and a strip of paper
 * tape. The player only meets those by turning the bust over, so the shelf shows none of it.
 */

export const LEAN = 0.14; // radians, about 8 degrees, toward -x (the hearth side of the north bookcase)
const BASE_R = 0.065;
export const ETCHED_LINE = ['WHAT OPENS', 'ONE SMALL LOCK', 'WILL NOT OPEN', 'THEM ALL.'];

const flat = (r, g, b) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};

/** Stone face with a mason's lettering cut into it. Albedo and a matching normal map, all drawn here. */
function buildEtchedMaterial(sharedUniforms) {
  const N = 1024, R = N / 2;
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    return c;
  };
  const height = mk();
  const hg = height.getContext('2d');
  hg.fillStyle = '#fff';
  hg.fillRect(0, 0, N, N);
  hg.fillStyle = '#000';
  hg.textAlign = 'center';
  hg.textBaseline = 'middle';
  hg.letterSpacing = '5px';
  const rows = [-0.70, -0.50, -0.30, -0.10]; // fraction of the radius, up is negative (canvas y)
  rows.forEach((fy, i) => {
    const y = R + fy * R;
    const room = 2 * Math.sqrt(Math.max(0.05, 1 - fy * fy)) * R * 0.86;
    let size = 92;
    hg.font = `700 ${size}px Georgia, "Times New Roman", serif`;
    const w = hg.measureText(ETCHED_LINE[i]).width;
    if (w > room) size = Math.floor(size * room / w);
    hg.font = `700 ${size}px Georgia, "Times New Roman", serif`;
    hg.fillText(ETCHED_LINE[i], R, y);
  });
  // Soften the cut so it reads as a chisel groove and not a stencil.
  const soft = mk();
  const sg = soft.getContext('2d');
  sg.filter = 'blur(2.2px)';
  sg.drawImage(height, 0, 0);
  const hd = sg.getImageData(0, 0, N, N).data;
  const H = (x, y) => hd[(Math.max(0, Math.min(N - 1, y)) * N + Math.max(0, Math.min(N - 1, x))) * 4] / 255;

  const albedo = mk();
  const ag = albedo.getContext('2d');
  ag.fillStyle = '#d9cdb8';
  ag.fillRect(0, 0, N, N);
  // Chisel grain and a few pits, deterministic.
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 2600; i++) {
    ag.fillStyle = `rgba(${rnd() < 0.5 ? '90,76,58' : '255,250,238'},${0.04 + rnd() * 0.06})`;
    ag.fillRect(rnd() * N, rnd() * N, 2 + rnd() * 5, 1 + rnd() * 2);
  }
  const img = ag.getImageData(0, 0, N, N);
  for (let i = 0; i < N * N; i++) {
    const cut = 1 - hd[i * 4] / 255; // 1 in the groove
    if (cut > 0) {
      img.data[i * 4] = img.data[i * 4] * (1 - cut * 0.78);
      img.data[i * 4 + 1] = img.data[i * 4 + 1] * (1 - cut * 0.80);
      img.data[i * 4 + 2] = img.data[i * 4 + 2] * (1 - cut * 0.82);
    }
  }
  ag.putImageData(img, 0, 0);

  const normal = mk();
  const ng = normal.getContext('2d');
  const nd = ng.createImageData(N, N);
  const k = 5.0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * k;
      const dy = (H(x, y + 1) - H(x, y - 1)) * k;
      // Canvas rows run down while v runs up, so the y slope flips sign.
      const nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (y * N + x) * 4;
      nd.data[o] = (nx / l * 0.5 + 0.5) * 255;
      nd.data[o + 1] = (ny / l * 0.5 + 0.5) * 255;
      nd.data[o + 2] = (nz / l * 0.5 + 0.5) * 255;
      nd.data[o + 3] = 255;
    }
  }
  ng.putImageData(nd, 0, 0);

  const albedoTex = new THREE.CanvasTexture(albedo);
  albedoTex.colorSpace = THREE.NoColorSpace;
  albedoTex.anisotropy = 4;
  const normalTex = new THREE.CanvasTexture(normal);
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.anisotropy = 4;
  return createManorSurfaceMaterial(sharedUniforms, {
    albedo: albedoTex,
    normal: normalTex,
    roughness: flat(205, 205, 205),
    ao: flat(255, 255, 255),
    normalStrength: 1.0,
    tint: 0xdcccb6,
  });
}

/**
 * Builds the room object and its examine proxy.
 * Returns { lean, shim }: `lean` pivots on the bust's -x base edge (origin of the group), `shim` is the
 * small block under the raised edge. Both belong in the bookcase group; the caller positions them.
 */
export function buildLeaningBust(materials, bustGeo) {
  const lean = new THREE.Group();
  lean.name = 'leaning-bust';
  const bust = new THREE.Mesh(bustGeo, materials.carvedLimestone);
  bust.position.x = BASE_R; // pivot at the -x edge of the base
  lean.add(bust);
  lean.rotation.z = LEAN;

  const shimH = Math.sin(LEAN) * BASE_R * 2;
  const shim = new THREE.Mesh(new THREE.BoxGeometry(0.034, shimH * 0.96, 0.05), materials.darkWood);
  shim.position.set(BASE_R * 1.72, shimH * 0.48, 0);

  // --- examine proxy: upright, never in the scene ---
  const proxy = new THREE.Group();
  const upright = new THREE.Mesh(bustGeo, materials.carvedLimestone);
  proxy.add(upright);
  const etched = buildEtchedMaterial(materials.carvedLimestone.uniforms);
  const disc = new THREE.CircleGeometry(BASE_R, 64);
  disc.rotateX(Math.PI / 2); // faces down; the top of the lettering points to the bust's front (+z)
  const under = new THREE.Mesh(disc, etched);
  under.position.y = -0.0008;
  proxy.add(under);

  // A pick, flipped so it lies against the base, held by a strip of tape. Scaled to fit the 13 cm base.
  const taped = new THREE.Group();
  const pick = buildPick(materials);
  pick.scale.setScalar(0.74);
  pick.rotation.set(Math.PI, 0.16, 0);
  pick.position.set(0.0052, -0.0012, -0.031);
  taped.add(pick);
  const tapeMat = materials.parchment;
  const strip = (len, y, z, tilt) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.0125, 0.0011, len), tapeMat);
    m.position.set(0.012, y, z);
    m.rotation.set(tilt, 0.16, 0);
    taped.add(m);
  };
  const tz = -0.031;
  strip(0.011, -0.00585, tz, 0);
  const a = 0.17;
  strip(0.019, -0.00455, tz + 0.0145, -a);
  strip(0.019, -0.00455, tz - 0.0145, a);
  proxy.add(taped);

  let underSeen = false;
  let taken = false;
  const def = {
    name: 'Leaning bust',
    text: 'A mason\'s work, set down at a slant toward the fire. The face was never finished.',
    view: { yaw: 0.5, pitch: 0.28 },
    onUnderside(api) {
      if (!underSeen) {
        underSeen = true;
        announceClue(
          CLUE.bust,
          'Where the mason signed',
          'Cut into the underside of the leaning bust: "What opens one small lock will not open them all." '
          + 'A small brass pick is taped beside it.',
        );
      }
      if (taken) return;
      api.note('Something is taped beneath the base.');
      api.action('take-pick', 'Take pick', () => {
        if (!underSeen || taken) return;
        taken = true;
        giveItem(ITEM.pick);
        api.removeAction('take-pick');
        api.note('You peel the tape away. The pick is yours.');
        api.hide(taped);
        proxy.remove(taped);
      }, true);
    },
  };
  lean.userData.examine = def;
  Object.defineProperty(lean.userData, 'examineProxy', { value: proxy, enumerable: false });
  return { lean, shim };
}
