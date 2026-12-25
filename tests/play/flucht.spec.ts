// The getaway job in the running game, with the police: from the offer in Nördlinger Straße to the scrapyard.
// Needs the joined world (public/world-full). The last stretch to the place and the first one away from it
// are really driven; for the rest the van is set down. Rules: tests/unit/street/flucht.test.ts.
import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { driveTo, game, ontoLane, open, press, setDown, toPlace } from './_driver';

/* eslint-disable @typescript-eslint/no-explicit-any */
test.skip(!existsSync('public/world-full/manifest.json'), 'only with the joined world');

const picture = async (page: Page, name: string) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `docs/screenshots/flucht/${name}.jpg`, type: 'jpeg', quality: 82 });
};
const run = async (page: Page) => (await game(page)).street.jobs.running;
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const until = async (page: Page, note: RegExp, most: number) => {
  for (let t = 0; t < most; t += 0.5) {
    const r = await run(page);
    if (!r || note.test(r.board.note)) return r;
    await advance(page, 0.5);
  }
  return run(page);
};

/** Takes the job; what is left to chance in it is `luck`. */
const accept = (page: Page, luck: number) =>
  page.evaluate((luck) => {
    const g = (window as any).__game;
    const random = Math.random;
    Math.random = () => luck;
    try {
      g.press('menuConfirm');
      g.advance(0.1);
    } finally {
      Math.random = random;
    }
  }, luck);
/** On foot to the driver's door, and in with the game's own key. */
const getIn = async (page: Page, van: { x: number; z: number }) => {
  await page.evaluate((van) => {
    const g = (window as any).__game;
    if (g.player.mode === 'car') g.player.exitVehicle();
    const h = g.nearestRoad(van.x, van.z, { for: 'car' }).heading;
    g.player.teleport(van.x - Math.cos(h) * 1.9, van.z + Math.sin(h) * 1.9, h);
    g.advance(0.3);
  }, van);
  await press(page, 'interact');
};

test('the getaway from Meliesallee: in, wait, away, house, scrapyard', async ({ page }) => {
  test.setTimeout(900_000);
  const problems = await open(page, 'clock,traffic');
  await page.evaluate(() => (window as any).__game.game.police.test.calm());
  const sites = (await game(page)).street.jobs.sites.filter((s: any) => s.kind === 'flucht').map((s: any) => s.id);
  console.log('places with ground:', sites.join(', '));
  expect(sites).toContain('flucht-meliesallee');

  await toPlace(page, 'flucht-meliesallee');
  const before = await game(page);
  expect(before.hint).toContain('Fahrerjob');
  await press(page, 'interact');
  await picture(page, '1-angebot');
  await accept(page, 0.99); // no patrol comes past, else chance decides how this ends
  const started = await run(page);
  expect(started?.id).toBe('flucht-meliesallee');
  await advance(page, 1);
  await picture(page, '2-van');

  // out of his own car, over to the van and in with the game's own key
  await page.evaluate((van) => {
    const g = (window as any).__game;
    g.player.exitVehicle();
    g.advance(0.5);
    const h = g.nearestRoad(van.x, van.z, { for: 'car' }).heading;
    g.player.teleport(van.x - Math.cos(h) * 4.5 - Math.sin(h) * -5, van.z + Math.sin(h) * 4.5 - Math.cos(h) * -5, h);
    g.advance(0.5);
  }, started.goal);
  await picture(page, '3-zu-fuss');
  await getIn(page, started.goal);
  await advance(page, 1);
  const riding = await run(page);
  expect(riding.board.note).toContain('Meliesallee');

  // the last 150 m are driven: the simple driver scrapes along the parked cars of the narrow streets before, somebody phones, and then nobody goes in
  await setDown(page, await page.evaluate((goal) => {
    const g = (window as any).__game;
    const way = g.route(g.player.getPosition(), goal, { for: 'car' }).points.reverse();
    return way.find((p: any) => Math.hypot(p.x - goal.x, p.z - goal.z) > 150);
  }, riding.goal));
  await ontoLane(page, riding.goal);
  const drive = await driveTo(page, riding.goal, 60, undefined, 1);
  const met = (await game(page)).blaulicht;
  console.log(`to the place: ${drive.seconds.toFixed(0)} s, there ${drive.there}, police ${met.phase} ${met.stage}\n${drive.trace.join('\n')}`);
  expect(met.stage).toBe(0);
  await until(page, /Marke bleiben/, 8);
  expect((await run(page)).board.note).toContain('Marke bleiben');
  await advance(page, 2);
  await picture(page, '4-warten');
  await page.evaluate(() => (window as any).__game.events.emit('player.horn', {}));
  await advance(page, 0.2);
  expect((await run(page)).board.bars.find((b: any) => b.id === 'job-nerve').value).toBeCloseTo(0.34, 1);
  expect((await until(page, /^Stehen bleiben/, 60)).board.note).toBe('Stehen bleiben');
  await picture(page, '5-alarm');
  await until(page, /steigen ein/, 20);
  await advance(page, 1);
  await picture(page, '6-taschen');
  const away = await until(page, /^Nach /, 10);
  console.log(away.board.note, JSON.stringify(away.goal));
  await advance(page, 0.5);
  const police = (await game(page)).blaulicht;
  console.log('police:', police.phase, police.stage);
  expect(police.stage).toBeGreaterThanOrEqual(1);

  await ontoLane(page, away.goal);
  const flight = await driveTo(page, away.goal, 25);
  console.log(`first stretch away: ${flight.trace.join('\n')}`);
  await picture(page, '7-flucht');
  expect(await run(page)).not.toBeNull();
  await setDown(page, away.goal);
  const yard = await until(page, /^Van loswerden/, 60);
  expect(yard.board.note).toContain('Van loswerden');
  await picture(page, '8-wohnhaus');
  await setDown(page, yard.goal);
  for (let t = 0; t < 90 && (await run(page)); t += 0.5) await advance(page, 0.5);
  const end = await game(page);
  await picture(page, '9-schrottplatz');
  expect(end.street.jobs.broken).toBe(false);
  expect(end.menu?.id).toBe('race-result');
  expect(end.money).toBeGreaterThan(before.money);
  console.log('paid:', (end.money - before.money) / 100);
  await press(page, 'menuConfirm');
  await advance(page, 0.5);
  // the van is gone, he sits in the car he came in
  expect(await page.evaluate(() => { const { player } = (window as any).__game; return [player.mode, ...player.cars().map((c: any) => c.id)]; })).toEqual(['car', 'auto-1']);
  await advance(page, 1);
  await picture(page, '10-eigenes-auto');
  expect(await page.evaluate(() => (window as any).__game.player.cars()[0].car.wheelsOnGround())).toBe(4); // and nothing is under it
  expect(problems).toEqual([]);
});

