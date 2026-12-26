import * as THREE from 'three';

// ============================================================================
// 1. ERROR CAPTURE & DETERMINISTIC TEST HOOK SHELL (initialized before boot)
// ============================================================================

const webglErrors = [];
const consoleErrors = [];
const _origConsoleError = console.error.bind(console);

function pushError(arr, msg) {
  const s = typeof msg === 'string' ? msg : (msg && msg.message ? msg.message : String(msg));
  if (arr.length < 100) arr.push(s);
}

console.error = (...args) => {
  pushError(consoleErrors, args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '));
  _origConsoleError(...args);
};

window.addEventListener('error', (ev) => {
  pushError(consoleErrors, ev.message || ev.error || 'Unknown window error');
});

window.addEventListener('unhandledrejection', (ev) => {
  pushError(consoleErrors, ev.reason || 'Unhandled promise rejection');
});

const state = {
  ready: false,
  pmremEnabled: true,
  dentMode: 'reactive', // 'reactive' | 'flat'
  lightMode: 'both',    // 'both' | 'candle' | 'bullseye'
  lightAngle: -38 * Math.PI / 180,
  autoSweep: true,
  exposure: 1.08,
  fps: 0,
  decalCount: 0,
  lastHitText: '— (click any specimen)',
};

const api = {
  ready: false,
  fireVolley: () => [],
  fireAt: () => ({ hit: false }),
  setLightMode: () => {},
  setPMREM: () => {},
  setDentMode: () => {},
  setCameraPreset: () => {},
  setLightAngle: () => {},
  clearDents: () => {},
  getStats: () => ({
    webglErrors: webglErrors.slice(),
    consoleErrors: consoleErrors.slice(),
    fps: Math.round(state.fps * 10) / 10,
    decalCount: state.decalCount,
    pmremEnabled: state.pmremEnabled,
    dentMode: state.dentMode,
    lightMode: state.lightMode,
    specimensCount: 6,
    lightAngle: state.lightAngle,
  }),
};
window.__LAB__ = api;

// ============================================================================
// 2. DOM REFERENCES & HELPERS
// ============================================================================

const canvas = document.getElementById('viewport');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingStatus = document.getElementById('loading-status');
const reticleRing = document.getElementById('reticle-ring');

const ui = {
  panel: document.getElementById('control-panel'),
  btnCollapse: document.getElementById('btn-collapse'),
  pmremLabel: document.getElementById('pmrem-label'),
  btnPmremOn: document.getElementById('btn-pmrem-on'),
  btnPmremOff: document.getElementById('btn-pmrem-off'),
  dentLabel: document.getElementById('dent-label'),
  btnDentReactive: document.getElementById('btn-dent-reactive'),
  btnDentFlat: document.getElementById('btn-dent-flat'),
  lightLabel: document.getElementById('light-label'),
  btnLightBoth: document.getElementById('btn-light-both'),
  btnLightCandle: document.getElementById('btn-light-candle'),
  btnLightBullseye: document.getElementById('btn-light-bullseye'),
  angleVal: document.getElementById('angle-val'),
  sliderAngle: document.getElementById('slider-angle'),
  btnSweep: document.getElementById('btn-sweep'),
  exposureVal: document.getElementById('exposure-val'),
  sliderExposure: document.getElementById('slider-exposure'),
  btnVolley: document.getElementById('btn-volley'),
  btnClear: document.getElementById('btn-clear'),
  btnCamMetals: document.getElementById('btn-cam-metals'),
  btnCamStone: document.getElementById('btn-cam-stone'),
  btnCamOverview: document.getElementById('btn-cam-overview'),
  statFps: document.getElementById('stat-fps'),
  statDecals: document.getElementById('stat-decals'),
  statGlErr: document.getElementById('stat-glerr'),
  statJsErr: document.getElementById('stat-jserr'),
  statHit: document.getElementById('stat-hit'),
};

function setStatus(txt) {
  if (loadingStatus) loadingStatus.textContent = txt;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Deterministic Mulberry32 PRNG
function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable 2D value noise & fBM for procedural maps and bullet impact atlas
function makeValueNoise(seed, gridSize) {
  const rng = createRng(seed);
  const g = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  const sample = (x, y) => {
    const xi = ((Math.floor(x) % gridSize) + gridSize) % gridSize;
    const yi = ((Math.floor(y) % gridSize) + gridSize) % gridSize;
    const x1 = (xi + 1) % gridSize;
    const y1 = (yi + 1) % gridSize;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = g[yi * gridSize + xi];
    const b = g[yi * gridSize + x1];
    const c = g[y1 * gridSize + xi];
    const d = g[y1 * gridSize + x1];
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  };
  return sample;
}

function fbm2(x, y, noises, weights) {
  let sum = 0;
  let wSum = 0;
  for (let i = 0; i < noises.length; i++) {
    const f = 1 << i;
    sum += noises[i](x * f, y * f) * weights[i];
    wSum += weights[i];
  }
  return sum / wSum;
}

// ============================================================================
// 3. RENDERER, SCENE, CAMERA & ORBIT CONTROLLER
// ============================================================================

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  alpha: false,
});

if (!renderer.capabilities.isWebGL2) {
  pushError(webglErrors, 'WebGL2 context not available');
}

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = state.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

renderer.debug.checkShaderErrors = true;
renderer.debug.onShaderError = (gl, program, glVS, glFS) => {
  const progLog = gl.getProgramInfoLog(program) || '';
  const vsLog = gl.getShaderInfoLog(glVS) || '';
  const fsLog = gl.getShaderInfoLog(glFS) || '';
  const msg = `Shader compile/link error: ${progLog} | VS: ${vsLog} | FS: ${fsLog}`.trim();
  pushError(webglErrors, msg);
  _origConsoleError('[LAB WebGL Shader Error]', msg);
};

const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
const gl = renderer.getContext();
const hasHalfFloatRender = Boolean(
  gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090604);
scene.fog = new THREE.FogExp2(0x0b0704, 0.048);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 40);

const CAMERA_PRESETS = {
  overview: {
    target: new THREE.Vector3(0.22, 0.16, 0.00),
    theta: 0.0,
    phi: 1.33,
    radius: 2.38,
  },
  closeup_metals: {
    target: new THREE.Vector3(-0.56, 0.16, 0.04),
    theta: 0.42,
    phi: 1.36,
    radius: 0.94,
  },
  closeup_stone: {
    target: new THREE.Vector3(0.72, 0.16, 0.02),
    theta: -0.44,
    phi: 1.35,
    radius: 1.18,
  },
};

const orbit = {
  target: CAMERA_PRESETS.overview.target.clone(),
  goalTarget: CAMERA_PRESETS.overview.target.clone(),
  theta: CAMERA_PRESETS.overview.theta,
  goalTheta: CAMERA_PRESETS.overview.theta,
  phi: CAMERA_PRESETS.overview.phi,
  goalPhi: CAMERA_PRESETS.overview.phi,
  radius: CAMERA_PRESETS.overview.radius,
  goalRadius: CAMERA_PRESETS.overview.radius,
};

function applyOrbitToCamera(instant = false) {
  if (instant) {
    orbit.target.copy(orbit.goalTarget);
    orbit.theta = orbit.goalTheta;
    orbit.phi = orbit.goalPhi;
    orbit.radius = orbit.goalRadius;
  }
  const sinPhi = Math.sin(orbit.phi);
  camera.position.set(
    orbit.target.x + orbit.radius * sinPhi * Math.sin(orbit.theta),
    orbit.target.y + orbit.radius * Math.cos(orbit.phi),
    orbit.target.z + orbit.radius * sinPhi * Math.cos(orbit.theta),
  );
  camera.lookAt(orbit.target);
}
applyOrbitToCamera(true);

function setCameraPreset(name, instant = false) {
  const p = CAMERA_PRESETS[name] || CAMERA_PRESETS.overview;
  orbit.goalTarget.copy(p.target);
  orbit.goalTheta = p.theta;
  orbit.goalPhi = p.phi;
  orbit.goalRadius = p.radius;
  if (instant) applyOrbitToCamera(true);
}

// ============================================================================
// 4. TEXTURE LOADING WITH PROCEDURAL CANVAS FALLBACKS (ZERO 404s)
// ============================================================================

const TEX_BASE = '../../textures';
const REAL_MATERIALS = {
  diamond_stone_floor:     { rep: [4.2, 4.2], albedo: 'albedo/diamond_stone_floor.jpg', normal: 'normal/diamond_stone_floor_normal.png', roughness: 'roughness/diamond_stone_floor_roughness.png', ao: 'ao/diamond_stone_floor_ao.png' },
  baroque_fresco_wall:     { rep: [3.0, 2.0], albedo: 'albedo/baroque_fresco_wall.jpg', normal: 'normal/baroque_fresco_wall_normal.png', roughness: 'roughness/baroque_fresco_wall_roughness.png', ao: 'ao/baroque_fresco_wall_ao.png' },
  fresco_vault_ceiling:    { rep: [2.5, 2.5], albedo: 'albedo/fresco_vault_ceiling.jpg', normal: 'normal/fresco_vault_ceiling_normal.png', roughness: 'roughness/fresco_vault_ceiling_roughness.png', ao: 'ao/fresco_vault_ceiling_ao.png' },
  carved_limestone_ashlar: { rep: [1.0, 1.0], albedo: 'albedo/carved_limestone_ashlar.jpg', normal: 'normal/carved_limestone_ashlar_normal.png', roughness: 'roughness/carved_limestone_ashlar_roughness.png', ao: 'ao/carved_limestone_ashlar_ao.png' },
  patinated_antique_brass: { rep: [1.0, 1.0], albedo: 'albedo/patinated_antique_brass.jpg', normal: 'normal/patinated_antique_brass_normal.png', roughness: 'roughness/patinated_antique_brass_roughness.png', ao: 'ao/patinated_antique_brass_ao.png' },
  baroque_ormolu_texture:  { rep: [1.0, 1.0], albedo: 'albedo/baroque_ormolu_texture.jpg', normal: 'normal/baroque_ormolu_texture_normal.png', roughness: 'roughness/baroque_ormolu_texture_roughness.png', ao: 'ao/baroque_ormolu_texture_ao.png' },
  patinated_dark_bronze:   { rep: [1.0, 1.0], albedo: 'albedo/patinated_dark_bronze.jpg', normal: 'normal/patinated_dark_bronze_normal.png', roughness: 'roughness/patinated_dark_bronze_roughness.png', ao: 'ao/patinated_dark_bronze_ao.png' },
  dark_walnut_boiserie:    { rep: [1.0, 1.0], albedo: 'albedo/dark_walnut_boiserie.jpg', normal: 'normal/dark_walnut_boiserie_normal.png', roughness: 'roughness/dark_walnut_boiserie_roughness.png', ao: 'ao/dark_walnut_boiserie_ao.png' },
  champagne_velvet_fabric: { rep: [1.5, 1.5], albedo: 'albedo/champagne_velvet_fabric.jpg', normal: 'normal/champagne_velvet_fabric_normal.png', roughness: 'roughness/champagne_velvet_fabric_roughness.png', ao: 'ao/champagne_velvet_fabric_ao.png' },
  melted_beeswax_texture:  { rep: [1.0, 1.0], albedo: 'albedo/melted_beeswax_texture.jpg', normal: 'normal/melted_beeswax_texture_normal.png', roughness: 'roughness/melted_beeswax_texture_roughness.png', ao: 'ao/melted_beeswax_texture_ao.png' },
  vintage_damask_green:    { rep: [2.2, 1.2], albedo: 'albedo/vintage_damask_green.jpg', normal: 'normal/vintage_damask_green_normal.png', roughness: 'roughness/vintage_damask_green_roughness.png', ao: 'ao/vintage_damask_green_ao.png' },
  persian_rug_crimson:     { rep: [1.0, 1.0], albedo: 'albedo/persian_rug_crimson.jpg', normal: 'normal/persian_rug_crimson_normal.png', roughness: 'roughness/persian_rug_crimson_roughness.png', ao: 'ao/persian_rug_crimson_ao.png' },
};

function makeFallbackCanvas(kind, baseHex = '#6c5a44', altHex = '#4b3d2d') {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (kind === 'normal') {
    ctx.fillStyle = '#8080ff';
    ctx.fillRect(0, 0, size, size);
  } else if (kind === 'roughness') {
    ctx.fillStyle = '#888888';
    ctx.fillRect(0, 0, size, size);
  } else if (kind === 'ao') {
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(0, 0, size, size);
  } else {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, baseHex);
    grad.addColorStop(0.5, altHex);
    grad.addColorStop(1, baseHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return c;
}

function configureTexture(tex, isSRGB, rep = [1, 1]) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rep[0], rep[1]);
  tex.anisotropy = maxAniso;
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function loadImageWithFallback(url, fallbackCanvas, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const finish = (source) => {
      if (settled) return;
      settled = true;
      resolve(source);
    };
    const timer = setTimeout(() => finish(fallbackCanvas), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      finish(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish(fallbackCanvas);
    };
    img.src = url;
  });
}

let texManifestPromise = null;
function getTextureManifest() {
  if (!texManifestPromise) {
    texManifestPromise = fetch(`${TEX_BASE}/material_manifest.json`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return texManifestPromise;
}

async function loadPBRSet(key, overrideRep = null) {
  const def = REAL_MATERIALS[key];
  const rep = overrideRep || def.rep;
  const manifest = await getTextureManifest();
  const entry = manifest?.materials?.[key];
  const pathFor = (mapKey) => {
    const raw = entry?.[mapKey];
    return raw ? raw.replace(/^\.?\/?textures\//, '').replace(/^\//, '') : def[mapKey];
  };
  const fallbacks = {
    diamond_stone_floor: ['#5a534c', '#26221f'],
    baroque_fresco_wall: ['#8a7459', '#67533f'],
    fresco_vault_ceiling: ['#78634d', '#544232'],
    carved_limestone_ashlar: ['#b9a98e', '#948369'],
    patinated_antique_brass: ['#a7823d', '#5b4b2b'],
    baroque_ormolu_texture: ['#c89b44', '#6b4f21'],
    patinated_dark_bronze: ['#564839', '#312820'],
    dark_walnut_boiserie: ['#4a2d19', '#2b180d'],
    champagne_velvet_fabric: ['#c4b292', '#978365'],
    melted_beeswax_texture: ['#d2a75c', '#a97932'],
    vintage_damask_green: ['#324436', '#5e5534'],
    persian_rug_crimson: ['#5d1e1c', '#251c22'],
  };
  const [c1, c2] = fallbacks[key] || ['#7a6852', '#4c3e30'];
  const [albSrc, normSrc, roughSrc, aoSrc] = await Promise.all([
    loadImageWithFallback(`${TEX_BASE}/${pathFor('albedo')}`, makeFallbackCanvas('albedo', c1, c2)),
    loadImageWithFallback(`${TEX_BASE}/${pathFor('normal')}`, makeFallbackCanvas('normal')),
    loadImageWithFallback(`${TEX_BASE}/${pathFor('roughness')}`, makeFallbackCanvas('roughness')),
    loadImageWithFallback(`${TEX_BASE}/${pathFor('ao')}`, makeFallbackCanvas('ao')),
  ]);
  const makeTex = (src, srgb) => {
    const t = new THREE.Texture(src);
    return configureTexture(t, srgb, rep);
  };
  const out = {
    map: makeTex(albSrc, true),
    normalMap: makeTex(normSrc, false),
    roughnessMap: makeTex(roughSrc, false),
    aoMap: makeTex(aoSrc, false),
  };
  Object.defineProperties(out, {
    albSrc: { value: albSrc, enumerable: false },
    normSrc: { value: normSrc, enumerable: false },
    roughSrc: { value: roughSrc, enumerable: false },
  });
  return out;
}

function cloneSetWithRepeat(set, rx, ry) {
  const c = (tex, srgb) => {
    const t = new THREE.Texture(tex.image);
    return configureTexture(t, srgb, [rx, ry]);
  };
  return {
    map: c(set.map, true),
    normalMap: c(set.normalMap, false),
    roughnessMap: c(set.roughnessMap, false),
    aoMap: c(set.aoMap, false),
  };
}

// ============================================================================
// 5. PROCEDURAL SPECIALIZED MATERIAL MAPS (ORMOLU, BLUED STEEL, WROUGHT IRON, WAX)
// ============================================================================

function imageToCanvas(src, size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0, size, size);
  return c;
}

function deriveOrmoluMaps(brassSrc, ormoluSrc) {
  const size = 512;
  const bC = imageToCanvas(brassSrc, size);
  const oC = imageToCanvas(ormoluSrc, size);
  const bData = bC.getContext('2d').getImageData(0, 0, size, size).data;
  const oData = oC.getContext('2d').getImageData(0, 0, size, size).data;

  const albC = document.createElement('canvas');
  const metC = document.createElement('canvas');
  const rghC = document.createElement('canvas');
  albC.width = albC.height = metC.width = metC.height = rghC.width = rghC.height = size;
  const aCtx = albC.getContext('2d');
  const mCtx = metC.getContext('2d');
  const rCtx = rghC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const n1 = makeValueNoise(101, 16);
  const n2 = makeValueNoise(202, 32);

  for (let y = 0; y < size; y++) {
    const brush = 0.5 + 0.5 * Math.sin(y * 0.9 + n2(0, y * 0.08) * 6.0) * 0.35 + (n1(y * 0.03, y * 0.17) - 0.5) * 0.35;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const lumB = (0.299 * bData[i] + 0.587 * bData[i + 1] + 0.114 * bData[i + 2]) / 255;
      const lumO = (0.299 * oData[i] + 0.587 * oData[i + 1] + 0.114 * oData[i + 2]) / 255;
      // Blend tarnished patina bands with gleaming raw ormolu ridges
      const streak = n1(x * 0.025, y * 0.025) * 0.6 + n2(x * 0.08, y * 0.08) * 0.4;
      const edgeMask = smoothstep(0.18, 0.02, Math.min(x / size, 1 - x / size, y / size, 1 - y / size));
      const patina = clamp((0.52 - lumO * 0.55 - lumB * 0.35) * 2.1 + (streak - 0.5) * 0.85 - edgeMask * 0.85, 0, 1);

      // Bare gold vs dark oxidized verdigris-umber
      const rawR = 236 + (brush - 0.5) * 18;
      const rawG = 186 + (brush - 0.5) * 16;
      const rawB = 92 + (brush - 0.5) * 12;

      const oxR = 54 + streak * 18;
      const oxG = 60 + streak * 24;
      const oxB = 46 + streak * 14;

      const r = lerp(rawR, oxR, patina);
      const g = lerp(rawG, oxG, patina);
      const b = lerp(rawB, oxB, patina);

      aImg.data[i] = clamp(r, 0, 255);
      aImg.data[i + 1] = clamp(g, 0, 255);
      aImg.data[i + 2] = clamp(b, 0, 255);
      aImg.data[i + 3] = 255;

      // Per-pixel metalness: oxidized patina drops toward dielectric!
      const metal = clamp(lerp(1.0, 0.12, smoothstep(0.32, 0.88, patina)), 0, 1) * 255;
      mImg.data[i] = mImg.data[i + 1] = mImg.data[i + 2] = metal;
      mImg.data[i + 3] = 255;

      // Per-pixel brushed roughness: raw brass 0.13..0.24, patina 0.65..0.85
      const rough = clamp(lerp(0.14 + brush * 0.10, 0.66 + streak * 0.19, patina), 0.1, 0.92) * 255;
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rough;
      rImg.data[i + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albC), true),
    metalnessMap: configureTexture(new THREE.CanvasTexture(metC), false),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rghC), false),
  };
}

