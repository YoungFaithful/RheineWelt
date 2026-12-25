// The smallest look at the vehicles in one page: are they there, are they coloured, and how many shader programs do they need?
//   PORT=5183 node tools/assets/vehicles/smoke.mjs <folder>
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = process.argv[2];
if (!out) throw new Error('say where the pictures go');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/WebSocket|\[vite\]/.test(m.text()) && console.log(m.type(), m.text().slice(0, 1500)));
await page.routeWebSocket(/.*/, () => {});
// counts the programs made and says which kind each is
await page.addInitScript(() => {
  window.__programs = [];
  const link = WebGL2RenderingContext.prototype.linkProgram;
  WebGL2RenderingContext.prototype.linkProgram = function (p) {
    const text = (this.getAttachedShaders(p) ?? []).map((s) => this.getShaderSource(s) ?? '').join('\n');
    const kind = text.includes('uFlake') ? 'paint' : text.includes('float cover') ? 'glass' : text.includes('float rib') ? 'lamps' : text.includes('vPaint') ? 'parked car' : text.includes('carStreet') ? 'metal or parked glass' : 'other';
    const many = /#define USE_INSTANCING\b/.test(text) ? ' many' : ' single';
    const coat = kind === 'paint' ? (/#define USE_CLEARCOAT\b/.test(text) ? ' coat' : ' plain') : '';
    window.__programs.push(`${kind}${many}${coat}`);
    if (kind === 'paint') (window.__paint ??= []).push({ name: `${kind}${many}${coat}`, text });
    return link.call(this, p);
  };
});
const count = async (when) => {
  const list = await page.evaluate(() => window.__programs);
  const sum = {};
  for (const k of list) sum[k] = (sum[k] ?? 0) + 1;
  console.log(when, 'programs made so far:', list.length, JSON.stringify(sum));
};
await page.goto(`http://127.0.0.1:${process.env.PORT || 5183}/?on=weather,streetKit,parkedCars,traffic,crash`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 240_000 });
await page.evaluate(() => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  g.setQuality('medium');
  document.querySelector('#ui').style.display = 'none';
  g.setPreset('day');
  g.weather.setWeather('fair', { now: true });
});
const shot = async (name) => {
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
  console.log(name);
};
const beside = (id, rear = false) =>
  page.evaluate(({ id, rear }) => {
    const g = window.__game;
    const at = { x: 232, z: -895, heading: -Math.PI / 3 };
    g.teleport(at.x + 14, at.z + 6);
    g.player.swapCar(id, at);
    // by night somebody sits in it: only then its lamps are on
    if (window.__blue) g.player.enterCar(g.player.cars()[0].id);
    g.advance(1.2);
    const p = g.state().player.car;
    const ground = p.ground ?? p.y - 0.5;
    const [s, c] = [Math.sin(at.heading), Math.cos(at.heading)];
    const w = (x, y, z) => [p.x + c * x + s * z, ground + y, p.z - s * x + c * z];
    // long ones from further off
    const far = Math.max(1, (g.player.car.profile.frame?.half.z ?? 2.2) / 2.2);
    const k = far > 1.2 ? far * 1.5 : 1;
    if (rear) g.freeCamera(w(-2.4 * k, 1.4 * far, 3.7 * k), w(0.1, 0.65 * far * far, 0.3));
    else g.freeCamera(w(-2 * k, 1.2 * far, -3.3 * k), w(0.1, 0.6 * far * far, -0.35));
  }, { id, rear });
