// The game as a player gets it: every part on (`?as=player`, src/core/switches.ts). The other play
// tests keep the old defaults, so this is the one look at what the plain address shows: start to
// playable, a walk and a ride in the centre in real time, a jump into the larger world, the cost of
// a picture, and no error on the way.
import { expect, test, type Page } from '@playwright/test';

const OUT = process.env.SHOTS ?? 'test-results';

/** Frame times in real time for `seconds`; with `ride` the car is taken along these points at 50 km/h. */
const watch = (page: Page, seconds: number, ride?: [number, number][]) =>
  page.evaluate(async ({ seconds, ride }) => {
    const g = (window as any).__game;
    const p = g.player;
    const w = g.world;
    const times: number[] = [];
    const v = 50 / 3.6;
    let [k, s] = [0, 0];
    const t0 = performance.now();
    let prev = await new Promise<number>((r) => requestAnimationFrame(r));
    while (performance.now() - t0 < seconds * 1000) {
      const now = await new Promise<number>((r) => requestAnimationFrame(r));
      const dt = now - prev;
      prev = now;
      times.push(dt);
      if (!ride || k + 1 >= ride.length) continue;
      const [ax, az] = ride[k]!;
      const [bx, bz] = ride[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      s += (Math.min(dt, 100) / 1000) * v;
      if (s >= len || len < 0.01) {
        [k, s] = [k + 1, 0];
        continue;
      }
      const [x, z] = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len];
      const yaw = Math.atan2(-(bx - ax), -(bz - az));
      p.car.body.setTranslation({ x, y: (w.standAt(x, z) ?? 40) + 0.6, z }, true);
      p.car.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
      p.car.body.setLinvel({ x: ((bx - ax) / len) * v, y: 0, z: ((bz - az) / len) * v }, true);
    }
    const sorted = [...times].sort((a, b) => a - b);
    const st = g.state();
    return {
      pictures: times.length, mean: +(sorted.reduce((a, b) => a + b, 0) / times.length).toFixed(1), p95: +sorted[Math.floor(times.length * 0.95)]!.toFixed(1), max: Math.round(sorted.at(-1)!),
      over33: times.filter((t) => t > 33).length, over100: times.filter((t) => t > 100).length, calls: st.renderer.calls, triangles: st.renderer.triangles, pixelRatio: st.renderer.pixelRatio,
    };
  }, { seconds, ride: ride ?? null });

