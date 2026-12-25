// Moving traffic (switch `traffic`) in the running game at a main road: it keeps its lanes and its
// distance, waits for the player on foot and in his car, and costs little. TRAFFIC=short runs one
// minute and the pictures only; SHOTS=<folder> keeps them.
import { expect, test, type Page } from '@playwright/test';

const SECONDS = process.env.TRAFFIC === 'short' ? 60 : 180;
const PLACE = { x: 300, z: -640 }; // Urdenbacher Allee
interface Car { id: number; kind: string; x: number; y: number; z: number; heading: number; speed: number; reason: string; line: string | null; box: { x: number; z: number; heading: number; halfLength: number; halfWidth: number } }
interface State { vehicles: number; hits: number; near: number; far: number; meshes: number; bodies: number; list: Car[] }

const ready = async (page: Page, address: string): Promise<void> => {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(address);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
  });
};
const state = (page: Page): Promise<State> => page.evaluate(() => (window as any).__game.traffic().state());
const stand = (page: Page, metres: number): Promise<void> =>
  page.evaluate(({ x, z, metres }) => {
    const g = (window as any).__game;
    // beside the main road, looking along it
    const r = g.world.roadSpots(x, z, { for: 'car', maxDistance: 120 }).filter((p: any) => /primary|secondary|tertiary/.test(p.class)).sort((a: any, b: any) => a.distance - b.distance)[0];
    const [fx, fz] = [-Math.sin(r.heading), -Math.cos(r.heading)];
    g.teleport(r.x - fz * metres, r.z + fx * metres, (-r.heading * 180) / Math.PI);
    g.placeCar(r.x - fz * (metres + 5), r.z + fx * (metres + 5), (-r.heading * 180) / Math.PI);
    g.advance(1);
  }, { ...PLACE, metres });

