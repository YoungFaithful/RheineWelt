// The three racing cars at the dealer: held back with a word why, for sale on level 4, the silver one after the finale.
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PICTURES = process.env.PICTURES ?? 'test-results/racing-cars';
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const press = async (page: Page, name: string) => {
  await page.evaluate((n) => (window as any).__game.press(n), name);
  await advance(page, 0.1);
};
const IDS = ['buy:gt_sixties', 'buy:flat_twelve', 'buy:proto_silver'];

test('the dealer holds the racing cars back until level 4 and the finale', async ({ page }) => {
  test.setTimeout(420_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto('/?start=schloss&on=street,career,realNames&off=traffic,blaulicht');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(1);
    if (g.player.mode === 'car') g.player.exitVehicle();
  });
  /** The list at the car dealer, open on its last row. */
  const list = async (name: string) => {
    await page.evaluate(() => {
      const g = (window as any).__game;
      const s = g.state().game.street.sites.find((s: any) => s.id === 'autoservice-schwarzer-weg');
      g.player.teleport(s.x, s.z, s.heading);
      g.advance(1.5);
    });
    await press(page, 'interact');
    await press(page, 'menuUp');
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${PICTURES}/${name}.jpg`, type: 'jpeg', quality: 85 });
    const menu = await page.evaluate(() => (window as any).__game.state().game.menu);
    expect(menu?.id).toBe('dealer:autoservice-schwarzer-weg');
    await press(page, 'menuBack');
    return IDS.map((id) => { const r = menu.rows.find((r: any) => r.id === id); return r.enabled ? 'yes' : r.reason; });
  };
  expect(await list('1-level-1')).toEqual(['erst ab Level 4', 'erst ab Level 4', 'erst nach dem Finale']);
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.game.street.career.setLevel(4);
    g.game.cheat.money(30_000_000, 'Test');
  });
  expect(await list('2-level-4')).toEqual(['yes', 'yes', 'erst nach dem Finale']);
  await page.evaluate(() => {
    const s = (window as any).__game.game.street;
    const finale = s.career.debugState().finale;
    s.restore({ ...s.save(), races: { [finale]: { wins: 1, best: null } } }, false);
  });
  expect(await list('3-champion')).toEqual(['yes', 'yes', 'yes']);
  let text = '';
  for (let i = 0; i < 40 && !text; i++) {
    await advance(page, 20);
    text = await page.evaluate(() => (window as any).__game.game.street.career.phone.all().find((m: any) => m.id === 'plane')?.text ?? '');
  }
  console.log(text);
  expect(text).toContain('Donau Achter Langstrecke');
  expect(problems).toEqual([]);
});
