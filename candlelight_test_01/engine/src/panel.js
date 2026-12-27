/**
 * Collapsible control panel, docked to the right edge. It owns no state: every control reads
 * from api.get() and writes through api.set(), so keyboard shortcuts and the panel stay in sync.
 */

const SECTIONS = [
  ['Lighting', [
    { key: 'exposure', label: 'Brightness', min: 0.3, max: 3, step: 0.02 },
    { key: 'flames', label: 'Room flames', min: 0, max: 2.5, step: 0.05 },
    { key: 'gi', label: 'Bounce light', hotkey: 'G' },
    { key: 'giIntensity', label: 'Bounce strength', min: 0, max: 2, step: 0.02 },
    { key: 'handheld', label: 'Candle in hand', hotkey: 'F' },
    { key: 'houseLight', label: 'Lights in the house', min: 0, max: 1.5, step: 0.05 },
    { key: 'handBrightness', label: 'Your own light', min: 0, max: 2.5, step: 0.05 },
  ]],
  ['Camera', [
    { key: 'fov', label: 'Angle (field of view)', min: 25, max: 90, step: 1, unit: '°' },
    { key: 'eyeHeight', label: 'Eye height', min: 1.2, max: 1.9, step: 0.01, unit: ' m' },
    { key: 'headBob', label: 'Head movement (0 = none)', min: 0, max: 1, step: 0.05 },
    { key: 'freeCam', label: 'Free camera (fly, no collision)' },
  ]],
  ['Inspect', [
    { key: 'noEnemies', label: 'No enemies' },
    { key: 'unlockDoors', label: 'Unlock every door' },
  ]],
  ['Interaction', [
    { key: 'hints', label: 'Glint on things you can examine' },
  ]],
  ['Speed', [
    { key: 'autoSharp', label: 'Lower sharpness when slow' },
    { key: 'sharpness', label: 'Sharpness', min: 0.5, max: 1, step: 0.05 },
  ]],
  ['Effects', [
    { key: 're4', label: 'Film grade', hotkey: 'R' },
    { key: 'post', label: 'Bloom, grain, vignette', hotkey: 'P' },
    { key: 'ao', label: 'Ambient occlusion', hotkey: 'O' },
    { key: 'shadows', label: 'Shadows', hotkey: 'K' },
    { key: 'contact', label: 'Contact shadows', hotkey: 'C' },
  ]],
];

// The legend follows the mode. In Gameplay Mode the plain letters belong to play and the dev toggles sit behind Alt.
const KEYS_COMMON_TOP = [
  ['W A S D', 'Walk'], ['Shift + W', 'Jog (forward only)'], ['Ctrl (hold)', 'Crouch'],
];
const KEYS_COMMON_BOTTOM = [
  ['Drag', 'Look around'], ['Double-click', 'Mouse look (Esc to leave)'],
  ['Click or E', 'Examine'], ['Scroll / pinch', 'Zoom'], ['Z, or right mouse', 'Hold to zoom'],
  ['Tab or I', 'Bag'], ['F', 'Your light on or off'], ['H', 'Hide or show this panel'],
];
const KEYS_GAMEPLAY = [
  ...KEYS_COMMON_TOP,
  ['Q or S + Space', 'Quick-turn 180°'],
  ['C', 'Crouch (toggle)'], ['V or Space', 'Shove; early enough, a parry'],
  ['1', 'Light'], ['2 – 4', 'Guns, once found'], ['Right mouse', 'Aim (bull\'s-eye or gun)'], ['Left mouse', 'Fire, while aiming or in mouse look'],
  ['R', 'Reload, or look the gun over'], ['X or middle mouse', 'Lantern hood'],
  ...KEYS_COMMON_BOTTOM,
  ['Alt + 1 – 8', 'Viewpoints'], ['Alt + C / R / V', 'Contact shadows / film grade / render pass'],
  ['Alt + G / O / K / P', 'Bounce / occlusion / shadows / post'], ['Alt + M', 'Inspector mode'],
];
const KEYS_INSPECTOR = [
  ...KEYS_COMMON_TOP,
  ['S + Space', 'Quick-turn 180°'], ['Q / E', 'Down / up, free camera only'], ['Space', 'Shove / parry'],
  ...KEYS_COMMON_BOTTOM,
  ['1 – 8', 'Viewpoints'], ['C / R / V', 'Contact shadows / film grade / render pass'],
  ['G / O / K / P', 'Bounce / occlusion / shadows / post'], ['Alt + M', 'Back to gameplay mode'],
];

