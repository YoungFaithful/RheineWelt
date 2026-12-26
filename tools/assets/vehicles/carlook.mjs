// The same six cars in one street by day, at dusk and in rain, and what a picture costs: for before and after a change of the paint.
//   PORT=5183 node tools/assets/vehicles/carlook.mjs <folder> <name> [switches to leave off, by commas] [look|cost|tram]
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out, name, off = '', what = 'look'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/WebSocket|\[vite\]/.test(m.text()) && console.log(m.type(), m.text().slice(0, 1200)));
await page.routeWebSocket(/.*/, () => {});
const parts = ['weather', 'streetKit', 'parkedCars', 'traffic', 'crash', 'carShade', 'carReflection', 'carGlass', 'trafficCoat', 'carDirt', 'carRims', 'carInteriors', 'airModels', 'insideViews', 'airCockpits', 'tramLook', 'rails'].filter((s) => !off.split(',').includes(s));
await page.goto(`http://127.0.0.1:${process.env.PORT || 5183}/?on=${parts.join()}`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 400_000 });
const AT = { x: 606, z: -392, heading: Math.PI };
// CARS=<ids> and VIEWS=front,rear,in,seat,eye and TIMES=day,dusk,rain,night pick others
const CARS = process.env.CARS?.split(',') ?? ['estate', 'suv_turbo', 'hatch_2000', 'saloon_80s', 'car_saloon_a', 'car_hatch_b'];
await page.evaluate((AT) => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  document.querySelector('#ui').style.display = 'none';
  g.teleport(AT.x + 4, AT.z);
}, AT);
const set = (preset, weather, quality) => page.evaluate(([preset, weather, quality]) => {
  const g = window.__game;
  g.setQuality(quality);
  g.setPreset(preset);
  g.weather.setWeather(weather, { now: true });
}, [preset, weather, quality]);
const place = (id, view) => page.evaluate(({ id, AT, view }) => {
  const g = window.__game;
  g.freeCamera(null);
  if (g.player.driven?.()?.profile.id !== id) {
    g.teleport(AT.x + 3, AT.z);
    g.player.swapCar(id, AT);
    g.player.enterCar(g.player.cars()[0].id);
  }
  // the traffic in the row behind it: the pieces of one street, always the same
  const { sim } = g.traffic();
  sim.vehicles.length = 0;
  g.advance(1);
  const p = g.state().player.car;
  const y = p.ground ?? p.y - 0.5;
  const [s, c] = [Math.sin(AT.heading), Math.cos(AT.heading)];
  const w = (x, up, z) => [p.x + c * x + s * z, y + up, p.z - s * x + c * z];
  const { seat } = g.player.driven().profile;
  const far = { bus: 2.6, helicopter: 1.9 }[id] ?? 1;
  if (view === 'front') g.freeCamera(w(2.9 * far, 1.25 * far ** 0.5, -4.3 * far), w(-0.1, 0.55 * far, -0.1));
  else if (view === 'rear') g.freeCamera(w(3.1 * far, 1.35 * far ** 0.5, 4.3 * far), w(-0.1, 0.55 * far, 0.1));
  // beside the driver's window; over the shoulder of whoever sits there
  else if (view === 'in') g.freeCamera(w(-seat.x + 1.35, seat.y + 1.12, seat.z - 0.75), w(seat.x + 0.3, seat.y + 0.55, seat.z - 0.1));
  // the game's own view from the driver's seat (src/player/inside/)
  else if (view === 'eye') {
    g.player.setView('seat');
    g.advance(0.5);
  }
  else if (view === 'seat') g.freeCamera(w(0.02, seat.y + 1.02, seat.z + 0.42), w(seat.x * 0.35, seat.y + 0.52, seat.z - 0.9));
  else g.freeCamera(w(3.6, 0.75, 1.6), w(0, 0.6, 0));
}, { id, AT, view });
if (what === 'tram') {
  // the first trams that come by near the start of the line, by day and at dusk
  // env STOCK=low,new,old: one picture set for each kind of tram
  const ends = [[900, -860], [290, -1010], [20, -1100]];
  for (const stock of (process.env.STOCK ?? 'low,new,old').split(',')) for (const [x, z] of ends) {
    const found = await page.evaluate(([x, z, stock]) => {
      const g = window.__game;
      g.freeCamera(null);
      g.teleport(x, z);
      for (let k = 0; k < 150; k++) {
        g.advance(3);
        const near = g.traffic().trains().flatMap((t) => t.parts.filter((p) => p.shown && p.id.startsWith(`${stock}_`))).filter((p) => Math.hypot(p.x - x, p.z - z) < 350);
        if (near.length) return { id: near[0].id, x: near[0].x, z: near[0].z };
      }
      return null;
    }, [x, z, stock]);
    console.log('tram', stock, x, z, JSON.stringify(found));
    if (!found) continue;
    for (const [time, preset] of [['day', 'day'], ['dusk', 'dusk'], ['night', 'night']]) {
      await set(preset, 'fair', 'high');
      for (const [view, side, ahead] of [['front', 7, 9], ['side', 9, -6]]) {
        await page.evaluate(([side, ahead, stock]) => {
          const g = window.__game;
          const me = g.state().player;
          const p = g.traffic().trains().flatMap((t) => t.parts.filter((q) => q.shown && q.id.startsWith(`${stock}_`))).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
          const [s, c] = [Math.sin(p.heading), Math.cos(p.heading)];
          const w = (x, z) => [p.x + c * x + s * z, p.z - s * x + c * z];
          const [ex, ez] = w(side, -ahead);
          const [lx, lz] = w(0, 0);
          g.freeCamera([ex, p.y + 2.2, ez], [lx, p.y + 1.7, lz]);
        }, [side, ahead, stock]);
        await page.waitForTimeout(3000);
        await page.screenshot({ path: `${out}/tram-${stock}-${time}-${view}-${name}.jpg`, type: 'jpeg', quality: 90 });
      }
    }
    break;
  }
} else if (what === 'look') {
  for (const [time, preset, weather] of [['day', 'day', 'fair'], ['dusk', 'dusk', 'fair'], ['rain', 'day', 'rain'], ['night', 'night', 'fair']].filter(([t]) => (process.env.TIMES ?? 'day,dusk,rain').split(',').includes(t))) {
    await set(preset, weather, 'high');
    for (const id of CARS) for (const view of (process.env.VIEWS ?? 'front').split(',')) {
      try {
        await place(id, view);
        await page.waitForTimeout(2000);
        await page.evaluate(() => window.__game.advance(0.1)); // time is held: a file that came meanwhile gets its wheels and paint in the next step
        await page.waitForTimeout(1500);
        await page.screenshot({ path: `${out}/${id}-${time}${view === 'front' ? '' : `-${view}`}-${name}.jpg`, type: 'jpeg', quality: 90 });
        console.log(id, time);
      } catch (e) { console.log('no picture of', id, String(e).slice(0, 200)); }
    }
  }
  // traffic and parked cars in the street
  await set('day', 'fair', 'high');
  await page.evaluate((AT) => { const g = window.__game; g.freeCamera(null); g.teleport(AT.x, AT.z, 180); g.advance(14); const y = g.world.standAt(AT.x, AT.z) ?? 0; g.freeCamera([AT.x, y + 2.2, AT.z - 4], [AT.x, y + 0.6, AT.z + 16]); }, AT);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${out}/street-day-${name}.jpg`, type: 'jpeg', quality: 90 });
} else {
  const lines = [];
  for (const quality of ['low', 'high']) {
    await set('day', 'fair', quality);
    await place('estate', 'front');
    await page.waitForTimeout(4000);
    const r = await page.evaluate(async () => {
      const g = window.__game;
      const f = g.benchFrames(150).slice(30);
      const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
      const p95 = (l) => l.sort((a, b) => a - b)[Math.floor(l.length * 0.95)];
      return { script: mid(f.map((q) => q.script)), all: mid(f.map((q) => q.all)), p95: p95(f.map((q) => q.all)), round: g.surroundings?.(), info: g.state().renderer, look: g.look().pixelRatio };
    });
    lines.push(JSON.stringify({ name, quality, ...r }));
    console.log(lines.at(-1));
  }
  writeFileSync(`${out}/cost-${name}.txt`, lines.join('\n') + '\n');
}
await browser.close();
