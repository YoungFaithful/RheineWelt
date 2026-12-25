// How much room is there between the driver's head and the roof? One line per kind; below 0 it sticks out.
//   PORT=5183 node tools/assets/vehicles/heads.mjs [kinds]
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
setTimeout(() => (console.log('time is up'), process.exit(1)), 540_000).unref(); // a slot is ten minutes
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.routeWebSocket(/.*/, () => {});
await page.goto(`http://127.0.0.1:${process.env.PORT || 5183}/`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 240_000 });
await page.evaluate(() => { const g = window.__game; g.start(true); g.holdTime(true); });
const kinds = process.argv[2]?.split(',') ?? (await page.evaluate(async () => {
  const { KINDS, STREET_KINDS } = await import('/src/vehicles/kinds.ts');
  return [...KINDS.values(), ...STREET_KINDS.values()].filter((k) => ['car', 'heavy'].includes(k.group)).map((k) => k.id);
}));
for (const id of kinds) {
  await page.evaluate((id) => { const g = window.__game; g.player.swapCar(id, { x: 232, z: -895, heading: 0 }); g.player.enterCar(g.player.cars()[0].id); g.advance(1); }, id);
  await page.waitForTimeout(700);
  const got = await page.evaluate(async () => {
    const g = window.__game;
    g.advance(1.5);
    const { figure, vehicle } = g.player.drawn();
    figure.updateMatrixWorld(true);
    vehicle.root.updateMatrixWorld(true);
    const inv = vehicle.root.matrixWorld.clone().invert();
    // the highest point of the skin as it is posed, in the vehicle's frame
    let top = null;
    figure.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const p = o.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i += 3) {
        const v = o.getVertexPosition(i, vehicle.root.position.clone()).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        if (!top || v.y > top.y) top = v.clone();
      }
    });
    if (!top) return null;
    let roof = null;
    const [a, b, c] = [0, 0, 0].map(() => top.clone());
    vehicle.body.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material) || o.material.name === 'glass' || !o.visible) return;
      const m = inv.clone().multiply(o.matrixWorld);
      const p = o.geometry.getAttribute('position');
      const n = o.geometry.index?.count ?? p.count;
      const at = (i) => (o.geometry.index ? o.geometry.index.getX(i) : i);
      for (let i = 0; i < n; i += 3) {
        a.fromBufferAttribute(p, at(i)).applyMatrix4(m); b.fromBufferAttribute(p, at(i + 1)).applyMatrix4(m); c.fromBufferAttribute(p, at(i + 2)).applyMatrix4(m);
        const d = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((top.x - a.x) * (c.z - a.z) - (c.x - a.x) * (top.z - a.z)) / d;
        const w = ((b.x - a.x) * (top.z - a.z) - (top.x - a.x) * (b.z - a.z)) / d;
        if (u < 0 || w < 0 || u + w > 1) continue;
        const y = a.y + u * (b.y - a.y) + w * (c.y - a.y);
        if (roof === null || y > roof) roof = y;
      }
    });
    return { head: +top.y.toFixed(3), at: [+top.x.toFixed(2), +top.z.toFixed(2)], roof: roof && +roof.toFixed(3), room: roof && +(roof - top.y).toFixed(3) };
  });
  console.log(id, JSON.stringify(got));
}
await browser.close();
