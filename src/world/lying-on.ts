// How high the paving lies at a spot, asked of the drawn triangles themselves: stones laid along its edge must lie on it, or the
// slabs, which rise towards the kerb, come up through them here and there and the row seems to jump sideways. Pure.
import type * as THREE from 'three';
import { atOnce, type Steps } from './tiles/pace';

const CELL = 1;

const longer = <T extends Float32Array | Int32Array>(old: T, length: number): T => {
  const made = new (old.constructor as new (n: number) => T)(length);
  made.set(old);
  return made;
};

/**
 * Flat numbers instead of a list for each square: a tile has tens of thousands of squares, and as many small lists, held for
 * seconds while the tile is raised, keep the garbage collector busy.
 */
export class LyingOn {
  /** Nine numbers for each triangle. */
  private corners = new Float32Array(0);
  private triangles = 0;
  /** A table of squares, a power of two long and never more than half full: where each lies, and its last entry + 1 (0 = free). */
  private squares = new Int32Array(64 * 3);
  private taken = 0;
  /** For each square a triangle reaches into: the triangle, and the entry of the same square before it + 1. */
  private entries = new Int32Array(0);
  private filled = 0;

  add(g: THREE.BufferGeometry): this {
    atOnce(this.adding(g));
    return this;
  }

  *adding(g: THREE.BufferGeometry): Steps<void> {
    const [P, I] = [g.getAttribute('position'), g.index!];
    const need = (this.triangles + Math.floor(I.count / 3)) * 9;
    if (need > this.corners.length) this.corners = longer(this.corners, this.triangles ? Math.max(need, this.corners.length * 2) : need);
    for (let k = 0; k < I.count; k += 3) {
      if (k % 3000 === 2997) yield;
      this.take(P, I.getX(k), I.getX(k + 1), I.getX(k + 2));
    }
  }

  private take(P: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, a: number, b: number, c: number): void {
    const n = this.triangles++ * 9;
    if (n + 9 > this.corners.length) this.corners = longer(this.corners, Math.max(n + 9, this.corners.length * 2)); // two can be added in turns
    const l = this.corners;
    const ax = (l[n] = P.getX(a));
    const az = (l[n + 2] = P.getZ(a));
    const bx = (l[n + 3] = P.getX(b));
    const bz = (l[n + 5] = P.getZ(b));
    const cx = (l[n + 6] = P.getX(c));
    const cz = (l[n + 8] = P.getZ(c));
    l[n + 1] = P.getY(a);
    l[n + 4] = P.getY(b);
    l[n + 7] = P.getY(c);
    const i1 = Math.floor(Math.max(ax, bx, cx) / CELL);
    const j0 = Math.floor(Math.min(az, bz, cz) / CELL);
    const j1 = Math.floor(Math.max(az, bz, cz) / CELL);
    for (let i = Math.floor(Math.min(ax, bx, cx) / CELL); i <= i1; i++) for (let j = j0; j <= j1; j++) this.enter(i, j, n);
  }

  /** The place of a square in the table, or the free place where it belongs. */
  private place(i: number, j: number): number {
    const t = this.squares;
    const mask = t.length / 3 - 1;
    let p = (Math.imul(i, 0x9e3779b1) >>> 12) + j; // squares in a row lie side by side
    while (t[(p &= mask) * 3 + 2] && (t[p * 3] !== i || t[p * 3 + 1] !== j)) p++;
    return p * 3;
  }

  private enter(i: number, j: number, n: number): void {
    if (this.filled * 2 === this.entries.length) this.entries = longer(this.entries, Math.max(512, this.entries.length * 2));
    let p = this.place(i, j);
    if (!this.squares[p + 2] && ++this.taken * 6 > this.squares.length) {
      const old = this.squares;
      this.squares = new Int32Array(old.length * 2);
      for (let k = 0; k < old.length; k += 3) {
        if (!old[k + 2]) continue;
        const to = this.place(old[k]!, old[k + 1]!);
        this.squares[to] = old[k]!;
        this.squares[to + 1] = old[k + 1]!;
        this.squares[to + 2] = old[k + 2]!;
      }
      p = this.place(i, j);
    }
    const e = this.filled++;
    this.entries[e * 2] = n;
    this.entries[e * 2 + 1] = this.squares[p + 2]!;
    this.squares[p] = i;
    this.squares[p + 1] = j;
    this.squares[p + 2] = e + 1;
  }

  /** The highest triangle over a spot; -Infinity = none. */
  readonly at = (x: number, z: number): number => {
    let top = -Infinity;
    const l = this.corners;
    for (let e = this.squares[this.place(Math.floor(x / CELL), Math.floor(z / CELL)) + 2]!; e; e = this.entries[e * 2 - 1]!) {
      const k = this.entries[e * 2 - 2]!;
      const ax = l[k]!;
      const az = l[k + 2]!;
      const bx = l[k + 3]!;
      const bz = l[k + 5]!;
      const cx = l[k + 6]!;
      const cz = l[k + 8]!;
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) top = Math.max(top, u * l[k + 1]! + w * l[k + 4]! + (1 - u - w) * l[k + 7]!);
    }
    return top;
  };
}
