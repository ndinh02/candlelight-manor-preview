import * as THREE from 'three';
import { CODE, ITEM, TARGET, EVENT, CLUE, announceClue } from './puzzleConfig.js';
import { buildDrawer, DESK } from './puzzleProps.js';

/**
 * The escape puzzle's core: state and saved progress, the rules for using an item on something, the desk drawer,
 * the brass box and its dial panel, the notes, and the ending. Clues come in through window events
 * (see puzzleConfig.js); this file never decides what lights up a painting.
 */

let STORE = 'manor-progress'; // the full campaign keeps a save of its own: 'manor-progress-full'
const VERSION = 1;

/** What the player reads. Plain and short for mechanics (see PUZZLE.md); the one poetic line is the nudge. */
const TEXT = {
  doorLocked: 'The door is locked. The keyhole has a double bow.',
  drawerLocked: 'Locked. A small, plain lock.',
  pickDoor: 'The pick is too slight for this lock.',
  noFit: 'It does not fit.',
  nothing: 'Nothing to use it on here.',
  drawerOpened: 'The pick catches. The drawer slides open.',
  drawerAlready: 'The drawer is already open.',
  boxWrong: 'Nothing gives.',
  boxOpened: 'The lid lifts. A key lies inside.',
  doorTitle: 'Locked door',
  doorNote: 'The keyhole has a double bow.',
  nudgeTitle: 'The four wheels',
  nudge: 'Four wheels wait for the number the house paints but never says. The lady in the parlour keeps it. She shows it to a hard light that comes at her sideways, and to nothing gentler.',
  doorSealed: 'Three brass seals clamp the bolt from within.',
  keyTooSmall: 'Three brass seals clamp the bolt from within. One small key will not move them.',
  masonOnDoor: 'It turns nothing. This lock is waiting for finer work.',
  sealedTitle: 'Sealed front door',
  sealedNote: 'Three brass seals clamp the front door\'s bolt from within. The plate over the lock is cut with a leaping hare.',
  endFull: 'Midnight has been and gone. Behind you, one after another, the clocks begin to go. It is getting light.',
  end: 'You step out. The house lets its breath go.',
};

/** The use rules: item id, then target id. A function runs the effect; a string is the one line why not. */
function makeRules(actions) {
  return {
    [ITEM.pick]: { [TARGET.drawer]: actions.openDrawer, [TARGET.door]: TEXT.pickDoor, [TARGET.box]: TEXT.noFit },
    [ITEM.key]: { [TARGET.door]: actions.openDoor, [TARGET.drawer]: TEXT.noFit, [TARGET.box]: TEXT.noFit },
  };
}

