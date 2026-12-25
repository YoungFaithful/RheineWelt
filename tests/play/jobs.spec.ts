// The jobs of the free-roam game in the running game, with traffic on the roads: accepted at their marks with
// the game's own keys, and driven by a simple lane-keeping driver (_driver.ts). Without the police: that driver
// knows no traffic lights. The rules are in tests/unit/street/jobs.test.ts.
import { expect, test } from '@playwright/test';
import { driveTo, game, ontoLane, open, picture, pictureOnTheWay, press, setDown, toPlace } from './_driver';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PIZZA = 'n1544063150';

test('a delivery from the pizza place in Hasselsstraße, from the offer to the plate at the end', async ({ page }) => {
  test.setTimeout(900_000);
  const problems = await open(page, 'clock,blaulicht');
  const site = await toPlace(page, PIZZA);
  const metres = await page.evaluate((s) => (window as any).__game.world.roadSpots(s.x, s.z, { for: 'car', maxDistance: 60 }).find((r: any) => r.name === 'Hasselsstraße')?.distance, site);
  console.log('mark at', Math.round(site.x), Math.round(site.z), 'metres from the middle of Hasselsstraße:', metres);
  expect(metres).toBeLessThan(20); // at the street it is named after, not in the yard behind
  expect((await game(page)).hint).toContain('ausliefern');
  await picture(page, '1-place');

  const before = (await game(page)).money;
  await press(page, 'interact');
  expect((await game(page)).menu?.id).toBe(`job:${PIZZA}`);
  await picture(page, '2-offer');
  await press(page, 'menuConfirm');
  expect((await game(page)).street.jobs.running?.id).toBe(PIZZA);
  // no race beside a job
  expect(await page.evaluate(() => { const t = (window as any).__game.game.street.test; return t.start(t.races()[0].id); })).toBe(false);

  // the bag key opens the same list as in a race; "Neustart" begins anew at the mark
  const restart = async () => {
    await press(page, 'bag');
    const list = (await game(page)).menu;
    expect(list?.id).toBe('race-menu');
    expect(list.rows.map((r: any) => r.id)).toEqual(['go-on', 'job-restart', 'job-quit']);
    await picture(page, '7-menu');
    await press(page, 'menuDown');
    await press(page, 'menuConfirm');
    const now = await game(page);
    expect(now.menu).toBeNull();
    expect(now.street.jobs.running?.board.bars.find((bar: any) => bar.id === 'job-open').text).toBe('2 / 2');
    const at = await page.evaluate(() => (window as any).__game.player.getPosition());
    expect(Math.hypot(at.x - site.x, at.z - site.z)).toBeLessThan(6);
  };
  await page.evaluate(() => (window as any).__game.advance(3));
  await restart();

  // the first order is driven through the traffic. What the traffic does is chance and the driver is a simple
  // one: he has three tries, as a player has. At the second address the car is set down.
  let tries = 0;
  for (; tries < 3; tries++) {
    if (tries) await restart();
    const { goal } = (await game(page)).street.jobs.running;
    await ontoLane(page, goal);
    const shot = pictureOnTheWay(page, '3-driving');
    const drive = await driveTo(page, goal, 240, 8);
    await shot;
    console.log(`first order, try ${tries + 1}: ${drive.seconds.toFixed(1)} s\n${drive.trace.join('\n')}`);
    if ((await game(page)).money > before) break;
  }
  expect(tries).toBeLessThan(3);
  await picture(page, '4-hand-over');
  await setDown(page, (await game(page)).street.jobs.running.goal);
  await page.evaluate(() => (window as any).__game.advance(0.3));
  const end = await game(page);
  expect(end.street.jobs.running).toBeNull();
  expect(end.street.jobs.broken).toBe(false);
  expect(end.street.broken).toBe(false);
  expect(end.menu?.id).toBe('race-result');
  expect(end.street.jobs.done[PIZZA].done).toBe(1);
  await picture(page, '5-result');
  await press(page, 'menuConfirm');
  // kept in the save
  const kept = await page.evaluate(() => (window as any).__game.save.get('street').jobs);
  console.log('kept:', JSON.stringify(kept), 'earned:', (end.money - before) / 100);
  expect(kept).toEqual({ places: end.street.jobs.done });

  await page.evaluate(() => (window as any).__game.events.emit('map.toggle', {}));
  await picture(page, '6-map');
  const kinds = await page.evaluate(() => (window as any).__game.map().marks.map((m: any) => m.kind));
  expect(kinds.filter((k: string) => k === 'delivery').length).toBeGreaterThan(20);
  expect(problems).toEqual([]);
});

