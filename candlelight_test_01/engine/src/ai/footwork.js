import * as THREE from 'three';

/**
 * Weight and footing on top of recorded clips, for a body whose clips already plant the feet while it walks.
 *   Weight:  he leans into a start, rocks back when he stops, and leans into a corner. Spine and up only, so no foot slides.
 *   Footing: while he stands, each sole stays where it is on the floor. When he turns or settles out of a walk, he steps round, one
 *            foot at a time, instead of turning like a statue on a plate.
 * Reads the movement from `root` itself, so place the body before calling update().
 * The two ideas come from EddizEge/mote (MIT); no code was copied. Numbers are for a heavy 1.78 m body.
 */
const LEAN_PER_ACCEL = 0.055, LEAN_MAX = 0.3, BANK = 0.05, BANK_MAX = 0.13; // rad per m/s2, rad, rad per (rad/s * m/s), rad
const SHARE = { spine: 0.5, chest: 0.5, neck: -0.35, head: -0.35 }; // the head stays nearly level
const REACH = 0.075, TWIST = 0.42, STEP = 0.27, LIFT = 0.05; // m, rad, s, m
const STANDS = new Set(['idle', 'investigate']), WEIGHTY = new Set(['idle', 'investigate', 'walk', 'chase']);
const turnOf = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (t) => t * t * (3 - 2 * t);

