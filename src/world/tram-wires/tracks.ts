// The tracks that carry an overhead line, joined to long runs, and where along them something must hold it.
// Pure: only the map's lines. Each tile's runs come from its own lines alone, so whoever plans a neighbour finds the same.
import type { RailLine } from '../../core/types';
import { Squares, addTo, type Segment } from '../lines';
import { rounded } from '../tracks/lines';
import type { P2 } from '../tracks/mesh';


export const wired = (r: RailLine): boolean => /^(tram|light_rail)$/.test(r.class) && !r.tunnel && r.electrified !== 'no';

/** Which tracks carry a line, metres between two of its supports on the straight, the least in a curve, and how far the wire may leave the middle of its track there. */
export interface LineKind {
  wired: (r: RailLine) => boolean;
  apart: number;
  least: number;
  aside: number;
}
const TRAM: LineKind = { wired, apart: 28, least: 11, aside: 0.6 };

/** One track from end to end within its tile. */
export interface Run {
  /** Of the first of its lines. */
  id: string;
  tile: string;
  points: P2[];
  /** Metres along it, and the same counted in supports: a curve needs more of them. */
  at: number[];
  share: number[];
  long: number;
  /** In a depot: a contact wire is enough. */
  yard: boolean;
  /** Map ids of its lines on a bridge, by the piece they are. */
  bridge: (string | null)[];
  /** The first and last point lie on the border of the tile: the next one goes on there. */
  open: [boolean, boolean];
}

const dist = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const key = (p: P2): string => `${Math.round(p[0] * 5)},${Math.round(p[1] * 5)}`;

export function runsOf(tile: string, rails: readonly RailLine[], kind = TRAM, size = 500): Run[] {
  interface Part {
    id: string;
    points: P2[];
    bridge: (string | null)[];
    yard: boolean;
  }
  const parts: Part[] = [];
  for (const r of rails) {
    if (!kind.wired(r)) continue;
    const points = rounded(r.line).filter((p, i, all) => !i || dist(p, all[i - 1]!) > 1e-3);
    if (points.length > 1) parts.push({ id: r.id, points, bridge: points.slice(1).map(() => (r.bridge ? r.id : null)), yard: r.service === 'yard' });
  }
  parts.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.points[0]![0] - b.points[0]![0]));
  const turn = (p: Part): Part => ({ ...p, points: [...p.points].reverse(), bridge: [...p.bridge].reverse() });
  const leaves = (p: Part): P2 => {
    const [a, b] = [p.points[0]!, p.points[1]!];
    const l = dist(a, b);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  // two ends that meet alone and go straight on are one run
  const ends = (): Map<string, Part[]> => {
    const m = new Map<string, Part[]>();
    for (const p of list) for (const e of [p.points[0]!, p.points.at(-1)!]) m.set(key(e), [...(m.get(key(e)) ?? []), p]);
    return m;
  };
  let list = parts;
  for (let more = true; more; ) {
    more = false;
    for (const [k, two] of ends()) {
      const [a, b] = two;
      if (two.length !== 2 || !a || !b || a === b || a.yard !== b.yard) continue;
      const first = key(a.points.at(-1)!) === k ? a : turn(a);
      const then = key(b.points[0]!) === k ? b : turn(b);
      const [out, on] = [leaves(turn(first)), leaves(then)];
      if (out[0] * on[0] + out[1] * on[1] > -0.8) continue;
      list = [...list.filter((p) => p !== a && p !== b), { id: a.id < b.id ? a.id : b.id, points: [...first.points, ...then.points.slice(1)], bridge: [...first.bridge, ...then.bridge], yard: a.yard }];
      more = true;
      break;
    }
  }
  const border = (p: P2): boolean => p.some((v) => Math.abs(v / size - Math.round(v / size)) * size < 0.06);
  return list.map((p) => {
    const at = [0];
    for (let i = 1; i < p.points.length; i++) at.push(at[i - 1]! + dist(p.points[i - 1]!, p.points[i]!));
    const long = at.at(-1)!;
    const run: Run = { ...p, tile, at, share: [0], long, open: [border(p.points[0]!), border(p.points.at(-1)!)] };
    for (let i = 1; i < at.length; i++) {
      // how much the track turns within some metres: radius, and from it how far a straight wire may span
      const mid = (at[i]! + at[i - 1]!) / 2;
      const [a, b] = [placeAt(run, mid - 9), placeAt(run, mid + 9)];
      const angle = Math.acos(Math.max(-1, Math.min(1, a.ux * b.ux + a.uz * b.uz)));
      const radius = 18 / Math.max(angle, 1e-4);
      run.share.push(run.share[i - 1]! + (at[i]! - at[i - 1]!) / Math.min(kind.apart, Math.max(kind.least, Math.sqrt(8 * radius * kind.aside))));
    }
    return run;
  });
}

