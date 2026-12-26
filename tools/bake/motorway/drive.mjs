// Drives a car along routes of the game's own road net in a joined world, headless: the proof for a motorway stretch.
//   PORT=5287 node tools/bake/motorway/drive.mjs --world=<joined world> --routes='[["name",[[x,z],[x,z],…]],…]' --out=<folder>
//        [--kmh=300] [--car=racer] [--live] [--every=1000] [--off=switches] [--fresh]   (--fresh: the game loaded anew for every route)
// Each route goes through its places in turn (each leg asked of the road net). `--live`: in real time, measures the pictures
// (length of each, longest, tiles missing under and before the car). Without it time is held and a picture is taken every
// `every` metres; a line's first point may carry the road's height as a third number (needed on bridges and in tunnels). Only CLEAN
// counts: arrived, no blow; a drive that stopped early has no blow either. Blows, jumps and the height above the road are written down. The world is linked as public/world-full while this runs; the link that lay there comes back at the end.
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { showWorld } from './world_link.mjs';

const o = Object.fromEntries(process.argv.slice(2).map((a) => /^--([\w-]+)(?:=(.*))?$/s.exec(a)).map((m) => [m[1], m[2] ?? true]));
const port = Number(process.env.PORT) || 5287;
const url = `http://127.0.0.1:${port}/`;
if (await fetch(url).then(() => true, () => false)) throw new Error(`port ${port} is taken by another server`);
if (o.world) showWorld(o.world); // without --world: the one that lies there already
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
server.on('exit', (code) => { if (code) { console.log('the dev server did not start:', code); process.exit(1); } });
for (let i = 0; i < 400 && !(await fetch(url).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 300));
mkdirSync(o.out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const results = [];
const kmh = Number(o.kmh ?? 300);
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 200)));
  const open = async () => {
    await page.goto(`${url}?as=player&off=${typeof o.off === 'string' ? o.off : 'traffic,walkers,cyclists,blaulicht,rails,weather,clock,street,mapFog,xmas,crash'}`);
    await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000, polling: 300 });
    await page.evaluate(() => { const g = window.__game; g.start(true); g.holdTime(true); g.world.setWinter?.(true); });
  };
  await open();
  console.log('world', JSON.stringify(await page.evaluate(() => { const w = window.__game.world; return { squares: w.stream?.tiles?.size ?? w.stream?.tiles?.length ?? null, stats: w.stream?.stats() }; })));
  // --stills='[{"name":…,"at":[x,z,degrees],"eye":[x,y,z],"look":[x,y,z]},…]': pictures only, from the car or from a free camera
  for (const q of JSON.parse(o.stills ?? '[]')) {
    const id = await page.evaluate(async ({ at, eye, look, car }) => {
      const g = window.__game, p = g.player, [x, z, deg] = at;
      if (p.mode === 'car') { p.exitVehicle(); g.advance(0.2); }
      g.teleport(x, z, deg);
      const settle = async () => { for (let i = 0; i < 300; i++) { g.advance(0.05); const s = g.world.stream.stats(); if (i > 2 && !s.coming && !s.missing) break; await new Promise((r) => setTimeout(r, 150)); } };
      await settle();
      const c = g.cheats.spawn(car, { x, z, compassDeg: deg });
      if (c) { p.takeCar(c.vehicle); p.enterVehicle(true); }
      g.setInput({ forward: 0, right: 0 }); g.setCamera({ compassDeg: deg }); g.advance(1); await settle(); g.advance(1);
      g.freeCamera(null); if (eye) { g.freeCamera(eye, look); g.advance(0.1); await settle(); await new Promise((r) => setTimeout(r, 6000)); g.advance(0.1); }
      return { car: !!c, at: [p.position?.x, p.position?.z], mode: p.mode, stats: g.world.stream.stats() };
    }, { ...q, car: o.car ?? 'racer' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${o.out}/${q.name}.jpg`, type: 'jpeg', quality: 88 });
    console.log('still', q.name, JSON.stringify(id));
  }
  // --lines: like --routes, but the points are driven as they are
  const given = new Map(JSON.parse(o.lines ?? '[]'));
  // --lanes=<alignment.json>: the one-way carriageways the traffic is held against
  const lanes = o.lanes ? JSON.parse(readFileSync(o.lanes)).lines.filter((l) => l.kind === 'main').map((l) => l.x.map((x, i) => [x, l.z[i]]).filter((_, i) => i % 5 === 0)) : null;
  for (const [name, places] of [...JSON.parse(o.routes ?? '[]'), ...given]) {
    if (o.fresh && results.length) await open(); // the car of the last drive stands where that one ended, maybe in the way of this one
    const way = given.has(name) ? { line: given.get(name), legs: [] } : await page.evaluate((places) => {
      const g = window.__game, out = [];
      let from = { x: places[0][0], z: places[0][1] };
      const legs = [];
      for (const [x, z] of places.slice(1)) {
        const r = g.route(from, { x, z }, { for: 'car' });
        if (!r?.points?.length) return { failed: [from, x, z] };
        legs.push(Math.round(r.length ?? 0));
        out.push(...r.points.map((p) => [p.x, p.z]));
        from = r.points.at(-1);
      }
      const clean = out.filter((p, i) => !i || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.3);
      return { line: clean, legs };
    }, places);
    if (way.failed) { console.log(name, 'NO ROUTE', JSON.stringify(way.failed)); continue; }
    const res = await page.evaluate(async ({ line, car, kmh, live, lanes }) => {
      const g = window.__game, p = g.player, w = g.world;
      const [a, b] = [line[0], line[Math.min(3, line.length - 1)]];
      const deg = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
      if (p.mode === 'car') { p.exitVehicle(); g.advance(0.2); }
      g.teleport(a[0], a[1], deg);
      for (let i = 0; i < 300; i++) { g.advance(0.05); const s = w.stream.stats(); if (i > 2 && !s.coming && !s.missing) break; await new Promise((r) => setTimeout(r, 200)); }
      const id = g.cheats.spawn(car, { x: a[0], z: a[1], y: a[2], compassDeg: deg });
      if (!id) return { failed: 'no room for the car' };
      const away = Math.hypot(id.x - a[0], id.z - a[1]), high = a[2] === undefined ? 0 : id.y - a[2];
      if (away > 8 || Math.abs(high) > 1) return { failed: `the car was put ${away.toFixed(1)} m beside and ${high.toFixed(1)} m above the start` };
      p.takeCar(id.vehicle);
      p.enterVehicle(true);
      g.advance(0.3);
      const way = [];
      for (let k = 0; k + 1 < line.length; k++) { const [s, e] = [line[k], line[k + 1]], l = Math.hypot(e[0] - s[0], e[1] - s[1]); for (let d = 0; d < l; d += 2) way.push([s[0] + ((e[0] - s[0]) * d) / l, s[1] + ((e[1] - s[1]) * d) / l]); }
      const want = kmh / 3.6;
      const st = (window.__drive = { way, k: 0, blows: [], frames: [], top: 0, done: false, metres: 0, slow: 0, off: 0, air: 0, bump: 0, vy: 0, set: p.car.recoveries, want });
      // moving vehicles touching the car at a blow: metres off, their heading against the car's
      // (a box is long: the distance is to its side, so that a trailer's tail counts)
      const others = (c, h) => (g.traffic?.()?.state().list ?? []).map((q) => {
        const b = q.box ?? q, [dx, dz] = [c.x - b.x, c.z - b.z], a = b.heading ?? q.heading, along = Math.abs(-dx * Math.sin(a) - dz * Math.cos(a)), across = Math.abs(dx * Math.cos(a) - dz * Math.sin(a));
        return [Math.hypot(Math.max(0, along - (b.halfLength ?? b.hz ?? b.length / 2 ?? 2)), Math.max(0, across - (b.halfWidth ?? b.hx ?? b.width / 2 ?? 1))), q];
      }).filter(([d]) => d < 4).map(([d, q]) => `${q.kind} side ${d.toFixed(1)} m, ${Math.round((Math.atan2(Math.sin(q.heading - h), Math.cos(q.heading - h)) * 180) / Math.PI)} deg, ${Math.round(q.speed * 3.6)} km/h`);
      // every second: does everybody on the lanes drive the way his carriageway runs?
      const way1 = { seen: 0, wrong: [] }; let since = 0; st.way1 = way1;
      const look = (dt) => {
        since += dt; if (since < 1 || !lanes) return; since = 0;
        const all = new Map(); for (const q of [...(g.traffic?.()?.state().list ?? []), ...(g.traffic?.()?.motorway?.far ?? [])]) all.set(`${q.x},${q.z}`, q);
        for (const q of all.values()) {
          let [bd, bt] = [2, 0];
          for (const l of lanes) for (let k = 0; k + 1 < l.length; k++) { const d = Math.hypot(l[k][0] - q.x, l[k][1] - q.z); if (d < bd) [bd, bt] = [d, Math.atan2(-(l[k + 1][0] - l[k][0]), -(l[k + 1][1] - l[k][1]))]; }
          if (bd >= 2) continue;
          way1.seen++; if (Math.cos(q.heading - bt) < 0 && way1.wrong.length < 20) way1.wrong.push([Math.round(q.x), Math.round(q.z), q.kind?.id ?? q.kind]);
        }
      };
      st.step = (dt) => {
        look(dt);
        const c = p.car.position(), h = p.car.heading(), v = p.car.speed();
        let [best, bd] = [st.k, 1e9];
        for (let q = st.k; q < Math.min(way.length, st.k + 60); q++) { const d = Math.hypot(way[q][0] - c.x, way[q][1] - c.z); if (d < bd) [bd, best] = [d, q]; }
        st.k = best; if (bd > st.off) { st.off = bd; st.offAt = [Math.round(c.x), Math.round(c.z), Math.round(p.car.speed() * 3.6), Math.round(st.metres)]; }
        if (best > way.length - 6) { st.done = st.arrived = true; return; }
        const ahead = way[Math.min(way.length - 1, best + Math.round((6 + v * 0.45) / 2))];
        const to = Math.atan2(-(ahead[0] - c.x), -(ahead[1] - c.z));
        const err = Math.atan2(Math.sin(to - h), Math.cos(to - h));
        let limit = want;
        for (let q = best; q < best + 260 && q + 12 < way.length; q += 3) {
          const [s, m, e] = [way[Math.max(0, q - 12)], way[q], way[q + 12]];
          const turn = Math.abs(Math.atan2((m[0] - s[0]) * (e[1] - m[1]) - (m[1] - s[1]) * (e[0] - m[0]), (m[0] - s[0]) * (e[0] - m[0]) + (m[1] - s[1]) * (e[1] - m[1])));
          limit = Math.min(limit, Math.sqrt((7 * 24) / Math.max(turn, 0.002) + 2 * 6 * Math.max(0, q - best - 5) * 2));
        }
        g.setInput({ forward: v > limit + 1 ? -Math.min(1, (v - limit) / 4) : v > limit ? 0 : 1, right: Math.max(-1, Math.min(1, -err * 3)) });
        if (st.was) {
          const m = Math.hypot(c.x - st.was.x, c.z - st.was.z); st.metres += m;
          const vy = (c.y - st.was.y) / dt; const jolt = Math.abs(vy - st.vy) / dt; st.vy = vy;
          if (st.v - v > 2.5 * Math.max(1, dt * 20)) st.blows.push([+c.x.toFixed(1), +c.y.toFixed(1), +c.z.toFixed(1), Math.round((st.v - v) * 3.6), ...others(c, h)]);
          if (m > (v + 12) * dt * 1.6 + 1.5) st.blows.push([+c.x.toFixed(1), +c.y.toFixed(1), +c.z.toFixed(1), 'jump ' + m.toFixed(1)]);
          if (dt > 0.03 && jolt > st.bump) [st.bump, st.bumpAt] = [jolt, [Math.round(c.x), Math.round(c.z), Math.round(v * 3.6)]];
        }
        st.was = { ...c }; st.v = v; st.top = Math.max(st.top, v); st.slow = v < 1 ? st.slow + dt : 0; st.at = [Math.round(c.x), +c.y.toFixed(1), Math.round(c.z), Math.round(v * 3.6), +bd.toFixed(1)];
        if (st.slow > 6 || st.blows.length > 40) st.done = st.stopped = true;
      };
      if (!live) return { metres: way.length * 2 };
      const s0 = w.stream.stats();
      g.holdTime(false);
      await new Promise((done) => {
        let last = performance.now(); const end = last + 600_000;
        const tick = (now) => {
          const s = w.stream.stats(), c = p.car.position(), id = `${Math.floor(c.x / 500)}_${Math.floor(c.z / 500)}`;
          st.frames.push([now - last, s.loaded.includes(id) ? 0 : 1, st.v ?? 0, Math.round(c.x), Math.round(c.z)]);
          st.step(Math.max(0.004, (now - last) / 1000)); last = now;
          if (st.done || now > end) done(); else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      g.holdTime(true); g.setInput({ forward: 0, right: 0, handbrake: true });
      const s1 = w.stream.stats(), f = st.frames.slice(30), ms = f.map((x) => x[0]).sort((a, b) => a - b);
      const fast = f.filter((x) => x[2] > 0.85 * st.top), worst = [...f].sort((a, b) => b[0] - a[0]).slice(0, 6);
      return { metres: Math.round(st.metres), of: way.length * 2, arrived: !!st.arrived, stopped: st.stopped, top: Math.round(st.top * 3.6), seconds: Math.round(f.reduce((a, x) => a + x[0], 0) / 1000), fps: Math.round((1000 * f.length) / f.reduce((a, x) => a + x[0], 0)), median: ms[ms.length >> 1], p99: Math.round(ms[Math.floor(ms.length * 0.99)]), longest: Math.round(ms.at(-1)), over50: ms.filter((m) => m > 50).length,
        notShownUnder: f.filter((x) => x[1]).length, fpsFast: Math.round((1000 * fast.length) / fast.reduce((a, x) => a + x[0], 0)), forced: s1.forced - s0.forced, slowestTileMs: Math.round(s1.slowestMs), errors: s1.errors, worst: worst.map((x) => [Math.round(x[0]), Math.round(x[2] * 3.6), x[3], x[4]]), blows: st.blows, vehiclesSeen: st.way1.seen, wrongWay: st.way1.wrong, off: +st.off.toFixed(1), recoveries: p.car.recoveries - st.set };
    }, { line: way.line, car: o.car ?? 'racer', kmh, live: !!o.live, lanes });
    if (o.live || res.failed) { console.log(name, 'legs', JSON.stringify(way.legs), JSON.stringify(res)); results.push({ name, ...res }); continue; }
    let next = 0, shots = 0;
    for (;;) {
      const s = await page.evaluate(async () => {
        const g = window.__game, st = window.__drive;
        for (let i = 0; i < 20 && !st.done; i++) { st.step(0.05); g.advance(0.05); }
        for (let i = 0; i < 100; i++) { const q = g.world.stream.stats(); if (!q.coming && !q.missing) break; await new Promise((r) => setTimeout(r, 60)); }
        return { done: st.done, metres: st.metres, at: st.at };
      });
      if (s.metres >= next || s.done) { await page.evaluate(() => window.__game.advance(0.02)); await page.waitForTimeout(150); await page.screenshot({ path: `${o.out}/${name}-${String(shots++).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 82 }); console.log('  picture', shots - 1, Math.round(s.metres), 'm', JSON.stringify(s.at)); next += Number(o.every ?? 1000); }
      if (s.done) break;
    }
    const end = await page.evaluate(() => { const s = window.__drive, p = window.__game.player; window.__game.setInput({ forward: 0, right: 0, handbrake: true }); return { metres: Math.round(s.metres), of: s.way.length * 2, arrived: !!s.arrived, stopped: s.stopped, top: Math.round(s.top * 3.6), blows: s.blows, off: +s.off.toFixed(1), offAt: s.offAt, hardest: s.bump.toFixed(1), hardestAt: s.bumpAt, recoveries: p.car.recoveries - s.set }; });
    console.log(name, 'legs', JSON.stringify(way.legs), JSON.stringify(end)); results.push({ name, ...end });
  }
  const clean = results.filter((q) => q.arrived && !q.blows.length && !q.recoveries);
  console.log('CLEAN', clean.length, 'of', results.length, 'driven to the end without a blow or a reset; not:', results.filter((q) => !clean.includes(q)).map((q) => q.name).join(' ') || 'none');
} finally {
  writeFileSync(`${o.out}/drive.json`, JSON.stringify(results));
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10_000))]);
  server.kill();
}
process.exit(0);
