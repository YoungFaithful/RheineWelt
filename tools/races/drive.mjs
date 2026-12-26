// Drives races of the game to their end, headless, with the game's own controls, and says what happened: every gate and when it
// came, hard blows, places it stood still. The car keeps to the race line and brakes for its bends; time is held between steps.
//   PORT=5267 browser-slot.sh node tools/races/drive.mjs --out=<folder> --races=kurs-checkpoint-rheinufertunnel [--car=estate] [--off=traffic,…] [--on=motorwayRaces] [--shots=5,1400,…] (pictures at so many metres)
// Starts the worktree's own dev server if there is none on PORT; public/world-full = the world to drive in (a link).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const o = Object.fromEntries(process.argv.slice(2).map((a) => /^--([\w-]+)(?:=(.*))?$/.exec(a)).map((m) => [m[1], m[2] ?? true]));
const port = Number(process.env.PORT) || 5267;
if (port === 5173 || port === 5174) throw new Error(`${port} is not a port of mine`);
const url = `http://127.0.0.1:${port}/`;
const up = () => fetch(url).then((r) => r.ok, () => false);
let server = null;
if (!(await up())) {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  for (let i = 0; i < 400 && !(await up()); i++) await new Promise((r) => setTimeout(r, 300));
}
mkdirSync(o.out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.exposeFunction('__shot', (name) => page.screenshot({ path: `${o.out}/${name}.jpg`, type: 'jpeg', quality: 80 }).then(() => undefined));
  await page.goto(`${url}?start=schloss&as=player&off=${typeof o.off === 'string' ? o.off : 'traffic,walkers,cyclists,blaulicht,rails,weather,clock,mapFog,xmas,crash'}${typeof o.on === 'string' ? `&on=${o.on}` : ''}`);
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000, polling: 300 });
  await page.evaluate(() => { const g = window.__game; g.start(true); g.holdTime(true); });
  const settle = () => page.evaluate(async () => {
    const g = window.__game;
    for (let i = 0; i < 150; i++) { g.advance(0.05); const s = g.world.stream?.stats(); if (i > 1 && (!s || !(s.coming + s.missing))) return; await new Promise((r) => setTimeout(r, 200)); }
  });
  for (const id of String(o.races).split(',')) {
    const site = await page.evaluate(({ id, car }) => {
      const g = window.__game, t = (g.street ?? g.game?.street)?.test, s = t?.races().find((s) => s.id === id); // the plate itself may be hidden by the career
      if (!s) return null;
      g.player.placeCar(s.x, s.z, 0); g.player.swapCar(car, { ...s, heading: 0 }); g.player.enterVehicle(true);
      return { x: s.x, z: s.z };
    }, { id, car: o.car ?? 'estate' });
    if (!site) { console.log(id, 'is not in the game\'s list, or a point of it lies outside this world'); continue; }
    await settle();
    const begun = await page.evaluate((id) => { const g = window.__game; g.advance(0.4); return (g.street ?? g.game?.street)?.test.start(id); }, id);
    await settle();
    const r = await page.evaluate(async ({ id, shots }) => {
      const g = window.__game, out = { gates: [], blows: [], stood: [], trace: [], field: [], top: 0, seconds: 0 };
      let stuck = 0, next = 0, was = 0, wait = 0, last = null;
      for (let t = 0; t < 900; t += 0.05) {
        const s = g.state().game.street.race;
        if (!s) { out.seconds = t; out.menu = g.state().game.menu; break; }
        last = { s: Math.round(s.s), total: Math.round(s.total), next: s.next, of: s.gates, left: s.left, phase: s.phase };
        if (shots.length && s.s >= shots[0]) { const at = shots.shift(); await new Promise((r) => setTimeout(r, 400)); await window.__shot(`${id}-${at}`); }
        const p = g.player.getPosition(), car = g.player.car, v = g.player.getSpeed(), h = car.heading();
        if (s.next > next) { out.gates.push([s.next, +t.toFixed(1), Math.round(v * 3.6), +p.x.toFixed(0), +(car.position().y - car.rideHeight).toFixed(2), +p.z.toFixed(0), +(g.world.standAt(p.x, p.z) - (car.position().y - car.rideHeight)).toFixed(1)]); next = s.next; }
        const want = Math.atan2(-(s.aim.x - p.x), -(s.aim.z - p.z)), err = Math.atan2(Math.sin(want - h), Math.cos(want - h));
        const limit = Math.min(Math.sqrt(4.2 * Math.max(10, s.bend)), Math.abs(err) > 0.5 ? 9 : Math.abs(err) > 0.25 ? 15 : Math.abs(err) > 0.12 ? 24 : 90);
        stuck = v < 1 && s.phase === 'run' ? stuck + 0.05 : 0;
        if (stuck > 5) { out.stood.push([+p.x.toFixed(1), +car.position().y.toFixed(2), +p.z.toFixed(1), Math.round(s.s)]); break; }
        g.setInput({ forward: v > limit ? (v > limit + 3 ? -1 : 0) : 1, right: Math.max(-1, Math.min(1, -err * 2.5)) });
        g.advance(0.05);
        const nv = g.player.getSpeed();
        if (v - nv > 1.5) out.blows.push([+t.toFixed(1), +p.x.toFixed(1), +car.position().y.toFixed(2), +p.z.toFixed(1), Math.round((v - nv) * 3.6)]);
        out.top = Math.max(out.top, nv * 3.6);
        if (t >= wait) { // no faster than the squares come
          for (let w = 0; w < 150; w++) { const q = g.world.stream?.stats(); if (!q || (!q.coming && !q.missing)) break; await new Promise((r) => setTimeout(r, 100)); }
          wait = t + 1; out.field.push([Math.round(s.s), ...s.rivals.map((v) => [Math.round(v.s), +v.side.toFixed(1), Math.round(v.speed * 3.6)])]);
          out.trace.push([+p.x.toFixed(1), +(car.position().y - car.rideHeight).toFixed(2), +p.z.toFixed(1), Math.round(nv * 3.6)]);
        }
      }
      g.setInput(null);
      return { ...out, last };
    }, { id, shots: typeof o.shots === 'string' ? o.shots.split(',').map(Number) : [] });
    results.push({ id, begun, ...r });
    console.log(id, begun ? '' : 'DID NOT START', `${r.last?.next} of ${r.last?.of} gates, ${r.last?.s} of ${r.last?.total} m, ${r.seconds.toFixed(0)} s, top ${r.top.toFixed(0)} km/h, blows ${JSON.stringify(r.blows)}, stood ${JSON.stringify(r.stood)}`);
    console.log('  gates [n, s, km/h, x, floor, z, how far standAt without a height lies above it]', JSON.stringify(r.gates));
    console.log('  end', JSON.stringify(r.menu ?? null)?.slice(0, 500));
    if (r.field.length) console.log('  field [me m, then per rival m, metres right of the line, km/h], every 5 s', JSON.stringify(r.field.filter((_, i) => i % 5 === 0)));
    await page.screenshot({ path: `${o.out}/${id}.jpg`, type: 'jpeg', quality: 80 });
    writeFileSync(`${o.out}/races.json`, JSON.stringify(results));
    await page.evaluate(() => { const g = window.__game; (g.street ?? g.game?.street)?.test.quit(); });
  }
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10_000))]);
  server?.kill();
}
process.exit(0);
