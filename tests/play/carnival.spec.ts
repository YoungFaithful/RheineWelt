// The two days of carnival in the running game: the part comes with its date, the jester rises on time and is heard, the
// column moves, sweets are caught, and no car gets into it.
import { expect, test, type Page } from '@playwright/test';
import { loaded, open } from './_driver';

/* eslint-disable @typescript-eslint/no-explicit-any */
const state = (page: Page): Promise<any> => page.evaluate(() => (window as any).__game.carnival.state());
const run = (page: Page, seconds: number): Promise<void> => page.evaluate((s) => (window as any).__game.advance(s), seconds);

async function day(page: Page, date: string, hour: number, at: [number, number]): Promise<void> {
  await page.evaluate(([d, h]) => (window as any).__game.setDate(d, h), [date, hour] as const);
  await page.evaluate((p) => (window as any).__game.teleport(p[0], p[1], 0), at);
  await loaded(page);
  await run(page, 0.5);
  await expect.poll(async () => (await run(page, 0.2), (await state(page)).built), { timeout: 120_000 }).toBe(true);
}

test('opening: the jester rises at 11:11 and is heard from the front', async ({ page }) => {
  test.setTimeout(420_000);
  const problems = await open(page, 'traffic,xmas', 'street,clock,calendar,carnival');
  await day(page, '2006-11-11', 11, [-6583, -8304]);
  expect((await state(page)).what).toBe('opening');
  expect((await state(page)).risen).toBe(0);
  const programs = await page.evaluate(() => (window as any).__game.state().renderer.programs);
  // a jump in time would build the square anew: the clock runs through the minute while he watches
  await page.evaluate(() => (window as any).__game.press('interact'));
  await run(page, 0.2);
  expect(await state(page)).toMatchObject({ watching: true, risen: 0 });
  await expect(page.locator('#dialogue')).toBeVisible();
  for (let i = 0; i < 100 && (await state(page)).risen < 1; i++) await run(page, 1);
  expect((await state(page)).risen).toBe(1);
  await expect(page.locator('#dialogue')).toContainText('Hoppeditz');
  for (let i = 0; i < 14 && (await state(page)).watching; i++) {
    await page.evaluate(() => (window as any).__game.press('interact'));
    await run(page, 0.2);
  }
  expect(await state(page)).toMatchObject({ watching: false, heard: true });
  expect(await page.evaluate(() => (window as any).__game.state().renderer.programs)).toBe(programs);
  // the next day nothing of it is left
  await page.evaluate(() => (window as any).__game.setDate('2006-11-13', 12));
  await run(page, 0.5);
  expect(await state(page)).toMatchObject({ what: null, built: false });
  expect(problems).toEqual([]);
});

test('parade: it moves, sweets are caught, no car gets in', async ({ page }) => {
  test.setTimeout(420_000);
  const problems = await open(page, 'traffic,xmas', 'street,clock,calendar,carnival');
  await day(page, '2006-02-27', 13.6, [-6586, -8308]);
  const before = await state(page);
  expect(before.what).toBe('parade');
  expect(before.column.people).toBeGreaterThan(100);
  await run(page, 20);
  const after = await state(page);
  expect(after.head - before.head).toBeGreaterThan(12);
  expect(after.head - before.head).toBeLessThan(35);
  // the whole column passes: whoever stands at the edge gets something
  const purse = (): Promise<number> => page.evaluate(() => (window as any).__game.state().game.money);
  const poor = await purse();
  for (let i = 0; i < 12 && !(await state(page)).caught; i++) await run(page, 10);
  await run(page, 2);
  expect((await state(page)).caught).toBeGreaterThan(0);
  expect(await purse()).toBeGreaterThan(poor);
  // by car into the way
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.teleport(-6640, -8396, 0);
    g.placeCar(-6642, -8396, 0);
    g.advance(0.5);
    g.player.enterVehicle();
    g.advance(0.5);
    g.teleport(-6549, -8385, 0);
    g.advance(0.3);
  });
  const p = await page.evaluate(() => (window as any).__game.player.getPosition());
  expect(Math.hypot(p.x + 6549, p.z + 8385)).toBeGreaterThan(20);
  expect(problems).toEqual([]);
});
