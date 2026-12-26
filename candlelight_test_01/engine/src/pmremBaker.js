import * as THREE from 'three';

/**
 * What a polished thing reflects: the room it stands in, seen once from the middle and blurred for every roughness.
 *
 * One cube map per room, 128 px in every room and in R11F_G11F_B10F (4 bytes a texel): the spec's 256 px CubeUV atlas in RGBA16F is
 * 6 MB a room against a budget of 2 MB for all of them. A cube also costs one sampler, and its mips are the roughness levels.
 * Three cubes exist in all: the sharp one being drawn, the one in use, and the room before it, so stepping back is free.
 *
 * Nothing is drawn every frame. Entering a room draws one face a frame for six frames, a seventh blurs them, and the reflection
 * fades in; until then the baked GI stands in for it, as it does for anything outside the room's box.
 * The candles themselves are not in it: the shaders already draw their glints one by one.
 */
const SIZE = 128, LEVELS = Math.log2(SIZE) + 1, BLURRED = 6; // roughness 1 is level 5; the two below it only complete the chain
// The baked GI's reflection, which every room was lit by eye with, is about pi times too bright. This is the way back to that look.
const GAIN = 2.4;
const EYE = { zone_a: [0, 1.85, -3.6] };

const FACES = [ // target, up: as THREE.CubeCamera has them
  [[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]],
];

