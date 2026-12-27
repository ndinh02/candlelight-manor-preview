import * as THREE from 'three';

/**
 * Lazy-loaded @dimforge/rapier3d-compat physics world.
 * Splits the base64 WASM payload into a dedicated Vite async chunk so initial boot stays fast.
 * Drives:
 *  - Articulated 11-body enemy death ragdolls (with spherical joints, collision filtering, room bounds clamp, auto-sleep)
 *  - Sleeping knockable palazzo decorative props (+0 draw calls, 0 ms idle cost)
 *  - True 3D rigid-body ejected shell casings (graceful fallback until initialized)
 */

const GRP_STATIC = 0x0001;
const GRP_RAGDOLL = 0x0002;
const GRP_PROP = 0x0004;
const GRP_CASING = 0x0008;
// Bitmask packing: (membership << 16) | filter
const mask = (member, filter) => (((member & 0xffff) << 16) | (filter & 0xffff)) >>> 0;

// [boneName, parentBoneName | null, radius, halfLen]
const RAGDOLL_SPEC = [
  ['hips', null, 0.13, 0.06],
  ['chest', 'hips', 0.14, 0.11],
  ['head', 'chest', 0.10, 0.04],
  ['upper_arm_l', 'chest', 0.052, 0.10],
  ['forearm_l', 'upper_arm_l', 0.044, 0.09],
  ['upper_arm_r', 'chest', 0.052, 0.10],
  ['forearm_r', 'upper_arm_r', 0.044, 0.09],
  ['thigh_l', 'hips', 0.072, 0.14],
  ['shin_l', 'thigh_l', 0.056, 0.14],
  ['thigh_r', 'hips', 0.072, 0.14],
  ['shin_r', 'thigh_r', 0.056, 0.14],
];

const SLEEP_AFTER = 3.6;

