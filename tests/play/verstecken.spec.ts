// One star in the running free-roam game: a bump somebody hears, a drive into a yard behind the
// houses with the game's own controls, waiting there out of sight, and the star is gone. The rules
// themselves are in tests/unit/blaulicht*.test.ts.
import { expect, test } from '@playwright/test';

const PICTURES = 'docs/screenshots/blaulicht';
/* eslint-disable @typescript-eslint/no-explicit-any */
const START = { x: 454, z: -760 };
/** Behind the houses: no point of a street within 60 m sees a car here (measured with the game’s own sight). */
const YARD = { x: 583.3, z: -571.8 };

test('one star: into a yard, out of sight, wait, star gone', async ({ page }) => {
  test.setTimeout(400_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto('/?start=schloss&on=street&off=traffic');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  const got = await page.evaluate(([at, yard]) => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
    g.game.police.test.calm();
    const r = g.nearestRoad(at.x, at.z, { for: 'car' });
    // nose towards the yard
    const next = g.route(r, yard, { for: 'car' }).points.find((p: any) => Math.hypot(p.x - r.x, p.z - r.z) > 5);
    g.player.placeCar(r.x, r.z, Math.atan2(-(next.x - r.x), -(next.z - r.z)));
    g.player.enterVehicle(true);
    g.advance(0.5);
    g.events.emit('deed.done', { deed: 'blech' });
    for (let t = 0; t < 30 && g.state().game.blaulicht.phase !== 'unterwegs'; t += 0.25) g.advance(0.25);
    const b = g.state().game.blaulicht;
    return { phase: b.phase, stage: b.stage, search: b.search };
  }, [START, YARD] as const);
  expect([got.phase, got.stage]).toEqual(['unterwegs', 1]);
  await expect(page.locator('#pursuit')).toHaveAttribute('data-stage', '1');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${PICTURES}/ein-stern-hinweis.jpg`, type: 'jpeg', quality: 82 });

  const drive = await page.evaluate((yard) => {
    const g = (window as any).__game;
    const from = g.player.getPosition();
    const way = [...g.route(from, yard, { for: 'car' }).points, yard];
    let i = 1;
    let stuck = 0;
    const trace: string[] = [];
    for (let t = 0; t < 90; t += 0.1) {
      const p = g.player.getPosition();
      while (i < way.length - 1 && Math.hypot(way[i].x - p.x, way[i].z - p.z) < 6) i++;
      const left = Math.hypot(yard.x - p.x, yard.z - p.z);
      const v = g.player.getSpeed();
      if (left < 5 && i === way.length - 1) {
        g.setInput({ forward: v > 1 ? -1 : 0, right: 0 });
        g.advance(0.1);
        if (v <= 1) return g.setInput(null), { seconds: t, left };
        continue;
      }
      const h = g.player.getHeading();
      const want = Math.atan2(-(way[i].x - p.x), -(way[i].z - p.z));
      const err = Math.atan2(Math.sin(want - h), Math.cos(want - h));
      const limit = left < 25 || Math.abs(err) > 0.3 ? 4 : 9;
      stuck = v < 0.5 ? stuck + 0.1 : stuck > 2 ? stuck + 0.1 : 0;
      if (stuck > 4) stuck = 0;
      const back = stuck > 2; // against a kerb or a hedge
      if (Math.round(t * 10) % 50 === 0) trace.push(`${t.toFixed(0)}s ${p.x.toFixed(0)},${p.z.toFixed(0)} v ${v.toFixed(1)} err ${err.toFixed(2)} to ${i}/${way.length}`);
      g.setInput({ forward: back ? -1 : v > limit ? (v > limit + 2 ? -1 : 0) : 1, right: Math.max(-1, Math.min(1, -err * 2.5)) * (back ? -1 : 1) });
      g.advance(0.1);
    }
    g.setInput(null);
    return { trace, seconds: -1, left: Math.hypot(yard.x - g.player.getPosition().x, yard.z - g.player.getPosition().z) };
  }, YARD);
  expect(drive.seconds, JSON.stringify(drive)).toBeGreaterThan(0);

  const wait = await page.evaluate(() => {
    const g = (window as any).__game;
    const log: string[] = [];
    let near = Infinity;
    const p = g.player.getPosition();
    for (let t = 0; t < 20; t += 0.25) {
      const b = g.state().game.blaulicht;
      for (const u of b.units) near = Math.min(near, Math.hypot(u.x - p.x, u.z - p.z));
      if (t % 10 === 0) log.push(`${t}s ${b.phase} left=${b.searchLeft?.toFixed(0)} at ${b.search?.x.toFixed(0)},${b.search?.z.toFixed(0)} units ${b.units.map((u: any) => `${u.kind} ${u.x.toFixed(0)},${u.z.toFixed(0)}`).join(' ')}`);
            g.advance(0.25);
    }
    return { near, log };
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${PICTURES}/ein-stern-hinterhof.jpg`, type: 'jpeg', quality: 82 });
  const rest = await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.player.getPosition();
    let near = Infinity;
    let most = 0;
    for (let t = 0; t < 200; t += 0.25) {
      const b = g.state().game.blaulicht;
      for (const u of b.units) near = Math.min(near, Math.hypot(u.x - p.x, u.z - p.z));
      most = Math.max(most, b.stage);
      if (b.phase === 'ruhe') return { seconds: t, near, most };
      g.advance(0.25);
    }
    return { seconds: -1, near, most };
  });
  console.log(JSON.stringify({ got, drive, wait, rest }, null, 1));
  expect(rest.seconds).toBeGreaterThan(0);
  expect(rest.most, 'never more than one star').toBe(1);
  await expect(page.locator('#pursuit')).toHaveAttribute('data-stage', '0');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${PICTURES}/ein-stern-weg.jpg`, type: 'jpeg', quality: 82 });
  expect(problems).toEqual([]);
});
