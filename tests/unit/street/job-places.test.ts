// Where the jobs begin and lead to, on the roads of the whole town: nobody is sent into a house, or to where no road goes.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TileData } from '../../../src/core/types';
import { DEALERS, GARAGE, TUNER } from '../../../src/game/street/catalogue';
import { HEISTS, HOMES, YARDS } from '../../../src/game/street/flucht/places';
import { atStreet, kerb } from '../../../src/game/street/jobs/addresses';
import { HOSPITALS, KITCHENS, RANKS, DESTINATIONS, type Spot } from '../../../src/game/street/jobs/places';
import { LANDMARKS } from '../../../src/game/street/jobs/trips';
import { COURSES } from '../../../src/game/street/races/courses';
import { insideRing } from '../../../src/world/lines';
import { makeBlocked, RoadNetwork } from '../../../src/world/roads';

const TILES = join(import.meta.dirname, '../../../public/world-full/tiles');
const SIZE = 500;
type At = Pick<Spot, 'id' | 'x' | 'z' | 'street' | 'gate' | 'cut'>;

describe('the places in the list', () => {
  it('Gerresheim: before the main entrance, not in the middle of the building', () => {
    const h = HOSPITALS.find((p) => p.name === 'Krankenhaus Gerresheim')!;
    const at = atStreet({ roadSpots: () => [] }, h);
    expect(Math.hypot(at.x - h.x, at.z - h.z)).toBeGreaterThan(60);
  });
  it('a street comes before a service way of the same name, which may lead through the house', () => {
    const road = (z: number, cls: string) => ({ x: 0, z, heading: 0, class: cls, name: 'Hauptstraße', width: 5, distance: z });
    expect(atStreet({ roadSpots: () => [road(5, 'service'), road(20, 'residential')] } as never, { x: 0, z: 0, street: 'Hauptstraße' })).toEqual({ x: 0, z: 19 });
  });
});

