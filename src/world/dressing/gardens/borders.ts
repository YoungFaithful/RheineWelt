// The borders between plots as straight lines: the steps of the grid (plots.ts) are followed, every corner is moved onto the
// line where both claims are equal, and what then lies in one line becomes one line. Each border comes once. Pure.
import type { Site } from '../site';
import { Surface } from '../surface-map';
import { Cell, at, claim, climb, inAxes, type Home, type Plots } from './plots';

export interface Border {
  /** Whose it is, and on the other side: a home, 0 = open land, −1 = a way. */
  n: number;
  m: number;
  /** [x, z, …] */
  line: number[];
}

const OPEN = 0;
const WAY = -1;

/** Lines that are there already, to keep clear of and to end at. */
export class Lines {
  private cells = new Map<number, [number, number, number, number, number][]>();
  private count = 0;
  private gone = new Set<number>();
  private static CELL = 4;

  /** Gives the number of the line, to take it out again or to look past it. */
  add(line: readonly number[]): number {
    const n = this.count++;
    const C = Lines.CELL;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const s: [number, number, number, number, number] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!, n];
      for (let a = Math.floor(Math.min(s[0], s[2]) / C); a <= Math.floor(Math.max(s[0], s[2]) / C); a++) {
        for (let b = Math.floor(Math.min(s[1], s[3]) / C); b <= Math.floor(Math.max(s[1], s[3]) / C); b++) {
          const k = a * 100003 + b;
          const list = this.cells.get(k);
          if (list) list.push(s);
          else this.cells.set(k, [s]);
        }
      }
    }
    return n;
  }
  /** Every piece from point to point. */
  *all(): Iterable<number[]> {
    const seen = new Set<unknown>();
    for (const c of this.cells.values()) for (const s of c) if (!seen.has(s) && !this.gone.has(s[4])) yield (seen.add(s), s.slice(0, 4));
  }
  remove(n: number): void {
    this.gone.add(n);
  }
  /** Metres to the nearest; more than `reach` counts as Infinity. */
  distance(x: number, z: number, reach: number, but = -1): number {
    const C = Lines.CELL;
    let least = reach;
    for (let a = Math.floor((x - reach) / C); a <= Math.floor((x + reach) / C); a++) {
      for (let b = Math.floor((z - reach) / C); b <= Math.floor((z + reach) / C); b++) {
        for (const [ax, az, bx, bz, n] of this.cells.get(a * 100003 + b) ?? []) {
          if (n === but || this.gone.has(n)) continue;
          const [dx, dz] = [bx - ax, bz - az];
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          least = Math.min(least, Math.hypot(x - ax - dx * t, z - az - dz * t));
        }
      }
    }
    return least < reach ? least : Infinity;
  }
}

