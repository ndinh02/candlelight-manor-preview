import * as THREE from 'three';

/**
 * Joins static meshes that share a material into one mesh per material and room, so a room costs one draw per material
 * instead of one per plank. Vertices end up in `root`'s space; nothing about how they are lit or walked on changes.
 *   skip(object)   true for anything that moves, can be picked up or looked at on its own (its children stay with it)
 *   zoneOf(x, z)   the room a mesh is in, so that hiding a room still hides all of it
 */
const PLAIN = new Set(['position', 'normal', 'uv', 'tangent']);

/** Fires and flames shape themselves in their own mesh's space, so each must stay a mesh of its own. */
const ownSpace = (mat) => /vLocalPos|modelMatrix\[3\]/.test(mat.vertexShader ?? '');

/**
 * Generates MikkTSpace-style fallback tangents (in merged root space) for a sub-range of vertices
 * when a material batch mixes meshes with and without precomputed VEC4 tangents.
 */
function fillMissingTangents(P, N, U, I, T, vo, vCount, io, iCount) {
  const tan1 = new Float32Array(vCount * 3);
  const tan2 = new Float32Array(vCount * 3);
  for (let i = 0; i + 2 < iCount; i += 3) {
    const g0 = I[io + i], g1 = I[io + i + 1], g2 = I[io + i + 2];
    const l0 = g0 - vo, l1 = g1 - vo, l2 = g2 - vo;
    const x1 = P[g1 * 3] - P[g0 * 3], y1 = P[g1 * 3 + 1] - P[g0 * 3 + 1], z1 = P[g1 * 3 + 2] - P[g0 * 3 + 2];
    const x2 = P[g2 * 3] - P[g0 * 3], y2 = P[g2 * 3 + 1] - P[g0 * 3 + 1], z2 = P[g2 * 3 + 2] - P[g0 * 3 + 2];
    const s1 = U[g1 * 2] - U[g0 * 2], t1 = U[g1 * 2 + 1] - U[g0 * 2 + 1];
    const s2 = U[g2 * 2] - U[g0 * 2], t2 = U[g2 * 2 + 1] - U[g0 * 2 + 1];
    const det = s1 * t2 - s2 * t1;
    if (Math.abs(det) < 1e-8) continue;
    const r = 1 / det;
    const sdx = (t2 * x1 - t1 * x2) * r, sdy = (t2 * y1 - t1 * y2) * r, sdz = (t2 * z1 - t1 * z2) * r;
    const tdx = (s1 * x2 - s2 * x1) * r, tdy = (s1 * y2 - s2 * y1) * r, tdz = (s1 * z2 - s2 * z1) * r;
    for (const l of [l0, l1, l2]) {
      tan1[l * 3] += sdx; tan1[l * 3 + 1] += sdy; tan1[l * 3 + 2] += sdz;
      tan2[l * 3] += tdx; tan2[l * 3 + 1] += tdy; tan2[l * 3 + 2] += tdz;
    }
  }
  for (let l = 0; l < vCount; l++) {
    const g = vo + l;
    const nx = N[g * 3], ny = N[g * 3 + 1], nz = N[g * 3 + 2];
    let tx = tan1[l * 3], ty = tan1[l * 3 + 1], tz = tan1[l * 3 + 2];
    const d = nx * tx + ny * ty + nz * tz;
    tx -= nx * d; ty -= ny * d; tz -= nz * d;
    let len = Math.hypot(tx, ty, tz);
    if (len < 1e-6) {
      const ax = Math.abs(ny) < 0.9 ? 0 : 1, ay = Math.abs(ny) < 0.9 ? 1 : 0;
      tx = ay * nz; ty = -ax * nz; tz = ax * ny - ay * nx;
      len = Math.hypot(tx, ty, tz) || 1;
    }
    tx /= len; ty /= len; tz /= len;
    const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
    const w = cx * tan2[l * 3] + cy * tan2[l * 3 + 1] + cz * tan2[l * 3 + 2] < 0 ? -1 : 1;
    T[g * 4] = tx; T[g * 4 + 1] = ty; T[g * 4 + 2] = tz; T[g * 4 + 3] = w;
  }
}

