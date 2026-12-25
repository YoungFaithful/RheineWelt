// The simple shapes of street furniture (street kit off): no signal and no lamp stands on a carriageway.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { InventedFurniture, RoadLine, TileData } from '../../src/core/types';
import { eachRoadTriangle } from '../../src/world/dressing/surface-map';
import { placeFurniture, type FurnitureTile } from '../../src/world/furniture';
import { insideRing } from '../../src/world/lines';
import { loadWorld, worldDir } from './helpers';

const road = (id: string, cls: string, width: number, line: number[]): RoadLine => ({ id, class: cls, width, line });
const posts = (roads: RoadLine[], x: number, z: number) => {
  const tile: FurnitureTile = { id: 't', points: [{ id: 's', kind: 'traffic_signal', x, z }], invented: [], barriers: [], roads, buildings: [] };
  return placeFurniture([tile], () => 0).instances;
};

describe('posts beside the road', () => {
  it('leaves a slip road of a trunk road', () => {
    const [p] = posts([road('a', 'trunk_link', 7.5, [0, -50, 0, 50])], 0, 0);
    expect(Math.abs(p!.x)).toBeGreaterThan(3.75);
  });
  it('at a junction stays clear of every street, not only of the nearest', () => {
    const roads = [road('a', 'service', 3.5, [0, -50, 0, 50]), road('b', 'residential', 7, [-50, 0, 50, 0])];
    const [p] = posts(roads, 0, 0);
    expect(Math.abs(p!.x)).toBeGreaterThan(1.75);
    expect(Math.abs(p!.z)).toBeGreaterThan(3.5);
    expect(Math.hypot(p!.x, p!.z)).toBeLessThan(8);
  });
  it('leaves a post alone that already stands beside the road', () => {
    expect(posts([road('a', 'residential', 6, [0, -50, 0, 50])], 4, 0)[0]).toMatchObject({ x: 4, z: 0 });
  });
});

const world = loadWorld();
describe.skipIf(!world.edges.kerbs.length)('on the real tiles', () => {
  const dir = worldDir();
  const file = (p: string): ArrayBuffer => {
    const b = readFileSync(join(dir, p));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  };
  const json = <T>(p: string): T => JSON.parse(new TextDecoder().decode(file(p))) as T;
  it('no signal and no lamp stands in a lane', () => {
    const lanes = new Map<string, number[][]>();
    const tiles = world.manifest.tiles.map((t) => {
      if (existsSync(join(dir, `roads/${t.id}/roads.glb`))) {
        eachRoadTriangle(file(`roads/${t.id}/roads.glb`), (kind, v) => {
          if (!/^road_/.test(kind)) return;
          const [ax, az, bx, bz, cx, cz] = v as unknown as [number, number, number, number, number, number];
          for (let i = Math.floor(Math.min(ax, bx, cx) / 4); i <= Math.floor(Math.max(ax, bx, cx) / 4); i++) {
            for (let j = Math.floor(Math.min(az, bz, cz) / 4); j <= Math.floor(Math.max(az, bz, cz) / 4); j++) lanes.set(`${i}_${j}`, [...(lanes.get(`${i}_${j}`) ?? []), [ax, az, bx, bz, cx, cz]]);
          }
        });
      }
      const d = json<TileData>(`tiles/${t.id}/data.json`);
      return { id: t.id, points: d.points ?? [], invented: json<InventedFurniture>(`tiles/${t.id}/furniture.json`).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [] };
    });
    const { instances, stats } = placeFurniture(tiles, world.standAt, world.edges.kerbs);
    const inLane = instances.filter((o) => /^(traffic-signal|lamp-)/.test(o.model) && lanes.get(`${Math.floor(o.x / 4)}_${Math.floor(o.z / 4)}`)?.some((t) => insideRing(o.x, o.z, t)));
    expect(inLane.map((o) => `${o.model} at ${o.x.toFixed(1)}, ${o.z.toFixed(1)}`)).toEqual([]);
    expect(stats.notDrawn['no place beside the road'] ?? 0).toBeLessThanOrEqual(2);
  });
});
