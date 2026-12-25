// node shots.mjs <outDir> [name ...]   (needs `pnpm dev` running)
// Headless on purpose: no window opens and the mouse is never touched.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const [out, ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const views = JSON.parse(readFileSync(new URL('./views.json', import.meta.url), 'utf8')).filter((v) => !only.length || only.some((o) => v.name.startsWith(o)));
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 900)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto('http://127.0.0.1:5231/');
  await page.waitForFunction(() => window.__viewer, null, { timeout: 240000 });
  for (const v of views) {
    if (v.size) await page.setViewportSize({ width: v.size[0], height: v.size[1] });
    const r = await page.evaluate((x) => window.__viewer.set(x), v);
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${out}/${v.name}.jpg`, type: 'jpeg', quality: 86 });
    console.log(v.name, JSON.stringify(r));
    if (v.size) await page.setViewportSize({ width: 1600, height: 900 });
  }
} finally {
  await browser.close();
}
