import { emitSound, NOISE } from './ai/soundBus.js';
import * as THREE from 'three';
import {
  WEAPONS, LANTERN_ADS, ADS_OUT_K, MAX_HP, TONIC_HP, SHOVE,
  createWeapon, createAim, createRecoil, createShove, aimSway, damageAt,
} from './weapons.js';
import { buildRevolver, revolverFromModel, buildMuzzleFlash, cartridgeGeometry } from './weaponModels.js';
import { SHUTTER_OPEN, BULLSEYE_GRIP } from './items.js';

/**
 * Hands, guns, the lantern's hood and the shove: runs the rules in weapons.js and shows what they say.
 * main.js decides where a held thing rests on screen; `carry` puts the glove on it and lets the animation move both.
 */

const D = Math.PI / 180;
const HOOD_TIME = 0.33;
/** How much a held light gives you away (bible 02 §2.2 A, §3.3). */
const LIGHT_SEEN = { candle: 0.85, lantern: 1.0, flashlight: 0.60 };
const HOODED = 0.08;

/** Where the palm sits on each thing, in that thing's own space, its clips, and where the elbow lies in camera space. */
const GRIPS = {
  candle: { clips: 'fp_candle', pos: [0.082, 0.030, 0.022], rot: [22, 14, -10], arm: [0.42, -0.62, 0.66] },
  lantern: { clips: 'fp_lantern', pos: [0, 0.284, 0], rot: [0, 0, 90], arm: [0.42, -0.76, 0.50] },
  flashlight: { clips: 'fp_bullseye', pos: BULLSEYE_GRIP.toArray(), rot: [0, -90, 0], arm: [0.30, -0.52, 0.80] },
  gun: { clips: 'fp_revolver', pos: [0, 0, 0], rot: [0, 0, 0], arm: [0.30, -0.58, 0.76] },
};
const gripMatrix = (g) => new THREE.Matrix4().compose(
  new THREE.Vector3(...g.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(g.rot[0] * D, g.rot[1] * D, g.rot[2] * D, 'YXZ')), new THREE.Vector3(1, 1, 1),
);
for (const g of Object.values(GRIPS)) { g.m = gripMatrix(g); g.inv = g.m.clone().invert(); g.arm = new THREE.Vector3(...g.arm).normalize(); }

/** Gun rest poses in camera space: metres and degrees. */
const HIP = { pos: [0.135, -0.165, -0.40], rot: [1.5, 5, -3] };
const AIM_DIST = 0.40;

function el(tag, cls) { const n = document.createElement(tag); if (cls) n.className = cls; return n; }

