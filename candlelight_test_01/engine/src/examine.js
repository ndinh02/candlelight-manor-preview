import * as THREE from 'three';
import { createExamineGlowMaterial } from './shaders.js';

/**
 * Isolated 3D view of a single object. The object is the room's own: the same geometry and the same
 * material instances (albedo, normal, roughness and AO maps, metal masks), nothing is swapped out.
 * Only the lighting changes. The room's materials are lit by fire lights at fixed world positions, so
 * while this view draws, `uStudio` switches those same shaders to a fixed studio light rig.
 */
export function createExaminer(renderer, sharedUniforms, { camera: worldCam = null, physics = null } = {}) {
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
  let mode = 'isolate'; // 'isolate' | 'closeup'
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

  // In-world Lock Close-Look camera state (for statues, furniture, wall-mounted frames, ledgers).
  let savedCam = null;
  // The close look moves a camera of its own. The game sets the real one back to the player's eye every frame, and easing from
  // there went only part of the way, by an amount that changed with every frame's length: the picture shook.
  const eye = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 60 };
  let focusSource = null;
  const focusTarget = new THREE.Vector3();
  const focusBaseDir = new THREE.Vector3(0, 0, 1);
  let focusBaseDist = 1.1;
  let focusBaseElev = 0.08;
  let orbitYaw = 0, orbitPitch = 0, zoomScale = 1.0;
  const _dir = new THREE.Vector3(), _wantPos = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3();
  const _qYaw = new THREE.Quaternion(), _qPitch = new THREE.Quaternion(), _lookMat = new THREE.Matrix4(), _wantQ = new THREE.Quaternion();

  function show(source, defOrView = {}) {
    const isDef = defOrView && (defOrView.mode !== undefined || defOrView.view !== undefined || defOrView.name !== undefined);
    const def = isDef ? defOrView : { view: defOrView };
    const view = def.view ?? {};
    turning = null;
    undersideCb = null;
    undersideHeld = 0;
    undersideArmed = true;

    if (def.mode === 'closeup' && worldCam) {
      mode = 'closeup';
      pivot.clear();
      disposeGlows();
      focusSource = source;
      if (!savedCam) {
        savedCam = {
          pos: worldCam.position.clone(),
          quat: worldCam.quaternion.clone(),
          fov: worldCam.fov,
          zoom: worldCam.zoom,
        };
        eye.pos.copy(savedCam.pos); eye.quat.copy(savedCam.quat); eye.fov = savedCam.fov;
      }
      source.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(source, true);
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      focusTarget.copy(sphere.center);
      if (def.focusTargetOffset) {
        focusTarget.x += def.focusTargetOffset[0] ?? 0;
        focusTarget.y += def.focusTargetOffset[1] ?? 0;
        focusTarget.z += def.focusTargetOffset[2] ?? 0;
      }
      if (def.focusDir) {
        focusBaseDir.set(def.focusDir[0], 0, def.focusDir[2]);
      } else {
        focusBaseDir.subVectors(worldCam.position, focusTarget).setY(0);
      }
      if (focusBaseDir.lengthSq() < 1e-5) focusBaseDir.set(0, 0, 1);
      focusBaseDir.normalize();
      focusBaseDist = def.focusDist ?? Math.max(0.62, Math.min(1.85, sphere.radius * 2.4));
      focusBaseElev = Math.max(-0.12, Math.min(0.28, (worldCam.position.y - focusTarget.y) * 0.35));
      orbitYaw = 0;
      orbitPitch = 0;
      zoomScale = 1.0;

      // Record live object's own meshes for audit().
      const livePairs = [];
      source.traverse((o) => { if (o.isMesh) livePairs.push([o, o]); });
      pairs = livePairs;
      rootCopy = source;
      fade = 0;
      open = true;
      return;
    }

    mode = 'isolate';
    focusSource = null;
    pivot.clear();
    disposeGlows();
    const wrap = prepare(source, true);
    pivot.add(wrap);
    rootCopy = wrap.children[0].children[0];
    // Same starting pose as the old yaw/pitch (Euler XYZ) view.
    orient.setFromEuler(euler.set(view.pitch ?? 0.28, view.yaw ?? 0.5, 0, 'XYZ'));
    distTarget = 4.6;
    dist = 5.6;
    open = true;
  }

  function hide() {
    if (mode === 'closeup' && savedCam && worldCam) {
      worldCam.position.copy(savedCam.pos);
      worldCam.quaternion.copy(savedCam.quat);
      worldCam.fov = savedCam.fov;
      worldCam.zoom = savedCam.zoom;
      worldCam.updateProjectionMatrix();
      savedCam = null;
      focusSource = null;
    }
    open = false;
    mode = 'isolate';
    undersideCb = null;
  }

  let turning = null;
  /** Turns the object by itself to a view, over about a second. The player's own hand takes over at once. */
  function turnTo({ yaw = 0, pitch = 0 }) {
    if (mode === 'closeup') return;
    turning = new THREE.Quaternion().setFromEuler(euler.set(pitch, yaw, 0, 'XYZ'));
  }

  function rotate(dx, dy) {
    turning = null;
    if (mode === 'closeup') {
      orbitYaw = Math.max(-0.62, Math.min(0.62, orbitYaw - dx * 0.0045));
      orbitPitch = Math.max(-0.34, Math.min(0.38, orbitPitch + dy * 0.0038));
      return;
    }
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
    if (mode === 'closeup') return;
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
    if (mode === 'closeup') {
      zoomScale = Math.max(0.68, Math.min(1.45, zoomScale * Math.exp(deltaY * 0.0012)));
      return;
    }
    distTarget = Math.max(2.3, Math.min(8, distTarget * Math.exp(deltaY * 0.0012)));
  }

  /** Smoothly orbits the live world camera around the locked statue/object with wall collision pullback. */
  function updateCamera(dt) {
    if (!open || mode !== 'closeup' || !worldCam) return;
    _qYaw.setFromAxisAngle(AXIS_Y, orbitYaw);
    _dir.copy(focusBaseDir).applyQuaternion(_qYaw).normalize();
    _right.crossVectors(AXIS_Y, _dir).normalize();
    _qPitch.setFromAxisAngle(_right, orbitPitch);
    _dir.applyQuaternion(_qPitch).normalize();

    let d = focusBaseDist * zoomScale;
    _wantPos.copy(focusTarget).addScaledVector(_dir, d);
    _wantPos.y += focusBaseElev * zoomScale;
    // Clamp slightly above floor so low statues never send camera underground.
    _wantPos.y = Math.max(0.32, _wantPos.y);

    // Pull camera inside if a wall sits between target and desired orbit point.
    if (physics?.raycastWorld && focusSource) {
      const toCam = _up.subVectors(_wantPos, focusTarget);
      const len = toCam.length();
      if (len > 0.05) {
        toCam.divideScalar(len);
        const hit = physics.raycastWorld(focusTarget, toCam, len, { ignore: [focusSource] });
        if (hit && hit.distance < len) {
          d = Math.max(0.38, hit.distance - 0.14);
          _wantPos.copy(focusTarget).addScaledVector(toCam, d);
        }
      }
    }

    const k = 1 - Math.exp(-Math.min(0.1, dt) * 9);
    eye.pos.lerp(_wantPos, k);
    _lookMat.lookAt(eye.pos, focusTarget, AXIS_Y);
    _wantQ.setFromRotationMatrix(_lookMat);
    eye.quat.slerp(_wantQ, k);
    eye.fov += (40 - eye.fov) * k;
    worldCam.position.copy(eye.pos);
    worldCam.quaternion.copy(eye.quat);
    worldCam.fov = eye.fov;
    worldCam.zoom += (1 - worldCam.zoom) * k;
    worldCam.updateProjectionMatrix();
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
    if (mode === 'closeup') return;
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
    const stats = { mode: open ? mode : null, meshes: pairs.length, sameGeometry: 0, sameMaterial: 0, triangles: 0, materials: [] };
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

  return {
    show, hide, rotate, zoom, render, updateCamera, icon, audit, watchUnderside, turnTo, hideLive,
    isOpen: () => open,
    isCloseup: () => open && mode === 'closeup',
    mode: () => (open ? mode : null),
  };
}
