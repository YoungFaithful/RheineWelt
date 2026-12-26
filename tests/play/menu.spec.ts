// The start screen and the pause menu (docs/dev/menu.md): keyboard only through every entry, a setting, a
// cheat, the vehicles and races of the free-roam game, a way-point from the list of races, and back.
// Pictures go to docs/screenshots/menu/ — look at them.
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 720 } });

/* eslint-disable @typescript-eslint/no-explicit-any */
const focused = (page: Page) => page.evaluate(() => document.activeElement?.id ?? '');
const key = (page: Page, k: string) => page.keyboard.press(k);
const picture = async (page: Page, name: string) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `docs/screenshots/menu/${name}.jpg`, type: 'jpeg', quality: 82 });
};
/** Down the list (it goes round) to an entry. */
async function to(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 9 && (await focused(page)) !== id; i++) await key(page, 'ArrowDown');
  expect(await focused(page)).toBe(id);
}
/** Whatever sticks out of the picture or is cut off in the page that shows. */
const cutOff = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#pause :is(.pm-title, .pm-tab, .pm-choice, .pm-row, .pm-row b, .pm-entry, .pm-keys)')]
      .filter((e) => e.offsetParent !== null)
      .filter((e) => (e.tagName === 'B' && e.scrollWidth > e.clientWidth + 1) || e.getBoundingClientRect().right > innerWidth)
      .map((e) => `${e.id || e.className}: ${e.textContent}`),
  );

