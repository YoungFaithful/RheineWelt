// Which street a painted mark belongs to: bars that make up a crossing or a give-way line are taken
// together, and their street is the one that runs across the row, not simply the nearest one.
import type { StreetWear, Way } from './rule';

/** Corners (x, z) and triangles of all marks of one kind in a tile. */
export interface MarkShape {
  count: number;
  x(v: number): number;
  z(v: number): number;
  index: ArrayLike<number>;
}
export interface MarkOwner {
  way: Way;
  /** A line along the street: it lies between the wheel tracks and is worn evenly. */
  along: boolean;
}

interface Mark { x: number; z: number; long: number; wide: number; ax: number; az: number; corners: number[] }

/** Direction, length and width of a cloud of points. */
function shapeOf(m: MarkShape, corners: readonly number[]): Omit<Mark, 'corners'> {
  let [x, z] = [0, 0];
  for (const v of corners) [x, z] = [x + m.x(v) / corners.length, z + m.z(v) / corners.length];
  let [xx, xz, zz] = [0, 0, 0];
  for (const v of corners) {
    const [dx, dz] = [m.x(v) - x, m.z(v) - z];
    [xx, xz, zz] = [xx + dx * dx, xz + dx * dz, zz + dz * dz];
  }
  const a = 0.5 * Math.atan2(2 * xz, xx - zz);
  const [ax, az] = [Math.cos(a), Math.sin(a)];
  let [l0, l1, w0, w1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const v of corners) {
    const [dx, dz] = [m.x(v) - x, m.z(v) - z];
    const [l, w] = [dx * ax + dz * az, dz * ax - dx * az];
    [l0, l1, w0, w1] = [Math.min(l0, l), Math.max(l1, l), Math.min(w0, w), Math.max(w1, w)];
  }
  return { x, z, ax, az, long: l1 - l0, wide: w1 - w0 };
}

/** Connected pieces of paint. */
export function marksOf(m: MarkShape): Mark[] {
  const up = Int32Array.from({ length: m.count }, (_, i) => i);
  const root = (v: number): number => {
    while (up[v] !== v) v = up[v] = up[up[v]!]!;
    return v;
  };
  for (let i = 0; i < m.index.length; i += 3) {
    up[root(m.index[i]!)] = root(m.index[i + 1]!);
    up[root(m.index[i + 1]!)] = root(m.index[i + 2]!);
  }
  const groups = new Map<number, Set<number>>();
  for (let i = 0; i < m.index.length; i++) {
    const v = m.index[i]!;
    const r = root(v);
    const g = groups.get(r);
    if (g) g.add(v);
    else groups.set(r, new Set([v]));
  }
  return [...groups.values()].map((g) => ({ ...shapeOf(m, [...g]), corners: [...g] }));
}

/** Tells the lanes where the lines along the street are really painted. */
export function readLines(wear: StreetWear, m: MarkShape): void {
  for (const k of marksOf(m)) if (k.long > 1.5 && k.wide < 0.4) wear.painted(k.x, k.z, k.ax, k.az);
}

/** The street of every corner of these marks; `null` where none is near. */
export function ownersOf(wear: StreetWear, m: MarkShape, kind: string): (MarkOwner | null)[] {
  const out = new Array<MarkOwner | null>(m.count).fill(null);
  const all = marksOf(m);
  const give = (k: Mark, way: Way | null, along: boolean): void => {
    if (way) for (const v of k.corners) out[v] = { way, along };
  };
  const nearest = (k: Mark): void => {
    const way = wear.ownerAt(k.x, k.z);
    give(k, way, !!way && k.long > k.wide * 2.5 && kind.startsWith('line') && Math.abs(wear.cosine(way, wear.at(way, k.x, k.z, true).along, k.ax, k.az)) > 0.5);
  };
  if (kind !== 'area') {
    for (const k of all) {
      const way = kind.startsWith('line') && k.long > k.wide * 2.5 ? wear.acrossAt(k.x, k.z, k.ax, k.az) : null;
      const own = way && wear.ownerAt(k.x, k.z);
      if (way && way === own) give(k, way, false);
      else nearest(k);
    }
    return out;
  }
  // rows of bars: neighbours less than a metre apart
  const cells = new Map<string, number[]>();
  const key = (x: number, z: number): string => `${Math.floor(x / 1.1)}_${Math.floor(z / 1.1)}`;
  const bar = all.map((k) => k.long < 4.7 && k.wide < 0.75);
  all.forEach((k, i) => bar[i] && cells.set(key(k.x, k.z), [...(cells.get(key(k.x, k.z)) ?? []), i]));
  const seen = new Set<number>();
  all.forEach((k, i) => {
    if (seen.has(i)) return;
    const row = [i];
    seen.add(i);
    if (bar[i]) for (const a of row) for (let dx = -1.1; dx < 2; dx += 1.1) for (let dz = -1.1; dz < 2; dz += 1.1) {
      const c = all[a]!;
      for (const b of cells.get(key(c.x + dx, c.z + dz)) ?? []) {
        if (seen.has(b) || Math.hypot(all[b]!.x - c.x, all[b]!.z - c.z) > 1.1) continue;
        seen.add(b);
        row.push(b);
      }
    }
    // the row's direction comes from the middles of its bars, a single long bar has its own
    const middle = row.map((r) => all[r]!);
    const s = row.length > 2 ? shapeOf({ count: row.length, x: (v) => middle[v]!.x, z: (v) => middle[v]!.z, index: [] }, middle.map((_, v) => v)) : k;
    const way = s.long > s.wide * 1.5 ? wear.acrossAt(s.x, s.z, s.ax, s.az) : null;
    for (const r of middle) if (way) give(r, way, false);
    else nearest(r);
  });
  return out;
}
