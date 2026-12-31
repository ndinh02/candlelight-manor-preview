#!/usr/bin/env node
/**
 * Looks at how the hands hold things, in the real game: measures each finger against the object, writes the
 * object's surface for solve_grip.mjs, and photographs every grip from the player's eye and from three sides.
 *
 *   npx vite --port 4190                       (in engine/, in another terminal)
 *   node tools/grip_lab.mjs <out folder> [--url http://localhost:4190/] [--only lantern,candle]
 *
 * Needs Playwright (NODE_PATH). `gap` is the distance in mm between the glove's finger link and the object: below 0 it is
 * inside, above about 3 it floats. `wrist` is the angle in degrees between hand and forearm: people keep it under about 30.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const argv = process.argv.slice(2);
const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 ? argv.splice(i, 2)[1] : d; };
const url = opt('--url', 'http://localhost:4190/'), only = opt('--only', 'candle,lantern,flashlight,revolver_webley,coach_gun,percussion_pistol').split(',');
const out = argv[0] ?? '.scratch/grips';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => {
  let q = [], now = 5000;
  window.requestAnimationFrame = (c) => { q.push(c); return q.length; };
  performance.now = () => now;
  window.__step = (n = 1, ms = 16.667) => { for (let i = 0; i < n; i++) { now += ms; const k = q; q = []; for (const f of k) f(now); } };
});
await page.goto(`${url}?capture=1&calm=1`);
await page.waitForFunction(() => window.__MANOR__ && document.getElementById('loading-overlay')?.classList.contains('done'), null, { timeout: 180000, polling: 200 });
await page.evaluate(async () => {
  const m = window.__MANOR__;
  __step(5); m.toggleHUD(false);
  for (const i of ['flashlight', 'lantern', 'revolver_webley', 'ammo_revolver_455', 'coach_gun', 'ammo_shells_12g', 'percussion_pistol']) m.giveItem(i);
  m.teleportToRoom('zone_e'); m.setCamera(-9, 1.6, -4.4, -11.6, 1.3, -4.2, 55);
  const THREE = window.__THREE_LAB__ = await import('/node_modules/three/build/three.module.js').catch(() => null);
  if (!THREE) throw new Error('three is only reachable on the vite dev server');
});

const results = {};
for (const kind of only) {
  const r = await page.evaluate(async ({ kind }) => {
    const m = window.__MANOR__, T = window.__THREE_LAB__, rig = m.fpRig;
    m.setHeld(kind); __step(150);
    const eye = document.getElementById('viewport').toDataURL('image/jpeg', 0.92);
    const V = (o) => new T.Vector3().setFromMatrixPosition(o.matrixWorld);
    const obj = m.heldObject();
    // The object's surface as points about 1.5 mm apart.
    const pts = [];
    obj.updateWorldMatrix(true, true);
    obj.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes.position || !o.visible) return;
      if (o.material?.blending === 2) return; // the flame
      const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count;
      const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
      for (let i = 0; i < n; i += 3) {
        const g = (k) => (ix ? ix.getX(i + k) : i + k);
        a.fromBufferAttribute(p, g(0)).applyMatrix4(o.matrixWorld); b.fromBufferAttribute(p, g(1)).applyMatrix4(o.matrixWorld); c.fromBufferAttribute(p, g(2)).applyMatrix4(o.matrixWorld);
        const s = Math.min(40, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.0015));
        for (let u = 0; u <= s; u++) for (let v = 0; v <= s - u; v++) pts.push(a.x + (b.x - a.x) * u / s + (c.x - a.x) * v / s, a.y + (b.y - a.y) * u / s + (c.y - a.y) * v / s, a.z + (b.z - a.z) * u / s + (c.z - a.z) * v / s);
      }
    });
    const RAD = { index: 0.0107, middle: 0.0111, ring: 0.0106, pinky: 0.0093, thumb: 0.0125 }, TIP = { index: 0.017, middle: 0.018, ring: 0.017, pinky: 0.014, thumb: 0.020 };
    const F = ['index', 'middle', 'ring', 'pinky'], D = Math.PI / 180;
    const measure = (hand) => {
      const near = pts; const res = {};
      const seg = (a, b, r) => {
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = dx * dx + dy * dy + dz * dz; let best = 9;
        for (let i = 0; i < near.length; i += 3) {
          const px = near[i] - a.x, py = near[i + 1] - a.y, pz = near[i + 2] - a.z;
          const t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / L));
          const d = (px - dx * t) ** 2 + (py - dy * t) ** 2 + (pz - dz * t) ** 2;
          if (d < best) best = d;
        }
        return Math.sqrt(best) - r;
      };
      res.link = (f, j) => {
        const a = V(hand.bones[`${f}_0${j}`]);
        const b = j < 3 ? V(hand.bones[`${f}_0${j + 1}`]) : new T.Vector3(0, 0, -TIP[f]).applyMatrix4(hand.bones[`${f}_03`].matrixWorld);
        return seg(a, b, RAD[f] * (j === 3 ? 0.92 : 1));
      };
      return res;
    };
    const report = (hand) => {
      const me = measure(hand), o = {};
      for (const f of [...F, 'thumb']) o[f] = [1, 2, 3].map((j) => +(me.link(f, j) * 1000).toFixed(1));
      const w = V(hand.bones.hand_wrist), e = V(hand.bones.forearm_twist), z = new T.Vector3(0, 0, 1).transformDirection(hand.bones.hand_wrist.matrixWorld);
      o.wrist = Math.round(z.angleTo(e.sub(w).normalize()) / D);
      return o;
    };
    const right = rig.right;
    right.root.updateWorldMatrix(true, true);
    const now = report(right);
    // The same points in the object's own space, for solve_grip.mjs.
    const inv = obj.matrixWorld.clone().invert(), own = [], v0 = new T.Vector3();
    for (let i = 0; i < pts.length; i += 3) { v0.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(inv); own.push(+v0.x.toFixed(4), +v0.y.toFixed(4), +v0.z.toFixed(4)); }
    const leftNow = rig.left.root.visible ? report(rig.left) : null;
    // Photograph the grip in plain clay: hand grey, object brown.
    const scene = new T.Scene(); scene.background = new T.Color(0xb8b8b4);
    scene.add(new T.HemisphereLight(0xffffff, 0x554d44, 2.2)); const sun = new T.DirectionalLight(0xffffff, 2.4); sun.position.set(0.6, 1, 0.8); scene.add(sun);
    const cam0 = new T.Matrix4().copy(m.camera ? m.camera.matrixWorld : new T.Matrix4());
    const COL = [[/leather|glove/, 0x6b4a38], [/skin/, 0xd8a184], [/linen/, 0xe8e0cc], [/wool/, 0x4a4a50]];
    const bake = (root, tool) => root.traverse((o) => {
      if (!o.isMesh || !o.visible || o.material?.blending === 2) return;
      const p = o.geometry.attributes.position, arr = new Float32Array(p.count * 3), v = new T.Vector3();
      for (let i = 0; i < p.count; i++) { if (o.isSkinnedMesh) o.getVertexPosition(i, v); else v.fromBufferAttribute(p, i); v.applyMatrix4(o.matrixWorld).toArray(arr, i * 3); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(arr, 3)); if (o.geometry.index) g.setIndex(Array.from(o.geometry.index.array)); g.computeVertexNormals();
      const nm = (Array.isArray(o.material) ? o.material[0] : o.material)?.name ?? '';
      scene.add(new T.Mesh(g, new T.MeshStandardMaterial({ color: tool ? 0xc9a13a : COL.find(([r]) => r.test(nm))?.[1] ?? 0x999999, roughness: 0.75, side: T.DoubleSide, metalness: 0 })));
    });
    right.root.updateMatrixWorld(true); right.root.traverse((o) => o.skeleton?.update());
    bake(right.root, false); if (rig.left.root.visible) { rig.left.root.traverse((o) => o.skeleton?.update()); bake(rig.left.root, false); } bake(obj, true);
    window.__LAB_R__ ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    const R = window.__LAB_R__; R.setSize(640, 640);
    const c = V(right.bones.middle_01).lerp(V(right.bones.socket_prop), 0.5), views = [];
    const fwd = new T.Vector3(-2.6, -0.3, 0.2).normalize(), side = new T.Vector3().crossVectors(fwd, new T.Vector3(0, 1, 0)).normalize(), up = new T.Vector3().crossVectors(side, fwd);
    for (const [s, u, b] of [[0, 0.25, 1], [-1, 0.15, 0.15], [1, 0.3, 0.1], [-0.35, 0.2, -1]]) {
      const cam = new T.PerspectiveCamera(30, 1, 0.01, 10);
      cam.position.copy(c).addScaledVector(side, s * 0.62).addScaledVector(up, u * 0.62).addScaledVector(fwd, -b * 0.62); cam.lookAt(c); R.render(scene, cam); views.push(R.domElement.toDataURL('image/jpeg', 0.9));
    }
    return { eye, views, now, own, leftNow };
  }, { kind });
  results[kind] = { right: r.now, left: r.leftNow };
  fs.writeFileSync(path.join(out, `${kind}.points.json`), JSON.stringify(r.own));
  [r.eye, ...r.views].forEach((u, i) => fs.writeFileSync(path.join(out, `${kind}_${['eye', 'back', 'left', 'right', 'front'][i]}.jpg`), Buffer.from(u.split(',')[1], 'base64')));
  console.log(kind, 'gaps mm', JSON.stringify(r.now));
  if (r.leftNow) console.log(kind, 'left hand', JSON.stringify(r.leftNow));
}
fs.writeFileSync(path.join(out, 'grips.json'), JSON.stringify(results, null, 1));
if (errors.length) console.log('page errors:', errors.slice(0, 3));
await browser.close();
