// Small bridges over brooks as the survey from the air has them are dams: the ground goes up to the path and down again behind it, and
// nothing shows that water goes through. Here the dam is dug out to the bed of the brook on both sides, the old ground between the two
// edges stays as the deck, and headwalls with an opening stand below the edges (build.ts). Only where a mapped brook crosses a mapped
// bridge and the bed is found on both sides. Pure maths, no three.js.
import type { BarrierLine, RoadLine, WaterShape } from '../../core/types';
import type { HeightTile } from '../heightgrid';
import { sampleTile } from '../heightgrid';
import { insideRing } from '../lines';
import type { Triangles } from '../tiles/solids';

const FLOWS = new Set(['river', 'stream', 'ditch', 'drain']);
/** The longest bridge that is looked at, metres, and the widest brook. */
const LONG = 30;
const WIDEST = 6;
/** The baked world has a deck for every bridge. One that stands so far over the ground is a bridge already; on a dam it lies nearly flat. */
const CLEAR = 0.6;
/** The bed is looked for so far from the middle of the way, metres along the brook. */
const LOOK = 12;
/** The deck lies at least this high over the bed: lower, no opening would show over the water. */
export const LEAST = 0.9;
/** A railing this near to the middle line stands on the edge of the deck; without one the paving tells the edge, up to `PAVED` more than mapped. */
const RAIL = 7;
const PAVED = 3;
const MORE = 0.5;
/** Deck beyond the line of the railing, so that it stands on the wall. */
const LEDGE = 0.25;
/** The bank beside the dug bed rises so much a metre. Below the deck the bed is wider: the walls hide it. */
const BANK = 0.9;
const BELOW = 1.8;
/** So much ground over the bed already counts as the bed. */
const OPEN = 0.25;
/** The deck's underside below its top; the walls go this far beyond what is dug. */
export const SLAB = 0.35;
const WING = 0.6;
/** From the opening to where the wing walls begin; their length, their angle to the wall, their thickness; the filled ground behind reaches so far. */
const SHOULDER = 0.36;
const OUT = { long: 2.2, angle: 0.96, thick: 0.22, fill: 5 };
/** Up to this difference of its two ends the edge of a deck is laid dead level. */
const EVEN = 0.3;

export type XZ = readonly [number, number];
export interface Crossing {
  id: string;
  /** Start of the way, its direction, the direction across it, its length. */
  a: XZ;
  u: XZ;
  n: XZ;
  long: number;
  /** The two edges, metres across (the first is negative), each with its wall. */
  sides: [Side, Side];
  /** Has the map railings there? */
  railed: boolean;
  /** A side without a wall: the water goes on in a pipe there, the ground is closed over it. */
  blind?: 0 | 1;
  /** No railing on its slabs. */
  bare?: boolean;
  /** No way lies on it: no slab either. A head wall as wide as the opening stands in the lawn, which runs over it. */
  grass?: boolean;
}
/** Where the concrete of a side begins and ends, metres along: the slab, or in the grass the head wall alone. */
export const concreteOf = (c: Crossing, w: Side): [number, number] => (c.grass ? [w.wings[0].s, w.wings[1].s] : [w.from, w.to]);
/** So far beside a head wall in the grass the lawn needs to get from its top to the ground that was there. */
export const hemOf = (w: Side, d: number): number => (d < 0 ? Math.max(w.from, w.wings[0].s - OUT.fill) : Math.min(w.to, w.wings[1].s + OUT.fill));
/** Height of the lawn along a side in the grass: level on the head wall, beside it down to the ground that was there. */
export function lawnAt(w: Side, s: number, before: number): number {
  const d = s < w.wings[0].s ? -1 : s > w.wings[1].s ? 1 : 0;
  const line = lineAt(w, s);
  if (!d) return line;
  const from = w.wings[d < 0 ? 0 : 1].s;
  const f = Math.min(1, (s - from) / (hemOf(w, d) - from));
  return line + (before - line) * f;
}
/** The sides one sees a wall on. */
export const open = (c: Crossing): Side[] => c.sides.filter((_, i) => i !== c.blind);
export interface Side {
  o: number;
  /** Wall from … to, metres along the way; the opening in it. */
  from: number;
  to: number;
  open: [number, number];
  bed: number;
  /** Height of the deck's edge every `STEP` metres from `from` to `to`, its sags pulled straight. */
  top: number[];
  /** The line the coping lies on, at `from` and at `to`: straight, nowhere below the deck. */
  line: [number, number];
  /** Walls that turn out into the banks, at the lower and the upper end of the opening. */
  wings: [Wing, Wing];
}
/** From the wall at `s` (on the edge) to `end` (metres along and across the way); its top there. */
export interface Wing { s: number; end: XZ; y: number }
export const STEP = 0.5;
export const placeOf = (c: Crossing, s: number, o: number): XZ => [c.a[0] + c.u[0] * s + c.n[0] * o, c.a[1] + c.u[1] * s + c.n[1] * o];

type Way = Pick<RoadLine, 'id' | 'line' | 'width' | 'surface'> & { bridge?: unknown };
type Fence = Pick<BarrierLine, 'kind' | 'line'>;

