// Where the tracks run: the mapped lines, and what the bare strips in roads.glb (tools/bake/roads_geom.py) say about them.
import type * as THREE from 'three';
import type { RailLine } from '../../core/types';
import { Grid, type P2, type Steps } from './mesh';

export type Line = Pick<RailLine, 'line'> & Partial<Pick<RailLine, 'class' | 'service' | 'bridge' | 'tunnel'>>;
/** Half the way between the middles of the two rails. */
export const RAIL_AT = 0.7525;

/** A piece of one edge of a baked rail: from a to b, heights, metres along the line, and the way across to its other edge. */
export interface Along {
  a: P2;
  b: P2;
  ya: number;
  yb: number;
  sa: number;
  sb: number;
  nx: number;
  nz: number;
}

/** The pieces of one edge of the strips a line was baked as: corners whose uv.x is `from`, with the edge at `to` beside it. */
export function* edgesOf(parts: readonly THREE.BufferGeometry[], from: number, to: number): Steps<Along[]> {
  const out: Along[] = [];
  const is = (a: number, b: number): boolean => Math.abs(a - b) < 0.003;
  for (const g of parts) {
    const [P, U, I] = [g.getAttribute('position'), g.getAttribute('uv'), g.index!];
    for (let k = 0; k + 2 < I.count; k += 3) {
      if (k % 6000 === 5997) yield;
      const v = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
      const edge = v.filter((i) => is(U.getX(i), from)).sort((a, b) => U.getY(a) - U.getY(b));
      const other = v.find((i) => is(U.getX(i), to));
      if (edge.length !== 2 || other === undefined) continue;
      const [a, b] = edge as [number, number];
      const [ax, az, bx, bz] = [P.getX(a), P.getZ(a), P.getX(b), P.getZ(b)];
      const long = Math.hypot(bx - ax, bz - az);
      if (long < 1e-3) continue;
      let [nx, nz] = [-(bz - az) / long, (bx - ax) / long];
      if ((P.getX(other) - ax) * nx + (P.getZ(other) - az) * nz < 0) [nx, nz] = [-nx, -nz];
      out.push({ a: [ax, az], b: [bx, bz], ya: P.getY(a), yb: P.getY(b), sa: U.getY(a), sb: U.getY(b), nx, nz });
    }
  }
  return out;
}

export const keyOf = (p: P2): string => `${Math.round(p[0] * 200)},${Math.round(p[1] * 200)}`;

/** At every corner the mean of the two pieces that meet there, so that neighbouring pieces close. */
export function mitres(edges: readonly Along[]): (p: P2, e: Along) => P2 {
  const at = new Map<string, Along[]>();
  for (const e of edges) {
    for (const p of [e.a, e.b]) {
      const k = keyOf(p);
      const list = at.get(k);
      if (list) list.push(e);
      else at.set(k, [e]);
    }
  }
  return (p, e) => {
    let [x, z] = [0, 0];
    for (const o of at.get(keyOf(p)) ?? [e]) {
      if (o.nx * e.nx + o.nz * e.nz < 0.7) continue;
      x += o.nx;
      z += o.nz;
    }
    const l = Math.hypot(x, z) || 1;
    return [x / l, z / l];
  };
}

/** Corners cut three times as in the bake (Chaikin), the ends stay. */
export function rounded(line: readonly number[]): P2[] {
  let p: P2[] = [];
  for (let k = 0; k + 1 < line.length; k += 2) p.push([line[k]!, line[k + 1]!]);
  for (let round = 0; round < 3 && p.length > 2; round++) {
    const q: P2[] = [p[0]!];
    for (let k = 0; k + 1 < p.length; k++) {
      const [a, b] = [p[k]!, p[k + 1]!];
      const at = (f: number): P2 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      if (k > 0) q.push(at(0.25));
      if (k + 2 < p.length) q.push(at(0.75));
    }
    q.push(p[p.length - 1]!);
    p = q;
  }
  return p;
}

interface Bit {
  x: number;
  z: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  line: Line;
}
/** The nearest point of the mapped tracks within 1.4 m, the way they run there, and which line it is. */
export type NearTrack = (x: number, z: number) => { at: P2; line: Line } | null;
export function nearestTrack(rails: readonly Line[], most = 1.4): NearTrack {
  const bits: Bit[] = [];
  for (const line of rails) {
    const p = rounded(line.line);
    for (let k = 0; k + 1 < p.length; k++) {
      const [[ax, az], [bx, bz]] = [p[k]!, p[k + 1]!];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
      for (let i = 0; i <= n; i++) bits.push({ x: ax + ((bx - ax) * i) / n, z: az + ((bz - az) * i) / n, ax, az, bx, bz, line });
    }
  }
  const grid = new Grid(Math.max(4, most + 1.5), bits);
  return (x, z) => {
    let best: ReturnType<NearTrack> = null;
    let d = most;
    for (const { ax, az, bx, bz, line } of grid.around(x, z)) {
      const dx = bx - ax;
      const dz = bz - az;
      const f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const ex = ax + dx * f - x;
      const ez = az + dz * f - z;
      if (Math.abs(ex) >= d || Math.abs(ez) >= d) continue;
      const e = Math.hypot(ex, ez);
      if (e < d) [best, d] = [{ at: [ax + dx * f, az + dz * f], line }, e];
    }
    return best;
  };
}

