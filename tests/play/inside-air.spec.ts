// The cockpits of the helicopter and the plane in pictures, in the air: the helicopter flown with the real keys, at two
// screen shapes; the plane is lifted by hand. SHOTS=<folder>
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
  await page.goto('/?start=schloss&as=player&on=airCockpits');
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
      // southwards: to the north the loaded world ends after a few metres
      g.player.swapCar(kind, { x: p.x, z: p.z, heading: Math.PI });
      g.player.enterVehicle(true);
      g.player.setView('seat');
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
    await page.setViewportSize({ width: 1920, height: 1200 });
    await page.waitForTimeout(400);
    await shot(`${kind}-ahead-16x10`);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(400);
    if (kind === 'plane') {
      // the nose up with the real key: some horizon has to stay in the picture
      await page.evaluate(() => (window as any).__game.setInput(null));
      await page.keyboard.down('KeyW');
      await page.keyboard.down('Space');
      await page.waitForTimeout(1800);
      const nose = await page.evaluate(() => (window as any).__game.player.cars()[0].car.forward().y);
      await shot('plane-climb');
      await page.keyboard.up('Space');
      await page.keyboard.up('KeyW');
      expect(nose).toBeGreaterThan(0.3);
      await page.evaluate(() => (window as any).__game.setInput({ forward: 1, right: 0 }));
      await page.waitForTimeout(1500);
    }
    // down past the seat: the mouse, as a player does it
    await page.evaluate(() => { const g = (window as any).__game; g.player.inside.head.look = { yaw: 0.55, pitch: -1.05 }; });
    await page.waitForTimeout(120);
    await shot(`${kind}-down`);
    await page.evaluate(() => { const g = (window as any).__game; g.player.inside.head.look = { yaw: 0, pitch: 0.6 }; });
    await page.waitForTimeout(120);
    await shot(`${kind}-up`);
    // drops on the windscreen
    await page.evaluate(() => { const g = (window as any).__game; g.player.inside.head.look = { yaw: 0, pitch: 0 }; g.weather?.setWeather?.('rain', { now: true }); });
    await page.waitForTimeout(2500);
    await shot(`${kind}-rain`);
    await page.evaluate(() => { const g = (window as any).__game; g.setInput(null); g.player.setView('chase'); });
    await page.waitForTimeout(600);
    await shot(`${kind}-outside`);
  }
  console.log(`air: ${JSON.stringify(seen)}\nproblems: ${problems.slice(0, 8).join(' | ') || 'none'}`);
  expect(problems).toEqual([]);
});

test('the helicopter flown from the seat with the keys', async ({ page }) => {
  test.setTimeout(800_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || (m.type() === 'warning' && /shader|program|WebGL/i.test(m.text()))) && problems.push(m.text().slice(0, 400)));
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/?start=schloss&as=player&on=airCockpits');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.weather?.setWeather?.('fair', { now: true });
    g.setPreset('day');
  });
  // the note that says how to get in goes once he is in
  const note = page.locator('.toast', { hasText: 'Dein Kombi' });
  await expect(note).toBeVisible();
  await page.evaluate(() => (window as any).__game.player.enterVehicle(true));
  await expect(note).toHaveCount(0, { timeout: 1500 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    // standing on the ground in the plane
    const p = g.player.getPosition();
    // southwards: to the north the loaded world ends after a few metres
    g.player.swapCar('plane', { x: p.x, z: p.z, heading: Math.PI });
    g.player.enterVehicle(true);
    g.player.setView('seat');
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/plane-ground.jpg`, type: 'jpeg', quality: 88 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.player.getPosition();
    g.player.swapCar('helicopter', { x: p.x, z: p.z, heading: Math.PI });
    g.player.enterVehicle(true);
    g.player.setView('chase');
  });
  const shot = (name: string): Promise<unknown> => page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 88 });
  const now = (): Promise<{ view: string; height: number; kmh: number }> => page.evaluate(() => {
    const g = (window as any).__game;
    const c = g.player.cars()[0].car;
    return { view: g.player.viewNow(), height: c.height, kmh: c.speed() * 3.6 };
  });
  // round to the seat with the key a player presses
  for (let i = 0; i < 4 && (await now()).view !== 'seat'; i++) {
    await page.keyboard.press('KeyV');
    await page.waitForTimeout(250);
  }
  await shot('flown-ground');
  await page.keyboard.down('Space');
  for (let i = 0; i < 120 && (await now()).height < 45; i++) await page.waitForTimeout(500);
  await page.keyboard.up('Space');
  await page.waitForTimeout(1500);
  const up = await now();
  await shot('flown-hover');
  await page.setViewportSize({ width: 1920, height: 1200 });
  await page.waitForTimeout(600);
  await shot('flown-hover-16x10');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(6000);
  const ahead = await now();
  await shot('flown-ahead-16x10');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(600);
  await shot('flown-ahead');
  await page.keyboard.down('Comma');
  await page.waitForTimeout(900);
  await shot('flown-left');
  await page.keyboard.up('Comma');
  await page.waitForTimeout(1200);
  await page.evaluate(() => { const g = (window as any).__game; g.player.inside.head.look = { yaw: 0.55, pitch: -1.05 }; });
  await page.waitForTimeout(120);
  await shot('flown-down');
  await page.keyboard.up('KeyW');
  console.log(`flown: ${JSON.stringify({ up, ahead })}\nproblems: ${problems.slice(0, 8).join(' | ') || 'none'}`);
  expect(up.view).toBe('seat');
  expect(up.height).toBeGreaterThan(30);
  expect(ahead.kmh).toBeGreaterThan(15);
  expect(problems).toEqual([]);
});
