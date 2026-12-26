// The career and its phone in the running game (docs/dev/street.md): what a new game offers, the first message and the
// phone in his hand, quiet while racing, a race of level 1 driven in the first car, level 2 after three wins.
// The rules and every message: tests/unit/street/career.test.ts, story.test.ts.
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PICTURES = process.env.PICTURES ?? 'test-results/career';
const state = (page: Page) => page.evaluate(() => (window as any).__game.state().game as any);
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const press = async (page: Page, name: string) => {
  await page.evaluate((n) => (window as any).__game.press(n), name);
  await advance(page, 0.1);
};
const picture = async (page: Page, name: string) => {
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${PICTURES}/${name}.jpg`, type: 'jpeg', quality: 85 });
};
const box = async (page: Page, id: string) => (await page.locator(id).boundingBox())!;

/** The pilot of street.spec.ts without traffic: aims at a point ahead, brakes for the next bend. */
const drive = (page: Page, most: number) =>
  page.evaluate((most) => {
    const g = (window as any).__game;
    let [stuck, sms] = [0, 0];
    g.events.on('phone.message', () => sms++);
    for (let t = 0; t < most; t += 0.1) {
      const r = g.state().game.street.race;
      if (!r) return g.setInput(null), { seconds: t, sms };
      const p = g.player.getPosition();
      const h = g.player.cars()[0].car.heading();
      const v = g.player.getSpeed();
      let [ax, az] = [r.aim.x, r.aim.z];
      for (const o of r.rivals) {
        const [dx, dz] = [o.x - p.x, o.z - p.z];
        const along = -Math.sin(h) * dx - Math.cos(h) * dz;
        const across = Math.cos(h) * dx - Math.sin(h) * dz;
        if (along < -3 || along > 28 || Math.abs(across) > 2.6 || o.speed > v + 2) continue;
        const k = across > 0 ? -1 : 1;
        [ax, az] = [ax + Math.cos(h) * 3.2 * k, az - Math.sin(h) * 3.2 * k];
        break;
      }
      const want = Math.atan2(-(ax - p.x), -(az - p.z));
      const err = Math.atan2(Math.sin(want - h), Math.cos(want - h));
      const limit = Math.min(Math.sqrt(4.2 * Math.max(10, r.bend)), Math.abs(err) > 0.5 ? 9 : Math.abs(err) > 0.25 ? 15 : Math.abs(err) > 0.12 ? 24 : 70);
      stuck = v < 1 && r.phase === 'run' ? stuck + 0.1 : 0;
      const back = stuck > 2 && stuck < 4.5;
      if (stuck > 5) stuck = 0;
      g.setInput({ forward: back ? -1 : v > limit ? (v > limit + 3 ? -1 : 0) : 1, right: Math.max(-1, Math.min(1, -err * 2.5)) * (back ? -1 : 1) });
      g.advance(0.1);
    }
    g.setInput(null);
    return { seconds: -1, sms };
  }, most);

test('a new career: easy races, a message, a race, level 2', async ({ page }) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto('/?start=schloss&on=street,career,districtPlate,fullWorld&off=traffic,blaulicht');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
  });
  const races = () => page.evaluate(() => (window as any).__game.map().marks.filter((m: any) => ['race', 'circuit', 'checkpoint', 'speedtrap', 'duel', 'drift'].includes(m.kind)).length);
  const offered = await races();
  const first = (await state(page)).street.career;
  expect(first).toMatchObject({ level: 1, unread: 0 });
  expect(first.open).toBeLessThan(80);
  expect(offered).toBeGreaterThan(5);
  expect(offered).toBeLessThanOrEqual(first.open);

  // ---- the first message, while he drives about
  await expect(page.locator('#phone-plate')).toBeHidden();
  await advance(page, 14);
  await expect(page.locator('#phone-plate')).toBeVisible();
  await expect(page.locator('#phone-plate')).toContainText('Pascalito');
  await picture(page, 'neue-nachricht');
  const plate = await box(page, '#phone-plate');
  for (const other of ['#radar', '#hint', '#purse', '#dial']) {
    const el = page.locator(other).first();
    if (!(await el.count()) || !(await el.isVisible())) continue;
    const b = (await el.boundingBox())!;
    expect(plate.x + plate.width <= b.x || b.x + b.width <= plate.x || plate.y + plate.height <= b.y || b.y + b.height <= plate.y, `${other} lies under the plate`).toBe(true);
  }
  await page.keyboard.press('KeyX');
  await advance(page, 0.1);
  await expect(page.locator('#menu')).toHaveAttribute('data-menu', 'phone-sms');
  await expect(page.locator('#phone-plate')).toBeHidden();
  await picture(page, 'handy-nachricht');
  expect((await state(page)).street.career.unread).toBe(0);
  await press(page, 'menuConfirm');
  await expect(page.locator('#menu')).toHaveAttribute('data-menu', 'phone');
  await page.keyboard.press('KeyX');
  await advance(page, 0.1);
  await expect(page.locator('#menu')).toBeHidden();
  // the next one names a race that is offered now
  await advance(page, 60);
  await press(page, 'phone');
  await picture(page, 'handy-tipp');
  const tip = (await state(page)).street.career.sms[0].text as string;
  expect(tip).not.toContain('{');
  await press(page, 'menuDown');
  await press(page, 'menuBack');
  await expect(page.locator('#menu')).toBeHidden();

  // ---- a race of level 1 in the first car: no message and no phone meanwhile
  const toStart = (id: string) =>
    page.evaluate((id) => {
      const g = (window as any).__game;
      const site = g.state().game.street.sites.find((s: any) => s.id === id);
      g.game.street.test.hit(-1);
      g.player.placeCar(site.x, site.z, site.heading);
      g.player.enterVehicle(true);
      g.advance(0.4);
      g.game.street.test.start(id);
      g.advance(0.3);
    }, id);
  await toStart('kurs-sprint-erstes-rennen');
  await press(page, 'phone');
  await expect(page.locator('#menu')).toBeHidden();
  const run = await drive(page, 200);
  expect(run.seconds).toBeGreaterThan(20);
  expect(run.sms).toBe(0);
  await picture(page, 'rennen-ziel');
  const title = await page.locator('#menu .title').textContent();
  expect(title).toMatch(/^[1-4]\. Platz/);
  // RACES=<id>,<id>: more of them, to see how level 1 goes in the Kombi
  const told = async (id: string) => console.log(`${id} in the Kombi: ${(await page.locator('#menu .title').textContent()) ?? 'no end'} | ${(await page.locator('#menu .note').innerText()).replace(/\n/g, ' | ')}`);
  await told('kurs-sprint-erstes-rennen');
  for (const id of (process.env.RACES ?? '').split(',').filter(Boolean)) {
    await press(page, 'menuBack');
    await toStart(id);
    await drive(page, 150);
    await told(id);
  }

  // ---- three wins, as a save holds them: level 2, its message and more races
  await page.evaluate(() => {
    const g = (window as any).__game;
    const s = g.game.street;
    const ids = s.test.races().map((r: any) => r.id);
    const easy = s.career.races.filter((d: any) => s.career.offers(d) && ids.includes(d.id)).slice(0, 3);
    const save = s.save();
    s.restore({ ...save, races: Object.fromEntries(easy.map((d: any) => [d.id, { wins: 1, best: 60 }])) }, false);
    g.press('menuBack');
    g.advance(8);
  });
  const later = (await state(page)).street.career;
  expect(later.level).toBe(2);
  expect(later.sms[0].text).toContain('Level 2');
  expect(await races()).toBeGreaterThan(offered);
  await press(page, 'phone');
  await press(page, 'menuConfirm');
  await picture(page, 'handy-eingang');
  await press(page, 'phone');
  await page.keyboard.press('Escape');
  await picture(page, 'pause-stand');
  await page.locator('#pm-phone').click();
  await picture(page, 'pause-handy');
  expect(problems).toEqual([]);
});
