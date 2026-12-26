/**
 * Sound system. The app fires named events; which file plays for each is decided by
 * audio/sounds.json. An event with no file is silent. See audio/README.md.
 *
 * Native Web Audio only (no dependencies). Routing graph:
 *
 *   player foley, UI ──► voiceGain ──► (StereoPanner) ───────────────────────► uiGain ───────┐
 *   heartbeat / breath loops ─────────────────────────────────────────────────► tensionGain ─┤
 *   room ambience beds ──► ambLPF ──► ambTension ──► ambDuck ──────────────────────────────────┤
 *   3D voices: voiceGain ──► PannerNode(HRTF) ──► occFilter(LPF) ─┬─► dryGain ───────────────┤
 *                                                                 └─► wetSend ─┐             ├─► master ─► compressor ─► out
 *   player foley / wet tails ──► wetSend ─────────────────────────────────────┤             │
 *                                   reverbIn ─► preDelay ─► convolver ─► highShelf ─► wetGain (two slots, crossfaded) ───┘
 *
 * One-shot voices live in a registry capped at MAX_VOICES; when it is full the oldest voice of the lowest priority is
 * faded out over 5 ms (and a newcomer that ranks below everything playing is dropped). Their node chains are built per
 * play and torn down when the source ends.
 *
 * `sound.play('name')` with no options behaves exactly as before: a 2D one-shot, silent if there is no file.
 */

export const SOUND_EVENTS = [
  // The original 19. Their names and meaning never change.
  'ambience', 'footstep', 'pickup', 'examine-open', 'examine-close',
  'bag-open', 'bag-close', 'equip-candle', 'equip-flashlight', 'equip-lantern',
  'door-locked', 'pick-use', 'drawer-open', 'dial-click', 'box-wrong', 'box-open', 'key-turn', 'door-open', 'note-added',
  // Player foley: one sample set per surface and stance (falls back to `footstep`).
  'footstep-stone', 'footstep-wood', 'footstep-rug',
  'footstep-stone-jog', 'footstep-wood-jog', 'footstep-rug-jog',
  'footstep-stone-crouch', 'footstep-wood-crouch', 'footstep-rug-crouch',
  'land-soft', 'crouch-cloth',
  // Tools
  'equip-bullseye_lantern', 'shutter-open', 'shutter-close', 'oil-refill', 'lantern-creak', 'candle-extinguish',
  // Weapons and combat
  'equip-revolver', 'revolver-fire', 'revolver-dry', 'revolver-open', 'revolver-shell', 'revolver-close',
  'revolver-tail-hall', 'revolver-tail-study',
  'equip-coach_gun', 'coach-fire', 'coach-break', 'coach-shell', 'coach-snap',
  'equip-percussion', 'percussion-fire', 'percussion-reload',
  'shove-whoosh', 'shove-hit', 'parry-clang',
  'bullet-impact-stone', 'bullet-impact-wood', 'bullet-impact-flesh', 'bullet-impact-metal',
  // Enemy foley
  'enemy-wax-step', 'enemy-wax-groan', 'enemy-wax-attack', 'enemy-wax-stagger', 'enemy-wax-down',
  'enemy-vesper-scrape', 'enemy-vesper-whisper', 'enemy-vesper-shriek', 'enemy-vesper-blind',
  'enemy-warden-step', 'enemy-warden-bell', 'enemy-warden-alert', 'enemy-warden-swing', 'enemy-warden-clang',
  // Tension, player state, room beds
  'heartbeat-slow', 'heartbeat-fast', 'player-breath-tense', 'player-hurt', 'player-heal',
  'sting-spotted', 'sting-safe-room', 'door-slam-far',
  'ambience-hall', 'ambience-study', 'ambience-parlor', 'ambience-safe-room',
  // The house's own doings (worldEvents.js, introBeat.js)
  'chain-groan', 'hearth-flare', 'door-footstep-wet', 'portrait-whisper', 'moonlight-wind', 'watch-tick', 'door-bolt',
  // Wing 3 (wing3Puzzles.js)
  'winch-ratchet', 'clock-toll', 'bell-bronze', 'bell-dull', 'sluice-drain',
];

