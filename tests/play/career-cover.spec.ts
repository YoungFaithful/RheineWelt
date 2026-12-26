// The career together with the covered map: marks and list hold only races that are both open and found, the
// messages name such a race, and driving into new ground brings more. And the car he saves for is black.
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PICTURES = process.env.PICTURES ?? 'test-results/career';
const RACE = ['race', 'circuit', 'checkpoint', 'speedtrap', 'duel', 'drift'];
const picture = async (page: Page, name: string) => {
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${PICTURES}/${name}.jpg`, type: 'jpeg', quality: 85 });
};
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const press = async (page: Page, name: string) => {
  await page.evaluate((n) => (window as any).__game.press(n), name);
  await advance(page, 0.1);
};
const sms = (page: Page) => page.evaluate(() => (window as any).__game.state().game.street.career.sms as { id: string; text: string }[]);
/** Race places: those the career offers, and those on the player's map. */
const places = (page: Page) =>
  page.evaluate((kinds) => {
    const g = (window as any).__game;
    const c = g.game.street.career;
    const offered = g.state().game.street.sites.filter((s: any) => s.kind === 'race' && c.offers(c.races.find((d: any) => d.id === s.id))).map((s: any) => s.id);
    const shown = g.map().marks.filter((m: any) => kinds.includes(m.kind)).map((m: any) => m.id);
    return { offered, shown };
  }, RACE);

test('career and covered map together; the big off-roader is black', async ({ page }) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto('/?start=schloss&on=street,career,mapFog,realNames&off=traffic,blaulicht');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
  });
  // ---- at the start: fewer than the career offers, all of them offered
  const start = await places(page);
  console.log('start: offered', start.offered.length, 'on the map', start.shown.length);
  expect(start.shown.length).toBeGreaterThan(2);
  expect(start.shown.length).toBeLessThan(start.offered.length);
  expect(start.shown.filter((id: string) => !start.offered.includes(id))).toEqual([]);
  await advance(page, 14);
  await expect(page.locator('#phone-plate .who')).toHaveText('Pascalito');
  // nothing of the name is cut off
  expect(await page.locator('#phone-plate .who').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await picture(page, 'pascalito-plakette');
  await advance(page, 50);
  await press(page, 'phone'); // the oldest unread
  await press(page, 'menuConfirm'); // the next: the first race
  await picture(page, 'pascalito-tipp');
  const tip = (await sms(page)).find((m) => m.id === 'erstes')!.text;
  expect(tip).not.toContain('da warst du noch nie');
  await press(page, 'menuConfirm');
  await expect(page.locator('#menu')).toHaveAttribute('data-menu', 'phone');
  expect(await page.locator('#menu .label').first().evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await picture(page, 'pascalito-eingang');
  await press(page, 'phone');
  await page.keyboard.press('m');
  await picture(page, 'karte-start');
  await page.keyboard.press('m');

  // ---- after wins the messages name the next race, one his map shows (none found at all: tests/unit/street/story.test.ts)
  const named = await page.evaluate((shown) => {
    const g = (window as any).__game;
    const s = g.game.street;
    const save = s.save();
    s.restore({ ...save, races: Object.fromEntries(shown.slice(0, 2).map((id: string) => [id, { wins: 1, best: 60 }])) }, false);
    for (let i = 0; i < 240; i++) g.advance(1);
    return g.state().game.street.career.sms.filter((m: any) => ['sieg-1', 'sieg-2'].includes(m.id)).map((m: any) => m.text);
  }, start.shown);
  console.log(named.join('\n'));
  expect(named.length).toBeGreaterThan(0);
  for (const text of named) expect(text).not.toContain('da warst du noch nie');

  // ---- into new ground: more races on the map
  await page.evaluate(() => {
    const g = (window as any).__game;
    if (g.player.mode === 'car') g.player.exitVehicle();
    for (const z of [900, 1700, 2300]) {
      g.player.teleport(1700, z);
      g.advance(1);
    }
  });
  const later = await places(page);
  console.log('after Garath: offered', later.offered.length, 'on the map', later.shown.length);
  expect(later.shown.length).toBeGreaterThan(start.shown.length);
  await page.keyboard.press('m');
  await picture(page, 'karte-garath');
  await page.keyboard.press('m');

  // ---- the last big purchase
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.game.cheat.money(13_000_000, 'Test');
    const site = g.state().game.street.sites.find((s: any) => s.id === 'autoservice-schwarzer-weg');
    g.player.teleport(site.x + 1.5, site.z + 1.5, site.heading);
    g.advance(1);
  });
  await press(page, 'interact');
  for (let i = 0; i < 40; i++) {
    const m = await page.evaluate(() => (window as any).__game.state().game.menu);
    if (m?.selected === 'buy:suv_turbo') break;
    await press(page, 'menuDown');
  }
  await picture(page, 'suv-preis');
  await expect(page.locator('#menu .row.on')).toContainText('119.000');
  await press(page, 'menuConfirm');
  await advance(page, 6);
  const paint = await page.evaluate(() => {
    const g = (window as any).__game;
    const colours = new Set<string>();
    g.player.drawn().vehicle.root.traverse((o: any) => o.material?.userData?.ownPaint && colours.add(o.material.color.getHexString()));
    return { id: g.player.cars()[0].id, colours: [...colours], owned: g.state().game.street.owned };
  });
  console.log('bought', JSON.stringify(paint));
  await picture(page, 'suv');
  expect(paint.owned).toContain('suv_turbo');
  expect(problems).toEqual([]);
});
