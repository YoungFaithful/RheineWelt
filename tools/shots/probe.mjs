// Quick look: opens the running game (pnpm dev), starts it and saves a few pictures.
// Usage: node tools/shots/probe.mjs <outDir> ['x,z,compass,pitch,distance,name[,car|drive]' ...]
// or, with a free camera at a height above the ground:  'free:x,above,z,targetX,targetAbove,targetZ,name'
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-results/probe';
const shots = process.argv.slice(3);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message, (e.stack || '').split('\n').slice(0, 6).join(' | ')));
const t0 = Date.now();
await page.goto(process.env.URL || `http://127.0.0.1:${process.env.PORT || 5174}/`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 120000 });
console.log('ready after', Date.now() - t0, 'ms');
console.log('gpu:', await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }));
await page.evaluate(() => window.__game.start(true));
await page.waitForFunction(() => window.__game.isStarted());
await page.evaluate(() => (document.querySelector('#ui').style.display = 'none'));
await page.waitForTimeout(500);
for (const s of shots) {
  if (s.startsWith('free:')) {
    const [x, y, z, tx, ty, tz, name] = s.slice(5).split(',');
    await page.evaluate(([x, y, z, tx, ty, tz]) => {
      const g = window.__game;
      const up = (px, pz) => g.world.groundAt(px, pz) ?? 0;
      if (g.player.mode === 'car') g.player.exitVehicle();
      const d = Math.hypot(tx - x, tz - z) || 1; // the player stands behind the camera, out of the picture
      g.teleport(x - ((tx - x) / d) * 6, z - ((tz - z) / d) * 6, 0);
      g.freeCamera([x, up(x, z) + y, z], [tx, up(tx, tz) + ty, tz]);
      g.advance(0.5);
    }, [x, y, z, tx, ty, tz].map(Number));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log('shot', name, JSON.stringify(await page.evaluate(() => { const r = window.__game.state().renderer; return { tris: r.triangles, calls: r.calls }; })));
    await page.evaluate(() => window.__game.freeCamera(null));
    continue;
  }
  const [x, z, compass, pitch, distance, name, how] = s.split(',');
  await page.evaluate(([x, z, compass, pitch, distance, how]) => {
    const g = window.__game;
    const inCar = g.player.mode === 'car';
    if (how === 'car' && !inCar) { g.placeCar(+x, +z, +compass); g.teleport(+x + 2.5, +z, +compass); g.advance(0.3); g.player.enterVehicle(true); }
    if (how !== 'car' && inCar) g.player.exitVehicle();
    if (how === 'drive') { g.placeCar(+x, +z, +compass); g.teleport(+x + 2.5, +z, +compass); g.advance(0.3); g.player.enterVehicle(true); g.setInput({ forward: 1 }); g.advance(4); }
    else g.teleport(+x, +z, +compass);
    g.setCamera({ compassDeg: +compass, pitch: +pitch, distance: +distance, firstPerson: +distance === 0 });
    if (how !== 'drive') g.advance(0.5);
    g.setInput(null);
  }, [x, z, compass, pitch, distance, how]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log('shot', name, JSON.stringify(await page.evaluate(() => { const s = window.__game.state(); return { pos: s.player.position, cam: s.player.camera, tris: s.renderer.triangles, calls: s.renderer.calls, frameMs: s.frameMs }; })));
}
if (process.env.TOP) {
  await page.evaluate(() => { window.__game.setFog(false); window.__game.freeCamera([500, 1050, -500], [500, 0, -500.5]); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/top.png` });
  await page.evaluate(() => { window.__game.freeCamera(null); window.__game.setFog(true); });
}
console.log(JSON.stringify(await page.evaluate(() => window.__game.state().worldStats)));
await browser.close();
