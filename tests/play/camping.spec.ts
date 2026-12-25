// Camping in the running game: pitch, sit, sleep to the morning, sausages, pack up; the roof tent of the off-roader; a race says no.
// PICTURES=<folder> also keeps pictures.
import { existsSync, mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { game, loaded, open, press } from './_driver';

/* eslint-disable @typescript-eslint/no-explicit-any */
test.skip(!existsSync('public/world-full/manifest.json'), 'needs the larger world');
test.use({ viewport: { width: 1920, height: 1080 } });
const OUT = process.env['PICTURES'];
if (OUT) mkdirSync(OUT, { recursive: true });

const camp = async (page: Page) => (await game(page)).street.camp;
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
/** Lets the fire burn for a moment, then a picture. */
async function shot(page: Page, name: string): Promise<void> {
  if (!OUT) return;
  await advance(page, 3);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 88 });
}
async function choose(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 12; i++) {
    if ((await game(page)).menu?.selected === id) return void (await press(page, 'menuConfirm'));
    await press(page, 'menuDown');
  }
  throw new Error(`no row ${id}: ${JSON.stringify((await game(page)).menu)}`);
}
const hour = (page: Page) => page.evaluate(() => (window as any).__game.game.street.date());
/** By car to the pitch, as one comes from the track. */
async function arrive(page: Page, s: { x: number; z: number }): Promise<void> {
  const put = () =>
    page.evaluate(([x, z]) => {
      const g = (window as any).__game;
      const r = g.nearestRoad(x, z, { for: 'car', maxDistance: 60 }) ?? { x: x + 8, z, heading: 0 };
      const k = Math.min(1, 9 / Math.hypot(r.x - x, r.z - z));
      const at = { x: x + (r.x - x) * k, z: z + (r.z - z) * k };
      if (g.player.mode !== 'car') g.player.placeCar(at.x, at.z, r.heading), g.player.enterVehicle(true);
      if (g.player.mode !== 'car') g.player.enterCar(g.player.cars()[0].id);
      g.player.teleport(at.x, at.z, r.heading);
      g.advance(1);
    }, [s.x, s.z] as const);
  await put();
  await loaded(page);
  await put();
}
const clockTo = (page: Page, h: number) =>
  page.evaluate((h) => {
    const g = (window as any).__game;
    for (let s = 0; s < 3600; s += 10) {
      g.game.street.test.clock(s);
      if (g.game.street.date().hour === h) break;
    }
    g.advance(3);
  }, h);

const SITES = { nordstrand: { x: 1546, z: -4906 }, kaempe: { x: -760, z: 140 } };

for (const [id, at] of Object.entries(SITES)) {
  test(`a night at ${id}`, async ({ page }) => {
    const problems = await open(page, 'traffic,walkers');
    await arrive(page, at);
    await clockTo(page, 15);
    expect((await game(page)).hint).toContain('Zelt aufschlagen');
    await shot(page, `${id}-0-empty`);
    await press(page, 'interact');
    await advance(page, 1);
    let c = await camp(page);
    expect(c.camp).toMatchObject({ site: id, built: true });
    expect((await game(page)).street.broken).toBe(false);
    const view = async (name: string) => {
      await page.evaluate((k) => {
        const g = (window as any).__game;
        const p = (lx: number, lz: number) => [k.x + Math.cos(k.heading) * lx + Math.sin(k.heading) * lz, k.z - Math.sin(k.heading) * lx + Math.cos(k.heading) * lz];
        const [x, z] = p(5.5, 6.5);
        g.freeCamera([x, g.world.standAt(x, z) + 2.6, z], [k.x, g.world.standAt(k.x, k.z) + 0.6, k.z]);
      }, c.camp);
      await shot(page, name);
      await page.evaluate(() => (window as any).__game.freeCamera(null));
    };
    await view(`${id}-1-day`);

    // sits, looks, night
    await clockTo(page, 22);
    await view(`${id}-2-night`);
    await press(page, 'interact');
    await choose(page, 'camp-sit');
    expect((await camp(page)).seated).toBe(true);
    await shot(page, `${id}-3-seat-night`);

    // sausages: each turned when it is golden
    await press(page, 'fire');
    await advance(page, 0.5);
    if ((await game(page)).menu === null) await press(page, 'fire');
    await choose(page, 'camp-grill');
    await page.evaluate(() => {
      const g = (window as any).__game;
      for (let i = 0; i < 1500; i++) {
        const s = g.state().game.street.camp.grill;
        if (!s || s.over || (i > 40 && s.sides.length === 3 && s.heat > 0.5)) break;
        if (s.heat > 0.68) g.press('fire');
        g.advance(1 / 30);
      }
    });
    if (OUT) await page.waitForTimeout(1200), await page.screenshot({ path: `${OUT}/${id}-4-grill.jpg`, type: 'jpeg', quality: 88 });
    await page.evaluate(() => {
      const g = (window as any).__game;
      for (let i = 0; i < 1500; i++) {
        const s = g.state().game.street.camp.grill;
        if (!s || s.over) break;
        if (s.heat > 0.68) g.press('fire');
        g.advance(1 / 30);
      }
      g.advance(1);
    });
    expect((await camp(page)).golden).toBeGreaterThanOrEqual(5);
    await press(page, 'decline');
    expect((await camp(page)).grill).toBeNull();

    // the night
    const before = await hour(page);
    await advance(page, 0.6);
    await press(page, 'fire');
    await choose(page, 'camp-sleep');
    await advance(page, 1.2);
    expect(await page.locator('#night').evaluate((e) => (e as HTMLElement).style.opacity)).toBe('1');
    await advance(page, 2.5);
    c = await camp(page);
    expect(c).toMatchObject({ sleeping: false, nights: 1, seated: true });
    const after = await hour(page);
    expect(after.day).not.toBe(before.day);
    expect(after).toMatchObject({ hour: 9 });
    expect(await page.evaluate(() => (window as any).__game.save.get('street').camp)).toMatchObject({ site: id, nights: 1 });
    await shot(page, `${id}-5-morning`);

    // up, and everything away
    await press(page, 'decline');
    expect((await camp(page)).seated).toBe(false);
    await press(page, 'interact');
    await choose(page, 'camp-strike');
    await advance(page, 0.5);
    expect((await camp(page)).camp).toBeNull();
    expect((await game(page)).hint).toContain('Zelt aufschlagen');
    await shot(page, `${id}-6-packed`);
    expect(problems).toEqual([]);
  });
}