const only = process.argv[3]?.split(',') ?? [];
if (only.length) {
  // named ones instead: kinds the player drives, `car_…` of the traffic, bus_12m, bus_18m, patrol
  const AT = { x: 232, z: -895, heading: -Math.PI / 3 };
  for (const name of only) {
    // `kind@night`, `kind@rain`, `kind@dent50` (points of damage in front), `bus_12m@62` (metres from the eye)
    const [id, how = ''] = name.split('@');
    const dent = Number(how.match(/^dent(\d+)$/)?.[1] ?? 0);
    const away = Number(how) || 0;
    await page.evaluate((how) => {
      window.__game.setPreset(how === 'night' ? 'night' : 'day');
      window.__blue = how === 'night';
      window.__game.weather.setWeather(how === 'rain' ? 'rain' : 'fair', { now: true });
    }, how);
    if (!/^(car_|van_|bus_|patrol)/.test(id)) {
      await beside(id);
      await page.evaluate((dent) => {
        const g = window.__game;
        g.player.car.beacon = window.__blue;
        g.player.car.damage = dent ? { front: dent, rear: 0, left: 0, right: 0 } : null;
        g.advance(0.2); // damage is shown when the game goes on
      }, dent);
      await shot(name);
      if (how && how !== 'night') continue;
      await beside(id, true); await page.evaluate(() => { const g = window.__game; g.player.car.beacon = window.__blue; g.advance(0.3); });
      await shot(`${name}-rear`);
      await count(`after ${id}`);
      continue;
    }
    await page.evaluate(async ({ id, AT, away, night }) => {
      const g = window.__game;
      g.player.swapCar('bicycle', { x: AT.x + 30, z: AT.z + 8, heading: 0 });
      let scene = g.player.drawn().vehicle.root;
      while (scene.parent) scene = scene.parent;
      const y = g.world.standAt(AT.x, AT.z) ?? 0;
      const at = { x: AT.x, y, z: AT.z, heading: AT.heading, pitch: 0, steer: 0.3, rolled: 0, braking: false, turning: 0, hidden: false, v: 0, body: () => ({}) };
      const { sim } = g.traffic();
      sim.vehicles.length = 0;
      window.__alone?.removeFromParent();
      let long = 0;
      if (id.startsWith('bus_')) {
        const { StockView } = await import('/src/traffic/stock/view.ts');
        const { part, LENGTH } = await import('/src/traffic/stock/parts.ts');
        const [s, c] = [Math.sin(AT.heading), Math.cos(AT.heading)];
        const parts = id.startsWith('bus_12m') ? [part('bus')] : [part('bus_front'), part('bus_rear')];
        let back = -LENGTH[parts[0].id] / 2;
        for (const p of parts) {
          const m = back + LENGTH[p.id] / 2;
          Object.assign(p, { x: AT.x + s * m, y, z: AT.z + c * m, heading: AT.heading });
          back += LENGTH[p.id];
        }
        const view = new StockView(scene);
        window.__alone = view.group;
        view.frustum.intersectsSphere = () => true;
        const all = { updateMatrixWorld() {}, matrixWorld: scene.matrix.clone().setPosition(AT.x, y + (id.endsWith('_far') ? 500 : away), AT.z), projectionMatrix: scene.matrix, matrixWorldInverse: scene.matrix };
        for (let i = 0; i < 100; i++) view.update([{ parts, braking: false, display: '730 BENRATH S' }], all, night); // the full shape is built in portions
        long = LENGTH[parts[0].id];
      } else if (id === 'patrol') {
        const { PoliceView } = await import('/src/game/blaulicht/view.ts');
        const { Models } = await import('/src/core/models.ts');
        const models = new Models();
        await models.load();
        const car = PoliceView.prototype.car.call({ models }, false);
        car.root.position.set(AT.x, y, AT.z);
        car.root.rotation.y = AT.heading;
        scene.add(car.root);
        window.__alone = car.root;
        for (let i = 0; i < 40; i++) {
          car.update({ ...at, kind: 'car', blue: true, id: 1 }, 0.1, i * 0.1);
          await new Promise((r) => setTimeout(r, 100));
        }
      } else {
        const { KINDS } = await import('/src/traffic/kinds.ts');
        const kind = KINDS.find((k) => k.id === id);
        sim.vehicles.push({ ...at, kind, colour: kind.colours?.[9] ?? null });
      }
      const [s, c] = [Math.sin(AT.heading), Math.cos(AT.heading)];
      const w = (x, up, z) => [AT.x + c * x + s * z, y + up, AT.z - s * x + c * z];
      // the shape drawn at this distance, but seen from near by to compare the two shapes
      if (away) g.freeCamera(w(9, 2.2, -long / 2 - 11), w(0, 1.4, 0));
      else if (id.endsWith('_far')) g.freeCamera(w(14, 2.4, -long / 2 - 16), w(0, 1.3, 0));
      else if (long) g.freeCamera(w(4.6, 1.75, -long / 2 - 3.8), w(0, 1.3, -long / 2 + 2.6));
      else g.freeCamera(w(-2, 1.2, -3.3), w(0.1, 0.6, -0.35));
    }, { id, AT, away, night: how === 'night' });
    await shot(name);
    await count(`after ${id}`);
  }
  // paint made more than once: which lines differ?
  const twice = await page.evaluate(() => {
    const by = {};
    for (const p of window.__paint ?? []) (by[p.name] ??= []).push(p.text.split('\n'));
    return Object.entries(by).filter(([, l]) => l.length > 1).map(([name, [a, b]]) => ({ name, first: a.filter((x) => !b.includes(x)).slice(0, 25), second: b.filter((x) => !a.includes(x)).slice(0, 25) }));
  });
  console.log('made twice', JSON.stringify(twice, null, 1));
  await browser.close();
  process.exit(0);
}
await beside('estate');
await shot('estate-medium');
await beside('suv_turbo');
await shot('suv_turbo-medium');
await page.evaluate(() => {
  const g = window.__game;
  g.freeCamera(null);
  g.teleport(606, -400, 180);
  g.advance(12);
  const y = g.world.standAt(606, -400) ?? 0;
  g.freeCamera([606, y + 3.2, -398], [606, y + 0.4, -374]);
});
await shot('street-medium');
await count('medium');
await page.evaluate(() => window.__game.setQuality('low'));
await shot('street-low');
await count('after switching to low');
await page.evaluate(() => window.__game.setQuality('medium'));
await shot('street-medium-again');
await count('after switching back');
await browser.close();