/** How far in from its edges the deck is pulled straight. */
const RISEN = 0.9;
const along = (w: Side, s: number): number => Math.max(0, Math.min(1, (s - w.from) / (w.to - w.from)));
/** Height of the deck's edge and of the line under the coping, metres along the way. */
export function topAt(w: Side, s: number): number {
  const t = along(w, s) * (w.top.length - 1);
  const i = Math.min(w.top.length - 2, Math.floor(t));
  return w.top[i]! + (w.top[i + 1]! - w.top[i]!) * (t - i);
}
export const lineAt = (w: Side, s: number): number => w.line[0] + (w.line[1] - w.line[0]) * along(w, s);
/** A string pulled over a row of heights. */
export function taut(y: readonly number[]): number[] {
  const on: number[] = [];
  y.forEach((v, i) => {
    while (on.length > 1) {
      const [p, q] = [on.at(-2)!, on.at(-1)!];
      if (y[q]! > y[p]! + ((v - y[p]!) * (q - p)) / (i - p)) break;
      on.pop();
    }
    on.push(i);
  });
  return y.map((_, i) => {
    const k = Math.max(1, on.findIndex((o) => o >= i));
    const [p, q] = [on[k - 1]!, on[k]!];
    return y[p]! + ((y[q]! - y[p]!) * (i - p)) / (q - p);
  });
}

/** Where a line from p in direction d meets a segment: metres along d, and the share of the segment. */
function meet(p: XZ, d: XZ, ax: number, az: number, bx: number, bz: number): [number, number] | null {
  const [ex, ez] = [bx - ax, bz - az];
  const det = d[0] * ez - d[1] * ex;
  if (Math.abs(det) < 1e-6) return null;
  return [((ax - p[0]) * ez - (az - p[1]) * ex) / det, ((ax - p[0]) * d[1] - (az - p[1]) * d[0]) / det];
}

