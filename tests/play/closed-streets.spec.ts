// Streets closed for an event (docs/contracts/closed-streets.md) in the running game, at the boulevard: traffic, parked cars, trams
// and the way of a car keep out, and all come back. SHOTS=<folder> keeps two pictures.
import { expect, test } from '@playwright/test';
import { loaded, open } from './_driver';

/* eslint-disable @typescript-eslint/no-explicit-any */
const CLOSED = {
  streets: [{ name: 'Königsallee', from: [-6090, -8250], to: [-6100, -7990], wide: 45 }],
  areas: [[-6130, -7988, -6060, -7986, -6060, -7955, -6130, -7955]], // the crossing at the south end, with the tram
  trams: true,
};

test('closed streets', async ({ page }) => {
  test.setTimeout(800_000);
  const problems = await open(page);
  await page.evaluate(() => (window as any).__game.teleport(-6072, -8050, 180));
  await loaded(page);
  const look = () =>
    page.evaluate((box) => {
      const g = (window as any).__game;
      const c = g.closures.list[0];
      const inside = (x: number, z: number): boolean => (c ? c.inside(x, z) : (x > -6070 && x < -6055 && z > -8235 && z < -8000) || (x > -6130 && x < -6112 && z > -8235 && z < -8000) || (x > box[0] && x < box[2] && z > box[1] && z < box[7]));
      const parts = g.traffic().sim.vehicles.flatMap((v: any) => v.boxes().filter((b: any) => b.solid !== false).map((b: any) => ({ rail: !!v.kind.rail, bicycle: !!v.kind.bicycle, inside: inside(b.x, b.z) })));
      const n = (f: (p: any) => boolean): number => parts.filter((p: any) => p.inside && f(p)).length;
      const parked = g.parked.near(-6095, -8110, 200).filter((p: any) => inside(p.x, p.z)).length;
      const way = g.route({ x: -6068, z: -7940 }, { x: -6058, z: -8300 }, { for: 'car' });
      const through = way.parts.filter((p: any) => p.profile === 'car').flatMap((p: any) => p.points).filter((p: any) => inside(p.x, p.z)).length;
      return { cars: n((p) => !p.rail && !p.bicycle), bicycles: n((p) => p.bicycle), trams: n((p) => p.rail), all: g.traffic().sim.vehicles.length, parked, way: Math.round(way.length), through };
    }, CLOSED.areas[0]!);
  const pass = (seconds: number) =>
    page.evaluate((s) => {
      const g = (window as any).__game;
      for (let i = 0; i < s; i++) g.advance(1);
    }, seconds);
  const most = async (seconds: number) => {
    const sum = { cars: 0, bicycles: 0, trams: 0 };
    for (let i = 0; i < seconds; i += 5) {
      await pass(5);
      const l = await look();
      for (const k of ['cars', 'bicycles', 'trams'] as const) sum[k] += l[k];
    }
    return sum;
  };
  const picture = async (name: string) => {
    await page.waitForTimeout(700);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.jpg`, type: 'jpeg', quality: 85 });
  };
  const before = await look();
  const busy = await most(120);
  await picture('open');
  const ms = await page.evaluate((spec) => {
    const g = (window as any).__game;
    const t = performance.now();
    g.closures.close('test', spec);
    return performance.now() - t;
  }, CLOSED);
  const closed = await look();
  await pass(20); // a tram may still have been on its way out
  const quiet = await most(240);
  await picture('closed');
  const back = await page.evaluate(() => {
    const g = (window as any).__game;
    const t = performance.now();
    g.closures.open('test');
    return performance.now() - t;
  });
  const after = await look();
  const again = await most(240);
  console.log(JSON.stringify({ before, busy, ms, closed, quiet, back, after, again }, null, 1));
  expect(before.parked).toBeGreaterThan(0);
  expect(busy.cars).toBeGreaterThan(0);
  expect([closed.cars, closed.parked, closed.through]).toEqual([0, 0, 0]);
  expect(quiet).toEqual({ cars: 0, bicycles: 0, trams: 0 });
  expect([after.parked, after.way]).toEqual([before.parked, before.way]);
  expect(again.cars).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});
