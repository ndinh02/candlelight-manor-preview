import { emitSound, NOISE } from './ai/soundBus.js';
import * as THREE from 'three';
import { createDecalPool } from './decals.js';
import { matterOf } from './physics.js';
import {
  WEAPONS, LANTERN_ADS, ADS_OUT_K, MAX_HP, TONIC_HP, SHOVE,
  createWeapon, createAim, createRecoil, createShove, createWeaponSpring, aimSway, damageAt, staggerAt, useTonic,
} from './weapons.js';
import { buildWeaponModel, buildMuzzleFlash, buildReloadRound } from './weaponModels.js';
import { createCombatVfx } from './combatVfx.js';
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

export function createCombat({ hud, camera, scene, viewmodelScene, physics, materials, sharedUniforms, rig, sound, bag, progress, save, onHealth, portals = null, revolverModel = null, gunModels = {}, rapier = null }) {
  const player = { hp: progress.hp > 0 ? Math.min(MAX_HP, progress.hp) : MAX_HP }; // a save made at the last breath starts whole
  const aim = createAim(), recoil = createRecoil(), wSpring = createWeaponSpring(), sway = { yaw: 0, pitch: 0 };
  let held = null, time = 0, wantAim = false, aiming = false, ads = 0, stop = 0, shake = 0, hitConfirmUntil = -1, hitConfirmCrit = false;
  let rnd = Math.random;
  let physicsWorld = rapier;
  /** Filled in by the AI: hit zones for shots, bodies for the shove, and what to do with a hit. */
  const enemies = { zones: () => [], onHit: null, onShove: null, onParry: null };

  // ------------------------------------------------------------------------------------------------- guns
  const reserve = { get: (id) => bag.count(id), take: (id, n) => { const got = bag.takeStack(id, n); save(); return got; } };
  const models = {
    revolver_webley: buildWeaponModel('revolver_webley', materials, gunModels.revolver_webley ?? revolverModel),
    coach_gun: buildWeaponModel('coach_gun', materials, gunModels.coach_gun ?? null),
    percussion_pistol: buildWeaponModel('percussion_pistol', materials, gunModels.percussion_pistol ?? null),
  };
  for (const m of Object.values(models)) {
    m.root.visible = false;
    viewmodelScene.add(m.root);
  }
  const reloadRound = buildReloadRound(materials);
  reloadRound.position.set(0.010, 0.004, -0.018);
  reloadRound.traverse((o) => o.layers.set(0));
  rig.left.bones.socket_prop.add(reloadRound);

  const gunModel = (id = held) => models[id] ?? models.revolver_webley;
  const flash = buildMuzzleFlash();
  flash.traverse((o) => o.layers.set(1)); // light, not a thing: left out of the viewmodel's masks
  gunModel('revolver_webley').parts.muzzle.add(flash);
  const vfx = createCombatVfx(scene, {
    onCasingBounce: (pos, speed) => sound.play('casing-clink', { gain: Math.min(1, speed * 0.35), pos }),
    floorY: (x, z) => physics.groundHeight(x, camera.position.y - 1.5, z) ?? 0,
    rapier: () => physicsWorld,
  });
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

  const _mPos = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3(), _f = new THREE.Vector3(), _m = new THREE.Matrix4();
  const ejectOrigin = (out) => {
    const { b, a, barrelGroup } = gunModel().parts;
    const src = b ?? barrelGroup ?? a ?? gunModel().root;
    src.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(src.matrixWorld);
  };

  function onGun(def, type, detail) {
    const s = def.sounds;
    switch (type) {
      case 'trigger':
        rig.right.play(clip('trigger'), { fade: 0.02, restart: true });
        wSpring.impulse([0, -0.003, 0.006], [-0.08, 0, 0.04]); // instant tactile preload at t=0
        turnedTo += Math.PI / 3;
        break;
      case 'fire': fire(def); break;
      case 'dry':
        play(s.dry); turnedTo += Math.PI / 3;
        wSpring.impulse([0, -0.005, 0.008], [-0.14, 0, 0.08]);
        rig.right.play(clip('fire_dry'), { fade: 0.02, restart: true, then: idleClip() });
        break;
      case 'open':
        play(s.open); noise('reload', NOISE.reload, camera.position);
        wSpring.impulse([-0.015, -0.012, 0.012], [0.18, 0.14, 0.22]);
        rig.right.play(clip('reload_open'), { fade: 0.1, restart: true });
        if (def.id === 'percussion_pistol') {
          _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
          vfx.ejectCasing(ejectOrigin(_mPos), _r, 'percussion_pistol');
        }
        break;
      case 'eject': throwCases(detail.count); break;
      case 'round-start':
        reloadRound.userData.setWeapon(def.id);
        rig.right.play(clip('reload_shell'), { fade: 0.05, restart: true });
        rig.left.play('fp_revolver_feed', { fade: 0, restart: true });
        break;
      case 'round':
        play(s.round);
        wSpring.impulse([0.008, 0.008, -0.008], [-0.10, -0.06, -0.08]);
        saveGuns();
        break;
      case 'close':
        play(s.close);
        wSpring.impulse([0.012, 0.018, -0.014], [-0.24, -0.10, -0.16]);
        rig.right.play(clip('reload_close'), { fade: 0.08, restart: true });
        break;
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

  const shots = [];
  function fire(def) {
    _o.copy(camera.position);
    _d.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const activeModel = gunModel(def.id);
    activeModel.parts.muzzle.updateWorldMatrix(true, false);
    _mPos.setFromMatrixPosition(activeModel.parts.muzzle.matrixWorld);
    vfx.triggerMuzzleFlash(_mPos, _d, def.id);
    let pushed = null, pushDist = Infinity, anyEnemyHit = false, anyCrit = false;
    for (let i = 0; i < def.pellets; i++) {
      const spread = (aim.spread + (def.pelletCone ?? 0)) * D * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
      _f.copy(_d).addScaledVector(_r, Math.cos(a) * spread).addScaledVector(_u, Math.sin(a) * spread).normalize();
      const hit = physics.raycastShot(_o, _f, 40, enemies.zones());
      if (hit.kind === 'enemy') {
        anyEnemyHit = true;
        const armored = !!hit.enemy?.arch?.kneel;
        const dmg = damageAt(def, hit.distance, hit.zone, { armored });
        const stg = staggerAt(def, hit.distance, hit.zone, { armored });
        const wasAlive = hit.enemy?.hp > 0;
        enemies.onHit?.({ ...hit, dir: _f.clone(), damage: dmg, stagger: stg, weapon: def.id });
        const crit = hit.zone === 'head' || hit.zone === 'visor' || (wasAlive && hit.enemy?.hp <= 0);
        if (crit) anyCrit = true;
        if (def.knockback && !armored && hit.enemy && hit.distance < 5 && hit.distance < pushDist) {
          pushDist = hit.distance;
          pushed = hit.enemy;
        }
        if (i < 2) wound(hit.id, _f, def); // finding the skin costs a few milliseconds, so not for every pellet
        if (i < 3) {
          const matClass = hit.enemy?.archId === 'vesper_stalker' ? 'vesper' : hit.enemy?.archId === 'wax_servant' ? 'wax_servant' : 'flesh';
          vfx.spawnImpactBurst(hit.point, hit.normal, matClass);
        }
        if (i === 0) play('bullet-impact-flesh', { pos: hit.point.toArray() });
        if (crit) stop = Math.max(stop, def.pellets > 1 ? 0.035 : 0.022);
      } else if (hit.kind === 'world') {
        const surface = hit.surface === 'cloth' ? 'wood' : hit.surface;
        const { ricochet } = mark(hit, _f, def);
        if (i < 4) vfx.spawnImpactBurst(hit.point, hit.normal, matterOf(hit.mesh));
        if (i === 0) play(`bullet-impact-${surface}`, { pos: hit.point.toArray(), pitch: ricochet ? 1.25 : 1 });
        physicsWorld?.applyShotImpulse?.(hit.mesh, hit.point, _f, def.id === 'coach_gun' ? 2.6 : 1.7);
      }
      shots.push({ kind: hit.kind, surface: hit.surface ?? null, zone: hit.zone ?? null, distance: hit.distance, point: hit.point.toArray(), at: time });
    }
    if (anyEnemyHit) {
      hitConfirmUntil = time + 0.14;
      hitConfirmCrit = anyCrit;
    }
    if (pushed) {
      const knock = def.knockback * (1 - pushDist / 5);
      pushed.push = { x: _d.x, z: _d.z, left: Math.max(pushed.push?.left ?? 0, knock) };
    }
    while (shots.length > 32) shots.shift();
    recoil.shot(def, rnd);
    wSpring.impulse(
      [(rnd() * 2 - 1) * 0.012, def.id === 'coach_gun' ? 0.022 : 0.014, def.id === 'coach_gun' ? 0.068 : 0.044],
      [def.id === 'coach_gun' ? 0.44 : 0.30, (rnd() * 2 - 1) * 0.09, (rnd() * 2 - 1) * 0.15],
    );
    aim.shot(def);
    flashAt = time; flashDef = def.flash;
    flash.userData.reseed();
    play(def.sounds.fire);
    noise('gunshot', def.noise, _o);
    rig.right.play(clip(aiming ? 'fire_ads' : 'fire_hip'), { fade: 0, restart: true, then: idleClip() });
    saveGuns();
  }

  // ------------------------------------------------------------------------------------------------- bullet marks and cases
  const decals = createDecalPool({ scene, sharedUniforms });
  const feel = (o, d, far) => physics.raycastWorld(o, d, far)?.distance ?? null;
  /** A hole where the bullet went in. Returns { ricochet, matter }. */
  const mark = (hit, dir, def) => decals.spawnBulletDecal({
    point: hit.point, normal: hit.normal, rayDir: dir, matter: matterOf(hit.mesh), owner: hit.moving ? hit.mesh : null, room: portals?.locate(hit.point.x, hit.point.z) ?? null, probe: feel, scale: def.pellets > 1 ? 0.55 : 1,
  }, rnd);
  /** The same in a body: on the skin the ray meets, carried by the nearest bone. */
  function wound(id, dir, def) {
    const skin = enemies.surface?.(id, _o, dir);
    if (skin) decals.spawnBulletDecal({ point: skin.point, normal: skin.normal, rayDir: dir, matter: matterOf(skin.mesh, skin.materialIndex), owner: skin.bone, round: 0.09, scale: def.pellets > 1 ? 0.55 : 1 }, rnd);
  }

  function throwCases(n) {
    ejectOrigin(_mPos);
    _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const count = Math.min(n, 6);
    for (let i = 0; i < count; i++) {
      vfx.ejectCasing(_mPos, _r, held ?? 'revolver_webley');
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
  let lamp = null; // the light that burns just now: in the hand, or on the belt beside a gun
  const hood = { open: true, k: 1 };
  function toggleShutter(on = !hood.open) {
    if (lamp !== 'flashlight' || on === hood.open) return false;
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
      const hitFlash = time < hitConfirmUntil;
      reticle.style.opacity = hitFlash ? '1' : String(Math.max(0.28, 0.88 - aim.focus * 0.55));
      for (const n of lines) n.style.background = hitFlash ? (hitConfirmCrit ? '#ff6a3c' : '#ffe3ad') : '';
    } else {
      reticle.style.opacity = '';
      for (const n of lines) n.style.background = '';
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
    const res = useTonic(player.hp, bag.count('laudanum_tonic'), { amount: TONIC_HP, max: MAX_HP });
    if (!res.ok) {
      if (res.reason === 'full') bag.toast('You are steady enough already.');
      return false;
    }
    if (!bag.takeStack('laudanum_tonic', 1)) return false;
    setHp(res.hp);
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
    const active = gunModel();
    const steady = g && !g.canAim() ? 1 : h;
    const wp = wSpring.pos;
    const ws = 0.45 + 0.55 * steady; // tighter iron-sight alignment during ADS
    _pos.set(
      HIP.pos[0] * steady + springs[0] * (0.25 + 0.75 * steady) + wp[0] * ws + bobX * (0.18 + 0.82 * h),
      HIP.pos[1] * steady - active.sight * (1 - steady) + springs[1] * (0.25 + 0.75 * steady) + wp[1] * ws + bobY * (0.18 + 0.82 * h),
      HIP.pos[2] * steady - AIM_DIST * (1 - steady) + springs[2] + wp[2] + recoil.kick * 0.65,
    );
    _rot.setFromEuler(_e.set(
      HIP.rot[0] * D * steady + springs[3] * (0.25 + 0.75 * steady) + wp[3] + recoil.rise * (0.35 + 0.65 * h),
      HIP.rot[1] * D * steady + springs[4] * (0.25 + 0.75 * steady) + wp[4],
      HIP.rot[2] * D * steady + springs[5] * (0.25 + 0.75 * steady) + wp[5],
      'YXZ',
    ));
    const o = active.root;
    o.position.copy(_pos).applyQuaternion(camera.quaternion).add(camera.position);
    o.quaternion.copy(camera.quaternion).multiply(_rot);
    const { a, b, hammer, rounds, muzzle } = active.parts;
    if (a) a.quaternion.copy(rig.right.bones.prop_part_a.quaternion);
    if (hammer) hammer.quaternion.copy(rig.right.bones.prop_hammer.quaternion);
    if (b && held === 'revolver_webley') b.rotation.z = turned;
    if (g && rounds?.length) rounds.forEach((r, i) => { r.visible = i < g.loaded + g.spent; });
    carry(held, o);
    muzzle.getWorldPosition(_p);
    rig.setFx(_p, _d.set(0, 0, -1).applyQuaternion(o.quaternion));
    return _p;
  }

  const palmQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0))).premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25, 0.1, 0.15)));
  const SUPPORT_CONTACTS = {
    coach_gun: {
      point: new THREE.Vector3(0.0, -0.022, -0.225),
      normal: new THREE.Vector3(0.0, -1.0, 0.0),
      orientation: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, 0.12, -1.35, 'YXZ')),
      pole: new THREE.Vector3(-0.72, -0.62, 0.32),
      anchor: new THREE.Vector3(-0.085, -0.085, -0.23), // puts sleeve_upper ~0.24 m from forend (inside 0.302 m reach)
    },
    revolver_webley: {
      point: new THREE.Vector3(-0.012, -0.048, 0.022),
      normal: new THREE.Vector3(-0.20, -0.98, 0.0),
      orientation: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.32, 0.25, -1.48, 'YXZ')),
      pole: new THREE.Vector3(-0.68, -0.65, 0.35),
      anchor: new THREE.Vector3(-0.085, -0.10, 0.01),
    },
  };
  const leftRest = new THREE.Matrix4(), leftWorld = new THREE.Matrix4();
  function poseLeft() {
    const g = gun();
    const feeding = g?.phase === 'round';
    const coachSupport = held === 'coach_gun' && !!g && !shove.isBusy() && !feeding && g.phase === 'idle';
    const revAds = held === 'revolver_webley' && !!g && !shove.isBusy() && !feeding && g.phase === 'idle' && ads > 0.15;
    const supporting = coachSupport || revAds;
    const show = shove.isBusy() || feeding || supporting;
    rig.left.root.visible = show;
    reloadRound.visible = feeding;
    rig.restoreContacts?.(rig.left);
    if (!show) return;
    if (shove.isBusy()) {
      // Fingers up, palm to the front, leaning in a little.
      leftRest.compose(_pos.set(-0.05, -0.08, -0.40), palmQ, one);
      leftWorld.multiplyMatrices(camera.matrixWorld, leftRest);
      rig.setSocketWorld(rig.left, leftWorld, elbow.set(-0.35, -0.60, 0.72).normalize().applyQuaternion(camera.quaternion));
    } else if (feeding) {
      // Align left hand and pinched cartridge straight into the open cylinder / breech.
      reloadRound.userData.setWeapon(held);
      const { b, barrelGroup, a } = gunModel().parts;
      const src = b ?? barrelGroup ?? a ?? gunModel().root;
      src.updateWorldMatrix(true, false);
      _p.setFromMatrixPosition(src.matrixWorld);
      leftRest.makeRotationFromEuler(_e.set(-0.18, -0.82, 0.28, 'YXZ')).setPosition(0, 0, 0);
      leftWorld.multiplyMatrices(_m.makeRotationFromQuaternion(camera.quaternion), leftRest);
      _f.set(-0.042, 0.008, 0.042).applyQuaternion(camera.quaternion);
      leftWorld.setPosition(_p.add(_f));
      rig.setSocketWorld(rig.left, leftWorld, elbow.set(-0.60, -0.58, 0.54).normalize().applyQuaternion(camera.quaternion));
    } else {
      // Two-handed support grip locked to weapon forend/grip via threejs-skills/contact two-bone arm IK.
      const cfg = SUPPORT_CONTACTS[held];
      const wRoot = gunModel().root;
      wRoot.updateMatrixWorld(true);
      rig.left.play('fp_bullseye_idle', { fade: 0.14 });
      rig.left.root.position.copy(cfg.anchor).applyQuaternion(camera.quaternion).add(wRoot.position);
      rig.left.root.quaternion.copy(camera.quaternion);
      rig.left.root.scale.set(1, 1, 1);
      const weight = coachSupport ? 1.0 : Math.min(1, (ads - 0.15) / 0.85);
      rig.applyContact?.(rig.left, `${held}_support`, wRoot, cfg, weight);
    }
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
      if (g) wSpring.adsKick(aiming);
      if (g?.phase === 'idle') rig.right.play(idleClip(), { fade: 0.15 });
    }
    const target = aiming ? 1 : 0;
    const k = target ? adsDef().k : ADS_OUT_K;
    ads += (target - ads) * (1 - Math.exp(-dt * k));
    if (Math.abs(ads - target) < 0.002) ads = target;
    aim.update(dt, def ?? WEAPONS.revolver_webley, { aiming: !!g && target === 1, moving });
    aimSway(time, tension, crouching, sway);
    recoil.update(dt);
    wSpring.update(dt);
    shove.update(dt);
    shake *= Math.exp(-dt * 18);
    turned += (turnedTo - turned) * (1 - Math.exp(-dt * 40));

    hood.k = THREE.MathUtils.clamp(hood.k + (hood.open ? dt : -dt) / HOOD_TIME, 0, 1);

    vfx.update(dt, camera);
    const f = flashDef ? Math.max(0, 1 - (time - flashAt) / flashDef.decay) : 0;
    const power = f * f;
    const vfxFlash = vfx.getFlashLight();
    const peak = Math.max(power * (flashDef?.power ?? 0), vfxFlash.intensity);
    sharedUniforms.uMuzzleCol.value.set(1.0, 0.56, 0.20).multiplyScalar(peak);
    // combatVfx provides the primary 2600K starburst; keep the viewmodel core subtle so the glove never washes out.
    flash.userData.set(Math.sqrt(power) * 0.28);
    decals.update(dt);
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
    wSpring.reset();
    reloadRound.visible = false;
    if (WEAPONS[kind]) gunFor(kind).cancelReload();
    for (const [id, m] of Object.entries(models)) m.root.visible = id === kind;
    if (WEAPONS[kind]) gunModel(kind).parts.muzzle.add(flash);
    rig.right.root.visible = !!kind;
    if (kind) {
      const c = WEAPONS[kind]?.clips ?? GRIPS[kind].clips;
      rig.right.play(`${c}_draw`, { fade: 0, restart: true, then: `${c}_idle` });
    }
    drawHud();
  }

  return {
    setLamp(kind) { lamp = kind; },
    setRapier(r) { physicsWorld = r; },
    lookSway(dx, dy) { if (WEAPONS[held]) wSpring.lookSway(dx, dy); },
    update, late, setHeld, carry, poseGun, toggleShutter, checkParry, enemies, recoil, aim, drinkTonic, vfx, wSpring,
    get gunObject() { return gunModel().root; },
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
    shove: () => {
      const ok = shove.start();
      if (ok && WEAPONS[held]) wSpring.impulse([0.012, -0.01, 0.015], [0.06, -0.08, -0.10]);
      return ok;
    },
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
    lightVisibility: () => (lamp === 'flashlight' ? HOODED + (LIGHT_SEEN.flashlight - HOODED) * hoodEase() : LIGHT_SEEN[lamp] ?? 0),
    decals,
    hp: () => player.hp, setHp,
    hurt(n) { setHp(player.hp - n); play('player-hurt'); shake = 1; return player.hp; },
    setRandom: (fn) => { rnd = fn ?? Math.random; },
    state: () => ({
      held, aiming, ads, spread: aim.spread, hp: player.hp, hood: { ...hood }, shots: shots.slice(), marks: decals.getStats().active,
      shove: { t: shove.t, cooldown: shove.cooldown }, cases: vfx.getStats().casings, vfx: vfx.getStats(),
      gun: gun() && { phase: gun().phase, loaded: gun().loaded, spent: gun().spent, reserve: reserve.get(gun().def.ammo) },
      recoil: { pitch: recoil.pitch, climb: recoil.climb, kick: recoil.kick }, muzzle: sharedUniforms.uMuzzleCol.value.toArray(),
      clip: rig.right.playing(), leftClip: rig.left.root.visible ? rig.left.playing() : null, light: lamp === 'flashlight' ? hoodEase() : null,
      reloadRoundVisible: reloadRound.visible, hitConfirm: time < hitConfirmUntil, wSpring: Array.from(wSpring.pos),
      contact: rig.contactMetrics?.() ?? null,
    }),
    contactMetrics: () => rig.contactMetrics?.() ?? { right: null, left: null },
  };
}
