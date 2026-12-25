import * as THREE from 'three';
import { createExamineGlowMaterial } from './shaders.js';

/**
 * Isolated 3D view of a single object. The object is the room's own: the same geometry and the same
 * material instances (albedo, normal, roughness and AO maps, metal masks), nothing is swapped out.
 * Only the lighting changes. The room's materials are lit by fire lights at fixed world positions, so
 * while this view draws, `uStudio` switches those same shaders to a fixed studio light rig.
 */
export function createExaminer(renderer, sharedUniforms) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 30);
  const pivot = new THREE.Group();
  scene.add(pivot);

  const dimScene = new THREE.Scene();
  const dimMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { uAmount: { value: 0 } },
    vertexShader: `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `precision highp float; uniform float uAmount; out vec4 fragColor;
      void main() { fragColor = vec4(0.012, 0.008, 0.006, uAmount); }`,
  });
  const dimQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), dimMat);
  dimQuad.frustumCulled = false;
  dimScene.add(dimQuad);
  const dimCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let pairs = [];

  // Soft halos for light emitters. The room gets these from its screen-space bloom, which examine lacks.
  const glowQuad = new THREE.PlaneGeometry(2, 2);
  let glowMats = [];
  function addGlows(found) {
    for (const [, copy] of found) {
      const spec = copy.material.userData?.examineGlow;
      if (!spec) continue;
      const g = copy.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const mat = createExamineGlowMaterial(spec.color, g.boundingSphere.radius * spec.radius, spec.intensity);
      const quad = new THREE.Mesh(glowQuad, mat);
      quad.position.copy(g.boundingSphere.center);
      quad.frustumCulled = false;
      quad.renderOrder = 10;
      copy.add(quad);
      glowMats.push(mat);
    }
  }
  function disposeGlows() {
    for (const m of glowMats) m.dispose();
    glowMats = [];
  }

  /** Copy of `source` (shared geometry, shared materials), centred on the origin, scaled to a unit sphere. */
  function prepare(source, record = false) {
    // Parts that live elsewhere in the room but belong to this object (a lamp's glowing bulb).
    // An object may be shown through an off-scene `examineProxy` (same geometry and materials, posed upright).
    const shown = source.userData.examineProxy ?? source;
    const parts = [shown, ...(source.userData.examineExtras ?? [])];
    const holder = new THREE.Group();
    const originals = [];
    for (const part of parts) {
      part.updateWorldMatrix(true, true);
      const copy = part.clone(true);
      copy.matrixAutoUpdate = true;
      part.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
      part.traverse((o) => { if (o.isMesh) originals.push(o); });
      holder.add(copy);
    }
    let i = 0;
    const found = [];
    holder.traverse((o) => {
      o.visible = true;
      o.layers.set(0);
      if (o.isMesh) {
        o.frustumCulled = false;
        found.push([originals[i++], o]);
      }
    });
    if (record) pairs = found;
    const box = new THREE.Box3().setFromObject(holder, true);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    holder.position.sub(sphere.center);
    addGlows(found);
    const wrap = new THREE.Group();
    wrap.add(holder);
    wrap.scale.setScalar(1 / Math.max(sphere.radius, 1e-3));
    return wrap;
  }

  let open = false;
  let fade = 0;
  let dist = 5, distTarget = 5;
  // Free trackball orientation: drags turn the object about the screen's own axes, so it can be turned over.
  const orient = new THREE.Quaternion();
  const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Y = new THREE.Vector3(0, 1, 0);
  const qStep = new THREE.Quaternion();
  const euler = new THREE.Euler();
  let rootCopy = null;
  // Underside watch: an optional callback fired once each time the object's base faces the camera for a moment.
  const undersideDir = new THREE.Vector3(0, -1, 0);
  let undersideCb = null, undersideHeld = 0, undersideArmed = true;

  function show(source, view = {}) {
    pivot.clear();
    disposeGlows();
    const wrap = prepare(source, true);
    pivot.add(wrap);
    rootCopy = wrap.children[0].children[0];
    // Same starting pose as the old yaw/pitch (Euler XYZ) view.
    turning = null;
    orient.setFromEuler(euler.set(view.pitch ?? 0.28, view.yaw ?? 0.5, 0, 'XYZ'));
    undersideCb = null;
    undersideHeld = 0;
    undersideArmed = true;
    distTarget = 4.6;
    dist = 5.6;
    open = true;
  }

  function hide() {
    open = false;
    undersideCb = null;
  }

  let turning = null;
  /** Turns the object by itself to a view, over about a second. The player's own hand takes over at once. */
  function turnTo({ yaw = 0, pitch = 0 }) {
    turning = new THREE.Quaternion().setFromEuler(euler.set(pitch, yaw, 0, 'XYZ'));
  }

  function rotate(dx, dy) {
    turning = null;
    qStep.setFromAxisAngle(AXIS_Y, dx * 0.008);
    orient.premultiply(qStep);
    qStep.setFromAxisAngle(AXIS_X, dy * 0.008);
    orient.premultiply(qStep).normalize();
  }

  /** Call `fn` each time the object's underside (or the side `dir` points to) has faced the camera for about 0.4 s. */
  function watchUnderside(fn, dir = [0, -1, 0]) {
    undersideCb = fn;
    undersideDir.set(...dir).normalize();
    undersideHeld = 0;
    undersideArmed = true;
  }

  /** Hide the live close-up copy of an object (the room's original is untouched). */
  function hideLive(obj) {
    const meshes = new Set();
    obj.traverse((o) => { if (o.isMesh) meshes.add(o); });
    for (const [src, copy] of pairs) if (meshes.has(src)) copy.visible = false;
  }

  const downVec = new THREE.Vector3();
  function trackUnderside(dt) {
    if (turning) {
      orient.slerp(turning, 1 - Math.exp(-dt * 5));
      if (orient.angleTo(turning) < 0.01) turning = null;
    }
    if (!undersideCb || !rootCopy) return;
    // The watched direction, in view space: toward the camera (+z) means that side is showing.
    downVec.copy(undersideDir).applyQuaternion(rootCopy.quaternion).applyQuaternion(orient);
    if (downVec.z > 0.6) {
      undersideHeld += dt;
      if (undersideHeld >= 0.4 && undersideArmed) {
        undersideArmed = false;
        undersideCb();
      }
    } else {
      undersideHeld = 0;
      if (downVec.z < 0.3) undersideArmed = true;
    }
  }

  function zoom(deltaY) {
    distTarget = Math.max(2.3, Math.min(8, distTarget * Math.exp(deltaY * 0.0012)));
  }

  /** Draw `sceneToDraw` with the room materials in studio-light mode, then restore the room's state. */
  function drawStudio(sceneToDraw, cam) {
    const prevStudio = sharedUniforms.uStudio.value;
    const prevCam = sharedUniforms.uCameraPos.value.clone();
    cam.updateMatrixWorld();
    sharedUniforms.uStudio.value = 1;
    sharedUniforms.uCameraPos.value.setFromMatrixPosition(cam.matrixWorld);
    renderer.render(sceneToDraw, cam);
    sharedUniforms.uStudio.value = prevStudio;
    sharedUniforms.uCameraPos.value.copy(prevCam);
  }

  function render(dt) {
    fade += ((open ? 1 : 0) - fade) * (1 - Math.exp(-dt * 14));
    if (fade < 0.005) {
      if (!open && pivot.children.length) pivot.clear();
      return;
    }
    dist += (distTarget - dist) * (1 - Math.exp(-dt * 12));
    dimMat.uniforms.uAmount.value = 0.88 * fade;
    renderer.setRenderTarget(null);
    renderer.render(dimScene, dimCam);
    if (!open) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    camera.position.set(0, 0, dist * Math.max(1, 1 / camera.aspect));
    pivot.quaternion.copy(orient);
    trackUnderside(dt);
    renderer.clearDepth();
    drawStudio(scene, camera);
  }

  /** Small picture of an object for an inventory slot, drawn the same way as the close-up. */
  function icon(source, view = {}, size = 160) {
    const target = new THREE.WebGLRenderTarget(size, size);
    const iconScene = new THREE.Scene();
    const obj = prepare(source);
    const holder = new THREE.Group();
    holder.rotation.set(view.pitch ?? 0.6, view.yaw ?? 0.6, 0, 'XYZ');
    holder.add(obj);
    iconScene.add(holder);
    const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 30);
    cam.position.z = 4.0;
    const prevColor = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    drawStudio(iconScene, cam);
    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    renderer.setRenderTarget(null);
    renderer.setClearColor(prevColor, prevAlpha);
    target.dispose();
    disposeGlows();

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    // The target holds premultiplied light (flame and glow add light plus coverage); opaque pixels have alpha 1.
    for (let k = 0; k < pixels.length; k += 4) {
      const a = pixels[k + 3];
      if (a > 0 && a < 255) {
        const f = 255 / a;
        pixels[k] = Math.min(255, pixels[k] * f);
        pixels[k + 1] = Math.min(255, pixels[k + 1] * f);
        pixels[k + 2] = Math.min(255, pixels[k + 2] * f);
      }
    }
    for (let y = 0; y < size; y++) {
      img.data.set(pixels.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL();
  }

  /** For tests: does the open close-up use the room object's own geometry and materials? */
  function audit() {
    const stats = { meshes: pairs.length, sameGeometry: 0, sameMaterial: 0, triangles: 0, materials: [] };
    for (const [src, copy] of pairs) {
      if (src && src.geometry === copy.geometry) stats.sameGeometry++;
      if (src && src.material === copy.material) stats.sameMaterial++;
      const g = copy.geometry;
      stats.triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
      const aware = copy.material.isManorPhysical || (copy.material.fragmentShader ?? '').includes('uStudio');
      const kind = aware ? 'studio-aware' : 'NOT studio-aware';
      if (!stats.materials.includes(kind)) stats.materials.push(kind);
    }
    return stats;
  }

  return { show, hide, rotate, zoom, render, icon, audit, watchUnderside, turnTo, hideLive, isOpen: () => open };
}
