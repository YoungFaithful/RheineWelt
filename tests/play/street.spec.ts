// The free-roam game in the running game (docs/dev/street.md): what a new game starts with, buying at
// a dealer, the garage that gives a wreck back as new, a race driven to its end with the game's own
// controls, and one given up. The rules themselves are in tests/unit/street/. The switch is asked for
// through the address: in a driven browser it is off by itself, so that the older tests keep their game.
import { expect, test, type Page } from '@playwright/test';

const PICTURES = 'docs/screenshots/street';
/* eslint-disable @typescript-eslint/no-explicit-any */
const game = (page: Page) => page.evaluate(() => (window as any).__game.state().game as any);
const street = (page: Page) => page.evaluate(() => (window as any).__game.state().game.street as any);
const press = (page: Page, name: string) =>
  page.evaluate((n) => {
    (window as any).__game.press(n);
    (window as any).__game.advance(0.1);
  }, name);
/** The heading of the open list, as the player reads it. */
const title = async (page: Page) => (await page.locator('#menu .title').textContent()) ?? '';
const picture = async (page: Page, name: string) => {
  await page.waitForTimeout(700); // a few drawn frames at the held moment
  await page.screenshot({ path: `${PICTURES}/${name}.jpg`, type: 'jpeg', quality: 82 });
};

