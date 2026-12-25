// Plane geometry shared by the placement of street furniture and parked cars. Pure.
import type { KerbLine } from '../../core/types';

/** A fixed number 0..1 from a place: the same world on every visit. */
export function hash(a: number, b = 0): number {
  const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/** Heading whose front (−z) looks along (dx, dz). */
export const face = (dx: number, dz: number): number => Math.atan2(-dx, -dz);
/** Heading whose +x axis runs along (ux, uz): fences and walls. */
export const along = (ux: number, uz: number): number => Math.atan2(-uz, ux);

/** A rectangle on the ground: half sizes across (x) and front to back (z), turned like a model. */
export interface Rect {
  x: number;
  z: number;
  hx: number;
  hz: number;
  r: number;
}
export function rectPoint(q: Rect, u: number, v: number): [number, number] {
  const [c, s] = [Math.cos(q.r), Math.sin(q.r)];
  return [q.x + c * u + s * v, q.z - s * u + c * v];
}
export const rectCorners = (q: Rect, grow = 0): [number, number][] =>
  ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => rectPoint(q, a * (q.hx + grow), b * (q.hz + grow)));

/** Points over the whole rectangle, at most `step` apart, borders included. */
export function rectSamples(q: Rect, step = 0.4): [number, number][] {
  const out: [number, number][] = [];
  const nu = Math.max(1, Math.ceil((2 * q.hx) / step));
  const nv = Math.max(1, Math.ceil((2 * q.hz) / step));
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) out.push(rectPoint(q, -q.hx + (2 * q.hx * i) / nu, -q.hz + (2 * q.hz * j) / nv));
  return out;
}

/** Do two rectangles come closer than `gap`? (Separating axes; corners count slightly early.) */
export function rectsTouch(a: Rect, b: Rect, gap = 0): boolean {
  const reach = Math.hypot(a.hx, a.hz) + Math.hypot(b.hx, b.hz) + gap;
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  if (dx * dx + dz * dz > reach * reach) return false;
  for (const q of [a, b]) {
    const [c, s] = [Math.cos(q.r), Math.sin(q.r)];
    for (const [ax, az] of [[c, -s], [s, c]] as const) {
      const span = (p: Rect): number => Math.abs((Math.cos(p.r) * ax - Math.sin(p.r) * az) * p.hx) + Math.abs((Math.sin(p.r) * ax + Math.cos(p.r) * az) * p.hz);
      if (Math.abs(dx * ax + dz * az) > span(a) + span(b) + gap) return false;
    }
  }
  return true;
}

export function pointToSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** What already stands somewhere. */
export class Taken {
  private cells = new Map<number, Rect[]>();
  private static CELL = 8;

  add(q: Rect): void {
    const reach = Math.hypot(q.hx, q.hz);
    const C = Taken.CELL;
    for (let i = Math.floor((q.x - reach) / C); i <= Math.floor((q.x + reach) / C); i++) {
      for (let j = Math.floor((q.z - reach) / C); j <= Math.floor((q.z + reach) / C); j++) {
        const list = this.cells.get(i * 100003 + j);
        if (list) list.push(q);
        else this.cells.set(i * 100003 + j, [q]);
      }
    }
  }

  touches(q: Rect, gap = 0): boolean {
    const reach = Math.hypot(q.hx, q.hz) + gap;
    const C = Taken.CELL;
    for (let i = Math.floor((q.x - reach) / C); i <= Math.floor((q.x + reach) / C); i++) {
      for (let j = Math.floor((q.z - reach) / C); j <= Math.floor((q.z + reach) / C); j++) {
        for (const o of this.cells.get(i * 100003 + j) ?? []) if (rectsTouch(q, o, gap)) return true;
      }
    }
    return false;
  }
}

/** A point on a run of kerb stones. (nx, nz) points away from the road. */
export interface KerbPoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
  /** Metres of raised ground behind. */
  depth: number;
  /** Metres along its line. */
  at: number;
  /** Why the kerb is lowered here, or null. */
  drop: string | null;
  kerb: KerbLine;
}

/** All kerbs as points every half metre. */
export class KerbIndex {
  static readonly STEP = 0.5;
  readonly runs: KerbPoint[][] = [];
  private cells = new Map<number, KerbPoint[]>();
  private static CELL = 6;

  constructor(kerbs: readonly KerbLine[]) {
    for (const k of kerbs) {
      const run: KerbPoint[] = [];
      let at = 0;
      let next = 0;
      for (let i = 0; i * 2 + 3 < k.line.length; i++) {
        const [ax, az, bx, bz] = [k.line[i * 2]!, k.line[i * 2 + 1]!, k.line[i * 2 + 2]!, k.line[i * 2 + 3]!];
        const l = Math.hypot(bx - ax, bz - az);
        if (l < 1e-6) continue;
        const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
        for (; next <= at + l; next += KerbIndex.STEP) {
          const t = (next - at) / l;
          const drop = k.drops.find(([from, to]) => next >= from - 0.3 && next <= to + 0.3)?.[2] ?? null;
          run.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, nx: -uz, nz: ux, depth: k.depth[i]! + (k.depth[i + 1]! - k.depth[i]!) * t, at: next, drop, kerb: k });
        }
        at += l;
      }
      this.runs.push(run);
      for (const p of run) {
        const key = Math.floor(p.x / KerbIndex.CELL) * 100003 + Math.floor(p.z / KerbIndex.CELL);
        const list = this.cells.get(key);
        if (list) list.push(p);
        else this.cells.set(key, [p]);
      }
    }
  }

  /** Kerb points within `reach`, nearest first. */
  near(x: number, z: number, reach: number): { p: KerbPoint; d: number }[] {
    const out: { p: KerbPoint; d: number }[] = [];
    const C = KerbIndex.CELL;
    for (let i = Math.floor((x - reach) / C); i <= Math.floor((x + reach) / C); i++) {
      for (let j = Math.floor((z - reach) / C); j <= Math.floor((z + reach) / C); j++) {
        for (const p of this.cells.get(i * 100003 + j) ?? []) {
          const d = Math.hypot(p.x - x, p.z - z);
          if (d <= reach) out.push({ p, d });
        }
      }
    }
    return out.sort((a, b) => a.d - b.d);
  }

  nearest(x: number, z: number, reach: number): { p: KerbPoint; d: number } | null {
    return this.near(x, z, reach)[0] ?? null;
  }
}
