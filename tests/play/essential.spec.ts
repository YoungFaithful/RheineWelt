// The short essential test before every version (`pnpm playtest:essential`, a few minutes in one
// browser): the game loads without errors; walk; get into the car with the key, drive off, handbrake,
// get out; map and bag; everything in the picture is drawn at one spot.
// The full suite (`pnpm playtest`) runs at most once a day and at the freeze.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const FILE = readFileSync(fileURLToPath(new URL('./visible-check.js', import.meta.url)), 'utf8');
const CHECK = FILE.slice(FILE.indexOf('(async (poses)'));

const game = (page: Page) => page.evaluate(() => (window as any).__game.state().game);
const player = (page: Page) => page.evaluate(() => (window as any).__game.state().player);
const advance = (page: Page, seconds: number) => page.evaluate((s) => (window as any).__game.advance(s), seconds);
const press = async (page: Page, action: string, seconds = 0.2) => {
  await page.evaluate((a) => (window as any).__game.press(a), action);
  await advance(page, seconds);
};
/** Walks by the walking keys along the points; stops early beside a car when asked. */
const walk = (page: Page, pts: [number, number][], arrive: number, untilCar = false) =>
  page.evaluate(
    ({ pts, arrive, untilCar }) => {
      const g = (window as any).__game;
      let walked = 0;
      let worstFeet = 0;
      let last = g.state().player.walker;
      for (const [tx, tz] of pts) {
        for (let i = 0; i < 900; i++) {
          const w = g.state().player.walker;
          if (Math.hypot(tx - w.x, tz - w.z) < arrive) break;
          if (untilCar && g.state().player.vehicleInReach) break;
          g.setCamera({ compassDeg: (Math.atan2(tx - w.x, -(tz - w.z)) * 180) / Math.PI });
          g.setInput({ forward: 1, right: 0, run: true });
          g.advance(0.1);
          const now = g.state().player.walker;
          walked += Math.hypot(now.x - last.x, now.z - last.z);
          last = now;
          if (now.grounded) worstFeet = Math.max(worstFeet, Math.abs(now.y - now.ground));
        }
      }
      g.setInput(null);
      return { walked: Math.round(walked), worstFeet };
    },
    { pts, arrive, untilCar },
  );

