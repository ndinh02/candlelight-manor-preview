import * as THREE from 'three';
import { ARCHETYPES, HOUSEHOLD, ZONES } from './archetypes.js';
import { createSoundBus } from './soundBus.js';
import { createFlameBatchGeometry, TAPERS } from './waxPlaceholder.js';

/**
 * The household: who is where, what they have noticed, and what they do about it (bible 02 §3).
 * One of seven states each: patrol, investigate, suspicious, chase, attack, staggered, downed.
 * Those far from the player are only a record; at most MAX_ACTIVE think, walk and are drawn.
 */
const MAX_ACTIVE = 4;
const SENSE_DT = 0.1, STEER_DT = 0.05;
const AMBIENT = { zone_a: 0.55, zone_b: 0.48, zone_c: 0.25, zone_d: 0.10, zone_e: 0.48, zone_f: 0.18, zone_g: 0.22, zone_h: 0.34, zone_i: 0.30 }; // how well lit a body is without a light of its own
const SCAN = 8.0, CALM = 5.5, LOSE = 4.0, IMMUNE = 0.6, LISTEN = 4.0;
const TURN = { patrol: 2.2, chase: 4.0 };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** 0..1.25: how much there is to see of someone (bible 02 §3.3 A). `toEnemy` is the cosine between the beam and the watcher. */
export function visibilityOf({ ambient, held, hood, crouching, toEnemy }) {
  let light = 0;
  if (held === 'candle') light = 0.85;
  else if (held === 'lantern') light = 1.0;
  else if (held === 'flashlight') light = hood < 0.5 ? 0.08 : toEnemy > 0.707 ? 0.95 : 0.22;
  return clamp(ambient + light, 0.06, 1.25) * (crouching ? 0.58 : 1);
}