/** Borders of the homes in `of`; `tidy` = in straight runs with a few corners (switch `straightFences`). */
export function findBorders(p: Plots, site: Site, of: readonly Home[], fences: Lines, tidy = false): Border[] {
  const { n: N, owner, cell } = p;
  const W = N + 1;
  const spots = new Map<number, [number, number]>();
  /** A corner of the grid, moved onto the border it stands for. */
  const spot = (c: number): [number, number] => {
    let s = spots.get(c);
    if (!s) spots.set(c, (s = solve(c % W, Math.floor(c / W))));
    return s;
  };
  function solve(i: number, j: number): [number, number] {
    const [x0, z0] = [p.x0 + i, p.z0 + j];
    const round = [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]].map(([a, b]) => (a! >= 0 && b! >= 0 && a! < N && b! < N ? owner[b! * N + a!]! : 0));
    const sides = [...new Set(round)].filter((o) => o > 0).sort((a, b) => a - b).map((o) => p.homes[o - 1]!);
    let [x, z] = [x0, z0];
    if (sides.length === 1 && round.includes(0)) {
      // the end of a home's reach
      const h = sides[0]!;
      const [u, w] = inAxes(h, x, z);
      const [du, dw] = [Math.sign(u) * (h.a + h.side) - u, Math.sign(w) * (h.b + (w > 0 ? h.front : h.back)) - w];
      if (Math.abs(du) < 1.1) [x, z] = [x + h.sx * du, z + h.sz * du];
      if (Math.abs(dw) < 1.1) [x, z] = [x + h.fx * dw, z + h.fz * dw];
      return [x, z];
    }
    if (sides.length < 2) return [x, z];
    const [A, B, C] = sides as [Home, Home, Home | undefined];
    for (let k = 0; k < 4; k++) {
      const [ga, gb] = [climb(A, x, z), climb(B, x, z)];
      const f = claim(A, x, z, false) - claim(B, x, z, false);
      const [px, pz] = [ga[0] - gb[0], ga[1] - gb[1]];
      if (C) {
        const gc = climb(C, x, z);
        const e = claim(A, x, z, false) - claim(C, x, z, false);
        const [qx, qz] = [ga[0] - gc[0], ga[1] - gc[1]];
        const det = px * qz - pz * qx;
        if (Math.abs(det) > 0.5) {
          [x, z] = [x - (f * qz - e * pz) / det, z - (px * e - qx * f) / det];
          continue;
        }
      }
      const l = px * px + pz * pz;
      if (l < 0.2) break;
      [x, z] = [x - (f * px) / l, z - (f * pz) / l];
    }
    if (Math.hypot(x - x0, z - z0) < 1.7) return [x, z];
    return (tidy && rim(sides, x0, z0)) || [x0, z0];
  }
  /** Where the claims are not equal, one of the homes is at the end of its reach there: the nearest such edge, a straight line. */
  function rim(sides: readonly Home[], x: number, z: number): [number, number] | null {
    let [best, to] = [1.2, null as [number, number] | null];
    for (const h of sides) {
      const [u, w] = inAxes(h, x, z);
      const [du, dw] = [Math.sign(u) * (h.a + h.side) - u, Math.sign(w) * (h.b + (w > 0 ? h.front : h.back)) - w];
      if (Math.abs(du) < best) [best, to] = [Math.abs(du), [x + h.sx * du, z + h.sz * du]];
      if (Math.abs(dw) < best) [best, to] = [Math.abs(dw), [x + h.fx * dw, z + h.fz * dw]];
    }
    return to;
  }

  const out: Border[] = [];
  for (const h of of) {
    const groups = new Map<number, [number, number][]>();
    const r = Math.ceil(Math.hypot(h.a + h.side, h.b + Math.max(h.back, h.front))) + 1;
    const [ci, cj] = [Math.floor(h.x - p.x0), Math.floor(h.z - p.z0)];
    for (let j = Math.max(1, cj - r); j <= Math.min(N - 2, cj + r); j++) {
      for (let i = Math.max(1, ci - r); i <= Math.min(N - 2, ci + r); i++) {
        const k = j * N + i;
        if (owner[k] !== h.n || cell[k] === Cell.fence) continue;
        for (const [q, a, b] of [[k - N, j * W + i, j * W + i + 1], [k + N, (j + 1) * W + i, (j + 1) * W + i + 1], [k - 1, j * W + i, (j + 1) * W + i], [k + 1, j * W + i + 1, (j + 1) * W + i + 1]] as const) {
          const o = owner[q]!;
          if (o === h.n || cell[q] === Cell.fence) continue;
          let m = o;
          if (o === 0) {
            if (cell[q] === Cell.open) m = OPEN;
            else if (cell[q] === Cell.shut) {
              const s = site.surface.at(p.x0 + (q % N) + 0.5, p.z0 + Math.floor(q / N) + 0.5);
              if (s !== Surface.pavement && s !== Surface.path && s !== Surface.verge && s !== Surface.kerb) continue;
              m = WAY;
            } else continue;
          } else if (o < h.n) continue; // the neighbour brings it
          const list = groups.get(m);
          if (list) list.push([a, b]);
          else groups.set(m, [[a, b]]);
        }
      }
    }
    for (const [m, edges] of groups) {
      for (const chain of chains(edges)) {
        // a border with a neighbour is exact; the rim of a way follows the steps of the grid and is smoothed first
        let line = m > 0 ? straight(blunt(chain.map(spot)), 0.5) : straight(smooth(blunt(chain.map(spot))), 0.3);
        if (tidy) line = fewCorners(line);
        if (m === WAY) line = inward(line, h, 0.45);
        line = reachOut(line);
        out.push(...cut(line).map((l) => ({ n: h.n, m, line: l })));
      }
    }
  }
  return out;

  /** Something a fence ends at. */
  function hard(x: number, z: number): boolean {
    return site.surface.at(x, z) !== Surface.none || site.houses.has(x, z) || fences.distance(x, z, 0.12) < 0.12;
  }
  /** Both ends go on to the wall, the pavement or the fence in front of them. */
  function reachOut(line: [number, number][]): [number, number][] {
    for (const [e, i] of [[0, 1], [line.length - 1, line.length - 2]] as const) {
      const [p0, p1] = [line[e], line[i]];
      if (!p0 || !p1) continue;
      const l = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]);
      if (l < 0.3) continue;
      const [ux, uz] = [(p0[0] - p1[0]) / l, (p0[1] - p1[1]) / l];
      for (let d = 0; d < 2; d += 0.1) {
        if (!hard(p0[0] + ux * d, p0[1] + uz * d)) continue;
        // not into a pavement, but up to a wall
        const back = site.houses.has(p0[0] + ux * d, p0[1] + uz * d) ? 0.02 : 0.16;
        line[e] = [p0[0] + ux * (d - back), p0[1] + uz * (d - back)];
        break;
      }
    }
    return line;
  }
  /** Leaves out what would stand in a house, on paving or beside a fence that is there. */
  function cut(line: readonly [number, number][]): number[][] {
    const parts: number[][] = [];
    let part: number[] = [];
    const end = (): void => {
      if (part.length >= 4) {
        let l = 0;
        for (let i = 0; i + 3 < part.length; i += 2) l += Math.hypot(part[i + 2]! - part[i]!, part[i + 3]! - part[i + 1]!);
        if (l > 0.9) parts.push(part);
      }
      part = [];
    };
    for (let i = 0; i + 1 < line.length; i++) {
      const [[ax, az], [bx, bz]] = [line[i]!, line[i + 1]!];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const steps = Math.max(1, Math.round(l / 0.4));
      const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
      let from = -1;
      for (let s = 0; s <= steps; s++) {
        const good = s < steps && free(ax + (ux * l * (s + 0.5)) / steps, az + (uz * l * (s + 0.5)) / steps, s === 0 && i === 0, s === steps - 1 && i + 2 === line.length);
        const [x, z] = [ax + (ux * l * s) / steps, az + (uz * l * s) / steps];
        if (good && from < 0) {
          from = s;
          if (!part.length) part.push(x, z);
        } else if (!good && from >= 0) {
          part.push(x, z);
          from = -1;
          if (s < steps) end();
        } else if (!good) end();
      }
    }
    end();
    return parts;
  }
  function free(x: number, z: number, first: boolean, last: boolean): boolean {
    const k = at(p, x, z);
    if (k < 0 || site.houses.has(x, z) || site.surface.at(x, z) !== Surface.none) return false;
    // where it meets another fence at its end it may touch it
    return first || last || fences.distance(x, z, 0.55) === Infinity;
  }
}

