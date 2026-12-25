// The map: point somewhere, J, and one is there; and by the cheat, where a plain click jumps.
import { expect, test } from '@playwright/test';

test('jump to a point of the map, on foot and with the car', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  const run = (f: string) => page.evaluate(f) as Promise<any>;
  await run('__game.start(true); __game.holdTime(true); __game.teleport(200, -905, 0); __game.advance(0.5)');
  await page.waitForTimeout(300);

  await page.keyboard.press('m');
  await expect(page.locator('#map-help')).toContainText('J: hierhin springen');
  const size = page.viewportSize()!;
  const at = { x: size.width / 2 + 120, y: size.height / 2 + 90 };
  await page.mouse.move(at.x, at.y);
  const view = await run('__game.map()');
  const goal = { x: view.cx + 120 / view.zoom, z: view.cz + 90 / view.zoom };
  await page.screenshot({ path: 'docs/screenshots/cheats/20-map.jpg', type: 'jpeg', quality: 75 });
  await page.keyboard.press('j');
  await expect(page.locator('#map')).toBeHidden();
  await run('__game.advance(0.5)');
  let p = await run('__game.state().player');
  expect(Math.hypot(p.walker.x - goal.x, p.walker.z - goal.z)).toBeLessThan(40);
  expect(p.walker.grounded).toBe(true);

  await run("__game.teleport(610, -600); (() => { const s = __game.cheats.spawn('hatch'); __game.teleport(s.x + 1.9, s.z); __game.advance(0.5); __game.player.enterVehicle(); })()");
  await page.keyboard.type('zauberfinger', { delay: 30 });
  await expect(page.locator('#map-help')).toContainText('Klick oder Leertaste: hierhin springen');
  const before = await run('__game.state().player.car');
  await page.mouse.click(size.width / 2 - 200, size.height / 2 + 60);
  await expect(page.locator('#map')).toBeHidden();
  await run('__game.advance(1)');
  p = await run('__game.state().player');
  expect(p.mode).toBe('car');
  expect(p.car.up).toBeGreaterThan(0.95);
  expect(Math.abs(p.car.speed)).toBeLessThan(0.5);
  expect(Math.hypot(p.car.x - before.x, p.car.z - before.z)).toBeGreaterThan(40);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'docs/screenshots/cheats/21-map-jumped.jpg', type: 'jpeg', quality: 75 });
  expect(errors).toEqual([]);
});
