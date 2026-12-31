/**
 * The antique furniture made by tools/props/*.py: one GLB each, with its own baked atlas. Loaded before the rooms are built, so
 * that a piece can be set down like any other mesh and is there for the walk map, the baked shadows and the batching.
 */
const PIECES = ['side_chair', 'tufted_armchair', 'damask_armchair', 'pedestal_desk', 'tea_table', 'console_table', 'longcase_clock', 'bookcase_bay', 'oak_settle', 'door_leaf', 'hall_leaf', 'door_casing'];
const loaded = new Map();

export async function loadFurniture(assets, sharedUniforms) {
  await Promise.all(PIECES.map(async (key) => {
    const asset = await assets.loadGLB(`./assets/models/props/${key}.glb`, { sharedUniforms });
    if (!asset) return;
    for (const m of asset.materials) m.color.setRGB(0.90, 1.0, 0.88); // flame light turns brown wood red: take a little back
    loaded.set(key, asset.scene);
  }));
}

/** A copy of a piece at `pos` in `parent`. Its front looks along +z, its feet stand on y = 0. Null if its file did not load. */
export function furniture(parent, key, { pos = [0, 0, 0], rotY = 0, scale = [1, 1, 1], rooms = null } = {}) {
  const src = loaded.get(key);
  if (!src) return null;
  const o = src.clone(true);
  o.name = '';
  o.traverse((k) => { k.name = ''; if (rooms) k.userData.rooms = rooms; }); // named meshes are left out of the batches
  o.position.set(...pos);
  o.rotation.y = rotY;
  o.scale.set(...scale);
  parent.add(o);
  return o;
}
