// The motorcycle officer from near, an officer aiming at a tyre, and an arrest up to the station door. Pictures for the eye;
// the rules are in tests/unit/blaulicht-arrest.test.ts. Needs the town round Wersten: WORLD=full.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
test.skip(process.env.WORLD !== 'full', 'the stations are only in the whole town');
const STATION = (JSON.parse(readFileSync('regions/de-0211-duesseldorf/content/police/stations.json', 'utf8')) as { id: string; x: number; z: number }[]).find((s) => s.id === 'wersten')!;
const SPOT = { x: -3796, z: -4925 };

async function begin(page: Page, on: string): Promise<{ x: number; y: number; z: number; heading: number }> {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`/?on=fullWorld,blaulicht,figures,crash,crashSparks,street,${on}&off=traffic,weather`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000, polling: 500 });
  await page.evaluate(({ x, z }) => {
    const g = (window as any).__game;
    g.start(true);
    if (g.world.groundAt(x, z) === null) throw new Error('this spot is not in the world that is linked');
    g.teleport(x, z, 0);
  }, SPOT);
  // a new free-roam game puts him beside his car once more after the start: he jumps until he stays
  const there = await page
    .waitForFunction(({ x, z }) => {
      const g = (window as any).__game;
      const p = g.player.getPosition();
      if (Math.hypot(p.x - x, p.z - z) > 60) g.teleport(x, z, 0);
      return g.world.isLoaded(x, z) && Math.hypot(p.x - x, p.z - z) < 60;
    }, SPOT, { timeout: 120_000, polling: 1000 })
    .then(() => true, () => false);
  if (!there) throw new Error(`not there: ${await page.evaluate(({ x, z }) => { const g = (window as any).__game; return JSON.stringify({ at: g.player.getPosition(), mode: g.player.mode, ground: g.world.groundAt(x, z), loaded: g.world.isLoaded(x, z) }); }, SPOT)}`);
  await page.waitForTimeout(4000);
  return page.evaluate(({ x, z }) => {
    const g = (window as any).__game;
    g.holdTime(true);
    g.game.police.suspend();
    g.game.police.test.calm();
    const r = g.world.nearestRoad(x, z, { for: 'car', maxDistance: 80 });
    g.teleport(r.x + 14, r.z + 14, 0);
    return { x: r.x, y: g.world.standAt(r.x, r.z), z: r.z, heading: r.heading };
  }, SPOT);
}
/** The camera `far` metres from a point, `round` radians from its nose (positive = to its left), `up` metres above it. */
const look = (page: Page, at: { x: number; y: number; z: number; heading: number }, round: number, far: number, up: number, mid = 0.9) =>
  page.evaluate(({ at, round, far, up, mid }) => {
    const h = at.heading + round;
    (window as any).__game.freeCamera([at.x - Math.sin(h) * far, at.y + up, at.z - Math.cos(h) * far], [at.x, at.y + mid, at.z]);
  }, { at, round, far, up, mid });

test('the motorcycle officer', async ({ page }, info) => {
  test.setTimeout(600_000);
  const at = await begin(page, 'arrest,tyreShots');
  for (const [name, speed, steer, round, far] of [['stands', 0, 0, 1.3, 3.2], ['rides', 12, 0, 0.6, 3.4], ['leans', 13, 0.09, 0.35, 3.8], ['behind', 12, 0, 2.6, 3.4], ['far', 12, 0, 0.6, 19]] as const) {
    await page.evaluate(({ at, speed, steer }) => {
      const { police } = (window as any).__game.game;
      const u = { id: 'look', kind: 'bike', ...at, speed, steer, rolled: 0, sees: false, blue: true, look: 'young' };
      police.update = () => { police.units = [u]; };
      (window as any).__game.advance(0.5);
    }, { at, speed, steer });
    await look(page, at, round, far, 1.5);
    await page.waitForTimeout(name === 'stands' ? 6000 : 1500);
    await page.evaluate(() => (window as any).__game.advance(1));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: info.outputPath(`bike-${name}.png`) });
    const sits = await page.evaluate((at) => {
      let found = false;
      (window as any).__game.scene.traverse((o: any) => { if (o.name === 'person man_jacket' && o.getObjectByName('Head') && Math.hypot(o.position.x - at.x, o.position.z - at.z) < 1.5) found = true; });
      return found;
    }, at);
    expect(sits, 'an officer sits on it').toBe(true);
  }
});

test('an officer aims', async ({ page }, info) => {
  test.setTimeout(900_000);
  const at = await begin(page, 'arrest,tyreShots');
  await page.evaluate((at) => {
    const g = (window as any).__game;
    const { police } = g.game;
    const h = at.heading;
    police.update = () => { police.units = [{ id: 'aims', kind: 'foot', ...at, speed: 0, steer: 0, rolled: 0, sees: true, blue: false, look: 'young', aim: { x: at.x - Math.sin(h) * 12, y: at.y + 0.4, z: at.z - Math.cos(h) * 12 } }]; };
    g.advance(0.5);
  }, at);
  await look(page, at, 0.8, 2.8, 1.6, 1.2);
  await page.waitForTimeout(4000);
  await page.evaluate(() => (window as any).__game.advance(0.5));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('officer-aims.png') });
  // the wrists are up, not only the pistol
  const wrist = await page.evaluate(() => {
    let up: number | null = null;
    (window as any).__game.scene.traverse((o: any) => {
      const hand = o.name === 'person man_jacket' && o.getObjectByName('R_Hand');
      if (hand) up = hand.matrixWorld.elements[13] - o.position.y;
    });
    return up;
  });
  expect(wrist).toBeGreaterThan(1.2);
  // both officers from the front, standing: uniform and cap
  for (const [who, far, name] of [['young', 2.1, 'young'], ['older', 2.1, 'older'], ['young', 19, 'far']] as const) {
    await page.evaluate(({ at, who }) => {
      const { police } = (window as any).__game.game;
      police.update = () => { police.units = [{ id: who, kind: 'foot', ...at, speed: 0, steer: 0, rolled: 0, sees: true, blue: false, look: who }]; };
      (window as any).__game.advance(0.5);
    }, { at, who });
    await look(page, at, 0.45, far, 1.75, 1.25);
    await page.waitForTimeout(5000);
    await page.screenshot({ path: info.outputPath(`officer-${name}.png`) });
  }
});

