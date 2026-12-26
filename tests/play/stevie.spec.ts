// Stevie's bus: his message, the bus at the stop with its mark, getting in, and the end of a shift.
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PICTURES = process.env.PICTURES ?? 'test-results/stevie';
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const street = (page: Page) => page.evaluate(() => { const s = (window as any).__game.state().game; return { ...s.street, menu: s.menu?.id, hint: s.hint }; });
const ids = async (page: Page) => (await street(page)).career.sms.map((m: any) => m.id);
const picture = async (page: Page, name: string) => {
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${PICTURES}/${name}.jpg`, type: 'jpeg', quality: 85 });
};

test('Stevie writes, his bus stands at the Marktplatz, and its line runs at once', async ({ page }) => {
  test.setTimeout(600_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto('/?start=schloss&on=street,career,realNames,jobLine&off=blaulicht');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(1);
    if (g.player.mode === 'car') g.player.exitVehicle();
    g.game.street.career.ended(false); // one race driven
  });
  for (let i = 0; i < 30 && !(await ids(page)).includes('stevie'); i++) await advance(page, 10);
  expect(await ids(page)).toContain('stevie');
  await picture(page, '1-message');
  const at = (await street(page)).stevie;
  expect(at).toMatchObject({ open: true });
  expect(await page.evaluate(() => (window as any).__game.map().marks.some((m: any) => m.id === 'stevies-bus'))).toBe(true);

  await page.evaluate(({ x, z }) => (window as any).__game.player.teleport(x + 25, z + 12), at);
  for (let i = 0; i < 15 && !(await street(page)).stevie.there; i++) await advance(page, 2);
  expect((await street(page)).stevie.there).toBe(true);
  const bus = await page.evaluate(() => {
    const v = (window as any).__game.player.cars().find((c: any) => c.id === 'stevies-bus');
    const p = v.car.position();
    return { x: p.x, z: p.z, heading: v.car.heading(), look: v.car.look };
  });
  console.log('stop', JSON.stringify(at), 'bus', JSON.stringify(bus));
  // from the pavement ahead, looking back at it
  await page.evaluate(({ x, z, heading: h }) => (window as any).__game.player.teleport(x - Math.sin(h) * 20 + Math.cos(h) * 4, z - Math.cos(h) * 20 - Math.sin(h) * 4, h + Math.PI + 0.15), bus);
  await advance(page, 1);
  await picture(page, '2-bus');

  // beside the front door, right of the nose
  await page.evaluate(({ x, z, heading: h }) => {
    const g = (window as any).__game;
    for (const [ahead, side] of [[4, 2.2], [3, 2.2], [0, 2.2], [4, -2.2], [0, -2.2]] as const) {
      if (g.player.vehicleInReach()) break;
      g.player.teleport(x - Math.sin(h) * ahead + Math.cos(h) * side, z - Math.cos(h) * ahead - Math.sin(h) * side, h);
      g.advance(0.3);
    }
  }, bus);
  console.log('hint', (await street(page)).hint);
  await page.evaluate(() => (window as any).__game.press('interact'));
  await advance(page, 4);
  const s = await street(page);
  console.log('running', JSON.stringify(s.jobs.running), 'stevie', JSON.stringify(s.stevie));
  await picture(page, '3-line');
  expect(s.jobs.running?.kind).toBe('bus');
  expect(s.stevie.riding).toBe(true);
  await advance(page, 6);
  expect(await ids(page)).toContain('stevie-drin');
  await picture(page, '4-in-the-bus');
  expect(problems).toEqual([]);
});
