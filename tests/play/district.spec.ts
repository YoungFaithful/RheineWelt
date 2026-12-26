// The plate with the name of the district (src/ui/district/) in the running game, in real time: after the
// first message of a new game, by car over a boundary, into a quarter, in the pause menu, at night, during
// a race. The rules are in regions/de-0211-duesseldorf/tests/unit/district.test.ts. SHOTS=<folder> keeps the pictures.
import { expect, test, type Page } from '@playwright/test';

const OUT = process.env.SHOTS ?? 'test-results';
test.use({ viewport: { width: 1280, height: 720 } });
/* eslint-disable @typescript-eslint/no-explicit-any */

const plate = (page: Page) => page.locator('#district-plate');
const picture = (page: Page, name: string) => page.screenshot({ path: `${OUT}/district-${name}.jpg`, type: 'jpeg', quality: 85 });
/** In the player's car on the road nearest to this point. */
const drive = (page: Page, x: number, z: number) =>
  page.evaluate(([x, z]) => {
    const g = (window as any).__game;
    const r = g.nearestRoad(x, z, { for: 'car', maxDistance: 150 }) ?? { x, z, heading: 0 };
    if (g.player.mode === 'car') g.player.exitVehicle();
    g.player.placeCar(r.x, r.z, r.heading);
    g.player.enterVehicle(true);
    return [r.name, r.x, r.z];
  }, [x, z] as const);
/** Waits for the plate with this title; returns its second line. */
async function name(page: Page, title: string, shot: string): Promise<string | null> {
  await expect(plate(page).locator('.title')).toHaveText(title, { timeout: 40_000 });
  await expect(plate(page)).toBeVisible();
  await page.waitForTimeout(700);
  await picture(page, shot);
  const line = plate(page).locator('.line');
  return (await line.isVisible()) ? line.textContent() : null;
}

