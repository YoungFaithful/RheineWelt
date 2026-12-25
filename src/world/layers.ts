// Readers for the binary plant layers of a tile (contract: docs/contracts/world.md,
// `trees.bin` and `shrubs.bin`). Pure: no three.js, used by the game and by tests.

export const TREE_BROADLEAF = 0;
export const TREE_CONIFER = 1;
export const TREE_UNKNOWN = 2;

export interface TreeRecord {
  /** World metres; `y` is the ground at the trunk. */
  x: number;
  y: number;
  z: number;
  /** Height above the ground and crown radius, metres. */
  h: number;
  r: number;
  /** 0 broadleaf, 1 conifer, 2 unknown (draw as broadleaf). */
  kind: number;
  /** 0 = unknown, otherwise entry `species − 1` of the tile's `treeSpecies`. */
  species: number;
  /** Bit 0: part of a planted row; bit 1: guess, a young tree with an assumed height. */
  flags: number;
  /** Metres from the middle of the trunk to the nearest carriageway (steps of 0.2 m, rounded down); Infinity beyond 12.6 m or if unknown. */
  room: number;
  /** 0–255, the same after every bake. */
  seed: number;
}

export interface ShrubRecord {
  x: number;
  z: number;
  h: number;
  hedge: boolean;
  seed: number;
}

function records<T>(buf: ArrayBuffer, size: number, name: string, read: (view: DataView, at: number) => T): T[] {
  const view = new DataView(buf);
  const count = buf.byteLength >= 4 ? view.getUint32(0, true) : -1;
  if (buf.byteLength !== 4 + size * count) throw new Error(`${name}: ${buf.byteLength} bytes do not hold ${count} records of ${size}`);
  return Array.from({ length: count }, (_, n) => read(view, 4 + size * n));
}

export function parseTrees(buf: ArrayBuffer, x0: number, z0: number): TreeRecord[] {
  return records(buf, 16, 'trees.bin', (view, o) => ({
    x: x0 + view.getUint16(o, true) / 100,
    z: z0 + view.getUint16(o + 2, true) / 100,
    y: view.getFloat32(o + 4, true),
    h: view.getUint16(o + 8, true) / 100,
    r: view.getUint16(o + 10, true) / 100,
    kind: view.getUint8(o + 12),
    species: view.getUint8(o + 13),
    flags: view.getUint8(o + 14) & 3,
    room: (view.getUint8(o + 14) >> 2) * 0.2 || Infinity,
    seed: view.getUint8(o + 15),
  }));
}

export function parseShrubs(buf: ArrayBuffer, x0: number, z0: number): ShrubRecord[] {
  return records(buf, 8, 'shrubs.bin', (view, o) => ({
    x: x0 + view.getUint16(o, true) / 100,
    z: z0 + view.getUint16(o + 2, true) / 100,
    h: view.getUint16(o + 4, true) / 100,
    hedge: view.getUint8(o + 6) === 1,
    seed: view.getUint8(o + 7),
  }));
}