test('as a player: everything on — start, walk, ride, a jump into the larger world', async ({ page }) => {
  test.setTimeout(600_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || (m.type() === 'warning' && /shader|program|WebGL|not loaded|not here/i.test(m.text()))) && problems.push(`console ${m.type()}: ${m.text().slice(0, 300)}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url().slice(0, 160)}`));
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(() => localStorage.clear());
  const t0 = Date.now();
  await page.goto(`/?start=schloss&as=player${process.env.OFF ? `&off=${process.env.OFF}` : ''}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 300_000 });
  const playable = (Date.now() - t0) / 1000;
  const start = await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    const gl = document.createElement('canvas').getContext('webgl2')!;
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    const on = Object.entries(g.switches() as Record<string, boolean>);
    return { renderer: gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) as string, off: on.filter(([, v]) => !v).map(([k]) => k), on: on.filter(([, v]) => v).length, loadMs: Math.round(g.world.stats.loadMs), loaded: g.world.stream?.stats().loaded.length ?? null };
  });
  // a walk of 10 s
  await page.evaluate(() => (window as any).__game.setInput({ forward: 1, right: 0, handbrake: false }));
  const walk = await watch(page, 10);
  await page.evaluate(() => (window as any).__game.setInput(null));
  await page.screenshot({ path: `${OUT}/player-walk.png` });
  const look = await page.evaluate(() => JSON.stringify((window as any).__game.look()).slice(0, 400));
  // a ride of 20 s along the streets of the centre at 50 km/h
  const path = await page.evaluate(() => {
    const g = (window as any).__game;
    const pts = g.route({ x: 603, z: -345 }, { x: 250, z: -850 }, { for: 'car' }).points.map((q: any) => [q.x, q.z]);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    g.placeCar(pts[0][0], pts[0][1], 0);
    return pts as [number, number][];
  });
  const ride = await watch(page, 20, path);
  await page.screenshot({ path: `${OUT}/player-ride.png` });
  // a crossing with lights: people, cars, cyclists together for 20 s; nobody may be inside a vehicle
  const crossing = await page.evaluate(async () => {
    const g = (window as any).__game;
    const me = g.state().player.position;
    const j = [...(g.signals()?.state().junctions ?? [])].sort((a: any, b: any) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0] ?? { x: 361, z: -986 };
    g.teleport(j.x + 11, j.z + 11, 315);
    const t = g.traffic();
    let [inside, most, cars, riders, frames] = [0, 0, 0, 0, 0];
    const where: string[] = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 20_000) {
      await new Promise((r) => requestAnimationFrame(r));
      frames++;
      const people = t?.people(j.x, j.z, 80) ?? [];
      const bodies = t?.near(j.x, j.z, 80) ?? [];
      most = Math.max(most, people.length);
      cars = Math.max(cars, bodies.length);
      riders = Math.max(riders, g.cyclists()?.state().list.filter((r: any) => Math.hypot(r.x - j.x, r.z - j.z) < 80).length ?? 0);
      for (const p of people) for (const [i, b] of bodies.entries()) {
        if (p.rider === i || (p.y !== undefined && b.y !== undefined && Math.abs(p.y - b.y) > 2)) continue;
        const [dx, dz] = [p.x - b.x, p.z - b.z];
        const along = -dx * Math.sin(b.heading) - dz * Math.cos(b.heading);
        const side = dx * Math.cos(b.heading) - dz * Math.sin(b.heading);
        if (Math.abs(along) < b.halfLength - 0.15 && Math.abs(side) < b.halfWidth - 0.15) {
          inside++;
          if (where.length < 4) where.push(`(${p.x.toFixed(0)},${p.z.toFixed(0)}) at ${(b.speed * 3.6).toFixed(0)} km/h`);
        }
      }
    }
    return { junction: [Math.round(j.x), Math.round(j.z)], frames, people: most, vehicles: cars, riders, inside, where };
  });
  await page.screenshot({ path: `${OUT}/player-crossing.png` });
  // the lights at night, near and from 35 m
  await page.evaluate(({ x, z }) => { const g = (window as any).__game; g.setPreset('night'); g.teleport(x + 7, z + 7, 315); }, { x: crossing.junction[0]!, z: crossing.junction[1]! });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/player-lights-night-near.png` });
  await page.evaluate(({ x, z }) => (window as any).__game.teleport(x + 25, z + 25, 315), { x: crossing.junction[0]!, z: crossing.junction[1]! });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/player-lights-night-far.png` });
  await page.evaluate(() => (window as any).__game.setPreset('day'));
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/player-lights-day-far.png` });
  // a jump far into the larger world
  const jump = await page.evaluate(async () => {
    const g = (window as any).__game;
    if (!g.world.stream) return null;
    const t = performance.now();
    g.teleport(-150, -3900, 0);
    for (let i = 0; i < 600; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const s = g.world.stream.stats();
      if (i > 5 && !s.coming && !s.going && !s.missing) break; // the loader needs a moment to notice the jump
    }
    const st = g.state();
    return { seconds: +((performance.now() - t) / 1000).toFixed(1), y: +st.player.position.y.toFixed(1), mode: st.player.mode, loaded: g.world.stream.stats().loaded.length, errors: g.world.stream.stats().errors };
  });
  const far = await watch(page, 5);
  await page.screenshot({ path: `${OUT}/player-far.png` });
  console.log(`as a player: playable after ${playable.toFixed(1)} s (world ${start.loadMs} ms, ${start.loaded} tiles), ${start.renderer}\n  ${start.on} parts on, off: ${start.off.join(', ')}\n  look after the walk ${look}\n  walk ${JSON.stringify(walk)}\n  ride ${JSON.stringify(ride)}\n  crossing ${JSON.stringify(crossing)}\n  jump ${JSON.stringify(jump)}\n  far ${JSON.stringify(far)}\n  errors: ${problems.slice(0, 8).join(' | ') || 'none'}`);
  expect(problems).toEqual([]);
  expect(crossing.inside, 'nobody is inside a moving vehicle').toBe(0);
  expect(start.loaded ?? 0, 'the larger world is loaded by distance').toBeGreaterThan(4);
});

