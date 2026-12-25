// Loads the running game in a HIDDEN browser on this machine's graphics card and prints
// the result of an expression evaluated in the page (window.__game is the debug hook).
// Usage: node tools/shots/eval.mjs "<expression>" [width height deviceScaleFactor]
import { chromium } from '@playwright/test';
const [expr = 'window.__game.look()', w = '1440', h = '810', dpr = '1'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message, (e.stack || '').split('\n').slice(0, 5).join(' | ')));
await page.routeWebSocket(/.*/, () => {});
await page.goto(process.env.URL || `http://127.0.0.1:${process.env.PORT || 5174}/`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 60000 });
console.log('gpu:', await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }));
await page.waitForTimeout(600);
console.log(JSON.stringify(await page.evaluate(`(async () => (${expr}))()`), null, 1));
if (process.env.SHOT) { await page.waitForTimeout(400); await page.screenshot({ path: process.env.SHOT }); } // SHOT=<file>: also save a picture
await browser.close();