test('a shift with the taxi from the rank at Benrath station: one fare from the kerb to his door', async ({ page }) => {
  test.setTimeout(900_000);
  const problems = await open(page, 'clock,blaulicht');
  const rank = (await game(page)).street.jobs.sites.find((s: any) => s.name === 'Taxistand Bahnhof Benrath');
  await toPlace(page, rank.id);
  // on foot, no menu: the key puts him into a taxi and the shift runs
  await page.evaluate(() => { const g = (window as any).__game; g.player.exitVehicle(); g.advance(0.3); });
  const mark = (await game(page)).street.jobs.sites.find((s: any) => s.id === rank.id);
  await page.evaluate((m) => { const g = (window as any).__game; g.teleport(m.x + Math.cos(m.heading) * 6, m.z - Math.sin(m.heading) * 6); g.advance(0.3); }, mark);
  expect((await game(page)).hint).toContain('Taxi fahren');
  const before = (await game(page)).money;
  await press(page, 'interact');
  await page.evaluate(() => (window as any).__game.advance(1));
  expect((await game(page)).street.jobs.running?.kind).toBe('taxi');
  expect(await page.evaluate(() => (window as any).__game.player.drawn().kind)).toBe('taxi');
  await picture(page, 'taxi-1-shift');

  // stops beside whoever waves: 40 m before him on the way, then driven
  const before40 = (goal: { x: number; z: number }) => page.evaluate((p) => {
    const g = (window as any).__game;
    const from = g.player.getPosition();
    const way = [...g.route({ x: from.x, z: from.z }, p, { for: 'car' }).points].reverse();
    let left = 40;
    for (let i = 0; i + 1 < way.length; i++) {
      const [b, a] = [way[i]!, way[i + 1]!];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l >= left) return { x: b.x + ((a.x - b.x) * left) / l, z: b.z + ((a.z - b.z) * left) / l, heading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
      left -= l;
    }
    return { ...way.at(-1)!, heading: 0 };
  }, goal);
  const pick = (await game(page)).street.jobs.running.goal;
  await setDown(page, await before40(pick));
  await page.evaluate(() => (window as any).__game.advance(1.2));
  await picture(page, 'taxi-2-waving');
  console.log((await driveTo(page, pick, 60, undefined, 0.01)).trace.join('\n'));
  await page.evaluate(() => (window as any).__game.advance(0.8));
  await picture(page, 'taxi-3-comes');
  await page.evaluate(() => (window as any).__game.advance(10));
  const job = (await game(page)).street.jobs.running;
  expect(job.board.bars.map((b: any) => b.id)).toContain('job-care');
  await picture(page, 'taxi-4-aboard');
  // through the windows, from the right and a little ahead
  await page.evaluate(() => {
    const g = (window as any).__game;
    const [p, h] = [g.player.getPosition(), g.player.getHeading()];
    const at = (side: number, ahead: number, up: number) => [p.x + Math.cos(h) * side - Math.sin(h) * ahead, p.y + up, p.z - Math.sin(h) * side - Math.cos(h) * ahead];
    g.freeCamera(at(2.6, 2.2, 1.0), at(0, -0.4, 0.5));
  });
  await picture(page, 'taxi-4b-inside');
  await page.evaluate(() => (window as any).__game.freeCamera(null));
  // a stretch of the way, then the last 40 m: the scripted driver is too rough for a whole trip
  await ontoLane(page, job.goal);
  const shot = pictureOnTheWay(page, 'taxi-5-drive');
  console.log((await driveTo(page, job.goal, 12, 6)).trace.join('\n'));
  await shot;
  expect((await game(page)).street.jobs.running.goal).toEqual(job.goal); // he is still in the car
  await setDown(page, await before40(job.goal));
  const last = await driveTo(page, job.goal, 60);
  console.log(last.trace.join('\n'));
  await page.evaluate(() => (window as any).__game.advance(1));
  await picture(page, 'taxi-6-paid');
  const now = await game(page);
  console.log(job.board.note, 'money', (now.money - before) / 100, JSON.stringify(now.street.jobs.running?.board));
  expect(last.there).toBe(true);
  expect(now.street.jobs.running.earned).toBeGreaterThan(0);
  expect(now.street.jobs.running.earned).toBe(now.money - before);
  // out of the car: the shift is over
  await page.evaluate(() => { const g = (window as any).__game; g.player.exitVehicle(); g.advance(3); });
  const end = await game(page);
  expect(end.street.jobs.running).toBeNull();
  expect(end.street.jobs.broken).toBe(false);
  expect(end.menu).toBeFalsy();
  expect(problems).toEqual([]);
});

