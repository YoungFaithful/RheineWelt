// Reader for the far version of the whole area (format: FORMAT.md beside the data, reference
// reader decode.js there). Pure: no three.js, runs in the worker and in unit tests.
// All positions come out in world metres.

import type { TileSpot } from '../tiles/rules';

export interface OverviewTileInfo extends TileSpot {
  minY: number;
  maxY: number;
  blocks: number;
  trees: number;
}

export interface OverviewManifest {
  tileSize: number;
  tiles: OverviewTileInfo[];
  credits: string[];
}

export interface MeshData {
  position: Float32Array;
  normal: Int8Array;
  index: Uint32Array;
}
export interface GroundData extends MeshData {
  uv: Float32Array;
}
export interface BlockData extends MeshData {
  /** sRGB 0–255. */
  color: Uint8Array;
}
export interface TreeData {
  /** Ground point, height, crown radius: x, y, z, h, r per tree. */
  at: Float32Array;
  /** Greenness of the April photo and the fixed random number per tree. */
  look: Uint8Array;
}
export interface OverviewTileData {
  ground: GroundData;
  blocks: BlockData;
  trees: TreeData;
}

export const GRID = 51;
export const STEP = 10;
export const EDGE = 251;
export const EDGE_STEP = 2;
/** Vertices of the inner grid; behind them follow the four borders of 251 each: north, south, west, east. */
export const INNER = 49 * 49;

export function readTile(buffer: ArrayBuffer, x0: number, z0: number): OverviewTileData {
  const v = new DataView(buffer);
  if (v.getUint32(0, false) !== 0x4f565731) throw new Error('overview: not an OVW1 file');
  const at = (o: number): number => v.getUint32(o, true);
  if (at(20) !== buffer.byteLength) throw new Error('overview: file is cut short');
  const grid = Float32Array.from(new Uint16Array(buffer, at(4), GRID * GRID), (h) => h / 100);
  const edges = Float32Array.from(new Uint16Array(buffer, at(8), 4 * EDGE), (h) => h / 100);
  return { ground: groundMesh(grid, edges, x0, z0), blocks: blockMesh(buffer, at(12), x0, z0), trees: treeList(buffer, at(16), grid, x0, z0) };
}

/** 10 m cells inside; along the border, fans that end on the 2 m samples of the detailed tiles. */
export function groundMesh(grid: Float32Array, edges: Float32Array, x0: number, z0: number): GroundData {
  const n = INNER + 4 * EDGE;
  const position = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const normal = new Int8Array(n * 3);
  const index: number[] = [];
  let p = 0;
  const put = (x: number, z: number, y: number, dx: number, dz: number): number => {
    position.set([x0 + x, y, z0 + z], p * 3);
    uv.set([x / 500, 1 - z / 500], p * 2);
    const l = 127 / Math.hypot(dx, 1, dz);
    normal.set([Math.round(-dx * l), Math.round(l), Math.round(-dz * l)], p * 3);
    return p++;
  };
  const at = (i: number, j: number): number => grid[j * GRID + i]!;
  for (let j = 1; j < 50; j++) for (let i = 1; i < 50; i++) put(i * STEP, j * STEP, at(i, j), (at(i + 1, j) - at(i - 1, j)) / 20, (at(i, j + 1) - at(i, j - 1)) / 20);
  const id = (i: number, j: number): number => (j - 1) * 49 + i - 1;
  for (let j = 1; j < 49; j++) {
    for (let i = 1; i < 49; i++) index.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1));
  }
  // one side: k = 0..250 along the border (every 2 m), m = 1..49 the inner samples beside it
  const side = (nr: number, where: (k: number) => [number, number], inner: (m: number) => number, flip: boolean, alongX: boolean, inward: number): void => {
    const h = (k: number): number => edges[nr * EDGE + Math.min(EDGE - 1, Math.max(0, k))]!;
    const first = p;
    for (let k = 0; k < EDGE; k++) {
      const m = Math.min(49, Math.max(1, Math.round(k / 5)));
      const along = (h(k + 5) - h(k - 5)) / ((Math.min(EDGE - 1, k + 5) - Math.max(0, k - 5)) * EDGE_STEP);
      const across = ((position[inner(m) * 3 + 1]! - h(m * 5)) / STEP) * inward;
      const [x, z] = where(k);
      put(x, z, h(k), alongX ? along : across, alongX ? across : along);
    }
    const tri = (a: number, b: number, c: number): void => void (flip ? index.push(a, c, b) : index.push(a, b, c));
    for (let k = 0; k < EDGE - 1; k++) tri(first + k, inner(Math.min(49, Math.max(1, Math.round((k + 0.5) / 5)))), first + k + 1);
    for (let m = 1; m < 49; m++) tri(first + m * 5 + 2, inner(m), inner(m + 1)); // the last border point of m's fan
  };
  side(0, (k) => [k * 2, 0], (m) => id(m, 1), false, true, 1);
  side(1, (k) => [k * 2, 500], (m) => id(m, 49), true, true, -1);
  side(2, (k) => [0, k * 2], (m) => id(1, m), true, false, 1);
  side(3, (k) => [500, k * 2], (m) => id(49, m), false, false, -1);
  return { position, uv, normal, index: new Uint32Array(index) };
}

