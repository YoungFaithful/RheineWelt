// Boats: speeds, stopping, turning, banks, the current of a big river and the real ponds.
import { beforeAll, describe, expect, it } from 'vitest';
import { setSwitch } from '../../../src/core/switches';
import type { WaterShape } from '../../../src/core/types';
import { initPhysics } from '../../../src/player/physics';
import type { Boat } from '../../../src/vehicles/boat';
import { Water } from '../../../src/vehicles/water';
import { loadWorld, worldDir } from '../helpers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ground, kmh } from './ground';

beforeAll(initPhysics);
beforeAll(() => setSwitch('current', true));

const rect = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
const lake = { id: 'lake', kind: 'water', rings: [rect(-400, -400, 400, 400)] } as unknown as WaterShape;
/** As wide as the Rhine at Düsseldorf; flows north (−z). */
const RHINE = [{ id: 'r', kind: 'water', water: 'river', rings: [rect(-150, -3000, 150, 3000)] }, { id: 'rl', kind: 'river', width: 300, line: [0, 3000, 0, -3000] }] as unknown as WaterShape[];

describe('boats', () => {
  it.each([['rowboat', 4.5, 8], ['motorboat', 31, 36]] as const)('%s: speed, glides out, turns', (id, least, most) => {
    const g = new Ground([lake]);
    const c = g.make<Boat>(id, 0, 380);
    g.run(c, 25, { throttle: 1 });
    let mean = 0;
    let n = 0;
    g.run(c, 6, { throttle: 1 }, () => void ((mean += kmh(c)), n++));
    mean /= n;
    const z = c.position().z;
    g.run(c, 60, { throttle: 0 }, () => c.speed() < 0.4);
    const glide = z - c.position().z;
    c.placeUpright(0, 0, 0);
    let turned = 0;
    let last = c.heading();
    const secs = g.run(c, 40, { throttle: id === 'rowboat' ? 0 : 1, steer: 1 }, () => {
      const h = c.heading();
      turned += Math.atan2(Math.sin(h - last), Math.cos(h - last));
      last = h;
      return turned > Math.PI;
    });
    console.log(`${id}: ${mean.toFixed(1)} km/h, glides ${glide.toFixed(0)} m, turns round in ${secs.toFixed(1)} s, y ${c.position().y.toFixed(2)}`);
    expect(mean).toBeGreaterThan(least);
    expect(mean).toBeLessThan(most);
    expect(glide).toBeGreaterThan(3);
    expect(turned).toBeGreaterThan(3.1);
    expect(secs).toBeLessThan(12);
    expect(c.upY()).toBeGreaterThan(0.99);
  });

  it('rows by strokes; sprinting is faster', () => {
    const g = new Ground([lake]);
    const c = g.make<Boat>('rowboat', 0, 380);
    g.run(c, 15, { throttle: 1 });
    const calm = kmh(c);
    let dipped = 0;
    g.run(c, 15, { throttle: 1, extra: true }, () => void (dipped += c.oars().dipped ? 1 : 0));
    expect(kmh(c)).toBeGreaterThan(calm);
    expect(dipped).toBeGreaterThan(300);
    expect(dipped).toBeLessThan(600);
  });

  it('never gets onto land, however it is driven at the bank', () => {
    const g = new Ground([lake]);
    const c = g.make<Boat>('motorboat', 300, 0, -Math.PI / 2);
    let out = 0;
    for (const steer of [0, 1, -1, 0.4]) {
      g.run(c, 14, { throttle: 1, steer }, () => {
        const p = c.position();
        if (!g.water.at(p.x, p.z)) out++;
      });
      expect(c.position().x).toBeLessThan(400);
    }
    expect(out).toBe(0);
    expect(c.recoveries).toBe(0);
  });

  it('the Rhine carries it along at about 1.5 m/s, less at the bank; a pond does not', () => {
    const g = new Ground(RHINE);
    const c = g.make<Boat>('rowboat', 0, 0, 0);
    g.run(c, 20, { throttle: 0 });
    expect(c.speed()).toBeGreaterThan(1.2);
    expect(c.speed()).toBeLessThan(1.6);
    expect(c.position().z).toBeLessThan(-15);
    expect(Math.hypot(...Object.values(g.water.current(140, 0)))).toBeLessThan(1);
    // rowing against it: slowly upstream, or hardly at all
    c.placeUpright(0, 0, Math.PI);
    const z = c.position().z;
    g.run(c, 30, { throttle: 1, extra: true });
    console.log(`upstream in 30 s: ${(c.position().z - z).toFixed(1)} m`);
    expect(c.position().z - z).toBeGreaterThan(3);
    expect(new Water([lake]).current(0, 0)).toEqual({ x: 0, z: 0 });
  });

  it('stays moored when nobody is in it, also in the current', () => {
    const g = new Ground(RHINE);
    const c = g.make<Boat>('rowboat', 20, 0);
    const { x, z } = c.position();
    g.run(c, 20, null);
    expect(Math.hypot(c.position().x - x, c.position().z - z)).toBeLessThan(0.5);
  });

  it('the real long pond is one water across the tiles, and a boat put near it floats on it', () => {
    const w = new Water(loadWorld().manifest.tiles.flatMap((t) => (JSON.parse(readFileSync(join(worldDir(), 'tiles', t.id, 'data.json'), 'utf8')) as { water: WaterShape[] }).water));
    let seam = 0;
    for (let x = 60; x < 120; x += 1) if (w.at(x, -499) && w.at(x, -501)) seam = Math.max(seam, w.bank(x, -500)!.distance);
    console.log(`at the tile border the bank is ${seam.toFixed(1)} m away`);
    expect(seam).toBeGreaterThan(4);
    const open = w.nearestOpen(60, -600, 2)!;
    expect(w.at(open.x, open.z)).toBe(true);
    expect(w.bank(open.x, open.z)!.distance).toBeGreaterThan(1.9);
  });
});
