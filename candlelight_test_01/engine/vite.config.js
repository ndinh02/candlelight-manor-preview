import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import sharp from 'sharp';

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(ENGINE, '..'); // candlelight_test_01/
const DIST = path.join(ENGINE, 'dist');

/** URL prefix -> source folder. The same four URLs work in `dev`, `build` and `preview`. */
const MOUNTS = {
  '/data': path.join(ENGINE, 'data'),
  '/textures': path.join(ROOT, 'textures'),
  '/assets': path.join(ROOT, 'assets'),
  '/audio': path.join(ROOT, 'audio'),
};

const MIME = {
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream', '.json': 'application/json; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.webm': 'audio/webm', '.m4a': 'audio/mp4',
};

// Height maps are 13 MB and only the two raw shaders that read one (ormolu, beeswax) load theirs.
const USED_HEIGHTS = /^(patinated_antique_brass|patinated_dark_bronze|baroque_ormolu_texture|melted_beeswax_texture)_height\./;

/**
 * The raw maps are 80 MB. dist/ gets small copies, less than half of that, and the built code asks for those by name.
 * Normals stay in full-resolution colour (JPEG 4:4:4), because WebP halves the colour detail that holds their direction.
 */
const SMALL = [
  [/^normal\/.*_normal\.png$/, '.jpg', (im) => im.removeAlpha().jpeg({ quality: 88, chromaSubsampling: '4:4:4', mozjpeg: true })],
  [/^albedo\/.*\.jpg$/, '.webp', (im) => im.webp({ quality: 88 })],
  [/^(ao|roughness|height)\/.*\.png$/, '.webp', (im) => im.webp({ quality: 85 })],
];
const smallNames = (code) => code
  .replace(/_normal\.png/g, '_normal.jpg')
  .replace(/_(ao|roughness|height)\.png/g, '_$1.webp')
  .replace(/(albedo\/[\w${}]+)\.jpg/g, '$1.webp');

/** Files that stay out of dist/: docs, authoring sources, unread height maps. `rel` is mount-relative, "/"-separated. */
function shipped(mount, rel) {
  const base = path.posix.basename(rel);
  if (base.startsWith('.') || base.endsWith('.md')) return false;
  if (mount === '/textures' && rel.startsWith('height/')) return USED_HEIGHTS.test(base);
  if (mount === '/assets') return !/^(blender_src|textures\/(tileable|baked))(\/|$)/.test(rel);
  return true;
}

async function copyMount(mount, from) {
  if (!fs.existsSync(from)) return;
  const jobs = [];
  for (const entry of fs.readdirSync(from, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const src = path.join(entry.parentPath ?? entry.path, entry.name);
    const rel = path.relative(from, src).split(path.sep).join('/');
    if (!shipped(mount, rel)) continue;
    const dst = path.join(DIST, mount, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const small = mount === '/textures' && SMALL.find(([name]) => name.test(rel));
    if (small) jobs.push(small[2](sharp(src)).toFile(dst.replace(/\.\w+$/, small[1])));
    else fs.copyFileSync(src, dst);
  }
  await Promise.all(jobs);
}

/** Serves the mounts with the right MIME types, byte ranges and honest 404s, and keeps the old /engine/ URLs alive. */
function mountMiddleware(folders) {
  return (req, res, next) => {
    const [rawPath, query] = (req.url || '/').split('?');
    const search = query === undefined ? '' : `?${query}`;
    let url;
    try { url = decodeURIComponent(rawPath); } catch { res.statusCode = 400; res.end(); return; }
    if (url === '/engine' || url.startsWith('/engine/')) {
      res.writeHead(302, { Location: `/${rawPath.slice('/engine'.length).replace(/^\/+/, '')}${search}` });
      res.end();
      return;
    }
    if (url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    const mount = Object.keys(folders).find((m) => url.startsWith(`${m}/`));
    if (!mount) {
      if (url.endsWith('.wasm')) res.setHeader('Content-Type', MIME['.wasm']);
      next();
      return;
    }
    const base = folders[mount];
    const file = path.resolve(base, `.${url.slice(mount.length)}`);
    const stat = file.startsWith(base + path.sep) ? fs.statSync(file, { throwIfNoEntry: false }) : null;
    if (!stat?.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end(`Not found: ${url}`); return; }
    const head = {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Accept-Ranges': 'bytes',
    };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start = 0, end = stat.size - 1, status = 200;
    if (range && (range[1] || range[2])) {
      start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
      if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); res.end(); return; }
      status = 206;
      head['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    }
    head['Content-Length'] = stat.size ? end - start + 1 : 0;
    res.writeHead(status, head);
    if (req.method === 'HEAD' || !stat.size) { res.end(); return; }
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  };
}

const MODELS_ID = '\0manor-models';

function manorAssets() {
  return {
    name: 'manor-assets',
    // `import MODELS from 'virtual:manor-models'`: every .glb in assets/, so optional ones are only fetched when they exist.
    resolveId: (id) => (id === 'virtual:manor-models' ? MODELS_ID : null),
    load(id) {
      if (id !== MODELS_ID) return null;
      const from = path.join(ROOT, 'assets', 'models');
      const list = fs.existsSync(from) ? fs.readdirSync(from, { recursive: true }).map((f) => `assets/models/${String(f).split(path.sep).join('/')}`).filter((f) => f.endsWith('.glb')).sort() : [];
      return `export default ${JSON.stringify(list)};`;
    },
    configureServer(server) {
      server.middlewares.use(mountMiddleware(MOUNTS));
      server.watcher.add(path.join(ROOT, 'assets', 'models'));
      server.watcher.on('all', (_, file) => {
        if (!file.endsWith('.glb')) return;
        const mod = server.moduleGraph.getModuleById(MODELS_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use(mountMiddleware(Object.fromEntries(Object.keys(MOUNTS).map((m) => [m, path.join(DIST, m)]))));
    },
    renderChunk: (code) => ({ code: smallNames(code), map: null }),
    async closeBundle() {
      for (const [mount, from] of Object.entries(MOUNTS)) await copyMount(mount, from);
    },
  };
}

export default defineConfig({
  root: ENGINE,
  base: './', // works from any sub-folder of a static host
  appType: 'mpa', // no index.html fallback: a missing optional .glb must be a real 404
  plugins: [manorAssets()],
  server: { port: 5173, fs: { allow: [ROOT] } },
  preview: { port: 4173 },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'js', // hashed bundles; /assets/ belongs to the .glb and .ktx2 files
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        main: path.join(ENGINE, 'index.html'),
        lab: path.join(ENGINE, 'lab/material_bullet_lab.html'),
      },
    },
  },
});
