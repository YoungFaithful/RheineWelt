// The cheats by their real inputs: typed words, button combinations of the simulated controller, and
// the list in the bag. Pictures go to docs/screenshots/cheats/ — look at them.
import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'docs/screenshots/cheats';
const B = { cross: 0, circle: 1, square: 2, triangle: 3, L1: 4, R1: 5, L2: 6, R2: 7, options: 9, up: 12, down: 13, left: 14, right: 15, touch: 17 } as const;

const state = (page: Page) => page.evaluate(() => (window as any).__game.state());
const cheats = (page: Page) => page.evaluate(() => (window as any).__game.cheats.state());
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

test('type a word: a car appears, get in, drive off; the list and the save know it', async ({ page }) => {
  const problems: string[] = [];
  await boot(page, problems);
  expect((await cheats(page)).used).toEqual([]);
  await page.evaluate(() => (window as any).__game.teleport(200, -905, 0));
  await advance(page, 0.5);

  // ---- ordinary keys are no cheats, and a word that is not finished does nothing
  await type(page, 'wasdhaifi');
  await page.keyboard.press('Shift');
  expect((await state(page)).player.cars).toHaveLength(1);
  await type(page, 'sch');
  await expect(page.locator('#toasts')).toContainText('Sportwagen steht bereit');
  let s = await state(page);
  expect(s.player.cars).toHaveLength(2);
  const spawned = s.player.cars[1];
  expect(spawned.kind).toBe('sport');
  expect(s.player.mode, 'no key of the word acted in the game').toBe('foot');
  await advance(page, 1);
  s = await state(page);
  const there = s.player.cars[1];
  expect(there.up).toBeGreaterThan(0.97);
  expect(Math.hypot(there.x - spawned.x, there.z - spawned.z), 'stands still').toBeLessThan(0.1);
  expect(there.z, 'in front (north)').toBeLessThan(s.player.walker.z - 3);
  await shot(page, '01-spawned');

  // ---- walk up to it, get in with E, drive off; the first car stays
  const first = s.player.cars[0];
  await input(page, { forward: 1 });
  for (let i = 0; i < 20 && !(await state(page)).player.vehicleInReach; i++) await advance(page, 0.1);
  await input(page, { forward: 0 });
  await advance(page, 0.3);
  await expect(page.locator('#hint')).toHaveText('E – einsteigen');
  await page.keyboard.press('e');
  s = await state(page);
  expect(s.player).toMatchObject({ mode: 'car', carId: spawned.id });
  expect(s.player.car.kind).toBe('sport');
  await input(page, { forward: 1, right: 0, handbrake: false });
  await advance(page, 2.5);
  await shot(page, '02-driving');
  s = await state(page);
  expect(Math.hypot(s.player.car.x - there.x, s.player.car.z - there.z)).toBeGreaterThan(12);
  const left = s.player.cars.find((c: any) => c.id === first.id);
  expect(Math.hypot(left.x - first.x, left.z - first.z)).toBeLessThan(0.1);
  await input(page, { forward: 0, handbrake: true });
  await advance(page, 3);
  await input(page, null);

  // ---- the list in the bag, beside "Spiele": the mark, the word of what was used, and one more vehicle
  await page.keyboard.press('Tab');
  await select(page, 'cheats');
  await page.keyboard.press('e');
  await expect(page.locator('#menu .note').first()).toHaveText('Dieser Spielstand: mit Schummeln.');
  await select(page, 'cheat-vehicles');
  await page.keyboard.press('e');
  await expect(page.locator('#menu [data-id="cheat:vehicle:sport"]')).toContainText('tippen: haifisch');
  await expect(page.locator('#menu [data-id="cheat:vehicle:offroad"]')).not.toContainText('waldfuchs');
  await pictures(page);
  await shot(page, '03-list');
  await select(page, 'cheat:vehicle:offroad');
  await page.keyboard.press('e');
  s = await state(page);
  expect(s.game.menu).toBeNull();
  expect(s.player.cars.map((c: any) => c.kind).sort()).toEqual(['estate', 'offroad', 'sport']);
  await advance(page, 1);
  await shot(page, '04-in-front-of-the-car');

  // ---- saved: both cars, which one was driven, and the mark; gone with a new game
  await page.keyboard.press('Escape');
  await expect(page.locator('#cheats .note')).toHaveText('Dieser Spielstand: mit Schummeln.');
  await page.locator('#pm-cheats').click();
  await page.locator('#pm-cheats-1').click();
  await expect(page.locator('#cheat-vehicle-sport')).toContainText('tippen: haifisch');
  await shot(page, '05-pause');
  const before = (await state(page)).player;
  await page.reload();
  await boot(page, problems, false);
  const after = (await state(page)).player;
  expect(after.mode).toBe('car');
  expect(after.carId).toBe(before.carId);
  expect(after.cars.map((c: any) => `${c.id} ${c.kind}`).sort()).toEqual(before.cars.map((c: any) => `${c.id} ${c.kind}`).sort());
  expect(Math.hypot(after.car.x - before.car.x, after.car.z - before.car.z)).toBeLessThan(1);
  expect((await cheats(page)).used).toContain('vehicle:sport');
  await page.reload();
  await boot(page, problems, true);
  expect((await cheats(page)).used).toEqual([]);
  expect((await state(page)).player.cars).toHaveLength(1);
  expect(problems).toEqual([]);
});

