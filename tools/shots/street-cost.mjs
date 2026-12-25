// What the street furniture and the parked cars cost: triangles, draw calls and picture time at three
// places, with and without them, in ONE run (switched back and forth, so a busy machine hits both alike).
// Hidden browser, Retina size. Usage: PORT=5188 node tools/shots/street-cost.mjs [quality, default medium]
import { chromium } from '@playwright/test';

const quality = process.argv[2] ?? 'medium';
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1512, height: 895 }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.routeWebSocket(/.*/, () => {});
await page.goto(process.env.URL || `http://127.0.0.1:${process.env.PORT || 5174}/`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 120000 });
console.log('gpu:', await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }));
await page.evaluate((q) => { const g = window.__game; g.start(true); g.holdTime(true); g.setQuality(q); document.querySelector('#ui').style.display = 'none'; }, quality);
await page.waitForTimeout(2500);
const PLACES = [['residential street', 606, -400, 0], ['residential street', 606, -400, 180], ['avenue', 358, -800, 180], ['crossing', 515, -700, 90], ['crossing', 515, -700, 270]];
for (const [name, x, z, deg] of PLACES) {
  const r = await page.evaluate(([x, z, deg]) => {
    const g = window.__game;
    g.teleport(x, z, deg);
    g.setCamera({ compassDeg: deg, pitch: 0.1 });
    g.advance(0.5);
    const group = g.world.dressing?.group ?? g.world.props.group;
    g.benchRender(60); // warm-up: lists filled, shaders ready
    const sum = { on: [], off: [] };
    const info = {};
    for (let round = 0; round < 6; round++) {
      for (const on of round % 2 ? [true, false] : [false, true]) {
        group.visible = on;
        const ms = g.benchRender(40);
        sum[on ? 'on' : 'off'].push(ms);
        let [t, c] = [0, 0];
        for (let i = 0; i < 12; i++) { g.benchRender(1); const s = g.state().renderer; t += s.triangles; c += s.calls; }
        info[on ? 'on' : 'off'] = { triangles: Math.round(t / 12), calls: Math.round(c / 12) };
      }
    }
    group.visible = true;
    const mid = (a) => a.sort((p, q) => p - q)[Math.floor(a.length / 2)];
    return { on: { ms: mid(sum.on).toFixed(2), ...info.on }, off: { ms: mid(sum.off).toFixed(2), ...info.off } };
  }, [x, z, deg]);
  console.log(`${name} ${x},${z} looking ${deg}: without ${JSON.stringify(r.off)}  with ${JSON.stringify(r.on)}  adds ${r.on.triangles - r.off.triangles} triangles, ${r.on.calls - r.off.calls} calls, ${(r.on.ms - r.off.ms).toFixed(2)} ms`);
}
console.log(JSON.stringify(await page.evaluate(() => window.__game.look())));
await browser.close();
