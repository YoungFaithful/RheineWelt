// node shots.mjs <outDir> '<json: [{name, from, to, fov?}]>' [query]   (needs `pnpm dev`; headless, no window opens)
import { chromium } from '@playwright/test'
const [out, views, query = ''] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1000 } })
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.text().slice(0, 400)))
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.goto('http://127.0.0.1:5311/?' + query)
  await page.waitForFunction(() => window.__shot, null, { timeout: 120000 })
  for (const v of JSON.parse(views)) {
    console.log(v.name, JSON.stringify(await page.evaluate((x) => window.__shot(x), v)))
    await page.screenshot({ path: `${out}/${v.name}.jpg`, type: 'jpeg', quality: 88 })
  }
} finally {
  await browser.close()
}
