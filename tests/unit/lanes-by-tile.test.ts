// Lanes and cycle ways that come and go with their tiles are, once all are there, those of the whole world.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TileData } from '../../src/core/types';
import { CycleWays } from '../../src/cyclists/ways';
import { Lanes, type Edge, type EdgeNet } from '../../src/traffic/lanes';
import { RoadNetwork } from '../../src/world/roads';
import { loadWorld, rng, worldDir } from './helpers';

const { manifest: m } = loadWorld();
const tiles = m.tiles.map((t) => ({ id: t.id, roads: (JSON.parse(readFileSync(join(worldDir(), 'tiles', t.id, 'data.json'), 'utf8')) as TileData).roads }));
const net = new RoadNetwork(tiles.flatMap((t) => t.roads));
net.divide(tiles);
const name = (e: Edge): string => [e.ax, e.az, e.bx, e.bz, e.road.id].join();
const shape = (n: EdgeNet): string[] => n.edges.map((e) => `${name(e)} ${e.right.toFixed(2)} -> ${e.next.map(name).sort().join(' | ')}`).sort();
// something in the way here and there, always the same
const clear = (ax: number, az: number, bx: number, bz: number): boolean => Math.abs(Math.round(ax + bx) * 7 + Math.round(az + bz) * 13) % 29 > 1;

describe('edges by tile', () => {
  it('every piece of road belongs to one tile', () => {
    expect(tiles.reduce((n, t) => n + net.segmentsOf(t.id).length, 0)).toBe(net.segments.length);
  });
  it.each([
    ['lanes', (some?: typeof net.segments): EdgeNet => new Lanes(net, m.bounds, clear, undefined, some)],
    ['cycle ways', (some?: typeof net.segments): EdgeNet => new CycleWays(net, m.bounds, clear, [], undefined, some)],
  ])('%s', (_, make) => {
    const whole = shape(make());
    const some = make([]);
    expect(some.edges.length).toBe(0);
    const random = rng(3);
    const there = new Set<string>();
    for (let k = 0; k < 12 * tiles.length; k++) {
      const t = tiles[Math.floor(random() * tiles.length)]!;
      if (there.delete(t.id)) some.drop(t.id);
      else {
        there.add(t.id);
        some.grow(t.id, net.segmentsOf(t.id));
      }
      const all = new Set(some.edges);
      for (const e of some.edges) expect(e.next.every((n) => all.has(n)), 'leads to an edge that is gone').toBe(true);
    }
    for (const t of tiles) if (!there.has(t.id)) some.grow(t.id, net.segmentsOf(t.id));
    expect(shape(some)).toEqual(whole);
    for (const t of tiles) some.drop(t.id);
    expect([some.edges.length, some.blocked.length]).toEqual([0, 0]);
  });
});
