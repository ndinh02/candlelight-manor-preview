#!/usr/bin/env node
/**
 * End-to-end check of the running engine in headless Chromium.
 *
 *   node tools/verify_engine.mjs [baseUrl] [section,section] [--shots dir]
 *
 * baseUrl defaults to http://localhost:4173/ (npm run preview); use http://localhost:5173/ for npm run dev.
 * Time is stepped by hand, so results do not depend on how slowly software GL draws.
 * Exit code 1 if anything failed.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire('/')('playwright');
const argv = process.argv.slice(2);
const shotsAt = argv.indexOf('--shots');
const shotsDir = shotsAt >= 0 ? argv.splice(shotsAt, 2)[1] : null;
const base = argv[0] ?? 'http://localhost:4173/';
const only = argv[1]?.split(',');
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : `  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
};

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});

/** Opens the game with a hand-stepped clock. `page.step(n, ms)` runs n frames of ms each. */
async function boot(query = '', { size = [480, 270], storage = null, route = null } = {}) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] } });
  const page = await context.newPage();
  page.problems = [];
  page.warnings = [];
  page.on('console', (m) => {
    if (m.type() === 'error') page.problems.push(m.text().slice(0, 600));
    if (m.type() === 'warning') page.warnings.push(m.text().slice(0, 600));
  });
  page.on('pageerror', (e) => page.problems.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) page.problems.push(`${r.status()} ${r.url()}`); });
  if (route) await page.route(...route);
  await page.addInitScript((saved) => {
    if (saved && !sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('manor-progress', JSON.stringify(saved)); }
    let queue = [];
    let now = 5000;
    window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
    performance.now = () => now;
    window.__step = (n = 1, ms = 16) => {
      for (let i = 0; i < n; i++) { now += ms; const q = queue; queue = []; for (const f of q) f(now); }
    };
  }, storage);
  await page.goto(base + query);
  await page.waitForFunction(() => document.getElementById('loading-overlay')?.classList.contains('done')
    || /Error/.test(document.getElementById('loading-status')?.textContent ?? ''), null, { timeout: 240000, polling: 300 });
  page.step = (n = 1, ms = 16, draw = false) => page.evaluate(([a, b, d]) => {
    window.__MANOR__.setRenderEnabled(d); window.__step(a, b); window.__MANOR__.setRenderEnabled(true);
  }, [n, ms, draw]);
  page.shot = async (name) => { if (shotsDir) fs.writeFileSync(path.join(shotsDir, `${name}.png`), await grab(page)); };
  return page;
}
const grab = async (page) => {
  const url = await page.evaluate(() => { window.__step(1, 0); return document.getElementById('viewport').toDataURL(); });
  return Buffer.from(url.split(',')[1], 'base64');
};
const kinds = (list) => list.filter((w) => !/GPU stall|GL Driver Message|wound against their own normals/i.test(w));

