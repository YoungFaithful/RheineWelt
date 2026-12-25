// Tiles held along a way that is known beforehand.
import { describe, expect, it } from 'vitest';
import { Course } from '../../src/world/tiles/course';
import { gap, type TileSpot } from '../../src/world/tiles/rules';

const world: TileSpot[] = [];
for (let i = -4; i < 24; i++) for (let j = -4; j < 4; j++) world.push({ id: `${i}_${j}`, x0: i * 500, z0: j * 500 });
const near = (x: number, z: number, m: number): string[] => world.filter((t) => gap(t, x, z, 500) < m).map((t) => t.id);

describe('a course that is held', () => {
  it('has every tile within the margin, all the way, and stays the same', () => {
    const c = new Course([{ x: 100, z: 100 }, { x: 1900, z: 100 }, { x: 1900, z: 900 }], 200, world, 500);
    expect(c.rolls).toBe(false);
    const all = c.held(100, 100);
    for (let x = 100; x <= 1900; x += 10) for (const id of near(x, 100, 190)) expect(all.has(id)).toBe(true);
    for (let z = 100; z <= 900; z += 10) for (const id of near(1900, z, 190)) expect(all.has(id)).toBe(true);
    expect(c.held(1900, 900)).toBe(all);
    expect([...all][0]).toBe('0_0');
  });

  it('is ready with what lies round the start, and loads that first', () => {
    const c = new Course([{ x: 100, z: 100 }, { x: 3600, z: 100 }], 200, world, 500);
    const first = near(100, 100, 400);
    expect([...c.start].sort()).toEqual([...first].sort());
    expect([...c.held(100, 100)].slice(0, first.length).sort()).toEqual([...first].sort());
    expect(c.held(100, 100).has('7_0')).toBe(true); // the far end is held as well, but not waited for
  });

  it('of a long way holds the next tiles, and moves on with the driver', () => {
    const c = new Course([{ x: 0, z: 250 }, { x: 11000, z: 250 }], 200, world, 500, 6);
    expect(c.rolls).toBe(true);
    for (let x = 0; x <= 9000; x += 100) {
      const held = c.held(x, 250);
      expect([...held].filter((id) => !c.start.includes(id)).length).toBeLessThanOrEqual(6);
      for (const id of c.start) expect(held.has(id)).toBe(true); // a round course comes back to it
      for (let on = x; on <= x + 1500; on += 100) for (const id of near(on, 250, 1)) expect(held.has(id)).toBe(true);
    }
  });

  it('goes on in the right direction where the way crosses itself', () => {
    const eight = [{ x: 0, z: 0 }, { x: 3000, z: 0 }, { x: 3000, z: 1500 }, { x: 1500, z: 1500 }, { x: 1500, z: -1500 }, { x: 0, z: -1500 }];
    const c = new Course(eight, 100, world, 500, 6);
    for (let x = 0; x <= 1500; x += 50) c.held(x, 0);
    expect(c.held(1500, 0).has('4_0')).toBe(true); // on towards the first corner, not down the later leg
  });

  it('knows who has left it', () => {
    const c = new Course([{ x: 0, z: 0 }, { x: 1000, z: 0 }], 200, world, 500);
    expect(c.holds(500, 60)).toBe(true);
    expect(c.holds(500, 160)).toBe(false);
  });
});