// Give focus back to the scene after a mouse click, but let keyboard users keep their place.
function release(node) {
  if (!node.matches(':focus-visible')) node.blur();
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') node.textContent = v; else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

export function createPanel(root, api) {
  const syncers = [];

  function control(c) {
    if (c.min === undefined) {
      const input = el('input', { type: 'checkbox', 'data-key': c.key });
      input.addEventListener('change', () => { api.set(c.key, input.checked); release(input); });
      syncers.push((s) => { input.checked = !!s[c.key]; });
      const name = el('span', { text: c.label });
      if (c.hotkey) {
        const kbd = el('kbd', { text: c.hotkey });
        name.append(kbd);
        syncers.push((s) => { kbd.textContent = c.hotkey === 'F' || (s.inspector && c.hotkey !== 'M') ? c.hotkey : `Alt+${c.hotkey}`; });
      }
      return el('label', { class: 'cp-toggle' }, [name, input]);
    }
    const input = el('input', { type: 'range', min: c.min, max: c.max, step: c.step, 'data-key': c.key });
    const out = el('output');
    const digits = c.step < 1 ? 2 : 0;
    input.addEventListener('input', () => api.set(c.key, Number(input.value)));
    input.addEventListener('pointerup', () => input.blur());
    syncers.push((s) => {
      input.value = s[c.key];
      out.textContent = Number(s[c.key]).toFixed(digits) + (c.unit || '');
    });
    return el('label', { class: 'cp-slider' }, [el('span', {}, [el('span', { text: c.label }), out]), input]);
  }

  function section(title, children, open = true) {
    const d = el('details', {}, [el('summary', { text: title }), el('div', { class: 'cp-body' }, children)]);
    d.open = open;
    return d;
  }

  const views = api.viewpoints.map((name, i) => {
    const b = el('button', { type: 'button', class: 'cp-view', text: name.replace(/\s*\(.*\)$/, '') });
    b.addEventListener('click', () => { api.goTo(i); release(b); });
    syncers.push((s) => b.classList.toggle('active', s.viewpoint === i));
    return b;
  });

  const passSelect = el('select', { 'data-key': 'debugPass' },
    api.passes.map((name, i) => el('option', { value: i, text: name })));
  passSelect.addEventListener('change', () => { api.set('debugPass', Number(passSelect.value)); passSelect.blur(); });
  syncers.push((s) => { passSelect.value = s.debugPass; });

  const passLabel = el('span', { text: 'Render pass (Alt+V)' });
  syncers.push((s) => { passLabel.textContent = s.inspector ? 'Render pass (V)' : 'Render pass (Alt+V)'; });

  const keyList = el('div', { class: 'cp-keylist' });
  let keyMode = null;
  syncers.push((s) => {
    const mode = s.inspector ? 'inspector' : 'gameplay';
    if (mode === keyMode) return;
    keyMode = mode;
    keyList.replaceChildren(...(s.inspector ? KEYS_INSPECTOR : KEYS_GAMEPLAY)
      .map(([k, what]) => el('div', { class: 'cp-key' }, [el('kbd', { text: k }), el('span', { text: what })])));
  });

  const soundNote = el('p', { class: 'cp-note' });
  api.sound.ready.then(() => {
    const n = api.sound.loadedCount();
    soundNote.textContent = n
      ? `${n} sound${n === 1 ? '' : 's'} connected.`
      : 'No audio files yet. See audio/README.md to add some.';
  });

  const reset = el('button', { type: 'button', class: 'cp-reset', text: 'Reset everything' });
  reset.addEventListener('click', () => { api.reset(); release(reset); });

  // New game: wipes saved puzzle progress. A second click within a few seconds confirms.
  const newGame = el('button', { type: 'button', class: 'cp-newgame', text: 'New game' });
  let armed = 0;
  newGame.addEventListener('click', () => {
    if (!armed) {
      newGame.textContent = 'Click again to start over';
      armed = setTimeout(() => { armed = 0; newGame.textContent = 'New game'; }, 4000);
      release(newGame);
      return;
    }
    clearTimeout(armed);
    api.newGame();
  });

  const close = el('button', { type: 'button', class: 'cp-close', 'aria-label': 'Hide controls', text: '›' });
  const open = el('button', { type: 'button', class: 'cp-open', 'aria-label': 'Show controls' }, [
    el('span', { text: '‹' }), el('span', { text: 'Controls' }),
  ]);

  const panel = el('aside', { class: 'cp' }, [
    el('header', {}, [
      el('div', {}, [el('h1', { text: 'Candlelight Manor' }), el('span', { id: 'hud-fps', text: '-- FPS' })]),
      close,
    ]),
    el('div', { class: 'cp-scroll' }, [
      section('Viewpoints', views),
      ...SECTIONS.map(([title, items]) => section(title, items.map(control))),
      section('Sound', [
        control({ key: 'soundOn', label: 'Sound' }),
        control({ key: 'volume', label: 'Volume', min: 0, max: 1, step: 0.05 }),
        soundNote,
      ], false),
      section('Developer', [
        control({ key: 'inspector', label: 'Inspector mode (dev hotkeys)', hotkey: 'M' }),
        el('label', { class: 'cp-select' }, [passLabel, passSelect]),
      ], false),
      section('Keys', [keyList], false),
      reset,
      newGame,
    ]),
  ]);
  root.append(panel, open);

  const STORE = 'manor-panel-collapsed';
  function setCollapsed(on) {
    root.classList.toggle('collapsed', on);
    try { localStorage.setItem(STORE, on ? '1' : '0'); } catch {}
  }
  close.addEventListener('click', () => { setCollapsed(true); release(close); });
  open.addEventListener('click', () => { setCollapsed(false); release(open); });
  let saved = null;
  try { saved = localStorage.getItem(STORE); } catch {}
  setCollapsed(saved === '1');

  function sync() {
    const s = api.get();
    for (const f of syncers) f(s);
  }
  sync();

  return { sync, toggle: () => setCollapsed(!root.classList.contains('collapsed')) };
}
