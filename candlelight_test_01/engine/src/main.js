import * as THREE from 'three';
import { buildGrandChamber } from './roomBuilder.js';
import { buildCollapsedChandelier, buildHandheldCandle } from './chandelierBuilder.js';
import { buildStudyAndParlor } from './studyParlorBuilder.js';
import { buildContactShadows } from './contactShadows.js';
import { buildWalkMap, FLOOR_STEP, BODY_RADIUS } from './walk.js';
import { createRoomPMREMBaker } from './pmremBaker.js';
import { createPhysics, matterOf } from './physics.js';
import { createGameState } from './gameState.js';
import { createRapierPhysics } from './rapierPhysics.js';
import * as feel from './feel.js';
import { createPanel } from './panel.js';
import { createResolutionGovernor } from './resolution.js';
import { buildItems, buildFlashlight, flashlightFromModel, buildLantern, LANTERN_FLAME_Y, BULLSEYE_LENS } from './items.js';
import { createFpRig } from './fpRig.js';
import { createCombat } from './combat.js';
import { WEAPONS, ADS_OUT_K, MAX_HP } from './weapons.js';
import { loadWeaponModels } from './weaponModels.js';
import { createExaminer } from './examine.js';
import { createInteraction } from './interact.js';
import { createBag } from './bag.js';
import { createSound } from './sound.js';
import { buildDoor } from './puzzleProps.js';
import { createPortals, createRoomCuller } from './portals.js';
import { createGiStream } from './giStream.js';
import { batchStatic, batchModel } from './batch.js';
import { buildWing2, makeSlateTexture, makeWritingTexture } from './wing2Builder.js';
import { buildDoors, createWing2 } from './wing2.js';
import { createWing3 } from './wing3Puzzles.js';
import { buildWing3, buildWing3Doors } from './wing3Builder.js';
import { drawRequisition, drawLedgerPage, drawLogA, drawLogB, drawConfessionA, drawConfessionB, drawDial } from './writing.js';
import { ITEM, TARGET, CAMPAIGN_MODE } from './puzzleConfig.js';
import { createWorldEvents } from './worldEvents.js';
import { createIntro, INTRO } from './introBeat.js';
import { createPuzzle, loadProgress } from './puzzle.js';
import { makeRevealTexture } from './portraitMask.js';
import { updatePortraitClue, portraitClueState, revealAmount } from './portraitClue.js';
import { createAssetLoaders, hasModel } from './loaders.js';
import { createNav } from './nav.js';
import { ARCHETYPES } from './ai/archetypes.js';
import { createEnemies } from './ai/enemyManager.js';
import { createDefeat } from './ai/defeat.js';
import { emitSound, NOISE, STEP_NOISE } from './ai/soundBus.js';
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
  createNightSkyMaterial,
  MOON_KEY,
  createGtaoBlurMaterial,
  createContactShadowMaterial,
  patchManorPhysicalMaterial,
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

// Blender exports that replace a built-in placeholder when the file is there. The key is the placeholder's object name.
const PROP_GLB_OVERRIDES = {
  OBJ_09: { url: './assets/models/props/obj_09_leaping_hare.glb', examineMaterial: 'patinated_dark_bronze' },
  SheetedStatue: { url: './assets/models/props/cloister_sheeted_statue.glb' },
};

// Verified Poly Haven CC0 photogrammetry antiques (cached once per URL, cloned per bay with exact grounding & height fit).
const ANTIQUE_GLB_SWAPS = {
  PH_Console_Hall_L_1: { url: './assets/models/props/ph_classic_console.glb', targetHeight: 0.82 },
  PH_Console_Hall_L_2: { url: './assets/models/props/ph_classic_console.glb', targetHeight: 0.82 },
  PH_Console_Hall_R_1: { url: './assets/models/props/ph_classic_console.glb', targetHeight: 0.82 },
  PH_Console_Hall_R_2: { url: './assets/models/props/ph_classic_console.glb', targetHeight: 0.82 },
  PH_Console_Study: { url: './assets/models/props/ph_classic_console.glb', targetHeight: 0.74 },
  PH_Console_Parlor: { url: './assets/models/props/ph_classic_console.glb', targetHeight: 0.82 },
  PH_Commode_Hall_SW: { url: './assets/models/props/ph_gothic_commode.glb', targetHeight: 0.90 },
  PH_Armchair_Hall_NE: { url: './assets/models/props/ph_armchair.glb', targetHeight: 1.02 },
  PH_Armchair_Hall_NW: { url: './assets/models/props/ph_armchair.glb', targetHeight: 1.02 },
  PH_Armchair_Study: { url: './assets/models/props/ph_armchair.glb', targetHeight: 1.00 },
  PH_Armchair_Parlor: { url: './assets/models/props/ph_armchair.glb', targetHeight: 1.02 },
  PH_Candleholders_Hall_L_1: { url: './assets/models/props/ph_brass_candleholders.glb', targetHeight: 0.38 },
  PH_Candleholders_Hall_R_1: { url: './assets/models/props/ph_brass_candleholders.glb', targetHeight: 0.38 },
  PH_Candleholders_Hall_L_2: { url: './assets/models/props/ph_brass_candleholders.glb', targetHeight: 0.38 },
  PH_Candleholders_Hall_R_2: { url: './assets/models/props/ph_brass_candleholders.glb', targetHeight: 0.38 },
  PH_Candleholders_Parlor: { url: './assets/models/props/ph_brass_candleholders.glb', targetHeight: 0.42 },
  PH_Candleholders_Safe: { url: './assets/models/props/ph_brass_candleholders.glb', targetHeight: 0.34 },
  PH_Goblets_Study: { url: './assets/models/props/ph_brass_goblets.glb', targetHeight: 0.24 },
  PH_Vase_Hall_L_1: { url: './assets/models/props/ph_antique_vase.glb', targetHeight: 0.44 },
  PH_Vase_Hall_R_1: { url: './assets/models/props/ph_antique_vase.glb', targetHeight: 0.44 },
  PH_Vase_Hall_L_2: { url: './assets/models/props/ph_antique_vase.glb', targetHeight: 0.44 },
  PH_Vase_Hall_R_2: { url: './assets/models/props/ph_antique_vase.glb', targetHeight: 0.44 },
  PH_Vase_Parlor: { url: './assets/models/props/ph_antique_vase.glb', targetHeight: 0.46 },
  PH_Vase_Atelier: { url: './assets/models/props/ph_antique_vase.glb', targetHeight: 0.48 },
  PH_Books_Hall_L_1: { url: './assets/models/props/ph_book_set.glb', targetHeight: 0.24 },
  PH_Books_Hall_R_1: { url: './assets/models/props/ph_book_set.glb', targetHeight: 0.24 },
  PH_Books_Hall_L_2: { url: './assets/models/props/ph_book_set.glb', targetHeight: 0.24 },
  PH_Books_Hall_R_2: { url: './assets/models/props/ph_book_set.glb', targetHeight: 0.24 },
  PH_Books_Parlor: { url: './assets/models/props/ph_book_set.glb', targetHeight: 0.22 },
  PH_Books_Safe: { url: './assets/models/props/ph_book_set.glb', targetHeight: 0.24 },
};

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

/** A half-float RGBA map. Half floats filter linearly in every WebGL2 context; Float32 needs an extension for that. */
async function loadHalfFloatMap(url, w, h) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const tex = new THREE.DataTexture(new Uint16Array(await res.arrayBuffer()), w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// `height` is only read by ormolu/beeswax/brass/bronze. Loading it for all 18 sets cost 13 MB for nothing.
function loadTextureSet(loader, maxAniso, name, { repeat = true, height = false } = {}, manifest = null) {
  const entry = manifest?.materials?.[name];
  const urlFor = (key, fallback) => (entry?.[key] ? `./${entry[key].replace(/^\.?\//, '')}` : fallback);
  const load = (path) => {
    const t = loader.load(path);
    t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.anisotropy = maxAniso;
    t.colorSpace = THREE.NoColorSpace;
    return t;
  };
  return {
    albedo: load(urlFor('albedo', `./textures/albedo/${name}.jpg`)),
    normal: load(urlFor('normal', `./textures/normal/${name}_normal.png`)),
    roughness: load(urlFor('roughness', `./textures/roughness/${name}_roughness.png`)),
    ao: load(urlFor('ao', `./textures/ao/${name}_ao.png`)),
    ...(height ? { height: load(urlFor('height', `./textures/height/${name}_height.png`)) } : {}),
  };
}

// Compute Planckian fire blackbody color matching the C++20 GI baker 1:1
function kelvinToFireColor(kelvin) {
  const t = Math.max(0, Math.min(1, (kelvin - 1750) / 650));
  return new THREE.Vector3(1.0, 0.34 + 0.20 * t, 0.055 + 0.085 * t);
}

// Live 1-bounce dynamic VPL solver: one ray fan inside the box of the room the light is in.
// Runs every frame while a light is held, so everything it touches is preallocated.
const _vplDirs = [
  new THREE.Vector3(), new THREE.Vector3(),
  new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1),
];
const _vplPlanes = [
  { axis: 'x', n: [1, 0, 0], val: 0, alb: null }, { axis: 'x', n: [-1, 0, 0], val: 0, alb: null },
  { axis: 'z', n: [0, 0, 1], val: 0, alb: null }, { axis: 'z', n: [0, 0, -1], val: 0, alb: null },
  { axis: 'y', n: [0, 1, 0], val: 0, alb: null }, { axis: 'y', n: [0, -1, 0], val: 0, alb: null },
];
const _VPL_ALB_WING = [0.28, 0.18, 0.11], _VPL_ALB_HALL = [0.54, 0.44, 0.30], _VPL_ALB_FLOOR = [0.34, 0.24, 0.16], _VPL_ALB_STONE = [0.40, 0.34, 0.25];
const _VPL_ALB_DEFAULT = [0.42, 0.32, 0.22];
const _vplHit = new THREE.Vector3();
const _vplOut = { pos: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), col: new THREE.Vector3() };

function computeDynamicHandheldVPL(portals, handPos, camDir, handFlux) {
  const id = portals.locate(handPos.x, handPos.z), room = portals.rooms.get(id);
  const inEastWing = id === 'zone_b' || id === 'zone_c'; // one open space, so light runs from end to end
  const xMin = room.min[0], xMax = room.max[0];
  const zMin = inEastWing ? -11.40 : room.min[2], zMax = inEastWing ? 0 : room.max[2];
  const yMax = room.wall_height;

  _vplDirs[0].copy(camDir).normalize();
  _vplDirs[1].set(camDir.x, -0.55, camDir.z).normalize();

  let bestT = 1e9;
  _vplOut.pos.copy(handPos).addScaledVector(camDir, 1.0);
  const bestN = _vplOut.normal.set(0, 1, 0);
  let bestAlb = _VPL_ALB_DEFAULT;

  const wallAlb = inEastWing ? _VPL_ALB_WING : id === 'zone_a' ? _VPL_ALB_HALL : _VPL_ALB_STONE;
  const planes = _vplPlanes;
  planes[0].val = xMin; planes[1].val = xMax; planes[2].val = zMin; planes[3].val = zMax; planes[4].val = 0; planes[5].val = yMax;
  for (let i = 0; i < 6; i++) planes[i].alb = i === 4 ? _VPL_ALB_FLOOR : wallAlb;

  for (let i = 0; i < _vplDirs.length; i++) {
    const d = _vplDirs[i];
    const weight = i === 0 ? 0.68 : (i === 1 ? 0.85 : 1.0);
    for (const pl of planes) {
      const denom = d[pl.axis];
      if (Math.abs(denom) < 1e-4) continue;
      const t = (pl.val - handPos[pl.axis]) / denom;
      if (t > 0.12 && t * weight < bestT) {
        _vplHit.copy(handPos).addScaledVector(d, t);
        if (_vplHit.x >= xMin - 0.05 && _vplHit.x <= xMax + 0.05 && _vplHit.z >= zMin - 0.05 && _vplHit.z <= zMax + 0.05 && _vplHit.y >= -0.05 && _vplHit.y <= 5.9) {
          bestT = t * weight;
          _vplOut.pos.set(_vplHit.x + pl.n[0] * 0.08, _vplHit.y + pl.n[1] * 0.08, _vplHit.z + pl.n[2] * 0.08);
          bestN.set(pl.n[0], pl.n[1], pl.n[2]);
          bestAlb = pl.alb;
        }
      }
    }
  }

  const realDist = handPos.distanceTo(_vplOut.pos);
  const atten = 1.0 / (realDist * realDist + 0.22);
  _vplOut.col.set(
    handFlux.x * bestAlb[0] * atten * 2.4,
    handFlux.y * bestAlb[1] * atten * 2.4,
    handFlux.z * bestAlb[2] * atten * 2.4
  );
  return _vplOut;
}

const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));
const recall = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const remember = (key, v) => { try { localStorage.setItem(key, String(v)); } catch { /* private window */ } };

