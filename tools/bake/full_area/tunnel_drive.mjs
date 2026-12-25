// Drives vehicles through the tunnels in the game itself, headless: where they get to, what stops them, how high they run.
//   PORT=5261 node tools/bake/full_area/tunnel_drive.mjs --routes=<tunnel_routes.py output> --out=<folder> [--vehicles=estate,bus] [--speeds=50,120] [--only=0,3] [--shots] [--off=<switches>]
//   … [--walks='[[x,z,floor,degrees,metres],…]'] walks instead of drives; [--jumps='[[x,z,least height],…]'] jumps there by the map, on foot and in a car.
// --off= (nothing off) drives among the traffic
// Expects the worktree's own dev server on PORT (it starts one if there is none) and public/world-full = the world to drive in.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const o = Object.fromEntries(process.argv.slice(2).map((a) => /^--([\w-]+)(?:=(.*))?$/.exec(a)).map((m) => [m[1], m[2] ?? true]));
const port = Number(process.env.PORT) || 5261;
if (port === 5173) throw new Error('5173 is the owner\'s game');
const url = `http://127.0.0.1:${port}/`;
let server = null;
if (!(await fetch(url).then((r) => r.ok, () => false))) {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  for (let i = 0; i < 400 && !(await fetch(url).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 300));
}
const routes = o.routes ? JSON.parse(readFileSync(o.routes, 'utf8')) : [];
const only = o.only ? new Set(String(o.only).split(',').map(Number)) : null;
mkdirSync(o.out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  // what the player has, without what moves by itself
  await page.goto(`${url}?as=player&off=${typeof o.off === 'string' ? o.off : 'traffic,walkers,cyclists,blaulicht,rails,weather,clock,street,mapFog,xmas,crash'}`);
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000, polling: 300 });
  await page.evaluate(() => { const g = window.__game; g.start(true); g.holdTime(true); });
  // without the whole city every teleport is refused and nothing here means anything
  if (!(await page.evaluate(() => (window.__game.world.standAt(-6652, -8408) !== null)))) throw new Error('public/world-full is not there: only the first tiles are loaded');
  const settle = async () => {
    for (let i = 0; i < 90; i++) {
      const open = await page.evaluate(() => { const g = window.__game; g.advance(0.05); const s = g.world.stream?.stats(); return s ? s.coming + s.missing : 0; });
      if (!open && i > 1) return;
      await page.waitForTimeout(400);
    }
  };
  /** Metres by which the floor under the camera lies over the feet, if that is another storey (2.2 m; a steep ramp makes 1 m): the camera is on the lid. */
  await page.evaluate(() => {
    window.__through = () => {
      const p = window.__game.player, c = window.__game.camera.position, floor = p.mode === 'car' ? p.car.position().y - p.car.rideHeight : p.walker.curr.y;
      const d = p.physics.castRay(c.x, c.y, c.z, 0, -1, 0, 30, 0x83);
      return d !== null && c.y - d - floor > 2.2 ? c.y - d - floor : 0;
    };
  });
  for (const [i, [x, z, floor, deg, metres]] of JSON.parse(o.walks ?? '[]').entries()) {
    await page.evaluate(([x, z, deg, floor]) => { const g = window.__game; if (g.player.mode === 'car') g.player.exitVehicle(); g.teleport(x, z, deg, floor); }, [x, z, deg, floor]);
    await settle();
    const res = await page.evaluate(([x, z, deg, floor, metres]) => {
      const g = window.__game, w = () => g.player.walker.curr, trace = [];
      g.teleport(x, z, deg, floor); g.setCamera({ compassDeg: deg, pitch: 0.2 }); g.advance(0.3);
      let [through, leap, was] = [0, 0, w().y];
      for (let t = 0; t < metres / 1.2 && Math.hypot(w().x - x, w().z - z) < metres; t += 0.1) {
        g.setInput({ forward: 1, right: 0, run: true }); g.advance(0.1);
        through = Math.max(through, window.__through()); leap = Math.max(leap, Math.abs(w().y - was)); was = w().y;
        if (Math.round(t * 10) % 10 === 0) trace.push([+w().x.toFixed(1), +w().y.toFixed(2), +w().z.toFixed(1)]);
      }
      g.setInput(null);
      return { went: +Math.hypot(w().x - x, w().z - z).toFixed(1), leap: +leap.toFixed(2), through: +through.toFixed(2), trace };
    }, [x, z, deg, floor, metres]);
    console.log('walk', i, JSON.stringify(res));
    await page.screenshot({ path: `${o.out}/walk-${i}.jpg`, type: 'jpeg', quality: 80 });
  }
  for (const [i, [x, z, least]] of JSON.parse(o.jumps ?? '[]').entries()) for (const car of [false, true]) {
    await page.evaluate(({ x, z, car }) => {
      const g = window.__game, p = g.player;
      if (p.mode === 'car') p.exitVehicle();
      if (car) { const at = p.getPosition(), id = g.cheats.spawn('estate', { x: at.x, z: at.z, compassDeg: 0 }); p.takeCar(id.vehicle); p.enterVehicle(true); }
      g.holdTime(false);
      g.events.emit('map.jump', { x, z });
    }, { x, z, car });
    await page.waitForTimeout(6000);
    await settle();
    await page.waitForTimeout(20_000); // it must still rest there after 20 s
    const at = await page.evaluate(() => { const g = window.__game, p = g.player, c = p.mode === 'car' ? p.car.position() : p.walker.curr; g.holdTime(true); return { mode: p.mode, x: +c.x.toFixed(1), z: +c.z.toFixed(1), floor: +(p.mode === 'car' ? c.y - p.car.rideHeight : c.y).toFixed(2) }; });
    console.log('jump', i, at.floor >= least ? 'on top' : 'NOT ON TOP', JSON.stringify(at));
    await page.screenshot({ path: `${o.out}/jump-${i}-${car ? 'car' : 'foot'}.jpg`, type: 'jpeg', quality: 80 });
  }
  for (const [i, r] of routes.entries()) {
    if (only && !only.has(i)) continue;
    for (const vehicle of String(o.vehicles ?? 'estate').split(',')) for (const kmh of String(o.speeds ?? '50').split(',').map(Number)) {
      const begun = await page.evaluate(({ line, vehicle }) => {
        const g = window.__game, [a, b] = [line[0], line[1]];
        const deg = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
        if (g.player.mode === 'car') { g.setInput(null); g.player.exitVehicle(); g.advance(0.2); }
        g.teleport(a[0], a[1], deg);
        return { deg };
      }, { line: r.line, vehicle });
      await settle();
      const res = await page.evaluate(async ({ line, vehicle, kmh, deg }) => {
        const g = window.__game, p = g.player, a = line[0];
        let id = null;
        // the spawner wants free room: a few metres further on, or to a side, if the first point has none
        for (const [on, side] of [[0, 0], [6, 0], [12, 0], [12, 3], [12, -3], [20, 0], [30, 0], [30, 4], [30, -4]]) {
          const [ux, uz] = [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)];
          id = g.cheats.spawn(vehicle, { x: a[0] + ux * on - uz * side, z: a[1] + uz * on + ux * side, compassDeg: deg });
          if (id) break;
        }
        if (!id) return { entered: false, kind: 'no room at the start', trace: [a], stops: [], blows: [], done: false, metres: 0, at: 0, recoveries: 0, through: 0 };
        g.teleport(id.x, id.z);
        p.takeCar(id.vehicle);
        const entered = p.enterVehicle(true);
        g.advance(0.5);
        const way = [];
        for (let k = 0; k + 1 < line.length; k++) { const [s, e] = [line[k], line[k + 1]], l = Math.hypot(e[0] - s[0], e[1] - s[1]); for (let d = 0; d < l; d += 2) way.push([s[0] + ((e[0] - s[0]) * d) / l, s[1] + ((e[1] - s[1]) * d) / l]); }
        const out = { entered, kind: p.car?.profile?.id ?? p.profile?.id, trace: [], stops: [], blows: [], done: false, seconds: 0, through: 0, recoveries: -p.car.recoveries, metres: way.length * 2 };
        let k = 0, slow = 0, was = null, next = 0;
        window.__line = way;
        const want = kmh / 3.6;
        for (let t = 0; t < (way.length * 2) / Math.min(want, 9) + 40; t += 0.05) {
          const c = p.car.position(), h = p.car.heading(), v = p.car.speed();
          let [best, bd] = [k, 1e9];
          for (let q = k; q < Math.min(way.length, k + 25); q++) { const d = Math.hypot(way[q][0] - c.x, way[q][1] - c.z); if (d < bd) [bd, best] = [d, q]; }
          k = best;
          if (k > way.length - 4) { out.done = true; out.seconds = t; break; }
          const ahead = way[Math.min(way.length - 1, k + Math.round((5 + v * 0.55) / 2))];
          const err = Math.atan2(Math.sin(Math.atan2(-(ahead[0] - c.x), -(ahead[1] - c.z)) - h), Math.cos(Math.atan2(-(ahead[0] - c.x), -(ahead[1] - c.z)) - h));
          let limit = want;
          for (let q = k; q < k + 40 && q + 4 < way.length; q += 2) {
            const [s, m, e] = [way[Math.max(0, q - 4)], way[q], way[q + 4]];
            const turn = Math.abs(Math.atan2((m[0] - s[0]) * (e[1] - m[1]) - (m[1] - s[1]) * (e[0] - m[0]), (m[0] - s[0]) * (e[0] - m[0]) + (m[1] - s[1]) * (e[1] - m[1])));
            limit = Math.min(limit, Math.sqrt((4 * 8) / Math.max(turn, 0.01) + 2 * 4 * (q - k) * 2));
          }
          g.setInput({ forward: v > limit + 1 ? -Math.min(1, (v - limit) / 3) : v > limit ? 0 : 1, right: Math.max(-1, Math.min(1, -err * 2.2)) });
          g.advance(0.05);
          const lid = window.__through();
          if (lid > out.through) [out.through, out.throughAt] = [lid, { car: [c.x, c.y, c.z].map((v) => +v.toFixed(1)), camera: g.camera.position.toArray().map((v) => +v.toFixed(1)) }];
          const n = p.car.position(), nv = p.car.speed();
          if (v - nv > 1.5) out.blows.push([+t.toFixed(1), +n.x.toFixed(1), +n.y.toFixed(1), +n.z.toFixed(1), +((v - nv) * 3.6).toFixed(0)]);
          if (was && Math.hypot(n.x - was.x, n.z - was.z) > 6) out.blows.push([+t.toFixed(1), +n.x.toFixed(1), +n.y.toFixed(1), +n.z.toFixed(1), 'set back']);
          was = { ...n };
          slow = nv < 0.7 ? slow + 0.05 : 0;
          if (t >= next) {
            // no faster than the tiles come: else the vehicle runs on ground whose solids are not there yet
            for (let w = 0; w < 150; w++) { const q = g.world.stream?.stats(); if (!q || (!q.coming && !q.missing)) break; await new Promise((r) => setTimeout(r, 100)); }
            next += 1; out.trace.push([+n.x.toFixed(1), +(n.y - p.car.rideHeight).toFixed(2), +n.z.toFixed(1), Math.round(nv * 3.6), +bd.toFixed(1)]); }
          if (out.blows.length > 8 || slow > 4) { out.stops.push([+n.x.toFixed(1), +n.y.toFixed(1), +n.z.toFixed(1)]); out.at = k * 2; break; }
        }
        out.recoveries += p.car.recoveries;
        g.setInput({ forward: 0, right: 0, handbrake: true });
        if (!out.done) {
          // what stands before it: rays from the car's middle, at four heights, the solid they meet and which groups it is in
          const c = p.car.position(), h = p.car.heading(), W = p.physics.world, floor = c.y - p.car.rideHeight;
          out.at ??= k * 2;
          out.probe = [];
          // every solid it touches now, and what the game calls it
          W.contactPairsWith(p.car.collider, (k) => {
            const t = k.translation();
            out.probe.push(['touches', 'group ' + (k.collisionGroups() >>> 16).toString(16), p.physics.objectIds.get(k.handle) ?? '', [t.x, t.y, t.z].map((v) => +v.toFixed(2)), 'floor ' + floor.toFixed(2)]);
          });
          for (const [what, x, y, z] of [['ahead', -Math.sin(h), 0, -Math.cos(h)], ['up', 0, 1, 0]]) for (const up of what === 'up' ? [0.2] : [0.3, 0.7, 1.2, 1.8, 2.6, 3.2]) {
            const q = { origin: { x: c.x, y: what === 'up' ? c.y : floor + up, z: c.z }, dir: { x, y, z }, pointAt: () => null };
            const hit = W.castRayAndGetNormal(q, 14, false, undefined, undefined, undefined, undefined, (k) => !(k.collisionGroups() >>> 16 & 0x000c));
            if (hit) { const t = hit.collider.translation(); out.probe.push([what, up, +(hit.timeOfImpact ?? hit.toi).toFixed(2), 'group ' + (hit.collider.collisionGroups() >>> 16).toString(16), 'shape ' + hit.collider.shape.type, [t.x, t.y, t.z].map((v) => +v.toFixed(1)), [hit.normal.x, hit.normal.y, hit.normal.z].map((v) => +v.toFixed(2))]); }
          }
        }
        return out;
      }, { line: r.line, vehicle, kmh, deg: begun.deg });
      const name = `${i}-${vehicle}-${kmh}`;
      results.push({ route: i, name: r.name, vehicle, kmh, ...res });
      console.log(name, r.name, res.kind, res.done ? `through, ${res.metres} m in ${res.seconds.toFixed(0)} s` : `STOPPED after ${res.at} of ${res.metres} m at ${JSON.stringify(res.stops[0] ?? res.trace.at(-1))}`, 'set back', res.recoveries, 'camera through the lid', res.through.toFixed(2), res.throughAt ? JSON.stringify(res.throughAt) : '', 'blows', JSON.stringify(res.blows.slice(0, 4)));
      for (const q of res.probe ?? []) console.log('    ', JSON.stringify(q));
      if (!res.done || o.shots) { await page.waitForTimeout(500); await page.evaluate(() => window.__game.advance(0.1)); await page.screenshot({ path: `${o.out}/${name}.jpg`, type: 'jpeg', quality: 80 }); }
      writeFileSync(`${o.out}/drive.json`, JSON.stringify(results));
    }
  }
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10_000))]);
  server?.kill();
}
process.exit(0);
