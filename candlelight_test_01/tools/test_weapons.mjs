#!/usr/bin/env node
/** Checks the weapon rules in engine/src/weapons.js against bible 02 §2.2–2.3. No browser needed. */
import assert from 'node:assert/strict';
import { WEAPONS, STACKS, createWeapon, createAim, createRecoil, createShove, createWeaponSpring, damageAt, staggerAt, useTonic, SHOVE, TONIC_HP, MAX_HP } from '../engine/src/weapons.js';
import { createGameState } from '../engine/src/gameState.js';

const DT = 1 / 120;
const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b} ± ${e}`);
const pocket = (n) => ({ n, get() { return this.n; }, take(_, k) { const t = Math.min(k, this.n); this.n -= t; return t; } });
const def = WEAPONS.revolver_webley;
const makeFor = (wdef, loaded, spare) => { const log = [], p = pocket(spare); return { log, p, w: createWeapon(wdef, p, (e) => { log.push(e); }, { loaded }) }; };
const make = (loaded, spare) => makeFor(def, loaded, spare);
const run = (w, until, max = 10) => { let t = 0; while (!until() && t < max) { w.update(DT); t += DT; } return t; };

const tests = {
  'fires 0.08 s after the pull, then every 0.58 s'() {
    const { w, log } = make(6, 0);
    w.pull();
    near(run(w, () => log.includes('fire')), 0.08);
    let shots = 1, t = 0;
    while (t < 0.58 * 5 + 0.05) { if (w.pull()) shots++; w.update(DT); t += DT; }
    assert.equal(log.filter((e) => e === 'fire').length, 6);
    assert.equal(w.loaded, 0); assert.equal(shots, 6);
  },
  'an empty gun clicks'() { const { w, log } = make(0, 0); w.pull(); assert.deepEqual(log, ['dry']); },
  'a full reload takes 4.42 s and six rounds'() {
    const { w, p } = make(0, 24);
    w.reload();
    near(run(w, () => w.phase === 'idle'), 4.42);
    assert.equal(w.loaded, 6); assert.equal(p.n, 18);
  },
  'cancelling after two rounds keeps exactly two'() {
    const { w, p, log } = make(0, 24);
    w.reload();
    run(w, () => log.filter((e) => e === 'round').length === 2);
    for (let i = 0; i < 20; i++) w.update(DT); // part way into the third
    assert.ok(w.cancelReload());
    run(w, () => w.phase === 'idle');
    assert.equal(w.loaded, 2); assert.equal(p.n, 22);
  },
  'live rounds are kept and spare ones run out'() {
    const { w, p } = make(3, 2);
    w.reload(); run(w, () => w.phase === 'idle');
    assert.equal(w.loaded, 5); assert.equal(p.n, 0);
  },
  'R on a full gun looks at the cylinder and changes nothing'() {
    const { w, log } = make(6, 5);
    w.reload(); assert.equal(w.phase, 'inspect'); assert.equal(log[0], 'inspect');
    assert.ok(w.pull(), 'pulling the trigger breaks the inspection off');
  },
  'long frames do not skip rounds'() { const { w } = make(0, 24); w.reload(); w.update(4.43); assert.equal(w.loaded, 6); assert.equal(w.phase, 'idle'); },
  'damage falls to 0.55 at 22 m and the head takes 2.6 times'() {
    assert.equal(damageAt(def, 5), 38); near(damageAt(def, 22), 38 * 0.55); near(damageAt(def, 5, 'head'), 98.8);
  },
  'the reticle closes from 2.6 to 0.35 degrees in 0.85 s and opens when moving'() {
    const a = createAim();
    a.update(1e-6, def, { aiming: true, moving: false }); near(a.spread, 2.6);
    for (let t = 0; t < 0.86; t += DT) a.update(DT, def, { aiming: true, moving: false });
    near(a.spread, 0.35);
    a.shot(def); a.update(1e-6, def, { aiming: true, moving: false }); near(a.spread, 3.15);
    for (let t = 0; t < 2; t += DT) a.update(DT, def, { aiming: true, moving: false });
    for (let t = 0; t < 0.5; t += DT) a.update(DT, def, { aiming: true, moving: true });
    assert.ok(a.spread > 2.1);
  },
  'recoil peaks at 4.6 degrees, keeps 45% and lets go after 0.6 s'() {
    const r = createRecoil(), D = 180 / Math.PI;
    r.shot(def, () => 0.5);
    let peak = 0;
    for (let t = 0; t < 0.05; t += DT / 4) { r.update(DT / 4); peak = Math.max(peak, r.pitch * D); }
    near(peak, 4.6, 0.12);
    for (let t = 0.05; t < 0.58; t += DT) r.update(DT);
    near(r.pitch * D, 4.6 * 0.45, 0.12);
    for (let t = 0; t < 2; t += DT) r.update(DT);
    near(r.pitch * D, 0, 0.05);
  },
  'pulling down eats the climb before it moves the view'() {
    const r = createRecoil();
    r.shot(def, () => 0.5);
    for (let t = 0; t < 0.3; t += DT) r.update(DT);
    const climb = r.climb;
    assert.equal(r.counter(-climb / 2), 0);
    near(r.climb, climb / 2, 1e-9);
    near(r.counter(-climb), -climb / 2, 1e-9);
  },
  'a missed shove costs 0.65 s and then 0.90 s; a landed one does not'() {
    let lands = false;
    const s = createShove((e) => e === 'shove-hit-test' && lands);
    const span = () => { let t = 0; while (!s.start()) { s.update(DT); t += DT; } return t; };
    s.start(); near(span(), 0.65 + SHOVE.whiff, 0.03);
    lands = true; run(s, () => !s.isBusy()); s.cooldown = 0;
    s.start(); near(span(), 0.65, 0.03);
  },
  'the parry window is 0.24 s and faces forward'() {
    const s = createShove(() => false);
    assert.equal(s.checkParry(), false);
    s.start(); s.update(0.1); assert.equal(s.checkParry(false), false); assert.equal(s.checkParry(), true);
    const late = createShove(() => false); late.start(); late.update(0.25); assert.equal(late.checkParry(), false);
  },
  'coach gun fires 7 buckshot pellets, alerts 34 m, and reloads 2 shells in 2.90 s'() {
    const cg = WEAPONS.coach_gun;
    assert.equal(cg.capacity, 2);
    assert.equal(cg.pellets, 7);
    assert.equal(cg.pelletCone, 2.4);
    assert.equal(cg.noise, 34);
    assert.ok(cg.knockback > 0);
    near(damageAt(cg, 3) * cg.pellets, 98, 0.5);
    near(damageAt(cg, 10) * cg.pellets, 98 * 0.35, 0.5);
    near(staggerAt(cg, 2.5) * cg.pellets, 135, 0.5);
    near(staggerAt(cg, 5.5) * cg.pellets, 70, 0.5);
    const { w, p, log } = makeFor(cg, 0, 8);
    w.reload();
    near(run(w, () => w.phase === 'idle'), 2.90);
    assert.equal(w.loaded, 2); assert.equal(p.n, 6);
    assert.deepEqual(log, ['open', 'round-start', 'round', 'round-start', 'round', 'close', 'ready']);
  },
  'percussion pistol is single-shot, armor-cracking, alerts 26 m, reloads in 4.20 s'() {
    const pp = WEAPONS.percussion_pistol;
    assert.equal(pp.capacity, 1);
    assert.equal(pp.pellets, 1);
    assert.equal(pp.noise, 26);
    near(damageAt(pp, 6, 'torso'), 110, 0.1);
    near(damageAt(pp, 6, 'torso', { armored: true }), 220, 0.1);
    near(damageAt(pp, 6, 'head'), 308, 0.5);
    near(staggerAt(pp, 6, 'head', { armored: true }), 240, 0.5);
    const { w, p, log } = makeFor(pp, 1, 4);
    w.pull();
    near(run(w, () => log.includes('fire')), 0.11);
    run(w, () => w.phase === 'idle');
    assert.equal(w.loaded, 0);
    w.reload();
    near(run(w, () => w.phase === 'idle'), 4.20);
    assert.equal(w.loaded, 1); assert.equal(p.n, 3);
  },
  'laudanum tonic clamps to max HP and refuses to waste at full health'() {
    assert.equal(TONIC_HP, 55);
    const full = useTonic(MAX_HP, 2);
    assert.equal(full.ok, false); assert.equal(full.count, 2); assert.equal(full.reason, 'full');
    const none = useTonic(40, 0);
    assert.equal(none.ok, false); assert.equal(none.hp, 40); assert.equal(none.reason, 'empty');
    const mid = useTonic(30, 2);
    assert.equal(mid.ok, true); assert.equal(mid.hp, 85); assert.equal(mid.count, 1); assert.equal(mid.healed, 55);
    const cap = useTonic(80, 1);
    assert.equal(cap.ok, true); assert.equal(cap.hp, MAX_HP); assert.equal(cap.count, 0); assert.equal(cap.healed, 20);
  },
  'every gun has a carry limit for its ammunition'() { for (const d of Object.values(WEAPONS)) assert.ok(STACKS[d.ammo].max > 0); },
  '6-DOF weapon spring kicks, damps smoothly back to zero, and resets cleanly'() {
    const sp = createWeaponSpring();
    sp.impulse([0, 0.02, 0.05], [0.30, -0.08, 0.12]);
    for (let i = 0; i < 6; i++) sp.update(DT);
    assert.ok(sp.pos[2] > 0.001 && sp.pos[3] > 0.005, `unexpected spring peak: z=${sp.pos[2]}, rx=${sp.pos[3]}`);
    sp.adsKick(true);
    sp.lookSway(20, -10);
    for (let t = 0; t < 2.0; t += DT) sp.update(DT);
    for (let i = 0; i < 6; i++) near(sp.pos[i], 0, 0.002);
    sp.impulse([0.1, 0.1, 0.1], [0.5, 0.5, 0.5]);
    sp.update(DT);
    sp.reset();
    assert.ok(Array.from(sp.pos).every((v) => v === 0));
  },
  'xstate gameState transitions activity and camera modes cleanly'() {
    const gs = createGameState({ mode: 'playing', cameraMode: 'posed' });
    assert.equal(gs.snapshot().backend, 'xstate');
    assert.equal(gs.isUiOpen(), false);
    assert.equal(gs.isPosed(), true);
    gs.sync({ mode: gs.resolveMode({ examining: true }), cameraMode: gs.resolveCameraMode({ posed: false }) });
    assert.equal(gs.isExamining(), true);
    assert.equal(gs.isUiOpen(), false); // examining is distinct from uiOpen panels
    assert.equal(gs.isEnemiesResting(), true);
    assert.equal(gs.isLive(), true);
    gs.sync({ mode: gs.resolveMode({ bag: true }) });
    assert.equal(gs.isUiOpen(), true);
    assert.equal(gs.isEnemiesResting(), true);
    gs.sync({ mode: gs.resolveMode({}) });
    assert.equal(gs.canMove(), true);
    assert.equal(gs.isEnemiesResting(), false);
    gs.stop();
  },
};
let bad = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}
process.exit(bad ? 1 : 0);
