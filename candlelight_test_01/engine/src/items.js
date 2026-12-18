import * as THREE from '../vendor/three.module.min.js';
import { createManorSurfaceMaterial } from './shaders.js';

/**
 * Props the player can pick up. All geometry is built here from primitives; each build function
 * returns a Group standing on y = 0, centred on x/z.
 */

function mesh(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  return m;
}

function flatTexture(r, g, b) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

function buildWatchFaceMaterial(sharedUniforms) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e9dfc6';
  g.fillRect(0, 0, 256, 256);
  g.translate(128, 128);
  g.strokeStyle = g.fillStyle = '#2a1c10';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(0, 0, 118, 0, Math.PI * 2);
  g.stroke();
  const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.font = '600 23px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  numerals.forEach((n, i) => {
    const a = (i / 12) * Math.PI * 2;
    g.fillText(n, Math.sin(a) * 94, -Math.cos(a) * 94);
  });
  const hand = (turn, length, width) => {
    g.save();
    g.rotate(turn * Math.PI * 2);
    g.lineWidth = width;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, 14);
    g.lineTo(0, -length);
    g.stroke();
    g.restore();
  };
  hand((11 + 47 / 60) / 12, 56, 7);
  hand(47 / 60, 80, 4);
  g.beginPath();
  g.arc(0, 0, 8, 0, Math.PI * 2);
  g.fill();

  const albedo = new THREE.CanvasTexture(c);
  albedo.colorSpace = THREE.NoColorSpace;
  const mat = createManorSurfaceMaterial(sharedUniforms, {
    albedo,
    normal: flatTexture(128, 128, 255),
    roughness: flatTexture(150, 150, 150),
    ao: flatTexture(255, 255, 255),
    normalStrength: 0,
  });
  return mat;
}

function buildKey(m) {
  const g = new THREE.Group();
  const flat = [Math.PI / 2, 0, 0];
  g.add(mesh(new THREE.TorusGeometry(0.019, 0.0048, 10, 32), m.ormoluMetal, [-0.058, 0.0052, 0], flat));
  g.add(mesh(new THREE.TorusGeometry(0.009, 0.003, 8, 24), m.ormoluMetal, [-0.058, 0.0052, 0], flat));
  const along = [0, 0, Math.PI / 2];
  g.add(mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.096, 16), m.ormoluMetal, [0.009, 0.0052, 0], along));
  g.add(mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.007, 16), m.ormoluMetal, [-0.033, 0.0072, 0], along));
  g.add(mesh(new THREE.BoxGeometry(0.009, 0.006, 0.026), m.ormoluMetal, [0.050, 0.0045, 0.015]));
  g.add(mesh(new THREE.BoxGeometry(0.009, 0.006, 0.018), m.ormoluMetal, [0.034, 0.0045, 0.011]));
  return g;
}

function buildLetter(m) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.19, 0.005, 0.125), m.parchment, [0, 0.0025, 0]));
  // Envelope flap: a shallow triangle folded down onto the front.
  const flap = new THREE.Shape();
  flap.moveTo(-0.095, -0.0625);
  flap.lineTo(0.095, -0.0625);
  flap.lineTo(0, 0.012);
  flap.closePath();
  const flapGeo = new THREE.ExtrudeGeometry(flap, { depth: 0.0018, bevelEnabled: false });
  flapGeo.rotateX(Math.PI / 2);
  g.add(mesh(flapGeo, m.parchment, [0, 0.0068, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.006, 28), m.oxbloodLeather, [0, 0.0095, 0.008]));
  g.add(mesh(new THREE.TorusGeometry(0.011, 0.0018, 6, 28), m.oxbloodLeather, [0, 0.0126, 0.008], [Math.PI / 2, 0, 0]));
  return g;
}

