/**
 * Weapon numbers and rules (bible 02 §2.2–2.4). No three.js and no DOM here, so tools/test_weapons.mjs can run it all.
 * combat.js feeds in time and input, and turns the events that come back into sound, light, decals and animation.
 */

const deg = Math.PI / 180;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export const WEAPONS = {
  revolver_webley: {
    id: 'revolver_webley', name: 'Webley revolver', ammo: 'ammo_revolver_455', capacity: 6,
    damage: 38, headMult: 2.6, stagger: 42, headStagger: 95, falloff: { near: 10, far: 22, at: 0.55 }, pellets: 1,
    triggerDelay: 0.08, cadence: 0.58, noise: 24,
    reload: { open: 0.75, round: 0.52, close: 0.55, perBeat: 1 },
    ads: { fov: 41, k: 13, sens: 0.62, bob: 0.22, lag: 0.35, speed: 0.55 },
    spread: { start: 2.6, min: 0.35, settle: 0.85, move: 1.9, bloom: 2.8, decay: 2.4 },
    recoil: { pitch: 4.6, yaw: 1.1, roll: 1.4, kick: 0.065, rise: 16, k: 7.5, fov: 1.8 },
    flash: { power: 16, decay: 0.065 },
    sounds: { equip: 'equip-revolver', fire: 'revolver-fire', dry: 'revolver-dry', open: 'revolver-open', round: 'revolver-shell', close: 'revolver-close' },
    clips: 'fp_revolver',
  },
  coach_gun: {
    id: 'coach_gun', name: 'Coach gun', ammo: 'ammo_shells_12g', capacity: 2,
    damage: 14, headMult: 1.6, stagger: 135, staggerFar: 70, headStagger: 135, knockback: 0.85,
    falloff: { near: 4.5, far: 10, at: 0.35 }, pellets: 7, pelletCone: 2.4,
    triggerDelay: 0.03, cadence: 0.38, noise: 34,
    reload: { open: 1.05, round: 0.68, close: 0.49, perBeat: 1 },
    ads: { fov: 44, k: 10, sens: 0.68, bob: 0.28, lag: 0.40, speed: 0.52 },
    spread: { start: 3.4, min: 0.9, settle: 0.7, move: 1.6, bloom: 3.4, decay: 2.6 },
    recoil: { pitch: 7.8, yaw: 2.0, roll: 2.8, kick: 0.115, rise: 24, k: 5.8, fov: 3.2 },
    flash: { power: 28, decay: 0.095 },
    sounds: { equip: 'equip-coach_gun', fire: 'coach-fire', dry: 'revolver-dry', open: 'coach-break', round: 'coach-shell', close: 'coach-snap' },
    clips: 'fp_coach',
  },
  percussion_pistol: {
    id: 'percussion_pistol', name: 'Percussion pistol', ammo: 'ammo_percussion_ball', capacity: 1,
    damage: 110, headMult: 2.8, armorMult: 2.0, stagger: 120, headStagger: 160, armorStaggerMult: 1.5,
    falloff: { near: 14, far: 25, at: 0.60 }, pellets: 1,
    triggerDelay: 0.11, cadence: 0.80, noise: 26,
    reload: { open: 1.3, round: 2.2, close: 0.7, perBeat: 1 },
    ads: { fov: 40, k: 11, sens: 0.60, bob: 0.22, lag: 0.35, speed: 0.50 },
    spread: { start: 2.8, min: 0.45, settle: 1.0, move: 2.0, bloom: 3.0, decay: 2.2 },
    recoil: { pitch: 6.2, yaw: 1.6, roll: 2.1, kick: 0.090, rise: 21, k: 6.4, fov: 2.4 },
    flash: { power: 22, decay: 0.095, smoke: 1.8 },
    sounds: { equip: 'equip-percussion', fire: 'percussion-fire', dry: 'revolver-dry', open: 'percussion-reload', round: null, close: null },
    clips: 'fp_percussion',
  },
};

export const LANTERN_ADS = { fov: 46, k: 12, sens: 0.78, bob: 0.35, lag: 0.45, speed: 0.70 };
export const ADS_OUT_K = 11;

/** Carry limits. The ammo ids are item ids, so one bag slot holds the lot. */
export const STACKS = {
  ammo_revolver_455: { max: 24, pickup: 4 },
  ammo_shells_12g: { max: 8, pickup: 2 },
  ammo_percussion_ball: { max: 6, pickup: 1 },
  laudanum_tonic: { max: 3, pickup: 1 },
  lamp_oil_flask: { max: 3, pickup: 1 },
};
export const TONIC_HP = 55;
export const MAX_HP = 100;