const STORE = 'manor-sound';
export const MAX_VOICES = 16;
const STEAL_FADE = 0.005;      // s
const ROOM_FADE = 0.85;        // s, reverb and ambience crossfade on a room change
const OCCLUSION_TC = 0.08;     // s

// ---------------------------------------------------------------------------------------------------------------------
// Event metadata
// route: 'ui' 2D, 'player' 2D with a ±pan and a reverb send (footsteps), 'spatial' HRTF (needs `pos`, else plays 2D),
//        'wet' reverb only (pre-rendered gun tails), 'ambience' / 'tension' loops on their own buses.
// priority: 3 gunshots, attacks, stings; 2 enemy tells, doors, reloads; 1 footsteps, debris.
// ---------------------------------------------------------------------------------------------------------------------
const META = new Map();
function meta(names, m) { for (const n of names.split(/\s+/)) META.set(n, m); }
const STEP = { route: 'player', priority: 1, jitter: 0.06 };
meta('footstep footstep-stone footstep-wood footstep-rug footstep-stone-jog footstep-wood-jog footstep-rug-jog '
  + 'footstep-stone-crouch footstep-wood-crouch footstep-rug-crouch', STEP);
meta('land-soft', { route: 'player', priority: 1, jitter: 0.04 });
meta('crouch-cloth lantern-creak', { route: 'ui', priority: 1 });
meta('revolver-fire coach-fire percussion-fire', { route: 'ui', priority: 3, gun: true, tail: 'revolver-tail' });
meta('revolver-tail-hall revolver-tail-study', { route: 'wet', priority: 2, gun: true });
meta('shove-hit parry-clang', { route: 'spatial', priority: 3 });
meta('bullet-impact-stone bullet-impact-wood bullet-impact-flesh bullet-impact-metal', { route: 'spatial', priority: 1 });
meta('enemy-wax-step enemy-vesper-scrape enemy-warden-step', { route: 'spatial', priority: 1 });
meta('enemy-wax-groan enemy-wax-stagger enemy-wax-down enemy-vesper-whisper enemy-vesper-blind '
  + 'enemy-warden-bell enemy-warden-alert enemy-warden-clang door-slam-far', { route: 'spatial', priority: 2 });
meta('enemy-wax-attack enemy-vesper-shriek enemy-warden-swing', { route: 'spatial', priority: 3 });
meta('chain-groan hearth-flare door-footstep-wet portrait-whisper moonlight-wind door-bolt winch-ratchet clock-toll bell-bronze bell-dull sluice-drain', { route: 'spatial', priority: 2 });
meta('player-hurt sting-spotted sting-safe-room', { route: 'ui', priority: 3 });
meta('ambience ambience-hall ambience-study ambience-parlor ambience-safe-room', { route: 'ambience', loop: true });
meta('heartbeat-slow heartbeat-fast player-breath-tense', { route: 'tension', loop: true });
const DEFAULT_META = { route: 'ui', priority: 2 };
const metaOf = (name) => META.get(name) ?? DEFAULT_META;

const STEP_NAME = /^footstep-(stone|wood|rug)(?:-(jog|crouch))?$/;

