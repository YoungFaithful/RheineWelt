// Flying and the smaller cheats by their real inputs: typed words, the simulated controller, the list in the bag. Pictures go to docs/screenshots/cheats/ — look at them.
import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'docs/screenshots/cheats';
const B = { cross: 0, circle: 1, square: 2, triangle: 3, L1: 4, R1: 5, L2: 6, R2: 7, options: 9, up: 12, down: 13, left: 14, right: 15, touch: 17 } as const;

const state = (page: Page) => page.evaluate(() => (window as any).__game.state());
const extras = (page: Page) => page.evaluate(() => (window as any).__game.cheats.extras.state());
const advance = (page: Page, seconds: number) => page.evaluate((t) => (window as any).__game.advance(t), seconds);
const input = (page: Page, v: object | null) => page.evaluate((v) => (window as any).__game.setInput(v), v);
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const type = (page: Page, word: string) => page.keyboard.type(word, { delay: 30 });
const pictures = (page: Page, n = 2) =>
  page.evaluate(async (n) => {
    const g = (window as any).__game;
    const from = g.state().frames;
    while (g.state().frames < from + n) await new Promise((r) => setTimeout(r, 5));
  }, n);
const pad = async (page: Page, buttons: number[], axes = [0, 0, 0, 0]) => {
  await page.evaluate(({ buttons, axes }) => (window as any).__game.pad({ axes, buttons: Object.fromEntries(buttons.map((b) => [b, 1])) }), { buttons, axes });
  await pictures(page);
};
const combo = async (page: Page, ...buttons: number[]) => {
  await pad(page, [B.L1, B.R1]);
  for (const b of buttons) {
    await pad(page, [B.L1, B.R1, b]);
    await pad(page, [B.L1, B.R1]);
  }
  await pad(page, []);
};

/** Moves the mark of the open list to a row, by the keys. */
async function select(page: Page, id: string, down: () => Promise<void> = () => page.keyboard.press('s')) {
  for (let i = 0; i < 80; i++) {
    if ((await state(page)).game.menu?.selected === id) return;
    await down();
  }
  throw new Error(`no row ${id} in ${JSON.stringify((await state(page)).game.menu)}`);
}

async function boot(page: Page, problems: string[], fresh = true) {
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`console error: ${m.text()}`));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate((fresh) => {
    const g = (window as any).__game;
    g.start(fresh);
    g.holdTime(true);
  }, fresh);
}

/** Flies towards a point by turning the view, holding "fast"; ends above it. */
const flyTo = (page: Page, x: number, z: number, fast = true) =>
  page.evaluate(
    ({ x, z, fast }) => {
      const g = (window as any).__game;
      let [top, seconds] = [0, 0];
      const near: number[] = [];
      for (let i = 0; i < 600; i++) {
        const w = g.state().player.walker;
        const [dx, dz] = [x - w.x, z - w.z];
        const d = Math.hypot(dx, dz);
        if (d < 12) break;
        g.setCamera({ compassDeg: (Math.atan2(dx, -dz) * 180) / Math.PI });
        g.setInput({ forward: 1, right: 0, run: fast && d > 80, jump: false });
        g.advance(0.1);
        seconds += 0.1;
        top = Math.max(top, g.state().player.speed);
        if (i % 10 === 0) near.push(g.state().renderer.triangles);
      }
      g.setInput({ forward: 0, right: 0, run: false, jump: false });
      g.advance(1.5);
      return { top, seconds, near, at: g.state().player.walker };
    },
    { x, z, fast },
  );

