// What is kept of the whole city while far tiles are not read: worked out block by block, it is the
// same as from the whole world at once, and routes on it are the same as on the solid shapes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TileData } from '../../src/core/types';
import { FAR_VERSION, Far, near, packFar, packHouses, readMaps, sheltersOf, slimMap, unpackHouses, surveyWorld, type FarSource, type FarTile } from '../../src/world/far';
import { cutOutlines } from '../../src/world/dressing/plan';
import { RoadNetwork, makeBlocked } from '../../src/world/roads';
import { Obstacles } from '../../src/world/routing/obstacles';
import { loadWorld, rng, worldDir } from './helpers';

const world = loadWorld();
const { manifest: m, field } = world;
const sources = new Map(
  world.tiles.map((t): [string, FarSource] => [t.id, {
    id: t.id, x0: t.x0, z0: t.z0, heights: t, data: JSON.parse(readFileSync(join(worldDir(), 'tiles', t.id, 'data.json'), 'utf8')) as TileData,
    walls: t.buildingVertices && t.buildingIndices ? { vertices: t.buildingVertices, indices: t.buildingIndices } : null,
  }]),
);
const all = async (block: number): Promise<Map<string, FarTile>> => {
  const out = new Map<string, FarTile>();
  for await (const t of surveyWorld(m.tiles, m.tileSize, (id) => Promise.resolve(sources.get(id)!), block)) out.set(t.id, t);
  return out;
};
const data = m.tiles.map((t) => sources.get(t.id)!.data!);
const roads = data.flatMap((t) => t.roads);

describe('the survey of the whole city', () => {
  it('keeps squares that were added by hand beside those that come with a tile, also where no tile is', () => {
    const packed = new Obstacles();
    packed.line(10, 10, 20, 10);
    const o = new Obstacles();
    o.line(30, 30, 40, 30);
    o.line(-5, 0, -5, 20);
    o.addTile(0, 0, 500, packed.pack(0, 0, 500));
    expect([o.at(15, 10), o.at(35, 30), o.at(-5, 10), o.at(15, 12)]).toEqual([1, 1, 1, 0]);
    o.removeTile(0, 0, 500);
    expect([o.at(15, 10), o.at(35, 30)]).toEqual([0, 1]);
  });

  it('comes out the same tile by tile and all at once', async () => {
    const [one, whole] = [await all(1), await all(1000)];
    expect(one.size).toBe(m.tiles.length);
    for (const [id, t] of whole) {
      const o = one.get(id)!;
      expect(o.facts, id).toEqual(t.facts);
      expect(Buffer.compare(o.ways, t.ways), `ways of ${id}`).toBe(0);
      expect(o.coarse).toEqual(t.coarse);
    }
  }, 600_000);

  it('gives the routes that the solid shapes give, and nearly their ground', async () => {
    const live = new RoadNetwork(roads, makeBlocked(data));
    const shelters = sheltersOf([...sources.values()]);
    live.readStructures([...sources.values()].flatMap((t) => (t.walls ? [{ vertices: t.walls.vertices, indices: cutOutlines(t.walls.vertices, t.walls.indices, near(shelters, t, m.tileSize)) }] : [])), field.groundAt);
    const tiles = [...(await all(4)).values()];
    const { 'facts.json': facts, 'heights.bin': heights } = packFar(tiles);
    const files: Record<string, unknown> = { 'facts.json': JSON.parse(facts), 'heights.bin': heights.buffer };
    const far = (await Far.read('w', { ...m, far: { path: 'far', version: FAR_VERSION, tiles: tiles.map((t) => t.id), bytes: 0 } }, async (url) => ({ json: async () => files[url.slice(6)], arrayBuffer: async () => files[url.slice(6)] }) as unknown as Response))!;
    const blocked = makeBlocked([]);
    for (const t of tiles) blocked.obstacles!.addTile(sources.get(t.id)!.x0, sources.get(t.id)!.z0, m.tileSize, t.ways);
    const net = new RoadNetwork(roads, blocked);
    net.applyFacts(m.tiles.flatMap((t) => far.factsOf(t.id, sources.get(t.id)!.data!.roads)), field.groundAt);
    for (const n of [live, net]) n.addSolids({ boxes: [], posts: [], bounds: m.bounds });
    const random = rng(7);
    const { x0, x1, z0, z1 } = m.bounds;
    const place = (): { x: number; z: number } => ({ x: x0 + random() * (x1 - x0), z: z0 + random() * (z1 - z0) });
    const off: number[] = [];
    for (let i = 0; i < 60; i++) {
      const [a, b] = [place(), place()];
      for (const use of ['car', 'walk', 'bicycle'] as const) {
        const [p, q] = [live, net].map((n) => n.route(a, b, { for: use }));
        expect(q!.length).toBeCloseTo(p!.length, 3);
        expect(q!.points.length).toBe(p!.points.length);
      }
      const [g, h] = [field.groundAt(a.x, a.z), far.groundAt(a.x, a.z)];
      if (g !== null) off.push(Math.abs(g - h!));
    }
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(0.2);
  }, 600_000);

  it('reads the maps of many tiles the same, wherever the houses stand in the file', () => {
    const slim = m.tiles.map((t) => [t.id, slimMap(sources.get(t.id)!.data!)] as const);
    const orders: ((d: TileData) => object)[] = [
      (d) => d, // as the build writes it
      ({ buildings, ...rest }) => ({ buildings, ...rest }),
      ({ buildings, roads, ...rest }) => ({ roads, buildings, ...rest, names: [{ name: 'Süd "Allee"', x: 1, z: 2 }] }),
      ({ buildings, ...rest }) => ({ ...rest, buildings: [], names: [] }),
      (d) => ({ ...d, buildings: [] }),
      ({ buildings, ...rest }) => rest,
    ];
    const square = { x0: 0, x1: 500, z0: 0, z1: 500 };
    for (const order of orders) {
      const file = Object.fromEntries(slim.map(([id, d]) => [id, order(d)]));
      const read = readMaps(new TextEncoder().encode(JSON.stringify(file)).buffer as ArrayBuffer, () => square);
      expect([...read.keys()]).toEqual(Object.keys(file));
      for (const [id, d] of read) expect({ ...d }).toEqual({ ...file[id], square });
    }
  });

  it('keeps houses packed without losing anything, and as text what cannot be packed', () => {
    for (const t of m.tiles) {
      const { buildings } = slimMap(sources.get(t.id)!.data!);
      const packed = packHouses(buildings, t);
      expect(packed).not.toBeNull();
      expect(unpackHouses(packed!)).toEqual(buildings);
    }
    expect(unpackHouses(packHouses([], { x0: 0, z0: 0 })!)).toEqual([]);
    const house = { id: 'a', fn: 'b', h: 1, ring: [1, 2, 3, 4, 5, 6] };
    expect(packHouses([{ ...house, ring: [1.23, 2, 3, 4, 5, 6] }], { x0: 0, z0: 0 })).toBeNull();
    expect(packHouses([{ ...house, ring: [9000, 2, 3, 4, 5, 6] }], { x0: 0, z0: 0 })).toBeNull();
    // read twice: from the text, then packed
    const file = new TextEncoder().encode(JSON.stringify({ a: { roads: [], buildings: [house] } })).buffer as ArrayBuffer;
    const read = readMaps(file, () => ({ x0: 0, x1: 500, z0: 0, z1: 500 })).get('a')!;
    expect(read.buildings).toEqual([house]);
    expect(read.buildings).toEqual([house]);
  });
});
