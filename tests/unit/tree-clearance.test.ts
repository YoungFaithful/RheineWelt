// No plant blocks a street: what one bumps into (trunks, hedges) against the ground as it is drawn
// (roads.glb, bridges.glb). The rule itself is applied by the bake, tools/bake/tree_clearance.py;
// here the game's own models and collision bodies are checked, for every tile of the world.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TileData } from '../../src/core/types';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import type { VegetationManifest } from '../../src/world/vegetation/pick-tree';
import { plantWorld } from '../../src/world/vegetation/plant';
import { loadWorld, worldDir } from './helpers';

const world = loadWorld();
const { roads, bridges, tiles } = world.manifest;
const bytes = (path: string): ArrayBuffer => {
  const b = readFileSync(join(worldDir(), path));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

type Triangle = [number, number, number, number, number, number];
const CELL = 8;

/** Flat triangles of a street model seen from above, by place. */
class Flat {
  private cells = new Map<string, Triangle[]>();

  add(file: ArrayBuffer, wanted: RegExp): void {
    const v = new DataView(file);
    const length = v.getUint32(12, true);
    const g = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length)));
    const at = (view: { byteOffset?: number }, a: { byteOffset?: number }): number => 28 + length + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    for (const n of g.nodes) {
      if (n.mesh === undefined || !wanted.test(n.extras?.kind ?? '')) continue;
      for (const p of g.meshes[n.mesh].primitives) {
        const [pa, ia] = [g.accessors[p.attributes.POSITION], g.accessors[p.indices]];
        if (pa.componentType !== 5126) throw new Error(`${n.name}: packed positions`);
        const [pv, iv] = [g.bufferViews[pa.bufferView], g.bufferViews[ia.bufferView]];
        const [p0, i0, stride] = [at(pv, pa), at(iv, ia), pv.byteStride ?? 12];
        const index = (i: number): number => (ia.componentType === 5125 ? v.getUint32(i0 + i * 4, true) : v.getUint16(i0 + i * 2, true));
        for (let i = 0; i < ia.count; i += 3) {
          const t = [0, 1, 2].flatMap((k) => [v.getFloat32(p0 + index(i + k) * stride, true), v.getFloat32(p0 + index(i + k) * stride + 8, true)]) as Triangle;
          if (Math.abs((t[2] - t[0]) * (t[5] - t[1]) - (t[3] - t[1]) * (t[4] - t[0])) < 2e-5) continue;
          for (let cx = Math.floor(Math.min(t[0], t[2], t[4]) / CELL); cx <= Math.floor(Math.max(t[0], t[2], t[4]) / CELL); cx++) {
            for (let cz = Math.floor(Math.min(t[1], t[3], t[5]) / CELL); cz <= Math.floor(Math.max(t[1], t[3], t[5]) / CELL); cz++) {
              const key = `${cx}_${cz}`;
              this.cells.set(key, [...(this.cells.get(key) ?? []), t]);
            }
          }
        }
      }
    }
  }

  /** Metres from a point to the nearest triangle, 0 inside; at most `reach`. */
  distance(x: number, z: number, reach = 3): number {
    let best = reach;
    for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++) {
      for (let cz = Math.floor((z - reach) / CELL); cz <= Math.floor((z + reach) / CELL); cz++) {
        for (const t of this.cells.get(`${cx}_${cz}`) ?? []) {
          let [left, right] = [0, 0];
          for (let k = 0; k < 3; k++) {
            const [ax, az, bx, bz] = [t[k * 2]!, t[k * 2 + 1]!, t[(k * 2 + 2) % 6]!, t[(k * 2 + 3) % 6]!];
            const [dx, dz] = [bx - ax, bz - az];
            if (dx * (z - az) - dz * (x - ax) >= 0) left++;
            else right++;
            const f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
            best = Math.min(best, Math.hypot(ax + f * dx - x, az + f * dz - z));
          }
          if (left === 3 || right === 3) return 0;
        }
      }
    }
    return best;
  }
}

