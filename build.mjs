import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const t0 = performance.now();

const stub = {
  name: 'ez-tree-dokusuz',
  setup(b) {
    b.onResolve({ filter: /^\.\/textures$/ }, (a) => (/ez-tree/.test(a.importer) ? { path: 'stub', namespace: 'stub' } : null));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const getBarkTexture=()=>null, getLeafTexture=()=>null;' }));
  },
};

fs.mkdirSync('public', { recursive: true });

const r = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: 'es2022',
  loader: { '.webp': 'dataurl' },
  plugins: [stub],
});

const outPath = path.join('public', 'app.bundle.js');
fs.writeFileSync(outPath, r.outputFiles[0].text);
const mb = (r.outputFiles[0].text.length / (1024 * 1024)).toFixed(2);
const ms = Math.round(performance.now() - t0);
console.log(`WORLDMAP_BUNDLE_OK ${outPath} (${mb} MB, ${ms} ms)`);
