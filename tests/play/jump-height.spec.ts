// The height of a jump is measured from the floor the wheels drive on: a hop in the riverside tunnel is no jump of six
// metres, a real jump at a marked place still counts. Needs a world with both places. SHOTS=<folder>
import { expect, test, type Page } from '@playwright/test';
import places from '../../regions/de-0211-duesseldorf/content/jumps/places.json' with { type: 'json' };

/* eslint-disable @typescript-eslint/no-explicit-any */
const OUT = process.env.SHOTS ?? process.env.RIG_OUT ?? 'test-results';
test.use({ viewport: { width: 1600, height: 900 } });

/** Begins in the car at a place and waits in running time until the ground there is loaded. `deg`: compass. */
async function begin(page: Page, x: number, z: number, deg: number): Promise<void> {
  await page.goto('/?as=player');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  await page.evaluate(([x, z, deg]) => {
    const g = (window as any).__game;
    g.start(true);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    g.player.placeCar(x, z, deg);
  }, [x, z, deg] as const);
  await page.waitForTimeout(12_000);
  await page.evaluate(() => { const g = (window as any).__game; g.holdTime(true); g.setPreset('day'); });
}

test('a hop in the tunnel is no jump', async ({ page }) => {
  test.setTimeout(900_000);
  const id = 'kurs-checkpoint-rheinufertunnel';
  await begin(page, -6571, -9073, 180);
  expect(await page.evaluate((id) => { const g = (window as any).__game; if (g.player.mode === 'foot') g.player.enterVehicle(true); g.advance(0.5); return g.game.street.test.start(id); }, id)).toBe(true);
  await page.waitForTimeout(12_000); // the race keeps its whole course loaded
  const seen = await page.evaluate(() => {
    const g = (window as any).__game;
    const air: any[] = [];
    let s = 0;
    for (let t = 0; t < 120; t += 0.1) {
      const r = g.state().game.street.race;
      if (!r || (s = r.s) >= 1330) break;
      const p = g.player.getPosition();
      const h = g.player.cars()[0].car.heading();
      const want = Math.atan2(-(r.aim.x - p.x), -(r.aim.z - p.z));
      const err = Math.atan2(Math.sin(want - h), Math.cos(want - h));
      const over = g.player.getSpeed() - Math.min(Math.sqrt(4.2 * Math.max(10, r.bend)), Math.abs(err) > 0.5 ? 9 : 70);
      g.setInput({ forward: over > 3 ? -1 : over > 0 ? 0 : 1, right: Math.max(-1, Math.min(1, -err * 2.5)) });
      g.advance(0.1);
      const j = g.stunts();
      if (j.phase !== 'ground') air.push([Math.round(r.s), j.phase, +g.player.getPosition().y.toFixed(2), Math.round(g.player.getSpeed() * 3.6)]);
    }
    return { s, air, last: g.stunts().last };
  });
  console.log(`tunnel: ${JSON.stringify(seen)}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/jump-tunnel.jpg`, type: 'jpeg', quality: 88 });
  expect(seen.s).toBeGreaterThan(1300);
  expect(seen.last).toBeNull();
});

test('a real jump still counts, with its height', async ({ page }) => {
  test.setTimeout(900_000);
  const p = places.find((q) => q.id === 'nuernberger')!;
  await begin(page, p.x + Math.sin(p.heading) * p.run, p.z + Math.cos(p.heading) * p.run, (-p.heading * 180) / Math.PI);
  const seen = await page.evaluate((heading) => {
    const g = (window as any).__game;
    for (let t = 0; t < 25 && !g.stunts().last; t += 0.1) {
      const h = g.player.cars()[0].car.heading();
      const err = Math.atan2(Math.sin(heading - h), Math.cos(heading - h));
      g.setInput({ forward: 1, right: Math.max(-1, Math.min(1, -err * 2.5)) });
      g.advance(0.1);
    }
    g.setInput(null);
    return g.stunts().last;
  }, p.heading);
  console.log(`jump: ${JSON.stringify(seen)}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/jump-real.jpg`, type: 'jpeg', quality: 88 });
  expect(seen?.place).toBe('nuernberger');
  expect(seen.height).toBeGreaterThan(0.5);
  expect(seen.height).toBeLessThan(6);
});
