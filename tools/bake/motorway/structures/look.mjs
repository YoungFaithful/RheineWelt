// Pictures of structures by free camera, and the car under a tunnel's lid: set back with R and laid on its roof it must stay in the tunnel.
//   on the rig: … -- node tools/bake/motorway/structures/look.mjs <out> '[["name",[x,y,z],[x,y,z],"day"|"night"]]' '[[x,z,compass degrees,height of the road]]'
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out, shots, under] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GL Driver|GPU stall/.test(m.text()) && console.log('console', m.text().slice(0, 240)));
  await page.goto(`${process.env.BASE_URL || `http://127.0.0.1:${process.env.PORT}`}/?as=player&off=traffic,walkers,cyclists,blaulicht,rails,weather,clock,street,mapFog,xmas`);
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000, polling: 300 });
  await page.evaluate(() => { const g = window.__game; g.start(true); g.holdTime(true); });
  const settle = (x, z, deg) => page.evaluate(async ([x, z, deg]) => {
    const g = window.__game;
    g.teleport(x, z, deg);
    for (let i = 0; i < 300; i++) { g.advance(0.05); const s = g.world.stream.stats(); if (i > 5 && !s.coming && !s.missing) break; await new Promise((r) => setTimeout(r, 200)); }
  }, [x, z, deg]);
  for (const [name, eye, aim, hour = 'day'] of JSON.parse(shots || '[]')) {
    await page.evaluate((h) => window.__game.setPreset(h), hour);
    await settle(eye[0], eye[2], 0);
    const r = await page.evaluate(async ([eye, aim]) => {
      const g = window.__game;
      document.querySelector('#ui').style.display = 'none';
      g.freeCamera(eye, aim);
      for (let i = 0; i < 20; i++) { g.advance(0.05); await new Promise((r) => setTimeout(r, 60)); }
      return g.state().renderer;
    }, [eye, aim]);
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 86 });
    await page.evaluate(() => window.__game.freeCamera(null));
    console.log('picture', name, JSON.stringify({ calls: r.calls, triangles: r.triangles }));
  }
  for (const [x, z, deg, y] of JSON.parse(under || '[]')) {
    await settle(x, z, deg);
    console.log('under the lid', JSON.stringify(await page.evaluate(([x, z, deg, y]) => {
      const g = window.__game, p = g.player, at = () => +(p.car.position().y - y).toFixed(2);
      const id = g.cheats.spawn('gt_track', { x, z, compassDeg: deg });
      if (!id) return 'no car';
      p.takeCar(id.vehicle); p.enterVehicle(true); g.advance(1);
      const r = { spawned: at() };
      p.car.placeUpright(x, z, p.car.heading(), y); g.advance(2); // as if it had driven in
      r.inside = at();
      p.car.recover(); g.advance(2); r.afterR = at();
      p.car.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true); g.advance(4); r.afterRoof = at();
      p.exitVehicle(); g.advance(1); r.onFoot = +(g.state().player.position?.y ?? g.state().player.y ?? NaN) - y;
      return r;
    }, [x, z, deg, y])));
  }
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10_000))]);
}
process.exit(0);
