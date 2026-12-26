// What leads a player through a race, looked at at race speed: the small map with the rivals, the arrows on the road,
// the boards at the bends. RACE=<id of a race> AT=<metres from the start, by commas> SHOTS=<folder> ON=<switches>
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
const OUT = process.env.SHOTS ?? process.env.RIG_OUT ?? 'test-results';
const RACE = process.env.RACE ?? 'sprint-allee';
const AT = (process.env.AT ?? '60,200,330,480').split(',').map(Number);
test.use({ viewport: { width: 1600, height: 900 } });

/** Drives with the game's own controls until the player is `s` metres into the race; time is held. */
const driveTo = (page: Page, s: number): Promise<any> =>
  page.evaluate((s) => {
    const g = (window as any).__game;
    let stuck = 0;
    for (let t = 0; t < 240; t += 0.1) {
      const r = g.state().game.street.race;
      if (!r || r.s >= s) break;
      const p = g.player.getPosition();
      const v = g.player.getSpeed();
      const h = g.player.cars()[0].car.heading();
      const want = Math.atan2(-(r.aim.x - p.x), -(r.aim.z - p.z));
      const err = Math.atan2(Math.sin(want - h), Math.cos(want - h));
      const limit = Math.min(Math.sqrt(4.2 * Math.max(10, r.bend)), Math.abs(err) > 0.5 ? 9 : Math.abs(err) > 0.25 ? 15 : 70);
      if (v < 1 && r.phase === 'run' && t > 12 && !(window as any).stood) (window as any).stood = { x: p.x, y: p.y, z: p.z, s: r.s, stars: g.state().game?.pursuit };
      stuck = v < 1 && r.phase === 'run' ? stuck + 0.1 : 0;
      const back = stuck > 2 && stuck < 4.5;
      if (stuck > 5) stuck = 0;
      g.setInput({ forward: back ? -1 : v > limit ? (v > limit + 3 ? -1 : 0) : 1, right: Math.max(-1, Math.min(1, -err * 2.5)) * (back ? -1 : 1) });
      g.advance(0.1);
    }
    const r = g.state().game.street.race;
    const p = g.player.getPosition();
    if (!r) console.warn('over; stood', JSON.stringify((window as any).stood)?.slice(0, 300), document.querySelector('#toasts')?.textContent);
    return { race: r && { s: r.s, next: r.next, rivals: r.rivals }, me: { x: p.x, z: p.z }, kmh: Math.round(g.player.getSpeed() * 3.6), radar: g.map().radar, course: g.map().course, goal: g.state().game.navigation.goal };
  }, s);

