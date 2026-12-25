// The school, the Orangerie and the station as models in the game: they are
// loaded, stand where the houses of the state model stood, and the walker gets where he
// should: from the street to the main door, down both outside stairs to the cellar doors, and
// along the main wing, down its steps and over the yard. Places come from the school's own manifest.
import { expect, test } from '@playwright/test';

test('landmarks: school, Orangerie and station are in; the school is walkable', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  const names = await page.evaluate(() => ((window as any).__game.world.landmarks as { entry: { name: string } }[]).map((l) => l.entry.name));
  test.skip(!names.includes('annette'), 'this world has no school model');
  expect(names).toEqual(expect.arrayContaining(['schloss', 'orangerie', 'annette', 'bahnhof']));
  await page.evaluate(() => (window as any).__game.start(true));
  await page.waitForFunction(() => (window as any).__game.world.landmarks.every((l: { detailed: boolean }) => l.detailed), null, { timeout: 120_000 });

  const out = await page.evaluate(async () => {
    const g = (window as any).__game;
    g.holdTime(true);
    const h = (await (await fetch('world/landmarks/annette/manifest.json')).json()).hooks;
    type P = [number, number, number];
    const xz = (p: P): [number, number] => [p[0], p[2]];
    /** Starts on the floor nearest to the given height and walks straight from point to point. */
    const walk = (start: P, pts: [number, number][]) => {
      g.teleport(start[0], start[2], 0, start[1]);
      g.advance(0.4);
      const from = g.state().player.walker.y as number;
      const heights: number[] = [];
      let reached = 0;
      for (const [tx, tz] of pts) {
        for (let i = 0; i < 400; i++) {
          const w = g.state().player.walker;
          const dx = tx - w.x;
          const dz = tz - w.z;
          if (Math.hypot(dx, dz) < 0.7) {
            reached++;
            heights.push(+w.y.toFixed(2));
            break;
          }
          g.setCamera({ compassDeg: (Math.atan2(dx, -dz) * 180) / Math.PI });
          g.setInput({ forward: 1, right: 0, run: false });
          g.advance(0.1);
        }
      }
      g.setInput(null);
      return { reached, legs: pts.length, from: +from.toFixed(2), heights };
    };
    const street = g.nearestRoad(609, -506, { for: 'car', maxDistance: 40 });
    return {
      street: street && { x: street.x as number, z: street.z as number },
      door: h.mainEntrance.standAt as P,
      cellar: [h.cellarEntrance.floorBehindDoor, h.cellarExit.floorBehindDoor] as number[],
      toDoor: walk([609, 41.5, -508], [[609.3, -530], xz(h.mainEntrance.standAt)]),
      cellarIn: walk(h.cellarEntrance.stairTop, [xz(h.cellarEntrance.standAt)]),
      cellarOut: walk(h.cellarExit.stairTop, [xz(h.cellarExit.standAt)]),
      yard: walk([604.5, 42.62, -651], [[604.5, -598.8], [615.5, -598.8], [636, -579]]),
    };
  });
  console.log(`landmarks, school walks: ${JSON.stringify(out)}`);
  expect(out.street, 'a street lies before the school').not.toBeNull();
  expect(out.toDoor.reached, 'from the street to the main door').toBe(out.toDoor.legs);
  expect(Math.abs(out.toDoor.heights.at(-1)! - out.door[1]), 'on the floor before the door').toBeLessThan(0.15);
  expect(out.cellarIn.reached, 'down the stair to the cellar entrance').toBe(1);
  expect(out.cellarIn.from - out.cellarIn.heights[0]!, 'the stair leads down').toBeGreaterThan(1.4);
  expect(Math.abs(out.cellarIn.heights[0]! - out.cellar[0]!)).toBeLessThan(0.15);
  expect(out.cellarOut.reached, 'down the stair to the cellar exit').toBe(1);
  expect(Math.abs(out.cellarOut.heights[0]! - out.cellar[1]!)).toBeLessThan(0.15);
  expect(out.yard.reached, 'along the wing, down the steps, over the yard').toBe(out.yard.legs);
  expect(Math.abs(out.yard.heights[1]! - 41.44), 'at the foot of the steps').toBeLessThan(0.2);
  expect(errors).toEqual([]);
});