test('the ambulance from the hospital in Benrath: a patient fetched and brought in, and one lost', async ({ page }) => {
  test.setTimeout(900_000);
  const problems = await open(page, 'clock,blaulicht');
  const ward = (await game(page)).street.jobs.sites.find((s: any) => s.id === 'klinik-r19724581');
  await toPlace(page, ward.id);
  expect((await game(page)).hint).toContain('Einsatz fahren');
  await press(page, 'interact');
  await picture(page, 'ambulance-1-offer');
  const before = (await game(page)).money;
  await press(page, 'menuConfirm');
  expect((await game(page)).street.jobs.running?.kind).toBe('ambulance');
  expect(await page.evaluate(() => (window as any).__game.player.drawn().kind)).toBe('rettungswagen');

  // set down at the patient; the way back with him is driven. Three tries, as in the delivery
  const restart = async () => {
    await press(page, 'interact'); // the plate at the end stands on "Weiterfahren"
    await toPlace(page, ward.id);
    await press(page, 'interact');
    await press(page, 'menuConfirm');
  };
  let tries = 0;
  for (; tries < 3; tries++) {
    if (tries) await restart();
    const { goal: patient } = (await game(page)).street.jobs.running;
    await setDown(page, { x: patient.x + Math.sin(patient.heading) * 9, z: patient.z + Math.cos(patient.heading) * 9, heading: patient.heading });
    if (!tries) await picture(page, 'ambulance-2-patient');
    await setDown(page, patient);
    await page.evaluate(() => (window as any).__game.advance(3.5));
    const job = (await game(page)).street.jobs.running;
    expect(job.board.bars[0].id).toBe('job-care');
    await ontoLane(page, job.goal);
    const shot = pictureOnTheWay(page, 'ambulance-3-back');
    const back = await driveTo(page, job.goal, 300, 12);
    await shot;
    console.log(`back, try ${tries + 1}: ${back.seconds.toFixed(1)} s, ${JSON.stringify(job.board.bars[0])}\n${back.trace.join('\n')}`);
    if ((await game(page)).money > before) break;
  }
  expect(tries).toBeLessThan(3);
  let now = await game(page);
  expect(now.menu?.id).toBe('race-result');
  expect(now.street.jobs.done[ward.id].done).toBe(1);
  await picture(page, 'ambulance-4-result');

  // the next call: loaded, and then nobody drives
  await restart();
  await setDown(page, (await game(page)).street.jobs.running.goal);
  await page.evaluate(() => (window as any).__game.advance(4));
  expect((await game(page)).street.jobs.running.board.bars[0].id).toBe('job-care');
  for (let i = 0; i < 80 && (await game(page)).street.jobs.running; i++) await page.evaluate(() => (window as any).__game.advance(5));
  now = await game(page);
  expect(now.menu?.id).toBe('race-result');
  expect(now.street.jobs.done[ward.id].done).toBe(1);
  expect(now.street.jobs.broken).toBe(false);
  await picture(page, 'ambulance-5-lost');
  expect(problems).toEqual([]);
});

