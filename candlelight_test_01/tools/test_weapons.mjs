#!/usr/bin/env node
/** Checks the weapon rules in engine/src/weapons.js against bible 02 §2.2–2.3. No browser needed. */
import assert from 'node:assert/strict';
import { WEAPONS, STACKS, createWeapon, createAim, createRecoil, createShove, damageAt, SHOVE } from '../engine/src/weapons.js';

const DT = 1 / 120;
const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b} ± ${e}`);
const pocket = (n) => ({ n, get() { return this.n; }, take(_, k) { const t = Math.min(k, this.n); this.n -= t; return t; } });
const def = WEAPONS.revolver_webley;
const make = (loaded, spare) => { const log = [], p = pocket(spare); return { log, p, w: createWeapon(def, p, (e) => { log.push(e); }, { loaded }) }; };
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
  'every gun has a carry limit for its ammunition'() { for (const d of Object.values(WEAPONS)) assert.ok(STACKS[d.ammo].max > 0); },
};
let bad = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}
process.exit(bad ? 1 : 0);
