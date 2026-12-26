// A part of the town closed to vehicles for a while: a market, a parade, a race (docs/contracts/calendar.md, "Closed streets").
// Only the shapes, without three.js. Who keeps out: src/traffic/index.ts (cars, buses, bicycles, trams), src/world/roads.ts
// (the way the player is shown), src/player/parked.ts (parked cars). Who closes and opens: src/game/events/closures.ts.
import type { RoadLine } from '../core/types';

/** What an event's file says in `closed`. World metres. */
export interface ClosedStreets {
  /** Pieces of streets by their name on the map, each between two places (whole carriageways, both if there are two within `wide` metres of the line). */
  streets?: { name: string; from: [number, number]; to: [number, number]; wide?: number }[];
  /** Outlines, [x, z, x, z, …], not closed. */
  areas?: number[][];
  /** Trams end before it and go on behind it. Without it they run through. */
  trams?: boolean;
  /** Parked cars may stay. Without it they are away for as long as it lasts. */
  parked?: boolean;
  /** Only from code: every road at a place for which this is true (what the river covers). */
  where?: (x: number, z: number) => boolean;
}

interface Strip {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
}

/** Metres beside a carriageway that are closed with it: parked cars, the gutter. */
const BESIDE = 2.5;
/** Metres either side of the line from → to in which a street's carriageways are looked for. */
const WIDE = 25;
/** Metres between two looks along a line. */
const STEP = 2;

/** Every few metres of a straight line, both ends included. */
export function someOn(ax: number, az: number, bx: number, bz: number, test: (x: number, z: number) => boolean): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
  for (let k = 0; k <= n; k++) if (test(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) return true;
  return false;
}

export class Closure {
  readonly trams: boolean;
  readonly parked: boolean;
  private strips: Strip[] = [];
  private areas: number[][];
  private where: ((x: number, z: number) => boolean) | null;
  private box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };

  constructor(readonly id: string, spec: ClosedStreets, roads: Iterable<RoadLine> = []) {
    this.trams = spec.trams === true;
    this.parked = spec.parked === true;
    this.areas = spec.areas ?? [];
    this.where = spec.where ?? null;
    if (this.where) this.box = { x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity };
    const streets = spec.streets ?? [];
    if (streets.length) for (const r of roads) for (const s of streets) if (r.name === s.name && !under(r)) this.take(r, s);
    const grow = (x: number, z: number, by: number): void => {
      const b = this.box;
      [b.x0, b.x1, b.z0, b.z1] = [Math.min(b.x0, x - by), Math.max(b.x1, x + by), Math.min(b.z0, z - by), Math.max(b.z1, z + by)];
    };
    for (const s of this.strips) (grow(s.ax, s.az, s.half), grow(s.bx, s.bz, s.half));
    for (const a of this.areas) for (let i = 0; i + 1 < a.length; i += 2) grow(a[i]!, a[i + 1]!, 0);
  }

  /** Nothing of it was found on the map. */
  get empty(): boolean {
    return !this.strips.length && !this.areas.length && !this.where;
  }

  private take(r: RoadLine, s: NonNullable<ClosedStreets['streets']>[number]): void {
    const [dx, dz] = [s.to[0] - s.from[0], s.to[1] - s.from[1]];
    const len = Math.hypot(dx, dz) || 1;
    const [ux, uz] = [dx / len, dz / len];
    const l = r.line;
    for (let i = 0; i + 3 < l.length; i += 2) {
      // only what lies between the two places, and beside the line between them
      const [a, b] = [i, i + 2].map((k) => ({ t: (l[k]! - s.from[0]) * ux + (l[k + 1]! - s.from[1]) * uz, off: Math.abs((l[k]! - s.from[0]) * uz - (l[k + 1]! - s.from[1]) * ux) })) as [{ t: number; off: number }, { t: number; off: number }];
      if (Math.min(a.off, b.off) > (s.wide ?? WIDE)) continue;
      const at = (t: number): number => (b.t === a.t ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))));
      if (Math.max(a.t, b.t) < 0 || Math.min(a.t, b.t) > len) continue;
      const [k0, k1] = a.t <= b.t ? [at(0), at(len)] : [at(len), at(0)];
      const p = (k: number): [number, number] => [l[i]! + (l[i + 2]! - l[i]!) * k, l[i + 1]! + (l[i + 3]! - l[i + 1]!) * k];
      const [[ax, az], [bx, bz]] = [p(k0), p(k1)];
      this.strips.push({ ax, az, bx, bz, half: r.width / 2 + BESIDE });
    }
  }

  inside(x: number, z: number): boolean {
    const b = this.box;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) return false;
    return !!this.where?.(x, z) || this.areas.some((a) => within(a, x, z)) || this.strips.some((s) => {
      const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(s.ax + dx * t - x, s.az + dz * t - z) < s.half;
    });
  }

  /** Does this straight piece of road lead through it? */
  crosses(ax: number, az: number, bx: number, bz: number): boolean {
    const b = this.box;
    if (Math.max(ax, bx) < b.x0 || Math.min(ax, bx) > b.x1 || Math.max(az, bz) < b.z0 || Math.min(az, bz) > b.z1) return false;
    return someOn(ax, az, bx, bz, (x, z) => this.inside(x, z));
  }
}

/** A road below the ground is not touched by what happens above it. */
export const under = (r: { tunnel?: true; layer?: number }): boolean => r.tunnel === true || (r.layer ?? 0) < 0;

function within(ring: readonly number[], x: number, z: number): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) odd = !odd;
  }
  return odd;
}

/** What does not fit in the `closed` of a file; empty = all is well. */
export function wrongClosed(c: Partial<ClosedStreets>): string[] {
  const out: string[] = [];
  const place = (p: unknown): boolean => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  if (!c || typeof c !== 'object' || !(c.streets?.length || c.areas?.length)) return ['needs "streets" or "areas"'];
  for (const s of c.streets ?? []) if (!s.name || !place(s.from) || !place(s.to)) out.push('each of "streets" needs "name", "from" [x, z] and "to" [x, z]');
  for (const a of c.areas ?? []) if (!Array.isArray(a) || a.length < 6 || a.length % 2 || !a.every(Number.isFinite)) out.push('each of "areas" must be [x, z, x, z, …] with three corners or more');
  return out;
}