/** Edges of the grid joined to lines. */
function chains(edges: readonly [number, number][]): number[][] {
  const next = new Map<number, number[]>();
  edges.forEach(([a, b], i) => {
    for (const c of [a, b]) {
      const l = next.get(c);
      if (l) l.push(i);
      else next.set(c, [i]);
    }
  });
  const used = new Uint8Array(edges.length);
  const out: number[][] = [];
  const follow = (from: number): void => {
    const line = [from];
    for (let c = from; ; ) {
      const e = next.get(c)!.find((i) => !used[i]);
      if (e === undefined) break;
      used[e] = 1;
      c = edges[e]![0] === c ? edges[e]![1] : edges[e]![0];
      line.push(c);
      if (next.get(c)!.length !== 2) break;
    }
    if (line.length > 1) out.push(line);
  };
  for (const [c, l] of next) if (l.length !== 2) for (let i = 0; i < l.length; i++) follow(c);
  for (const [i, e] of edges.entries()) if (!used[i]) follow(e[0]);
  return out;
}

/** Rounds the steps of the grid off; the ends stay. */
function smooth(line: [number, number][]): [number, number][] {
  if (line.length < 4) return line;
  return line.map((q, i) => {
    const r = Math.min(3, i, line.length - 1 - i);
    if (!r) return q;
    let [x, z] = [0, 0];
    for (let k = i - r; k <= i + r; k++) [x, z] = [x + line[k]![0], z + line[k]![1]];
    return [x / (2 * r + 1), z / (2 * r + 1)];
  });
}

