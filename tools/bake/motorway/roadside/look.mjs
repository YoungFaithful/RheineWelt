// The one headless look at the roadside of a stretch: pictures from the driver's eye, and a car that leans on a guard rail.
//   PORT=5281 browser-slot.sh node tools/bake/motorway/roadside/look.mjs --world=<joined world> --stretch=<stretch folder> --out=<folder>
//        [--shots='[["name", line, metres, "ahead"|"rail", across?, "day"|"night", shown?]]'] [--scrape='[[line, side, from, to, kmh, press?, metres from the paving to the face?]]'] [--knock='[[line, metres]]'] [--bare]
// `scrape`: run-up in the lane, then leans on the rail to the end; writes down every loss of 5 km/h in a twentieth of a second, set-backs and jumps.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { showWorld } from '../world_link.mjs';

const o = Object.fromEntries(process.argv.slice(2).map((a) => /^--([\w-]+)(?:=(.*))?$/s.exec(a)).map((m) => [m[1], m[2] ?? true]));
const port = Number(process.env.PORT) || 5281;
const url = `http://127.0.0.1:${port}/`;
if (o.world) showWorld(o.world); // without --world: the one that lies there already
const lines = JSON.parse(readFileSync(`${o.stretch}/alignment.json`)).lines;
const at = (id, s, off = 0) => {
  const l = lines.find((q) => q.id === id), k = Math.max(0, Math.min(l.x.length - 2, Math.floor(s / l.step))), f = s / l.step - k;
  const mix = (a) => a[k] + (a[k + 1] - a[k]) * f, [i, j] = [Math.max(0, k - 1), Math.min(l.x.length - 1, k + 2)];
  let [dx, dz] = [l.x[j] - l.x[i], l.z[j] - l.z[i]];
  const n = Math.hypot(dx, dz); dx /= n; dz /= n;
  const w = off === 'right' ? mix(l.right) : off === 'left' ? -mix(l.left) : off;
  return { x: mix(l.x) - dz * w, z: mix(l.z) + dx * w, y: mix(l.y), dx, dz, right: mix(l.right), left: mix(l.left) };
};
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--force'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
for (let i = 0; i < 400 && !(await fetch(url).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 300));
mkdirSync(o.out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const results = {};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GL Driver|GPU stall/.test(m.text()) && console.log('console', m.text().slice(0, 240)));
  if (o.bare) await page.route('**/roadside/*.json', async (r) => { // no guard rails: the car reaches the parapet or tunnel wall behind them
    const a = await r.fetch(), d = await a.json().catch(() => null);
    return d?.guard ? r.fulfill({ response: a, json: { ...d, guard: [] } }) : r.fulfill({ response: a });
  });
  const open = async () => {
    await page.goto(`${url}?as=player&off=traffic,walkers,cyclists,blaulicht,rails,weather,clock,street,mapFog,xmas`);
    await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000, polling: 300 });
    await page.evaluate(() => { const g = window.__game; g.start(true); g.holdTime(true); });
  };
  await open();
  const settle = (x, z, deg) => page.evaluate(async ([x, z, deg]) => {
    const g = window.__game;
    if (g.player.mode === 'car') {
      for (let i = 0; i < 60 && g.player.car.speed() > 1; i++) { g.setInput({ forward: -1, right: 0 }); g.advance(0.25); }
      g.setInput({ forward: 0, right: 0 }); g.advance(0.3); g.player.exitVehicle(); g.advance(0.2);
    }
    g.teleport(x, z, deg);
    for (let i = 0; i < 300; i++) { g.advance(0.05); const s = g.world.stream.stats(); if (i > 2 && !s.coming && !s.missing) break; await new Promise((r) => setTimeout(r, 200)); }
  }, [x, z, deg]);
  const deg = (p) => (Math.atan2(p.dx, -p.dz) * 180) / Math.PI;
  for (const [name, id, s, how, back = 0, hour, shown] of JSON.parse(o.shots || '[]')) {
    const p = at(id, s), t = at(id, s + (how === 'rail' ? 14 : 90));
    if (hour) await page.evaluate((preset) => window.__game.setPreset(preset), hour); // 'day' or 'night'
    await settle(p.x, p.z, deg(p));
    if (shown) await page.evaluate(([limit, warning]) => { for (const d of window.__game.displays().list()) window.__game.displays().set(d.id, limit, warning); }, shown);
    const side = how === 'rail' ? p.right - 1.4 : back;
    const eye = [p.x - p.dz * side, p.y + (how === 'rail' ? 1.25 : 2.1), p.z + p.dx * side];
    const aim = how === 'rail' ? [t.x - t.dz * (t.right + 0.6), t.y + 0.5, t.z + t.dx * (t.right + 0.6)] : [t.x - t.dz * (side + 1.5), t.y + 3.4, t.z + t.dx * (side + 1.5)];
    results[name] = await page.evaluate(async ([eye, aim]) => { const g = window.__game; g.freeCamera(eye, aim); for (let i = 0; i < 6; i++) { g.advance(0.03); await new Promise((r) => requestAnimationFrame(() => r())); } return g.state().renderer; }, [eye, aim]);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${o.out}/${name}.jpg`, type: 'jpeg', quality: 88 });
    await page.evaluate(() => window.__game.freeCamera(null));
    console.log('picture', name, JSON.stringify(results[name]));
  }
  for (const [id, side, from, to, kmh, press = 0.8, rail = -0.02, before] of JSON.parse(o.scrape || '[]')) {
    // run-up in the lane, then the car's flank is laid against the rail and held there; `press` = metres the wheel is aimed past it (negative = never touches: the control run)
    const sign = side === 'right' ? 1 : -1, runUp = before ?? (kmh > 220 ? 1500 : 480), half = 0.95;
    const start = at(id, from, 0);
    const way = Array.from({ length: Math.floor((to - from) / 2) }, (_, i) => {
      const s = from + i * 2, e = at(id, s, side), m = at(id, s, 0);
      const lane = Math.hypot(e.x - m.x, e.z - m.z) + Math.min(0, rail) - 3, t = Math.max(0, Math.min(1, (i * 2 - runUp) / 160)), k = t * t * (3 - 2 * t);
      const off = lane + (Math.hypot(e.x - m.x, e.z - m.z) + rail - half + press - lane) * k;
      return [m.x - m.dz * sign * off, m.z + m.dx * sign * off, Math.atan2(-m.dx, -m.dz), Math.hypot(e.x - m.x, e.z - m.z) + rail, m.x, m.z, -m.dz * sign, m.dx * sign];
    });
    if (Object.keys(results).some((k) => k.startsWith('scrape'))) await open(); // no car of the last run in the way
    await settle(way[0][0], way[0][1], deg(start));
    let r = await page.evaluate(({ way, deg, from }) => {
      const g = window.__game, p = g.player;
      const id = g.cheats.spawn('gt_track', { x: way[0][0], z: way[0][1], compassDeg: deg });
      if (!id) return { failed: 'no room for the car' };
      p.takeCar(id.vehicle); p.enterVehicle(true); g.advance(0.3);
      if (from) { const h = p.car.heading(); p.car.body.setLinvel({ x: -Math.sin(h) * from, y: 0, z: -Math.cos(h) * from }, true); } // faster than the run-up allows
      window.__s = { way, k: 0, v: 0, top: 0, blows: [], jumps: [], touch: 0, held: 0, metres: 0, set: p.car.recoveries, slow: 0, lift: 0, low: 999, log: [], turned: 0 };
      return {};
    }, { way, deg: deg(start), from: kmh > 220 ? kmh / 3.6 : 0 });
    for (let i = 0; !r.failed && !r.done && i < 200; i++) {
      r = await page.evaluate(async ({ want, runUp }) => {
        const g = window.__game, p = g.player, s = window.__s, dt = 0.05, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
        for (let n = 0; n < 20 && !s.done; n++) {
          const c = p.car.position(), h = p.car.heading(), v = p.car.speed();
          let bd = 1e9;
          for (let q = s.k; q < Math.min(s.way.length, s.k + 50); q++) { const d = Math.hypot(s.way[q][0] - c.x, s.way[q][1] - c.z); if (d < bd) { bd = d; s.k = q; } }
          if (s.k > s.way.length - 30) { s.done = true; break; }
          const w = s.way[s.k], a = s.way[Math.min(s.way.length - 1, s.k + Math.round((10 + v * 0.6) / 2))];
          const err = wrap(Math.atan2(-(a[0] - c.x), -(a[1] - c.z)) - h), skew = Math.abs(wrap(h - w[2])) * 57.3; // the road's own direction
          const room = w[3] - ((c.x - w[4]) * w[6] + (c.z - w[5]) * w[7]); // the car's middle to the rail
          const on = s.k * 2 > runUp + 160;
          if (s.was) {
            const m = Math.hypot(c.x - s.was.x, c.z - s.was.z); s.metres += m;
            if (s.v - v > 1.4) s.blows.push([s.k * 2, Math.round((s.v - v) * 3.6), Math.round(s.v * 3.6), Math.round(skew), +room.toFixed(2)]);
            if (m > (v + 12) * dt * 1.6 + 1.5) s.jumps.push([s.k * 2, +m.toFixed(1)]);
            s.lift = Math.max(s.lift, Math.abs(c.y - s.was.y) / dt);
          }
          if (room < 1.3) s.seen = true;
          if (!s.left) { // the last second before the car comes off the rail, and half a second after
            (s.tail ??= []).push([s.k * 2, +room.toFixed(2), +(wrap(h - w[2]) * 57.3).toFixed(1), Math.round(v * 3.6), +(p.car.body.angvel().y).toFixed(2), +c.x.toFixed(1), +c.z.toFixed(1)]);
            if (on && s.touch > 5 && room > 1.6 && (s.off = (s.off ?? 0) + 1) > 6) s.left = s.tail.slice(-30);
            if (s.tail.length > 60) s.tail.splice(0, 30);
          }
          if (s.seen && s.log.length < 40) s.log.push([s.k * 2, +room.toFixed(2), Math.round(skew * 10) / 10, Math.round(v * 3.6), +c.y.toFixed(2)]);
          if (on) { s.held++; if (room < 1.15) s.touch++; s.low = Math.min(s.low, v); s.turned = Math.max(s.turned, skew); s.near = Math.min(s.near ?? 99, room); if (s.enter === undefined) s.enter = v; }
          s.was = { ...c }; s.v = v; s.top = Math.max(s.top, v); s.slow = v < 2 && s.metres > 20 ? s.slow + dt : 0;
          g.setInput({ forward: v < want ? 1 : 0, right: Math.max(-0.3, Math.min(0.3, -err * 2.2)) });
          if (s.slow > 5) s.done = s.stuck = true;
          g.advance(dt);
        }
        for (let i = 0; i < 60; i++) { const q = g.world.stream.stats(); if (!q.coming && !q.missing) break; await new Promise((r) => setTimeout(r, 50)); }
        const kmh = (v) => Math.round(v * 3.6);
        return { done: s.done, stuck: !!s.stuck, metres: Math.round(s.metres), of: s.way.length * 2, top: kmh(s.top), atRail: kmh(s.enter ?? 0), slowest: kmh(s.low), now: kmh(s.v), touching: +(s.touch / Math.max(1, s.held)).toFixed(2), nearest: +(s.near ?? 0).toFixed(2), 'blows [m, loss, before, angle, room]': s.blows, jumps: s.jumps, lift: +s.lift.toFixed(1), recoveries: p.car.recoveries - s.set, 'came off [m, room, angle, kmh, turning, x, z]': s.done ? s.left ?? [] : 0, turned: Math.round(s.turned), 'first touch [m, room, angle, kmh, y]': s.done ? s.log : 0 };
      }, { want: kmh / 3.6, runUp });
      if (r.atRail && !r.shot) { await page.screenshot({ path: `${o.out}/scrape-${id}-${side}.jpg`, type: 'jpeg', quality: 85 }); }
    }
    results[`scrape ${id} ${side} ${press} ${Object.keys(results).length}`] = r;
    console.log('scrape', id, side, press, JSON.stringify(r));
  }
  for (const [id, s] of JSON.parse(o.knock || '[]')) {
    const start = at(id, s - 60, 'right'), end = at(id, s, 'right');
    await settle(start.x + start.dz * 1.5, start.z - start.dx * 1.5, deg(start));
    const r = await page.evaluate(async ({ a, b, deg }) => {
      const g = window.__game, p = g.player;
      const id = g.cheats.spawn('gt_track', { x: a[0], z: a[1], compassDeg: deg });
      p.takeCar(id.vehicle); p.enterVehicle(true); g.advance(0.3);
      let top = 0, least = 99;
      for (let i = 0; i < 160; i++) {
        const c = p.car.position(), h = p.car.heading(), to = Math.atan2(-(b[0] - c.x), -(b[1] - c.z)), e = Math.atan2(Math.sin(to - h), Math.cos(to - h));
        const near = Math.hypot(b[0] - c.x, b[1] - c.z), v = p.car.speed(); top = Math.max(top, v); if (near < 6) least = Math.min(least, v);
        g.setInput({ forward: near < 3 || least < 99 ? 0 : 1, right: Math.max(-1, Math.min(1, -e * 3)) }); if (least < 99 && near > 14) break; g.advance(0.05);
      }
      return { top: Math.round(top * 3.6), past: Math.round(least * 3.6), knocks: g.knocks() };
    }, { a: [start.x + start.dz * 1.5, start.z - start.dx * 1.5], b: [end.x - end.dz * 0.68, end.z + end.dx * 0.68], deg: deg(start) });
    await page.screenshot({ path: `${o.out}/knock-${id}-${s}.jpg`, type: 'jpeg', quality: 85 });
    results[`knock ${id} ${s}`] = r;
    console.log('knock', id, s, JSON.stringify(r));
  }
} finally {
  writeFileSync(`${o.out}/look.json`, JSON.stringify(results));
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10_000))]);
  server.kill();
}
process.exit(0);
