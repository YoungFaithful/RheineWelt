// The cockpits of the helicopter and the plane in pictures, in the air. SHOTS=<folder>
import { expect, test } from '@playwright/test';

const OUT = process.env.SHOTS ?? process.env.RIG_OUT ?? 'test-results';
test.use({ viewport: { width: 1920, height: 1080 } });

test('from the pilot\'s seat', async ({ page }) => {
  test.setTimeout(800_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || (m.type() === 'warning' && /shader|program|WebGL/i.test(m.text()))) && problems.push(m.text().slice(0, 400)));
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/?as=player&on=airCockpits');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  const shot = (name: string): Promise<unknown> => page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 88 });
  const seen: unknown[] = [];
  for (const kind of ['helicopter', 'plane']) {
    seen.push(await page.evaluate(async (kind) => {
      const g = (window as any).__game;
      g.start(true);
      g.weather?.setWeather?.('fair', { now: true });
      g.setPreset('day');
      if (g.player.mode === 'foot') g.player.enterVehicle(true);
      const p = g.player.getPosition();
      g.player.swapCar(kind, { x: p.x, z: p.z, heading: 0 });
      g.player.enterVehicle(true);
      const c = g.player.cars()[0].car;
      const q = c.body.translation();
      // lifted by hand, with the engine running, and flying ahead
      c.rotor = 1;
      if (kind === 'plane') [c.prop, c.lever] = [1, 0.8];
      c.body.setTranslation({ x: q.x, y: q.y + 60, z: q.z }, true);
      const f = c.forward();
      c.body.setLinvel({ x: f.x * (kind === 'plane' ? 42 : 12), y: 1, z: f.z * (kind === 'plane' ? 42 : 12) }, true);
      g.player.setView('seat');
      g.setInput({ forward: 1, right: 0 });
      await new Promise((r) => setTimeout(r, 900));
      return { kind, view: g.player.viewNow(), height: Math.round(c.height), mode: g.player.mode };
    }, kind));
    await shot(`${kind}-ahead`);
    // down past the seat: the mouse, as a player does it
    await page.evaluate(() => { const g = (window as any).__game; g.player.inside.head.look = { yaw: 0.55, pitch: -1.05 }; });
    await page.waitForTimeout(120);
    await shot(`${kind}-down`);
    await page.evaluate(() => { const g = (window as any).__game; g.player.inside.head.look = { yaw: 0, pitch: 0.6 }; });
    await page.waitForTimeout(120);
    await shot(`${kind}-up`);
    await page.evaluate(() => { const g = (window as any).__game; g.setInput(null); g.player.setView('chase'); });
    await page.waitForTimeout(600);
    await shot(`${kind}-outside`);
  }
  console.log(`air: ${JSON.stringify(seen)}\nproblems: ${problems.slice(0, 8).join(' | ') || 'none'}`);
  expect(problems).toEqual([]);
});