test('for other tests: a vehicle at a place, on a bridge deck, never in a house', async ({ page }) => {
  const problems: string[] = [];
  await boot(page, problems);
  const at = (kind: string, where: unknown) => page.evaluate(({ kind, where }) => (window as any).__game.cheats.spawn(kind, where), { kind, where });
  const cars = async () => (await state(page)).player.cars as any[];
  for (const kind of ['estate', 'hatch', 'sport', 'offroad']) {
    const spot = await at(kind, 'schloss-ostplatz');
    expect(spot, kind).not.toBeNull();
    await advance(page, 0.5);
    const c = (await cars()).find((o) => o.id === spot.vehicle);
    expect(c.up, kind).toBeGreaterThan(0.95);
    expect(Math.hypot(c.x - spot.x, c.z - spot.z), kind).toBeLessThan(0.3);
  }
  const list = await cars();
  for (const a of list) for (const b of list) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z), 'side by side').toBeGreaterThan(1.8);
  await page.evaluate(() => {
    const g = (window as any).__game;
    const cars = g.state().player.cars;
    const [x, z] = ['x', 'z'].map((k) => cars.reduce((sum: number, c: any) => sum + c[k], 0) / cars.length);
    const from = g.cheats.spawn('hatch', { x: x! - 14, z: z! + 6 }); // only for a free spot to stand
    g.player.removeCar(from.vehicle);
    g.teleport(from.x, from.z);
    g.setCamera({ compassDeg: (Math.atan2(x! - from.x, from.z - z!) * 180) / Math.PI, distance: 6, pitch: 0.35 });
  });
  await advance(page, 0.5);
  await shot(page, '06-all-cars');

  // inside the palace: beside it instead
  const palace = await at('estate', { x: 98, z: -890 });
  expect(palace).not.toBeNull();
  expect(await page.evaluate((p) => (window as any).__game.player.physics.castRay(p.x, p.y + 0.5, p.z, 0, 1, 0, 100, 2), palace)).toBeNull();

  if (await page.evaluate(() => (window as any).__game.world.stats.bridgeTriangles as number)) {
    const deck = await at('hatch', { x: 667, z: -908, y: 50, compassDeg: 215 });
    expect(deck.y).toBeGreaterThan(48);
    // and by the cheat itself, standing on the deck; not down on the street
    await page.evaluate(() => (window as any).__game.teleport(682, -885, 215, 49.5));
    await advance(page, 0.3);
    await type(page, 'flohsack');
    await advance(page, 1);
    const last = (await cars()).at(-1);
    expect(last.y - 0.8).toBeGreaterThan(48);
    expect(last.up).toBeGreaterThan(0.95);
    await shot(page, '07-on-the-bridge');
  }
  // many: the oldest go away, the player's own stays
  for (let i = 0; i < 12; i++) await at('hatch', 'schloss-ostplatz');
  expect((await cars()).length).toBeLessThanOrEqual(10);
  expect((await cars()).some((c) => c.id === 'auto-1')).toBe(true);
  expect(problems).toEqual([]);
});

test('with the controller: L1 + R1 and three buttons, and the list', async ({ page }) => {
  const problems: string[] = [];
  await boot(page, problems);
  await page.evaluate(() => (window as any).__game.teleport(200, -905, 0));
  await advance(page, 0.5);
  await combo(page, B.right, B.right, B.square);
  let s = await state(page);
  expect(s.player.cars.map((c: any) => c.kind)).toEqual(['estate', 'sport']);
  expect(await page.evaluate(() => (window as any).__game.device())).toBe('pad');
  await advance(page, 0.2);
  expect((await state(page)).player.walker.grounded, 'square did not jump').toBe(true);
  // the bag with d-pad up: once by itself, never as part of a combination
  await combo(page, B.up, B.up, B.up);
  expect((await state(page)).game.menu).toBeNull();
  const tap = async (b: number) => {
    await pad(page, [b]);
    await pad(page, []);
  };
  await tap(B.up);
  expect((await state(page)).game.menu?.id).toBe('bag');
  await select(page, 'cheats', () => tap(B.down));
  await tap(B.cross);
  await select(page, 'cheat-vehicles', () => tap(B.down));
  await tap(B.cross);
  await expect(page.locator('#menu [data-id="cheat:vehicle:sport"]')).toContainText('L1 + R1 halten: → → □');
  await shot(page, '08-controller-list');
  await select(page, 'cheat:vehicle:hatch', () => tap(B.down));
  await tap(B.cross);
  s = await state(page);
  expect(s.player.cars.map((c: any) => c.kind)).toEqual(['estate', 'sport', 'hatch']);
  // get in with the controller's own button
  const at = s.player.cars[1];
  await page.evaluate((c) => (window as any).__game.teleport(c.x - 1.9, c.z, 0), at);
  await advance(page, 0.3);
  await tap(B.triangle);
  s = await state(page);
  expect(s.player).toMatchObject({ mode: 'car', carId: at.id });
  expect(problems).toEqual([]);
});