test('menus: start screen, every entry of the pause menu by keyboard, way-point, cheat, resume', async ({ page }) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`console error: ${m.text()}`));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/?start=schloss&on=street&off=traffic');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#start .pm-percent b')?.textContent !== '0', null, { timeout: 60_000 }).catch(() => {});
  await page.screenshot({ path: 'docs/screenshots/menu/00-loading.jpg', type: 'jpeg', quality: 82 });
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });

  // ---- start screen: no saved game, so nothing to go on with
  await expect(page.locator('#start .pm-entry')).toHaveText(['Neues Spiel', 'Einstellungen', 'Steuerung', 'Mitwirkende']);
  expect(await focused(page)).toBe('play');
  await picture(page, '01-start');
  await to(page, 'start-controls');
  await expect(page.locator('#start .device-table')).toBeVisible();
  await to(page, 'play');
  await key(page, 'Enter');
  await page.waitForFunction(() => (window as any).__game.isStarted());
  await expect(page.locator('#start')).toBeHidden();
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.holdTime(true);
    g.advance(1);
    g.game.street.test.give('coupe_six');
    g.game.street.test.hit(0.35);
    g.advance(0.5);
  });

  // ---- pause: stops the game, every entry in turn
  await key(page, 'Escape');
  await expect(page.locator('#pause')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__game.state().paused)).toBe(true);
  expect(await focused(page)).toBe('resume');
  await expect(page.locator('#pause .pm-entry:visible')).toHaveText(['Weiter', 'Karte', 'Garage', 'Rennen', 'Einstellungen', 'Schummeln', 'Mitwirkende']);
  await picture(page, '02-pause');
  for (const id of ['pm-map', 'pm-garage', 'pm-races', 'pm-settings', 'pm-cheats', 'pm-credits']) {
    await key(page, 'ArrowDown');
    expect(await focused(page)).toBe(id);
    expect.soft(await cutOff(page), id).toEqual([]);
  }
  await key(page, 'ArrowDown');
  expect(await focused(page), 'the list goes round').toBe('resume');

  // ---- map and back
  await to(page, 'pm-map');
  await key(page, 'Enter');
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#pause')).toBeHidden();
  await key(page, 'Escape');
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#pause')).toBeVisible();
  expect(await focused(page)).toBe('pm-map');
  expect(await page.evaluate(() => (window as any).__game.state().paused)).toBe(true);

  // ---- garage: both vehicles
  await to(page, 'pm-garage');
  await key(page, 'Enter');
  await expect(page.locator('.pm-car')).toHaveCount(2);
  expect(await focused(page)).toMatch(/^pm-car-/);
  await picture(page, '03-garage');
  await key(page, 'Escape');
  expect(await focused(page)).toBe('pm-garage');

  // ---- races: one of them becomes the way-point
  await to(page, 'pm-races');
  await key(page, 'ArrowRight');
  expect(await focused(page)).toBe('pm-races-0');
  const shown = await page.locator('#pause .pm-race:visible').count();
  expect(shown).toBeGreaterThan(5);
  await key(page, 'ArrowDown');
  await key(page, 'ArrowDown');
  const race = (await focused(page)).replace('pm-race-0-', '');
  await key(page, 'Enter');
  const way = await page.evaluate((id) => {
    const g = (window as any).__game;
    const site = g.state().game.street.sites.find((s: any) => s.id === id);
    const w = g.map().waypoint;
    return { set: w !== null, off: w && Math.hypot(w.x - site.x, w.z - site.z), open: g.map().open, way: g.map().way?.length ?? null };
  }, race);
  expect(way.set).toBe(true);
  expect(way.off).toBeLessThan(4);
  expect(way.open).toBe(false);
  await expect(page.locator(`#pm-race-0-${race}`)).toHaveClass(/on/);
  expect(await focused(page), 'the highlight stays').toBe(`pm-race-0-${race}`);
  await picture(page, '04-rennen');
  await key(page, 'ArrowLeft');
  expect(await focused(page)).toBe('pm-races');

  // ---- settings: graphics by keyboard, the two other pages
  await to(page, 'pm-settings');
  await key(page, 'Enter');
  expect(await focused(page)).toBe('pm-tab-graphics');
  await key(page, 'ArrowDown');
  for (let i = 0; i < 4 && (await focused(page)) !== 'quality-low'; i++) await key(page, 'ArrowRight');
  await key(page, 'Enter');
  await expect(page.locator('#quality-low')).toHaveClass(/on/);
  expect(await page.evaluate(() => (window as any).__game.look().quality)).toBe('low');
  await picture(page, '05-grafik');
  await key(page, 'ArrowUp');
  await key(page, 'ArrowRight');
  await expect(page.locator('#radio-menu')).toBeVisible();
  await picture(page, '06-ton');
  await key(page, 'ArrowRight');
  await expect(page.locator('#pause .device-table')).toBeVisible();
  await picture(page, '07-steuerung');
  await key(page, 'ArrowDown');
  await key(page, 'Enter');
  await expect(page.locator('#controls')).toBeVisible();
  await picture(page, '08-tasten');
  await key(page, 'Escape');
  expect(await focused(page)).toBe('controls-open');
  await key(page, 'Escape');

  // ---- a cheat from the list
  const before = await page.evaluate(() => (window as any).__game.state().game.money);
  await to(page, 'pm-cheats');
  await key(page, 'Enter');
  for (let i = 0; i < 12 && (await focused(page)) !== 'cheat-money'; i++) await key(page, 'ArrowDown');
  expect(await focused(page)).toBe('cheat-money');
  await key(page, 'Enter');
  expect(await page.evaluate(() => (window as any).__game.state().game.money)).toBe(before + 10_000);
  await expect(page.locator('#pause .pm-said')).toContainText('100 €');
  await picture(page, '09-schummeln');
  await key(page, 'Escape');

  // ---- credits: everything the licences ask for
  await to(page, 'pm-credits');
  for (const id of ['#credits', '#credits-models', '#credits-sounds', '#credits-music']) await expect(page.locator(`#pause ${id}`)).toBeVisible();
  await expect(page.locator('#credits')).toContainText('Datenlizenz Deutschland');
  await key(page, 'Enter');
  await picture(page, '10-mitwirkende');
  const top = await page.evaluate(() => document.querySelector('#pause .pm-host')!.scrollTop);
  await key(page, 'ArrowDown');
  expect(await page.evaluate(() => document.querySelector('#pause .pm-host')!.scrollTop)).toBeGreaterThan(top);
  await key(page, 'Escape');

  // ---- and on
  await to(page, 'resume');
  await key(page, 'Enter');
  await expect(page.locator('#pause')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__game.state().paused)).toBe(false);
  await key(page, 'KeyP');
  await expect(page.locator('#pause')).toBeVisible();
  await key(page, 'KeyP');
  await expect(page.locator('#pause')).toBeHidden();

  // ---- with a saved game: go on, or begin anew after one question
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  await expect(page.locator('#start .pm-entry')).toHaveText(['Weiterfahren', 'Neues Spiel', 'Einstellungen', 'Steuerung', 'Mitwirkende']);
  expect(await focused(page)).toBe('continue');
  await to(page, 'play');
  await key(page, 'Enter');
  expect(await focused(page), 'the harmless answer first').toBe('play-no');
  expect(await page.evaluate(() => (window as any).__game.isStarted())).toBe(false);
  await picture(page, '11-neues-spiel');
  await key(page, 'Enter');
  expect(await focused(page)).toBe('play');
  await to(page, 'continue');
  await key(page, 'Enter');
  await page.waitForFunction(() => (window as any).__game.isStarted());
  expect(await page.evaluate(() => (window as any).__game.state().game.street.owned)).toContain('coupe_six');
  expect(problems, problems.join('\n')).toEqual([]);
});