/** Names to try, in order. A pack that only has `footstep` keeps working for every surface and stance. */
function candidates(name) {
  const out = [name];
  const m = STEP_NAME.exec(name);
  if (m) {
    if (m[2]) out.push(`footstep-${m[1]}`);
    out.push('footstep');
  } else if (name === 'equip-flashlight') out.push('equip-bullseye_lantern');
  else if (name === 'equip-bullseye_lantern') out.push('equip-flashlight');
  else if (name.startsWith('ambience-')) out.push('ambience');
  else if (name === 'door-footstep-wet') out.push('footstep-stone');
  else if (name === 'door-bolt') out.push('door-locked');
  else if (name === 'winch-ratchet' || name === 'sluice-drain') out.push('chain-groan');
  else if (name === 'chain-groan') out.push('lantern-creak');
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Rooms (bible 02 §4.2). `stepSend` / `gunSend`: how much of a footstep / gunshot feeds the room reverb.
// ---------------------------------------------------------------------------------------------------------------------
export const ROOM_PRESETS = {
  hall:         { rt60: 1.85, preDelay: 24, stepSend: 0.34, gunSend: 0.58, damp: 4200 },
  study:        { rt60: 0.75, preDelay: 10, stepSend: 0.18, gunSend: 0.32, damp: 2900 },
  parlor:       { rt60: 0.62, preDelay: 8,  stepSend: 0.15, gunSend: 0.28, damp: 2600 },
  cloister:     { rt60: 1.35, preDelay: 18, stepSend: 0.28, gunSend: 0.48, damp: 3600 },
  safe_room:    { rt60: 0.48, preDelay: 6,  stepSend: 0.10, gunSend: 0.20, damp: 2400 },
  atelier:      { rt60: 1.45, preDelay: 16, stepSend: 0.30, gunSend: 0.50, damp: 3800 },
  rotunda:      { rt60: 2.35, preDelay: 30, stepSend: 0.42, gunSend: 0.65, damp: 3400 },
  conservatory: { rt60: 1.95, preDelay: 22, stepSend: 0.36, gunSend: 0.55, damp: 5000 },
  reliquary:    { rt60: 1.10, preDelay: 14, stepSend: 0.24, gunSend: 0.40, damp: 3200 },
};
const ZONE_ALIAS = {
  zone_a: 'hall', zone_b: 'study', zone_c: 'parlor', zone_d: 'cloister', zone_e: 'safe_room',
  zone_f: 'atelier', zone_g: 'rotunda', zone_h: 'conservatory', zone_i: 'reliquary',
};
const HALL_LIKE = new Set(['hall', 'cloister', 'atelier', 'rotunda', 'conservatory']);

/** 'safe-room', 'Safe_Room' and 'zone_e' all name the same room. Returns null for an unknown id. */
export function normalizeRoom(id) {
  if (typeof id !== 'string') return null;
  const key = id.trim().toLowerCase().replace(/-/g, '_');
  const room = ZONE_ALIAS[key] ?? key;
  return ROOM_PRESETS[room] ? room : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Occlusion: a low-pass and a level cut that stand in for the walls and doors between a source and the listener.
// ---------------------------------------------------------------------------------------------------------------------
export const OCCLUSION_PRESETS = [
  { name: 'clear',  hz: 18000, gain: 1.00 }, // same room
  { name: 'open',   hz: 6500,  gain: 0.85 }, // adjacent room, open portal
  { name: 'ajar',   hz: 3200,  gain: 0.68 }, // adjacent room, door ajar
  { name: 'closed', hz: 650,   gain: 0.48 }, // adjacent room, closed oak door
  { name: 'wall',   hz: 320,   gain: 0.30 }, // solid wall or locked heavy door
];
const OCCLUSION_ALIAS = { same: 'clear', adjacent: 'open', locked: 'wall', closed_oak: 'closed' };

/**
 * `level` is a preset name or a number 0..4 (0 clear … 4 wall); in-between numbers blend the neighbours.
 * Fills and returns `out` ({ hz, gain }).
 */
export function occlusionParams(level = 0, out = { hz: 18000, gain: 1 }) {
  let n = level;
  if (typeof n === 'string') {
    const name = OCCLUSION_ALIAS[n] ?? n;
    n = Math.max(0, OCCLUSION_PRESETS.findIndex((p) => p.name === name));
  }
  n = Math.min(OCCLUSION_PRESETS.length - 1, Math.max(0, Number.isFinite(n) ? n : 0));
  const i = Math.min(OCCLUSION_PRESETS.length - 2, Math.floor(n));
  const f = n - i;
  const a = OCCLUSION_PRESETS[i], b = OCCLUSION_PRESETS[i + 1];
  out.hz = Math.exp(Math.log(a.hz) * (1 - f) + Math.log(b.hz) * f);
  out.gain = a.gain * (1 - f) + b.gain * f;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Procedural room impulse response: velvet noise (one random ±1 pulse per grid cell, ~2200 pulses/s) under an exponential
// decay that reaches -60 dB at RT60, darkened over time as air absorbs the highs. Deterministic: same room, same IR.
// ---------------------------------------------------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function makeProceduralIR(ctx, room) {
  const p = ROOM_PRESETS[room];
  const sr = ctx.sampleRate;
  const len = Math.max(8, Math.floor(sr * p.rt60 * 1.05));
  const buf = ctx.createBuffer(2, len, sr);
  const cell = sr / 2200;
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    const rnd = mulberry32(hashString(room) + ch * 7919);
    const pulses = new Float32Array(len);
    for (let start = 0; start < len; start += cell) {
      const at = Math.floor(start + rnd() * cell);
      const sign = rnd() < 0.5 ? -1 : 1;
      if (at < len) pulses[at] = sign;
    }
    let y = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.pow(10, -3 * t / p.rt60) * Math.min(1, t / 0.002);
      const fc = 9000 + (p.damp - 9000) * Math.min(1, t / (p.rt60 * 0.6));
      y += (1 - Math.exp(-2 * Math.PI * fc / sr)) * (pulses[i] * env - y);
      data[i] = y;
    }
  }
  return buf;
}