/** Takes the spikes out: a border never turns back on itself. */
function blunt(line: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const q of line) {
    while (out.length > 1) {
      const [a, b] = [out[out.length - 2]!, out[out.length - 1]!];
      const [ux, uz, vx, vz] = [b[0] - a[0], b[1] - a[1], q[0] - b[0], q[1] - b[1]];
      const l = Math.hypot(ux, uz) * Math.hypot(vx, vz);
      if (l > 1e-4 && (ux * vx + uz * vz) / l > -0.25) break;
      out.pop();
    }
    out.push(q);
  }
  return out;
}

/** Leaves out corners that lie within `off` of the line between others (Douglas-Peucker). */
export function straight(line: [number, number][], off: number): [number, number][] {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const work: [number, number][] = [[0, line.length - 1]];
  for (let job = work.pop(); job; job = work.pop()) {
    const [a, b] = job;
    const [[ax, az], [bx, bz]] = [line[a]!, line[b]!];
    const [dx, dz] = [bx - ax, bz - az];
    const l = Math.hypot(dx, dz);
    let [far, most] = [-1, off];
    for (let i = a + 1; i < b; i++) {
      const [x, z] = line[i]!;
      const d = l < 0.01 ? Math.hypot(x - ax, z - az) : Math.abs((x - ax) * dz - (z - az) * dx) / l;
      if (d > most) [far, most] = [i, d];
    }
    if (far > 0) {
      keep[far] = 1;
      work.push([a, far], [far, b]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

/** Legs shorter than this are steps between two claims, not sides of a plot. */
const SIDE = 3.5;
/**
 * A border as one builds a fence along it: long straight legs. What lies within a step of the straight line becomes it, a
 * short leg between two others goes and they meet in one corner. The ends stay: other borders begin there.
 */
export function fewCorners(line: [number, number][]): [number, number][] {
  let l = straight(line, 1.3);
  const long = (i: number): number => Math.hypot(l[i + 1]![0] - l[i]![0], l[i + 1]![1] - l[i]![1]);
  while (l.length > 2) {
    let k = 0;
    for (let i = 1; i + 1 < l.length; i++) if (long(i) < long(k)) k = i;
    if (long(k) >= SIDE) break;
    if (k === 0) l = [l[0]!, ...l.slice(2)];
    else if (k === l.length - 2) l = [...l.slice(0, -2), l[l.length - 1]!];
    else {
      const [a, b, c, d] = l.slice(k - 1, k + 3) as [[number, number], [number, number], [number, number], [number, number]];
      const [ux, uz, vx, vz] = [b[0] - a[0], b[1] - a[1], c[0] - d[0], c[1] - d[1]];
      const det = ux * vz - uz * vx;
      const mid: [number, number] = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
      let corner = mid;
      if (Math.abs(det) > 0.35 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) {
        const t = ((d[0] - a[0]) * vz - (d[1] - a[1]) * vx) / det;
        const q: [number, number] = [a[0] + ux * t, a[1] + uz * t];
        if (Math.hypot(q[0] - mid[0], q[1] - mid[1]) < SIDE) corner = q;
      }
      l = [...l.slice(0, k), corner, ...l.slice(k + 2)];
    }
  }
  // a wedge into the neighbour's garden is where two reaches cross, not a corner of a plot
  for (let i = 1; i + 1 < l.length; ) {
    const [a, b, c] = [l[i - 1]!, l[i]!, l[i + 1]!];
    const [ux, uz, vx, vz] = [a[0] - b[0], a[1] - b[1], c[0] - b[0], c[1] - b[1]];
    if (ux * vx + uz * vz > 0.09 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) {
      l = [...l.slice(0, i), ...l.slice(i + 1)];
      i = Math.max(1, i - 1);
    } else i++;
  }
  return straight(l, 0.8);
}

/** Moves a line towards the house. */
function inward(line: [number, number][], h: Home, by: number): [number, number][] {
  return line.map(([x, z], i) => {
    const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    if (nx * (h.x - x) + nz * (h.z - z) < 0) [nx, nz] = [-nx, -nz];
    return [x + nx * by, z + nz * by];
  });
}