for (const [id, victim, shot] of [['flucht-koe', 'Juwelier Goldammer', '11-koe'], ['flucht-kunstpalast', 'Museum Rheinhof', '12-kunstpalast']] as const) test(`${id} starts, a patrol comes past, and "abbrechen" leaves nothing behind`, async ({ page }) => {
  test.setTimeout(600_000);
  const problems = await open(page, 'clock,traffic');
  test.skip(!(await game(page)).street.jobs.sites.some((s: any) => s.id === id), 'no ground for it in this world');
  await toPlace(page, id);
  await press(page, 'interact');
  await accept(page, 0); // with a patrol
  const started = await run(page);
  expect(started?.id).toBe(id);
  expect(await page.evaluate(() => (window as any).__game.player.cars().map((c: any) => c.id))).toEqual(['auto-1', 'fluchtwagen']);
  await getIn(page, started.goal);
  await advance(page, 0.5);
  const { goal, board } = await run(page);
  expect(board.note).toContain(victim);
  await setDown(page, goal);
  await until(page, /Marke bleiben/, 8);
  await advance(page, 2);
  await picture(page, shot);
  let near = Infinity;
  for (let t = 0; t < 22; t++) {
    await advance(page, 1);
    const units = (await game(page)).blaulicht.units;
    near = Math.min(near, ...units.map((u: any) => Math.hypot(u.x - goal.x, u.z - goal.z)));
  }
  console.log('patrol came as near as', Math.round(near), 'm, police:', (await game(page)).blaulicht.phase);
  expect((await game(page)).blaulicht.stage).toBe(0); // he stands there and does nothing
  await press(page, 'bag');
  await press(page, 'menuDown');
  await press(page, 'menuDown');
  await press(page, 'menuConfirm');
  await advance(page, 0.3);
  const end = await game(page);
  expect(end.street.jobs.running).toBeNull();
  expect(end.street.jobs.broken).toBe(false);
  expect(end.menu?.id).toBe('race-result');
  await expect(page.getByText('Abgebrochen')).toBeVisible();
  expect(problems).toEqual([]);
});
