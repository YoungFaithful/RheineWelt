import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { useRealNames } from '../../src/core/names';
import { canWrite } from '../../src/world/dressing/graffiti-look';
import { CLUB_COLOURS, words } from '../../src/world/dressing/graffiti-words';
import { CELLS, CLUB, SHEET, SLOGANS, placeGraffiti } from '../../src/world/dressing/place-graffiti';
import { shelterOutlines } from '../../src/world/dressing/place-kit';
import { quarterOf } from '../../src/world/dressing/quarter';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';

const own = { x0: 0, z0: -50, x1: 200, z1: 50 };
/** An abutment 60 m long and 3 m high at z = 10, looking south at the street. */
const wall = [20, 5, 10, 80, 5, 10, 80, 8, 10, 20, 5, 10, 80, 8, 10, 20, 8, 10];
function spray(name: string, quiet: { x: number; z: number }[] = [], shift = 0) {
  const road = { class: 'residential', name, width: 6, line: [0, 14, 200, 14] } as RoadLine;
  const tiles = [{ id: 'a', points: [], invented: [], barriers: [], roads: [road], buildings: [], areas: [], water: [], trees: [], shrubs: [] } as unknown as SiteTile];
  const site = new Site(tiles, [], new SurfaceMap({ x0: -50, z0: -50, x1: 250, z1: 50 } as never), () => 5);
  return placeGraffiti(site, tiles, [], { models: {} } as never, quarterOf(site, tiles), own, [Float32Array.from(wall, (v, i) => (i % 3 ? v : v + shift))], quiet);
}

describe('graffiti', () => {
  it('stays on the wall and does not cover itself', () => {
    const list = spray('Am Bahndamm');
    expect(list.length).toBeGreaterThan(5);
    expect(spray('Am Bahndamm')).toEqual(list);
    const paint = list.filter((g) => !g.id.endsWith('grey'));
    for (const g of paint) {
      expect(CELLS[g.cell]).toBeDefined();
      expect(g.x - g.w / 2 >= 19.9 && g.x + g.w / 2 <= 80.1, `${g.x} ${g.w}`).toBe(true);
      expect(g.y - g.h / 2 >= 5 && g.y + g.h / 2 <= 8).toBe(true);
      expect(Math.cos(g.r)).toBeGreaterThan(0.99);
      for (const o of paint) if (o !== g) expect(Math.abs(o.x - g.x)).toBeGreaterThanOrEqual((o.w + g.w) / 2 - 1e-6);
    }
  });
  it('is not found on show streets or at landmarks', () => {
    expect(spray('Königsallee')).toEqual([]);
    expect(spray('Am Bahndamm', [{ x: 50, z: 10 }])).toEqual([]);
  });
  it('carries the club in its colours and slogans to be read', () => {
    const list = Array.from({ length: 30 }, (_, i) => spray('Am Bahndamm', [], i * 3.7)).flat();
    const club = list.filter((g) => g.cell >= CLUB && g.cell < SLOGANS);
    const slogans = list.filter((g) => g.cell >= SLOGANS);
    expect(club.length / list.length).toBeGreaterThan(0.08);
    expect(club.length / list.length).toBeLessThan(0.3);
    expect(slogans.length).toBeGreaterThan(3);
    for (const g of club) expect(CLUB_COLOURS).toContain(g.a);
    // under a bridge most of it is large enough to be read from the road, and slogans have not faded away
    expect(list.filter((g) => g.w > 1.5).length / list.length).toBeGreaterThan(0.6);
    expect(Math.max(...slogans.map((g) => g.worn))).toBeLessThan(0.4);
    // never stretched
    for (const g of [...club, ...slogans]) expect(g.w / g.h).toBeCloseTo(CELLS[g.cell]![2] / CELLS[g.cell]![3], 5);
  });
  it('has room for every cell, a letter for every word, and real names only when asked', () => {
    for (const [i, [x, y, w, h]] of CELLS.entries()) {
      expect(x + w <= SHEET[0] && y + h <= SHEET[1]).toBe(true);
      for (const [X, Y, W, H] of CELLS.slice(i + 1)) expect(x < X + W && X < x + w && y < Y + H && Y < y + h).toBe(false);
    }
    const all = (): string[] => Object.values(words()).flat();
    useRealNames(false);
    const plain = all();
    useRealNames(true);
    const real = all();
    useRealNames(false);
    for (const w of [...plain, ...real]) expect(canWrite(w), w).toBe(true);
    expect(plain.join()).not.toMatch(/F95|FORTUNA|NPD/);
    expect(real.join()).toMatch(/F95.*NPD/);
  });
});

describe('canopies of the land survey at a stop', () => {
  const canopy = (x: number, length = 4.1, wide = 1.4) => ({ fn: '51009_1610', ring: [x, 0, x + length, 0, x + length, wide, x, wide] });
  const shelter = (id: string, x: number, type = 'public_transport') => ({ id, kind: 'shelter', x, z: 0.7, type }) as never;
  it('are the shelters of the map, also when those are drawn some metres on', () => {
    const [old, near, port] = [canopy(0), canopy(7), canopy(-12, 5.5, 5)];
    // two mapped, two measured, one of them 21 m away; a carport between them stays
    const got = shelterOutlines([{ points: [shelter('far', 23), shelter('near', 10)], buildings: [old, near, port] }]);
    expect(got.get('near')).toBe(near.ring);
    expect(got.get('far')).toBe(old.ring);
    expect(shelterOutlines([{ points: [shelter('hut', 20, 'picnic_shelter')], buildings: [old] }]).size).toBe(0);
  });
});
