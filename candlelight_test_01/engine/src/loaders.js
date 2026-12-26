import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { patchManorPhysicalMaterial } from './shaders.js';

import MODELS from 'virtual:manor-models';

export { createPackedORMFromMaps } from './shaders.js';

/** Is this model in assets/? The list is made by vite.config.js, so an optional model that is not there costs no 404. */
export const hasModel = (url) => MODELS.includes(url.replace(/^\.?\//, ''));

/**
 * One set of loaders for the whole game. Every .glb gets the palazzo's lighting on its own materials
 * (patchManorPhysicalMaterial); a .glb that is not there yet is not an error, the caller keeps its placeholder.
 */
export function createAssetLoaders(renderer) {
  const ktx2 = lazyKTX2Loader(renderer);
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const missing = new Set();

  /**
   * Resolves to `{ scene, animations, meshes, materials, extras }`, or null (with one console.warn) when the file is
   * missing or unreadable.
   *
   * materialOpts: options for patchManorPhysicalMaterial, or `(material) => options`.
   */
  async function loadGLB(url, { sharedUniforms, onProgress, materialOpts } = {}) {
    if (!sharedUniforms) throw new Error('loadGLB: sharedUniforms is required');
    let file;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // A host with an index.html fallback answers 200 for anything. Every binary glTF starts with "glTF".
      const data = await readWithProgress(res, onProgress);
      if (data.byteLength < 12 || new DataView(data).getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb file');
      file = await gltf.parseAsync(data, THREE.LoaderUtils.extractUrlBase(url));
    } catch (err) {
      if (!missing.has(url)) {
        missing.add(url);
        console.warn(`[assets] ${url} not used (${err.message}); keeping the built-in version.`);
      }
      return null;
    }

    const meshes = [];
    const patched = new Set();
    const wound = new Set();
    let flipped = 0;
    file.scene.traverse((o) => {
      if (!o.isMesh) return;
      meshes.push(o);
      if (o.isSkinnedMesh) o.frustumCulled = false; // its bounds are the bind pose's
      if (!wound.has(o.geometry)) { wound.add(o.geometry); flipped += repairWinding(o.geometry); }
      for (const m of [o.material].flat()) {
        if (patched.has(m) || !m.isMeshStandardMaterial) continue; // MeshPhysicalMaterial is one too
        patched.add(m);
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[key]) m[key].anisotropy = maxAniso;
        patchManorPhysicalMaterial(m, sharedUniforms, typeof materialOpts === 'function' ? materialOpts(m) : materialOpts);
      }
    });
    if (flipped) console.warn(`[assets] ${url}: ${flipped} triangles were wound against their own normals and have been turned round. Recalculate normals before the next export.`);
    // Extras can sit on the file's root, its scene or its nodes. GLTFLoader keeps node extras in userData already.
    const extras = { ...file.parser.json.extras, ...file.scene.userData };
    file.scene.traverse((o) => mergeExtras(extras, o.userData));
    return { scene: file.scene, animations: file.animations, meshes, materials: [...patched], extras };
  }

  /**
   * Loads `url` and puts it where `fallback` stands. The fallback's own userData wins over the file's extras, and an
   * `examine` card on one of its parts moves to the new mesh whose material is named `examineMaterial` (default: the whole prop).
   * Returns the new object, or null and leaves the fallback alone.
   */
  async function trySwapPropGLB(name, url, fallback, { sharedUniforms, materialOpts, examineMaterial } = {}) {
    if (!fallback?.parent) { console.warn(`[assets] ${name}: nothing in the scene to replace.`); return null; }
    const asset = await loadGLB(url, { sharedUniforms, materialOpts });
    if (!asset || !fallback.parent) return null;
    const root = asset.scene;
    root.name = name;
    root.position.copy(fallback.position);
    root.quaternion.copy(fallback.quaternion);
    root.scale.copy(fallback.scale);
    root.visible = fallback.visible;
    Object.assign(root.userData, asset.extras, fallback.userData);

    let examine = null;
    fallback.traverse((o) => { if (o !== fallback) examine ??= o.userData.examine ?? null; });
    if (examine) {
      const part = asset.meshes.find((m) => m.material.name === examineMaterial);
      (part ?? root).userData.examine = examine;
    }
    fallback.parent.add(root);
    fallback.parent.remove(fallback);
    // The placeholder's materials are the room's shared ones. Only its geometry is its own.
    fallback.traverse((o) => o.geometry?.dispose());
    root.updateMatrixWorld(true);
    return root;
  }

  return { gltf, ktx2, loadGLB, trySwapPropGLB };
}

/**
 * What GLTFLoader needs of a KTX2Loader. The real one (about 30 KB gzipped, most of it a zstd decoder), its workers and
 * basis_transcoder.wasm are fetched when the first .ktx2 texture is asked for, not at boot.
 */
function lazyKTX2Loader(renderer) {
  let real = null;
  const get = () => real ??= import('three/examples/jsm/loaders/KTX2Loader.js')
    .then(({ KTX2Loader }) => new KTX2Loader().setTranscoderPath('./basis/').detectSupport(renderer));
  return {
    load(url, onLoad, onProgress, onError) { get().then((l) => l.load(url, onLoad, onProgress, onError)).catch(onError); },
    loadAsync(url, onProgress) { return get().then((l) => l.loadAsync(url, onProgress)); },
    isLoaded: () => real !== null,
  };
}

/** Adds the keys of `from` that `into` does not have yet. */
function mergeExtras(into, from) {
  for (const [key, value] of Object.entries(from ?? {})) if (!(key in into)) into[key] = value;
}

/**
 * Turns round every triangle whose winding disagrees with its vertex normals; with back-face culling those are holes.
 * Returns how many there were.
 */
export function repairWinding(geometry) {
  const { position: P, normal: N } = geometry.attributes;
  const index = geometry.index;
  if (!P || !N || !index) return 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3();
  let count = 0;
  for (let i = 0; i + 2 < index.count; i += 3) {
    const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2);
    a.fromBufferAttribute(P, ia); b.fromBufferAttribute(P, ib).sub(a); c.fromBufferAttribute(P, ic).sub(a);
    n.fromBufferAttribute(N, ia).add(v.fromBufferAttribute(N, ib)).add(v.fromBufferAttribute(N, ic));
    if (b.cross(c).dot(n) >= 0) continue;
    index.setX(i + 1, ic);
    index.setX(i + 2, ib);
    count++;
  }
  if (count) index.needsUpdate = true;
  return count;
}

async function readWithProgress(res, onProgress) {
  const total = Number(res.headers.get('content-length')) || 0;
  if (!onProgress || !res.body) return res.arrayBuffer();
  const parts = [];
  let loaded = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    onProgress({ loaded, total });
  }
  return new Blob(parts).arrayBuffer();
}
