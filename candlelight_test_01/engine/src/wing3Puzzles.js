import * as THREE from 'three';
import { CLUE, ITEM, TARGET, announceClue } from './puzzleConfig.js';
import { tag } from './wing2Builder.js';
import { BELLS, HELIOSTAT, PEDESTAL, PLAQUES, POOL, WINCH } from './wing3Builder.js';
import { emitSound } from './ai/soundBus.js';

/**
 * What the things of Wing 3 do (bible 01 §3.3, Act III), full campaign only. Two relics, in either order:
 *   winch       the crank from the glasshouse, three turns, and the clock's weight comes down with the escapement wheel in it
 *   heliostat   the crystal bends the moon on to three stones under the water; their order is the order of the bells
 * Both go into the bronze door. Behind it the watch goes into the cradle, and the last key comes out.
 * Everything that has happened is in progress.wing3, and `restore()` puts the rooms back the way they were left.
 */
const TEXT = {
  winchBare: 'A square iron socket, stripped bare of whatever turned it.',
  winchOn: 'The iron crank bites home on the square spindle.',
  winchDone: 'The lead weight hangs low on slack chains. It will descend no further.',
  weight: 'The great clock\'s lead weight, suspended just beyond a man\'s reach.',
  helioBare: 'A brass claw standing open, shaped for something heavy as a pear.',
  helioOn: 'The claw closes over the cut crystal, and cold moonlight bends clean through it.',
  bellWrong: 'A flat, choked note. The others keep their silence.',
  drained: 'Far beneath the tiles a sluice yields. The dark water draws away.',
  relicNone: 'Two empty sockets in the bronze. One is ringed with teeth, the other cupped deep and round.',
  relicOne: 'One socket holds fast. Its twin still waits.',
  relicSet: 'It settles into the bronze as though it had never left.',
  relicOpen: 'The door answers with one low toll, then yields inward.',
  bookcase: 'Floor to ceiling with leather spines. Along the skirting runs a thin thread of cellar air.',
  lever: 'The bookcase proves false—cold hinges groan behind the oak.',
  cradleBare: 'An empty velvet cradle, sized for a pocket watch, ringed in engraved chain-links.',
  keyHeld: 'The iron collar grips the key by the bow. Force will only bend the shaft.',
  unbound: 'The hands sweep forward to midnight, and the jaws unfasten at last.',
};
const ORDER = BELLS.map((b) => b.id);
const NOISE_WINCH = 13, NOISE_TOLL = 34, NOISE_BELL = 16; // metres
/** Which notch of the twelve throws the light on which stone. Notch 0 points at whoever stands in front of the basin. */
const NOTCH = { 7: 0, 6: 1, 5: 2 };
const smooth = (t) => t * t * (3 - 2 * t);