const layers = tiles.map((t) => {
  const data = JSON.parse(new TextDecoder().decode(bytes(`tiles/${t.id}/data.json`))) as TileData;
  return {
    id: t.id,
    buildings: data.buildings ?? [],
    roads: data.roads ?? [],
    rails: data.rails ?? [],
    barriers: data.barriers ?? [],
    areas: data.areas ?? [],
    trees: parseTrees(bytes(`tiles/${t.id}/trees.bin`), t.x0, t.z0),
    shrubs: parseShrubs(bytes(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0),
    species: t.treeSpecies ?? [],
  };
});
const models = JSON.parse(readFileSync(join(import.meta.dirname, '../../public/vegetation/manifest.json'), 'utf8')) as VegetationManifest;

describe.skipIf(!roads)('plants keep out of the streets', () => {
  const planted = plantWorld(layers, models, world.field.groundAt, () => 0);
  const lane = new Flat();
  const deck = new Flat();
  for (const id of roads?.tiles ?? []) lane.add(bytes(`${roads!.path}/${id}/roads.glb`), /^(road|gutter)_/);
  for (const t of bridges?.tiles ?? []) {
    const f = `${bridges!.path}/${t.id}/bridges.glb`;
    if (existsSync(join(worldDir(), f))) deck.add(bytes(f), /^(road|gutter|path|pave|ballast)/);
  }
  const place = (p: { x: number; z: number }): string => `${p.x.toFixed(1)}, ${p.z.toFixed(1)}`;

  it('no trunk in or at a carriageway, 0.6 m of air to the bark', () => {
    const wrong = planted.tiles.flatMap((t) => t.posts.filter((p) => lane.distance(p.x, p.z) < p.radius + 0.58).map((p) => `${t.id}: trunk at ${place(p)}, ${(lane.distance(p.x, p.z) - p.radius).toFixed(2)} m`));
    expect(wrong, wrong.join('\n')).toEqual([]);
  });

  it('no trunk on or under a bridge', () => {
    const wrong = planted.tiles.flatMap((t) => t.posts.filter((p) => deck.distance(p.x, p.z) < p.radius + 0.25).map((p) => `${t.id}: trunk at ${place(p)}`));
    expect(wrong, wrong.join('\n')).toEqual([]);
  });

  it('no trunk in the way of a tram', () => {
    const tracks = layers.flatMap((l) => l.rails).filter((r) => (r.class === 'tram' || r.class === 'light_rail') && !r.tunnel);
    const off = (x: number, z: number): number => {
      let best = Infinity;
      for (const { line } of tracks) {
        for (let i = 0; i + 3 < line.length; i += 2) {
          const [ax, az, dx, dz] = [line[i]!, line[i + 1]!, line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!];
          const f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          best = Math.min(best, Math.hypot(ax + f * dx - x, az + f * dz - z));
        }
      }
      return best;
    };
    const wrong = planted.tiles.flatMap((t) => t.posts.filter((p) => off(p.x, p.z) < 1.45 + 0.48 + p.radius).map((p) => `${t.id}: trunk at ${place(p)}`));
    expect(wrong, wrong.join('\n')).toEqual([]);
  });

  it('no leaves lower than 4.2 m over a carriageway', () => {
    let pruned = 0;
    const wrong: string[] = [];
    for (const p of planted.placements) {
      const c = models.species[p.species]!.variants[p.variant]!.camera;
      if (p.species === 'hedge' || p.species.startsWith('shrub')) continue;
      if (p.stem) pruned++;
      const reach = (c.crownRadius ?? 0) * p.scale * (p.spread ?? 1);
      const lowest = p.stem ?? (c.leafFrom ?? 0) * p.scale;
      if (lowest < 4.2 && lane.distance(p.x, p.z, 14) < reach) wrong.push(`${p.species} at ${place(p)}: leaves from ${lowest.toFixed(1)} m`);
    }
    console.log(`${pruned} crowns pruned up over carriageways`);
    expect(wrong, wrong.join('\n')).toEqual([]);
  });

  it('no hedge in a carriageway', () => {
    const wrong = planted.tiles.flatMap((t) =>
      t.boxes
        .filter((b) => {
          const [c, s] = [Math.cos(b.rotation ?? 0), -Math.sin(b.rotation ?? 0)];
          return [-1, -0.5, 0, 0.5, 1].some((u) => [-1, 0, 1].some((v) => lane.distance(b.x + u * b.hx * c - v * b.hz * s, b.z + u * b.hx * s + v * b.hz * c, 1) < 0.02));
        })
        .map((b) => `${t.id}: hedge at ${place(b)}`),
    );
    expect(wrong, wrong.join('\n')).toEqual([]);
  });
});
