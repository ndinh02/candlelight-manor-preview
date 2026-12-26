import * as THREE from 'three';
import { CLUE, EVENT, ITEM } from './puzzleConfig.js';

/**
 * Things the house does on its own, each once per playthrough. The player keeps full control throughout.
 *   events.trigger(id)  plays one now, whatever has been saved     events.reset(id)  forgets it and stops it
 * Which ones have happened is kept in progress.worldEvents. A `manor:worldEvent` window event announces each start.
 */
export const EVENTS = {
  EVT_CHAIN_GROAN: { seconds: 2.4 },        // hall: the chain sways, the crown shifts, lime dust falls
  EVT_HEARTH_FLARE: { seconds: 4.0 },       // study: the fire surges, then all but dies
  EVT_DOOR_FOOTSTEPS: { seconds: 4.2 },     // hall: someone on the other side of the west door
  EVT_PORTRAIT_WHISPER: { seconds: 3.0 },   // parlour: a draught where there is none
  EVT_MOONLIGHT_THRESHOLD: { seconds: Infinity }, // Wing 3's glasshouse door. Never fires by itself in Wing 1.
  EVT_WINCH_TOLL: { seconds: 17 },          // rotunda: the great clock counts to eleven and stops, as it always has
  EVT_MIDNIGHT_UNBIND: { seconds: 15 },     // reliquary: it goes on to twelve, and every flame in the house bows
};

export const WEST_DOOR = { x: -3.8, z: -9.2, near: 2.2 };
const STEP_GAP = 0.78, STEP_FIRST = 0.85;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

/** The fire's level over the flare: up to 1.65 for 0.6 s, down to 0.32 for 1.4 s, back over 2 s. */
export function flareLevel(t) {
  if (t < 0.6) return mix(1, 1.65, smooth(0, 0.18, t));
  if (t < 2.0) return mix(1.65, 0.32, smooth(0.6, 0.95, t));
  return mix(0.32, 1, smooth(2.0, 4.0, t));
}

