import { createReadStream, existsSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { defineConfig } from 'vite'
import { GAME_AREA_WORLD, GAME_DATA, GAME_WORLD } from '../../paths.mjs'

const roots = { '/overview/': `${GAME_DATA}/full/overview`, '/full/': GAME_AREA_WORLD, '/live/': GAME_WORLD } // read only
const mime = { webp: 'image/webp', json: 'application/json' }
export default defineConfig({
  server: { host: '127.0.0.1' },
  plugins: [{
    name: 'data-folders',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0])
        const key = Object.keys(roots).find((k) => url.startsWith(k))
        if (!key) return next()
        const rest = normalize(url.slice(key.length))
        const file = join(roots[key], rest)
        if (rest.startsWith('..') || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; return res.end() }
        res.setHeader('Content-Type', mime[file.split('.').pop()] ?? 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
  }],
})
