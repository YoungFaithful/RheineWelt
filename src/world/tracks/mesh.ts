// Tools of the tracks: strips and boxes with the corners that streets.ts wants, things found by their place, and
// the surfaces of a tile asked for at a point. Pure geometry.
import * as THREE from 'three';
import { atOnce, type Steps } from '../tiles/pace';
import { geometryOf } from '../meshes';
export { atOnce as now, type Steps };

export interface Surface {
  geometry: THREE.BufferGeometry;
  kind: string;
}
/** How low the bare ground has to lie below a track (`part` 1 = all of it, less towards the sides), or it would stick out of the bed. */
export type Floor = (x: number, z: number) => { y: number; part: number } | null;
/** What is only made when somebody comes near: tier 1 = fittings and the shape of the bed, 2 = single stones. */
export interface Near {
  tier: 1 | 2;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** In steps, so that whoever makes it can pause. */
  make: () => Steps<Surface[]>;
}
export type P2 = readonly [number, number];

export const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The same number at the same place every time, 0 to 1. */
export const noise = (x: number, z: number): number => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** The strips of a mesh being made. uv = what the shader reads as place, uv1 = (dirt, amount). */
export class Mesh {
  readonly pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private more: number[] = [];
  private idx: number[] = [];

  corner(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, dirt = 0, amount = 1): number {
    this.pos.push(x, y, z);
    const l = (nx === 0 && nz === 0 ? Math.abs(ny) : Math.hypot(nx, ny, nz)) || 1;
    this.nrm.push(nx / l, ny / l, nz / l);
    this.uv.push(u, v);
    this.more.push(dirt, amount);
    return this.pos.length / 3 - 1;
  }

  /** a → b along one edge, c → d along the other; turned so that it faces the way of its corners' normals. */
  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(c, b, d);
  }

  tri(a: number, b: number, c: number): void {
    const [p, n] = [this.pos, this.nrm];
    const [ax, ay, az] = [p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!];
    const [bx, by, bz] = [p[b * 3]! - ax, p[b * 3 + 1]! - ay, p[b * 3 + 2]! - az];
    const [cx, cy, cz] = [p[c * 3]! - ax, p[c * 3 + 1]! - ay, p[c * 3 + 2]! - az];
    const s = (k: number): number => n[a * 3 + k]! + n[b * 3 + k]! + n[c * 3 + k]!;
    if ((by * cz - bz * cy) * s(0) + (bz * cx - bx * cz) * s(1) + (bx * cy - by * cx) * s(2) >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }

  /** A box without its underside: middle, half sizes along `d` (x, z) and across, from y0 to y1. */
  box([x, z]: P2, [dx, dz]: P2, along: number, across: number, y0: number, y1: number, u = 0, amount = 0): void {
    const at = (a: number, c: number, y: number, na: number, nc: number, ny: number): number =>
      this.corner(x + dx * a - dz * c, y, z + dz * a + dx * c, dx * na - dz * nc, ny, dz * na + dx * nc, u + c, a, 0, amount);
    this.quad(at(-along, -across, y1, 0, 0, 1), at(along, -across, y1, 0, 0, 1), at(-along, across, y1, 0, 0, 1), at(along, across, y1, 0, 0, 1));
    for (const s of [-1, 1]) {
      this.quad(at(-along, across * s, y1, 0, s, 0), at(along, across * s, y1, 0, s, 0), at(-along, across * s, y0, 0, s, 0), at(along, across * s, y0, 0, s, 0));
      this.quad(at(along * s, -across, y1, s, 0, 0), at(along * s, across, y1, s, 0, 0), at(along * s, -across, y0, s, 0, 0), at(along * s, across, y0, s, 0, 0));
    }
  }

  to(out: Surface[], kind: string): void {
    if (this.idx.length) out.push({ kind, geometry: geometryOf({ position: [this.pos, 3], normal: [this.nrm, 3], uv: [this.uv, 2], uv1: [this.more, 2] }, this.idx) });
  }
}

/** Places as they lie in memory, three numbers a corner: asking an attribute for each number takes longer than the sums here. */
function placesOf(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): ArrayLike<number> {
  if (!('data' in a) && !a.normalized && a.itemSize === 3) return a.array;
  const out = new Float64Array(a.count * 3);
  for (let i = 0; i < a.count; i++) out.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
  return out;
}

const cellKey = (i: number, j: number): number => (i + 60000) * 120000 + j + 60000;

/** Things by their place. */
export class Grid<T extends { x: number; z: number }> {
  private cells = new Map<number, T[]>();
  /** What `around` gave for the last few cells: questions come in rows along a track. */
  private known: { k: number; list: T[] }[] = [];
  private turn = 0;
  constructor(private size: number, items: Iterable<T> = []) {
    for (const t of items) this.add(t);
  }

  add(t: T): void {
    const k = cellKey(Math.floor(t.x / this.size), Math.floor(t.z / this.size));
    const list = this.cells.get(k);
    if (list) list.push(t);
    else this.cells.set(k, [t]);
    this.known = [];
    this.turn = 0;
  }

