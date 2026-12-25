import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { defineConfig } from 'vite';
import { GAME_DATA, GAME_WORLD } from '../../paths.mjs';

// read-only views on the generated data and the baked world
const roots = {
  '/buildings/': process.env.BUILDINGS ?? `${GAME_DATA}/buildings-detail`,
  '/materials/': process.env.MATERIALS ?? `${GAME_DATA}/assets/materials`,
  '/layers/': process.env.LAYERS ?? `${GAME_DATA}/layers`,
  '/landmarks/': process.env.LANDMARKS ?? `${GAME_DATA}/landmarks`,
  '/street/': process.env.STREET ?? `${GAME_DATA}/assets/street`,
  '/world/': process.env.WORLD ?? GAME_WORLD,
};

export default defineConfig({
  server: { host: '127.0.0.1' },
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
        res.setHeader('Content-Type', file.endsWith('.webp') ? 'image/webp' : file.endsWith('.jpg') ? 'image/jpeg' : file.endsWith('.png') ? 'image/png' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  }],
});
