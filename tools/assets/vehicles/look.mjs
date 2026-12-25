// Pictures of every vehicle the player can drive, of the traffic, and of parked cars: three-quarter view from the
// front, about 5 m away. Hidden browser; needs a running server of this copy.
//   PORT=5183 node tools/assets/vehicles/look.mjs <folder> [day|dusk|night] [weather] [kind,kind,…|traffic|parked] [front|rear|side|inside,…]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out, preset = 'day', weather = 'fair', only = 'all', views = 'front'] = process.argv.slice(2);
if (!out) throw new Error('say where the pictures go');
mkdirSync(out, { recursive: true });
const want = (n) => only === 'all' || only.split(',').includes(n);
const QUALITY = process.env.QUALITY || 'medium';

const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/WebSocket|\[vite\]/.test(m.text()) && console.log(m.type(), m.text().slice(0, 1200)));
await page.routeWebSocket(/.*/, () => {});
// VARY="SKY_GLOW=2,COAT_F0=0.15": the paint with other constants, to choose them by eye
if (process.env.VARY) await page.route('**/src/vehicles/paint.ts*', async (route) => {
  const r = await route.fetch();
  let text = await r.text();
  for (const [k, v] of process.env.VARY.split(',').map((q) => q.split('='))) text = text.replace(new RegExp(`const ${k} = [\\d.]+`), `const ${k} = ${v}`);
  await route.fulfill({ response: r, body: text });
});
const lit = want('traffic') || want('parked') || want('mix');
await page.goto(`http://127.0.0.1:${process.env.PORT || 5174}/?on=weather${lit ? ',streetKit,parkedCars,traffic' : ''}`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 240_000 });
await page.evaluate(({ q, preset, weather }) => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  g.setQuality(q);
  document.querySelector('#ui').style.display = 'none';
  g.setPreset(preset);
  g.weather.setWeather(weather, { now: true });
}, { q: QUALITY, preset, weather });
await page.waitForTimeout(3000);

const AT = { x: 232, z: -895, heading: (-60 * Math.PI) / 180 };
const shot = async (name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
  console.log(name);
};
/** The eye beside the car, in its own frame: x to the right, z to the back. */
const eye = (at, half, view) =>
  page.evaluate(({ at, half, view }) => {
    const g = window.__game;
    const long = half.z > 3.2;
    const [ex, ey, ez, lx, ly, lz] = {
      front: long ? [-half.x - 4.2, 2.1, -half.z - 4.2, 0, 1.2, -half.z + 2.6] : [-half.x - 2.2, 1.55, -half.z - 2.7, 0, 0.62, -0.2],
      rear: long ? [half.x + 4.2, 2.1, half.z + 4.2, 0, 1.2, half.z - 2.6] : [half.x + 2.2, 1.6, half.z + 2.7, 0, 0.7, 0.2],
      side: long ? [-half.x - 9, 1.7, 0, 0, 1.4, 0] : [-half.x - 4.4, 1.2, 0, 0, 0.7, 0],
      hero: long ? [half.x + 3.4, 1.7, -half.z - 3.6, 0, 1.25, -half.z + 2.2] : [-half.x - 1.15, 1.2, -half.z - 1.15, 0.1, 0.6, -0.35],
      heroRear: long ? [half.x + 3.4, 1.8, half.z + 3.6, 0, 1.25, half.z - 2.2] : [half.x + 1.15, 1.25, half.z + 1.15, -0.1, 0.62, 0.35],
      near: [-half.x - 1.1, 1.25, -half.z - 0.4, 0, 0.75, -half.z * 0.45],
    }[view];
    const [s, c] = [Math.sin(at.heading), Math.cos(at.heading)];
    const w = (x, y, z) => [at.x + c * x + s * z, at.y + y, at.z - s * x + c * z];
    g.freeCamera(w(ex, ey, ez), w(lx, ly, lz));
  }, { at, half, view });

const kinds = await page.evaluate(async () => {
  const { KINDS } = await import('/src/vehicles/kinds.ts');
  return [...KINDS.values()].filter((k) => ['car', 'heavy', 'motorbike', 'cycle'].includes(k.group)).map((k) => ({ id: k.id, half: k.profile.frame?.half ?? { x: 0.9, y: 0.4, z: 2.2 } }));
});
await page.evaluate(({ x, z }) => window.__game.teleport(x + 14, z + 6), AT);
const walk = views.split(',');
for (const k of kinds) {
  if (!want(k.id) && !(only === 'all')) continue;
  const at = await page.evaluate(({ id, AT, lamps }) => {
    const g = window.__game;
    g.player.swapCar(id, AT);
    g.advance(1.2);
    const v = g.player.drawn().vehicle;
    if (lamps) for (const n of ['head', 'tail']) v.setLamp(n, 1);
    const c = g.state().player.car;
    return { x: c.x, y: c.ground ?? c.y - 0.5, z: c.z, heading: c.heading };
  }, { id: k.id, AT, lamps: preset !== 'day' });
  await page.waitForTimeout(500); // its file arrives
  await page.evaluate(() => window.__game.advance(0.1));
  for (const v of walk) {
    if (v === 'inside') {
      // from the driver's head
      await page.evaluate(({ id, at }) => {
        const g = window.__game;
        const { seat } = g.player.car.profile;
        const up = id === 'bus' ? 1.72 : seat.y + 0.68;
        const [s, c] = [Math.sin(at.heading), Math.cos(at.heading)];
        const w = (x, y, z) => [at.x + c * x + s * z, at.y + y, at.z - s * x + c * z];
        g.freeCamera(w(seat.x, up, seat.z + 0.1), w(seat.x + 0.25, up - 0.35, seat.z - 1.2));
      }, { id: k.id, at });
      await shot(`${k.id}-inside`);
      continue;
    }
    await eye(at, k.half, v);
    await shot(v === 'front' ? k.id : `${k.id}-${v}`);
  }
}

