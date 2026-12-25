// Pictures of the long vehicles (src/traffic/haulage.ts) as the traffic draws them, each as a row in its colours.
//   PORT=5183 node tools/assets/vehicles/haulage.mjs <folder> tractor+trailer_curtain,…
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out, list] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/WebSocket|\[vite\]/.test(m.text()) && console.log(m.type(), m.text().slice(0, 900)));
await page.routeWebSocket(/.*/, () => {});
await page.goto(`http://127.0.0.1:${process.env.PORT || 5183}/?on=weather,streetKit,traffic`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 240_000 });
await page.evaluate(() => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  g.setQuality('medium');
  document.querySelector('#ui').style.display = 'none';
  g.setPreset('day');
  g.weather.setWeather('fair', { now: true });
  g.teleport(246, -889);
  g.traffic().sim.vehicles.length = 0;
});
for (const rig of list.split(',')) {
  for (const how of ['near', 'rear', 'side', 'far']) {
    await page.evaluate(async ({ rig, how }) => {
      const g = window.__game;
      const { TrafficView } = await import('/src/traffic/view.ts');
      const { HAULAGE, hangOn } = await import('/src/traffic/haulage.ts');
      let scene = g.player.drawn().vehicle.root;
      while (scene.parent) scene = scene.parent;
      window.__rigs?.group.removeFromParent();
      const view = (window.__rigs = new TrafficView(scene, 40));
      const units = rig.split('+').map((id) => HAULAGE.find((u) => u.id === id));
      await view.load(null, units);
      const AT = { x: 232, z: -895 };
      const h = 2.3;
      // on a grey floor above the town: there the sun shines on them and nothing stands in the way
      const y = (g.world.standAt(AT.x, AT.z) ?? 0) + 60;
      const { MAT, Sketch } = await import('/src/vehicles/sketch.ts');
      if (!window.__floor) scene.add((window.__floor = new Sketch().box(MAT.interior, [160, 1, 160], [AT.x, y - 0.5, AT.z]).build('floor')));
      const w = (x, up, z) => [AT.x + Math.cos(h) * x + Math.sin(h) * z, y + up, AT.z - Math.sin(h) * x + Math.cos(h) * z];
      const all = [];
      const colours = (units[0].colours ?? [null]).slice(-4);
      colours.forEach((colour, i) => {
        const [x, , z] = w((i - (colours.length - 1) / 2) * 5, 0, i * 1.5);
        let pose = { x, z, heading: h };
        units.forEach((kind, k) => {
          // the first one is bent at the coupling, brakes and turns
          if (k) pose = { ...hangOn(pose, units[k - 1], kind, h + (i ? 0 : 0.35)), heading: h + (i ? 0 : 0.35) };
          all.push({ id: i * 9 + k, kind, colour, y, pitch: 0, steer: i ? 0 : -0.3, rolled: 0, braking: i === 0, turning: i ? 0 : 1, hidden: false, ...pose });
        });
      });
      // the simple shape is chosen by the distance: ask for it as from far off, and look from near
      const eye = { updateMatrixWorld() {}, position: { x: AT.x + (how === 'far' ? 500 : 0), y, z: AT.z }, projectionMatrix: scene.matrix, matrixWorldInverse: scene.matrix };
      view.frustum.intersectsSphere = () => true;
      view.lamps.add = () => {};
      view.update(all, eye, 0.1);
      if (how === 'side') g.freeCamera(w(-17, 13, 9), w(0, 1, 7));
      else if (how === 'rear') g.freeCamera(w(-11, 3.4, 25), w(-1, 1.6, 8));
      else g.freeCamera(w(-15, 2.4, -7.5), w(-3, 1.7, 1.5));
    }, { rig, how });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${rig}-${how}.jpg`, type: 'jpeg', quality: 88 });
    console.log(rig, how);
  }
}
await browser.close();