export function batchStatic(root, { skip = () => false, zoneOf = () => '', keepNamed = true } = {}) {
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert(), m = new THREE.Matrix4(), m3 = new THREE.Matrix3(), n = new THREE.Matrix3();
  const box = new THREE.Box3(), c = new THREE.Vector3(), v = new THREE.Vector3(), nv = new THREE.Vector3();
  const groups = new Map();
  const visit = (o) => {
    if (!o.visible || (o !== root && skip(o))) return;
    const g = o.geometry;
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material) && !(keepNamed && o.name) && !o.children.length
      && g.attributes.normal && g.attributes.uv && Object.keys(g.attributes).every((k) => PLAIN.has(k)) && o.renderOrder === 0 && !ownSpace(o.material)) {
      box.setFromObject(o).getCenter(c);
      // Split caster vs non-caster so a single static mesh never suppresses a dynamicShadowCaster (or promotes static ones).
      const cast = o.userData.dynamicShadowCaster ? 1 : 0;
      const key = `${o.material.uuid}|${zoneOf(c.x, c.z)}|${cast}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
      return;
    }
    for (const k of o.children) visit(k);
  };
  visit(root);

  let removed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    let verts = 0, idx = 0;
    const hasTangents = list.some((o) => o.geometry.attributes.tangent?.itemSize === 4);
    for (const o of list) { const g = o.geometry; verts += g.attributes.position.count; idx += g.index ? g.index.count : g.attributes.position.count; }
    const P = new Float32Array(verts * 3), N = new Float32Array(verts * 3), U = new Float32Array(verts * 2), I = new Uint32Array(idx);
    const T = hasTangents ? new Float32Array(verts * 4) : null;
    let vo = 0, io = 0;
    for (const o of list) {
      const g = o.geometry, { position: p, normal: nn, uv, tangent: tg } = g.attributes;
      m.multiplyMatrices(toRoot, o.matrixWorld);
      m3.setFromMatrix4(m);
      n.getNormalMatrix(m);
      const mirrored = m.determinant() < 0;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(P, (vo + i) * 3);
        nv.fromBufferAttribute(nn, i).applyMatrix3(n).normalize().toArray(N, (vo + i) * 3);
        U[(vo + i) * 2] = uv.getX(i); U[(vo + i) * 2 + 1] = uv.getY(i);
        if (T && tg?.itemSize === 4) {
          v.set(tg.getX(i), tg.getY(i), tg.getZ(i)).applyMatrix3(m3);
          const d = v.dot(nv);
          v.addScaledVector(nv, -d);
          if (v.lengthSq() < 1e-12) {
            const ax = Math.abs(nv.y) < 0.9 ? 0 : 1, ay = Math.abs(nv.y) < 0.9 ? 1 : 0;
            v.set(ay * nv.z, -ax * nv.z, ax * nv.y - ay * nv.x);
          }
          v.normalize();
          const ti = (vo + i) * 4;
          T[ti] = v.x; T[ti + 1] = v.y; T[ti + 2] = v.z;
          T[ti + 3] = (tg.getW(i) < 0 ? -1 : 1) * (mirrored ? -1 : 1);
        }
      }
      const count = g.index ? g.index.count : p.count;
      for (let i = 0; i < count; i++) {
        const j = mirrored ? i + [0, 1, -1][i % 3] : i; // a mirrored part keeps its outside outside
        I[io + i] = vo + (g.index ? g.index.getX(j) : j);
      }
      if (T && tg?.itemSize !== 4) fillMissingTangents(P, N, U, I, T, vo, p.count, io, count);
      vo += p.count; io += count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    if (T) geo.setAttribute('tangent', new THREE.BufferAttribute(T, 4));
    geo.setIndex(new THREE.BufferAttribute(I, 1));
    const mesh = new THREE.Mesh(geo, list[0].material);
    mesh.name = `batch:${list[0].material.name}`;
    mesh.userData.dynamicShadowCaster = list[0].userData.dynamicShadowCaster ? true : undefined;
    root.add(mesh);
    for (const o of list) o.removeFromParent();
    removed += list.length - 1;
  }
  return removed;
}

/** The same for one model that may be handled: named parts (hammer, shutter, ...) stay parts, each joined within itself. */
export function batchModel(root) {
  const parts = [root];
  root.traverse((o) => { if (o !== root && o.name && o.children.length) parts.push(o); });
  for (const p of parts) batchStatic(p, { skip: (o) => !!o.name && o.children.length > 0 });
}
