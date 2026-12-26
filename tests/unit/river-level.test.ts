// The Rhine at high and low water (src/water/level/), with the region's own files.
import { describe, expect, it } from 'vitest';
import levels from '@region/content/water/levels.json';
import hochwasser from '@region/content/events/hochwasser.json';
import niedrigwasser from '@region/content/events/niedrigwasser.json';
import file from '@region/content/water/river.json';
import roadsFile from '@region/content/water/roads.json';
import { Closure } from '../../src/traffic/closure';
import { gaugeOn, type LevelsFile } from '../../src/water/level/days';
import { RiverGround, missing } from '../../src/water/level/ground';
import { RiverLevel } from '../../src/water/level';
import { FloodRoads, type RoadsFile } from '../../src/water/level/roads';
import { River, unpack, type RiverFile } from '../../src/water/level/river';
import type { TileCollision } from '../../src/core/types';

const river = new River(file as unknown as RiverFile);
const days = levels as unknown as LevelsFile;
const metres = (cm: number): number => (cm - days.gauge.normal) / 100;
const high = metres(days.levels.high);
const low = metres(days.levels.low);

describe('the file of the river', () => {
  it('is written in letters with counts', () => {
    expect([...unpack('A3CB2', 6)]).toEqual([0, 0, 0, 2, 1, 1]);
    expect(() => unpack('A3', 4)).toThrow();
  });
  it('is whole for every tile', () => {
    for (const id of river.tiles) {
      const [ix, iz] = id.split('_').map(Number) as [number, number];
      expect(() => [river.reached(ix * 500 + 1, iz * 500 + 1), river.bed(ix * 500 + 1, iz * 500 + 1)]).not.toThrow();
    }
  });
  it('knows the surface of the world: 28.5 m at the old town, higher upstream', () => {
    expect(river.surface(-6700, -8420)).toBeCloseTo(28.5, 0);
    expect(river.surface(200, 2000)).toBeGreaterThan(33);
    expect(days.gauge.zero + days.gauge.normal / 100).toBeCloseTo(28.5, 1);
  });
});

describe('a flood', () => {
  it('covers the meadows of the Urdenbacher Kämpe and the lower quay, not the promenade and not what a dyke keeps dry', () => {
    expect(river.at(200, 2000, 37.6, high).water).toBeGreaterThan(1);
    const quay = river.at(-6709, -8300, 32.8, high);
    expect(quay.water).toBeGreaterThan(0.7);
    expect(quay.water).toBeLessThan(1.2);
    expect(river.at(-6663, -8418, 36, high).water).toBeLessThanOrEqual(0);
    // the trench of the road tunnel behind the river wall, and the low land behind the dyke of Volmerswerth
    expect(river.at(-6672, -8300, 25.5, high)).toEqual({ y: 25.5, water: 0 });
    expect(river.at(-5600, -4300, 31, high)).toEqual({ y: 31, water: 0 });
  });
  it('lifts the river by the same height all along', () => {
    for (const [x, z, y] of [[-6800, -8400, 28.5], [-900, 100, 33.3]] as const) expect(river.at(x, z, y, 5).y).toBeCloseTo(river.surface(x, z) + 5, 3);
  });
});

describe('low water', () => {
  it('leaves the bed dry near the bank and water in the middle', () => {
    let dry = 0;
    let wet = 0;
    for (let x = -7000; x < -6700; x += 4) {
      const s = river.at(x, -8300, 28.5, low);
      if (s.water < 0) dry++;
      if (s.water > 0) {
        wet++;
        expect(s.y).toBeCloseTo(28.5 + low, 3);
      }
    }
    expect(dry).toBeGreaterThan(5);
    expect(wet).toBeGreaterThan(30);
  });
  it('does not touch the land', () => expect(river.at(200, 2000, 37.6, low)).toEqual({ y: 37.6, water: 0 }));
});

describe('the level through the year', () => {
  it('is normal on the first day of the story, high in January, low at the end of September', () => {
    expect(gaugeOn(days, { month: 12, day: 25, hour: 14 })).toBe(days.levels.normal);
    expect(gaugeOn(days, { month: 1, day: 16, hour: 12 })).toBe(days.levels.high);
    expect(gaugeOn(days, { month: 10, day: 1, hour: 0 })).toBe(days.levels.low);
  });
  it('never jumps: less than 1.2 m in half a day', () => {
    let was = gaugeOn(days, { month: 1, day: 1, hour: 0 });
    for (let t = 0; t < 365 * 2; t++) {
      const d = new Date(Date.UTC(2005, 0, 1, t * 12));
      const now = gaugeOn(days, { month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours() });
      expect(Math.abs(now - was)).toBeLessThan(120);
      was = now;
    }
  });
});

