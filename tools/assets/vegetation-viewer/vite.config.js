import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { join, normalize, extname } from 'node:path'
import { GAME_DATA, GAME_WORLD } from '../../paths.mjs'

const DATA = `${GAME_DATA}/assets/vegetation`
const CANDIDATES = `${GAME_DATA}/assets-candidates`
const WORLD = GAME_WORLD, LAYERS = `${GAME_DATA}/layers`
const types = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' }

/** Serves the finished assets, which live outside the repository, under /veg/. */
const assets = {
  name: 'vegetation-assets',
  configureServer(server) {
    for (const [at, dir] of [['/veg', DATA], ['/cand', CANDIDATES], ['/world', WORLD], ['/layers', LAYERS]]) server.middlewares.use(at, (req, res, next) => {
      const f = join(dir, normalize(decodeURIComponent(req.url.split('?')[0])))
      if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) return next()
      res.setHeader('Content-Type', types[extname(f)] ?? 'application/octet-stream')
      createReadStream(f).pipe(res)
    })
  },
}
// The real-tile scene reads the game's wall material from src/, which must share our copy of three.
const three = fileURLToPath(new URL('node_modules/three', import.meta.url))
export default defineConfig({
  plugins: [assets], server: { port: 5199, strictPort: false, fs: { allow: [fileURLToPath(new URL('../../..', import.meta.url))] } },
  resolve: { alias: [{ find: /^three\/addons/, replacement: `${three}/examples/jsm` }, { find: /^three\/examples/, replacement: `${three}/examples` }, { find: /^three$/, replacement: `${three}/build/three.module.js` }] },
  build: { target: 'esnext' } })
