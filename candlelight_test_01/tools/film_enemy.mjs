#!/usr/bin/env node
/**
 * Film strips of an enemy GLB in a plain grey studio, moved by the game's own code (bodyKit.js and, where there is one, the coat).
 *
 *   node tools/film_enemy.mjs <enemy.glb> <out.jpg> "<camera>|<frames>|<from s>|<to s>|<clip>,<seconds>[,<m/s>[,<fade s>]]|..." ...
 *
 *   node tools/film_enemy.mjs assets/models/enemies/wax_servant.glb /tmp/walk.jpg \
 *     'side|8|2|3|idle,1|walk,2.2,.78,.2'  'hip|8|1|2.6|idle,1|attack_windup,.62|attack_strike,.99'
 *
 * One row per spec. Cameras: side right front back wide top hip hipback. The clip name `bind` leaves the rest pose. `--rigid` switches the
 * coat simulation off: a fault that stays is in the mesh or its weights. Needs playwright, like verify_engine.mjs.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../engine');
const { chromium } = createRequire('/')('playwright');
const esbuild = createRequire(path.join(ENGINE, 'package.json'))('esbuild');
const args = process.argv.slice(2), rigid = args.includes('--rigid');
const [glb, out, ...specs] = args.filter((a) => a !== '--rigid');
if (!specs.length) { console.error('Usage: node tools/film_enemy.mjs <enemy.glb> <out.jpg> "<camera>|<frames>|<from>|<to>|<clip>,<seconds>[,<m/s>[,<fade>]]|..." ...'); process.exit(2); }

const studio = `
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { fromFile } from './src/ai/bodyKit.js';
const W = 300, H = 400, renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.shadowMap.enabled = true;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8a8d92);
scene.add(new THREE.HemisphereLight(0xffffff, 0x777788, 2.4));
const sun = new THREE.DirectionalLight(0xfff0dd, 3.2); sun.castShadow = true; scene.add(sun, sun.target);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x777a80 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
const grid = new THREE.GridHelper(40, 160, 0x444444, 0x666666); grid.position.y = 0.001; scene.add(floor, grid);
const camera = new THREE.PerspectiveCamera(36, W / H, 0.05, 50);
const FROM = { side: [-3.1, 1.05, 0], right: [3.1, 1.05, 0], front: [-0.9, 1.2, 3], back: [1.4, 1.15, -2.8], wide: [-4.2, 1.3, 2.2], top: [-1.3, 2, -0.3], hip: [-1, 1.1, 0.9], hipback: [-0.9, 1.15, -1] };
let file;
window.load = async (b64, rigid) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  file = await new Promise((ok, no) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(bytes.buffer, '', ok, no));
  if (rigid) file.scene.traverse((o) => { if (o.name.startsWith('coat_')) o.name = 'rigid_' + o.name; });
};
window.film = (view, count, from, to, segments) => {
  const body = fromFile(file, file.animations[0].name.split('_')[0], {}), step = 1 / 60, shots = [];
  body.root.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  scene.add(body.root);
  let t = 0, z = 0, v = 0;
  for (const [clip, seconds, speed, fade] of segments) {
    if (clip !== 'bind') body.play(clip, { fade, once: !['idle', 'walk', 'chase', 'investigate', 'down_loop', 'kneel_loop'].includes(clip) });
    for (let k = 0; k < Math.round(seconds / step); k++) {
      v += (speed - v) * (1 - Math.exp(-step * 8)); z += v * step;
      body.root.position.z = z; body.update(step, t); t += step;
      if (shots.length >= count || t < from + (to - from) * shots.length / Math.max(1, count - 1)) continue;
      const [x, y, dz] = FROM[view], top = view === 'top';
      camera.position.set(x, y, z + dz); camera.lookAt(0, top ? 0.1 : 0.84, z + (top ? 0.35 : 0));
      sun.position.set(-2.5, 4, 2 + z); sun.target.position.set(0, 0, z);
      renderer.render(scene, camera); shots.push(renderer.domElement.toDataURL('image/jpeg', 0.9));
    }
  }
  scene.remove(body.root); body.dispose();
  return shots;
};`;
const built = await esbuild.build({ stdin: { contents: studio, resolveDir: ENGINE }, bundle: true, format: 'iife', write: false, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });
const problems = [], rows = [];
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.setContent('<body></body>');
  await page.addScriptTag({ content: built.outputFiles[0].text });
  await page.evaluate(([b, r]) => window.load(b, r), [fs.readFileSync(glb).toString('base64'), rigid]);
  for (const spec of specs) {
    const [view, count, from, to, ...clips] = spec.split('|');
    const segments = clips.map((c) => { const [clip, s, speed, fade] = c.split(','); return [clip, +s, +(speed || 0), fade === undefined ? 0.08 : +fade]; });
    rows.push(await page.evaluate((a) => window.film(...a), [view, +count, +from, +to, segments]));
  }
  await page.setViewportSize({ width: 300 * Math.max(...rows.map((r) => r.length)), height: 400 * rows.length });
  await page.setContent(`<style>body{margin:0;font-size:0;white-space:nowrap}</style>${rows.map((r) => `<div>${r.map((u) => `<img src="${u}">`).join('')}</div>`).join('')}`);
  await page.screenshot({ path: out, type: 'jpeg', quality: 88 });
} finally { await browser.close(); }
for (const p of problems) console.error(`[ERROR] ${p}`);
console.log(`[${problems.length ? 'FAIL' : 'OK'}] ${out}: ${rows.map((r) => r.length).join(' + ')} frames`);
process.exit(problems.length ? 1 : 0);
