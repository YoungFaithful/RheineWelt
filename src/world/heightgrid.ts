// The one ground truth (contract: docs/contracts/world.md, `height.bin`).
// Pure maths: no three.js, no physics. Used by the visible ground, `groundAt` and tests.
import type { Bounds, GroundAt } from '../core/types';
import { grow, noBounds } from './lines';

export interface HeightTile {
  x0: number;
  z0: number;
  /** Edge length in metres. */
  size: number;
  /** Samples per side. */
  samples: number;
  /** Index j·samples + i; i runs east (+x), j runs south (+z). */
  heights: Float32Array;
}

/**
 * Height inside one tile, or null outside it.
 * Each cell is split along the diagonal from (i+1, j) to (i, j+1) — the same split
 * Rapier's heightfield uses (verified in tests/unit/ground.test.ts).
 */
export function sampleTile(t: HeightTile, x: number, z: number): number | null {
  const n = t.samples - 1;
  const step = t.size / n;
  const gx = (x - t.x0) / step;
  const gz = (z - t.z0) / step;
  if (!(gx >= 0 && gz >= 0 && gx <= n && gz <= n)) return null;
  const i = Math.min(Math.floor(gx), n - 1);
  const j = Math.min(Math.floor(gz), n - 1);
  const fx = gx - i;
  const fz = gz - j;
  const h = t.heights;
  const row = j * t.samples + i;
  const h00 = h[row]!;
  const h10 = h[row + 1]!;
  const h01 = h[row + t.samples]!;
  const h11 = h[row + t.samples + 1]!;
  if (fx + fz <= 1) return h00 + fx * (h10 - h00) + fz * (h01 - h00);
  return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
}

/** The land that some tiles cover together. */
export function boundsOfTiles(tiles: Iterable<HeightTile>): Bounds {
  const b = noBounds();
  for (const t of tiles) {
    grow(b, t.x0, t.z0);
    grow(b, t.x0 + t.size, t.z0 + t.size);
  }
  return b;
}

/** Height look-up over a set of tiles of equal size laid out on the tile grid. */
export class HeightField {
  private tiles = new Map<number, HeightTile>();
  private size = 500;
  /** Answers where no tile is held (loading by distance: roughly, for all of the city). */
  beyond: GroundAt = () => null;
  private framed = false;
  bounds: Bounds = { x0: 0, x1: 0, z0: 0, z1: 0 };

  add(t: HeightTile): void {
    this.size = t.size;
    this.tiles.set(this.key(Math.round(t.x0 / t.size), Math.round(t.z0 / t.size)), t);
    this.updateBounds();
  }

  remove(x0: number, z0: number): void {
    this.tiles.delete(this.key(Math.round(x0 / this.size), Math.round(z0 / this.size)));
    this.updateBounds();
  }

  /** The size of the world, when not all of its tiles are held here at once. */
  frame(b: Bounds): void {
    this.bounds = b;
    this.framed = true;
  }

  readonly groundAt: GroundAt = (x, z) => this.exactAt(x, z) ?? this.beyond(x, z);

  /** Only from the tiles held here. */
  readonly exactAt: GroundAt = (x, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const ix = Math.floor(x / this.size);
    const iz = Math.floor(z / this.size);
    let t = this.tiles.get(this.key(ix, iz));
    if (t) return sampleTile(t, x, z);
    // exactly on the far edge of the last tile: that sample belongs to the neighbour on this side
    if (x === ix * this.size) t = this.tiles.get(this.key(ix - 1, iz));
    if (!t && z === iz * this.size) t = this.tiles.get(this.key(ix, iz - 1));
    if (!t && x === ix * this.size && z === iz * this.size) t = this.tiles.get(this.key(ix - 1, iz - 1));
    return t ? sampleTile(t, x, z) : null;
  };

  /** A number, no text: a loader asks a quarter of a million times for one tile. */
  private key(ix: number, iz: number): number {
    return ix * 100003 + iz;
  }

  private updateBounds(): void {
    if (this.framed) return;
    this.bounds = this.tiles.size ? boundsOfTiles(this.tiles.values()) : { x0: 0, x1: 0, z0: 0, z1: 0 };
  }
}

/** Reads `buildings_col.bin` (contract layout). */
export function parseBuildingCollision(buf: ArrayBuffer): { vertices: Float32Array; indices: Uint32Array } {
  const head = new Uint32Array(buf, 0, 2);
  const nv = head[0]!;
  const nt = head[1]!;
  const vertices = new Float32Array(buf, 8, nv * 3);
  const indices = new Uint32Array(buf, 8 + nv * 12, nt * 3);
  return { vertices, indices };
}
