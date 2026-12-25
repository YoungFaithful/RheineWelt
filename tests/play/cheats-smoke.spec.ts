// The short way through: type a word, a car appears, get in, drive off, get out, fly and land.
import { expect, test } from '@playwright/test';

test('cheats: a car by its word, get in, drive off, fly, land', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  const run = (f: string) => page.evaluate(f) as Promise<any>;
  const player = () => run('__game.state().player');
  const shot = (name: string) => page.screenshot({ path: `docs/screenshots/cheats/${name}.png` });
  await run('__game.start(true); __game.holdTime(true); __game.teleport(200, -905, 0); __game.advance(0.5)');

  await page.keyboard.type('haifisch', { delay: 30 });
  let p = await player();
  expect(p.cars.map((c: any) => c.kind)).toEqual(['estate', 'sport']);
  const spawned = p.cars[1];
  await run('__game.advance(1)');
  await run('__game.setInput({ forward: 1 })');
  for (let i = 0; i < 20 && !(await player()).vehicleInReach; i++) await run('__game.advance(0.1)');
  await run('__game.setInput(null); __game.advance(0.3)');
  await page.keyboard.press('e');
  p = await player();
  expect(p).toMatchObject({ mode: 'car', carId: spawned.id });
  await run('__game.setInput({ forward: 1, right: 0, handbrake: false }); __game.advance(2)');
  await shot('10-smoke-driving');
  p = await player();
  expect(Math.hypot(p.car.x - spawned.x, p.car.z - spawned.z)).toBeGreaterThan(8);
  await run('__game.setInput({ forward: 0, handbrake: true }); __game.advance(3); __game.setInput(null)');

  // a bicycle too, from the other list of kinds
  expect(await run("__game.cheats.run('vehicle:bicycle')")).toBe(true);
  expect((await player()).cars.map((c: any) => c.kind)).toContain('bicycle');

  await page.keyboard.type('hochhaus', { delay: 30 });
  await run('__game.setInput({ jump: true }); __game.advance(4); __game.setInput({ jump: false, forward: 1, run: true }); __game.advance(1.5)');
  expect((await player()).flying).toBe(true);
  await expect(page.locator('#flight b')).toContainText('m');
  await shot('11-smoke-flying');
  await run('__game.setInput(null)');
  await page.keyboard.type('hochhaus', { delay: 30 });
  await run('__game.advance(4)');
  p = await player();
  expect(p.flying).toBe(false);
  expect(p.walker.grounded).toBe(true);
  await shot('12-smoke-landed');
  expect(errors).toEqual([]);
});