/** Metres from a point to the nearest brook line. */
function toBrook(lines: readonly (readonly number[])[], x: number, z: number): number {
  let d = Infinity;
  for (const l of lines) for (let i = 0; i + 3 < l.length; i += 2) {
    const [ax, az, dx, dz] = [l[i]!, l[i + 1]!, l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return d;
}

/** One wall of a bridge. `deck`: height of the way over the wall, metres along; `bank`: the ground beside it, metres along and across. */
export function sideOf({ o, from, to, open, bed, deck, bank }: { o: number; from: number; to: number; open: [number, number]; bed: number; deck(s: number): number; bank(s: number, o: number): number | null }): Side {
  const count = Math.ceil((to - from) / STEP);
  const top = taut(Array.from({ length: count + 1 }, (_, k) => deck(from + ((to - from) * k) / count)));
  const fall = Math.abs(top.at(-1)! - top[0]!) > EVEN ? top.at(-1)! - top[0]! : 0;
  const up = Math.max(...top.map((y, k) => y - (fall * k) / count));
  const wings = ([-1, 1] as const).map((d): Wing => {
    const s = open[d < 0 ? 0 : 1] + d * SHOULDER;
    const end: XZ = [s + d * Math.cos(OUT.angle) * OUT.long, o + Math.sign(o) * Math.sin(OUT.angle) * OUT.long];
    return { s, end, y: Math.max(bed + 0.6, Math.min(up + Math.min(0, fall) - 0.25, (bank(...end) ?? up) + 0.15)) };
  }) as [Wing, Wing];
  return { o, from, to, open, bed, top, line: [up, up + fall], wings };
}

type HeightAt = (x: number, z: number) => number | null;
/** The ground behind the wing walls of a side, filled up to the coping and running out into the bank. `before`, `now`: the ground without and with the opening. */
export function fillCorners(w: Side, at: (s: number, o: number) => XZ, before: HeightAt, now: HeightAt, vertices: number[], indices: number[], grass = false): void {
  for (const v of w.wings) {
    const d = Math.sign(v.end[0] - v.s);
    const far = hemOf(w, d);
    const way = Math.sign(w.o);
    const [T, V] = [8, 4];
    const first = vertices.length / 3;
    for (let p = 0; p <= T; p++) for (let q = 0; q <= V; q++) {
      const [f, g] = [p / T, q / V];
      const s = (v.s + (far - v.s) * f) * (1 - g) + (v.s + (v.end[0] - v.s) * f + d * OUT.thick * 0.6) * g;
      const o = (w.o + way * 0.03) * (1 - g) + (w.o + way * 0.03 + (v.end[1] - w.o) * f) * g;
      const [x, z] = at(s, o);
      const low = (now(x, z) ?? 0) - 0.08;
      const start = lineAt(w, v.s) - (grass ? 0 : 0.06);
      const made = (grass ? lawnAt(w, s, before(...at(s, w.o)) ?? NaN) : start + (Math.min(start, before(x, z) ?? NaN) - start) * f) * (1 - g) + (start + (v.y - 0.06 - start) * f) * g;
      // along the slab it stays up, its rim runs into the bank
      const ease = Math.max(0, (f - 0.6) / 0.4) ** 2 * (grass ? g : 1);
      vertices.push(x, made + (low - made) * ease, z);
    }
    for (let p = 0; p < T; p++) for (let q = 0; q < V; q++) {
      const c = first + p * (V + 1) + q;
      for (const [e, f, g] of [[c, c + 1, c + V + 1], [c + 1, c + V + 2, c + V + 1]] as const) indices.push(...(d * way > 0 ? [e, f, g] : [e, g, f]));
    }
  }
}

/**
 * Digs out the brooks below the bridges of a tile. `heights` is changed; returned are the bridges and the old ground between their edges
 * as triangles. `paved`: is this paving? `decked`: height of the baked deck over a place; `laid`: does
 * a raised pavement need the ground here? Dug away beside the bridge, its rim would hang in the air. Bridges nearer to the border of the tile than what they change stay: the next tile would not match.
 */
export function openCrossings(t: HeightTile, heights: Float32Array, ways: readonly Way[], water: readonly WaterShape[], fences: readonly Fence[], paved: (x: number, z: number) => boolean, decked: (x: number, z: number) => number | null = () => null, laid: (x: number, z: number) => boolean = () => false): { crossings: Crossing[]; deck: Triangles | null } {
  const before = t;
  const ground = (x: number, z: number): number => sampleTile(before, x, z) ?? NaN;
  const brooks = water.filter((w) => w.line && !w.tunnel && !w.modelled && FLOWS.has(w.kind) && (w.width ?? 2) <= WIDEST);
  const crossings: Crossing[] = [];
  const [vertices, indices]: [number[], number[]] = [[], []];
  const step = t.size / (t.samples - 1);
  for (const { id, line: l, width, bridge, surface } of ways) {
    const a: XZ = [l[0]!, l[1]!];
    const long = Math.hypot(l.at(-2)! - a[0], l.at(-1)! - a[1]);
    if (!bridge || long < 1 || long > LONG || surface === 'wood') continue;
    const u: XZ = [(l.at(-2)! - a[0]) / long, (l.at(-1)! - a[1]) / long];
    const n: XZ = [-u[1], u[0]];
    const at = (s: number, o: number): XZ => [a[0] + u[0] * s + n[0] * o, a[1] + u[1] * s + n[1] * o];
    // the brook where it crosses, at any distance across the way: [metres along the way, its slant]
    const crossing = (o: number): { s: number; slant: number; width: number } | null => {
      let best: { s: number; slant: number; width: number } | null = null;
      for (const w of brooks) for (let i = 0; i + 3 < w.line!.length; i += 2) {
        const [ax, az, bx, bz] = w.line!.slice(i, i + 4) as [number, number, number, number];
        const m = meet(at(0, o), u, ax, az, bx, bz);
        if (!m || m[1] < 0 || m[1] > 1 || m[0] < -2 || m[0] > long + 2) continue;
        const slant = Math.abs((bx - ax) * n[0] + (bz - az) * n[1]) / Math.hypot(bx - ax, bz - az);
        if (!best || Math.abs(m[0] - long / 2) < Math.abs(best.s - long / 2)) best = { s: m[0], slant, width: w.width ?? 2 };
      }
      return best;
    };
    const middle = crossing(0);
    if (!middle || middle.slant < 0.5) continue;
    const rail = (side: number): number => {
      const seen = [-1, 0, 1].flatMap((d) => {
        let near = Infinity;
        for (const f of fences) if (f.kind !== 'hedge') for (let i = 0; i + 3 < f.line.length; i += 2) {
          const m = meet(at(middle.s + d, 0), [n[0] * side, n[1] * side], f.line[i]!, f.line[i + 1]!, f.line[i + 2]!, f.line[i + 3]!);
          if (m && m[1] >= 0 && m[1] <= 1 && m[0] > 0.3 && m[0] < RAIL) near = Math.min(near, m[0]);
        }
        return near < RAIL ? [near] : [];
      }).sort((p, q) => p - q);
      return seen.length ? seen[seen.length >> 1]! : 0;
    };
    const rails = [rail(-1), rail(1)];
    const edges = [-1, 1].map((side, i) => {
      if (rails[i]) return rails[i]! + LEDGE;
      let o = width / 2 + MORE;
      while (o < width / 2 + PAVED && paved(...at(middle.s, side * (o + 0.25)))) o += 0.25;
      return o;
    }) as [number, number];
    // the bed on both sides, and how far out the dam goes
    const beds = [-1, 1].map((side, i) => {
      const look: [number, number][] = [];
      for (let o = edges[i]!; o <= edges[i]! + LOOK; o += 0.5) {
        const c = crossing(side * o);
        const [x, z] = c ? at(c.s, side * o) : [NaN, NaN];
        const low = Math.min(...[-1, 0, 1].map((d) => ground(x + u[0] * d, z + u[1] * d)));
        if (!Number.isNaN(low)) look.push([o, low]);
      }
      if (!look.length) return null;
      const bed = Math.min(...look.map(([, y]) => y));
      return { bed, out: look.find(([, y]) => y < bed + OPEN)![0] + 1 };
    });
    const [left, right] = beds;
    const deck = ground(...at(middle.s, 0));
    if (!left || !right || !(deck - Math.max(left.bed, right.bed) >= LEAST)) continue;
    if ((decked(...at(middle.s, 0)) ?? deck) - deck > CLEAR) continue;
    const bedAt = (o: number): number => left.bed + (right.bed - left.bed) * Math.max(0, Math.min(1, (o + edges[0]) / (edges[0] + edges[1])));
    // dig
    const lines = brooks.map((w) => w.line!);
    const half = middle.width / 2;
    const dug: [number, number][] = [];
    let border = false;
    const reach = Math.ceil((Math.max(long, left.out + right.out) + 6) / step);
    const [ci, cj] = [Math.round((at(middle.s, 0)[0] - t.x0) / step), Math.round((at(middle.s, 0)[1] - t.z0) / step)];
    for (let j = cj - reach; j <= cj + reach; j++) for (let i = ci - reach; i <= ci + reach; i++) {
      const [x, z] = [t.x0 + i * step, t.z0 + j * step];
      const [s, o] = [(x - a[0]) * u[0] + (z - a[1]) * u[1], (x - a[0]) * n[0] + (z - a[1]) * n[1]];
      if (o < -left.out || o > right.out || s < middle.s - LONG / 2 || s > middle.s + LONG / 2) continue;
      const under = o > -edges[0] && o < edges[1];
      const off = toBrook(lines, x, z) - half;
      if (!under && off > 0.8 && laid(x, z)) continue;
      const y = bedAt(o) + BANK * Math.max(0, off - (under ? BELOW : 0.4));
      if (i < 1 || j < 1 || i >= t.samples - 1 || j >= t.samples - 1) {
        border ||= y < (sampleTile(before, x, z) ?? Infinity) - 0.02;
        continue;
      }
      const k = j * t.samples + i;
      if (y < before.heights[k]! - 0.02) dug.push([k, y]);
    }
    if (border || !dug.length) continue;
    for (const [k, y] of dug) heights[k] = Math.min(heights[k]!, y);
    const now = { ...t, heights };
    const sides = [-1, 1].map((side, i): Side => {
      const o = side * edges[i]!;
      const c = crossing(o) ?? middle;
      const isDug = (q: number): boolean => ground(...at(q, o)) - (sampleTile(now, ...at(q, o)) ?? NaN) > 0.05;
      let [from, to] = [c.s, c.s];
      // as far as it was dug in one piece: another bridge may stand close by
      while (from > c.s - LONG / 2 && (isDug(from - 0.25) || c.s - from < 1)) from -= 0.25;
      while (to < c.s + LONG / 2 && (isDug(to + 0.25) || to - c.s < 1)) to += 0.25;
      [from, to] = [from - WING, to + WING];
      const wide = Math.min(Math.max(1, c.width / c.slant), to - from - 1);
      return sideOf({ o, from, to, open: [c.s - wide / 2, c.s + wide / 2], bed: i ? right.bed : left.bed, deck: (q) => ground(...at(q, o)), bank: (q, p) => sampleTile(now, ...at(q, p)) });
    }) as [Side, Side];
    // the dam sags along its edges: there the deck is pulled straight, but stays below the baked one
    const risen = (x: number, y: number, z: number): number => {
      const [s, o] = [(x - a[0]) * u[0] + (z - a[1]) * u[1], (x - a[0]) * n[0] + (z - a[1]) * n[1]];
      const up = Math.max(...sides.map((w) => (s <= w.from || s >= w.to ? 0 : (topAt(w, s) - ground(...at(s, w.o))) * Math.max(0, 1 - Math.abs(o - w.o) / RISEN))));
      return up > 0 ? Math.max(y, Math.min(y + up, (decked(x, z) ?? Infinity) - 0.03)) : y;
    };
    // the old ground between the edges, where it was dug out
    const low = new Set(dug.map(([k]) => k));
    const cells = new Set(dug.flatMap(([k]) => [k, k - 1, k - t.samples, k - t.samples - 1]));
    for (const c of cells) for (const tri of [[c, c + t.samples, c + 1], [c + 1, c + t.samples, c + t.samples + 1]]) {
      if (!tri.some((k) => low.has(k))) continue;
      let poly = tri.map((k) => [t.x0 + (k % t.samples) * step, before.heights[k]!, t.z0 + Math.floor(k / t.samples) * step]);
      for (const [edge, side] of [[edges[0], -1], [edges[1], 1]] as const) {
        const inside = (p: number[]): number => edge - side * ((p[0]! - a[0]) * n[0] + (p[2]! - a[1]) * n[1]);
        poly = poly.flatMap((p, i) => {
          const q = poly[(i + 1) % poly.length]!;
          const [d, e] = [inside(p), inside(q)];
          return [...(d >= 0 ? [p] : []), ...(d >= 0 !== e >= 0 ? [p.map((v, c) => v + ((q[c]! - v) * d) / (d - e))] : [])];
        });
      }
      const first = vertices.length / 3;
      for (const [x, y, z] of poly as [number, number, number][]) vertices.push(x, risen(x, y, z), z);
      for (let i = 2; i < poly.length; i++) indices.push(first, first + i - 1, first + i);
    }
    // the ground behind the wing walls, filled up to the coping and running out into the bank
    for (const w of sides) fillCorners(w, at, ground, (x, z) => sampleTile(now, x, z), vertices, indices);
    crossings.push({ id, a, u, n, long, sides, railed: rails.every(Boolean) });
  }
  return { crossings, deck: indices.length ? { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) } : null };
}

/** Metres from a point to the nearest wall of a crossing. */
export function toWall(c: Crossing, x: number, z: number): number {
  const [s, o] = [(x - c.a[0]) * c.u[0] + (z - c.a[1]) * c.u[1], (x - c.a[0]) * c.n[0] + (z - c.a[1]) * c.n[1]];
  return Math.min(...open(c).map((w) => {
    const [from, to] = concreteOf(c, w);
    return Math.hypot(o - w.o, Math.max(0, from - s, s - to));
  }));
}

/** Metres from a point to the concrete one sees from the bank: the headwalls and the walls that turn out from them. */
export function toConcrete(c: Crossing, x: number, z: number): number {
  const [s, o] = [(x - c.a[0]) * c.u[0] + (z - c.a[1]) * c.u[1], (x - c.a[0]) * c.n[0] + (z - c.a[1]) * c.n[1]];
  const wings = open(c).flatMap((w) => w.wings.map((v) => {
    const [ds, da] = [v.end[0] - v.s, v.end[1] - w.o];
    const t = Math.max(0, Math.min(1, ((s - v.s) * ds + (o - w.o) * da) / (ds * ds + da * da || 1)));
    return Math.hypot(s - v.s - t * ds, o - w.o - t * da);
  }));
  return Math.min(toWall(c, x, z), ...wings);
}

/** Is a place below the deck, or on the filled ground behind a wing wall? */
export function covered(c: Crossing, x: number, z: number): boolean {
  const [s, o] = [(x - c.a[0]) * c.u[0] + (z - c.a[1]) * c.u[1], (x - c.a[0]) * c.n[0] + (z - c.a[1]) * c.n[1]];
  const [l, r] = c.sides;
  if (o > l.o - 0.15 && o < r.o + 0.15) return s > Math.min(l.from, r.from) && s < Math.max(l.to, r.to);
  const w = o < 0 ? l : r;
  if (c.sides.indexOf(w) === c.blind) return false;
  const out = Math.abs(o - w.o);
  return out < Math.sin(OUT.angle) * OUT.long && w.wings.some((v) => {
    const d = Math.sign(v.end[0] - v.s);
    const behind = (s - v.s) * d - out / Math.tan(OUT.angle);
    return behind > -0.1 && behind < OUT.fill * (1 - out / 2.6);
  });
}

/** Lines of mapped railings without what stands along the walls: the bridge brings its own. Short rests go as well. */
export function clearOf<T extends { line: number[]; whole?: number[] }>(runs: readonly T[], crossings: readonly Crossing[]): T[] {
  const on = (x: number, z: number): boolean => crossings.some((c) => c.sides.some((w) => {
    const [s, o] = [(x - c.a[0]) * c.u[0] + (z - c.a[1]) * c.u[1], (x - c.a[0]) * c.n[0] + (z - c.a[1]) * c.n[1]];
    return Math.abs(o - w.o) < 1.2 && s > w.from - 1.5 && s < w.to + 1.5;
  }));
  return runs.flatMap((r) => {
    const points: XZ[] = [];
    for (let i = 0; i + 3 < r.line.length; i += 2) {
      const [ax, az, bx, bz] = r.line.slice(i, i + 4) as [number, number, number, number];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
      for (let k = i ? 1 : 0; k <= n; k++) points.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    if (!points.some((p) => on(...p))) return [r];
    const pieces: XZ[][] = [[]];
    for (const p of points) if (on(...p)) pieces.push([]);
      else pieces.at(-1)!.push(p);
    return pieces.flatMap((p, i) => (p.length < 17 ? [] : [{ ...r, line: thin(p), ...(r.whole && { whole: [i ? 0 : r.whole[0] ?? 0, i < pieces.length - 1 ? 0 : r.whole[1] ?? 0] }) }]));
  });
}
/** Leaves out points on a straight line between their neighbours. */
const thin = (p: readonly XZ[]): number[] => p.filter((q, i) => {
  const [a, b] = [p[i - 1], p[i + 1]];
  return !a || !b || Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) > 1e-4;
}).flat();

const [PAVING, LAWN] = [new Set([1, 2, 3]), 4];
/** Banks beside the walls are grass: the picture from the air had the paving of the dam there. Returns the pixels it changed. */
export function grassBanks(layers: readonly Uint8Array[], crossings: readonly Crossing[], t: HeightTile, heights: Float32Array): number[] {
  const n = Math.sqrt(layers[0]!.length);
  const m = t.size / n;
  const now = { ...t, heights };
  const out = new Set<number>();
  for (const c of crossings) for (const w of c.sides) for (let s = w.from; s <= w.to; s += m / 2) for (let o = 0; o < 5; o += m / 2) {
    const [x, z] = placeOf(c, s, w.o + Math.sign(w.o) * o);
    if (!((sampleTile(t, x, z) ?? NaN) - (sampleTile(now, x, z) ?? NaN) > 0.1)) continue;
    const k = Math.floor((z - t.z0) / m) * n + Math.floor((x - t.x0) / m);
    for (const a of layers) if (PAVING.has(a[k]!)) {
      a[k] = LAWN;
      out.add(k);
    }
  }
  return [...out];
}

/** Height of the baked solids over a place: the lowest floor at or over the ground. */
export const deckOver = (solids: Triangles | null, groundAt: (x: number, z: number) => number | null) => (x: number, z: number): number | null => {
  if (!solids) return null;
  const { vertices: v, indices: t } = solids;
  const ground = groundAt(x, z) ?? -Infinity;
  let low = Infinity;
  for (let k = 0; k < t.length; k += 3) {
    const [a, b, c] = [t[k]! * 3, t[k + 1]! * 3, t[k + 2]! * 3];
    const det = (v[b + 2]! - v[c + 2]!) * (v[a]! - v[c]!) + (v[c]! - v[b]!) * (v[a + 2]! - v[c + 2]!);
    if (Math.abs(det) < 1e-9) continue;
    const p = ((v[b + 2]! - v[c + 2]!) * (x - v[c]!) + (v[c]! - v[b]!) * (z - v[c + 2]!)) / det;
    const q = ((v[c + 2]! - v[a + 2]!) * (x - v[c]!) + (v[a]! - v[c]!) * (z - v[c + 2]!)) / det;
    if (p < 0 || q < 0 || p + q > 1) continue;
    const y = p * v[a + 1]! + q * v[b + 1]! + (1 - p - q) * v[c + 1]!;
    if (y >= ground - 0.05) low = Math.min(low, y);
  }
  return low < Infinity ? low : null;
};

/** Is a place on or within `r` metres of some triangles? */
export const nearTo = ({ vertices: v, indices: t }: Triangles, r: number) => (x: number, z: number): boolean => {
  for (let k = 0; k < t.length; k += 3) {
    const p = [t[k]! * 3, t[k + 1]! * 3, t[k + 2]! * 3] as const;
    const [ax, bx, cx, az, bz, cz] = [v[p[0]]!, v[p[1]]!, v[p[2]]!, v[p[0] + 2]!, v[p[1] + 2]!, v[p[2] + 2]!];
    if (Math.min(ax, bx, cx) > x + r || Math.max(ax, bx, cx) < x - r || Math.min(az, bz, cz) > z + r || Math.max(az, bz, cz) < z - r) continue;
    if (toBrook([[ax, az, bx, bz, cx, cz, ax, az]], x, z) < r || insideRing(x, z, [ax, az, bx, bz, cx, cz])) return true;
  }
  return false;
};

/** The survey of houses has the headwalls of culverts as solid blocks across the brook. The bridge brings its own: their outlines. */
const HEADWALL = { fn: '51009_1700', high: 3.2, near: 8 };
export function wallsAcross(buildings: readonly { fn?: string; h?: number; ring?: number[] }[], crossings: readonly Crossing[], water: readonly WaterShape[]): number[][] {
  return buildings.flatMap(({ fn, h, ring }) => {
    if (fn !== HEADWALL.fn || !ring || !((h ?? 99) <= HEADWALL.high)) return [];
    const here = crossings.some((c) => c.sides.some((w) => {
      const [x, z] = placeOf(c, (w.open[0] + w.open[1]) / 2, w.o);
      return toBrook([[...ring, ring[0]!, ring[1]!]], x, z) < HEADWALL.near;
    }));
    const across = (l: readonly number[]): boolean => {
      for (let i = 0; i + 3 < l.length; i += 2) for (let k = 0; k < ring.length; k += 2) {
        const [ax, az, bx, bz] = [ring[k]!, ring[k + 1]!, ring[(k + 2) % ring.length]!, ring[(k + 3) % ring.length]!];
        const d: XZ = [l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!];
        const m = meet([l[i]!, l[i + 1]!], d, ax, az, bx, bz);
        if (m && m[0] >= 0 && m[0] <= 1 && m[1] >= 0 && m[1] <= 1) return true;
      }
      return false;
    };
    return here && water.some((w) => w.line && !w.tunnel && across(w.line)) ? [ring] : [];
  });
}

/** The box round a wall, along its longest extent, `by` metres larger all round. */
export function boxRound(ring: readonly number[], by: number): number[] {
  const p = Array.from({ length: ring.length / 2 }, (_, i): XZ => [ring[i * 2]!, ring[i * 2 + 1]!]);
  let [long, u]: [number, XZ] = [0, [1, 0]];
  for (const a of p) for (const b of p) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d > long) [long, u] = [d, [(b[0] - a[0]) / d, (b[1] - a[1]) / d]];
  }
  const [S, O] = [p.map(([x, z]) => x * u[0] + z * u[1]), p.map(([x, z]) => z * u[0] - x * u[1])];
  const [s0, s1, o0, o1] = [Math.min(...S) - by, Math.max(...S) + by, Math.min(...O) - by, Math.max(...O) + by];
  return [[s0, o0], [s1, o0], [s1, o1], [s0, o1]].flatMap(([s, o]) => [s! * u[0] - o! * u[1], s! * u[1] + o! * u[0]]);
}