test('a tyre is shot flat', async ({ page }, info) => {
  test.setTimeout(900_000);
  const at = await begin(page, 'arrest,tyreShots');
  // a patrol car behind him, four stars, a car that crawls: sooner or later somebody hits
  const shots = await page.evaluate((at) => {
    const g = (window as any).__game;
    const { police } = g.game;
    g.player.placeCar(at.x, at.z, at.heading);
    g.player.enterVehicle(true);
    const chase = () => {
      const p = g.player.getPosition();
      police.test.patrol(p.x + Math.sin(at.heading) * 14, p.z + Math.cos(at.heading) * 14, at.heading);
      police.test.begin(4);
    };
    chase();
    const fire: string[] = [];
    const trace: string[] = [];
    let lost = 0;
    for (let i = 0; i < 2700 && !g.player.vehicleDamage()?.flat?.length; i++) {
      // a crawling car that turns back is soon out of their sight, and only who sees it shoots: then they start again
      if (i % 150 === 149 && police.state().phase !== 'jagd') {
        lost++;
        chase();
      }
      if (i % 60 === 0) trace.push(`${i / 30} s ${police.state().phase} ${police.units.filter((u: any) => u.sees).length}/${police.units.length} see${police.debugState().aiming ? ', aims' : ''}`);
      const v = 4;
      const h = at.heading;
      if (g.player.mode === 'car') g.player.car.body.setLinvel({ x: -Math.sin(h) * v * Math.sign(Math.sin(i / 60)), y: g.player.car.body.linvel().y, z: -Math.cos(h) * v * Math.sign(Math.sin(i / 60)) }, true);
      g.advance(1 / 30);
      if (police.shot) fire.push(`${(i / 30).toFixed(1)} s ${police.shot.wheel === null ? 'miss' : `hit ${police.shot.wheel}`}`);
    }
    return { fire, lost, trace, flat: g.player.vehicleDamage()?.flat ?? null, stage: police.state().stage, phase: police.state().phase, units: police.units.length };
  }, at);
  console.log('shots', JSON.stringify(shots));
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('tyre-flat.png') });
  expect(shots.flat?.length ?? 0, 'a tyre is flat').toBeGreaterThan(0);
});

test('the arrest, and out of the station on foot', async ({ page }, info) => {
  test.setTimeout(900_000);
  const at = await begin(page, 'arrest,tyreShots');
  const before = await page.evaluate((at) => {
    const g = (window as any).__game;
    const { police } = g.game;
    g.player.placeCar(at.x, at.z, at.heading);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    if (!police.arrest) police.test.caught(3);
    return { money: g.state().game.money ?? null, mode: g.player.mode };
  }, at);
  const phase = () => page.evaluate(() => (window as any).__game.game.police.arrest?.phase ?? 'over');
  const until = async (want: string[], most = 30) => {
    for (let t = 0; t < most; t += 0.25) {
      if (want.includes(await phase())) return;
      await page.evaluate(() => (window as any).__game.advance(0.25));
      await page.waitForTimeout(60);
    }
  };
  await until(['hands', 'talk']);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('arrest-1-hands.png') });
  await until(['talk']);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('arrest-2-officer.png') });
  for (let i = 0; i < 6 && (await phase()) === 'talk'; i++) await page.evaluate(() => { (window as any).__game.press('interact'); (window as any).__game.advance(0.1); });
  expect(await phase()).toBe('lead');
  await page.evaluate(() => (window as any).__game.advance(1));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('arrest-3-led-off.png') });
  await until(['over']);
  await page.waitForTimeout(6000);
  await page.evaluate(() => (window as any).__game.advance(0.5));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('arrest-4-station.png') });
  // the same from the street: he stands before the door of the station
  await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.player.getPosition();
    const h = g.player.getHeading() - 0.5;
    const [x, z] = [p.x - Math.sin(h) * 6, p.z - Math.cos(h) * 6];
    g.freeCamera([x, Math.max(p.y, g.world.standAt(x, z) ?? p.y) + 1.9, z], [p.x, p.y + 1.5, p.z]);
  });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('arrest-5-door.png') });
  const after = await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.player.getPosition();
    return { mode: g.player.mode, x: p.x, y: p.y, z: p.z, ground: g.world.standAt(p.x, p.z), police: g.game.police.debugState(), cars: g.player.cars().map((c: any) => ({ id: c.id, ...c.car.position() })) };
  });
  console.log('arrest', JSON.stringify({ before, ...after, police: { stage: after.police.stage, impound: after.police.impound, units: after.police.units.length } }));
  expect(after.mode).toBe('foot');
  expect(Math.hypot(after.x - STATION.x, after.z - STATION.z)).toBeLessThan(3);
  expect(after.police.stage).toBe(0);
  expect(after.police.impound?.own).toBe(true);
});