/** Damage of one hit at `dist` metres. */
export function damageAt(def, dist, zone = 'torso', { armored = false } = {}) {
  const { near, far, at } = def.falloff;
  const k = 1 - (1 - at) * clamp((dist - near) / (far - near), 0, 1);
  return def.damage * k * (zone === 'head' ? def.headMult : 1) * (armored ? (def.armorMult ?? 1) : 1);
}

/** Stagger of one pellet/round hit at `dist` metres (split across pellets for buckshot). */
export function staggerAt(def, dist, zone = 'torso', { armored = false } = {}) {
  const head = zone === 'head' || zone === 'visor';
  let base = head ? def.headStagger : def.stagger;
  if (def.staggerFar !== undefined) {
    if (dist >= 4 && dist < 7) base = def.staggerFar;
    else if (dist >= 7) base = def.staggerFar * clamp(1 - (dist - 7) / Math.max(1, def.falloff.far - 7), 0.25, 1);
  }
  return (base / (def.pellets ?? 1)) * (armored ? (def.armorStaggerMult ?? 1) : 1);
}

/** Pure laudanum tonic consumption rule: clamps HP to `max` and refuses to waste a bottle at full HP. */
export function useTonic(hp, count, { amount = TONIC_HP, max = MAX_HP } = {}) {
  if (hp >= max) return { ok: false, hp: max, count, healed: 0, reason: 'full' };
  if (count <= 0) return { ok: false, hp, count: 0, healed: 0, reason: 'empty' };
  const next = Math.min(max, hp + amount);
  return { ok: true, hp: next, count: count - 1, healed: next - hp, reason: null };
}

/**
 * One firearm's state. `reserve` is { get(id), take(id, n) }. Events are pushed to `emit(type, detail)`:
 * trigger, fire, dry, open, eject, round, close, ready, inspect, cancel.
 */
export function createWeapon(def, reserve, emit, saved = {}) {
  const w = {
    def,
    loaded: clamp(Math.floor(saved.loaded ?? def.capacity), 0, def.capacity),
    spent: 0,          // fired cases still in the chambers
    phase: 'idle',     // idle | trigger | cycle | open | round | close | inspect
    t: 0,              // seconds into the phase
    roundsIn: 0,       // rounds thumbed in during this reload
  };
  const set = (phase) => { w.phase = phase; w.t = 0; };
  const missing = () => def.capacity - w.loaded;
  const canFeed = () => missing() > 0 && reserve.get(def.ammo) > 0;
  const length = () => ({ trigger: def.triggerDelay, cycle: def.cadence - def.triggerDelay, inspect: 1.8, ...def.reload })[w.phase];

  w.isReloading = () => w.phase === 'open' || w.phase === 'round' || w.phase === 'close';
  w.canAim = () => !w.isReloading() && w.phase !== 'inspect';

  w.pull = () => {
    if (w.phase === 'inspect') set('idle');
    if (w.phase !== 'idle') return false;
    if (w.loaded === 0) { emit('dry'); w.phase = 'cycle'; w.t = def.triggerDelay; return false; }
    set('trigger');
    emit('trigger');
    return true;
  };

  /** R. Full: turn the gun over and look at the rims. Otherwise break it open, if there is anything to load. */
  w.reload = () => {
    if (w.phase !== 'idle') return false;
    if (missing() === 0) { set('inspect'); emit('inspect'); return true; }
    if (!canFeed()) { set('inspect'); emit('inspect'); return false; }
    w.roundsIn = 0;
    set('open');
    emit('open');
    return true;
  };

  /** Jog or shove. A round that is not home yet goes back to the pocket; the ones already in stay in. */
  w.cancelReload = () => {
    if (w.phase === 'inspect') { set('idle'); return true; }
    if (w.phase !== 'open' && w.phase !== 'round') return false;
    set('close');
    emit('cancel');
    emit('close');
    return true;
  };

  w.update = (dt) => {
    if (w.phase === 'idle') return;
    w.t += dt;
    while (w.phase !== 'idle' && w.t >= length()) {
      const over = w.t - length();
      switch (w.phase) {
        case 'trigger':
          w.loaded--; w.spent++;
          set('cycle');
          emit('fire');
          break;
        case 'open':
          if (w.spent) emit('eject', { count: w.spent });
          w.spent = 0;
          set('round');
          emit('round-start');
          break;
        case 'round':
          w.loaded += reserve.take(def.ammo, def.reload.perBeat);
          w.roundsIn++;
          emit('round', { loaded: w.loaded });
          if (canFeed()) { set('round'); emit('round-start'); } else { set('close'); emit('close'); }
          break;
        case 'close':
          set('idle');
          emit('ready');
          break;
        default:
          set('idle');
      }
      w.t = over;
    }
    if (w.phase === 'idle') w.t = 0;
  };
  w.save = () => ({ loaded: w.loaded });
  return w;
}