/** All blocks of a tile as one mesh with flat normals. */
function blockMesh(buffer: ArrayBuffer, offset: number, x0: number, z0: number): BlockData {
  const v = new DataView(buffer);
  const [count, ringTotal, cornerTotal, triTotal] = [0, 4, 8, 12].map((o) => v.getUint32(offset + o, true)) as [number, number, number, number];
  const oRec = offset + 16;
  const corners = new Int16Array(buffer, oRec + 16 * count, cornerTotal * 2);
  const ringLengths = new Uint8Array(buffer, oRec + 16 * count + 4 * cornerTotal, ringTotal);
  const tris = new Uint8Array(buffer, oRec + 16 * count + 4 * cornerTotal + ringTotal, triTotal * 3);
  const nv = cornerTotal * 5; // one per corner on the roof, four per wall
  const position = new Float32Array(nv * 3);
  const normal = new Int8Array(nv * 3);
  const color = new Uint8Array(nv * 3);
  const index = new Uint32Array((triTotal + cornerTotal * 2) * 3);
  let c = 0;
  let r = 0;
  let t = 0;
  let p = 0;
  let q = 0;
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, from: number): number => {
    position[p * 3] = x;
    position[p * 3 + 1] = y;
    position[p * 3 + 2] = z;
    normal[p * 3] = Math.round(nx * 127);
    normal[p * 3 + 1] = Math.round(ny * 127);
    normal[p * 3 + 2] = Math.round(nz * 127);
    for (let k = 0; k < 3; k++) color[p * 3 + k] = v.getUint8(from + k);
    return p++;
  };
  const X = (k: number): number => x0 + corners[(c + k) * 2]! / 50;
  const Z = (k: number): number => z0 + corners[(c + k) * 2 + 1]! / 50;
  for (let b = 0; b < count; b++) {
    const o = oRec + 16 * b;
    const n = v.getUint8(o);
    const rings = v.getUint8(o + 1);
    const nt = v.getUint16(o + 2, true);
    const base = v.getUint16(o + 4, true) / 100;
    const top = v.getUint16(o + 6, true) / 100;
    const first = p;
    for (let k = 0; k < n; k++) vertex(X(k), top, Z(k), 0, 1, 0, o + 8);
    for (let k = 0; k < nt; k++, t++) {
      const [i, j, l] = [tris[t * 3]!, tris[t * 3 + 1]!, tris[t * 3 + 2]!];
      const up = (Z(j) - Z(i)) * (X(l) - X(i)) - (X(j) - X(i)) * (Z(l) - Z(i)) > 0; // the triangle's normal points up
      index[q++] = first + i;
      index[q++] = first + (up ? j : l);
      index[q++] = first + (up ? l : j);
    }
    let start = 0;
    for (let g = 0; g < rings; g++) {
      const len = ringLengths[r++]!;
      for (let k = 0; k < len; k++) {
        const i = start + k;
        const j = start + ((k + 1) % len);
        const dx = X(j) - X(i);
        const dz = Z(j) - Z(i);
        const L = Math.hypot(dx, dz) || 1;
        const [nx, nz] = [dz / L, -dx / L]; // the solid lies left of the ring: this points away from it
        const a = vertex(X(i), base, Z(i), nx, 0, nz, o + 11);
        vertex(X(j), base, Z(j), nx, 0, nz, o + 11);
        vertex(X(j), top, Z(j), nx, 0, nz, o + 11);
        vertex(X(i), top, Z(i), nx, 0, nz, o + 11);
        for (const s of [a, a + 2, a + 1, a, a + 3, a + 2]) index[q++] = s;
      }
      start += len;
    }
    c += n;
  }
  return { position, normal, color, index };
}

function treeList(buffer: ArrayBuffer, offset: number, grid: Float32Array, x0: number, z0: number): TreeData {
  const v = new DataView(buffer);
  const n = v.getUint32(offset, true);
  const at = new Float32Array(n * 5);
  const look = new Uint8Array(n * 2);
  for (let k = 0; k < n; k++) {
    const o = offset + 4 + 8 * k;
    const x = x0 + v.getUint16(o, true) / 100;
    const z = z0 + v.getUint16(o + 2, true) / 100;
    at.set([x, heightAt(grid, x0, z0, x, z), z, v.getUint8(o + 4) / 4, v.getUint8(o + 5) / 10], k * 5);
    look[k * 2] = v.getUint8(o + 6);
    look[k * 2 + 1] = v.getUint8(o + 7);
  }
  return { at, look };
}

/** Height of the 10 m grid at a world point inside the tile. */
export function heightAt(grid: Float32Array, x0: number, z0: number, x: number, z: number): number {
  const u = Math.min(49.9999, Math.max(0, (x - x0) / STEP));
  const w = Math.min(49.9999, Math.max(0, (z - z0) / STEP));
  const [i, j] = [Math.floor(u), Math.floor(w)];
  const [a, b] = [u - i, w - j];
  const h = (p: number, q: number): number => grid[q * GRID + p]!;
  if (a + b <= 1) return h(i, j) + a * (h(i + 1, j) - h(i, j)) + b * (h(i, j + 1) - h(i, j));
  return h(i + 1, j + 1) + (1 - a) * (h(i, j + 1) - h(i + 1, j + 1)) + (1 - b) * (h(i + 1, j) - h(i + 1, j + 1));
}

/**
 * Lays the border that touches a detailed tile onto that tile's exact ground (the file rounds to
 * a centimetre, and lies 1 m lower under open water). `groundAt` answers for loaded detailed tiles
 * only, so other borders stay as they are. Returns how many corners moved.
 */
export function snapBorder(position: Float32Array, groundAt: (x: number, z: number) => number | null): number {
  let moved = 0;
  for (let k = INNER; k < INNER + 4 * EDGE; k++) {
    const y = groundAt(position[k * 3]!, position[k * 3 + 2]!);
    if (y === null || Math.abs(y - position[k * 3 + 1]!) < 1e-6) continue;
    position[k * 3 + 1] = y;
    moved++;
  }
  return moved;
}