export interface Place {
  x: number;
  z: number;
  /** The way the track goes there. */
  ux: number;
  uz: number;
}
/** A point of a run, `s` metres along it. */
export function placeAt(r: Pick<Run, 'points' | 'at' | 'long'>, s: number): Place {
  const t = Math.max(0, Math.min(r.long, s));
  let [a, b] = [0, r.at.length - 1];
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (r.at[m]! <= t) a = m;
    else b = m;
  }
  const [p, q] = [r.points[a]!, r.points[b]!];
  const l = r.at[b]! - r.at[a]!;
  const f = (t - r.at[a]!) / l;
  return { x: p[0] + (q[0] - p[0]) * f, z: p[1] + (q[1] - p[1]) * f, ux: (q[0] - p[0]) / l, uz: (q[1] - p[1]) / l };
}
const between = (xs: readonly number[], ys: readonly number[], x: number): number => {
  let i = 1;
  while (i < xs.length - 1 && xs[i]! < x) i++;
  const [a, b] = [xs[i - 1]!, xs[i]!];
  return b - a < 1e-9 ? ys[i]! : ys[i - 1]! + ((ys[i]! - ys[i - 1]!) * Math.max(0, Math.min(1, (x - a) / (b - a))));
};

/** Where supports are missing on a run, metres along it, when `held` are there already; spread evenly between them. */
export function missing(r: Run, held: readonly number[]): number[] {
  const total = r.share.at(-1)!;
  const known = held.map((s) => between(r.at, r.share, s)).sort((a, b) => a - b);
  const want: number[] = [];
  if (!known.length) {
    const n = Math.round(total);
    if (!n && r.long < 12) return [];
    for (let k = 0; k < Math.max(1, n); k++) want.push(((k + 0.5) * total) / Math.max(1, n));
  } else {
    const end = (gap: number, at: (d: number) => number): void => {
      const n = Math.round(gap - 0.5);
      for (let k = 1; k <= n; k++) want.push(at((k * gap) / (n + 0.5)));
    };
    end(known[0]!, (d) => known[0]! - d);
    end(total - known.at(-1)!, (d) => known.at(-1)! + d);
    for (let i = 0; i + 1 < known.length; i++) {
      const gap = known[i + 1]! - known[i]!;
      const n = Math.round(gap) - 1;
      for (let k = 1; k <= n; k++) want.push(known[i]! + (k * gap) / (n + 1));
    }
  }
  return want.map((q) => between(r.share, r.at, q)).sort((a, b) => a - b);
}

type Bit = Segment & { run: Run; i: number };
/** All runs, to ask what lies across a line or near a point. */
export class Tracks {
  private squares = new Squares<Bit>(12);

  constructor(readonly runs: readonly Run[]) {
    for (const run of runs) for (let i = 0; i + 1 < run.points.length; i++) addTo(this.squares, { ax: run.points[i]![0], az: run.points[i]![1], bx: run.points[i + 1]![0], bz: run.points[i + 1]![1], run, i });
  }

  private near(x: number, z: number, r: number): Set<Bit> {
    const { squares: q } = this;
    const out = new Set<Bit>();
    for (let i = q.of(x - r); i <= q.of(x + r); i++) for (let j = q.of(z - r); j <= q.of(z + r); j++) for (const b of q.in(i, j)) out.add(b);
    return out;
  }

  /** Tracks that run about the same way and are crossed by the line through a place square to it: metres to its right (−uz, ux), nearest first out from 0. */
  across(p: Place, most: number): { t: number; run: Run; s: number }[] {
    const [nx, nz] = [-p.uz, p.ux];
    const out: { t: number; run: Run; s: number }[] = [];
    for (const b of this.near(p.x, p.z, most)) {
      const [dx, dz] = [b.bx - b.ax, b.bz - b.az];
      const l = Math.hypot(dx, dz);
      const along = (dx * p.ux + dz * p.uz) / l;
      if (Math.abs(along) < 0.9) continue;
      // both ends as metres ahead of the line
      const [ea, eb] = [(b.ax - p.x) * p.ux + (b.az - p.z) * p.uz, (b.bx - p.x) * p.ux + (b.bz - p.z) * p.uz];
      if (ea * eb > 0 || ea === eb) continue;
      const f = ea / (ea - eb);
      const t = (b.ax + dx * f - p.x) * nx + (b.az + dz * f - p.z) * nz;
      if (Math.abs(t) > most || out.some((o) => o.run === b.run && Math.abs(o.t - t) < 0.05)) continue;
      out.push({ t, run: b.run, s: b.run.at[b.i]! + l * f });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  /** Metres to the nearest track, up to `most`. */
  away(x: number, z: number, most: number): number {
    let least = most;
    for (const b of this.near(x, z, most)) {
      const [dx, dz] = [b.bx - b.ax, b.bz - b.az];
      const f = Math.max(0, Math.min(1, ((x - b.ax) * dx + (z - b.az) * dz) / (dx * dx + dz * dz || 1)));
      least = Math.min(least, Math.hypot(b.ax + dx * f - x, b.az + dz * f - z));
    }
    return least;
  }
}