async function init() {
  const statusEl = document.getElementById('loading-status');
  const setStatus = (msg) => { if (statusEl) statusEl.textContent = msg; };

  setStatus('Initializing WebGL2 Linear HDR Renderer...');
  const canvas = document.getElementById('viewport');
  // Keeping the drawing buffer costs a full-screen copy per frame on tiled GPUs, so only screenshot tools ask for it.
  const query = new URLSearchParams(location.search);
  // The short game ends at the hall's front door. ?mode=full is the whole house: three wings, and a different key.
  const fullCampaign = ({ full: 'full', demo: 'demo' }[query.get('mode')] ?? (query.get('campaign') === 'full' ? 'full' : CAMPAIGN_MODE)) === 'full';
  const captureMode = query.has('capture');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: captureMode, powerPreference: 'high-performance' });
  // The composite pass does AgX and the display curve, once. three must add neither.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.autoClear = false;

  const gl = renderer.getContext();
  const hasColorFloat = !!gl.getExtension('EXT_color_buffer_float');
  const gpuInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const softwareGL = !!gpuInfo && /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL));
  if (softwareGL) console.info('[Engine] The browser is drawing without the graphics card. Turn on hardware acceleration in its settings.');
  console.log('[Engine] WebGL2 extensions:', { hasColorFloat });

  setStatus('Loading Shared Scene Spec & C++20 4-Bounce Multi-Room GI Volumes...');
  const [spec, floorCausticAo, texManifest] = await Promise.all([
    fetch('./data/scene_spec.json').then((r) => r.json()),
    loadHalfFloatMap('./data/floor_caustic_ao.bin', 256, 384),
    fetch('./textures/material_manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const portals = createPortals(spec);
  const gi = createGiStream(spec);
  await gi.follow('zone_a', portals);

  const assets = createAssetLoaders(renderer);
  setStatus('Loading Banana Pro PBR Texture Sets (Zones A, B & C)...');
  const loadMgr = new THREE.LoadingManager();
  let resolveTextures;
  const texturesReady = new Promise((res) => { resolveTextures = res; });
  loadMgr.onLoad = () => resolveTextures();
  const texLoader = new THREE.TextureLoader(loadMgr);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loadTex = (name, opts) => loadTextureSet(texLoader, maxAniso, name, opts, texManifest);
  const texDiamond = loadTex('diamond_stone_floor');
  const texFresco = loadTex('baroque_fresco_wall');
  const texVault = loadTex('fresco_vault_ceiling');
  const texRubble = loadTex('aged_stucco_rubble');
  const texOrmolu = loadTex('baroque_ormolu_texture', { height: true });
  const texBeeswax = loadTex('melted_beeswax_texture', { height: true });
  const texWalnut = loadTex('dark_walnut_boiserie');
  const texHardwood = loadTex('aged_hardwood_planks');
  const texBooks = loadTex('antique_bookshelf_spines');
  const texRug = loadTex('persian_rug_crimson');
  const texBrass = loadTex('patinated_antique_brass', { height: true });
  const texPortrait = loadTex('parlor_oil_portrait', { repeat: false });
  const texLimestone = loadTex('carved_limestone_ashlar');
  const texLeather = loadTex('tufted_oxblood_leather');
  const texVelvet = loadTex('champagne_velvet_fabric');
  const texBronze = loadTex('patinated_dark_bronze', { height: true });
  const texDamask = loadTex('vintage_damask_green');
  const texPalm = loadTex('kentia_palm_frond');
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
    // Wing 2, at the strength the baker used (11-13, 14-15, 16, 17: see NUM_STUDY_LIGHTS in shaders.js)
    ...spec.zone_d_lights.sconces.map((l) => ({ ...l, kind: 'sconce' })),
    ...spec.zone_e_lights.hearth_emitters.map((l) => ({ ...l, kind: 'hearth' })),
    { ...spec.zone_e_lights.desk_lamp, kind: 'parlor_candle' },
    { ...spec.zone_f_lights.bench_lantern, kind: 'parlor_candle' },
    // Wing 3 (18-19, 20, 21-22, 23-25, 26)
    ...spec.zone_g_lights.braziers.map((l) => ({ ...l, kind: 'hearth' })),
    { ...spec.zone_g_lights.winch_lantern, kind: 'parlor_candle' },
    ...spec.zone_h_lights.sconces.map((l) => ({ ...l, kind: 'sconce' })),
    ...spec.zone_i_lights.votives.map((l) => ({ ...l, kind: 'parlor_candle' })),
    { ...spec.zone_i_lights.ledger_lamp, kind: 'parlor_candle' },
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
  // One cube for two key lights, 16 bits of depth each: RG = chandelier, BA = the key light of whichever other room we are in.
  const shadowCube = new THREE.WebGLCubeRenderTarget(512, shadowCubeOpts);
  shadowCube.texture.colorSpace = THREE.NoColorSpace;
  const shadowSpotAtlas = new THREE.WebGLRenderTarget(2048, 1024, {
    ...shadowCubeOpts,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  });
  shadowSpotAtlas.texture.colorSpace = THREE.NoColorSpace;

  const sharedUniforms = {
    uTime: { value: 0 },
    uCandlesNear: { value: 1 }, // 0 when the hall's 32 flames cannot reach anything in sight
    uEnvCube: { value: null }, uEnvEye: { value: new THREE.Vector3() }, uEnvMin: { value: new THREE.Vector3() }, uEnvMax: { value: new THREE.Vector3() }, // pmremBaker.js
    uEnvMix: { value: 0 }, uEnvGain: { value: 1 },
    uGiEnabled: { value: 1.0 },
    uGiIntensity: { value: 0.68 },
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
    uMuzzlePos: { value: new THREE.Vector3() },
    uMuzzleCol: { value: new THREE.Vector3() },
    uTaperPos: { value: new THREE.Vector3() }, // the candle stubs on the nearest wax servant
    uTaperCol: { value: new THREE.Color(0, 0, 0) },
    uMoonEnabled: { value: 0 },
    uMoonColor: { value: new THREE.Vector3(0.62, 0.76, 1.0) }, // 7000 K
    uMoonDir: { value: new THREE.Vector3(0.62, -0.74, 0).normalize() },
    uMoonOrigin: { value: new THREE.Vector3() },
    uMoonExtent: { value: new THREE.Vector3(1, 1, 1) },
    uMoonBars: { value: 1 },
    uGlassMin: { value: new THREE.Vector3(...spec.rooms.find((r) => r.id === 'zone_h').min) },
    uGlassMax: { value: new THREE.Vector3(...spec.rooms.find((r) => r.id === 'zone_h').max) },
    uGlassSill: { value: spec.zone_h_lights.moon_glass.sill },
    uVplPos: { value: new THREE.Vector3() },
    uVplNormal: { value: new THREE.Vector3(0, 1, 0) },
    uVplCol: { value: new THREE.Vector3() },
    ...gi.uniforms,
    ...portals.uniforms,
    uKeySlotLight: { value: 9 },
    uVolCenter: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    uHearthFlicker: { value: 1.0 },
    uShadowsEnabled: { value: 1.0 },
    uContactShadowsEnabled: { value: 1.0 },
    uShadowCube: { value: shadowCube.texture },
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
  let pictureScale = 1;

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
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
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
      clearcoat: 0.65,
      clearcoatRoughness: 0.22,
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
      roughScale: 0.34,
      tint: 0xf4eee4,
      clearcoat: 1.0, clearcoatRoughness: 0.07, // glaze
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
    // Wing 2: the same stone, plaster, oak and brass, left darker and duller than the rooms for company.
    diamondRunner: createManorSurfaceMaterial(sharedUniforms, { ...texDiamond, normalStrength: 1.4, roughScale: 0.95, tint: 0x574a3c }),
    slabFloor: createManorSurfaceMaterial(sharedUniforms, { ...texLimestone, normalStrength: 1.5, roughScale: 1.0, tint: 0x6d5f4e }),
    cloisterStone: createManorSurfaceMaterial(sharedUniforms, { ...texLimestone, normalStrength: 1.4, roughScale: 1.0, tint: 0x8a7a66 }),
    limewash: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 1.6, roughScale: 1.0, tint: 0x9c8b71 }),
    agedOak: createManorSurfaceMaterial(sharedUniforms, { ...texHardwood, normalStrength: 1.2, roughScale: 0.85, tint: 0x5b4330 }),
    canvasBack: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 1.0, roughScale: 1.0, tint: 0x9a8465 }),
    dustSheet: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.7, roughScale: 1.0, sheen: 0.2, tint: 0xa79b88, doubleSided: true }),
    plasterCast: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.5, roughScale: 1.0, tint: 0xcfc4b2 }),
    plasterInner: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.8, roughScale: 1.0, tint: 0xa89a84 }),
    sawdust: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 1.8, roughScale: 1.0, tint: 0x8a7452 }),
    waxSeal: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.2, roughScale: 0.35, tint: 0x6e1712 }),
    ledgerPage: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo: makeWritingTexture(384, 512, '#cdbb98', drawLedgerPage), normalStrength: 0.15, roughScale: 0.95 }),
    requisition: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo: makeWritingTexture(384, 532, '#4b4a49', drawRequisition), normalStrength: 0.4, roughScale: 0.8 }),
    sootSlate: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, reveal: makeSlateTexture(), revealChalk: 1, normalStrength: 0.6, roughScale: 0.62, tint: 0x3a3634 }),
    // Wing 3: pale and black stone, wet floors, lead, old bronze.
    paleSlab: createManorSurfaceMaterial(sharedUniforms, { ...texLimestone, normalStrength: 0.9, roughScale: 0.62, tint: 0x857762 }),
    basaltSlab: createManorSurfaceMaterial(sharedUniforms, { ...texLimestone, normalStrength: 0.9, roughScale: 0.55, tint: 0x24221f }),
    wetBasalt: createManorSurfaceMaterial(sharedUniforms, { ...texLimestone, normalStrength: 1.2, roughScale: 0.55, tint: 0x2b2c2d, clearcoat: 0.9, clearcoatRoughness: 0.10 }),
    terracotta: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.9, roughScale: 0.95, tint: 0x7a4630 }),
    deadVine: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 1.2, roughScale: 1.0, tint: 0x3b3226 }),
    leadGrey: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.8, roughScale: 0.55, tint: 0x4d4c4b }),
    dirtyGlass: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0x10161d, metalness: 0, roughness: 0.16 }), sharedUniforms),
    blackWater: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.22, roughScale: 0.10, tint: 0x0b0f10 }),
    silverBronze: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0x8e8a80, metalness: 1, roughness: 0.38 }), sharedUniforms, { brushed: { amount: 0.40, axis: [0, 1, 0], lathe: true } }),
    cutCrystal: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0xaebccc, metalness: 0, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.04 }), sharedUniforms),
    dialFace: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo: makeWritingTexture(512, 512, '#c9b891', drawDial), normalStrength: 0.1, roughScale: 0.55 }),
    logPageA: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo: makeWritingTexture(300, 418, '#cdbb98', drawLogA), normalStrength: 0.15, roughScale: 0.95 }),
    logPageB: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo: makeWritingTexture(300, 418, '#cdbb98', drawLogB), normalStrength: 0.15, roughScale: 0.95 }),
    confessionA: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo: makeWritingTexture(300, 418, '#d2c3a4', drawConfessionA), normalStrength: 0.15, roughScale: 0.95 }),
    confessionB: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo: makeWritingTexture(300, 418, '#d2c3a4', drawConfessionB), normalStrength: 0.15, roughScale: 0.95 }),
    nightSky: createNightSkyMaterial(sharedUniforms),
    moonSky: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.62, 0.76, 1.0).multiplyScalar(0.55) }),
    antiqueBrass: createOrmoluMetalMaterial(sharedUniforms, texBrass, false),
    darkBronze: createOrmoluMetalMaterial(sharedUniforms, texBronze, false),
    ormoluGold: createOrmoluMetalMaterial(sharedUniforms, texOrmolu, false),
    ormoluMetal: createOrmoluMetalMaterial(sharedUniforms, texOrmolu, false),
    wroughtIron: createOrmoluMetalMaterial(sharedUniforms, texOrmolu, true),
    // Heat-blued: a film of oxide that goes from midnight blue to violet as it turns. Polished round the barrel.
    gunSteel: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0x565a64, metalness: 1, roughness: 0.30, iridescence: 0.72, iridescenceIOR: 1.32, iridescenceThicknessRange: [130, 235] }), sharedUniforms, { brushed: { amount: 0.45, axis: [0, 1, 0], lathe: true } }),
    // Brass turned on a lathe: the drum of the lantern, the font of the lamp. Always about the mesh's own y.
    spunBrass: createManorSurfaceMaterial(sharedUniforms, { ...texBrass, metallic: 1, uvScale: [2.2, 2.2], roughScale: 0.8, brushed: { amount: 0.55, axis: [0, 1, 0], lathe: true }, iridescence: 0.35, iridescenceIOR: 1.65, iridescenceThicknessRange: [260, 440] }),
    gripWalnut: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0x3d1f10, metalness: 0, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25 }), sharedUniforms),
    tonicGlass: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0x2a0f04, metalness: 0, roughness: 0.12 }), sharedUniforms),
    meltedBeeswax: createMeltedBeeswaxMaterial(sharedUniforms, texBeeswax),
    charredWick: createCharredWickMaterial(sharedUniforms),
    candleFlame: createCandleFlameMaterial(sharedUniforms),
    refractCrystal: createRefractCrystalMaterial(sharedUniforms, refractionRT.texture),
    hearthFire: createHearthFireMaterial(sharedUniforms),
    emberBed: createEmberBedMaterial(sharedUniforms),
    // The household
    servantLivery: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 1.1, roughScale: 1.0, sheen: 0.10, tint: 0x25362a }),
    servantWax: createManorSurfaceMaterial(sharedUniforms, { ...texBeeswax, sssWrap: 0.7, clearcoat: 0.3, clearcoatRoughness: 0.28, normalStrength: 0.7, roughScale: 0.72, tint: 0xd9c49a }),
    servantLeather: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.9, roughScale: 0.75, tint: 0x3a2618 }),
    // The choir and the majordomo.
    vesperRobe: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 1.2, roughScale: 0.62, sheen: 0.08, tint: 0x33202a }),
    vesperVeil: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.8, roughScale: 0.90, sheen: 0.16, tint: 0x2b2a2c }),
    vesperSkin: createManorSurfaceMaterial(sharedUniforms, { ...texBeeswax, sssWrap: 0.4, normalStrength: 0.5, roughScale: 0.80, tint: 0xb9b4a6 }),
    vesperEye: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0xc9ccc6, metalness: 0, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08 }), sharedUniforms),
    wardenBronze: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0x7a4f26, metalness: 1, roughness: 0.42 }), sharedUniforms), // the house's own bronze cannot follow a skeleton
    wardenCoat: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 1.1, roughScale: 0.95, sheen: 0.12, tint: 0x3a100f }),
    servantIron: patchManorPhysicalMaterial(new THREE.MeshPhysicalMaterial({ color: 0x5a4334, metalness: 0.85, roughness: 0.62 }), sharedUniforms),
    servantLinen: createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, normalStrength: 0.8, roughScale: 1.0, tint: 0x6e6453 }),
    warmEmitter: createWarmEmitterMaterial(sharedUniforms),
    amberGlass: createAmberGlassMaterial(sharedUniforms),
  };
  for (const [name, mat] of Object.entries(materials)) mat.name ||= name; // how physics tells wood from stone
  materials.nightSky.uniforms.uSkyMoonDir.value.set(...spec.zone_h_lights.moon_glass.dir).normalize();
  materials.refractCrystal.uniforms.uResolution.value.set(rtW, rtH);

  // =========================================================================
  // BUILD SCENES (Opaque, Flames, Transparent Crystals, Dust Motes)
  // =========================================================================
  setStatus('Synthesizing Grand Chamber, Library Study & Parlor Alcove...');
  const opaqueScene = new THREE.Scene();
  const flameScene = new THREE.Scene();
  const crystalScene = new THREE.Scene();
  const motesScene = new THREE.Scene();
  // Hands and weapons. Drawn last, over a cleared depth buffer, by a camera whose field of view never zooms.
  const viewmodelScene = new THREE.Scene();
  const viewmodelCam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);

  const portalSpec = Object.fromEntries(spec.portals.map((p) => [p.id, p]));
  opaqueScene.add(buildGrandChamber(materials, { northDoor: fullCampaign ? portalSpec.portal_ag : null }));

  const chandelier = buildCollapsedChandelier(spec, materials);
  const { opaqueGroup, flameGroup, crystalGroup } = chandelier;
  opaqueScene.add(opaqueGroup);
  flameScene.add(flameGroup);
  crystalScene.add(crystalGroup);

  const studyParlor = buildStudyAndParlor(spec, materials, { secretDoor: fullCampaign ? portalSpec.portal_bi : null });
  opaqueScene.add(studyParlor.opaqueGroup);
  flameScene.add(studyParlor.flameGroup);

  const wing2Rooms = buildWing2(spec, materials, sharedUniforms, { garden: fullCampaign });
  opaqueScene.add(wing2Rooms.root);
  flameScene.add(wing2Rooms.flameGroup);
  // Wing 3 is only in the house when there is a way into it: the demo ends in the hall.
  const wing3Rooms = fullCampaign ? buildWing3(spec, materials, {
    marble: (albedo) => createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo, normalStrength: 0.4, roughScale: 0.5 }),
    brassPlate: (albedo) => createManorSurfaceMaterial(sharedUniforms, { ...texVelvet, albedo, normalStrength: 0.3, roughScale: 0.4 }),
  }) : null;
  if (wing3Rooms) { opaqueScene.add(wing3Rooms.root); flameScene.add(wing3Rooms.flameGroup); }

  // Interactive Handheld Candle / Chamberstick. What is held lives in the viewmodel scene, with the hands.
  const handheld = buildHandheldCandle(materials);
  handheld.root.visible = false;
  handheld.flameHolder.visible = false;
  viewmodelScene.add(handheld.root, handheld.flameHolder);
  handheld.flameHolder.traverse((o) => o.layers.set(1)); // light, not a thing: left out of the viewmodel's masks

  // Instanced Contact Shadow Blobs (1 draw call for all grounded props across Zones A, B, C)
  const contactShadowScene = new THREE.Scene();
  const contactBlobs = buildContactShadows(createContactShadowMaterial(sharedUniforms));
  contactShadowScene.add(contactBlobs);

  // 3D Floating Illuminated Dust Motes around the Chandelier, Study Hearth & Parlor Pendant
  const moteCount = 740;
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
    } else if (i >= 620) {
      // Wing 2: a third each for the cloister, the safe room and the atelier
      const [x, w, z, d] = [[-7.0, 2.7, -11.0, 9.6], [-11.8, 4.1, -5.4, 4.2], [-13.2, 5.5, -11.2, 5.1]][i % 3];
      motePos[i * 3 + 0] = x + mRand() * w;
      motePos[i * 3 + 1] = 0.25 + mRand() * 2.6;
      motePos[i * 3 + 2] = z + mRand() * d;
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
  // Mask AO, fog, and item outlines off the hands in 1 quad pass per target using the cleared-depth silhouette in opaqueHDR.
  const vmMaskMat = new THREE.ShaderMaterial({
    name: 'vmMask',
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uDepth: { value: opaqueHDR.depthTexture },
      uValue: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uDepth;
      uniform float uValue;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        if (texture(uDepth, vUv).r >= 0.999999) discard;
        fragColor = vec4(vec3(uValue), 1.0);
      }
    `,
  });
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
  let held = null;         // null | 'candle' | 'flashlight' | 'lantern' | a gun's id
  let lastHeld = 'flashlight'; // what F and 1 bring back: always a light
  let beltLamp = false;        // the bull's-eye goes on the belt, still burning, while a gun is in the hand
  /** The light that burns just now, wherever it is carried. */
  const lampLit = () => (!WEAPONS[held] ? held : beltLamp ? 'flashlight' : null);
  let combat = null;
  let aimHeld = false;     // right mouse button
  let heldTorch = null;
  let heldLantern = null;
  let interact = null;
  let bag = null;
  let puzzle = null;
  // Anything that takes over the screen and keys: the bag, or the brass box's dial panel.
  let intro = null, events = null;
  const ROOM_SPOTS = {
    zone_a: [0.0, -1.2, 0], zone_b: [8.4, -6.4, 0.6], zone_c: [6.2, -4.4, Math.PI], zone_d: [-5.7, -9.0, Math.PI], zone_e: [-8.6, -3.8, 1.3], zone_f: [-9.6, -6.6, 0.6],
    zone_g: [-5.4, -12.6, 0.5], zone_h: [-8.2, -14.9, 1.4], zone_i: [4.8, -15.5, -1.57],
  };
  let enemies = null, defeat = null, hitStun = 0;
  const gameState = createGameState({ mode: 'playing', cameraMode: 'posed' });
  const syncGameState = () => gameState.sync({
    mode: gameState.resolveMode({
      intro: !!intro?.active(),
      defeat: !!defeat?.active(),
      examining: !!interact?.isExamining(),
      modal: !!puzzle?.isModal(),
      bag: !!bag?.isOpen(),
    }),
    cameraMode: gameState.resolveCameraMode({ freeCam, posed }),
  });
  const uiOpen = () => syncGameState().uiOpen;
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
  let flameScale = 1.0, giIntensity = 0.68;
  // How strongly the house's own fires, lamps and their bounce light the rooms. Low, so that the player's lamp leads the way.
  const HOUSE_LIGHT = 0.5;
  let houseLight = HOUSE_LIGHT;
  function setHouseLight(v) {
    houseLight = v;
    bankerCol.copy(bankerBaseCol).multiplyScalar(v * flameScale);
    sharedUniforms.uGiIntensity.value = giIntensity * v;
    roomCubesStale?.();
  }
  let roomCubesStale = null; // the rooms' reflections were drawn under the old light
  setHouseLight(houseLight);
  let handScale = 1.0;
  compositeMat.uniforms.uExposure.value = exposure;

  // Viewpoints and setCamera() leave the camera "posed" exactly where they put it.
  // The first movement key drops it into the player's body at the nearest spot you can stand.
  let walkMap = null;
  let panel = null;
  let posed = true;
  let freeCam = false;
  const reduceMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduceMotion = reduceMotionMQ.matches;
  // How much of the walking and breathing motion reaches the camera, 0..1. The full amount makes some people ill.
  const HEAD_MOTION = 0.25;
  let headBob = reduceMotion ? 0 : clamp01(recall('manor-head-motion') ?? HEAD_MOTION);
  let eyeHeight = 1.6;
  let walkFov = 55;
  // The body. `stridePhi` is the one stride clock: π per footstep, advanced only by ground actually covered, so the
  // camera bob and the footstep sounds cannot drift apart. Other modules read these fields (also via __MANOR__.getPlayer()).
  const player = {
    x: 0, y: 0, z: 0, eye: 1.6, offX: 0, offZ: 0, vx: 0, vz: 0, speed: 0,
    crouching: false, isJogging: false, isTurning: false, isAiming: false,
    stridePhi: 0, stepCount: 0, strafeRoll: 0, jogSeconds: 0, fatigue: 0,
  };

  // ---- first-person feel state (the numbers live in feel.js) ----
  // Gameplay Mode (the default) keeps the plain letters for play. Inspector Mode brings the old dev hotkeys back.
  let gameplayMode = true;
  let crouchToggle = false;    // C
  let ctrlHeld = false;        // hold Ctrl
  let tension = 0, hpNorm = 1; // fed by the AI later; drives breathing and the heartbeat layer
  let simTime = 0;
  let renderEnabled = true;
  let examineBackdropReady = false;
  let lastBackdropPass = -1;
  let wasExamining = false;
  let stanceKey = 'walk', surfaceNow = 'stone', roomNow = null, targetSpeedNow = 0;
  let lastAction = null;
  const actionHandlers = {};
  const footLog = [];
  const quickTurn = { active: false, t: 0, dur: feel.QUICK_TURN.duration, dir: 1, startYaw: 0, startPitch: 0, mousePitch: 0, roll: 0, cooldown: 0, stepped: false, noRoll: false };
  const bob = { amp: 0, y: 0, x: 0, roll: 0, pitch: 0, breathY: 0, breathPitch: 0, breathPhase: 0, My: 0.022, Mx: 0.016, Mroll: 0.011, Mpitch: 0.0065 };
  const heel = { pos: 0, vel: 0 };
  const bobShape = { y: 0, x: 0, roll: 0, pitch: 0 };
  // Viewmodel springs, six channels: position (camera right / up / back), then rotation (x pitch, y yaw, z roll).
  const vm = {
    s: new Float64Array(6), v: new Float64Array(6), t: new Float64Array(6),
    prevYaw: 0, prevPitch: 0, prevVx: 0, prevVz: 0, accR: 0, accB: 0, reset: true, kind: null,
  };
  // Scratch objects, so the frame loop allocates nothing.
  const _camDir = new THREE.Vector3(), _camRight = new THREE.Vector3(), _camUp = new THREE.Vector3();
  const _closeupFillPos = new THREE.Vector3(), _savedHandPos = new THREE.Vector3(), _savedHandCol = new THREE.Vector3(), _savedVplCol = new THREE.Vector3();
  const _savedHandFlame = new THREE.Vector3(), _savedHandCamDir = new THREE.Vector3();
  const _base = new THREE.Vector3(), _tip = new THREE.Vector3(), _aim = new THREE.Vector3(), _pivot = new THREE.Vector3();
  const _flux = new THREE.Vector3(), _bounce = new THREE.Vector3(), _tmp = new THREE.Vector3();
  const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
  const _vel = new THREE.Vector3();
  const BODY = { height: 1.68, crouch: 1.08 };
  const _side = new THREE.Vector3(), _up = new THREE.Vector3(), _basis = new THREE.Matrix4();
  const kick = { pitch: 0, yaw: 0, roll: 0, fov: 0 }; // what recoil and sway add to the camera
  let fovKick = 0;

  function triggerAction(name) {
    lastAction = { name, at: simTime };
    if (freeCam || interact?.isExamining() || uiOpen()) return;
    actionHandlers[name]?.();
  }
  function cancelQuickTurn() {
    quickTurn.active = false;
    quickTurn.roll = 0;
    player.isTurning = false;
  }
  function setInspector(on) {
    gameplayMode = !on;
    updateHUD();
  }
  /** 180° turn. Q anywhere but free cam, or S+Space. Holding D turns to the right instead of the left. */
  function startQuickTurn() {
    const qt = quickTurn;
    if (freeCam || qt.active || qt.cooldown > 0 || interact?.isExamining() || uiOpen()) return;
    const reduced = reduceMotionMQ.matches;
    qt.active = true;
    qt.t = 0;
    qt.stepped = false;
    qt.noRoll = reduced;
    qt.dur = reduced ? feel.QUICK_TURN.reducedDuration : feel.QUICK_TURN.duration;
    qt.dir = keys.has('KeyD') && !keys.has('KeyA') ? -1 : 1;
    qt.startYaw = yaw;
    qt.startPitch = pitch;
    qt.mousePitch = 0;
    player.isTurning = true;
  }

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
    for (const id of ['zone_b', 'zone_c']) gi.setGain(id, re4Mood ? 0.28 : 1.0);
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
    cancelQuickTurn();
    vm.reset = true;
    posed = true;
    activeViewpoint = ((idx % VIEWPOINTS.length) + VIEWPOINTS.length) % VIEWPOINTS.length;
    const vp = VIEWPOINTS[activeViewpoint];
    camera.fov = vp.fov;
    fovKick = 0;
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
    if (interact?.isExamining() || uiOpen()) return;
    if (e.button === 1 && lampLit() === 'flashlight') { e.preventDefault(); combat.toggleShutter(); return; }
    if (e.button === 2 && combat?.isAimable()) aimHeld = true;
    else if (e.button !== 0) return;
    // With the mouse locked, or while aiming, the left button is the trigger. Otherwise it still drags the view.
    else if (combat?.isGun() && (aimHeld || (document.pointerLockElement === canvas && !interact.isHovering()))) { combat.pull(); return; }
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) aimHeld = false;
    if (!aimHeld) dragging = false;
  });
  // During a quick-turn the yaw belongs to the turn (mouse yaw is dropped, not queued) and pitch moves at 0.4x.
  function applyLook(dx, dy, sens) {
    const ads = combat?.adsTuning();
    const k = sens / camera.zoom * (ads ? 1 + (ads.sens - 1) * combat.adsBlend() : 1);
    if (quickTurn.active) { quickTurn.mousePitch -= dy * k * feel.QUICK_TURN.mousePitch; return; }
    yaw -= dx * k;
    const dPitch = combat ? combat.recoil.counter(-dy * k) : -dy * k; // pulling down takes the muzzle climb out first
    pitch = Math.max(-1.35, Math.min(1.35, pitch + dPitch));
    combat?.lookSway?.(dx, dy);
  }
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas) {
      applyLook(e.movementX, e.movementY, 0.0022);
    } else if (dragging) {
      applyLook(e.clientX - lastX, e.clientY - lastY, 0.0035);
      lastX = e.clientX;
      lastY = e.clientY;
    }
  });
  canvas.addEventListener('dblclick', () => {
    if (interact?.isExamining() || uiOpen() || interact?.isHovering() || aimHeld) return;
    canvas.requestPointerLock?.();
  });

  function updateHUD() {
    panel?.sync();
  }

  function setHeld(kind) {
    const isGun = !!WEAPONS[kind];
    if (kind && kind !== held) sound.play(isGun ? WEAPONS[kind].sounds.equip : `equip-${kind}`);
    if (isGun && !WEAPONS[held]) beltLamp = !!held; // drawn in the dark, it stays dark
    held = kind;
    vm.reset = true;
    aimHeld = false;
    if (kind && !isGun) lastHeld = kind;
    combat?.setHeld(kind);
    showLamp();
    handheld.root.visible = held === 'candle';
    handheld.flameHolder.visible = held === 'candle';
    if (heldLantern) heldLantern.visible = held === 'lantern';
    bag?.refresh();
    updateHUD();
  }

  function showLamp() {
    const lamp = lampLit();
    combat?.setLamp(lamp);
    sharedUniforms.uHandEnabled.value = lamp ? 1.0 : 0.0;
    sharedUniforms.uHandSpot.value = lamp === 'flashlight' ? 1.0 : 0.0;
    if (heldTorch) heldTorch.visible = lamp === 'flashlight';
  }
  /** F: the light on or off. With a gun drawn that is the lamp on the belt. */
  function toggleLight() {
    if (!WEAPONS[held]) { setHeld(held ? null : lastHeld); return; }
    beltLamp = !beltLamp;
    sound.play('equip-flashlight');
    showLamp();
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

  /** Number keys in Gameplay Mode: 1 the light, 2-4 the guns. The same key again puts it away. */
  function quickSlot(n) {
    const kind = n === 1 ? lastHeld : Object.keys(WEAPONS)[n - 2];
    if (!kind || interact?.isExamining() || uiOpen() || (n > 1 && !bag.ids().includes(kind))) return;
    setHeld(held !== kind ? kind : n > 1 && beltLamp ? lastHeld : null); // a gun put away leaves the light in the hand
  }

  const isCtrlKey = (e) => e.code === 'ControlLeft' || e.code === 'ControlRight';
  const VIEW_KEY = /^Digit[1-8]$/;

  // Alt+key reaches the dev toggles in either mode, so the plain letters can stay free for play.
  function altChord(e) {
    if (interact?.isExamining() || uiOpen() || e.repeat) return;
    let used = true;
    if (VIEW_KEY.test(e.code)) applyViewpoint(Number(e.code.slice(5)) - 1);
    else if (e.code === 'KeyC') setContactShadows(!contactEnabled);
    else if (e.code === 'KeyR') setRE4Mood(!re4Mood);
    else if (e.code === 'KeyV') setDebugPass((debugPass + 1) % PASS_NAMES.length);
    else if (e.code === 'KeyG') setGI(!giEnabled);
    else if (e.code === 'KeyO') setAO(!aoEnabled);
    else if (e.code === 'KeyK') setShadows(!shadowsEnabled);
    else if (e.code === 'KeyP') setPostEnabled(!postEnabled);
    else if (e.code === 'KeyM') setInspector(gameplayMode);
    else used = false;
    if (used) e.preventDefault();
  }

  window.addEventListener('keydown', (e) => {
    // macOS never sends keyup for keys that are held while Cmd is down.
    if (e.key === 'Meta') { keys.clear(); return; }
    if (e.metaKey || e.target.closest?.('select')) return;
    if (intro?.active()) {
      if (e.code === 'Escape' || e.code === 'Space') { e.preventDefault(); intro.skip(); }
      else if (/^Key[WASD]$/.test(e.code)) keys.add(e.code); // held through the end of the opening, it walks
      return;
    }
    if (isCtrlKey(e)) { ctrlHeld = true; return; }  // hold Ctrl to crouch
    if (e.altKey) { altChord(e); return; }
    if (e.ctrlKey) {                                // Ctrl+letter stays the browser's; Ctrl+WASD still walks, crouched
      if (/^Key[WASD]$/.test(e.code)) {
        if (!interact?.isExamining() && !uiOpen()) e.preventDefault();
        keys.add(e.code);
      }
      return;
    }
    if (puzzle?.handleKey(e) || interact?.handleKey(e) || bag?.handleKey(e)) { keys.clear(); return; }
    // Space: with S held it is the 180° turn, on its own it is the shove (reserved). A focused button keeps its Space.
    if (e.code === 'Space') {
      if (e.target.closest?.('input, button, textarea')) return;
      e.preventDefault();
      if (!e.repeat) { if (keys.has('KeyS')) startQuickTurn(); else triggerAction('shove_parry'); }
      return;
    }
    // Movement tracks physical keys (e.code) so WASD works on any layout; letter shortcuts use e.key.
    keys.add(e.code);
    const k = e.key.toLowerCase();
    if (e.repeat && k !== '[' && k !== ']') return;
    if (VIEW_KEY.test(e.code)) { const n = Number(e.code.slice(5)); if (gameplayMode) quickSlot(n); else applyViewpoint(n - 1); return; }
    const dev = !gameplayMode; // Inspector Mode: plain-letter dev toggles
    if (k === 'q') startQuickTurn(); // free cam uses Q to fly down, and ignores the turn
    else if (k === 'c') { if (dev) setContactShadows(!contactEnabled); else crouchToggle = !crouchToggle; }
    else if (k === 'r') { if (dev) setRE4Mood(!re4Mood); else triggerAction('reload'); }
    else if (k === 'v') { if (dev) setDebugPass((debugPass + 1) % PASS_NAMES.length); else triggerAction('shove_parry'); }
    else if (k === 'g') { if (dev) setGI(!giEnabled); }
    else if (k === 'p') { if (dev) setPostEnabled(!postEnabled); }
    else if (k === 'o') { if (dev) setAO(!aoEnabled); }
    else if (k === 'k') { if (dev) setShadows(!shadowsEnabled); }
    else if (k === 'f') toggleLight();
    else if (k === 'x') combat.toggleShutter();
    else if (k === ']') setExposure(Math.min(3.0, exposure + 0.12));
    else if (k === '[') setExposure(Math.max(0.3, exposure - 0.12));
    else if (k === 'h') panel?.toggle();
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Meta') keys.clear();
    else keys.delete(e.code);
    if (isCtrlKey(e)) ctrlHeld = false;
  });
  window.addEventListener('blur', () => { keys.clear(); ctrlHeld = false; aimHeld = false; });

  /** Sizes everything the 3D picture passes through. `pictureScale` (resolution.js) is its share of the canvas. */
  function sizeTargets() {
    examineBackdropReady = false;
    rtW = Math.max(2, Math.floor(width * dpr * pictureScale));
    rtH = Math.max(2, Math.floor(height * dpr * pictureScale));
    const halfW = Math.max(1, rtW >> 1);
    const halfH = Math.max(1, rtH >> 1);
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
  }
  window.addEventListener('resize', () => {
    width = window.innerWidth;
    height = window.innerHeight;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    sizeTargets();
  });
  // Screenshots and tests always get the full picture.
  const governor = createResolutionGovernor({
    pixels: rtW * rtH, auto: !captureMode, saved: Number(recall('manor-picture-scale')) || null,
    apply: (v) => { pictureScale = v; sizeTargets(); if (!captureMode) remember('manor-picture-scale', v); },
  });

  // Expose deterministic inspection API for visual audit
  window.__MANOR__ = {
    setViewpoint: (i) => applyViewpoint(i),
    setCamera: (px, py, pz, lx, ly, lz, fov = 45) => {
      cancelQuickTurn();
      vm.reset = true;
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
    pictureScale: (v) => { if (v !== undefined) governor.choose(v); return pictureScale; },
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

  /** Draws one light's distances into its half (slot 0: RG, slot 1: BA) of the shared cube. */
  function renderShadowCube(slot, lightPos, near, far, casters = opaqueScene) {
    cubeFaceCam.near = near;
    cubeFaceCam.far = far;
    cubeFaceCam.updateProjectionMatrix();
    cubeFaceCam.position.copy(lightPos);

    const prevOverride = casters.overrideMaterial;
    casters.overrideMaterial = shadowDepthMat;
    shadowDepthMat.uniforms.uShadowLightPos.value.copy(lightPos);
    shadowDepthMat.uniforms.uShadowFar.value = far;
    shadowDepthMat.uniforms.uPack16.value = 1;
    // three only tracks an all-or-nothing colour mask, so set this one behind its back and put it back below.
    gl.colorMask(slot === 0, slot === 0, slot === 1, slot === 1);

    for (let f = 0; f < 6; f++) {
      const cfg = CUBE_FACES[f];
      cubeFaceCam.up.set(cfg.up[0], cfg.up[1], cfg.up[2]);
      cubeFaceCam.lookAt(lightPos.x + cfg.dir[0], lightPos.y + cfg.dir[1], lightPos.z + cfg.dir[2]);
      cubeFaceCam.updateMatrixWorld(true);
      renderer.setRenderTarget(shadowCube, f);
      renderer.setClearColor(0xffffff, 1);
      renderer.clear(true, true, false);
      renderer.render(casters, cubeFaceCam);
    }

    gl.colorMask(true, true, true, true);
    shadowDepthMat.uniforms.uPack16.value = 0;
    casters.overrideMaterial = prevOverride;
    renderer.setRenderTarget(null);
  }

  // The handheld shadow is redrawn every frame. Drawing opaqueScene there costs one call per
  // prop, so static casters are merged once into one position-only mesh per region (a region is a space with walls all
  // round it: the hall, the study with the parlour, the cloister, the safe room, the atelier).
  const REGION = { zone_a: 0, zone_b: 1, zone_c: 1, zone_d: 2, zone_e: 3, zone_f: 4, zone_g: 5, zone_h: 6, zone_i: 7 }; // regionOf() in shaders.js
  const regionAt = (x, z) => REGION[portals.locate(x, z)];
  /** One position-only BufferGeometry holding static slices, toggled via a cached Uint32 index buffer. */
  function createIndexedUnionMesh(material, slices) {
    let totalVerts = 0, totalIdx = 0;
    for (const s of slices) { totalVerts += s.pos.length; totalIdx += s.idx.length; }
    const pos = new Float32Array(totalVerts);
    const masterIdx = new Uint32Array(totalIdx);
    const ranges = [];
    let vOff = 0, iOff = 0;
    for (const s of slices) {
      if (!s.idx.length) continue;
      const base = vOff / 3;
      pos.set(s.pos, vOff);
      for (let i = 0; i < s.idx.length; i++) masterIdx[iOff + i] = s.idx[i] + base;
      ranges.push({ bit: s.bit, start: iOff, count: s.idx.length });
      vOff += s.pos.length;
      iOff += s.idx.length;
    }
    const activeIdx = new Uint32Array(totalIdx);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const idxAttr = new THREE.BufferAttribute(activeIdx, 1);
    idxAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setIndex(idxAttr);
    geo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geo, material);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    let lastMask = -1;
    const setMask = (mask) => {
      if (mask === lastMask) { mesh.visible = geo.drawRange.count > 0; return; }
      lastMask = mask;
      let out = 0;
      for (const r of ranges) {
        if ((mask & r.bit) === 0) continue;
        activeIdx.set(masterIdx.subarray(r.start, r.start + r.count), out);
        out += r.count;
      }
      geo.setDrawRange(0, out);
      idxAttr.needsUpdate = true;
      mesh.visible = out > 0;
    };
    return { mesh, setMask };
  }
  const doorProxies = []; // [proxy, leaf]: door leaves swing, so theirs follow them
  let staticShadowUnion = null;
  function buildHandShadowScene() {
    opaqueScene.updateMatrixWorld(true);
    const scene = new THREE.Scene();
    const zones = [0, 1, 2, 3, 4, 5, 6, 7].map((id) => ({ bit: 1 << id, pos: [], idx: [] }));
    const world = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const append = (geo, matrix) => {
      if (!geo.boundingBox) geo.computeBoundingBox();
      geo.boundingBox.getCenter(v).applyMatrix4(matrix);
      const zone = zones[regionAt(v.x, v.z)];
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
      if (o === handheld.root || !o.visible || o.material?.userData.night) return; // the sky casts nothing
      if (o.userData.doorLeaf) {
        // One proxy for the whole leaf, in the leaf's own space.
        const inv = o.matrixWorld.clone().invert(), pos = [], idx = [];
        o.traverse((k) => {
          if (!k.isMesh) return;
          const p = k.geometry.getAttribute('position'), base = pos.length / 3;
          world.multiplyMatrices(inv, k.matrixWorld);
          for (let i = 0; i < p.count; i++) pos.push(...v.fromBufferAttribute(p, i).applyMatrix4(world).toArray());
          const n = k.geometry.index ? k.geometry.index.count : p.count;
          for (let i = 0; i < n; i++) idx.push(base + (k.geometry.index ? k.geometry.index.getX(i) : i));
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        const proxy = new THREE.Mesh(geo, shadowDepthMat);
        proxy.matrixAutoUpdate = false;
        proxy.frustumCulled = false;
        proxy.userData.regions = portals.portals.get(o.userData.doorLeaf).rooms.map((id) => REGION[id]);
        doorProxies.push([proxy, o]);
        scene.add(proxy);
        return;
      }
      if (o.isMesh && o.userData.dynamicShadowCaster) {
        const proxy = new THREE.Mesh(o.geometry, shadowDepthMat);
        proxy.matrixAutoUpdate = false;
        proxy.matrix.copy(o.matrixWorld);
        proxy.frustumCulled = false;
        proxy.userData.regions = [regionAt(o.matrixWorld.elements[12], o.matrixWorld.elements[14])];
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
    staticShadowUnion = createIndexedUnionMesh(shadowDepthMat, zones);
    staticShadowUnion.mesh.userData.regions = [0, -1]; // toggled explicitly via setMask
    scene.add(staticShadowUnion.mesh);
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
    renderShadowCube(0, sharedUniforms.uChandelierShadowPos.value, 0.25, 15.0);
    opaqueGroup.visible = prevChVis;

    // 2. Zone C Parlor Pendant cubemap (near=0.34 clears amber glass pendant shade & crown)
    renderShadowCube(1, sharedUniforms.uParlorShadowPos.value, 0.34, 11.0);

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

  /** Room key lights that take turns in the second cube slot: index in uStudyLightsPos, by region. The hall borrows the parlour's. */
  const KEY_LIGHT = [9, 9, 11, 14, 17, 18, MOON_KEY, 26];
  let keyRegion = 0;
  function bakeKeyLight(region) {
    if (KEY_LIGHT[region] === KEY_LIGHT[keyRegion]) { keyRegion = region; return; }
    keyRegion = region;
    const home = region || 1; // the hall sees the parlour's pendant
    const pos = sharedUniforms.uParlorShadowPos.value.fromArray(KEY_LIGHT[region] === MOON_KEY ? spec.zone_h_lights.moon_glass.shadow_from : studyLightDefs[KEY_LIGHT[region]].pos);
    if (region === 3) pos.copy(studyPosArr[14]).add(studyPosArr[15]).multiplyScalar(0.5);
    for (const m of handShadowScene.children) m.visible = m.userData.regions.includes(home) && m.userData.regions.length === 1;
    staticShadowUnion?.setMask(1 << home);
    renderShadowCube(1, pos, 0.34, 11.0, handShadowScene);
    renderer.setClearColor(0x000000, 1);
    sharedUniforms.uKeySlotLight.value = KEY_LIGHT[region];
  }

  // The dust glows round the nearest pools of light in sight: [room, x, y, z, strength].
  const burns = (l) => l.power > 0;
  const LIGHT_POOLS = [
    ['zone_a', -0.82, 2.45, -5.80, 0.60], ['zone_a', -0.50, 1.55, -5.60, 1.00], ['zone_a', -0.12, 0.88, -5.35, 1.48],
    ['zone_a', 0.42, 0.48, -5.12, 1.00], ['zone_a', -0.78, 0.22, -4.75, 0.70],
    ['zone_b', 5.98, 0.55, -10.85, 1.35], ['zone_b', 7.72, 1.05, -8.40, 0.55], ['zone_c', 8.25, 2.18, -2.35, 0.90],
    ...spec.zone_d_lights.sconces.filter(burns).map((l) => ['zone_d', ...l.pos, 0.20 * l.power]),
    ['zone_e', -11.31, 0.78, -3.30, 0.95], ['zone_e', ...spec.zone_e_lights.desk_lamp.pos, 0.30],
    ['zone_f', ...spec.zone_f_lights.bench_lantern.pos, 0.60],
    ...spec.zone_g_lights.braziers.filter(burns).map((l) => ['zone_g', ...l.pos, 0.80]), ['zone_g', ...spec.zone_g_lights.winch_lantern.pos, 0.40],
    ...spec.zone_h_lights.sconces.filter(burns).map((l) => ['zone_h', ...l.pos, 0.14]),
    ...spec.zone_i_lights.votives.filter(burns).map((l) => ['zone_i', ...l.pos, 0.42]), ['zone_i', ...spec.zone_i_lights.ledger_lamp.pos, 0.35],
  ];
  /** Lamps that no pixel in sight can receive are switched off for the shaders, which then skip them at once. */
  const lampRegion = studyLightDefs.map((d) => regionAt(d.pos[0], d.pos[2])), lampOn = studyLightDefs.map(() => true);
  function pickLamps() {
    const near = new Set([...portals.visible].map((id) => REGION[id]));
    for (const p of portals.portals.values()) if (p.open >= 0.004 && p.rooms.some((id) => portals.visible.has(id))) for (const id of p.rooms) near.add(REGION[id]);
    lampRegion.forEach((r, i) => { lampOn[i] = near.has(r) && studyLightDefs[i].power > 0; });
    sharedUniforms.uCandlesNear.value = near.has(0) ? 1 : 0;
  }
  function placeLightPools() {
    const near = LIGHT_POOLS.filter(([id]) => portals.visible.has(id)).sort((a, b) => portals.depthOf.get(a[0]) - portals.depthOf.get(b[0]));
    sharedUniforms.uVolCenter.value.forEach((v, i) => (near[i] ? v.set(...near[i].slice(1)) : v.set(0, 0, 0, 0)));
  }

  // The hall's locked door goes in before the walk map so it is solid. (The leaf is not rebuilt when it opens.)
  const hallDoor = buildDoor(materials);
  opaqueScene.add(hallDoor.group);

  // Swapped in before the collision map and the baked shadows are made from the scene.
  await Promise.all(Object.entries(PROP_GLB_OVERRIDES).map(async ([name, { url, examineMaterial }]) => {
    const swapped = await assets.trySwapPropGLB(name, url, opaqueScene.getObjectByName(name), { sharedUniforms, examineMaterial });
    if (swapped && name === 'SheetedStatue') wing2Rooms.d.statue = swapped;
  }));

  // Cached Poly Haven CC0 antiques: load each unique URL once, clone per PH_* bay, and let batchStatic merge identical meshes per room.
  const phCache = new Map();
  const phUrls = [...new Set(Object.values(ANTIQUE_GLB_SWAPS).map((v) => v.url))].filter((u) => hasModel(u));
  await Promise.all(phUrls.map(async (url) => {
    const asset = await assets.loadGLB(url, { sharedUniforms });
    if (!asset) return;
    asset.scene.updateMatrixWorld(true);
    const aBox = new THREE.Box3().setFromObject(asset.scene);
    const aCtr = aBox.getCenter(new THREE.Vector3());
    phCache.set(url, { asset, minY: aBox.min.y, cx: aCtr.x, cz: aCtr.z, height: Math.max(0.01, aBox.max.y - aBox.min.y) });
  }));
  const _phOff = new THREE.Vector3();
  for (const [name, { url, targetHeight, rotYOffset = 0 }] of Object.entries(ANTIQUE_GLB_SWAPS)) {
    const placeholder = opaqueScene.getObjectByName(name);
    const entry = phCache.get(url);
    if (!placeholder?.parent || !entry) continue;
    const clone = entry.asset.scene.clone(true);
    const s = targetHeight / entry.height;
    clone.name = name;
    clone.scale.setScalar(s);
    clone.rotation.copy(placeholder.rotation);
    if (rotYOffset) clone.rotation.y += rotYOffset;
    _phOff.set(-entry.cx * s, -entry.minY * s, -entry.cz * s).applyEuler(clone.rotation);
    clone.position.copy(placeholder.position).add(_phOff);
    Object.assign(clone.userData, placeholder.userData);
    clone.traverse((o) => {
      if (!o.isMesh) return;
      o.name = '';
      if (placeholder.userData.rooms) o.userData.rooms = placeholder.userData.rooms;
    });
    placeholder.parent.add(clone);
    placeholder.parent.remove(placeholder);
    placeholder.traverse((o) => o.geometry?.dispose());
  }

  // Everything that never moves and is never looked at on its own becomes one mesh per room and material.
  const { cabinetDoors } = wing2Rooms.d, { ledger, trunk, keys: keyBoard } = wing2Rooms.e, { mold, slate, block } = wing2Rooms.f;
  // What the winch, the bells, the water and the collar move, or the player looks at by itself.
  const w3 = wing3Rooms, wing3Movers = w3 ? [w3.g.winch, w3.g.weight, w3.g.chain, ...w3.g.wheels.map(([w]) => w), w3.g.log, w3.h.water, w3.h.heliostat, ...w3.h.bells.map((b) => b.group), w3.i.collar, w3.i.book, w3.i.lever] : [];
  const ownThings = new Set([hallDoor.group, opaqueGroup, cabinetDoors, wing2Rooms.d.statue, wing2Rooms.d.requisition, wing2Rooms.d.portraits[1], ledger, trunk, keyBoard, mold.group, slate, block, ...wing3Movers]);
  const onItsOwn = (o) => ownThings.has(o) || !!o.userData.examine || !!o.userData.dynamicShadowCaster || !!PROP_GLB_OVERRIDES[o.name];
  const wing3Parts = new Set(w3 ? [w3.g.crank, w3.g.drum, w3.g.hatch, w3.h.arm, ...w3.h.bells.map((b) => b.swing), ...w3.i.jaws, w3.i.key, w3.i.stick] : []);
  const joined = batchStatic(opaqueScene, { skip: onItsOwn, zoneOf: (x, z) => portals.locate(x, z) });
  for (const o of ownThings) if (o !== hallDoor.group && o !== opaqueGroup && o !== cabinetDoors) batchStatic(o, { skip: (k) => k === mold.near || k === mold.key || mold.pins.includes(k) || wing3Parts.has(k) });
  for (const o of wing3Parts) batchModel(o);
  for (const o of [mold.near, mold.far, mold.key, hallDoor.leaf, hallDoor.lock, hallDoor.knocker]) batchModel(o);

  // The rooms' big static meshes are drawn first as depth alone (one merged position-only mesh with a cached dynamic
  // index buffer), so depthFirst costs exactly 1 draw call regardless of how many rooms are visible.
  const depthScene = new THREE.Scene(), depthRoomEntries = [];
  const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
  opaqueScene.updateMatrixWorld(true);
  const depthGroups = new Map();
  const _dBox = new THREE.Box3(), _dCenter = new THREE.Vector3(), _dV = new THREE.Vector3();
  for (const o of opaqueScene.children) {
    if (!o.name.startsWith('batch:') || !o.material.isMeshPhysicalMaterial || o.material.transparent || o.material.side !== THREE.FrontSide) continue;
    _dBox.setFromObject(o).getCenter(_dCenter);
    const roomKey = o.userData.rooms?.join(',') ?? portals.locate(_dCenter.x, _dCenter.z);
    if (!depthGroups.has(roomKey)) depthGroups.set(roomKey, []);
    depthGroups.get(roomKey).push(o);
  }
  const depthSlices = [];
  let depthBit = 0;
  for (const meshes of depthGroups.values()) {
    const pos = [], idx = [];
    for (const o of meshes) {
      const pAttr = o.geometry.attributes.position;
      if (!pAttr) continue;
      const base = pos.length / 3;
      for (let i = 0; i < pAttr.count; i++) {
        _dV.fromBufferAttribute(pAttr, i).applyMatrix4(o.matrixWorld);
        pos.push(_dV.x, _dV.y, _dV.z);
      }
      const gIdx = o.geometry.index;
      const count = gIdx ? gIdx.count : pAttr.count;
      for (let i = 0; i < count; i++) idx.push(base + (gIdx ? gIdx.getX(i) : i));
    }
    if (!idx.length) continue;
    const bit = 1 << depthBit++;
    depthSlices.push({ bit, pos, idx });
    depthRoomEntries.push([bit, meshes]);
  }
  const depthUnion = createIndexedUnionMesh(depthMat, depthSlices);
  depthScene.add(depthUnion.mesh);
  const depthFirst = query.get('depthfirst') !== '0';

  // Doors are hung after that: they are left out of the walk map, so it knows the rooms behind them.
  const doors = buildDoors(spec, materials, wing3Rooms ? buildWing3Doors(spec, materials, studyParlor) : null);
  walkMap = buildWalkMap([opaqueScene, crystalScene]);
  for (const d of doors.values()) opaqueScene.add(d.group);
  const physics = createPhysics({ roots: [opaqueScene], dynamic: [hallDoor.pivot, cabinetDoors, mold.group, ...wing3Movers, ...[...doors.values()].flatMap((d) => (d.bar ? [...d.leaves, d.bar] : d.leaves))] });
  physics.addSolidMover(hallDoor.leaf);
  const rapier = createRapierPhysics({ staticMeshData: physics.getStaticMeshData(), portals, groundHeight: physics.groundHeight });
  // Two small decorative sleeping debris props near the collapsed chandelier (+2 draw calls, 0 ms idle cost).
  const dynProps = [];
  for (const [name, geo, mat, pos, rot, opts] of [
    ['physics_finial_a', new THREE.CylinderGeometry(0.032, 0.052, 0.14, 10), materials.antiqueBrass, [0.95, 0.072, -4.45], [0, 0.4, 0.02], { mass: 1.4, radius: 0.052, height: 0.14 }],
    ['physics_timber_b', new THREE.BoxGeometry(0.18, 0.08, 0.10), materials.darkWood, [-1.05, 0.042, -4.35], [0, -0.5, 0], { mass: 1.1, halfExtents: [0.09, 0.04, 0.05] }],
  ]) {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.userData.rooms = ['zone_a'];
    opaqueScene.add(m);
    physics.addMover(m);
    rapier.registerProp(m, opts);
    dynProps.push(m);
  }
  bakeStaticShadows();
  const handShadowScene = buildHandShadowScene();

  // Added after the collision map and the baked shadows, so picking something up leaves nothing behind.
  const progress = loadProgress(fullCampaign);
  // ?wing2=1 opens the west door from the start. The revolver then waits in the cloister's cabinet, but in the whole house it
  // lies in the study, before anyone is about; only the spare cartridges are in the cabinet.
  const wing2Open = query.has('wing2') && query.get('wing2') !== '0';
  const [sx, sy, sz] = wing2Rooms.d.cabinetShelf;
  const items = buildItems(materials, sharedUniforms, handheld.root, wing2Open || fullCampaign ? {
    ...(fullCampaign ? {} : { revolver_webley: { pos: [sx - 0.02, sy, sz - 0.16], rotY: 1.35 } }),
    ammo_revolver_455: { pos: [sx, sy, sz + 0.20], rotY: 0.4 },
    coach_gun: { pos: [-12.50, 0.900, -11.20], rotY: Math.PI / 2 - 0.08 },
    ammo_shells_12g: { pos: [-12.22, 0.900, -11.18], rotY: -0.35 },
    laudanum_tonic_wing2: { pos: [-10.32, 0.7825, -1.44], rotY: 0.35 },
    ...(fullCampaign ? {
      winch_crank: { pos: [-8.00, 1.095, -12.19], rotY: 0 },
      crystal_prism: { pos: [-12.42, 0.882, -13.10], rotY: 0.5 },
      percussion_pistol: { pos: [9.62, 1.558, -14.56], rotY: 0.06 },
      ammo_percussion_ball: { pos: [9.61, 1.558, -14.34], rotY: 0.25 },
      ammo_shells_12g_wing3: { pos: [-12.32, 0.880, -12.58], rotY: 0.45 },
      ammo_percussion_ball_wing3: { pos: [-12.18, 0.880, -12.84], rotY: -0.25 },
      laudanum_tonic_wing3: { pos: [9.61, 0.438, -13.45], rotY: -0.35 },
    } : {}),
  } : {}, { full: fullCampaign });
  for (const def of items) if (def.place) { batchModel(def.object); physics.addMover(def.object); }
  // Things the player already took in an earlier visit are not placed again.
  const isGone = (def) => progress.taken.includes(def.id) || (!def.stackId && progress.bag.includes(def.id));
  for (const def of items) if (def.place && !isGone(def)) opaqueScene.add(def.object);
  const gunModels = await loadWeaponModels({ assets, sharedUniforms, hasModel });
  heldTorch = (gunModels.bullseye_lantern && flashlightFromModel(gunModels.bullseye_lantern)) || buildFlashlight(materials, sharedUniforms, true);
  heldTorch.visible = false;
  viewmodelScene.add(heldTorch);
  const rig = await createFpRig({ assets, sharedUniforms });
  viewmodelScene.add(rig.group);
  heldLantern = buildLantern(materials, sharedUniforms, true);
  heldLantern.visible = false;
  viewmodelScene.add(heldLantern);

  const examiner = createExaminer(renderer, sharedUniforms, { camera, physics });
  const hudRoot = document.getElementById('hud');
  interact = createInteraction({
    renderer, camera, canvas, scene: opaqueScene, opaqueHDR, hud: hudRoot, examiner, sound,
    ignore: [handheld.root, heldTorch, heldLantern], physics,
    isBagOpen: uiOpen,
    onTake: (def) => {
      if (!(def.stack ? bag.addStack(def) : bag.add(def))) return;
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
    canUse: (def) => (def.stackId ?? def.id) === 'laudanum_tonic' || !!puzzle?.hasUse(def.id),
    onUse: (def) => ((def.stackId ?? def.id) === 'laudanum_tonic' ? combat.drinkTonic() : puzzle.beginUse(def)),
    counts: progress.stacks,
  });
  for (const def of items) if (def.startInBag) bag.add(def, false);
  for (const id of progress.bag) {
    const def = items.find((d) => d.id === id);
    if (def && !def.startInBag) bag.add(def, false);
  }
  puzzle = createPuzzle({ scene: opaqueScene, hud: hudRoot, interact, bag, sound, items, door: hallDoor, materials, progress, full: fullCampaign });
  for (const o of puzzle.movers) physics.addMover(o);
  const syncHurtEdge = (hp) => document.querySelector('.hurt-edge')?.classList.toggle('low', hp > 0 && hp < 30);
  combat = createCombat({
    hud: hudRoot, camera, scene: opaqueScene, viewmodelScene, physics, portals, materials, sharedUniforms, rig, sound, bag, rapier,
    revolverModel: gunModels.revolver_webley, gunModels,
    progress, save: puzzle.save, onHealth: (hp) => { hpNorm = hp; pushTension(); defeat?.healed(hp * MAX_HP); syncHurtEdge(hp * MAX_HP); },
  });
  hpNorm = combat.hp() / MAX_HP;

  if (wing2Open && !progress.portals.portal_ad) progress.portals.portal_ad = 'open';
  const wing2 = createWing2({ rooms: wing2Rooms, doors, portals, progress, puzzle, interact, bag, sound, sharedUniforms, spec, physics, revolverHere: wing2Open || fullCampaign, full: fullCampaign });
  if (fullCampaign) puzzle.addRules(ITEM.key, { [TARGET.westDoor]() { sound.play('key-turn'); wing2.setDoor('portal_ad', 'open'); return true; } });
  sound.setMuffle((p) => portals.muffle(portals.locate(p.x ?? p[0], p.z ?? p[2]), portals.room()));
  events = createWorldEvents({
    progress, save: puzzle.save, sound, dustScene: motesScene, sharedUniforms, chandelier, westDoor: doors.get('portal_ad'), impulseCurtain: studyParlor.impulseCurtain,
    isShut: () => portals.portals.get('portal_ad').state === 'locked',
  });
  let wing3 = null;
  if (wing3Rooms) {
    const moonDir = new THREE.Vector3(...spec.zone_h_lights.moon_glass.dir).normalize();
    wing3 = createWing3({ rooms: wing3Rooms, portals, wing2, progress, puzzle, interact, bag, sound, events, items, scene: opaqueScene, glowScene: flameScene, moonDir });
    Object.assign(wing2.wing3, { relicLine: wing3.relicLine, bookcaseLine: wing3.bookcaseLine });
    for (const o of [w3.g.winch, w3.g.weight, w3.h.heliostat]) physics.addSolidMover(o); // the rest is out of a body's way
    // The first time the glasshouse is opened, the eye needs a moment.
    portals.onChange(() => {
      if (portals.portals.get('portal_gh').state === 'open' && !progress.worldEvents.EVT_MOONLIGHT_THRESHOLD) events.trigger('EVT_MOONLIGHT_THRESHOLD', { glasshouse: true, at: [-10.5, 3.5, -15.4] });
    });
  }
  // ---------------------------------------------------------------------------------------------------- the household
  const nav = createNav({ portals, walkMap });
  const bodyProxies = new Map();
  const skinnedShadows = new Map();
  const proxyGeo = new THREE.SphereGeometry(1, 12, 8);
  const proxyCap = 64;
  const proxyInst = new THREE.InstancedMesh(proxyGeo, shadowDepthMat, proxyCap);
  proxyInst.frustumCulled = false;
  proxyInst.count = 0;
  proxyInst.visible = false;
  proxyInst.userData.regions = [0, -1]; // two entries keep it out of the room lights' maps, which are drawn once and kept
  handShadowScene.add(proxyInst);
  const _proxyMat = new THREE.Matrix4();
  const enemyMaterialOpts = (mat) => {
    const n = (mat.name || '').toLowerCase();
    if (n.includes('wax_skin')) return { sssWrap: 0.3, detail: 'wax_skin' }; // more, and a near candle floods the face flat orange
    if (n.includes('brocade_coat')) return { detail: 'fabric' };
    if (n.includes('corroded_iron')) return { isMetal: true, detail: 'metal' };
    if (n.includes('worn_leather')) return { detail: 'leather' };
    return {};
  };
  enemies = createEnemies({
    scene: opaqueScene, materials, sharedUniforms, full: fullCampaign, rapier,
    assets: Object.fromEntries(await Promise.all(Object.entries(ARCHETYPES).map(async ([id, { glb }]) => [id, hasModel(glb) ? await assets.loadGLB(glb, { sharedUniforms, materialOpts: enemyMaterialOpts }) : null]))),
    physics, nav, portals, sound, combat, progress, save: puzzle.save,
    openDoor: (id) => wing2.openBy(id), rattleDoor: (id) => wing2.rattle(id),
    onHurt: (n) => {
      const hp = combat.hurt(n);
      hitStun = 0.35;
      defeat.flash(hp);
      if (hp <= 0) defeat.fall();
    },
    addShadow: (shadow, room) => {
      if (shadow.mesh?.isSkinnedMesh) {
        const sm = new THREE.SkinnedMesh(shadow.mesh.geometry, shadowDepthMat);
        sm.skeleton = shadow.mesh.skeleton;
        sm.bindMatrix.copy(shadow.mesh.bindMatrix);
        sm.bindMatrixInverse.copy(shadow.mesh.bindMatrixInverse);
        sm.matrixAutoUpdate = false;
        sm.frustumCulled = false;
        sm.visible = false;
        sm.userData.regions = [0, -1];
        sm.userData.isSkinnedShadow = true;
        handShadowScene.add(sm);
        skinnedShadows.set(shadow, { mesh: sm, src: shadow.mesh, root: shadow.root, room });
      } else {
        bodyProxies.set(shadow, room);
      }
    },
    removeShadow: (shadow) => {
      bodyProxies.delete(shadow);
      const entry = skinnedShadows.get(shadow);
      if (entry) {
        handShadowScene.remove(entry.mesh);
        skinnedShadows.delete(shadow);
      }
    },
  });
  let calm = query.has('calm') && query.get('calm') !== '0'; // ?calm=1: an empty house, for looking around and for tests
  /** They are only in the house once the west door can be opened. The demo that ends in the hall never meets them. */
  const staffHouse = () => { if (!calm && portals.portals.get('portal_ad').state !== 'locked') enemies.staff(); };
  /** The control panel's "No enemies". Turning it off again brings the household back, also after ?calm=1. */
  const keepEnemiesAway = (on) => {
    calm = on;
    enemies.setAway(on);
    if (on) { tension = 0; pushTension(); enemies.blobs(contactBlobs.userData.setGuest); } else staffHouse();
  };
  portals.onChange(staffHouse);
  window.addEventListener('manor:worldEvent', staffHouse);
  staffHouse();
  defeat = createDefeat({
    sealed: () => !!progress.ledger,
    onWake() {
      combat.setHp(MAX_HP);
      hitStun = 0;
      if (progress.ledger) standAt(-9.7, -2.8, Math.PI); else standAt(...ROOM_SPOTS.zone_a);
      enemies.reset();
      puzzle.save();
    },
  });
  syncHurtEdge(combat.hp());

  const culler = createRoomCuller(portals, [opaqueScene, flameScene, crystalScene]);
  let cullStale = 2, cullAge = 0;
  // What the room's polished things reflect. Bodies and bullet holes are left out: it is drawn once and kept.
  const roomCubes = createRoomPMREMBaker(renderer, { sharedUniforms, spec });
  roomCubesStale = () => roomCubes.invalidateRoom();
  const notReflected = () => [...enemies.bodies(), ...opaqueScene.children.filter((o) => o.name === 'bullet_marks' || o.name === 'impact_motes')];
  const reflections = query.get('reflections') !== '0';
  // Only what changes a room's light for good: once when it begins, and again when it has settled.
  const RELIGHTS = { EVT_HEARTH_FLARE: 5, EVT_MOONLIGHT_THRESHOLD: 8, EVT_MIDNIGHT_UNBIND: 16 };
  const relightAt = [];
  window.addEventListener('manor:worldEvent', ({ detail: { id } }) => { if (RELIGHTS[id]) relightAt.push(simTime + RELIGHTS[id] * 0.4, simTime + RELIGHTS[id]); });
  actionHandlers.reload = () => combat.reload();
  actionHandlers.shove_parry = () => combat.shove();

  const DEFAULTS = {
    exposure: 0.94, houseLight: HOUSE_LIGHT, flames: 1, gi: true, giIntensity: 0.68, handheld: false, handBrightness: 1,
    re4: true, post: true, ao: true, shadows: true, contact: true, debugPass: 0,
    fov: 55, eyeHeight: 1.6, headBob: reduceMotion ? 0 : HEAD_MOTION, autoSharp: true, noEnemies: calm, unlockDoors: false, freeCam: false, hints: true, inspector: false,
  };
  const setters = {
    exposure: setExposure,
    houseLight: setHouseLight,
    flames: (v) => { flameScale = v; setHouseLight(houseLight); },
    gi: setGI,
    giIntensity: (v) => { giIntensity = v; setHouseLight(houseLight); },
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
    headBob: (v) => { headBob = clamp01(v); remember('manor-head-motion', headBob); },
    autoSharp: (v) => governor.choose(v ? true : pictureScale),
    sharpness: (v) => governor.choose(v),
    noEnemies: (v) => keepEnemiesAway(!!v),
    unlockDoors: (v) => { wing2.unlockAll(!!v); if (v) bag.toast('Every door in the house opens now.'); },
    freeCam: (v) => { freeCam = !!v; posed = true; },
    hints: (v) => interact.setHints(v),
    inspector: (v) => setInspector(!!v),
    soundOn: (v) => sound.setEnabled(v),
    volume: (v) => sound.setVolume(v),
  };
  panel = createPanel(document.getElementById('hud'), {
    viewpoints: VIEWPOINTS.map((vp) => vp.name),
    passes: PASS_NAMES,
    sound,
    get: () => ({
      exposure, flames: flameScale, gi: giEnabled, giIntensity, houseLight,
      handheld: held === 'candle', handBrightness: handScale,
      hints: interact.getHints(), soundOn: sound.getEnabled(), volume: sound.getVolume(), re4: re4Mood, post: postEnabled, ao: aoEnabled,
      shadows: shadowsEnabled, contact: contactEnabled, debugPass, fov: Math.round(camera.fov),
      eyeHeight, headBob, autoSharp: governor.auto(), sharpness: pictureScale, noEnemies: calm, unlockDoors: wing2.unlocked(), freeCam, viewpoint: posed ? activeViewpoint : -1, inspector: !gameplayMode,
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
  // Same four keys as before, plus the feel state. `x/y/z` is still the camera.
  window.__MANOR__.getPlayer = () => ({
    x: camera.position.x, y: camera.position.y, z: camera.position.z, posed, freeCam,
    crouching: player.crouching, isJogging: player.isJogging, isTurning: player.isTurning, isAiming: player.isAiming,
    stridePhi: player.stridePhi, speed: player.speed, vx: player.vx, vz: player.vz,
    bodyX: player.x, bodyZ: player.z, eye: player.eye, yaw, pitch, roll: camera.rotation.z,
    surface: surfaceNow, room: roomNow,
  });
  // Everything a feel test wants to see, in one call. Footsteps are logged with the phase they fired at (phase/π mod 1 should be ~0).
  window.__MANOR__.getFeelState = () => ({
    stance: stanceKey, targetSpeed: targetSpeedNow, speed: player.speed, simTime,
    stridePhi: player.stridePhi, stepCount: player.stepCount, footsteps: footLog.slice(),
    fatigue: player.fatigue, jogSeconds: player.jogSeconds,
    bob: { amp: bob.amp, y: bob.y, x: bob.x, roll: bob.roll, pitch: bob.pitch, heel: heel.pos, breathY: bob.breathY, strafeRoll: player.strafeRoll },
    quickTurn: { active: quickTurn.active, t: quickTurn.t, dur: quickTurn.dur, roll: quickTurn.roll, cooldown: quickTurn.cooldown, dir: quickTurn.dir },
    viewmodel: { held, lamp: lampLit(), pos: Array.from(vm.s.subarray(0, 3)), rot: Array.from(vm.s.subarray(3, 6)), tip: sharedUniforms.uHandPos.value.toArray(), aim: sharedUniforms.uHandDir.value.toArray() },
    surface: surfaceNow, room: roomNow, tension, hpNorm, gameplayMode, lastAction,
  });
  // Test hooks for tools/verify_engine.mjs.
  window.__MANOR__.portals = portals;
  window.__MANOR__.gi = gi;
  window.__MANOR__.wing2 = wing2;
  window.__MANOR__.batched = joined;
  window.__MANOR__.portalState = () => portals.state();
  window.__MANOR__.setPortalState = (id, state) => wing2.setDoor(id, state);
  window.__MANOR__.getCurrentRoom = () => portals.room();
  /** Stands the player in a room, facing into it. */
  window.__MANOR__.teleportToRoom = (id) => {
    const spot = ROOM_SPOTS[id];
    if (!spot) return false;
    standAt(...spot);
    return true;
  };
  window.__MANOR__.nav = nav;
  window.__MANOR__.enemyManager = enemies;
  window.__MANOR__.enemies = () => enemies.state();
  window.__MANOR__.spawnEnemy = (arch, room, x, z, extra) => enemies.spawn(arch, room, x, z, extra).id;
  window.__MANOR__.emitSound = emitSound;
  window.__MANOR__.getTension = () => tension;
  window.__MANOR__.getPlayerHP = () => combat.hp();
  window.__MANOR__.defeat = defeat;
  window.__MANOR__.renderer = renderer;
  window.__MANOR__.materials = materials;
  window.__MANOR__.scene = opaqueScene;
  window.__MANOR__.assets = assets;
  window.__MANOR__.sharedUniforms = sharedUniforms;
  window.__MANOR__.setRenderEnabled = (on) => { renderEnabled = !!on; };
  window.__MANOR__.sound = sound; // test hook: the spatial-audio API (play / setRoom / setTension / state)
  window.__MANOR__.setTension = (t, hp = 1) => { tension = feel.clamp(t, 0, 1); hpNorm = feel.clamp(hp, 0, 1); pushTension(); };
  window.__MANOR__.setAds = (on) => { aimHeld = !!on; };
  window.__MANOR__.combat = combat;
  window.__MANOR__.matterOf = matterOf;
  window.__MANOR__.reflections = () => roomCubes.state();
  window.__MANOR__.rebakePMREM = (room = portals.room()) => roomCubes.bakeRoom(room, opaqueScene, { hideList: notReflected });
  window.__MANOR__.decalStats = () => combat.decals.getStats();
  window.__MANOR__.clearDecals = () => combat.decals.clearAll();
  window.__MANOR__.triggerWorldEvent = events.trigger;
  window.__MANOR__.resetWorldEvent = events.reset;
  window.__MANOR__.worldEventState = events.state;
  window.__MANOR__.chandelier = chandelier;
  window.__MANOR__.curtainPush = studyParlor.curtainPush;
  window.__MANOR__.intro = () => (intro ? { active: intro.active(), time: intro.time() } : null);
  window.__MANOR__.fpRig = rig;
  window.__MANOR__.getBullseyeGlareState = combat.getBullseyeGlareState;
  window.__MANOR__.onAction = (name, fn) => { if (fn) actionHandlers[name] = fn; else delete actionHandlers[name]; };
  window.__MANOR__.clearFootsteps = () => { footLog.length = 0; };
  interact.setRmbBlocked(() => combat.isAimable());
  interact.setClickBlocked(() => aimHeld && combat.isGun());
  window.__MANOR__.walkMap = walkMap;
  window.__MANOR__.physics = physics;
  window.__MANOR__.rapier = rapier;
  window.__MANOR__.dynProps = dynProps;
  window.__MANOR__.gameState = () => syncGameState();
  window.__MANOR__.interact = () => ({ ...interact.state(), bag: bag.ids(), bagOpen: bag.isOpen(), held, sound: sound.state() });
  window.__MANOR__.project = (x, y, z) => {
    const p = new THREE.Vector3(x, y, z).project(camera);
    return [(p.x + 1) * 0.5 * window.innerWidth, (1 - p.y) * 0.5 * window.innerHeight];
  };
  window.__MANOR__.examineAudit = () => interact.audit();
  window.__MANOR__.puzzleState = () => puzzle.snapshot();
  window.__MANOR__.giveItem = (id) => puzzle.give(id);
  window.__MANOR__.puzzle = puzzle;
  window.__MANOR__.wing3 = wing3;
  window.__MANOR__.portraitClue = portraitClueState;
  window.__MANOR__.portraitReveal = revealAmount;
  // Test hook: the held object's bounds on screen, in normalised device coordinates (-1..1), or null when nothing is held.
  window.__MANOR__.heldScreenBox = () => {
    const obj = heldObject();
    if (!obj) return null;
    poseViewmodelCam(); obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(viewmodelCam);
      lo[0] = Math.min(lo[0], v.x); lo[1] = Math.min(lo[1], v.y); hi[0] = Math.max(hi[0], v.x); hi[1] = Math.max(hi[1], v.y);
    }
    return { x0: lo[0], y0: lo[1], x1: hi[0], y1: hi[1] };
  };
  // Test hook: the object currently in the hand (its world matrix is what uHandPos must agree with).
  const heldObject = () => (held === 'flashlight' ? heldTorch : held === 'lantern' ? heldLantern : held === 'candle' ? handheld.root : held ? combat.gunObject : null);
  window.__MANOR__.heldObject = heldObject;
  window.__MANOR__.viewmodelCam = viewmodelCam;
  window.__MANOR__.fov = () => camera.fov;
  window.__MANOR__.setItemsVisible = (on) => { for (const d of items) if (d.place) d.object.visible = on; };
  // ?testSkin=1: the two-bone skinning fixture, to prove skinning, tangents and the viewmodel pass on any machine.
  let testMixer = null;
  if (query.has('testSkin')) {
    const hand = await assets.loadGLB('./assets/models/viewmodel/test_skinned_hand.glb', { sharedUniforms, materialOpts: { isViewmodel: true } });
    if (hand) {
      hand.scene.position.set(0.10, -0.30, -0.62);
      hand.scene.rotation.set(-0.25, 0.35, 0.1);
      viewmodelCam.add(hand.scene);
      viewmodelScene.add(viewmodelCam);
      testMixer = new THREE.AnimationMixer(hand.scene);
      testMixer.clipAction(THREE.AnimationClip.findByName(hand.animations, 'fp_test_idle')).play();
      window.__MANOR__.testSkin = {
        ...hand, mixer: testMixer,
        mesh: hand.meshes.find((m) => m.isSkinnedMesh),
      };
    }
  }
  applyViewpoint(0);
  /** Puts the player's body at the nearest free spot to (x, z), facing `heading` (0 looks north, down the hall). */
  function standAt(x, z, heading = 0) {
    [x, z] = walkMap.nearestStand(x, z);
    Object.assign(player, { x, y: physics.groundHeight(x, 0, z) ?? 0, z, eye: eyeHeight, vx: 0, vz: 0, offX: 0, offZ: 0, strafeRoll: 0 });
    cancelQuickTurn();
    posed = false;
    yaw = heading; pitch = 0;
    vm.reset = true;
    camera.fov = walkFov;
    camera.updateProjectionMatrix();
    updateHUD();
  }
  /** Stands the player up where the opening leaves them, looking down the hall, lamp in hand. */
  function endIntro() {
    const [x, z] = walkMap.nearestStand(...INTRO.at);
    Object.assign(player, { x, y: physics.groundHeight(x, 0, z) ?? 0, z, eye: eyeHeight, vx: 0, vz: 0, offX: INTRO.at[0] - x, offZ: INTRO.at[1] - z, strafeRoll: 0 });
    yaw = pitch = 0;
    vm.reset = true;
    progress.introSeen = true;
    puzzle.save();
    setHeld('flashlight');
  }
  if (!progress.introSeen && !captureMode && !query.has('skipIntro')) {
    posed = false;
    setHeld(null);
    camera.fov = walkFov;
    camera.updateProjectionMatrix();
    [player.x, player.z] = walkMap.nearestStand(...INTRO.at);
    yaw = pitch = 0;
    intro = createIntro({ camera, rig, sound, reduced: reduceMotionMQ.matches, eye: eyeHeight, onEnd: endIntro });
    updateHUD();
  }
  else if (progress.ledger && !captureMode) {
    // The last sealed page: the player wakes at the ledger desk, whatever happened after it.
    standAt(-9.7, -2.8, Math.PI);
    setHeld('flashlight');
  } else if (!captureMode) setHeld('flashlight'); // the house is dark: the lamp is lit from the first step
  // Everything is drawn once, very small, behind the loading screen. Otherwise each room stops the game when it first comes
  // into view, while the browser compiles its shaders and sends its textures and shapes to the graphics card.
  if (query.has('warm') || !captureMode) {
    setStatus('Lighting the candles...');
    renderer.setRenderTarget(opaqueHDR);
    const everything = [opaqueScene, flameScene, crystalScene, motesScene, contactShadowScene, viewmodelScene];
    const eye = camera.clone(false), unculled = [];
    eye.layers.enableAll();
    await Promise.race([Promise.all(everything.map((s) => renderer.compileAsync(s, eye))).catch(() => {}), new Promise((r) => setTimeout(r, 20000))]);
    for (const s of everything) s.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; unculled.push(o); } });
    opaqueHDR.viewport.set(0, 0, 32, 32);
    renderer.setRenderTarget(opaqueHDR);
    renderer.clear(true, true, false);
    for (const s of everything) renderer.render(s, eye);
    opaqueHDR.viewport.set(0, 0, rtW, rtH);
    renderer.setRenderTarget(null);
    for (const o of unculled) o.frustumCulled = true;
  }
  document.getElementById('loading-overlay')?.classList.add('done');

  // =========================================================================
  // MAIN REAL-TIME RENDER LOOP
  // =========================================================================
  let prevTime = performance.now();
  let giRoom = 'zone_a';
  let fpsAccum = 0, fpsFrames = 0;
  const fpsEl = document.getElementById('hud-fps');

  const handFlamePos = new THREE.Vector3();
  const handCamDir = new THREE.Vector3(0, 0, -1);

  // =========================================================================
  // FIRST-PERSON FEEL: locomotion, quick-turn, head bob, held-light springs
  // =========================================================================
  const _e = new THREE.Euler();
  const locoInput = { ix: 0 }; // filled by updateLocomotion each frame (strafe input, for the lean)
  let lastExertion = 0;
  // Head bob off, or the OS asking for reduced motion, silences every camera offset. The stride phase keeps running either way.
  const headMotion = () => (reduceMotionMQ.matches ? 0 : headBob);
  const bobOn = () => headMotion() > 0;

  function playFootstep(kind, left, surface, gainMul) {
    sound.play(`footstep-${surface}${kind === 'walk' ? '' : `-${kind}`}`, {
      gain: FLOOR_STEP[surface].gain * gainMul,
      panOffset: left ? -0.08 : 0.08, // the left and right boot sit a hair either side of centre
    });
  }

  /** Called the moment the stride phase crosses k·π, which is the heel-strike trough of the bob. */
  function onFootstep(index, stance) {
    const surface = walkMap.getFloorMaterial(player.x, player.z);
    surfaceNow = surface;
    const kind = player.crouching ? 'crouch' : stance.key === 'jog' ? 'jog' : 'walk';
    const left = index % 2 === 0;
    playFootstep(kind, left, surface, player.isAiming ? (player.crouching ? 0.4 : 0.65) : 1);
    const loud = (STEP_NOISE[surface] ?? STEP_NOISE.stone)[['crouch', 'walk', 'jog'].indexOf(kind)];
    emitSound('footstep', loud * (player.isAiming ? 0.7 : 1), [player.x, 0, player.z]);
    if (bobOn()) heel.vel += feel.HEEL[kind] * FLOOR_STEP[surface].impulse;
    player.stepCount++;
    footLog.push({ step: index, phase: (player.stridePhi / Math.PI) % 1, surface, stance: kind, left, at: simTime });
    if (footLog.length > 256) footLog.shift();
  }

  function updateQuickTurn(dt) {
    const qt = quickTurn;
    if (qt.cooldown > 0) qt.cooldown = Math.max(0, qt.cooldown - dt);
    if (!qt.active) return;
    qt.t += dt;
    const u = Math.min(1, qt.t / qt.dur);
    const eased = feel.easeInOutCubic(u);
    yaw = qt.startYaw + qt.dir * Math.PI * eased;
    // Pitch settles toward the horizon so a turn never ends staring at the floor or the ceiling.
    pitch = feel.clamp(qt.startPitch * (1 - (1 - feel.QUICK_TURN.horizon) * eased) + qt.mousePitch, -1.35, 1.35);
    qt.roll = qt.noRoll ? 0 : feel.QUICK_TURN.roll * Math.sin(u * Math.PI) * qt.dir;
    if (!qt.stepped && u >= feel.QUICK_TURN.stepAt) {
      qt.stepped = true;
      const x = posed ? camera.position.x : player.x, z = posed ? camera.position.z : player.z;
      playFootstep('jog', qt.dir > 0, walkMap.getFloorMaterial(x, z), 1); // the heel pivot
    }
    if (u >= 1) {
      yaw = qt.startYaw + qt.dir * Math.PI;
      qt.active = false;
      qt.roll = 0;
      qt.cooldown = feel.QUICK_TURN.cooldown;
      player.isTurning = false;
    }
  }

  /** Moves the body (or the fly camera). Returns the stance in force, or null when the camera is posed or free. */
  function updateLocomotion(dt, input) {
    let ix = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    let iz = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    if (interact.isExamining() || uiOpen()) ix = iz = 0;
    const moving = ix !== 0 || iz !== 0;
    if (ix !== 0 && iz !== 0) { ix *= Math.SQRT1_2; iz *= Math.SQRT1_2; }
    input.ix = ix;
    const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
    const fx = -sinY, fz = -cosY, rx = cosY, rz = -sinY;
    const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');

    if (freeCam) {
      // The fly camera keeps its own brisk speeds and has no stride, so nothing advances the stride phase here.
      const speed = shift ? 3.2 : 1.75;
      camera.position.x += (fx * iz + rx * ix) * speed * dt;
      camera.position.z += (fz * iz + rz * ix) * speed * dt;
      if (keys.has('KeyE')) camera.position.y += speed * 0.7 * dt;
      if (keys.has('KeyQ')) camera.position.y -= speed * 0.7 * dt;
      camera.position.x = Math.max(-13.35, Math.min(9.75, camera.position.x));
      camera.position.y = Math.max(0.1, Math.min(4.85, camera.position.y));
      camera.position.z = Math.max(-11.3, Math.min(-0.1, camera.position.z));
      player.speed = 0; player.vx = player.vz = 0; player.isJogging = false;
      return null;
    }

    if (posed && (moving || player.isAiming)) {
      const [sx, sz] = walkMap.nearestStand(camera.position.x, camera.position.z);
      Object.assign(player, {
        x: sx, y: physics.groundHeight(sx, 0, sz) ?? 0, z: sz, eye: camera.position.y, vx: 0, vz: 0, strafeRoll: 0,
        offX: camera.position.x - sx, offZ: camera.position.z - sz,
      });
      posed = false;
      updateHUD();
    }
    if (posed) { player.speed = 0; player.isJogging = false; return null; }
    if (dt <= 1e-4) return feel.STANCES[stanceKey]; // no time passed: nothing to integrate or divide by

    // Under something too low to stand beneath, letting go of crouch does nothing until there is room.
    const crouch = crouchToggle || ctrlHeld || (player.crouching && !physics.canStand(player, BODY_RADIUS, BODY.height));
    if (crouch !== player.crouching) {
      player.crouching = crouch;
      sound.play('crouch-cloth');
    }
    // Jogging is forward and diagonal only, and not while crouched; backpedalling always drops to the walk.
    const jog = shift && iz > 0 && !crouch && !player.isAiming;
    const st = player.isAiming ? (crouch ? feel.STANCES.crouchAds : feel.STANCES.ads)
      : crouch ? feel.STANCES.crouch : jog ? feel.STANCES.jog : feel.STANCES.walk;
    stanceKey = st.key;
    player.isJogging = jog;

    // Tiredness trims the jog cap a little (2.55 -> 2.28 m/s) after 6 s of continuous jogging.
    const cap = jog ? 1 - player.fatigue * (1 - feel.JOG_CAP_TIRED / st.fwd) : 1;
    const ads = combat.adsTuning();
    const aimPace = player.isAiming && ads ? ads.speed / WEAPONS.revolver_webley.ads.speed : 1; // the stance is the revolver's
    hitStun = Math.max(0, hitStun - dt);
    const spd = moving ? feel.targetSpeed(st, ix, iz, cap * aimPace) * (hitStun > 0 ? 0.55 : 1) : 0;
    let mvx = (fx * iz + rx * ix) * spd, mvz = (fz * iz + rz * ix) * spd;
    if (quickTurn.active) { mvx *= feel.QUICK_TURN.damp; mvz *= feel.QUICK_TURN.damp; }
    targetSpeedNow = Math.hypot(mvx, mvz);

    const grip = 1 - Math.exp(-dt * feel.inertiaRate(player.vx, player.vz, mvx, mvz));
    player.vx += (mvx - player.vx) * grip;
    player.vz += (mvz - player.vz) * grip;
    const body = physics.moveCapsule({
      pos: player, vel: _vel.set(player.vx, 0, player.vz), dt, radius: BODY_RADIUS, height: BODY.height, crouchHeight: BODY.crouch, crouching: crouch,
    });
    let nx = body.pos.x, nz = body.pos.z;
    // Nobody stands inside a servant, and being pushed by one never puts the player into a wall.
    const [px, pz] = enemies.keepApart(nx, nz, BODY_RADIUS);
    if (px !== nx || pz !== nz) {
      const out = physics.moveCapsule({
        pos: { x: nx, y: player.y, z: nz }, vel: _vel.set((px - nx) / dt, 0, (pz - nz) / dt), dt, radius: BODY_RADIUS, height: BODY.height, crouchHeight: BODY.crouch, crouching: crouch,
      });
      nx = out.pos.x; nz = out.pos.z;
    }
    player.y += (body.pos.y - player.y) * (1 - Math.exp(-dt * 14)); // a tread is climbed, not jumped
    const walked = Math.hypot(nx - player.x, nz - player.z);
    // What the collision let through is the real velocity: pushing into a wall stores no phantom momentum.
    if (dt > 1e-4) { player.vx = (nx - player.x) / dt; player.vz = (nz - player.z) / dt; }
    player.x = nx;
    player.z = nz;
    player.speed = Math.hypot(player.vx, player.vz);

    // The one stride clock: π per footstep, advanced by ground covered. A footstep fires as it crosses k·π.
    const before = Math.floor(player.stridePhi / Math.PI);
    player.stridePhi += Math.PI * (walked / st.step);
    const after = Math.floor(player.stridePhi / Math.PI);
    if (after > before) onFootstep(after, st);

    if (jog) { if (player.speed > 0.5) player.jogSeconds += dt; } else player.jogSeconds = 0;
    const tired = player.jogSeconds > feel.JOG_TIRE_AFTER;
    player.fatigue = feel.clamp(player.fatigue + (tired ? dt / feel.JOG_TIRE_RAMP : -dt / feel.JOG_RECOVER), 0, 1);

    const settle = Math.exp(-dt * 8);
    player.offX *= settle;
    player.offZ *= settle;
    player.eye += (eyeHeight * (st.eye / feel.EYE_REF) - player.eye) * (1 - Math.exp(-dt * feel.EYE_RATE));
    const wantFov = player.isAiming && ads ? ads.fov : walkFov;
    const fov = camera.fov - fovKick;
    if (Math.abs(fov - wantFov) > 0.01 || fovKick !== kick.fov) {
      const k = player.isAiming && ads ? ads.k : combat.adsBlend() > 0 ? ADS_OUT_K : 8;
      fovKick = kick.fov < 0.01 ? 0 : kick.fov;
      camera.fov = fov + (wantFov - fov) * (1 - Math.exp(-dt * k)) + fovKick;
      camera.updateProjectionMatrix();
      updateHUD();
    }
    return st;
  }

  /** Places the camera: body position plus the four bob axes, the strafe lean, breathing and the quick-turn bank. */
  function updatePose(dt, st, ix) {
    let pitchOffset = 0;
    let roll = quickTurn.roll * headMotion();
    if (st) {
      const family = player.crouching ? 'crouch' : st.key === 'jog' ? 'jog' : 'walk';
      const m = feel.BOB[family];
      const aimMul = player.isAiming ? combat.adsTuning()?.bob ?? feel.BOB_ADS : 1;
      const k = 1 - Math.exp(-dt * feel.BOB_RATE);
      bob.My += (m.y * aimMul - bob.My) * k;
      bob.Mx += (m.x * aimMul - bob.Mx) * k;
      bob.Mroll += (m.roll * aimMul - bob.Mroll) * k;
      bob.Mpitch += (m.pitch * aimMul - bob.Mpitch) * k;
      bob.amp += (feel.clamp(player.speed / st.fwd, 0, feel.AMP_MAX) - bob.amp) * k;

      // Reduced motion / "Head bob" off silences every camera offset below. The stride phase itself keeps running.
      // Tilting upsets the stomach far more than moving does, so it fades twice as fast.
      const on = headMotion(), tilt = on * on;
      feel.bobCurves(player.stridePhi, bobShape);
      bob.y = bobShape.y * bob.My * bob.amp * on;
      bob.x = bobShape.x * bob.Mx * bob.amp * on;
      bob.roll = bobShape.roll * bob.Mroll * bob.amp * tilt;
      bob.pitch = bobShape.pitch * bob.Mpitch * bob.amp * tilt;
      feel.stepHeelSpring(heel, dt);

      const lean = player.isAiming ? 0.006 : st.key === 'jog' ? 0.028 : 0.016;
      player.strafeRoll += (-ix * lean - player.strafeRoll) * (1 - Math.exp(-dt * feel.STRAFE_ROLL_RATE));

      // Breathing: slow and calm at rest, quicker with tension, and mostly masked while moving.
      const B = feel.BREATH;
      bob.breathPhase += dt * Math.PI * 2 * feel.breathRate(tension);
      const calm = 1 - (1 - B.whileMoving) * Math.min(1, bob.amp);
      bob.breathY = Math.sin(bob.breathPhase) * (B.y + B.yTension * tension) * (player.isAiming ? 0.35 : 1) * calm * on;
      bob.breathPitch = Math.sin(bob.breathPhase - B.pitchLag) * (B.pitch + B.pitchTension * tension) * (player.isAiming ? 0.30 : 1) * calm * on;

      const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
      camera.position.set(
        player.x + player.offX + cosY * bob.x,
        player.y + player.eye + bob.y + heel.pos * on + bob.breathY,
        player.z + player.offZ - sinY * bob.x
      );
      pitchOffset = bob.pitch + bob.breathPitch;
      roll += bob.roll + player.strafeRoll * tilt;
    } else {
      // Posed (a viewpoint) or free camera: the picture is exactly what was asked for.
      player.strafeRoll = 0;
      bob.amp = bob.y = bob.x = bob.roll = bob.pitch = bob.breathY = bob.breathPitch = 0;
      heel.pos = heel.vel = 0;
    }
    combat.cameraOffset(kick, !reduceMotionMQ.matches);
    camera.rotation.set(feel.clamp(pitch + pitchOffset + kick.pitch, -1.5, 1.5), yaw + kick.yaw, roll + kick.roll, 'YXZ');
  }

  function updateAudioListener() {
    const x = posed || freeCam ? camera.position.x : player.x;
    const z = posed || freeCam ? camera.position.z : player.z;
    const room = walkMap.getRoomAt(x, z);
    if (room !== roomNow) { roomNow = room; sound.setRoom(room); }
    surfaceNow = walkMap.getFloorMaterial(x, z);
    sound.setListener(camera);
    const exertion = player.jogSeconds > feel.JOG_TIRE_AFTER ? 1 : 0;
    if (exertion !== lastExertion) { lastExertion = exertion; pushTension(); }
  }
  function pushTension() {
    sound.setTension(tension, hpNorm, { exertion: lastExertion });
  }

  /**
   * The held light on a 2nd-order spring, so it trails the turn of the view and the walk instead of being bolted to the camera.
   * The rest pose is the same FOV-aware lower-right framing as before; the spring adds lag on top of it. Everything the
   * shaders and the light solver read (uHandPos, uHandDir, the shadow and bounce origin) comes from the solved transform.
   */
  function updateViewmodel(dt, t) {
    const live = !posed && !freeCam;
    const velX = live ? player.vx : 0, velZ = live ? player.vz : 0;
    const inv = dt > 1e-4 ? 1 / dt : 0;
    // Tracked every frame, so equipping a light later never sees a stale jump.
    let dYaw = feel.wrapAngle(yaw - vm.prevYaw), dPitch = pitch - vm.prevPitch;
    let aX = (velX - vm.prevVx) * inv, aZ = (velZ - vm.prevVz) * inv;
    vm.prevYaw = yaw; vm.prevPitch = pitch; vm.prevVx = velX; vm.prevVz = velZ;
    if (!held) return;
    const S = vm.s, V = vm.v, T = vm.t;
    if (vm.reset) {
      S.fill(0); V.fill(0);
      dYaw = dPitch = aX = aZ = 0;
      vm.accR = vm.accB = 0;
      vm.reset = false;
    }
    const tune = feel.VIEWMODEL[held] ?? feel.VIEWMODEL.gun;
    const ads = player.isAiming && tune.aimable ? feel.VIEWMODEL_ADS : null;
    const lag = ads ? combat.adsTuning()?.lag ?? ads.lag : 1;
    const kPos = tune.kPos * lag, kRot = tune.kRot * lag;
    const limPos = ads ? ads.pos : tune.pos, limRot = (ads ? ads.rotDeg : tune.rotDeg) * Math.PI / 180;

    _camDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
    // Ground velocity and acceleration in the camera's frame: right, and back (-forward).
    const vR = velX * cosY - velZ * sinY, vB = velX * sinY + velZ * cosY;
    const ka = 1 - Math.exp(-dt * 18);
    vm.accR += (feel.clamp(aX * cosY - aZ * sinY, -14, 14) - vm.accR) * ka;
    vm.accB += (feel.clamp(aX * sinY + aZ * cosY, -14, 14) - vm.accB) * ka;

    const yawRate = feel.clamp(dYaw * inv, -feel.VIEW_RATE_MAX, feel.VIEW_RATE_MAX);
    const pitchRate = feel.clamp(dPitch * inv, -feel.VIEW_RATE_MAX, feel.VIEW_RATE_MAX);
    T[0] = kPos * yawRate;                 // turning left leaves the hand trailing to the right...
    T[1] = -kPos * pitchRate;              // ...looking up leaves it trailing low
    T[2] = -vB * feel.SWAY.tuck;
    T[3] = -kRot * pitchRate;
    T[4] = -kRot * yawRate;
    T[5] = -vR * feel.SWAY.roll;
    if (tune.pendulum) {                   // the lantern hangs from its bail: horizontal acceleration swings it
      T[3] += tune.pendulum * vm.accB / 9.81;
      T[5] -= tune.pendulum * vm.accR / 9.81;
    }
    feel.stepSprings(S, V, T, tune.w0 * (ads ? ads.w0 : 1), ads ? ads.zeta : tune.zeta, dt);
    for (let i = 0; i < 6; i++) {
      const lim = i < 3 ? limPos : limRot;
      if (S[i] > lim) { S[i] = lim; if (V[i] > 0) V[i] = 0; } else if (S[i] < -lim) { S[i] = -lim; if (V[i] < 0) V[i] = 0; }
    }

    // Rest pose: lower right of the viewmodel camera's picture, which neither zooms nor narrows with the aim.
    poseViewmodelCam();
    const halfH = Math.tan(THREE.MathUtils.degToRad(viewmodelCam.fov) * 0.5);
    const halfW = halfH * camera.aspect;
    const handDist = Math.min(1.2, 0.50 * Math.max(1, 0.52 / halfH, 0.92 / halfW));
    const HAND_NDC_X = 0.44, HAND_NDC_Y = 0.95;
    const handRight = Math.min(0.41, HAND_NDC_X * halfW * handDist);
    const handDown = HAND_NDC_Y * halfH * handDist;
    // Stride sway and a little idle drift. With head bob off only a faint 0.2x of the drift is left.
    const on = bobOn() ? 0.3 + 0.7 * headMotion() : 0, idle = Math.max(0.2, on);
    const swayX = Math.sin(player.stridePhi) * 0.012 * bob.amp * on + Math.sin(t * 1.4) * 0.004 * idle;
    // 0.010 is the old standstill lift of the held light (|cos| of a stopped walk cycle); it keeps the rest framing as it was.
    const swayY = 0.010 - bobShape.y * 0.006 * bob.amp * on + Math.cos(t * 1.9) * 0.003 * idle;
    const lamp = lampLit(), belt = lamp !== held;
    if (combat.isGun()) combat.poseGun(S, swayX, swayY);
    if (!lamp) return;
    _base.copy(camera.position)
      .addScaledVector(_camDir, handDist - S[2])
      .addScaledVector(_camRight, handRight + swayX + S[0])
      .addScaledVector(_camUp, -handDown + swayY + S[1]);

    if (belt) _base.addScaledVector(_camRight, -2 * handRight - 0.02).addScaledVector(_camUp, -0.13); // at the left hip, clear of the gun
    if (lamp === 'flashlight') {
      // The beam converges on a point 4 m ahead, then the wrist's lag rotates it (in camera space).
      _aim.copy(camera.position).addScaledVector(_camDir, 4.0).sub(_base).normalize();
      _q0.setFromEuler(_e.set(S[3], S[4], 0, 'YXZ'));
      _q1.copy(camera.quaternion).multiply(_q0).multiply(_q2.copy(camera.quaternion).invert());
      _aim.applyQuaternion(_q1);
      _side.crossVectors(_aim, _camUp).normalize();
      heldTorch.quaternion.setFromRotationMatrix(_basis.makeBasis(_aim, _up.crossVectors(_side, _aim), _side));
      heldTorch.position.copy(_base);
      if (!belt) combat.carry(held, heldTorch); else heldTorch.updateMatrixWorld(true);
      const hood = combat.hood();
      heldTorch.userData.shutterPivot.rotation.y = hood.angle;
      _tip.copy(BULLSEYE_LENS).applyQuaternion(heldTorch.quaternion).add(heldTorch.position);
      _aim.set(1, 0, 0).applyQuaternion(heldTorch.quaternion);
      sharedUniforms.uHandDir.value.copy(_aim);
      // Oil light through a thick lens. Aiming brings the lens to focus: a third more light on the same spot.
      _flux.set(1.0, 0.72, 0.38).multiplyScalar(64.0 * handScale * hood.amount * (1 + 0.35 * combat.adsBlend()));
    } else if (held === 'lantern') {
      // Swings from the bail, which stays put in space while the body of the lantern moves under it.
      const tiltX = S[3] + (1 - tune.upright) * pitch + Math.sin(t * 1.3) * 0.012 + swayY * 1.5;
      const tiltZ = S[5] + swayX * 2.2;
      _q1.setFromEuler(_e.set(tiltX, yaw - 0.35 + S[4], tiltZ, 'YXZ'));
      _pivot.set(0, tune.pivotY - 0.035, 0).add(_base).addScaledVector(_camDir, 0.08); // the bail, where the fist is, just under eye level
      heldLantern.quaternion.copy(_q1);
      heldLantern.position.copy(_pivot).sub(_tmp.set(0, tune.pivotY, 0).applyQuaternion(_q1));
      combat.carry(held, heldLantern);
      _tip.set(0, LANTERN_FLAME_Y, 0).applyQuaternion(heldLantern.quaternion).add(heldLantern.position);
      // Steadier, more yellow and a little stronger than the candle.
      const lFlicker = 1.0 + 0.022 * Math.sin(t * 3.1 + 0.6) + 0.012 * Math.sin(t * 8.3);
      _flux.set(1.0, 0.47, 0.12).multiplyScalar(4.5 * handScale * lFlicker);
    } else {
      // The chamberstick stays upright whatever the view does (92% of the camera's pitch is cancelled).
      handheld.root.position.copy(_base);
      handheld.root.rotation.set(S[3] + (1 - tune.upright) * pitch, yaw - 0.35 + S[4], S[5], 'YXZ');
      combat.carry(held, handheld.root);
      handheld.flameHolder.position.copy(handheld.root.position);
      handheld.flameHolder.quaternion.copy(handheld.root.quaternion);
      _tip.copy(handheld.localFlameOffset).applyQuaternion(handheld.root.quaternion).add(handheld.root.position);
      const hFlicker = 1.0 + 0.09 * Math.sin(t * 7.9 + 1.7) + 0.05 * Math.sin(t * 17.5);
      _flux.set(1.0, 0.38, 0.085).multiplyScalar(3.4 * handScale * hFlicker);
    }
    if (!belt) rig.setFx(_tip, lamp === 'flashlight' ? _aim : _camDir);
    handFlamePos.copy(_tip);
    handCamDir.copy(_camDir);
    sharedUniforms.uHandPos.value.copy(_tip);
    sharedUniforms.uHandCol.value.copy(_flux);

    // A beam puts far less light into the room as a whole than a bare flame of the same peak brightness.
    _bounce.copy(_flux);
    if (lamp === 'flashlight') _bounce.multiplyScalar(0.12);
    const vpl = computeDynamicHandheldVPL(portals, _tip, _camDir, _bounce);
    sharedUniforms.uVplPos.value.copy(vpl.pos);
    sharedUniforms.uVplNormal.value.copy(vpl.normal);
    sharedUniforms.uVplCol.value.copy(vpl.col);
  }


  /** The hands' camera: the player's eye, with a field of view that aiming and zooming leave alone. */
  function poseViewmodelCam() {
    viewmodelCam.fov = Math.min(55, Math.max(52, walkFov));
    viewmodelCam.aspect = camera.aspect;
    viewmodelCam.updateProjectionMatrix();
    viewmodelCam.position.copy(camera.position);
    viewmodelCam.quaternion.copy(camera.quaternion);
    viewmodelCam.updateMatrixWorld();
  }

  function animate(now) {
    if (paused) return;
    requestAnimationFrame(animate);
    const rawDtMs = Math.max(0.0, now - prevTime);
    if (!document.hidden) governor.frame(rawDtMs);
    if (rawDtMs > 0.0 && rawDtMs < 500.0) {
      lastFrameMs = lastFrameMs * 0.9 + rawDtMs * 0.1;
    }
    const clockDt = Math.min(0.05, rawDtMs * 0.001);
    prevTime = now;
    const t = now * 0.001;

    fpsAccum += rawDtMs * 0.001; // real time: the game clock never takes more than 0.05 s a frame
    fpsFrames++;
    if (fpsAccum >= 0.5 && fpsEl) {
      fpsEl.textContent = `${Math.round(fpsFrames / fpsAccum)} FPS${softwareGL ? ' · no graphics card' : ` · ${Math.round(pictureScale * 100)}% sharp`}`;
      fpsAccum = 0;
      fpsFrames = 0;
    }

    // Movement: a walking body by default, the old fly camera when "Free camera" is on.
    const dt = combat.freeze(clockDt); // a heavy blow holds the world still for a few hundredths of a second
    simTime += dt;
    updateQuickTurn(dt);
    if (aimHeld && (freeCam || interact.isExamining() || uiOpen())) aimHeld = false;
    combat.setAiming(aimHeld);
    combat.update(dt, { moving: player.speed > 0.15, crouching: player.crouching, tension, jogging: player.isJogging });
    player.isAiming = combat.isAiming();
    const stance = updateLocomotion(dt, locoInput);
    updatePose(dt, stance, locoInput.ix);
    if (intro?.active()) intro.update(clockDt);
    if (interact.isCloseup()) interact.updateCamera(dt);
    camera.updateMatrixWorld();
    if (portals.update(camera)) cullStale = 2;
    pickLamps();
    if (portals.room() !== giRoom) { giRoom = portals.room(); gi.follow(giRoom, portals).catch(() => {}); }
    updateAudioListener();
    puzzle.update(dt);
    interact.update(dt, keys);
    const live = !posed && !freeCam;
    const mood = events.update(dt, {
      player: { room: roomNow, x: live ? player.x : camera.position.x, z: live ? player.z : camera.position.z, walking: live && !intro?.active() },
      busy: interact.isExamining(), hasKey: bag.ids().includes('key'), reveal: portraitClueState().reveal,
    });
    compositeMat.uniforms.uExposure.value = exposure * mood.exposure;
    wing2.update(dt, {
      x: live ? player.x : camera.position.x, z: live ? player.z : camera.position.z, walking: live && !intro?.active(),
      moonBusy: 'EVT_MOONLIGHT_THRESHOLD' in events.state().running && !events.state().behindGlass, moonLevel: mood.moon,
      torch: { held: lampLit(), torchPos: sharedUniforms.uHandPos.value, aim: sharedUniforms.uHandDir.value, shutterClosed: combat.hood().amount < 0.5 },
    });

    wing3?.update(dt);

    const gs = syncGameState();
    const resting = gs.enemiesResting; // time stands still for AI & physics while examining or in a panel
    if (enemies.count()) {
      enemies.update(resting ? 0 : dt, {
        x: live ? player.x : camera.position.x, y: live ? player.y : 0, z: live ? player.z : camera.position.z, eye: live ? player.eye : camera.position.y,
        crouching: player.crouching, held: lampLit(), room: portals.room(), out: live && !intro?.active(),
      });
      if (enemies.moved()) cullStale = Math.max(cullStale, 1);
      const dread = enemies.tension();
      if (Math.abs(dread - tension) > 0.008 || (dread === 0 && tension !== 0)) { tension = dread; pushTension(); }
      enemies.blobs(contactBlobs.userData.setGuest);
    }
    rapier.step(resting ? 0 : dt);

    sharedUniforms.uTime.value = t;
    sharedUniforms.uCameraPos.value.copy(camera.position);
    compositeMat.uniforms.uTime.value = t;
    studyParlor.updateCurtain(camera.position, dt, t);

    // Animate per-candle organic convection flicker on all 32 Zone A fire emitters
    for (let i = 0; i < NUM_SPEC_CANDLES; i++) {
      const ph = repCandles[i].phase;
      const fl = 1.0 + 0.065 * Math.sin(t * 6.2 + ph) + 0.038 * Math.sin(t * 14.8 + ph * 2.1);
      candleColArr[i].copy(candleBaseColArr[i]).multiplyScalar(fl * flameScale * houseLight * events.levels.flames);
    }

    // Animate Zone B & Zone C lights + live 4-bounce dynamic hearth fire GI channel!
    const hearthWave = 1.0 + 0.14 * Math.sin(t * 8.4 + 0.7) + 0.09 * Math.sin(t * 17.3 + 2.1) + 0.05 * Math.cos(t * 25.1);
    sharedUniforms.uHearthFlicker.value = hearthWave * mood.hearth;
    for (let i = 0; i < NUM_STUDY_LIGHTS; i++) {
      const def = studyLightDefs[i];
      if (!lampOn[i]) { studyColArr[i].set(0, 0, 0); continue; }
      let fl = 1.0;
      if (def.kind === 'hearth') {
        fl = 1.0 + 0.16 * Math.sin(t * 9.2 + def.phase) + 0.11 * Math.sin(t * 19.6 + def.phase * 1.9);
        fl *= mood.hearth;
      } else if (def.kind === 'pendant') {
        fl = mood.pendant;
      } else if (def.kind === 'sconce') {
        // Burned almost out: it gutters, and now and then nearly goes.
        const gutter = Math.max(0, Math.sin(t * 0.9 + def.phase) * Math.sin(t * 2.3 + def.phase * 3.1) - 0.55) * 1.6;
        fl = (1.0 + 0.09 * Math.sin(t * 7.1 + def.phase) + 0.06 * Math.sin(t * 17.9 + def.phase * 2.7)) * (1 - gutter * 0.6);
      } else if (def.kind === 'study_ch' || def.kind === 'parlor_candle') {
        fl = 1.0 + 0.045 * Math.sin(t * 5.8 + def.phase) + 0.025 * Math.sin(t * 13.4 + def.phase * 2.3);
      }
      studyColArr[i].copy(studyBaseColArr[i]).multiplyScalar(fl * flameScale * houseLight * events.levels.flames);
    }

    // Held light: spring-solved pose, then the light, shadow and bounce origin read from it.
    updateViewmodel(dt, t);
    combat.late();
    intro?.poseHand();
    testMixer?.update(dt);
    updatePortraitClue({ held: lampLit(), torchPos: sharedUniforms.uHandPos.value, aim: sharedUniforms.uHandDir.value, dt, shutterClosed: combat.hood().amount < 0.5 });

    // =========================================================================
    // MULTI-PASS CUSTOM LINEAR HDR + TWO-PASS REFRACTION RENDER GRAPH
    // =========================================================================

    const isExamining = interact.isExamining();
    if (isExamining && !wasExamining) examineBackdropReady = false;
    wasExamining = isExamining;

    if (!renderEnabled) { frameCalls = frameTris = 0; return; } // test hook: simulate without drawing (software GL is slow)

    // PASS 0 (when active): Dynamic Handheld Candle Spot Shadow into Atlas Right Half
    let passCalls = 0;
    let passTris = 0;
    const accumInfo = () => {
      passCalls += renderer.info.render.calls;
      passTris += renderer.info.render.triangles;
    };
    const skipRoomForExamine = isExamining && !interact.isCloseup() && examineBackdropReady && debugPass === lastBackdropPass;
    if (!skipRoomForExamine) {
      // Only what can be seen from here is drawn. Things picked up or put down are looked at again now and then.
      if (cullStale > 0 || ++cullAge > 20) { culler.apply(); placeLightPools(); cullStale--; cullAge = 0; }
      bakeKeyLight(REGION[portals.room()]);
      if (relightAt.length && simTime > Math.min(...relightAt)) { relightAt.splice(relightAt.indexOf(Math.min(...relightAt)), 1); roomCubes.invalidateRoom(); }
      if (reflections) roomCubes.update(dt, portals.room(), opaqueScene, notReflected);

      const closeupFill = interact.isCloseup() && sharedUniforms.uHandEnabled.value < 0.5;
      const prevHandOn = sharedUniforms.uHandEnabled.value;
      const prevHandSpot = sharedUniforms.uHandSpot.value;
      if (closeupFill) {
        _savedHandPos.copy(sharedUniforms.uHandPos.value);
        _savedHandCol.copy(sharedUniforms.uHandCol.value);
        _savedVplCol.copy(sharedUniforms.uVplCol.value);
        _savedHandFlame.copy(handFlamePos);
        _savedHandCamDir.copy(handCamDir);
        _camDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
        _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
        _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
        _closeupFillPos.copy(camera.position).addScaledVector(_camRight, 0.24).addScaledVector(_camUp, 0.26).addScaledVector(_camDir, 0.10);
        sharedUniforms.uHandEnabled.value = 1.0;
        sharedUniforms.uHandSpot.value = 0.0;
        sharedUniforms.uHandPos.value.copy(_closeupFillPos);
        sharedUniforms.uHandCol.value.set(2.6, 1.85, 1.08);
        sharedUniforms.uVplCol.value.set(0, 0, 0);
        handFlamePos.copy(_closeupFillPos);
        handCamDir.copy(_camDir);
      }

      if (sharedUniforms.uHandEnabled.value > 0.5 && shadowsEnabled) {
        handShadowCam.position.copy(handFlamePos);
        handShadowCam.up.set(0, Math.abs(handCamDir.y) > 0.95 ? 0 : 1, Math.abs(handCamDir.y) > 0.95 ? 1 : 0);
        handShadowCam.lookAt(
          handFlamePos.x + handCamDir.x,
          handFlamePos.y + handCamDir.y,
          handFlamePos.z + handCamDir.z
        );
        handShadowCam.updateMatrixWorld(true);
        // Casters in another room only matter when the flame is near the open doorway to it.
        const lit = new Set([regionAt(handFlamePos.x, handFlamePos.z)]);
        for (const p of portals.portals.values()) {
          if (p.open < 0.02) continue;
          const across = p.axis === 'x' ? handFlamePos.x : handFlamePos.z, along = p.axis === 'x' ? handFlamePos.z : handFlamePos.x;
          if (Math.abs(across - p.wall) < 1.6 && along > p.lo - 1.2 && along < p.hi + 1.2) for (const id of p.rooms) lit.add(REGION[id]);
        }
        let proxyCount = 0;
        for (const [shadow, room] of bodyProxies) {
          if (!lit.has(REGION[room()])) continue;
          for (let i = 0; i < shadow.parts.length && proxyCount < proxyCap; i++) {
            shadow.pose(i, _proxyMat);
            proxyInst.setMatrixAt(proxyCount++, _proxyMat);
          }
        }
        proxyInst.count = proxyCount;
        if (proxyCount > 0) proxyInst.instanceMatrix.needsUpdate = true;
        for (const entry of skinnedShadows.values()) {
          const vis = lit.has(REGION[entry.room()]) && entry.root.visible;
          entry.mesh.visible = vis;
          if (vis) {
            entry.root.updateMatrixWorld(true);
            entry.src.skeleton.update();
            entry.mesh.matrix.copy(entry.src.matrixWorld);
            entry.mesh.matrixWorld.copy(entry.src.matrixWorld);
          }
        }
        for (const m of handShadowScene.children) {
          if (m.userData?.isSkinnedShadow) continue;
          m.visible = m === proxyInst ? proxyCount > 0 : m.userData.regions.some((q) => lit.has(q));
        }
        let litMask = 0;
        for (const r of lit) litMask |= (1 << r);
        staticShadowUnion?.setMask(litMask);
        for (const [proxy, leaf] of doorProxies) if (proxy.visible) { proxy.matrix.copy(leaf.matrixWorld); proxy.matrixWorldNeedsUpdate = true; }
        renderSpotShadowHalf(1, handShadowCam, handFlamePos, 12.0, sharedUniforms.uHandShadowMat.value, handShadowScene);
        accumInfo();
      }

      // PASS 1 & 2: Render Opaque Room, Contact Shadow Blobs & Flames into opaqueHDR
      renderer.setRenderTarget(opaqueHDR);
      renderer.setClearColor(0x000000, 1);
      renderer.clear(true, true, false);
      if (depthFirst) {
        let dMask = 0;
        for (const [bit, meshes] of depthRoomEntries) {
          if (meshes.some((m) => m.visible && (m.layers.mask & 1) !== 0)) dMask |= bit;
        }
        depthUnion.setMask(dMask);
        if (depthUnion.mesh.visible) {
          renderer.render(depthScene, camera); accumInfo();
        }
      }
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
      if (closeupFill) {
        sharedUniforms.uHandEnabled.value = prevHandOn;
        sharedUniforms.uHandSpot.value = prevHandSpot;
        sharedUniforms.uHandPos.value.copy(_savedHandPos);
        sharedUniforms.uHandCol.value.copy(_savedHandCol);
        sharedUniforms.uVplCol.value.copy(_savedVplCol);
        handFlamePos.copy(_savedHandFlame);
        handCamDir.copy(_savedHandCamDir);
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

      const outlineMask = interact.renderMask(dt); // reads the room's depth, which the next pass clears

      // PASS 4C: Hands and weapon. The depth buffer has served the room (AO, dust) by now, so it can be cleared, and
      // nothing in the room can cut into the hand. One depth-tested quad pass per target masks AO, dust, and outlines.
      if ((held || rig.left.root.visible || testMixer) && !interact.isCloseup()) {
        poseViewmodelCam();
        renderer.setRenderTarget(opaqueHDR);
        renderer.clearDepth();
        viewmodelCam.layers.enable(1); // flames and muzzle flash are drawn, but do not mask anything
        renderer.render(viewmodelScene, viewmodelCam); accumInfo();
        viewmodelCam.layers.disable(1);
        postMesh.material = vmMaskMat;
        vmMaskMat.uniforms.uValue.value = 1.0;
        renderer.setRenderTarget(ssaoRT);
        renderer.render(postScene, postCam); accumInfo();
        vmMaskMat.uniforms.uValue.value = 0.0;
        renderer.setRenderTarget(volumetricRT);
        renderer.render(postScene, postCam); accumInfo();
        if (outlineMask) {
          renderer.setRenderTarget(outlineMask);
          renderer.render(postScene, postCam); accumInfo();
        }
      }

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

      examineBackdropReady = true;
      lastBackdropPass = debugPass;
    }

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