export function createRoomPMREMBaker(renderer, { sharedUniforms, spec }) {
  const compact = !!renderer.getContext().getExtension('EXT_color_buffer_float');
  const makeCube = (depth) => {
    const rt = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType, format: compact ? THREE.RGBFormat : THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: depth });
    if (compact) rt.texture.internalFormat = 'R11F_G11F_B10F';
    return rt;
  };
  const sharp = makeCube(true);
  sharp.texture.name = 'room_cube_sharp';
  const kept = [0, 1].map((i) => {
    const rt = makeCube(false);
    rt.texture.name = `room_cube_${i}`;
    rt.texture.mipmaps = Array.from({ length: LEVELS }, () => ({})); // tells three that each level is drawn into
    return { rt, room: null, stale: false };
  });

  const cam = new THREE.PerspectiveCamera(90, 1, 0.05, 40);
  const box = new Map(spec.rooms.map((r) => [r.id, { min: new THREE.Vector3(...r.min), max: new THREE.Vector3(...r.max) }]));
  const eyeOf = (id) => {
    if (EYE[id]) return new THREE.Vector3(...EYE[id]);
    const { min, max } = box.get(id);
    return new THREE.Vector3((min.x + max.x) / 2, Math.min(min.y + 1.85, max.y - 0.5), (min.z + max.z) / 2);
  };

  // GGX, 48 directions, each read from the mip that covers what it stands for: no fireflies from a bright window.
  const blur = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    uniforms: { uCube: { value: sharp.texture }, uFwd: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() }, uRough: { value: 0 } },
    vertexShader: 'out vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform samplerCube uCube; uniform vec3 uFwd, uUp, uRight; uniform float uRough;
      in vec2 vP; out vec4 fragColor;
      float radical(uint b) { b = (b << 16u) | (b >> 16u); b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u); b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u);
        b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u); b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u); return float(b) * 2.3283064365386963e-10; }
      void main() {
        vec3 N = normalize(uFwd + uRight * vP.x + uUp * vP.y);
        if (uRough < 0.03) { fragColor = vec4(min(textureLod(uCube, N, 0.0).rgb, vec3(24.0)), 1.0); return; }
        vec3 T = normalize(cross(abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), N)), B = cross(N, T);
        float a = uRough * uRough, a2 = a * a, w = 0.0; vec3 sum = vec3(0.0);
        for (uint i = 0u; i < 48u; i++) {
          float u = (float(i) + 0.5) / 48.0, phi = 6.2831853 * radical(i), c = sqrt((1.0 - u) / (1.0 + (a2 - 1.0) * u)), s = sqrt(1.0 - c * c);
          vec3 H = T * (cos(phi) * s) + B * (sin(phi) * s) + N * c, L = 2.0 * dot(N, H) * H - N;
          float nl = dot(N, L);
          if (nl <= 0.0) continue;
          float d = c * c * (a2 - 1.0) + 1.0, pdf = a2 / (3.14159265 * d * d) * 0.25; // V = N, so NoH and VoH cancel
          float lod = max(0.0, 0.5 * log2((1.0 / (48.0 * pdf)) / (12.5663706 / ${(6 * SIZE * SIZE).toFixed(1)})) + 1.0);
          sum += min(textureLod(uCube, L, lod).rgb, vec3(24.0)) * nl; w += nl;
        }
        fragColor = vec4(sum / max(w, 1e-4), 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur), quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quad.frustumCulled = false; quadScene.add(quad);

  let used = -1, job = null, mix = 0, bakes = 0, waited = 0;
  const F = new THREE.Vector3(), eyeWas = new THREE.Vector3();

  function guarded(fn) {
    const target = renderer.getRenderTarget(), hand = sharedUniforms.uHandEnabled.value, on = sharedUniforms.uEnvMix.value, pass = sharedUniforms.uDebugPass.value;
    eyeWas.copy(sharedUniforms.uCameraPos.value);
    sharedUniforms.uHandEnabled.value = 0; sharedUniforms.uEnvMix.value = 0; sharedUniforms.uDebugPass.value = 0;
    try { fn(); } finally {
      sharedUniforms.uHandEnabled.value = hand; sharedUniforms.uEnvMix.value = on; sharedUniforms.uDebugPass.value = pass;
      sharedUniforms.uCameraPos.value.copy(eyeWas);
      renderer.setRenderTarget(target);
    }
  }
  function drawFace(i) {
    const { scene, hideList, eye } = job, hidden = hideList().filter((o) => o?.visible);
    guarded(() => {
      for (const o of hidden) o.visible = false;
      cam.position.copy(eye); cam.up.set(...FACES[i][1]);
      cam.lookAt(F.set(...FACES[i][0]).add(eye)); cam.updateMatrixWorld(true);
      sharedUniforms.uCameraPos.value.copy(eye);
      sharp.texture.generateMipmaps = i === 5;
      renderer.setRenderTarget(sharp, i);
      renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
      renderer.render(scene, cam);
      sharp.texture.generateMipmaps = false;
      for (const o of hidden) o.visible = true;
    });
  }
  function blurAll(rt) {
    guarded(() => {
      for (let level = 0; level < LEVELS; level++) for (let i = 0; i < 6; i++) {
        const u = blur.uniforms, f = u.uFwd.value.set(...FACES[i][0]);
        u.uRight.value.crossVectors(f, u.uUp.value.set(...FACES[i][1])).normalize();
        u.uRough.value = Math.min(1, level / (BLURRED - 1));
        renderer.setRenderTarget(rt, i, level);
        renderer.render(quadScene, quadCam);
      }
    });
  }
  function use(i, keepMix = false) {
    used = i;
    if (!keepMix) mix = 0;
    const { rt, room } = kept[i], b = box.get(room);
    sharedUniforms.uEnvCube.value = rt.texture;
    sharedUniforms.uEnvEye.value.copy(eyeOf(room)); sharedUniforms.uEnvMin.value.copy(b.min); sharedUniforms.uEnvMax.value.copy(b.max);
  }
  function advance(swapNow = true) {
    if (job.face < 6) { drawFace(job.face++); return false; }
    const i = used === 0 ? 1 : 0;
    const sameRoom = kept[used]?.room === job.room;
    blurAll(kept[i].rt); kept[i].room = job.room; kept[i].stale = false; bakes++;
    job = null;
    if (swapNow || sameRoom || used < 0 || mix <= 0.002) use(i, sameRoom && used >= 0);
    return true;
  }

  const api = {
    /** All of it, now. */
    bakeRoom(room, scene, { hideList = () => [] } = {}) {
      if (!box.has(room)) return false;
      job = { room, scene, hideList, eye: eyeOf(room), face: 0 };
      while (!advance(true));
      mix = sharedUniforms.uEnvMix.value = 1; sharedUniforms.uEnvGain.value = GAIN;
      return true;
    },
    /** Once a frame, before the picture is drawn: at most one face, or the blur. */
    update(dt, room, scene, hideList) {
      if (!box.has(room)) return;
      const step = Math.min(Math.max(dt, 0), 0.05);
      const now = kept[used];
      if (job && job.room !== room) job = null;
      const needRoom = now?.room !== room;
      const needBake = needRoom || !!now?.stale;
      if (needBake) {
        const ready = kept.findIndex((k) => k.room === room && !k.stale);
        if (ready >= 0) {
          // Cached room ready: fade old cube out smoothly before swapping invisibly at mix == 0.
          if (needRoom && mix > 0.002) mix = Math.max(0, mix - step * 3.8);
          else use(ready, !needRoom);
        } else {
          // Overlap 7-frame bake into the inactive slot with the fade-out to avoid dead flat-GI stalls.
          if (!job) job = { room, scene, hideList, eye: eyeOf(room), face: 0 };
          if (needRoom && mix > 0.002) mix = Math.max(0, mix - step * 3.8);
        }
      } else if (!job) {
        mix = Math.min(1, mix + step * 2.8);
      }
      if (job) advance(!needRoom || mix <= 0.002);
      // Breathes with the candles, a few parts in a hundred.
      const t = (waited += step);
      sharedUniforms.uEnvMix.value = mix * mix * (3 - 2 * mix);
      sharedUniforms.uEnvGain.value = GAIN * (1 + 0.025 * Math.sin(t * 5.3) + 0.015 * Math.sin(t * 9.1));
    },
    /** The light in a room has changed for good. No name: in all of them. The one in use goes on until the new one is ready. */
    invalidateRoom(room = null) { for (const k of kept) if (!room || k.room === room) k.stale = true; },
    /** Offline baked cubes: none are shipped, a room costs seven frames to draw. */
    loadRoomKtx2: async () => null,
    state: () => ({ room: kept[used]?.room ?? null, mix, bakes, baking: job?.room ?? null, bytes: Math.round(3 * 6 * SIZE * SIZE * (compact ? 4 : 8) * 4 / 3), kept: kept.map((k) => k.room) }),
    dispose() { sharp.dispose(); for (const k of kept) k.rt.dispose(); blur.dispose(); quad.geometry.dispose(); },
  };
  return api;
}
