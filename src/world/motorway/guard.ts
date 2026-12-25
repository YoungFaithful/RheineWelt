// The solid of the guard rails: one smooth body per run and square. It is a mesh of its own (kind 'rail',
// src/player/physics.ts) because a car that slides along a rail at 200 km/h catches on the joints between the
// triangles of an ordinary one.

/** A run in one square: [1 = it begins here, 1 = it ends here, then per point: x, y of the road, z, direction to the road x, z].
 *  Where it only passes into the next square it stays open: a car would catch on a lid there. */
export type GuardLine = number[];

/** `structures/{tile}.json`: parapets and tunnel walls, each its lower and upper edge from the road and its run. */
export interface SlideTile {
  v: 1;
  slide: { low: number; high: number; line: GuardLine }[];
}

const LOW = -0.45;
const HIGH = 1.05;
/** Metres from the line of the posts to the front and to the back. */
const FRONT = 0.08;
const BACK = -0.05;

export function guardMesh(lines: readonly GuardLine[], edges?: readonly { low: number; high: number }[]): { vertices: Float32Array; indices: Uint32Array } | null {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const [at, [begins, ends, ...l]] of lines.entries()) {
    const { low, high } = edges?.[at] ?? { low: LOW, high: HIGH };
    const n = l.length / 5;
    if (n < 2) continue;
    const base = vertices.length / 3;
    for (let i = 0; i < n; i++) {
      const [x, y, z, nx, nz] = l.slice(i * 5, i * 5 + 5) as [number, number, number, number, number];
      for (const [d, h] of [[FRONT, low], [FRONT, high], [BACK, high], [BACK, low]] as const) vertices.push(x + nx * d, y + h, z + nz * d);
    }
    // which way round: outwards, whether the road lies on the right or on the left of the run
    const right = -(l[7]! - l[2]!) * l[3]! + (l[5]! - l[0]!) * l[4]! > 0;
    const face = (a: number, b: number, c: number): void => void (right ? indices.push(a, c, b) : indices.push(a, b, c));
    for (let i = 0; i + 1 < n; i++) {
      for (let k = 0; k < 3; k++) { // open below, in the ground
        const [a, b] = [base + i * 4 + k, base + i * 4 + k + 1];
        face(a, b, a + 4);
        face(b, b + 4, a + 4);
      }
    }
    const end = base + (n - 1) * 4;
    if (begins) {
      face(base, base + 2, base + 1);
      face(base, base + 3, base + 2);
    }
    if (ends) {
      face(end, end + 1, end + 2);
      face(end, end + 2, end + 3);
    }
  }
  return indices.length ? { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) } : null;
}