async function start(page: Page): Promise<string[]> {
  test.setTimeout(900_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/?start=schloss&on=street,districtPlate,streetKit,signs&off=traffic');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 300_000 });
  await page.evaluate(() => (window as any).__game.start(true));
  return problems;
}

test('the name of the district comes up on entering it', async ({ page }) => {
  const problems = await start(page);
  // the first message of a new game has the screen first
  await expect(page.locator('#toasts .toast').first()).toBeVisible({ timeout: 60_000 });
  await expect(plate(page)).toBeHidden();
  expect(await name(page, 'Benrath', 'start')).toBeTruthy();
  await expect(plate(page)).toBeHidden({ timeout: 10_000 }); // … and goes

  await drive(page, 489.9, -2730.4);
  await name(page, 'Hassels', 'hassels');
  await drive(page, -265, -1033);
  await name(page, 'Benrath', 'benrath');
  await drive(page, 1120, -1327);
  expect(await name(page, 'Paulsmühle', 'paulsmuehle')).toBeNull();
  await expect(plate(page)).toHaveClass('quarter');

  // ---- the pause menu says it quietly, the plate is gone
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-where')).toHaveText('Benrath · Paulsmühle');
  await expect(plate(page)).toBeHidden();
  await page.waitForTimeout(400);
  await picture(page, 'pause');
  await page.keyboard.press('Escape');

  // ---- by night
  await page.evaluate(() => (window as any).__game.setPreset('night'));
  await drive(page, 489.9, -2730.4);
  await name(page, 'Hassels', 'night');
  expect(problems).toEqual([]);
});

test('in a race: nothing over the list and the countdown, the small plate on the way', async ({ page }) => {
  const problems = await start(page);
  await expect(plate(page)).toBeVisible({ timeout: 60_000 });
  await expect(plate(page)).toBeHidden({ timeout: 10_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    const far = (s: any): number => Math.hypot(s.x - 330, s.z + 1000); // a start in Benrath
    const s = g.state().game.street.sites.filter((s: any) => s.kind === 'race').sort((a: any, b: any) => far(a) - far(b))[0];
    g.player.exitVehicle();
    g.player.placeCar(s.x, s.z, s.heading);
    g.player.enterVehicle(true);
  });
  await page.waitForTimeout(1500);
  await page.evaluate(() => (window as any).__game.press('interact'));
  await expect(page.locator('#menu')).toBeVisible();
  await expect(plate(page)).toBeHidden();
  for (let i = 0; i < 20; i++) {
    const m = await page.evaluate(() => (window as any).__game.state().game.menu);
    if (m.selected === 'start') break;
    await page.evaluate(() => (window as any).__game.press('menuDown'));
    await page.waitForTimeout(80);
  }
  await page.evaluate(() => (window as any).__game.press('menuConfirm'));
  await expect(page.locator('#arcade .count')).toHaveText(/[123]/, { timeout: 30_000 });
  await page.waitForTimeout(600);
  await expect(plate(page)).toBeHidden();
  await expect(page.locator('#arcade .count')).toBeHidden({ timeout: 30_000 });
  await drive(page, 489.9, -2730.4); // over the boundary, the race still running
  await expect(plate(page)).toBeVisible({ timeout: 30_000 });
  await expect(plate(page)).toHaveClass(/race/);
  await page.waitForTimeout(700);
  await picture(page, 'race');
  const box = (await plate(page).boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThan(2); // in the middle, also when it is small
  expect(problems).toEqual([]);
});

test('the Rhine has its name on the bridge, the other bank after it; a park for the one who is in it', async ({ page }) => {
  const problems = await start(page);
  await expect(plate(page)).toBeVisible({ timeout: 60_000 });
  await expect(plate(page)).toBeHidden({ timeout: 10_000 });
  // the Rheinkniebrücke, from the city to the left bank: the car is moved along its deck at 80 km/h
  const way: [number, number][] = [[-6536, -7200], [-6649, -7281], [-6917, -7472], [-7000, -7560], [-7045, -7621], [-7230, -7850], [-7420, -8050]];
  await page.evaluate(([x, z]) => {
    const g = (window as any).__game;
    if (g.player.mode === 'car') g.player.exitVehicle();
    g.player.placeCar(x, z, 1.0);
    g.player.enterVehicle(true);
    const seen: string[] = ((window as any).seen = []);
    const el = document.querySelector<HTMLElement>('#district-plate')!;
    const title = el.querySelector('.title')!;
    setInterval(() => !el.hidden && seen.at(-1) !== title.textContent && seen.push(title.textContent!), 100);
  }, way[0]!);
  await page.waitForTimeout(15_000); // the bridge's tiles come, the near bank is named
  const ride = page.evaluate(async (way) => {
    const g = (window as any).__game;
    const v = 80 / 3.6;
    for (let k = 0; k + 1 < way.length; k++) {
      const [[ax, az], [bx, bz]] = [way[k]!, way[k + 1]!];
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(-(bx - ax), -(bz - az));
      for (let s = 0, prev = performance.now(); s < len; ) {
        const now = await new Promise<number>((r) => requestAnimationFrame(r));
        s += (Math.min(100, now - prev) / 1000) * v;
        prev = now;
        const [x, z] = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len];
        const y = g.world.deckPoint(x, z)?.y ?? g.world.standAt(x, z) ?? 40;
        const body = g.player.car.body;
        body.setTranslation({ x, y: y + 0.6, z }, true);
        body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
        body.setLinvel({ x: ((bx - ax) / len) * v, y: 0, z: ((bz - az) / len) * v }, true);
      }
    }
  }, way);
  expect(await name(page, 'Rhein', 'rhine')).toBeNull();
  expect(await name(page, 'Oberkassel', 'left-bank')).toBe('Stadtbezirk 4');
  await ride;
  const seen = await page.evaluate(() => (window as any).seen as string[]);
  expect(seen.slice(-2)).toEqual(['Rhein', 'Oberkassel']);

  await page.evaluate(() => {
    const g = (window as any).__game;
    g.player.exitVehicle();
    g.player.teleport(110, -760);
  });
  await name(page, 'Schlosspark Benrath', 'landscape');
  await expect(plate(page)).toHaveClass('landscape');
  expect(problems).toEqual([]);
});