test('essential: load, walk, car with handbrake, map, bag, everything drawn', async ({ page }) => {
  test.setTimeout(420_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()} (${m.location().url})`);
  });
  await page.routeWebSocket(/.*/, () => {});

  // ---- 1. a new game loads and starts by the button
  const t0 = Date.now();
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  const loadS = (Date.now() - t0) / 1000;
  await page.locator('#play').click();
  await page.waitForFunction(() => (window as any).__game.isStarted());
  await page.evaluate(() => (window as any).__game.holdTime(true)); // from here only advance() moves the time
  await advance(page, 0.5);
  let p = await player(page);
  expect(p.mode).toBe('foot');
  expect(p.walker.grounded).toBe(true);
  expect((await game(page)).money, 'a new game starts with 20.00').toBe(2000);
  await expect(page.locator('#radar')).toBeVisible();
  await expect(page.locator('#wallet')).toBeVisible();

  // ---- 2. walk across the forecourt to the car, get in with the key, drive off, handbrake, get out
  const w1 = await walk(page, [[62, -938], [100, -928], [129.3, -929.5]], 0.7);
  const w2 = await walk(page, [[150, -906], [222, -896], [250, -875]], 1.5, true);
  expect(w1.walked + w2.walked, 'walked the first leg').toBeGreaterThan(150);
  expect(Math.max(w1.worstFeet, w2.worstFeet), 'feet stay on the ground').toBeLessThan(0.3);
  expect((await game(page)).hint ?? '').toContain('einsteigen');
  await press(page, 'interact', 0.4);
  p = await player(page);
  expect(p.mode, 'the key beside the car gets in').toBe('car');
  const drive = await page.evaluate(() => {
    const g = (window as any).__game;
    const c = g.player.car;
    const from = { ...c.position() };
    let top = 0;
    for (let i = 0; i < 30; i++) {
      g.setInput({ forward: 1, right: 0, handbrake: false });
      g.advance(0.1);
      top = Math.max(top, c.forwardSpeed() * 3.6);
    }
    const dial = !!document.querySelector('#dial') && getComputedStyle(document.querySelector('#dial')!).display !== 'none';
    const pulledAt = { ...c.position() };
    let stopS = 0;
    for (; stopS < 8 && c.forwardSpeed() > 0.3; stopS += 0.1) {
      g.setInput({ forward: 0, right: 0, handbrake: true });
      g.advance(0.1);
    }
    const at = c.position();
    g.setInput({ forward: 0, right: 0, handbrake: false });
    g.advance(0.3);
    g.setInput(null);
    return { top, dial, moved: Math.hypot(pulledAt.x - from.x, pulledAt.z - from.z), stopS, stopM: Math.hypot(at.x - pulledAt.x, at.z - pulledAt.z), up: c.upY() };
  });
  console.log(`essential: loaded in ${loadS.toFixed(0)} s; drove ${JSON.stringify(drive)}`);
  expect(drive.top, 'km/h after three seconds of full throttle').toBeGreaterThan(20);
  expect(drive.moved).toBeGreaterThan(8);
  expect(drive.dial, 'the speed dial shows in the car').toBe(true);
  expect(drive.stopS, 'the handbrake stops the car').toBeLessThan(6);
  expect(drive.up, 'the car stays upright').toBeGreaterThan(0.9);
  await press(page, 'interact', 0.5);
  p = await player(page);
  expect(p.mode, 'the key gets out again').toBe('foot');
  expect(p.walker.grounded).toBe(true);

  // ---- 3. the big map opens and closes; the bag opens
  await page.keyboard.press('KeyM'); // the map is opened and closed by the interface, from the real key
  await page.waitForFunction(() => (window as any).__game.map().open === true, null, { timeout: 15_000 });
  await expect(page.locator('#map')).toBeVisible();
  await page.keyboard.press('KeyM'); // the map is opened and closed by the interface, from the real key
  await page.waitForFunction(() => (window as any).__game.map().open === false, null, { timeout: 15_000 });
  await press(page, 'bag');
  expect((await game(page)).menu?.id).toBe('bag');
  await press(page, 'bag');
  expect((await game(page)).menu).toBeNull();

  // ---- 4. everything inside the picture is drawn: the palace forecourt, eight directions
  await page.waitForFunction(() => (window as any).__game.world.landmarks.every((l: { detailed: boolean }) => l.detailed), null, { timeout: 120_000 });
  const poses: unknown[] = [];
  for (let deg = 0; deg < 360; deg += 45) poses.push([128, -918, deg, 0.1, [134, -921, deg]]);
  const seen = (await page.evaluate(`(${CHECK.trim()})(${JSON.stringify(poses)})`)) as { inView: number; faults: string[] };
  console.log(`essential: ${seen.inView} objects in view at the forecourt, ${seen.faults.length} left out`);
  expect(seen.inView).toBeGreaterThan(500);
  expect(seen.faults, 'objects inside the picture that were not drawn').toEqual([]);

  expect(problems).toEqual([]);
});

// Only where the larger world is linked in (public/world-full); it is behind its switch and not part of the gate.
test('look: the larger world loads by distance at the start and at a place far from it', async ({ page, request }) => {
  test.setTimeout(300_000);
  test.skip(!(await request.get('/world-full/manifest.json')).ok(), 'no larger world linked');
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()} (${m.location().url})`);
  });
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/?start=schloss&on=fullWorld');
  await page.evaluate(() => localStorage.clear());
  const t0 = Date.now();
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000 });
  const loadS = Math.round((Date.now() - t0) / 1000);
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(1);
  });
  const stand = async (x: number, z: number, name: string) => {
    await page.evaluate(({ x, z }) => (window as any).__game.teleport(x, z), { x, z });
    let w: any = null;
    for (let i = 0; i < 40; i++) {
      await advance(page, 0.5);
      await page.waitForTimeout(250); // tiles arrive in real time
      w = (await player(page)).walker;
      if (w.grounded && i > 6) break;
    }
    await page.screenshot({ path: `test-results/full-world-${name}.png` });
    return { name, x: Math.round(w.x), z: Math.round(w.z), y: Math.round(w.y * 10) / 10, grounded: w.grounded };
  };
  const spots = [await stand(255, -850, 'palace'), await stand(375.9, -1141.2, 'church'), await stand(268, -1294, 'police'), await stand(-150, -3900, 'north')];
  console.log(`look, larger world: loaded in ${loadS} s; ${JSON.stringify(spots)}; errors: ${problems.length ? problems.slice(0, 5).join(' | ') : 'none'}`);
  expect(spots.filter((s) => !s.grounded || !Number.isFinite(s.y))).toEqual([]);
  expect(problems).toEqual([]);
});
