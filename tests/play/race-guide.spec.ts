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

test('while the card of a race is open everything stands, and the car goes on as fast as it was', async ({ page }) => {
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
  const now = (): Promise<any> => page.evaluate(() => { const g = (window as any).__game; const s = g.state().game; return { kmh: g.player.getSpeed() * 3.6, s: s.street.race.s, t: s.street.race.time ?? null, rivals: s.street.race.rivals.map((r: any) => r.s), card: s.menu?.id ?? null }; });
  await page.evaluate(() => (window as any).__game.holdTime(false)); // in running time, as a player has it
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await now()).card).toBe('race-menu');
  const opened = await now();
  await page.waitForTimeout(3000);
  const later = await now();
  await page.screenshot({ path: `${OUT}/card.jpg`, type: 'jpeg', quality: 88 });
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await now()).card).toBe(null);
  const on = await now();
  await page.waitForTimeout(1500);
  const after = await now();
  console.log(`card: ${JSON.stringify({ opened, later, on, after })}`);
  expect(opened.kmh).toBeGreaterThan(30);
  expect(later).toEqual(opened);
  expect(on.kmh).toBeGreaterThan(opened.kmh * 0.7);
  expect(after.s).toBeGreaterThan(opened.s + 3);
});

test('an arrest ends the race with a card of its own; bumps before it bring no star', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/?start=schloss&as=player');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  const began = await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    g.advance(0.5);
    return g.game.street.test.start('sprint-allee');
  });
  expect(began).toBe(true);
  await driveTo(page, 150);
  const stage = (deed: string): Promise<number> => page.evaluate((deed) => {
    const g = (window as any).__game;
    g.setInput({ forward: 0, right: 0 });
    const p = g.player.getPosition();
    g.game.police.test.patrol(p.x, p.z - 30, Math.PI);
    g.advance(0.5);
    g.events.emit('deed.done', { deed });
    g.advance(0.3);
    return g.state().game.blaulicht.stage;
  }, deed);
  const [bump, person] = [await stage('blech'), await stage('mensch')];
  console.log(`stars: after a bump ${bump}, after a person ${person}`);
  expect(bump).toBe(0);
  expect(person).toBeGreaterThanOrEqual(3);
  const talks = await page.evaluate(() => {
    const g = (window as any).__game;
    let said = 0;
    // stands still until they have him, then listens to everybody
    for (let t = 0; t < 120; t += 0.1) {
      const s = g.state().game;
      if (s.menu?.id === 'race-result') return { t, said, race: s.street.race ?? null, mode: g.player.mode };
      if (s.dialogueOpen) { said++; g.press('interact'); }
      g.advance(0.1);
    }
    return { t: -1, said, race: g.state().game.street.race ?? null, mode: g.player.mode };
  });
  console.log(`arrest: ${JSON.stringify(talks)}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/arrest.jpg`, type: 'jpeg', quality: 88 });
  expect(talks.said).toBeGreaterThan(0);
  expect(talks.t).toBeGreaterThan(0);
  await expect(page.locator('body')).toContainText('Rennen vorbei: Die Polizei hat dich');
  await expect(page.locator('body')).toContainText('Neustart');
  // and it starts anew, in the car, at the start; greyed out as long as the police do not hand out a towed car
  const again = await page.evaluate(() => {
    const g = (window as any).__game;
    const rows = g.state().game.menu.rows;
    const index = rows.findIndex((r: any) => r.id === 'again');
    if (!rows[index].enabled) return null;
    if (rows[index].reason) return { reason: rows[index].reason };
    g.events.emit('input.menu_pick', { index });
    g.advance(0.3);
    const p = g.player.getPosition();
    return { mode: g.player.mode, race: g.state().game.street.race && { phase: g.state().game.street.race.phase, s: g.state().game.street.race.s }, at: [Math.round(p.x), Math.round(p.z)], toast: document.querySelector('#toasts')?.textContent };
  });
  console.log(`again: ${JSON.stringify(again)}`);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${OUT}/arrest-again.jpg`, type: 'jpeg', quality: 88 });
  if (again) expect(again).toMatchObject({ mode: 'car', race: { phase: 'count' } });
});

test('the three rivals of an easy race look different', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/?start=schloss&as=player');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  const id = process.env.TWINS ?? 'sprint-allee';
  const field = await page.evaluate((id) => {
    const g = (window as any).__game;
    g.start(true);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    const at = g.game.street.test.races().find((r: any) => r.id === id);
    g.player.placeCar(at.x, at.z, 0);
    return at;
  }, id);
  await page.waitForTimeout(12_000);
  await page.evaluate((id) => { const g = (window as any).__game; g.holdTime(true); g.setPreset('day'); if (g.player.mode === 'foot') g.player.enterVehicle(true); g.advance(0.5); g.game.street.test.level(id, 2); g.game.street.test.start(id); g.advance(0.3); }, id); // on leicht the third stays away
  await page.waitForTimeout(8000); // the models come from files
  const dots = await page.evaluate(() => { const g = (window as any).__game; g.player.setView('chase'); g.advance(0.3); return g.map().radar.rivals.map((r: any) => r.color); });
  console.log(`field of ${id}: ${JSON.stringify({ name: field.name, dots })}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/field.png` });
  expect(dots).toHaveLength(3);
  expect(new Set(dots).size).toBe(dots.length);
});

test('races with a star carry it on both maps, and the legend says what it means', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/?as=player');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  await page.evaluate(() => { const g = (window as any).__game; g.start(true); if (g.player.mode === 'foot') g.player.enterVehicle(true); g.player.placeCar(1125, -1379, 0); }); // Am Wald, a race with a star
  await page.waitForTimeout(12_000);
  const stars = await page.evaluate(() => (window as any).__game.map().radar.marks.filter((m: any) => m.star).map((m: any) => m.kind));
  console.log(`stars on the small map: ${JSON.stringify(stars)}`);
  await page.screenshot({ path: `${OUT}/stars-small.jpg`, type: 'jpeg', quality: 88 });
  test.skip(!stars.length, 'no race with a star in this world'); // the four first tiles have none
  await page.keyboard.press('m');
  await expect(page.locator('#map-legend .row.star')).toContainText('Besondere Strecke');
  // on a small window too, without scrolling
  await page.setViewportSize({ width: 1440, height: 810 });
  await page.waitForTimeout(500);
  const legend = await page.evaluate(() => {
    const rows = document.querySelector('#map-legend .rows')!;
    const [a, b] = [rows.getBoundingClientRect(), rows.querySelector('.star')!.getBoundingClientRect()];
    return { star: b.top >= a.top && b.bottom <= a.bottom, more: rows.scrollHeight - rows.clientHeight, rows: rows.children.length };
  });
  console.log(`legend at 1440 x 810: ${JSON.stringify(legend)}`);
  await page.screenshot({ path: `${OUT}/legend-810.jpg`, type: 'jpeg', quality: 90 });
  expect(legend.star).toBe(true);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.locator('#map-legend .row[data-kind="circuit"]').click(); // jumps to the nearest one
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${OUT}/stars-big.jpg`, type: 'jpeg', quality: 90 });
});
