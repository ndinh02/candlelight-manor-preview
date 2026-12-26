import * as THREE from 'three';

/**
 * Baked bounce light, one probe grid per room, loaded as the player gets near.
 *
 * Every room has its own slab of one 3D atlas, so a surface always reads its own room's probes: nothing leaks through a
 * wall, two rooms can be seen at once, and stepping over a threshold swaps nothing. Half floats filter linearly in every
 * WebGL2 context, which Float32 does not.
 */
const CHANNELS = ['r', 'g', 'b', 'dyn'];
export const GI_ROOMS = ['zone_a', 'zone_b', 'zone_c', 'zone_d', 'zone_e', 'zone_f', 'zone_g', 'zone_h', 'zone_i']; // NUM_GI_ROOMS in shaders.js

export function createGiStream(spec, { base = './data/gi/' } = {}) {
  const chunks = GI_ROOMS.map((id) => ({ id, ...spec.gi_chunks[id] }));
  const W = Math.max(...chunks.map((c) => c.nx)), H = Math.max(...chunks.map((c) => c.ny));
  let D = 0;
  for (const c of chunks) { c.z0 = D; D += c.nz; }

  const textures = CHANNELS.map(() => {
    const t = new THREE.Data3DTexture(new Uint16Array(W * H * D * 4), W, H, D);
    t.format = THREE.RGBAFormat;
    t.type = THREE.HalfFloatType;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  });

  const box = (c) => spec.rooms.find((r) => r.id === c.id);
  const uniforms = {
    uGiShR: { value: textures[0] }, uGiShG: { value: textures[1] }, uGiShB: { value: textures[2] }, uGiHearth: { value: textures[3] },
    uGiAtlas: { value: new THREE.Vector3(W, H, D) },
    uGiMin: { value: chunks.map((c) => new THREE.Vector3(...c.min)) },
    uGiMax: { value: chunks.map((c) => new THREE.Vector3(...c.max)) },
    uGiCells: { value: chunks.map((c) => new THREE.Vector4(c.nx, c.ny, c.nz, c.z0)) },
    uGiPlan: { value: chunks.map((c) => { const r = box(c); return new THREE.Vector4(r.min[0], r.max[0], r.min[2], r.max[2]); }) },
    uGiGain: { value: chunks.map(() => 0) }, // 0 until the room's probes are here
  };
  const gain = Object.fromEntries(GI_ROOMS.map((id) => [id, 1]));

  const loading = new Map(), loaded = new Set();
  function load(id) {
    const i = GI_ROOMS.indexOf(id);
    if (i < 0) return Promise.resolve();
    if (loading.has(id)) return loading.get(id);
    const c = chunks[i];
    const job = Promise.all(CHANNELS.map(async (ch, k) => {
      if (ch === 'dyn' && !c.dynamic) return;
      const url = `${base}${id}_sh_${ch}.bin`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
      const src = new Uint16Array(await res.arrayBuffer()), dst = textures[k].image.data;
      if (src.length !== c.nx * c.ny * c.nz * 4) throw new Error(`${url} does not match gi_chunks in scene_spec.json: bake it again`);
      for (let z = 0; z < c.nz; z++) for (let y = 0; y < c.ny; y++) {
        const from = (z * c.ny + y) * c.nx * 4;
        dst.set(src.subarray(from, from + c.nx * 4), ((c.z0 + z) * H + y) * W * 4);
      }
      textures[k].needsUpdate = true;
    })).then(() => { loaded.add(id); uniforms.uGiGain.value[i] = gain[id]; });
    loading.set(id, job);
    job.catch((err) => { loading.delete(id); console.warn('[gi]', err.message); }); // tried again next time it is wanted
    return job;
  }

  const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 200));
  return {
    uniforms, textures, load, loaded,
    /** Everything a player in `room` could see soon, now; one doorway further, when the browser has time. */
    follow(room, portals) {
      const near = portals.around(room, 1), far = portals.around(room, 2);
      idle(() => far.forEach((id) => load(id).catch(() => {})));
      return Promise.all(near.map(load));
    },
    /** How strongly each room's bounce light is drawn. */
    setGain(id, v) { gain[id] = v; if (loaded.has(id)) uniforms.uGiGain.value[GI_ROOMS.indexOf(id)] = v; },
    state: () => ({ loaded: [...loaded], size: [W, H, D], bytes: textures.reduce((n, t) => n + t.image.data.byteLength, 0) }),
  };
}