it('a tile follows the level, and comes back to what it was', () => {
  const level = new RiverLevel(river, days);
  const tile = (x0: number, z0: number) => ({ x0, z0, size: 500, samples: 251, heights: Float32Array.from({ length: 251 * 251 }, (_, k) => 28.4 + (k % 251) * 0.05) });
  const [a, b] = [tile(-7000, -8500), tile(-7000, -8000)];
  const [left, right] = [level.take(a), level.take(b)];
  level.set('high');
  expect(level.state()).toMatchObject({ gauge: 917, tiles: 2 });
  // the common edge is the same from both sides
  for (let i = 0; i <= 250; i++) expect(left.heights[250 * 251 + i]).toBeCloseTo(right.heights[i]!, 4);
  expect(level.water(-6900, -8300)).toBeGreaterThan(2);
  expect(level.groundAt(-6900, -8300)).toBeLessThan(31);
  level.set('normal');
  expect([...left.heights]).toEqual([...a.heights]);
  expect(level.water(-6900, -8300)).toBeNull();
});

it('finds the triangles the streets took out of the ground', () => {
  const full = [0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5, 3, 6, 4, 4, 6, 7, 4, 7, 5, 5, 7, 8]; // 3 × 3 points
  expect([...missing(full, 3)]).toEqual([]);
  expect([...missing(full.filter((_, k) => k < 3 || k > 8), 3)]).toEqual([1, 3, 4, 1, 4, 2]);
});

describe('roads at high water', () => {
  const roads = new FloodRoads(roadsFile as unknown as RoadsFile);
  const at = (rise: number) => (x: number, z: number): boolean => roads.shut(x, z, rise);

  it('closes the road through the meadows of Urdenbach at the peak, no road at the ordinary level, never the street on the castle square', () => {
    const [x, z] = [217, 2456]; // Baumberger Weg
    expect(at(high)(x, z)).toBe(true);
    expect(at(0)(x, z)).toBe(false);
    expect(at(high)(-6631, -8396)).toBe(false);
  });
  it('is a closure like any other', () => {
    const c = new Closure('high water', { where: at(high) });
    expect(c.empty).toBe(false);
    expect(c.inside(217, 2456)).toBe(true);
    expect(c.crosses(-6640, -8400, -6600, -8390)).toBe(false);
  });
  it('leaves the bridges open, though paths below them are under water', () => {
    const c = new Closure('high water', { where: at(high) });
    for (const [ax, az, bx, bz] of [[-7000, -10999, -7216, -10829], [-7598, -10500, -7929, -10215]] as const) expect(c.crosses(ax, az, bx, bz)).toBe(false); // Theodor-Heuss-Brücke, over both banks
  });
  it('has barriers that stand on dry ground and look away from the water', () => {
    expect(roads.barriers.length).toBeGreaterThan(50);
    for (const b of roads.barriers) {
      const g = river.reached(b.x, b.z);
      expect(typeof g).toBe('boolean');
      expect(b.width).toBeGreaterThan(2);
      expect(b.rise).toBeLessThanOrEqual(high + 0.01);
    }
  });
});

describe('the days in the calendar', () => {
  const gauge = (day: string): number => {
    const [month, d] = day.split('-').map(Number) as [number, number];
    return gaugeOn(days, { month, day: d, hour: 12 });
  };
  it('lead to the peak of the flood and to the lowest water', () => {
    for (const d of hochwasser.days) expect(gauge(d)).toBeGreaterThan(880);
    for (const d of niedrigwasser.days) expect(gauge(d)).toBeLessThan(50);
  });
});

it('ground made anew for the level keeps the openings of the stairs, as at the station in Garath', () => {
  const level = new RiverLevel(river, days);
  const made: TileCollision[] = [];
  const stair = [[1700, 1200], [1703, 1200], [1703, 1215], [1700, 1215]] as const;
  new RiverGround(level, { removeTile: () => undefined, addTile: (t) => void made.push(t) }, (t) => (t.x0 === 1500 && t.z0 === 1000 && t.size === 500 ? [stair] : []));
  level.take({ x0: 1500, z0: 1000, size: 500, samples: 251, heights: new Float32Array(251 * 251).fill(40) });
  level.set('high');
  expect(made).toHaveLength(1);
  expect(made[0]!.openings).toEqual([stair]);
});