  /** All within one cell's size, and some beyond. */
  around(x: number, z: number): readonly T[] {
    const i = Math.floor(x / this.size);
    const j = Math.floor(z / this.size);
    const k = cellKey(i, j);
    for (const c of this.known) if (c.k === k) return c.list;
    const list: T[] = [];
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
      const cell = this.cells.get(cellKey(a, b));
      if (cell) for (const t of cell) list.push(t);
    }
    this.known[this.turn++ % 4] = { k, list };
    return list;
  }

  each(x: number, z: number, see: (t: T) => void): void {
    for (const t of this.around(x, z)) see(t);
  }

  nearest(x: number, z: number, most: number, fits?: (t: T) => boolean): T | null {
    let best: T | null = null;
    let d = most;
    for (const t of this.around(x, z)) {
      const a = t.x - x;
      const b = t.z - z;
      if (Math.abs(a) >= d || Math.abs(b) >= d) continue; // spares the root
      const e = Math.hypot(a, b);
      if (e >= d || (fits && !fits(t))) continue;
      best = t;
      d = e;
    }
    return best;
  }
}

const CELL = 4;
export interface Top {
  y: number;
  kind: string;
}
/** What lies uppermost at a point. Only squares within `reach` metres of the `spots` are looked through. */
export function* topOf(parts: readonly Surface[], spots: Iterable<P2>, reach: number): Steps<(x: number, z: number) => Top | null> {
  const n = Math.ceil(reach / CELL);
  const at = Array.from(spots, ([x, z]) => [Math.floor(x / CELL), Math.floor(z / CELL)] as const);
  // the cells in question as one field of rows, each with what lies in it; null = not looked through
  let [i0, j0, i1, j1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [i, j] of at) [i0, j0, i1, j1] = [Math.min(i0, i - n), Math.min(j0, j - n), Math.max(i1, i + n), Math.max(j1, j + n)];
  const wide = Math.max(0, j1 - j0 + 1);
  type T = { ax: number; az: number; ay: number; bx: number; bz: number; by: number; cx: number; cz: number; cy: number; area: number; kind: string; x0: number; x1: number; z0: number; z1: number };
  const cells: (T[] | null)[] = new Array<null>(at.length ? (i1 - i0 + 1) * wide : 0).fill(null);
  for (const [i, j] of new Map(at.map((c) => [cellKey(...c), c])).values()) {
    for (let a = i - n; a <= i + n; a++) for (let b = j - n; b <= j + n; b++) cells[(a - i0) * wide + b - j0] ??= [];
  }
  for (const { geometry: g, kind } of parts) {
    const [p, I] = [placesOf(g.getAttribute('position')), g.index!.array];
    for (let k = 0; k + 2 < I.length; k += 3) {
      if (k % 9000 === 0) yield;
      const a = I[k]! * 3;
      const b = I[k + 1]! * 3;
      const c = I[k + 2]! * 3;
      const ax = p[a]!;
      const az = p[a + 2]!;
      const bx = p[b]!;
      const bz = p[b + 2]!;
      const cx = p[c]!;
      const cz = p[c + 2]!;
      const x0 = Math.min(ax, bx, cx);
      const x1 = Math.max(ax, bx, cx);
      const z0 = Math.min(az, bz, cz);
      const z1 = Math.max(az, bz, cz);
      const from = Math.max(i0, Math.floor(x0 / CELL));
      const to = Math.min(i1, Math.floor(x1 / CELL));
      const left = Math.max(j0, Math.floor(z0 / CELL));
      const right = Math.min(j1, Math.floor(z1 / CELL));
      if (from > to || left > right) continue;
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-6) continue;
      const more = (x1 - x0 + z1 - z0) * 1e-3 + 1e-6; // wider than the slack of the question below
      let t: T | null = null;
      for (let i = from; i <= to; i++) {
        for (let j = left; j <= right; j++) cells[(i - i0) * wide + j - j0]?.push((t ??= { ax, az, ay: p[a + 1]!, bx, bz, by: p[b + 1]!, cx, cz, cy: p[c + 1]!, area, kind, x0: x0 - more, x1: x1 + more, z0: z0 - more, z1: z1 + more }));
      }
    }
  }
  return (x, z) => {
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    const list = i < i0 || i > i1 || j < j0 || j > j1 ? null : cells[(i - i0) * wide + j - j0];
    if (!list) return null;
    let y = -Infinity;
    let kind: string | null = null;
    for (const t of list) {
      if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) continue;
      const v = ((x - t.ax) * (t.cz - t.az) - (t.cx - t.ax) * (z - t.az)) / t.area;
      const w = ((t.bx - t.ax) * (z - t.az) - (x - t.ax) * (t.bz - t.az)) / t.area;
      if (v < -1e-4 || w < -1e-4 || v + w > 1.0001) continue;
      const h = t.ay + (t.by - t.ay) * v + (t.cy - t.ay) * w;
      if (kind === null || h > y) [y, kind] = [h, t.kind];
    }
    return kind === null ? null : { y, kind };
  };
}

