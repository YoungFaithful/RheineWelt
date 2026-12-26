// The driver's seat in pictures: small car, sports car, van; day, night, rain, a look to the left.
// SHOTS=<folder> KINDS=hatch,sport,van
import { expect, test } from '@playwright/test';

const OUT = process.env.SHOTS ?? process.env.RIG_OUT ?? 'test-results';
test.use({ viewport: { width: 1920, height: 1080 } });

test("from the driver's seat", async ({ page }) => {
  test.setTimeout(800_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || (m.type() === 'warning' && /shader|program|WebGL/i.test(m.text()))) && problems.push(m.text().slice(0, 400)));
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/?start=schloss&as=player');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.weather?.setWeather?.('clear', { now: true });
    g.setPreset('day');
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    const pts = g.route({ x: 603, z: -345 }, { x: 250, z: -850 }, { for: 'car' }).points;
    const k = Math.floor(pts.length / 3);
    const [a, b] = [pts[k], pts[k + 1]];
    (window as any).__at = { x: a.x, z: a.z, heading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
  });
  const shot = async (name: string): Promise<void> => {
    await page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 88 });
  };
  const costs: Record<string, unknown> = {};
  for (const kind of (process.env.KINDS ?? 'hatch,sport,van').split(',')) {
    await page.evaluate((kind) => {
      const g = (window as any).__game;
      const at = (window as any).__at;
      g.player.swapCar(kind, at);
      g.placeCar(at.x, at.z, (at.heading * 180) / Math.PI);
      g.player.enterVehicle(true);
    }, kind);
    await page.waitForTimeout(3500);
    // the views go round by the key, and come back to where they began
    const round = await page.evaluate(async () => {
      const g = (window as any).__game;
      const seen = [g.player.viewNow()];
      for (let i = 0; i < 4; i++) {
        g.press('camera');
        await new Promise((r) => setTimeout(r, 250));
        seen.push(g.player.viewNow());
      }
      return seen;
    });
    expect(round).toEqual(['chase', 'near', 'bonnet', 'seat', 'chase']);
    const cost = async (view: string): Promise<unknown> => page.evaluate(async (view) => {
      const g = (window as any).__game;
      g.player.setView(view);
      await new Promise((r) => setTimeout(r, 1200));
      const t: number[] = [];
      let last = performance.now();
      while (t.length < 90) {
        const now = await new Promise<number>((r) => requestAnimationFrame(r));
        t.push(now - last);
        last = now;
      }
      t.sort((a, b) => a - b);
      const r = g.state().renderer;
      return { middle: +t[45]!.toFixed(1), p95: +t[85]!.toFixed(1), calls: r.calls, triangles: r.triangles, geometries: r.geometries, textures: r.textures };
    }, view);
    costs[kind] = { chase: await cost('chase'), seat: await cost('seat') };
    await shot(`${kind}-day`);
    // map, money and hint stay in the picture, and the hint leaves the instruments free
    for (const id of ['#radar', '#wallet', '#hint']) await expect(page.locator(id), `${kind}: ${id}`).toBeVisible();
    expect((await page.locator('#hint').boundingBox())!.x, `${kind}: hint beside the wheel`).toBeGreaterThan(1300);
    // rolling with the wheel turned
    await page.evaluate(() => (window as any).__game.setInput({ forward: 1, right: -0.5 }));
    await page.waitForTimeout(1300);
    await shot(`${kind}-driving`);
    await page.evaluate((kind) => {
      const g = (window as any).__game;
      const at = (window as any).__at;
      g.setInput(null);
      g.player.swapCar(kind, at);
      g.player.enterVehicle(true);
      g.hold?.('lookLeft', true);
    }, kind);
    await page.waitForTimeout(1200);
    await shot(`${kind}-left`);
    await page.evaluate(() => { const g = (window as any).__game; g.hold?.('lookLeft', false); g.setPreset('night'); });
    await page.waitForTimeout(1800);
    await shot(`${kind}-night`);
    await page.evaluate(() => { const g = (window as any).__game; g.setPreset('day'); g.weather?.setWeather?.('rain', { now: true }); });
    await page.waitForTimeout(3000);
    await shot(`${kind}-rain`);
    await page.evaluate(() => { const g = (window as any).__game; g.weather?.setWeather?.('clear', { now: true }); g.player.setView('chase'); });
    await page.waitForTimeout(500);
  }
  await shot('back-outside');
  console.log(`inside: ${JSON.stringify(costs, null, 1)}\nproblems: ${problems.slice(0, 8).join(' | ') || 'none'}`);
  expect(problems).toEqual([]);
});
