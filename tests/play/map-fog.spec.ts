// The covered map (switch `mapFog`) in the running game: covered at the start, the circle follows a drive,
// a reload keeps it, the race list and the way-point keep to it, a running race shows its whole course.
// The grid itself: tests/unit/explored.test.ts. SHOTS=<folder> keeps the pictures.
import { expect, test, type Page } from '@playwright/test';

const OUT = process.env.SHOTS ?? 'test-results';
test.use({ viewport: { width: 1280, height: 720 } });
/* eslint-disable @typescript-eslint/no-explicit-any */

const picture = (page: Page, name: string) => page.screenshot({ path: `${OUT}/map-fog-${name}.jpg`, type: 'jpeg', quality: 85 });
const map = (page: Page) => page.evaluate(() => (window as any).__game.map());
/** Opens the big map and zooms out by so many steps; 24 = the whole world is in the picture. */
async function look(page: Page, name: string, out = 24): Promise<any> {
  await page.keyboard.press('m');
  await expect(page.locator('#map')).toBeVisible();
  for (let i = 0; i < out; i++) await page.keyboard.press('-');
  await page.waitForTimeout(1500);
  await picture(page, name);
  return map(page);
}
const ready = (page: Page) => page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 300_000 });
const cells = (page: Page) => page.evaluate(() => [...(window as any).__game.save.get('explored').bits].reduce((n: number, c: string) => n + parseInt(c, 16).toString(2).replaceAll('0', '').length, 0) as number);