test('the roof tent opens where the off-roader stands level, and folds when it drives off', async ({ page }) => {
  const problems = await open(page, 'traffic,walkers');
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.player.swapCar('suv_turbo', { x: -760, z: 140, heading: 0 });
  });
  await arrive(page, { x: -752, z: 160 });
  await clockTo(page, 21);
  await advance(page, 2);
  expect((await game(page)).hint).toMatch(/Dachzelt|aufschlagen/);
  await press(page, 'decline');
  await advance(page, 1);
  let c = await camp(page);
  expect(c.camp?.roof).toBeTruthy();
  await press(page, 'interact');
  await choose(page, 'camp-sit');
  await shot(page, 'roof-night');
  await press(page, 'decline');
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.player.enterCar(g.player.cars()[0].id);
    g.setInput({ forward: 1, right: 0 });
    g.advance(2);
    g.setInput(null);
  });
  c = await camp(page);
  expect(c.camp).toBeNull();
  expect(problems).toEqual([]);
});

test('a car gets from the last street to every pitch, with its own wheels', async ({ page }) => {
  test.setTimeout(900_000);
  await open(page, 'traffic,walkers,cyclists');
  const sites = await page.evaluate(() => (window as any).__game.game.street.test.camps());
  const got: string[] = [];
  for (const s of sites) {
    // where the way for cars ends, then on along paths and over the meadow
    const starts = await page.evaluate((s) => {
      const g = (window as any).__game;
      const w = g.route({ x: 300, z: -900 }, { x: s.x, z: s.z }, { for: 'car' }).points;
      // a good way back along it, so that a pitch right at the road is driven to as well
      let i = w.length - 1;
      while (i > 0 && Math.hypot(w[i].x - s.x, w[i].z - s.z) < 60) i--;
      const starts = [{ x: w[i].x, z: w[i].z, straight: false, road: w.slice(i + 1).map((p: any) => ({ x: p.x, z: p.z })) }];
      // the end may be a bollard: then from the other roads around, straight over the meadow
      for (let a = 0; a < 8; a++) {
        const r = g.nearestRoad(s.x + 60 * Math.cos(a * 0.785), s.z + 60 * Math.sin(a * 0.785), { for: 'car', maxDistance: 25 });
        if (r && Math.hypot(r.x - s.x, r.z - s.z) > 30) starts.push({ x: r.x, z: r.z, straight: true, road: [] });
      }
      return starts;
    }, s);
    let left = 99;
    for (const from of starts) {
      if (left < 13) break;
      await page.evaluate((p) => {
        const g = (window as any).__game;
        if (g.player.mode !== 'car') g.player.enterCar(g.player.cars()[0].id);
        g.player.teleport(p.x, p.z, 0);
        g.advance(0.2);
      }, from);
      await loaded(page);
      const end = await page.evaluate(([from, s]) => {
        const g = (window as any).__game;
        const end = from.road[from.road.length - 1] ?? from;
        const way = [...(from.straight ? [] : [...from.road, ...g.route(end, s, { for: 'foot' }).points]), { x: s.x, z: s.z }];
        const first = way.find((p: any) => Math.hypot(p.x - from.x, p.z - from.z) > 3) ?? s;
        g.player.teleport(from.x, from.z, Math.atan2(-(first.x - from.x), -(first.z - from.z)));
        let k = 0;
        let stuck = 0;
        let back = 0;
        let t = 0;
        for (; t < (from.straight ? 40 : 240); t += 0.1) {
          const p = g.player.getPosition();
          if (Math.hypot(s.x - p.x, s.z - p.z) < 12) break;
          while (k < way.length - 1 && Math.hypot(way[k].x - p.x, way[k].z - p.z) < 6) k++;
          const h = g.player.getHeading();
          const want = Math.atan2(-(way[k].x - p.x), -(way[k].z - p.z));
          const err = Math.atan2(Math.sin(want - h), Math.cos(want - h));
          const v = g.player.getSpeed();
          stuck = v < 0.4 ? stuck + 0.1 : 0;
          if (stuck > 1.5 && back <= 0) (back = 2), (stuck = 0);
          back -= 0.1;
          g.setInput({ forward: back > 0 ? -1 : v > (Math.abs(err) > 0.5 ? 3 : 7) ? 0 : 0.7, right: Math.max(-1, Math.min(1, -err * 2)) * (back > 0 ? -1 : 1) });
          g.advance(0.1);
        }
        g.setInput(null);
        const p = g.player.getPosition();
        return { left: Math.round(Math.hypot(s.x - p.x, s.z - p.z)), seconds: Math.round(t), at: [Math.round(p.x), Math.round(p.z)], hint: '' };
      }, [from, s] as const);
      await advance(page, 2);
      got.push(`${s.id}: from ${Math.round(from.x)},${Math.round(from.z)} (${Math.round(Math.hypot(from.x - s.x, from.z - s.z))} m) -> ${end.left} m left after ${end.seconds} s at ${end.at}`);
      console.log(got[got.length - 1]);
      left = end.left;
    }
    if (left < 13) continue;
    got.push(`FAIL ${s.id}`);
    if (OUT) await page.waitForTimeout(1500), await page.screenshot({ path: `${OUT}/stuck-${s.id}.jpg`, type: 'jpeg', quality: 80 });
  }
  expect(got.filter((l) => l.startsWith('FAIL'))).toEqual([]);
});