/** Where a street ends at the bridge of a narrower path, the last metres of its pavements droop into the hollow of the brook. They go, square to the street. */
/** `narrows`: so far inside the mapped width the kerb may lie; the street itself covers the lawn there. */
const END = { back: 1.8, narrows: 0.75, narrower: 2, droops: 0.12, wide: 4.5, beyond: 2.5, step: 0.25 };
export interface PavementEnd {
  /** What is cut out of the paving. */
  ring: XZ[];
  /** The new edge in runs, [x, y, z] on the paving. */
  edges: [number, number, number][][];
  /** Towards the bridge. */
  out: XZ;
  /** Paving of the map that is lawn now: beside the street and before its end. */
  lawn: XZ[][];
}
type Street = Way & { class?: string };
/** Ends of wider streets at the bridges: the crossing, metres along its way, the street, the direction away from the bridge. */
export function streetEnds(crossings: readonly Crossing[], ways: readonly Street[]): { c: Crossing; s: number; w: Street; d: XZ }[] {
  return crossings.flatMap((c) => [0, c.long].flatMap((s) => {
    const [x, z] = placeOf(c, s, 0);
    return ways.flatMap((w) => {
      if (w.bridge || w.id === c.id || w.width < c.sides[1].o - c.sides[0].o + END.narrower) return [];
      const l = w.line;
      const n = l.length;
      const [first, last] = [Math.hypot(l[0]! - x, l[1]! - z), Math.hypot(l[n - 2]! - x, l[n - 1]! - z)];
      if (Math.min(first, last) > 0.5) return [];
      const [qx, qz] = first <= last ? [l[2]!, l[3]!] : [l[n - 4]!, l[n - 3]!];
      const far = Math.hypot(qx - x, qz - z);
      return far < END.back ? [] : [{ c, s, w, d: [(qx - x) / far, (qz - z) / far] as const }];
    });
  }));
}

