import * as THREE from 'three';
import { HIDDEN_LAYER } from './portals.js';

/**
 * Hover, highlight and zoom. Anything in the scene with `userData.examine = { name, text }` is
 * interactable. Three levels of cue: a faint glint when it is nearby, a yellow outline plus a label
 * when the cursor is on it and it is in reach, and a "Move closer" label when it is not.
 */

const REACH = 2.6;
const GLINT_RANGE = 5.0;
const MAX_ZOOM = 3.5;
const HOLD_ZOOM = 2.2;
const MASK_LAYER = 7;

function createOutline(renderer, opaqueHDR) {
  const mask = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const maskMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    uniforms: { uDepth: { value: opaqueHDR.depthTexture }, uSize: { value: new THREE.Vector2() } },
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uDepth;
      uniform vec2 uSize;
      out vec4 fragColor;
      void main() {
        // Only the part of the object that is actually visible gets outlined.
        float scene = texture(uDepth, gl_FragCoord.xy / uSize).r;
        if (gl_FragCoord.z > scene + 2e-5) discard;
        fragColor = vec4(1.0);
      }
    `,
  });
  const edgeMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uMask: { value: mask.texture },
      uTexel: { value: new THREE.Vector2() },
      uAmount: { value: 0 },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uMask;
      uniform vec2 uTexel;
      uniform float uAmount;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        float inside = texture(uMask, vUv).r;
        float line = 0.0, glow = 0.0;
        for (int i = 0; i < 16; i++) {
          float a = float(i) * 0.3926991;
          vec2 d = vec2(cos(a), sin(a)) * uTexel;
          line = max(line, texture(uMask, vUv + d * 2.2).r);
          glow += texture(uMask, vUv + d * 5.5).r;
        }
        float outside = 1.0 - inside;
        float alpha = (line * 0.88 + glow / 16.0 * 0.45) * outside + inside * 0.07;
        fragColor = vec4(1.0, 0.80, 0.30, alpha * uAmount);
      }
    `,
  });
  const quadScene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), edgeMat);
  quad.frustumCulled = false;
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = new THREE.Vector2();
  const clear = new THREE.Color();

  /** Before the viewmodel pass clears the depth buffer. */
  function drawMask(scene, camera, root) {
    renderer.getDrawingBufferSize(size);
    if (mask.width !== size.x || mask.height !== size.y) mask.setSize(size.x, size.y);
    maskMat.uniforms.uSize.value.set(opaqueHDR.width, opaqueHDR.height);
    root.traverse((o) => o.layers.enable(MASK_LAYER));
    const prevLayers = camera.layers.mask;
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    camera.layers.set(MASK_LAYER);
    scene.overrideMaterial = maskMat;
    renderer.setRenderTarget(mask);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, false, false);
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.mask = prevLayers;
    root.traverse((o) => o.layers.disable(MASK_LAYER));
    renderer.setClearColor(clear, prevAlpha);
  }

  function drawEdge(amount) {
    renderer.getDrawingBufferSize(size);
    const pr = renderer.getPixelRatio();
    edgeMat.uniforms.uTexel.value.set(pr / size.x, pr / size.y);
    edgeMat.uniforms.uAmount.value = amount;
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCam);
  }
  return { mask, drawMask, drawEdge };
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createInteraction({
  renderer, camera, canvas, scene, opaqueHDR, hud, examiner, sound,
  isBagOpen, onTake, ignore, physics,
}) {
  const outline = createOutline(renderer, opaqueHDR);
  const layer = el('div', 'ix');
  const label = el('div', 'ix-label');
  const labelName = el('strong');
  const labelAction = el('span');
  label.append(labelName, labelAction);
  const glintLayer = el('div');
  const zoomBadge = el('div', 'ix-zoom');

  const card = el('aside', 'ix-card');
  const cardName = el('h2');
  const cardText = el('p', 'ix-text');
  const cardRead = el('p', 'ix-read');
  const cardNote = el('p', 'ix-note');
  cardNote.hidden = true;
  const cardActions = el('div', 'ix-actions');
  const cardHint = el('p', 'ix-hint', 'Drag to rotate · Scroll to zoom · Esc to close');
  card.append(cardName, cardText, cardRead, cardNote, cardActions, cardHint);
  layer.append(glintLayer, label, zoomBadge, card);
  hud.append(layer);

  let targets = [];
  let hints = true;
  let hovered = null;      // { root, def, inReach }
  let outlineRoot = null;
  let outlineAmount = 0;
  let mouseX = -1, mouseY = -1, overCanvas = false;
  let press = null;
  let holdZoom = false;
  let rmbBlocked = null, clickBlocked = null;
  let zoomTarget = 1;
  let sincePick = 1, sinceGlint = 1;
  let glints = [];
  let useMode = null;      // { label, apply(hit), cancel() } while the player is using an item on the world
  const seen = new Set();
  const ray = new THREE.Raycaster();
  ray.layers.enable(HIDDEN_LAYER);
  const ndc = new THREE.Vector2();
  const v = new THREE.Vector3();
  const box = new THREE.Box3();

  function setTargets(roots) {
    targets = roots.map((root) => {
      root.updateWorldMatrix(true, true);
      const sphere = box.setFromObject(root, true).getBoundingSphere(new THREE.Sphere());
      return { root, def: root.userData.examine, sphere };
    });
  }

  /** Adds one more target at runtime (the puzzle's door, drawer and box). Call again to refresh its bounds. */
  function addTarget(root) {
    if (targets.some((t) => t.root === root)) removeTarget(root);
    root.updateWorldMatrix(true, true);
    const sphere = box.setFromObject(root, true).getBoundingSphere(new THREE.Sphere());
    targets.push({ root, def: root.userData.examine, sphere });
    sinceGlint = 1;
  }

  function removeTarget(root) {
    targets = targets.filter((t) => t.root !== root);
    if (hovered?.root === root) hovered = null;
    if (outlineRoot === root) outlineRoot = null;
    sinceGlint = 1;
  }

  const blocked = (point, root) => !physics.hasLineOfSight(camera.position, point, { ignore: [root, ...ignore] });

  function pick() {
    const locked = document.pointerLockElement === canvas;
    if (!locked && (!overCanvas || press?.dragged)) return null;
    if (locked) ndc.set(0, 0);
    else ndc.set((mouseX / window.innerWidth) * 2 - 1, -(mouseY / window.innerHeight) * 2 + 1);
    camera.updateMatrixWorld();
    ray.setFromCamera(ndc, camera);

    let best = null;
    for (const t of targets) {
      // Small things get a slightly generous hit sphere, so a key isn't a pixel hunt.
      const small = t.sphere.radius < 0.14;
      let dist = Infinity, point = null;
      const hit = ray.intersectObject(t.root, true)[0];
      if (hit) {
        dist = hit.distance;
        point = hit.point;
      } else if (small) {
        const grown = new THREE.Sphere(t.sphere.center, t.sphere.radius * 1.15);
        if (ray.ray.intersectSphere(grown, v)) {
          dist = v.distanceTo(camera.position);
          point = t.sphere.center;
        }
      }
      if (point && (!best || dist < best.dist)) best = { t, dist, point: point.clone() };
    }
    if (!best || best.dist > GLINT_RANGE + 2 || blocked(best.point, best.t.root)) return null;
    return { root: best.t.root, def: best.t.def, inReach: best.dist <= REACH };
  }

  function refreshGlints() {
    const next = [];
    if (hints && !examiner.isOpen() && !isBagOpen()) {
      for (const t of targets) {
        if (seen.has(t.def) || t.sphere.center.distanceTo(camera.position) > GLINT_RANGE) continue;
        v.copy(t.sphere.center).project(camera);
        if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
        if (blocked(t.sphere.center, t.root)) continue;
        next.push(t);
      }
    }
    while (glintLayer.children.length < next.length) glintLayer.append(el('i', 'ix-glint'));
    while (glintLayer.children.length > next.length) glintLayer.lastChild.remove();
    glints = next;
  }

  function placeGlints() {
    glints.forEach((t, i) => {
      const dot = glintLayer.children[i];
      v.copy(t.sphere.center).project(camera);
      const off = v.z > 1 || t.root === hovered?.root;
      dot.style.opacity = off ? '0' : '';
      dot.style.transform = `translate(${(v.x + 1) * 0.5 * window.innerWidth}px, ${(1 - v.y) * 0.5 * window.innerHeight}px)`;
    });
  }

  function updateLabel() {
    const modal = examiner.isOpen() || isBagOpen();
    const show = !modal && (hovered || useMode);
    label.classList.toggle('on', !!show);
    canvas.style.cursor = examiner.isOpen() ? 'grab' : show && hovered?.inReach ? 'pointer' : '';
    if (!show) return;
    label.classList.toggle('far', !!hovered && !hovered.inReach);
    if (useMode) {
      labelName.textContent = useMode.label(hovered);
      labelAction.textContent = !hovered ? 'Esc to cancel' : hovered.inReach ? 'Click or E' : 'Move closer';
    } else {
      labelName.textContent = hovered.def.name;
      labelAction.textContent = hovered.inReach ? `${hovered.def.verb ?? 'Examine'} · E` : 'Move closer';
    }
    const locked = document.pointerLockElement === canvas;
    const x = locked ? window.innerWidth / 2 : mouseX;
    const y = locked ? window.innerHeight / 2 : mouseY;
    const w = label.offsetWidth;
    const left = x + 22 + w > window.innerWidth - 8 ? x - 16 - w : x + 22;
    label.style.transform = `translate(${left}px, ${y + 20}px)`;
  }

  function button(text, onClick, primary = false) {
    const b = el('button', primary ? 'ix-btn primary' : 'ix-btn', text);
    b.type = 'button';
    b.addEventListener('click', () => { b.blur(); onClick(); });
    return b;
  }

  function examine(root, def, extra = []) {
    // Puzzle props can take over the click (a locked door, a box with dials) and answer without a card.
    if (def.activate && !extra.length && def.activate(def, root)) { seen.add(def); return; }
    document.exitPointerLock?.();
    seen.add(def);
    def.onExamine?.(def);
    hovered = null;
    holdZoom = false;
    examiner.show(root, def);
    cardHint.textContent = def.mode === 'closeup'
      ? 'Drag to look around · Scroll to zoom · Esc to close'
      : 'Drag to rotate · Scroll to zoom · Esc to close';
    cardName.textContent = def.name;
    cardText.textContent = def.text;
    cardRead.textContent = '';
    cardRead.hidden = true;
    const actions = [];
    if (def.read) {
      actions.push(button('Read', () => {
        cardRead.hidden = !cardRead.hidden;
        cardRead.textContent = def.read;
        def.onRead?.(def);
      }));
    }
    if (def.place && root === def.object && root.parent) {
      actions.push(button('Take', () => { close(); onTake(def); }, true));
    }
    for (const a of extra) actions.push(button(a.text, () => { close(); a.run(); }, a.primary));
    const closeBtn = button('Close', close);
    actions.push(closeBtn);
    cardActions.replaceChildren(...actions);
    cardNote.textContent = '';
    cardNote.hidden = true;
    examiner.watchUnderside(null);
    if (def.onUnderside || def.onOpen) {
      // Hook for objects with something on their underside (or toward `def.underDir`), and for what an open card offers. It may set a line on the card and add buttons
      // that keep the card open; the hook decides what is new.
      const dynamic = new Map();
      const api = {
        note(text) { cardNote.textContent = text; cardNote.hidden = !text; },
        action(key, text, run, primary = false) {
          dynamic.get(key)?.remove();
          const b = button(text, run, primary);
          dynamic.set(key, b);
          cardActions.insertBefore(b, closeBtn);
        },
        removeAction(key) {
          const b = dynamic.get(key);
          if (b && document.activeElement === b) closeBtn.focus();
          b?.remove();
          dynamic.delete(key);
        },
        hide(obj) { examiner.hideLive(obj); },
        turnTo(view) { examiner.turnTo(view); },
      };
      if (def.onUnderside) examiner.watchUnderside(() => def.onUnderside(api), def.underDir);
      def.onOpen?.(api);
    }
    card.classList.add('on');
    sound.play('examine-open');
    refreshGlints();
  }

  function close() {
    if (!examiner.isOpen()) return;
    examiner.hide();
    card.classList.remove('on');
    sound.play('examine-close');
    sincePick = sinceGlint = 1;
  }

  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 2) {
      if (!examiner.isOpen() && !isBagOpen() && !rmbBlocked?.()) holdZoom = true;
      return;
    }
    if (e.button === 0) press = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, dragged: false };
  });
  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    overCanvas = e.target === canvas;
    if (!press) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) press.dragged = true;
    if (examiner.isOpen()) examiner.rotate(e.clientX - press.lastX, e.clientY - press.lastY);
    press.lastX = e.clientX;
    press.lastY = e.clientY;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) { holdZoom = false; return; }
    const click = press && !press.dragged;
    press = null;
    if (!click || e.button !== 0 || e.target !== canvas || examiner.isOpen() || isBagOpen() || clickBlocked?.()) return;
    const hit = pick();
    if (useMode) { if (hit?.inReach) useMode.apply(hit); return; }
    if (hit?.inReach) examine(hit.root, hit.def);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mouseleave', () => { overCanvas = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (isBagOpen()) return;
    // A trackpad pinch arrives as a ctrl+wheel with small deltas.
    const delta = e.ctrlKey ? e.deltaY * 6 : e.deltaY;
    if (examiner.isOpen()) examiner.zoom(delta);
    else zoomTarget = Math.max(1, Math.min(MAX_ZOOM, zoomTarget * Math.exp(-delta * 0.0016)));
  }, { passive: false });
  window.addEventListener('blur', () => { holdZoom = false; press = null; });

  /** Returns true if the key was used here and the rest of the app should ignore it. */
  function handleKey(e) {
    if (examiner.isOpen()) {
      if (e.code === 'Escape' || (e.code === 'KeyE' && !e.repeat)) close();
      return e.code !== 'Tab';
    }
    if (useMode && e.code === 'Escape') { useMode.cancel(); return true; }
    if (e.code === 'KeyE' && !e.repeat && !isBagOpen() && hovered?.inReach) {
      if (useMode) useMode.apply(hovered);
      else examine(hovered.root, hovered.def);
      return true;
    }
    return false;
  }

  function update(dt, keys) {
    const modal = examiner.isOpen() || isBagOpen();
    if (modal && useMode) useMode.cancel();
    if (holdZoom && rmbBlocked?.()) holdZoom = false; // e.g. a weapon takes the right button for aiming
    const want = modal ? 1 : Math.max(zoomTarget, holdZoom || keys.has('KeyZ') ? HOLD_ZOOM : 1);
    if (Math.abs(camera.zoom - want) > 0.0005) {
      camera.zoom += (want - camera.zoom) * (1 - Math.exp(-dt * 10));
      if (Math.abs(camera.zoom - want) <= 0.0005) camera.zoom = want;
      camera.updateProjectionMatrix();
    }
    zoomBadge.classList.toggle('on', !modal && camera.zoom > 1.05);
    zoomBadge.textContent = `${camera.zoom.toFixed(1)}×`;

    sincePick += dt;
    sinceGlint += dt;
    if (sincePick > 0.06) {
      sincePick = 0;
      hovered = modal ? null : pick();
    }
    if (sinceGlint > 0.25) {
      sinceGlint = 0;
      refreshGlints();
    }
    placeGlints();
    updateLabel();
  }

  /** Returns the outline's mask, for the viewmodel pass to cut the hand out of, or null when nothing is lit. */
  function renderMask(dt) {
    const lit = hovered?.inReach && !examiner.isOpen();
    if (lit) outlineRoot = hovered.root;
    outlineAmount += ((lit ? 1 : 0) - outlineAmount) * (1 - Math.exp(-dt * 16));
    if (!outlineRoot || outlineAmount <= 0.01) return null;
    outline.drawMask(scene, camera, outlineRoot);
    return outline.mask;
  }

  function render(dt) {
    if (outlineRoot && outlineAmount > 0.01) outline.drawEdge(outlineAmount);
    examiner.render(dt);
  }

  return {
    setTargets, addTarget, removeTarget, handleKey,
    setUseMode: (mode) => { useMode = mode; },
    /** fn() => true while another system owns the right mouse button (aim-down-sights); the examine-zoom hold stands down. */
    setRmbBlocked: (fn) => { rmbBlocked = typeof fn === 'function' ? fn : null; },
    /** fn() => true while the left button is a trigger. */
    setClickBlocked: (fn) => { clickBlocked = fn; },
    getHovered: () => hovered, update, render, examine, close,
    isExamining: examiner.isOpen,
    isCloseup: examiner.isCloseup,
    updateCamera: examiner.updateCamera,
    audit: () => examiner.audit(),
    renderMask, isHovering: () => !!hovered?.inReach,
    resetZoom: () => { zoomTarget = 1; },
    setHints: (on) => { hints = !!on; sinceGlint = 1; },
    getHints: () => hints,
    state: () => ({
      hovered: hovered ? { name: hovered.def.name, inReach: hovered.inReach } : null,
      examining: examiner.isOpen(),
      examineMode: examiner.mode(),
      zoom: camera.zoom, glints: glints.map((t) => t.def.name),
      targets: targets.map((t) => ({ name: t.def.name, center: t.sphere.center.toArray(), radius: t.sphere.radius })),
    }),
  };
}