for (const [id, at] of Object.entries(SITES)) {
  test(`at the water of ${id}: a fish and five stones`, async ({ page }) => {
    const problems = await open(page, 'traffic,walkers');
    await arrive(page, at);
    await clockTo(page, 15);
    await press(page, 'interact');
    await advance(page, 1);
    await press(page, 'interact');
    await choose(page, 'camp-water');
    await choose(page, 'water-fish');
    await advance(page, 0.6);
    const water = async () => (await camp(page)).water;
    expect((await water()).phase).toBe('ready');
    // until one is landed: far casts, strike at the bite, let go when it pulls
    const until = (phase: string) =>
      page.evaluate((phase) => {
        const g = (window as any).__game;
        for (let i = 0; i < 6000; i++) {
          const w = g.state().game.street.camp.water;
          if (w.phase === phase) return true;
          const again = w.phase === 'ready' || w.phase === 'lost' || w.phase === 'landed';
          g.hold('fire', w.phase === 'wind' ? i % 40 > 0 : w.phase === 'fight' ? !w.pulls && w.tension < 0.8 : false);
          if (again || w.phase === 'bite') g.press('fire');
          g.advance(1 / 30);
        }
        return false;
      }, phase);
    for (const phase of ['wait', 'fight', 'landed']) {
      expect(await until(phase), phase).toBe(true);
      if (OUT) await page.waitForTimeout(1200), await page.screenshot({ path: `${OUT}/${id}-7-fish-${phase}.jpg`, type: 'jpeg', quality: 88 });
    }
    expect(Object.keys((await water()).album).length).toBe(1);
    await page.evaluate(() => (window as any).__game.hold('fire', false));
    await advance(page, 4);
    await press(page, 'decline');
    expect(await camp(page)).toMatchObject({ seated: false, water: { at: null } });

    await press(page, 'interact');
    await choose(page, 'camp-water');
    await choose(page, 'water-stones');
    await advance(page, 0.6);
    const throwing = (stop: number) =>
      page.evaluate((stop) => {
        const g = (window as any).__game;
        for (let i = 0; i < 6000; i++) {
          const w = g.state().game.street.camp.water;
          if (w.phase === 'over' || w.count === stop) return w;
          if (w.phase === 'ready') g.press('fire');
          g.hold('fire', w.phase === 'ready' || (w.phase === 'wind' && w.power < w.sweet - 0.02));
          g.advance(1 / 60);
        }
        return null;
      }, stop);
    if (OUT) {
      await page.evaluate(() => ((window as any).__game.press('fire'), (window as any).__game.hold('fire', true), (window as any).__game.advance(0.8)));
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${OUT}/${id}-8-arm.jpg`, type: 'jpeg', quality: 88 });
      await throwing(5);
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${OUT}/${id}-8-stones.jpg`, type: 'jpeg', quality: 88 });
    }
    const end = await throwing(-1);
    expect(end).toMatchObject({ phase: 'over', thrown: 5 });
    expect(end.best).toBeGreaterThanOrEqual(7);
    expect(end.hops[id]).toBe(end.best);
    await page.evaluate(() => (window as any).__game.hold('fire', false));
    expect((await game(page)).street.broken).toBe(false);
    expect(problems).toEqual([]);
  });
}
