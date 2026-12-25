import { defineConfig } from 'vite';
import { createReadStream, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { GAME_DATA, GAME_WORLD } from '../../paths.mjs';
// read-only windows into the data folders; pictures only, nothing is copied into the repository
const ROOTS = { '/street/': `${GAME_DATA}/assets/street/`, '/people/': `${GAME_DATA}/assets/people/`, '/cand/': `${GAME_DATA}/assets-candidates/`, '/cars/': `${GAME_DATA}/assets/vehicles/`, '/veg/': `${GAME_DATA}/assets/vegetation/`, '/world/': `${GAME_WORLD}/`, '/layers/': `${GAME_DATA}/layers/` };
const TYPES = { '.json': 'application/json', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
export default defineConfig({
  root: import.meta.dirname,
  server: { port: 5188, strictPort: true, host: '127.0.0.1', open: false },
  plugins: [{ name: 'data', configureServer(s) { s.middlewares.use((req, res, next) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    for (const [p, dir] of Object.entries(ROOTS)) if (url.startsWith(p)) {
      const f = normalize(join(dir, url.slice(p.length))); if (!f.startsWith(dir) || !existsSync(f)) { res.statusCode = 404; return res.end(); }
      res.setHeader('Content-Type', TYPES[extname(f)] ?? 'application/octet-stream'); return createReadStream(f).pipe(res);
    }
    next(); }); } }],
});