/** A patch of moonlight with a rim of colours, and what it lies on showing through. */
function patchTexture(mark) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 160;
  const g = c.getContext('2d');
  g.globalCompositeOperation = 'lighter';
  for (const [dx, col] of [[-9, '150,40,20'], [-5, '120,100,20'], [0, '40,150,60'], [5, '20,90,170'], [9, '70,30,170']]) {
    const r = g.createRadialGradient(128 + dx, 80, 20, 128 + dx, 80, 112);
    r.addColorStop(0, `rgba(${col},0.55)`); r.addColorStop(0.72, `rgba(${col},0.42)`); r.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = r; g.setTransform(1, 0, 0, 0.66, 0, 27); g.fillRect(0, -60, 256, 280);
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (mark) {
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = g.strokeStyle = 'rgba(0,0,0,0.80)'; g.lineWidth = 4;
    g.font = '700 68px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(mark, 128, 84);
    g.strokeRect(44, 36, 168, 92);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
const glowing = (map, k) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(0.62 * k, 0.76 * k, k), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

/** A shaft of light: brightest through its middle, thinning toward its far end. */
const beamMaterial = () => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    out float vEdge, vAlong;
    void main() {
      vec4 p = modelViewMatrix * vec4(position, 1.0);
      vec3 n = normalize(normalMatrix * normal);
      vEdge = abs(dot(n, normalize(p.xyz)));
      vAlong = position.z;
      gl_Position = projectionMatrix * p;
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    in float vEdge, vAlong;
    out vec4 fragColor;
    void main() { fragColor = vec4(vec3(0.62, 0.76, 1.0) * 0.045 * vEdge * vEdge * (1.0 - 0.75 * clamp(abs(vAlong), 0.0, 1.0)), 1.0); }
  `,
});

/**
 * `rooms`: what buildWing3 returned. `glowScene`: the additive scene. `moonDir`: the way the glasshouse's moonlight travels.
 */
export function createWing3({ rooms, portals, wing2, progress, puzzle, interact, bag, sound, events, items, scene, glowScene, moonDir }) {
  const mine = Object.assign({ crank: false, winch: 0, prism: false, notch: 0, seen: [], bells: 0, drained: false, wheelSet: false, clapperSet: false, watch: false }, progress.wing3);
  progress.wing3 = mine;
  const { g, h, i } = rooms, { say, tween, save } = puzzle;
  const item = (id) => items.find((d) => d.id === id);
  const has = (id) => progress.taken.includes(id) || bag.ids().includes(id);
  const relics = wing2.doors.get('portal_gi');
  const spend = (id) => { bag.remove(item(id)); save(); };

  /** Sets an item down in the world so that it can be taken like any other. */
  function lay(id, pos, rot = [0, 0, 0]) {
    const def = item(id);
    if (has(id) || def.object.parent) return;
    def.place = { pos, rotY: rot[1] };
    def.object.position.set(...pos);
    def.object.rotation.set(...rot);
    tag(def.object, def);
    def.object.visible = true;
    scene.add(def.object);
    interact.addTarget(def.object);
  }

  // ---------------------------------------------------------------------------------------------------- the winch
  /** `n` turns done, 0..3 with fractions. */
  function poseWinch(n) {
    const k = n / 3, y = THREE.MathUtils.lerp(WINCH.weightTop, WINCH.weightDown, k);
    g.crank.rotation.z = -n * Math.PI * 2;
    g.drum.rotation.x = n * Math.PI * 1.4;
    g.weight.position.y = y;
    g.chain.scale.y = 4.95 - y - 0.42;
    for (const [w, ratio] of g.wheels) w.rotation.z = (n / 3) * 0.227 * ratio; // thirteen degrees of the great wheel
  }
  const poseHatch = (t) => { g.hatch.position.y = 0.23 * smooth(t); };
  const layWheel = () => lay(ITEM.escapement_wheel, [WINCH.weightX, WINCH.weightDown, WINCH.weightZ + 0.186]);
  let turning = false;
  function turnWinch() {
    if (!mine.crank) { sound.play('door-locked', { pos: [WINCH.x, WINCH.y, WINCH.z] }); say(TEXT.winchBare); return true; }
    if (mine.winch >= 3) { say(TEXT.winchDone); return true; }
    if (turning) return true;
    turning = true;
    const from = mine.winch, at = [WINCH.x, WINCH.y, WINCH.z];
    mine.winch += 1; // counted at once: a page closed half-way through a turn loses nothing
    save();
    sound.play('winch-ratchet', { pos: at, priority: 2 });
    emitSound('winch', from ? NOISE_WINCH : NOISE_TOLL, at);
    if (!from) events.trigger('EVT_WINCH_TOLL');
    tween(2.4, (t) => poseWinch(from + smooth(t)), () => {
      turning = false;
      if (mine.winch < 3) return;
      sound.play('chain-groan', { pos: [WINCH.weightX, 1, WINCH.weightZ], pitch: 1.25 });
      interact.removeTarget(g.winch);
      tween(0.9, poseHatch, () => { layWheel(); });
    });
    return true;
  }
  tag(g.winch, {
    name: 'Winch', targetId: TARGET.winch, text: '', view: { yaw: 0.4, pitch: 0.2 },
    get verb() { return mine.crank ? 'Turn the crank' : 'Inspect'; },
    activate: turnWinch,
  });
  puzzle.addRules(ITEM.winch_crank, {
    [TARGET.winch]() {
      mine.crank = true;
      spend(ITEM.winch_crank);
      g.crank.visible = true;
      sound.play('key-turn', { pos: [WINCH.x, WINCH.y, WINCH.z], pitch: 0.7 });
      say(TEXT.winchOn);
      return true;
    },
  });
  tag(g.weight, { name: 'Clock weight', mode: 'closeup', focusDist: 1.15, view: { yaw: 0.2, pitch: 0.1 }, get text() { return mine.winch < 3 ? TEXT.weight : 'Lead, with a bronze hatch in its side. Somebody made a hiding place of it.'; } });
  tag(g.log, {
    name: 'Horologist\'s log', mode: 'closeup', focusDist: 0.72, view: { yaw: 0, pitch: 1.0 }, text: 'A leather working book, left open at the last page inked before the silence fell.',
    read: 'Gave the great wheel back its lead weight. Eleven teeth turned, then it held where it always holds.\n\nMy lord asks at vespers whether it is mended. I answer that it rests.\n\nLifted out the scape wheel and sealed it in the weight, that he may leave it be.\n\nThe three bronze bells in the glasshouse keep a rule of their own. The stair under the cistern holds it: the lowest stone speaks first, the middle second, and the highest last\u2014as a man climbs from the dark. Their names appear only to the cold moon-glass.',
    onRead: () => announceClue(CLUE.chime_order, 'The horologist\'s last page', 'He lifted out the scape wheel and hid it inside the clock\'s own weight. The three bronze bells in the glasshouse speak in the order of the stair under the cistern: the lowest stone first, the highest last. Their names appear only to the cold moon-glass.'),
  });

  // ------------------------------------------------------------------------------------------------ the heliostat
  const [hx, hy, hz] = HELIOSTAT;
  const patches = [null, ...PLAQUES.map((p) => p.mark)].map((mark) => patchTexture(mark));
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.52).rotateX(-Math.PI / 2), glowing(patches[0], 0.42));
  const cone = (r0, r1) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, 1, 20, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2), beamMaterial()); m.renderOrder = 1; return m; };
  const beamIn = cone(0.045, 0.045), beamOut = cone(0.02, 0.22), glow = new THREE.Group();
  glow.name = 'MoonInCrystal'; glow.userData.rooms = ['zone_h'];
  glow.add(patch, beamIn, beamOut);
  glow.visible = false;
  glowScene.add(glow);
  const from = new THREE.Vector3(hx, hy, hz);
  beamIn.position.copy(from); beamIn.lookAt(from.clone().sub(moonDir)); beamIn.scale.z = 4.6;
  const inPool = (x, z) => x > POOL.x0 && x < POOL.x1 && z > POOL.z0 && z < POOL.z1;
  function poseHeliostat(notch, settled = true) {
    const a = (notch * Math.PI) / 6;
    h.arm.rotation.y = a;
    glow.visible = mine.prism;
    if (!mine.prism) return;
    const stone = settled ? NOTCH[((notch % 12) + 12) % 12] : undefined;
    const x = stone === undefined ? hx + Math.sin(a) * 1.42 : PLAQUES[stone].x, z = stone === undefined ? hz + Math.cos(a) * 1.05 : (POOL.z0 + POOL.z1) / 2 + 0.18;
    const y = !inPool(x, z) ? 0.012 : mine.drained ? (stone === undefined ? 0.03 : PLAQUES[stone].y + 0.012) : POOL.water + 0.006;
    patch.position.set(x, y, z);
    patch.material.map = patches[stone === undefined ? 0 : stone + 1];
    beamOut.position.copy(from); beamOut.lookAt(x, y, z); beamOut.scale.z = from.distanceTo(patch.position);
  }
  function lookAtStone() {
    const stone = NOTCH[mine.notch];
    if (stone === undefined || !mine.prism) return;
    const { mark } = PLAQUES[stone];
    if (!mine.seen.includes(mark)) { mine.seen.push(mark); save(); say(`Under the water, cut in marble: ${mark}.`); }
    if (mine.seen.length === PLAQUES.length) announceClue(CLUE.cistern_plaques, 'Three stones under the water', 'Cold light through the crystal finds three stones on a stair in the cistern. VII on the lowest step, IV on the middle one, XI on the highest.');
  }
  let swinging = false;
  function turnHeliostat() {
    if (!mine.prism) { sound.play('dial-click', { pos: HELIOSTAT, pitch: 0.8 }); say(TEXT.helioBare); }
    if (swinging) return true;
    swinging = true;
    const was = mine.notch;
    mine.notch = (was + 1) % 12;
    save();
    sound.play('dial-click', { pos: HELIOSTAT, pitch: 0.62 });
    tween(0.42, (t) => poseHeliostat(was + smooth(t), t === 1), () => { swinging = false; poseHeliostat(mine.notch); lookAtStone(); });
    return true;
  }
  tag(h.heliostat, { name: 'Heliostat', targetId: TARGET.heliostat, text: '', view: { yaw: 0.4, pitch: 0.2 }, verb: 'Turn', activate: turnHeliostat });
  puzzle.addRules(ITEM.crystal_prism, {
    [TARGET.heliostat]() {
      mine.prism = true;
      spend(ITEM.crystal_prism);
      h.prism.visible = true;
      sound.play('dial-click', { pos: HELIOSTAT, pitch: 1.3 });
      say(TEXT.helioOn);
      poseHeliostat(mine.notch);
      lookAtStone();
      return true;
    },
  });

  // ----------------------------------------------------------------------------------------------------- the bells
  const PITCH = { bell_low: 0.62, bell_mid: 0.92, bell_high: 1.32 };
  const layClapper = () => lay(ITEM.chime_clapper, [-10.46 - 0.10, 0.115 + 0.095, (POOL.z0 + POOL.z1) / 2 - 0.36], [0, 0, Math.PI / 2]);
  function poseWater(t) { h.water.position.y = POOL.water - POOL.drop * smooth(t); h.water.visible = t < 1; }
  function strike(b) {
    const at = [b.x, 1.9, b.group.position.z];
    emitSound('bell', NOISE_BELL, at);
    tween(2.6, (t) => { b.swing.rotation.x = 0.42 * Math.sin(t * 17) * (1 - t) * (1 - t); });
    if (mine.drained) { sound.play('bell-bronze', { pos: at, pitch: PITCH[b.id] }); return true; }
    if (ORDER[mine.bells] === b.id) {
      mine.bells += 1;
      sound.play('bell-bronze', { pos: at, pitch: PITCH[b.id], priority: 2 });
      if (mine.bells === ORDER.length) {
        mine.drained = true;
        tween(1.1, () => {}, () => {
          sound.play('sluice-drain', { pos: [hx, 0.3, POOL.z0 + 0.8], priority: 2 });
          say(TEXT.drained);
          tween(4.5, poseWater, () => { poseHeliostat(mine.notch); layClapper(); });
        });
      }
    } else {
      // The low bell always begins, so striking it out of turn starts over instead of failing.
      const again = b.id === ORDER[0];
      mine.bells = again ? 1 : 0;
      sound.play(again ? 'bell-bronze' : 'bell-dull', { pos: at, pitch: PITCH[b.id] });
      if (!again) say(TEXT.bellWrong);
    }
    save();
    return true;
  }
  h.bells.forEach((b, k) => {
    tag(b.group, { name: `Bell ${b.mark}`, targetId: b.id, text: '', view: { yaw: 0.2, pitch: 0 }, verb: 'Strike', activate: () => strike(b) });
    puzzle.addRules(ITEM.chime_clapper, { [b.id]: 'It has a clapper of its own.' });
    b.index = k;
  });

  // ------------------------------------------------------------------------------------------------ the bronze door
  const doorAt = [3.92, 1.3, -15.5];
  function showRelics() { relics.wheel.visible = mine.wheelSet; relics.clapper.visible = mine.clapperSet; }
  function setRelic(which, id) {
    mine[which] = true;
    spend(id);
    showRelics();
    sound.play('key-turn', { pos: doorAt, pitch: 0.6 });
    if (!mine.wheelSet || !mine.clapperSet) { say(TEXT.relicSet); return true; }
    say(TEXT.relicOpen);
    tween(0.9, () => {}, () => {
      sound.play('bell-bronze', { pos: doorAt, pitch: 0.42, priority: 2 });
      emitSound('bell', NOISE_BELL, doorAt);
      wing2.setDoor('portal_gi', 'open');
      sound.play('door-open', { pos: doorAt, pitch: 0.7 });
    });
    return true;
  }
  puzzle.addRules(ITEM.escapement_wheel, { [TARGET.portal_gi]: () => setRelic('wheelSet', ITEM.escapement_wheel) });
  puzzle.addRules(ITEM.chime_clapper, { [TARGET.portal_gi]: () => setRelic('clapperSet', ITEM.chime_clapper) });

  // ------------------------------------------------------------------------------------- the reliquary and the cradle
  const poseLever = (t) => { i.stick.rotation.x = -0.55 + 1.1 * smooth(t); };
  tag(i.lever, {
    name: 'Brass lever', text: '', view: { yaw: 0.3, pitch: 0.1 }, verb: 'Pull',
    activate() {
      if (portals.portals.get('portal_bi').state === 'open') return true;
      sound.play('door-bolt', { pos: [8.1, 1.3, -11.9] });
      tween(0.5, poseLever, () => { wing2.setDoor('portal_bi', 'open'); sound.play('door-open', { pos: [8.8, 1.2, -11.3], pitch: 0.75 }); say(TEXT.lever); });
      interact.removeTarget(i.lever);
      return true;
    },
  });
  tag(i.book, {
    name: 'Confession', mode: 'closeup', focusDist: 0.72, view: { yaw: 0, pitch: 1.0 }, text: 'A calfskin ledger, ruled for sums, though its pages hold none.',
    read: 'Elena went at midnight. I ordered every escapement stilled thirteen minutes before, that the hour might never find its stroke again.\n\nIt has not. Neither has the morning. The beeswax will not spend itself. Those in livery will not lie down.\n\nI have shut the last key in the collar of the wheel, beyond the courage of my own cold hands. Give the honest time back to its brass cradle, and the jaws will unfasten.\n\nLet midnight come round. Forgive what it asked of you to come.',
    onRead: () => announceClue(CLUE.midnight_truth, 'What the Count stopped', 'He stilled every escapement before midnight so that Elena\'s last hour might never come round again, and the house has stood in it ever since. Give the honest time back to the brass cradle at the wheel, and the jaws will unfasten.'),
  });
  const watch = item('watch');
  function seatWatch() {
    const o = watch.object;
    o.visible = true;
    o.position.set(PEDESTAL[0], PEDESTAL[1] - 0.004, PEDESTAL[2] + 0.115);
    o.rotation.set(0, 0, 0);
    scene.add(o);
  }
  function poseCollar(t) {
    const k = smooth(t);
    i.jaws.forEach((j, n) => { const s = n ? 1 : -1; j.position.x = s * (0.012 + 0.075 * k); j.rotation.z = -s * 0.75 * k; });
  }
  const layKey = () => { i.key.visible = false; lay(ITEM.hare_signet_key, [PEDESTAL[0], PEDESTAL[1] + 0.075, PEDESTAL[2] - 0.035]); };
  tag(i.collar, {
    name: 'Tension collar', targetId: TARGET.cradle, text: '', view: { yaw: 0.2, pitch: 0.5 }, verb: 'Inspect',
    activate() { if (mine.watch) return true; sound.play('door-locked', { pos: PEDESTAL, pitch: 1.4 }); say(has('watch') ? TEXT.cradleBare : `${TEXT.keyHeld} Beside it is an empty cradle, the size of a pocket watch.`); return true; },
  });
  puzzle.addRules('watch', {
    [TARGET.cradle]() {
      if (mine.watch) return true;
      mine.watch = true;
      spend('watch');
      seatWatch();
      interact.removeTarget(i.collar);
      events.trigger('EVT_MIDNIGHT_UNBIND');
      // 11:47 to midnight: one tick, a breath, then the rest at a run.
      tween(5.2, (t) => watch.setHands?.(t < 0.12 ? 0 : t < 0.35 ? 1 / 13 : THREE.MathUtils.lerp(1 / 13, 1, smooth((t - 0.35) / 0.65))), () => {
        say(TEXT.unbound, 5000);
        sound.play('pick-use', { pos: PEDESTAL, pitch: 0.7 });
        tween(0.6, poseCollar, layKey);
      });
      return true;
    },
  });

  // --------------------------------------------------------------------------------------------- as it was left
  g.crank.visible = mine.crank;
  poseWinch(mine.winch);
  if (mine.winch >= 3) { poseHatch(1); layWheel(); }
  h.prism.visible = mine.prism;
  poseHeliostat(mine.notch);
  if (mine.drained) { poseWater(1); poseHeliostat(mine.notch); layClapper(); }
  showRelics();
  if (mine.wheelSet && mine.clapperSet) wing2.setDoor('portal_gi', portals.portals.get('portal_gi').state === 'closed' ? 'closed' : 'open', { instant: true });
  if (mine.watch) { seatWatch(); watch.setHands?.(1); poseCollar(1); layKey(); if (has(ITEM.hare_signet_key)) i.key.visible = false; }
  const targets = [g.weight, g.log, h.heliostat, ...h.bells.map((b) => b.group), i.book];
  if (mine.winch < 3) targets.push(g.winch);
  if (!mine.watch) targets.push(i.collar);
  if (portals.portals.get('portal_bi').state === 'open') poseLever(1); else targets.push(i.lever);
  for (const t of targets) interact.addTarget(t);

  let age = 0;
  return {
    TEXT,
    update(dt) {
      if (!glow.visible) return;
      age += dt; // the water keeps the patch from ever standing quite still
      const k = mine.drained ? 0.42 : 0.40 + 0.03 * Math.sin(age * 1.9) + 0.02 * Math.sin(age * 4.3);
      patch.material.color.setRGB(0.62 * k, 0.76 * k, k);
    },
    /** What the bronze door says to someone with empty hands. */
    relicLine: () => (mine.wheelSet || mine.clapperSet ? TEXT.relicOne : TEXT.relicNone),
    bookcaseLine: () => TEXT.bookcase,
    state: () => ({ ...JSON.parse(JSON.stringify(mine)) }),
  };
}