/** How settled the aim is. `spread` is the reticle's radius in degrees. */
export function createAim() {
  const a = { focus: 0, bloom: 0, move: 0, spread: 2.6, sinceExit: 99 };
  a.update = (dt, def, { aiming, moving }) => {
    const s = def.spread;
    a.sinceExit = aiming ? 0 : a.sinceExit + dt;
    a.focus = aiming ? (moving ? Math.max(0, a.focus - dt * 0.8) : Math.min(1, a.focus + dt / s.settle)) : 0;
    a.bloom = Math.max(0, a.bloom - s.decay * dt);
    a.move += ((moving ? s.move : 0) - a.move) * (1 - Math.exp(-dt * 10));
    const f = 1 - (1 - a.focus) * (1 - a.focus);
    a.spread = s.start + (s.min - s.start) * f + a.move + a.bloom;
  };
  a.shot = (def) => { a.bloom = Math.min(def.spread.bloom * 1.6, a.bloom + def.spread.bloom); };
  return a;
}

/** Slow figure-of-eight drift of the aim, in radians. */
export function aimSway(t, tension, crouching, out = { yaw: 0, pitch: 0 }) {
  const A = (0.0022 + 0.0045 * tension) * (crouching ? 0.55 : 1);
  out.yaw = Math.sin(t * 1.15) * A;
  out.pitch = Math.sin(t * 2.30) * 0.55 * A;
  return out;
}

export const ATTACK = 0.045;      // s, muzzle climb to its peak
export const CLIMB_KEPT = 0.45;   // of the kick stays until it is countered or the shooting stops
const CLIMB_HOLD = 0.6;           // s without a shot
const CLIMB_MAX = 14 * deg;

/** Camera and gun kick. Radians and metres. */
export function createRecoil() {
  const r = { pitch: 0, yaw: 0, roll: 0, kick: 0, rise: 0, fov: 0, climb: 0 };
  let since = 99, def = null, from = null, peak = null;
  const zero = () => ({ pitch: 0, yaw: 0, roll: 0, kick: 0, rise: 0 });
  r.shot = (d, rnd = Math.random) => {
    def = d.recoil;
    from = { pitch: r.pitch - r.climb, yaw: r.yaw, roll: r.roll, kick: r.kick, rise: r.rise };
    peak = {
      pitch: from.pitch + def.pitch * deg * (1 - CLIMB_KEPT),
      yaw: (rnd() * 2 - 1) * def.yaw * deg,
      roll: (rnd() * 2 - 1) * def.roll * deg,
      kick: def.kick, rise: def.rise * deg,
    };
    r.climbTarget = Math.min(CLIMB_MAX, r.climb + def.pitch * deg * CLIMB_KEPT);
    r.climbFrom = r.climb;
    r.fov = def.fov;
    since = 0;
  };
  /** Pulling the mouse down eats the climb first. Takes a pitch change, returns what is left of it. */
  r.counter = (dPitch) => {
    if (dPitch >= 0 || r.climb <= 0) return dPitch;
    const eaten = Math.min(r.climb, -dPitch);
    r.climb -= eaten; r.pitch -= eaten;
    if (since < ATTACK) { r.climbTarget = Math.max(0, r.climbTarget - eaten); r.climbFrom = Math.max(0, r.climbFrom - eaten); }
    return dPitch + eaten;
  };
  r.update = (dt) => {
    if (!def) return;
    since += dt;
    let v;
    if (since < ATTACK) {
      const u = 1 - (1 - since / ATTACK) ** 3;
      v = zero();
      for (const k in v) v[k] = from[k] + (peak[k] - from[k]) * u;
      r.climb = r.climbFrom + (r.climbTarget - r.climbFrom) * u;
    } else {
      const e = Math.exp(-def.k * (since - ATTACK));
      v = zero();
      for (const k in v) v[k] = peak[k] * e;
      if (since - dt < ATTACK) r.climb = r.climbTarget;
      if (since > CLIMB_HOLD) r.climb *= Math.exp(-dt * def.k * 0.5);
    }
    r.pitch = v.pitch + r.climb;
    r.yaw = v.yaw; r.roll = v.roll; r.kick = v.kick; r.rise = v.rise;
    r.fov *= Math.exp(-dt * 14);
  };
  r.reset = () => { def = null; Object.assign(r, zero(), { fov: 0, climb: 0 }); };
  return r;
}

