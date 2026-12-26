// Drives cars of the player's along race courses of content/races in the finished game and says what the road does to them:
// where one loses speed at once, tips, gets stuck or has to be put back.
//   PORT=5183 node tools/assets/vehicles/laps.mjs <folder for pictures> <kind,kind> <course[@from-to metres][:top km/h][~]>…
//   `~` = swings out over the kerb and back every 80 m. Needs the large world (public/world-full).
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { regionDir } from '../../region.mjs';

const [out, kinds, ...courses] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const ways = JSON.parse(readFileSync(`${regionDir('.')}/content/races/carriageway.json`, 'utf8'));
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
setTimeout(() => (console.log('time is up'), process.exit(1)), 570_000).unref(); // a slot is ten minutes
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.routeWebSocket(/.*/, () => {});
await page.goto(`http://127.0.0.1:${process.env.PORT || 5183}/?start=schloss&as=player&off=clock,blaulicht,traffic,parkedCars`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 240_000 });
await page.evaluate(() => { const g = window.__game; g.start(true); g.holdTime(true); g.setQuality('low'); g.setPreset('day'); g.weather?.setWeather('fair', { now: true }); });
for (const course of courses) {
  const [, id, from = '0', to = '1e9', top = '400', swing] = course.match(/^([\w-]+?)(?:@(\d+)-(\d+))?(?::(\d+))?(~)?$/);
  // the part of the course, metres from its start
  let way = 0;
  const line = ways[id].filter((p, i, all) => { way += i ? Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) : 0; return way >= +from && way <= +to; });
  for (const kind of kinds.split(',')) {
    const result = await page.evaluate(async ({ line, kind, top, swing }) => {
      const g = window.__game;
      const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
      // room to the right of the line, then a metre and a half beyond: over the kerb
      const pts = line.map((p, i) => {
        const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return { x: p[0], z: p[1], rx: -(b[1] - a[1]) / l, rz: (b[0] - a[0]) / l, right: p[3] ?? 3 };
      });
      let s = 0;
      pts.forEach((p, i) => { s += i ? Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0; p.s = s; });
      const at = (d, out = 0) => {
        let i = 1;
        while (i < pts.length - 1 && pts[i].s < d) i++;
        const [a, b] = [pts[i - 1], pts[i]];
        const t = Math.max(0, Math.min(1, (d - a.s) / (b.s - a.s || 1)));
        return { x: a.x + (b.x - a.x) * t + a.rx * out, z: a.z + (b.z - a.z) * t + a.rz * out, room: a.right };
      };
      const heading = (d) => { const [a, b] = [at(d), at(d + 6)]; return Math.atan2(-(b.x - a.x), -(b.z - a.z)); };
      const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
      const start = { ...at(2), heading: heading(2) };
      for (let i = 0; i < 60; i++) {
        const letGo = await g.world.prepare([start, at(200)]);
        g.teleport(start.x, start.z);
        letGo();
        await sleep(1000);
        const w = g.player.walkerPosition?.() ?? g.state().player.walker ?? g.state().player.car;
        const near = g.player.mode === 'car' ? g.state().player.car : w;
        if (Math.hypot(near.x - start.x, near.z - start.z) < 8 && g.world.standAt(at(200).x, at(200).z) !== null) break;
      }
      await sleep(9000); // kerbs and rails come with the detailed tiles
      g.player.swapCar(kind, start);
      g.advance(0.3);
      for (let i = 0; i < 10 && Math.hypot(g.player.car.position().x - start.x, g.player.car.position().z - start.z) > 8; i++) {
        await sleep(1500);
        g.player.swapCar(kind, start);
        g.advance(0.3);
      }
      g.player.enterCar(g.player.cars()[0].id);
      g.advance(0.7);
      const car = g.player.car;
      const first = car.recoveries;
      let [d, was, t, minUp, best, still, waits, off, kerbs, swung] = [2, 0, 0, 1, 0, 0, 0, 0, 0, false];
      const events = [];
      const end = pts.at(-1).s - 12;
      while (d < end && t < 240) {
        const p = car.position();
        // progress along the line
        for (let k = 0; k < 40; k++) { const [a, b] = [at(d), at(d + 0.5)]; if (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z)) d += 0.5; else break; }
        const v = Math.max(0, car.forwardSpeed());
        const far = at(d + 60 + v * 1.5);
        if (g.world.standAt(far.x, far.z) === null) { if (++waits > 900) { events.push('the world does not come'); break; } await sleep(100); continue; }
        // how fast may it be: every bend ahead, with the way to brake for it
        let want = top / 3.6;
        for (let q = 0; q < 20 + (v * v) / 14; q += 5) {
          const bend = Math.abs(turn(heading(d + q), heading(d + q + 12))) / 12;
          want = Math.min(want, Math.sqrt((bend > 0.002 ? 8 / bend : 1e5) + 2 * 7 * Math.max(0, q - 4)));
        }
        const ahead = d + 5 + v * 0.42;
        const straight = [-15, 15, 30].every((q) => Math.abs(turn(heading(ahead), heading(Math.max(2, ahead + q)))) < 0.12);
        const over = swing && straight && ahead % 80 > 40 && ahead % 80 < 52;
        if (over && !swung) kerbs++;
        swung = over;
        const aim = at(ahead, over ? at(ahead).room + 0.6 : 0);
        const err = turn(car.heading(), Math.atan2(-(aim.x - p.x), -(aim.z - p.z)));
        const steer = Math.max(-1, Math.min(1, err * 3.2));
        const pedal = v < want ? 1 : v > want + 1.5 ? -1 : 0;
        g.setInput({ forward: pedal, right: -steer, handbrake: false });
        g.advance(0.1);
        t += 0.1;
        const now = car.forwardSpeed();
        best = Math.max(best, now);
        minUp = Math.min(minUp, car.upY());
        if (was - now > (pedal < 0 ? 5.5 : 2)) events.push(`${d.toFixed(0)} m: ${(was * 3.6).toFixed(0)} to ${(now * 3.6).toFixed(0)} km/h at ${p.x.toFixed(0)},${p.z.toFixed(0)}`);
        still = Math.abs(now) < 0.7 && t > 2 ? still + 0.1 : 0;
        off = Math.max(off, Math.hypot(at(d).x - p.x, at(d).z - p.z));
        was = now;
        if (still > 3) { events.push(`stuck at ${d.toFixed(0)} m, ${p.x.toFixed(0)},${p.z.toFixed(0)}`);
          // back onto the course a little further on
          d += 25;
          still = 0;
          const on = at(d);
          car.placeUpright(on.x, on.z, heading(d));
          was = 0;
        }
        await sleep(50); // the detail of the road has to keep up
      }
      g.setInput({ forward: 0, right: 0, handbrake: false });
      return { metres: Math.round(d), of: Math.round(pts.at(-1).s), seconds: +t.toFixed(0), top: Math.round(best * 3.6), upright: +minUp.toFixed(2), putBack: car.recoveries - first, kerbs, offLine: +off.toFixed(1), events };
    }, { line, kind, top: +top, swing: !!swing });
    console.log(course, kind, JSON.stringify(result));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${id}-${kind}.jpg`, type: 'jpeg', quality: 85 });
    await page.evaluate(() => window.__game.setInput(null));
  }
}
await browser.close();
process.exit(0);
