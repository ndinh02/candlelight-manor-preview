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
  page.setDefaultNavigationTimeout(120000); // software drawing on a busy machine is slow to let go of the old page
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
    if (saved && !sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('manor-progress-full', JSON.stringify(saved)); }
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

/** Boots with the west door open (another `mode` leaves it locked), and the hands to play with. */
/** `calm` leaves the household out, so that a test about rooms is not interrupted. */
async function bootWing2(calm = true, { mode = 'wing2=1', storage = null } = {}) {
  const page = await boot(`?capture=1&${mode}${calm ? '&calm=1' : ''}`, { size: [640, 360], storage });
  const M = (fn, arg) => page.evaluate(fn, arg);
  const go = async (id) => { await M((r) => window.__MANOR__.teleportToRoom(r), id); await page.step(3, 16); await M(() => window.__step(1, 16)); };
  const state = () => M(() => { const m = window.__MANOR__; return { room: m.getCurrentRoom(), visible: [...m.portals.visible], calls: m.getPerfStats().calls, portals: m.portalState(), wing2: m.wing2.state(), puzzle: m.puzzleState() }; });
  /** Looks at a named thing from an offset and clicks it. */
  const click = async (name, off) => {
    const c = await M((n) => window.__MANOR__.interact().targets.find((t) => t.name === n)?.center, name);
    if (!c) throw new Error(`nothing called "${name}" to click`);
    let seen = null; // an open grille or a ring has nothing at its middle, so look a hand's breadth to every side as well
    for (const d of [[0, 0, 0], [0, 0.22, 0], [0, -0.22, 0], [0.22, 0, 0], [-0.22, 0, 0], [0, 0, 0.22], [0, 0, -0.22]]) {
      await M(([p, f]) => window.__MANOR__.setCamera(...f, ...p, 45), [c.map((x, i) => x + d[i]), c.map((x, i) => x + off[i])]);
      await page.step(2); await page.mouse.move(320, 181); await page.step(4); await page.mouse.move(320, 180); await page.step(8, 30);
      seen = await M(() => window.__MANOR__.interact().hovered);
      if (seen?.name === name) break;
    }
    await page.mouse.click(320, 180); await page.step(4, 30);
    return seen?.name;
  };
  const press = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (!await b.count()) throw new Error(`no button "${name}"`); await b.evaluate((e) => e.click()); await page.step(4, 30); };
  const escape = async () => { await page.keyboard.press('Escape'); await page.step(20, 30); };
  return { page, M, go, state, click, press, escape };
}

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
        const flags = /manor-phys-v\d+:([\w+]*)/.exec(p.cacheKey)?.[1];
        out.rows.push({ kind: flags ? `physical ${flags}` : p.name || p.type, uniforms: n, samplers: used, linked: gl.getProgramParameter(p.program, gl.LINK_STATUS) });
      }
      return out;
    });
    const worst = {};
    for (const r of programs.rows) if (!worst[r.kind] || worst[r.kind].samplers < r.samplers) worst[r.kind] = r;
    for (const r of Object.values(worst).sort((a, b) => b.samplers - a.samplers)) console.log(`      ${String(r.samplers).padStart(2)} samplers  ${String(r.uniforms).padStart(3)} uniforms  ${r.kind}`);
    const budget = (kind) => (kind.includes('floor') ? 14 : kind.includes('reveal') ? 11 : kind.startsWith('physical') ? 10 : kind.startsWith('ballistic') ? 9 : 12);
    const over = programs.rows.filter((r) => r.samplers > budget(r.kind));
    check('every program links and fits its sampler budget', !over.length && programs.rows.every((r) => r.linked) && programs.rows.some((r) => r.kind.includes('floor')) && programs.rows.some((r) => r.kind.includes('reveal')), over);
    check('no GL error', programs.glError === 0, programs.glError);
    check('no console errors, page errors or failed requests', !page.problems.length, page.problems);
    check('no shader warnings', !kinds(page.warnings).length, kinds(page.warnings));
    await page.context().close();
  },

  /** Walls, doorway, line of sight, crouch. */
  async physics() {
    const page = await boot('?capture=1');
    const los = await page.evaluate(() => {
      const M = window.__MANOR__, v = (x, y, z) => M.viewmodelCam.position.clone().set(x, y, z), P = M.physics;
      return { wall: P.hasLineOfSight(v(3, 1.5, -5), v(5, 1.5, -5)), door: P.hasLineOfSight(v(3, 1.5, -9.2), v(5, 1.5, -9.2)) };
    });
    check('the dividing wall blocks sight and the doorway does not', !los.wall && los.door, los);
    // Walk east with the real W key, through the doorway and then into the wall beside it.
    const walk = async (z, seconds) => {
      await page.evaluate((zz) => { window.__MANOR__.setCamera(2.6, 1.6, zz, 9, 1.6, zz, 55); }, z);
      await page.keyboard.down('KeyW'); await page.step(Math.round(seconds / 0.016)); await page.keyboard.up('KeyW');
      return page.evaluate(() => window.__MANOR__.getPlayer().bodyX);
    };
    const through = await walk(-9.2, 2.6), against = await walk(-6.2, 3);
    check('W walks through the doorway', through > 4.6, through);
    check('and stops at the wall', against < 3.95, against);
    await page.keyboard.press('KeyC'); await page.step(60);
    const low = await page.evaluate(() => window.__MANOR__.getPlayer().y);
    check('C lowers the eye', low < 1.15, low);
    check('no console errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** Hands, lantern hood, revolver, shove, cartridges and tonic, through the real keys and mouse buttons. */
  async arsenal() {
    const page = await boot('?capture=1', { size: [960, 540] }); // wide enough that the panel is off the middle
    const S = () => page.evaluate(() => window.__MANOR__.combat.state());
    const sim = (s) => page.step(Math.round(s / 0.016));
    const [cx, cy] = [480, 270];
    await page.evaluate(() => { window.__heard = []; window.addEventListener('manor:sound', (e) => window.__heard.push(e.detail)); window.__MANOR__.setCamera(6.9, 1.6, -4.6, 6.9, 1.9, -11, 55); });
    await page.mouse.move(cx, cy);

    await page.keyboard.press('Digit2'); await sim(0.1);
    check('2 does nothing before the revolver is found', (await S()).held === null);
    await page.evaluate(() => { const M = window.__MANOR__; M.giveItem('flashlight'); M.giveItem('revolver_webley'); M.giveItem('ammo_revolver_455'); M.giveItem('ammo_revolver_455'); });

    const boxes = {};
    for (const kind of ['candle', 'flashlight', 'lantern', 'revolver_webley']) {
      await page.evaluate((k) => window.__MANOR__.setHeld(k), kind); await sim(1.2);
      boxes[kind] = await page.evaluate(() => {
        const M = window.__MANOR__, b = M.heldScreenBox(), r = M.fpRig.right, v = M.viewmodelCam.position.clone();
        const palm = r.bones.socket_prop.getWorldPosition(v), o = M.heldObject().position;
        return { ...b, gap: palm.distanceTo(o), bones: Object.keys(r.bones).length, shown: r.root.visible };
      });
      await page.evaluate(() => window.__step(1, 16)); await page.shot(`arsenal-${kind}`);
    }
    check('every held thing has a box on screen, a glove and all 25 bones', Object.values(boxes).every((b) => b.shown && b.bones === 25 && b.x1 > -1 && b.x0 < 1 && b.y1 > -1 && b.y0 < 1 && b.gap < 0.32), boxes);

    await page.evaluate(() => window.__MANOR__.setHeld('flashlight')); await sim(1);
    const lit = await page.evaluate(() => window.__MANOR__.sharedUniforms.uHandCol.value.x);
    await page.keyboard.press('KeyX'); await sim(0.4);
    const shut = await page.evaluate(() => ({ x: window.__MANOR__.sharedUniforms.uHandCol.value.x, seen: window.__MANOR__.combat.lightVisibility(), angle: window.__MANOR__.heldObject().userData.shutterPivot.rotation.y }));
    check('X hoods the lantern: no light, 0.08 seen', lit > 5 && shut.x === 0 && Math.abs(shut.seen - 0.08) < 1e-6 && shut.angle === 0, { lit, ...shut });
    await page.mouse.click(cx, cy, { button: 'middle' }); await sim(0.4);
    await page.mouse.down({ button: 'right' }); await sim(1);
    const beam = await page.evaluate(() => ({ glare: window.__MANOR__.getBullseyeGlareState().active, x: window.__MANOR__.sharedUniforms.uHandCol.value.x, fov: window.__MANOR__.viewmodelCam.fov, state: window.__MANOR__.getFeelState().stance }));
    check('middle mouse opens it, right mouse brightens the beam by 35%', beam.glare && Math.abs(beam.x / lit - 1.35) < 0.02, beam);
    await page.mouse.up({ button: 'right' }); await sim(0.6);

    await page.keyboard.press('Digit2'); await sim(1);
    const drawn = await S();
    check('2 draws the revolver, six in, eight spare', drawn.held === 'revolver_webley' && drawn.gun.loaded === 6 && drawn.gun.reserve === 8, drawn.gun);
    await page.mouse.click(cx, cy); await sim(0.3);
    check('an unlocked, unaimed click does not fire', (await S()).gun.loaded === 6);
    await page.keyboard.press('KeyR'); await sim(0.3);
    check('R on a full gun looks it over', (await S()).gun.phase === 'inspect');
    await sim(2);
    await page.mouse.down({ button: 'right' }); await sim(1.3);
    const aimed = { ...(await S()), hud: await page.evaluate(() => ({ reticle: document.querySelector('.aim-reticle').classList.contains('on'), pips: document.querySelectorAll('.aim-pips.on i.full').length })) };
    const fov = await page.evaluate(() => window.__MANOR__.fov());
    check('aiming settles to 0.35 degrees with four hairlines and six pips', Math.abs(aimed.spread - 0.35) < 0.01 && aimed.hud.reticle && aimed.hud.pips === 6 && Math.abs(fov - 41) < 0.2, { spread: aimed.spread, ...aimed.hud, fov });
    let peak = 0, light = 0;
    await page.mouse.down(); 
    for (let i = 0; i < 9; i++) { await page.step(1); const s = await S(); peak = Math.max(peak, s.recoil.pitch * 57.2958); light = Math.max(light, s.muzzle[0]); if (i === 6) await page.shot('arsenal-shot'); }
    await page.mouse.up(); await sim(0.6);
    const shot = await S(), heard = await page.evaluate(() => window.__heard.at(-1));
    check('a shot: flash, 4.6 degree kick, mark on the wall, heard for 24 m', shot.gun.loaded === 5 && light > 8 && Math.abs(peak - 4.6) < 0.5 && shot.marks >= 1 && heard?.radius === 24, { peak, light, marks: shot.marks, hit: shot.shots.at(-1), heard });
    for (let i = 0; i < 3; i++) { await page.mouse.click(cx, cy); await sim(0.65); }
    await page.mouse.up({ button: 'right' }); await sim(0.2);
    check('four shots leave two', (await S()).gun.loaded === 2);

    await page.keyboard.press('KeyR'); await sim(0.75 + 1.04 + 0.2);
    const mid = await S(); await page.evaluate(() => window.__step(1, 16)); await page.shot('arsenal-reload');
    await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW'); await sim(0.2);
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); await sim(0.8);
    const cut = await S();
    check('breaking into a run stops the reload and keeps the two rounds that were in', mid.gun.phase === 'round' && mid.leftClip && cut.gun.loaded === 4 && cut.gun.reserve === 6 && cut.gun.phase === 'idle', { mid: mid.gun, cut: cut.gun, cases: mid.cases });

    await page.keyboard.press('KeyV'); await sim(0.2);
    const push = await S(); await page.evaluate(() => window.__step(1, 16)); await page.shot('arsenal-shove');
    const parry = await page.evaluate(() => window.__MANOR__.combat.checkParry({ from: [6.9, 1.4, -11] }));
    await sim(0.7); await page.keyboard.press('KeyV'); await sim(0.05); const again = await S();
    check('V puts the left palm out, and early on it parries', push.leftClip === 'fp_shove_parry' && parry && again.shove.t >= 0, { t: push.shove.t, parry, again: again.shove });
    await sim(0.7); await page.keyboard.press('KeyV'); await sim(0.05);
    check('a miss has to be waited out', (await S()).shove.t < 0 && (await S()).shove.cooldown > 0.5);

    const heal = await page.evaluate(() => { const M = window.__MANOR__; M.giveItem('laudanum_tonic'); M.combat.setHp(30); const ok = M.combat.drinkTonic(); return { ok, hp: M.combat.hp(), bag: M.interact().bag }; });
    check('tonic gives 55 health back and the empty slot goes', heal.ok && heal.hp === 85 && !heal.bag.includes('laudanum_tonic'), heal);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('manor-progress-full')));
    check('rounds, spares and health are saved', saved.guns.revolver_webley.loaded === 4 && saved.stacks.ammo_revolver_455 === 6 && saved.hp === 85, { guns: saved.guns, stacks: saved.stacks });
    check('no console errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** What bullets leave behind, and what polished things reflect. */
  async damage() {
    const page = await boot('?capture=1&calm=1', { size: [640, 360] });
    const run = (fn, arg) => page.evaluate(fn, arg);
    await run(() => { // everything that is made once is made here: the hall, its reflection, the first hole
      const M = window.__MANOR__, V = M.scene.position.constructor;
      M.combat.decals.spawnBulletDecal({ point: new V(0, 1.5, -5), normal: new V(1, 0, 0), rayDir: new V(-1, 0, 0) });
      window.__step(12, 60); M.clearDecals(); window.__step(2, 16);
    });
    const before = await run(() => ({ ...window.__MANOR__.renderer.info.memory, programs: window.__MANOR__.renderer.info.programs.length }));
    // 110 real shots through the gun's own ray, all round the hall and the study.
    const many = await run(() => {
      const M = window.__MANOR__, V = M.scene.position.constructor, D = M.combat.decals, kinds = {};
      let most = 0, sent = 0;
      for (let i = 0; sent < 110 && i < 400; i++) {
        const o = i % 2 ? new V(-1, 1.6, -7) : new V(6.4, 1.5, -5.4), a = i * 2.39996, d = new V(Math.cos(a), Math.sin(i * 1.7) * 0.7, Math.sin(a)).normalize();
        const h = M.physics.raycastWorld(o, d, 20);
        if (!h) continue;
        const k = M.matterOf(h.mesh); kinds[k] = (kinds[k] ?? 0) + 1; sent++;
        D.spawnBulletDecal({ point: h.point, normal: h.normal, rayDir: d, matter: k, owner: h.moving ? h.mesh : null, room: M.portals.locate(h.point.x, h.point.z), probe: (p, q, f) => M.physics.raycastWorld(p, q, f)?.distance ?? null });
        most = Math.max(most, M.decalStats().active);
      }
      window.__step(3, 16);
      return { sent, most, kinds, stats: M.decalStats() };
    });
    check('110 shots leave 96 holes, in more than one material, and at most 128 motes', many.sent === 110 && many.most === 96 && many.stats.active === 96 && many.stats.motes <= 128 && Object.keys(many.kinds).length >= 3, many);
    await run(() => { window.__step(1, 16); });
    const after = await run(() => ({ ...window.__MANOR__.renderer.info.memory, programs: window.__MANOR__.renderer.info.programs.length }));
    check('no texture and no geometry is made for a shot', after.textures === before.textures && after.geometries === before.geometries && after.programs === before.programs, { before, after });

    const edge = await run(() => {
      const M = window.__MANOR__, V = M.scene.position.constructor, D = M.combat.decals;
      M.clearDecals();
      const empty = M.decalStats();
      const at = { point: new V(0, 1.5, -5), normal: new V(1, 0, 0) };
      const flat = D.spawnBulletDecal({ ...at, rayDir: new V(-0.25, 0, -0.97).normalize(), matter: 'metal_brass' });
      const steep = D.spawnBulletDecal({ ...at, rayDir: new V(-1, 0, -0.2).normalize(), matter: 'metal_brass' });
      const stone = D.spawnBulletDecal({ ...at, rayDir: new V(-0.25, 0, -0.97).normalize(), matter: 'stone' });
      M.clearDecals();
      return { empty, flat, steep, stone };
    });
    check('they can be wiped, and only a flat shot on metal glances off', edge.empty.active === 0 && edge.empty.motes === 0 && edge.flat.ricochet && !edge.steep.ricochet && !edge.stone.ricochet, edge);

    // A hole in a door goes with the door; a hole in a body goes when the body does.
    const carried = await run(() => {
      const M = window.__MANOR__, V = M.scene.position.constructor, D = M.combat.decals, marks = M.scene.getObjectByName('bullet_marks');
      const leaf = new (Object.getPrototypeOf(M.scene).constructor)(); // any plain object will do
      M.scene.add(leaf); leaf.position.set(0, 1, -5); leaf.updateMatrixWorld(true);
      D.spawnBulletDecal({ point: new V(0, 1.5, -5), normal: new V(1, 0, 0), rayDir: new V(-1, 0, 0), matter: 'wood', owner: leaf });
      const where = () => Array.from(marks.instanceMatrix.array.slice(12, 15)), a = where();
      leaf.position.x += 2; leaf.updateMatrixWorld(true); D.update(0.016);
      const b = where();
      M.scene.remove(leaf); D.update(0.016);
      return { dx: b[0] - a[0], left: M.decalStats().active };
    });
    check('a hole in something that moves moves with it, and leaves with it', Math.abs(carried.dx - 2) < 1e-4 && carried.left === 0, carried);

    // In every room, not only the one the pool was made in: the picture has to change.
    const seen = {};
    for (const [room, cam] of [['zone_a', [-2.2, 1.5, -6.2, -3.8, 1.4, -6.6]], ['zone_b', [6.2, 1.5, -6, 6.2, 1.4, -11]], ['zone_e', [-9, 1.4, -4.4, -11, 1.3, -4.4]], ['zone_h', [-9, 1.6, -15, -9, 1.5, -19]]]) {
      seen[room] = await run(([id, c]) => {
        const M = window.__MANOR__, V = M.scene.position.constructor, gl = M.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const grab = () => { M.setCamera(...c, 40); window.__step(1, 0); const b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
        M.teleportToRoom(id); M.setHeld('candle'); M.clearDecals(); M.setCamera(...c, 40); window.__step(3, 16);
        const o = new V(...c.slice(0, 3)), d = new V(...c.slice(3, 6)).sub(o).normalize(), hit = M.physics.raycastWorld(o, d, 20);
        M.combat.decals.spawnBulletDecal({ point: hit.point, normal: hit.normal, rayDir: d, matter: M.matterOf(hit.mesh), scale: 4 });
        M.setRenderEnabled(false); window.__step(90, 16); M.setRenderEnabled(true); // the dust settles
        const b = grab(), marks = M.scene.getObjectByName('bullet_marks'), count = marks.count;
        marks.count = 0; const a = grab(); marks.count = count; // the same instant without it
        let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 20) n++;
        return n;
      }, [room, cam]);
    }
    check('a hole shows in the hall, the study, the steward\'s office and the glasshouse', Object.values(seen).every((n) => n > 20 && n < 20000), seen);

    const layers = await run(() => { const M = window.__MANOR__; M.teleportToRoom('zone_e'); window.__step(3, 16); const out = []; M.scene.traverse((o) => { if (['bullet_marks', 'vfx_casings', 'vfx_muzzle_flash', 'vfx_gunsmoke', 'vfx_impact_bursts'].includes(o.name)) out.push(o.layers.mask); }); return out; });
    check('spent cases, holes and combat VFX are never filed under a room out of sight', layers.length === 5 && layers.every((m) => m === 1), layers);

    const flesh = await run(() => {
      const M = window.__MANOR__, V = M.scene.position.constructor;
      M.teleportToRoom('zone_e');
      const id = M.spawnEnemy('wax_servant', 'zone_e', -10.4, -4.4);
      M.setRenderEnabled(false); window.__step(4, 16); M.setRenderEnabled(true);
      const z = M.combat.enemies.zones().filter((q) => q.id === id), chest = z.find((q) => /torso|chest|body/.test(q.zone ?? q.name ?? '')) ?? z[0];
      const c = (chest.center ?? chest.a ?? chest.pos).clone?.() ?? new V(...(chest.center ?? chest.a ?? chest.pos));
      const o = c.clone().add(new V(1.2, 0.05, 0)), d = c.clone().sub(o).normalize(), s = M.combat.enemies.surface(id, o, d);
      return s && { off: s.point.distanceTo(c), bone: s.bone.name, matter: M.matterOf(s.mesh, s.materialIndex), facing: s.normal.dot(d) };
    });
    check('a body is marked on its skin, on the bone behind it', flesh && flesh.off < 0.45 && flesh.bone && flesh.facing < 0.2, flesh);

    // ---- reflections ----
    const first = await run(() => { const M = window.__MANOR__; M.teleportToRoom('zone_b'); window.__step(2, 16); const mid = M.reflections(); window.__step(20, 60); return { mid, end: M.reflections() }; });
    check('a room is mirrored a face at a time, then kept', first.end.room === 'zone_b' && first.end.mix > 0.9 && !first.end.baking && first.end.bytes <= 2 * 1024 * 1024, first);
    const settled = await run(() => { const M = window.__MANOR__, n = M.reflections().bakes; window.__step(8, 16); return M.reflections().bakes - n; });
    check('nothing is mirrored while nothing changes', settled === 0, settled);
    const read = await run(() => { const M = window.__MANOR__, ok = M.rebakePMREM('zone_b'); return { ok, glError: M.renderer.getContext().getError(), room: M.reflections().room, none: M.rebakePMREM('zone_nowhere') }; });
    check('rebakePMREM draws a room now', read.ok && read.glError === 0 && read.room === 'zone_b' && read.none === false, read);
    await page.shot('damage-study');
    check('no errors in the page', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** The opening: a fresh game wakes on the floor; it can be skipped, plays once, and shortens for reduced motion. */
  async intro() {
    const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('manor-progress-full')));
    const cam = (page) => page.evaluate(() => { const p = window.__MANOR__.getPlayer(); return { ...window.__MANOR__.intro(), x: p.x, y: p.y, z: p.z, yaw: p.yaw, posed: p.posed, held: window.__MANOR__.interact().held, left: window.__MANOR__.fpRig.left.root.visible }; });
    const page = await boot('', { size: [640, 360] });
    await page.step(1);
    const down = await cam(page);
    check('a fresh game starts on the floor of the hall', down.active && Math.abs(down.y - 0.24) < 0.03 && Math.abs(down.x) < 0.01 && Math.abs(down.z + 1.2) < 0.01, down);
    const path = [];
    for (let i = 0; i < 14 && (await cam(page)).active; i++) { await page.step(30); const c = await cam(page); path.push(c); await page.shot(`intro-${String(i).padStart(2, '0')}`); }
    const up = await cam(page), braced = path.filter((c) => c.left).length;
    check('it stands the player up at 1.60 m in 6 to 7.5 s, lamp in hand', !up.active && up.time >= 6 && up.time <= 7.5 && Math.abs(up.y - 1.6) < 0.03 && !up.posed && up.held === 'flashlight', up);
    check('the left glove braces on the way', braced >= 4 && !up.left, braced);
    await page.keyboard.down('KeyW'); await page.step(60); await page.keyboard.up('KeyW');
    const walked = await cam(page);
    check('and then the player walks', walked.z < up.z - 0.5, { from: up.z, to: walked.z });
    check('introSeen is saved', (await saved(page)).introSeen === true);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('loading-overlay')?.classList.contains('done'), null, { timeout: 240000, polling: 300 });
    check('a reload does not play it again', (await page.evaluate(() => window.__MANOR__.intro())) === null);
    check('no console errors', !page.problems.length, page.problems);
    await page.context().close();

    const quick = await boot('');
    await quick.step(40);
    await quick.keyboard.press('Escape'); await quick.step(2);
    const skipped = await cam(quick);
    check('Esc ends it at once, standing', !skipped.active && Math.abs(skipped.y - 1.6) < 0.05 && (await saved(quick)).introSeen, skipped);
    await quick.evaluate(() => localStorage.removeItem('manor-progress-full'));
    await quick.emulateMedia({ reducedMotion: 'reduce' });
    await quick.reload();
    await quick.waitForFunction(() => document.getElementById('loading-overlay')?.classList.contains('done'), null, { timeout: 240000, polling: 300 });
    await quick.step(1); const still = await cam(quick); await quick.step(55); const after = await cam(quick);
    check('with reduced motion it is a 0.8 s fade, already standing', still.active && Math.abs(still.y - 1.6) < 0.03 && !after.active && after.time < 0.9, { still, after });
    await quick.context().close();
  },

  /** What the house does by itself: each once, saved, and never taking the controls. */
  async world() {
    const page = await boot('?capture=1', { size: [640, 360] });
    const M = (fn, arg) => page.evaluate(fn, arg);
    const state = () => M(() => window.__MANOR__.worldEventState());
    const go = (x, z, tx, tz) => M((a) => window.__MANOR__.setCamera(a[0], 1.6, a[1], a[2], 1.6, a[3], 55), [x, z, tx, tz]);
    const walk = async (n) => { await page.keyboard.down('KeyW'); await page.step(n); await page.keyboard.up('KeyW'); };

    await go(5.2, -9.2, 2, -9.2); await walk(120);
    check('nothing groans before the drawer is open', !(await state()).seen.EVT_CHAIN_GROAN);
    await M(() => window.__MANOR__.giveItem('key'));
    await go(5.2, -9.2, 2, -9.2); await walk(10);
    let started = 0;
    await page.keyboard.down('KeyW');
    for (let i = 0; i < 20 && !started; i++) { await page.step(10); if ((await state()).seen.EVT_CHAIN_GROAN) started = 1; }
    await page.step(12);
    const moving = await M(() => window.__MANOR__.getPlayer().speed); await page.keyboard.up('KeyW');
    const swung = await M(() => { const e = window.__MANOR__.chandelier.opaqueGroup.getObjectByName('chainPivot').children[0].instanceMatrix.array; return e[27 * 16 + 14]; });
    check('coming back into the hall with the key sways the chain, and the player keeps walking', started && moving > 1 && (await state()).dust, { moving });
    await M(() => window.__MANOR__.setCamera(1.6, 1.6, -1.6, -0.2, 3.6, -5.7, 60)); await page.shot('world-chain');
    await page.step(170);
    const rest = await M(() => { const e = window.__MANOR__.chandelier.opaqueGroup.getObjectByName('chainPivot').children[0].instanceMatrix.array; return e[27 * 16 + 14]; });
    check('the chain moves a few centimetres and comes to rest', Math.abs(swung - rest) > 0.003 && Math.abs(swung - rest) < 0.06, swung - rest);

    await go(-0.5, -9.2, -4, -9.2); await walk(90);
    check('no footsteps before the letter', !(await state()).seen.EVT_DOOR_FOOTSTEPS);
    await M(() => window.dispatchEvent(new CustomEvent('manor:clue', { detail: { id: 'letter', title: 't', text: 'x' } })));
    await page.step(4);
    check('near the west door, someone walks behind it', (await state()).seen.EVT_DOOR_FOOTSTEPS && 'EVT_DOOR_FOOTSTEPS' in (await state()).running);
    await page.shot('world-door');

    await M(() => { window.__MANOR__.setCamera(6.0, 1.4, -7.2, 6, 0.9, -11, 55); window.dispatchEvent(new CustomEvent('manor:give', { detail: { id: 'pick' } })); });
    const level = [];
    for (let i = 0; i < 27; i++) { await page.step(10); level.push((await state()).hearth); if (i === 2) await page.shot('world-flare'); if (i === 7) await page.shot('world-ember'); }
    check('the fire surges to 1.65, falls to 0.32 and comes back', Math.max(...level) > 1.6 && Math.min(...level) < 0.35 && level.at(-1) === 1, level.map((x) => +x.toFixed(2)).join(' '));

    await M(() => { const m = window.__MANOR__; m.setHeld('flashlight'); m.setCamera(4.8, 1.6, -1.0, 6.6, 1.9, -0.095, 55); });
    let push = 0, dim = 1;
    for (let i = 0; i < 24; i++) { await page.step(5); push = Math.min(push, await M(() => window.__MANOR__.curtainPush())); dim = Math.min(dim, (await state()).pendant); }
    check('the revealed portrait stirs the curtain about 8 cm and dims the lamp by a quarter', (await state()).seen.EVT_PORTRAIT_WHISPER && push < -0.06 && push > -0.11 && Math.abs(dim - 0.75) < 0.01, { push, dim });

    check('no moonlight in Wing 1', (await state()).moon === 0 && !(await state()).seen.EVT_MOONLIGHT_THRESHOLD);
    await M(() => { const m = window.__MANOR__; m.setHeld(null); m.setCamera(2.6, 1.6, -0.9, -1.2, 0.9, -4.2, 60); });
    await page.step(20); await page.shot('world-moon-off');
    await M(() => window.__MANOR__.triggerWorldEvent('EVT_MOONLIGHT_THRESHOLD')); await page.step(150); await page.shot('world-moon-on');
    check('moonlight can be called up', (await state()).moon === 1);
    await M(() => window.__MANOR__.resetWorldEvent('EVT_MOONLIGHT_THRESHOLD')); await page.step(5);
    check('and put away without a trace', (await state()).moon === 0 && (await M(() => window.__MANOR__.sharedUniforms.uMoonEnabled.value)) === 0);

    const kept = await M(() => Object.keys(JSON.parse(localStorage.getItem('manor-progress-full')).worldEvents).sort());
    check('the four that happened are saved', kept.join() === 'EVT_CHAIN_GROAN,EVT_DOOR_FOOTSTEPS,EVT_HEARTH_FLARE,EVT_PORTRAIT_WHISPER', kept);
    check('no console errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** Head movement stays gentle, and the picture gets softer rather than slower. */
  async comfort() {
    const { createResolutionGovernor } = await import('../engine/src/resolution.js');
    const run = (cost, seconds) => {
      let scale = 1, t = 0;
      const g = createResolutionGovernor({ pixels: 1.3e6, apply: (v) => { scale = v; } });
      while (t < seconds * 1000) { const ms = Math.max(16.7, Math.ceil(cost(scale) / 16.7 - 1e-3) * 16.7); g.frame(ms); t += ms; }
      return scale;
    };
    const sharp = { fast: run(() => 8, 60), slow: run((s) => 3 + 37 * s * s, 60), notPixels: run(() => 30, 60) };
    check('sharpness drops only when that helps', sharp.fast === 1 && sharp.slow <= 0.65 && sharp.slow >= 0.5 && sharp.notPixels === 1, sharp);

    const page = await boot('?capture=1&skipIntro=1&calm=1', { size: [640, 360] });
    const walk = (amount) => page.evaluate((v) => {
      const M = window.__MANOR__, slider = document.querySelector('[data-key="headBob"]'), was = slider.value;
      if (v !== null) { slider.value = v; slider.dispatchEvent(new Event('input')); }
      M.teleportToRoom('zone_a'); M.setRenderEnabled(false);
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' }));
      window.__step(30, 16);
      const ys = [], rolls = [];
      for (let i = 0; i < 70; i++) { window.__step(1, 16); const p = M.getPlayer(); ys.push(p.y - p.eye); rolls.push(p.roll); }
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' }));
      window.__step(60, 16); M.setRenderEnabled(true);
      const span = (a) => Math.max(...a) - Math.min(...a);
      return { was, steps: M.getFeelState().stepCount, rise: span(ys), roll: span(rolls) };
    }, amount);
    const usual = await walk(null), none = await walk(0), full = await walk(1);
    check('walking lifts the view by about a centimetre and hardly tilts it', usual.steps > 1 && usual.rise > 0.002 && usual.rise < 0.018 && usual.roll < 0.002, usual);
    check('the slider goes from nothing at all to the full stride', none.rise < 1e-6 && none.roll < 1e-6 && full.rise > usual.rise * 3, { none, full });
    await page.close();
  },

  /** The first act with the mouse and keyboard, from the letter to the open west door. */
  async playthrough() {
    const page = await boot('?capture=1', { size: [960, 540] });
    const M = (fn, arg) => page.evaluate(fn, arg);
    const puzzle = () => M(() => window.__MANOR__.puzzleState());
    const target = async (name) => { const t = await M((n) => window.__MANOR__.interact().targets.find((x) => x.name === n)?.center, name); if (!t) throw new Error(`nothing called "${name}" to click`); return t; };
    /** Looks at a named thing from an offset and clicks it. */
    const click = async (name, off) => {
      const c = await target(name);
      await M(([p, f]) => window.__MANOR__.setCamera(...f, ...p, 45), [c, c.map((x, i) => x + off[i])]);
      await page.step(2); await page.mouse.move(480, 271); await page.step(4); await page.mouse.move(480, 270); await page.step(8, 30);
      const seen = await M(() => window.__MANOR__.interact().hovered);
      await page.mouse.click(480, 270); await page.step(4, 30);
      return seen;
    };
    const button = (name) => page.getByRole('button', { name, exact: true });
    // A plain mouse click in the middle of the button. Playwright's own click waits for animation frames, and here those only come when stepped.
    const press = async (name) => {
      let at = null;
      for (let i = 0; i < 20 && !at; i++) { // panels fade in on the browser's own clock
        at = await M((n) => {
          const b = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent) === n && x.getClientRects().length && getComputedStyle(x).visibility === 'visible');
          const r = b?.getBoundingClientRect();
          return r && [r.x + r.width / 2, r.y + r.height / 2];
        }, name);
        if (!at) await page.waitForTimeout(100);
      }
      if (!at) throw new Error(`no button "${name}" on screen`);
      await page.waitForTimeout(250);
      await page.mouse.click(...at); await page.step(2);
    };
    const escape = async () => { await page.keyboard.press('Escape'); await page.step(20, 30); };
    /** Bag, item, Use, then the thing in the room. */
    const use = async (item, name, off) => {
      const c = await target(name);
      await M(([p, f]) => window.__MANOR__.setCamera(...f, ...p, 45), [c, c.map((x, i) => x + off[i])]);
      await page.keyboard.press('Tab'); await page.step(10, 30);
      await press('Items'); // with a new note the bag opens on the notes
      await press(item); await press('Use'); await page.step(10, 30);
      await page.mouse.move(480, 271); await page.step(4); await page.mouse.move(480, 270); await page.step(8, 30);
      await page.mouse.click(480, 270); await page.step(10, 30);
    };

    await click('Sealed letter', [0.25, 0.55, 0.35]);
    await press('Read'); await press('Take'); await page.step(20, 30);
    check('the letter is read and taken', (await puzzle()).notes.some((n) => n.id === 'letter') && (await puzzle()).bag.includes('letter'));

    await click('Leaning bust', [0.1, 0.05, 1.2]);
    await page.step(2, 40, true); // the underside is only looked for in frames that are drawn
    await page.mouse.move(480, 480); await page.mouse.down();
    for (let i = 1; i <= 15; i++) await page.mouse.move(480, 480 - i * 16);
    await page.mouse.up();
    await page.evaluate(() => { window.__MANOR__.setRenderEnabled(true); window.__step(14, 40); });
    await press('Take pick'); await escape();
    check('the bust gives up the pick', (await puzzle()).bag.includes('pick'));

    await use('Brass pick', 'Drawer', [0, 0.08, 1.0]);
    await page.step(50, 30);
    check('the pick opens the drawer', (await puzzle()).drawerOpen && (await puzzle()).drawerSlide > 0.05, (await puzzle()).drawerSlide);

    await M(() => window.__MANOR__.giveItem('flashlight'));
    await M(() => { const m = window.__MANOR__; m.setHeld('flashlight'); m.setCamera(4.8, 1.6, -1.0, 6.6, 1.9, -0.095, 55); });
    await page.step(90);
    const note = (await puzzle()).notes.find((n) => n.id === 'portrait-digits');
    const code = note?.text.match(/(\d) (\d) (\d) (\d)/)?.slice(1).join('');
    check('the portrait shows four numerals', code === '1147', code);
    await M(() => window.__MANOR__.setHeld(null));

    await click('Brass box', [0.05, 0.5, 0.45]);
    check('the dials open', (await puzzle()).dialOpen);
    await page.keyboard.type('1234'); await page.keyboard.press('Enter'); await page.step(4);
    check('a wrong number does nothing', !(await puzzle()).boxOpen && (await puzzle()).wrongTries === 1);
    await page.keyboard.type(code); await page.keyboard.press('Enter'); await page.step(50, 30);
    check('the painted one opens the box', (await puzzle()).boxOpen && (await puzzle()).keyInRoom);

    await click('Brass key', [0.05, 0.45, 0.35]);
    await press('Take'); await page.step(20, 30);
    check('the key is taken', (await puzzle()).bag.includes('key'));

    const doors = () => M(() => window.__MANOR__.portalState());
    await use('Brass key', 'Lock', [-0.1, 0.1, -1.1]);
    const refused = await puzzle();
    check('the brass key does not open the front door, and is kept', !refused.doorOpen && refused.bag.includes('key') && (await doors()).portal_ad === 'locked' && !await button('Play again').isVisible(), refused.bag);
    await escape();
    await use('Brass key', 'West door', [1.3, 0.2, 0]);
    await page.step(80, 30);
    check('it opens the west door, and the house goes on', (await doors()).portal_ad === 'open' && !(await puzzle()).doorOpen, await doors());
    await page.shot('playthrough-end');
    check('no console errors', !page.problems.length, page.problems);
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
      return renderer.info.programs.filter((p) => gl.getProgramParameter(p.program, gl.ATTACHED_SHADERS) >= 0 && gl.getAttribLocation(p.program, 'skinIndex') >= 0).map((p) => /manor-phys-v\d+:([\w+]*)/.exec(p.cacheKey)?.[1] ?? p.name);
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

  /** The rooms west of the hall: doors on foot, room culling, the light atlas, the ledger. */
  async wing2() {
    const { page, M, go, state, click } = await bootWing2();
    const atlas = await M(() => {
      const u = window.__MANOR__.gi.uniforms, t = u.uGiShR.value;
      return { type: t.type, min: t.minFilter, mag: t.magFilter, loaded: window.__MANOR__.gi.state().loaded.length };
    });
    check('the light atlas is half float and filtered linearly', atlas.type === 1016 && atlas.min === 1006 && atlas.mag === 1006, atlas);

    // Walk it, on foot, through the west door, down the cloister and into the safe room.
    await go('zone_a');
    const hall = await state();
    /** Holds W from one spot straight at another. */
    const walk = async ([x0, z0], [x1, z1]) => {
      await M((a) => window.__MANOR__.setCamera(...a), [x0, 1.6, z0, x1, 1.6, z1, 55]);
      await page.keyboard.down('KeyW');
      for (let i = 0; i < 60; i++) {
        await page.step(8, 16);
        const p = await M(() => window.__MANOR__.getPlayer());
        if ((p.bodyX - x0) * (x1 - x0) + (p.bodyZ - z0) * (z1 - z0) >= (x1 - x0) ** 2 + (z1 - z0) ** 2) break;
      }
      await page.keyboard.up('KeyW');
      await page.step(10, 16);
    };
    await walk([-2.4, -9.2], [-5.6, -9.2]);
    await M(() => window.__step(1, 16));
    const inD = await state();
    check('the west door leads into the cloister', inD.room === 'zone_d', inD.room);
    await page.shot('wing2-cloister');
    await click('Steward\'s door', [1.3, 0.25, 0]);
    await page.step(100, 16);
    check('the steward\'s door opens', (await state()).portals.portal_de === 'open');
    await walk([-5.9, -3.85], [-8.8, -3.85]);
    check('and lets a body through', (await state()).room === 'zone_e', await M(() => { const p = window.__MANOR__.getPlayer(); return [p.bodyX, p.bodyZ]; }));
    await page.step(140, 16);
    await M(() => window.__step(2, 16));
    const inE = await state();
    check('it draws itself shut behind the player', inE.portals.portal_de === 'closed' && inE.wing2.swing.portal_de === 0, inE.wing2.swing);
    check('shut in, only the safe room is drawn', inE.visible.join() === 'zone_e' && inE.calls < hall.calls * 0.65, { hall: hall.calls, visible: inE.visible, safeRoom: inE.calls });
    await page.shot('wing2-safe-room');

    check('the bolted door says so from here', await click('Bolted door', [0, 0.2, 1.3]) === 'Bolted door' && (await state()).portals.portal_ef === 'bolted');
    await click('Steward\'s ledger', [0, 0.6, -0.5]);
    check('the ledger seals the page', (await state()).puzzle && !!(await state()).wing2.ledger, (await state()).wing2.ledger);

    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** The lamp burns from the start, stays lit beside a gun, and lights the way. */
  async lamp() {
    const page = await boot('?capture=1&skipIntro=1&calm=1', { size: [640, 360] });
    const M = (fn, arg) => page.evaluate(fn, arg);
    const now = () => M(() => { const m = window.__MANOR__; return { held: m.interact().held, light: m.combat.state().light, vis: m.combat.lightVisibility() }; });
    /** Mean brightness of the middle of the picture. */
    const bright = () => M(() => {
      window.__step(1, 0);
      const c = Object.assign(document.createElement('canvas'), { width: 200, height: 160 }), g = c.getContext('2d');
      g.drawImage(document.getElementById('viewport'), 220, 80, 200, 160, 0, 0, 200, 160);
      return g.getImageData(0, 0, 200, 160).data.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / (200 * 160 * 3);
    });
    await M(() => { const m = window.__MANOR__; m.teleportToRoom('zone_d'); m.setCamera(-5.6, 1.6, -2.6, -5.6, 1.4, -9, 60); });
    await page.step(6, 16);
    const dark = await bright();
    await page.keyboard.press('KeyF'); await page.step(70, 16);
    const inHand = await now(), lit = await bright();
    check('F lights the lamp, which is in the bag from the start', inHand.held === 'flashlight' && inHand.light === 1, inHand);
    check('it lights a dark passage', lit > dark * 2.5 && lit > dark + 25, { dark, lit });

    await M(() => window.__MANOR__.giveItem('revolver_webley'));
    await page.keyboard.press('Digit2'); await page.step(70, 16);
    const drawn = await now(), withGun = await bright();
    check('with the gun drawn the lamp still burns, just as brightly', drawn.held === 'revolver_webley' && drawn.light === 1 && Math.abs(withGun - lit) < lit * 0.35, { drawn, lit, withGun });
    await M(() => window.__MANOR__.setRenderEnabled(false)); // nothing more to look at
    await page.keyboard.press('KeyF'); await page.step(30, 16);
    const off = await now();
    await page.keyboard.press('KeyF'); await page.step(30, 16);
    const on = await now();
    check('F puts it out and lights it again without lowering the gun', off.held === 'revolver_webley' && off.light === null && off.vis === 0 && on.held === 'revolver_webley' && on.light === 1, { off, on });
    await page.keyboard.press('Digit2'); await page.step(30, 16);
    check('the gun put away, the lamp is back in the hand', (await now()).held === 'flashlight', await now());

    const lamps = await M(async () => {
      const spec = await (await fetch('./data/scene_spec.json')).json(), out = {};
      for (const z of 'bcdefghi') out[z] = Object.entries(spec[`zone_${z}_lights`]).filter(([k]) => !/moon|center|hearth/.test(k)).flatMap(([, v]) => v).filter((l) => l.power > 0).length;
      return out;
    });
    check('few lamps burn: one or two in a room, beside its fire', Object.values(lamps).every((n) => n <= 2), lamps);
    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** The control panel's Inspect switches: nobody about and nothing locked, without touching the save. */
  async inspect() {
    const page = await boot('?capture=1&skipIntro=1', { size: [640, 360] });
    const M = (fn, arg) => page.evaluate(fn, arg);
    const tick = (key, on) => M(([k, v]) => { const c = document.querySelector(`[data-key="${k}"]`); c.checked = v; c.dispatchEvent(new Event('change')); }, [key, on]);
    const look = () => M(() => {
      const m = window.__MANOR__;
      return { doors: m.portalState(), who: m.enemies().map((e) => e.id), saved: JSON.parse(localStorage.getItem('manor-progress-full') || '{}').portals ?? {} };
    });
    await M(() => window.__MANOR__.setRenderEnabled(false));
    await page.step(5, 16);
    const gun = await M(() => window.__MANOR__.interact().targets.find((t) => /Webley/.test(t.name))?.center);
    check('the revolver lies in the study from the start', gun?.[0] > 3.9 && gun[2] < -6, gun);

    const before = await look();
    await tick('unlockDoors', true);
    const open = await look();
    const shut = (d) => Object.entries(d).filter(([id, v]) => id !== 'portal_exit' && ['locked', 'bolted'].includes(v)).map(([id]) => id);
    check('unlocking leaves no lock, bolt or bar in the house', shut(before.doors).length === 7 && !shut(open.doors).length, { before: before.doors, after: open.doors });
    check('the household comes in through the unlocked doors', open.who.length > 0, open.who);
    await M(() => { window.__use = (id) => { let done = false; window.__MANOR__.scene.traverse((o) => { const x = o.userData.examine; if (!done && x && [x.targetId, x.name].includes(id) && x.activate) { done = true; x.activate(); } }); return done; }; });
    const used = await M(() => ['West door', 'Bookcase', 'Bronze door', 'Tall doors'].map((n) => window.__use(n)));
    await page.step(100, 16);
    const swung = await look();
    check('a click opens the west door, the bookcase, the bronze door and the tall doors', used.every(Boolean) && ['portal_ad', 'portal_bi', 'portal_gi', 'portal_ag'].every((id) => swung.doors[id] === 'open'), swung.doors);

    await tick('noEnemies', true);
    await page.step(30, 16);
    await M(() => window.__use('Garden door'));
    await page.step(30, 16);
    const empty = await look();
    check('with no enemies the house empties and stays empty', !empty.who.length, empty.who);
    await tick('noEnemies', false);
    const again = await look();
    check('and they come back', again.who.length >= open.who.length, again.who);

    await tick('unlockDoors', false);
    await page.step(100, 16);
    const after = await look();
    check('every door goes back to how it was, and none of it was saved', shut(after.doors).join() === shut(before.doors).join() && !Object.keys(after.saved).some((id) => shut(before.doors).includes(id)), after);
    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** Act II: the mason's clues, his key, and what a reload keeps. */
  async act2() {
    const { page, M, go, state, click, press, escape } = await bootWing2();
    await go('zone_d');
    await click('Requisition slate', [0.9, 0, 0]);
    await escape();
    check('the requisition slate is noted', (await state()).puzzle.notes.some((n) => n.id === 'workman-fled'), (await state()).puzzle.notes.map((n) => n.id));
    await click('Walnut cabinet', [1.1, 0.2, 0]);
    await page.step(50, 30);
    const cab = await M(() => window.__MANOR__.interact().targets.find((t) => /Revolver cartridges/.test(t.name))?.center);
    check('the cabinet holds the revolver\'s spare cartridges', (await state()).wing2.cabinet && cab?.[0] < -4, { open: (await state()).wing2.cabinet, cab });
    await page.shot('wing2-cabinet');

    await go('zone_f');
    await M(() => { const m = window.__MANOR__; m.giveItem('flashlight'); m.setHeld('flashlight'); });
    const face = await M(() => window.__MANOR__.interact().targets.find((t) => t.name === 'Blackened slate').center);
    await M((c) => window.__MANOR__.setCamera(c[0] - 1.0, c[1], c[2], ...c, 55), face);
    await page.step(90, 16);
    const square = (await state()).wing2.slate;
    await M((c) => window.__MANOR__.setCamera(c[0] - 0.55, c[1] + 0.1, c[2] + 1.3, c[0], c[1], c[2], 55), face);
    await page.step(90, 16);
    await page.shot('wing2-slate');
    const raked = (await state()).wing2.slate;
    check('the slate shows nothing lit square on and its drawing lit along the surface', !square.announced && square.reveal < 0.2 && raked.announced, { square, raked });
    await M(() => window.__MANOR__.setHeld(null));

    await click('Hare mould', [1.0, 0.15, 0]);
    await M(() => window.__step(4, 40));
    await page.shot('wing2-mould');
    // Turn it until the pins face the camera, a little at a time and in every direction the player might try first.
    let pins = 0, turns = 0;
    for (; turns < 20 && !pins; turns++) {
      await page.mouse.move(330, 300); await page.mouse.down(); await page.mouse.move(258, 300, { steps: 3 }); await page.mouse.up();
      await M(() => window.__step(10, 50));
      pins = await page.getByRole('button', { name: 'Pull the pins' }).count();
    }
    check('turned round, the mould shows its pins', pins === 1 && turns > 1, turns);
    await page.shot('wing2-mould-pins');
    await press('Pull the pins');
    await M(() => window.__step(2, 40));
    await page.shot('wing2-mould-open');
    await press('Take the key');
    await escape();
    const got = await state();
    check('the key was in the mould', got.puzzle.bag.includes('mason_key') && got.wing2.mold === 'empty' && got.puzzle.notes.some((n) => n.id === 'mold-seam'), got.puzzle.bag);

    await go('zone_f');
    await click('Bolted door', [0, 0.2, -1.3]);
    await page.step(120, 16);
    check('from the atelier the bolt draws and the door opens', (await state()).portals.portal_ef === 'open');
    await go('zone_d');
    await click('Iron-bound door', [-0.2, 0.1, 1.3]);
    check('the rotunda stays locked', (await state()).portals.portal_dg === 'locked');

    await click('Steward\'s ledger', [0, 0.6, -0.5]);

    // The ledger survives a reload, and the player wakes beside it with everything they had.
    await M(() => { const s = JSON.parse(localStorage.getItem('manor-progress-full')); s.introSeen = true; localStorage.setItem('manor-progress-full', JSON.stringify(s)); });
    await page.goto(`${base}?wing2=1&calm=1`);
    await page.waitForFunction(() => document.getElementById('loading-overlay')?.classList.contains('done'), null, { timeout: 240000, polling: 300 });
    await page.step(4, 16);
    const back = await state();
    check('after a reload the game starts at the ledger with bag, notes and doors kept', back.room === 'zone_e' && back.puzzle.bag.includes('mason_key') && back.portals.portal_ef === 'open' && back.wing2.mold === 'empty', { room: back.room, bag: back.puzzle.bag, portals: back.portals });
    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** The household: getting about, noticing, fighting, and staying out of the safe room. */
  async enemies() {
    const { page, M, go } = await bootWing2(false);
    const hall = await boot('?capture=1', { size: [320, 180] });
    check('nobody is in the house while the west door is locked', (await hall.evaluate(() => { window.__step(60, 16); return window.__MANOR__.enemies().length; })) === 0);
    await hall.context().close();
    const sim = (s) => page.step(Math.round(s / 0.033), 33);
    const one = () => M(() => window.__MANOR__.enemies()[0]);
    /** A fresh servant at (x, z) and nobody else; the player at (px, pz) facing it. */
    const scene = async ({ at: [x, z], yaw = 0, room = 'zone_d', from: [px, pz], held = null, look = [x, z], y = 1.3 }) => {
      await M(() => { const m = window.__MANOR__; m.enemyManager.clear(); m.combat.setHp(100); });
      await M((a) => {
        const m = window.__MANOR__;
        m.setHeld(a.held); m.spawnEnemy('wax_servant', a.room, a.x, a.z, { yaw: a.yaw, retreat: [-4.68, -11.08] });
        m.setCamera(a.px, 1.6, a.pz, a.look[0], a.y, a.look[1], 55);
      }, { x, z, yaw, room, px, pz, held, look, y });
      // Off the viewpoint and onto the player's own feet, which is when anyone can be seen.
      await page.keyboard.down('KeyW'); await page.step(1, 16); await page.keyboard.up('KeyW');
      await page.step(2, 16);
    };

    const all = await M(() => window.__MANOR__.enemyManager.raw().map((e) => [e.archId, e.room]));
    check('one servant keeps the cloister, one the atelier, and the stalker the glasshouse', all.map((e) => e.join(':')).join() === 'wax_servant:zone_d,wax_servant:zone_f,vesper_stalker:zone_h', all);

    const routes = await M(() => {
      const { nav, setPortalState } = window.__MANOR__, ids = ['zone_a', 'zone_b', 'zone_c', 'zone_d', 'zone_f'];
      const out = { safe: ids.map((r) => nav.findRoomPath(r, 'zone_e').cost), toStudy: nav.findRoomPath('zone_f', 'zone_b').portals };
      setPortalState('portal_ad', 'locked'); out.locked = nav.findRoomPath('zone_f', 'zone_b').cost; setPortalState('portal_ad', 'open');
      out.through = nav.soundDistance(-2, -9.2, -5.6, -9.2); setPortalState('portal_ad', 'closed'); out.shut = nav.soundDistance(-2, -9.2, -5.6, -9.2); setPortalState('portal_ad', 'open');
      return JSON.parse(JSON.stringify(out, (k, v) => (v === Infinity ? 'never' : v)));
    });
    check('rooms are joined through their doors, and never into the safe room', routes.safe.every((c) => c === 'never') && routes.toStudy.join() === 'portal_df,portal_ad,portal_ab' && routes.locked === 'never', routes);
    check('a shut door makes a sound seem further off', routes.shut > routes.through * 1.5, routes);

    // A minute of rounds: nobody sticks, nobody walks through anything.
    await scene({ at: [-5.75, -2.75], from: [-9, -4] });
    await M(() => { const m = window.__MANOR__; m.enemyManager.clear(); m.setPortalState('portal_df', 'open'); m.spawnEnemy('wax_servant', 'zone_d', -5.6, -3, { route: [[-5.6, -3], [-9.5, -9.5], [-8.4, -10.7], [-5.6, -10.6]] }); m.teleportToRoom('zone_e'); });
    let gone = 0, tight = 9, last = null; const rooms = new Set();
    for (let i = 0; i < 120; i++) {
      await sim(0.5);
      const e = await one();
      if (last) gone += Math.hypot(e.x - last.x, e.z - last.z);
      tight = Math.min(tight, await M((p) => window.__MANOR__.walkMap.sample(p.x, p.z), e));
      rooms.add(e.room); last = e;
    }
    check('it walks its round through two rooms without touching the furniture', gone > 22 && tight > 0.22 && rooms.has('zone_d') && rooms.has('zone_f'), { metres: gone, closest: tight, rooms: [...rooms] });

    // Seeing.
    const notice = async (o) => { await scene(o); let most = 0; for (let i = 0; i < 8; i++) { await sim(0.25); const e = await one(); most = Math.max(most, e.S); if (e.state === 'chase') return { state: 'chase', after: (i + 1) / 4 }; } return { ...(await one()), most }; };
    const lit = await notice({ at: [-5.6, -9], yaw: 0, from: [-5.6, -4], held: 'lantern' });
    const dark = await notice({ at: [-5.6, -9], yaw: 0, from: [-5.6, -4] });
    const behind = await notice({ at: [-5.6, -9], yaw: Math.PI, from: [-5.6, -4], held: 'lantern' });
    check('a lantern is seen at five metres, the dark is not, and not from behind', lit.state === 'chase' && dark.state !== 'chase' && behind.most === 0, { lit, dark: dark.most, behind: behind.most });

    // Hearing: a shot in the hall brings it through the closed door.
    await scene({ at: [-5.6, -8], yaw: Math.PI, from: [2.5, -1.5] });
    await M(() => { const m = window.__MANOR__; m.setPortalState('portal_ad', 'closed'); });
    await sim(1.5);
    await M(() => window.__MANOR__.emitSound('gunshot', 24, [-1.5, 1.6, -8]));
    await sim(12);
    const came = await one();
    check('it goes to look at a noise, and opens the door on the way', came.room === 'zone_a' && (await M(() => window.__MANOR__.portalState().portal_ad)) === 'open', { room: came.room, state: came.state });

    // Being struck, and knocking the blow aside.
    await scene({ at: [-5.6, -7], yaw: 0, from: [-5.6, -5.8], held: 'lantern' });
    for (let i = 0; i < 60 && (await one()).state !== 'attack'; i++) await sim(0.1);
    await page.shot('enemy-attack');
    await sim(0.9);
    const hurt = await M(() => window.__MANOR__.getPlayerHP());
    const tense = await M(() => window.__MANOR__.getTension());
    check('its swing costs 24 of 100 and the heart is going', hurt === 76 && tense > 0.5, { hurt, tense });
    let parried = null;
    for (let i = 0; i < 300; i++) {
      const e = await M(() => { const r = window.__MANOR__.enemyManager.raw()[0]; return { up: r.state === 'attack' && !r.struck, t: r.t }; });
      if (e.up && e.t > 0.50) { await M(() => window.__MANOR__.combat.shove()); break; }
      await page.step(1, 16);
    }
    await sim(0.4); parried = await one();
    check('a shove as it lands turns the blow aside', parried.state === 'staggered' && (await M(() => window.__MANOR__.getPlayerHP())) === 76, { state: parried.state, hp: await M(() => window.__MANOR__.getPlayerHP()) });

    // The revolver: a head takes two, a leg brings it to its knees.
    const shoot = async (zone, drop = 0) => {
      await M(([k, d]) => {
        const m = window.__MANOR__, p = m.getPlayer(), z = m.enemyManager.raw()[0].model.zones().find((q) => q.zone === k);
        m.combat.setRandom(() => 0);
        m.setCamera(p.x, 1.6, p.z, z.center.x, z.center.y - d, z.center.z, 55);
      }, [zone, drop]);
      await M(() => window.__MANOR__.setAds(true)); await page.step(2, 16);
      await M(() => window.__MANOR__.combat.pull()); await page.step(12, 16);
      return one();
    };
    await M(() => { const m = window.__MANOR__; m.giveItem('revolver_webley'); });
    await scene({ at: [-5.6, -8], yaw: Math.PI, from: [-5.6, -5], held: 'revolver_webley' });
    await sim(0.6);
    const shot = await shoot('head');
    await page.shot('enemy-shot');
    check('a shot to the head staggers it', shot.state === 'staggered' && shot.hp < 15, { state: shot.state, hp: shot.hp });
    await sim(1.0);
    const down = await shoot('head');
    await sim(2.5);
    await page.shot('enemy-down');
    check('and a second puts it down', down.state === 'downed' && (await one()).clip === 'down_loop', { state: down.state, hp: down.hp, clip: (await one()).clip });

    await scene({ at: [-5.6, -8], yaw: Math.PI, from: [-5.6, -5], held: 'revolver_webley' });
    await sim(0.6);
    const knee = await shoot('leg_l', 0.2);
    check('a shot to the leg brings it to its knees', knee.clip === 'stagger_leg' && knee.limp > 9, { clip: knee.clip, hp: knee.hp });

    // The lantern in its face.
    await scene({ at: [-5.6, -8], yaw: 0, from: [-5.6, -5], held: 'flashlight', y: 1.55 });
    await M(() => window.__MANOR__.setAds(true));
    let blind = false;
    for (let i = 0; i < 40 && !blind; i++) { await page.step(2, 33); blind = (await one()).clip === 'blind_recoil'; }
    check('the aimed bull\'s-eye blinds it', blind);
    await M(() => window.__MANOR__.setAds(false));

    // Safe room: it stops outside, tries the handle, and goes away.
    await scene({ at: [-5.75, -7.0], yaw: 0, from: [-5.75, -4.4], held: 'lantern' });
    await sim(1.0);
    const hunting = (await one()).state;
    await M(() => { const m = window.__MANOR__; m.setPortalState('portal_de', 'open'); m.teleportToRoom('zone_e'); });
    let nearest = 99, inside = false, rattled = false;
    for (let i = 0; i < 60; i++) {
      await sim(0.5);
      const e = await one();
      nearest = Math.min(nearest, Math.hypot(e.x + 7.4, e.z + 3.85)); inside ||= e.room === 'zone_e';
      rattled ||= await M(() => !!window.__MANOR__.enemyManager.raw()[0].rattled);
    }
    const left = await one();
    check('it will not enter the safe room, and leaves the doorway free', hunting !== 'patrol' && !inside && rattled && Math.hypot(left.x + 7.4, left.z + 3.85) >= 7, { hunting, nearest, inside, x: left.x, z: left.z });
    check('and in there the heart settles', (await M(() => window.__MANOR__.getTension())) < 0.05);

    // Losing.
    await scene({ at: [-5.6, -7], yaw: 0, from: [-5.6, -5.8], held: 'lantern' });
    await M(() => window.__MANOR__.combat.setHp(20));
    for (let i = 0; i < 100 && !(await M(() => window.__MANOR__.defeat.active())); i++) await sim(0.1);
    await page.waitForTimeout(1100);
    await page.shot('enemy-fall');
    const fell = await M(() => ({ on: window.__MANOR__.defeat.active(), hp: window.__MANOR__.getPlayerHP() }));
    await page.keyboard.press('Enter'); await page.step(3, 16);
    const woke = await M(() => { const m = window.__MANOR__; return { on: m.defeat.active(), hp: m.getPlayerHP(), room: m.getCurrentRoom(), foe: m.enemies()[0].state, bag: m.interact().bag.length }; });
    check('beaten, the player wakes whole in the hall with the servant back at its post', fell.on && fell.hp === 0 && !woke.on && woke.hp === 100 && woke.room === 'zone_a' && woke.foe === 'patrol' && woke.bag > 0, { fell, woke });

    // Cost.
    await scene({ at: [-5.6, -7], yaw: 0, from: [-5.6, -4.5], held: 'lantern' });
    const cost = await M(() => {
      const m = window.__MANOR__; window.__step(3, 16); const a = m.getPerfStats();
      for (const [x, z] of [[-5, -8], [-6, -8.6], [-5.2, -9.4], [-5.7, -10.2]]) m.spawnEnemy('wax_servant', 'zone_d', x, z);
      window.__step(3, 16); const b = m.getPerfStats();
      const n = 120, t0 = Date.now(); m.setRenderEnabled(false); window.__step(n, 16); const ms = (Date.now() - t0) / n; m.setRenderEnabled(true);
      const mesh = m.scene.getObjectByName('wax_servant');
      return { one: a.calls, four: b.calls, active: m.enemies().filter((e) => e.active).length, of: m.enemies().length, tris: mesh.geometry.index.count / 3, ms };
    });
    check('no more than four are ever awake, and they are cheap to draw', cost.active === 4 && cost.of === 5 && cost.four - cost.one < 60 && cost.tris > 6000 && cost.tris < 24000, cost);
    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** A new game: the whole house is there, and the west door is shut. */
  async wing1() {
    const page = await boot('?capture=1', { size: [480, 270] });
    const M = (fn, arg) => page.evaluate(fn, arg);
    await page.step(2); await M(() => window.__step(2, 16));
    const s = await M(() => { const m = window.__MANOR__; return { portals: m.portalState(), visible: [...m.portals.visible], calls: m.getPerfStats().calls, moon: m.sharedUniforms?.uMoonEnabled.value }; });
    check('the west door starts locked and hides the wing behind it', s.portals.portal_ad === 'locked' && !s.visible.some((r) => 'zone_d zone_e zone_f'.includes(r)), s);
    check('the hall draws in 180 calls or fewer', s.calls <= 180, s.calls);
    const got = await M(() => window.__MANOR__.interact().targets.find((t) => /Webley/.test(t.name))?.center);
    check('the revolver waits in the study', got?.[0] > 3.9, got);
    // A save from before Wing 2 had doors.
    const old = await boot('?capture=1', { storage: { v: 1, bag: ['letter', 'pick'], notes: [], introSeen: true } });
    const o = await old.evaluate(() => ({ bag: window.__MANOR__.puzzleState().bag, portals: window.__MANOR__.portalState() }));
    check('an older save still loads', o.portals.portal_ad === 'locked', o);
    check('no errors', !page.problems.length && !old.problems.length, [page.problems, old.problems]);
    await page.context().close(); await old.context().close();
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
    check('examine uses studio-aware materials only', audit.materials.join() === 'studio-aware' && audit.mode === 'isolate', audit);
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
    for (const [name, off, wantMode] of [['Pocket watch', [0.25, 0.55, 0.45], 'isolate'], ['Leaping hare', [0.9, 0.2, -0.9], 'closeup']]) {
      const all = await page.evaluate(() => window.__MANOR__.interact().targets.map((t) => t.name));
      const real = all.find((n) => n.toLowerCase().includes(name.split(' ')[1].toLowerCase()));
      const c = real && await centre(real);
      const beforeCam = c && c.map((x, i) => x + off[i]);
      const s = c && await openAt(c, beforeCam);
      await page.evaluate(() => window.__step(22, 40));
      const afterCam = await page.evaluate(() => window.__MANOR__.sharedUniforms.uCameraPos.value.toArray());
      const a = await page.evaluate(() => window.__MANOR__.examineAudit());
      const camMoved = beforeCam ? Math.hypot(afterCam[0] - beforeCam[0], afterCam[1] - beforeCam[1], afterCam[2] - beforeCam[2]) : 0;
      const modeOk = a.mode === wantMode && (wantMode !== 'closeup' || camMoved > 0.15);
      check(`${real ?? name} examines`, !!s?.examining && a.materials.join() === 'studio-aware' && modeOk, { ...a, camMoved: +camMoved.toFixed(3) });
      await page.shot(`examine-${name.split(' ')[1]}`);
      await page.keyboard.press('Escape');
      await page.step(10, 30, true);
    }
    // On foot the game puts the camera back at the player's eye every frame; the close look must still glide in and hold still.
    const hare = await centre('Bronze hare');
    const spot = await page.evaluate((c) => {
      const M = window.__MANOR__; M.setRenderEnabled(false);
      M.setCamera(c[0] + 1.0, 1.62, c[2] - 1.0, ...c, 60); window.__step(3, 16);
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' })); window.__step(1, 16);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' })); window.__step(30, 16);
      return { at: M.project(...c), posed: M.getPlayer().posed };
    }, hare);
    await page.mouse.move(...spot.at); await page.evaluate(() => window.__step(6, 16)); await page.mouse.click(...spot.at);
    const still = await page.evaluate(() => {
      const M = window.__MANOR__, path = []; window.__step(1, 16);
      const mode = M.examineAudit().mode;
      for (let i = 0; i < 90; i++) { window.__step(1, i % 2 ? 33 : 16); path.push(M.sharedUniforms.uCameraPos.value.toArray()); }
      const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), end = path.at(-1);
      let back = 0, late = 0;
      for (let i = 1; i < 90; i++) { if (d(path[i], end) > d(path[i - 1], end) + 1e-4) back++; if (i > 60) late = Math.max(late, d(path[i], path[i - 1])); }
      M.setRenderEnabled(true);
      return { mode, moved: +d(path[0], end).toFixed(3), back, lateMm: +(late * 1000).toFixed(2) };
    });
    check('close look glides in and holds still on foot', !spot.posed && still.mode === 'closeup' && still.moved > 0.05 && still.back === 0 && still.lateMm < 1, { ...still, posed: spot.posed });
    await page.keyboard.press('Escape');
    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },
  /** The whole house: nine rooms, and Act III from the mason's key to the front door, everything found, taken and opened by hand. */
  async act3() {
    const { page, M, go, state, click, press, escape } = await bootWing2(true, { mode: 'skipIntro=1' });
    const plan = await M(async () => {
      const spec = await (await fetch('./data/scene_spec.json')).json();
      const rooms = Array.isArray(spec.rooms) ? spec.rooms : Object.entries(spec.rooms).map(([id, r]) => ({ id, ...r }));
      const box = (r) => { const b = r.bounds ?? r; return { id: r.id, x: b.x ?? [b.min[0], b.max[0]], z: b.z ?? [b.min[2] ?? b.min[1], b.max[2] ?? b.max[1]] }; };
      const boxes = rooms.map(box), clash = [];
      for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (Math.min(a.x[1], b.x[1]) - Math.max(a.x[0], b.x[0]) > 0.01 && Math.min(a.z[1], b.z[1]) - Math.max(a.z[0], b.z[0]) > 0.01) clash.push([a.id, b.id]);
      }
      return { rooms: rooms.length, portals: spec.portals.length, clash };
    });
    check('nine rooms, thirteen portals, no two rooms overlap', plan.rooms === 9 && plan.portals === 13 && !plan.clash.length, plan);
    const walk = async ([x0, z0], [x1, z1]) => {
      await M((a) => window.__MANOR__.setCamera(...a), [x0, 1.6, z0, x1, 1.6, z1, 55]);
      await page.keyboard.down('KeyW');
      for (let i = 0; i < 50; i++) {
        await page.step(8, 16);
        const p = await M(() => window.__MANOR__.getPlayer());
        if ((p.bodyX - x0) * (x1 - x0) + (p.bodyZ - z0) * (z1 - z0) >= (x1 - x0) ** 2 + (z1 - z0) ** 2) break;
      }
      await page.keyboard.up('KeyW'); await page.step(10, 16);
      return (await state()).room;
    };
    const use = async (item, target) => { await M(([i, t]) => window.__MANOR__.puzzle.useItem(i, t), [item, target]); await page.step(4, 30); };
    const bag = async () => (await state()).puzzle.bag, doors = async () => (await state()).portals, wing3 = () => M(() => window.__MANOR__.wing3.state());
    const wait = (s) => page.step(Math.round(s / 0.045), 45);
    /** Picks a thing up the way a player does: looks at it, clicks it, presses Take. */
    const take = async (id, name, off) => {
      const seen = await click(name, off); await page.step(20, 30);
      if (seen !== name) console.log(`      looking for ${name}, found ${seen}`);
      // Straight from the document: the card fades in by the wall clock, which has nothing to do with the stepped one.
      const taken = await M(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Take'); b?.click(); return !!b; });
      if (!taken) console.log(`      ${name} offers no Take button`);
      await page.step(8, 30);
      await escape();
      return (await bag()).includes(id);
    };
    await M(() => { for (const i of ['mason_key', 'watch', 'key']) window.__MANOR__.giveItem(i); });

    // Act I's key is refused at the front door, and turns in the west one.
    await use('key', 'door');
    check('the brass key does not open the sealed front door', (await doors()).portal_exit === 'locked' && (await bag()).includes('key'), (await doors()).portal_exit);
    await go('zone_d');
    await use('mason_key', 'portal_dg'); await wait(3);
    check('the mason\'s key opens the rotunda', (await doors()).portal_dg === 'open');
    check('a body walks into the rotunda', await walk([-5.6, -10.4], [-5.6, -12.9]) === 'zone_g');
    await M(() => { window.__MANOR__.setCamera(-2.6, 1.6, -12.4, 0.6, 2.6, -17.4, 70); window.__step(3, 16); });
    await page.shot('wing3-rotunda');
    const inG = await M(() => window.__MANOR__.getPerfStats());
    check('the rotunda is within budget', inG.calls <= 180 && inG.triangles <= 500000, { calls: inG.calls, triangles: inG.triangles });
    await click('Tall doors', [0.3, 0.2, -1.6]); await wait(3);
    check('the bar lifts from this side and the way back to the hall is open', (await doors()).portal_ag === 'open' && await walk([0, -12.9], [0, -10.2]) === 'zone_a', await doors());
    await go('zone_g');
    await click('Bronze door', [-1.4, 0.2, 0]);
    check('the bronze door waits for its relics', (await doors()).portal_gi === 'locked');

    await click('Glazed doors', [1.4, 0.2, 0]); await wait(3);
    check('the glasshouse opens and lets a body in', (await doors()).portal_gh === 'open' && await walk([-6.4, -15.1], [-8.6, -15.1]) === 'zone_h', await doors());
    check('the crank is there to be taken', await take('winch_crank', 'Iron crank', [-0.5, 0.45, -0.5]), await bag());
    check('and the crystal', await take('crystal_prism', 'Cut crystal', [0.5, 0.45, -0.4]), await bag());
    await use('crystal_prism', 'target_heliostat');
    for (let i = 0; i < 12 && (await wing3()).seen.length < 3; i++) { await click('Heliostat', [0.5, 0.5, 1.1]); await wait(0.7); }
    check('the moon finds all three stones and the order is noted', (await wing3()).seen.length === 3 && (await state()).puzzle.notes.some((n) => /stones|plaque|cistern/i.test(n.id + n.title)), await wing3());
    await page.shot('wing3-heliostat');
    const strike = async (m) => { await click(`Bell ${m}`, [0, -0.2, 1.3]); await wait(0.5); };
    await strike('XI');
    const wrong = await wing3();
    for (const m of ['VII', 'IV', 'XI']) await strike(m);
    await wait(8);
    check('the bells in the order of the stair drain the basin, a wrong one only starts over', wrong.bells === 0 && !wrong.drained && (await wing3()).drained, await wing3());
    check('the clapper lies on the stair', await take('chime_clapper', 'Bell clapper', [0.1, 0.8, 0.5]), await bag());
    await click('Garden door', [0, 0.2, -1.3]); await wait(3);
    check('the garden door unbolts into the atelier', (await doors()).portal_fh === 'open' && await walk([-10.45, -12.6], [-10.45, -10.6]) === 'zone_f', await doors());

    await go('zone_g');
    await use('winch_crank', 'target_winch');
    for (let i = 0; i < 3; i++) { await click('Winch', [0, 0.3, 1.2]); await wait(3); }
    await wait(1.5);
    check('three turns bring the weight down', (await wing3()).winch === 3, await wing3());
    check('with the escapement wheel in it', await take('escapement_wheel', 'Escapement wheel', [0, 0.35, 0.8]), await bag());
    await use('escapement_wheel', 'portal_gi');
    check('one relic is not enough', (await doors()).portal_gi === 'locked');
    await use('chime_clapper', 'portal_gi'); await wait(4);
    check('two relics open the reliquary', (await doors()).portal_gi === 'open' && await walk([3.0, -15.5], [5.2, -15.5]) === 'zone_i', await doors());
    await M(() => { window.__MANOR__.setCamera(4.6, 1.6, -16.6, 7.2, 1.1, -14.6, 70); window.__step(3, 16); });
    await page.shot('wing3-reliquary');
    await click('Brass lever', [-0.9, 0.2, -0.3]); await wait(3);
    check('the lever opens the bookcase, and the study is beyond it', (await doors()).portal_bi === 'open' && await walk([8.82, -12.6], [8.82, -10.4]) === 'zone_b', await doors());

    // Everything so far is still so after a reload.
    await page.goto(`${base}?capture=1&calm=1&skipIntro=1`);
    await page.waitForFunction(() => document.getElementById('loading-overlay')?.classList.contains('done'), null, { timeout: 240000, polling: 300 });
    await page.step(4, 16);
    const back = await wing3(), kept = await doors();
    check('a reload keeps the basin, the weight and every opened door', back.drained && back.winch === 3 && ['portal_dg', 'portal_ag', 'portal_gi', 'portal_bi', 'portal_fh'].every((d) => ['open', 'closed'].includes(kept[d])), { back, kept });

    await go('zone_i');
    await use('watch', 'target_cradle'); await wait(8);
    check('the watch runs to midnight and gives up the last key', (await wing3()).watch && await take('hare_signet_key', 'Hare signet key', [0, 0.45, 0.75]), await bag());
    await go('zone_a');
    await use('hare_signet_key', 'door'); await wait(5);
    await page.waitForTimeout(2600); // the end card comes in on the browser's own clock
    const end = await M(() => document.querySelector('.pz-end')?.textContent ?? '');
    check('the front door opens on the morning, and the end card offers another game', /morning/i.test(end) && await page.getByRole('button', { name: 'Play again', exact: true }).isVisible(), end.slice(0, 90));
    await page.shot('wing3-morning');
    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** The two of the third act: the blind penitent and the majordomo. */
  async household() {
    const { page, M, go } = await bootWing2(false, { mode: 'skipIntro=1' });
    const sim = (s) => page.step(Math.round(s / 0.033), 33);
    const one = () => M(() => { const e = window.__MANOR__.enemyManager.raw()[0]; return e && { state: e.state, clip: e.clip, hp: e.hp, S: e.S, x: e.x, z: e.z, room: e.room, dist: e.dist, stagger: e.stagger, t: e.t }; });
    await M(() => { const m = window.__MANOR__; for (const p of ['portal_dg', 'portal_ad', 'portal_gh', 'portal_ag']) m.setPortalState(p, 'open'); });
    await page.step(10, 33);
    const kinds2 = () => M(() => window.__MANOR__.enemyManager.raw().map((e) => `${e.archId}:${e.room}`));
    const first = await kinds2();
    check('someone is in the glasshouse, and nobody yet in armour', first.length === 3 && first.includes('vesper_stalker:zone_h') && !first.some((k) => /warden/.test(k)), first);
    await go('zone_g');
    await M(() => window.__MANOR__.triggerWorldEvent('EVT_WINCH_TOLL')); await sim(1);
    const then = await kinds2(), mine = await M(() => ({ room: window.__MANOR__.getCurrentRoom(), seen: [...window.__MANOR__.portals.visible] }));
    const warden = then.find((k) => /warden/.test(k));
    check('the clock\'s first stroke brings the majordomo, four in all and none of them in sight', then.length === 4 && warden && !mine.seen.includes(warden.split(':')[1]), { then, mine });

    const scene = async (arch, { at: [x, z], yaw = 0, room = 'zone_d', from: [px, pz], held = null, y = 1.3 }) => {
      await M(() => { const m = window.__MANOR__; m.enemyManager.clear(); m.combat.setHp(100); m.setAds(false); });
      await M((a) => {
        const m = window.__MANOR__;
        m.setHeld(a.held); m.spawnEnemy(a.arch, a.room, a.x, a.z, { yaw: a.yaw, retreat: [-4.68, -11.08] });
        m.setCamera(a.px, 1.6, a.pz, a.x, a.y, a.z, 55);
      }, { arch, x, z, yaw, room, px, pz, held, y });
      await page.keyboard.down('KeyW'); await page.step(1, 16); await page.keyboard.up('KeyW'); await page.step(2, 16);
    };
    await M(() => { const m = window.__MANOR__; m.giveItem('revolver_webley'); m.giveItem('flashlight'); m.combat.setRandom(() => 0); });
    const shape = async (arch) => { await scene(arch, { at: [-5.6, -8], from: [-5.6, -5] }); return M(() => { let t = 0, d = 0; window.__MANOR__.enemyManager.raw()[0].model.root.traverse((o) => { if (o.isMesh) { d++; t += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; } }); return { triangles: Math.round(t), meshes: d }; }); };
    for (const a of ['vesper_stalker', 'wing_warden']) { const n = await shape(a); check(`${a} is between 12 and 24 thousand triangles`, n.triangles >= 12000 && n.triangles <= 24000, n); }

    // The penitent: a lantern at six metres means nothing to it, a sound behind it everything.
    await scene('vesper_stalker', { at: [-5.6, -10], yaw: 0, from: [-5.6, -4], held: 'lantern' });
    await sim(2); const unseen = await one();
    await M(() => window.__MANOR__.emitSound('footstep', 7, [-5.6, 0.1, -4])); await sim(1.5); const heard = await one();
    check('it does not see a lantern at six metres, and hears a step at once', unseen.S === 0 && ['investigate', 'suspicious', 'chase'].includes(heard.state), { unseen: unseen.S, heard: heard.state });

    const blindIt = async () => { await M(() => window.__MANOR__.setAds(true)); for (let i = 0; i < 40; i++) { await page.step(2, 33); if ((await one()).clip === 'blind_recoil') return true; } return false; };
    await scene('vesper_stalker', { at: [-5.6, -8], yaw: 0, from: [-5.6, -5], held: 'flashlight', y: 1.45 });
    const blinded = await blindIt();
    await sim(0.6); await page.shot('vesper-blinded');
    check('the narrowed beam stops it', blinded);
    const hp0 = (await one()).hp;
    await M(() => { const e = window.__MANOR__.enemyManager.raw()[0]; window.__MANOR__.combat.enemies.onHit({ id: e.id, enemy: e.id, zone: 'torso', damage: 10, stagger: 0, point: e.model.zones()[0].center.clone(), weapon: 'test' }); });
    check('what lands on it then counts for nearly twice', Math.abs(hp0 - (await one()).hp - 18) < 0.5, { before: hp0, after: (await one()).hp });
    await M(() => window.__MANOR__.emitSound('gunshot', 24, [-5.6, 1.5, -5])); await sim(0.2);
    check('but a shot tells it where to go', ['attack', 'chase'].includes((await one()).state), await one());
    await M(() => window.__MANOR__.setHeld(null));
    let hit = 100; for (let i = 0; i < 40 && hit === 100; i++) { await sim(0.1); hit = await M(() => window.__MANOR__.getPlayerHP()); }
    check('and its reach costs 28', hit === 72, hit);
    await page.shot('vesper-strikes');

    // The majordomo.
    await scene('wing_warden', { at: [-5.6, -9], yaw: 0, from: [-5.6, -4.5], held: 'flashlight', y: 1.98 });
    await page.shot('warden-approaches');
    check('no beam gets through the slot', !(await blindIt()), (await one()).clip);
    const strike = (zone, damage, stagger) => M(([z, d, s]) => { const e = window.__MANOR__.enemyManager.raw()[0]; const was = e.hp; window.__MANOR__.combat.enemies.onHit({ id: e.id, enemy: e.id, zone: z, damage: d, stagger: s, point: e.model.zones()[0].center.clone(), weapon: 'test' }); return [was - e.hp, e.state, e.clip]; }, [zone, damage, stagger]);
    const chest = await strike('torso', 40, 20), slot = await strike('visor', 40, 20);
    check('the breastplate turns most of a shot and the slot does not', Math.abs(chest[0] - 14) < 0.1 && Math.abs(slot[0] - 88) < 0.1 && slot[1] !== 'staggered', { chest, slot });
    await strike('visor', 10, 20); const knelt = await strike('visor', 10, 20);
    await sim(1); await page.shot('warden-kneels');
    check('enough of them bring him to one knee', knelt[2] === 'kneel_loop' && (await one()).state === 'staggered', knelt);
    await sim(4.5); const still = await one(); await sim(1.2);
    check('for six seconds', still.state === 'staggered' && (await one()).state !== 'staggered', { still: still.state, after: (await one()).state });
    const zones = await M(() => { const m = window.__MANOR__, e = m.enemyManager.raw()[0]; const v = e.model.zones().find((z) => z.zone === 'visor'); return !!v && v.center.y > 1.7 && v.center.y < 2.2; });
    check('the slot is where his eyes are', zones);

    // He may not follow into the safe room.
    await scene('wing_warden', { at: [-5.75, -7.0], yaw: 0, from: [-5.75, -4.4], held: 'lantern' });
    await sim(1);
    await M(() => { const m = window.__MANOR__; m.setPortalState('portal_de', 'open'); m.teleportToRoom('zone_e'); });
    let inside = false; for (let i = 0; i < 12; i++) { await sim(1); inside ||= (await one()).room === 'zone_e'; if (i === 5) await page.shot('warden-outside'); }
    await sim(25); const left = await one();
    check('he does not come into the safe room, and does not wait at the door', !inside && left.state !== 'chase' && Math.hypot(left.x + 7.36, left.z + 3.85) > 2.5, left);

    // Four minutes of his round, with the player out of the way.
    await M(() => { const m = window.__MANOR__; m.setHeld(null); m.enemyManager.clear(); m.setCamera(8.6, 1.6, -2.0, 8.6, 1.5, -3.5, 55); m.spawnEnemy('wing_warden', 'zone_a', 0.2, -9.9, { route: [[0.2, -9.9], [-2.6, -9.2], [-5.6, -10.6], [-5.2, -13.0], [-3.4, -13.4], [2.2, -13.1], [0.0, -10.0], [2.6, -3.4], [6.4, -6.0]] }); });
    const rooms = new Set(); let tight = 9, gone = 0, last = null;
    for (let i = 0; i < 160; i++) { await sim(1); const e = await one(); rooms.add(e.room); tight = Math.min(tight, await M((p) => window.__MANOR__.walkMap.sample(p.x, p.z), e)); if (last) gone += Math.hypot(e.x - last.x, e.z - last.z); last = e; }
    check('his round takes him through the hall, the cloister and the rotunda without sticking', ['zone_a', 'zone_d', 'zone_g'].every((r) => rooms.has(r)) && gone > 35 && tight > 0.22, { rooms: [...rooms], metres: gone, closest: tight });
    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },

  /** Integrated tech stack: navcat NavMesh, mistreevous BT, xstate gameState, Rapier ragdolls & props, hit flinch, reload cartridge. */
  async techstack() {
    const { page, M, click } = await bootWing2(true);
    const navInfo = await M(() => window.__MANOR__.nav.navMeshInfo());
    check('navcat solo polygon NavMesh built cleanly', navInfo.backend === 'navcat' && navInfo.polys > 0, navInfo);

    const gsStart = await M(() => window.__MANOR__.gameState());
    await M(() => window.__MANOR__.teleportToRoom('zone_b'));
    await page.step(4, 16);
    const gsLive = await M(() => window.__MANOR__.gameState());
    await click('Leaning bust', [0.1, 0.05, 1.2]);
    const gsExam = await M(() => window.__MANOR__.gameState());
    await page.keyboard.press('Escape'); await page.step(14, 30);
    const gsAfter = await M(() => window.__MANOR__.gameState());
    check('xstate gameState tracks posed/live and playing/examine/playing cleanly', gsStart.backend === 'xstate' && gsStart.posed && gsLive.live && gsExam.examining && gsExam.enemiesResting && !gsAfter.examining, { gsStart, gsLive, gsExam, gsAfter });

    const rapierOk = await M(async () => { await window.__MANOR__.rapier.ready; return window.__MANOR__.rapier.stats(); });
    check('lazy @dimforge/rapier3d-compat initializes with dynamic props', rapierOk.ready && !rapierOk.failed && rapierOk.dynamicProps >= 2, rapierOk);

    // Shoot dynamic debris prop in zone_a and verify it physically moves.
    const propMoved = await M(() => {
      const m = window.__MANOR__, p = m.dynProps[0];
      const before = p.position.toArray();
      m.rapier.applyShotImpulse(p, p.position, { x: 1, y: 0.25, z: -0.4 }, 3.2);
      for (let i = 0; i < 18; i++) m.rapier.step(1 / 60);
      const after = p.position.toArray();
      return { before, after, dist: Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]) };
    });
    check('shooting a dynamic Rapier prop wakes and moves it', propMoved.dist > 0.05, propMoved);

    // Spawn an enemy, verify mistreevous BT + immediate non-stagger hit flinch + visible reload round + Rapier ragdoll on death while clip reaches down_loop.
    await M(() => {
      const m = window.__MANOR__;
      m.enemyManager.clear();
      m.giveItem('revolver_webley');
      m.giveItem('ammo_revolver_455');
      m.setHeld('revolver_webley');
      m.spawnEnemy('wax_servant', 'zone_d', -5.6, -8.0, { yaw: Math.PI });
      m.setCamera(-5.6, 1.6, -5.0, -5.6, 1.3, -8.0, 55);
    });
    await page.step(4, 16);
    const hit1 = await M(() => {
      const m = window.__MANOR__, e = m.enemyManager.raw()[0];
      m.combat.enemies.onHit({ id: e.id, zone: 'torso', damage: 20, stagger: 10, dir: { x: 0, y: 0, z: -1 }, weapon: 'revolver_webley' });
      window.__step(2, 16);
      return m.enemies()[0];
    });
    check('mistreevous BT active and non-stagger hit #1 triggers immediate bone flinch', hit1.btBackend === 'mistreevous' && hit1.state !== 'staggered' && hit1.flinch > 0.01, { bt: hit1.btBackend, state: hit1.state, flinch: hit1.flinch });

    const killInfo = await M(() => {
      const m = window.__MANOR__, e = m.enemyManager.raw()[0];
      m.combat.enemies.onHit({ id: e.id, zone: 'head', damage: 200, stagger: 120, dir: { x: 0, y: 0.1, z: -1 }, weapon: 'revolver_webley' });
      for (let i = 0; i < 80; i++) window.__step(1, 33);
      return { foe: m.enemies()[0], rapier: m.rapier.stats() };
    });
    check('killing an enemy activates a Rapier ragdoll and still reaches down_loop', killInfo.foe.state === 'downed' && killInfo.foe.ragdoll && killInfo.foe.clip === 'down_loop' && killInfo.rapier.totalRagdolls >= 1, killInfo);

    // Wait for full fire+cycle (0.58 s) before starting reload so reloadRoundVisible is observable.
    await M(() => {
      const m = window.__MANOR__;
      m.combat.setRandom(() => 0);
      m.combat.setAiming(true);
      m.combat.pull();
    });
    await page.step(44, 16);
    await M(() => window.__MANOR__.combat.reload());
    await page.step(Math.round(0.95 / 0.016), 16);
    const reloadState = await M(() => window.__MANOR__.combat.state());
    check('reloading displays pinched cartridge mesh in left hand', reloadState.gun?.phase === 'round' && reloadState.reloadRoundVisible === true, { phase: reloadState.gun?.phase, reloadRoundVisible: reloadState.reloadRoundVisible });

    check('no errors', !page.problems.length, page.problems);
    await page.context().close();
  },
};

for (const [name, run] of Object.entries(sections)) {
  if (only && !only.includes(name)) continue;
  const t0 = Date.now();
  console.log(`\n== ${name}`);
  try { await run(); } catch (e) { check(`${name} ran to the end`, false, e.message.split('\n').slice(0, 4).join(' | ')); }
  console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