/** A baked rail and on which side of it the middle of its track lies: 1 = across it (`nx`, `nz`), −1 = behind it. */
export interface Sided {
  e: Along;
  side: number;
  line: Line;
}
/** `half` = from the edge that was read to the middle of the rail. Rails whose track cannot be told apart are left out. */
export function* sided(edges: readonly Along[], track: NearTrack, half: number): Steps<Sided[]> {
  const out: Sided[] = [];
  for (const [i, e] of edges.entries()) {
    if (i % 500 === 499) yield;
    const [x, z] = [(e.a[0] + e.b[0]) / 2 + e.nx * half, (e.a[1] + e.b[1]) / 2 + e.nz * half];
    // two tracks part here: the one that lies half a gauge away is meant
    for (const side of [1, -1]) {
      const [mx, mz] = [x + e.nx * RAIL_AT * side, z + e.nz * RAIL_AT * side];
      const c = track(mx, mz);
      if (c && Math.hypot(c.at[0] - mx, c.at[1] - mz) < 0.3) {
        out.push({ e, side, line: c.line });
        break;
      }
    }
  }
  return out;
}

/** Where one track becomes two: the tip of the blades and the two ways on, each as points from there. */
export interface Points {
  at: P2;
  ways: [P2[], P2[]];
  line: Line;
}
const LONG = 45;
export function pointsOf(rails: readonly Line[]): Points[] {
  interface Arm {
    way: P2[];
    d: P2;
    line: Line;
  }
  const at = new Map<string, { p: P2; arms: Arm[] }>();
  const key = (p: P2): string => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  for (const line of rails) {
    if (line.bridge || line.tunnel) continue;
    const p: P2[] = [];
    for (let k = 0; k + 1 < line.line.length; k += 2) p.push([line.line[k]!, line.line[k + 1]!]);
    p.forEach((c, i) => {
      const spot = at.get(key(c)) ?? { p: c, arms: [] };
      at.set(key(c), spot);
      for (const step of [-1, 1]) {
        const way: P2[] = [c];
        let long = 0;
        for (let k = i + step; k >= 0 && k < p.length && long < LONG; k += step) {
          long += Math.hypot(p[k]![0] - way[way.length - 1]![0], p[k]![1] - way[way.length - 1]![1]);
          way.push(p[k]!);
        }
        if (long < 0.5) continue;
        const ahead = along(way, Math.min(6, long));
        const l = Math.hypot(ahead[0] - c[0], ahead[1] - c[1]) || 1;
        spot.arms.push({ way, d: [(ahead[0] - c[0]) / l, (ahead[1] - c[1]) / l], line });
      }
    });
  }
  const out: Points[] = [];
  for (const { p, arms } of at.values()) {
    if (arms.length !== 3) continue;
    const pairs = ([[0, 1], [0, 2], [1, 2]] as const).map(([i, j]) => ({ i, j, cos: arms[i]!.d[0] * arms[j]!.d[0] + arms[i]!.d[1] * arms[j]!.d[1] })).sort((a, b) => b.cos - a.cos);
    const best = pairs[0]!;
    if (best.cos < 0.8) continue;
    // a way that ends soon (the next line goes on there) is followed straight on: only the first metres count
    out.push({ at: p, ways: [arms[best.i]!.way, arms[best.j]!.way], line: arms[best.i]!.line });
  }
  return out;
}

/** The point `s` metres along a line of points; beyond its end straight on. */
export function along(way: readonly P2[], s: number): P2 {
  for (let k = 0; k + 1 < way.length; k++) {
    const [a, b] = [way[k]!, way[k + 1]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= l || k + 2 === way.length) return l ? [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l] : a;
    s -= l;
  }
  return way[0]!;
}

/** Pieces no longer than `most`. */
export const divided = (edges: readonly Along[], most: (e: Along) => number): Along[] => edges.flatMap((e) => {
  const n = Math.ceil((e.sb - e.sa) / most(e) - 1e-6);
  if (n <= 1) return [e];
  const at = (a: number, b: number, k: number): number => a + ((b - a) * k) / n;
  return Array.from({ length: n }, (_, k): Along => ({
    ...e, a: [at(e.a[0], e.b[0], k), at(e.a[1], e.b[1], k)], b: [at(e.a[0], e.b[0], k + 1), at(e.a[1], e.b[1], k + 1)],
    ya: at(e.ya, e.yb, k), yb: at(e.ya, e.yb, k + 1), sa: at(e.sa, e.sb, k), sb: at(e.sa, e.sb, k + 1),
  }));
});