function buildNormalFromHeight(heightField, size, strength) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const hAt = (x, y) => heightField[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * inv;
      const ny = dy * inv;
      const nz = inv;
      const i = (y * size + x) * 4;
      img.data[i] = clamp((nx * 0.5 + 0.5) * 255, 0, 255);
      img.data[i + 1] = clamp((ny * 0.5 + 0.5) * 255, 0, 255);
      img.data[i + 2] = clamp((nz * 0.5 + 0.5) * 255, 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(new THREE.CanvasTexture(c), false);
}

function createBluedSteelMaps() {
  const size = 512;
  const albC = document.createElement('canvas');
  const metC = document.createElement('canvas');
  const rghC = document.createElement('canvas');
  albC.width = albC.height = metC.width = metC.height = rghC.width = rghC.height = size;
  const aCtx = albC.getContext('2d');
  const mCtx = metC.getContext('2d');
  const rCtx = rghC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const h = new Float32Array(size * size);

  const n1 = makeValueNoise(311, 16);
  const n2 = makeValueNoise(419, 32);
  const n3 = makeValueNoise(521, 64);

  for (let y = 0; y < size; y++) {
    const brushLine = (n3(0.5, y * 0.65) - 0.5) * 0.5 + Math.sin(y * 1.4) * 0.08;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const micro = n3(x * 0.04, y * 0.95) * 0.55 + n2(x * 0.14, y * 0.35) * 0.25 + brushLine * 0.35;
      const oilPatch = n1(x * 0.03, y * 0.03) * 0.65 + n2(x * 0.07, y * 0.07) * 0.35;
      const edgeWear = smoothstep(0.11, 0.015, Math.min(x / size, 1 - x / size, y / size, 1 - y / size));
      const scratch = Math.pow(clamp(1 - Math.abs(Math.sin((x * 0.02 + y * 0.011 + n1(x * 0.05, y * 0.05) * 2.0) * 9.0)), 0, 1), 24);
      const brightWear = clamp(edgeWear * 0.85 + scratch * 0.45, 0, 1);

      // Authentic midnight hot-salt blued gun-metal steel with bright rubbed edges
      const r = lerp(34 + oilPatch * 14 + micro * 12, 168, brightWear);
      const g = lerp(42 + oilPatch * 14 + micro * 14, 178, brightWear);
      const b = lerp(70 + oilPatch * 22 + micro * 20, 202, brightWear);
      aImg.data[i] = clamp(r, 0, 255);
      aImg.data[i + 1] = clamp(g, 0, 255);
      aImg.data[i + 2] = clamp(b, 0, 255);
      aImg.data[i + 3] = 255;

      const metal = clamp(lerp(0.88 + oilPatch * 0.10, 1.0, brightWear), 0, 1) * 255;
      mImg.data[i] = mImg.data[i + 1] = mImg.data[i + 2] = metal;
      mImg.data[i + 3] = 255;

      const rough = clamp(lerp(0.16 + oilPatch * 0.16 + Math.abs(micro) * 0.08, 0.11, brightWear), 0.10, 0.40) * 255;
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rough;
      rImg.data[i + 3] = 255;

      h[y * size + x] = clamp(0.5 + micro * 0.18 - scratch * 0.35, 0, 1);
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  return {
    map: configureTexture(new THREE.CanvasTexture(albC), true),
    metalnessMap: configureTexture(new THREE.CanvasTexture(metC), false),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rghC), false),
    normalMap: buildNormalFromHeight(h, size, 2.2),
  };
}

function createWroughtIronMaps() {
  const size = 512;
  const rng = createRng(777);
  // Hammered dimple Voronoi centers (tileable, fine hand-forged scale)
  const cells = [];
  for (let i = 0; i < 190; i++) {
    cells.push({ x: rng(), y: rng(), r: 0.042 + rng() * 0.032, d: 0.45 + rng() * 0.45 });
  }
  const n1 = makeValueNoise(809, 24);
  const n2 = makeValueNoise(911, 48);

  const albC = document.createElement('canvas');
  const metC = document.createElement('canvas');
  const rghC = document.createElement('canvas');
  albC.width = albC.height = metC.width = metC.height = rghC.width = rghC.height = size;
  const aCtx = albC.getContext('2d');
  const mCtx = metC.getContext('2d');
  const rCtx = rghC.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const h = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let d1 = 99;
      let d2 = 99;
      let pitDepth = 1;
      for (let k = 0; k < cells.length; k++) {
        let dx = Math.abs(u - cells[k].x);
        let dy = Math.abs(v - cells[k].y);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const dist = Math.sqrt(dx * dx + dy * dy) / cells[k].r;
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
          pitDepth = cells[k].d;
        } else if (dist < d2) {
          d2 = dist;
        }
      }
      const ridge = smoothstep(0.0, 0.35, d2 - d1);
      const peen = clamp((1 - ridge) * 0.68 + smoothstep(0.2, 1.0, d1) * 0.48 * pitDepth, 0, 1);
      const grain = fbm2(u * 20, v * 20, [n1, n2], [0.65, 0.35]);
      const height = clamp(peen * 0.78 + grain * 0.22, 0, 1);
      h[y * size + x] = height;

      const edgeWear = smoothstep(0.14, 0.018, Math.min(u, 1 - u, v, 1 - v));
      const crest = clamp(smoothstep(0.60, 0.94, height) * 0.68 + edgeWear * 0.92, 0, 1);

      const i = (y * size + x) * 4;
      const r = lerp(42 + grain * 18, 162, crest);
      const g = lerp(40 + grain * 17, 160, crest);
      const b = lerp(42 + grain * 16, 164, crest);
      aImg.data[i] = clamp(r, 0, 255);
      aImg.data[i + 1] = clamp(g, 0, 255);
      aImg.data[i + 2] = clamp(b, 0, 255);
      aImg.data[i + 3] = 255;

      const metal = clamp(lerp(0.62, 1.0, crest) + grain * 0.14, 0, 1) * 255;
      mImg.data[i] = mImg.data[i + 1] = mImg.data[i + 2] = metal;
      mImg.data[i + 3] = 255;

      const rough = clamp(lerp(0.76, 0.23, crest) - grain * 0.08, 0.18, 0.88) * 255;
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rough;
      rImg.data[i + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  return {
    map: configureTexture(new THREE.CanvasTexture(albC), true),
    metalnessMap: configureTexture(new THREE.CanvasTexture(metC), false),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rghC), false),
    normalMap: buildNormalFromHeight(h, size, 6.2),
  };
}

function createWaxEmissiveGradient() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, '#ffae42');
  g.addColorStop(0.18, '#e87a1c');
  g.addColorStop(0.45, '#7a2f08');
  g.addColorStop(0.78, '#1e0a02');
  g.addColorStop(1.0, '#050200');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 256);
  return configureTexture(new THREE.CanvasTexture(c), true);
}

function createPlaqueTexture(numeral, title, subtitle) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, 128);
  bg.addColorStop(0, '#9e783a');
  bg.addColorStop(0.5, '#c49a52');
  bg.addColorStop(1, '#7a5926');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);

  // Inner engraved border
  ctx.strokeStyle = 'rgba(30, 18, 6, 0.72)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.strokeStyle = 'rgba(255, 232, 178, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(16, 16, 480, 96);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#241506';
  ctx.font = '600 30px Georgia, serif';
  ctx.fillText(`${numeral} · ${title}`, 256, 52);
  ctx.fillStyle = '#3b240c';
  ctx.font = '500 18px Inter, system-ui, sans-serif';
  ctx.fillText(subtitle.toUpperCase(), 256, 88);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

// ============================================================================
// 6. BEVELED & LATHE HERO GEOMETRY BUILDERS (NO SHARP UN-BEVELED BOXES!)
// ============================================================================

function createBeveledPlateGeometry(width, height, depth, cornerRadius = 0.018, bevelSize = 0.010, bevelThickness = 0.009, bevelSegments = 5) {
  const hw = width * 0.5 - bevelSize;
  const hh = height * 0.5 - bevelSize;
  const r = Math.min(cornerRadius, hw * 0.4, hh * 0.4);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 14,
  });
  geo.center();

  // Clean planar normalized UVs for crisp textures & zero stretching across bevels
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  const fullW = width;
  const fullH = height;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const nz = Math.abs(nrm.getZ(i));
    if (nz >= nx && nz >= ny) {
      uv[i * 2] = px / fullW + 0.5;
      uv[i * 2 + 1] = py / fullH + 0.5;
    } else if (nx >= ny) {
      uv[i * 2] = pz / fullW + 0.5;
      uv[i * 2 + 1] = py / fullH + 0.5;
    } else {
      uv[i * 2] = px / fullW + 0.5;
      uv[i * 2 + 1] = pz / fullH + 0.5;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('uv2', new THREE.BufferAttribute(uv.slice(), 2));
  geo.computeVertexNormals();
  return geo;
}

