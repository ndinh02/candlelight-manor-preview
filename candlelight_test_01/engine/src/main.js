import * as THREE from '../vendor/three.module.min.js';
import { buildGrandChamber } from './roomBuilder.js';
import { buildCollapsedChandelier, buildHandheldCandle } from './chandelierBuilder.js';
import { buildStudyAndParlor } from './studyParlorBuilder.js';
import { buildContactShadows } from './contactShadows.js';
import { buildWalkMap } from './walk.js';
import { createPanel } from './panel.js';
import { buildItems, buildFlashlight, buildLantern, LANTERN_FLAME_Y } from './items.js';
import { createExaminer } from './examine.js';
import { createInteraction } from './interact.js';
import { createBag } from './bag.js';
import { createSound } from './sound.js';
import { buildDoor } from './puzzleProps.js';
import { createPuzzle, loadProgress } from './puzzle.js';
import { makeRevealTexture } from './portraitMask.js';
import { updatePortraitClue } from './portraitClue.js';
import {
  NUM_SPEC_CANDLES,
  NUM_STUDY_LIGHTS,
  createManorSurfaceMaterial,
  createOrmoluMetalMaterial,
  createMeltedBeeswaxMaterial,
  createCharredWickMaterial,
  createCandleFlameMaterial,
  createRefractCrystalMaterial,
  createVolumetricDustMaterial,
  createDustMotesMaterial,
  createBloomExtractMaterial,
  createKawaseBlurMaterial,
  createAgxCompositeMaterial,
  createHearthFireMaterial,
  createWarmEmitterMaterial,
  createAmberGlassMaterial,
  createEmberBedMaterial,
  createShadowDepthMaterial,
  createGtaoMaterial,
  createGtaoBlurMaterial,
  createContactShadowMaterial,
} from './shaders.js';

const PASS_NAMES = [
  '0 · Final AgX HDR Composite',
  '1 · Direct Candle Firelight Only',
  '2 · C++20 4-Bounce Diffuse GI Only',
  '3 · Handheld Candle + Live 1-Bounce VPL',
  '4 · PBR Base Albedo',
  '5 · World Perturbed Normals',
  '6 · Roughness (R) / AO (G)',
  '7 · Floor Caustics (R) / Rubble (G) / Refraction',
  '8 · Volumetric Dusty Air Scattering',
  '9 · Screen-Space GTAO',
  '10 · Key-Light Shadow Maps',
];

const VIEWPOINTS = [
  {
    name: '1 · Hall Wide (IMG_2034 Ref)',
    pos: new THREE.Vector3(0.05, 1.52, -0.58),
    look: new THREE.Vector3(-0.08, 1.28, -5.65),
    fov: 48,
  },
  {
    name: '2 · Floor Reflection Streaks',
    pos: new THREE.Vector3(-0.32, 0.56, -1.65),
    look: new THREE.Vector3(0.02, 0.85, -5.35),
    fov: 46,
  },
  {
    name: '3 · Macro: Candles, Fire & Ormolu',
    pos: new THREE.Vector3(0.95, 1.05, -4.32),
    look: new THREE.Vector3(0.32, 0.72, -5.05),
    fov: 34,
  },
  {
    name: '4 · Macro: Transparent Crystals',
    pos: new THREE.Vector3(-0.98, 1.25, -4.40),
    look: new THREE.Vector3(-0.34, 1.10, -5.45),
    fov: 34,
  },
  {
    name: '5 · Vaulted Ceiling & C++ GI',
    pos: new THREE.Vector3(0.85, 1.45, -1.55),
    look: new THREE.Vector3(-0.25, 3.65, -6.20),
    fov: 54,
  },
  {
    name: '6 · Library Study & Hearth (Zone B)',
    pos: new THREE.Vector3(8.15, 1.56, -5.40),
    look: new THREE.Vector3(6.40, 1.38, -9.85),
    fov: 56,
  },
  {
    name: '7 · Parlor Alcove & Portrait (Zone C)',
    pos: new THREE.Vector3(6.45, 1.44, -4.55),
    look: new THREE.Vector3(6.85, 1.38, -0.45),
    fov: 52,
  },
  {
    name: '8 · Doorway Portal (Hall → Study)',
    pos: new THREE.Vector3(1.55, 1.48, -8.35),
    look: new THREE.Vector3(5.85, 1.18, -9.85),
    fov: 50,
  },
];

async function loadFloatBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  return new Float32Array(await res.arrayBuffer());
}