const there = existsSync(join(TILES, '-2_-21', 'data.json')) && existsSync(join(TILES, '0_0', 'data.json'));
describe.skipIf(!there)('on the roads of the town (needs public/world-full: pnpm world:get --full)', () => {
  const ids = there ? readdirSync(TILES).filter((id) => existsSync(join(TILES, id, 'data.json'))) : [];
  const tiles = ids.map((id) => JSON.parse(readFileSync(join(TILES, id, 'data.json'), 'utf8')) as TileData);
  const net = new RoadNetwork(tiles.flatMap((t) => t.roads), makeBlocked(tiles));
  const houses = new Map(ids.map((id, i) => [id, tiles[i]!.buildings.map((b) => b.ring)]));
  const square = (x: number, z: number): string => `${Math.floor(x / SIZE)}_${Math.floor(z / SIZE)}`;
  // a house belongs to one square and may reach into the next
  const inHouse = (x: number, z: number): boolean => [-60, 0, 60].some((dx) => [-60, 0, 60].some((dz) => (houses.get(square(x + dx, z + dz)) ?? []).some((r) => insideRing(x, z, r))));
  /** Those the game shows: with ground, and a road near (jobs/index.ts, `sitesOf`). */
  const shown = <T extends At>(list: readonly T[]): T[] => list.filter((p) => houses.has(square(p.x, p.z)) && net.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 90 }));
  const TOWN = { x: -4900, z: -7560 }; // the main station

  /** What is wrong with a place, or null. */
  function fault(p: At): string | null {
    const at = atStreet(net, p);
    if (inHouse(at.x, at.z)) return `${p.id}: in a house`;
    const road = net.nearestRoad(at.x, at.z, { for: 'car', maxDistance: 20 });
    if (!road || road.distance > road.width / 2 + 2) return `${p.id}: beside no road`;
    const way = net.route(TOWN, at, { for: 'car' });
    const last = way.points[way.points.length - 1]!;
    const short = Math.hypot(last.x - at.x, last.z - at.z);
    return short > 15 ? `${p.id}: the way by car ends ${short.toFixed()} m before it` : null;
  }
  const faults = (list: readonly At[]): string[] => shown(list).flatMap((p) => fault(p) ?? []);

  it.each<[string, readonly At[], number]>([
    ['hospitals', HOSPITALS, 6],
    ['kitchens', KITCHENS.filter((k) => !k.cut), 240],
    ['taxi ranks', RANKS.filter((r) => !r.cut), 120],
    ['getaway', [...HEISTS.flatMap((h) => [{ ...h.start, id: `${h.id} start` }, { ...h.target, id: `${h.id} target` }]), ...[HOMES, YARDS].flatMap((o) => Object.entries(o).map(([id, p]) => ({ ...p, id })))].map(({ street, ...p }) => ({ ...p, ...(street && { street }) })), 13],
    ['garage, dealers, workshop', [GARAGE, ...DEALERS, ...TUNER.spots.map(([x, z]) => ({ id: TUNER.id, x, z }))], 7],
    ['races: start and finish', COURSES.flatMap((c) => [c.via[0]!, c.via[c.via.length - 1]!].map(([x, z], i) => ({ id: `${c.id} ${i ? 'finish' : 'start'}`, x, z, gate: ((r) => (r ? [r.x, r.z] : [x, z]))(net.nearestRoad(x, z, { for: 'car', maxDistance: 40 })) }))), 500],
  ])('%s: on a road, in no house, within reach', (_what, list, least) => {
    expect(shown(list).length).toBeGreaterThanOrEqual(least);
    expect(faults(list)).toEqual([]);
  });

  it("the player's garage is a real one, and its vehicles come out on the drive between its door and the street", () => {
    const real = tiles.flatMap((t) => t.buildings).find((b) => insideRing(GARAGE.x, GARAGE.z, b.ring));
    expect(real?.fn).toBe('31001_2460');
    const { x, z, heading } = GARAGE.drive;
    // a car's length before and behind, nothing stands there, and it looks away from the garage
    for (let s = -2.6; s <= 2.6; s += 0.4) for (const t of [-1, 0, 1]) expect(inHouse(x - Math.sin(heading) * s + Math.cos(heading) * t, z - Math.cos(heading) * s - Math.sin(heading) * t)).toBe(false);
    expect(-Math.sin(heading) * (x - GARAGE.x) - Math.cos(heading) * (z - GARAGE.z)).toBeGreaterThan(3);
    const road = net.nearestRoad(x, z, { for: 'car', maxDistance: 20 })!;
    expect(road.distance).toBeGreaterThan(road.width / 2 + 2.6);
  });

  it('what is left out as cut off really is', () => {
    const cut = [...KITCHENS, ...RANKS].filter((p) => p.cut);
    expect(cut.length).toBeGreaterThan(0);
    for (const p of shown(cut)) expect(fault(p), `${p.id} can be reached now: take "cut" away`).not.toBeNull();
  });

  it('where a taxi is sent is a kerb in the open, or it is not sent there', () => {
    let good = 0;
    for (const p of shown([...DESTINATIONS, ...LANDMARKS])) {
      const s = atStreet(net, p);
      const road = net.nearestRoad(s.x, s.z, { for: 'car', maxDistance: 60 });
      const at = road && kerb(net as never, TOWN, road, p.id);
      if (!at) continue;
      good++;
      expect(inHouse(at.x, at.z), p.id).toBe(false);
    }
    expect(good).toBeGreaterThan(220);
  });

  it('the patients of Gerresheim are brought back to the entrance', () => {
    const at = atStreet(net, HOSPITALS.find((p) => p.name === 'Krankenhaus Gerresheim')!);
    const bay = kerb(net as never, { x: -1500, z: -9800 }, net.nearestRoad(at.x, at.z, { for: 'car', maxDistance: 40 })!, 'bay')!;
    expect(Math.hypot(bay.x - at.x, bay.z - at.z)).toBeLessThan(3);
    expect(inHouse(bay.x, bay.z)).toBe(false);
  });
});