test('covered at the start, uncovered by driving, kept', async ({ page }) => {
  test.setTimeout(900_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/?start=schloss&on=street,mapFog&off=traffic');
  await ready(page);
  await page.evaluate(() => (window as any).__game.start(true));
  await page.waitForTimeout(3000);
  const races = await page.evaluate(() => (window as any).__game.state().game.street.sites.filter((s: any) => s.kind === 'race'));
  const start = await cells(page);
  const first = await look(page, 'start-near', 0);
  const shown = (m: any): number => m.marks.filter((k: any) => races.some((r: any) => r.id === k.id)).length;
  expect(shown(first)).toBeGreaterThan(0);
  expect(shown(first)).toBeLessThan(races.length / 2);
  await page.keyboard.press('m');
  await look(page, 'start');

  // ---- no way-point where he has not been
  await page.mouse.click(400, 150);
  await expect(page.locator('#map-note')).toContainText('Hier warst du noch nicht');
  expect((await map(page)).waypoint).toBeNull();
  await page.keyboard.press('m');

  // ---- the race list knows the same races
  await page.keyboard.press('Escape');
  await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#pause button')].find((b) => b.textContent?.trim() === 'Rennen')?.click());
  await expect(page.locator('#pause .pm-hint', { hasText: 'Mehr Rennen: Stadt erkunden' }).first()).toBeVisible();
  expect(await page.locator('[id^="pm-race-0-"]').count()).toBe(shown(first));
  await picture(page, 'races');
  await page.keyboard.press('Escape');
  if (await page.locator('#pause').isVisible()) await page.keyboard.press('Escape');

  // ---- a good kilometre by car along the road to the north
  const went = await page.evaluate(async () => {
    const g = (window as any).__game;
    const me = g.player.getPosition();
    const way = g.route(me, { x: me.x - 300, z: me.z - 1500 }, { for: 'car' }).points as { x: number; z: number }[];
    if (g.player.mode === 'car') g.player.exitVehicle();
    g.player.placeCar(way[0]!.x, way[0]!.z, 0);
    g.player.enterVehicle(true);
    const v = 100 / 3.6;
    let left = 1300;
    for (let k = 0; k + 1 < way.length && left > 0; k++) {
      const [a, b] = [way[k]!, way[k + 1]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
      for (let s = 0, prev = performance.now(); s < len && left > 0; ) {
        const now = await new Promise<number>((r) => requestAnimationFrame(r));
        const step = (Math.min(100, now - prev) / 1000) * v;
        s += step;
        left -= step;
        prev = now;
        const [x, z] = [a.x + ((b.x - a.x) * s) / len, a.z + ((b.z - a.z) * s) / len];
        const body = g.player.car.body;
        body.setTranslation({ x, y: (g.world.standAt(x, z) ?? 40) + 0.6, z }, true);
        body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
    const to = g.player.getPosition();
    return Math.hypot(to.x - me.x, to.z - me.z);
  });
  expect(went).toBeGreaterThan(700);
  await page.waitForTimeout(500);
  const driven = await cells(page);
  expect(driven).toBeGreaterThan(start + 10);
  await look(page, 'driven');
  await page.keyboard.press('m');

  // ---- the page loaded again
  await page.reload();
  await ready(page);
  await page.evaluate(() => (window as any).__game.start(false));
  await page.waitForTimeout(1500);
  expect(await cells(page)).toBeGreaterThanOrEqual(driven);
  expect(await cells(page)).toBeLessThan(driven + 12);

  // ---- a race out of the known part: its course and goal are on the map
  const race = await page.evaluate(async () => {
    const g = (window as any).__game;
    const [defs, explored] = ['/src/game/street/races/defs.ts', '/src/core/explored.ts']; // the running game's own modules
    const { RACES } = await import(/* @vite-ignore */ defs!);
    const { uncovered } = await import(/* @vite-ignore */ explored!);
    // some point of the course lies beyond the circle that opens round its start
    const far = (r: any): number => Math.max(...r.via.map(([x, z]: number[]) => (uncovered(x, z) ? 0 : Math.hypot(x! - r.via[0][0], z! - r.via[0][1]))));
    const home = (r: any): number => Math.hypot(r.via[0][0], r.via[0][1]);
    const list = RACES.filter((r: any) => far(r) > 2600).sort((a: any, b: any) => home(a) - home(b)).slice(0, 5);
    g.events.on('map.course', (c: any) => ((window as any).hidden = (c.points ?? []).filter((p: any) => !uncovered(p.x, p.z)).length));
    for (const r of list) {
      g.teleport(r.via[0][0], r.via[0][1]);
      if (g.game.street.test.start(r.id)) return r.id;
    }
    return null;
  });
  expect(race).toBeTruthy();
  await page.waitForTimeout(8000);
  const running = await look(page, 'race', 14);
  expect(await page.evaluate(() => (window as any).hidden)).toBeGreaterThan(0); // points of the course in covered ground
  expect(running.course).toBeGreaterThan(2);
  expect(running.marks.some((m: any) => m.kind === 'goal')).toBe(true);
  await page.keyboard.press('m');
  await page.evaluate(() => (window as any).__game.game.street.test.quit());
  await expect(page.locator('#menu')).toBeVisible(); // the result
  await page.keyboard.press('q');
  await expect(page.locator('#menu')).toBeHidden();
  await page.waitForTimeout(1000);

  // ---- the cheat; with TIMES=1 what a picture of the open map costs with and without the cover
  console.log("load", (await import("node:os")).loadavg()[0]);
  for (const all of [false, true]) {
    if (all) expect(await page.evaluate(() => (window as any).__game.cheats.run('uncover'))).toBe(true);
    const m = await look(page, all ? 'cheat' : 'before-cheat');
    if (all) expect(shown(m)).toBe(races.length);
    for (const zoom of process.env.TIMES ? ['far', 'near'] : []) {
      if (zoom === 'near') for (let i = 0; i < 9; i++) await page.keyboard.press('+');
      const cost = await page.evaluate(async () => {
        const g = (window as any).__game;
        const script: number[] = [];
        const key = (type: string, code: string): void => void window.dispatchEvent(new KeyboardEvent(type, { code }));
        const real = g.measureFrames(4);
        const end = performance.now() + 4000;
        let code = 'KeyA';
        for (let n = 0; performance.now() < end; n++) {
          if (n % 40 === 0) {
            key('keyup', code);
            code = code === 'KeyA' ? 'KeyD' : 'KeyA';
            key('keydown', code);
          }
          await new Promise(requestAnimationFrame);
          script.push(g.map().drawMs);
        }
        key('keyup', code);
        script.sort((a, b) => a - b);
        return { zoom: g.map().zoom, scriptMs: script[script.length >> 1], script95: script[Math.floor(script.length * 0.95)], ...(await real) };
      });
      console.log(all ? 'uncovered' : 'covered', zoom, JSON.stringify(cost));
    }
    await page.keyboard.press('m');
  }
  expect(problems).toEqual([]);
});
