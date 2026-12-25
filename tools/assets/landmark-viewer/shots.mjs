// node shots.mjs <outDir> <views.json> [name ...]   (needs `pnpm dev` running; QUERY='?landmarks=annette&tile=1_-2,1_-1' picks models and tiles)
// Headless on purpose: no window opens and the mouse is never touched.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const [out, file, ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const views = JSON.parse(readFileSync(file, 'utf8')).filter((v) => !only.length || only.includes(v.name));
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:${process.env.PORT ?? 5197}/${process.env.QUERY ?? ''}`);
  await page.waitForFunction(() => window.__viewer, null, { timeout: 60000 });
  await page.evaluate(() => { document.querySelector('#i').style.display = 'none'; });
  for (const v of views) {
    if (v.size) await page.setViewportSize({ width: v.size[0], height: v.size[1] }); else await page.setViewportSize({ width: 1600, height: 900 });
    const r = await page.evaluate((x) => window.__viewer.set(x), v);
    await page.waitForTimeout(80);
    await page.screenshot({ path: `${out}/${v.name}.jpg`, type: 'jpeg', quality: 88 });
    if (process.env.TIME) r.ms = +(await page.evaluate(() => window.__viewer.time(20))).toFixed(1);
    console.log(v.name, JSON.stringify(r));
  }
} finally {
  await browser.close();
}
