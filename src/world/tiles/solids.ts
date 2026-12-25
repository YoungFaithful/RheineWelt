// Cuts the solid triangles of a tile into pieces small enough to be made between two pictures.
// Pure; the same triangles come out as Physics.addTile makes from the whole tile.
import { splitBySlope, type SolidMesh } from '../../player/physics';

/** Triangles per piece: a few milliseconds in the physics. */
export const PIECE = 2500;

/** Piece number `k`: its triangles with only the corners they use. */
function piece(v: Float32Array, index: Triangles['indices'], from: number, to: number): { vertices: Float32Array; indices: Uint32Array } {
  const place = new Map<number, number>();
  const vertices: number[] = [];
  const indices = new Uint32Array(to - from);
  for (let k = from; k < to; k++) {
    const a = index[k]!;
    let n = place.get(a);
    if (n === undefined) {
      n = place.size;
      place.set(a, n);
      vertices.push(v[a * 3]!, v[a * 3 + 1]!, v[a * 3 + 2]!);
    }
    indices[k - from] = n;
  }
  return { vertices: Float32Array.from(vertices), indices };
}

export interface Triangles {
  vertices: Float32Array;
  indices: Uint16Array | Uint32Array;
}

/** One function per piece: nothing is cut before it is needed. */
export function solidPieces(buildings: Triangles | null, streets: Triangles | null, size = PIECE): (() => SolidMesh)[] {
  const out: (() => SolidMesh)[] = [];
  const cut = (v: Float32Array, index: Triangles['indices'], kind: SolidMesh['kind']): void => {
    for (let k = 0; k < index.length; k += size * 3) out.push(() => ({ ...piece(v, index, k, Math.min(index.length, k + size * 3)), kind }));
  };
  if (buildings) cut(buildings.vertices, buildings.indices, 'building');
  if (streets) {
    const { flat, steep } = splitBySlope(streets.vertices, streets.indices);
    cut(streets.vertices, flat, 'kerb');
    cut(streets.vertices, steep, 'kerbFace');
  }
  return out;
}
