import * as THREE from 'three';

/**
 * Pooled zero-GC combat VFX: 2600K muzzle flash burst, rising black-powder
 * gunsmoke wisps, spinning ejected brass casings / 12-ga hulls, and
 * material-matched impact bursts.
 *
 * At most 4 draw calls when everything is active, 0 when idle.
 */

const FLASH_CFG = {
  revolver: { size: 0.28, life: 0.065, power: 14.0, smoke: 4, smokeSpeed: 0.9, smokeScale: 0.14 },
  revolver_webley: { size: 0.28, life: 0.065, power: 14.0, smoke: 4, smokeSpeed: 0.9, smokeScale: 0.14 },
  coach_gun: { size: 0.56, life: 0.095, power: 24.0, smoke: 10, smokeSpeed: 1.45, smokeScale: 0.24 },
  percussion_pistol: { size: 0.34, life: 0.080, power: 17.5, smoke: 7, smokeSpeed: 1.15, smokeScale: 0.20 },
};

const CASING_CFG = {
  revolver: { r: 0.0058, len: 0.022, col: [0.86, 0.64, 0.22], speed: 1.6 },
  revolver_webley: { r: 0.0058, len: 0.022, col: [0.86, 0.64, 0.22], speed: 1.6 },
  coach_gun: { r: 0.0102, len: 0.058, col: [0.58, 0.13, 0.09], speed: 2.0 },
  percussion_pistol: { r: 0.0032, len: 0.006, col: [0.80, 0.55, 0.18], speed: 1.2 },
};

const FLASH_COL_2600K = [1.0, 0.59, 0.24];