test('the bus line 778 from Urdenbacher Allee: the short turn, a stop missed, the plate at the end', async ({ page }) => {
  test.setTimeout(1_200_000);
  const problems = await open(page, 'clock,blaulicht');
  const site = (await game(page)).street.jobs.sites.find((s: any) => s.id === 'bus-urdenbacher-allee');
  await toPlace(page, site.id);
  expect((await game(page)).hint).toContain('Linie fahren');
  await press(page, 'interact');
  await picture(page, 'line-1-offer');
  const before = (await game(page)).money;
  await press(page, 'menuConfirm');
  let job = (await game(page)).street.jobs.running;
  expect(job?.kind).toBe('bus');
  expect(await page.evaluate(() => (window as any).__game.player.drawn().kind)).toBe('bus');
  await picture(page, 'line-2-bus');

  // at every stop it only stands there. Between them it is driven; where the driver does not get there it is set down
  const nose = 5.2;
  const atStop = async (goal: any, heading: number) => {
    await setDown(page, { x: goal.x + Math.sin(heading) * nose, z: goal.z + Math.cos(heading) * nose, heading });
    await page.evaluate(() => (window as any).__game.advance(1));
  };
  const headings = await page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ '/src/game/street/jobs/bus.ts' as string);
    const t = m.busTurns((window as any).__game.world).find((t: any) => t.ref === '778' && t.stops[0].name === 'Urdenbacher Allee');
    return t.stops.map((s: any) => s.heading);
  });
  // nothing to press: it stands, the doors open, the gas does nothing until they are shut again
  const doors = async (name?: string) => {
    await page.evaluate(() => (window as any).__game.advance(1.6));
    if (name) await picture(page, name);
    const speed = await page.evaluate(() => {
      const g = (window as any).__game;
      g.setInput({ forward: 1, right: 0 });
      g.advance(1.5);
      const v = g.player.getSpeed();
      g.setInput(null);
      return v;
    });
    expect(speed).toBeLessThan(1); // the traffic may shove it along, the engine must not
    await page.evaluate(() => (window as any).__game.advance(5));
  };
  await page.evaluate(() => (window as any).__game.advance(1)); // the bus stands at its stop
  await doors('line-3-doors');
  let driven = 0;
  for (let n = 1; n < 6; n++) {
    job = (await game(page)).street.jobs.running;
    expect(job.board.bars[2].text).toBe(`${n + 1} / 6`);
    const { goal } = job;
    if (n === 3) {
      // past it: the stop is gone
      await atStop(goal, headings[n]);
      const [dx, dz] = [-Math.sin(headings[n]) * 40, -Math.cos(headings[n]) * 40];
      await setDown(page, { x: goal.x + dx, z: goal.z + dz, heading: headings[n] });
      await page.evaluate(() => (window as any).__game.advance(0.5));
      continue;
    }
    const shot = n === 1 ? pictureOnTheWay(page, 'line-4-way') : null;
    const drive = await driveTo(page, goal, 150, n === 1 ? 12 : undefined, nose);
    if (shot) await shot;
    await page.evaluate(() => (window as any).__game.advance(1.5));
    const here = (await game(page)).street.jobs.running?.board.note === 'Fahrgastwechsel …';
    console.log(`to stop ${n + 1}: ${drive.seconds.toFixed(0)} s, ${here ? 'driven' : 'set down'}, ${JSON.stringify(job.board.bars.map((b: any) => b.text))}\n${drive.trace.join('\n')}`);
    if (here) driven++;
    else await atStop(goal, headings[n]);
    await doors();
  }
  const end = await game(page);
  expect(end.menu?.id).toBe('race-result');
  expect(end.money).toBeGreaterThan(before);
  expect(Object.keys(end.street.jobs.done).some((k) => k.startsWith('linie-bus-778'))).toBe(true);
  await picture(page, 'line-5-result');
  console.log(`stops driven to: ${driven} of 4; ${JSON.stringify(end.street.jobs.done)}; ${end.money - before} €`);
  expect(driven).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});