/** `paving`: the raised pavements of the tile. */
export function pavementEnds(crossings: readonly Crossing[], ways: readonly Street[], paving: Triangles): PavementEnd[] {
  return streetEnds(crossings, ways).flatMap(({ c, s, w, d: [dx, dz] }): PavementEnd[] => {
    const [x, z] = placeOf(c, s, 0);
    const at = (a: number, b: number): XZ => [x + dx * a - dz * b, z + dz * a + dx * b];
    const wide = w.width / 2 + END.wide;
    const kerb = w.width / 2 - END.narrows;
    const top = topOf(paving, x, z, wide + END.beyond);
    const deck = Math.min(...c.sides.map((e) => lineAt(e, s)));
    let droops = false;
    for (let a = -END.beyond; a < END.back; a += END.step) for (let b = -wide; b <= wide; b += END.step) if (Math.abs(b) > w.width / 2 + 0.3) droops ||= (top(...at(a, b)) ?? Infinity) < deck - END.droops;
    if (!droops) return [];
    const edges: PavementEnd['edges'] = [[]];
    for (let b = -wide; b <= wide; b += END.step / 2) {
      const [px, pz] = at(END.back + 0.02, b);
      const y = Math.abs(b) > w.width / 2 + 0.3 ? top(px, pz) : null;
      if (y === null) edges.push([]);
      else edges.at(-1)!.push([at(END.back, b)[0], y, at(END.back, b)[1]]);
    }
    return [{ ring: [at(-END.beyond, -wide), at(END.back, -wide), at(END.back, wide), at(-END.beyond, wide)], edges: edges.filter((e) => e.length > 2), out: [-dx, -dz], lawn: [[-wide, -kerb, END.back + 0.6], [-kerb, kerb, 0.45], [kerb, wide, END.back + 0.6]].map(([p, q, a]) => [at(-END.beyond, p!), at(a!, p!), at(a!, q!), at(-END.beyond, q!)]) }];
  });
}