function readVec(out, v) {
  if (!v) return out.set(0, 0, 0);
  if (typeof v.x === 'number') return out.set(v.x, v.y, v.z);
  return out.set(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
}

function classifyMatter(matClass) {
  const k = String(matClass || 'stone').toLowerCase();
  if (k.startsWith('metal') || k === 'brass' || k === 'iron' || k === 'steel' || k === 'warden') return 'metal';
  if (k === 'wax_servant' || k === 'wax') return 'wax';
  if (k === 'vesper' || k === 'vesper_stalker') return 'vesper';
  if (k === 'wood' || k === 'oak' || k === 'walnut') return 'wood';
  if (k === 'flesh') return 'flesh';
  if (k === 'cloth' || k === 'velvet' || k === 'rug' || k === 'damask') return 'cloth';
  if (k === 'glass' || k === 'crystal') return 'glass';
  return 'stone';
}

const BURST_STYLE = {
  metal: { n: 14, col: [1.0, 0.62, 0.18], additive: true, heavy: true, speedMin: 2.4, speedMax: 5.4, sizeMin: 0.004, sizeMax: 0.009, lifeMin: 0.16, lifeMax: 0.34, grav: 8.5, drag: 0.85, spread: 0.65 },
  stone: { n: 12, col: [0.68, 0.63, 0.55], additive: false, heavy: false, speedMin: 0.35, speedMax: 1.7, sizeMin: 0.045, sizeMax: 0.095, lifeMin: 0.55, lifeMax: 1.05, grav: 0.35, drag: 3.1, spread: 0.85 },
  wood: { n: 11, col: [0.44, 0.28, 0.14], additive: false, heavy: true, speedMin: 1.2, speedMax: 3.2, sizeMin: 0.012, sizeMax: 0.026, lifeMin: 0.35, lifeMax: 0.65, grav: 7.2, drag: 1.4, spread: 0.78 },
  wax: { n: 10, col: [0.86, 0.71, 0.43], additive: false, heavy: true, speedMin: 0.9, speedMax: 2.5, sizeMin: 0.010, sizeMax: 0.024, lifeMin: 0.32, lifeMax: 0.62, grav: 5.8, drag: 1.6, spread: 0.82 },
  vesper: { n: 12, col: [0.30, 0.11, 0.11], additive: false, heavy: false, speedMin: 0.3, speedMax: 1.5, sizeMin: 0.050, sizeMax: 0.110, lifeMin: 0.55, lifeMax: 1.15, grav: 0.25, drag: 2.8, spread: 0.9 },
  flesh: { n: 10, col: [0.38, 0.09, 0.08], additive: false, heavy: true, speedMin: 0.8, speedMax: 2.4, sizeMin: 0.018, sizeMax: 0.042, lifeMin: 0.30, lifeMax: 0.60, grav: 5.2, drag: 1.8, spread: 0.75 },
  cloth: { n: 8, col: [0.24, 0.20, 0.18], additive: false, heavy: false, speedMin: 0.25, speedMax: 1.1, sizeMin: 0.040, sizeMax: 0.085, lifeMin: 0.50, lifeMax: 0.95, grav: 0.18, drag: 3.4, spread: 0.92 },
  glass: { n: 12, col: [0.76, 0.86, 0.88], additive: true, heavy: true, speedMin: 1.6, speedMax: 3.8, sizeMin: 0.006, sizeMax: 0.014, lifeMin: 0.22, lifeMax: 0.45, grav: 7.8, drag: 1.0, spread: 0.88 },
};

export function createCombatVfx(scene, { onCasingBounce = null, floorY = null, rapier = null } = {}) {
  const maxSmoke = 64;
  const maxCasings = 24;
  const maxBursts = 160;

  // Scratch vectors / matrices (zero per-frame allocations)
  const _p = new THREE.Vector3();
  const _d = new THREE.Vector3();
  const _r = new THREE.Vector3();
  const _u = new THREE.Vector3();
  const _camPos = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _s = new THREE.Vector3();
  const _m = new THREE.Matrix4();
  const _c = new THREE.Color();

  // -------------------------------------------------------------------------
  // 1. Dynamic 2600K Muzzle Flash Starburst (1 draw call when active)
  // -------------------------------------------------------------------------
  const flashGeo = new THREE.PlaneGeometry(1, 1);
  const flashMat = new THREE.ShaderMaterial({
    name: 'muzzleFlashVfx',
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uIntensity: { value: 0 },
      uSeed: { value: 0 },
      uColor: { value: new THREE.Vector3(...FLASH_COL_2600K) },
    },
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uIntensity;
      uniform float uSeed;
      uniform vec3 uColor;
      in vec2 vUv;
      out vec4 fragColor;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r >= 1.0) discard;
        float a = atan(p.y, p.x) + uSeed * 6.2831853;
        float rays = pow(abs(cos(a * 4.0)), 6.0) * 0.7 + pow(abs(sin(a * 7.0 + uSeed * 3.1)), 10.0) * 0.45;
        float core = exp(-r * r * 14.0);
        float halo = exp(-r * 4.2) * (0.45 + rays);
        float edge = 1.0 - smoothstep(0.65, 1.0, r);
        vec3 col = mix(uColor, vec3(1.0, 0.90, 0.72), core) * (core * 1.45 + halo) * edge * uIntensity;
        fragColor = vec4(col, 1.0);
      }
    `,
  });
  const flashMesh = new THREE.Mesh(flashGeo, flashMat);
  flashMesh.name = 'vfx_muzzle_flash';
  flashMesh.visible = false;
  flashMesh.frustumCulled = false;
  flashMesh.renderOrder = 6;
  flashMesh.userData.everywhere = true;
  scene.add(flashMesh);

  const flashState = {
    age: 1,
    life: 0.065,
    size: 0.28,
    power: 0,
    seed: 0,
    pos: new THREE.Vector3(),
    dir: new THREE.Vector3(0, 0, -1),
  };
  const flashOut = { pos: new THREE.Vector3(), col: new THREE.Vector3(), intensity: 0 };

  // -------------------------------------------------------------------------
  // 2. Rising Black-Powder Gunsmoke Wisps (1 draw call when active)
  // -------------------------------------------------------------------------
  const smoke = Array.from({ length: maxSmoke }, () => ({
    age: 1, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0.14, phase: 0, alpha: 0.28,
  }));
  const sPos = new THREE.BufferAttribute(new Float32Array(maxSmoke * 3), 3);
  const sParam = new THREE.BufferAttribute(new Float32Array(maxSmoke * 3), 3); // size, alpha, phase
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', sPos);
  smokeGeo.setAttribute('aParam', sParam);
  const smokeMat = new THREE.ShaderMaterial({
    name: 'gunsmokeVfx',
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      in vec3 aParam;
      out float vAlpha;
      out float vPhase;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aParam.x * projectionMatrix[1][1] * 540.0 / max(0.08, -mv.z), 0.0, 180.0);
        vAlpha = aParam.y;
        vPhase = aParam.z;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vAlpha;
      in float vPhase;
      out vec4 fragColor;
      void main() {
        if (vAlpha <= 0.002) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = length(p);
        if (r >= 1.0) discard;
        float ang = atan(p.y, p.x);
        float wisp = 0.78 + 0.22 * sin(ang * 3.0 + vPhase + r * 3.5) * cos(ang * 2.0 - vPhase * 0.7);
        float dens = exp(-r * r * 2.6) * (1.0 - smoothstep(0.65, 1.0, r)) * wisp;
        vec3 col = mix(vec3(0.32, 0.30, 0.28), vec3(0.56, 0.50, 0.44), clamp(1.0 - r, 0.0, 1.0));
        fragColor = vec4(col, dens * vAlpha);
      }
    `,
  });
  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.name = 'vfx_gunsmoke';
  smokePoints.visible = false;
  smokePoints.frustumCulled = false;
  smokePoints.renderOrder = 5;
  smokePoints.userData.everywhere = true;
  scene.add(smokePoints);
  let nextSmoke = 0;
  let smokeActive = false;

  function spawnSmoke(origin, dir, count, speed, baseSize) {
    for (let k = 0; k < count; k++) {
      const i = nextSmoke;
      nextSmoke = (nextSmoke + 1) % maxSmoke;
      const q = smoke[i];
      const sp = speed * (0.35 + Math.random() * 0.85);
      q.age = 0;
      q.life = 0.85 + Math.random() * 0.95;
      q.x = origin.x + (Math.random() - 0.5) * 0.04;
      q.y = origin.y + (Math.random() - 0.5) * 0.04;
      q.z = origin.z + (Math.random() - 0.5) * 0.04;
      q.vx = dir.x * sp + (Math.random() - 0.5) * 0.45;
      q.vy = dir.y * sp * 0.4 + 0.18 + Math.random() * 0.24;
      q.vz = dir.z * sp + (Math.random() - 0.5) * 0.45;
      q.size = baseSize * (0.75 + Math.random() * 0.65);
      q.phase = Math.random() * 6.2831853;
      q.alpha = count >= 8 ? 0.34 : 0.26;
    }
    smokeActive = true;
  }

  // -------------------------------------------------------------------------
  // 3. Spinning Ejected Brass Casings / 12-ga Hulls (1 draw call when active)
  // -------------------------------------------------------------------------
  const casings = Array.from({ length: maxCasings }, () => ({
    age: 99, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0,
    r: 0.0058, len: 0.022, bounces: 0, kind: 'revolver',
  }));
  const casingGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1);
  const casingMat = new THREE.ShaderMaterial({
    name: 'casingVfx',
    glslVersion: THREE.GLSL3,
    transparent: false,
    vertexShader: /* glsl */ `
      out vec3 vNormalW;
      out vec3 vCol;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(0.86, 0.64, 0.22);
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vNormalW;
      in vec3 vCol;
      out vec4 fragColor;
      void main() {
        vec3 N = normalize(vNormalW);
        float key = 0.25 + 0.75 * max(dot(N, normalize(vec3(0.3, 0.85, 0.4))), 0.0);
        float rim = pow(clamp(1.0 - abs(N.z), 0.0, 1.0), 2.5) * 0.45;
        fragColor = vec4(vCol * key + vec3(1.0, 0.72, 0.36) * rim, 1.0);
      }
    `,
  });
  const casingInst = new THREE.InstancedMesh(casingGeo, casingMat, maxCasings);
  casingInst.name = 'vfx_casings';
  casingInst.visible = false;
  casingInst.frustumCulled = false;
  casingInst.count = 0;
  casingInst.renderOrder = 4;
  casingInst.userData.everywhere = true;
  // Allocate instanceColor up front so USE_INSTANCING_COLOR is enabled on initial program compile.
  casingInst.setColorAt(0, _c.setRGB(0.86, 0.64, 0.22));
  scene.add(casingInst);
  let nextCasing = 0;
  let casingsActive = false;

  // -------------------------------------------------------------------------
  // 4. Material-Matched Impact Bursts (1 draw call when active)
  // -------------------------------------------------------------------------
  const bursts = Array.from({ length: maxBursts }, () => ({
    age: 1, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    size: 0.02, cr: 1, cg: 1, cb: 1, additive: false, heavy: false, grav: 5.0, drag: 1.5,
  }));
  const bPos = new THREE.BufferAttribute(new Float32Array(maxBursts * 3), 3);
  const bCol = new THREE.BufferAttribute(new Float32Array(maxBursts * 4), 4);
  const bSize = new THREE.BufferAttribute(new Float32Array(maxBursts), 1);
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute('position', bPos);
  burstGeo.setAttribute('aCol', bCol);
  burstGeo.setAttribute('aSize', bSize);
  const burstMat = new THREE.ShaderMaterial({
    name: 'impactBurstVfx',
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      in vec4 aCol;
      in float aSize;
      out vec4 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * projectionMatrix[1][1] * 540.0 / max(0.05, -mv.z), 0.0, 110.0);
        vCol = aCol;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec4 vCol;
      out vec4 fragColor;
      void main() {
        if (vCol.a <= 0.001 && max(vCol.r, max(vCol.g, vCol.b)) <= 0.001) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = length(p);
        if (r >= 1.0) discard;
        float k = exp(-r * r * 3.4) * (1.0 - smoothstep(0.75, 1.0, r));
        fragColor = vCol * k;
      }
    `,
  });
  const burstPoints = new THREE.Points(burstGeo, burstMat);
  burstPoints.name = 'vfx_impact_bursts';
  burstPoints.visible = false;
  burstPoints.frustumCulled = false;
  burstPoints.renderOrder = 5;
  burstPoints.userData.everywhere = true;
  scene.add(burstPoints);
  let nextBurst = 0;
  let burstsActive = false;

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------
  function triggerMuzzleFlash(pos, dir, kind = 'revolver') {
    const cfg = FLASH_CFG[kind] ?? FLASH_CFG.revolver;
    readVec(flashState.pos, pos);
    readVec(flashState.dir, dir);
    if (flashState.dir.lengthSq() < 1e-6) flashState.dir.set(0, 0, -1);
    else flashState.dir.normalize();
    flashState.age = 0;
    flashState.life = cfg.life;
    flashState.size = cfg.size * (0.9 + Math.random() * 0.25);
    flashState.power = cfg.power;
    flashState.seed = Math.random();
    flashMesh.position.copy(flashState.pos);
    flashMesh.scale.setScalar(flashState.size);
    flashMesh.visible = true;
    flashMat.uniforms.uIntensity.value = 2.6;
    flashMat.uniforms.uSeed.value = flashState.seed;
    spawnSmoke(flashState.pos, flashState.dir, cfg.smoke, cfg.smokeSpeed, cfg.smokeScale);
  }

  function ejectCasing(pos, rightVec, kind = 'revolver') {
    const cfg = CASING_CFG[kind] ?? CASING_CFG.revolver;
    const i = nextCasing;
    nextCasing = (nextCasing + 1) % maxCasings;
    const c = casings[i];
    readVec(_p, pos);
    readVec(_r, rightVec);
    if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0);
    else _r.normalize();
    c.age = 0;
    c.life = 7.5;
    c.x = _p.x;
    c.y = _p.y;
    c.z = _p.z;
    const spd = cfg.speed * (0.8 + Math.random() * 0.45);
    c.vx = _r.x * spd + (Math.random() - 0.5) * 0.45;
    c.vy = 1.15 + Math.random() * 0.65;
    c.vz = _r.z * spd + (Math.random() - 0.5) * 0.45;
    c.rx = Math.random() * 6.28;
    c.ry = Math.random() * 6.28;
    c.rz = Math.random() * 6.28;
    c.wx = (Math.random() - 0.5) * 26;
    c.wy = (Math.random() - 0.5) * 18;
    c.wz = (Math.random() - 0.5) * 26;
    c.r = cfg.r;
    c.len = cfg.len;
    c.bounces = 0;
    c.kind = kind;
    const rw = typeof rapier === 'function' ? rapier() : rapier;
    c.rapier = rw?.isReady?.()
      ? rw.spawnCasing({ pos: _p, vel: { x: c.vx, y: c.vy, z: c.vz }, angVel: { x: c.wx, y: c.wy, z: c.wz }, radius: cfg.r, len: cfg.len, life: c.life })
      : null;
    _c.setRGB(cfg.col[0], cfg.col[1], cfg.col[2]);
    casingInst.setColorAt(i, _c);
    if (casingInst.instanceColor) casingInst.instanceColor.needsUpdate = true;
    casingsActive = true;
    casingInst.visible = true;
  }

  function spawnImpactBurst(pos, normal, matClass = 'stone', count = 0) {
    const cls = classifyMatter(matClass);
    const st = BURST_STYLE[cls];
    const n = count > 0 ? Math.min(count, maxBursts) : st.n;
    readVec(_p, pos);
    readVec(_d, normal);
    if (_d.lengthSq() < 1e-6) _d.set(0, 1, 0);
    else _d.normalize();
    for (let k = 0; k < n; k++) {
      const i = nextBurst;
      nextBurst = (nextBurst + 1) % maxBursts;
      const b = bursts[i];
      b.age = 0;
      b.life = st.lifeMin + Math.random() * (st.lifeMax - st.lifeMin);
      b.x = _p.x + _d.x * 0.012;
      b.y = _p.y + _d.y * 0.012;
      b.z = _p.z + _d.z * 0.012;
      const spd = st.speedMin + Math.random() * (st.speedMax - st.speedMin);
      _u.set(
        _d.x + (Math.random() - 0.5) * 2 * st.spread,
        _d.y + (Math.random() - 0.5) * 2 * st.spread,
        _d.z + (Math.random() - 0.5) * 2 * st.spread,
      ).normalize().multiplyScalar(spd);
      b.vx = _u.x;
      b.vy = _u.y;
      b.vz = _u.z;
      b.size = st.sizeMin + Math.random() * (st.sizeMax - st.sizeMin);
      const jitter = 0.85 + Math.random() * 0.3;
      b.cr = st.col[0] * jitter;
      b.cg = st.col[1] * jitter;
      b.cb = st.col[2] * jitter;
      b.additive = st.additive;
      b.heavy = st.heavy;
      b.grav = st.grav;
      b.drag = st.drag;
      if (cls === 'vesper' && k % 3 === 0) {
        // Ashy dust fleck mixed with dark crimson.
        b.cr = 0.24; b.cg = 0.21; b.cb = 0.22;
      }
    }
    burstsActive = true;
    burstPoints.visible = true;
  }

  function getFlashLight() {
    if (flashState.age >= flashState.life) {
      flashOut.intensity = 0;
      flashOut.col.set(0, 0, 0);
      return flashOut;
    }
    const u = flashState.age / flashState.life;
    const fall = (1 - u) * (1 - u);
    flashOut.pos.copy(flashState.pos);
    flashOut.intensity = flashState.power * fall;
    flashOut.col.set(FLASH_COL_2600K[0], FLASH_COL_2600K[1], FLASH_COL_2600K[2]).multiplyScalar(flashOut.intensity);
    return flashOut;
  }

  let clock = 0;
  function update(dt, camera = null) {
    if (!(dt > 0)) return;
    clock += dt;
    smokeMat.uniforms.uTime.value = clock;

    // 1. Muzzle flash
    if (flashState.age < flashState.life) {
      flashState.age += dt;
      if (flashState.age >= flashState.life) {
        flashMesh.visible = false;
        flashMat.uniforms.uIntensity.value = 0;
      } else {
        const u = flashState.age / flashState.life;
        flashMesh.visible = true;
        flashMesh.position.copy(flashState.pos);
        flashMesh.scale.setScalar(flashState.size * (0.9 + 0.35 * u));
        if (camera) {
          camera.getWorldPosition(_camPos);
          flashMesh.lookAt(_camPos);
          flashMesh.rotateZ(flashState.seed * 6.2831853 + u * 0.4);
        }
        flashMat.uniforms.uIntensity.value = 2.6 * (1 - u) * (1 - u);
      }
    }

    // 2. Gunsmoke
    if (smokeActive) {
      let alive = false;
      for (let i = 0; i < maxSmoke; i++) {
        const q = smoke[i];
        if (q.age >= q.life) {
          sParam.setXYZ(i, 0, 0, 0);
          continue;
        }
        alive = true;
        q.age += dt;
        const t = Math.min(1, q.age / q.life);
        const drag = Math.exp(-dt * 2.2);
        q.vx *= drag;
        q.vz *= drag;
        q.vy += (0.06 - q.vy * 0.4) * dt;
        q.x += (q.vx + Math.sin(clock * 2.1 + q.phase) * 0.06) * dt;
        q.y += q.vy * dt;
        q.z += (q.vz + Math.cos(clock * 1.7 + q.phase) * 0.06) * dt;
        sPos.setXYZ(i, q.x, q.y, q.z);
        sParam.setXYZ(i, q.size * (1 + 2.4 * t), q.alpha * (1 - t) ** 1.35, q.phase);
      }
      sPos.needsUpdate = true;
      sParam.needsUpdate = true;
      smokeActive = alive;
      smokePoints.visible = alive;
    }

    // 3. Ejected casings
    if (casingsActive) {
      let alive = 0;
      for (let i = 0; i < maxCasings; i++) {
        const c = casings[i];
        if (c.age >= c.life) continue;
        c.age += dt;
        if (c.age >= c.life) continue;
        const gy = (typeof floorY === 'function' ? floorY(c.x, c.z) : 0) + c.r;
        const fade = c.age > c.life - 0.8 ? Math.max(0.01, (c.life - c.age) / 0.8) : 1;
        if (c.rapier?.body) {
          const t = c.rapier.body.translation();
          const r = c.rapier.body.rotation();
          c.x = t.x; c.y = t.y; c.z = t.z;
          _p.set(t.x, t.y, t.z);
          _q.set(r.x, r.y, r.z, r.w);
        } else {
          if (c.y > gy + 0.001 || Math.abs(c.vy) > 0.05 || c.bounces === 0) {
            c.vy -= 9.8 * dt;
            c.x += c.vx * dt;
            c.y += c.vy * dt;
            c.z += c.vz * dt;
            c.rx += c.wx * dt;
            c.ry += c.wy * dt;
            c.rz += c.wz * dt;
            if (c.y <= gy) {
              c.y = gy;
              const impactSpeed = -c.vy;
              if (impactSpeed > 0.42 && c.bounces < 3) {
                c.vy = impactSpeed * 0.42;
                c.vx *= 0.62;
                c.vz *= 0.62;
                c.wx *= 0.55;
                c.wy *= 0.55;
                c.wz *= 0.55;
                c.bounces++;
                if (onCasingBounce) {
                  _p.set(c.x, c.y, c.z);
                  onCasingBounce(_p, impactSpeed, c.kind);
                }
              } else {
                c.vy = 0;
                c.vx *= Math.exp(-dt * 9);
                c.vz *= Math.exp(-dt * 9);
                c.wx *= Math.exp(-dt * 12);
                c.wy *= Math.exp(-dt * 12);
                c.wz *= Math.exp(-dt * 12);
                c.rx = Math.PI * 0.5;
                c.bounces = 3;
              }
            }
          }
          _p.set(c.x, c.y, c.z);
          _q.setFromEuler(_e.set(c.rx, c.ry, c.rz));
        }
        _s.set(c.r * fade, c.len * fade, c.r * fade);
        _m.compose(_p, _q, _s);
        casingInst.setMatrixAt(alive++, _m);
        if (casingInst.instanceColor) {
          const cfg = CASING_CFG[c.kind] ?? CASING_CFG.revolver;
          _c.setRGB(cfg.col[0], cfg.col[1], cfg.col[2]);
          casingInst.setColorAt(alive - 1, _c);
        }
      }
      casingInst.count = alive;
      if (alive > 0) {
        casingInst.instanceMatrix.needsUpdate = true;
        if (casingInst.instanceColor) casingInst.instanceColor.needsUpdate = true;
      }
      casingsActive = alive > 0;
      casingInst.visible = casingsActive;
    }

    // 4. Material-matched impact bursts
    if (burstsActive) {
      let alive = false;
      for (let i = 0; i < maxBursts; i++) {
        const b = bursts[i];
        if (b.age >= b.life) {
          bSize.setX(i, 0);
          bCol.setXYZW(i, 0, 0, 0, 0);
          continue;
        }
        alive = true;
        b.age += dt;
        const t = Math.min(1, b.age / b.life);
        const drag = Math.exp(-dt * b.drag);
        b.vy -= b.grav * dt;
        b.vx *= drag;
        b.vy *= drag;
        b.vz *= drag;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        bPos.setXYZ(i, b.x, b.y, b.z);
        if (b.additive) {
          const k = 9.0 * (1 - t) ** 1.5;
          bCol.setXYZW(i, b.cr * k, b.cg * k * (1 - 0.35 * t), b.cb * k * (1 - 0.65 * t), 0);
          bSize.setX(i, b.size * (1 - 0.4 * t));
        } else {
          const alpha = (b.heavy ? 0.88 : 0.34) * (1 - t) ** 1.3;
          bCol.setXYZW(i, b.cr * alpha, b.cg * alpha, b.cb * alpha, alpha);
          bSize.setX(i, b.size * (b.heavy ? 1 : 1 + 2.0 * t));
        }
      }
      bPos.needsUpdate = true;
      bCol.needsUpdate = true;
      bSize.needsUpdate = true;
      burstsActive = alive;
      burstPoints.visible = alive;
    }
  }

  function clear() {
    flashState.age = flashState.life;
    flashMesh.visible = false;
    flashMat.uniforms.uIntensity.value = 0;
    for (const q of smoke) q.age = q.life;
    for (const c of casings) c.age = c.life;
    for (const b of bursts) b.age = b.life;
    smokeActive = casingsActive = burstsActive = false;
    smokePoints.visible = casingInst.visible = burstPoints.visible = false;
    casingInst.count = 0;
  }

  function getStats() {
    let nSmoke = 0, nCasings = 0, nBursts = 0;
    for (const q of smoke) if (q.age < q.life) nSmoke++;
    for (const c of casings) if (c.age < c.life) nCasings++;
    for (const b of bursts) if (b.age < b.life) nBursts++;
    const flashOn = flashState.age < flashState.life;
    return {
      flashActive: flashOn,
      smoke: nSmoke,
      casings: nCasings,
      bursts: nBursts,
      drawCalls: (flashOn ? 1 : 0) + (smokeActive ? 1 : 0) + (casingsActive ? 1 : 0) + (burstsActive ? 1 : 0),
    };
  }

  function dispose() {
    scene.remove(flashMesh, smokePoints, casingInst, burstPoints);
    flashGeo.dispose(); flashMat.dispose();
    smokeGeo.dispose(); smokeMat.dispose();
    casingGeo.dispose(); casingMat.dispose();
    burstGeo.dispose(); burstMat.dispose();
  }

  return {
    triggerMuzzleFlash,
    ejectCasing,
    spawnImpactBurst,
    getFlashLight,
    update,
    clear,
    getStats,
    dispose,
  };
}
