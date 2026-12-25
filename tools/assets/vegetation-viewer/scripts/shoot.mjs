/** Takes pictures of the viewer. Usage: node scripts/shoot.mjs <outDir> [name=query ...]; without names the full set. */
import { createServer } from 'vite'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { mkdirSync } from 'node:fs'

const SET = {
  'avenue': 'eye=0,1.7,26&look=0,3.6,-20&fov=55',
  'park-mixed': 'eye=-12,1.7,14&look=-36,8,-28&fov=55',
  'far-150m': 'eye=-60,1.7,118&look=-24,9,-30&fov=40&post=-60,60',
  'grass-eye': 'eye=-9,1.7,9&look=-12.5,0,3&fov=55&post=-11.5,4.6',
  'grass-ankle': 'eye=-9,0.16,9&look=-12.5,0.14,1&fov=50&post=-11,4',
  'meadow': 'eye=17,1.6,-13&look=24,0.4,-26&fov=55&post=20.5,-18.5',
  'forest-floor': 'eye=44,1.7,2&look=50,0.2,-6&fov=60&post=47,-3&ex=1.6',
  'hedge-path': 'eye=0.8,1.7,46&look=-2.6,1.2,28&fov=55&post=-1.8,37',
  'top': 'eye=-10,95,20&look=-14,0,-12&fov=50&post=0,8&shadow=90',
  ...Object.fromEntries(['lime', 'beech', 'plane', 'oak', 'chestnut', 'birch', 'pine', 'spruce'].map((k) => [`tree-${k}`, `scene=single&tree=${k}&eye=0,1.7,15&look=0,${k === 'birch' ? 8 : 9.8},0&fov=${k === 'birch' ? 72 : 84}&post=2.5,0&size=1000x1250`])),
  'real-park-canal': 'scene=real&eye=104.5,1.7,-290&look=88,7,-420&fov=55&post=101,-298',
  'real-park-wood': 'scene=real&eye=170,1.7,-330&look=140,3,-400&fov=60&post=167,-338',
  'real-urdenbacher-allee': 'scene=real&eye=236,1.7,-268&look=247,5,-360&fov=60&post=233,-277',
  'real-street-haydn': 'scene=real&eye=373,1.7,-315&look=378,5,-420&fov=60&post=370,-324',
  'real-street-haendel': 'scene=real&eye=486,1.7,-245&look=489,5,-340&fov=60&post=483,-254',
  'lawn-worn': 'eye=-30,1.7,25&look=-30,0,16&fov=55&post=60,60',
  'avenue-clipped': 'box&eye=0.6,1.7,26&look=-0.4,3.6,-20&fov=62',
  'tree-lime-box': 'scene=single&tree=lime_box&eye=0,1.7,15&look=0,5,0&fov=52&post=3,0',
  'compare-oak': 'compare?ez=Oak Medium&cand=tree-oak&own=oak',
  'compare-beech': 'compare?ez=Ash Medium&cand=tree-beech&own=beech',
  'compare-spruce': 'compare?ez=Pine Medium&cand=tree-spruce&own=spruce',
  'tree-fruit': 'scene=single&tree=fruit&eye=0,1.7,15&look=0,2.6,0&fov=32&post=2.6,0',
  'tree-shrub-dogwood': 'scene=single&tree=shrub_dogwood&eye=0,1.7,7&look=0,1,0&fov=32&post=1.8,0',
  'tree-shrub-laurel': 'scene=single&tree=shrub_laurel&eye=0,1.7,7&look=0,0.8,0&fov=32&post=1.8,0',
  'tree-hedge': 'scene=single&tree=hedge&eye=1.5,1.7,6&look=0,0.7,0&fov=45&post=1,1',
}
const [out, ...args] = process.argv.slice(2)
const jobs = args.length ? args.map((a) => (a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, SET[a]])) : Object.entries(SET)
mkdirSync(out, { recursive: true })
const server = await createServer({ root: new URL('..', import.meta.url).pathname, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('[page]', m.text().slice(0, 1500))); page.on('pageerror', (e) => console.log('[page]', e.message))
for (const [name, query] of jobs) {
  const [w, h] = (new URLSearchParams(query).get('size') ?? '1600x900').split('x').map(Number)
  await page.setViewportSize({ width: w, height: h })
  const [file, rest] = query.startsWith('compare?') ? ['compare.html', query.slice(8)] : ['', query]
  await page.goto(`${server.resolvedUrls.local[0]}${file}?${rest}&shot&t=3&hud=0`)
  await page.waitForFunction(() => window.done, null, { timeout: 180000 })
  await sharp(await page.screenshot()).jpeg({ quality: 86 }).toFile(`${out}/${name}.jpg`)
}
await browser.close(); await server.close()