test('traffic at a main road', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ready(page, '/?on=traffic');
  await stand(page, 6);
  await page.waitForTimeout(3000); // the vehicle files
  const seen = await page.evaluate(async (seconds) => {
    const g = (window as any).__game;
    const t = g.traffic();
    let [most, moved, popped, offLane, onHouse] = [0, 0, 0, 0, 0];
    let nearest = Infinity;
    const kinds = new Set<string>();
    let before = new Map<number, any>(t.state().list.map((v: any) => [v.id, v]));
    const start = new Map(before);
    for (let i = 0; i < seconds * 5; i++) {
      g.advance(0.2);
      const list = t.state().list;
      const now = new Map<number, any>(list.map((v: any) => [v.id, v]));
      for (const [id, v] of now) if (!before.has(id) && t.sees(v.x, v.z)) popped++;
      for (const [id, v] of before) if (!now.has(id) && t.sees(v.x, v.z)) popped++;
      before = now;
      most = Math.max(most, list.filter((v: any) => !v.line).length);
      for (const v of list) {
        kinds.add(v.kind);
        const road = g.world.roadSpots(v.x, v.z, { for: 'car', maxDistance: 12 });
        // a bridge is not among the roads on the ground; a tight corner may be cut by a hand's breadth
        if (!v.line && !g.world.deckPoint(v.x, v.z) && !road.some((r: any) => r.distance <= r.width / 2 + 0.3)) offLane++;
        if (g.world.surfaceAt(v.x, v.z) === 11) onHouse++;
        for (const o of list) {
          if (o.id <= v.id || v.speed < 1 || Math.cos(o.heading - v.heading) < 0.9) continue;
          const [dx, dz] = [o.x - v.x, o.z - v.z];
          const along = Math.abs(dx * Math.sin(v.heading) + dz * Math.cos(v.heading));
          const across = Math.abs(dx * Math.cos(v.heading) - dz * Math.sin(v.heading));
          if (across < 1) nearest = Math.min(nearest, along - v.box.halfLength - o.box.halfLength);
        }
      }
    }
    for (const [id, v] of before) if (start.has(id)) moved += Math.hypot(v.x - start.get(id)!.x, v.z - start.get(id)!.z);
    return { most, moved, popped, offLane, onHouse, nearest, kinds: [...kinds] };
  }, SECONDS);
  const s = await state(page);
  console.log(JSON.stringify({ ...seen, ...s, list: s.list.length }));
  const cost = async (): Promise<unknown> => page.evaluate(async () => {
    const g = (window as any).__game;
    const gl = document.createElement('canvas').getContext('webgl2')!;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    g.setQuality('medium');
    g.holdTime(false);
    await new Promise((r) => setTimeout(r, 1500));
    const m = await g.measureFrames(6);
    const { cpuMs, renderer } = g.state();
    g.holdTime(true);
    return { ...m, cpuMs, calls: renderer.calls, triangles: renderer.triangles, renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL) };
  });
  console.log('frames, traffic on:', JSON.stringify(await cost()));
  if (process.env.SHOTS) {
    // the moment with the most vehicles near
    await page.evaluate(() => {
      const g = (window as any).__game;
      for (let i = 0; i < 120 && g.traffic().state().near < 2; i++) g.advance(0.25);
    });
    await page.screenshot({ path: `${process.env.SHOTS}/traffic-day.png` });
    await page.evaluate(() => {
      const g = (window as any).__game;
      g.setPreset('night');
      for (let i = 0; i < 160 && (i < 4 || g.traffic().state().near < 1); i++) g.advance(0.25);
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.SHOTS}/traffic-night.png` });
    await page.evaluate(() => (window as any).__game.setPreset('day'));
  }
  expect(errors).toEqual([]);
  expect(seen.most).toBeGreaterThan(5);
  expect(seen.most).toBeLessThanOrEqual(30);
  expect(seen.moved).toBeGreaterThan(20);
  expect(seen.popped).toBe(0);
  expect(seen.offLane).toBe(0);
  expect(seen.onHouse).toBe(0);
  expect(seen.nearest).toBeGreaterThan(2);

  // somebody in the lane: the next car stops and waits, on foot as well as in the car
  for (const how of ['foot', 'car'] as const) {
    const waits = await page.evaluate((how) => {
      const g = (window as any).__game;
      const t = g.traffic();
      for (let i = 0; i < 240; i++) {
        g.advance(0.25);
        // a car that comes on a straight road, 25 to 45 m before somebody stands there
        const v = t.sim.vehicles.find((k: any) => !k.service && k.v > 5 && Math.hypot(k.x - 300, k.z + 640) < 150 && k.path.length > k.s + 45 && !k.path.crossings.some((c: any) => c.in < k.s + 45) && k.ahead.gap === Infinity);
        if (!v) continue;
        const p = { x: 0, z: 0, y: null };
        v.path.at(v.s + 34, p);
        if (how === 'foot') g.teleport(p.x, p.z);
        else {
          g.placeCar(p.x, p.z, (-v.heading * 180) / Math.PI + 90);
          g.player.enterVehicle(true);
        }
        const hits = t.sim.count.hits;
        let least = Infinity;
        for (let k = 0; k < 60; k++) {
          g.advance(0.2);
          const me = g.state().player.position;
          const b = v.body();
          const [dx, dz] = [me.x - b.x, me.z - b.z];
          least = Math.min(least, Math.hypot(dx, dz) - b.halfLength);
        }
        return { how, speed: v.v, reason: v.reason, least, hits: t.sim.count.hits - hits };
      }
      return null;
    }, how);
    console.log(JSON.stringify(waits));
    expect(waits, 'a car came').not.toBeNull();
    expect(waits!.speed).toBeLessThan(0.1);
    expect(waits!.least).toBeGreaterThan(0.2);
    expect(waits!.hits).toBe(0);
  }

  await ready(page, '/?off=traffic');
  await stand(page, 6);
  expect(await page.evaluate(() => (window as any).__game.traffic())).toBeNull();
  console.log('frames, traffic off:', JSON.stringify(await cost()));
  expect(errors).toEqual([]);
});