export const SHOVE = { windup: 0.14, active: 0.12, recovery: 0.39, reach: 1.35, arc: 38, push: 0.95, damage: 8, stagger: 45, whiff: 0.90, parry: 0.24, hitstop: 0.045 };
const SHOVE_TIME = SHOVE.windup + SHOVE.active + SHOVE.recovery;

/** The left palm. One key: early it parries, late it shoves. */
export function createShove(emit) {
  const s = { t: -1, cooldown: 0, landed: false };
  s.isBusy = () => s.t >= 0;
  s.start = () => {
    if (s.t >= 0 || s.cooldown > 0) return false;
    s.t = 0; s.landed = false; s.struck = false;
    emit('shove-start');
    return true;
  };
  s.update = (dt) => {
    s.cooldown = Math.max(0, s.cooldown - dt);
    if (s.t < 0) return;
    s.t += dt;
    if (!s.struck && s.t >= SHOVE.windup) { s.struck = true; s.landed = !!emit('shove-hit-test') || s.landed; }
    if (s.t >= SHOVE_TIME) {
      s.t = -1;
      if (!s.landed) s.cooldown = SHOVE.whiff;
    }
  };
  /** An enemy's blow lands now. `facing` is false when it comes from behind. */
  s.checkParry = (facing = true) => {
    if (s.t < 0 || s.t > SHOVE.parry || !facing) return false;
    s.landed = true;
    emit('parry');
    return true;
  };
  return s;
}

/**
 * Pure-JS 6-DOF damped second-order weapon spring solver: [x, y, z, rx, ry, rz].
 * Decouples tactile gun kick, trigger preload, ADS snap, reload jolts, and look inertia
 * from camera recoil so iron sights stay crisp and responsive.
 */
export function createWeaponSpring({ stiffness = [190, 210, 170, 220, 190, 180], damping = [21, 22, 19, 22, 20, 19] } = {}) {
  const pos = new Float64Array(6); // x, y, z (m), rx, ry, rz (rad)
  const vel = new Float64Array(6);
  const s = { pos, vel };

  s.impulse = (dp = null, dr = null) => {
    if (dp) { vel[0] += dp[0] ?? 0; vel[1] += dp[1] ?? 0; vel[2] += dp[2] ?? 0; }
    if (dr) { vel[3] += dr[0] ?? 0; vel[4] += dr[1] ?? 0; vel[5] += dr[2] ?? 0; }
  };
  s.adsKick = (entering) => {
    s.impulse(
      [entering ? -0.008 : 0.006, entering ? 0.012 : -0.010, entering ? -0.018 : 0.012],
      [entering ? 0.04 : -0.03, entering ? -0.03 : 0.02, entering ? -0.10 : 0.08],
    );
  };
  s.lookSway = (dx, dy) => {
    vel[0] = clamp(vel[0] - dx * 0.00055, -0.35, 0.35);
    vel[1] = clamp(vel[1] + dy * 0.00055, -0.35, 0.35);
    vel[4] = clamp(vel[4] - dx * 0.0014, -1.2, 1.2);
    vel[5] = clamp(vel[5] + dx * 0.0018, -1.6, 1.6);
    vel[3] = clamp(vel[3] + dy * 0.0010, -1.0, 1.0);
  };
  s.update = (dt) => {
    const h = Math.min(0.05, Math.max(0, dt));
    if (h <= 0) return pos;
    const steps = h > 0.02 ? 2 : 1;
    const sub = h / steps;
    for (let k = 0; k < steps; k++) {
      for (let i = 0; i < 6; i++) {
        const acc = -stiffness[i] * pos[i] - damping[i] * vel[i];
        vel[i] += acc * sub;
        pos[i] += vel[i] * sub;
      }
    }
    // Clamp extreme excursions under unusually long frame steps.
    for (let i = 0; i < 3; i++) pos[i] = clamp(pos[i], -0.08, 0.08);
    for (let i = 3; i < 6; i++) pos[i] = clamp(pos[i], -0.55, 0.55);
    return pos;
  };
  s.reset = () => { pos.fill(0); vel.fill(0); };
  return s;
}

