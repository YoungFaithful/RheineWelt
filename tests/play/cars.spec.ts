// The cars made in code, in the running game: each is spawned, entered by key, driven a short course and left;
// then they stand side by side. PICTURES=1 writes docs/screenshots/vehicles/<id>-stand.jpg and a picture of each group.
import { expect, test, type Page } from '@playwright/test';

const GROUPS = {
  'vier-wagen': ['suv_turbo', 'gt_track', 'saloon_80s', 'saloon_diesel'],
  'neue-wagen-1': ['mini_retro', 'hatch_turbo', 'roadster', 'rally_awd', 'coupe_v6'],
  'neue-wagen-2': ['muscle_v8', 'coupe_six', 'coupe_biturbo', 'saloon_v8', 'wedge_v10'],
};
/** Ends before the tree near (240, -899). */
const COURSE = [[232, -893], [246, -889], [246, -898]];

async function shot(page: Page, name: string, from: number[], to: number[]): Promise<void> {
  if (!process.env.PICTURES) return;
  await page.evaluate(({ from, to }) => {
    const g = (window as any).__game;
    g.freeCamera(from, to);
    g.advance(0.05);
  }, { from, to });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `docs/screenshots/vehicles/${name}.jpg`, type: 'jpeg', quality: 85 });
  await page.evaluate(() => (window as any).__game.freeCamera(null));
}

async function begin(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/WebSocket|\[vite\]/.test(m.text()) && errors.push(m.text()));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
  });
  return errors;
}

for (const [group, cars] of Object.entries(GROUPS)) test(`${group}: hinstellen, einsteigen, Runde fahren, aussteigen, nebeneinander`, async ({ page }) => {
  const errors = await begin(page);
  for (const id of cars) {
    const on = await page.evaluate((id) => {
      const g = (window as any).__game;
      if (g.player.mode === 'car') g.player.exitVehicle();
      g.player.swapCar(id, { x: 215, z: -893, heading: -Math.PI / 2 });
      g.advance(1);
      g.player.enterVehicle(true); // off again at once: that puts the person at the door
      g.player.exitVehicle();
      g.advance(0.5);
      g.press('interact');
      g.advance(0.3);
      return { mode: g.player.mode, car: g.state().player.car };
    }, id);
    expect(on.mode, id).toBe('car');
    const c = on.car;
    await shot(page, `${id}-stand`, [c.x + 4.9, c.y + 0.75, c.z - 3.4], [c.x + 0.1, c.y - 0.15, c.z]);
    const r = await page.evaluate((points) => {
      const g = (window as any).__game;
      const before = g.state().player.car.recoveries;
      let [reached, up] = [0, 1];
      const trace: string[] = [];
      for (const [x, z] of points) {
        for (let i = 0; i < 500; i++) {
          const s = g.state().player.car;
          const [dx, dz] = [x! - s.x, z! - s.z];
          up = Math.min(up, s.up);
          if (Math.hypot(dx, dz) < 4.5) {
            reached++;
            trace.push(`ok ${i}`);
            break;
          }
          let err = Math.atan2(-dx, -dz) - s.heading;
          err = Math.atan2(Math.sin(err), Math.cos(err));
          const limit = Math.abs(err) > 0.5 ? 3 : 7;
          g.setInput({ forward: s.speed < limit ? 0.6 : s.speed > limit + 1.5 ? -0.6 : 0, right: -Math.max(-1, Math.min(1, err * 2.5)), run: false, jump: false, handbrake: false });
          g.advance(0.1);
          if (i > 100 && i % 40 === 0) trace.push(`${s.x.toFixed(1)}/${s.z.toFixed(1)} v ${s.speed.toFixed(1)} err ${err.toFixed(2)}`);
        }
      }
      g.setInput({ forward: 0, right: 0, run: false, jump: false, handbrake: true });
      g.advance(2.5);
      g.setInput(null);
      g.press('interact');
      g.advance(0.6);
      return { trace, reached, up, recoveries: g.state().player.car.recoveries - before, mode: g.player.mode };
    }, COURSE);
    console.log(id, JSON.stringify(r));
    expect.soft(r, id).toMatchObject({ reached: COURSE.length, recoveries: 0, mode: 'foot' });
    expect(r.up).toBeGreaterThan(0.95);
  }
  await page.evaluate((ids) => {
    const g = (window as any).__game;
    ids.forEach((id: string, i: number) => {
      const spot = { x: 236, z: -897 + i * 3.1, heading: -Math.PI / 2 };
      if (i === 0) g.player.swapCar(id, spot);
      else g.player.addCar(id, spot);
    });
    g.teleport(222, -886);
    g.advance(1);
  }, cars);
  const y = await page.evaluate(() => (window as any).__game.state().player.car.y);
  await shot(page, group, ...(cars.length < 5 ? [[246.5, y + 2.1, -904.5], [236.6, y - 0.4, -896]] : [[247.5, y + 2.6, -886], [236.6, y - 0.4, -890.8]]) as [number[], number[]]);
  expect(errors).toEqual([]);
});

test('Bilder: der große Geländewagen mit und ohne Dachzelt', async ({ page }) => {
  test.skip(!process.env.PICTURES);
  const errors = await begin(page);
  const stand = (id: string) =>
    page.evaluate((id) => {
      const g = (window as any).__game;
      g.player.swapCar(id, { x: 217, z: -893, heading: -Math.PI / 2 });
      g.advance(1.5);
      return g.state().player.car as { x: number; y: number; z: number };
    }, id);
  const c = await stand('suv_turbo');
  for (const tent of ['off', 'closed', 'open']) {
    const done = await page.evaluate(async (tent) => {
      const g = (window as any).__game;
      const { setRoofTent } = await import(/* @vite-ignore */ `${location.origin}/src/vehicles/roof-tent.ts`);
      const ok = setRoofTent(g.player.car, tent) as boolean;
      g.advance(0.2);
      return ok;
    }, tent);
    expect(done, tent).toBe(true);
    const k = tent === 'open' ? 1.35 : 1;
    const to = [c.x, c.y + (tent === 'open' ? 0.5 : 0), c.z];
    const name = `suv_turbo-${{ off: 'ohne-zelt', closed: 'zelt-zu', open: 'zelt-offen' }[tent]}`;
    await shot(page, `${name}-vorn`, [c.x + 5 * k, c.y + 0.7, c.z - 3.8 * k], to);
    await shot(page, `${name}-seite`, [c.x, c.y + 0.35, c.z - 6.3 * k], to);
    await shot(page, `${name}-hinten`, [c.x - 5 * k, c.y + 0.9, c.z + (tent === 'open' ? 3.8 : -3.8) * k], to);
  }
  const n = await stand('gt_track');
  await shot(page, 'gt_track-nase', [n.x + 4, n.y + 0.3, n.z - 1.7], [n.x + 1.4, n.y - 0.2, n.z]);
  expect(errors).toEqual([]);
});
