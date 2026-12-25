// One smoke run of the police in the running game (docs/dev/pursuit.md): stage 1 by the horn, sorry,
// then caught in the car. Everything else is in tests/unit/blaulicht*.test.ts. The switch is on
// through the address.
import { expect, test, type Page } from '@playwright/test';

const PICTURES = 'docs/screenshots/blaulicht';
/* eslint-disable @typescript-eslint/no-explicit-any */
const police = (page: Page) => page.evaluate(() => (window as any).__game.state().game.blaulicht as any);
const game = (page: Page) => page.evaluate(() => (window as any).__game.state().game as any);
const player = (page: Page) => page.evaluate(() => (window as any).__game.state().player as any);
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const press = (page: Page, name: string) =>
  page.evaluate((n) => {
    (window as any).__game.press(n);
    (window as any).__game.advance(0.1);
  }, name);
/** Lets time pass until the condition on the police state holds; returns the seconds, or -1. */
const until = (page: Page, condition: string, most: number) =>
  page.evaluate(
    ([condition, most]) => {
      const g = (window as any).__game;
      const holds = new Function('p', 'g', `return ${condition}`);
      for (let t = 0; t < (most as number); t += 0.25) {
        if (holds(g.state().game.blaulicht, g.state().game)) return t;
        g.advance(0.25);
      }
      return -1;
    },
    [condition, most] as const,
  );
const picture = async (page: Page, name: string) => {
  await page.waitForTimeout(700); // a few drawn frames at the held moment
  await page.screenshot({ path: `${PICTURES}/${name}.png` });
};

async function start(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto('/?on=blaulicht');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
    g.game.police.test.calm();
  });
  return problems;
}
/** Puts the player on foot on the pavement side of the nearest road, and says where the road is. */
const onRoad = (page: Page, x: number, z: number) => page.evaluate(([x, z]) => (window as any).__game.nearestRoad(x, z, { for: 'car' }), [x, z] as const);

test('stage 1: honking brings a shout, sorry ends it; honked on and caught at stage 3', async ({ page }) => {
  test.setTimeout(400_000);
  const problems = await start(page);
  const road = await onRoad(page, 454, -760);
  // in the car in front of the houses: three times the horn
  await page.evaluate((r) => {
    const g = (window as any).__game;
    g.placeCar?.(r.x, r.z, 0);
    g.teleport(r.x + 2.2, r.z);
    g.advance(0.3);
  }, road);
  await press(page, 'interact');
  expect((await player(page)).mode).toBe('car');
  for (let i = 0; i < 3; i++) await press(page, 'horn');
  expect((await police(page)).phase).toBe('zuruf');
  expect((await police(page)).stage).toBe(1);
  await expect(page.locator('#pursuit')).toHaveAttribute('data-stage', '1');
  await expect(page.locator('#pursuit')).toBeInViewport();
  await picture(page, 'stufe-1');
  expect((await game(page)).hint).toContain('entschuldigen');
  await press(page, 'interact');
  expect((await police(page)).phase).toBe('ruhe');

  // a patrol on the same road sees him misbehave; he runs, then stands still: caught
  await page.evaluate((r) => {
    const g = (window as any).__game;
    g.game.police.test.patrol(r.x, r.z - 45, 0 + Math.PI);
    g.advance(1.5);
  }, road);
  await page.evaluate(() => (window as any).__game.events.emit('deed.done', { deed: 'fahrzeugklau' }));
  await advance(page, 0.2);
  expect(await until(page, "p.phase === 'jagd'", 5)).toBeGreaterThanOrEqual(0);
  const caught = await until(page, 'g.dialogueOpen', 60);
  expect(caught, 'boxed in where he stands').toBeGreaterThanOrEqual(0);
  await picture(page, 'erwischt');
  const before = await game(page);
  for (let i = 0; i < 12 && (await game(page)).dialogueOpen; i++) await press(page, 'interact');
  const after = await police(page);
  expect(after.phase).toBe('ruhe');
  expect(after.towed, 'the car is in the yard').toBeGreaterThan(0);
  expect(after.akte.join()).toContain('Führerschein');
  expect((await game(page)).money).toBeLessThanOrEqual(before.money);
  expect((await player(page)).mode, 'at home, on foot').toBe('foot');
  expect(problems).toEqual([]);
});
