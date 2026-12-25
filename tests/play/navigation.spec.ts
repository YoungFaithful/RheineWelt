// Navigation: the way of the one route service (src/world/routing/) leads to the goal, with the
// game's own walker and car, by real inputs. Seeded places all over the world, not picked ones.
import { expect, test, type Page } from '@playwright/test';

/** Trips on foot and by car; TRIPS=2 for a short look. */
const TRIPS = Number(process.env.TRIPS) || 6;

interface Trip {
  from: number[];
  to: number[];
  arrived: boolean;
  end: number[];
  gap: number;
  length: number;
  seconds: number;
  plans: number;
  recoveries: number;
}

/** Follows the way to the way-point: driving where it says so, then on foot. */
const travel = (page: Page, mode: 'foot' | 'car', from: number[], to: number[]) =>
  page.evaluate(
    ({ mode, from, to }): Trip => {
      const g = (window as any).__game;
      const nav = () => g.state().game.navigation;
      g.events.emit('waypoint.changed', { target: null });
      if (g.player.mode === 'car') g.player.exitVehicle();
      g.teleport(from[0], from[1], 0);
      g.advance(0.3);
      if (mode === 'car') {
        // the car stands at the road, as he left it
        const road = g.route({ x: from[0], z: from[1] }, { x: to[0], z: to[1] }, { for: 'car' }).points;
        const next = road.find((p: any) => Math.hypot(p.x - road[0].x, p.z - road[0].z) > 3) ?? road[1];
        g.placeCar(road[0].x, road[0].z, (Math.atan2(next.x - road[0].x, -(next.z - road[0].z)) * 180) / Math.PI);
        g.teleport(road[0].x + 2.5, road[0].z, 0);
        g.advance(0.3);
        g.player.enterVehicle(true);
        g.advance(0.5);
      }
      const plansBefore = nav().plans;
      g.events.emit('waypoint.changed', { target: { x: to[0], z: to[1] } });
      const length = nav().way.length;
      const recoveriesBefore = g.state().player.car.recoveries;
      const pos = () => {
        const p = g.state().player;
        return p.mode === 'car' ? p.car : p.walker;
      };
      /** The point so many metres further on, and what is left to where this mode ends. */
      const look = (metres: number) => {
        const { points, left, length, parts } = nav().way;
        let s = length - left + metres;
        let at = points[points.length - 1];
        for (let i = 0; i + 1 < points.length; i++) {
          const d = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
          if (s <= d) {
            const t = d > 0 ? s / d : 0;
            at = { x: points[i].x + (points[i + 1].x - points[i].x) * t, z: points[i].z + (points[i + 1].z - points[i].z) * t };
            break;
          }
          s -= d;
        }
        let walked = 0;
        for (let k = parts.length - 1; k >= 0 && parts[k].profile === 'walk'; k--) walked += parts[k].length;
        return { at, left: left - (g.player.mode === 'car' ? walked : 0) };
      };
      /** On a street wide enough one drives on its right half. */
      const beside = (a: any, b: any) => {
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const width = g.nearestRoad(a.x, a.z, { for: 'car', maxDistance: 5 })?.width ?? 0;
        return len < 0.1 || width < 5 ? a : { x: a.x - ((b.z - a.z) / len) * (width / 4), z: a.z + ((b.x - a.x) / len) * (width / 4) };
      };
      let [seconds, best, stuck] = [0, Infinity, 0];
      while (stuck < 14 && seconds < 900) {
        const p = pos();
        const driving = g.player.mode === 'car';
        const v = driving ? Math.max(0, p.speed) : 0;
        const { at, left } = look(driving ? 4 + v * 0.45 : 1.5);
        if (left < (driving ? 4 : 1.5)) {
          if (!driving) break;
          g.setInput({ forward: 0, right: 0, handbrake: true });
          g.advance(2);
          g.player.exitVehicle();
          g.advance(0.3);
          [best, stuck] = [Infinity, 0];
          if (Math.hypot(to[0]! - pos().x, to[1]! - pos().z) < 6) break;
          continue;
        }
        if (driving) {
          const turn = (q: any) => {
            const e = Math.atan2(-(q.x - p.x), -(q.z - p.z)) - p.heading;
            return Math.atan2(Math.sin(e), Math.cos(e));
          };
          const e = turn(beside(at, look(5 + v * 0.45).at));
          const limit = Math.max(3, 12 - 11 * Math.max(Math.abs(e), Math.abs(turn(look(6 + v * 1.6).at))));
          g.setInput({ forward: v < limit ? 0.8 : v > limit + 1 ? -0.8 : 0, right: -Math.max(-1, Math.min(1, e * 2.8)), handbrake: false });
          g.advance(0.05);
          seconds += 0.05;
        } else {
          g.setCamera({ compassDeg: (Math.atan2(at.x - p.x, -(at.z - p.z)) * 180) / Math.PI });
          // something small in the way (a sign, his own car): a few steps to one side, then to the other
          const side = stuck > 0.6 && stuck % 2 < 1.2 ? (Math.floor(stuck / 2) % 2 ? 1 : -1) : 0;
          g.setInput({ forward: side ? 0.1 : 1, right: side, run: true });
          g.advance(0.1);
          seconds += 0.1;
        }
        if (left < best - 0.5) [best, stuck] = [left, 0];
        else stuck += driving ? 0.05 : 0.1;
      }
      g.setInput(null);
      const p = pos();
      const gap = Math.hypot(to[0]! - p.x, to[1]! - p.z);
      return {
        from, to, arrived: (stuck < 14 && seconds < 900) || gap < 4, end: [+p.x.toFixed(1), +p.z.toFixed(1)], gap: +gap.toFixed(1), length: Math.round(length), seconds: Math.round(seconds), plans: nav().plans - plansBefore, recoveries: g.state().player.car.recoveries - recoveriesBefore,
      };
    },
    { mode, from, to },
  );

