/** Frame time per view, on the graphics card but without a window (nothing takes the mouse). Usage: node scripts/bench.mjs [name=query ...] */
import { createServer } from 'vite'
import { chromium } from 'playwright'

const VIEWS = {
  'canal, park': 'scene=real&eye=104.5,1.7,-290&look=88,7,-420&fov=55', 'canal, no grass': 'scene=real&eye=104.5,1.7,-290&look=88,7,-420&fov=55&grass=0',
  'inside the wood': 'scene=real&eye=170,1.7,-330&look=140,3,-400&fov=60', 'Haydnstrasse': 'scene=real&eye=373,1.7,-315&look=378,5,-420&fov=60',
  'meadow, test scene': 'eye=17,1.6,-13&look=24,0.4,-26&fov=55',
}
const args = process.argv.slice(2), jobs = args.length ? args.map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]) : Object.entries(VIEWS)
const server = await createServer({ root: new URL('..', import.meta.url).pathname, logLevel: 'error' }); await server.listen()
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
for (const [name, query] of jobs) {
  await page.goto(`${server.resolvedUrls.local[0]}?shot&t=3&hud=0&${query}`)
  await page.waitForFunction(() => window.done, null, { timeout: 180000 })
  const r = await page.evaluate(() => window.bench(90))
  console.log(name.padEnd(20), `median ${r.median.toFixed(1)} ms, 95% ${r.p95.toFixed(1)} ms`, JSON.stringify(r.stats), r.gpu)
}
await browser.close(); await server.close()