/** A patch of ground that something else covers: four corners in order around it, no dent. */
export type Patch = readonly [P2, P2, P2, P2];

/** The surface without the patches. Untouched ones come back as they are. */
export function* without(g: THREE.BufferGeometry, patches: Grid<{ x: number; z: number; r: number; patch: Patch }>): Steps<THREE.BufferGeometry[]> {
  const [P, N, U, M, I] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('uv'), g.getAttribute('uv1'), g.index!];
  type V = number[];
  const read = (i: number): V => [P.getX(i), P.getY(i), P.getZ(i), N ? N.getX(i) : 0, N ? N.getY(i) : 1, N ? N.getZ(i) : 0, U.getX(i), U.getY(i), M ? M.getX(i) : 0, M ? M.getY(i) : 1];
  const p = placesOf(P);
  const index = I.array;
  const m = new Mesh();
  let keep: number[] | null = null; // from the first cut on
  for (let k = 0; k + 2 < index.length; k += 3) {
    if (k % 6000 === 5997) yield;
    const a = index[k]!;
    const b = index[k + 1]!;
    const c = index[k + 2]!;
    const ax = p[a * 3]!;
    const az = p[a * 3 + 2]!;
    const bx = p[b * 3]!;
    const bz = p[b * 3 + 2]!;
    const cx = p[c * 3]!;
    const cz = p[c * 3 + 2]!;
    const x = (ax + bx + cx) / 3;
    const z = (az + bz + cz) / 3;
    const about = patches.around(x, z);
    let polys: V[][] | null = null;
    if (about.length) {
      // most lie well apart, which sums alone tell; the roots only for the others
      const most = Math.max(Math.abs(ax - x) + Math.abs(az - z), Math.abs(bx - x) + Math.abs(bz - z), Math.abs(cx - x) + Math.abs(cz - z)) + 1e-3;
      let r = -1;
      for (const q of about) {
        if (Math.abs(q.x - x) > q.r + most || Math.abs(q.z - z) > q.r + most) continue;
        if (r < 0) r = Math.max(Math.hypot(ax - x, az - z), Math.hypot(bx - x, bz - z), Math.hypot(cx - x, cz - z));
        if (Math.hypot(q.x - x, q.z - z) > q.r + r) continue;
        polys = (polys ?? [[read(a), read(b), read(c)]]).flatMap((poly) => minus(poly, q.patch));
      }
    }
    const left: V[][] | null = polys;
    if (!left || (left.length === 1 && left[0]!.length === 3 && left[0]!.every((v, n) => v[0] === p[[a, b, c][n]! * 3] && v[2] === p[[a, b, c][n]! * 3 + 2]))) {
      keep?.push(a, b, c);
      continue;
    }
    keep ??= Array.from(index.subarray(0, k));
    for (const poly of left) {
      const ids = poly.map((v) => m.corner(...(v as Parameters<Mesh['corner']>)));
      for (let n = 1; n + 1 < ids.length; n++) m.tri(ids[0]!, ids[n]!, ids[n + 1]!);
    }
  }
  if (!keep) return [g];
  const out: Surface[] = [];
  if (keep.length) {
    const rest = new THREE.BufferGeometry(); // the same corners, fewer triangles
    for (const [name, of] of Object.entries(g.attributes)) rest.setAttribute(name, of);
    rest.setIndex(keep);
    out.push({ kind: '', geometry: rest });
  }
  m.to(out, '');
  return out.map((o) => o.geometry);
}

/** What of a flat piece lies outside a patch, in pieces without dents. */
function minus(poly: number[][], patch: Patch): number[][][] {
  const turn = patch.reduce((s, p, i) => s + p[0] * patch[(i + 1) % 4]![1] - patch[(i + 1) % 4]![0] * p[1], 0) < 0 ? -1 : 1;
  const out: number[][][] = [];
  let rest = poly;
  for (let i = 0; i < 4 && rest.length > 2; i++) {
    const [p, q] = [patch[i]!, patch[(i + 1) % 4]!];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-4) continue;
    // > 0 = inside of this side
    const d = rest.map((v) => (((q[0] - p[0]) * (v[2]! - p[1]) - (q[1] - p[1]) * (v[0]! - p[0])) * turn) / l);
    if (d.every((v) => v > -1e-4)) continue;
    if (d.every((v) => v < 1e-4)) return [poly]; // beside it
    const [inner, outer]: [number[][], number[][]] = [[], []];
    rest.forEach((v, n) => {
      const o = (n + 1) % rest.length;
      (d[n]! < 0 ? outer : inner).push(v);
      if (d[n]! < 0 !== d[o]! < 0) {
        const f = d[n]! / (d[n]! - d[o]!);
        const w = v.map((a, c) => a + (rest[o]![c]! - a) * f);
        inner.push(w);
        outer.push(w);
      }
    });
    if (outer.length > 2) out.push(outer);
    rest = inner;
  }
  return out;
}
