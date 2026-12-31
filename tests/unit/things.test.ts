// What stands in a tile, worked out from it and its neighbours: the same as from the whole world.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { InventedFurniture, StreetEdges, TileData } from '../../src/core/types';
import { handOver, planBarriers, withoutLoneGates, type BarrierFile } from '../../src/world/barriers/plan';
import { neighbourhood } from '../../src/world/dressing/tile-plan';
import { placeFurniture } from '../../src/world/furniture';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import type { NearFiles } from '../../src/world/tiles/near';
import { makeThings, type ThingsFrom } from '../../src/world/tiles/things';
import type { VegetationManifest } from '../../src/world/vegetation/pick-tree';
import { plantWorld } from '../../src/world/vegetation/plant';
import { loadWorld, worldDir } from './helpers';

const world = loadWorld();
const m = world.manifest;
const file = (p: string): ArrayBuffer | null => {
  const path = join(worldDir(), p);
  if (!existsSync(path)) return null;
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(p: string): T | null => {
  const b = file(p);
  return b && (JSON.parse(new TextDecoder().decode(b)) as T);
};
const vegetation = JSON.parse(readFileSync(join(import.meta.dirname, '../../public/vegetation/manifest.json'), 'utf8')) as VegetationManifest;
const from: ThingsFrom[] = m.tiles.map((t) => {
  const near: NearFiles = {
    trees: parseTrees(file(`tiles/${t.id}/trees.bin`) ?? new ArrayBuffer(4), t.x0, t.z0),
    shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`) ?? new ArrayBuffer(4), t.x0, t.z0),
    invented: json<InventedFurniture>(`tiles/${t.id}/furniture.json`)?.points ?? [],
    fences: json<BarrierFile>(`barriers/${t.id}.json`),
    kerbs: json<StreetEdges>(`roads/${t.id}/edges.json`)?.kerbs ?? [],
    classes: null, whole: true,
    heights: world.tiles.find((o) => o.id === t.id)!, walls: null, road: null, ways: null,
  };
  return { id: t.id, x0: t.x0, z0: t.z0, species: t.treeSpecies ?? [], data: json<TileData>(`tiles/${t.id}/data.json`), near };
});
// some class at every point, so that a wrong one would be noticed
const classAt = (x: number, z: number): number => Math.abs(Math.floor(x / 30) + Math.floor(z / 30)) % 9;
const text = (list: readonly unknown[]): string[] => list.map((o) => JSON.stringify(o)).sort();

describe('things of a tile', () => {
  it.each([['with', true], ['without', false]])('%s the street kit are those of the whole world', (_, kit) => {
    const layers = from.map((t) => {
      const l = {
        id: t.id, species: t.species, roads: t.data?.roads ?? [], buildings: t.data?.buildings ?? [], areas: t.data?.areas ?? [], water: t.data?.water ?? [], barriers: t.data?.barriers ?? [],
        points: (t.data?.points ?? []).filter((p) => !p.modelled), trees: t.near!.trees, shrubs: t.near!.shrubs, invented: t.near!.invented,
      };
      return t.near!.fences ? handOver(l, t.near!.fences) : l;
    });
    const plants = plantWorld(layers, vegetation, world.field.groundAt, classAt);
    const street = placeFurniture(kit ? layers.map((l) => ({ ...l, points: l.points.filter((p) => p.kind === 'boulder'), invented: [], barriers: [] })) : layers, world.standAt, kit ? [] : from.flatMap((t) => t.near!.kerbs));
    const made = from.map((t) => ({ id: t.id, ...makeThings(t.id, neighbourhood(from, t, m.tileSize), { size: m.tileSize, vegetation, kit, groundAt: world.field.groundAt, standAt: world.standAt, classAt }) }));
    expect(text(made.flatMap((t) => t.plants))).toEqual(text(plants.placements));
    expect(text(made.flatMap((t) => t.props))).toEqual(text(street.instances));
    for (const t of made) {
      const fences = from.find((o) => o.id === t.id)!.near!.fences;
      const f = fences && planBarriers(withoutLoneGates(fences, plants.tiles.find((o) => o.id === t.id)!.guessed), world.standAt);
      const [p, s] = [plants.tiles, street.tiles].map((l) => l.find((o) => o.id === t.id)!);
      expect(t.keepOut).toEqual(plants.tiles.find((o) => o.id === t.id)!.keepOut);
      expect(t.posts).toEqual([...p!.posts, ...s!.posts, ...(f?.posts ?? [])]);
      expect(t.boxes).toEqual([...p!.boxes, ...s!.boxes, ...(f?.boxes ?? [])]);
      expect(t.whole).toBe(true);
    }
  });
});