function buildWatch(m, faceMat) {
  const g = new THREE.Group();
  const caseProfile = [
    [0, 0], [0.020, 0], [0.028, 0.003], [0.031, 0.008], [0.030, 0.013], [0.027, 0.016], [0.0255, 0.0135], [0, 0.0135],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(caseProfile, 48), m.ormoluMetal));
  const face = new THREE.CircleGeometry(0.0255, 48);
  face.rotateX(-Math.PI / 2);
  g.add(mesh(face, faceMat, [0, 0.0142, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.010, 14), m.ormoluMetal, [0, 0.008, -0.035], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.010, 0.0022, 8, 24), m.ormoluMetal, [0, 0.008, -0.048], [Math.PI / 2, 0, 0]));
  const chain = new THREE.TorusGeometry(0.0062, 0.0016, 6, 16);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    g.add(mesh(chain, m.ormoluMetal,
      [Math.sin(t * 2.6) * 0.038, 0.004, -0.060 - t * 0.066],
      [i % 2 ? 0.25 : Math.PI / 2, Math.cos(t * 2.6) * 0.7, i % 2 ? Math.PI / 2 : 0]));
  }
  return g;
}

/** Brass torch. Points along +X when lying down. */
export function buildFlashlight(m) {
  const g = new THREE.Group();
  const profile = [
    [0, 0], [0.017, 0], [0.020, 0.006], [0.020, 0.026], [0.0175, 0.031], [0.0175, 0.136],
    [0.020, 0.142], [0.031, 0.168], [0.033, 0.192], [0.033, 0.204], [0.029, 0.206], [0.029, 0.196], [0, 0.196],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.LatheGeometry(profile, 40);
  body.rotateZ(-Math.PI / 2);
  body.translate(-0.103, 0.033, 0);
  g.add(mesh(body, m.antiqueBrass));
  const grip = new THREE.TorusGeometry(0.0182, 0.0022, 6, 28);
  grip.rotateY(Math.PI / 2);
  for (let i = 0; i < 9; i++) g.add(mesh(grip, m.wroughtIron, [-0.062 + i * 0.0105, 0.033, 0]));
  g.add(mesh(new THREE.BoxGeometry(0.022, 0.006, 0.010), m.wroughtIron, [0.035, 0.052, 0]));
  const lens = new THREE.CircleGeometry(0.029, 32);
  lens.rotateY(Math.PI / 2);
  g.add(mesh(lens, m.porcelain, [0.0945, 0.033, 0]));
  return g;
}

export function buildItems(materials, sharedUniforms, candleSource) {
  const faceMat = buildWatchFaceMaterial(sharedUniforms);
  const defs = [
    {
      id: 'candle', name: 'Chamberstick', equip: 'candle', startInBag: true,
      text: 'A brass chamberstick with a beeswax candle. Warm light in every direction, and it throws real shadows.',
      object: candleSource, view: { yaw: 0.4, pitch: 0.25 },
    },
    {
      id: 'flashlight', name: 'Brass torch', equip: 'flashlight',
      text: 'A heavy brass torch with a knurled grip. A narrow beam that reaches much further than a candle.',
      object: buildFlashlight(materials), place: { pos: [7.20, 0.787, -7.93], rotY: 0.55 },
      view: { yaw: -0.7, pitch: 0.35 },
    },
    {
      id: 'key', name: 'Brass key',
      text: 'A small key with a double bow. The teeth are worn bright, so it was used often. Nothing here has a lock yet.',
      object: buildKey(materials), place: { pos: [7.50, 0.787, -7.97], rotY: -0.7 },
      view: { yaw: 0.2, pitch: 1.0 },
    },
    {
      id: 'letter', name: 'Sealed letter',
      text: 'Heavy paper, closed with red wax. Someone has already lifted the seal once and pressed it back down.',
      read: 'If you are reading this, the house is empty again.\n\nLeave the chandelier where it fell. I have tried to have it moved three times, and three times the men would not come back a second day.\n\nThe watch on the mantel is correct. Do not wind it.',
      object: buildLetter(materials), place: { pos: [5.25, 0.668, -2.05], rotY: 0.3 },
      view: { yaw: 0.25, pitch: 1.05 },
    },
    {
      id: 'watch', name: 'Pocket watch',
      text: 'A gilt pocket watch on a short chain. The hands have stopped at thirteen minutes to midnight.',
      object: buildWatch(materials, faceMat), place: { pos: [6.52, 1.526, -11.04], rotY: 0.35 },
      view: { yaw: 0, pitch: 1.25 },
    },
  ];
  for (const def of defs) {
    if (!def.place) continue;
    def.object.position.set(...def.place.pos);
    def.object.rotation.y = def.place.rotY;
    // Non-enumerable: Object3D.clone() JSON-serialises userData, and def points back at the object.
    Object.defineProperty(def.object.userData, 'examine', { value: def });
  }
  return defs;
}