async function start(page: Page, traffic = true, more = ''): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto(`/?start=schloss&on=street${more}${traffic ? '' : '&off=traffic'}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
  });
  return problems;
}

/** On foot to a place of the free-roam game; returns it. */
const walkTo = (page: Page, id: string) =>
  page.evaluate((id) => {
    const g = (window as any).__game;
    const site = g.state().game.street.sites.find((s: any) => s.id === id);
    if (g.player.mode === 'car') g.player.exitVehicle();
    g.player.teleport(site.x + 1.5, site.z + 1.5, site.heading);
    g.advance(0.3);
    return site;
  }, id);

async function choose(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const m = (await game(page)).menu;
    if (m?.selected === id) return void (await press(page, 'menuConfirm'));
    await press(page, 'menuDown');
  }
  throw new Error(`no row ${id} in ${JSON.stringify((await game(page)).menu)}`);
}

/** In a car at the start of a race, the race begun by the E key and its list. */
async function toStart(page: Page, id: string, car = 'estate'): Promise<void> {
  await page.evaluate(
    ([id, car]) => {
      const g = (window as any).__game;
      const site = g.state().game.street.sites.find((s: any) => s.id === id);
      g.player.placeCar(site.x, site.z, site.heading);
      g.player.swapCar(car, site);
      g.player.enterVehicle(true);
      g.advance(0.4);
    },
    [id, car] as const,
  );
  await press(page, 'interact');
  expect((await game(page)).menu?.id).toBe(`race:${id}`);
  await choose(page, 'start');
}

/** Drives the running race with the game's own controls, time held: aims at a point ahead on the way. Returns the seconds driven, or -1 when it did not end. */
const drive = (page: Page, most: number) =>
  page.evaluate((most) => {
    const g = (window as any).__game;
    let stuck = 0;
    for (let t = 0; t < most; t += 0.1) {
      const r = g.state().game.street.race;
      if (!r) return g.setInput(null), t;
      const p = g.player.getPosition();
      const car = g.player.cars()[0].car;
      const v = g.player.getSpeed();
      // round a slower rival ahead, to the side where it is not
      const h = car.heading();
      let [ax, az] = [r.aim.x, r.aim.z];
      for (const o of [...r.rivals, ...(g.traffic()?.near(p.x, p.z, 45) ?? [])]) {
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
      const limit = Math.min(Math.sqrt(4.2 * Math.max(10, r.bend)), Math.abs(err) > 0.5 ? 9 : Math.abs(err) > 0.25 ? 15 : Math.abs(err) > 0.12 ? 24 : 70); // as fast as the next bend allows
      stuck = v < 1 && r.phase === 'run' ? stuck + 0.1 : 0;
      const back = stuck > 2 && stuck < 4.5;
      if (stuck > 5) stuck = 0;
      g.setInput({ forward: back ? -1 : v > limit ? (v > limit + 3 ? -1 : 0) : 1, right: Math.max(-1, Math.min(1, -err * 2.5)) * (back ? -1 : 1) });
      g.advance(0.1);
    }
    g.setInput(null);
    return -1;
  }, most);

test('a new game: pocket money, the Kombi, stars, places on the map', async ({ page }) => {
  const problems = await start(page);
  const g = await game(page);
  expect(g.money).toBe(50_000);
  expect(g.street.owned).toEqual(['estate']);
  expect(g.street.broken).toBe(false);
  const kinds = g.street.sites.map((s: any) => s.kind);
  expect(kinds).toContain('garage');
  expect(kinds.filter((k: string) => k === 'dealer').length).toBeGreaterThanOrEqual(2);
  expect(kinds.filter((k: string) => k === 'race').length).toBeGreaterThanOrEqual(10);
  // garage, dealers and workshop stand beside the road, not on the carriageway
  // … those in the part of the town that is loaded; a far one moves beside its road when its ground comes
  const me = await page.evaluate(() => (window as any).__game.player.getPosition());
  expect(g.street.sites.filter((s: any) => s.kind !== 'race' && !s.beside && Math.hypot(s.x - me.x, s.z - me.z) < 700).map((s: any) => s.id)).toEqual([]);
  await expect(page.locator('#pursuit.stars .lamp')).toHaveCount(5);
  await expect(page.locator('#pursuit .lamp.on')).toHaveCount(0);
  const marks = await page.evaluate(() => (window as any).__game.map().marks.map((m: any) => m.kind));
  // the maps know every place from the first steps of a new game on
  expect(marks.filter((k: string) => ['race', 'circuit', 'checkpoint', 'speedtrap', 'duel', 'drift'].includes(k)).length).toBeGreaterThan(40);
  for (const k of ['race', 'circuit', 'checkpoint', 'speedtrap', 'duel']) expect(marks).toContain(k);
  for (const k of ['garage', 'dealer', 'tuner']) expect(marks).toContain(k);
  // a new player stands beside his car and is led to the first race
  const first = await page.evaluate(() => {
    const g = (window as any).__game;
    g.advance(0.5);
    const p = g.player.getPosition();
    const c = g.player.cars()[0].car.position();
    // the Kombi stands at the kerb of a car road, before the first race's start and nose towards it
    const car = g.player.cars()[0].car;
    const road = g.nearestRoad(c.x, c.z, { for: 'car', maxDistance: 30 });
    const goal = g.state().game.navigation.goal;
    const h = car.heading();
    return {
      toCar: Math.hypot(p.x - c.x, p.z - c.z), goal,
      toRoad: road ? Math.hypot(road.x - c.x, road.z - c.z) : 99, half: road ? (road.width ?? 6) / 2 : 0,
      ahead: goal ? -Math.sin(h) * (goal.x - c.x) - Math.cos(h) * (goal.z - c.z) : -1, toGoal: goal ? Math.hypot(goal.x - c.x, goal.z - c.z) : 999,
    };
  });
  expect(first.toCar).toBeLessThan(5);
  expect(first.goal).not.toBeNull();
  expect(first.toRoad).toBeLessThan(first.half); // on the carriageway, not on a footway or a plaza
  expect(first.toGoal).toBeLessThan(80);
  expect(first.ahead).toBeGreaterThan(5); // the start ring lies ahead of the bonnet
  await picture(page, 'anfang');
  expect(problems).toEqual([]);
});

test('buying a bicycle, wrecking the Kombi, fetching it from the garage as new', async ({ page }) => {
  const problems = await start(page);
  // ---- the bike shop
  await walkTo(page, 'zweirad-hildener-strasse');
  await press(page, 'interact');
  let m = (await game(page)).menu;
  expect(m?.id).toBe('dealer:zweirad-hildener-strasse');
  expect(m.rows.map((r: any) => r.id)).toEqual(expect.arrayContaining(['buy:bicycle', 'buy:bmx', 'buy:moped', 'buy:motorbike']));
  expect(m.rows.find((r: any) => r.id === 'buy:motorbike').enabled).toBe(false); // too dear for pocket money
  await picture(page, 'haendler');
  await choose(page, 'buy:bicycle');
  let g = await game(page);
  expect(g.money).toBe(50_000 - 18_000);
  expect(g.street.owned).toEqual(['estate', 'bicycle']);
  expect(await page.evaluate(() => (window as any).__game.player.cars().map((c: any) => c.id))).toContain('own-bicycle');
  // bought means seated
  expect(await page.evaluate(() => [(window as any).__game.player.mode, (window as any).__game.player.cars()[0].id])).toEqual(['car', 'own-bicycle']);
  // ---- the car garage sells cars
  await walkTo(page, 'autoservice-schwarzer-weg');
  await press(page, 'interact');
  m = (await game(page)).menu;
  expect(m?.id).toBe('dealer:autoservice-schwarzer-weg');
  expect(m.rows.length).toBeGreaterThan(15);
  expect(m.rows.find((r: any) => r.id === 'buy:estate')).toMatchObject({ enabled: false, reason: 'gehört dir schon' });
  await picture(page, 'autoservice');
  await press(page, 'menuBack');
  // ---- a wreck does not drive
  const garage = await walkTo(page, 'garage');
  await page.evaluate((s) => {
    const g = (window as any).__game;
    g.player.enterCar('auto-1'); // he came on the new bicycle
    g.player.placeCar(s.x + 30, s.z, s.heading);
    g.player.swapCar('estate', { x: s.x + 30, z: s.z, heading: s.heading });
    g.player.enterVehicle(true);
    g.game.street.test.hit(1);
    g.advance(0.3);
  }, garage);
  expect((await street(page)).health['auto-1']).toBe(0);
  await expect(page.locator('#wear')).toHaveAttribute('data-health', '0');
  const crawled = await page.evaluate(() => {
    const g = (window as any).__game;
    g.setInput({ forward: 1 });
    g.advance(3);
    g.setInput(null);
    return g.player.getSpeed();
  });
  expect(crawled).toBeLessThan(1);
  // ---- the garage
  await walkTo(page, 'garage');
  await press(page, 'interact');
  m = (await game(page)).menu;
  expect(m?.id).toBe('garage');
  expect(m.rows.map((r: any) => r.id)).toEqual(['fetch:estate', 'fetch:bicycle']);
  await picture(page, 'garage');
  await choose(page, 'fetch:estate');
  // fetched means seated: no second key
  expect(await page.evaluate(() => [(window as any).__game.player.mode, (window as any).__game.player.cars()[0].id])).toEqual(['car', 'auto-1']);
  g = await game(page);
  expect(g.street.health['auto-1']).toBeUndefined();
  const car = await page.evaluate(() => {
    const g = (window as any).__game;
    const c = g.player.cars().find((c: any) => c.id === 'auto-1');
    const p = c.car.position();
    return { x: p.x, z: p.z, power: c.car.power, n: g.player.cars().filter((c: any) => c.id === 'auto-1').length };
  });
  expect(car).toMatchObject({ power: 1, n: 1 });
  expect(Math.hypot(car.x - garage.x, car.z - garage.z)).toBeLessThan(25);
  // ---- kept over a reload
  await page.evaluate(() => (window as any).__game.save.flush?.());
  expect((await street(page)).owned).toEqual(['estate', 'bicycle']);
  expect(problems).toEqual([]);
});

test('a sprint from its place to the finish; prize by place', async ({ page }) => {
  test.setTimeout(240_000);
  const problems = await start(page, false); // an empty road: the pilot is no match for traffic, and the run stays the same every time
  await toStart(page, 'sprint-allee');
  let s = await street(page);
  expect(s.race).toMatchObject({ id: 'sprint-allee', phase: 'count' });
  expect(s.race.rivals).toHaveLength(3);
  // the whole course lies on both maps while the race runs
  expect(await page.evaluate(() => (window as any).__game.map().course)).toBeGreaterThan(10);
  await picture(page, 'sprint-start');
  const seconds = await drive(page, 200);
  expect(await page.evaluate(() => (window as any).__game.map().course)).toBe(0);
  expect(seconds).toBeGreaterThan(20);
  const g = await game(page);
  s = g.street;
  expect(s.race).toBeNull();
  expect(g.menu?.id).toBe('race-result');
  await picture(page, 'sprint-ziel');
  const place = Number(/^(\d)\. Platz/.exec(await title(page))?.[1]);
  expect(place).toBeGreaterThanOrEqual(1);
  expect(place).toBeLessThanOrEqual(4);
  expect(g.money - 50_000).toBe([45_000, 22_500, 11_300, 0][place - 1]);
  expect(s.results['sprint-allee'].wins).toBe(place === 1 ? 1 : 0);
  expect(s.broken).toBe(false);
  expect(problems).toEqual([]);
});

test('a race given up from the bag pays nothing and frees the road', async ({ page }) => {
  const problems = await start(page);
  await toStart(page, 'blitzer-koblenzer');
  await page.evaluate(() => (window as any).__game.advance(5));
  expect((await street(page)).race).toMatchObject({ id: 'blitzer-koblenzer', phase: 'run' });
  await press(page, 'bag');
  await choose(page, 'race-quit');
  const g = await game(page);
  expect(g.street.race).toBeNull();
  expect(g.menu?.id).toBe('race-result');
  expect(await title(page)).toContain('Nicht gewertet');
  expect(g.money).toBe(50_000);
  await press(page, 'menuBack');
  await page.evaluate(() => (window as any).__game.advance(0.5));
  expect((await game(page)).menu).toBeNull();
  expect(problems).toEqual([]);
});

test('the tuning workshop: engine, nitro and a coat of paint change the car', async ({ page }) => {
  const problems = await start(page, false);
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.game.cheat.money(1_000_000, 'Test');
    const site = g.state().game.street.sites.find((s: any) => s.id === 'dennis-kfz');
    g.player.placeCar(site.x, site.z, site.heading);
    g.player.swapCar('estate', site);
    g.player.enterVehicle(true);
    g.advance(0.4);
  });
  const before = (await game(page)).money;
  await press(page, 'interact');
  let m = (await game(page)).menu;
  expect(m?.id).toBe('tuner');
  expect(m.rows.map((r: any) => r.id)).toEqual(['tune:engine', 'tune:tyres', 'tune:brakes', 'tune:nitro', 'paint']);
  await picture(page, 'tuning');
  // ---- engine: more pull
  await choose(page, 'tune:engine');
  await choose(page, 'tune:nitro');
  let g = await game(page);
  expect(g.menu?.id).toBe('tuner'); // the list again, for the next part
  expect(g.street.tune.estate).toMatchObject({ engine: 1, tyres: 0, brakes: 0, nitro: 1 });
  expect(g.money).toBeLessThan(before - 100_000);
  // ---- paint
  await choose(page, 'paint');
  expect((await game(page)).menu?.id).toBe('tuner-paint');
  await choose(page, 'paint:giftgruen');
  await press(page, 'menuBack');
  await page.evaluate(() => (window as any).__game.advance(1));
  const look = await page.evaluate(() => {
    const g = (window as any).__game;
    const colours = new Set<string>();
    g.player.drawn().vehicle.root.traverse((o: any) => o.material?.userData?.ownPaint && colours.add(o.material.color.getHexString()));
    return { colours: [...colours], power: g.player.cars()[0].car.power };
  });
  expect(look.colours).toEqual(['6cc417']);
  expect(look.power).toBeCloseTo(1.12, 2);
  await picture(page, 'lack');
  // ---- nitro: blows while Shift is held, the bottle empties, the engine pulls harder
  const blown = await page.evaluate(() => {
    const g = (window as any).__game;
    g.setInput({ forward: 1 });
    g.advance(1.5);
    g.hold('sprint', true);
    g.advance(1);
    const during = { ...g.state().game.street.nitro, power: g.player.cars()[0].car.power, bar: document.querySelector('#wear')?.getAttribute('data-nitro') };
    g.advance(4);
    const after = { ...g.state().game.street.nitro, power: g.player.cars()[0].car.power };
    g.hold('sprint', false);
    g.setInput(null);
    return { during, after };
  });
  expect(blown.during.on).toBe(true);
  expect(blown.during.power).toBeCloseTo(1.12 * 1.6, 2);
  expect(Number(blown.during.bar)).toBeLessThan(80);
  expect(blown.after).toMatchObject({ on: false });
  expect(blown.after.power).toBeCloseTo(1.12, 2);
  await picture(page, 'nitro');
  g = await game(page);
  expect(g.street.broken).toBe(false);
  expect(problems).toEqual([]);
});

test('a random race from the bag: a way from here, rolled anew each time', async ({ page }) => {
  const problems = await start(page, false);
  await page.evaluate(() => {
    const g = (window as any).__game;
    const site = g.state().game.street.sites.find((s: any) => s.id === 'sprint-allee');
    g.player.placeCar(site.x, site.z, site.heading);
    g.player.enterVehicle(true);
    g.player.teleport(site.x + 60, site.z - 200, site.heading); // away from any start
    g.advance(0.4);
  });
  await press(page, 'bag');
  await choose(page, 'race-random');
  let m = (await game(page)).menu;
  expect(m?.id).toBe('race:zufall');
  expect(m.rows.map((r: any) => r.id)).toEqual(['other', 'start']);
  const first = m.rows[1].detail;
  await choose(page, 'other');
  m = (await game(page)).menu;
  expect(m?.id).toBe('race:zufall');
  expect(typeof first).toBe('string');
  await choose(page, 'start');
  const s = await street(page);
  expect(s.race).toMatchObject({ id: 'zufall', phase: 'count' });
  expect(s.race.total).toBeGreaterThan(550);
  expect(s.broken).toBe(false);
  expect(problems).toEqual([]);
});

test('with the crash system on: a hit shows on the car and in the bar, the garage gives it back sound', async ({ page }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto('/?start=schloss&on=street,crash&off=traffic,blaulicht'); // without the police: a blow is heard and they would ask first
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  const garage = await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
    const s = g.state().game.street.sites.find((s: any) => s.id === 'garage');
    g.player.placeCar(s.x + 30, s.z, s.heading);
    g.player.swapCar('estate', { x: s.x + 30, z: s.z, heading: s.heading });
    g.player.enterVehicle(true);
    g.advance(0.5);
    return s;
  });
  expect(await page.evaluate(() => (window as any).__game.crash())).not.toBeNull();
  // being set down may already scratch it
  const before = Number(await page.locator('#wear').getAttribute('data-health'));
  expect(before).toBeGreaterThan(90);
  // straight ahead with the foot down until something stands in the way
  const after = await page.evaluate((before) => {
    const g = (window as any).__game;
    const bar = () => Number(document.querySelector('#wear')?.getAttribute('data-health'));
    // into whatever stands in the way, back off and again: every blow counts a little
    for (let i = 0; i < 25 && bar() > before - 4; i++) {
      g.setInput({ forward: 1 });
      for (let t = 0; t < 12 && bar() > before - 4 && (t < 2 || g.player.getSpeed() > 1); t += 0.25) g.advance(0.25);
      g.setInput({ forward: -1, right: i % 2 ? 0.4 : -0.4 });
      g.advance(2.5);
    }
    g.setInput(null);
    g.advance(0.5);
    return { bar: bar(), own: g.state().game.street.health };
  }, before);
  expect(after.bar).toBeLessThan(before - 3);
  expect(after.own['auto-1']).toBeUndefined(); // the mode's own count stays out of it
  await expect(page.locator('#damage')).toBeHidden(); // one bar, not two
  await picture(page, 'beule');
  await walkTo(page, 'garage');
  const at = await page.evaluate(() => ({ hint: document.querySelector('#hint')?.textContent, mode: (window as any).__game.player.mode }));
  await press(page, 'interact');
  if (!(await game(page)).menu) throw new Error(`no garage list: ${JSON.stringify(at).slice(0, 900)}`);
  await choose(page, 'fetch:estate');
  const fetched = await page.evaluate((s) => {
    const g = (window as any).__game;
    const c = g.player.cars().find((c: any) => c.id === 'auto-1');
    const p = c.car.position();
    g.player.teleport(p.x + 2, p.z, 0);
    g.advance(0.3);
    g.player.enterVehicle(true);
    g.advance(0.5);
    return { far: Math.hypot(p.x - s.x, p.z - s.z), bar: Number(document.querySelector('#wear')?.getAttribute('data-health')) };
  }, garage);
  expect(fetched.far).toBeLessThan(25);
  expect(fetched.bar).toBe(100);
  expect(problems).toEqual([]);
});

test('any vehicle: a parked car that is not his opens after a moment at its door, and he sits in it', async ({ page }) => {
  const problems = await start(page, false, ',parkedCars,streetKit'); // a driven browser has other people's parked cars off
  const got = await page.evaluate(() => {
    const g = (window as any).__game;
    if (g.player.mode === 'car') g.player.exitVehicle();
    const me = g.player.getPosition();
    const cars = g.parked.near(me.x, me.z, 400).sort((a: any, b: any) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
    const car = cars[0];
    if (!car) return null;
    // at its driver's door
    const side = car.doorSide === 'left' ? -1 : 1;
    g.player.teleport(car.x + Math.cos(car.heading) * 1.9 * side, car.z - Math.sin(car.heading) * 1.9 * side, car.heading);
    g.advance(0.4);
    return { car, hint: document.querySelector('#hint')?.textContent ?? '' };
  });
  expect(got, 'a parked car within 400 m of the start').not.toBeNull();
  expect(got!.hint).toMatch(/knacken/);
  await picture(page, 'klauen');
  await press(page, 'interact');
  await page.evaluate(() => (window as any).__game.advance(6));
  const after = await page.evaluate(() => {
    const g = (window as any).__game;
    return { mode: g.player.mode, id: g.player.cars()[0].id, left: g.parked.near(g.player.getPosition().x, g.player.getPosition().z, 6).length };
  });
  expect(after.mode).toBe('car');
  expect(after.id).not.toBe('auto-1');
  expect((await game(page)).street.owned).toEqual(['estate']); // taken is not owned
  await picture(page, 'geklaut');
  expect(problems).toEqual([]);
});
