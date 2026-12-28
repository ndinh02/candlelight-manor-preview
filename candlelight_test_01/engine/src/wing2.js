import * as THREE from 'three';
import { CLUE, ITEM, TARGET, announceClue, giveItem } from './puzzleConfig.js';
import { buildOakDoor, tag, SLATE } from './wing2Builder.js';
import { createRakeClue } from './portraitClue.js';
import { emitSound, NOISE } from './ai/soundBus.js';

/**
 * What the doors and things of Wing 2 do. The rooms themselves are in wing2Builder.js, the room graph in portals.js.
 * Everything that must outlast a visit goes in progress.portals, progress.wing2 and progress.ledger.
 */
const SWING_SECONDS = 1.25, LATCH_AFTER = 1.5; // metres from the safe room's door before it draws itself shut

const TEXT = {
  west: 'Locked. No light under it.',
  westKey: 'The double bow fits. The bolt goes back.',
  boltedFar: 'Bolted, from the other side.',
  unbolted: 'The bolt slides back. The way through stays open now.',
  rotunda: 'Iron, and locked. The keyhole is cut for a plain, heavy key.',
  rotundaKey: 'The key turns. The door does not: something heavy is leaning on the other side.',
  masonKey: 'The iron key turns twice. The lock was oiled not long ago.',
  barred: 'Shut fast. Something lies across them on the other side.',
  unbarred: 'The bar comes up out of its cradles.',
  sealed: 'Ledger sealed.',
};

const DOOR_NAMES = { portal_ad: 'West door', portal_de: 'Steward\'s door', portal_df: 'Atelier door', portal_ef: 'Bolted door', portal_dg: 'Iron-bound door', portal_fh: 'Garden door', portal_ag: 'Tall doors', portal_gh: 'Glazed doors', portal_gi: 'Bronze door', portal_bi: 'Bookcase' };

/** The hinged doors, built before the collision map so that physics can know about them. */
export function buildDoors(spec, materials, wing3 = null) { // `wing3`: its own four doors, already built
  const doors = new Map();
  for (const p of spec.portals) {
    if (wing3?.has(p.id)) { doors.set(p.id, wing3.get(p.id)); continue; }
    if (!DOOR_NAMES[p.id] || (p.rooms[1] > 'zone_f' && !wing3 && p.id !== 'portal_dg')) continue;
    doors.set(p.id, buildOakDoor(materials, p, { iron: p.id === 'portal_dg', bolt: ['portal_ef', 'portal_fh'].includes(p.id) ? 1 : 0 }));
  }
  return doors;
}