/** Makes the map's paving before such an end lawn, but for the way over the bridge. Returns the pixels it changed. */
export function grassEnds(layers: readonly Uint8Array[], ends: readonly PavementEnd[], crossings: readonly Crossing[], t: Pick<HeightTile, 'x0' | 'z0' | 'size'>): number[] {
  const n = Math.sqrt(layers[0]!.length);
  const m = t.size / n;
  const out = new Set<number>();
  for (const ring of ends.flatMap((e) => e.lawn)) {
    const [X, Z, flat] = [ring.map((p) => p[0]), ring.map((p) => p[1]), ring.flat()];
    for (let j = Math.max(0, Math.floor((Math.min(...Z) - t.z0) / m)); j <= Math.min(n - 1, (Math.max(...Z) - t.z0) / m); j++) for (let i = Math.max(0, Math.floor((Math.min(...X) - t.x0) / m)); i <= Math.min(n - 1, (Math.max(...X) - t.x0) / m); i++) {
      const [x, z] = [t.x0 + (i + 0.5) * m, t.z0 + (j + 0.5) * m];
      const way = crossings.some((c) => {
        const o = (x - c.a[0]) * c.n[0] + (z - c.a[1]) * c.n[1];
        return o > c.sides[0].o && o < c.sides[1].o;
      });
      if (way || !insideRing(x, z, flat)) continue;
      const k = j * n + i;
      for (const a of layers) if (PAVING.has(a[k]!)) {
        a[k] = LAWN;
        out.add(k);
      }
    }
  }
  return [...out];
}

