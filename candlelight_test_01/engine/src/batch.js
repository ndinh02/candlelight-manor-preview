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

export function batchStatic(root, { skip = () => false, zoneOf = () => '', keepNamed = true } = {}) {
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert(), m = new THREE.Matrix4(), n = new THREE.Matrix3();
  const box = new THREE.Box3(), c = new THREE.Vector3(), v = new THREE.Vector3();
  const groups = new Map();
  const visit = (o) => {
    if (!o.visible || (o !== root && skip(o))) return;
    const g = o.geometry;
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material) && !(keepNamed && o.name) && !o.children.length
      && g.attributes.normal && g.attributes.uv && Object.keys(g.attributes).every((k) => PLAIN.has(k)) && o.renderOrder === 0 && !ownSpace(o.material)) {
      box.setFromObject(o).getCenter(c);
      const key = `${o.material.uuid}|${zoneOf(c.x, c.z)}`;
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
    for (const o of list) { const g = o.geometry; verts += g.attributes.position.count; idx += g.index ? g.index.count : g.attributes.position.count; }
    const P = new Float32Array(verts * 3), N = new Float32Array(verts * 3), U = new Float32Array(verts * 2), I = new Uint32Array(idx);
    let vo = 0, io = 0;
    for (const o of list) {
      const g = o.geometry, { position: p, normal: nn, uv } = g.attributes;
      m.multiplyMatrices(toRoot, o.matrixWorld);
      n.getNormalMatrix(m);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(P, (vo + i) * 3);
        v.fromBufferAttribute(nn, i).applyMatrix3(n).normalize().toArray(N, (vo + i) * 3);
        U[(vo + i) * 2] = uv.getX(i); U[(vo + i) * 2 + 1] = uv.getY(i);
      }
      const count = g.index ? g.index.count : p.count, mirrored = m.determinant() < 0;
      for (let i = 0; i < count; i++) {
        const j = mirrored ? i + [0, 1, -1][i % 3] : i; // a mirrored part keeps its outside outside
        I[io + i] = vo + (g.index ? g.index.getX(j) : j);
      }
      vo += p.count; io += count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    geo.setIndex(new THREE.BufferAttribute(I, 1));
    const mesh = new THREE.Mesh(geo, list[0].material);
    mesh.name = `batch:${list[0].material.name}`;
    mesh.userData.dynamicShadowCaster = list.every((o) => o.userData.dynamicShadowCaster) || undefined;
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
