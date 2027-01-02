// The open ground under garden paths and drives (in the picture only). A path lies on the ground as it was baked, in triangles of its
// own; the ground is drawn in triangles of 2 m, and one that a path covers only in part is drawn whole. Where the two bend differently
// the lawn came up through the paving. Its corners go down there by as much as it stands out. Pure.
import type { Steps } from './tiles/pace';

const STEP = 2;
/** So far the ground stays below a path, metres. */
const BELOW = 0.015;
/** What stands out further is no matter of triangles but a path in the wrong place: it stays. Metres. */
const MOST = 0.12;
/** What is laid on the open ground. */
export const ON_GROUND = /^(path|drive)_(?!.*_edge$)/;

/** Triangles seen from above with their heights. */
export interface Laid {
  position: ArrayLike<number>;
  index: ArrayLike<number>;
}

type Corner = [x: number, y: number, z: number];

/** The part of an outline on the side of a line where a x + b z <= c. */
function cut(ring: Corner[], a: number, b: number, c: number): Corner[] {
  const out: Corner[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [ring[i]!, ring[(i + 1) % ring.length]!];
    const [d, e] = [a * p[0] + b * p[2] - c, a * q[0] + b * q[2] - c];
    if (d <= 0) out.push(p);
    if (d < 0 !== e < 0 && d !== e) {
      const f = d / (d - e);
      out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f]);
    }
  }
  return out;
}

/**
 * How far every corner of the ground goes down, metres. `heights`: `wide` corners a row, as drawn so far. `hide`: triangles that are left out
 * (terrain_hide.bin). The border of the tile stays, the next one meets it there.
 */
export function* underPaths(heights: Float32Array, wide: number, x0: number, z0: number, hide: Uint8Array, laid: readonly Laid[]): Steps<Float32Array> {
  const out = new Float32Array(heights.length);
  const n = wide - 1;
  let count = 0;
  for (const { position: P, index: I } of laid) {
    for (let k = 0; k < I.length; k += 3) {
      if (++count % 2000 === 0) yield;
      const tri = [0, 1, 2].map((q): Corner => [(P[I[k + q]! * 3]! - x0) / STEP, P[I[k + q]! * 3 + 1]!, (P[I[k + q]! * 3 + 2]! - z0) / STEP]);
      const [X, Z] = [tri.map((c) => c[0]), tri.map((c) => c[2])];
      for (let j = Math.max(0, Math.floor(Math.min(...Z))); j <= Math.min(n - 1, Math.floor(Math.max(...Z))); j++) {
        for (let i = Math.max(0, Math.floor(Math.min(...X))); i <= Math.min(n - 1, Math.floor(Math.max(...X))); i++) {
          const o = j * wide + i;
          for (const far of [0, 1]) {
            const t = (j * n + i) * 2 + far;
            if ((hide[t >> 3]! >> (t & 7)) & 1) continue;
            const s = far ? -1 : 1;
            const [u, w] = [i + far, j + far];
            const part = cut(cut(cut(tri, -s, 0, -s * u), 0, -s, -s * w), s, s, s * (i + j + 1));
            if (part.length < 3) continue;
            const corner = far ? o + wide + 1 : o;
            const [a, b, c] = [heights[corner]!, heights[corner + s]! - heights[corner]!, heights[corner + s * wide]! - heights[corner]!];
            const over = Math.max(...part.map(([x, y, z]) => a + b * s * (x - u) + c * s * (z - w) - y));
            if (over <= 0 || over > MOST) continue;
            for (const q of [corner, corner + s, corner + s * wide]) if (q % wide && q % wide < n && q >= wide && q < n * wide) out[q] = Math.max(out[q]!, over + BELOW);
          }
        }
      }
    }
  }
  return out;
}
