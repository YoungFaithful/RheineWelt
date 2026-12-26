// How far the police see in each kind of weather, in the running game: a patrol car held at a distance on a
// straight street, the player's own car before it. The numbers are written to $SHOTS/numbers.json before
// anything is judged, so that a red run still tells what it measured. Rules alone: tests/unit/blaulicht.test.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { loaded } from './_driver';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SHOTS = process.env.SHOTS ?? 'test-results';
const STATES = ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'storm', 'fog', 'snow'] as const;

async function start(page: Page, address: string): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  // what the radar draws: the radius of the last sight cone, in pixels of its canvas
  await page.addInitScript(() => {
    const w = window as any;
    // shader programs built so far: the same steps must build the same number
    const link = WebGL2RenderingContext.prototype.linkProgram;
    w.__programs = 0;
    WebGL2RenderingContext.prototype.linkProgram = function (x) {
      w.__programs++;
      return link.call(this, x);
    };
    const p = CanvasRenderingContext2D.prototype;
    const [arc, fill] = [p.arc, p.fill];
    let radius = 0;
    p.arc = function (...a: any) {
      radius = a[2];
      return (arc as any).apply(this, a);
    };
    p.fill = function (...a: any) {
      const c = String(this.fillStyle);
      if (/^rgba\((255, 90, 60|120, 170, 255)/.test(c)) w.__cone = radius;
      return (fill as any).apply(this, a);
    };
  });
  await page.goto(address);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
    g.game.police.test.calm();
    g.setPreset('day');
  });
  // a straight street: from each distance up to 70 m a driver has a free line to the player's car
  const spot = await page.evaluate(() => {
    const g = (window as any).__game;
    for (let i = 0; i < 400; i++) {
      const r = g.nearestRoad(200 + (i % 20) * 30, -900 + Math.floor(i / 20) * 30, { for: 'car', maxDistance: 25 });
      if (!r) continue;
      for (const h of [r.heading, r.heading + Math.PI]) {
        const at = (d: number) => ({ x: r.x - Math.sin(h) * d, z: r.z - Math.cos(h) * d });
        const y0 = g.world.standAt(r.x, r.z);
        let free = y0 !== null;
        for (let d = 5; free && d <= 70; d += 5) {
          const p = at(d);
          const y = g.world.standAt(p.x, p.z);
          const road = g.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 2 });
          free = y !== null && !!road && g.player.body.sees({ x: p.x, y: y + 1.35, z: p.z }, { x: r.x, y: y0 + 1.1, z: r.z });
        }
        if (free) return { x: r.x, z: r.z, heading: h };
      }
    }
    return null;
  });
  if (!spot) throw new Error('no straight street found');
  const put = () =>
    page.evaluate((s) => {
      const g = (window as any).__game;
      if (g.player.mode === 'car') g.player.teleport(s.x, s.z, s.heading);
      else {
        g.player.placeCar(s.x, s.z, s.heading);
        g.player.enterVehicle(true);
      }
      g.advance(0.2);
    }, spot);
  await put();
  await loaded(page);
  await put();
  await page.evaluate((s) => {
    const g = (window as any).__game;
    const police = g.game.police;
    const w = window as any;
    /** The patrol car stands `d` metres before the player and looks at him; no other police are out. */
    w.__pin = (d: number) => {
      const p = g.player.getPosition();
      const m = police.crew.cars[0]?.mover;
      if (m) Object.assign(m, { x: p.x - Math.sin(s.heading) * d, z: p.z - Math.cos(s.heading) * d, heading: s.heading + Math.PI, speed: 0 });
      police.still = 0; // never counts as a parked car with nobody at the wheel
    };
    w.__fresh = (d: number) => {
      police.crew.clear();
      police.rules.reset();
      police.rules.note.clear();
      const p = g.player.getPosition();
      police.test.patrol(p.x - Math.sin(s.heading) * d, p.z - Math.cos(s.heading) * d, s.heading + Math.PI);
    };
    w.__held = (d: number, seconds: number, each?: () => boolean) => {
      for (let t = 0; t < seconds; t += 0.1) {
        w.__pin(d);
        g.advance(0.1);
        if (each?.()) return t;
      }
      return -1;
    };
    w.__sees = () => police.units.some((u: any) => u.sees);
  }, spot);
  console.log('spot', JSON.stringify(spot));
  return problems;
}