test('fly from the palace to the station and land', async ({ page }) => {
  test.setTimeout(400_000);
  const problems: string[] = [];
  await boot(page, problems);
  await type(page, 'hochhaus');
  await advance(page, 0.3);
  expect((await extras(page)).flying).toBe(true);
  await input(page, { jump: true });
  await advance(page, 2);
  await input(page, { jump: false });
  await advance(page, 2);
  await expect(page.locator('#flight')).toContainText('Höhe');
  await shot(page, '10-hovering');
  await input(page, { jump: true });
  await advance(page, 4);
  await input(page, { jump: false });
  await advance(page, 1);
  const height = (await extras(page)).height;
  expect(height).toBeGreaterThan(35);
  await expect(page.locator('#flight b')).toHaveText(`${Math.round(height)} m`);
  expect((await state(page)).game.hint, 'nobody to talk to up here').toBeNull();

  // half of the way: a picture at full speed
  await flyTo(page, 380, -930);
  await input(page, { forward: 1, run: true });
  await advance(page, 1.6);
  await shot(page, '11-fast');
  const way = await flyTo(page, 640, -962);
  console.log(`flight to the station: ${JSON.stringify(way)}`);
  expect(way.top).toBeGreaterThan(45);
  expect(Math.min(...way.near), 'the world is there all the way').toBeGreaterThan(50_000);
  await shot(page, '12-above-the-station');

  // ---- land with R: soft, on free ground under the open sky, on foot again
  const land = await page.evaluate(() => {
    const g = (window as any).__game;
    g.press('recover');
    let [seconds, last, hardest] = [0, g.state().player.walker.y, 0];
    while (g.cheats.extras.flying && seconds < 6) {
      g.advance(1 / 30);
      seconds += 1 / 30;
      const y = g.state().player.walker.y;
      if (!g.cheats.extras.flying) hardest = (last - y) * 30;
      last = y;
    }
    g.advance(0.5);
    const w = g.state().player.walker;
    return { seconds, hardest, w, roof: g.player.physics.castRay(w.x, w.y + 0.5, w.z, 0, 1, 0, 100, 2), fits: g.player.walker.fits(w.x, w.z) };
  });
  console.log(`landing: ${JSON.stringify(land)}`);
  expect(land.seconds).toBeLessThan(4);
  expect(land.hardest, 'm/s in the last moment').toBeLessThan(4);
  expect(land.roof).toBeNull();
  expect(land.fits).toBe(true);
  expect(Math.hypot(land.w.x - 640, land.w.z + 962)).toBeLessThan(60);
  expect(land.w.grounded).toBe(true);
  expect(Math.abs(land.w.y - land.w.ground)).toBeLessThan(0.3);
  await expect(page.locator('#flight')).toBeHidden();
  await advance(page, 1);
  await shot(page, '13-landed');
  // walks on as before
  await input(page, { forward: 1 });
  await advance(page, 1);
  await input(page, null);
  expect((await state(page)).player.walker.grounded).toBe(true);

  // ---- switched off above the roof of the palace: beside it
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.cheats.extras.fly(true);
    g.player.walker.curr = { x: 98, y: 90, z: -890 };
    g.advance(0.2);
    g.cheats.extras.fly(false);
    g.advance(4.5);
  });
  const w = (await state(page)).player.walker;
  expect(await page.evaluate((w) => (window as any).__game.player.physics.castRay(w.x, w.y + 0.5, w.z, 0, 1, 0, 100, 2), w)).toBeNull();
  expect((await extras(page)).flying).toBe(false);
  await shot(page, '14-beside-the-palace');
  expect(problems).toEqual([]);
});

test('the controller flies: up, fast, down, land', async ({ page }) => {
  const problems: string[] = [];
  await boot(page, problems);
  await page.evaluate(() => (window as any).__game.teleport(200, -905, 0));
  await advance(page, 0.5);
  await combo(page, B.up, B.up, B.triangle);
  expect((await extras(page)).flying).toBe(true);
  expect((await state(page)).game.menu, 'up did not open the bag').toBeNull();
  await pad(page, [B.R2]);
  await advance(page, 3);
  await pad(page, []);
  await advance(page, 1);
  const high = (await extras(page)).height;
  expect(high).toBeGreaterThan(15);
  await pad(page, [B.cross], [0, -1, 0, 0]);
  await advance(page, 2);
  expect((await state(page)).player.speed).toBeGreaterThan(50);
  await shot(page, '20-controller-flight');
  await pad(page, [B.L2]);
  await advance(page, 1);
  expect((await extras(page)).height).toBeLessThan(high);
  await pad(page, []);
  await combo(page, B.up, B.up, B.triangle); // the same again: down
  await advance(page, 4);
  expect((await extras(page)).flying).toBe(false);
  expect((await state(page)).player.walker.grounded).toBe(true);
  expect(problems).toEqual([]);
});