export function loadProgress(full = false) {
  STORE = full ? 'manor-progress-full' : 'manor-progress';
  const fresh = { v: VERSION, bag: [], drawerOpen: false, boxOpen: false, wrongTries: 0, nudged: false, notes: [], doorOpen: false, endSeen: false, taken: [], stacks: {}, guns: {}, hp: 100, introSeen: false, worldEvents: {}, portals: {}, wing2: {}, wing3: {}, ledger: null };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!raw || raw.v !== VERSION) return fresh;
    const played = !!(raw.bag?.length || raw.notes?.length || raw.doorOpen); // a save from before there was an opening
    return { ...fresh, introSeen: played, ...raw, worldEvents: { ...raw.worldEvents }, portals: { ...raw.portals }, wing2: { ...raw.wing2 }, wing3: { ...raw.wing3 }, bag: [].concat(raw.bag ?? []), taken: [].concat(raw.taken ?? []), stacks: { ...raw.stacks }, guns: { ...raw.guns }, notes: [].concat(raw.notes ?? []) };
  } catch {
    return fresh;
  }
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function createPuzzle({ scene, hud, interact, bag, sound, items, door, materials, progress, full = false }) {
  const state = progress;
  const byId = (id) => items.find((d) => d.id === id);
  const keyDef = byId(ITEM.key);
  const drawer = buildDrawer(materials);
  scene.add(drawer.group);

  // ---------------------------------------------------------------- tweens
  const tweens = [];
  function tween(seconds, apply, done) {
    const dur = reduceMotion() ? 0.001 : seconds;
    tweens.push({ t: 0, dur, apply, done });
  }
  function update(dt) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      tw.t = Math.min(tw.dur, tw.t + dt);
      tw.apply(tw.t / tw.dur);
      if (tw.t >= tw.dur) { tweens.splice(i, 1); tw.done?.(); }
    }
  }

  // ---------------------------------------------------------------- persistence
  function save() {
    state.bag = bag.ids().filter((id) => !byId(id)?.startInBag);
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch {}
  }
  function clearSave() {
    try { localStorage.removeItem(STORE); } catch {}
  }

  const say = (text, ms = 3600) => bag.toast(text, ms);

  // ---------------------------------------------------------------- targets
  function tag(root, def) {
    // Non-enumerable: Object3D.clone() JSON-copies userData.
    Object.defineProperty(root.userData, 'examine', { value: def, configurable: true, writable: true });
    return root;
  }

  // The door, its lock and its knocker. Door and lock answer with a line; the knocker has an examine card.
  function inspectDoor() {
    sound.play('door-locked');
    say(full ? TEXT.doorSealed : TEXT.doorLocked);
    announceClue(CLUE.door, full ? TEXT.sealedTitle : TEXT.doorTitle, full ? TEXT.sealedNote : TEXT.doorNote);
    return true;
  }
  const doorDef = { name: 'Door', verb: 'Inspect', targetId: TARGET.door, text: '', activate: inspectDoor, view: { yaw: 0.4, pitch: 0.2 } };
  const lockDef = { name: 'Lock', verb: 'Inspect', targetId: TARGET.door, text: '', activate: inspectDoor, view: { yaw: 0.4, pitch: 0.2 } };
  const knockerDef = {
    name: 'Brass hare knocker', targetId: 'knocker', view: { yaw: 0.8, pitch: 0.12 },
    text: 'A hare with its ears rubbed bright. It hangs from them, and nobody on the other side has answered in years.',
  };
  const doorRoots = [door.leaf, door.lock, door.knocker];
  tag(door.leaf, doorDef);
  tag(door.lock, lockDef);
  tag(door.knocker, knockerDef);

  // The desk drawer.
  const drawerDef = {
    name: 'Drawer', targetId: TARGET.drawer, view: { yaw: 0.3, pitch: 0.5 },
    get verb() { return state.drawerOpen ? 'Examine' : 'Locked'; },
    text: 'The desk\'s centre drawer, pulled out. A brass box lies in it.',
    activate() {
      if (state.drawerOpen) return false;
      sound.play('door-locked');
      say(TEXT.drawerLocked);
      return true;
    },
  };
  tag(drawer.body, drawerDef);

  // The brass box. Closed: a click opens the dial panel. Open: it examines like any object.
  const boxDef = {
    name: 'Brass box', targetId: TARGET.box, view: { yaw: 0.45, pitch: 0.45 },
    get verb() { return state.boxOpen ? 'Examine' : 'Turn the dials'; },
    get text() {
      return state.boxOpen
        ? 'A small brass box with four dials, its lid open. The wheels are set to the number that opened it.'
        : 'A small brass box with four dials. The wheels turn, ten digits each.';
    },
    activate() {
      if (state.boxOpen) return false;
      openDials();
      return true;
    },
  };
  tag(drawer.box.group, boxDef);

  interact.addTarget(door.leaf);
  interact.addTarget(door.lock);
  interact.addTarget(door.knocker);
  interact.addTarget(drawer.body);

  // ---------------------------------------------------------------- the drawer
  function placeBoxTarget() {
    drawer.box.group.visible = true;
    drawer.group.updateWorldMatrix(true, true);
    interact.addTarget(drawer.box.group);
    interact.addTarget(drawer.body); // its bounds moved with the slide
  }

  function openDrawer() {
    if (state.drawerOpen) { say(TEXT.drawerAlready); return false; }
    state.drawerOpen = true;
    save();
    sound.play('pick-use');
    say(TEXT.drawerOpened);
    setTimeout(() => sound.play('drawer-open'), reduceMotion() ? 0 : 450);
    tween(1.0, (t) => drawer.setSlide(t), placeBoxTarget);
    return true;
  }

  // ---------------------------------------------------------------- the box and its key
  function showKeyInBox() {
    if (!keyDef || bag.ids().includes(ITEM.key) || state.doorOpen) return;
    const obj = keyDef.object;
    drawer.group.updateWorldMatrix(true, true);
    const p = new THREE.Vector3(0.0, 0.0335, 0.004);
    drawer.box.group.localToWorld(p);
    keyDef.place = { pos: p.toArray(), rotY: 0.3 };
    obj.position.copy(p);
    obj.rotation.set(0, 0.3, 0);
    tag(obj, keyDef);
    obj.visible = true;
    if (!obj.parent) scene.add(obj);
    interact.addTarget(obj);
  }

  function openBox(instant = false) {
    state.boxOpen = true;
    save();
    if (instant) { drawer.box.setLid(1); showKeyInBox(); return; }
    sound.play('box-open');
    tween(0.9, (t) => drawer.box.setLid(t), () => { showKeyInBox(); say(TEXT.boxOpened); });
  }

  // ---------------------------------------------------------------- the dial panel (docked left)
  const dialPanel = el('aside', 'pz-panel');
  dialPanel.tabIndex = -1;
  dialPanel.setAttribute('role', 'dialog');
  dialPanel.setAttribute('aria-label', 'Brass box dials');
  const wheelsEl = el('div', 'pz-wheels');
  const msg = el('p', 'pz-msg');
  msg.setAttribute('role', 'status');
  const digits = [0, 0, 0, 0];
  let sel = 0;
  let dialOpen = false;
  const wheelEls = [0, 1, 2, 3].map((i) => {
    const w = el('div', 'pz-wheel');
    const up = el('button', 'pz-step', '▲');
    const down = el('button', 'pz-step', '▼');
    const out = el('output', 'pz-digit', '0');
    up.type = down.type = 'button';
    up.setAttribute('aria-label', `Wheel ${i + 1} up`);
    down.setAttribute('aria-label', `Wheel ${i + 1} down`);
    const keep = (e, b) => { if (e.detail !== 0) b.blur(); };
    up.addEventListener('click', (e) => { select(i); turn(i, 1); keep(e, up); });
    down.addEventListener('click', (e) => { select(i); turn(i, -1); keep(e, down); });
    out.addEventListener('click', () => select(i));
    w.append(up, out, down);
    wheelsEl.append(w);
    return { w, out };
  });
  const tryBtn = el('button', 'ix-btn primary', 'Try');
  const closeBtn = el('button', 'ix-btn', 'Close');
  tryBtn.type = closeBtn.type = 'button';
  tryBtn.addEventListener('click', (e) => { tryCode(); if (e.detail !== 0) tryBtn.blur(); });
  closeBtn.addEventListener('click', () => closeDials());
  const actions = el('div', 'ix-actions');
  actions.append(tryBtn, closeBtn);
  dialPanel.append(
    el('h2', '', 'Brass box'),
    el('p', 'pz-sub', 'Four wheels, ten digits each.'),
    wheelsEl, msg, actions,
    el('p', 'ix-hint', '0-9 set a wheel · arrows turn and move · Enter to try · Esc to close'),
  );
  hud.append(dialPanel);

  function paintWheels() {
    wheelEls.forEach(({ w, out }, i) => {
      out.textContent = String(digits[i]);
      w.classList.toggle('sel', i === sel);
    });
    drawer.box.setDigits(digits);
  }
  function select(i) { sel = Math.max(0, Math.min(3, i)); paintWheels(); }
  function turn(i, dir) {
    digits[i] = (digits[i] + dir + 10) % 10;
    sound.play('dial-click');
    msg.textContent = '';
    paintWheels();
  }
  function setDigit(i, d) {
    digits[i] = d;
    sound.play('dial-click');
    msg.textContent = '';
    paintWheels();
  }

  function openDials() {
    if (dialOpen || state.boxOpen) return;
    document.exitPointerLock?.();
    if (bag.isOpen()) bag.setOpen(false);
    dialOpen = true;
    dialPanel.classList.add('on');
    msg.textContent = '';
    sel = 0;
    paintWheels();
    // So Tab walks the panel's buttons, not the page behind it. After a beat: a panel that is still fading in cannot take focus.
    setTimeout(() => { if (dialOpen) dialPanel.focus({ preventScroll: true }); }, 60);
  }
  function closeDials() {
    if (!dialOpen) return;
    dialOpen = false;
    dialPanel.classList.remove('on');
    if (dialPanel.contains(document.activeElement)) document.activeElement.blur();
  }

  function tryCode() {
    if (state.boxOpen) return;
    const code = digits.join('');
    if (code === CODE) {
      msg.textContent = '';
      closeDials();
      openBox();
      return;
    }
    state.wrongTries += 1;
    sound.play('box-wrong');
    msg.textContent = TEXT.boxWrong;
    wheelsEl.classList.remove('shake');
    void wheelsEl.offsetWidth;
    wheelsEl.classList.add('shake');
    // The nudge lands once, after three wrong tries, and stays in the notes.
    if (state.wrongTries >= 3 && !state.nudged) {
      state.nudged = true;
      announceClue(CLUE.box, TEXT.nudgeTitle, TEXT.nudge);
    }
    save();
  }

  /** Returns true if the key was used by the dial panel and the rest of the app should ignore it. */
  function handleKey(e) {
    if (!dialOpen) return false;
    if (e.code === 'Escape') { closeDials(); return true; }
    if (e.code === 'Tab') return true; // keep the browser's focus order inside the panel; do not toggle the bag
    const onButton = document.activeElement?.tagName === 'BUTTON';
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (!onButton) { e.preventDefault(); tryCode(); }
      return true;
    }
    if (e.repeat) { e.preventDefault(); return true; }
    const digit = /^(Digit|Numpad)(\d)$/.exec(e.code);
    if (digit) {
      e.preventDefault();
      setDigit(sel, Number(digit[2]));
      select(sel < 3 ? sel + 1 : 0); // after the fourth wheel, wrap: a second typed code starts again at wheel 1
    } else if (e.code === 'ArrowLeft') { e.preventDefault(); select(sel - 1); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); select(sel + 1); }
    else if (e.code === 'ArrowUp') { e.preventDefault(); turn(sel, 1); }
    else if (e.code === 'ArrowDown') { e.preventDefault(); turn(sel, -1); }
    else if (e.code === 'Backspace') { e.preventDefault(); setDigit(sel, 0); select(sel - 1); }
    return true;
  }
  // A click on the room behind the panel closes it, like the bag.
  document.getElementById('viewport')?.addEventListener('mousedown', () => closeDials());

  // ---------------------------------------------------------------- use mode
  let using = null; // the item def being used
  const rules = makeRules({ openDrawer, openDoor });
  if (full) {
    // The brass key still belongs to a door, only not to this one.
    door.setFull();
    rules[ITEM.key][TARGET.door] = TEXT.keyTooSmall;
    rules[ITEM.masonKey] = { [TARGET.door]: TEXT.masonOnDoor };
    rules[ITEM.hare_signet_key] = { [TARGET.door]: openDoor };
  }
  const hasUse = (id) => !!rules[id];

  /** Apply `itemId` to `targetId` (either may be unknown). Returns { ok, message }. Also what a touch or gamepad UI should call. */
  function useItem(itemId, targetId) {
    const row = rules[itemId];
    if (!row) return { ok: false, message: TEXT.nothing };
    if (!targetId) return { ok: false, message: TEXT.nothing };
    const rule = row[targetId] ?? TEXT.noFit;
    if (typeof rule === 'string') {
      sound.play('door-locked');
      return { ok: false, message: rule };
    }
    const ok = rule();
    return { ok, message: '' };
  }

  /** Enter use mode for an item def (from the Use button; touch and gamepad can call this too). */
  function beginUse(def) {
    if (!hasUse(def.id)) return;
    using = def;
    interact.setUseMode({
      label: (hit) => (hit ? `Use ${def.name} on ${hit.def.name}` : `Use ${def.name} on…`),
      apply: (hit) => {
        const r = useItem(def.id, hit.def.targetId);
        if (r.message) say(r.message);
        if (r.ok) endUse();
      },
      cancel: endUse,
    });
  }
  function endUse() {
    using = null;
    interact.setUseMode(null);
  }

  // ---------------------------------------------------------------- the ending
  const flood = el('div', 'pz-flood');
  document.body.append(flood);
  const endCard = el('aside', 'pz-end');
  endCard.setAttribute('role', 'dialog');
  endCard.setAttribute('aria-label', 'The end');
  const endActions = el('div', 'ix-actions');
  const againBtn = el('button', 'ix-btn primary', 'Play again');
  const stayBtn = el('button', 'ix-btn', 'Stay and look around');
  againBtn.type = stayBtn.type = 'button';
  const houseBtn = el('button', 'ix-btn', 'Enter the whole house');
  houseBtn.type = 'button';
  houseBtn.addEventListener('click', () => { const u = new URL(location.href); u.search = '?mode=full'; location.href = u; });
  againBtn.addEventListener('click', () => newGame());
  stayBtn.addEventListener('click', () => {
    endCard.classList.remove('on');
    state.endSeen = true;
    save();
    stayBtn.blur();
  });
  endActions.append(againBtn, stayBtn);
  if (!full) endActions.append(houseBtn);
  endCard.append(el('h2', '', full ? 'Morning' : 'Out'), el('p', '', full ? TEXT.endFull : TEXT.end), endActions);
  hud.append(endCard);

  function retireDoorTargets() {
    for (const r of doorRoots) interact.removeTarget(r);
  }

  function openDoor() {
    if (state.doorOpen) return false;
    state.doorOpen = true;
    const used = full ? byId(ITEM.hare_signet_key) : keyDef;
    if (used) bag.remove(used);
    save();
    sound.play('key-turn');
    retireDoorTargets();
    const fast = reduceMotion();
    setTimeout(() => sound.play('door-open'), fast ? 0 : 500);
    // Swing, then a warm white flood that settles while the end card comes in.
    const swing = () => tween(1.6, (t) => door.setOpen(t));
    if (full) { sound.play('door-bolt', { pitch: 1.3 }); tween(0.9, (t) => door.setSeals(t), swing); flood.classList.add('dawn'); } else swing();
    if (fast) { showEnd(); return true; }
    flood.style.transition = 'opacity 1.4s ease-in';
    setTimeout(() => { flood.style.opacity = '0.96'; }, 450);
    setTimeout(() => {
      flood.style.transition = 'opacity 3.2s ease-out';
      flood.style.opacity = '0';
      showEnd();
    }, 2200);
    return true;
  }

  function showEnd() {
    if (bag.isOpen()) bag.setOpen(false);
    endCard.classList.add('on');
  }

  function newGame() {
    clearSave();
    location.reload();
  }

  // ---------------------------------------------------------------- notes and gifts
  function addNote(detail) {
    const id = detail?.id;
    if (!id || state.notes.some((n) => n.id === id)) return;
    state.notes.push({ id, title: String(detail.title ?? ''), text: String(detail.text ?? '') });
    save();
    bag.setNotes(state.notes, true);
    bag.toast('Note added');
    sound.play('note-added');
  }
  window.addEventListener(EVENT.clue, (e) => addNote(e.detail));

  function give(id) {
    const def = byId(id);
    if (!def || (!def.stack && bag.ids().includes(id))) return false;
    if (!(def.stack ? bag.addStack(def) : bag.add(def))) return false;
    sound.play('pickup');
    save();
    return true;
  }
  window.addEventListener(EVENT.give, (e) => give(e.detail?.id));

  // ---------------------------------------------------------------- restore saved progress
  bag.setNotes(state.notes, false);
  if (state.drawerOpen) {
    drawer.setSlide(1);
    placeBoxTarget();
  }
  if (state.boxOpen) {
    digits.splice(0, 4, ...CODE.split('').map(Number));
    drawer.box.setDigits(digits);
    drawer.box.setLid(1);
    showKeyInBox();
  }
  if (state.doorOpen) {
    door.setSeals(1);
    door.setOpen(1);
    retireDoorTargets();
    if (!state.endSeen) showEnd();
  }

  return {
    movers: [drawer.group], // for the ray queries: it slides
    addRules(itemId, targets) { rules[itemId] = { ...rules[itemId], ...targets }; },
    say, tween,
    update, handleKey, save, newGame, give, useItem, beginUse, endUse, hasUse,
    onTaken: (def) => { if (!state.taken.includes(def.id)) state.taken.push(def.id); save(); },
    isModal: () => dialOpen,
    isUsing: () => !!using,
    snapshot: () => ({
      ...JSON.parse(JSON.stringify(state)),
      bag: bag.ids(),
      dialOpen,
      using: using?.id ?? null,
      doorLeafAngle: door.pivot.rotation.y,
      drawerSlide: drawer.slide.position.z,
      keyInRoom: !!keyDef?.object.parent,
      desk: DESK.pos,
    }),
  };
}
