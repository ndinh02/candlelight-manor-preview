// Copies the Basis Universal transcoder that KTX2Loader fetches at run time into public/basis/ (git-ignored).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const engine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(engine, 'node_modules/three/examples/jsm/libs/basis');
const to = path.join(engine, 'public/basis');
fs.mkdirSync(to, { recursive: true });
for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) fs.copyFileSync(path.join(from, f), path.join(to, f));
console.log('[copy-basis] public/basis/ ready');