/** Falling dust: one pool of points, each with its own birth, speed and life, worked out on the GPU. */
function createDust(scene, size = 220) {
  const geo = new THREE.BufferGeometry();
  const attr = (n) => new THREE.BufferAttribute(new Float32Array(size * n), n).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr(3));
  geo.setAttribute('aVel', attr(3));
  geo.setAttribute('aLife', attr(3)); // born, seconds, size
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uNow: { value: 0 } },
    vertexShader: /* glsl */ `
      in vec3 aVel;
      in vec3 aLife;
      uniform float uNow;
      out float vA;
      void main() {
        float age = uNow - aLife.x, k = age / max(aLife.y, 0.001);
        float slow = (1.0 - exp(-2.2 * age)) / 2.2; // air stops the first push, then it only falls
        vec3 p = position + vec3(aVel.x, 0.0, aVel.z) * slow + vec3(0.0, aVel.y * age, 0.0);
        vA = (k < 0.0 || k > 1.0) ? 0.0 : smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.45, 1.0, k));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(aLife.z * 26.0 / max(0.4, -mv.z), 1.0, 26.0);
        gl_Position = vA > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vA;
      out vec4 fragColor;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float soft = exp(-dot(c, c) * 16.0) - 0.018;
        if (soft <= 0.0) discard;
        fragColor = vec4(vec3(0.95, 0.66, 0.38) * soft * vA * 0.16, 1.0);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  scene.add(points);
  let next = 0, until = 0, now = 0;
  return {
    points,
    /** `n` grains in a box of half-size `spread` about `at`, thrown with up to `push` m/s, falling at `fall`. */
    burst(at, n, { spread, push = 0.15, fall = 0.35, life = 3, size: s = 1 }) {
      const P = geo.attributes.position, V = geo.attributes.aVel, L = geo.attributes.aLife, r = () => Math.random() * 2 - 1;
      for (let i = 0; i < n; i++) {
        P.setXYZ(next, at[0] + r() * spread[0], at[1] + r() * spread[1], at[2] + r() * spread[2]);
        V.setXYZ(next, r() * push, -fall * (0.35 + Math.random()), r() * push);
        L.setXYZ(next, now + Math.random() * 0.5, life * (0.5 + Math.random() * 0.5), s * (0.5 + Math.random()));
        next = (next + 1) % size;
      }
      P.needsUpdate = V.needsUpdate = L.needsUpdate = true;
      until = Math.max(until, now + life + 0.6);
    },
    update(dt) { now += dt; mat.uniforms.uNow.value = now; points.visible = now < until; },
  };
}

export function createWorldEvents({ progress, save, sound, dustScene, sharedUniforms, chandelier, westDoor, impulseCurtain, isShut = () => true }) {
  const seen = progress.worldEvents;
  const running = new Map(); // id -> seconds since it began
  const cues = [];           // sounds and dust still to come: { id, at, run }
  const dust = createDust(dustScene);
  const out = { hearth: 1, pendant: 1, exposure: 1, flames: 1, moon: 1 };
  let room = null, whisper = 0, pickTaken = false, moon = 0, behindGlass = false;

  const at = (id, seconds, run) => cues.push({ id, at: seconds, run });
  const say = (name, pos, o = {}) => sound.play(name, { pos, priority: 2, ...o });

  const start = {
    EVT_CHAIN_GROAN() {
      say('chain-groan', [-0.12, 5.6, -5.78]);
      dust.burst([-0.15, 5.6, -5.75], 60, { spread: [0.35, 0.15, 0.35], fall: 0.75, life: 5.5, size: 1.2 });
      at('EVT_CHAIN_GROAN', 0.5, () => dust.burst([-0.4, 4.2, -5.7], 60, { spread: [0.7, 0.9, 0.6], fall: 0.55, life: 5, size: 1 }));
    },
    EVT_HEARTH_FLARE() { say('hearth-flare', [5.98, 0.56, -10.88]); },
    EVT_DOOR_FOOTSTEPS() {
      const behind = [-4.6, 0.1, WEST_DOOR.z];
      say('door-locked', [-3.7, 1.1, WEST_DOOR.z], { gain: 0.7, pitch: 0.82 });
      dust.burst([-3.6, 0.04, WEST_DOOR.z], 45, { spread: [0.03, 0.02, 0.5], push: 0.5, fall: 0.02, life: 2.2, size: 1.3 });
      for (let i = 0; i < 3; i++) {
        at('EVT_DOOR_FOOTSTEPS', STEP_FIRST + i * STEP_GAP, () => say('door-footstep-wet', [behind[0] - 0.25 * (2 - i), 0.1, behind[2]], { occlusion: 'closed_oak', gain: 1.3 }));
      }
      at('EVT_DOOR_FOOTSTEPS', STEP_FIRST + 3 * STEP_GAP + 0.45, () => say('door-bolt', [-3.8, 1.1, WEST_DOOR.z], { occlusion: 'ajar', gain: 0.5, pitch: 1.5 }));
    },
    EVT_PORTRAIT_WHISPER() {
      say('portrait-whisper', [6.65, 2.0, -0.25]);
      impulseCurtain(0.08);
    },
    EVT_WINCH_TOLL() {
      for (let i = 0; i < 11; i++) at('EVT_WINCH_TOLL', 0.7 + i * 1.35, () => say('clock-toll', [-2.9, 4.6, -18.0], { gain: 1 - i * 0.035, jitter: 0 }));
      dust.burst([-2.9, 4.8, -17.9], 90, { spread: [1.6, 0.2, 0.7], fall: 0.6, life: 6, size: 1.2 });
    },
    EVT_MIDNIGHT_UNBIND() {
      say('watch-tick', [7.05, 1.0, -15.04]);
      for (let i = 0; i < 12; i++) at('EVT_MIDNIGHT_UNBIND', 2.0 + i * 0.92, () => say('clock-toll', [7.05, 1.6, -15.04], { pitch: i === 11 ? 0.84 : 0.94, gain: 0.8, jitter: 0 }));
      at('EVT_MIDNIGHT_UNBIND', 2.0, () => dust.burst([6.9, 4.4, -15.0], 120, { spread: [1.8, 0.3, 1.8], fall: 0.7, life: 5.5, size: 1.2 }));
      at('EVT_MIDNIGHT_UNBIND', 13.2, () => say('door-slam-far', [0, 1.5, -1], { gain: 0.8 }));
    },
    EVT_MOONLIGHT_THRESHOLD(o) {
      behindGlass = !!o.glasshouse;
      if (behindGlass) { say('moonlight-wind', o.at); return; } // the glasshouse has a moon of its own (wing2.js); this only lets the eye adjust
      // Into the hall from high on its west side, unless the caller says where the glass is.
      sharedUniforms.uMoonOrigin.value.set(...(o.origin ?? [-3.6, 4.3, -2.9]));
      sharedUniforms.uMoonDir.value.set(...(o.dir ?? [0.62, -0.74, 0.02])).normalize();
      sharedUniforms.uMoonExtent.value.set(...(o.extent ?? [0.85, 1.32, 9]));
      sharedUniforms.uMoonBars.value = 1;
      say('moonlight-wind', sharedUniforms.uMoonOrigin.value.toArray());
    },
  };

  function trigger(id, options = {}) {
    if (!EVENTS[id]) return false;
    stop(id);
    seen[id] = true;
    save();
    running.set(id, 0);
    start[id](options);
    window.dispatchEvent(new CustomEvent('manor:worldEvent', { detail: { id } }));
    return true;
  }
  const once = (id) => { if (!seen[id]) trigger(id); };
  function stop(id) {
    running.delete(id);
    for (let i = cues.length - 1; i >= 0; i--) if (cues[i].id === id) cues.splice(i, 1);
    if (id === 'EVT_CHAIN_GROAN') chandelier.setSway(0, 0);
    if (id === 'EVT_DOOR_FOOTSTEPS') westDoor.setRattle(0, 0);
    if (id === 'EVT_MOONLIGHT_THRESHOLD') { moon = 0; if (!behindGlass) sharedUniforms.uMoonEnabled.value = 0; }
  }

  window.addEventListener(EVENT.give, (e) => { if (e.detail?.id === ITEM.pick) pickTaken = true; });

  /** `player`: { room, x, z, walking } — walking is false for viewpoints and the free camera. `busy`: an examine card is open. */
  function update(dt, { player, busy, hasKey, reveal }) {
    if (player.walking) {
      if (room === 'study' && player.room === 'hall' && (progress.drawerOpen || hasKey)) once('EVT_CHAIN_GROAN');
      const heard = progress.boxOpen || progress.notes.some((n) => n.id === CLUE.letter);
      if (heard && isShut() && Math.hypot(player.x - WEST_DOOR.x, player.z - WEST_DOOR.z) < WEST_DOOR.near) once('EVT_DOOR_FOOTSTEPS');
    }
    room = player.room;
    if (pickTaken && !busy) { pickTaken = false; once('EVT_HEARTH_FLARE'); } // the card hides the room, so the fire waits for it to close
    whisper = reveal > 0.65 ? whisper + dt : 0;
    if (whisper >= 0.4) once('EVT_PORTRAIT_WHISPER');

    out.hearth = out.pendant = out.exposure = out.flames = out.moon = 1;
    for (const [id, before] of running) {
      const t = before + dt;
      running.set(id, t);
      for (let i = 0; i < cues.length;) { if (cues[i].id === id && t >= cues[i].at) cues.splice(i, 1)[0].run(); else i++; }
      if (id === 'EVT_CHAIN_GROAN') chandelier.setSway(Math.sin(t * 5.2) * Math.exp(-0.55 * t) * (1 - smooth(1.9, 2.4, t)), smooth(0, 0.12, t) * (1 - smooth(1.2, 2.4, t)));
      else if (id === 'EVT_HEARTH_FLARE') out.hearth = flareLevel(t);
      else if (id === 'EVT_DOOR_FOOTSTEPS') {
        const hit = (t0) => (t < t0 ? 0 : Math.exp(-7 * (t - t0)) * Math.cos((t - t0) * 62));
        const latch = smooth(3.6, 3.7, t) * (1 - smooth(3.85, 4.1, t));
        westDoor.setRattle(0.003 * (hit(0) + 0.35 * hit(3.65)), 0.5 * hit(0) + latch);
      } else if (id === 'EVT_PORTRAIT_WHISPER') out.pendant = 1 - 0.25 * smooth(0, 0.08, t) * (1 - smooth(0.9, 1.25, t));
      else if (id === 'EVT_MOONLIGHT_THRESHOLD') {
        moon = smooth(0, 1.2, t);
        if (behindGlass) out.moon = moon; else sharedUniforms.uMoonEnabled.value = moon;
        out.exposure = 1 - 0.14 * smooth(0.2, 0.9, t) * (1 - 0.6 * smooth(1.5, 4, t)); // the eye closes down, then settles
      }
      else if (id === 'EVT_MIDNIGHT_UNBIND') {
        // Low and blue-less through the twelve strokes, bowing at each, then up again a little brighter than before.
        const beat = (t - 2.0) / 0.92, on = beat >= 0 && beat < 12 ? Math.exp(-5 * (beat % 1)) : 0;
        out.flames = 1 - 0.55 * smooth(0.6, 2.0, t) * (1 - smooth(12.6, 14.4, t)) * (0.75 + 0.45 * on) + 0.12 * smooth(12.8, 13.8, t) * (1 - smooth(14, 15, t));
      }
      if (t >= EVENTS[id].seconds) stop(id);
    }
    dust.update(dt);
    return out;
  }

  return {
    trigger, update, levels: out,
    reset(id) {
      for (const k of id ? [id] : Object.keys(EVENTS)) { stop(k); delete seen[k]; }
      save();
    },
    state: () => ({ seen: { ...seen }, running: Object.fromEntries(running), hearth: out.hearth, pendant: out.pendant, exposure: out.exposure, moon, behindGlass, flames: out.flames, dust: dust.points.visible }),
  };
}
