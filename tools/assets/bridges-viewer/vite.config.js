import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { GAME_DATA, GAME_WORLD } from '../../paths.mjs';

// read-only views on the generated data and the baked world
const D = GAME_DATA;
const roots = {
  '/roads/': process.env.ROADS ?? `${D}/roads`,
  '/bridges/': process.env.BRIDGES ?? `${D}/bridges`,
  '/landmarks/': `${D}/landmarks`,
  '/cand/': `${D}/assets-candidates`,
  '/street/': `${D}/assets/street`,
  // HOUSES: a copy of the houses without the state's solid bridge bodies, see README
  '/buildings/': process.env.HOUSES ?? `${D}/buildings-detail`,
  '/materials/': `${D}/assets/materials`,
  '/layers/': `${D}/layers`,
  '/world/': GAME_WORLD,
};
const mime = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', json: 'application/json' };

// the roads bake's own loader
const roadsTs = fileURLToPath(new URL('../roads-viewer/src/roads.ts', import.meta.url));

export default defineConfig({
  // the houses are drawn by the buildings viewer's own file
  resolve: { alias: [{ find: '@roads', replacement: roadsTs }, { find: /^three$/, replacement: fileURLToPath(new URL('./node_modules/three', import.meta.url)) }, { find: /^three\/examples/, replacement: fileURLToPath(new URL('./node_modules/three/examples', import.meta.url)) }] },
  server: { host: '127.0.0.1', fs: { allow: ['..', dirname(roadsTs)] } },
  plugins: [{
    name: 'data-folders',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0]);
        const key = Object.keys(roots).find((k) => url.startsWith(k));
        if (!key) return next();
        const rest = normalize(url.slice(key.length));
        const file = join(roots[key], rest);
        if (rest.startsWith('..') || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
        res.setHeader('Content-Type', mime[file.split('.').pop()] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  }],
});
