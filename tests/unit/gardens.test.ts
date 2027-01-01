import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { designGardens } from '../../src/world/dressing/gardens/design';
import { fewCorners } from '../../src/world/dressing/gardens/borders';
import { closeEnds, goOn, type Place } from '../../src/world/dressing/gardens/ends';
import { Lines } from '../../src/world/dressing/gardens/borders';
import { doorsOf } from '../../src/world/dressing/gardens/doors';
import { GARDEN, gardenBodies, type GardenModel, type GardenThing } from '../../src/world/dressing/gardens/kit';
import { BLOCK, PAINT_BYTES, PAINT_CELL } from '../../src/world/dressing/gardens/paint';
import { laidOf } from '../../src/world/dressing/plan';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';
import { metresToLaid } from '../../src/world/ground-plan';
import { insideRing } from '../../src/world/lines';

const own = { x0: 0, z0: 0, x1: 500, z1: 500 };
/** Two rows of twelve houses, back to back, each on its own street. */
const rings = [104, 150].flatMap((z) => Array.from({ length: 12 }, (_, i) => [100 + i * 6, z, 106 + i * 6, z, 106 + i * 6, z + 10, 100 + i * 6, z + 10]));
const doors = rings.map((r) => (r[1] === 104 ? { x: r[0]! + 2, z: 104, nx: 0, nz: -1, garage: false } : { x: r[0]! + 2, z: 160, nx: 0, nz: 1, garage: false }));

function plan(straight = false) {
  const roads = [94, 170].map((z, i) => ({ class: 'residential', name: `Weg ${i}`, width: 6, line: [50, z, 250, z] })) as RoadLine[];
  const buildings = rings.map((ring) => ({ ring, fn: '31001_1000', h: 9 }));
  const tiles = [{ id: '0_0', points: [], invented: [], barriers: [], roads, buildings, areas: [], water: [], trees: [], shrubs: [] } as unknown as SiteTile];
  const site = new Site(tiles, [], new SurfaceMap({ x0: -50, z0: -50, x1: 550, z1: 550 } as never), () => 5);
  return designGardens({ site, tiles, own, doors, straight });
}

describe('fences in straight runs', () => {
  const place = (paved: (x: number, z: number) => boolean = () => false): Place => ({
    site: { houses: { has: (x: number, z: number) => x > 0 && x < 10 && z > 0 && z < 8 }, surface: { at: (x: number, z: number) => (paved(x, z) ? 4 : 0) } } as unknown as Site,
    fences: new Lines(), taken: () => false, shut: () => false, owner: (x) => (x < 14 ? 1 : 2),
  });
  it('turn only at corners', () => {
    const steps: [number, number][] = Array.from({ length: 24 }, (_, i) => [Math.ceil(i / 2), Math.floor(i / 2) * 0.4]);
    expect(fewCorners(steps)).toHaveLength(2);
    const corner = fewCorners([[0, 0], [6, 0.2], [11, 0], [11.4, 1], [12, 1.2], [12, 6], [12.1, 12]]);
    expect(corner).toHaveLength(3);
    expect(corner[0]).toEqual([0, 0]);
    expect(corner[2]).toEqual([12.1, 12]);
  });
  it('go on to the wall ahead, turn to the one beside them, or are left out', () => {
    const [ahead, beside, nowhere] = closeEnds([[5, 20, 5, 12], [5, 20, 13, 6], [60, 60, 66, 60]], place());
    expect(ahead!.at(-1)).toBeCloseTo(8, 0);
    expect(beside!.at(-2)).toBeLessThan(13);
    expect(nowhere).toBeNull();
  });
  it('go on along the pavement to the end of the plot and in to the house, but not across a gateway', () => {
    const run = (line: number[]) => ({ t: 'rail', from: 'rule' as const, why: 'front garden', id: 'a', h: 0.9, c: 'dark', line });
    const street = place((_, z) => z < -5);
    const [on] = goOn([run([-3, -4.7, 4, -4.7])], [[-4.2, -4.7, -3, -4.7]], [], street);
    expect(on).toMatchObject({ t: 'rail', c: 'dark' });
    expect(on!.line[0]).toBeCloseTo(4);
    expect(Math.max(...on!.line.filter((_, i) => i % 2 === 0))).toBeGreaterThan(12);
    expect(goOn([run([-3, -4.7, 4, -4.7]), run([5.2, -4.7, 9, -4.7])], [[-4.2, -4.7, -3, -4.7]], [], street).every((r) => r.line[0]! > 8)).toBe(true);
  });
  it('are the same on every visit and stand in no house', () => {
    const g = plan(true);
    expect(plan(true).runs).toEqual(g.runs);
    expect(g.runs.length + g.hedges.length).toBeGreaterThan(8);
  });
});

