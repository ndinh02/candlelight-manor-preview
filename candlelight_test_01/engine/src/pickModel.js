import * as THREE from '../vendor/three.module.min.js';

/**
 * A small brass lock pick (ring handle, thin shaft, hooked tip), built from primitives.
 * Lies flat along +X on y = 0, about 0.13 m long. Shared by the bag item and the pick taped under the bust.
 */
export function buildPick(materials) {
  const brass = materials.antiqueBrass;
  const g = new THREE.Group();
  const add = (geo, pos, rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, brass);
    m.position.set(...pos);
    m.rotation.set(...rot);
    g.add(m);
  };
  add(new THREE.TorusGeometry(0.0125, 0.0024, 8, 28), [-0.066, 0.0024, 0], [Math.PI / 2, 0, 0]);
  add(new THREE.CylinderGeometry(0.0017, 0.0017, 0.108, 8), [0.0, 0.0017, 0], [0, 0, Math.PI / 2]);
  add(new THREE.CylinderGeometry(0.0027, 0.0017, 0.012, 8), [-0.046, 0.0027, 0], [0, 0, Math.PI / 2]);
  add(new THREE.TorusGeometry(0.0046, 0.0016, 6, 12, Math.PI * 1.15), [0.0575, 0.0062, 0], [0, 0, -0.35]);
  return g;
}