export function createEnemies({ scene, materials, sharedUniforms, assets, physics, nav, portals, sound, combat, progress, save, openDoor, rattleDoor, onHurt, full = false, addShadow, removeShadow, onKill }) {
  const list = [];
  let time = 0, turn = 0, lastSting = -99, tension = 0, darkFor = 0, nextId = 1;
  const player = { x: 0, y: 0, z: 0, eye: 1.6, crouching: false, held: null, room: 'zone_a', out: true };
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), dir = [0, 0];
  const flameBatch = createFlameBatchGeometry(MAX_ACTIVE * TAPERS.length);
  const flameMesh = new THREE.Mesh(flameBatch.geo, materials.warmEmitter);
  flameMesh.name = 'taper-flames';
  flameMesh.userData.everywhere = true;
  flameMesh.frustumCulled = false;
  flameMesh.visible = false;
  scene.add(flameMesh);
  const flamePos = flameBatch.geo.attributes.position.array, flameNrm = flameBatch.geo.attributes.normal.array;
  const dead = () => (progress.household ??= {});

  // --------------------------------------------------------------------------------------------- coming and going
  function spawn(archId, room, x, z, extra = {}) {
    const arch = ARCHETYPES[archId];
    if (!arch) throw new Error(`no such archetype: ${archId}`);
    const yaw = extra.yaw ?? Math.PI;
    const e = {
      id: extra.id ?? `${archId}-${nextId++}`, arch, archId, room, x, z, yaw, home: [x, z], homeRoom: room, homeYaw: yaw,
      route: extra.route ?? [[x, z]], retreat: extra.retreat ?? [x, z], leg: 0,
      hp: arch.hp, stagger: 0, state: 'patrol', t: 0, wait: 1.5, S: 0, V: 0, los: false, lost: 0,
      known: null, goal: null, path: null, pathAge: 9, speed: 0, limp: 0, immune: 0, glare: 0, blinded: false,
      strike: 0, struck: false, hold: 0, rattled: false, stuck: 0, stuckAt: [x, z], tries: 0, voice: 3 + Math.random() * 4, stride: 0, model: null,
      hearing: arch.hearing,
    };
    e.hear = (ev, d) => heard(e, ev, d);
    if (extra.id && dead()[extra.id]) { Object.assign(e, dead()[extra.id], { state: 'downed', t: 99, hp: 0 }); e.settled = true; }
    list.push(e);
    return e;
  }
  /** Puts everyone who is not dead back at their post. */
  function reset() {
    for (const e of list) {
      if (e.state === 'downed') continue;
      Object.assign(e, {
        x: e.home[0], z: e.home[1], room: e.homeRoom, yaw: e.homeYaw, S: 0, V: 0, hp: e.arch.hp, stagger: 0, leg: 0,
        known: null, goal: null, path: null, leg_: null, pathFor: null, hold: 0, speed: 0, want: 0, limp: 0,
        opening: 0, openId: null, rattled: false, waiting: false, tried: false, struck: false, push: null,
        rage: false, blinded: false, glare: 0, immune: 0, lost: 0, wait: 1.5, stuck: 0, stuckAt: [e.home[0], e.home[1]],
        tries: 0, detour: 0, scan: 0, base: undefined, arrived: false, atKnown: false, face: undefined, lastBell: -99,
      });
      enter(e, 'patrol');
    }
    tension = 0;
    darkFor = 0;
    changed = true;
  }
  /** What the last of them leaves behind: no dread, no candle flames and no light from them. */
  function nobody() {
    flameMesh.visible = false;
    flameBatch.geo.setDrawRange(0, 0);
    tension = 0;
    darkFor = 0;
    sharedUniforms.uTaperCol.value.setRGB(0, 0, 0);
  }
  let closed = false; // tests empty the house and keep it empty
  let away = null; // everyone, while the control panel keeps them out of the house
  function setAway(on) {
    if (on === !!away) return;
    if (on) { away = list.splice(0); for (const e of away) sleep(e); nobody(); changed = true; return; }
    list.push(...away);
    away = null;
    reset();
    // Back where they belong, but not in front of the player.
    for (const e of list) {
      if (e.state === 'downed' || (e.room !== player.room && !portals.visible.has(e.room))) continue;
      const at = e.route.find(([x, z]) => { const r = nav.locate(x, z); return r !== player.room && !portals.visible.has(r); });
      if (at) Object.assign(e, { x: at[0], z: at[1], room: nav.locate(...at) });
    }
  }
  /** Everyone who should be in the house by now and is not. */
  function staff() {
    if (closed || away) return;
    for (const h of HOUSEHOLD) {
      if ((h.full && !full) || (h.after && !progress.worldEvents?.[h.after]) || list.some((e) => e.id === h.id)) continue;
      // Nobody appears in the player's room, or in one they can see into.
      const at = h.route.find(([x, z]) => { const r = nav.locate(x, z); return r !== player.room && !portals.visible.has(r); });
      if (h.after && !at) continue;
      const [x, z] = h.after ? at : h.route[0];
      spawn(h.arch, nav.locate(x, z), x, z, h);
    }
  }

  let changed = false;
  function wake(e) {
    if (e.model) return;
    changed = true;
    e.model = e.arch.build(materials, sharedUniforms, assets, { batchFlames: true });
    scene.add(e.model.root);
    if (e.settled) e.model.glow = 0; // it went out long ago
    addShadow(e.model.shadow, () => e.room);
    e.model.play(e.state === 'downed' ? 'down_loop' : 'idle', { fade: 0 });
    place(e);
  }
  function sleep(e) {
    if (!e.model) return;
    removeShadow(e.model.shadow);
    scene.remove(e.model.root);
    e.model.dispose();
    e.model = null;
  }

  // ----------------------------------------------------------------------------------------------------- the states
  function enter(e, state, extra) {
    if (e.state === 'downed') return;
    e.state = state; e.t = 0; e.path = null; e.pathAge = 9;
    Object.assign(e, extra);
  }
  /** `what`: what kind of sound it is; each archetype has its own word for it. */
  const say = (e, what, opts) => sound.play(`${e.arch.sounds}-${e.arch.voice[what]}`, { pos: [e.x, 1.2, e.z], ...opts });

  function investigate(e, pos) {
    e.known = [pos[0], pos[1]];
    if (e.state === 'patrol' || e.state === 'investigate') enter(e, 'investigate', { arrived: false });
    else e.path = null;
  }
  function heard(e, ev, d) {
    if (player.room === 'zone_e' && ev.source === 'player') return; // nothing said by that fire carries
    if (e.blinded && e.state === 'staggered' && e.clip === 'blind_recoil' && ev.radius >= (e.arch.enragedBy ?? Infinity) && ev.source === 'player') { e.rage = true; return; }
    if (['downed', 'staggered', 'attack', 'chase'].includes(e.state) || e.hold > 0) return;
    const room = nav.locate(ev.pos[0], ev.pos[2]);
    if (room !== e.room && nav.findRoomPath(e.room, room).cost === Infinity) { // it cannot go there: it turns its head
      e.face = Math.atan2(ev.pos[0] - e.x, ev.pos[2] - e.z); e.wait = Math.max(e.wait, 2.5);
      return;
    }
    // A shot or a run close by is not a mouse.
    if (ev.radius >= 11 && d < ev.radius * 0.5) e.S = Math.max(e.S, 0.35);
    if (e.state !== 'suspicious' || ev.radius >= 11) investigate(e, [ev.pos[0], ev.pos[2]]);
  }

  function spot(e) {
    enter(e, 'chase', { lost: 0 });
    e.S = 1;
    if (time - lastSting > 12) { lastSting = time; sound.play('sting-spotted'); }
    say(e, 'spot', { pitch: e.archId === 'wax_servant' ? 1.12 : 1, priority: 3 });
  }

  function sense(e, dt) {
    const dx = player.x - e.x, dz = player.z - e.z, d = Math.hypot(dx, dz);
    e.dist = d;
    e.los = false; e.V = 0;
    if (!player.out || player.room === 'zone_e' || d > Math.max(e.arch.sight, 8)) return;
    const facing = (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / (d || 1);
    e.facing = facing;
    const seesThatWay = facing >= Math.cos(e.arch.fov * Math.PI / 360) || d < 0.9;
    _a.set(e.x, e.arch.eye, e.z); _b.set(player.x, player.y + player.eye - 0.25, player.z);
    e.los = physics.hasLineOfSight(_a, _b);
    if (!e.los) return;
    // The lantern in its eyes.
    const beam = combat.getBullseyeGlareState();
    if (e.arch.blind > 0 && beam.active && facing > -0.34) {
      const bx = e.x - beam.pos.x, by = e.arch.eye - beam.pos.y, bz = e.z - beam.pos.z, bl = Math.hypot(bx, by, bz) || 1;
      const glare = smooth(0.90, 0.98, (bx * beam.dir.x + by * beam.dir.y + bz * beam.dir.z) / bl) * (1 - smooth(4.5, 8.0, d));
      e.glare = glare > 0.65 ? e.glare + dt : 0;
      if (e.glare >= 0.32 && !e.blinded && e.immune <= 0 && e.state !== 'staggered') { e.blinded = true; stagger(e, 'blind_recoil', e.arch.blind); return; }
    } else e.glare = 0;
    if (e.glare === 0) e.blinded = false; // it works again once the light has been off its face
    if (!seesThatWay || d > e.arch.sight) return;
    const toEnemy = -(sharedUniforms.uHandDir.value.x * dx + sharedUniforms.uHandDir.value.z * dz) / (d || 1);
    const seen = visibilityOf({ ambient: AMBIENT[player.room] ?? 0.1, held: player.held, hood: combat.hood().amount, crouching: player.crouching, toEnemy });
    e.V = seen * (1 - Math.pow(d / e.arch.sight, 1.4));
    // Closer than arm's length it does not need light.
    if (d < 1.1) e.V = Math.max(e.V, 0.6);
  }

  function think(e, dt) {
    if (e.state === 'staggered' || e.state === 'downed' || e.state === 'attack') return;
    if (player.room === 'zone_e' && (e.state === 'chase' || e.state === 'suspicious' || e.state === 'investigate') && e.hold <= 0 && !e.rattled) {
      // It loses them at the steward's door: it may stand and listen, no more.
      e.S = Math.min(e.S, 0.2);
      e.hold = LISTEN; e.rattled = false;
      enter(e, 'suspicious', { atKnown: false });
      return;
    }
    if (e.V >= 0.20) { e.S = Math.min(1, e.S + dt * (0.45 + 1.85 * e.V) * e.arch.sightGain); e.known = [player.x, player.z]; } else if (e.state !== 'chase') {
      e.S = Math.max(0, e.S - dt * (e.state === 'suspicious' ? (e.atKnown ? 1 / CALM : 0) : 0.18));
    }
    switch (e.state) {
      case 'patrol':
      case 'investigate':
        if (e.V >= 0.25) { enter(e, 'suspicious', { atKnown: false }); say(e, 'alert', { gain: 0.8 }); }
        break;
      case 'suspicious':
        if (e.hold > 0) break;
        if (e.S >= 1) spot(e);
        else if (e.S <= 0) enter(e, 'patrol', { wait: 1 });
        break;
      case 'chase':
        if (e.los) { e.lost = 0; e.known = [player.x, player.z]; } else {
          e.lost += dt;
          if (e.lost > LOSE) { e.S = 0.8; enter(e, 'suspicious', { atKnown: false }); break; }
          if (e.lost < 0.7) e.known = [player.x, player.z]; // it saw which way they went
        }
        if (e.los && e.dist <= e.arch.attack.range && e.facing > 0.82 && player.out) { enter(e, 'attack', { struck: false }); say(e, 'attack', { gain: 0.95, priority: 2 }); }
        break;
      default:
    }
  }

  // ------------------------------------------------------------------------------------------------------- walking
  const DOOR_STOP = 1.5;
  function goalOf(e) {
    if (player.room === 'zone_e' && (e.hold > 0 || e.rattled)) {
      if (e.hold > 0 && e.room === 'zone_d') { const [wx, wz] = nav.midOf(nav.portal('portal_de')); return [wx + DOOR_STOP, wz]; }
      if (e.hold > 0) return null;
      return e.waiting ? null : e.retreat;
    }
    if (e.state === 'chase') return e.known;
    if (e.state === 'suspicious' || e.state === 'investigate') return e.known;
    if (e.state === 'patrol') return e.wait > 0 ? null : e.route[e.leg % e.route.length];
    return null;
  }
  function route(e, goal) {
    const room = nav.locate(goal[0], goal[1]);
    if (room === e.room) return { to: goal, door: null };
    const way = nav.findRoomPath(e.room, room, [e.x, e.z]);
    if (way.cost === Infinity) return null;
    const p = nav.portal(way.portals[0]), [mx, mz] = nav.midOf(p);
    // Beyond the doorway, so that the line goes squarely through it; a shut door is met on this side.
    const next = way.rooms[1], r = portals.rooms.get(next), cx = (r.min[0] + r.max[0]) / 2, cz = (r.min[2] + r.max[2]) / 2;
    const s = p.axis === 'x' ? Math.sign(cx - mx) : Math.sign(cz - mz), off = p.state === 'open' && p.open > 0.6 ? 0.55 : -0.62;
    return { to: p.axis === 'x' ? [mx + s * off, mz] : [mx, mz + s * off], door: p };
  }

  function walk(e, dt) {
    const goal = goalOf(e);
    let want = 0;
    e.goal = goal;
    if (goal && !(e.opening > 0) && !(e.hold > 0 && e.atKnown)) {
      e.pathAge += dt;
      const moved = !e.pathFor || Math.hypot(e.pathFor[0] - goal[0], e.pathFor[1] - goal[1]) > 0.35;
      if (!e.path || (moved && e.pathAge > 0.4) || e.pathAge > 2.5) {
        const leg = route(e, goal);
        e.leg_ = leg;
        e.path = leg && nav.planPath(e.x, e.z, leg.to[0], leg.to[1], e.arch.radius, nav.boxOf(e.room));
        e.pathFor = [...goal]; e.pathAge = 0;
        if (!e.path) arrived(e, false);
      }
      while (e.path?.length && Math.hypot(e.path[0][0] - e.x, e.path[0][1] - e.z) < (e.path.length > 1 ? 0.22 : 0.16)) e.path.shift();
      if (e.path && !e.path.length) {
        const door = e.leg_?.door;
        if (door && !(door.state === 'open' && door.open > 0.6)) {
          if (door.state === 'closed') { e.opening = 1.2; e.face = Math.atan2(nav.midOf(door)[0] - e.x, nav.midOf(door)[1] - e.z); e.openId = door.id; e.model?.play('open_door', { once: true }); }
          e.path = null;
        } else if (!door) arrived(e, true);
        else e.path = null;
      }
      if (e.path?.length) {
        const chase = e.state === 'chase';
        want = chase ? e.arch.chase : e.arch.patrol * (e.state === 'patrol' ? 1 : 1.15);
        if (e.limp > 0) want *= 0.65;
        nav.steer(e.x, e.z, e.path[0][0], e.path[0][1], e.arch.radius, dir);
        // Keep apart.
        for (const o of list) {
          if (o === e || o.state === 'downed' || !o.model) continue;
          const ox = e.x - o.x, oz = e.z - o.z, d = Math.hypot(ox, oz);
          if (d > 1e-3 && d < 1.0) { dir[0] += ox / d * (1 - d); dir[1] += oz / d * (1 - d); }
        }
        if (e.detour > 0) { e.detour -= dt; const s = e.tries % 2 ? 1 : -1, x = dir[0]; dir[0] += -dir[1] * 0.9 * s; dir[1] += x * 0.9 * s; }
        const l = Math.hypot(dir[0], dir[1]) || 1;
        e.face = Math.atan2(dir[0] / l, dir[1] / l);
        if (chase && e.dist < 0.95) want = 0; // near enough: it does not walk through anyone
      }
    }
    // Turning on the spot comes first; the feet follow the shoulders.
    if (e.face !== undefined) {
      const da = angle(e.face - e.yaw), rate = e.state === 'chase' ? TURN.chase : TURN.patrol;
      e.yaw += clamp(da, -rate * dt, rate * dt);
      if (Math.abs(da) > 0.9) want *= 0.15;
    }
    e.want = want;

    // Not getting anywhere?
    e.stuck += dt;
    if (e.stuck > 1.2) {
      const moved = Math.hypot(e.x - e.stuckAt[0], e.z - e.stuckAt[1]);
      if (want > 0.3 && moved < 0.15) {
        e.tries++; e.detour = 0.8; e.path = null;
        if (e.tries > 2) { e.tries = 0; arrived(e, false); }
      } else if (moved > 0.4) e.tries = 0;
      e.stuck = 0; e.stuckAt = [e.x, e.z];
    }
  }

  function arrived(e, ok) {
    e.path = null;
    if (e.rattled) { e.wait = 2; e.leg = 0; if (ok) e.waiting = true; return; }
    if (e.state === 'patrol') { e.leg++; e.wait = 2.5 + Math.random() * 2; }
    else if (e.state === 'investigate') e.arrived = true;
    else if (e.state === 'suspicious') e.atKnown = true;
    else if (e.state === 'chase' && !e.los) e.lost += 0.5;
    if (!ok) { e.pathAge = 0; if (e.state === 'investigate' || e.state === 'suspicious') e.known = [e.x, e.z]; }
  }

  function live(e, dt) {
    e.t += dt;
    e.stagger = Math.max(0, e.stagger - dt * (e.arch.decay ?? 14));
    e.limp = Math.max(0, e.limp - dt);
    e.immune = Math.max(0, e.immune - dt);
    const { attack } = e.arch;
    if (e.opening > 0) {
      e.opening -= dt;
      if (e.opening <= 0) { openDoor(e.openId); e.path = null; e.wait = Math.max(e.wait, 0); }
    }
    switch (e.state) {
      case 'patrol':
        if (e.wait > 0) e.wait -= dt;
        break;
      case 'investigate':
        if (e.arrived) {
          e.scan = (e.scan ?? 0) + dt;
          e.face = (e.base ??= e.yaw) + Math.sin(e.scan * 0.72) * 1.15 + Math.sin(e.scan * 1.44) * 0.12;
          if (e.scan > SCAN) { e.scan = 0; e.base = undefined; enter(e, 'patrol', { wait: 0 }); }
        } else { e.scan = 0; e.base = undefined; }
        break;
      case 'suspicious':
        if (e.hold > 0) {
          // The clock runs once it stands outside the door, or cannot get there.
          if (e.atKnown || e.room !== 'zone_d' || e.t > 14) e.hold -= dt;
          if (e.atKnown) { const [wx, wz] = nav.midOf(nav.portal('portal_de')); e.face = Math.atan2(wx - e.x, wz - e.z); }
          if (e.hold < LISTEN - 1.6 && !e.rattled && !e.tried && e.room === 'zone_d') { e.tried = true; rattleDoor('portal_de'); }
          if (e.hold <= 0) { e.S = 0; e.tried = false; e.rattled = true; enter(e, 'patrol', { wait: 0 }); }
        } else if (e.V >= 0.2) e.face = Math.atan2(player.x - e.x, player.z - e.z);
        break;
      case 'attack':
        if (e.t < attack.windup) e.face = Math.atan2(player.x - e.x, player.z - e.z);
        if (!e.struck && e.t >= attack.windup) {
          e.struck = true;
          strike(e);
        }
        if (e.state === 'attack' && e.t > attack.windup + attack.active + attack.recovery) enter(e, 'chase', { lost: 0 });
        break;
      case 'staggered':
        if (e.rage) { // the report told it exactly where to go
          e.rage = false; e.S = 1; e.immune = IMMUNE;
          e.known = [player.x, player.z];
          e.yaw = Math.atan2(player.x - e.x, player.z - e.z);
          if (e.los && e.dist < e.arch.attack.range * 1.7) enter(e, 'attack', { struck: false }); else enter(e, 'chase', { lost: 0 });
          say(e, 'attack', { gain: 0.95, priority: 2 });
        } else if (e.t > e.down) {
          e.immune = IMMUNE;
          if (e.los) spot(e); else enter(e, 'suspicious', { atKnown: false, S: Math.max(e.S, 0.6) });
        }
        break;
      default:
    }
    // Out of the safe room again: it goes back to its round.
    if (player.room !== 'zone_e' && (e.rattled || e.hold > 0)) { e.rattled = false; e.hold = 0; e.waiting = false; e.tried = false; }

    e.voice -= dt;
    if (e.voice <= 0) { const [a, b] = e.arch.voice.every ?? [7, 7]; e.voice = a + Math.random() * b; say(e, 'idle', { gain: e.state === 'patrol' ? 0.55 : 0.9, rateJitter: 0.06 }); }
  }

  function strike(e) {
    const { attack } = e.arch;
    const d = Math.hypot(player.x - e.x, player.z - e.z);
    const facing = (Math.sin(e.yaw) * (player.x - e.x) + Math.cos(e.yaw) * (player.z - e.z)) / (d || 1);
    if (!player.out || player.room === 'zone_e' || d > attack.range + 0.15 || facing < 0.6) return;
    if (combat.checkParry({ from: [e.x, 1.2, e.z], enemy: e.id })) { stagger(e, 'stagger_head', e.arch.kneel ? 1.3 : 2.6); return; }
    onHurt(attack.damage, e);
  }

  function stagger(e, clip, seconds) {
    if (e.state === 'downed') return;
    enter(e, 'staggered', { down: seconds, clip });
    e.stagger = 0; e.opening = 0; e.hold = 0;
    e.model?.play(clip, { once: true, fade: 0.04 });
    say(e, clip === 'blind_recoil' && e.arch.voice.blind ? 'blind' : 'stagger', { priority: 2 });
  }

  function kill(e) {
    enter(e, 'downed');
    e.hp = 0; e.speed = 0;
    e.model?.play('death', { once: true, fade: 0.08, then: 'down_loop' });
    say(e, 'down');
    if (HOUSEHOLD.some((h) => h.id === e.id)) { dead()[e.id] = { x: e.x, z: e.z, yaw: e.yaw, room: e.room }; save(); }
    onKill?.(e);
  }

  // ------------------------------------------------------------------------------------------------ being hit
  function onHit({ id, zone, damage, stagger: s }) {
    const e = list.find((x) => x.id === id);
    if (!e || e.state === 'downed') return;
    const part = zone.startsWith('arm') ? 'arm' : zone.startsWith('leg') ? 'leg' : zone;
    const [dm, sm] = (e.arch.zones ?? ZONES)[part] ?? ZONES[part];
    e.hp -= damage * dm * (e.state === 'staggered' && e.clip === 'blind_recoil' ? e.arch.blindDamage ?? 1 : 1);
    if (e.arch.kneel && part !== 'arm') sound.play('bullet-impact-metal', { pos: [e.x, 1.5, e.z] });
    if (e.hp <= 0) { kill(e); return; }
    if (part === 'leg') e.limp = 10;
    if (e.immune <= 0 && e.state !== 'staggered') {
      e.stagger += s * sm;
      if (e.arch.kneel) { // only what gets through the armour adds up, and then he goes down on one knee
        if (e.stagger >= e.arch.stagger) { stagger(e, 'kneel_loop', e.arch.kneel); return; }
      } else if (part === 'leg') { stagger(e, 'stagger_leg', 2.4); return; }
      if (!e.arch.kneel && (e.stagger >= e.arch.stagger || (part === 'arm' && e.state === 'attack' && !e.struck))) { stagger(e, 'stagger_head', 1.9); return; }
    }
    e.known = [player.x, player.z]; e.S = 1;
    if (e.state !== 'chase' && e.state !== 'attack' && e.state !== 'staggered') spot(e);
  }

  function onShove({ reach, arc, push, damage, stagger: s, origin, yaw }) {
    let best = null;
    for (const e of list) {
      if (e.state === 'downed' || !e.model) continue;
      const dx = e.x - origin.x, dz = e.z - origin.z, d = Math.hypot(dx, dz);
      if (d > reach + e.arch.radius || (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / (d || 1) < Math.cos(arc * Math.PI / 180)) continue;
      if (!best || d < best.d) best = { e, d, dx: dx / (d || 1), dz: dz / (d || 1) };
    }
    if (!best) return null;
    const { e } = best, far = push * (e.state === 'staggered' ? 1.4 / 0.95 : 1) * (e.arch.kneel ? 0.35 : 1);
    e.push = { x: best.dx, z: best.dz, left: far };
    e.hp -= damage;
    if (e.hp <= 0) kill(e);
    else if (e.immune <= 0 && e.state !== 'staggered') { e.stagger += s; if (e.stagger >= e.arch.stagger) stagger(e, ...(e.arch.kneel ? ['kneel_loop', e.arch.kneel] : ['stagger_head', 1.9])); else if (e.state !== 'chase' && e.state !== 'attack') spot(e); }
    return { pos: [e.x, 1.25, e.z] };
  }

  // ------------------------------------------------------------------------------------------------- hit zones
  const zoneList = [];
  function zones() {
    zoneList.length = 0;
    for (const e of list) {
      if (!e.model || e.state === 'downed') continue;
      e.model.root.updateMatrixWorld(true);
      for (const z of e.model.zones()) zoneList.push({ ...z, id: e.id, enemy: e });
    }
    return zoneList;
  }
  /** Where a ray meets somebody's skin, and the bone under it. */
  const skinRay = new THREE.Raycaster();
  function surface(id, origin, dir) {
    const root = list.find((e) => e.id === id)?.model?.root;
    if (!root) return null;
    skinRay.set(origin, dir);
    let best = null;
    root.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      o.boundingSphere = null; // it is of the pose it was measured in
      const h = skinRay.intersectObject(o, false)[0];
      if (h && (!best || h.distance < best.distance)) best = h;
    });
    if (!best) return null;
    const { skinIndex, skinWeight } = best.object.geometry.attributes, v = best.face.a;
    let k = 0;
    for (let i = 1; i < 4; i++) if (skinWeight.getComponent(v, i) > skinWeight.getComponent(v, k)) k = i;
    return { point: best.point, normal: best.face.normal.clone().transformDirection(best.object.matrixWorld), mesh: best.object, materialIndex: best.face.materialIndex, bone: best.object.skeleton.bones[skinIndex.getComponent(v, k)] };
  }
  Object.assign(combat.enemies, { zones, onHit, onShove, surface });
  const bus = createSoundBus({ nav, ears: () => list.filter((e) => e.model && e.state !== 'downed') });

  // ------------------------------------------------------------------------------------------------------- frame
  function place(e) {
    e.model.root.position.set(e.x, 0, e.z);
    e.model.root.rotation.y = e.yaw;
    e.model.root.userData.rooms = [e.room];
  }
  function motionClip(e) {
    if (e.state === 'staggered' || e.state === 'downed' || e.opening > 0) return;
    const a = e.arch.attack;
    if (e.state === 'attack') { e.model.play(e.t < a.windup ? 'attack_windup' : 'attack_strike', { once: true, fade: 0.08 }); return; }
    if (e.speed > 0.12) e.model.play(e.state === 'chase' ? 'chase' : 'walk', { fade: 0.25, rate: e.speed / (e.state === 'chase' ? e.arch.chase : e.arch.patrol) });
    else e.model.play(e.state === 'investigate' || e.state === 'suspicious' ? 'investigate' : 'idle', { fade: 0.35 });
  }

  function updateFlameBatch(awake) {
    let flames = 0;
    const maxFlames = MAX_ACTIVE * TAPERS.length;
    for (const e of awake) {
      if (!e.model?.writeFlames || !portals.visible.has(e.room) || flames + TAPERS.length > maxFlames) continue;
      flames += e.model.writeFlames(flamePos, flameNrm, flames, time, [e.x, e.z], e.yaw);
    }
    flameMesh.visible = flames > 0;
    flameBatch.geo.setDrawRange(0, flames * flameBatch.iCount);
    if (flames > 0) {
      flameBatch.geo.attributes.position.needsUpdate = true;
      flameBatch.geo.attributes.normal.needsUpdate = true;
    }
  }

  /** `p`: { x, y, z, eye, crouching, held, room, out } with `out` false while a panel is open or the player is not on their feet. */
  function update(dt, p) {
    time += dt;
    Object.assign(player, p);
    if (!list.length) {
      if (flameMesh.visible) { flameMesh.visible = false; flameBatch.geo.setDrawRange(0, 0); }
      return;
    }
    // Who is near enough to matter: within two doorways, or already after the player.
    const near = new Set(portals.around(player.room, 2));
    const awake = list.filter((e) => (e.arch.roams || near.has(e.room)) || e.state === 'chase')
      .sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z)).slice(0, MAX_ACTIVE);
    for (const e of list) if (e.model && !awake.includes(e)) sleep(e);
    for (const e of awake) wake(e);
    if (!awake.length || dt <= 0) { updateFlameBatch(awake); settle(dt, awake); return; }

    turn = (turn + 1) % MAX_ACTIVE;
    awake.forEach((e, i) => {
      if (e.state === 'downed') { e.model.update(dt, time); place(e); return; }
      e.senseIn = (e.senseIn ?? 0) + dt;
      if (e.senseIn >= SENSE_DT && (i === turn || e.senseIn > SENSE_DT * 2)) { sense(e, e.senseIn); think(e, e.senseIn); e.senseIn = 0; }
      live(e, dt);
      e.steerIn = (e.steerIn ?? 0) + dt;
      if (e.steerIn >= STEER_DT) {
        if (e.state !== 'attack' && e.state !== 'staggered') walk(e, e.steerIn);
        else { e.want = 0; if (e.face !== undefined && e.state === 'attack') e.yaw += clamp(angle(e.face - e.yaw), -2.4 * e.steerIn, 2.4 * e.steerIn); }
        e.steerIn = 0;
      }
      // The body, every frame.
      e.speed += ((e.want ?? 0) - e.speed) * (1 - Math.exp(-dt * 6));
      let vx = Math.sin(e.yaw) * e.speed, vz = Math.cos(e.yaw) * e.speed;
      const a = e.arch.attack;
      if (e.state === 'attack' && e.t > (a.lungeFor ? a.windup + a.active - a.lungeFor : a.windup * 0.75) && e.t < a.windup + a.active && Math.hypot(e.x - player.x, e.z - player.z) > 0.95) { vx += Math.sin(e.yaw) * a.lunge; vz += Math.cos(e.yaw) * a.lunge; }
      if (e.push) {
        const step = Math.min(e.push.left, dt * 4.5 * Math.max(0.2, e.push.left));
        vx += e.push.x * step / dt; vz += e.push.z * step / dt;
        e.push.left -= step;
        if (e.push.left < 0.02) e.push = null;
      }
      const [nx, nz] = nav.slide(e.x, e.z, vx * dt, vz * dt, e.arch.radius);
      const room = nav.locate(nx, nz);
      // Whatever pushes it: not through a shut door, and never into the safe room.
      const through = room === e.room || [...portals.portals.values()].some((p) => p.rooms.includes(room) && p.rooms.includes(e.room) && p.open > 0.5);
      let walked = 0;
      if (through && !portals.rooms.get(room)?.safe_room) {
        walked = Math.hypot(nx - e.x, nz - e.z);
        if (room !== e.room) {
          changed = true;
          if (e.arch.roams && portals.muffle(room, player.room) <= 2 && time - (e.lastBell ?? -99) >= 3.5) {
            e.lastBell = time;
            e.voice = Math.max(e.voice, 3.0);
            say(e, 'idle', { gain: 0.95, priority: 2 });
          }
        }
        e.x = nx; e.z = nz; e.room = room;
      }
      const before = Math.floor(e.stride);
      e.stride += walked / (e.state === 'chase' ? 0.62 : e.arch.stepFor ?? 0.48);
      if (Math.floor(e.stride) > before && Math.floor(e.stride) % (e.arch.voice.stepEvery ?? 1) === 0) say(e, 'step', { gain: e.state === 'chase' ? 1 : 0.7, rateJitter: 0.08 });
      motionClip(e);
      e.model.update(dt, time);
      place(e);
    });
    updateFlameBatch(awake);
    settle(dt, awake);
  }

  /** The dread meter (bible 02 §4.3), and the one moving light of the tapers. */
  function settle(dt, awake) {
    const alive = awake.filter((e) => e.state !== 'downed');
    const near = alive.reduce((m, e) => Math.min(m, Math.hypot(e.x - player.x, e.z - player.z)), 99);
    const safe = player.room === 'zone_e';
    darkFor = player.held && !(player.held === 'flashlight' && combat.hood().amount < 0.5) ? 0 : darkFor + dt;
    const hp = combat.hp();
    const shut = alive.every((e) => portals.muffle(e.room, player.room) > 2) ? 0.4 : 1; // behind a shut door it is only a sound
    const raw = safe || !alive.length ? 0 : clamp((near < 14 ? Math.pow(1 - near / 14, 1.8) * 0.65 * shut : 0)
      + (alive.some((e) => e.state === 'chase' || e.state === 'attack') ? 0.55 : alive.some((e) => e.state === 'suspicious') ? 0.25 : 0)
      + (hp < 45 ? (1 - hp / 45) * 0.45 : 0) + Math.min(0.18, darkFor * 0.015), 0, 1);
    tension += (raw - tension) * (1 - Math.exp(-dt * (raw > tension ? 2.8 : safe ? 1.15 : 0.45)));
    if (tension < 0.004) tension = 0;

    const col = sharedUniforms.uTaperCol.value;
    const lit = awake.filter((e) => e.model.glow > 0.01).sort((a, b) => (a.dist ?? 99) - (b.dist ?? 99))[0];
    if (!lit) { col.setRGB(0, 0, 0); return; }
    lit.model.lightAt(sharedUniforms.uTaperPos.value);
    col.setRGB(1.0, 0.50, 0.17).multiplyScalar(0.42 * lit.model.glow);
  }

  /** Keeps the player's body out of theirs: returns the corrected [x, z]. */
  function keepApart(x, z, radius) {
    for (const e of list) {
      if (!e.model || e.state === 'downed') continue;
      const dx = x - e.x, dz = z - e.z, d = Math.hypot(dx, dz), min = radius + e.arch.radius;
      if (d < min && d > 1e-4) { x = e.x + dx / d * min; z = e.z + dz / d * min; }
    }
    return [x, z];
  }

  return {
    /** True once after anyone came into the picture or changed rooms. */
    moved() { const c = changed; changed = false; return c; },
    /** A soft shadow on the floor under each. */
    blobs(set) {
      const near = list.filter((e) => e.model);
      for (let i = 0; i < MAX_ACTIVE; i++) {
        const e = near[i];
        if (!e || !portals.visible.has(e.room)) set(i);
        else if (e.state === 'downed') set(i, e.x + Math.sin(e.yaw) * 0.35, e.z + Math.cos(e.yaw) * 0.35, 0.75, 1.7, e.yaw);
        else set(i, e.x, e.z, 0.66, 0.58, e.yaw);
      }
    },
    spawn, reset, staff, setAway, away: () => !!away, update, keepApart, zones, bus,
    clear() {
      for (const e of list.splice(0)) sleep(e);
      nobody();
      closed = true;
    },
    raw: () => list, // tests and tools only
    tension: () => tension, count: () => list.length, bodies: () => list.map((e) => e.model?.root),
    state: () => list.map((e) => ({
      id: e.id, arch: e.archId, state: e.state, room: e.room, x: e.x, z: e.z, yaw: e.yaw, hp: e.hp, S: e.S, V: e.V, los: e.los, stagger: e.stagger,
      active: !!e.model, speed: e.speed, clip: e.model?.clip() ?? null, known: e.known, hold: e.hold, goal: e.goal, limp: e.limp,
    })),
  };
}