test('navigation: walker and car follow the way to the goal', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
  });
  // seeded places out of doors that a way leads up to
  const pairs = await page.evaluate((trips) => {
    const g = (window as any).__game;
    let a = 7;
    const random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const b = g.world.bounds;
    const place = () => [Math.round(b.x0 + 20 + random() * (b.x1 - b.x0 - 40)), Math.round(b.z0 + 20 + random() * (b.z1 - b.z0 - 40))];
    const out: Record<string, number[][][]> = { foot: [], car: [] };
    for (const mode of ['foot', 'car']) {
      while (out[mode]!.length < trips) {
        const [p, q] = [place(), place()];
        const r = g.route({ x: p[0], z: p[1] }, { x: q[0], z: q[1] }, { for: mode });
        if (r.startClear && r.endClear && r.length > 150) out[mode]!.push([p, q]);
      }
    }
    return out;
  }, TRIPS);
  const failed: string[] = [];
  for (const mode of ['foot', 'car'] as const) {
    for (const [from, to] of pairs[mode]!) {
      const t = await travel(page, mode, from!, to!);
      console.log(`${mode}: ${JSON.stringify(t)}`);
      if (!t.arrived || t.gap > 25 || t.recoveries) failed.push(`${mode}: ${JSON.stringify(t)}`);
      expect(t.plans, 'plans at the start, when getting out, and seldom else').toBeLessThan(8);
    }
  }
  const nav = await page.evaluate(() => (window as any).__game.state().game.navigation);
  console.log(`navigation: ${nav.plans} plans, mean ${(nav.totalMs / nav.plans).toFixed(1)} ms, slowest ${nav.worstMs.toFixed(1)} ms, ${JSON.stringify(nav.reasons)}`);
  expect(failed).toEqual([]);
  expect(errors).toEqual([]);
});

test('navigation: radar, map and arrows show the same way on foot and in the car', async ({ page }) => {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.placeCar(354, -810, 180);
    g.teleport(356.5, -810, 180);
    g.advance(0.3);
  });
  // the way-point is set on the map, as the player does it
  await page.keyboard.press('KeyM');
  await page.locator('#map').waitFor();
  await page.waitForTimeout(400); // the map draws itself first
  await page.mouse.click(900, 560);
  await page.waitForTimeout(150);
  await page.keyboard.press('KeyM');
  const look = (what: string) =>
    page.evaluate((what) => {
      const g = (window as any).__game;
      if (what === 'car') g.player.enterVehicle(true);
      if (what === 'out') g.player.exitVehicle();
      if (what === 'left') g.teleport(300, -500, 180);
      g.advance(what === 'left' ? 1.5 : 0.3);
      const { navigation: n, route } = g.state().game;
      const m = g.map();
      return { what, waypoint: m.waypoint, reasons: { ...n.reasons }, use: n.way?.use, target: n.way?.target, way: n.way?.length ?? 0, arrows: route?.length ?? 0, map: m.way?.length ?? 0, onMap: m.routes, onRadar: m.radar.routes, parts: n.way?.parts.map((p: any) => p.profile) };
    }, what);
  const seen = [];
  for (const what of ['foot', 'car', 'out', 'left', 'still']) {
    const s = await look(what);
    seen.push(s);
    console.log(JSON.stringify(s));
    if (process.env.SHOTS && (what === 'foot' || what === 'car')) {
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${process.env.SHOTS}/way-${what}.png` });
    }
    expect(s.way).toBeGreaterThan(100);
    expect(s.map).toBeCloseTo(s.way, 3);
    expect(s.arrows).toBeCloseTo(s.way, 3);
    expect(s.onRadar).toEqual(['way']);
    expect(s.target!.x).toBeCloseTo(s.waypoint.x, 3);
  }
  const [foot, car, out, left, still] = seen as [any, any, any, any, any];
  expect([foot.use, car.use, out.use]).toEqual(['walk', 'car', 'walk']);
  expect(out.reasons.vehicle).toBe(2);
  expect(left.reasons.left).toBe(1);
  expect(still.reasons, 'nothing to plan while standing still').toEqual(left.reasons);
});
