// Before and after: vehicles that stand or drive in the street, and the same ones just after the player took them.
//   PORT=5183 node tools/assets/vehicles/taken.mjs <folder> [day|night] [models]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = process.argv[2];
if (!out) throw new Error('say where the pictures go');
const night = process.argv[3] === 'night';
const only = process.argv[4]?.split(',') ?? null;
setTimeout(() => (console.log('time is up'), process.exit(1)), 540_000).unref(); // a slot is ten minutes
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/WebSocket|\[vite\]/.test(m.text()) && console.log(m.type(), m.text().slice(0, 1500)));
await page.routeWebSocket(/.*/, () => {});
await page.goto(`http://127.0.0.1:${process.env.PORT || 5183}/?on=weather,streetKit,parkedCars,traffic,crash`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 240_000 });
await page.evaluate((NIGHT) => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  g.setQuality('medium');
  document.querySelector('#ui').style.display = 'none';
  g.setPreset(NIGHT ? 'night' : 'day');
  g.weather.setWeather('fair', { now: true });
}, night);
const shot = async (name) => {
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
  console.log(name);
};

await page.evaluate(async () => {
  const g = window.__game;
  window.__kinds = (await import('/src/traffic/kinds.ts')).KINDS;
  const { doorFor } = await import('/src/game/street/door.ts');
  window.__door = doorFor(g.player, null, () => g.traffic(), g.weather, null, g.parked);
});
const look = (p) =>
  page.evaluate((p) => {
    const g = window.__game;
    const [s, c] = [Math.sin(p.heading), Math.cos(p.heading)];
    const w = (x, y, z) => [p.x + c * x + s * z, p.y + y, p.z - s * x + c * z];
    const far = Math.max(1, p.long / 4.5);
    g.freeCamera(w(-2.6 * far, 1 + far, 4.4 * far), w(0, 0.75, 0));
  }, p);
const places = [[606, -400], [300, -700], [900, -300], [100, -1300], [1100, -900], [500, 100]];
const done = new Set();
const wanted = only ?? ['car_small_a', 'car_small_b', 'car_hatch_a', 'car_hatch_b', 'car_estate_a', 'car_estate_b', 'car_estate_box', 'car_saloon_a', 'car_suv_a', 'car_suv_b', 'car_van_a', 'van_delivery', 'car_taxi', 'bus_12m', 'bus_18m'];
for (const [x, z] of places) {
  if (wanted.every((m) => done.has(m))) break;
  await page.evaluate(([x, z]) => { const g = window.__game; g.freeCamera(null); g.teleport(x, z, 0); g.advance(8); }, [x, z]);
  await page.waitForTimeout(6000);
  for (const model of wanted) {
    if (done.has(model)) continue;
    if (model.startsWith('bus')) {
      // onto the way of a line; the long or the short one, as asked
      await page.evaluate(async (long) => {
        const g = window.__game;
        const { default: data } = await import('/regions/de-0211-duesseldorf/content/traffic/lines.json?import');
        const line = data.lines.filter((l) => l.mode === 'bus')[long ? 0 : 1].line;
        // some way behind the first point: a bus comes into the world where nobody stands within 45 m
        let [i, far] = [0, 0];
        for (; far < 90; i += 2) far += Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]);
        g.teleport(line[i] + 5, line[i + 1] + 5, 0);
        const dice = Math.random;
        Math.random = () => (long ? 0 : 0.99);
        const near = () => {
          const me = g.player.getPosition();
          return g.traffic().sim.vehicles.some((v) => v.service && v.kind.id === (long ? 'bus_18m' : 'bus_12m') && Math.hypot(v.x - me.x, v.z - me.z) < 45);
        };
        for (let t = 0; t < 600 && !near(); t++) g.advance(0.5);
        Math.random = dice;
        console.warn('buses', JSON.stringify(g.traffic().state().list.filter((v) => /bus/.test(v.kind)).map((v) => [v.kind, v.line, v.to, Math.round(v.x), Math.round(v.z)])));
      }, model === 'bus_18m');
      await page.waitForTimeout(300);
    }
    const at = await page.evaluate((model) => {
      const g = window.__game;
      const me = g.player.getPosition();
      const long = model === 'bus_18m' ? 14 : model === 'bus_12m' ? 11 : 4.5;
      const cars = [...g.world.dressing.carsHere()].filter((c) => c.model === model && Math.hypot(c.x - me.x, c.z - me.z) < 220).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
      if (cars[0]) {
        const c = cars[0];
        return { from: 'parked', id: c.id, x: c.x, y: c.y, z: c.z, heading: c.rotation, long };
      }
      let v = g.traffic().sim.vehicles.find((v) => v.kind.id === model && !v.kind.rail);
      if (!v && model === 'car_taxi') {
        // none about: one of the cars there becomes one
        v = g.traffic().sim.vehicles.find((v) => /^car_/.test(v.kind.id));
        if (v) Object.assign(v, { kind: window.__kinds.find((k) => k.id === model), colour: null });
      }
      return v ? { from: 'traffic', id: `traffic ${v.id}`, n: v.id, x: v.x, y: v.y, z: v.z, heading: v.heading, long } : null;
    }, model);
    if (!at) continue;
    // stand beside it; what drives stops for the picture
    const now = await page.evaluate((at) => {
      const g = window.__game;
      if (g.player.mode === 'car') {
        const was = g.player.cars()[0].id;
        g.player.exitVehicle();
        if (was.startsWith('auto-extra')) { g.player.enterCar('auto-1'); g.player.exitVehicle(); g.player.removeCar(was); }
      }
      const put = (p) => g.teleport(p.x - Math.cos(p.heading) * 2.2, p.z + Math.sin(p.heading) * 2.2, 0);
      put(at);
      g.advance(0.3);
      if (at.from === 'parked') return at;
      const v = g.traffic().sim.vehicles.find((v) => v.id === at.n);
      if (!v) return null;
      v.v = 0;
      put(v);
      return { ...at, x: v.x, y: v.y, z: v.z, heading: v.heading };
    }, at);
    if (!now) continue;
    await look(now);
    await shot(`${model}-1-street`);
    const got = await page.evaluate((at) => {
      const g = window.__game;
      if (at.from === 'traffic') {
        const v = g.traffic().sim.vehicles.find((v) => v.id === at.n);
        if (v) v.v = 0;
      }
      const got = window.__door.take({ id: at.id, from: at.from });
      const car = g.player.car;
      return got && { ...got, look: car.look, model: car.profile.model };
    }, now);
    console.log(model, JSON.stringify(got));
    if (!got) continue;
    done.add(model);
    await page.evaluate(() => window.__game.advance(1.2));
    await shot(`${model}-2-taken`);
    await page.evaluate(() => { const g = window.__game; g.freeCamera(null); g.advance(1.2); });
    await shot(`${model}-3-chase`);
  }
}
if (only?.includes('streifenwagen')) {
  // no patrol without trouble: the player's own one, dressed the same way, its blue light on
  await page.evaluate(() => {
    const g = window.__game;
    g.freeCamera(null);
    const at = g.player.getPosition();
    g.player.swapCar('streifenwagen', { x: at.x, z: at.z, heading: 0 });
    g.player.enterCar(g.player.cars()[0].id);
    g.player.car.beacon = true;
    g.advance(1);
  });
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => window.__game.advance(0.13));
    await shot(`streifenwagen-3-chase${i}`);
  }
}
console.log('not found:', wanted.filter((m) => !done.has(m)).join(', ') || 'none');
await browser.close();