export function createFootwork({ root, bone }) {
  const legs = ['l', 'r'].map((s) => ({
    thigh: bone(`thigh_${s}`), shin: bone(`shin_${s}`), foot: bone(`foot_${s}`),
    x: 0, z: 0, yaw: 0, t: -1, fx: 0, fz: 0, fyaw: 0, home: new THREE.Vector3(), homeQ: new THREE.Quaternion(),
  }));
  if (legs.some((l) => !l.thigh || !l.shin || !l.foot)) return null;
  const trunk = Object.entries(SHARE).map(([n, k]) => [bone(n), k]).filter(([b]) => b);

  let seen = false, px = 0, pz = 0, pyaw = 0, vx = 0, vz = 0, turn = 0, stand = 0, held = false, weigh = 0, last = 1;
  const acc = { x: 0, z: 0 }, lean = { x: 0, z: 0, vx: 0, vz: 0 }, up = new THREE.Vector3(0, 1, 0);
  const H = new THREE.Vector3(), K = new THREE.Vector3(), T = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), axis = new THREE.Vector3();
  const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), yq = new THREE.Quaternion();

  /** Turns `bn` by `rot`, given in world space, about its own joint. */
  function turnWorld(bn, rot) {
    bn.parent.getWorldQuaternion(pq);
    bn.quaternion.premultiply(pq).premultiply(rot).premultiply(pq.invert());
    bn.updateMatrixWorld(true);
  }

  /** Two-bone leg: the ankle goes to T, the knee keeps the way it bends in the clip. */
  function solve(l) {
    l.thigh.getWorldPosition(H); l.shin.getWorldPosition(K); l.foot.getWorldPosition(b);
    const up1 = H.distanceTo(K), lo = K.distanceTo(b);
    const want = Math.min(up1 + lo - 0.004, Math.max(Math.abs(up1 - lo) + 0.01, H.distanceTo(T)));
    a.subVectors(H, K); axis.subVectors(b, K);
    const now = a.angleTo(axis), need = Math.acos(THREE.MathUtils.clamp((up1 * up1 + lo * lo - want * want) / (2 * up1 * lo), -1, 1));
    axis.cross(a).negate(); // the hinge: opens from the thigh side to the shin side
    if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0).applyQuaternion(root.quaternion);
    turnWorld(l.shin, q.setFromAxisAngle(axis.normalize(), need - now));
    l.foot.getWorldPosition(b);
    turnWorld(l.thigh, q.setFromUnitVectors(b.sub(H).normalize(), a.subVectors(T, H).normalize()));
  }

  function reset() {
    seen = false; held = false; stand = 0; turn = 0;
    acc.x = acc.z = lean.x = lean.z = lean.vx = lean.vz = 0;
  }

  function update(dt, clip, free = false) {
    if (dt <= 0) return;
    const { x, z } = root.position, yaw = root.rotation.y;
    if (!seen || Math.hypot(x - px, z - pz) > 0.5) { reset(); px = x; pz = z; pyaw = yaw; vx = vz = 0; seen = true; }
    const nvx = (x - px) / dt, nvz = (z - pz) / dt, ease = 1 - Math.exp(-14 * dt);
    acc.x += ((nvx - vx) / dt - acc.x) * ease; acc.z += ((nvz - vz) / dt - acc.z) * ease;
    turn += (turnOf(yaw - pyaw) / dt - turn) * (1 - Math.exp(-12 * dt));
    vx = nvx; vz = nvz; px = x; pz = z; pyaw = yaw;
    const speed = Math.hypot(vx, vz), sin = Math.sin(yaw), cos = Math.cos(yaw);

    // ---- weight: a spring in world space, so a turn does not swing the lean round with the chest
    weigh += ((WEIGHTY.has(clip) && !free ? 1 : 0) - weigh) * (1 - Math.exp(-10 * dt));
    const size = Math.hypot(acc.x, acc.z), k = Math.min(LEAN_PER_ACCEL, LEAN_MAX / Math.max(size, 1e-3));
    const bank = THREE.MathUtils.clamp(turn * speed * BANK, -BANK_MAX, BANK_MAX); // turning left leans left
    lean.vx += ((acc.x * k + cos * bank - lean.x) * 100 - lean.vx * 15) * dt; lean.x += lean.vx * dt;
    lean.vz += ((acc.z * k - sin * bank - lean.z) * 100 - lean.vz * 15) * dt; lean.z += lean.vz * dt;
    const much = Math.hypot(lean.x, lean.z) * weigh;
    if (much > 0.003) {
      root.updateMatrixWorld(true);
      axis.set(lean.z, 0, -lean.x).normalize(); // tips the top of the body towards (lean.x, lean.z)
      const way = axis.clone();
      for (const [bn, share] of trunk) turnWorld(bn, q.setFromAxisAngle(way, much * share));
    }

    // ---- footing
    const standing = STANDS.has(clip) && speed < 0.12 && !free;
    stand += ((standing ? 1 : 0) - stand) * (1 - Math.exp(-(standing ? 25 : 12) * dt));
    if (free) stand = 0;
    if (stand < 0.01) { held = false; return; }
    root.updateMatrixWorld(true);
    for (const l of legs) { l.foot.getWorldPosition(l.home); l.foot.getWorldQuaternion(l.homeQ); }
    if (!held) { held = true; for (const l of legs) { l.x = l.home.x; l.z = l.home.z; l.yaw = yaw; l.t = -1; } }
    if (standing && legs.every((l) => l.t < 0)) {
      const off = legs.map((l) => Math.hypot(l.x - l.home.x, l.z - l.home.z) / REACH + Math.abs(turnOf(yaw - l.yaw)) / TWIST);
      let i = off[0] > off[1] ? 0 : 1;
      if (Math.abs(off[0] - off[1]) < 0.25) i = 1 - last; // near enough equal: the other foot's go
      if (off[i] > 1) { const l = legs[i]; l.t = 0; l.fx = l.x; l.fz = l.z; l.fyaw = l.yaw; last = i; }
    }
    for (const l of legs) {
      let lift = 0;
      if (l.t >= 0) {
        l.t = Math.min(1, l.t + dt / STEP);
        const s = smooth(l.t), ahead = turn * 0.1; // a little past, as he is still turning
        a.copy(l.home).sub(root.position).applyAxisAngle(up, ahead).add(root.position);
        l.x = l.fx + (a.x - l.fx) * s; l.z = l.fz + (a.z - l.fz) * s;
        l.yaw = l.fyaw + turnOf(yaw + ahead - l.fyaw) * s;
        lift = LIFT * Math.sin(Math.PI * l.t);
        if (l.t >= 1) l.t = -1;
      }
      T.set(l.home.x + (l.x - l.home.x) * stand, l.home.y + lift * stand, l.home.z + (l.z - l.home.z) * stand);
      solve(l);
      // the sole keeps its own direction on the floor
      yq.setFromAxisAngle(up, turnOf(l.yaw - yaw) * stand).multiply(l.homeQ);
      l.foot.parent.getWorldQuaternion(pq);
      l.foot.quaternion.copy(pq.invert().multiply(yq));
    }
  }
  return { update, reset, state: () => ({ stand, lean: { x: lean.x, z: lean.z }, stepping: legs.map((l) => l.t >= 0) }) };
}