// From playable-29 on the plain address starts the free-roam racing game (switch `street`): what a new
// player gets, the places he can drive to, and one race with rivals and traffic in real time.
test('as a player: the racing game — start, bag, places, one race in real time', async ({ page }) => {
  test.setTimeout(600_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || (m.type() === 'warning' && /shader|program|WebGL|not loaded|not here/i.test(m.text()))) && problems.push(`console ${m.type()}: ${m.text().slice(0, 300)}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url().slice(0, 160)}`));
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(() => localStorage.clear());
  const t0 = Date.now();
  await page.goto('/?as=player');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 300_000 });
  const playable = (Date.now() - t0) / 1000;
  await page.evaluate(() => (window as any).__game.start(true));
  await page.waitForTimeout(1500); // the places of the game are set in its first pictures
  const first = await page.evaluate(() => {
    const g = (window as any).__game;
    const s = g.state();
    const st = s.game.street;
    if (!st) return null;
    const kinds: Record<string, number> = {};
    for (const x of st.sites) kinds[x.kind] = (kinds[x.kind] ?? 0) + 1;
    const p = s.player.position;
    const ways = st.sites.filter((x: any) => x.kind !== 'race').map((x: any) => `${x.kind} ${x.id} ${Math.round(g.route({ x: p.x, z: p.z }, { x: x.x, z: x.z }, { for: 'car' })?.length ?? -1)} m`);
    const cars = g.player.cars().map((c: any) => { const q = c.car.position(); return `${c.kind ?? c.id ?? 'car'} at (${Math.round(q.x)},${Math.round(q.z)}), ${Math.round(Math.hypot(q.x - p.x, q.z - p.z))} m away`; });
    return { cars, hint: s.game.hint ?? null, money: s.game.money, owned: st.owned, mode: s.player.mode, at: [Math.round(p.x), Math.round(p.z)], kinds, ways, crash: g.switches().crash, lamps: document.querySelectorAll('#pursuit .lamp').length };
  });
  test.skip(!first, 'the racing game is not on');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/street-start.png` });
  // the bag as the player reads it
  await page.evaluate(() => (window as any).__game.press('bag'));
  await page.waitForTimeout(600);
  const bag = await page.evaluate(() => [...document.querySelectorAll('#menu .row, #menu li, #menu button')].map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 14));
  await page.screenshot({ path: `${OUT}/street-bag.png` });
  await page.evaluate(() => (window as any).__game.press('menuBack'));
  await page.waitForTimeout(300);
  if (await page.evaluate(() => !!(window as any).__game.state().game.menu)) await page.evaluate(() => (window as any).__game.press('bag'));
  // one race from its place, driven in real time by a simple pilot
  const race = await page.evaluate(async () => {
    const g = (window as any).__game;
    const sites = g.state().game.street.sites;
    const site = sites.find((s: any) => s.id === 'sprint-allee') ?? sites.find((s: any) => s.kind === 'race');
    g.player.placeCar(site.x, site.z, site.heading);
    g.player.swapCar('estate', site);
    g.player.enterVehicle(true);
    await new Promise((r) => setTimeout(r, 500));
    g.press('interact');
    await new Promise((r) => setTimeout(r, 400));
    const menu = g.state().game.menu;
    for (let i = 0; i < 40 && g.state().game.menu?.selected !== 'start'; i++) { g.press('menuDown'); await new Promise((r) => setTimeout(r, 60)); }
    g.press('menuConfirm');
    const times: number[] = [];
    let [stuck, lamps, rivals, near, phase] = [0, 0, 0, 0, ''];
    const t0 = performance.now();
    let prev = await new Promise<number>((r) => requestAnimationFrame(r));
    while (performance.now() - t0 < 150_000) {
      const now = await new Promise<number>((r) => requestAnimationFrame(r));
      const dt = now - prev;
      prev = now;
      const r = g.state().game.street.race;
      if (!r) break;
      phase = r.phase;
      if (r.phase === 'run') times.push(dt);
      const p = g.player.getPosition();
      const car = g.player.cars()[0].car;
      const v = g.player.getSpeed();
      const h = car.heading();
      let [ax, az] = [r.aim.x, r.aim.z];
      const around = g.traffic()?.near(p.x, p.z, 45) ?? [];
      rivals = Math.max(rivals, r.rivals.length);
      near = Math.max(near, around.length);
      for (const o of [...r.rivals, ...around]) {
        const [dx, dz] = [o.x - p.x, o.z - p.z];
        const along = -Math.sin(h) * dx - Math.cos(h) * dz;
        const across = Math.cos(h) * dx - Math.sin(h) * dz;
        if (along < -3 || along > 28 || Math.abs(across) > 2.6 || o.speed > v + 2) continue;
        const k = across > 0 ? -1 : 1;
        ax += Math.cos(h) * 3.2 * k;
        az -= Math.sin(h) * 3.2 * k;
        break;
      }
      const want = Math.atan2(-(ax - p.x), -(az - p.z));
      const err = Math.atan2(Math.sin(want - h), Math.cos(want - h));
      const limit = Math.min(Math.sqrt(4.2 * Math.max(10, r.bend)), Math.abs(err) > 0.5 ? 9 : Math.abs(err) > 0.25 ? 15 : Math.abs(err) > 0.12 ? 24 : 70);
      stuck = v < 1 && r.phase === 'run' ? stuck + dt / 1000 : 0;
      const back = stuck > 2 && stuck < 4.5;
      if (stuck > 5) stuck = 0;
      g.setInput({ forward: back ? -1 : v > limit ? (v > limit + 3 ? -1 : 0) : 1, right: Math.max(-1, Math.min(1, -err * 2.5)) * (back ? -1 : 1) });
      lamps = Math.max(lamps, document.querySelectorAll('#pursuit .lamp.on').length);
    }
    g.setInput(null);
    const sorted = [...times].sort((a, b) => a - b);
    const st = g.state();
    return {
      race: site.id, list: menu?.id ?? null, ended: !st.game.street.race, phase, seconds: +(times.reduce((a, b) => a + b, 0) / 1000).toFixed(0), result: st.game.menu?.id ?? null, heading: (document.querySelector('#menu .title')?.textContent ?? '').trim(),
      money: st.game.money, broken: st.game.street.broken, rivals, trafficNear: near, starsLit: lamps,
      pictures: times.length, mean: times.length ? +(sorted.reduce((a, b) => a + b, 0) / times.length).toFixed(1) : 0, p95: +(sorted[Math.floor(times.length * 0.95)] ?? 0).toFixed(1), max: Math.round(sorted.at(-1) ?? 0),
      over33: times.filter((t) => t > 33).length, over100: times.filter((t) => t > 100).length, calls: st.renderer.calls, triangles: st.renderer.triangles,
    };
  });
  await page.screenshot({ path: `${OUT}/street-race-end.png` });
  const look = await page.evaluate(() => { const l = (window as any).__game.look(); return { quality: l.quality, measured: l.measured }; });
  console.log(`as a player, racing: playable after ${playable.toFixed(1)} s\n  start ${JSON.stringify(first)}\n  bag ${JSON.stringify(bag)}\n  race ${JSON.stringify(race)}\n  look ${JSON.stringify(look)}\n  errors: ${problems.slice(0, 8).join(' | ') || 'none'}`);
  expect(problems).toEqual([]);
  expect(race.list, 'the race list opens at its place').toBe(`race:${race.race}`);
});