test('the small ones: vehicle upright, money, Ärger, night, no limit, frame time, jumping', async ({ page }) => {
  const problems: string[] = [];
  await boot(page, problems);
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.teleport(200, -905, 0);
    const spot = g.cheats.spawn('hatch', { x: 200, z: -915 });
    g.teleport(spot.x + 1.9, spot.z);
    g.advance(0.5);
    g.player.enterVehicle();
    const car = g.player.car;
    car.body.setTranslation({ ...car.position(), y: car.position().y + 1 }, true);
    car.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    g.advance(0.6);
  });
  expect((await state(page)).player.car.up).toBeLessThan(0.3);
  await type(page, 'flickflack');
  await advance(page, 1);
  expect((await state(page)).player.car.up).toBeGreaterThan(0.95);

  await type(page, 'zackzack');
  expect(await page.evaluate(() => (window as any).__game.player.car.unlimited)).toBe(true);
  await page.evaluate(() => (window as any).__game.events.emit('pursuit.changed', { stage: 3, searching: false }));
  await type(page, 'schuldlos');
  expect((await state(page)).game.aerger).toBe(0);
  await expect(page.locator('#pursuit .on')).toHaveCount(0);
  const money = (await state(page)).game.money;
  await type(page, 'zuschuss');
  expect((await state(page)).game.money).toBe(money + 10_000);
  await type(page, 'guckuck');
  await expect(page.locator('#frame-time')).toContainText('ms je Bild', { timeout: 20_000 });
  await type(page, 'wischiwaschi');
  await expect(page.locator('#toasts')).toContainText('Wetter');
  await type(page, 'schlafsack');
  expect((await extras(page)).night).toBe(true);
  await pictures(page, 3);
  await shot(page, '21-night-and-frame-time');

  // ---- the list: switches stay in it, a place takes the car along
  await page.keyboard.press('Tab');
  await select(page, 'cheats');
  await page.keyboard.press('e');
  await select(page, 'cheat:time');
  await page.keyboard.press('e');
  await expect(page.locator('#menu [data-id="cheat:time"]')).toContainText('Nacht: aus');
  await pictures(page, 3);
  await shot(page, '22-list');
  await select(page, 'cheat-places');
  await page.keyboard.press('e');
  await pictures(page);
  await shot(page, '23-places');
  await select(page, 'place:sight:orangerie');
  await page.keyboard.press('e');
  await advance(page, 1);
  let s = await state(page);
  expect(s.game.menu).toBeNull();
  expect(s.player.mode, 'with the car').toBe('car');
  expect(Math.hypot(s.player.car.x - 185, s.player.car.z + 630)).toBeLessThan(90);
  expect(s.player.car.up).toBeGreaterThan(0.95);
  await shot(page, '24-jumped-with-the-car');
  // to the mark on the map
  await page.evaluate(() => (window as any).__game.events.emit('waypoint.changed', { target: { x: 610, z: -600 } }));
  await type(page, 'huschhusch');
  await advance(page, 0.5);
  s = await state(page);
  expect(Math.hypot(s.player.car.x - 610, s.player.car.z + 600)).toBeLessThan(120);

  // ---- every place can be jumped to on foot, and one stands under the open sky there
  await page.evaluate(() => (window as any).__game.player.exitVehicle());
  const bad = await page.evaluate(() => {
    const g = (window as any).__game;
    return g.cheats.extras.state().places.filter((id: string) => {
      if (!g.cheats.extras.jumpTo(id)) return true;
      g.advance(0.3);
      const w = g.state().player.walker;
      return !w.grounded || g.player.physics.castRay(w.x, w.y + 0.5, w.z, 0, 1, 0, 100, 2) !== null;
    });
  });
  expect(bad).toEqual([]);

  // ---- a race or a job begins while flying: on the ground first
  await type(page, 'hochhaus');
  await advance(page, 1);
  await page.evaluate(() => (window as any).__game.events.emit('arcade.start', { id: 'probe', name: 'Probe', rule: '', keys: [], world: true }));
  expect((await extras(page)).flying).toBe(false);
  expect((await state(page)).player.walker.grounded).toBe(true);
  expect(problems).toEqual([]);
});
