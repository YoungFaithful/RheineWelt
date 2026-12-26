// Where the streets lie as they are drawn, in squares of 25 cm: grass asks here, because the class picture of the ground
// (half a metre a pixel) knows nothing of the kerbs, pavements and verges that are laid over it.
import type * as THREE from 'three';

export const enum Cover {
  none = 0,
  /** Road, kerb, pavement, path, track. */
  hard = 1,
  /** The grass of a verge or a bank. */
  green = 2,
}

/** The squares lie round the multiples of this, where grass.ts asks. */
const CELL = 0.25;
/** Squares along the edge of a block; blocks are made when something lies in them. Four squares to a byte. */
const N = 256;

/** Heights of verges and banks are kept every half metre, in steps of 5 mm above FLOOR; 0 = none. */
const H_CELL = 0.5;
const H_N = 128;
const FLOOR = -40;
const H_STEP = 0.005;

export const coverOf = (kind: string): Cover => (/^(verge|bank)_grass/.test(kind) ? Cover.green : Cover.hard);

export class StreetCover {
  private tiles = new Map<string, Map<string, Uint8Array>>();
  private heights = new Map<string, Map<string, Uint16Array>>();

  /** Triangles (first places in the index) of one kind of street in a tile. What is hard stays hard. */
  paint(tile: string, g: THREE.BufferGeometry, tris: readonly number[], as: Cover): void {
    let blocks = this.tiles.get(tile);
    if (!blocks) this.tiles.set(tile, (blocks = new Map()));
    const P = g.getAttribute('position');
    const I = g.index!;
    let [key, block] = ['', null as Uint8Array | null];
    for (const t of tris) {
      const [a, b, c] = [I.getX(t), I.getX(t + 1), I.getX(t + 2)];
      const [ax, az, bx, bz, cx, cz] = [P.getX(a), P.getZ(a), P.getX(b), P.getZ(b), P.getX(c), P.getZ(c)];
      if (as === Cover.green) this.level(tile, [ax, P.getY(a), az, bx, P.getY(b), bz, cx, P.getY(c), cz]);
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const [i0, i1] = [Math.ceil(Math.min(ax, bx, cx) / CELL), Math.floor(Math.max(ax, bx, cx) / CELL)];
      const [j0, j1] = [Math.ceil(Math.min(az, bz, cz) / CELL), Math.floor(Math.max(az, bz, cz) / CELL)];
      for (let j = j0; j <= j1; j++) {
        const z = j * CELL;
        for (let i = i0; i <= i1; i++) {
          const x = i * CELL;
          const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
          const w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
          if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
          const k = `${Math.floor(i / N)},${Math.floor(j / N)}`;
          if (k !== key) {
            key = k;
            block = blocks.get(k) ?? null;
            if (!block) blocks.set(k, (block = new Uint8Array((N * N) / 4)));
          }
          const n = (j & (N - 1)) * N + (i & (N - 1));
          const shift = (n & 3) * 2;
          if (((block![n >> 2]! >> shift) & 3) !== Cover.hard) block![n >> 2] = (block![n >> 2]! & ~(3 << shift)) | (as << shift);
        }
      }
    }
  }

  private level(tile: string, [ax, ay, az, bx, by, bz, cx, cy, cz]: [number, number, number, number, number, number, number, number, number]): void {
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) return;
    let blocks = this.heights.get(tile);
    if (!blocks) this.heights.set(tile, (blocks = new Map()));
    for (let j = Math.ceil(Math.min(az, bz, cz) / H_CELL); j <= Math.max(az, bz, cz) / H_CELL; j++) {
      for (let i = Math.ceil(Math.min(ax, bx, cx) / H_CELL); i <= Math.max(ax, bx, cx) / H_CELL; i++) {
        const [x, z] = [i * H_CELL, j * H_CELL];
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
        const w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
        if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
        const key = `${Math.floor(i / H_N)},${Math.floor(j / H_N)}`;
        let b = blocks.get(key);
        if (!b) blocks.set(key, (b = new Uint16Array(H_N * H_N)));
        b[(j & (H_N - 1)) * H_N + (i & (H_N - 1))] = Math.round((ay * u + by * w + cy * (1 - u - w) - FLOOR) / H_STEP);
      }
    }
  }

  /** Height of the drawn verge or bank at a point, even between the kept points; null = none there. */
  greenHeight(x: number, z: number): number | null {
    const [gx, gz] = [x / H_CELL, z / H_CELL];
    const [i, j] = [Math.floor(gx), Math.floor(gz)];
    let [sum, share] = [0, 0];
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const key = `${Math.floor((i + a) / H_N)},${Math.floor((j + b) / H_N)}`;
      for (const blocks of this.heights.values()) {
        const h = blocks.get(key)?.[((j + b) & (H_N - 1)) * H_N + ((i + a) & (H_N - 1))];
        if (!h) continue;
        const w = (a ? gx - i : 1 - gx + i) * (b ? gz - j : 1 - gz + j) + 1e-4;
        sum += h * w;
        share += w;
        break;
      }
    }
    return share ? (sum / share) * H_STEP + FLOOR : null;
  }

  at(x: number, z: number): Cover {
    const [i, j] = [Math.round(x / CELL), Math.round(z / CELL)];
    const key = `${Math.floor(i / N)},${Math.floor(j / N)}`;
    const n = (j & (N - 1)) * N + (i & (N - 1));
    let found = Cover.none;
    for (const blocks of this.tiles.values()) {
      const b = blocks.get(key);
      if (!b) continue;
      const c = ((b[n >> 2]! >> ((n & 3) * 2)) & 3) as Cover;
      if (c === Cover.hard) return c;
      if (c) found = c;
    }
    return found;
  }

  forget(tile: string): void {
    this.tiles.delete(tile);
    this.heights.delete(tile);
  }
}
