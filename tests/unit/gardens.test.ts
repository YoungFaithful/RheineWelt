import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { designGardens } from '../../src/world/dressing/gardens/design';
import { binsOf, doorsOf } from '../../src/world/dressing/gardens/doors';
import { GARDEN, gardenBodies, type GardenModel, type GardenThing } from '../../src/world/dressing/gardens/kit';
import { BLOCK, PAINT_BYTES, PAINT_CELL } from '../../src/world/dressing/gardens/paint';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';
import { insideRing } from '../../src/world/lines';

const own = { x0: 0, z0: 0, x1: 500, z1: 500 };
/** Two rows of twelve houses, back to back, each on its own street. */
const rings = [104, 150].flatMap((z) => Array.from({ length: 12 }, (_, i) => [100 + i * 6, z, 106 + i * 6, z, 106 + i * 6, z + 10, 100 + i * 6, z + 10]));
const doors = rings.map((r) => (r[1] === 104 ? { x: r[0]! + 2, z: 104, nx: 0, nz: -1, garage: false } : { x: r[0]! + 2, z: 160, nx: 0, nz: 1, garage: false }));

function plan(bins: { x: number; z: number }[] = []) {
  const roads = [94, 170].map((z, i) => ({ class: 'residential', name: `Weg ${i}`, width: 6, line: [50, z, 250, z] })) as RoadLine[];
  const buildings = rings.map((ring) => ({ ring, fn: '31001_1000', h: 9 }));
  const tiles = [{ id: '0_0', points: [], invented: [], barriers: [], roads, buildings, areas: [], water: [], trees: [], shrubs: [] } as unknown as SiteTile];
  const site = new Site(tiles, [], new SurfaceMap({ x0: -50, z0: -50, x1: 550, z1: 550 } as never), () => 5);
  return designGardens({ site, tiles, own, doors, bins });
}

/** Lawn, bed and paving of the cell at a place, 0 … 15. */
const cellOf = (g: ReturnType<typeof plan>) => (x: number, z: number): [number, number, number] => {
  const [gx, gz] = [Math.floor(x / PAINT_CELL), Math.floor(z / PAINT_CELL)];
  for (let n = 0; n < g.paint.blocks.length / 2; n++) {
    const [i, j] = [g.paint.blocks[n * 2]!, g.paint.blocks[n * 2 + 1]!];
    if (i !== Math.floor(gx / BLOCK) || j !== Math.floor(gz / BLOCK)) continue;
    const k = (n * BLOCK * BLOCK + (gz - j * BLOCK) * BLOCK + gx - i * BLOCK) * PAINT_BYTES;
    return [g.paint.data[k]! & 15, g.paint.data[k]! >> 4, g.paint.data[k + 1]! & 15];
  }
  return [0, 0, 0];
};