/** Furthest distance, in steps of 5 m, from which the patrol sees him within 1.8 s. Also at each step nearer. */
const reach = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    const seen: number[] = [];
    for (let d = 10; d <= 65; d += 5) {
      w.__fresh(d);
      if (w.__held(d, 1.8, w.__sees) >= 0) seen.push(d);
    }
    return { most: Math.max(0, ...seen), seen };
  });

const setWeather = (page: Page, state: string) =>
  page.evaluate((s) => {
    const g = (window as any).__game;
    g.weather.setWeather(s, { now: true });
    g.advance(0.5);
  }, state);

test('fog and a downpour shorten the sight of the police, the radar shows it, and one gets away sooner', async ({ page }) => {
  test.setTimeout(900_000);
  mkdirSync(SHOTS, { recursive: true });
  const problems = await start(page, '/?on=blaulicht,weather&off=traffic,clock');
  const out: any = { reach: {}, cone: {}, night: {}, weather: {}, programs: {} };
  const save = () => writeFileSync(`${SHOTS}/numbers.json`, JSON.stringify(out, null, 1));

  for (const s of STATES) {
    await setWeather(page, s);
    out.weather[s] = await page.evaluate(() => {
      const v = (window as any).__game.weather;
      const r = v.getWeather();
      return { rain: r.rain, visibility: Math.round(r.visibility), sight60: +v.sight(60).toFixed(1) };
    });
    out.reach[s] = await reach(page);
    // the picture: the patrol 45 m before him, cone on the radar
    await page.evaluate(() => {
      (window as any).__fresh(45);
      (window as any).__held(45, 1.6);
    });
    await page.waitForTimeout(700);
    out.cone[s] = await page.evaluate(() => (window as any).__cone);
    out.programs[s] = await page.evaluate(() => (window as any).__programs);
    if (['clear', 'rain', 'storm', 'fog'].includes(s)) {
      await page.screenshot({ path: `${SHOTS}/45m-${s}.png` });
      await page.locator('#radar').screenshot({ path: `${SHOTS}/radar-${s}.png` });
    }
    save();
  }

  // night: the weather must not make them see further than without it
  await page.evaluate(() => (window as any).__game.events.emit('look.preset', { preset: 'night' }));
  for (const s of ['clear', 'fog']) {
    await setWeather(page, s);
    out.night[s] = await reach(page);
  }
  await page.evaluate(() => (window as any).__game.events.emit('look.preset', { preset: 'day' }));
  save();

  // a chase: they have him at 20 m, then stay 45 m behind. Seconds until they have lost him, at most 30.
  out.lost = {};
  for (const s of ['clear', 'storm', 'fog']) {
    await setWeather(page, s);
    out.lost[s] = await page.evaluate(() => {
      const w = window as any;
      const police = w.__game.game.police;
      w.__fresh(20);
      police.test.begin(3);
      police.rules.maxStage = 3;
      const had = w.__held(20, 3, w.__sees) >= 0;
      const lost = w.__held(45, 30, () => police.rules.phase === 'suche');
      police.rules.maxStage = 5;
      return { had, lost: +lost.toFixed(1), phase: police.rules.phase };
    });
  }
  save();

  out.problems = problems;
  save();
  console.log(JSON.stringify(out));

  // the test's own ground: the present clear day
  expect(out.reach.clear.most, 'clear day').toBeGreaterThanOrEqual(55);
  expect(out.lost.clear.had).toBe(true);
  expect(out.lost.clear.lost, 'on a clear day they keep him at 45 m').toBe(-1);
  // what is new
  for (const s of ['fog', 'storm']) {
    expect.soft(out.reach[s].seen, `${s}: at 20 m they see him`).toContain(20);
    expect.soft(out.reach[s].seen, `${s}: at 45 m they do not`).not.toContain(45);
    expect.soft(out.cone[s] / out.cone.clear, `${s}: the cone on the radar is shorter`).toBeLessThan(0.7);
    expect.soft(Math.abs(out.cone[s] / out.cone.clear - out.reach[s].most / 60), `${s}: and as long as they see`).toBeLessThan(0.1);
    expect.soft(out.lost[s].had, `${s}: had him at 20 m`).toBe(true);
    expect.soft(out.lost[s].lost, `${s}: lost at 45 m`).toBeGreaterThan(0);
    expect.soft(out.lost[s].lost, `${s}: lost at 45 m`).toBeLessThan(10);
  }
  // what stays
  for (const s of ['fair', 'overcast', 'drizzle']) expect.soft(out.reach[s].most, `${s}: as on a clear day`).toBe(out.reach.clear.most);
  for (const s of STATES) {
    expect.soft(out.reach[s].most, `${s}: never further than on a clear day`).toBeLessThanOrEqual(out.reach.clear.most);
    expect.soft(out.reach[s].most, `${s}: never blind`).toBeGreaterThanOrEqual(20);
  }
  expect.soft(out.night.fog.most, 'at night fog does not help the police').toBeLessThanOrEqual(out.night.clear.most);
  expect(problems).toEqual([]);
});

