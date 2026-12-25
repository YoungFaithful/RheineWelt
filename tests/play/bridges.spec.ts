// Bridges, flyover, ramps and the underpass in the game's own physics.
// First: Hildener Straße is open under the flyover, the loop ramp and the
// railway, in both directions. Then: over the flyover deck, up one ramp and down the other, and on
// foot through the underpass at the station forecourt by its stairs.
import { expect, test, type Page } from '@playwright/test';

type Leg = [number, number];

/** Puts the player into the car at a place and drives along the points. Speeds in m/s. */
function drive(page: Page, start: [number, number, number], pts: Leg[], cruise = 11) {
  return page.evaluate(
    ({ start, pts, cruise }) => {
      const g = (window as any).__game;
      if (g.player.mode === 'car') g.player.exitVehicle();
      g.placeCar(start[0], start[1], start[2]);
      g.teleport(start[0] + 2.5, start[1], start[2]);
      g.advance(0.3);
      g.player.enterVehicle(true);
      g.advance(0.5);
      const first = g.state().player.car;
      let [reached, driven, minUp, seconds, maxY, minY, slowest] = [0, 0, 1, 0, -Infinity, Infinity, Infinity];
      let last = first;
      const heights: number[] = [];
      for (const [tx, tz] of pts) {
        for (let i = 0; i < 500; i++) {
          const c = g.state().player.car;
          const [dx, dz] = [tx - c.x, tz - c.z];
          const dist = Math.hypot(dx, dz);
          if (dist < 5) {
            reached++;
            heights.push(+c.y.toFixed(2));
            break;
          }
          let err = Math.atan2(-dx, -dz) - c.heading;
          err = Math.atan2(Math.sin(err), Math.cos(err));
          const steer = Math.max(-1, Math.min(1, err * 2.5));
          const limit = Math.abs(err) > 0.5 ? 3.5 : cruise;
          g.setInput({ forward: c.speed < limit ? 1 : c.speed > limit + 2 ? -1 : 0, right: -steer, handbrake: false });
          g.advance(0.1);
          seconds += 0.1;
          const s = g.state().player.car;
          driven += Math.hypot(s.x - last.x, s.z - last.z);
          last = s;
          minUp = Math.min(minUp, s.up);
          maxY = Math.max(maxY, s.y);
          minY = Math.min(minY, s.y);
          if (seconds > 3) slowest = Math.min(slowest, Math.abs(s.speed));
        }
      }
      g.setInput({ forward: 0, right: 0, handbrake: true });
      g.advance(1.5);
      g.setInput(null);
      const end = g.state().player.car;
      return { reached, legs: pts.length, driven: Math.round(driven), seconds: Math.round(seconds), minUp: +minUp.toFixed(2), minY: +minY.toFixed(2), maxY: +maxY.toFixed(2), heights, slowest: +slowest.toFixed(1), recoveries: end.recoveries - first.recoveries, end: [Math.round(end.x), Math.round(end.z), +end.y.toFixed(2)], ground: +end.ground.toFixed(2) };
    },
    { start, pts, cruise },
  );
}

function walk(page: Page, start: [number, number, number], pts: Leg[]) {
  return page.evaluate(
    ({ start, pts }) => {
      const g = (window as any).__game;
      if (g.player.mode === 'car') g.player.exitVehicle();
      g.teleport(start[0], start[1], start[2]);
      g.advance(0.5);
      let [reached, minY, maxY] = [0, Infinity, -Infinity];
      const heights: number[] = [];
      for (const [tx, tz] of pts) {
        for (let i = 0; i < 400; i++) {
          const w = g.state().player.walker;
          const [dx, dz] = [tx - w.x, tz - w.z];
          if (Math.hypot(dx, dz) < 0.8) {
            reached++;
            heights.push(+w.y.toFixed(2));
            break;
          }
          g.setCamera({ compassDeg: (Math.atan2(dx, -dz) * 180) / Math.PI });
          g.setInput({ forward: 1, right: 0, run: false });
          g.advance(0.1);
          const s = g.state().player.walker;
          minY = Math.min(minY, s.y);
          maxY = Math.max(maxY, s.y);
        }
      }
      g.setInput(null);
      const w = g.state().player.walker;
      return { reached, legs: pts.length, minY: +minY.toFixed(2), maxY: +maxY.toFixed(2), heights, end: [+w.x.toFixed(1), +w.z.toFixed(1), +w.y.toFixed(2)], ground: +w.ground.toFixed(2) };
    },
    { start, pts },
  );
}