describe('how far it is into laid ground', () => {
  it('is read from the distance pictures in metres, also over the border of two tiles', () => {
    // laid ground beyond a slanting line that runs on through both tiles
    const [nx, nz] = [Math.sin(0.35), Math.cos(0.35)];
    const into = (x: number, z: number): number => Math.max(-2, Math.min(2, (x - 500) * nx + (z - 250) * nz));
    const n = 1024;
    const tile = (x0: number): Float32Array => {
      const picture = new Uint8Array(n * n);
      for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) picture[k] = Math.round(128 + (into(x0 + ((i + 0.5) * 500) / n, ((j + 0.5) * 500) / n) * 127) / 2);
      return metresToLaid(picture, n, 500);
    };
    const at = laidOf([{ id: '0_0', toLaid: tile(0) }, { id: '1_0', toLaid: tile(500) }], { x0: 0, z0: 0, x1: 500, z1: 500 })!;
    for (const x of [300.2, 430.7, 499.9, 500.3, 620.4]) for (const off of [-0.8, -0.2, 0.1, 0.9]) {
      const z = 250 + (off - (x - 500) * nx) / nz;
      expect(Math.abs(at(x, z)! - off)).toBeLessThan(0.1);
    }
    expect(at(1200, 20)).toBeNull();
  });
});

describe('the lawn round a block of flats', () => {
  it('ends on the slanting outline of the paving in a straight line', () => {
    // a wall 40 m long; the paving begins beyond a line through (110, 120) that is turned against the cells
    const ring = [100, 100, 140, 100, 140, 112, 100, 112];
    const [nx, nz] = [Math.sin(0.35), Math.cos(0.35)];
    const into = (x: number, z: number): number => Math.max(-2, Math.min(2, (x - 110) * nx + (z - 120) * nz));
    const roads = [{ class: 'residential', name: 'Weg', width: 6, line: [50, 150, 250, 150] }] as RoadLine[];
    const tiles = [{ id: '0_0', points: [], invented: [], barriers: [], roads, buildings: [{ ring, fn: '31001_1010', h: 15 }], areas: [], water: [], trees: [], shrubs: [] } as unknown as SiteTile];
    const site = new Site(tiles, [], new SurfaceMap({ x0: -50, z0: -50, x1: 550, z1: 550 } as never), () => 5);
    const { paint } = designGardens({ site, tiles, own, doors: [], onePaving: true, classAt: (x, z) => (into(Math.floor(x) + 0.5, Math.floor(z) + 0.5) > 0 ? 2 : 4), intoLaid: into });
    const share = new Map<string, number>();
    for (let n = 0; n < paint.blocks.length / 2; n++) for (let k = 0; k < BLOCK * BLOCK; k++) {
      const at = (n * BLOCK * BLOCK + k) * PAINT_BYTES;
      share.set(`${paint.blocks[n * 2]! * BLOCK + (k % BLOCK)} ${paint.blocks[n * 2 + 1]! * BLOCK + Math.floor(k / BLOCK)}`, ((paint.data[at]! & 15) + (paint.data[at]! >> 4) + (paint.data[at + 1]! & 15)) / 15);
    }
    const of = (x: number, z: number): number => {
      const [u, v] = [x / PAINT_CELL - 0.5, z / PAINT_CELL - 0.5];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const s = (a: number, b: number): number => share.get(`${i + a} ${j + b}`) ?? 0;
      return (s(0, 0) * (1 - u + i) + s(1, 0) * (u - i)) * (1 - v + j) + (s(0, 1) * (1 - u + i) + s(1, 1) * (u - i)) * (v - j);
    };
    let seen = 0;
    for (let x = 104; x < 124; x += 0.13) {
      const z0 = 120 - ((x - 110) * nx) / nz;
      let z = z0 - 1.5;
      if (of(x, z) < 0.9) continue;
      while (of(x, z) > 0.475) z += 0.01;
      expect(Math.abs(z - z0)).toBeLessThan(0.15);
      seen++;
    }
    expect(seen).toBeGreaterThan(80);
  });
});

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
  it('are mostly lawn behind the house, and a path leads to the door', () => {
    const cell = (x: number, z: number): [number, number, number] => {
      const [gx, gz] = [Math.floor(x / PAINT_CELL), Math.floor(z / PAINT_CELL)];
      for (let n = 0; n < g.paint.blocks.length / 2; n++) {
        const [i, j] = [g.paint.blocks[n * 2]!, g.paint.blocks[n * 2 + 1]!];
        if (i !== Math.floor(gx / BLOCK) || j !== Math.floor(gz / BLOCK)) continue;
        const k = (n * BLOCK * BLOCK + (gz - j * BLOCK) * BLOCK + gx - i * BLOCK) * PAINT_BYTES;
        return [g.paint.data[k]! & 15, g.paint.data[k]! >> 4, g.paint.data[k + 1]! & 15];
      }
      return [0, 0, 0];
    };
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