test('fog that comes and goes by itself: lost once, seen again once, no flicker; standing still in fog one is caught', async ({ page }) => {
  test.setTimeout(900_000);
  mkdirSync(SHOTS, { recursive: true });
  const problems = await start(page, '/?on=blaulicht,weather&off=traffic,clock');
  await setWeather(page, 'clear');
  const change = await page.evaluate(() => {
    const w = window as any;
    const g = w.__game;
    const flips = (state: string) => {
      g.weather.setWeather(state);
      let was = w.__sees();
      let n = 0;
      // 420 s of weather in 34 s of the patrol
      w.__held(45, 33.6, () => (g.weather.update(1.15), w.__sees() !== was && (n++, (was = !was)), false));
      return { flips: n, sees: was, visibility: Math.round(g.weather.getWeather().visibility) };
    };
    w.__fresh(45);
    w.__held(45, 2);
    return { before: w.__sees(), toFog: flips('fog'), toClear: flips('clear') };
  });
  await setWeather(page, 'fog');
  const caught = await page.evaluate(() => {
    const w = window as any;
    const g = w.__game;
    w.__fresh(20);
    g.game.police.test.begin(3);
    for (let t = 0; t < 60; t += 0.25) {
      if (g.state().game.dialogueOpen) return t;
      g.advance(0.25);
    }
    return -1;
  });
  console.log(JSON.stringify({ change, caught }));
  writeFileSync(`${SHOTS}/numbers-change.json`, JSON.stringify({ change, caught, problems }, null, 1));
  // the weather did change: thick fog, then clear again
  expect(change.toFog.visibility).toBeLessThan(200);
  expect(change.toClear.visibility).toBeGreaterThan(5000);
  expect.soft(change.before).toBe(true);
  expect.soft([change.toFog.flips, change.toFog.sees], 'fog comes: lost once').toEqual([1, false]);
  expect.soft([change.toClear.flips, change.toClear.sees], 'fog goes: seen again once').toEqual([1, true]);
  expect.soft(caught, 'fog is no cloak').toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

test('without the switch `weather` the police see as before', async ({ page }) => {
  test.setTimeout(400_000);
  const problems = await start(page, '/?on=blaulicht&off=traffic,clock,weather');
  expect((await page.evaluate(() => (window as any).__game.weather.enabled))).toBe(false);
  const r = await reach(page);
  console.log('no weather', JSON.stringify(r));
  expect(r.most).toBeGreaterThanOrEqual(55);
  expect(problems).toEqual([]);
});
