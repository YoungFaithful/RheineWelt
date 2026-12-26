// Ships on the Rhine (switch `ships`): they sail, and are solid for the player's boat and for a swimmer, and nobody comes to harm.
import { expect, test } from '@playwright/test';
import { loaded } from './_driver';

test('ships: under way, solid for a boat, a swimmer is taken aside', async ({ page }) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/?on=ships,fullWorld,swimming');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    const p = g.ships.way.at(28300, -40);
    g.teleport(p.x, p.z, 0);
  });
  await loaded(page);
  const out = await page.evaluate(() => {
    const g = (window as any).__game;
    const { way } = g.ships;
    /** Puts a barge upstream-bound with its bow 25 m below the player and lets it come; where the player is against the hull all along. */
    const meet = (name: string, me: { x: number; z: number }, seconds: number, at: () => { x: number; y: number; z: number }) => {
      const s = way.nearest(me.x, me.z).s as number;
      const p = way.at(s + 80);
      g.ships.put(name, p.x, p.z, -1);
      let [deepest, rise, solid, last] = [-99, 0, false, [0, 0]];
      const y0 = at().y;
      const o0 = g.ships.state().find((q: any) => q.name === name);
      for (let i = 0; i < seconds * 4; i++) {
        g.advance(0.25);
        const o = g.ships.state().find((q: any) => q.name === name);
        const q = at();
        const [dx, dz] = [q.x - o.x, q.z - o.z];
        const across = Math.abs(dx * Math.cos(o.heading) - dz * Math.sin(o.heading));
        const along = Math.abs(-dx * Math.sin(o.heading) - dz * Math.cos(o.heading));
        last = [across, -dx * Math.sin(o.heading) - dz * Math.cos(o.heading)];
        // metres inside the straight part of the hull
        if (along < 35) deepest = Math.max(deepest, 5.7 - across);
        rise = Math.max(rise, Math.abs(q.y - y0));
        solid ||= o.solid;
      }
      const o1 = g.ships.state().find((q: any) => q.name === name);
      return { last, deepest, rise, solid, sailed: Math.hypot(o1.x - o0.x, o1.z - o0.z) / seconds };
    };
    const lane = way.at(28300, way.lane(28300, -1) + 2);
    g.teleport(lane.x, lane.z, 0);
    g.advance(1);
    const swam = g.player.wet.swims as boolean;
    const swimmer = meet('Änne', lane, 60, () => g.state().player.walker);
    const still = g.player.wet.swims as boolean;
    // a motor boat in the way, across the bow
    const b = way.at(27600, way.lane(27600, -1) + 2);
    g.teleport(b.x, b.z, 0);
    g.placeCar(b.x, b.z, 200);
    g.player.enterVehicle(true);
    g.player.swapCar('motorboat', { x: b.x, z: b.z, heading: 1 });
    g.advance(1);
    const kind = g.state().player.car.kind as string;
    const boat = meet('Drei Brüder', b, 60, () => g.player.car.position());
    return { swam, still, swimmer, kind, boat, mode: g.player.mode as string, up: g.state().player.car.up as number, damage: g.player.car.damage ?? null };
  });
  console.log(JSON.stringify(out));
  expect(out.swam && out.still).toBe(true);
  expect(out.kind).toBe('motorboat');
  for (const o of [out.swimmer, out.boat]) {
    expect(o.solid).toBe(true);
    expect(o.sailed).toBeGreaterThan(2);
    expect(o.sailed).toBeLessThan(3);
    // not run over: out of the hull's way in the end, and never inside it
    expect(o.last[0]).toBeGreaterThan(5.5);
    expect(o.deepest).toBeLessThan(0.6);
    expect(o.deepest).toBeGreaterThan(-20);
    expect(o.rise).toBeLessThan(1.5);
  }
  expect(out.mode).toBe('car');
  expect(out.up).toBeGreaterThan(0.7);
  expect(errors).toEqual([]);
});
