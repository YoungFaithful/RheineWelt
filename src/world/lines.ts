// Plane geometry look-ups over the map layer: nearest line, inside an outline. Pure.
import type { Bounds, RoadLine } from '../core/types';

export interface NearestLine {
  distance: number;
  /** Closest point on the centre line. */
  x: number;
  z: number;
  road: RoadLine;
}

export interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** Adds to the list that a map holds for a key. */
export function pushTo<K, V>(lists: Map<K, V[]>, key: K, value: V): void {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}

/** Bounds that hold nothing yet, for `grow`. */
export const noBounds = (): Bounds => ({ x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });

export function grow(b: Bounds, x: number, z: number): void {
  b.x0 = Math.min(b.x0, x);
  b.x1 = Math.max(b.x1, x);
  b.z0 = Math.min(b.z0, z);
  b.z1 = Math.max(b.z1, z);
}

/** Bounds of a list [x, z, x, z, …], or with `step` 3 of [x, y, z, …]. */
export function boundsOf(l: ArrayLike<number>, step: 2 | 3 = 2): Bounds {
  const b = noBounds();
  for (let i = 0; i + step <= l.length; i += step) grow(b, l[i]!, l[i + step - 1]!);
  return b;
}

const NONE: readonly never[] = [];

/** Things by the squares of a grid that they reach into. Asked thousands of times per tile: look-ups make no objects. */
export class Squares<T> {
  private cells = new Map<number, T[]>();

  constructor(private side: number) {}

  of(v: number): number {
    return Math.floor(v / this.side);
  }

  add(x0: number, x1: number, z0: number, z1: number, item: T): void {
    for (let i = this.of(x0); i <= this.of(x1); i++) for (let j = this.of(z0); j <= this.of(z1); j++) pushTo(this.cells, i * 100003 + j, item);
  }

  in(i: number, j: number): readonly T[] {
    return this.cells.get(i * 100003 + j) ?? NONE;
  }
}

/** The squares a few places reach into: says quickly that a point is at none of them. `more` = metres round the points of a place. */
export function spots(places: readonly { points: readonly { x: number; z: number }[]; more: number }[]): (x: number, z: number) => boolean {
  const squares = new Squares<true>(16);
  for (const { points, more } of places) {
    const b = noBounds();
    for (const p of points) grow(b, p.x, p.z);
    squares.add(b.x0 - more, b.x1 + more, b.z0 - more, b.z1 + more, true);
  }
  return (x, z) => squares.in(squares.of(x), squares.of(z)).length > 0;
}

/** How far along a stretch, from 0 to 1, the point nearest to (x, z) lies. */
export function placeOn(s: Segment, x: number, z: number): number {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  return Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
}

/** Length of a way on the map. */
export const measure = (pts: readonly { x: number; z: number }[]): number => pts.reduce((n, p, i) => (i ? n + Math.hypot(p.x - pts[i - 1]!.x, p.z - pts[i - 1]!.z) : 0), 0);

const CELL = 24;

export const addTo = <S extends Segment>(to: Squares<S>, s: S): void => to.add(Math.min(s.ax, s.bx), Math.max(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.az, s.bz), s);

/** Finds the nearest road centre line without walking through all of them. */
export class RoadIndex {
  private squares = new Squares<Segment & { road: RoadLine }>(CELL);

  constructor(roads: Iterable<RoadLine>) {
    for (const road of roads) {
      if (road.tunnel || (road.layer ?? 0) < 0) continue;
      const l = road.line;
      for (let i = 0; i + 3 < l.length; i += 2) addTo(this.squares, { ax: l[i]!, az: l[i + 1]!, bx: l[i + 2]!, bz: l[i + 3]!, road });
    }
  }

  /** Metres from a point to the edge of the nearest carriageway by mapped width, negative on one; Infinity when no middle line is within `reach`. */
  clearance(x: number, z: number, reach: number): number {
    let least = Infinity;
    const r = Math.ceil(reach / CELL);
    const cx = this.squares.of(x);
    const cz = this.squares.of(z);
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) {
        for (const s of this.squares.in(cx + i, cz + j)) {
          const t = placeOn(s, x, z);
          const d = Math.hypot(s.ax + (s.bx - s.ax) * t - x, s.az + (s.bz - s.az) * t - z);
          if (d <= reach) least = Math.min(least, d - (s.road.width ?? 6) / 2);
        }
      }
    }
    return least;
  }

  /** The nearest line within `reach` metres, or null. */
  nearest(x: number, z: number, reach: number): NearestLine | null {
    let best: NearestLine | null = null;
    const r = Math.ceil(reach / CELL);
    const cx = this.squares.of(x);
    const cz = this.squares.of(z);
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) {
        for (const s of this.squares.in(cx + i, cz + j)) {
          const t = placeOn(s, x, z);
          const px = s.ax + (s.bx - s.ax) * t;
          const pz = s.az + (s.bz - s.az) * t;
          const distance = Math.hypot(px - x, pz - z);
          if (distance <= reach && (!best || distance < best.distance)) best = { distance, x: px, z: pz, road: s.road };
        }
      }
    }
    return best;
  }
}

/** `ring` = [x, z, x, z, …], not closed. */
export function insideRing(x: number, z: number, ring: readonly number[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const zi = ring[i + 1]!;
    const zj = ring[j + 1]!;
    if (zi > z !== zj > z && x < ((ring[j]! - ring[i]!) * (z - zi)) / (zj - zi) + ring[i]!) inside = !inside;
  }
  return inside;
}

/** Is a point inside any of many outlines? */
export class RingIndex {
  private rings: (Bounds & { ring: readonly number[] })[] = [];
  /** Numbers of the outlines that reach into each square of 16 m. */
  private cells = new Map<number, number[]>();

  constructor(rings: Iterable<readonly number[]>) {
    for (const ring of rings) {
      const { x0, x1, z0, z1 } = boundsOf(ring);
      const n = this.rings.push({ x0, x1, z0, z1, ring }) - 1;
      for (let i = Math.floor(x0 / 16); i <= Math.floor(x1 / 16); i++) for (let j = Math.floor(z0 / 16); j <= Math.floor(z1 / 16); j++) pushTo(this.cells, i * 100003 + j, n);
    }
  }

  has(x: number, z: number): boolean {
    return this.at(x, z) >= 0;
  }

  /** The outline with this number. */
  ring(n: number): readonly number[] {
    return this.rings[n]!.ring;
  }

  /** Number of the first outline around a point, or −1. */
  at(x: number, z: number): number {
    for (const n of this.cells.get(Math.floor(x / 16) * 100003 + Math.floor(z / 16)) ?? NONE) {
      const r = this.rings[n]!;
      if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1 && insideRing(x, z, r.ring)) return n;
    }
    return -1;
  }
}