test('the special delivery from Hasselsstraße: asked after three rounds, delivered, and lost when stopped', async ({ page }) => {
  test.setTimeout(900_000);
  const problems = await open(page, 'clock'); // the police are on duty
  await toPlace(page, PIZZA);
  await press(page, 'interact');
  expect((await game(page)).menu.rows.map((r: any) => r.id)).toEqual(['start']);
  await press(page, 'menuBack');
  await page.evaluate((id) => (window as any).__game.game.street.jobs.restore({ places: { [id]: { done: 3, best: {} } } }), PIZZA);
  const accept = async () => {
    await toPlace(page, PIZZA);
    await press(page, 'interact');
    await press(page, 'menuDown');
  };
  await accept();
  expect((await game(page)).menu.rows.map((r: any) => r.id)).toEqual(['start', 'special']);
  await picture(page, 'special-1-offer');
  const before = (await game(page)).money;
  await press(page, 'menuConfirm');
  const job = (await game(page)).street.jobs.running;
  expect(job.board.bars.map((b: any) => b.id)).toContain('job-fine');
  // the way is driven for half a minute, then the car is set down at the address
  await ontoLane(page, job.goal);
  const shot = pictureOnTheWay(page, 'special-2-way');
  await driveTo(page, job.goal, 30, 12);
  await shot;
  await setDown(page, job.goal);
  await page.evaluate(() => (window as any).__game.advance(0.5));
  let now = await game(page);
  expect(now.menu?.id).toBe('race-result');
  expect(now.money - before).toBeGreaterThan(20000);
  await picture(page, 'special-3-done');
  await press(page, 'menuConfirm');

  // a patrol sees him with the next box, chases and stops him where he stands
  await accept();
  await press(page, 'menuConfirm');
  expect((await game(page)).street.jobs.running).not.toBeNull();
  const had = (await game(page)).money;
  await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.player.getPosition();
    const r = g.nearestRoad(p.x + 40 * Math.sin(g.player.getHeading()), p.z + 40 * Math.cos(g.player.getHeading()), { for: 'car' });
    g.game.police.test.calm();
    g.game.police.test.patrol(r.x, r.z, g.player.getHeading());
    g.advance(1.5);
    g.events.emit('deed.done', { deed: 'fahrzeugklau' });
  });
  const seconds = await page.evaluate(() => {
    const g = (window as any).__game;
    for (let t = 0; t < 90; t += 0.25) {
      if (g.state().game.dialogueOpen) return t;
      g.advance(0.25);
    }
    return -1;
  });
  console.log('stopped after', seconds, 's, stage', await page.evaluate(() => (window as any).__game.state().game.blaulicht?.stage));
  expect(seconds).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => (window as any).__game.advance(0.3));
  await picture(page, 'special-4-stopped');
  expect((await game(page)).street.jobs.running).toBeNull();
  expect((await game(page)).menu, 'the officer speaks first').toBeNull();
  for (let i = 0; i < 12 && (await game(page)).dialogueOpen; i++) await press(page, 'interact');
  await page.evaluate(() => (window as any).__game.advance(1));
  now = await game(page);
  console.log('fine', (had - now.money) / 100, 'menu', now.menu?.id);
  expect(had - now.money, 'five times the fine of the stage').toBeGreaterThanOrEqual(5000);
  expect(now.menu?.id).toBe('race-result');
  await expect(page.getByText('Erwischt', { exact: true })).toBeVisible();
  await picture(page, 'special-5-plate');
  expect(problems).toEqual([]);
});
