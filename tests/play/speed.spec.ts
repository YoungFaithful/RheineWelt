// Flat out in the real world: along the longest straight of the area and over the flyover, and the
// handbrake on the ramp. No straight here is long enough for a car's top speed (that is measured on an
// endless plane in tests/unit/speed.test.ts); here it is about staying on the road and in one piece.
import { expect, test, type Page } from '@playwright/test';

interface Run {
  top: number;
  metres: number;
  minUp: number;
  least: number;
  /** Height above the terrain at the end. */
  endAbove: number;
  recoveries: number;
  minCamera: number;
}

/** Full gas towards a point ahead, steering like somebody who looks far down the road, then brakes to a stop. */
const flatOut = (page: Page, car: string, start: [number, number, number, number?], points: [number, number][]) =>
  page.evaluate(
    ({ car, start, points }) => {
      const g = (window as any).__game;
      const p = g.player;
      p.swapCar(car);
      if (p.mode === 'foot') p.enterVehicle(true);
      g.placeCar(...start);
      g.setInput({ forward: 0, right: 0 });
      g.advance(0.5);
      const settled = p.car.recoveries;
      const out = { top: 0, metres: 0, minUp: 1, least: Infinity, endAbove: 0, recoveries: 0, minCamera: Infinity };
      let last = { ...p.car.position() };
      let next = 0;
      let braking = false;
      for (let i = 0; i < 1500; i++) {
        const at = p.car.position();
        while (next < points.length - 1 && Math.hypot(points[next]![0] - at.x, points[next]![1] - at.z) < 22) next++;
        const [tx, tz] = points[next]!;
        if (next === points.length - 1) braking = true;
        let err = Math.atan2(-(tx - at.x), -(tz - at.z)) - p.car.heading();
        err = Math.atan2(Math.sin(err), Math.cos(err));
        g.setInput({ forward: braking ? -1 : 1, right: braking ? 0 : -Math.max(-1, Math.min(1, err * 4)), handbrake: false });
        for (let n = 0; n < 2; n++) p.fixedUpdate(1 / 60);
        if (i % 6 === 0) {
          g.advance(1 / 60);
          const s = g.state().player;
          if (s.camera.ground !== null) out.minCamera = Math.min(out.minCamera, s.camera.y - s.camera.ground);
          out.least = Math.min(out.least, s.car.y - s.car.ground);
        }
        const now = p.car.position();
        out.metres += Math.hypot(now.x - last.x, now.z - last.z);
        last = { ...now };
        out.top = Math.max(out.top, p.car.forwardSpeed() * 3.6);
        out.minUp = Math.min(out.minUp, p.car.upY());
        if (braking && p.car.forwardSpeed() < 1) break;
      }
      g.setInput(null);
      const end = p.car.position();
      out.endAbove = end.y - g.world.groundAt(end.x, end.z);
      out.recoveries = p.car.recoveries - settled;
      return out as Run;
    },
    { car, start, points },
  );

test('flat out along Koblenzer Straße and over the flyover; the handbrake holds on the ramp', async ({ page }) => {
  test.setTimeout(400_000);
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

  // the least speed each car must reach on these 380 m, by its acceleration on the level
  for (const [car, least] of [['hatch', 100], ['estate', 115], ['sport', 130], ['offroad', 120]] as const) {
    const straight = await flatOut(page, car, STRAIGHT, KOBLENZER);
    console.log(`flat out, Koblenzer Straße, ${car}: ${JSON.stringify(straight, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v))}`);
    expect(straight.top, car).toBeGreaterThan(least);
    expect(straight.recoveries, car).toBe(0);
    expect(straight.minUp, car).toBeGreaterThan(0.9);
    expect(straight.least, car).toBeGreaterThan(0.3);
    expect(straight.minCamera, car).toBeGreaterThan(0.2);

    const over = await flatOut(page, car, [752, -799, 319, 46], [[721, -834], [712, -845], [682, -885], [667, -908], [657, -928], [641, -961]]);
    console.log(`flat out, flyover, ${car}: ${JSON.stringify(over, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v))}`);
    expect(over.top, car).toBeGreaterThan(60);
    expect(over.recoveries, car).toBe(0);
    expect(over.minUp, car).toBeGreaterThan(0.9);
    expect(over.endAbove, 'still on the deck, 10 m above the forecourt').toBeGreaterThan(7);
  }

  // on the ramp from Hildener Straße: handbrake pulled, nothing pressed, and with nobody inside
  const rolled = await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.player;
    p.swapCar('estate');
    if (p.mode === 'foot') p.enterVehicle(true);
    g.placeCar(645, -855.5, 70, 46);
    const out = { pulled: 0, 'nothing pressed': 0, left: 0 };
    const wait = (name: keyof typeof out) => {
      g.advance(1.5);
      const a = { ...p.car.position() };
      g.advance(5);
      const b = p.car.position();
      out[name] = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    };
    g.setInput({ forward: 0, right: 0, handbrake: true });
    wait('pulled');
    g.setInput({ forward: 0, right: 0 });
    wait('nothing pressed');
    p.exitVehicle();
    wait('left');
    const f = p.car.forward();
    return { ...out, slope: Math.abs(f.y), above: p.car.position().y - g.world.groundAt(p.car.position().x, p.car.position().z) };
  });
  console.log(`handbrake on the ramp: ${JSON.stringify(rolled)}`);
  for (const k of ['pulled', 'nothing pressed', 'left'] as const) expect(rolled[k], k).toBeLessThan(0.2);
  expect(rolled.slope, 'it is a slope').toBeGreaterThan(0.03);
});

/** South-west end of the straight, x, z, compass degrees. */
const STRAIGHT: [number, number, number] = [555.1, -23.1, 314];
const KOBLENZER: [number, number][] = [];
for (let d = 40; d <= 420; d += 20) KOBLENZER.push([555.1 - Math.sin(0.797) * d, -23.1 - Math.cos(0.797) * d]);