export function createCombat({ hud, camera, scene, viewmodelScene, physics, materials, sharedUniforms, rig, sound, bag, progress, save, onHealth, revolverModel = null }) {
  const player = { hp: progress.hp > 0 ? Math.min(MAX_HP, progress.hp) : MAX_HP }; // a save made at the last breath starts whole
  const aim = createAim(), recoil = createRecoil(), sway = { yaw: 0, pitch: 0 };
  let held = null, time = 0, wantAim = false, aiming = false, ads = 0, stop = 0, shake = 0;
  let rnd = Math.random;
  /** Filled in by the AI: hit zones for shots, bodies for the shove, and what to do with a hit. */
  const enemies = { zones: () => [], onHit: null, onShove: null, onParry: null };

  // ------------------------------------------------------------------------------------------------- guns
  const reserve = { get: (id) => bag.count(id), take: (id, n) => { const got = bag.takeStack(id, n); save(); return got; } };
  const revolver = (revolverModel && revolverFromModel(revolverModel)) || buildRevolver(materials);
  const flash = buildMuzzleFlash();
  flash.traverse((o) => o.layers.set(1)); // light, not a thing: left out of the viewmodel's masks
  revolver.parts.muzzle.add(flash);
  revolver.root.visible = false;
  viewmodelScene.add(revolver.root);
  const guns = {};
  let flashAt = -1, flashDef = null, turned = 0, turnedTo = 0;

  /** One gun's state, made the first time it is drawn. All three wear the revolver's model until theirs exist. */
  function gunFor(id) {
    return guns[id] ??= createWeapon(WEAPONS[id], reserve, (type, detail) => onGun(WEAPONS[id], type, detail), progress.guns?.[id]);
  }
  const gun = () => (WEAPONS[held] ? guns[held] : null);

  const clip = (name) => `${WEAPONS[held].clips}_${name}`;
  const idleClip = () => clip(aiming ? 'ads_loop' : 'idle');
  const play = (event, opts) => { if (event) sound.play(event, opts); };

  function onGun(def, type, detail) {
    const s = def.sounds;
    switch (type) {
      case 'trigger': rig.right.play(clip('trigger'), { fade: 0.02, restart: true }); turnedTo += Math.PI / 3; break;
      case 'fire': fire(def); break;
      case 'dry':
        play(s.dry); turnedTo += Math.PI / 3;
        rig.right.play(clip('fire_dry'), { fade: 0.02, restart: true, then: idleClip() });
        break;
      case 'open': play(s.open); noise('reload', NOISE.reload, camera.position); rig.right.play(clip('reload_open'), { fade: 0.1, restart: true }); break;
      case 'eject': throwCases(detail.count); break;
      case 'round-start':
        rig.right.play(clip('reload_shell'), { fade: 0.05, restart: true });
        rig.left.play('fp_revolver_feed', { fade: 0, restart: true });
        break;
      case 'round': play(s.round); saveGuns(); break;
      case 'close': play(s.close); rig.right.play(clip('reload_close'), { fade: 0.08, restart: true }); break;
      case 'ready': rig.right.play(idleClip(), { fade: 0.1 }); saveGuns(); break;
      case 'inspect': rig.right.play(clip('inspect'), { fade: 0.12, restart: true, then: idleClip() }); break;
      default:
    }
  }
  function saveGuns() {
    progress.guns = Object.fromEntries(Object.entries(guns).map(([id, g]) => [id, g.save()]));
    save();
  }

  /** The acoustic side of anything loud. The AI listens for this. */
  function noise(kind, radius, pos) {
    emitSound(kind, radius, pos.toArray());
  }

  const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3(), _f = new THREE.Vector3();
  const shots = [];
  function fire(def) {
    _o.copy(camera.position);
    _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    for (let i = 0; i < def.pellets; i++) {
      const spread = (aim.spread + (def.pelletCone ?? 0)) * D * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
      _f.copy(_d).addScaledVector(_r, Math.cos(a) * spread).addScaledVector(_u, Math.sin(a) * spread).normalize();
      const hit = physics.raycastShot(_o, _f, 40, enemies.zones());
      if (hit.kind === 'enemy') {
        enemies.onHit?.({ ...hit, damage: damageAt(def, hit.distance, hit.zone), stagger: hit.zone === 'head' ? def.headStagger : def.stagger, weapon: def.id });
        play('bullet-impact-flesh', { pos: hit.point.toArray() });
        if (hit.zone === 'head' || hit.zone === 'visor') stop = 0.020;
      } else if (hit.kind === 'world') {
        const surface = hit.surface === 'cloth' ? 'wood' : hit.surface;
        mark(hit, surface);
        if (i === 0) play(`bullet-impact-${surface}`, { pos: hit.point.toArray() });
      }
      shots.push({ kind: hit.kind, surface: hit.surface ?? null, zone: hit.zone ?? null, distance: hit.distance, point: hit.point.toArray(), at: time });
    }
    while (shots.length > 32) shots.shift();
    recoil.shot(def, rnd);
    aim.shot(def);
    flashAt = time; flashDef = def.flash;
    flash.userData.reseed();
    play(def.sounds.fire);
    noise('gunshot', def.noise, _o);
    rig.right.play(clip(aiming ? 'fire_ads' : 'fire_hip'), { fade: 0, restart: true, then: idleClip() });
    saveGuns();
  }

  // ------------------------------------------------------------------------------------------------- bullet marks and cases
  const MARKS = 32;
  const marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    uniforms: { uExposure: { value: 1 } },
    vertexShader: 'out vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vUv; out vec4 fragColor;
      void main() {
        float a = atan(vUv.y, vUv.x), r = length(vUv) * (1.0 + 0.10 * sin(a * 5.0) + 0.07 * sin(a * 9.0 + 1.0));
        float hole = 1.0 - smoothstep(0.24, 0.32, r), soot = (1.0 - smoothstep(0.25, 0.95, r)) * 0.55;
        fragColor = vec4(vec3(0.004, 0.003, 0.002), max(hole * 0.96, soot));
      }`,
  }), MARKS);
  marks.count = 0; marks.frustumCulled = false; marks.name = 'bullet_marks';
  scene.add(marks);
  let nextMark = 0;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);
  function mark(hit, surface) {
    if (hit.moving) return; // it would hang in the air when a door or drawer moves away
    const size = surface === 'metal' ? 0.018 : surface === 'wood' ? 0.024 : 0.034;
    _q.setFromUnitVectors(_z, hit.normal);
    _m.compose(_p.copy(hit.point).addScaledVector(hit.normal, 0.0015), _q, _s.setScalar(size * (0.9 + rnd() * 0.3)));
    marks.setMatrixAt(nextMark, _m);
    nextMark = (nextMark + 1) % MARKS;
    marks.count = Math.min(MARKS, marks.count + 1);
    marks.instanceMatrix.needsUpdate = true;
  }

  const cases = Array.from({ length: 6 }, () => {
    const o = new THREE.Mesh(cartridgeGeometry(), materials.antiqueBrass);
    o.visible = false;
    scene.add(o);
    return { o, v: new THREE.Vector3(), w: new THREE.Vector3(), floor: 0, live: false };
  });
  function throwCases(n) {
    revolver.parts.b.updateWorldMatrix(true, false);
    for (let i = 0; i < Math.min(n, cases.length); i++) {
      const c = cases[i];
      c.o.position.setFromMatrixPosition(revolver.parts.b.matrixWorld);
      c.o.position.x += (rnd() - 0.5) * 0.02; c.o.position.z += (rnd() - 0.5) * 0.02;
      _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
      c.v.copy(_r).multiplyScalar(0.25 + rnd() * 0.5).add(_p.set((rnd() - 0.5) * 0.3, 1.1 + rnd() * 0.6, (rnd() - 0.5) * 0.3));
      c.w.set(rnd() * 16 - 8, rnd() * 6 - 3, rnd() * 16 - 8);
      c.floor = (physics.groundHeight(c.o.position.x, camera.position.y - 1.5, c.o.position.z) ?? 0) + 0.0064;
      c.live = c.o.visible = true;
    }
  }
  function updateCases(dt) {
    for (const c of cases) {
      if (!c.live) continue;
      c.v.y -= 9.81 * dt;
      c.o.position.addScaledVector(c.v, dt);
      c.o.rotation.x += c.w.x * dt; c.o.rotation.y += c.w.y * dt; c.o.rotation.z += c.w.z * dt;
      if (c.o.position.y > c.floor) continue;
      c.o.position.y = c.floor;
      if (Math.abs(c.v.y) < 0.35) { c.live = false; c.o.rotation.set(Math.PI / 2, 0, c.o.rotation.z); continue; }
      c.v.set(c.v.x * 0.5, -c.v.y * 0.32, c.v.z * 0.5); c.w.multiplyScalar(0.6);
    }
  }

  // ------------------------------------------------------------------------------------------------- shove and parry
  const shove = createShove((type) => {
    if (type === 'shove-start') {
      gun()?.cancelReload();
      rig.left.play('fp_shove_parry', { fade: 0, restart: true });
      play('shove-whoosh');
    } else if (type === 'shove-hit-test') {
      const landed = enemies.onShove?.({ reach: SHOVE.reach, arc: SHOVE.arc, push: SHOVE.push, damage: SHOVE.damage, stagger: SHOVE.stagger, origin: camera.position, yaw: camera.rotation.y });
      if (landed) { play('shove-hit', { pos: landed.pos }); noise('shove', NOISE.shove, camera.position); rig.left.play('fp_shove_connect', { fade: 0.03, restart: true }); shake = 0.5; }
      return !!landed;
    } else if (type === 'parry') {
      play('parry-clang'); stop = SHOVE.hitstop; shake = 1;
    }
    return false;
  });
  /** `attack`: { from: [x,y,z], enemy }. True when the blow was turned aside. */
  function checkParry(attack = {}) {
    let facing = true;
    if (attack.from) {
      _f.set(0, 0, -1).applyQuaternion(camera.quaternion);
      facing = _f.x * (attack.from[0] - camera.position.x) + _f.z * (attack.from[2] - camera.position.z) > 0;
    }
    if (!shove.checkParry(facing)) return false;
    enemies.onParry?.(attack);
    return true;
  }

  // ------------------------------------------------------------------------------------------------- lantern hood
  const hood = { open: true, k: 1 };
  function toggleShutter(on = !hood.open) {
    if (held !== 'flashlight' || on === hood.open) return false;
    hood.open = on;
    play(on ? 'shutter-open' : 'shutter-close');
    noise('shutter', NOISE.shutter, camera.position);
    return true;
  }
  const hoodEase = () => hood.k * hood.k * (3 - 2 * hood.k);

  // ------------------------------------------------------------------------------------------------- reticle and pips
  const reticle = el('div', 'aim-reticle');
  const lines = [0, 1, 2, 3].map((i) => { const n = el('i'); n.dataset.side = i; reticle.append(n); return n; });
  const pips = el('div', 'aim-pips');
  reticle.setAttribute('aria-hidden', 'true'); pips.setAttribute('aria-hidden', 'true');
  hud.append(reticle, pips);
  let pipKey = '';
  function drawHud() {
    const g = gun(), def = g?.def;
    const on = !!g && ads > 0.35 && g.canAim();
    reticle.classList.toggle('on', on);
    if (on) {
      const px = Math.tan(aim.spread * D) / Math.tan(camera.fov * D * 0.5) * window.innerHeight * 0.5 * camera.zoom;
      const [r, b, l, t] = lines;
      r.style.transform = `translate(${px.toFixed(1)}px, -50%)`; l.style.transform = `translate(${(-px - 14).toFixed(1)}px, -50%)`;
      b.style.transform = `translate(-50%, ${px.toFixed(1)}px)`; t.style.transform = `translate(-50%, ${(-px - 14).toFixed(1)}px)`;
    }
    pips.classList.toggle('on', !!g && (aiming || aim.sinceExit < 2.0));
    const key = g ? `${held}:${g.loaded}` : '';
    if (g && key !== pipKey) {
      pipKey = key;
      pips.replaceChildren(...Array.from({ length: def.capacity }, (_, i) => el('i', i < g.loaded ? 'full' : '')));
    }
  }

  // ------------------------------------------------------------------------------------------------- health
  function setHp(hp) { player.hp = Math.min(MAX_HP, Math.max(0, hp)); progress.hp = player.hp; save(); onHealth?.(player.hp / MAX_HP); }
  function drinkTonic() {
    if (player.hp >= MAX_HP) { bag.toast('You are steady enough already.'); return false; }
    if (!bag.takeStack('laudanum_tonic', 1)) return false;
    setHp(player.hp + TONIC_HP);
    play('player-heal');
    return true;
  }

  // ------------------------------------------------------------------------------------------------- hands
  const wrist = new THREE.Matrix4(), tool = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), scale = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const _pos = new THREE.Vector3(), _rot = new THREE.Quaternion(), _e = new THREE.Euler();
  /** Puts the glove on a held object that is already where it should rest, then lets the clip move both. */
  function carry(kind, object) {
    const g = GRIPS[kind] ?? GRIPS.gun;
    tool.compose(object.position, object.quaternion, one);
    rig.setSocketWorld(rig.right, wrist.multiplyMatrices(tool, g.m), elbow.copy(g.arm).applyQuaternion(camera.quaternion));
    rig.socketWorld(rig.right, wrist).multiply(g.inv).decompose(object.position, object.quaternion, scale);
    object.updateMatrixWorld(true);
  }

  /** Rest pose of the gun for this frame, from the camera and the view springs. Returns the muzzle's position. */
  function poseGun(springs, bobX, bobY) {
    const e = ads * ads * (3 - 2 * ads), h = 1 - e;
    const g = gun();
    const steady = g && !g.canAim() ? 1 : h;
    _pos.set(
      HIP.pos[0] * steady + springs[0] + bobX * (0.25 + 0.75 * h),
      HIP.pos[1] * steady - revolver.sight * (1 - steady) + springs[1] + bobY * (0.25 + 0.75 * h),
      HIP.pos[2] * steady - AIM_DIST * (1 - steady) + springs[2] + recoil.kick,
    );
    _rot.setFromEuler(_e.set(HIP.rot[0] * D * steady + springs[3] + recoil.rise * (0.45 + 0.55 * h), HIP.rot[1] * D * steady + springs[4], HIP.rot[2] * D * steady + springs[5], 'YXZ'));
    const o = revolver.root;
    o.position.copy(_pos).applyQuaternion(camera.quaternion).add(camera.position);
    o.quaternion.copy(camera.quaternion).multiply(_rot);
    const { a, b, hammer, rounds, muzzle } = revolver.parts;
    a.quaternion.copy(rig.right.bones.prop_part_a.quaternion);
    hammer.quaternion.copy(rig.right.bones.prop_hammer.quaternion);
    b.rotation.z = turned;
    if (g) rounds.forEach((r, i) => { r.visible = i < g.loaded + g.spent; });
    carry(held, o);
    muzzle.getWorldPosition(_p);
    rig.setFx(_p, _d.set(0, 0, -1).applyQuaternion(o.quaternion));
    return _p;
  }

  const palmQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0))).premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25, 0.1, 0.15)));
  const leftRest = new THREE.Matrix4(), leftWorld = new THREE.Matrix4();
  function poseLeft() {
    const g = gun();
    const feeding = g?.phase === 'round';
    const show = shove.isBusy() || feeding;
    rig.left.root.visible = show;
    if (!show) return;
    if (shove.isBusy()) {
      // Fingers up, palm to the front, leaning in a little.
      leftRest.compose(_pos.set(-0.05, -0.08, -0.40), palmQ, one);
      leftWorld.multiplyMatrices(camera.matrixWorld, leftRest);
    } else {
      // Beside the open cylinder, thumb and finger at the chambers.
      revolver.parts.b.updateWorldMatrix(true, false);
      _p.setFromMatrixPosition(revolver.parts.b.matrixWorld);
      leftRest.makeRotationFromEuler(_e.set(-0.15, -0.95, 0.35, 'YXZ')).setPosition(0, 0, 0);
      leftWorld.multiplyMatrices(_m.makeRotationFromQuaternion(camera.quaternion), leftRest);
      _f.set(-0.055, 0.005, 0.055).applyQuaternion(camera.quaternion);
      leftWorld.setPosition(_p.add(_f));
    }
    rig.setSocketWorld(rig.left, leftWorld, elbow.set(...(shove.isBusy() ? [-0.35, -0.60, 0.72] : [-0.62, -0.60, 0.50])).normalize().applyQuaternion(camera.quaternion));
    rig.left.root.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------------------------------------- the frame
  const adsDef = () => (held === 'flashlight' ? LANTERN_ADS : WEAPONS[held]?.ads ?? null);

  /** Before the camera is posed. `moving`, `crouching`, `tension`, `jogging` describe the player this frame. */
  function update(dt, { moving, crouching, tension, jogging }) {
    time += dt;
    const g = gun(), def = g?.def;
    if (g) {
      if (jogging) g.cancelReload();
      g.update(dt);
    }
    const next = wantAim && !!adsDef() && (!g || g.canAim());
    if (next !== aiming) {
      aiming = next;
      if (g?.phase === 'idle') rig.right.play(idleClip(), { fade: 0.15 });
    }
    const target = aiming ? 1 : 0;
    const k = target ? adsDef().k : ADS_OUT_K;
    ads += (target - ads) * (1 - Math.exp(-dt * k));
    if (Math.abs(ads - target) < 0.002) ads = target;
    aim.update(dt, def ?? WEAPONS.revolver_webley, { aiming: !!g && target === 1, moving });
    aimSway(time, tension, crouching, sway);
    recoil.update(dt);
    shove.update(dt);
    shake *= Math.exp(-dt * 18);
    turned += (turnedTo - turned) * (1 - Math.exp(-dt * 40));

    hood.k = THREE.MathUtils.clamp(hood.k + (hood.open ? dt : -dt) / HOOD_TIME, 0, 1);

    const f = flashDef ? Math.max(0, 1 - (time - flashAt) / flashDef.decay) : 0;
    const power = f * f;
    sharedUniforms.uMuzzleCol.value.set(1.0, 0.56, 0.20).multiplyScalar(power * (flashDef?.power ?? 0));
    flash.userData.set(Math.sqrt(power));
    updateCases(dt);
    rig.update(dt);
    drawHud();
  }

  /** After the held thing has been placed. */
  function late() {
    poseLeft();
    rig.getFxWorldTransform(sharedUniforms.uMuzzlePos.value, _d);
  }

  function setHeld(kind) {
    held = kind;
    aiming = false; ads = 0;
    recoil.reset();
    if (WEAPONS[kind]) gunFor(kind).cancelReload();
    revolver.root.visible = !!WEAPONS[kind];
    rig.right.root.visible = !!kind;
    if (kind) {
      const c = WEAPONS[kind]?.clips ?? GRIPS[kind].clips;
      rig.right.play(`${c}_draw`, { fade: 0, restart: true, then: `${c}_idle` });
    }
    drawHud();
  }

  return {
    update, late, setHeld, carry, poseGun, toggleShutter, checkParry, enemies, recoil, aim, drinkTonic,
    gunObject: revolver.root,
    isGun: (kind = held) => !!WEAPONS[kind],
    isAimable: () => !!adsDef(),
    /** The aim button. Aiming itself waits until the hands are free (see isAiming). */
    setAiming(on) {
      wantAim = !!on;
      if (wantAim && gun()?.phase === 'inspect') gun().cancelReload();
    },
    isAiming: () => aiming,
    pull: () => !shove.isBusy() && !!gun()?.pull(),
    reload: () => !shove.isBusy() && !!gun()?.reload(),
    shove: () => shove.start(),
    /** Numbers of the current aim, or null. `blend` is how far in it is, 0..1. */
    adsTuning: () => (ads > 0 || aiming ? adsDef() : null),
    adsBlend: () => ads,
    /** What the camera adds on top of the player's own look: pitch, yaw, roll (rad) and fov (degrees). */
    cameraOffset(out, motion) {
      const s = gun() ? ads : ads * 0.35, j = shake * 0.006;
      out.pitch = recoil.pitch * (motion ? 1 : 0.5) + sway.pitch * s + (motion ? Math.sin(time * 97) * j : 0);
      out.yaw = recoil.yaw * (motion ? 1 : 0.5) + sway.yaw * s;
      out.roll = motion ? recoil.roll + Math.sin(time * 83) * j : 0;
      out.fov = motion ? recoil.fov : 0;
      return out;
    },
    /** Hit-stop: the seconds of game time that pass in `dt` seconds of the clock. */
    freeze(dt) { const held_ = Math.min(stop, dt); stop -= held_; return dt - held_; },
    hood: () => ({ open: hood.open, amount: hoodEase(), angle: hoodEase() * SHUTTER_OPEN }),
    getBullseyeGlareState: () => ({
      active: held === 'flashlight' && hood.k > 0.5 && ads > 0.5,
      pos: sharedUniforms.uHandPos.value, dir: sharedUniforms.uHandDir.value, cosOuter: Math.cos(18 * D * 0.5 * 1.5), cosInner: Math.cos(18 * D * 0.5), range: 14,
    }),
    lightVisibility: () => (held === 'flashlight' ? HOODED + (LIGHT_SEEN.flashlight - HOODED) * hoodEase() : LIGHT_SEEN[held] ?? 0),
    hp: () => player.hp, setHp,
    hurt(n) { setHp(player.hp - n); play('player-hurt'); shake = 1; return player.hp; },
    setRandom: (fn) => { rnd = fn ?? Math.random; },
    state: () => ({
      held, aiming, ads, spread: aim.spread, hp: player.hp, hood: { ...hood }, shots: shots.slice(), marks: marks.count,
      shove: { t: shove.t, cooldown: shove.cooldown }, cases: cases.filter((c) => c.o.visible).length,
      gun: gun() && { phase: gun().phase, loaded: gun().loaded, spent: gun().spent, reserve: reserve.get(gun().def.ammo) },
      recoil: { pitch: recoil.pitch, climb: recoil.climb, kick: recoil.kick }, muzzle: sharedUniforms.uMuzzleCol.value.toArray(),
      clip: rig.right.playing(), leftClip: rig.left.root.visible ? rig.left.playing() : null, light: held === 'flashlight' ? hoodEase() : null,
    }),
  };
}
