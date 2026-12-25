// Nothing that lies inside the picture may be left out of it. The fault this guards against:
// the palace's main building vanished whenever its middle point left the picture, because the
// size stored with its meshes was zero (22 December 2026). The check itself is in
// visible-check.js: it compares what the renderer drew with a brute-force look at single points
// of every object, so it does not rely on any stored size.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const CHECK = readFileSync(fileURLToPath(new URL('./visible-check.js', import.meta.url)), 'utf8');
const body = CHECK.slice(CHECK.indexOf('(async (poses)'));

/** x, z of the feet; each is looked at in eight directions. The first is where the fault was seen. */
const PLACES: [number, number][] = [
  [128, -918], // forecourt, east of the entrance steps
  [60, -935],
  [100, -945],
  [150, -930],
  [100, -838], // garden side
  [185, -640], // by the orangery
  [172, -672], // the orangery's court
  [609, -535], // school, court before the main door
  [625, -590], // school yard
  [540, -575], // between the school's western wings
  [640, -962], // station forecourt
  [606, -400], // residential street
  [515, -700], // crossing
  [358, -800], // avenue
];

test('everything inside the picture is drawn, from every side', async ({ page }) => {
  test.setTimeout(300_000);
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => (window as any).__game.start(true));
  // the palace's detailed level arrives a few seconds after the start
  await page.waitForFunction(() => (window as any).__game.world.landmarks.every((l: { detailed: boolean }) => l.detailed), null, { timeout: 120_000 });
  await page.evaluate(() => (window as any).__game.holdTime(true));

  for (const quality of ['medium', 'low'] as const) {
    const poses: unknown[] = [];
    for (const [x, z] of PLACES) for (let deg = 0; deg < 360; deg += 45) poses.push([x, z, deg, 0.1, [x + 6, z - 3, deg]]);
    await page.evaluate((q) => (window as any).__game.setQuality(q), quality);
    const result = (await page.evaluate(`(${body.trim()})(${JSON.stringify(poses)})`)) as { poses: number; checked: number; inView: number; faults: string[] };
    console.log(`visible, ${quality}: ${result.poses} views, ${result.inView} objects in view, ${result.faults.length} left out`);
    expect(result.inView, 'the check sees objects at all').toBeGreaterThan(1000);
    expect(result.faults, `objects inside the picture that were not drawn (${quality})`).toEqual([]);
  }

  // and the check itself must still be able to fail: with the sizes at zero, as the files gave them
  await page.evaluate(() => (window as any).__game.world.landmarks[0].group.traverse((o: any) => o.isMesh && (o.geometry.boundingSphere.radius = 0)));
  const broken = (await page.evaluate(`(${body.trim()})(${JSON.stringify([0, 90, 180, 270].map((d) => [128, -918, d, 0.1]))})`)) as { faults: string[] };
  expect(broken.faults.length, 'the check notices a vanishing palace').toBeGreaterThan(3);
});