// ---------------------------------------------------------------------------------------------------------------------

export function createSound() {
  let ctx = null;
  let master = null;
  let enabled = true;
  let volume = 0.7;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (saved) ({ enabled = enabled, volume = volume } = saved);
  } catch {}

  const files = new Map();   // event -> [url, ...]
  const buffers = new Map(); // event -> [AudioBuffer, ...]
  const loops = new Map();   // event -> running AudioBufferSourceNode
  const loopGains = new Map();
  const reverbUrls = new Map(); // room -> url
  const irCache = new Map();    // room -> AudioBuffer
  const irSource = new Map();   // room -> 'file' | 'procedural'
  const lastPick = new Map();   // event -> index of the take played last
  const voices = [];            // active one-shots
  let voiceSeq = 0;

  let bus = null;               // { ui, tension, ambBus, ambTension, ambDuck, reverbIn, slots: [..], active: 0 }
  let roomId = 'hall';
  let roomToken = 0;
  let tension = 0, hpNorm = 1, exertion = 0;
  const lastTarget = new WeakMap();
  const occTmp = { hz: 18000, gain: 1 };

  const ready = fetch('./audio/sounds.json')
    .then((r) => (r.ok ? r.json() : {}))
    .then((manifest) => {
      for (const name of SOUND_EVENTS) {
        const list = [].concat(manifest[name] ?? []).filter((f) => typeof f === 'string' && f);
        if (list.length) files.set(name, list.map((f) => `./audio/${f}`));
      }
      for (const [key, url] of Object.entries(manifest.reverbs ?? {})) {
        const room = normalizeRoom(key);
        if (room && typeof url === 'string' && url) reverbUrls.set(room, `./audio/${url}`);
      }
    })
    .catch((err) => console.warn('[sound] could not read audio/sounds.json:', err));

  function apply() {
    if (master) master.gain.value = enabled ? volume : 0;
    try { localStorage.setItem(STORE, JSON.stringify({ enabled, volume })); } catch {}
  }

  // ---- parameter helpers ---------------------------------------------------------------------------------------------
  /** Glide towards `v`, scheduling nothing when the target has not really changed (safe to call every frame). */
  function glide(param, v, tc = 0.15) {
    const prev = lastTarget.get(param);
    if (prev !== undefined && Math.abs(prev - v) < 1e-3) return;
    lastTarget.set(param, v);
    param.setTargetAtTime(v, ctx.currentTime, tc);
  }

  /** Equal-power style fade from wherever the param is now to `target` over `sec` (0 = jump). */
  function fadeTo(param, target, sec) {
    const now = ctx.currentTime;
    const from = param.value;
    lastTarget.set(param, target);
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now); else param.cancelScheduledValues(now);
    if (sec <= 0 || Math.abs(target - from) < 1e-4) { param.setValueAtTime(target, now); return; }
    const n = 32;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const e = target > from ? Math.sin(u * Math.PI / 2) : 1 - Math.cos(u * Math.PI / 2);
      curve[i] = from + (target - from) * e;
    }
    param.setValueAtTime(from, now);
    param.setValueCurveAtTime(curve, now, sec);
  }

  // ---- audio graph -----------------------------------------------------------------------------------------------------
  function buildGraph() {
    master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.knee.value = 18; comp.ratio.value = 4;
    comp.attack.value = 0.004; comp.release.value = 0.2;
    master.connect(comp);
    comp.connect(ctx.destination);

    const ui = ctx.createGain(); ui.connect(master);
    const tensionBus = ctx.createGain(); tensionBus.connect(master);
    const ambDuck = ctx.createGain(); ambDuck.connect(master);
    const ambTension = ctx.createGain(); ambTension.connect(ambDuck);
    const ambBus = ctx.createBiquadFilter();
    ambBus.type = 'lowpass'; ambBus.frequency.value = 18000;
    ambBus.connect(ambTension);

    const reverbIn = ctx.createGain();
    const slots = [0, 1].map((i) => {
      const pre = ctx.createDelay(0.2);
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf'; shelf.gain.value = -9;
      const gain = ctx.createGain();
      gain.gain.value = i === 0 ? 1 : 0;
      reverbIn.connect(pre);
      shelf.connect(gain);
      gain.connect(master);
      return { pre, shelf, gain, conv: null, room: null };
    });
    bus = { ui, tension: tensionBus, ambBus, ambTension, ambDuck, reverbIn, slots, active: 0 };
  }

  /** Put an IR into a slot. A fresh ConvolverNode each time: some browsers refuse to re-buffer an existing one. */
  function loadSlot(slot, room, buffer) {
    const p = ROOM_PRESETS[room];
    if (slot.conv) { slot.pre.disconnect(slot.conv); slot.conv.disconnect(); }
    const conv = ctx.createConvolver();
    conv.buffer = buffer;
    slot.pre.connect(conv);
    conv.connect(slot.shelf);
    slot.pre.delayTime.value = p.preDelay / 1000;
    slot.shelf.frequency.value = p.damp;
    slot.conv = conv;
    slot.room = room;
  }

  async function irFor(room) {
    if (irCache.has(room)) return irCache.get(room);
    let buf = null;
    const url = reverbUrls.get(room);
    if (url) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        buf = await ctx.decodeAudioData(await res.arrayBuffer());
        irSource.set(room, 'file');
      } catch (err) {
        console.warn(`[sound] reverb ${room}: could not load ${url}, using a generated one:`, err);
      }
    }
    if (!buf) { buf = makeProceduralIR(ctx, room); irSource.set(room, 'procedural'); }
    irCache.set(room, buf);
    return buf;
  }

  /** The bed of the current room plays; when that room has none, the old single `ambience` loop does. */
  function applyAmbience(sec) {
    if (!bus) return;
    const bed = `ambience-${roomId.replace(/_/g, '-')}`;
    const hasBed = loopGains.has(bed);
    for (const [name, g] of loopGains) {
      if (metaOf(name).route !== 'ambience') continue;
      const want = name === bed ? 1 : (name === 'ambience' && !hasBed ? 1 : 0);
      fadeTo(g.gain, want, sec);
    }
  }

  function applyTension(instant = false) {
    if (!bus) return;
    const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
    const fast = smooth(0.60, 0.95, tension);
    const target = {
      'heartbeat-slow': 0.65 * smooth(0.28, 0.62, tension) * (1 - fast),
      'heartbeat-fast': 0.90 * fast,
      'player-breath-tense': 0.5 * Math.max(smooth(0.55, 0.80, tension), smooth(0.35, 0.20, hpNorm), exertion),
    };
    for (const [name, v] of Object.entries(target)) {
      const g = loopGains.get(name);
      if (g) { if (instant) { g.gain.value = v; lastTarget.set(g.gain, v); } else glide(g.gain, v, 0.18); }
    }
    // Room ambience ducks by up to 6 dB and loses its highs as tension rises, leaving footsteps and heartbeat in front.
    glide(bus.ambTension.gain, Math.pow(10, (-6 * tension) / 20), 0.25);
    glide(bus.ambBus.frequency, 18000 * Math.pow(3200 / 18000, tension), 0.25);
  }

  function startLoop(name) {
    const buf = buffers.get(name)?.[0];
    if (!ctx || !buf || loops.has(name)) return;
    const route = metaOf(name).route;
    const g = ctx.createGain();
    g.gain.value = 0;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(g);
    g.connect(route === 'ambience' ? bus.ambBus : bus.tension);
    src.start();
    loops.set(name, src);
    loopGains.set(name, g);
    if (route === 'ambience') applyAmbience(0); else applyTension(true);
  }

  async function load() {
    await ready;
    for (const [name, urls] of files) {
      const decoded = [];
      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          decoded.push(await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch (err) {
          console.warn(`[sound] ${name}: could not load ${url}:`, err);
        }
      }
      if (decoded.length) buffers.set(name, decoded);
      if (metaOf(name).loop) startLoop(name);
    }
    // Authored impulse responses replace the generated ones as they arrive.
    for (const room of reverbUrls.keys()) {
      irCache.delete(room);
      if (room === roomId) await changeRoom(room, true);
      else await irFor(room);
    }
  }

  // Browsers only allow audio after the user has interacted with the page.
  function unlock() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      buildGraph();
      apply();
      const initRoom = roomId;
      const initToken = roomToken;
      irFor(initRoom).then((buf) => {
        const slot = bus.slots[bus.active];
        if (roomToken !== initToken || roomId !== initRoom || slot.room === initRoom || irSource.get(slot.room) === 'file') return;
        loadSlot(slot, initRoom, buf);
      });
      applyTension(true);
      load().catch((err) => console.warn('[sound] loading failed:', err));
    }
    if (ctx.state === 'suspended') ctx.resume();
  }
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  // ---- rooms -------------------------------------------------------------------------------------------------------------
  async function changeRoom(room, force = false) {
    if (!ctx || !bus) return;
    const token = ++roomToken;
    const buf = await irFor(room);
    if (token !== roomToken) return; // a newer room change overtook this one
    const out = bus.slots[bus.active];
    if (!force && out.room === room) return; // `force`: the same room with a better IR, swapped in behind a fade
    const inc = bus.slots[1 - bus.active];
    loadSlot(inc, room, buf);
    fadeTo(out.gain.gain, 0, ROOM_FADE);
    fadeTo(inc.gain.gain, 1, ROOM_FADE);
    bus.active = 1 - bus.active;
  }

  /** fn(pos) => 0..4: how shut off a place is from the listener, for sounds that do not say so themselves. */
  let muffle = null;
  function setMuffle(fn) { muffle = fn; }

  function setRoom(id) {
    const room = normalizeRoom(id);
    if (!room) { console.warn(`[sound] setRoom: unknown room "${id}"`); return roomId; }
    if (room === roomId) return roomId;
    roomId = room;
    if (ctx && bus) {
      changeRoom(room).catch((err) => console.warn('[sound] room change failed:', err));
      applyAmbience(ROOM_FADE);
    }
    return roomId;
  }

  // ---- listener ------------------------------------------------------------------------------------------------------
  /** Call once per frame, after the camera's matrixWorld is up to date. Web Audio and three.js agree: right-handed, Y up, -Z forward. */
  function setListener(camera) {
    const e = camera?.matrixWorld?.elements;
    if (!ctx || !e) return;
    const L = ctx.listener;
    if (L.positionX) {
      L.positionX.value = e[12]; L.positionY.value = e[13]; L.positionZ.value = e[14];
      L.forwardX.value = -e[8]; L.forwardY.value = -e[9]; L.forwardZ.value = -e[10];
      L.upX.value = e[4]; L.upY.value = e[5]; L.upZ.value = e[6];
    } else { // Safari without the AudioParam listener
      L.setPosition(e[12], e[13], e[14]);
      L.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
    }
  }

  // ---- one-shot voices ---------------------------------------------------------------------------------------------
  function endVoice(v) {
    const i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);
    for (const n of v.nodes) { try { n.disconnect(); } catch {} }
  }

  function fadeOutVoice(v) {
    const i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);          // stops counting against the cap straight away
    const g = v.gain.gain, now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + STEAL_FADE);
    try { v.src.stop(now + STEAL_FADE + 0.001); } catch {}
  }

  /** Makes room for a voice of `priority`. False when everything playing outranks it. */
  function reserveVoice(priority) {
    if (voices.length < MAX_VOICES) return true;
    let victim = voices[0];
    for (const v of voices) {
      if (v.priority < victim.priority || (v.priority === victim.priority && v.seq < victim.seq)) victim = v;
    }
    if (victim.priority > priority) return false;
    fadeOutVoice(victim);
    return true;
  }

  function setPannerPos(p, pos) {
    const x = pos.x ?? pos[0], y = pos.y ?? pos[1], z = pos.z ?? pos[2];
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
  }

  function pickBuffer(name) {
    for (const cand of candidates(name)) {
      const list = buffers.get(cand);
      if (!list) continue;
      let i = Math.floor(Math.random() * list.length);
      if (list.length > 1 && i === lastPick.get(cand)) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
      lastPick.set(cand, i);
      return { buffer: list[i], used: cand };
    }
    return null;
  }

  /**
   * Plays an event. All options are optional:
   *   pos         [x,y,z] or {x,y,z}: place the sound in the room (HRTF). Without it the event plays 2D.
   *   gain, pitch, rateJitter (±fraction of playback rate)
   *   roomId      the room the source is in (picks the reverb send); defaults to the listener's room
   *   occlusion   preset name or 0..4: 0 clear · 1 open portal · 2 ajar · 3 closed door · 4 wall
   *   priority    1 footsteps/debris · 2 tells/doors/reloads · 3 gunshots/attacks/stings (events have sensible defaults)
   *   panOffset   -1..1, stereo offset for player foley (a boot is ±0.08)
   *   maxDist, refDist   override the panner's distance model
   * Returns a handle { stop, setPosition, setOcclusion }, or null when nothing played.
   */
  function play(name, opts = {}) {
    if (!ctx || !enabled || !bus) return null;
    const m = metaOf(name);
    if (m.loop) return null;
    const found = pickBuffer(name);
    if (!found) return null;
    const o = opts && typeof opts === 'object' ? opts : {};
    const priority = o.priority ?? m.priority;
    if (!reserveVoice(priority)) return null;

    // A `footstep-*-jog` / `-crouch` that falls back to a plain `footstep` sample still sounds like the right stance.
    let gain = o.gain ?? 1;
    let rate = o.pitch ?? 1;
    const stance = STEP_NAME.exec(name)?.[2];
    if (found.used !== name && stance) {
      if (found.used === 'footstep' || STEP_NAME.test(found.used)) {
        gain *= stance === 'jog' ? 1.25 : 0.5;
        rate *= stance === 'jog' ? 0.94 : 1.08;
      }
    }
    const jitter = o.rateJitter ?? m.jitter ?? 0;
    if (jitter) rate *= 1 + (Math.random() * 2 - 1) * jitter;

    const spatial = !!o.pos && m.route !== 'wet'; // any event with a position is placed in the room
    const occ = occlusionParams(o.occlusion ?? (spatial && muffle ? muffle(o.pos) : 0), occTmp);
    const room = normalizeRoom(o.roomId) ?? roomId;
    const send = (m.gun ? ROOM_PRESETS[room].gunSend : ROOM_PRESETS[room].stepSend);

    const src = ctx.createBufferSource();
    src.buffer = found.buffer;
    src.playbackRate.value = rate;
    const vg = ctx.createGain();
    const baseGain = gain;
    vg.gain.value = baseGain * (spatial ? occ.gain : 1);
    src.connect(vg);
    const nodes = [src, vg];
    const voice = { name, priority, seq: ++voiceSeq, src, gain: vg, nodes, baseGain, panner: null, occ: null };

    if (spatial) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = o.refDist ?? (m.gun ? 4.5 : 1.6);
      p.rolloffFactor = m.gun ? 0.85 : 1.35;
      p.maxDistance = o.maxDist ?? (m.gun ? 55 : 38);
      setPannerPos(p, o.pos);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = occ.hz;
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      wet.gain.value = send;
      vg.connect(p); p.connect(lp); lp.connect(dry); dry.connect(master);
      lp.connect(wet); wet.connect(bus.reverbIn);
      voice.panner = p; voice.occ = lp;
      nodes.push(p, lp, dry, wet);
    } else if (m.route === 'player') {
      // Player foley: a touch off centre per boot, no distance rolloff, but it still rings in the room.
      let head = vg;
      if (ctx.createStereoPanner) {
        const sp = ctx.createStereoPanner();
        sp.pan.value = Math.max(-1, Math.min(1, o.panOffset ?? 0));
        vg.connect(sp);
        head = sp;
        nodes.push(sp);
      }
      const wet = ctx.createGain();
      wet.gain.value = send;
      head.connect(bus.ui); head.connect(wet); wet.connect(bus.reverbIn);
      nodes.push(wet);
    } else if (m.route === 'wet') {
      const wet = ctx.createGain();
      wet.gain.value = Math.min(1, send * 1.5);
      vg.connect(wet); wet.connect(bus.reverbIn);
      nodes.push(wet);
    } else {
      vg.connect(bus.ui);
    }

    src.onended = () => endVoice(voice);
    voices.push(voice);
    src.start();

    // Gunshots in a big room are followed by a pre-rendered reflection tail.
    let tailTimer = null;
    if (m.tail) {
      const tail = `${m.tail}-${HALL_LIKE.has(room) ? 'hall' : 'study'}`;
      tailTimer = setTimeout(() => { tailTimer = null; play(tail, { gain: o.gain ?? 1 }); }, 65 + Math.random() * 75);
    }

    return {
      name,
      stop: () => {
        if (tailTimer !== null) { clearTimeout(tailTimer); tailTimer = null; }
        if (voices.includes(voice)) fadeOutVoice(voice);
      },
      setPosition: (pos) => { if (voice.panner) setPannerPos(voice.panner, pos); },
      setOcclusion: (level) => {
        if (!voice.occ) return;
        const t = occlusionParams(level, { hz: 0, gain: 1 });
        const now = ctx.currentTime;
        voice.occ.frequency.setTargetAtTime(t.hz, now, OCCLUSION_TC);
        voice.gain.gain.setTargetAtTime(voice.baseGain * t.gain, now, OCCLUSION_TC);
      },
    };
  }

  // ---- tension and ducking -------------------------------------------------------------------------------------------
  /**
   * t 0..1 drives the heartbeat loops (slow 0.28→0.62, fast 0.60→0.95) and ducks the room ambience.
   * hpNorm 0..1 is health (the breath layer joins below 0.35); `exertion` 0..1 forces the breath layer (long jogs).
   */
  function setTension(t, hp = 1, extra = {}) {
    tension = Math.min(1, Math.max(0, Number(t) || 0));
    hpNorm = Math.min(1, Math.max(0, Number.isFinite(hp) ? hp : 1));
    exertion = Math.min(1, Math.max(0, Number(extra?.exertion) || 0));
    applyTension();
  }

  /** Drops the room ambience to `targetDb` for `sec` seconds, then lets it back up (a sting, a safe-room exhale). */
  function duckAmbience(targetDb = -9, sec = 1.5) {
    if (!bus) return;
    const g = bus.ambDuck.gain, now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(Math.pow(10, targetDb / 20), now, 0.06);
    g.setTargetAtTime(1, now + Math.max(0, sec), 0.3);
  }

  return {
    play,
    ready,
    setListener,
    setRoom, setMuffle,
    setTension,
    duckAmbience,
    occlusionParams,
    getRoom: () => roomId,
    loadedCount: () => files.size,
    getEnabled: () => enabled,
    setEnabled: (on) => { enabled = !!on; apply(); },
    getVolume: () => volume,
    setVolume: (v) => { volume = v; apply(); },
    state: () => ({
      context: ctx?.state ?? null,
      decoded: [...buffers.keys()],
      loops: [...loops.keys()],
      // Every loop keeps running and is faded in and out, so `loops` says what exists; `levels` says what is audible (0..1).
      levels: Object.fromEntries([...loopGains].map(([n, g]) => [n, Number(g.gain.value.toFixed(3))])),
      roomId,
      activeVoices: voices.length,
      maxVoices: MAX_VOICES,
      tension,
      reverb: { room: bus?.slots[bus.active].room ?? null, source: irSource.get(roomId) ?? null },
    }),
  };
}