if (want('traffic')) {
  // one of every kind of the traffic, alone on the same spot
  const list = await page.evaluate(async () => {
    const { KINDS, BUS } = await import('/src/traffic/kinds.ts');
    return [...KINDS, BUS].map((k) => ({ id: k.id, half: { x: k.width / 2, y: 0.4, z: k.length / 2 } }));
  });
  for (const k of list) {
    const at = await page.evaluate(async ({ id, AT }) => {
      const g = window.__game;
      const { KINDS, BUS } = await import('/src/traffic/kinds.ts');
      const kind = [...KINDS, BUS].find((q) => q.id === id);
      if (g.state().player.car.x > 200) g.player.swapCar('bicycle', { x: AT.x + 30, z: AT.z + 8, heading: 0 });
      const y = g.world.standAt(AT.x, AT.z) ?? 0;
      const v = { kind, x: AT.x, y, z: AT.z, heading: AT.heading, pitch: 0, steer: 0.3, rolled: 0, braking: false, turning: 0, hidden: false, colour: kind.colours?.[2] ?? null, v: 0, body: () => ({}) };
      const { sim } = g.traffic();
      sim.vehicles.length = 0;
      sim.vehicles.push(v);
      return { x: v.x, y, z: v.z, heading: v.heading };
    }, { id: k.id, AT });
    for (const v of walk) if (v !== 'inside') {
      await eye(at, k.half, v);
      await shot(`traffic-${k.id}${v === 'front' ? '' : `-${v}`}`);
    }
  }
  // and a street as it comes
  const road = await page.evaluate(() => {
    const g = window.__game;
    g.freeCamera(null);
    g.traffic().sim.vehicles.length = 0;
    g.teleport(664, -905, 40);
    g.advance(12);
    const p = g.player.getPosition();
    const v = g.traffic().sim.vehicles.map((q) => ({ x: q.x, y: q.y, z: q.z, heading: q.heading, d: Math.hypot(q.x - p.x, q.z - p.z), half: { x: q.kind.width / 2, y: 0, z: q.kind.length / 2 } })).sort((a, b) => a.d - b.d);
    return v.slice(0, 2);
  });
  for (const [i, v] of road.entries()) {
    await page.waitForTimeout(1200);
    await eye(v, v.half, 'front');
    await shot(`street-${i + 1}`);
  }
}
if (want('parked')) {
  const cars = await page.evaluate(() => {
    const g = window.__game;
    g.freeCamera(null);
    g.teleport(606, -400, 0);
    g.advance(0.5);
    const p = g.player.getPosition();
    return g.parked.near(p.x, p.z, 90).slice(0, 12).filter((_, i) => i % 3 === 0).map(({ x, y, z, heading }) => ({ x, y, z, heading }));
  });
  for (const [i, c] of cars.entries()) {
    await eye(c, { x: 0.9, y: 0.4, z: 2.1 }, 'front');
    await page.waitForTimeout(900);
    await shot(`parked-${i + 1}`);
  }
}
if (want('mix')) {
  // whole streets, to see the mix of colours: a row of parked cars, both ways, and one further on
  for (const [i, { x, z, deg, up, on }] of [{ x: 606, z: -400, deg: 0, up: 3.2, on: 26 }, { x: 606, z: -400, deg: 180, up: 3.2, on: 26 }, { x: 606, z: -330, deg: 0, up: 5, on: 40 }].entries()) {
    await page.evaluate(({ x, z, deg, up, on }) => {
      const g = window.__game;
      g.freeCamera(null);
      g.teleport(x, z, deg);
      g.advance(10);
      const y = g.world.standAt(x, z) ?? 0;
      const a = (deg * Math.PI) / 180;
      g.freeCamera([x + Math.sin(a) * 2, y + up, z - Math.cos(a) * 2], [x + Math.sin(a) * on, y + 0.4, z - Math.cos(a) * on]);
    }, { x, z, deg, up, on });
    await page.waitForTimeout(2500);
    await shot(`mix-${i + 1}`);
  }
}
console.log('quality', await page.evaluate(() => window.__game.look().quality));
await browser.close();