test('bridges: Hildener Straße is open, the flyover and the ramps carry the car, the underpass the walker', async ({ page }) => {
  test.setTimeout(400_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  const bridges = await page.evaluate(() => (window as any).__game.world.stats.bridgeTriangles as number);
  test.skip(!bridges, 'this world was baked without bridges');
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
  });

  // ---- Hildener Straße eastwards: under the flyover (x 640-720), the loop ramp (735) and the railway (750-830)
  const east = await drive(page, [640, -867, 78], [[674, -860], [706, -858], [719, -859], [729, -860], [739, -861], [759, -859], [813, -855], [885, -853]]);
  console.log(`bridges, Hildener Straße east: ${JSON.stringify(east)}`);
  expect(east.reached, JSON.stringify(east)).toBe(east.legs);
  expect(east.recoveries).toBe(0);
  expect(east.minUp).toBeGreaterThan(0.9);
  expect(east.maxY, 'stays on the sunk road (43.7 m at the start, 40.3 m under the railway), below the decks at 45 m and more').toBeLessThan(44.2);
  expect(east.minY).toBeLessThan(40.6);
  expect(east.slowest, 'nothing stops the car on the way').toBeGreaterThan(3);

  // ---- and westwards on the other carriageway
  const west = await drive(page, [941, -862.4, 277], [[921, -865], [877, -863], [846, -864], [816, -865], [745, -868], [723, -869], [707, -871], [688, -873], [674, -875], [647, -880], [633, -883], [614, -886]]);
  console.log(`bridges, Hildener Straße west: ${JSON.stringify(west)}`);
  expect(west.reached, JSON.stringify(west)).toBe(west.legs);
  expect(west.recoveries).toBe(0);
  expect(west.minUp).toBeGreaterThan(0.9);
  expect(west.maxY).toBeLessThan(44.5);
  expect(west.slowest).toBeGreaterThan(3);

  // ---- over the flyover, north-east carriageway, towards the edge of the area
  const over = await drive(page, [752, -799, 319], [[721, -834], [712, -845], [682, -885], [667, -908], [657, -928], [641, -961]]);
  console.log(`bridges, flyover: ${JSON.stringify(over)}`);
  expect(over.reached, JSON.stringify(over)).toBe(over.legs);
  expect(over.recoveries).toBe(0);
  expect(over.minUp).toBeGreaterThan(0.9);
  expect(over.end[2], 'on the deck at about 49.7 m, the forecourt lies at 39.6 m').toBeGreaterThan(49);
  expect(over.end[2] - over.ground, 'the ground lies far below the deck').toBeGreaterThan(7);

  // ---- "set upright" (R) on the deck brings the car back onto the deck, not onto the forecourt below
  const upright = await page.evaluate(() => {
    const g = (window as any).__game;
    g.setInput({ forward: 0, right: 0 });
    g.advance(1.5);
    g.press('recover');
    g.advance(1.5);
    const car = g.state().player.car;
    g.setInput(null);
    return { y: car.y as number, up: car.up as number };
  });
  expect(upright.y, 'set upright on the deck').toBeGreaterThan(49);
  // and a placement that names its height (cheats, traffic) lands on the deck as well
  const placed = await page.evaluate(() => {
    const g = (window as any).__game;
    g.placeCar(667, -908, 215, 50);
    g.advance(1);
    const onDeck = g.state().player.car.y as number;
    g.placeCar(667, -908, 215);
    g.advance(1);
    return { onDeck, below: g.state().player.car.y as number };
  });
  expect(placed.onDeck, 'placed at deck height').toBeGreaterThan(49);
  expect(placed.below, 'placed without a height: on the ground below, as before').toBeLessThan(42);

  // ---- up the ramp from Hildener Straße and down again on Münchener Straße
  const up = await drive(page, [606, -860, 90], [[633.4, -859.1], [656.4, -851.4], [671.9, -839.7], [693.4, -817.2], [714, -795], [742, -767], [770, -739]]);
  console.log(`bridges, ramp from Hildener Straße: ${JSON.stringify(up)}`);
  expect(up.reached, JSON.stringify(up)).toBe(up.legs);
  expect(up.recoveries).toBe(0);
  expect(up.minUp).toBeGreaterThan(0.9);
  expect(up.maxY, 'the top of the ramp is at 47 m').toBeGreaterThan(46.5);

  // ---- down the loop ramp to the station forecourt
  const down = await drive(page, [762.3, -805.9, 335], [[725.3, -886.9], [714.5, -909.2], [704.6, -925.8], [687, -948], [661, -967], [637, -969], [618, -957], [610, -941]], 9);
  console.log(`bridges, loop ramp down: ${JSON.stringify(down)}`);
  expect(down.reached, JSON.stringify(down)).toBe(down.legs);
  expect(down.recoveries).toBe(0);
  expect(down.minUp).toBeGreaterThan(0.9);
  expect(down.maxY).toBeGreaterThan(46);
  expect(down.end[2] - down.ground, 'arrives on the ground').toBeLessThan(1.2);

  // ---- on foot: down the western stairs, through the underpass below the loop road, up the eastern stairs
  const under = await walk(page, [616.5, -967, 110], [[619.6, -968.2], [625, -970.3], [632.9, -973.5], [638.9, -976.2], [641.5, -977.4]]);
  console.log(`bridges, underpass on foot: ${JSON.stringify(under)}`);
  expect(under.reached, JSON.stringify(under)).toBe(under.legs);
  expect(under.maxY - under.minY, 'the floor of the underpass lies well below the forecourt').toBeGreaterThan(1.5);

  expect(problems).toEqual([]);
});