test('the way through a race', async ({ page }) => {
  test.setTimeout(900_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => {
    if (m.text().startsWith('over;')) console.log(m.text());
    if (m.type() === 'error') problems.push(m.text().slice(0, 300));
  });
  await page.goto(`/?start=schloss&as=player${process.env.ON ? `&on=${process.env.ON}` : ''}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  // to the start first, in running time: the ground there has to be loaded before anybody stands on it
  await page.evaluate((id) => {
    const g = (window as any).__game;
    g.start(true);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    const at = g.game.street.test.races().find((r: any) => r.id === id);
    if (Math.hypot(at.x - g.player.getPosition().x, at.z - g.player.getPosition().z) > 300) g.player.placeCar(at.x, at.z, 0);
  }, RACE);
  await page.waitForTimeout(12_000);
  const field = await page.evaluate((id) => {
    const g = (window as any).__game;
    g.holdTime(true);
    g.weather?.setWeather?.('fair', { now: true });
    g.setPreset('day');
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    g.advance(0.5);
    const began = g.game.street.test.start(id);
    g.advance(0.3);
    return { began, rivals: g.state().game.street.race?.rivals.length ?? 0, dots: g.map().radar.rivals };
  }, RACE);
  await page.waitForTimeout(12_000); // the race keeps its whole course loaded
  console.log(`start ${RACE}: ${JSON.stringify(field)}`);
  expect(field.began).toBe(true);
  // a dot for each rival, no two of the same colour
  expect(field.dots).toHaveLength(field.rivals);
  expect(new Set(field.dots.map((d: any) => d.color)).size).toBe(field.rivals);
  for (const s of AT) {
    const now = await driveTo(page, s);
    console.log(`${s} m: ${JSON.stringify({ kmh: now.kmh, me: [now.me.x, now.me.z].map(Math.round), s: now.race && Math.round(now.race.s), next: now.race?.next, rivals: now.race?.rivals.map((r: any) => Math.round(r.s)), range: Math.round(now.radar.range), below: now.radar.below, way: Math.round(now.goal?.left ?? -1), off: Math.round(now.goal?.off ?? -1), legs: now.radar.legs, ground: Math.round(now.radar.cost.groundMs) })}`);
    if (!now.race) {
      await page.screenshot({ path: `${OUT}/${RACE}-${s}-over.jpg`, type: 'jpeg', quality: 88 });
      break;
    }
    expect(now.race.s, 'the car gets along the course').toBeGreaterThan(s - 10);
    for (const view of ['chase', 'seat']) {
      await page.evaluate((v) => { const g = (window as any).__game; g.player.setView(v); g.advance(0.05); }, view);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/${RACE}-${s}-${view}.jpg`, type: 'jpeg', quality: 88 });
    }
  }
  // no race, no dots
  const after = await page.evaluate(() => { const g = (window as any).__game; g.setInput(null); g.game.street.test.quit(); g.advance(0.3); return g.map().radar.rivals; });
  expect(after).toEqual([]);
  expect(problems).toEqual([]);
});

test('a point left out is said, and has to be driven back to', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/?start=schloss&as=player');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    g.advance(0.5);
    g.game.street.test.start('sprint-allee');
  });
  await driveTo(page, 150);
  /** Set down on the course and driven straight on for some seconds. */
  const from = (x: number, z: number, seconds: number): Promise<any> => page.evaluate(({ x, z, seconds }) => {
    const g = (window as any).__game;
    g.player.placeCar(x, z, Math.PI);
    g.setInput({ forward: 0.6, right: 0 });
    for (let t = 0; t < seconds; t += 0.1) g.advance(0.1);
    g.setInput(null);
    return { ...g.state().game.street.race, goal: g.state().game.navigation.goal?.target };
  }, { x, z, seconds });
  const cut = await from(248.6, -521.6, 3);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/cut.jpg`, type: 'jpeg', quality: 88 });
  console.log(`cut: next ${cut.next}, missed ${cut.missed}, led to ${JSON.stringify(cut.goal)}`);
  expect([cut.next, cut.missed]).toEqual([0, true]);
  await expect(page.locator('body')).toContainText('Punkt ausgelassen');
  const back = await from(352, -745, 5);
  console.log(`back: next ${back.next}, missed ${back.missed}, s ${back.s}`);
  expect([back.next, back.missed]).toEqual([1, false]);
});

test('races with a star carry it on both maps, and the legend says what it means', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/?as=player');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  await page.evaluate(() => { const g = (window as any).__game; g.start(true); if (g.player.mode === 'foot') g.player.enterVehicle(true); });
  await page.waitForTimeout(3000);
  const stars = await page.evaluate(() => (window as any).__game.map().radar.marks.filter((m: any) => m.star).map((m: any) => m.kind));
  console.log(`stars on the small map: ${JSON.stringify(stars)}`);
  await page.screenshot({ path: `${OUT}/stars-small.jpg`, type: 'jpeg', quality: 88 });
  test.skip(!stars.length, 'no race with a star in this world'); // the four first tiles have none
  await page.keyboard.press('m');
  await expect(page.locator('#map-legend .row.star')).toContainText('Besondere Strecke');
  await page.locator('#map-legend .row[data-kind="circuit"]').click(); // jumps to the nearest one
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${OUT}/stars-big.jpg`, type: 'jpeg', quality: 90 });
});