/** Lawn from the new edge of a paving down to the bank: `wide` metres, its rim in the ground. */
export function apron(e: PavementEnd, groundAt: HeightAt, wide = 1.3): Triangles {
  const [vertices, indices]: [number[], number[]] = [[], []];
  for (const line of e.edges) {
    const [p, q] = [line[0]!, line.at(-1)!];
    const long = Math.hypot(q[0] - p[0], q[2] - p[2]);
    const [ux, uz] = [(q[0] - p[0]) / long, (q[2] - p[2]) / long];
    const low = (x: number, z: number, y: number): number => Math.min(y, (groundAt(x, z) ?? y) - 0.06);
    // at both ends it runs out into the ground beside it
    const rows = [[p, -0.6], ...line.map((v) => [v, 0]), [q, 0.6]] as [[number, number, number], number][];
    const first = vertices.length / 3;
    for (const [[x, y, z], by] of rows) for (let k = 0; k <= 4; k++) {
      const f = k / 4;
      const [a, b] = [x + ux * by + e.out[0] * wide * f, z + uz * by + e.out[1] * wide * f];
      const from = y - 0.015;
      const to = low(a, b, from);
      // even at the edge and at the foot
      vertices.push(a, by ? to : from + (to - from) * f * f * (3 - 2 * f), b);
    }
    const up = uz * e.out[0] - ux * e.out[1] > 0;
    for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < 4; k++) {
      const c = first + i * 5 + k;
      for (const [a, b, d] of [[c, c + 5, c + 1], [c + 1, c + 5, c + 6]] as const) indices.push(...(up ? [a, b, d] : [a, d, b]));
    }
  }
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