export function createRapierPhysics({ staticMeshData, portals = null, groundHeight = null }) {
  let RAPIER = null;
  let world = null;
  let ready = false;
  let failed = false;
  let errorMsg = null;

  const ragdolls = new Map();
  const props = []; // { mesh, body, parentInv, active, size }
  const propByMesh = new Map();
  const casings = []; // { body, radius, halfLen, life, age, bounced }
  const pendingRagdolls = [];
  const pendingProps = [];

  const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qInv = new THREE.Quaternion();
  const _m = new THREE.Matrix4(), _mInv = new THREE.Matrix4();

  function attachPropInternal(entry) {
    if (!world || !RAPIER || entry.body) return;
    const { mesh, mass, halfExtents, radius, height } = entry;
    mesh.updateWorldMatrix(true, false);
    mesh.getWorldPosition(_v);
    mesh.getWorldQuaternion(_q);
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(_v.x, _v.y, _v.z)
      .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
      .setLinearDamping(0.35)
      .setAngularDamping(0.5)
      .setCanSleep(true);
    const body = world.createRigidBody(bodyDesc);
    let colDesc;
    if (halfExtents) {
      colDesc = RAPIER.ColliderDesc.cuboid(halfExtents[0], halfExtents[1], halfExtents[2]);
    } else {
      colDesc = RAPIER.ColliderDesc.cylinder((height ?? 0.16) * 0.5, radius ?? 0.06);
    }
    colDesc
      .setDensity(Math.max(0.2, mass / 0.008))
      .setRestitution(0.28)
      .setFriction(0.62)
      .setCollisionGroups(mask(GRP_PROP, GRP_STATIC | GRP_PROP | GRP_RAGDOLL));
    world.createCollider(colDesc, body);
    body.sleep();
    entry.body = body;
  }

  function spawnRagdollInternal(enemy, hitInfo = {}) {
    if (!world || !RAPIER || !enemy?.model?.root) return null;
    removeRagdoll(enemy.id);
    const root = enemy.model.root;
    root.updateMatrixWorld(true);

    const nodes = {};
    const bodies = [];
    const joints = [];
    const bounds = portals?.rooms?.get(enemy.room) ?? null;
    const floorY = groundHeight ? (groundHeight(enemy.x, 0.2, enemy.z) ?? 0) : 0;

    for (const [boneName, parentName, radius, halfLen] of RAGDOLL_SPEC) {
      const b = root.getObjectByName(boneName);
      if (!b) continue;
      b.getWorldPosition(_v);
      b.getWorldQuaternion(_q);
      const safeY = Math.max(floorY + radius + 0.04, _v.y);
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(_v.x, safeY, _v.z)
          .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
          .setLinearDamping(0.6)
          .setAngularDamping(1.8)
          .setCanSleep(true),
      );
      // Sibling limbs skip self-collision to avoid joint explosions while colliding with room geometry.
      const col = RAPIER.ColliderDesc.capsule(halfLen, radius)
        .setDensity(boneName === 'hips' || boneName === 'chest' ? 120.0 : 80.0)
        .setRestitution(0.05)
        .setFriction(0.85)
        .setCollisionGroups(mask(GRP_RAGDOLL, GRP_STATIC | GRP_PROP));
      world.createCollider(col, body);
      bodies.push(body);
      nodes[boneName] = { body, bone: b, parentName, initPos: _v.clone(), initQuat: _q.clone() };
    }

    if (!nodes.hips) {
      for (const body of bodies) world.removeRigidBody(body);
      return null;
    }

    for (const [boneName, parentName] of RAGDOLL_SPEC) {
      if (!parentName || !nodes[boneName] || !nodes[parentName]) continue;
      const child = nodes[boneName];
      const par = nodes[parentName];
      // Joint anchor in child origin and equivalent offset in parent's local frame.
      _v.copy(child.initPos).sub(par.initPos);
      _qInv.copy(par.initQuat).invert();
      _v.applyQuaternion(_qInv);
      const jd = RAPIER.JointData.spherical({ x: _v.x, y: _v.y, z: _v.z }, { x: 0, y: 0, z: 0 });
      const joint = world.createImpulseJoint(jd, par.body, child.body, true);
      joints.push(joint);
    }

    // Apply physically scaled bullet knockback impulse (tuned for ~65-80 kg human ragdoll).
    const dir = hitInfo?.dir;
    if (dir) {
      const dx = dir.x ?? dir[0] ?? 0;
      const dy = dir.y ?? dir[1] ?? 0.08;
      const dz = dir.z ?? dir[2] ?? 0;
      const len = Math.hypot(dx, dy, dz) || 1;
      const wpn = hitInfo.weapon ?? '';
      const scale = wpn === 'coach_gun' ? 28.0 : wpn === 'percussion_pistol' ? 22.0 : 14.0;
      const part = hitInfo.zone?.startsWith('arm') ? `upper_${hitInfo.zone}` : hitInfo.zone?.startsWith('leg') ? `thigh_${hitInfo.zone.slice(4)}` : hitInfo.zone === 'visor' ? 'head' : (hitInfo.zone ?? 'chest');
      const targetNode = nodes[part] ?? nodes.chest ?? nodes.hips;
      targetNode.body.applyImpulse({ x: (dx / len) * scale, y: Math.max(1.5, (dy / len) * scale + 2.0), z: (dz / len) * scale }, true);
      if (nodes.hips && targetNode !== nodes.hips) {
        nodes.hips.body.applyImpulse({ x: (dx / len) * scale * 0.45, y: 0.8, z: (dz / len) * scale * 0.45 }, true);
      }
    }

    const rec = { id: enemy.id, enemy, nodes, bodies, joints, age: 0, asleep: false, bounds, floorY };
    ragdolls.set(enemy.id, rec);

    // Drive enemy skeleton from Rapier body transforms after AnimationMixer updates.
    enemy.model.setRagdollDrive?.((blend, getBone) => {
      if (!ragdolls.has(enemy.id)) return;
      for (const [boneName] of RAGDOLL_SPEC) {
        const node = nodes[boneName];
        if (!node) continue;
        const b = getBone(boneName);
        if (!b || !b.parent) continue;
        const t = node.body.translation();
        const r = node.body.rotation();
        // Clamp position inside the room's walkable box so limbs never poke out of sealed walls.
        const px = rec.bounds ? Math.max(rec.bounds.min[0] + 0.14, Math.min(rec.bounds.max[0] - 0.14, t.x)) : t.x;
        const pz = rec.bounds ? Math.max(rec.bounds.min[2] + 0.14, Math.min(rec.bounds.max[2] - 0.14, t.z)) : t.z;
        const py = Math.max(rec.floorY + 0.04, t.y);
        b.parent.updateWorldMatrix(true, false);
        _mInv.copy(b.parent.matrixWorld).invert();
        _v2.set(px, py, pz).applyMatrix4(_mInv);
        b.position.lerp(_v2, blend);
        b.parent.getWorldQuaternion(_qInv).invert();
        _q2.set(r.x, r.y, r.z, r.w).premultiply(_qInv);
        b.quaternion.slerp(_q2, blend);
      }
    });

    return rec;
  }

  const readyPromise = (async () => {
    try {
      const mod = await import('@dimforge/rapier3d-compat');
      RAPIER = mod.default ?? mod;
      await RAPIER.init();
      world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      if (staticMeshData?.vertices?.length && staticMeshData?.indices?.length) {
        const verts = staticMeshData.vertices instanceof Float32Array ? staticMeshData.vertices : new Float32Array(staticMeshData.vertices);
        const inds = staticMeshData.indices instanceof Uint32Array ? staticMeshData.indices : new Uint32Array(staticMeshData.indices);
        const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
        const groundCol = RAPIER.ColliderDesc.trimesh(verts, inds)
          .setFriction(0.75)
          .setRestitution(0.15)
          .setCollisionGroups(mask(GRP_STATIC, GRP_RAGDOLL | GRP_PROP | GRP_CASING));
        world.createCollider(groundCol, groundBody);
      }
      ready = true;
      for (const p of pendingProps.splice(0)) attachPropInternal(p);
      for (const [e, info] of pendingRagdolls.splice(0)) spawnRagdollInternal(e, info);
    } catch (err) {
      failed = true;
      errorMsg = err?.message ?? String(err);
      console.warn('[rapier] physics init failed, continuing with analytic fallback:', errorMsg);
    }
    return ready;
  })();

  function registerProp(mesh, { mass = 1.2, halfExtents = null, radius = 0.06, height = 0.16 } = {}) {
    if (!mesh || propByMesh.has(mesh)) return false;
    mesh.updateWorldMatrix(true, false);
    if (!halfExtents && mesh.geometry) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      mesh.geometry.boundingBox.getSize(_v3);
      halfExtents = [Math.max(0.03, _v3.x * 0.5), Math.max(0.03, _v3.y * 0.5), Math.max(0.03, _v3.z * 0.5)];
    }
    const entry = { mesh, mass, halfExtents, radius, height, body: null, active: false };
    props.push(entry);
    propByMesh.set(mesh, entry);
    mesh.traverse((c) => { if (c.isMesh) propByMesh.set(c, entry); });
    if (ready) attachPropInternal(entry);
    else pendingProps.push(entry);
    return true;
  }

  function applyShotImpulse(mesh, point, dir, strength = 1.8) {
    const entry = propByMesh.get(mesh);
    if (!entry?.body || !world) return false;
    entry.active = true;
    entry.body.wakeUp();
    const dx = dir.x ?? dir[0] ?? 0, dy = dir.y ?? dir[1] ?? 0.08, dz = dir.z ?? dir[2] ?? 0;
    const len = Math.hypot(dx, dy, dz) || 1;
    const px = point?.x ?? point?.[0] ?? entry.body.translation().x;
    const py = point?.y ?? point?.[1] ?? entry.body.translation().y;
    const pz = point?.z ?? point?.[2] ?? entry.body.translation().z;
    entry.body.applyImpulseAtPoint(
      { x: (dx / len) * strength, y: (dy / len) * strength + 0.35, z: (dz / len) * strength },
      { x: px, y: py, z: pz },
      true,
    );
    return true;
  }

  function spawnRagdoll(enemy, hitInfo = {}) {
    if (failed) return null;
    if (!ready) { pendingRagdolls.push([enemy, hitInfo]); return null; }
    return spawnRagdollInternal(enemy, hitInfo);
  }

  function removeRagdoll(id) {
    const rec = ragdolls.get(id);
    if (!rec) return;
    rec.enemy?.model?.setRagdollDrive?.(null);
    if (world) {
      for (const j of rec.joints) { try { world.removeImpulseJoint(j, false); } catch { /* ignore */ } }
      for (const b of rec.bodies) { try { world.removeRigidBody(b); } catch { /* ignore */ } }
    }
    ragdolls.delete(id);
  }

  function clearRagdolls() {
    for (const id of [...ragdolls.keys()]) removeRagdoll(id);
    pendingRagdolls.length = 0;
  }

  function spawnCasing({ pos, vel, angVel, radius = 0.006, len = 0.022, life = 5.0 }) {
    if (!ready || !world) return null;
    // Keep casing budget bounded.
    if (casings.length >= 24) {
      const old = casings.shift();
      try { world.removeRigidBody(old.body); } catch { /* ignore */ }
    }
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setLinvel(vel.x, vel.y, vel.z)
        .setAngvel(angVel)
        .setLinearDamping(0.25)
        .setAngularDamping(0.35)
        .setCanSleep(true),
    );
    const col = RAPIER.ColliderDesc.cylinder(len * 0.5, radius)
      .setDensity(1.5)
      .setRestitution(0.42)
      .setFriction(0.55)
      .setCollisionGroups(mask(GRP_CASING, GRP_STATIC));
    world.createCollider(col, body);
    const rec = { body, radius, len, life, age: 0 };
    casings.push(rec);
    return rec;
  }

  function syncBodyToMesh(entry) {
    const t = entry.body.translation();
    const r = entry.body.rotation();
    if (entry.mesh.parent) {
      entry.mesh.parent.updateWorldMatrix(true, false);
      _mInv.copy(entry.mesh.parent.matrixWorld).invert();
      _v.set(t.x, t.y, t.z).applyMatrix4(_mInv);
      entry.mesh.position.copy(_v);
      entry.mesh.parent.getWorldQuaternion(_qInv).invert();
      entry.mesh.quaternion.set(r.x, r.y, r.z, r.w).premultiply(_qInv);
    } else {
      entry.mesh.position.set(t.x, t.y, t.z);
      entry.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }

  let accum = 0;
  function step(dt) {
    if (!ready || !world || dt <= 0) return;
    // Fixed substeps capped at 2 per frame for fast deterministic hand-stepping.
    accum = Math.min(accum + Math.min(0.05, dt), 2 / 60);
    const hasActiveRagdoll = [...ragdolls.values()].some((r) => !r.asleep);
    const hasActiveProp = props.some((p) => p.active && p.body && !p.body.isSleeping());
    const hasCasing = casings.length > 0;
    if (!hasActiveRagdoll && !hasActiveProp && !hasCasing) { accum = 0; return; }

    let substeps = 0;
    while (accum >= 1 / 60 && substeps < 2) {
      world.timestep = 1 / 60;
      world.step();
      accum -= 1 / 60;
      substeps++;
    }
    if (substeps === 0 && dt > 0) {
      world.timestep = Math.min(1 / 60, dt);
      world.step();
    }

    for (const rec of ragdolls.values()) {
      if (rec.asleep) continue;
      rec.age += dt;
      let energy = 0;
      for (const b of rec.bodies) {
        const lv = b.linvel(), av = b.angvel();
        energy += lv.x * lv.x + lv.y * lv.y + lv.z * lv.z + (av.x * av.x + av.y * av.y + av.z * av.z) * 0.05;
      }
      if (rec.age > SLEEP_AFTER || (rec.age > 1.2 && energy < 0.03)) {
        for (const b of rec.bodies) b.sleep();
        rec.asleep = true;
      }
    }

    for (const p of props) {
      if (!p.active || !p.body) continue;
      syncBodyToMesh(p);
      if (p.body.isSleeping()) p.active = false;
    }

    for (let i = casings.length - 1; i >= 0; i--) {
      const c = casings[i];
      c.age += dt;
      if (c.age >= c.life) {
        try { world.removeRigidBody(c.body); } catch { /* ignore */ }
        casings.splice(i, 1);
      }
    }
  }

  return {
    ready: readyPromise,
    isReady: () => ready,
    step,
    spawnRagdoll,
    removeRagdoll,
    clearRagdolls,
    registerProp,
    applyShotImpulse,
    spawnCasing,
    stats: () => ({
      ready,
      failed,
      error: errorMsg,
      activeRagdolls: [...ragdolls.values()].filter((r) => !r.asleep).length,
      totalRagdolls: ragdolls.size,
      dynamicProps: props.length,
      activeCasings: casings.length,
    }),
    dispose() {
      clearRagdolls();
      if (world) { try { world.free(); } catch { /* ignore */ } world = null; }
      ready = false;
    },
  };
}