describe('gardens', () => {
  const g = plan();
  it('come out the same on every visit', () => {
    const again = plan();
    expect(again.things).toEqual(g.things);
    expect(again.runs).toEqual(g.runs);
    expect(again.beds.at).toEqual(g.beds.at);
    expect(again.paint).toEqual(g.paint);
  });
  it('have a plot per house, with lawn, beds and things', () => {
    expect(g.stats.plots.row).toBe(24);
    expect(g.things.length).toBeGreaterThan(20);
    expect(g.beds.at.length / 4).toBeGreaterThan(50);
    expect(g.runs.length + g.hedges.length).toBeGreaterThan(8);
  });
  it('put nothing into a house, on a street or before a door', () => {
    const spots = [...g.things.filter((o) => o.model !== 'garden-dish'), ...g.plants, ...Array.from({ length: g.beds.at.length / 4 }, (_, i) => ({ x: g.beds.at[i * 4]!, z: g.beds.at[i * 4 + 2]! }))];
    for (const { x, z } of spots) {
      expect(rings.some((r) => insideRing(x, z, r)), `in a house at ${x} ${z}`).toBe(false);
      for (const s of [94, 170]) expect(Math.abs(z - s), `on the street at ${x} ${z}`).toBeGreaterThan(3);
      for (const d of doors) expect(Math.hypot(x - d.x - d.nx * 0.5, z - d.z - d.nz * 0.5), `before a door at ${x} ${z}`).toBeGreaterThan(0.45);
    }
  });
  it('run no fence through a house', () => {
    for (const { line } of [...g.runs, ...g.hedges]) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        for (let t = 0.1; t < 1; t += 0.1) {
          const [x, z] = [line[i]! + (line[i + 2]! - line[i]!) * t, line[i + 1]! + (line[i + 3]! - line[i + 1]!) * t];
          expect(rings.some((r) => insideRing(x, z, r) && x > r[0]! + 0.5 && x < r[2]! - 0.5 && z > r[1]! + 0.5 && z < r[5]! - 0.5), `${x} ${z}`).toBe(false);
        }
      }
    }
  });
  it('stand bins on paving that leads to the door, without a bed', () => {
    // two bins at the front wall of every house of the first street
    const bins = doors.filter((d) => d.nz < 0).flatMap((d) => [{ x: d.x + 1.7, z: 103.6 }, { x: d.x + 2.4, z: 103.6 }]);
    const with2 = plan(bins);
    const cell = cellOf(with2);
    for (const b of bins) {
      expect(cell(b.x, b.z)[2], `paved at ${b.x}`).toBeGreaterThan(7);
      for (let i = 0; i < with2.beds.at.length; i += 4) expect(Math.hypot(with2.beds.at[i]! - b.x, with2.beds.at[i + 2]! - b.z), `plant at ${b.x}`).toBeGreaterThan(0.4);
    }
    expect(cell(doors[0]!.x + 1, 103.6)[2]).toBeGreaterThan(7);
  });
  it('know the bins from the parts of the houses', () => {
    const v = new DataView(new ArrayBuffer(32));
    v.setFloat32(0, 10, true);
    v.setFloat32(8, 20, true);
    v.setUint8(14, 32);
    expect(binsOf(v.buffer, [{ id: 32, name: 'bin' }])).toEqual([{ x: 10, z: expect.closeTo(20.4, 5) }]);
  });
  it('are mostly lawn behind the house, and a path leads to the door', () => {
    const cell = cellOf(g);
    let [lawn, all] = [0, 0];
    for (let x = 101; x < 171; x += 0.5) for (let z = 115; z < 149; z += 0.5) {
      all++;
      if (cell(x, z)[0] > 7) lawn++;
    }
    expect(lawn / all).toBeGreaterThan(0.5);
    for (const d of doors) expect(cell(d.x + d.nx * 0.8, d.z + d.nz * 0.8)[2], `path at ${d.x} ${d.z}`).toBeGreaterThan(5);
  });
  it('make solid what a car can hit, and nothing else', () => {
    const solid = new Set(gardenBodies(g.things).map((b) => b.id));
    for (const o of g.things) expect(solid.has(o.id)).toBe((GARDEN[o.model as GardenModel] as GardenThing).body !== 'none');
    expect(new Set(g.things.map((o) => o.id)).size).toBe(g.things.length);
  });
  it('know the doors from the parts of the houses', () => {
    const v = new DataView(new ArrayBuffer(64));
    v.setFloat32(0, 10, true);
    v.setFloat32(8, 20, true);
    v.setInt16(12, 15708, true); // a quarter turn
    v.setUint8(14, 8);
    v.setUint8(32 + 14, 3); // a window
    const [d, ...more] = doorsOf(v.buffer, [{ id: 8, name: 'door1' }, { id: 3, name: 'win1' }]);
    expect(more).toEqual([]);
    expect([d!.x, d!.z, d!.garage]).toEqual([10, 20, false]);
    expect(d!.nx).toBeCloseTo(1, 3);
    expect(d!.nz).toBeCloseTo(0, 3);
  });
});