function createTurnedCylinderGeometry(profilePts, segments = 64) {
  const pts = profilePts.map(([r, y]) => new THREE.Vector2(Math.max(0.0008, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  // Copy UV for aoMap support
  geo.setAttribute('uv2', new THREE.BufferAttribute(geo.attributes.uv.array.slice(), 2));
  return geo;
}

function buildRadiusSampler(profilePts) {
  const sorted = profilePts.slice().sort((a, b) => a[1] - b[1]);
  return (y) => {
    if (y <= sorted[0][1]) return sorted[0][0];
    for (let i = 1; i < sorted.length; i++) {
      if (y <= sorted[i][1]) {
        const [r0, y0] = sorted[i - 1];
        const [r1, y1] = sorted[i];
        const t = (y - y0) / Math.max(1e-5, y1 - y0);
        return lerp(r0, r1, t);
      }
    }
    return sorted[sorted.length - 1][0];
  };
}

// ============================================================================
// 7. PROCEDURAL 1024×1024 (4×512×512) BULLET IMPACT ATLAS (DATA TEXTURES)
// ============================================================================

function generateImpactAtlas() {
  const Q = 512;
  const FULL = Q * 2;
  const nhData = new Uint8Array(FULL * FULL * 4);
  const mkData = new Uint8Array(FULL * FULL * 4);

  const classes = [
    { name: 'metal_dent',    qx: 0, qy: 0, seed: 1001 },
    { name: 'stone_crater',  qx: 1, qy: 0, seed: 2002 },
    { name: 'wood_splinter', qx: 0, qy: 1, seed: 3003 },
    { name: 'wax_gouge',     qx: 1, qy: 1, seed: 4004 },
  ];

  const heightBuf = new Float32Array(Q * Q);
  const coreBuf = new Float32Array(Q * Q);
  const burrBuf = new Float32Array(Q * Q);
  const sootBuf = new Float32Array(Q * Q);
  const alphaBuf = new Float32Array(Q * Q);

  for (const cls of classes) {
    const nLo = makeValueNoise(cls.seed, 10);
    const nMid = makeValueNoise(cls.seed + 17, 24);
    const nHi = makeValueNoise(cls.seed + 53, 56);
    const rng = createRng(cls.seed + 99);

    // Random angular harmonic lobes for authentic irregular fracture/burr petals
    const harms = [];
    for (let k = 0; k < 6; k++) {
      harms.push({ freq: 3 + k * 2, phase: rng() * Math.PI * 2, amp: (0.045 - k * 0.005) });
    }

    for (let y = 0; y < Q; y++) {
      const py = (y + 0.5) / Q * 2 - 1; // [-1, 1]
      for (let x = 0; x < Q; x++) {
        const px = (x + 0.5) / Q * 2 - 1;
        const idx = y * Q + x;
        const r = Math.sqrt(px * px + py * py);
        const theta = Math.atan2(py, px);

        let angularWobble = 0;
        for (const h of harms) {
          angularWobble += Math.sin(theta * h.freq + h.phase) * h.amp;
        }
        const n1 = nLo(px * 3.5 + 10, py * 3.5 + 10);
        const n2 = nMid(px * 7.2 + 20, py * 7.2 + 20);
        const n3 = nHi(px * 15.0 + 30, py * 15.0 + 30);
        const grain = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;

        let H = 0.5;
        let core = 0;
        let burr = 0;
        let soot = 0;
        let alpha = 0;

        if (cls.name === 'metal_dent') {
          const rMod = r + angularWobble * 0.42 + (n2 - 0.5) * 0.085 + (n3 - 0.5) * 0.03;
          // Deep smooth cupped parabolic dent inside 0..0.34
          const pit = 1 - smoothstep(0.0, 0.35, rMod);
          const pitShape = Math.pow(pit, 1.32);
          // Organic uneven displaced metal burr lip centered at r ≈ 0.38
          const lipVar = clamp(0.76 + 0.24 * Math.sin(theta * 3.0 + n1 * 6.5) + (n2 - 0.5) * 0.58 + (n3 - 0.5) * 0.28, 0.35, 1.28);
          const rim = Math.exp(-Math.pow((rMod - 0.38) / 0.088, 2)) * lipVar;
          // Subtle radial stress ripple outside
          const ripple = Math.exp(-Math.pow((rMod - 0.53) / 0.06, 2)) * (0.20 + 0.65 * n2);
          H = 0.5 - pitShape * 0.49 + rim * 0.42 + ripple * 0.05 + (n3 - 0.5) * 0.028;
          core = clamp(smoothstep(0.43, 0.14, rMod), 0, 1);
          burr = clamp(rim * 1.1, 0, 1);
          soot = clamp(Math.exp(-Math.pow((rMod - 0.50) / 0.24, 2)) * (0.45 + 0.55 * grain) * smoothstep(0.18, 0.44, rMod), 0, 1);
          alpha = clamp(Math.max(smoothstep(0.95, 0.34, rMod), core, burr), 0, 1);
        } else if (cls.name === 'stone_crater') {
          const rMod = r + angularWobble * 1.15 + (n2 - 0.5) * 0.14;
          // Branching jagged radial masonry cracks
          const crackWave = Math.abs(Math.sin(theta * 5.0 + n1 * 3.8 + angularWobble * 4.0));
          const crackWave2 = Math.abs(Math.sin(theta * 7.0 - n2 * 3.2));
          const crackMask = (smoothstep(0.10, 0.01, crackWave) + smoothstep(0.08, 0.008, crackWave2) * 0.7) * smoothstep(0.88, 0.20, r);
          // Stepped chipped crater
          const pit = 1 - smoothstep(0.0, 0.42, rMod);
          const stepped = Math.floor(pit * 4.5 + n2 * 0.8) / 4.5;
          const chipRim = Math.exp(-Math.pow((rMod - 0.44) / 0.09, 2)) * (0.35 + 0.65 * n3);
          H = 0.5 - (pit * 0.65 + stepped * 0.35) * 0.48 + chipRim * 0.26 - crackMask * 0.24 + (n3 - 0.5) * 0.05;
          core = clamp(smoothstep(0.46, 0.16, rMod) * (0.8 + 0.2 * n3) + crackMask * 0.45, 0, 1);
          burr = clamp(chipRim * 0.9, 0, 1);
          soot = clamp(Math.exp(-Math.pow((rMod - 0.52) / 0.27, 2)) * (0.4 + 0.6 * grain), 0, 1);
          alpha = clamp(Math.max(smoothstep(0.96, 0.35, rMod), crackMask * 0.85), 0, 1);
        } else if (cls.name === 'wood_splinter') {
          // Strongly anisotropic horizontal grain-aligned splinter tear
          const gx = px * 0.68;
          const gy = py * 1.38;
          const rEll = Math.sqrt(gx * gx + gy * gy) + angularWobble * 0.75 + (nMid(px * 4 + 8, py * 18 + 8) - 0.5) * 0.18;
          const fiberStreak = nHi(px * 2.5 + 12, py * 28.0 + 12);
          const splinters = smoothstep(0.35, 0.85, fiberStreak) * smoothstep(0.82, 0.22, rEll);
          const pit = 1 - smoothstep(0.0, 0.36, rEll);
          const liftedVarnish = Math.exp(-Math.pow((rEll - 0.43) / 0.10, 2)) * (0.4 + 0.6 * fiberStreak);
          H = 0.5 - pit * 0.46 + liftedVarnish * 0.34 - splinters * 0.09 + (fiberStreak - 0.5) * 0.06;
          core = clamp(smoothstep(0.44, 0.12, rEll) + splinters * 0.35, 0, 1);
          burr = clamp(liftedVarnish * 1.1, 0, 1);
          soot = clamp(Math.exp(-Math.pow((rEll - 0.48) / 0.25, 2)) * (0.35 + 0.65 * grain), 0, 1);
          alpha = clamp(Math.max(smoothstep(0.95, 0.32, rEll), splinters * 0.9), 0, 1);
        } else {
          // wax_gouge: soft deep scoop + thick rounded rolled melted rim
          const rMod = r + angularWobble * 0.65 + (n1 - 0.5) * 0.09;
          const pit = 1 - smoothstep(0.0, 0.37, rMod);
          const smoothPit = pit * pit * (3 - 2 * pit);
          const slumpLip = Math.exp(-Math.pow((rMod - 0.42) / 0.125, 2)) * (0.8 + 0.2 * n2);
          const ripple = Math.sin(rMod * 22.0 + n1 * 2.5) * 0.025 * smoothstep(0.80, 0.25, rMod);
          H = 0.5 - smoothPit * 0.46 + slumpLip * 0.44 + ripple;
          core = clamp(smoothstep(0.45, 0.14, rMod), 0, 1);
          burr = clamp(slumpLip * 1.25, 0, 1);
          soot = clamp(Math.exp(-Math.pow((rMod - 0.38) / 0.14, 2)) * 0.35 * (0.5 + 0.5 * grain), 0, 1);
          alpha = clamp(smoothstep(0.94, 0.28, rMod), 0, 1);
        }

        // Feather strictly at quadrant perimeter so atlas never bleeds
        const edgeFade = smoothstep(0.98, 0.72, Math.max(Math.abs(px), Math.abs(py)));
        heightBuf[idx] = clamp(H, 0, 1);
        coreBuf[idx] = core * edgeFade;
        burrBuf[idx] = burr * edgeFade;
        sootBuf[idx] = soot * edgeFade;
        alphaBuf[idx] = alpha * edgeFade;
      }
    }

    // Write Sobel normal + height + alpha and mask channels into 1024x1024 atlas
    const nStrength = cls.name === 'metal_dent' ? 11.5 : cls.name === 'stone_crater' ? 12.0 : cls.name === 'wood_splinter' ? 9.5 : 8.5;
    const ox = cls.qx * Q;
    const oy = cls.qy * Q;
    const hAt = (x, y) => heightBuf[clamp(y, 0, Q - 1) * Q + clamp(x, 0, Q - 1)];

    for (let y = 0; y < Q; y++) {
      for (let x = 0; x < Q; x++) {
        const idx = y * Q + x;
        const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * nStrength;
        const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * nStrength;
        const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        const nx = -dx * inv;
        const ny = -dy * inv; // matches tangent B = cross(N, T) orientation cleanly

        const ai = ((oy + y) * FULL + (ox + x)) * 4;
        nhData[ai] = clamp((nx * 0.5 + 0.5) * 255, 0, 255);
        nhData[ai + 1] = clamp((ny * 0.5 + 0.5) * 255, 0, 255);
        nhData[ai + 2] = clamp(heightBuf[idx] * 255, 0, 255);
        nhData[ai + 3] = clamp(alphaBuf[idx] * 255, 0, 255);

        mkData[ai] = clamp(coreBuf[idx] * 255, 0, 255);
        mkData[ai + 1] = clamp(burrBuf[idx] * 255, 0, 255);
        mkData[ai + 2] = clamp(sootBuf[idx] * 255, 0, 255);
        mkData[ai + 3] = 255;
      }
    }
  }

  const nhTex = new THREE.DataTexture(nhData, FULL, FULL, THREE.RGBAFormat);
  nhTex.colorSpace = THREE.NoColorSpace;
  nhTex.wrapS = nhTex.wrapT = THREE.ClampToEdgeWrapping;
  nhTex.minFilter = THREE.LinearMipmapLinearFilter;
  nhTex.magFilter = THREE.LinearFilter;
  nhTex.generateMipmaps = true;
  nhTex.anisotropy = maxAniso;
  nhTex.needsUpdate = true;

  const mkTex = new THREE.DataTexture(mkData, FULL, FULL, THREE.RGBAFormat);
  mkTex.colorSpace = THREE.NoColorSpace;
  mkTex.wrapS = mkTex.wrapT = THREE.ClampToEdgeWrapping;
  mkTex.minFilter = THREE.LinearMipmapLinearFilter;
  mkTex.magFilter = THREE.LinearFilter;
  mkTex.generateMipmaps = true;
  mkTex.anisotropy = maxAniso;
  mkTex.needsUpdate = true;

  return { nhTex, mkTex };
}

// ============================================================================
// 8. CUSTOM GLSL3 BULLET-DENT SHADER (4-STEP POM + RNM + PBR + COOLING GLOW)
// ============================================================================

const DECAL_VS = /* glsl */ `
  in vec3 aTangent;
  in vec3 aBitangent;
  in float aEdgeFade;

  out vec2 vUv;
  out vec3 vWorldPos;
  out vec3 vWorldN;
  out vec3 vWorldT;
  out vec3 vWorldB;
  out float vEdgeFade;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldN = normalize(normal);
    vWorldT = normalize(aTangent);
    vWorldB = normalize(aBitangent);
    vEdgeFade = aEdgeFade;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const DECAL_FS = /* glsl */ `
  precision highp float;
  precision highp int;

  in vec2 vUv;
  in vec3 vWorldPos;
  in vec3 vWorldN;
  in vec3 vWorldT;
  in vec3 vWorldB;
  in float vEdgeFade;

  uniform sampler2D uImpactNH;
  uniform sampler2D uImpactMasks;
  uniform samplerCube uEnvCube;
  uniform float uEnvMaxMip;
  uniform float uEnvIntensity;

  uniform vec2 uAtlasOffset;
  uniform int uMatClass;       // 0=brass, 1=steel, 2=iron, 3=stone, 4=wood, 5=wax, 6=fabric
  uniform float uAge;
  uniform float uGrazing;      // 0=direct, 1=steep ricochet streak
  uniform float uReactive;     // 1=POM+PBR reactive, 0=flat sticker comparison
  uniform float uPmremEnabled; // 1=on, 0=off
  uniform float uExposure;
  uniform float uParallaxDepth;

  // Live scene lights
  uniform vec3 uCandlePos;
  uniform vec3 uCandleColor;
  uniform float uCandleIntensity;

  uniform vec3 uSpotPos;
  uniform vec3 uSpotDir;
  uniform vec3 uSpotColor;
  uniform float uSpotIntensity;
  uniform float uSpotCosInner;
  uniform float uSpotCosOuter;

  uniform vec3 uMoonDir;       // direction TOWARD moon
  uniform vec3 uMoonColor;
  uniform float uMoonIntensity;

  out vec4 fragColor;

  const float PI = 3.14159265359;

  // Quadrant-safe atlas sampling (half-texel inset prevents bleed across 512x512 tiles)
  vec2 atlasUV(vec2 localUv) {
    vec2 clamped = clamp(localUv, vec2(0.004), vec2(0.996));
    return uAtlasOffset + clamped * 0.5;
  }

  float sampleHeight(vec2 localUv) {
    return texture(uImpactNH, atlasUV(localUv)).b;
  }

  // Reoriented Normal Mapping (Barre-Brisebois & Hill)
  vec3 blendRNM(vec3 nBase, vec3 nDetail) {
    vec3 t = nBase + vec3(0.0, 0.0, 1.0);
    vec3 u = nDetail * vec3(-1.0, -1.0, 1.0);
    return normalize(t * dot(t, u) - u * t.z);
  }

  // Cook-Torrance GGX + Multi-Scatter energy compensation (Turquin approximation)
  float D_GGX(float NdotH, float roughness) {
    float a = max(roughness * roughness, 0.0025);
    float a2 = a * a;
    float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
    return a2 / max(PI * d * d, 1e-6);
  }

  float G_SmithSchlick(float NdotV, float NdotL, float roughness) {
    float r = roughness + 1.0;
    float k = (r * r) * 0.125;
    float gv = NdotV / max(NdotV * (1.0 - k) + k, 1e-5);
    float gl = NdotL / max(NdotL * (1.0 - k) + k, 1e-5);
    return gv * gl;
  }

  vec3 F_Schlick(float cosTheta, vec3 F0) {
    float f = pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
    return F0 + (1.0 - F0) * f;
  }

  vec3 F_SchlickRoughness(float cosTheta, vec3 F0, float roughness) {
    float f = pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
    return F0 + (max(vec3(1.0 - roughness), F0) - F0) * f;
  }

  vec3 evalDirectBRDF(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float metalness, float roughness, float sssAmount) {
    float NdotL = dot(N, L);
    float NdotV = max(dot(N, V), 0.001);
    vec3 F0 = mix(vec3(0.04), albedo, metalness);
    vec3 outCol = vec3(0.0);

    if (NdotL > 0.0) {
      vec3 H = normalize(V + L);
      float NdotH = max(dot(N, H), 0.0);
      float VdotH = max(dot(V, H), 0.0);
      float D = D_GGX(NdotH, roughness);
      float G = G_SmithSchlick(NdotV, NdotL, roughness);
      vec3 F = F_Schlick(VdotH, F0);
      vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 1e-4);
      // Simple multi-scatter energy boost for rough metals
      float ms = metalness * roughness * roughness * 0.42;
      spec *= (1.0 + ms * F0);
      vec3 kD = (vec3(1.0) - F) * (1.0 - metalness);
      vec3 diff = kD * albedo / PI;
      outCol += (diff + spec) * radiance * NdotL;
    }

    // Wrap + backlit warm subsurface scatter for beeswax gouge
    if (sssAmount > 0.0) {
      float wrap = max((NdotL + 0.55) / 1.55, 0.0);
      float back = pow(clamp(dot(V, -normalize(L + N * 0.4)), 0.0, 1.0), 2.8);
      outCol += vec3(1.0, 0.44, 0.11) * radiance * (wrap * 0.28 + back * 0.65) * sssAmount;
    }
    return outCol;
  }

  // 3-step grazing tangent-space POM self-shadowing
  float pomShadow(vec2 uvStart, float hStart, vec3 L_ts, float depthScale) {
    if (L_ts.z <= 0.02) return 0.25;
    vec2 dir = (L_ts.xy / max(L_ts.z, 0.22)) * depthScale;
    float occ = 0.0;
    for (int i = 1; i <= 3; i++) {
      float t = float(i) / 3.0;
      vec2 suv = uvStart + dir * t;
      float hRay = hStart + t * 0.26;
      float hSurf = sampleHeight(suv);
      occ = max(occ, clamp((hSurf - hRay) * 4.5, 0.0, 1.0));
    }
    return 1.0 - occ * 0.78;
  }

  // AgX tone mapping (matches Three.js r170 curve closely) + sRGB output
  vec3 labAgxContrastApprox(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return + 15.5 * x4 * x2
           - 40.14 * x4 * x
           + 31.96 * x4
           - 6.868 * x2 * x
           + 0.4298 * x2
           + 0.1191 * x
           - 0.00232;
  }

  vec3 labApplyAgX(vec3 color) {
    const mat3 AgXInset = mat3(
      0.842479062253094, 0.0423282422610123, 0.0423756549057051,
      0.0784335999999992, 0.878468636469772, 0.0784336,
      0.0792237451477643, 0.0791661274605434, 0.879142973793104
    );
    const mat3 AgXOutset = mat3(
      1.19687900512017, -0.0528968517574562, -0.0529716355144438,
      -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
      -0.0990297440797205, -0.0989611768448433, 1.15107367264116
    );
    vec3 c = max(color * uExposure, vec3(0.0));
    c = AgXInset * c;
    c = max(c, 1e-10);
    c = log2(c);
    c = (c - (-12.47393)) / (4.026069 - (-12.47393));
    c = clamp(c, 0.0, 1.0);
    c = labAgxContrastApprox(c);
    c = AgXOutset * c;
    c = pow(max(vec3(0.0), c), vec3(2.2));
    return clamp(c, 0.0, 1.0);
  }

  vec3 labLinearToSRGB(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  void main() {
    vec3 T = normalize(vWorldT);
    vec3 B = normalize(vWorldB);
    vec3 Ng = normalize(vWorldN);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 V_ts = vec3(dot(V, T), dot(V, B), dot(V, Ng));

    // Slightly offset graze streak UV so exit pile-up burr sits near +U tip
    vec2 baseUv = vUv;
    float edgeFade = clamp(vEdgeFade, 0.0, 1.0);

    // ------------------------------------------------------------
    // COMPARISON MODE: Flat unreactive matte sticker
    // ------------------------------------------------------------
    if (uReactive < 0.5) {
      vec4 nhFlat = texture(uImpactNH, atlasUV(baseUv));
      vec4 mkFlat = texture(uImpactMasks, atlasUV(baseUv));
      float flatAlpha = nhFlat.a * edgeFade;
      if (flatAlpha < 0.02) discard;
      vec3 stickerCol = mix(vec3(0.09, 0.085, 0.08), vec3(0.02, 0.018, 0.017), mkFlat.r);
      stickerCol = mix(stickerCol, vec3(0.05, 0.046, 0.042), mkFlat.b * 0.6);
      float ndl = max(dot(Ng, normalize(uCandlePos - vWorldPos)), 0.0) * 0.45 + 0.14;
      vec3 outFlat = labLinearToSRGB(labApplyAgX(stickerCol * ndl));
      fragColor = vec4(outFlat, clamp(flatAlpha * 0.92, 0.0, 0.94));
      return;
    }

    // ------------------------------------------------------------
    // STAGE 1: 4-Step Tangent-Space POM + 1 secant refinement
    // ------------------------------------------------------------
    float depthScale = uParallaxDepth;
    vec2 maxOffset = -(V_ts.xy / max(abs(V_ts.z), 0.28)) * depthScale;
    // Aspect-correct slightly on grazing ricochet streaks so depth stays grounded
    maxOffset.x *= mix(1.0, 0.45, uGrazing);

    const float numSteps = 4.0;
    float stepSize = 1.0 / numSteps;
    float layerH = 1.0;
    float prevLayerH = 1.0;
    vec2 currUv = baseUv - maxOffset * 0.42; // center flush plane around H=0.5
    vec2 prevUv = currUv;
    vec2 deltaUv = maxOffset / numSteps;

    float hSample = sampleHeight(currUv);
    float prevH = hSample;

    for (int i = 0; i < 4; i++) {
      if (hSample >= layerH) break;
      prevUv = currUv;
      prevH = hSample;
      prevLayerH = layerH;
      currUv += deltaUv;
      layerH -= stepSize;
      hSample = sampleHeight(currUv);
    }

    // Secant interpolation refinement
    float afterDiff = hSample - layerH;
    float beforeDiff = prevH - prevLayerH;
    float weight = afterDiff / max(afterDiff - beforeDiff, 0.0001);
    vec2 pomUv = mix(currUv, prevUv, clamp(weight, 0.0, 1.0));

    vec4 nh = texture(uImpactNH, atlasUV(pomUv));
    vec4 mk = texture(uImpactMasks, atlasUV(pomUv));
    float alpha = nh.a * edgeFade;
    if (alpha < 0.025) discard;

    float craterH = nh.b;
    float coreMask = mk.r;
    float burrMask = mk.g;
    float sootMask = mk.b;

    // ------------------------------------------------------------
    // STAGE 2: Reoriented Normal Mapping (RNM)
    // ------------------------------------------------------------
    vec3 nDetail = vec3(nh.r * 2.0 - 1.0, nh.g * 2.0 - 1.0, 0.0);
    // Boost relief slightly on grazing streaks for crisp bright gouge rim
    nDetail.xy *= mix(1.25, 1.55, uGrazing);
    nDetail.z = sqrt(max(1.0 - dot(nDetail.xy, nDetail.xy), 0.04));
    vec3 rnm = blendRNM(vec3(0.0, 0.0, 1.0), nDetail);
    vec3 N = normalize(T * rnm.x + B * rnm.y + Ng * rnm.z);

    // ------------------------------------------------------------
    // STAGE 3: Material-Specific PBR Override Table
    // ------------------------------------------------------------
    vec3 albedo = vec3(0.5);
    float metalness = 0.0;
    float roughness = 0.5;
    float sssAmount = 0.0;
    float glowScale = 1.0;

    if (uMatClass == 0) {
      // Tarnished Ormolu Brass -> freshly gouged mirror-bright RAW GOLD + matte soot
      vec3 rawBrass = vec3(0.96, 0.72, 0.28);
      vec3 soot = vec3(0.045, 0.036, 0.028);
      float fresh = clamp(coreMask * 1.15 + burrMask * 0.95, 0.0, 1.0);
      albedo = mix(soot, rawBrass, fresh);
      metalness = fresh;
      roughness = mix(0.90, mix(0.18, 0.10, burrMask), fresh);
      glowScale = 1.25;
    } else if (uMatClass == 1) {
      // Blued Gun Steel -> stripped blazing SILVER-STEEL core + dark scorch
      vec3 rawSteel = vec3(0.78, 0.82, 0.88);
      vec3 soot = vec3(0.04, 0.042, 0.048);
      float fresh = clamp(coreMask * 1.2 + burrMask * 0.95, 0.0, 1.0);
      albedo = mix(soot, rawSteel, fresh);
      metalness = fresh;
      roughness = mix(0.88, mix(0.16, 0.09, burrMask), fresh);
      glowScale = 1.35;
    } else if (uMatClass == 2) {
      // Hammered Wrought Iron -> bright raw iron rim + dark matte soot
      vec3 rawIron = vec3(0.64, 0.66, 0.69);
      vec3 soot = vec3(0.035, 0.033, 0.032);
      float fresh = clamp(coreMask * 1.1 + burrMask * 0.95, 0.0, 1.0);
      albedo = mix(soot, rawIron, fresh);
      metalness = fresh;
      roughness = mix(0.92, mix(0.28, 0.17, burrMask), fresh);
      glowScale = 1.15;
    } else if (uMatClass == 3) {
      // Fresco Plaster & Limestone -> pale chalky crushed stone core + deep dust
      vec3 chalk = vec3(0.84, 0.78, 0.68);
      vec3 darkPit = vec3(0.28, 0.24, 0.20);
      vec3 dust = vec3(0.45, 0.41, 0.36);
      float pitDark = smoothstep(0.32, 0.06, craterH);
      albedo = mix(dust, chalk, clamp(coreMask * 1.05 + burrMask * 0.5, 0.0, 1.0));
      albedo = mix(albedo, darkPit, pitDark * 0.52);
      metalness = 0.0;
      roughness = 0.94;
      glowScale = 0.30;
    } else if (uMatClass == 4) {
      // Varnished Walnut Boiserie -> shattered clearcoat, raw splintered wood
      vec3 rawWood = vec3(0.50, 0.32, 0.17);
      vec3 deepWood = vec3(0.16, 0.09, 0.045);
      vec3 scorch = vec3(0.06, 0.04, 0.025);
      albedo = mix(scorch, rawWood, clamp(coreMask * 1.05 + burrMask * 0.7, 0.0, 1.0));
      albedo = mix(albedo, deepWood, smoothstep(0.26, 0.05, craterH) * 0.65);
      metalness = 0.0;
      roughness = 0.86;
      glowScale = 0.42;
    } else if (uMatClass == 5) {
      // Melted Beeswax -> soft concave amber honey wax + warm SSS
      vec3 honey = vec3(0.92, 0.67, 0.29);
      vec3 rimGlow = vec3(0.98, 0.76, 0.42);
      vec3 soot = vec3(0.18, 0.11, 0.05);
      albedo = mix(soot, honey, clamp(coreMask + burrMask, 0.0, 1.0));
      albedo = mix(albedo, rimGlow, burrMask * 0.55);
      metalness = 0.0;
      roughness = mix(0.54, 0.32, burrMask);
      sssAmount = clamp(0.45 + burrMask * 0.95 + coreMask * 0.45, 0.0, 1.5);
      glowScale = 0.25;
    } else {
      // Velvet swatch -> torn dark charred velvet core + frayed champagne threads
      vec3 charHole = vec3(0.045, 0.038, 0.032);
      vec3 frayed = vec3(0.68, 0.58, 0.44);
      albedo = mix(frayed, charHole, smoothstep(0.15, 0.72, coreMask));
      metalness = 0.0;
      roughness = 0.96;
      glowScale = 0.32;
    }

    // Grazing streak widens bare metal polish down the center of the gouge
    if (uGrazing > 0.25 && uMatClass <= 2) {
      float streakMask = smoothstep(0.42, 0.08, abs(pomUv.y - 0.5)) * smoothstep(0.04, 0.22, pomUv.x) * smoothstep(0.96, 0.68, pomUv.x);
      metalness = max(metalness, streakMask * 0.98);
      roughness = min(roughness, mix(roughness, 0.10, streakMask * 0.9));
    }

    // Subtle cavity ambient occlusion inside crater pit
    float cavityAO = mix(0.32, 1.0, smoothstep(0.02, 0.52, craterH));
    vec3 color = vec3(0.0);

    // 1. Live 2100K flickering candle PointLight
    if (uCandleIntensity > 0.001) {
      vec3 toL = uCandlePos - vWorldPos;
      float dist2 = max(dot(toL, toL), 0.04);
      vec3 L = normalize(toL);
      vec3 L_ts = vec3(dot(L, T), dot(L, B), dot(L, Ng));
      float sh = pomShadow(pomUv, craterH, L_ts, depthScale * 0.9);
      vec3 rad = uCandleColor * (uCandleIntensity / dist2) * sh;
      color += evalDirectBRDF(N, V, L, rad, albedo, metalness, roughness, sssAmount);
    }

    // 2. Live 2400K Bull's-Eye Dark Lantern SpotLight
    if (uSpotIntensity > 0.001) {
      vec3 toL = uSpotPos - vWorldPos;
      float dist2 = max(dot(toL, toL), 0.04);
      vec3 L = normalize(toL);
      float cd = dot(-L, normalize(uSpotDir));
      float cone = smoothstep(uSpotCosOuter, uSpotCosInner, cd);
      if (cone > 0.001) {
        vec3 L_ts = vec3(dot(L, T), dot(L, B), dot(L, Ng));
        float sh = pomShadow(pomUv, craterH, L_ts, depthScale * 1.15);
        vec3 rad = uSpotColor * (uSpotIntensity / dist2) * cone * sh;
        color += evalDirectBRDF(N, V, L, rad, albedo, metalness, roughness, sssAmount);
      }
    }

    // 3. Live 7000K subtle moonlight rim DirectionalLight
    if (uMoonIntensity > 0.001) {
      vec3 L = normalize(uMoonDir);
      vec3 rad = uMoonColor * uMoonIntensity;
      color += evalDirectBRDF(N, V, L, rad, albedo, metalness, roughness, sssAmount * 0.4);
    }

    // 4. Room-Local PMREM Specular Cubemap IBL (matches chandelier reflections!)
    if (uPmremEnabled > 0.5) {
      vec3 F0 = mix(vec3(0.04), albedo, metalness);
      float NdotV = max(dot(N, V), 0.001);
      vec3 F = F_SchlickRoughness(NdotV, F0, roughness);
      vec3 R = reflect(-V, N);
      float lod = clamp(roughness * uEnvMaxMip, 0.0, uEnvMaxMip);
      vec3 envSpec = textureLod(uEnvCube, R, lod).rgb * uEnvIntensity;
      // Diffuse hemisphere approximation from lowest mip
      vec3 envDiff = textureLod(uEnvCube, N, uEnvMaxMip).rgb * uEnvIntensity * 0.55;
      color += envSpec * F * cavityAO;
      color += envDiff * (vec3(1.0) - F) * (1.0 - metalness) * albedo * cavityAO;
    } else {
      // Minimal dark room ambient when PMREM is disabled
      color += albedo * (1.0 - metalness) * vec3(0.06, 0.045, 0.03) * cavityAO;
    }

    // Extra velvet frayed sheen
    if (uMatClass == 6) {
      float rim = pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 3.0);
      color += vec3(0.95, 0.85, 0.68) * rim * (1.0 - coreMask) * 0.22;
    }

    // Hot-impact 2000K cooling blackbody glow (0.9 s decay)
    if (uAge >= 0.0 && uAge < 0.9) {
      float t = clamp(uAge / 0.9, 0.0, 1.0);
      float heat = exp(-t * 4.2) * (1.0 - t * 0.25);
      float hotMask = clamp(coreMask * 1.1 + burrMask * 0.85, 0.0, 1.0);
      vec3 whiteHot = vec3(5.8, 2.1, 0.42);
      vec3 cherry = vec3(2.2, 0.42, 0.04);
      vec3 glowCol = mix(cherry, whiteHot, clamp(heat * 1.25 * (1.0 - burrMask * 0.3), 0.0, 1.0));
      color += glowCol * heat * hotMask * glowScale;
    }

    // Apply soot darkening cleanly over halo & ensure clean edge blending
    float outAlpha = clamp(alpha * (0.45 + 0.55 * max(max(coreMask, burrMask), sootMask * 0.85)), 0.0, 0.98);
    // Boost crisp opacity on bright raw metal core so it overwrites oxidized patina
    if (uMatClass <= 2) {
      outAlpha = max(outAlpha, clamp((coreMask + burrMask) * alpha * 1.15, 0.0, 0.99));
    }

    color = max(color, vec3(0.0));
    vec3 outRgb = labLinearToSRGB(labApplyAgX(color));
    fragColor = vec4(outRgb, outAlpha);
  }
`;

const MAT_CLASS_INFO = {
  metal_brass: { id: 0, qx: 0.0, qy: 0.0, parallax: 0.052 },
  metal_steel: { id: 1, qx: 0.0, qy: 0.0, parallax: 0.054 },
  metal_iron:  { id: 2, qx: 0.0, qy: 0.0, parallax: 0.058 },
  stone:       { id: 3, qx: 0.5, qy: 0.0, parallax: 0.072 },
  wood:        { id: 4, qx: 0.0, qy: 0.5, parallax: 0.066 },
  wax:         { id: 5, qx: 0.5, qy: 0.5, parallax: 0.062 },
  fabric:      { id: 6, qx: 0.5, qy: 0.0, parallax: 0.046 },
};

// ============================================================================
// 9. PARTICLE BURST POOL (SPARKS, DUST, SPLINTERS, WAX DROPLETS)
// ============================================================================

const MAX_PARTICLES = 360;
const pPos = new Float32Array(MAX_PARTICLES * 3);
const pCol = new Float32Array(MAX_PARTICLES * 3);
const pVel = new Float32Array(MAX_PARTICLES * 3);
const pLife = new Float32Array(MAX_PARTICLES);
const pMaxLife = new Float32Array(MAX_PARTICLES);
const pBaseCol = new Float32Array(MAX_PARTICLES * 3);
let pCursor = 0;

const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
for (let i = 0; i < MAX_PARTICLES; i++) {
  pPos[i * 3 + 1] = -999;
}

function makeRadialGlowTexture(size = 64, hot = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 0, size * 0.5, size * 0.5, size * 0.5);
  if (hot) {
    g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.22, 'rgba(255,220,150,0.92)');
    g.addColorStop(0.55, 'rgba(255,130,36,0.32)');
    g.addColorStop(1.0, 'rgba(255,80,0,0.0)');
  } else {
    g.addColorStop(0.0, 'rgba(255,190,95,0.65)');
    g.addColorStop(0.32, 'rgba(255,120,30,0.28)');
    g.addColorStop(0.68, 'rgba(200,68,12,0.07)');
    g.addColorStop(1.0, 'rgba(120,30,0,0.0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const sparkGlowTex = makeRadialGlowTexture(64, true);
const flameHaloTex = makeRadialGlowTexture(128, false);

const pMat = new THREE.PointsMaterial({
  size: 0.032,
  map: sparkGlowTex,
  vertexColors: true,
  transparent: true,
  opacity: 0.95,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  sizeAttenuation: true,
});
const particleSystem = new THREE.Points(pGeo, pMat);
particleSystem.frustumCulled = false;
scene.add(particleSystem);

function spawnImpactBurst(point, normal, rayDir, matClass) {
  const isMetal = matClass === 'metal_brass' || matClass === 'metal_steel' || matClass === 'metal_iron';
  const count = isMetal ? 34 : matClass === 'stone' ? 24 : 20;
  const refl = rayDir.clone().reflect(normal).normalize();
  const base = normal.clone().multiplyScalar(0.55).add(refl.multiplyScalar(0.45)).normalize();
  const t1 = new THREE.Vector3().crossVectors(normal, Math.abs(normal.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
  const t2 = new THREE.Vector3().crossVectors(normal, t1).normalize();

  for (let i = 0; i < count; i++) {
    const idx = pCursor;
    pCursor = (pCursor + 1) % MAX_PARTICLES;
    const spread = isMetal ? 0.65 : 0.85;
    const a = Math.random() * Math.PI * 2;
    const s = Math.random() * spread;
    const dir = base.clone()
      .addScaledVector(t1, Math.cos(a) * s)
      .addScaledVector(t2, Math.sin(a) * s)
      .normalize();
    const speed = isMetal ? (1.1 + Math.random() * 2.6) : (0.35 + Math.random() * 1.15);

    pPos[idx * 3] = point.x + normal.x * 0.008;
    pPos[idx * 3 + 1] = point.y + normal.y * 0.008;
    pPos[idx * 3 + 2] = point.z + normal.z * 0.008;
    pVel[idx * 3] = dir.x * speed;
    pVel[idx * 3 + 1] = dir.y * speed + (isMetal ? 0.35 : 0.25);
    pVel[idx * 3 + 2] = dir.z * speed;

    const life = isMetal ? (0.28 + Math.random() * 0.42) : (0.40 + Math.random() * 0.48);
    pLife[idx] = life;
    pMaxLife[idx] = life;

    let r = 1.0, g = 0.72, b = 0.28;
    if (matClass === 'metal_brass') { r = 1.6; g = 0.95; b = 0.30; }
    else if (matClass === 'metal_steel') { r = 1.7; g = 1.15; b = 0.55; }
    else if (matClass === 'metal_iron') { r = 1.45; g = 0.70; b = 0.20; }
    else if (matClass === 'stone') { r = 0.85; g = 0.80; b = 0.70; }
    else if (matClass === 'wood') { r = 0.65; g = 0.42; b = 0.20; }
    else if (matClass === 'wax') { r = 1.0; g = 0.68; b = 0.26; }
    else { r = 0.55; g = 0.48; b = 0.38; }

    pBaseCol[idx * 3] = r;
    pBaseCol[idx * 3 + 1] = g;
    pBaseCol[idx * 3 + 2] = b;
    pCol[idx * 3] = r;
    pCol[idx * 3 + 1] = g;
    pCol[idx * 3 + 2] = b;
  }
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.color.needsUpdate = true;
}

function updateParticles(dt) {
  let dirty = false;
  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (pLife[i] <= 0) continue;
    dirty = true;
    pLife[i] -= dt;
    if (pLife[i] <= 0) {
      pPos[i * 3 + 1] = -999;
      pCol[i * 3] = pCol[i * 3 + 1] = pCol[i * 3 + 2] = 0;
      continue;
    }
    const drag = Math.pow(0.28, dt);
    pVel[i * 3] *= drag;
    pVel[i * 3 + 1] -= 4.8 * dt;
    pVel[i * 3 + 2] *= drag;

    pPos[i * 3] += pVel[i * 3] * dt;
    pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
    pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;

    if (pPos[i * 3 + 1] < 0.005) {
      pPos[i * 3 + 1] = 0.005;
      pVel[i * 3 + 1] *= -0.35;
      pVel[i * 3] *= 0.65;
      pVel[i * 3 + 2] *= 0.65;
    }

    const k = clamp(pLife[i] / pMaxLife[i], 0, 1);
    pCol[i * 3] = pBaseCol[i * 3] * k * k;
    pCol[i * 3 + 1] = pBaseCol[i * 3 + 1] * k * k;
    pCol[i * 3 + 2] = pBaseCol[i * 3 + 2] * k * k;
  }
  if (dirty) {
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;
  }
}

// ============================================================================
// 10. GLOBAL SCENE REFS & LIGHTS
// ============================================================================

const roomGroup = new THREE.Group();
const specimenGroup = new THREE.Group();
const decalGroup = new THREE.Group();
scene.add(roomGroup, specimenGroup, decalGroup);

const flickerFlames = [];
const shootableMeshes = [];
const specimens = [];
const decals = [];
const MAX_DECALS = 80;
let decalRingCursor = 0;

let impactAtlas = null;
let envCubeRT = null;
let pmremRT = null;
let pmremGenerator = null;

// Primary interactive lights
const candleLight = new THREE.PointLight(0xff9c3a, 3.8, 7.5, 2.0);
candleLight.castShadow = true;
candleLight.shadow.mapSize.set(1024, 1024);
candleLight.shadow.bias = -0.0005;
candleLight.shadow.normalBias = 0.015;
scene.add(candleLight);

const spotTarget = new THREE.Object3D();
spotTarget.position.set(0, 0.19, -0.04);
scene.add(spotTarget);

// Bull's-Eye Dark Lantern: 2400K, ~25.7° inner core / ~55.5° outer cone (half-angle 27.75°)
const BULLSEYE_HALF_ANGLE = (55.5 * 0.5) * Math.PI / 180;
const BULLSEYE_PENUMBRA = 0.54;
const bullseyeLight = new THREE.SpotLight(0xffbd6b, 14.5, 9.5, BULLSEYE_HALF_ANGLE, BULLSEYE_PENUMBRA, 2.0);
bullseyeLight.target = spotTarget;
bullseyeLight.castShadow = true;
bullseyeLight.shadow.mapSize.set(1024, 1024);
bullseyeLight.shadow.bias = -0.0003;
bullseyeLight.shadow.normalBias = 0.015;
scene.add(bullseyeLight);

// Subtle 7000K cool moonlight rim from side lancet window
const moonLight = new THREE.DirectionalLight(0x9bb8eb, 0.36);
moonLight.position.set(-4.2, 2.4, -1.8);
scene.add(moonLight);

// Subtle warm multi-bounce fill
const hemiFill = new THREE.HemisphereLight(0xffb86b, 0x26180f, 0.24);
scene.add(hemiFill);

// Visible physical rigs for the orbiting 2100K candle and 2400K bull's-eye dark lantern
const candleRig = new THREE.Group();
const bullseyeRig = new THREE.Group();
scene.add(candleRig, bullseyeRig);

// Temporary reusable math objects
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _spotDir = new THREE.Vector3();
const _candleCol = new THREE.Color();
const _spotCol = new THREE.Color();
const _moonCol = new THREE.Color();

// ============================================================================
// 11. BUILD ENCLOSING BAROQUE PALAZZO HALL & WORKBENCH
// ============================================================================

function addFlameMesh(parent, pos, scale = 1.0) {
  const geo = new THREE.SphereGeometry(0.016 * scale, 12, 12);
  geo.scale(0.65, 2.3, 0.65);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(6.8, 3.3, 0.85), // linear HDR so AgX rolls into creamy white-gold
  });
  const core = new THREE.Mesh(geo, mat);
  core.position.copy(pos);
  parent.add(core);

  const haloMat = new THREE.SpriteMaterial({
    map: flameHaloTex,
    color: new THREE.Color(1.4, 0.72, 0.22),
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(0.14 * scale);
  halo.position.copy(pos);
  parent.add(halo);

  flickerFlames.push({ core, halo, baseY: pos.y, baseScale: scale, phase: Math.random() * 100 });
  return core;
}

function buildBaroqueHall(tex) {
  const W = 9.4;
  const D = 9.4;
  const floorY = -0.88;
  const ceilY = 4.55;
  const wallH = ceilY - floorY;

  // Diamond stone floor
  const floorMat = new THREE.MeshStandardMaterial({
    ...tex.diamondFloor,
    metalness: 0.0,
    roughness: 0.92,
    normalScale: new THREE.Vector2(0.85, 0.85),
    aoMapIntensity: 0.85,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  floor.geometry.setAttribute('uv2', new THREE.BufferAttribute(floor.geometry.attributes.uv.array.slice(), 2));
  roomGroup.add(floor);

  // Crimson Persian rug under workbench
  const rugMat = new THREE.MeshStandardMaterial({
    ...tex.rug,
    metalness: 0.0,
    roughness: 0.96,
    normalScale: new THREE.Vector2(0.65, 0.65),
  });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 2.7), rugMat);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, floorY + 0.004, 0.08);
  rug.receiveShadow = true;
  roomGroup.add(rug);

  // Arched fresco walls
  const wallMat = new THREE.MeshStandardMaterial({
    ...tex.frescoWall,
    metalness: 0.0,
    roughness: 0.94,
    normalScale: new THREE.Vector2(0.75, 0.75),
  });
  const wallSpecs = [
    { pos: [0, floorY + wallH * 0.5, -D * 0.5], rotY: 0 },
    { pos: [0, floorY + wallH * 0.5, D * 0.5], rotY: Math.PI },
    { pos: [-W * 0.5, floorY + wallH * 0.5, 0], rotY: Math.PI / 2 },
    { pos: [W * 0.5, floorY + wallH * 0.5, 0], rotY: -Math.PI / 2 },
  ];
  for (const ws of wallSpecs) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(W, wallH), wallMat);
    w.position.set(...ws.pos);
    w.rotation.y = ws.rotY;
    w.receiveShadow = true;
    roomGroup.add(w);
  }

  // Dark walnut wainscoting dado around room perimeter
  const dadoMat = new THREE.MeshStandardMaterial({
    ...cloneSetWithRepeat(tex.walnut, 4.5, 0.8),
    metalness: 0.0,
    roughness: 0.82,
  });
  const dadoH = 1.25;
  for (const ws of wallSpecs) {
    const d = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, dadoH, 0.08), dadoMat);
    d.position.set(ws.pos[0], floorY + dadoH * 0.5, ws.pos[2]);
    if (ws.rotY === 0) d.position.z += 0.04;
    else if (ws.rotY === Math.PI) d.position.z -= 0.04;
    else if (ws.rotY > 0) d.position.x += 0.04;
    else d.position.x -= 0.04;
    d.rotation.y = ws.rotY;
    roomGroup.add(d);
  }

  // Vaulted fresco ceiling
  const ceilMat = new THREE.MeshStandardMaterial({
    ...tex.frescoCeil,
    metalness: 0.0,
    roughness: 0.92,
  });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = ceilY;
  roomGroup.add(ceil);

  // Carved stone pilasters + recessed blind arches framing walls (dramatic PMREM silhouette!)
  const stoneMat = new THREE.MeshStandardMaterial({
    ...cloneSetWithRepeat(tex.limestone, 0.5, 2.2),
    metalness: 0.0,
    roughness: 0.88,
  });
  const ormoluTrimMat = new THREE.MeshStandardMaterial({
    ...tex.brass,
    color: 0xdab464,
    metalness: 0.94,
    roughness: 0.24,
  });

  const pilasterOffsets = [-3.1, -1.05, 1.05, 3.1];
  for (const px of pilasterOffsets) {
    for (const side of [-1, 1]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.32, wallH, 0.16), stoneMat);
      pil.position.set(px, floorY + wallH * 0.5, side * (D * 0.5 - 0.08));
      roomGroup.add(pil);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.22), ormoluTrimMat);
      cap.position.set(px, ceilY - 0.28, side * (D * 0.5 - 0.11));
      roomGroup.add(cap);
    }
    // Arches on back & front wall bays
    if (px < 3.0) {
      for (const side of [-1, 1]) {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.075, 12, 28, Math.PI), stoneMat);
        arch.position.set(px + 1.02, 2.35, side * (D * 0.5 - 0.08));
        roomGroup.add(arch);
      }
    }
  }

  // Side pilasters
  for (const pz of [-2.4, 0.0, 2.4]) {
    for (const side of [-1, 1]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.16, wallH, 0.30), stoneMat);
      pil.position.set(side * (W * 0.5 - 0.08), floorY + wallH * 0.5, pz);
      roomGroup.add(pil);
    }
  }

  // Tall Gothic moonlight window (7000K cool accent in PMREM & rim!)
  const winGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.4, 2.0, 3.4), // cool 7000K moonlight HDR
  });
  const winFrame = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.65), winGlowMat);
  winFrame.rotation.y = Math.PI / 2;
  winFrame.position.set(-W * 0.5 + 0.06, 1.95, -1.2);
  roomGroup.add(winFrame);

  // Dark mullions across moonlight window
  const mullionMat = new THREE.MeshStandardMaterial({ color: 0x1e1812, metalness: 0.4, roughness: 0.7 });
  for (const mz of [-1.58, -1.2, -0.82]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.7, 0.045), mullionMat);
    m.position.set(-W * 0.5 + 0.09, 1.95, mz);
    roomGroup.add(m);
  }
  for (const my of [1.2, 2.0, 2.75]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 1.2), mullionMat);
    m.position.set(-W * 0.5 + 0.09, my, -1.2);
    roomGroup.add(m);
  }

  // ------------------------------------------------------------------
  // GRAND 2-TIER BAROQUE CHANDELIER (High-contrast golden PMREM target!)
  // ------------------------------------------------------------------
  function buildChandelier(x, y, z, scale = 1.0, candlesOuter = 12, candlesInner = 6) {
    const ch = new THREE.Group();
    ch.position.set(x, y, z);
    ch.scale.setScalar(scale);

    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe6b95e,
      metalness: 0.96,
      roughness: 0.16,
    });
    const crystalMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.8, 1.8, 0.85),
    });

    const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.032, 12, 48), goldMat);
    ringOuter.rotation.x = Math.PI / 2;
    ch.add(ringOuter);

    const ringInner = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.025, 12, 36), goldMat);
    ringInner.rotation.x = Math.PI / 2;
    ringInner.position.y = 0.36;
    ch.add(ringInner);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.95, 20), goldMat);
    hub.position.y = 0.38;
    ch.add(hub);

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.75, 12), goldMat);
    rod.position.y = 1.65;
    ch.add(rod);

    const placeTier = (count, radius, ty, flameScale) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const cx = Math.cos(a) * radius;
        const cz = Math.sin(a) * radius;
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.025, 0.04, 12), goldMat);
        cup.position.set(cx, ty + 0.03, cz);
        ch.add(cup);
        const taper = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.18, 10),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.15, 0.55) }));
        taper.position.set(cx, ty + 0.13, cz);
        ch.add(taper);
        addFlameMesh(ch, new THREE.Vector3(cx, ty + 0.27, cz), flameScale);

        // Sparkling hanging crystal prism drop
        const drop = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), crystalMat);
        drop.scale.set(0.7, 1.6, 0.7);
        drop.position.set(cx * 0.94, ty - 0.10, cz * 0.94);
        ch.add(drop);
      }
    };
    placeTier(candlesOuter, 0.95, 0.0, 1.75);
    placeTier(candlesInner, 0.52, 0.36, 1.45);
    roomGroup.add(ch);
  }

  // Primary overhead chandelier reflected in upper bevels & domes
  buildChandelier(0, 2.25, 0.05, 1.05, 12, 6);
  // Secondary front-overhead reflection chandelier (behind camera so metal front faces sparkle!)
  buildChandelier(0, 1.45, 3.05, 0.92, 10, 5);

  // Flanking front-left & front-right gallery wall candelabra arrays (stunning horizontal glints!)
  const sconcePositions = [
    [-2.1, 0.95, 2.55],
    [2.1, 0.95, 2.55],
    [-2.8, 1.35, -0.8],
    [2.8, 1.35, -0.8],
  ];
  const sconceGold = new THREE.MeshStandardMaterial({ color: 0xd9a74f, metalness: 0.95, roughness: 0.2 });
  for (const [sx, sy, sz] of sconcePositions) {
    const sg = new THREE.Group();
    sg.position.set(sx, sy, sz);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.045, 0.06), sconceGold);
    sg.add(bar);
    for (const dx of [-0.22, 0, 0.22]) {
      const candle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.022, 0.20, 10),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.9, 0.42) })
      );
      candle.position.set(dx, 0.12, 0);
      sg.add(candle);
      addFlameMesh(sg, new THREE.Vector3(dx, 0.28, 0), 1.9);
    }
    roomGroup.add(sg);
  }

  // Soft overhead hall fill light inside scene (not overpowering direct candle/bullseye)
  const chandelierFill = new THREE.PointLight(0xffb45c, 1.45, 12, 2.0);
  chandelierFill.position.set(0, 2.15, 0.45);
  roomGroup.add(chandelierFill);
  const rearGalleryFill = new THREE.PointLight(0xffaa4f, 0.95, 10, 2.0);
  rearGalleryFill.position.set(0, 1.35, 2.85);
  roomGroup.add(rearGalleryFill);

  // ------------------------------------------------------------------
  // DARK WALNUT ARMORER'S WORKBENCH (top surface flush at y = 0.0)
  // ------------------------------------------------------------------
  const tableTopGeo = createBeveledPlateGeometry(2.44, 1.24, 0.056, 0.06, 0.016, 0.012, 5);
  tableTopGeo.rotateX(-Math.PI / 2);
  const tableMat = new THREE.MeshPhysicalMaterial({
    ...cloneSetWithRepeat(tex.walnut, 1.9, 1.0),
    metalness: 0.0,
    roughness: 0.9,
    clearcoat: 0.65,
    clearcoatRoughness: 0.20,
    normalScale: new THREE.Vector2(0.75, 0.75),
  });
  const tableTop = new THREE.Mesh(tableTopGeo, tableMat);
  tableTop.position.set(0, -0.040, 0.08);
  tableTop.receiveShadow = true;
  tableTop.castShadow = true;
  roomGroup.add(tableTop);

  // Damask cloth runner under the semicircular display
  const runnerMat = new THREE.MeshPhysicalMaterial({
    ...tex.damask,
    metalness: 0.0,
    roughness: 0.94,
    sheen: 0.7,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xcab47c),
  });
  const runner = new THREE.Mesh(createBeveledPlateGeometry(2.14, 0.86, 0.002, 0.04, 0.004, 0.002, 2), runnerMat);
  runner.rotation.x = -Math.PI / 2;
  runner.position.set(0, 0.001, 0.01);
  runner.receiveShadow = true;
  roomGroup.add(runner);

  // Turned walnut table legs down to floor
  const legProfile = [
    [0.055, -0.88], [0.062, -0.80], [0.036, -0.72], [0.044, -0.58],
    [0.030, -0.45], [0.064, -0.28], [0.040, -0.14], [0.060, -0.06],
  ];
  const legGeo = createTurnedCylinderGeometry(legProfile, 28);
  const legMat = new THREE.MeshStandardMaterial({ ...cloneSetWithRepeat(tex.walnut, 0.6, 1.0), metalness: 0.0, roughness: 0.75 });
  for (const [lx, lz] of [[-1.02, -0.38], [1.02, -0.38], [-1.02, 0.52], [1.02, 0.52]]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(lx, 0, lz);
    roomGroup.add(leg);
  }

  // Flanking ambient beeswax table candles
  const waxPillarMat = new THREE.MeshPhysicalMaterial({
    ...tex.beeswax,
    metalness: 0.0,
    roughness: 0.72,
    emissive: new THREE.Color(0xff922b),
    emissiveMap: createWaxEmissiveGradient(),
    emissiveIntensity: 0.42,
  });
  const holderMat = new THREE.MeshStandardMaterial({
    ...tex.brass,
    metalness: 0.94,
    roughness: 0.24,
  });
  for (const cx of [-1.08, 1.08]) {
    const holder = new THREE.Mesh(createTurnedCylinderGeometry([
      [0.065, 0.0], [0.070, 0.012], [0.042, 0.024], [0.050, 0.038], [0.002, 0.038],
    ], 32), holderMat);
    holder.position.set(cx, 0, -0.36);
    roomGroup.add(holder);

    const pWax = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.21, 24), waxPillarMat);
    pWax.position.set(cx, 0.14, -0.36);
    pWax.castShadow = true;
    roomGroup.add(pWax);
    addFlameMesh(roomGroup, new THREE.Vector3(cx, 0.285, -0.36), 1.0);
  }

  // Spent .455 brass cartridges resting on front-left table corner for armorer storytelling
  const caseMat = new THREE.MeshStandardMaterial({ color: 0xe0b254, metalness: 0.98, roughness: 0.18 });
  const caseGeo = createTurnedCylinderGeometry([
    [0.0068, 0], [0.0068, 0.002], [0.0059, 0.0025], [0.0059, 0.020], [0.0054, 0.021], [0.0044, 0.020],
  ], 18);
  const casingSpots = [
    [-0.96, 0.006, 0.44, 1.57, 0.4],
    [-0.92, 0.006, 0.47, 1.57, 1.1],
    [-0.99, 0.006, 0.49, 1.57, -0.5],
    [-0.89, 0.0, 0.41, 0, 0],
  ];
  for (const [x, y, z, rx, ry] of casingSpots) {
    const c = new THREE.Mesh(caseGeo, caseMat);
    c.position.set(x, y, z);
    c.rotation.set(rx, 0, ry);
    roomGroup.add(c);
  }
}

// ============================================================================
// 12. BUILD INTERACTIVE LIGHTING RIG MESHES (CANDLE + BULL'S-EYE LANTERN)
// ============================================================================

function buildLightRigs(tex) {
  // Moving 2100K beeswax candle on brass saucer
  const saucerMat = new THREE.MeshStandardMaterial({ ...tex.brass, metalness: 0.95, roughness: 0.20 });
  const saucer = new THREE.Mesh(createTurnedCylinderGeometry([
    [0.044, -0.055], [0.052, -0.046], [0.028, -0.042], [0.024, -0.036], [0.002, -0.036],
  ], 24), saucerMat);
  candleRig.add(saucer);

  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.048, 16),
    new THREE.MeshStandardMaterial({ color: 0xe3ba6e, roughness: 0.55, metalness: 0.0, emissive: 0xff8b24, emissiveIntensity: 0.35 }));
  stick.position.y = -0.012;
  candleRig.add(stick);
  addFlameMesh(candleRig, new THREE.Vector3(0, 0.036, 0), 1.05);

  // Moving 2400K Brass Bull's-Eye Dark Lantern housing
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b2c19, metalness: 0.85, roughness: 0.34 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9ac57, metalness: 0.96, roughness: 0.20 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.050, 0.11, 24), bodyMat);
  body.rotation.x = Math.PI / 2;
  bullseyeRig.add(body);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.007, 12, 24), brassMat);
  bezel.position.z = 0.055;
  bullseyeRig.add(bezel);

  const lens = new THREE.Mesh(
    new THREE.SphereGeometry(0.038, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 2.5, 0.95) })
  );
  lens.scale.set(1, 1, 0.42);
  lens.position.z = 0.052;
  bullseyeRig.add(lens);
}

// ============================================================================
// 13. BUILD 6 BEVELED/CURVED HERO MATERIAL SPECIMENS
// ============================================================================

function createPlinth(tex, numeral, title, subtitle) {
  const g = new THREE.Group();
  const baseProfile = [
    [0.145, 0.0],
    [0.145, 0.010],
    [0.132, 0.018],
    [0.125, 0.026],
    [0.118, 0.030],
    [0.002, 0.030],
  ];
  const baseMat = new THREE.MeshPhysicalMaterial({
    ...cloneSetWithRepeat(tex.walnut, 0.8, 0.5),
    metalness: 0.0,
    roughness: 0.72,
    clearcoat: 0.5,
    clearcoatRoughness: 0.25,
  });
  const base = new THREE.Mesh(createTurnedCylinderGeometry(baseProfile, 48), baseMat);
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(0.136, 0.0045, 10, 48),
    new THREE.MeshStandardMaterial({ color: 0xd4a44d, metalness: 0.95, roughness: 0.22 })
  );
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.014;
  g.add(trim);

  // Brass engraved plaque leaning forward at front edge of plinth
  const plaqueGeo = createBeveledPlateGeometry(0.185, 0.046, 0.004, 0.006, 0.002, 0.002, 2);
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: createPlaqueTexture(numeral, title, subtitle),
    metalness: 0.78,
    roughness: 0.30,
  });
  const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
  plaque.position.set(0, 0.022, 0.148);
  plaque.rotation.x = -0.45;
  g.add(plaque);

  return g;
}

function registerShootable(mesh, specimenIndex, matClass, extra = {}) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = {
    specimenIndex,
    matClass,
    ...extra,
  };
  shootableMeshes.push(mesh);
}

function buildSpecimens(tex) {
  const arcCenterZ = 1.08;
  const arcRadius = 1.24;
  const anglesDeg = [-44, -26.4, -8.8, 8.8, 26.4, 44];

  const ormoluMaps = deriveOrmoluMaps(tex.brass.albSrc, tex.ormolu.albSrc);
  const steelMaps = createBluedSteelMaps();
  const ironMaps = createWroughtIronMaps();
  const waxEmissive = createWaxEmissiveGradient();

  const plateW = 0.21;
  const plateH = 0.27;
  const plateDepth = 0.022;
  const plateGeo = createBeveledPlateGeometry(plateW, plateH, plateDepth, 0.022, 0.011, 0.010, 5);

  // Shared turned column profile builder
  const metalColProfile = [
    [0.044, 0.000], [0.047, 0.010], [0.039, 0.022], [0.039, 0.056],
    [0.046, 0.068], [0.038, 0.080], [0.038, 0.148], [0.047, 0.160],
    [0.042, 0.174], [0.036, 0.184], [0.038, 0.210], [0.028, 0.228], [0.002, 0.236],
  ];
  const metalColGeo = createTurnedCylinderGeometry(metalColProfile, 64);
  const metalColSampler = buildRadiusSampler(metalColProfile);

  const smoothBarrelProfile = [
    [0.041, 0.000], [0.045, 0.014], [0.040, 0.024], [0.040, 0.072],
    [0.044, 0.080], [0.040, 0.088], [0.039, 0.172], [0.044, 0.180],
    [0.038, 0.194], [0.038, 0.222], [0.024, 0.238], [0.002, 0.244],
  ];
  const barrelGeo = createTurnedCylinderGeometry(smoothBarrelProfile, 64);
  const barrelSampler = buildRadiusSampler(smoothBarrelProfile);

  const waxProfile = [
    [0.058, 0.000], [0.062, 0.018], [0.060, 0.060], [0.064, 0.105],
    [0.058, 0.145], [0.063, 0.185], [0.059, 0.215], [0.062, 0.226],
    [0.052, 0.232], [0.038, 0.220], [0.015, 0.215], [0.002, 0.215],
  ];
  const waxGeo = createTurnedCylinderGeometry(waxProfile, 64);
  const waxSampler = buildRadiusSampler(waxProfile);

  const definitions = [
    {
      numeral: 'I',
      title: 'ORMOLU BRASS',
      subtitle: 'Patina / Raw Metalness',
      matClass: 'metal_brass',
      build(group, idx) {
        const plateMat = new THREE.MeshPhysicalMaterial({
          map: ormoluMaps.map,
          metalnessMap: ormoluMaps.metalnessMap,
          roughnessMap: ormoluMaps.roughnessMap,
          normalMap: tex.ormolu.normalMap,
          normalScale: new THREE.Vector2(0.55, 0.55),
          metalness: 1.0,
          roughness: 1.0,
          envMapIntensity: 1.35,
        });
        const plate = new THREE.Mesh(plateGeo, plateMat);
        plate.position.set(-0.022, 0.172, -0.022);
        plate.rotation.x = -0.14;
        group.add(plate);
        registerShootable(plate, idx, 'metal_brass', { halfW: plateW * 0.44, halfH: plateH * 0.44 });

        const cylMat = new THREE.MeshPhysicalMaterial({
          map: ormoluMaps.map,
          metalnessMap: ormoluMaps.metalnessMap,
          roughnessMap: ormoluMaps.roughnessMap,
          normalMap: tex.brass.normalMap,
          normalScale: new THREE.Vector2(0.35, 0.35),
          metalness: 1.0,
          roughness: 0.85,
          anisotropy: 0.55,
          envMapIntensity: 1.45,
        });
        const cyl = new THREE.Mesh(metalColGeo, cylMat);
        cyl.position.set(0.088, 0.030, 0.036);
        group.add(cyl);
        registerShootable(cyl, idx, 'metal_brass', { isCylinder: true, radiusAtY: metalColSampler });

        return { plate, cyl, mats: [plateMat, cylMat] };
      },
    },
    {
      numeral: 'II',
      title: 'BLUED STEEL',
      subtitle: 'Iridescent Oxide · .455',
      matClass: 'metal_steel',
      build(group, idx) {
        const mat = new THREE.MeshPhysicalMaterial({
          map: steelMaps.map,
          metalnessMap: steelMaps.metalnessMap,
          roughnessMap: steelMaps.roughnessMap,
          normalMap: steelMaps.normalMap,
          normalScale: new THREE.Vector2(0.45, 0.45),
          metalness: 1.0,
          roughness: 1.0,
          iridescence: 0.72,
          iridescenceIOR: 1.32,
          iridescenceThicknessRange: [130, 235],
          anisotropy: 0.45,
          envMapIntensity: 1.45,
        });
        const plate = new THREE.Mesh(plateGeo, mat);
        plate.position.set(-0.022, 0.172, -0.022);
        plate.rotation.x = -0.14;
        group.add(plate);
        registerShootable(plate, idx, 'metal_steel', { halfW: plateW * 0.44, halfH: plateH * 0.44 });

        const cyl = new THREE.Mesh(barrelGeo, mat);
        cyl.position.set(0.086, 0.030, 0.036);
        group.add(cyl);
        registerShootable(cyl, idx, 'metal_steel', { isCylinder: true, radiusAtY: barrelSampler });

        return { plate, cyl, mats: [mat] };
      },
    },
    {
      numeral: 'III',
      title: 'WROUGHT IRON',
      subtitle: 'Hammered Edge Wear',
      matClass: 'metal_iron',
      build(group, idx) {
        const mat = new THREE.MeshPhysicalMaterial({
          map: ironMaps.map,
          metalnessMap: ironMaps.metalnessMap,
          roughnessMap: ironMaps.roughnessMap,
          normalMap: ironMaps.normalMap,
          normalScale: new THREE.Vector2(0.62, 0.62),
          metalness: 1.0,
          roughness: 1.0,
          envMapIntensity: 1.35,
        });
        const plate = new THREE.Mesh(plateGeo, mat);
        plate.position.set(-0.022, 0.172, -0.022);
        plate.rotation.x = -0.14;
        group.add(plate);
        registerShootable(plate, idx, 'metal_iron', { halfW: plateW * 0.44, halfH: plateH * 0.44 });

        const bossProfile = [
          [0.048, 0.0], [0.050, 0.015], [0.046, 0.055], [0.050, 0.115],
          [0.048, 0.165], [0.043, 0.195], [0.032, 0.214], [0.016, 0.224], [0.002, 0.228],
        ];
        const bossGeo = createTurnedCylinderGeometry(bossProfile, 48);
        const cyl = new THREE.Mesh(bossGeo, mat);
        cyl.position.set(0.088, 0.030, 0.034);
        group.add(cyl);
        registerShootable(cyl, idx, 'metal_iron', { isCylinder: true, radiusAtY: buildRadiusSampler(bossProfile) });

        return { plate, cyl, mats: [mat] };
      },
    },
    {
      numeral: 'IV',
      title: 'FRESCO & STONE',
      subtitle: 'Plaster / Ashlar Relief',
      matClass: 'stone',
      build(group, idx) {
        const stoneMat = new THREE.MeshPhysicalMaterial({
          ...cloneSetWithRepeat(tex.limestone, 0.85, 0.95),
          color: 0xcabca6,
          metalness: 0.0,
          roughness: 0.95,
          normalScale: new THREE.Vector2(1.0, 1.0),
          envMapIntensity: 0.70,
        });
        const plate = new THREE.Mesh(plateGeo, stoneMat);
        plate.position.set(-0.022, 0.172, -0.022);
        plate.rotation.x = -0.14;
        group.add(plate);
        registerShootable(plate, idx, 'stone', { halfW: plateW * 0.44, halfH: plateH * 0.44 });

        // Inset beveled fresco plaster tablet mounted over upper half
        const frescoMat = new THREE.MeshPhysicalMaterial({
          ...cloneSetWithRepeat(tex.frescoWall, 0.55, 0.55),
          color: 0xd0c2ad,
          metalness: 0.0,
          roughness: 0.94,
          normalScale: new THREE.Vector2(0.85, 0.85),
          envMapIntensity: 0.65,
        });
        const tabletGeo = createBeveledPlateGeometry(0.155, 0.145, 0.008, 0.012, 0.006, 0.006, 4);
        const tablet = new THREE.Mesh(tabletGeo, frescoMat);
        tablet.position.set(0, 0.038, 0.022);
        plate.add(tablet);
        registerShootable(tablet, idx, 'stone', { halfW: 0.068, halfH: 0.064 });

        const balusterProfile = [
          [0.044, 0.0], [0.046, 0.016], [0.032, 0.035], [0.042, 0.088],
          [0.034, 0.145], [0.026, 0.176], [0.038, 0.194], [0.040, 0.214], [0.002, 0.216],
        ];
        const cyl = new THREE.Mesh(createTurnedCylinderGeometry(balusterProfile, 48), stoneMat);
        cyl.position.set(0.088, 0.030, 0.034);
        group.add(cyl);
        registerShootable(cyl, idx, 'stone', { isCylinder: true, radiusAtY: buildRadiusSampler(balusterProfile) });

        return { plate, cyl, mats: [stoneMat, frescoMat] };
      },
    },
    {
      numeral: 'V',
      title: 'DARK WALNUT',
      subtitle: 'Dual-Lobe Clearcoat 0.9',
      matClass: 'wood',
      build(group, idx) {
        const mat = new THREE.MeshPhysicalMaterial({
          ...cloneSetWithRepeat(tex.walnut, 0.72, 0.72),
          metalness: 0.0,
          roughness: 1.0,
          clearcoat: 0.90,
          clearcoatRoughness: 0.12,
          normalScale: new THREE.Vector2(0.85, 0.85),
          envMapIntensity: 1.25,
        });
        const plate = new THREE.Mesh(plateGeo, mat);
        plate.position.set(-0.022, 0.172, -0.022);
        plate.rotation.x = -0.14;
        group.add(plate);
        registerShootable(plate, idx, 'wood', { halfW: plateW * 0.44, halfH: plateH * 0.44 });

        const panelGeo = createBeveledPlateGeometry(0.148, 0.20, 0.010, 0.010, 0.008, 0.007, 4);
        const panel = new THREE.Mesh(panelGeo, mat);
        panel.position.set(0, 0.0, 0.022);
        plate.add(panel);
        registerShootable(panel, idx, 'wood', { halfW: 0.068, halfH: 0.092 });

        const finialProfile = [
          [0.040, 0.0], [0.042, 0.018], [0.028, 0.042], [0.040, 0.098],
          [0.026, 0.160], [0.036, 0.190], [0.028, 0.215], [0.016, 0.232], [0.002, 0.238],
        ];
        const cyl = new THREE.Mesh(createTurnedCylinderGeometry(finialProfile, 48), mat);
        cyl.position.set(0.088, 0.030, 0.034);
        group.add(cyl);
        registerShootable(cyl, idx, 'wood', { isCylinder: true, radiusAtY: buildRadiusSampler(finialProfile) });

        return { plate, cyl, mats: [mat] };
      },
    },
    {
      numeral: 'VI',
      title: 'VELVET & WAX',
      subtitle: 'Sheen 1.0 · Warm SSS',
      matClass: 'wax',
      build(group, idx) {
        // Draped champagne velvet swatch (curved sinusoidal cloth over walnut rod)
        const drapeGeo = new THREE.PlaneGeometry(0.175, 0.25, 32, 32);
        const dPos = drapeGeo.attributes.position;
        for (let i = 0; i < dPos.count; i++) {
          const x = dPos.getX(i);
          const y = dPos.getY(i);
          const fold = Math.sin(x * 46.0) * 0.012 * smoothstep(0.125, -0.06, y);
          const curl = Math.pow(smoothstep(0.04, 0.125, y), 1.8) * -0.048;
          dPos.setZ(i, fold + curl);
        }
        drapeGeo.computeVertexNormals();
        drapeGeo.setAttribute('uv2', new THREE.BufferAttribute(drapeGeo.attributes.uv.array.slice(), 2));

        const velvetMat = new THREE.MeshPhysicalMaterial({
          ...cloneSetWithRepeat(tex.velvet, 1.3, 1.6),
          metalness: 0.0,
          roughness: 0.96,
          sheen: 1.0,
          sheenRoughness: 0.52,
          sheenColor: new THREE.Color(0xf6e6c4),
          side: THREE.DoubleSide,
          envMapIntensity: 0.95,
        });
        const drape = new THREE.Mesh(drapeGeo, velvetMat);
        drape.position.set(-0.042, 0.172, -0.025);
        drape.rotation.x = -0.10;
        group.add(drape);
        registerShootable(drape, idx, 'fabric', { halfW: 0.075, halfH: 0.11 });

        // Top brass hanging bar for velvet swatch
        const bar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.008, 0.20, 16),
          new THREE.MeshStandardMaterial({ color: 0xd9a74f, metalness: 0.95, roughness: 0.22 })
        );
        bar.rotation.z = Math.PI / 2;
        bar.position.set(-0.042, 0.292, -0.056);
        group.add(bar);

        // Glowing translucent melted beeswax cylinder with warm SSS wrap patch
        const waxMat = new THREE.MeshPhysicalMaterial({
          ...cloneSetWithRepeat(tex.beeswax, 1.0, 1.0),
          metalness: 0.0,
          roughness: 0.62,
          clearcoat: 0.28,
          clearcoatRoughness: 0.34,
          emissive: new THREE.Color(0xff9b30),
          emissiveMap: waxEmissive,
          emissiveIntensity: 0.58,
          envMapIntensity: 0.90,
        });
        const waxCyl = new THREE.Mesh(waxGeo, waxMat);
        waxCyl.position.set(0.068, 0.030, 0.038);
        group.add(waxCyl);
        registerShootable(waxCyl, idx, 'wax', { isCylinder: true, radiusAtY: waxSampler });

        // Live glowing wick flame on top of the beeswax specimen!
        const wick = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0018, 0.0022, 0.016, 8),
          new THREE.MeshBasicMaterial({ color: 0x1a120c })
        );
        wick.position.set(0.068, 0.253, 0.038);
        group.add(wick);
        addFlameMesh(group, new THREE.Vector3(0.068, 0.285, 0.038), 0.95);

        return { plate: drape, cyl: waxCyl, mats: [velvetMat, waxMat] };
      },
    },
  ];

  definitions.forEach((def, idx) => {
    const a = anglesDeg[idx] * Math.PI / 180;
    const x = Math.sin(a) * arcRadius;
    const z = arcCenterZ - Math.cos(a) * arcRadius;

    const root = new THREE.Group();
    root.position.set(x, 0, z);
    // Face inward toward overview camera position
    root.rotation.y = Math.atan2(0 - x, 1.48 - z);

    const plinth = createPlinth(tex, def.numeral, def.title, def.subtitle);
    root.add(plinth);
    const built = def.build(root, idx);
    specimenGroup.add(root);

    specimens.push({
      idx,
      title: def.title,
      matClass: def.matClass,
      root,
      plate: built.plate,
      cyl: built.cyl,
      mats: built.mats,
    });
  });
}

// ============================================================================
// 14. ROOM-LOCAL PMREM SPECULAR CUBEMAP (CubeCamera -> PMREMGenerator)
// ============================================================================

function bakeRoomPMREM() {
  const size = 256;
  envCubeRT = new THREE.WebGLCubeRenderTarget(size, {
    type: hasHalfFloatRender ? THREE.HalfFloatType : THREE.UnsignedByteType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    colorSpace: THREE.LinearSRGBColorSpace,
  });

  const cubeCam = new THREE.CubeCamera(0.15, 25, envCubeRT);
  cubeCam.position.set(0, 0.44, 0.24);

  // Temporarily hide specimens & decals so probe sees clean room chandelier reflections
  const prevSpecVis = specimenGroup.visible;
  const prevDecalVis = decalGroup.visible;
  const prevCandleVis = candleRig.visible;
  const prevSpotVis = bullseyeRig.visible;
  specimenGroup.visible = false;
  decalGroup.visible = false;
  candleRig.visible = false;
  bullseyeRig.visible = false;

  cubeCam.update(renderer, scene);

  specimenGroup.visible = prevSpecVis;
  decalGroup.visible = prevDecalVis;
  candleRig.visible = prevCandleVis;
  bullseyeRig.visible = prevSpotVis;

  pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileCubemapShader();
  pmremRT = pmremGenerator.fromCubemap(envCubeRT.texture);

  applyPMREMState(state.pmremEnabled);
}

function applyPMREMState(enabled) {
  state.pmremEnabled = Boolean(enabled);
  scene.environment = state.pmremEnabled && pmremRT ? pmremRT.texture : null;
  hemiFill.intensity = state.pmremEnabled ? 0.24 : 0.08;

  for (const s of specimens) {
    for (const m of s.mats) {
      if (state.pmremEnabled) {
        m.envMapIntensity = s.matClass.startsWith('metal_') ? 1.42 : s.matClass === 'wood' ? 1.25 : 0.85;
      } else {
        m.envMapIntensity = 0.0;
      }
      m.needsUpdate = false;
    }
  }
  for (const d of decals) {
    d.material.uniforms.uPmremEnabled.value = state.pmremEnabled ? 1.0 : 0.0;
  }

  ui.pmremLabel.textContent = state.pmremEnabled ? 'ON' : 'OFF';
  ui.btnPmremOn.classList.toggle('active', state.pmremEnabled);
  ui.btnPmremOff.classList.toggle('active', !state.pmremEnabled);
}

// ============================================================================
// 15. DECAL GEOMETRY BUILDER (CURVED CYLINDER WRAPPING + FLAT PLATE CLAMP)
// ============================================================================

function buildDecalGeometry(hit, rayDir, radius, grazing, stretch) {
  const mesh = hit.object;
  const info = mesh.userData || {};
  const worldNormal = hit.face.normal.clone().transformDirection(mesh.matrixWorld).normalize();
  if (worldNormal.dot(rayDir) > 0) worldNormal.negate();

  let T = new THREE.Vector3();
  if (grazing) {
    T.copy(rayDir).addScaledVector(worldNormal, -rayDir.dot(worldNormal));
    if (T.lengthSq() < 1e-4) T.set(1, 0, 0);
    T.normalize();
  } else {
    const ref = Math.abs(worldNormal.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    T.crossVectors(ref, worldNormal).normalize();
    const rot = Math.random() * Math.PI * 2;
    const B0 = new THREE.Vector3().crossVectors(worldNormal, T).normalize();
    T.multiplyScalar(Math.cos(rot)).addScaledVector(B0, Math.sin(rot)).normalize();
  }
  const B = new THREE.Vector3().crossVectors(worldNormal, T).normalize();

  const halfW = radius * (grazing ? stretch : 1.0);
  const halfH = radius * (grazing ? 0.68 : 1.0);
  const bias = 0.0024;
  const seg = info.isCylinder ? 16 : 6;

  const vertCount = (seg + 1) * (seg + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const tangents = new Float32Array(vertCount * 3);
  const bitangents = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const edgeFades = new Float32Array(vertCount);
  const indices = [];

  const invMat = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
  const normMat = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const pLocal = new THREE.Vector3();
  const pWorld = new THREE.Vector3();
  const nWorld = new THREE.Vector3();
  const tWorld = new THREE.Vector3();
  const bWorld = new THREE.Vector3();

  for (let iy = 0; iy <= seg; iy++) {
    const v = iy / seg;
    const ly = (v - 0.5) * 2 * halfH;
    for (let ix = 0; ix <= seg; ix++) {
      const u = ix / seg;
      const lx = (u - 0.5) * 2 * halfW;
      const vi = iy * (seg + 1) + ix;

      pWorld.copy(hit.point).addScaledVector(T, lx).addScaledVector(B, ly);
      let fade = 1.0;

      if (info.isCylinder && info.radiusAtY) {
        // Project every vertex radially onto the exact local lathe cylinder profile!
        pLocal.copy(pWorld).applyMatrix4(invMat);
        const rHere = info.radiusAtY(clamp(pLocal.y, 0.004, 0.232)) + bias;
        const radialLen = Math.hypot(pLocal.x, pLocal.z);
        if (radialLen > 1e-4) {
          pLocal.x = (pLocal.x / radialLen) * rHere;
          pLocal.z = (pLocal.z / radialLen) * rHere;
          nWorld.set(pLocal.x / rHere, 0, pLocal.z / rHere).applyMatrix3(normMat).normalize();
        } else {
          nWorld.copy(worldNormal);
        }
        pWorld.copy(pLocal).applyMatrix4(mesh.matrixWorld);
        // Re-orthogonalize tangent basis to curved vertex normal
        tWorld.copy(T).addScaledVector(nWorld, -T.dot(nWorld));
        if (tWorld.lengthSq() < 1e-5) tWorld.set(1, 0, 0);
        tWorld.normalize();
        bWorld.crossVectors(nWorld, tWorld).normalize();
        // Gently fade vertically if near bottom/top cap of cylinder
        fade = smoothstep(0.0, 0.015, pLocal.y) * smoothstep(0.238, 0.218, pLocal.y);
      } else {
        // Flat beveled plate with subtle normal bias + plate-bounds feathering
        pWorld.addScaledVector(worldNormal, bias);
        nWorld.copy(worldNormal);
        tWorld.copy(T);
        bWorld.copy(B);
        if (info.halfW && info.halfH) {
          pLocal.copy(pWorld).applyMatrix4(invMat);
          const dx = info.halfW - Math.abs(pLocal.x);
          const dy = info.halfH - Math.abs(pLocal.y);
          fade = clamp(smoothstep(-0.006, 0.010, Math.min(dx, dy)), 0, 1);
        }
      }

      positions[vi * 3] = pWorld.x;
      positions[vi * 3 + 1] = pWorld.y;
      positions[vi * 3 + 2] = pWorld.z;
      normals[vi * 3] = nWorld.x;
      normals[vi * 3 + 1] = nWorld.y;
      normals[vi * 3 + 2] = nWorld.z;
      tangents[vi * 3] = tWorld.x;
      tangents[vi * 3 + 1] = tWorld.y;
      tangents[vi * 3 + 2] = tWorld.z;
      bitangents[vi * 3] = bWorld.x;
      bitangents[vi * 3 + 1] = bWorld.y;
      bitangents[vi * 3 + 2] = bWorld.z;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
      edgeFades[vi] = fade;
    }
  }

  for (let iy = 0; iy < seg; iy++) {
    for (let ix = 0; ix < seg; ix++) {
      const a = iy * (seg + 1) + ix;
      const b = a + 1;
      const c = a + (seg + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aTangent', new THREE.BufferAttribute(tangents, 3));
  geo.setAttribute('aBitangent', new THREE.BufferAttribute(bitangents, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aEdgeFade', new THREE.BufferAttribute(edgeFades, 1));
  geo.setIndex(indices);
  return { geo, worldNormal };
}

function createDecalMaterial(matClass, grazing) {
  const cls = MAT_CLASS_INFO[matClass] || MAT_CLASS_INFO.stone;
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: DECAL_VS,
    fragmentShader: DECAL_FS,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uImpactNH: { value: impactAtlas.nhTex },
      uImpactMasks: { value: impactAtlas.mkTex },
      uEnvCube: { value: envCubeRT ? envCubeRT.texture : null },
      uEnvMaxMip: { value: 8.0 },
      uEnvIntensity: { value: 1.35 },
      uAtlasOffset: { value: new THREE.Vector2(cls.qx, cls.qy) },
      uMatClass: { value: cls.id },
      uAge: { value: 0.0 },
      uGrazing: { value: grazing ? 1.0 : 0.0 },
      uReactive: { value: state.dentMode === 'reactive' ? 1.0 : 0.0 },
      uPmremEnabled: { value: state.pmremEnabled ? 1.0 : 0.0 },
      uExposure: { value: state.exposure },
      uParallaxDepth: { value: cls.parallax },

      uCandlePos: { value: new THREE.Vector3() },
      uCandleColor: { value: new THREE.Color(0xff9c3a) },
      uCandleIntensity: { value: 0.0 },

      uSpotPos: { value: new THREE.Vector3() },
      uSpotDir: { value: new THREE.Vector3(0, 0, -1) },
      uSpotColor: { value: new THREE.Color(0xffbd6b) },
      uSpotIntensity: { value: 0.0 },
      uSpotCosInner: { value: Math.cos(BULLSEYE_HALF_ANGLE * (1 - BULLSEYE_PENUMBRA)) },
      uSpotCosOuter: { value: Math.cos(BULLSEYE_HALF_ANGLE) },

      uMoonDir: { value: new THREE.Vector3(-4.2, 2.4, -1.8).normalize() },
      uMoonColor: { value: new THREE.Color(0x9bb8eb) },
      uMoonIntensity: { value: 0.36 },
    },
  });
}

function placeImpactDecal(hit, rayDir, forcedGrazing = false) {
  const matClass = hit.object.userData.matClass || 'stone';
  const worldN = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
  if (worldN.dot(rayDir) > 0) worldN.negate();
  const ndot = Math.abs(worldN.dot(rayDir));
  const grazing = forcedGrazing || ndot < 0.35;
  const angleDeg = Math.round(Math.acos(clamp(ndot, 0, 1)) * 180 / Math.PI);

  // Clean .455 dent scale: 0.045–0.070 m radius on direct hits, elongated on grazing ricochet
  const baseRadius = hit.object.userData.isCylinder
    ? (matClass === 'wax' ? 0.036 : 0.033)
    : (matClass === 'stone' ? 0.056 : matClass === 'wood' ? 0.052 : 0.046);
  const stretch = grazing ? clamp(1.9 + (0.35 - Math.min(ndot, 0.35)) * 2.8, 1.9, 2.95) : 1.0;

  const { geo } = buildDecalGeometry(hit, rayDir, baseRadius, grazing, stretch);
  const mat = createDecalMaterial(matClass, grazing);
  const decalMesh = new THREE.Mesh(geo, mat);
  decalMesh.renderOrder = 5;

  // Ring-buffered pool management
  if (decals.length >= MAX_DECALS) {
    const old = decals[decalRingCursor];
    decalGroup.remove(old.mesh);
    old.mesh.geometry.dispose();
    old.material.dispose();
    decals[decalRingCursor] = { mesh: decalMesh, material: mat, age: 0.0 };
    decalRingCursor = (decalRingCursor + 1) % MAX_DECALS;
  } else {
    decals.push({ mesh: decalMesh, material: mat, age: 0.0 });
  }
  decalGroup.add(decalMesh);
  state.decalCount = decals.length;

  spawnImpactBurst(hit.point, worldN, rayDir, matClass);
  state.lastHitText = `${matClass} · ${angleDeg}°${grazing ? ' · RICOCHET!' : ''}`;
  updateTelemetryDOM();

  return {
    hit: true,
    specimenIndex: hit.object.userData.specimenIndex,
    matClass,
    grazing,
    angleDeg,
    decalCount: state.decalCount,
  };
}

const raycaster = new THREE.Raycaster();

function fireFromScreen(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(shootableMeshes, false);
  if (hits.length === 0) return { hit: false };

  reticleRing.style.left = `${clientX}px`;
  reticleRing.style.top = `${clientY}px`;
  reticleRing.classList.remove('pop');
  void reticleRing.offsetWidth;
  reticleRing.classList.add('pop');

  return placeImpactDecal(hits[0], raycaster.ray.direction.clone().normalize(), false);
}

function fireAt(specimenIndex, offsetX = 0, offsetY = 0, opts = {}) {
  const spec = specimens[clamp(Math.floor(specimenIndex), 0, specimens.length - 1)];
  if (!spec) return { hit: false };
  const targetObj = opts.cylinder ? spec.cyl : spec.plate;
  if (!targetObj) return { hit: false };

  spec.root.updateMatrixWorld(true);
  const localPt = opts.cylinder
    ? new THREE.Vector3(offsetX, offsetY + 0.12, 0.045)
    : new THREE.Vector3(offsetX, offsetY, 0.032);
  const targetWorld = localPt.clone().applyMatrix4(targetObj.matrixWorld);

  const forward = new THREE.Vector3(0, 0, 1).transformDirection(targetObj.matrixWorld).normalize();
  const right = new THREE.Vector3(1, 0, 0).transformDirection(targetObj.matrixWorld).normalize();

  let rayDir;
  if (opts.grazing) {
    // Steep glancing shot (~79° off normal => |dot| ≈ 0.19 < 0.35!)
    const side = opts.dirSign || 1;
    rayDir = right.clone().multiplyScalar(0.98 * side).addScaledVector(forward, -0.19).normalize();
  } else {
    rayDir = forward.clone().negate();
  }

  const origin = targetWorld.clone().addScaledVector(rayDir, -0.45);
  raycaster.set(origin, rayDir);
  const hits = raycaster.intersectObject(targetObj, true);
  if (hits.length === 0) {
    // Fallback straight-on ray against full specimen group if offset grazed off chamfer
    const straightOrigin = targetWorld.clone().addScaledVector(forward, 0.5);
    raycaster.set(straightOrigin, forward.clone().negate());
    const fb = raycaster.intersectObjects([targetObj], true);
    if (fb.length === 0) return { hit: false };
    return placeImpactDecal(fb[0], raycaster.ray.direction.clone().normalize(), Boolean(opts.grazing));
  }
  return placeImpactDecal(hits[0], rayDir, Boolean(opts.grazing));
}

function fireVolley() {
  const plan = [
    // Specimen 0: Ormolu Brass — direct plate + grazing ricochet streak + curved cylinder
    [0, -0.040, 0.045, {}],
    [0, 0.015, -0.035, { grazing: true, dirSign: 1 }],
    [0, 0.0, 0.010, { cylinder: true }],
    // Specimen 1: Blued Gun Steel — direct breech + steep grazing streak + fluted barrel
    [1, -0.036, 0.042, {}],
    [1, 0.012, -0.038, { grazing: true, dirSign: -1 }],
    [1, 0.0, 0.005, { cylinder: true }],
    // Specimen 2: Hammered Wrought Iron — direct + curved boss
    [2, -0.030, 0.028, {}],
    [2, 0.0, -0.010, { cylinder: true, grazing: true, dirSign: 1 }],
    // Specimen 3: Fresco & Limestone — direct chip + limestone surround
    [3, -0.024, 0.040, {}],
    [3, 0.022, -0.058, {}],
    // Specimen 4: Varnished Dark Walnut — splintered panel + grazing scratch
    [4, -0.022, 0.030, {}],
    [4, 0.016, -0.040, { grazing: true, dirSign: 1 }],
    // Specimen 5: Velvet & Glowing Beeswax — velvet tear + melted wax gouge
    [5, -0.006, 0.022, {}],
    [5, 0.0, 0.015, { cylinder: true }],
  ];
  const results = [];
  for (const [idx, ox, oy, opts] of plan) {
    results.push(fireAt(idx, ox, oy, opts));
  }
  return results;
}

function clearDents() {
  for (const d of decals) {
    decalGroup.remove(d.mesh);
    d.mesh.geometry.dispose();
    d.material.dispose();
  }
  decals.length = 0;
  decalRingCursor = 0;
  state.decalCount = 0;
  state.lastHitText = '— (cleared)';
  updateTelemetryDOM();
}

// ============================================================================
// 16. UI SYNC & CONTROLS
// ============================================================================

function setDentMode(mode) {
  state.dentMode = mode === 'flat' ? 'flat' : 'reactive';
  const isR = state.dentMode === 'reactive';
  for (const d of decals) {
    d.material.uniforms.uReactive.value = isR ? 1.0 : 0.0;
  }
  ui.dentLabel.textContent = isR ? 'REACTIVE' : 'FLAT STICKER';
  ui.btnDentReactive.classList.toggle('active', isR);
  ui.btnDentFlat.classList.toggle('active', !isR);
}

function setLightMode(mode) {
  state.lightMode = (mode === 'candle' || mode === 'bullseye') ? mode : 'both';
  ui.lightLabel.textContent = state.lightMode === 'both' ? 'BOTH' : state.lightMode === 'candle' ? '2100K' : 'BULL\'S-EYE';
  ui.btnLightBoth.classList.toggle('active', state.lightMode === 'both');
  ui.btnLightCandle.classList.toggle('active', state.lightMode === 'candle');
  ui.btnLightBullseye.classList.toggle('active', state.lightMode === 'bullseye');
  candleRig.visible = state.lightMode !== 'bullseye';
  bullseyeRig.visible = state.lightMode !== 'candle';
}

function setLightAngle(rad) {
  state.autoSweep = false;
  state.lightAngle = clamp(rad, -75 * Math.PI / 180, 75 * Math.PI / 180);
  const deg = Math.round(state.lightAngle * 180 / Math.PI);
  ui.sliderAngle.value = String(deg);
  ui.angleVal.textContent = `${deg < 0 ? '−' : deg > 0 ? '+' : ''}${Math.abs(deg)}°`;
  ui.btnSweep.textContent = 'Sweep: OFF';
  ui.btnSweep.classList.remove('toggled');
}

function updateTelemetryDOM() {
  ui.statFps.textContent = state.fps > 0 ? state.fps.toFixed(0) : '--';
  ui.statDecals.textContent = String(state.decalCount);
  ui.statGlErr.textContent = String(webglErrors.length);
  ui.statGlErr.className = webglErrors.length === 0 ? 'ok' : 'bad';
  ui.statJsErr.textContent = String(consoleErrors.length);
  ui.statJsErr.className = consoleErrors.length === 0 ? 'ok' : 'bad';
  ui.statHit.textContent = `Last Hit: ${state.lastHitText}`;
}

function bindUI() {
  ui.btnCollapse.addEventListener('click', () => {
    const col = ui.panel.classList.toggle('collapsed');
    ui.btnCollapse.textContent = col ? '+' : '−';
  });
  ui.btnPmremOn.addEventListener('click', () => applyPMREMState(true));
  ui.btnPmremOff.addEventListener('click', () => applyPMREMState(false));
  ui.btnDentReactive.addEventListener('click', () => setDentMode('reactive'));
  ui.btnDentFlat.addEventListener('click', () => setDentMode('flat'));
  ui.btnLightBoth.addEventListener('click', () => setLightMode('both'));
  ui.btnLightCandle.addEventListener('click', () => setLightMode('candle'));
  ui.btnLightBullseye.addEventListener('click', () => setLightMode('bullseye'));

  ui.sliderAngle.addEventListener('input', () => {
    setLightAngle(Number(ui.sliderAngle.value) * Math.PI / 180);
  });
  ui.btnSweep.addEventListener('click', () => {
    state.autoSweep = !state.autoSweep;
    ui.btnSweep.textContent = `Sweep: ${state.autoSweep ? 'ON' : 'OFF'}`;
    ui.btnSweep.classList.toggle('toggled', state.autoSweep);
  });

  ui.sliderExposure.addEventListener('input', () => {
    state.exposure = Number(ui.sliderExposure.value);
    renderer.toneMappingExposure = state.exposure;
    ui.exposureVal.textContent = state.exposure.toFixed(2);
  });

  ui.btnVolley.addEventListener('click', () => fireVolley());
  ui.btnClear.addEventListener('click', () => clearDents());
  ui.btnCamMetals.addEventListener('click', () => setCameraPreset('closeup_metals'));
  ui.btnCamStone.addEventListener('click', () => setCameraPreset('closeup_stone'));
  ui.btnCamOverview.addEventListener('click', () => setCameraPreset('overview'));

  window.addEventListener('keydown', (e) => {
    if (e.key === 'r' || e.key === 'R') setCameraPreset('overview');
  });

  // Pointer orbit vs click-to-fire
  let pointerDown = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let dragged = false;

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    pointerDown = true;
    dragged = false;
    downX = lastX = e.clientX;
    downY = lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointerDown) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 5) {
      dragged = true;
      canvas.classList.add('dragging');
      orbit.goalTheta -= dx * 0.0055;
      orbit.goalPhi = clamp(orbit.goalPhi - dy * 0.0055, 0.35, 1.54);
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!pointerDown) return;
    pointerDown = false;
    canvas.classList.remove('dragging');
    try { canvas.releasePointerCapture(e.pointerId); } catch {}
    if (!dragged) fireFromScreen(e.clientX, e.clientY);
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    orbit.goalRadius = clamp(orbit.goalRadius + e.deltaY * 0.0014, 0.48, 3.6);
  }, { passive: false });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

// ============================================================================
// 17. ANIMATION LOOP
// ============================================================================

let lastTime = performance.now();
let elapsed = 0;
let fpsAccum = 0;
let fpsFrames = 0;
let uiTimer = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  elapsed += dt;

  // Damped orbit smoothing
  const damp = 1 - Math.exp(-10 * dt);
  orbit.target.lerp(orbit.goalTarget, damp);
  orbit.theta = lerp(orbit.theta, orbit.goalTheta, damp);
  orbit.phi = lerp(orbit.phi, orbit.goalPhi, damp);
  orbit.radius = lerp(orbit.radius, orbit.goalRadius, damp);
  applyOrbitToCamera(false);

  // Auto-sweep raking angle
  if (state.autoSweep) {
    state.lightAngle = Math.sin(elapsed * 0.42 - 0.65) * (66 * Math.PI / 180);
    const deg = Math.round(state.lightAngle * 180 / Math.PI);
    ui.sliderAngle.value = String(deg);
    ui.angleVal.textContent = `${deg < 0 ? '−' : deg > 0 ? '+' : ''}${Math.abs(deg)}°`;
  }

  // Organic 2100K beeswax candle flicker (multi-harmonic)
  const flicker =
    1.0
    + Math.sin(elapsed * 7.3) * 0.065
    + Math.sin(elapsed * 13.7 + 1.1) * 0.042
    + Math.sin(elapsed * 23.1 + 2.4) * 0.025;

  // Position orbiting candle slightly above/flanking so it never obscures specimens in overview
  const ca = -state.lightAngle * 0.85 + Math.sin(elapsed * 0.25) * 0.08;
  candleLight.position.set(Math.sin(ca) * 1.24, 0.60 + Math.sin(elapsed * 2.1) * 0.02, 0.88 + Math.cos(ca) * 0.26 - 0.14);
  candleRig.position.copy(candleLight.position).add(new THREE.Vector3(0, -0.036, 0));

  const candleActive = state.lightMode !== 'bullseye';
  candleLight.intensity = candleActive ? (4.4 * flicker) : 0.0;
  candleLight.color.setHex(0xff9b38).offsetHSL(0, 0, (flicker - 1.0) * 0.12);

  // Position 2400K Bull's-Eye Dark Lantern along raking semicircular arc
  const ba = state.lightAngle;
  bullseyeLight.position.set(Math.sin(ba) * 1.65, 0.46, -0.02 + Math.cos(ba) * 1.05);
  spotTarget.position.set(0, 0.18, -0.04);
  bullseyeRig.position.copy(bullseyeLight.position);
  bullseyeRig.lookAt(spotTarget.position);

  const bullseyeActive = state.lightMode !== 'candle';
  bullseyeLight.intensity = bullseyeActive ? 11.2 : 0.0;

  // Animate flame meshes subtly
  for (const f of flickerFlames) {
    const k = 1.0 + Math.sin(elapsed * 11.2 + f.phase) * 0.11 + Math.sin(elapsed * 21.7 + f.phase * 1.7) * 0.06;
    f.core.scale.set(0.65 * k, 2.3 * (0.94 + k * 0.12), 0.65 * k);
    f.halo.scale.setScalar(0.14 * f.baseScale * k);
  }

  // Update decal shader live lighting uniforms + 0.9s hot-impact cooling age
  _spotDir.copy(spotTarget.position).sub(bullseyeLight.position).normalize();
  _candleCol.copy(candleLight.color);
  _spotCol.copy(bullseyeLight.color);
  _moonCol.copy(moonLight.color);
  _v1.copy(moonLight.position).normalize();

  for (const d of decals) {
    d.age += dt;
    const u = d.material.uniforms;
    u.uAge.value = d.age;
    u.uExposure.value = state.exposure;
    u.uCandlePos.value.copy(candleLight.position);
    u.uCandleColor.value.copy(_candleCol);
    u.uCandleIntensity.value = candleLight.intensity;
    u.uSpotPos.value.copy(bullseyeLight.position);
    u.uSpotDir.value.copy(_spotDir);
    u.uSpotColor.value.copy(_spotCol);
    u.uSpotIntensity.value = bullseyeLight.intensity;
    u.uMoonDir.value.copy(_v1);
    u.uMoonColor.value.copy(_moonCol);
    u.uMoonIntensity.value = moonLight.intensity;
  }

  updateParticles(dt);
  renderer.render(scene, camera);

  // Rolling FPS + throttled telemetry DOM update
  fpsAccum += dt;
  fpsFrames += 1;
  uiTimer += dt;
  if (fpsAccum >= 0.4) {
    state.fps = fpsFrames / fpsAccum;
    fpsAccum = 0;
    fpsFrames = 0;
  }
  if (uiTimer >= 0.25) {
    uiTimer = 0;
    updateTelemetryDOM();
  }
}

// ============================================================================
// 18. BOOTSTRAP
// ============================================================================

async function init() {
  try {
    setStatus('Loading palazzo PBR texture sets…');
    const [
      diamondFloor, frescoWall, frescoCeil, limestone,
      brass, ormolu, walnut, velvet, beeswax, damask, rug,
    ] = await Promise.all([
      loadPBRSet('diamond_stone_floor'),
      loadPBRSet('baroque_fresco_wall'),
      loadPBRSet('fresco_vault_ceiling'),
      loadPBRSet('carved_limestone_ashlar'),
      loadPBRSet('patinated_antique_brass'),
      loadPBRSet('baroque_ormolu_texture'),
      loadPBRSet('dark_walnut_boiserie'),
      loadPBRSet('champagne_velvet_fabric'),
      loadPBRSet('melted_beeswax_texture'),
      loadPBRSet('vintage_damask_green'),
      loadPBRSet('persian_rug_crimson'),
    ]);
    const tex = { diamondFloor, frescoWall, frescoCeil, limestone, brass, ormolu, walnut, velvet, beeswax, damask, rug };

    setStatus('Synthesizing 512×512×4 bullet impact normal/height atlas…');
    impactAtlas = generateImpactAtlas();

    setStatus('Constructing Baroque candlelit hall & beveled specimens…');
    buildBaroqueHall(tex);
    buildLightRigs(tex);
    buildSpecimens(tex);

    setStatus('Baking room-local HDR CubeCamera → PMREM cubemap…');
    bakeRoomPMREM();

    // Wire public test hook API
    api.fireVolley = fireVolley;
    api.fireAt = (idx, ox = 0, oy = 0, opts = {}) => fireAt(idx, ox, oy, opts);
    api.setLightMode = setLightMode;
    api.setPMREM = (b) => applyPMREMState(b);
    api.setDentMode = setDentMode;
    api.setCameraPreset = (name) => setCameraPreset(name, true);
    api.setLightAngle = setLightAngle;
    api.clearDents = clearDents;
    api.ready = true;
    state.ready = true;

    bindUI();

    // Prime initial compile + check WebGL error queue
    renderer.render(scene, camera);
    const glErr = gl.getError();
    if (glErr !== gl.NO_ERROR) {
      pushError(webglErrors, `GL error code ${glErr} after initial frame`);
    }

    loadingOverlay.classList.add('done');
    updateTelemetryDOM();
    lastTime = performance.now();
    requestAnimationFrame(animate);
  } catch (err) {
    pushError(consoleErrors, err);
    setStatus(`Boot error: ${err.message}`);
    _origConsoleError('[LAB Boot Failed]', err);
  }
}

init();
