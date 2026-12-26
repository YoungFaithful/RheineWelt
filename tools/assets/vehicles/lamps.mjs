// Night pictures of lamps in use: brake, indicators, a broken headlight; a bus from inside and out; the ambulance on its job.
//   PORT=5183 node tools/assets/vehicles/lamps.mjs <folder> [kind,kind,…]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = process.argv[2];
if (!out) throw new Error('say where the pictures go');
mkdirSync(out, { recursive: true });
const wanted = (process.argv[3] ?? 'estate,streifenwagen,mini_retro,bus_12m,bus').split(',');
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
setTimeout(() => (console.log('too long, stopped'), process.exit(1)), 480_000).unref();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.routeWebSocket(/.*/, () => {});
await page.goto(`http://127.0.0.1:${process.env.PORT || 5183}/${wanted.includes('job') ? '?start=schloss&as=player&off=clock,blaulicht' : '?on=crash'}`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 240_000 });
await page.evaluate(() => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  g.setQuality('medium');
  document.querySelector('#ui').style.display = 'none';
  g.weather.setWeather('fair', { now: true });
  /** Looks at the car he sits in; [right, up, back] in metres of the car. */
  window.__look = (from, to) => {
    const p = g.player.getPosition();
    const car = g.player.car;
    const h = g.player.getHeading();
    const [s, c] = [Math.sin(h), Math.cos(h)];
    const y = car.position().y - car.rideHeight;
    const w = ([a, b, d]) => [p.x + c * a + s * d, y + b, p.z - s * a + c * d];
    g.freeCamera(w(from), w(to));
  };
});
const shot = async (name) => {
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
  console.log(name);
};
const look = (from, to) => page.evaluate(([a, b]) => window.__look(a, b), [from, to]);
const FRONT = [[-1.7, 1.1, -3.9], [0, 0.6, -1.2]];
const REAR = [[-1.5, 1.2, 4.6], [0, 0.7, 1.5]];
for (const id of wanted) {
  if (id === 'job') continue;
  await page.evaluate((id) => {
    const g = window.__game;
    const at = { x: 232, z: -895, heading: -Math.PI / 3 };
    g.setPreset('night');
    g.teleport(at.x + 14, at.z + 6);
    g.player.swapCar(id, at);
    g.player.enterCar(g.player.cars()[0].id);
    g.player.car.damage = null;
    g.advance(1.5);
  }, id);
  await page.waitForTimeout(2500); // its file arrives
  await page.evaluate(() => window.__game.advance(0.3));
  if (id.startsWith('bus')) {
    await look([9, 2.2, -9], [0, 1.4, -1]);
    await shot(`${id}-out`);
    await look([7, 1.8, 1], [0, 1.5, 0]);
    await shot(`${id}-doors`);
    await look([0, 1.9, 2], [0, 1.5, -5]);
    await shot(`${id}-in`);
    continue;
  }
  await look(...REAR);
  await shot(`${id}-1-tail`);
  await page.evaluate(() => {
    const { car } = window.__game.player;
    Object.defineProperty(car, 'braking', { configurable: true, get: () => true, set: () => {} });
    window.__game.advance(0.1);
  });
  await shot(`${id}-2-brake`);
  await page.evaluate(() => {
    const { player } = window.__game;
    Object.defineProperty(player.car, 'braking', { configurable: true, writable: true, value: false });
    player.carView.setLamp('ind_l', 1);
    window.__game.advance(0.1);
  });
  await shot(`${id}-3-indicator`);
  await look(...FRONT);
  await shot(`${id}-4-indicator-front`);
  await page.evaluate(() => {
    const { player } = window.__game;
    player.carView.setLamp('ind_l', 0);
    player.car.damage = { front: 95, rear: 0, left: 40, right: 0 };
    window.__game.advance(0.3);
  });
  await look(...FRONT);
  await shot(`${id}-5-broken`);
}
if (wanted.includes('job')) {
  // opened as for a player, by itself: `job` alone
  const ward = () => page.evaluate(() => window.__game.state().game.street.jobs.sites.find((s) => s.name.includes('Krankenhaus Benrath')) ?? null);
  await page.evaluate(() => (window.__game.setPreset('night'), window.__game.advance(0.5)));
  const there = await ward();
  if (!there) throw new Error('no hospital: ' + JSON.stringify(await page.evaluate(() => ({ jobs: window.__game.state().game.street.jobs, bounds: window.__game.world.bounds, switches: window.__game.switches() }))).slice(0, 2500));
  for (const wait of [6000, 2000]) {
    const at = await ward();
    await page.evaluate((s) => (window.__game.teleport(s.x, s.z), window.__game.advance(4)), at);
    await page.waitForTimeout(wait); // the ground there
  }
  const ran = await page.evaluate((id) => {
    const g = window.__game;
    const ok = g.game.street.jobs.test.start(id);
    g.advance(0.5);
    return { ok, mode: g.player.mode, model: g.player.car?.profile.id, beacon: g.player.car?.beacon, running: g.state().game.street.jobs.running?.kind };
  }, there.id);
  console.log('job', JSON.stringify(await ward()), JSON.stringify(ran));
  await page.waitForTimeout(2500);
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.__game.advance(0.17));
    await look(...(i === 2 ? [[-3, 2.2, 8.5], [0, 1.6, 1]] : [[-4, 1.8, -8], [0, 1.4, -1]]));
    await shot(`job-${i + 1}`);
  }
  console.log('after', JSON.stringify(await page.evaluate(() => {
    const g = window.__game;
    const { car } = g.player;
    g.game.street.jobs.test.quit();
    g.advance(1);
    return { beacon: car.beacon };
  })));
}
await browser.close();
