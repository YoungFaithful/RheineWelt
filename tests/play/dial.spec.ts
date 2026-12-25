// The speed dial: absent on foot, true to the body's real speed while driving, clear of its neighbours.
import { expect, test, type Page } from '@playwright/test';

/** Drives with fixed inputs, draws one picture, and compares the shown number with the body's own speed. */
const drive = (page: Page, input: { forward: number; right: number; handbrake?: boolean }, seconds: number) =>
  page.evaluate(
    ([input, seconds]) => {
      const g = (window as any).__game;
      g.setInput(input);
      for (let i = 0; i < Math.round(seconds * 60); i++) g.player.fixedUpdate(1 / 60);
      g.advance(1 / 60);
      const v = g.player.car.body.linvel();
      const lit = (name: string) => document.querySelector(`#dial .${name}`)!.classList.contains('on');
      return { shown: Number(document.querySelector('#dial .kmh')!.textContent), real: Math.hypot(v.x, v.z) * 3.6, reverse: lit('reverse'), handbrake: lit('handbrake') };
    },
    [input, seconds] as const,
  );

test('the dial shows the real speed in the car and is gone on foot', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.click('#play, #continue');
  await page.waitForFunction(() => (window as any).__game.isStarted());
  await page.evaluate(() => (window as any).__game.holdTime(true));
  await expect(page.locator('#dial')).toBeHidden();

  // the long straight of Koblenzer Straße
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.player.swapCar('estate', { x: 521.1, z: -56.2, heading: 0.803 });
    g.player.enterVehicle(true);
  });
  const still = await drive(page, { forward: 0, right: 0 }, 1);
  await expect(page.locator('#dial')).toBeVisible();
  expect(still.shown).toBe(0);
  expect(still.reverse).toBe(false);

  const moments = [await drive(page, { forward: 1, right: 0 }, 1.5), await drive(page, { forward: 1, right: 0 }, 3), await drive(page, { forward: -1, right: 0 }, 1)];
  console.log('dial', JSON.stringify(moments));
  for (const m of moments) expect(Math.abs(m.shown - m.real)).toBeLessThanOrEqual(1);
  expect(moments[1]!.shown).toBeGreaterThan(moments[0]!.shown + 20);
  expect(moments[2]!.shown).toBeLessThan(moments[1]!.shown);

  const held = await drive(page, { forward: 0, right: 0, handbrake: true }, 6);
  expect(held).toMatchObject({ shown: 0, handbrake: true });
  const back = await drive(page, { forward: -1, right: 0 }, 1.5);
  expect(back).toMatchObject({ reverse: true, handbrake: false });
  expect(back.shown).toBeGreaterThan(5);
  expect(Math.abs(back.shown - back.real)).toBeLessThanOrEqual(1);

  const box = async (id: string) => (await page.locator(id).boundingBox())!;
  const [dial, radio, radar] = [await box('#dial'), await box('#radio'), await box('#radar')];
  expect(radio.y + radio.height).toBeLessThanOrEqual(dial.y);
  expect(radar.x + radar.width).toBeLessThan(dial.x);

  await page.evaluate(() => {
    const g = (window as any).__game;
    g.setInput({ forward: 0, right: 0, handbrake: true });
    g.advance(2);
    g.player.exitVehicle();
    g.advance(1);
  });
  expect(await page.evaluate(() => (window as any).__game.state().player.mode)).toBe('foot');
  await expect(page.locator('#dial')).toBeHidden();
});