export function createWing2({ rooms, doors, portals, progress, puzzle, interact, bag, sound, sharedUniforms, spec, physics, revolverHere, full = false }) {
  const wing3 = { relicLine: () => '', bookcaseLine: () => '' }; // main.js fills these in when there is a Wing 3
  const mine = progress.wing2;
  const say = puzzle.say;
  const at = (id, y = 1.1) => { const p = portals.portals.get(id); const mid = (p.lo + p.hi) / 2; return p.axis === 'x' ? [p.wall, y, mid] : [mid, y, p.wall]; };

  // ---------------------------------------------------------------------------------------------------------- doors
  const swing = new Map([...doors.keys()].map((id) => [id, portals.portals.get(id).open]));
  const byHand = new Set(); // doors the player opened themselves: only those close on their own
  const angleOf = (t) => t * t * (3 - 2 * t) * 1.75;
  function pose(id) {
    const t = swing.get(id);
    doors.get(id).setOpen(t);
    // How much of the doorway the leaf leaves free, which is also how much light gets by.
    portals.setOpen(id, t <= 0 ? 0 : Math.min(1, 1 - Math.cos(Math.min(Math.PI / 2, angleOf(t)))));
  }
  const picked = new Map(); // doors the control panel unlocked, and the state each goes back to: never saved
  function setDoor(id, state, { instant = false, looking = false } = {}) {
    if (!portals.setState(id, state)) return false;
    if (!looking) {
      picked.delete(id); // the story has opened it for real
      progress.portals[id] = state === 'open' && portals.portals.get(id).safe_seal ? 'closed' : state;
    }
    doors.get(id)?.setBolt(state === 'bolted' ? 0 : 1);
    if (instant && doors.has(id)) { swing.set(id, state === 'open' ? 1 : 0); pose(id); retarget(id); }
    puzzle.save();
    return true;
  }
  const retarget = (id) => { doors.get(id).group.updateWorldMatrix(true, true); interact.addTarget(doors.get(id).leaf); };

  function open(id) { sound.play('door-open', { pos: at(id), pitch: 0.92 }); emitSound('door', NOISE.door, at(id)); byHand.add(id); setDoor(id, 'open', { looking: picked.has(id) }); }
  function close(id, softly = false) { sound.play('door-bolt', { pos: at(id), gain: softly ? 0.5 : 0.9, pitch: 1.25 }); emitSound('door', softly ? NOISE.door * 0.4 : NOISE.door, at(id)); byHand.delete(id); setDoor(id, 'closed', { looking: picked.has(id) }); }
  const locked = (id, line) => { sound.play('door-locked', { pos: at(id) }); emitSound('rattle', NOISE.rattle, at(id)); say(line); };
  /** Somebody else's hand on it. */
  function openBy(id) { if (portals.portals.get(id).state !== 'closed') return; sound.play('door-open', { pos: at(id), pitch: 0.80 }); setDoor(id, 'open', { looking: picked.has(id) }); }
  function rattle(id) {
    sound.play('door-locked', { pos: at(id), pitch: 0.9 });
    puzzle.tween(0.9, (t) => doors.get(id).setRattle(0.003 * Math.sin(t * 40) * (1 - t), 0.6 * Math.sin(t * Math.PI) * Math.abs(Math.sin(t * 14))), () => doors.get(id).setRattle(0, 0));
  }

  /** For looking around: every lock, bolt and bar in the house gives way, and `false` puts them back. */
  let unlocked = false;
  function unlockAll(on) {
    if (on === unlocked) return;
    unlocked = on;
    if (on) for (const id of doors.keys()) {
      const { state, rooms: [, beyond] } = portals.portals.get(id);
      if (state === 'open' || state === 'closed' || (!full && beyond > 'zone_f')) continue; // the demo has no Wing 3 behind its doors
      picked.set(id, state);
      setDoor(id, 'closed', { looking: true });
    } else for (const [id, state] of [...picked]) { byHand.delete(id); setDoor(id, state, { looking: true }); picked.delete(id); }
  }

  function use(id) {
    const { state } = portals.portals.get(id);
    if (state === 'open') close(id);
    else if (state === 'closed') open(id);
    else if (id === 'portal_ad') locked(id, TEXT.west);
    else if (id === 'portal_dg') locked(id, TEXT.rotunda);
    else if (id === 'portal_gi') locked(id, wing3.relicLine());
    else if (id === 'portal_bi') say(wing3.bookcaseLine());
    else { // bolted or barred from one side
      const bar = id === 'portal_ag';
      if (portals.room() !== portals.portals.get(id).unboltSide) locked(id, bar ? TEXT.barred : TEXT.boltedFar);
      else {
        sound.play('door-bolt', { pos: at(id, 1.42), pitch: bar ? 0.6 : 1 });
        say(bar ? TEXT.unbarred : TEXT.unbolted);
        puzzle.tween(bar ? 1.4 : 0.45, (t) => doors.get(id).setBolt(t), () => open(id));
      }
    }
    return true;
  }
  for (const [id, door] of doors) {
    tag(door.leaf, {
      name: DOOR_NAMES[id], targetId: id === 'portal_ad' ? TARGET.westDoor : id, text: '', view: { yaw: 0.4, pitch: 0.2 },
      get verb() {
        const { state } = portals.portals.get(id);
        if (state === 'bolted' && portals.room() === portals.portals.get(id).unboltSide) return id === 'portal_ag' ? 'Lift the bar' : 'Draw the bolt';
        return { open: 'Close', closed: 'Open' }[state] ?? 'Inspect';
      },
      activate: () => use(id),
    });
    for (const l of door.leaves) physics.addSolidMover(l);
  }
  puzzle.addRules(ITEM.masonKey, {
    portal_dg() {
      sound.play('key-turn', { pos: at('portal_dg') });
      if (!full) say(TEXT.rotundaKey, 5000); else { say(TEXT.masonKey); setDoor('portal_dg', 'closed'); open('portal_dg'); }
      return true;
    },
  });

  // ------------------------------------------------------------------------------------------------------ cloister
  const { d, e, f } = rooms;
  tag(d.statue, { name: 'Sheeted figure', mode: 'closeup', focusDist: 1.65, focusTargetOffset: [0, 0.14, 0], view: { yaw: 0.4, pitch: 0.15 }, text: 'Something tall under Holland cloth, corded hard at the throat so the drape will not slip. The hemp is pale and fresher than the linen it binds.' });
  tag(d.portraits[1], {
    name: 'Portrait, turned', mode: 'closeup', focusDist: 1.15, view: { yaw: 0.35, pitch: 0.1 },
    text: 'Hung face to the plaster, like every frame down this gallery. Pencilled softly across the pine stretcher: "Not until the chapel hour has passed."',
  });
  tag(d.requisition, {
    name: 'Requisition slate', view: { yaw: 0.12, pitch: 0.05 },
    text: 'For the mason: 3 sacks fine plaster, 2 lb brass pin wire, lamp oil, two quarts. Struck through, and below in a hasty clerk\'s hand: "Paid off. He would not wait for his wage, nor stay a night more. Left his irons, left the hare on the shelf. The key he would not yield; he says it lies where the hare was."',
    onExamine: () => announceClue(CLUE.workman_fled, 'The mason would not stay', 'The slate in the cloister says the mason fled his work, left his irons behind, and would not yield the key. "It lies where the hare was." His atelier waits at the north end of the passage.'),
  });

  const cabinetDef = {
    name: 'Walnut cabinet', targetId: 'cabinet', text: '', view: { yaw: 0.4, pitch: 0.1 }, verb: 'Open',
    activate() {
      if (mine.cabinet) return true;
      mine.cabinet = true;
      puzzle.save();
      sound.play('drawer-open', { pos: [-6.95, 1.35, -6.4] });
      puzzle.tween(0.9, (t) => d.setCabinet(t * t * (3 - 2 * t)), () => interact.removeTarget(d.cabinetDoors));
      if (!revolverHere) say('Bare shelves, and a clean outline in the dust where heavy steel once rested.');
      return true;
    },
  };
  tag(d.cabinetDoors, cabinetDef);
  if (mine.cabinet) d.setCabinet(1);

  // ----------------------------------------------------------------------------------------------------- safe room
  const roman = (n) => {
    const map = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let out = '', left = Math.max(1, n);
    for (const [v, s] of map) while (left >= v) { out += s; left -= v; }
    return out;
  };
  const clockMark = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  tag(e.ledger, {
    name: 'Steward\'s ledger', targetId: 'ledger', mode: 'closeup', focusDist: 0.72, verb: 'Seal the page', view: { yaw: 0, pitch: 1.0 },
    get text() {
      const l = progress.ledger;
      if (!l) return 'Heavy rag paper bound in oxblood calfskin, ruled for tallow, wax, and wages. A stick of crimson wax lies waiting beside the blotter.';
      const when = l.at ? ` (${clockMark(l.at)})` : '';
      return `The steward's crimson wax lies dry upon entry ${roman(l.seals)}${when}. The ink holds fast.`;
    },
    activate() {
      const now = Date.now();
      const seals = (progress.ledger?.seals ?? 0) + 1;
      progress.ledger = { seals, room: portals.room(), at: now };
      puzzle.save();
      e.seal.visible = true;
      sound.play('save-quill');
      say(`${TEXT.sealed} Entry ${roman(seals)} · ${clockMark(now)}.`, 4200);
      return true;
    },
  });
  e.seal.visible = !!progress.ledger;
  tag(e.trunk, { name: 'Travelling trunk', mode: 'closeup', focusDist: 1.25, view: { yaw: -1.2, pitch: 0.35 }, text: 'Deep, cedar-dry, and empty, lined with yellowed broadsheets. The steward\'s cipher is branded inside the arched lid. Whatever is laid here keeps safe from the damp.' });
  tag(e.keys, { name: 'Key board', mode: 'closeup', focusDist: 0.82, view: { yaw: 0.15, pitch: 0.05 }, text: 'Seven brass hooks, five heavy keys, and not one fits a door still upright in its frame. The two empty hooks are rubbed brightest at the bend.' });

  // ------------------------------------------------------------------------------------------------------- atelier
  tag(f.slate, {
    name: 'Blackened slate', targetId: TARGET.slate, mode: 'closeup', focusDist: 1.05, view: { yaw: 0.25, pitch: 0.08 },
    text: 'A mason\'s slate, blackened deliberately over a smoking lamp. Under the soot, faint scratches interrupt the matte grain.',
  });
  tag(f.block, { name: 'Unfinished block', mode: 'closeup', focusDist: 1.15, view: { yaw: 0.4, pitch: 0.15 }, text: 'A leaping hare half-freed from pale limestone, stopped at the curve of the shoulders. The tooth-chisel died mid-stroke, white dust still gathered in the notch.' });
  // Points on the drawing that must all catch the light: the struck shelf, the arrow, the ringed hare and the arrows apart.
  const slatePoint = (u, v) => [SLATE.pos[0], SLATE.pos[1] + (v - 0.5) * SLATE.h, SLATE.pos[2] + (u - 0.5) * SLATE.w];
  const slateClue = createRakeClue({ points: [[0.25, 0.55], [0.40, 0.45], [0.72, 0.55], [0.72, 0.30]].map((p) => slatePoint(...p)), n: [-1, 0, 0] });

  // The mould. Two pins low on its rear left hold it shut; the key is in the hollow. Nothing else has to be found first.
  const { mold } = f;
  function partMold() {
    for (const p of mold.pins) p.removeFromParent();
    mold.near.removeFromParent();
  }
  if (mine.mold) partMold();
  if (mine.mold === 'empty') mold.key.removeFromParent();
  const offerKey = (api) => api.action('take-key', 'Take the key', () => {
    if (mine.mold === 'empty') return;
    mine.mold = 'empty';
    api.hide(mold.key);
    mold.key.removeFromParent();
    api.removeAction('take-key');
    api.note('Cold iron, and heavier than it looks.');
    giveItem(ITEM.masonKey);
  }, true);
  tag(mold.group, {
    name: 'Hare mould', targetId: TARGET.mold, view: { yaw: -0.9, pitch: 0.12 },
    get text() {
      return mine.mold === 'empty' ? 'Half a plaster mould. The hollow in it has the shape of a hare, and of a key.'
        : mine.mold ? 'Half a plaster mould. A key lies in the hollow where the hare was.'
          : 'A plaster mould for one of his hares, in two halves and still shut. It is cracked, and it was closed again after it cracked.';
    },
    underDir: [-0.50, -0.08, -0.86],
    onOpen(api) { if (mine.mold === 'open') offerKey(api); },
    onUnderside(api) {
      if (mine.mold) return;
      announceClue(CLUE.mold_seam, 'The seam in the mould', 'Low on the hare\'s left haunch, at the back, two soft brass pins hold the halves of the cracked mould together.');
      api.note('Low on the left haunch two brass pins hold the halves together. They are soft.');
      api.action('pull-pins', 'Pull the pins', () => {
        if (mine.mold) return;
        mine.mold = 'open';
        puzzle.save();
        sound.play('pick-use');
        for (const o of [...mold.pins, mold.near]) api.hide(o);
        partMold();
        api.turnTo({ yaw: 0.3, pitch: 0.1 });
        api.removeAction('pull-pins');
        api.note('The halves part. A key lies in the hollow where the hare was.');
        offerKey(api);
      }, true);
    },
  });

  for (const o of [d.statue, d.portraits[1], d.requisition, e.ledger, e.trunk, e.keys, f.slate, f.block, mold.group]) interact.addTarget(o);
  if (!mine.cabinet) interact.addTarget(d.cabinetDoors);

  // --------------------------------------------------------------------------------------------- saved door states
  for (const id of doors.keys()) {
    const saved = progress.portals[id];
    if (saved) portals.setState(id, saved);
    doors.get(id).setBolt(portals.portals.get(id).state === 'bolted' ? 0 : 1);
    swing.set(id, portals.portals.get(id).state === 'open' ? 1 : 0);
    pose(id);
    retarget(id);
  }

  const slit = spec.zone_f_lights.moon_slit;
  const slitDir = new THREE.Vector3(...slit.dir).normalize();
  const glass = spec.zone_h_lights.moon_glass, glassDir = new THREE.Vector3(...glass.dir).normalize();
  let room = null;

  /** `walking`: the player is on their feet. `moonBusy`: a world event has the moonlight just now. */
  function update(dt, { x, z, walking, moonBusy, moonLevel = 1, torch }) {
    for (const [id, was] of swing) {
      const want = portals.portals.get(id).state === 'open' ? 1 : 0;
      if (was === want) continue;
      const t = want > was ? Math.min(1, was + dt / SWING_SECONDS) : Math.max(0, was - dt / SWING_SECONDS);
      swing.set(id, t);
      pose(id);
      if (t === want) retarget(id);
    }
    // The steward's door draws itself shut behind whoever used it.
    if (byHand.has('portal_de') && walking) {
      const [dx, , dz] = at('portal_de');
      if (swing.get('portal_de') === 1 && Math.hypot(x - dx, z - dz) > LATCH_AFTER) close('portal_de', true);
    }
    const now = portals.room();
    if (now !== room) {
      room = now;
      if (now === 'zone_e' && walking && !mine.safeSeen) { mine.safeSeen = true; puzzle.save(); sound.play('sting-safe-room'); }
    }
    if (!moonBusy) {
      // One moon at a time: the glasshouse's (also seen from the rotunda), or the crack in the atelier's shutter.
      const near = (id) => (portals.visible.has(id) ? portals.depthOf.get(id) : Infinity);
      const slitAt = near('zone_f'), glassAt = near('zone_h'), u = sharedUniforms;
      u.uMoonEnabled.value = glassAt <= slitAt && glassAt < Infinity ? glass.power * moonLevel : slitAt < Infinity ? slit.power : 0;
      if (glassAt <= slitAt) { u.uMoonDir.value.copy(glassDir); u.uMoonBars.value = 2; }
      else {
        u.uMoonOrigin.value.set(...slit.pos);
        u.uMoonDir.value.copy(slitDir);
        u.uMoonExtent.value.set(slit.half_width, slit.half_height, slit.reach);
        u.uMoonBars.value = 0;
      }
    }
    if (slateClue.update({ ...torch, dt })) {
      announceClue(CLUE.atelier_slate, 'Under the soot', 'Light that skims the blackened slate finds the mason\'s drawing: four shelves, the third struck twice, and a hare in a ring that comes apart down the middle.');
    }
  }

  return {
    update, setDoor, unlockAll, unlocked: () => unlocked, openBy, rattle, doors, slateClue, wing3,
    state: () => ({ ...JSON.parse(JSON.stringify(mine)), ledger: progress.ledger, slate: slateClue.state(), swing: Object.fromEntries(swing) }),
  };
}