const sections = {
  /** Context flags, zero 404s, sampler budget. */
  async context() {
    const plain = await boot('');
    check('drawing buffer not preserved by default', (await plain.evaluate(() => window.__MANOR__.renderer.getContext().getContextAttributes().preserveDrawingBuffer)) === false);
    await plain.context().close();
    const page = await boot('?capture=1');
    check('?capture=1 preserves the drawing buffer', await page.evaluate(() => window.__MANOR__.renderer.getContext().getContextAttributes().preserveDrawingBuffer));
    for (const [view, held] of [[0, 'candle'], [5, 'flashlight'], [6, 'lantern'], [6, 'flashlight']]) {
      await page.evaluate(([v, h]) => { const M = window.__MANOR__; M.setViewpoint(v); M.setHeld(h); window.__step(2, 16); }, [view, held]);
    }
    const programs = await page.evaluate(() => {
      const { renderer } = window.__MANOR__;
      const gl = renderer.getContext();
      const samplers = new Set([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_CUBE_SHADOW, gl.SAMPLER_2D_ARRAY]);
      const out = { max: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), glError: gl.getError(), rows: [] };
      for (const p of renderer.info.programs) {
        const n = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS);
        let used = 0;
        for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p.program, i); if (samplers.has(u.type)) used += u.size; }
        const flags = /manor-phys-v1:([\w+]*)/.exec(p.cacheKey)?.[1];
        out.rows.push({ kind: flags ? `physical ${flags}` : p.name || p.type, uniforms: n, samplers: used, linked: gl.getProgramParameter(p.program, gl.LINK_STATUS) });
      }
      return out;
    });
    const worst = {};
    for (const r of programs.rows) if (!worst[r.kind] || worst[r.kind].samplers < r.samplers) worst[r.kind] = r;
    for (const r of Object.values(worst).sort((a, b) => b.samplers - a.samplers)) console.log(`      ${String(r.samplers).padStart(2)} samplers  ${String(r.uniforms).padStart(3)} uniforms  ${r.kind}`);
    const budget = (kind) => (kind.includes('floor') ? 12 : kind.startsWith('physical') ? 10 : 12);
    const over = programs.rows.filter((r) => r.samplers > budget(r.kind));
    check('every program links and fits its sampler budget', !over.length && programs.rows.every((r) => r.linked) && programs.rows.some((r) => r.kind.includes('floor')) && programs.rows.some((r) => r.kind.includes('reveal')), over);
    check('no GL error', programs.glError === 0, programs.glError);
    check('no console errors, page errors or failed requests', !page.problems.length, page.problems);
    check('no shader warnings', !kinds(page.warnings).length, kinds(page.warnings));
    await page.context().close();
  },

  /** Every sound file and every impulse response downloads and decodes. */
  async audio() {
    const page = await boot('?capture=1');
    const r = await page.evaluate(async () => {
      const manifest = await (await fetch('./audio/sounds.json')).json();
      const files = new Set();
      const walk = (v) => { if (typeof v === 'string') { if (/\.(webm|m4a|ogg|mp3|wav|opus|flac)$/i.test(v)) files.add(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
      walk(manifest);
      const ctx = new OfflineAudioContext(2, 48000, 48000);
      const bad = [];
      for (const f of files) {
        try {
          const res = await fetch(`./audio/${f}`);
          if (!res.ok) throw new Error(res.status);
          await ctx.decodeAudioData(await res.arrayBuffer());
        } catch (e) { bad.push(`${f}: ${e.message}`); }
      }
      return { files: files.size, bad, keys: Object.keys(manifest), loaded: window.__MANOR__.sound.loadedCount() };
    });
    check('every file named in sounds.json decodes', r.files > 0 && !r.bad.length, { files: r.files, bad: r.bad });
    await page.mouse.click(200, 100);
    await page.waitForFunction(() => window.__MANOR__.sound.state().context === 'running', null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.waitForTimeout(6000);
    const s = await page.evaluate(() => ({ ...window.__MANOR__.sound.state(), mapped: window.__MANOR__.sound.loadedCount() }));
    check('every mapped event is decoded by the engine', s.mapped > 0 && s.decoded.length === s.mapped, `${s.decoded.length}/${s.mapped}`);
    const wet = [];
    for (const room of await page.evaluate(() => fetch('./audio/sounds.json').then((x) => x.json()).then((m) => Object.keys(m.reverbs ?? {})))) {
      await page.evaluate((id) => window.__MANOR__.sound.setRoom(id), room);
      await page.waitForTimeout(700);
      wet.push([room, await page.evaluate(() => window.__MANOR__.sound.state().reverb)]);
    }
    check('every room gets its recorded impulse response', wet.length > 0 && wet.every(([room, r]) => r.room === room && r.source && r.source !== 'procedural'), wet);
    check('no failed audio requests', !page.problems.length, page.problems);
    await page.context().close();
  },

  async lab() {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    const bad = [];
    page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
    page.on('pageerror', (e) => bad.push(e.message));
    await page.goto(`${base}lab/material_bullet_lab.html`);
    await page.waitForFunction(() => window.__LAB__?.ready || window.__LAB__?.getStats?.().consoleErrors.length, null, { timeout: 180000, polling: 500 });
    const s = await page.evaluate(() => window.__LAB__.getStats());
    check('material lab loads clean', !bad.length && !s.webglErrors.length && !s.consoleErrors.length, { bad, webglErrors: s.webglErrors, consoleErrors: s.consoleErrors });
    await page.close();
  },

  /** The two GLB fixtures: hare swapped in the room, skinned hand in the viewmodel pass, and what happens without the file. */
  async glb() {
    const page = await boot('?capture=1&testSkin=1');
    const hare = await page.evaluate(() => {
      const g = window.__MANOR__.scene.getObjectByName('OBJ_09');
      let meshes = 0, physical = 0;
      let examine;
      g?.traverse((o) => { examine ??= o.userData.examine?.name; if (o.isMesh) { meshes++; if (o.material.isManorPhysical || o.material.fragmentShader) physical++; } });
      return { found: !!g, meshes, physical, pos: g?.getWorldPosition(g.position.clone()).toArray().map((x) => +x.toFixed(2)), examine };
    });
    check('hare is swapped in at its place', hare.found && hare.meshes > 0 && hare.meshes === hare.physical && Math.abs(hare.pos[0] - 5.42) < 0.02 && Math.abs(hare.pos[2] + 1.08) < 0.02 && !!hare.examine, hare);
    const solid = await page.evaluate(() => { const w = window.__MANOR__.walkMap; const [x, z] = w.nearestStand(5.42, -1.08); return Math.hypot(x - 5.42, z + 1.08); });
    check('you cannot stand inside its pedestal', solid > 0.25, solid);
    const pose = () => page.evaluate(() => {
      const { mesh, mixer, scene } = window.__MANOR__.testSkin;
      scene.updateMatrixWorld(true); mesh.skeleton.update();
      const v = mesh.position.clone();
      const n = mesh.geometry.attributes.position.count;
      const out = [];
      for (let i = 0; i < n; i += Math.ceil(n / 24)) { mesh.getVertexPosition(i, v); out.push(...v.toArray()); }
      return { out, time: mixer.time, bones: mesh.skeleton.bones.length, tangents: !!mesh.geometry.attributes.tangent, clip: mixer._actions[0].getClip().name, key: mesh.material.manorFlags };
    });
    await page.step(1, 16, true);
    const a = await pose();
    await page.step(20, 40);
    await page.step(1, 16, true);
    const b = await pose();
    const moved = Math.max(...a.out.map((x, i) => Math.abs(x - b.out[i])));
    check('fp_test_idle bends the skinned hand', a.clip === 'fp_test_idle' && moved > 1e-4, { moved: +moved.toFixed(5), bones: a.bones, tangents: a.tangents, flags: a.key });
    const skinned = await page.evaluate(() => {
      const { renderer } = window.__MANOR__; const gl = renderer.getContext();
      return renderer.info.programs.filter((p) => gl.getProgramParameter(p.program, gl.ATTACHED_SHADERS) >= 0 && gl.getAttribLocation(p.program, 'skinIndex') >= 0).map((p) => /manor-phys-v1:([\w+]*)/.exec(p.cacheKey)?.[1] ?? p.name);
    });
    check('a patched program was compiled with skinning', skinned.some((k) => k.includes('vm')), skinned);
    check('no GL error or console error', (await page.evaluate(() => window.__MANOR__.renderer.getContext().getError())) === 0 && !page.problems.length, page.problems);
    await page.shot('glb-skin');
    await page.context().close();

    const missing = await boot('?capture=1', { route: ['**/obj_09_leaping_hare.glb', (r) => r.fulfill({ status: 404, body: '' })] });
    const still = await missing.evaluate(() => { let n = 0; window.__MANOR__.scene.getObjectByName('OBJ_09')?.traverse((o) => { if (o.isMesh && o.visible) n++; }); return n; });
    const warned = missing.warnings.filter((w) => w.includes('obj_09'));
    check('without the .glb the built-in hare stays, with one warning', still > 0 && warned.length === 1 && !missing.problems.some((p) => !p.includes('404')), { meshes: still, warned });
    await missing.context().close();
  },

  /** Portrait numerals: torch only, held 0.7 s, once. */
  async portrait() {
    const page = await boot('?capture=1', { size: [640, 360] });
    const M = (fn, arg) => page.evaluate(fn, arg);
    await M(() => { const m = window.__MANOR__; m.setHeld('candle'); m.setCamera(4.8, 1.6, -1.0, 6.6, 1.9, -0.095, 55); });
    await page.step(60, 16);
    check('candle does not reveal', (await M(() => window.__MANOR__.portraitClue())).reveal === 0);
    await M(() => window.__MANOR__.setHeld('flashlight'));
    await page.step(20, 16);
    const early = await M(() => window.__MANOR__.portraitClue());
    await page.step(50, 16);
    const late = await M(() => ({ ...window.__MANOR__.portraitClue(), notes: window.__MANOR__.puzzleState().notes.map((n) => n.id) }));
    check('raking torch reveals and announces after 0.7 s', early.reveal > 0.6 && !early.announced && late.announced && late.notes.filter((n) => n === 'portrait-digits').length === 1, { early, late });
    await page.step(2, 16, true);
    await page.shot('portrait-rake');
    await page.context().close();
  },

  /** Click the leaning bust, turn it over, take the pick; then examine the watch and the hare. */
  async examine() {
    const page = await boot('?capture=1', { size: [640, 360] });
    const openAt = async (pos, from) => {
      await page.evaluate(([p, f]) => window.__MANOR__.setCamera(...f, ...p, 45), [pos, from]);
      await page.step(2, 16);
      await page.mouse.move(320, 180);
      await page.step(8, 30);
      await page.mouse.click(320, 180);
      await page.step(3, 30);
      return page.evaluate(() => window.__MANOR__.interact());
    };
    const centre = (name) => page.evaluate((n) => window.__MANOR__.interact().targets.find((t) => t.name === n)?.center, name);
    const flip = async () => {
      await page.mouse.move(320, 340); await page.mouse.down();
      for (let i = 1; i <= 15; i++) await page.mouse.move(320, 340 - i * 16);
      await page.mouse.up();
    };
    const bust = await centre('Leaning bust');
    const st = await openAt(bust, [bust[0] + 0.1, bust[1] + 0.05, bust[2] + 1.2]);
    check('bust opens in the examine view', st.examining, st.hovered);
    const audit = await page.evaluate(() => window.__MANOR__.examineAudit());
    check('examine uses studio-aware materials only', audit.materials.join() === 'studio-aware', audit);
    await flip();
    await page.evaluate(() => { window.__MANOR__.setRenderEnabled(true); window.__step(16, 40); });
    await page.shot('examine-bust-underside');
    const take = page.getByRole('button', { name: 'Take pick' });
    const has = await take.count();
    if (has) await take.click();
    const after = await page.evaluate(() => window.__MANOR__.puzzleState());
    check('underside gives the inscription and the pick', has === 1 && after.bag.includes('pick') && after.notes.some((n) => n.id === 'bust-underside'), { notes: after.notes.map((n) => n.id), bag: after.bag });
    await page.keyboard.press('Escape');
    await page.step(20, 30, true);
    for (const [name, off] of [['Pocket watch', [0.25, 0.55, 0.45]], ['Leaping hare', [0.9, 0.2, -0.9]]]) {
      const all = await page.evaluate(() => window.__MANOR__.interact().targets.map((t) => t.name));
      const real = all.find((n) => n.toLowerCase().includes(name.split(' ')[1].toLowerCase()));
      const c = real && await centre(real);
      const s = c && await openAt(c, c.map((x, i) => x + off[i]));
      const a = await page.evaluate(() => window.__MANOR__.examineAudit());
      check(`${real ?? name} examines`, !!s?.examining && a.materials.join() === 'studio-aware', a);
      await page.evaluate(() => window.__step(14, 40));
      await page.shot(`examine-${name.split(' ')[1]}`);
      await page.keyboard.press('Escape');
      await page.step(10, 30, true);
    }
    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },
};

for (const [name, run] of Object.entries(sections)) {
  if (only && !only.includes(name)) continue;
  const t0 = Date.now();
  console.log(`\n== ${name}`);
  try { await run(); } catch (e) { check(`${name} ran to the end`, false, e.message.split('\n')[0]); }
  console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