function make3DTexture(data, nx, ny, nz) {
  const tex = new THREE.Data3DTexture(data, nx, ny, nz);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.FloatType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function make2DFloatTexture(data, w, h) {
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

function loadTextureSet(loader, maxAniso, name, repeat = true) {
  const load = (path) => {
    const t = loader.load(path);
    t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.anisotropy = maxAniso;
    t.colorSpace = THREE.NoColorSpace;
    return t;
  };
  return {
    albedo: load(`../textures/albedo/${name}.jpg`),
    normal: load(`../textures/normal/${name}_normal.png`),
    roughness: load(`../textures/roughness/${name}_roughness.png`),
    ao: load(`../textures/ao/${name}_ao.png`),
    height: load(`../textures/height/${name}_height.png`),
  };
}

// Compute Planckian fire blackbody color matching the C++20 GI baker 1:1
function kelvinToFireColor(kelvin) {
  const t = Math.max(0, Math.min(1, (kelvin - 1750) / 650));
  return new THREE.Vector3(1.0, 0.34 + 0.20 * t, 0.055 + 0.085 * t);
}

// Live 1-bounce dynamic VPL solver across all 3 connected rooms (Zone A, Zone B, Zone C)
function computeDynamicHandheldVPL(handPos, camDir, handFlux) {
  const inEastWing = handPos.x >= 3.92;
  const xMin = inEastWing ? 4.04 : -3.80;
  const xMax = inEastWing ? (handPos.z <= -5.20 ? 9.84 : 9.24) : 3.80;
  const zMin = -11.40;
  const zMax = 0.00;
  const yMax = inEastWing ? 3.68 : 4.60;

  const dirs = [
    camDir.clone().normalize(),
    new THREE.Vector3(camDir.x, -0.55, camDir.z).normalize(),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, -1),
  ];

  let bestT = 1e9;
  let bestPos = handPos.clone().addScaledVector(camDir, 1.0);
  let bestN = new THREE.Vector3(0, 1, 0);
  let bestAlb = new THREE.Vector3(0.42, 0.32, 0.22);

  const wallAlb = inEastWing ? [0.28, 0.18, 0.11] : [0.54, 0.44, 0.30];
  const planes = [
    { axis: 'x', val: xMin, n: [1, 0, 0], alb: wallAlb },
    { axis: 'x', val: xMax, n: [-1, 0, 0], alb: wallAlb },
    { axis: 'z', val: zMin, n: [0, 0, 1], alb: wallAlb },
    { axis: 'z', val: zMax, n: [0, 0, -1], alb: wallAlb },
    { axis: 'y', val: 0,    n: [0, 1, 0], alb: [0.34, 0.24, 0.16] },
    { axis: 'y', val: yMax, n: [0, -1, 0], alb: wallAlb },
  ];

  for (let i = 0; i < dirs.length; i++) {
    const d = dirs[i];
    const weight = i === 0 ? 0.68 : (i === 1 ? 0.85 : 1.0);
    for (const pl of planes) {
      const denom = d[pl.axis];
      if (Math.abs(denom) < 1e-4) continue;
      const t = (pl.val - handPos[pl.axis]) / denom;
      if (t > 0.12 && t * weight < bestT) {
        const hit = handPos.clone().addScaledVector(d, t);
        if (hit.x >= xMin - 0.05 && hit.x <= xMax + 0.05 && hit.z >= zMin - 0.05 && hit.z <= zMax + 0.05 && hit.y >= -0.05 && hit.y <= 5.9) {
          bestT = t * weight;
          bestPos.copy(hit).addScaledVector(new THREE.Vector3(...pl.n), 0.08);
          bestN.set(...pl.n);
          bestAlb.set(...pl.alb);
        }
      }
    }
  }

  const realDist = handPos.distanceTo(bestPos);
  const atten = 1.0 / (realDist * realDist + 0.22);
  const vplCol = new THREE.Vector3(
    handFlux.x * bestAlb.x * atten * 2.4,
    handFlux.y * bestAlb.y * atten * 2.4,
    handFlux.z * bestAlb.z * atten * 2.4
  );
  return { pos: bestPos, normal: bestN, col: vplCol };
}

async function init() {
  const statusEl = document.getElementById('loading-status');
  const setStatus = (msg) => { if (statusEl) statusEl.textContent = msg; };

  setStatus('Initializing WebGL2 Linear HDR Renderer...');
  const canvas = document.getElementById('viewport');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.autoClear = false;

  const gl = renderer.getContext();
  const hasFloatLinear = !!gl.getExtension('OES_texture_float_linear');
  const hasColorFloat = !!gl.getExtension('EXT_color_buffer_float');
  console.log('[Engine] WebGL2 extensions:', { hasFloatLinear, hasColorFloat });

  setStatus('Loading Shared Scene Spec & C++20 4-Bounce Multi-Room GI Volumes...');
  const [spec, shRData, shGData, shBData, shHearthData, floorMapData] = await Promise.all([
    fetch('./data/scene_spec.json').then((r) => r.json()),
    loadFloatBin('./data/gi_sh_r.bin'),
    loadFloatBin('./data/gi_sh_g.bin'),
    loadFloatBin('./data/gi_sh_b.bin'),
    loadFloatBin('./data/gi_hearth_sh.bin'),
    loadFloatBin('./data/floor_caustic_ao.bin'),
  ]);

  const { nx, ny, nz } = spec.gi_grid;
  const giShR = make3DTexture(shRData, nx, ny, nz);
  const giShG = make3DTexture(shGData, nx, ny, nz);
  const giShB = make3DTexture(shBData, nx, ny, nz);
  const giHearth = make3DTexture(shHearthData, nx, ny, nz);
  if (!hasFloatLinear) {
    for (const t of [giShR, giShG, giShB, giHearth]) {
      t.minFilter = THREE.NearestFilter;
      t.magFilter = THREE.NearestFilter;
    }
  }
  const floorCausticAo = make2DFloatTexture(floorMapData, 256, 384);
  if (!hasFloatLinear) {
    floorCausticAo.minFilter = THREE.NearestFilter;
    floorCausticAo.magFilter = THREE.NearestFilter;
  }

  setStatus('Loading Banana Pro PBR Texture Sets (Zones A, B & C)...');
  const loadMgr = new THREE.LoadingManager();
  let resolveTextures;
  const texturesReady = new Promise((res) => { resolveTextures = res; });
  loadMgr.onLoad = () => resolveTextures();
  const texLoader = new THREE.TextureLoader(loadMgr);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const texDiamond = loadTextureSet(texLoader, maxAniso, 'diamond_stone_floor');
  const texFresco = loadTextureSet(texLoader, maxAniso, 'baroque_fresco_wall');
  const texVault = loadTextureSet(texLoader, maxAniso, 'fresco_vault_ceiling');
  const texRubble = loadTextureSet(texLoader, maxAniso, 'aged_stucco_rubble');
  const texOrmolu = loadTextureSet(texLoader, maxAniso, 'baroque_ormolu_texture');
  const texBeeswax = loadTextureSet(texLoader, maxAniso, 'melted_beeswax_texture');
  const texWalnut = loadTextureSet(texLoader, maxAniso, 'dark_walnut_boiserie');
  const texHardwood = loadTextureSet(texLoader, maxAniso, 'aged_hardwood_planks');
  const texBooks = loadTextureSet(texLoader, maxAniso, 'antique_bookshelf_spines');
  const texRug = loadTextureSet(texLoader, maxAniso, 'persian_rug_crimson');
  const texBrass = loadTextureSet(texLoader, maxAniso, 'patinated_antique_brass');
  const texPortrait = loadTextureSet(texLoader, maxAniso, 'parlor_oil_portrait', false);
  const texLimestone = loadTextureSet(texLoader, maxAniso, 'carved_limestone_ashlar');
  const texLeather = loadTextureSet(texLoader, maxAniso, 'tufted_oxblood_leather');
  const texVelvet = loadTextureSet(texLoader, maxAniso, 'champagne_velvet_fabric');
  const texBronze = loadTextureSet(texLoader, maxAniso, 'patinated_dark_bronze');
  const texDamask = loadTextureSet(texLoader, maxAniso, 'vintage_damask_green');
  const texPalm = loadTextureSet(texLoader, maxAniso, 'kentia_palm_frond');
  await texturesReady;

  // Representative 32 Zone A chandelier candles (base values + per-candle flicker phase)
  const repCandles = spec.chandelier.representative_candle_indices.map((idx) => spec.chandelier.candles[idx]);
  const repScale = (spec.chandelier.candles.length / NUM_SPEC_CANDLES) * 0.115;
  const candlePosArr = repCandles.map((c) => new THREE.Vector3(...c.flame_pos));
  const candleBaseColArr = repCandles.map((c) => kelvinToFireColor(c.kelvin).multiplyScalar(c.power * repScale));
  const candleColArr = candleBaseColArr.map((v) => v.clone());

  // Zone B & Zone C Direct Emitters — One clear key light per room (RE4 Remake chiaroscuro)
  // Study: Hearth fire is the key light; 6-arm chandelier dimmed to faint accent; banker lamp tight desk pool
  // Parlor: Beaded pendant & parlor side candle form the warm key pool; corners fall to black
  const studyLightDefs = [
    ...spec.zone_b_lights.chandelier_candles.map((c) => ({
      pos: c.flame_pos, kelvin: c.kelvin, power: c.power * 0.14, phase: c.phase, kind: 'study_ch',
    })),
    ...spec.zone_b_lights.hearth_emitters.map((h) => ({
      pos: h.pos, kelvin: h.kelvin, power: h.power * 1.15, phase: h.phase, kind: 'hearth',
    })),
    {
      pos: spec.zone_c_lights.pendant_lamp.pos,
      kelvin: spec.zone_c_lights.pendant_lamp.kelvin,
      power: spec.zone_c_lights.pendant_lamp.power * 0.56,
      phase: spec.zone_c_lights.pendant_lamp.phase,
      kind: 'pendant',
    },
    {
      pos: spec.zone_c_lights.accent_lamp.pos,
      kelvin: spec.zone_c_lights.accent_lamp.kelvin,
      power: spec.zone_c_lights.accent_lamp.power * 0.52,
      phase: spec.zone_c_lights.accent_lamp.phase,
      kind: 'parlor_candle',
    },
  ];
  const studyPosArr = studyLightDefs.map((l) => new THREE.Vector3(...l.pos));
  const studyBaseColArr = studyLightDefs.map((l) => kelvinToFireColor(l.kelvin).multiplyScalar(l.power));
  const studyColArr = studyBaseColArr.map((v) => v.clone());
  const bankerDef = spec.zone_b_lights.banker_lamp;
  const bankerPos = new THREE.Vector3(...bankerDef.pos);
  const bankerBaseCol = kelvinToFireColor(bankerDef.kelvin).multiplyScalar(bankerDef.power * 0.62);
  const bankerCol = bankerBaseCol.clone();

  // Key-light shadow render targets (created before sharedUniforms so texture refs bind cleanly)
  const shadowCubeOpts = {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
    depthBuffer: true,
    stencilBuffer: false,
  };
  const shadowChandelierCube = new THREE.WebGLCubeRenderTarget(512, shadowCubeOpts);
  shadowChandelierCube.texture.colorSpace = THREE.NoColorSpace;
  const shadowParlorCube = new THREE.WebGLCubeRenderTarget(512, shadowCubeOpts);
  shadowParlorCube.texture.colorSpace = THREE.NoColorSpace;
  const shadowSpotAtlas = new THREE.WebGLRenderTarget(2048, 1024, {
    ...shadowCubeOpts,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  });
  shadowSpotAtlas.texture.colorSpace = THREE.NoColorSpace;

  const sharedUniforms = {
    uTime: { value: 0 },
    uGiEnabled: { value: 1.0 },
    uGiIntensity: { value: 0.68 },
    uStudyParlorGiScale: { value: 0.28 },
    uDebugPass: { value: 0 },
    uCameraPos: { value: new THREE.Vector3() },
    uCandlePos: { value: candlePosArr },
    uCandleCol: { value: candleColArr },
    uStudyLightsPos: { value: studyPosArr },
    uStudyLightsCol: { value: studyColArr },
    uBankerPos: { value: bankerPos },
    uBankerCol: { value: bankerCol },
    uHandEnabled: { value: 0.0 },
    uHandPos: { value: new THREE.Vector3() },
    uHandCol: { value: new THREE.Vector3(1.0, 0.38, 0.08) },
    uStudio: { value: 0.0 },
    uHandSpot: { value: 0.0 },
    uHandDir: { value: new THREE.Vector3(0, 0, -1) },
    uVplPos: { value: new THREE.Vector3() },
    uVplNormal: { value: new THREE.Vector3(0, 1, 0) },
    uVplCol: { value: new THREE.Vector3() },
    uGiShR: { value: giShR },
    uGiShG: { value: giShG },
    uGiShB: { value: giShB },
    uGiHearth: { value: giHearth },
    uHearthFlicker: { value: 1.0 },
    uGiMin: { value: new THREE.Vector3(...spec.gi_grid.min) },
    uGiMax: { value: new THREE.Vector3(...spec.gi_grid.max) },
    uShadowsEnabled: { value: 1.0 },
    uContactShadowsEnabled: { value: 1.0 },
    uShadowChandelier: { value: shadowChandelierCube.texture },
    uShadowParlor: { value: shadowParlorCube.texture },
    uShadowSpotAtlas: { value: shadowSpotAtlas.texture },
    uHearthShadowMat: { value: new THREE.Matrix4() },
    uHandShadowMat: { value: new THREE.Matrix4() },
    uChandelierShadowPos: { value: new THREE.Vector3(-0.22, 1.55, -5.38) },
    uHearthShadowPos: { value: new THREE.Vector3(5.98, 0.56, -10.88) },
    uParlorShadowPos: { value: new THREE.Vector3(...spec.zone_c_lights.pendant_lamp.pos) },
  };

  // =========================================================================
  // RENDER TARGETS (Linear RGBA16F HDR + Two-Pass Refraction + Volumetrics + Bloom)
  // =========================================================================
  let width = window.innerWidth;
  let height = window.innerHeight;
  const dpr = renderer.getPixelRatio();
  let rtW = Math.floor(width * dpr);
  let rtH = Math.floor(height * dpr);

  const rtOpts = {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  };

  const opaqueHDR = new THREE.WebGLRenderTarget(rtW, rtH, {
    ...rtOpts,
    depthBuffer: true,
    depthTexture: new THREE.DepthTexture(rtW, rtH, THREE.UnsignedIntType),
  });
  const refractionRT = new THREE.WebGLRenderTarget(rtW, rtH, { ...rtOpts, depthBuffer: false });
  const volumetricRT = new THREE.WebGLRenderTarget(Math.max(1, rtW >> 1), Math.max(1, rtH >> 1), { ...rtOpts, depthBuffer: false });
  const bloomA = new THREE.WebGLRenderTarget(Math.max(1, rtW >> 1), Math.max(1, rtH >> 1), { ...rtOpts, depthBuffer: false });
  const bloomB = new THREE.WebGLRenderTarget(Math.max(1, rtW >> 2), Math.max(1, rtH >> 2), { ...rtOpts, depthBuffer: false });
  const bloomC = new THREE.WebGLRenderTarget(Math.max(1, rtW >> 3), Math.max(1, rtH >> 3), { ...rtOpts, depthBuffer: false });
  const ssaoW = Math.max(1, rtW >> 1);
  const ssaoH = Math.max(1, rtH >> 1);
  const ssaoRT = new THREE.WebGLRenderTarget(ssaoW, ssaoH, { ...rtOpts, depthBuffer: false });
  const ssaoBlurRT = new THREE.WebGLRenderTarget(ssaoW, ssaoH, { ...rtOpts, depthBuffer: false });

  // =========================================================================
  // MATERIALS (Calibrated linear antique reflectances across Zones A, B & C)
  // =========================================================================
  const materials = {
    diamondFloor: createManorSurfaceMaterial(sharedUniforms, {
      ...texDiamond,
      rubbleAlbedo: texRubble.albedo,
      rubbleNormal: texRubble.normal,
      rubbleRough: texRubble.roughness,
      floorCausticAo,
      isFloor: true,
      normalStrength: 1.45,
      roughScale: 0.78,
      tint: 0x5c4f42,
      uvScale: [3.6, 5.4],
    }),
    frescoWall: createManorSurfaceMaterial(sharedUniforms, {
      ...texFresco,
      normalStrength: 1.35,
      roughScale: 1.0,
      tint: 0x8e7961,
    }),
    vaultCeiling: createManorSurfaceMaterial(sharedUniforms, {
      ...texVault,
      normalStrength: 1.45,
      roughScale: 0.98,
      tint: 0x7c6852,
    }),
    stuccoTrim: createManorSurfaceMaterial(sharedUniforms, {
      ...texFresco,
      normalStrength: 1.2,
      roughScale: 0.92,
      tint: 0x766450,
    }),
    shutteredWood: createManorSurfaceMaterial(sharedUniforms, {
      ...texWalnut,
      normalStrength: 1.2,
      roughScale: 0.85,
      tint: 0x7a6550,
    }),
    darkWood: createManorSurfaceMaterial(sharedUniforms, {
      ...texHardwood,
      normalStrength: 0.95,
      roughScale: 0.68,
      tint: 0x352014,
    }),
    darkVoid: createManorSurfaceMaterial(sharedUniforms, {
      ...texRubble,
      normalStrength: 0.4,
      roughScale: 1.0,
      tint: 0x050302,
    }),
    rubbleChunk: createManorSurfaceMaterial(sharedUniforms, {
      ...texRubble,
      normalStrength: 1.5,
      roughScale: 1.0,
      tint: 0x584839,
    }),
    // Zone B & Zone C Dedicated PBR Materials (distinct colors, textures, and surface responses)
    walnutBoiserie: createManorSurfaceMaterial(sharedUniforms, {
      ...texWalnut,
      normalStrength: 1.25,
      roughScale: 0.72,
      tint: 0x68422a,
    }),
    sageDamask: createManorSurfaceMaterial(sharedUniforms, {
      ...texDamask,
      normalStrength: 0.85,
      roughScale: 0.92,
      sheen: 0.28,
      tint: 0x9aa48e,
    }),
    hardwoodFloor: createManorSurfaceMaterial(sharedUniforms, {
      ...texHardwood,
      normalStrength: 1.15,
      roughScale: 0.56,
      tint: 0x6e492e,
    }),
    bookSpines: createManorSurfaceMaterial(sharedUniforms, {
      ...texBooks,
      normalStrength: 1.3,
      roughScale: 0.82,
      tint: 0x9c7b5c,
    }),
    persianRug: createManorSurfaceMaterial(sharedUniforms, {
      ...texRug,
      normalStrength: 1.1,
      roughScale: 1.0,
      sheen: 0.15,
      tint: 0xa46c60,
    }),
    oilPortrait: createManorSurfaceMaterial(sharedUniforms, {
      ...texPortrait,
      reveal: makeRevealTexture(), // numerals only the torch's raking beam shows
      normalStrength: 0.55,
      roughScale: 0.60,
      tint: 0xe2d2be,
    }),
    carvedLimestone: createManorSurfaceMaterial(sharedUniforms, {
      ...texLimestone,
      normalStrength: 1.1,
      roughScale: 0.92,
      tint: 0xdcccb6,
    }),
    greenLeather: createManorSurfaceMaterial(sharedUniforms, {
      ...texLeather,
      normalStrength: 0.25,
      roughScale: 0.45,
      tint: 0x264b30,
    }),
    oxbloodLeather: createManorSurfaceMaterial(sharedUniforms, {
      ...texLeather,
      normalStrength: 0.65,
      roughScale: 0.36,
      tint: 0x8c4234,
    }),
    damaskFabric: createManorSurfaceMaterial(sharedUniforms, {
      ...texDamask,
      normalStrength: 0.55,
      roughScale: 0.88,
      sheen: 0.20,
      tint: 0x4f583b,
    }),
    parchment: createManorSurfaceMaterial(sharedUniforms, {
      ...texVelvet,
      normalStrength: 0.12,
      roughScale: 0.90,
      tint: 0xe8d8b8,
    }),
    porcelain: createManorSurfaceMaterial(sharedUniforms, {
      ...texVelvet,
      normalStrength: 0.0,
      roughScale: 0.10,
      tint: 0xf4eee4,
    }),
    palmFrond: createManorSurfaceMaterial(sharedUniforms, {
      ...texPalm,
      normalStrength: 0.55,
      roughScale: 0.54,
      tint: 0x5c8046,
      doubleSided: true,
    }),
    velvetDrape: createManorSurfaceMaterial(sharedUniforms, {
      ...texVelvet,
      normalStrength: 0.32,
      roughScale: 0.92,
      sheen: 0.78,
      tint: 0xdac6ae,
      doubleSided: true,
    }),
    antiqueBrass: createOrmoluMetalMaterial(sharedUniforms, texBrass, false),
    darkBronze: createOrmoluMetalMaterial(sharedUniforms, texBronze, false),
    ormoluGold: createOrmoluMetalMaterial(sharedUniforms, texOrmolu, false),
    ormoluMetal: createOrmoluMetalMaterial(sharedUniforms, texOrmolu, false),
    wroughtIron: createOrmoluMetalMaterial(sharedUniforms, texOrmolu, true),
    meltedBeeswax: createMeltedBeeswaxMaterial(sharedUniforms, texBeeswax),
    charredWick: createCharredWickMaterial(sharedUniforms),
    candleFlame: createCandleFlameMaterial(sharedUniforms),
    refractCrystal: createRefractCrystalMaterial(sharedUniforms, refractionRT.texture),
    hearthFire: createHearthFireMaterial(sharedUniforms),
    emberBed: createEmberBedMaterial(sharedUniforms),
    warmEmitter: createWarmEmitterMaterial(sharedUniforms),
    amberGlass: createAmberGlassMaterial(sharedUniforms),
  };
  materials.refractCrystal.uniforms.uResolution.value.set(rtW, rtH);

  // =========================================================================
  // BUILD SCENES (Opaque, Flames, Transparent Crystals, Dust Motes)
  // =========================================================================
  setStatus('Synthesizing Grand Chamber, Library Study & Parlor Alcove...');
  const opaqueScene = new THREE.Scene();
  const flameScene = new THREE.Scene();
  const crystalScene = new THREE.Scene();
  const motesScene = new THREE.Scene();

  opaqueScene.add(buildGrandChamber(materials));

  const { opaqueGroup, flameGroup, crystalGroup } = buildCollapsedChandelier(spec, materials);
  opaqueScene.add(opaqueGroup);
  flameScene.add(flameGroup);
  crystalScene.add(crystalGroup);

  const studyParlor = buildStudyAndParlor(spec, materials);
  opaqueScene.add(studyParlor.opaqueGroup);
  flameScene.add(studyParlor.flameGroup);

  // Interactive Handheld Candle / Chamberstick
  const handheld = buildHandheldCandle(materials);
  handheld.root.visible = false;
  handheld.flameHolder.visible = false;
  opaqueScene.add(handheld.root);
  flameScene.add(handheld.flameHolder);

  // Instanced Contact Shadow Blobs (1 draw call for all grounded props across Zones A, B, C)
  const contactShadowScene = new THREE.Scene();
  contactShadowScene.add(buildContactShadows(createContactShadowMaterial(sharedUniforms)));

  // 3D Floating Illuminated Dust Motes around the Chandelier, Study Hearth & Parlor Pendant
  const moteCount = 620;
  const motePos = new Float32Array(moteCount * 3);
  const moteSeeds = new Float32Array(moteCount);
  let mSeed = 424242;
  const mRand = () => { mSeed = (mSeed * 1664525 + 1013904223) >>> 0; return mSeed / 4294967296; };
  for (let i = 0; i < moteCount; i++) {
    if (i < 280) {
      // Zone A collapsed chandelier waterfall
      motePos[i * 3 + 0] = -0.1 + (mRand() - 0.5) * 4.4;
      motePos[i * 3 + 1] = 0.2 + mRand() * 3.8;
      motePos[i * 3 + 2] = -5.3 + (mRand() - 0.5) * 4.6;
    } else if (i < 420) {
      // Zone A hall general
      motePos[i * 3 + 0] = (mRand() - 0.5) * 7.0;
      motePos[i * 3 + 1] = 0.2 + mRand() * 4.8;
      motePos[i * 3 + 2] = -0.8 - mRand() * 9.8;
    } else if (i < 530) {
      // Zone B Study (hearth & banker lamp light pools)
      motePos[i * 3 + 0] = 4.6 + mRand() * 4.2;
      motePos[i * 3 + 1] = 0.25 + mRand() * 2.8;
      motePos[i * 3 + 2] = -10.9 + mRand() * 4.8;
    } else {
      // Zone C Parlor (pendant & parlor candle pools)
      motePos[i * 3 + 0] = 4.8 + mRand() * 3.8;
      motePos[i * 3 + 1] = 0.25 + mRand() * 2.7;
      motePos[i * 3 + 2] = -4.2 + mRand() * 3.6;
    }
    moteSeeds[i] = mRand();
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeeds, 1));
  motesScene.add(new THREE.Points(moteGeo, createDustMotesMaterial(sharedUniforms)));

  // =========================================================================
  // FULLSCREEN QUAD POST-PROCESSING PIPELINE
  // =========================================================================
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postQuadGeo = new THREE.PlaneGeometry(2, 2);

  const blitMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: { uTex: { value: opaqueHDR.texture } },
    vertexShader: `out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `precision highp float; uniform sampler2D uTex; in vec2 vUv; out vec4 fragColor; void main() { fragColor = texture(uTex, vUv); }`,
  });
  const shadowDepthMat = createShadowDepthMaterial();
  const gtaoMat = createGtaoMaterial(opaqueHDR.depthTexture);
  gtaoMat.uniforms.uResolution.value.set(ssaoW, ssaoH);
  const gtaoBlurMat = createGtaoBlurMaterial();
  const volMat = createVolumetricDustMaterial(sharedUniforms, opaqueHDR.depthTexture);
  const bloomExtractMat = createBloomExtractMaterial();
  const kawaseMat = createKawaseBlurMaterial();
  const compositeMat = createAgxCompositeMaterial();
  compositeMat.uniforms.uSceneHDR.value = opaqueHDR.texture;
  compositeMat.uniforms.uSsaoTex.value = ssaoRT.texture;
  compositeMat.uniforms.uVolumetricTex.value = volumetricRT.texture;
  compositeMat.uniforms.uBloomTexA.value = bloomA.texture;
  compositeMat.uniforms.uBloomTexB.value = bloomC.texture;
  compositeMat.uniforms.uResolution.value.set(rtW, rtH);

  const postMesh = new THREE.Mesh(postQuadGeo, blitMat);
  const postScene = new THREE.Scene();
  postScene.add(postMesh);

  // =========================================================================
  // CAMERA, FIRST-PERSON WALKTHROUGH & CINEMATIC VIEWPOINTS
  // =========================================================================
  const camera = new THREE.PerspectiveCamera(48, width / height, 0.05, 40.0);
  let yaw = 0;
  let pitch = 0;
  let activeViewpoint = 0;
  let held = null;         // null | 'candle' | 'flashlight' | 'lantern'
  let lastHeld = 'candle'; // what F brings back
  let heldTorch = null;
  let heldLantern = null;
  let interact = null;
  let bag = null;
  let puzzle = null;
  // Anything that takes over the screen and keys: the bag, or the brass box's dial panel.
  const uiOpen = () => !!bag?.isOpen() || !!puzzle?.isModal();
  const sound = createSound();
  let giEnabled = true;
  let re4Mood = true;
  let postEnabled = true;
  let aoEnabled = true;
  let shadowsEnabled = true;
  let contactEnabled = true;
  let debugPass = 0;
  let exposure = 0.94;
  let paused = false;
  let lastFrameMs = 16.6;
  let flameScale = 1.0;
  let handScale = 1.0;
  compositeMat.uniforms.uExposure.value = exposure;

  // Viewpoints and setCamera() leave the camera "posed" exactly where they put it.
  // The first movement key drops it into the player's body at the nearest spot you can stand.
  let walkMap = null;
  let panel = null;
  let posed = true;
  let freeCam = false;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let headBob = !reduceMotion;
  let eyeHeight = 1.6;
  let walkFov = 55;
  const player = { x: 0, z: 0, eye: 1.6, offX: 0, offZ: 0, vx: 0, vz: 0, bob: 0 };

  function setAO(on) {
    aoEnabled = !!on;
    compositeMat.uniforms.uSsaoEnabled.value = aoEnabled ? 1.0 : 0.0;
    updateHUD();
  }

  function setShadows(on) {
    shadowsEnabled = !!on;
    sharedUniforms.uShadowsEnabled.value = shadowsEnabled ? 1.0 : 0.0;
    updateHUD();
  }

  function setContactShadows(on) {
    contactEnabled = !!on;
    sharedUniforms.uContactShadowsEnabled.value = contactEnabled ? 1.0 : 0.0;
    updateHUD();
  }

  function setRE4Mood(on) {
    re4Mood = !!on;
    sharedUniforms.uStudyParlorGiScale.value = re4Mood ? 0.28 : 1.0;
    compositeMat.uniforms.uSplitToneStrength.value = re4Mood ? 0.78 : 0.0;
    compositeMat.uniforms.uShadowToe.value = re4Mood ? 1.24 : 1.14;
    updateHUD();
  }

  function setPostEnabled(on) {
    postEnabled = !!on;
    compositeMat.uniforms.uPostEnabled.value = postEnabled ? 1.0 : 0.0;
    updateHUD();
  }

  function applyViewpoint(idx) {
    interact?.resetZoom();
    posed = true;
    activeViewpoint = ((idx % VIEWPOINTS.length) + VIEWPOINTS.length) % VIEWPOINTS.length;
    const vp = VIEWPOINTS[activeViewpoint];
    camera.fov = vp.fov;
    camera.updateProjectionMatrix();
    camera.position.copy(vp.pos);
    const dir = vp.look.clone().sub(vp.pos).normalize();
    pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
    yaw = Math.atan2(-dir.x, -dir.z);
    updateHUD();
  }

  // Keyboard & mouse controls
  const keys = new Set();
  let dragging = false;
  let lastX = 0, lastY = 0;

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || interact?.isExamining() || uiOpen()) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('mouseup', () => { dragging = false; });
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas) {
      yaw -= e.movementX * 0.0022 / camera.zoom;
      pitch = Math.max(-1.35, Math.min(1.35, pitch - e.movementY * 0.0022 / camera.zoom));
    } else if (dragging) {
      yaw -= (e.clientX - lastX) * 0.0035 / camera.zoom;
      pitch = Math.max(-1.35, Math.min(1.35, pitch - (e.clientY - lastY) * 0.0035 / camera.zoom));
      lastX = e.clientX;
      lastY = e.clientY;
    }
  });
  canvas.addEventListener('dblclick', () => {
    if (interact?.isExamining() || uiOpen() || interact?.isHovering()) return;
    canvas.requestPointerLock?.();
  });

  function updateHUD() {
    panel?.sync();
  }

  function setHeld(kind) {
    if (kind && kind !== held) sound.play(`equip-${kind}`);
    held = kind;
    if (kind) lastHeld = kind;
    sharedUniforms.uHandEnabled.value = held ? 1.0 : 0.0;
    sharedUniforms.uHandSpot.value = held === 'flashlight' ? 1.0 : 0.0;
    handheld.root.visible = held === 'candle';
    handheld.flameHolder.visible = held === 'candle';
    if (heldTorch) heldTorch.visible = held === 'flashlight';
    if (heldLantern) heldLantern.visible = held === 'lantern';
    bag?.refresh();
    updateHUD();
  }

  function setHandheld(on) {
    setHeld(on ? 'candle' : (held === 'candle' ? null : held));
  }

  function setGI(on) {
    giEnabled = !!on;
    sharedUniforms.uGiEnabled.value = giEnabled ? 1.0 : 0.0;
    updateHUD();
  }

  function setDebugPass(p) {
    debugPass = p;
    sharedUniforms.uDebugPass.value = p;
    compositeMat.uniforms.uDebugPass.value = p;
    updateHUD();
  }

  function setExposure(v) {
    exposure = v;
    compositeMat.uniforms.uExposure.value = v;
    updateHUD();
  }

  window.addEventListener('keydown', (e) => {
    // macOS never sends keyup for keys that are held while Cmd is down.
    if (e.key === 'Meta') { keys.clear(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('select')) return;
    if (puzzle?.handleKey(e) || interact?.handleKey(e) || bag?.handleKey(e)) { keys.clear(); return; }
    // Movement tracks physical keys (e.code) so WASD works on any layout; letter shortcuts use e.key.
    keys.add(e.code);
    const k = e.key.toLowerCase();
    if (e.repeat && k !== '[' && k !== ']') return;
    if (/^Digit[1-8]$/.test(e.code)) applyViewpoint(Number(e.code.slice(5)) - 1);
    else if (k === 'g') setGI(!giEnabled);
    else if (k === 'r') setRE4Mood(!re4Mood);
    else if (k === 'p') setPostEnabled(!postEnabled);
    else if (k === 'o') setAO(!aoEnabled);
    else if (k === 'k') setShadows(!shadowsEnabled);
    else if (k === 'c') setContactShadows(!contactEnabled);
    else if (k === 'v') setDebugPass((debugPass + 1) % PASS_NAMES.length);
    else if (k === 'f') setHeld(held ? null : lastHeld);
    else if (k === ']') setExposure(Math.min(3.0, exposure + 0.12));
    else if (k === '[') setExposure(Math.max(0.3, exposure - 0.12));
    else if (k === 'h') panel?.toggle();
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Meta') keys.clear();
    else keys.delete(e.code);
  });
  window.addEventListener('blur', () => keys.clear());

  window.addEventListener('resize', () => {
    width = window.innerWidth;
    height = window.innerHeight;
    renderer.setSize(width, height);
    rtW = Math.floor(width * dpr);
    rtH = Math.floor(height * dpr);
    const halfW = Math.max(1, rtW >> 1);
    const halfH = Math.max(1, rtH >> 1);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    opaqueHDR.setSize(rtW, rtH);
    refractionRT.setSize(rtW, rtH);
    volumetricRT.setSize(halfW, halfH);
    bloomA.setSize(halfW, halfH);
    bloomB.setSize(Math.max(1, rtW >> 2), Math.max(1, rtH >> 2));
    bloomC.setSize(Math.max(1, rtW >> 3), Math.max(1, rtH >> 3));
    ssaoRT.setSize(halfW, halfH);
    ssaoBlurRT.setSize(halfW, halfH);
    gtaoMat.uniforms.uResolution.value.set(halfW, halfH);
    materials.refractCrystal.uniforms.uResolution.value.set(rtW, rtH);
    compositeMat.uniforms.uResolution.value.set(rtW, rtH);
  });

  // Expose deterministic inspection API for visual audit
  window.__MANOR__ = {
    setViewpoint: (i) => applyViewpoint(i),
    setCamera: (px, py, pz, lx, ly, lz, fov = 45) => {
      posed = true;
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.position.set(px, py, pz);
      const dir = new THREE.Vector3(lx - px, ly - py, lz - pz).normalize();
      pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
      yaw = Math.atan2(-dir.x, -dir.z);
    },
    setDebugPass,
    setGI,
    setRE4Mood,
    setPost: setPostEnabled,
    setAO,
    setShadows,
    setContactShadows,
    setHandheld,
    setHeld,
    setExposure,
    toggleHUD: (show) => {
      document.getElementById('hud')?.classList.toggle('hidden', !show);
    },
    setPaused: (p) => { paused = !!p; },
    getPerfStats: () => ({
      calls: frameCalls,
      triangles: frameTris,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      frameMs: Number(lastFrameMs.toFixed(2)),
    }),
  };

  let frameCalls = 0;
  let frameTris = 0;

  // =========================================================================
  // PHASE 2 KEY-LIGHT SHADOW MAP BAKERS (OpenGL Table 8.19 Cube + DPR-Safe Spot Atlas)
  // =========================================================================
  const CUBE_FACES = [
    { dir: [1, 0, 0], up: [0, -1, 0] },
    { dir: [-1, 0, 0], up: [0, -1, 0] },
    { dir: [0, 1, 0], up: [0, 0, 1] },
    { dir: [0, -1, 0], up: [0, 0, -1] },
    { dir: [0, 0, 1], up: [0, -1, 0] },
    { dir: [0, 0, -1], up: [0, -1, 0] },
  ];
  const cubeFaceCam = new THREE.PerspectiveCamera(90, 1.0, 0.25, 15.0);
  const handShadowCam = new THREE.PerspectiveCamera(110, 1.0, 0.18, 12.0);

  function renderShadowCube(cubeRT, lightPos, near, far) {
    cubeFaceCam.near = near;
    cubeFaceCam.far = far;
    cubeFaceCam.updateProjectionMatrix();
    cubeFaceCam.position.copy(lightPos);

    const prevOverride = opaqueScene.overrideMaterial;
    opaqueScene.overrideMaterial = shadowDepthMat;
    shadowDepthMat.uniforms.uShadowLightPos.value.copy(lightPos);
    shadowDepthMat.uniforms.uShadowFar.value = far;

    for (let f = 0; f < 6; f++) {
      const cfg = CUBE_FACES[f];
      cubeFaceCam.up.set(cfg.up[0], cfg.up[1], cfg.up[2]);
      cubeFaceCam.lookAt(lightPos.x + cfg.dir[0], lightPos.y + cfg.dir[1], lightPos.z + cfg.dir[2]);
      cubeFaceCam.updateMatrixWorld(true);
      renderer.setRenderTarget(cubeRT, f);
      renderer.setClearColor(0xffffff, 1);
      renderer.clear(true, true, false);
      renderer.render(opaqueScene, cubeFaceCam);
    }

    opaqueScene.overrideMaterial = prevOverride;
    renderer.setRenderTarget(null);
  }

  // The handheld shadow is redrawn every frame. Drawing opaqueScene there costs one call per
  // prop, so static casters are merged once into one position-only mesh per zone.
  function buildHandShadowScene() {
    opaqueScene.updateMatrixWorld(true);
    const scene = new THREE.Scene();
    const zones = [0, 1, 2].map(() => ({ pos: [], idx: [] }));
    const world = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const append = (geo, matrix) => {
      if (!geo.boundingBox) geo.computeBoundingBox();
      geo.boundingBox.getCenter(v).applyMatrix4(matrix);
      const zone = zones[v.x < 3.92 ? 0 : (v.z < -5.20 ? 1 : 2)];
      const p = geo.getAttribute('position');
      const base = zone.pos.length / 3;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(matrix);
        zone.pos.push(v.x, v.y, v.z);
      }
      const n = geo.index ? geo.index.count : p.count;
      for (let i = 0; i < n; i++) zone.idx.push(base + (geo.index ? geo.index.getX(i) : i));
    };
    const visit = (o) => {
      if (o === handheld.root || !o.visible) return;
      if (o.isMesh && o.userData.dynamicShadowCaster) {
        const proxy = new THREE.Mesh(o.geometry, shadowDepthMat);
        proxy.matrixAutoUpdate = false;
        proxy.matrix.copy(o.matrixWorld);
        proxy.frustumCulled = false;
        scene.add(proxy);
      } else if (o.isInstancedMesh) {
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, world);
          append(o.geometry, world.premultiply(o.matrixWorld));
        }
      } else if (o.isMesh) {
        append(o.geometry, o.matrixWorld);
      }
      o.children.forEach(visit);
    };
    visit(opaqueScene);
    for (const [zoneId, zone] of zones.entries()) {
      if (!zone.idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(zone.pos, 3));
      geo.setIndex(new THREE.Uint32BufferAttribute(zone.idx, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, shadowDepthMat);
      mesh.userData.eastWing = zoneId > 0;
      scene.add(mesh);
    }
    return scene;
  }

  function renderSpotShadowHalf(halfIndex, spotCam, lightPos, far, outMat4, casterScene = opaqueScene) {
    const xOff = halfIndex === 0 ? 0 : 1024;
    shadowSpotAtlas.viewport.set(xOff, 0, 1024, 1024);
    shadowSpotAtlas.scissor.set(xOff, 0, 1024, 1024);
    shadowSpotAtlas.scissorTest = true;

    const prevOverride = casterScene.overrideMaterial;
    casterScene.overrideMaterial = shadowDepthMat;
    shadowDepthMat.uniforms.uShadowLightPos.value.copy(lightPos);
    shadowDepthMat.uniforms.uShadowFar.value = far;

    renderer.setRenderTarget(shadowSpotAtlas);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear(true, true, false);
    renderer.render(casterScene, spotCam);

    spotCam.matrixWorldInverse.copy(spotCam.matrixWorld).invert();
    outMat4.multiplyMatrices(spotCam.projectionMatrix, spotCam.matrixWorldInverse);
    casterScene.overrideMaterial = prevOverride;
    renderer.setRenderTarget(null);
  }

  function bakeStaticShadows() {
    opaqueScene.updateMatrixWorld(true);
    const prevHandVis = handheld.root.visible;
    handheld.root.visible = false;

    // 1. Zone A Chandelier cubemap (hide chandelier mesh so hero filigree does not self-shadow)
    const prevChVis = opaqueGroup.visible;
    opaqueGroup.visible = false;
    renderShadowCube(shadowChandelierCube, sharedUniforms.uChandelierShadowPos.value, 0.25, 15.0);
    opaqueGroup.visible = prevChVis;

    // 2. Zone C Parlor Pendant cubemap (near=0.34 clears amber glass pendant shade & crown)
    renderShadowCube(shadowParlorCube, sharedUniforms.uParlorShadowPos.value, 0.34, 11.0);

    // 3. Zone B Hearth Spot Shadow (left half [0..1024] of 2048x1024 atlas)
    const hearthCam = new THREE.PerspectiveCamera(116, 1.0, 0.28, 10.5);
    hearthCam.position.copy(sharedUniforms.uHearthShadowPos.value);
    hearthCam.lookAt(6.85, 0.55, -7.80);
    hearthCam.updateMatrixWorld(true);
    renderSpotShadowHalf(0, hearthCam, sharedUniforms.uHearthShadowPos.value, 10.5, sharedUniforms.uHearthShadowMat.value);

    // 4. Clear right half [1024..2048] (handheld) to 1.0 normalized depth
    shadowSpotAtlas.viewport.set(1024, 0, 1024, 1024);
    shadowSpotAtlas.scissor.set(1024, 0, 1024, 1024);
    shadowSpotAtlas.scissorTest = true;
    renderer.setRenderTarget(shadowSpotAtlas);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear(true, true, false);
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 1);

    handheld.root.visible = prevHandVis;
  }

  // The hall's locked door goes in before the walk map so it is solid. (The leaf is not rebuilt when it opens.)
  const hallDoor = buildDoor(materials);
  opaqueScene.add(hallDoor.group);

  walkMap = buildWalkMap([opaqueScene, crystalScene]);
  bakeStaticShadows();
  const handShadowScene = buildHandShadowScene();

  // Added after the collision map and the baked shadows, so picking something up leaves nothing behind.
  const items = buildItems(materials, sharedUniforms, handheld.root);
  const progress = loadProgress();
  // Things the player already took in an earlier visit are not placed again.
  for (const def of items) if (def.place && !progress.bag.includes(def.id)) opaqueScene.add(def.object);
  heldTorch = buildFlashlight(materials);
  heldTorch.visible = false;
  opaqueScene.add(heldTorch);
  heldLantern = buildLantern(materials, sharedUniforms, true);
  heldLantern.visible = false;
  opaqueScene.add(heldLantern);

  const examiner = createExaminer(renderer, sharedUniforms);
  const hudRoot = document.getElementById('hud');
  interact = createInteraction({
    renderer, camera, canvas, scene: opaqueScene, opaqueHDR, hud: hudRoot, examiner, sound,
    ignore: [handheld.root, heldTorch, heldLantern],
    isBagOpen: uiOpen,
    onTake: (def) => {
      if (!bag.add(def)) return;
      opaqueScene.remove(def.object);
      interact.removeTarget(def.object);
      sound.play('pickup');
      puzzle?.onTaken(def);
    },
  });
  const examinable = [];
  opaqueScene.traverse((o) => { if (o.userData.examine) examinable.push(o); });
  interact.setTargets(examinable);
  bag = createBag({
    hud: hudRoot, canvas, examiner, sound,
    getEquipped: () => held,
    equip: setHeld,
    examine: interact.examine,
    isBlocked: () => interact.isExamining() || !!puzzle?.isModal(),
    canUse: (def) => !!puzzle?.hasUse(def.id),
    onUse: (def) => puzzle.beginUse(def),
  });
  for (const def of items) if (def.startInBag) bag.add(def, false);
  for (const id of progress.bag) {
    const def = items.find((d) => d.id === id);
    if (def && !def.startInBag) bag.add(def, false);
  }
  puzzle = createPuzzle({ scene: opaqueScene, hud: hudRoot, interact, bag, sound, items, door: hallDoor, materials, progress });

  const DEFAULTS = {
    exposure: 0.94, flames: 1, gi: true, giIntensity: 0.68, handheld: false, handBrightness: 1,
    re4: true, post: true, ao: true, shadows: true, contact: true, debugPass: 0,
    fov: 55, eyeHeight: 1.6, headBob: !reduceMotion, freeCam: false, hints: true,
  };
  const setters = {
    exposure: setExposure,
    flames: (v) => { flameScale = v; bankerCol.copy(bankerBaseCol).multiplyScalar(v); },
    gi: setGI,
    giIntensity: (v) => { sharedUniforms.uGiIntensity.value = v; },
    handheld: setHandheld,
    handBrightness: (v) => { handScale = v; },
    re4: setRE4Mood,
    post: setPostEnabled,
    ao: setAO,
    shadows: setShadows,
    contact: setContactShadows,
    debugPass: setDebugPass,
    fov: (v) => { walkFov = v; camera.fov = v; camera.updateProjectionMatrix(); },
    eyeHeight: (v) => { eyeHeight = v; },
    headBob: (v) => { headBob = !!v; },
    freeCam: (v) => { freeCam = !!v; posed = true; },
    hints: (v) => interact.setHints(v),
    soundOn: (v) => sound.setEnabled(v),
    volume: (v) => sound.setVolume(v),
  };
  panel = createPanel(document.getElementById('hud'), {
    viewpoints: VIEWPOINTS.map((vp) => vp.name),
    passes: PASS_NAMES,
    sound,
    get: () => ({
      exposure, flames: flameScale, gi: giEnabled, giIntensity: sharedUniforms.uGiIntensity.value,
      handheld: held === 'candle', handBrightness: handScale,
      hints: interact.getHints(), soundOn: sound.getEnabled(), volume: sound.getVolume(), re4: re4Mood, post: postEnabled, ao: aoEnabled,
      shadows: shadowsEnabled, contact: contactEnabled, debugPass, fov: Math.round(camera.fov),
      eyeHeight, headBob, freeCam, viewpoint: posed ? activeViewpoint : -1,
    }),
    set: (key, value) => { setters[key](value); updateHUD(); },
    goTo: applyViewpoint,
    newGame: () => puzzle.newGame(),
    reset: () => {
      setHeld(null);
      for (const [key, value] of Object.entries(DEFAULTS)) {
        if (key === 'fov') walkFov = value; else setters[key](value);
      }
      updateHUD();
    },
  });
  window.__MANOR__.getPlayer = () => ({
    x: camera.position.x, y: camera.position.y, z: camera.position.z, posed, freeCam,
  });
  window.__MANOR__.walkMap = walkMap;
  window.__MANOR__.interact = () => ({ ...interact.state(), bag: bag.ids(), bagOpen: bag.isOpen(), held, sound: sound.state() });
  window.__MANOR__.project = (x, y, z) => {
    const p = new THREE.Vector3(x, y, z).project(camera);
    return [(p.x + 1) * 0.5 * window.innerWidth, (1 - p.y) * 0.5 * window.innerHeight];
  };
  window.__MANOR__.examineAudit = () => interact.audit();
  window.__MANOR__.puzzleState = () => puzzle.snapshot();
  window.__MANOR__.giveItem = (id) => puzzle.give(id);
  window.__MANOR__.puzzle = puzzle;
  import('./portraitClue.js').then((m) => { window.__MANOR__.portraitClue = m.portraitClueState; window.__MANOR__.portraitReveal = m.revealAmount; });
  // Test hook: the held object's bounds on screen, in normalised device coordinates (-1..1), or null when nothing is held.
  window.__MANOR__.heldScreenBox = () => {
    const obj = held === 'flashlight' ? heldTorch : held === 'lantern' ? heldLantern : held === 'candle' ? handheld.root : null;
    if (!obj) return null;
    camera.updateMatrixWorld(); obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
      lo[0] = Math.min(lo[0], v.x); lo[1] = Math.min(lo[1], v.y); hi[0] = Math.max(hi[0], v.x); hi[1] = Math.max(hi[1], v.y);
    }
    return { x0: lo[0], y0: lo[1], x1: hi[0], y1: hi[1] };
  };
  window.__MANOR__.setItemsVisible = (on) => { for (const d of items) if (d.place) d.object.visible = on; };
  applyViewpoint(0);
  document.getElementById('loading-overlay')?.classList.add('done');

  // =========================================================================
  // MAIN REAL-TIME RENDER LOOP
  // =========================================================================
  let prevTime = performance.now();
  let walkCycle = 0;
  let lastStep = 0;
  let fpsAccum = 0, fpsFrames = 0;
  const fpsEl = document.getElementById('hud-fps');

  const handFlamePos = new THREE.Vector3();
  const handCamDir = new THREE.Vector3(0, 0, -1);

  function animate(now) {
    if (paused) return;
    requestAnimationFrame(animate);
    const rawDtMs = Math.max(0.0, now - prevTime);
    if (rawDtMs > 0.0 && rawDtMs < 500.0) {
      lastFrameMs = lastFrameMs * 0.9 + rawDtMs * 0.1;
    }
    const dt = Math.min(0.05, rawDtMs * 0.001);
    prevTime = now;
    const t = now * 0.001;

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.5 && fpsEl) {
      fpsEl.textContent = `${Math.round(fpsFrames / fpsAccum)} FPS`;
      fpsAccum = 0;
      fpsFrames = 0;
    }

    // Movement: a walking body by default, the old fly camera when "Free camera" is on.
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const move = new THREE.Vector3();
    if (keys.has('KeyW')) move.add(forward);
    if (keys.has('KeyS')) move.sub(forward);
    if (keys.has('KeyD')) move.add(right);
    if (keys.has('KeyA')) move.sub(right);
    if (interact.isExamining() || uiOpen()) move.set(0, 0, 0);
    const moving = move.lengthSq() > 0;
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3.2 : 1.75;
    if (moving) move.normalize().multiplyScalar(speed);

    if (freeCam) {
      camera.position.addScaledVector(move, dt);
      if (moving) walkCycle += dt * 7.0;
      if (keys.has('KeyE')) camera.position.y += speed * 0.7 * dt;
      if (keys.has('KeyQ')) camera.position.y -= speed * 0.7 * dt;
      camera.position.x = Math.max(-3.75, Math.min(9.75, camera.position.x));
      camera.position.y = Math.max(0.1, Math.min(4.85, camera.position.y));
      camera.position.z = Math.max(-11.3, Math.min(-0.1, camera.position.z));
    } else {
      if (posed && moving) {
        const [sx, sz] = walkMap.nearestStand(camera.position.x, camera.position.z);
        Object.assign(player, {
          x: sx, z: sz, eye: camera.position.y, vx: 0, vz: 0, bob: 0,
          offX: camera.position.x - sx, offZ: camera.position.z - sz,
        });
        posed = false;
        updateHUD();
      }
      if (!posed && dt > 0) {
        const grip = 1 - Math.exp(-dt * 14);
        player.vx += (move.x - player.vx) * grip;
        player.vz += (move.z - player.vz) * grip;
        const [nx, nz] = walkMap.move(player.x, player.z, player.vx * dt, player.vz * dt);
        const walked = Math.hypot(nx - player.x, nz - player.z);
        player.vx = (nx - player.x) / dt;
        player.vz = (nz - player.z) / dt;
        player.x = nx;
        player.z = nz;
        walkCycle += walked * 4.0;
        const step = Math.floor(walkCycle / (Math.PI * 0.85));
        if (step !== lastStep) {
          lastStep = step;
          if (walked > 0.002) sound.play('footstep');
        }

        const settle = Math.exp(-dt * 8);
        player.offX *= settle;
        player.offZ *= settle;
        player.eye += (eyeHeight - player.eye) * (1 - settle);
        const bobTarget = headBob ? Math.min(1, walked / dt / 1.75) : 0;
        player.bob += (bobTarget - player.bob) * (1 - settle);
        camera.position.set(
          player.x + player.offX,
          player.eye + Math.sin(walkCycle * 2.0) * 0.012 * player.bob,
          player.z + player.offZ
        );
        if (Math.abs(camera.fov - walkFov) > 0.01) {
          camera.fov += (walkFov - camera.fov) * (1 - settle);
          camera.updateProjectionMatrix();
          updateHUD();
        }
      }
    }

    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
    camera.updateMatrixWorld();
    puzzle.update(dt);
    interact.update(dt, keys);

    sharedUniforms.uTime.value = t;
    sharedUniforms.uCameraPos.value.copy(camera.position);
    compositeMat.uniforms.uTime.value = t;
    studyParlor.updateCurtain(camera.position, dt, t);

    // Animate per-candle organic convection flicker on all 32 Zone A fire emitters
    for (let i = 0; i < NUM_SPEC_CANDLES; i++) {
      const ph = repCandles[i].phase;
      const fl = 1.0 + 0.065 * Math.sin(t * 6.2 + ph) + 0.038 * Math.sin(t * 14.8 + ph * 2.1);
      candleColArr[i].copy(candleBaseColArr[i]).multiplyScalar(fl * flameScale);
    }

    // Animate Zone B & Zone C lights + live 4-bounce dynamic hearth fire GI channel!
    const hearthWave = 1.0 + 0.14 * Math.sin(t * 8.4 + 0.7) + 0.09 * Math.sin(t * 17.3 + 2.1) + 0.05 * Math.cos(t * 25.1);
    sharedUniforms.uHearthFlicker.value = hearthWave;
    for (let i = 0; i < NUM_STUDY_LIGHTS; i++) {
      const def = studyLightDefs[i];
      let fl = 1.0;
      if (def.kind === 'hearth') {
        fl = 1.0 + 0.16 * Math.sin(t * 9.2 + def.phase) + 0.11 * Math.sin(t * 19.6 + def.phase * 1.9);
      } else if (def.kind === 'study_ch' || def.kind === 'parlor_candle') {
        fl = 1.0 + 0.045 * Math.sin(t * 5.8 + def.phase) + 0.025 * Math.sin(t * 13.4 + def.phase * 2.3);
      }
      studyColArr[i].copy(studyBaseColArr[i]).multiplyScalar(fl * flameScale);
    }

    // Update Interactive Handheld Candle & Live 1-Bounce Dynamic VPL
    if (held) {
      const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      const swayX = Math.sin(walkCycle) * 0.012 + Math.sin(t * 1.4) * 0.004;
      const swayY = Math.abs(Math.cos(walkCycle)) * 0.010 + Math.cos(t * 1.9) * 0.003;

      // Zooming narrows the view, so the hand moves in with it and stays at the same spot on screen.
      // The hand sits well off the view axis (a flame next to the eye hides its own shadows behind the casters), but never
      // past a fixed share of the half-view: at a narrow field of view or a narrow window the old fixed offset
      // (0.41 m right, 0.31 m down) fell outside the picture or under the control panel.
      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5) / camera.zoom;
      const halfW = halfH * camera.aspect;
      // A narrow lens or a narrow window makes anything held look huge or cuts it off, so the hand backs off to keep the
      // same share of the view (reference: 55 degrees at 16:9), up to 1.2 m.
      const handDist = Math.min(1.2, 0.50 * Math.max(1, 0.52 / halfH, 0.92 / halfW));
      // Anchored 44% of the half-width to the right, and 95% of the half-height down (the old 55% plus another 20% of the
      // screen height): held items live in the lower right and are not in the middle of the picture. Their base touches the
      // bottom edge, as a viewmodel does.
      const HAND_NDC_X = 0.44, HAND_NDC_Y = 0.95;
      const handRight = Math.min(0.41 / camera.zoom, HAND_NDC_X * halfW * handDist);
      const handDown = HAND_NDC_Y * halfH * handDist;
      const basePos = camera.position.clone()
        .addScaledVector(camDir, handDist)
        .addScaledVector(camRight, handRight + swayX / camera.zoom)
        .addScaledVector(camUp, -handDown + swayY / camera.zoom);

      handheld.root.position.copy(basePos);
      handheld.root.rotation.set(0, yaw - 0.35, 0); // Chamberstick always stays upright due to gravity!
      handheld.flameHolder.position.copy(basePos);
      handheld.flameHolder.rotation.set(0, yaw - 0.35, 0);

      let hFlameWorld, handFlux;
      if (held === 'flashlight') {
        const aim = camera.position.clone().addScaledVector(camDir, 4.0).sub(basePos).normalize();
        heldTorch.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), aim);
        heldTorch.position.copy(basePos);
        hFlameWorld = basePos.clone().addScaledVector(aim, 0.13);
        sharedUniforms.uHandDir.value.copy(aim);
        handFlux = new THREE.Vector3(1.0, 0.80, 0.52).multiplyScalar(11.0 * handScale);
      } else if (held === 'lantern') {
        // Hangs from its bail: it sways a little with the walk, upright otherwise.
        heldLantern.position.copy(basePos).y += 0.05;
        heldLantern.rotation.set(Math.sin(t * 1.3) * 0.012 + swayY * 1.5, yaw - 0.35, swayX * 2.2, 'YXZ');
        hFlameWorld = heldLantern.position.clone();
        hFlameWorld.y += LANTERN_FLAME_Y;
        // Steadier, more yellow and a little stronger than the candle.
        const lFlicker = 1.0 + 0.022 * Math.sin(t * 3.1 + 0.6) + 0.012 * Math.sin(t * 8.3);
        handFlux = new THREE.Vector3(1.0, 0.47, 0.12).multiplyScalar(4.5 * handScale * lFlicker);
      } else {
        hFlameWorld = basePos.clone().add(handheld.localFlameOffset);
        const hFlicker = 1.0 + 0.09 * Math.sin(t * 7.9 + 1.7) + 0.05 * Math.sin(t * 17.5);
        handFlux = new THREE.Vector3(1.0, 0.38, 0.085).multiplyScalar(3.4 * handScale * hFlicker);
      }
      handFlamePos.copy(hFlameWorld);
      handCamDir.copy(camDir);
      sharedUniforms.uHandPos.value.copy(hFlameWorld);
      sharedUniforms.uHandCol.value.copy(handFlux);

      // A beam puts far less light into the room as a whole than a bare flame of the same peak brightness.
      const bounceFlux = held === 'flashlight' ? handFlux.clone().multiplyScalar(0.28) : handFlux;
      const vpl = computeDynamicHandheldVPL(hFlameWorld, camDir, bounceFlux);
      sharedUniforms.uVplPos.value.copy(vpl.pos);
      sharedUniforms.uVplNormal.value.copy(vpl.normal);
      sharedUniforms.uVplCol.value.copy(vpl.col);
    }
    updatePortraitClue({ held, torchPos: sharedUniforms.uHandPos.value, aim: sharedUniforms.uHandDir.value, dt });

    // =========================================================================
    // MULTI-PASS CUSTOM LINEAR HDR + TWO-PASS REFRACTION RENDER GRAPH
    // =========================================================================

    // PASS 0 (when active): Dynamic Handheld Candle Spot Shadow into Atlas Right Half
    let passCalls = 0;
    let passTris = 0;
    const accumInfo = () => {
      passCalls += renderer.info.render.calls;
      passTris += renderer.info.render.triangles;
    };

    if (held && shadowsEnabled) {
      handShadowCam.position.copy(handFlamePos);
      handShadowCam.up.set(0, Math.abs(handCamDir.y) > 0.95 ? 0 : 1, Math.abs(handCamDir.y) > 0.95 ? 1 : 0);
      handShadowCam.lookAt(
        handFlamePos.x + handCamDir.x,
        handFlamePos.y + handCamDir.y,
        handFlamePos.z + handCamDir.z
      );
      handShadowCam.updateMatrixWorld(true);
      // Casters behind the dividing wall only matter when the flame can see through the doorway.
      const nearDoor = Math.abs(handFlamePos.x - 3.92) < 1.6 && Math.abs(handFlamePos.z + 9.2) < 1.8;
      for (const m of handShadowScene.children) {
        if (m.userData.eastWing !== undefined) m.visible = nearDoor || m.userData.eastWing === (handFlamePos.x >= 3.92);
      }
      renderSpotShadowHalf(1, handShadowCam, handFlamePos, 12.0, sharedUniforms.uHandShadowMat.value, handShadowScene);
      accumInfo();
    }

    // PASS 1 & 2: Render Opaque Room, Contact Shadow Blobs & Flames into opaqueHDR
    renderer.setRenderTarget(opaqueHDR);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, false);
    renderer.render(opaqueScene, camera); accumInfo();
    if (contactEnabled && debugPass < 4) {
      renderer.render(contactShadowScene, camera); accumInfo();
    }
    if (debugPass === 0 || debugPass === 1 || debugPass === 3) {
      renderer.render(flameScene, camera); accumInfo();
    }

    // PASS 3A: Grab opaqueHDR -> refractionRT so cut lead crystals refract real room + flames behind them!
    blitMat.uniforms.uTex.value = opaqueHDR.texture;
    postMesh.material = blitMat;
    renderer.setRenderTarget(refractionRT);
    renderer.render(postScene, postCam); accumInfo();

    // PASS 3B: Render ~1,600+ Transparent Refractive Lead-Crystal Pendeloques & Bead Swags into opaqueHDR
    renderer.setRenderTarget(opaqueHDR);
    renderer.render(crystalScene, camera); accumInfo();

    // PASS 4A: Render Illuminated Floating Dust Motes into opaqueHDR
    if (debugPass === 0) {
      renderer.render(motesScene, camera); accumInfo();
    }

    // PASS 4A-post: Half-Res Screen-Space GTAO + 2-Pass Depth-Aware Bilateral Blur
    if ((aoEnabled && debugPass === 0) || debugPass === 9) {
      gtaoMat.uniforms.uProjMatrix.value.copy(camera.projectionMatrix);
      gtaoMat.uniforms.uInvProjMatrix.value.copy(camera.projectionMatrixInverse);
      postMesh.material = gtaoMat;
      renderer.setRenderTarget(ssaoRT);
      renderer.render(postScene, postCam); accumInfo();

      gtaoBlurMat.uniforms.uTex.value = ssaoRT.texture;
      gtaoBlurMat.uniforms.uDirection.value.set(1 / ssaoRT.width, 0);
      postMesh.material = gtaoBlurMat;
      renderer.setRenderTarget(ssaoBlurRT);
      renderer.render(postScene, postCam); accumInfo();

      gtaoBlurMat.uniforms.uTex.value = ssaoBlurRT.texture;
      gtaoBlurMat.uniforms.uDirection.value.set(0, 1 / ssaoRT.height);
      postMesh.material = gtaoBlurMat;
      renderer.setRenderTarget(ssaoRT);
      renderer.render(postScene, postCam); accumInfo();
    }

    // PASS 4B: Half-Res Raymarched Volumetric Dusty Air Scattering
    volMat.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
    volMat.uniforms.uInvView.value.copy(camera.matrixWorld);
    postMesh.material = volMat;
    renderer.setRenderTarget(volumetricRT);
    renderer.render(postScene, postCam); accumInfo();

    // PASS 5: Dual-Kawase Multi-Mip HDR Bloom Pyramid
    bloomExtractMat.uniforms.uSceneHDR.value = opaqueHDR.texture;
    postMesh.material = bloomExtractMat;
    renderer.setRenderTarget(bloomA);
    renderer.render(postScene, postCam); accumInfo();

    kawaseMat.uniforms.uTex.value = bloomA.texture;
    kawaseMat.uniforms.uTexelSize.value.set(1 / bloomA.width, 1 / bloomA.height);
    kawaseMat.uniforms.uOffset.value = 1.6;
    postMesh.material = kawaseMat;
    renderer.setRenderTarget(bloomB);
    renderer.render(postScene, postCam); accumInfo();

    kawaseMat.uniforms.uTex.value = bloomB.texture;
    kawaseMat.uniforms.uTexelSize.value.set(1 / bloomB.width, 1 / bloomB.height);
    kawaseMat.uniforms.uOffset.value = 2.4;
    renderer.setRenderTarget(bloomC);
    renderer.render(postScene, postCam); accumInfo();

    kawaseMat.uniforms.uTex.value = bloomB.texture;
    kawaseMat.uniforms.uTexelSize.value.set(1 / bloomB.width, 1 / bloomB.height);
    kawaseMat.uniforms.uOffset.value = 1.1;
    renderer.setRenderTarget(bloomA);
    renderer.render(postScene, postCam); accumInfo();

    // PASS 6: Final AgX Filmic Tone Mapping + 6-Point Crystal Diffraction Star + Optical Lens Grading
    postMesh.material = compositeMat;
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam); accumInfo();
    interact.render(dt);

    frameCalls = passCalls;
    frameTris = passTris;
  }

  requestAnimationFrame(animate);
}

init().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading-status');
  if (el) el.textContent = `Engine Error: ${err.message}`;
});
