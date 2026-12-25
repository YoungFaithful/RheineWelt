/**
 * Detail-level switches without the camera's own movement: drive along the avenue at 50 km/h, 60 pictures a second.
 * At each spot the same view is drawn with the old and with the new choice of levels; what differs is the switch alone.
 * Reported per 40 px block (0..255), next to what the drive itself changes from one picture to the next.
 */
import { createServer } from 'vite'
import { chromium } from 'playwright'
import sharp from 'sharp'
const W = 960, H = 520, B = 40, STEP = 0.23
const server = await createServer({ root: new URL('..', import.meta.url).pathname, logLevel: 'error' }); await server.listen()
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: W, height: H } })
await page.goto(`${server.resolvedUrls.local[0]}?shot&t=3&hud=0&eye=0,1.7,24&look=-6,5,-40&fov=55`)
await page.waitForFunction(() => window.done, null, { timeout: 180000 })
const shot = async () => sharp(await page.screenshot()).greyscale().raw().toBuffer()
const blocks = (a, b) => { const o = []; for (let y = 0; y < H; y += B) for (let x = 0; x < W; x += B) { let s = 0; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) s += Math.abs(a[(y + j) * W + x + i] - b[(y + j) * W + x + i]); o.push(s / B / B) } return o }
const sw = [], mv = []
for (let i = 0; i < 60; i++) {
  await page.evaluate(() => window.drawOnly()); const a = await shot()
  await page.evaluate((m) => window.switchAhead(m), STEP * 3); const b = await shot()
  await page.evaluate((m) => window.moveOnly(m), STEP); const c = await shot()
  await page.evaluate((m) => window.moveOnly(m), STEP * 2)
  sw.push(...blocks(a, b)); mv.push(...blocks(b, c))
}
const q = (l, f) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * f))].toFixed(1)
for (const [n, l] of [['switch of levels', sw], ['drive itself', mv]]) console.log(n.padEnd(18), 'median', q(l, 0.5), '99%', q(l, 0.99), 'largest', q(l, 1))
await browser.close(); await server.close()