/** Height of the highest triangle over a place not more than `r` metres from one. */
function topOf({ vertices: v, indices }: Triangles, x0: number, z0: number, r: number): (x: number, z: number) => number | null {
  const t: number[] = [];
  for (let k = 0; k < indices.length; k += 3) {
    const [a, b, c] = [indices[k]! * 3, indices[k + 1]! * 3, indices[k + 2]! * 3];
    if (Math.min(v[a]!, v[b]!, v[c]!) < x0 + r && Math.max(v[a]!, v[b]!, v[c]!) > x0 - r && Math.min(v[a + 2]!, v[b + 2]!, v[c + 2]!) < z0 + r && Math.max(v[a + 2]!, v[b + 2]!, v[c + 2]!) > z0 - r) t.push(indices[k]!, indices[k + 1]!, indices[k + 2]!);
  }
  return (x, z) => {
    let y = -Infinity;
    for (let k = 0; k < t.length; k += 3) {
      const [a, b, c] = [t[k]! * 3, t[k + 1]! * 3, t[k + 2]! * 3];
      const [ax, bx, cx, az, bz, cz] = [v[a]!, v[b]!, v[c]!, v[a + 2]!, v[b + 2]!, v[c + 2]!];
      if (Math.min(ax, bx, cx) > x || Math.max(ax, bx, cx) < x || Math.min(az, bz, cz) > z || Math.max(az, bz, cz) < z) continue;
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue;
      const [p, q] = [((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det];
      if (p >= -1e-6 && q >= -1e-6 && p + q <= 1 + 1e-6) y = Math.max(y, p * v[a + 1]! + q * v[b + 1]! + (1 - p - q) * v[c + 1]!);
    }
    return y > -Infinity ? y : null;
  };
}

/** The ground shows again where paving was taken away: `hide` marks the triangles of the height grid that streets cover. */
export function shownAgain(hide: Uint8Array, rings: readonly (readonly (readonly [number, number])[])[], t: { x0: number; z0: number; size: number; samples: number }): Uint8Array {
  if (!rings.length) return hide;
  const out = hide.slice();
  const n = t.samples - 1;
  const step = t.size / n;
  for (const r of rings) {
    const [X, Z] = [r.map((p) => p[0]), r.map((p) => p[1])];
    const flat = r.flat();
    for (let j = Math.max(0, Math.floor((Math.min(...Z) - t.z0) / step)); j <= Math.min(n - 1, (Math.max(...Z) - t.z0) / step); j++) for (let i = Math.max(0, Math.floor((Math.min(...X) - t.x0) / step)); i <= Math.min(n - 1, (Math.max(...X) - t.x0) / step); i++) for (const far of [0, 1]) {
      let cut = false;
      for (let a = 0; a <= 6; a++) for (let b = 0; a + b <= 6; b++) cut ||= insideRing(t.x0 + (i + (far ? 1 - a / 6 : a / 6)) * step, t.z0 + (j + (far ? 1 - b / 6 : b / 6)) * step, flat);
      const k = (j * n + i) * 2 + far;
      if (cut) out[k >> 3]! &= ~(1 << (k & 7));
    }
  }
  return out;
}
