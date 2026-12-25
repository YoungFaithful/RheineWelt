// Loads baked tiles from disk for headless tests.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GroundAt, Manifest, StreetEdges, TileCollision } from '../../src/core/types';
import { HeightField, parseBuildingCollision } from '../../src/world/heightgrid';
import { RaisedGround } from '../../src/world/raised';

const here = dirname(fileURLToPath(import.meta.url));
const FULL = join(here, '../../public/world');
const FIXTURE = join(here, '../fixtures/world');

/** The full baked world if it is linked in, otherwise (or with WORLD=fixture) the committed fixture; WORLD=/folder tests another bake. */
export function worldDir(): string {
  if (process.env.WORLD?.startsWith('/')) return process.env.WORLD;
  if (process.env.WORLD === 'fixture') return FIXTURE;
  return existsSync(join(FULL, 'manifest.json')) ? FULL : FIXTURE;
}

function toArrayBuffer(b: Buffer): ArrayBuffer {
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

export function loadWorld(dir = worldDir()): { manifest: Manifest; tiles: TileCollision[]; field: HeightField; standAt: GroundAt; edges: StreetEdges } {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
  const field = new HeightField();
  const tiles: TileCollision[] = [];
  const raised = new RaisedGround();
  const edges: StreetEdges = { kerbs: [], parking: [] }; // empty without real streets (the fixture)
  for (const t of manifest.tiles) {
    const d = join(dir, 'tiles', t.id);
    const heights = new Float32Array(toArrayBuffer(readFileSync(join(d, 'height.bin'))));
    let buildingVertices: Float32Array | null = null;
    let buildingIndices: Uint32Array | null = null;
    if (existsSync(join(d, 'buildings_col.bin'))) {
      const c = parseBuildingCollision(toArrayBuffer(readFileSync(join(d, 'buildings_col.bin'))));
      buildingVertices = c.vertices;
      buildingIndices = c.indices;
    }
    const tile: TileCollision = { id: t.id, x0: t.x0, z0: t.z0, size: manifest.tileSize, samples: manifest.samples, heights, buildingVertices, buildingIndices };
    if (manifest.roads?.tiles.includes(t.id)) {
      const r = join(dir, manifest.roads.path, t.id);
      const c = parseBuildingCollision(toArrayBuffer(readFileSync(join(r, 'collision.bin'))));
      tile.streetVertices = c.vertices;
      tile.streetIndices = c.indices;
      raised.add(c);
      const e = JSON.parse(readFileSync(join(r, 'edges.json'), 'utf8')) as StreetEdges;
      edges.kerbs.push(...e.kerbs);
      edges.parking.push(...e.parking);
    }
    tiles.push(tile);
    field.add({ x0: t.x0, z0: t.z0, size: manifest.tileSize, samples: manifest.samples, heights });
  }
  const standAt: GroundAt = (x, z) => {
    const g = field.groundAt(x, z);
    return g === null ? null : Math.max(g, raised.topAt(x, z) ?? g);
  };
  return { manifest, tiles, field, standAt, edges };
}

/** Small repeatable random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
