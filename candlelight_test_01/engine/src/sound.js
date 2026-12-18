/**
 * Sound system. The app fires named events; which file plays for each is decided by
 * engine/audio/sounds.json. An event with no file is silent. See engine/audio/README.md.
 */

export const SOUND_EVENTS = [
  'ambience', 'footstep', 'pickup', 'examine-open', 'examine-close',
  'bag-open', 'bag-close', 'equip-candle', 'equip-flashlight', 'equip-lantern',
  'door-locked', 'pick-use', 'drawer-open', 'dial-click', 'box-wrong', 'box-open', 'key-turn', 'door-open', 'note-added',
];
const LOOPS = new Set(['ambience']);
const STORE = 'manor-sound';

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
  const loops = new Map();

  const ready = fetch('./audio/sounds.json')
    .then((r) => (r.ok ? r.json() : {}))
    .then((manifest) => {
      for (const name of SOUND_EVENTS) {
        const list = [].concat(manifest[name] ?? []).filter((f) => typeof f === 'string' && f);
        if (list.length) files.set(name, list.map((f) => `./audio/${f}`));
      }
    })
    .catch((err) => console.warn('[sound] could not read audio/sounds.json:', err));

  function apply() {
    if (master) master.gain.value = enabled ? volume : 0;
    try { localStorage.setItem(STORE, JSON.stringify({ enabled, volume })); } catch {}
  }

  function startLoop(name) {
    const buf = buffers.get(name)?.[0];
    if (!buf || loops.has(name)) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(master);
    src.start();
    loops.set(name, src);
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
      if (LOOPS.has(name)) startLoop(name);
    }
  }

  // Browsers only allow audio after the user has interacted with the page.
  function unlock() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.connect(ctx.destination);
      apply();
      load();
    }
    if (ctx.state === 'suspended') ctx.resume();
  }
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  function play(name) {
    const list = buffers.get(name);
    if (!ctx || !enabled || !list || LOOPS.has(name)) return;
    const src = ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    if (name === 'footstep') src.playbackRate.value = 0.94 + Math.random() * 0.12;
    src.connect(master);
    src.start();
  }

  return {
    play,
    ready,
    loadedCount: () => files.size,
    getEnabled: () => enabled,
    setEnabled: (on) => { enabled = !!on; apply(); },
    getVolume: () => volume,
    setVolume: (v) => { volume = v; apply(); },
    state: () => ({ context: ctx?.state ?? null, decoded: [...buffers.keys()], loops: [...loops.keys()] }),
  };
}
